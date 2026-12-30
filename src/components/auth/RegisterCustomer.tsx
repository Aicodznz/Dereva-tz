import React, { useState, useEffect, useRef } from 'react';
import AuthLayout from './AuthLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  User,
  Mail,
  Phone,
  Lock,
  Loader2,
  Camera,
  ScanFace,
  Hand,
  CheckCircle2,
  RefreshCw,
  X,
  AlertCircle,
  Upload,
  Eye,
  EyeOff,
  Wallet,
  ShieldCheck,
  CreditCard,
  MapPin,
  SwitchCamera,
  Flashlight,
  Volume2,
  VolumeX,
  Smile,
  ArrowRight,
  ArrowLeft,
  Sun,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../AuthContext';
import { useLanguage } from '../../LanguageContext';
import { toast } from 'sonner';
import { motion, AnimatePresence } from 'motion/react';
import {
  attachStreamToVideo,
  formatCameraPermissionErrorSw,
  openMobileCameraStream,
  setVideoTorchEnabled,
  stopMediaStream,
} from '../../lib/mobileCamera';
import { BiometricFaceCanvas, FaceTrackResult } from '../papopay/BiometricFaceCanvas';
import { BiometricPalmCanvas, PalmTrackResult } from '../papopay/BiometricPalmCanvas';
import { playPaymentChime, triggerHapticTap } from '../../utils/nfcPayment';
import {
  prefetchAllBiometricModels,
  prefetchFaceModels,
  prefetchPalmModels,
} from '../../lib/biometricPreload';
import { fetchWithRetry, formatNetworkErrorSw } from '../../lib/networkResilience';
import {
  safishaSimu,
  safishaNida,
  KIZINGITI_USO,
  KIZINGITI_KIGANJA,
  isValidDescriptorVector,
} from '../../lib/registrationValidation';

type BiometricEnrollMethod = 'face' | 'palm' | 'wakala_assist';
type SignupFaceStageId = 'frontal' | 'blink' | 'smile' | 'turn_right' | 'turn_left';

const SIGNUP_FACE_STAGES: Array<{
  id: SignupFaceStageId;
  short: string;
  title: string;
  instruction: string;
}> = [
  {
    id: 'frontal',
    short: 'Uso',
    title: '1/5: Tazama Moja kwa Moja',
    instruction: 'Weka uso wako katikati kwenye mwanga mzuri',
  },
  {
    id: 'blink',
    short: 'Pepesa',
    title: '2/5: Pepesa Macho',
    instruction: 'Pepesa macho yako mara 1–2 (funga kisha fungua macho)',
  },
  {
    id: 'smile',
    short: 'Cheka',
    title: '3/5: Tabasamu / Cheka Kidogo',
    instruction: 'Tabasamu au cheka kidogo kuonesha uhai',
  },
  {
    id: 'turn_right',
    short: 'Kulia',
    title: '4/5: Geuza Kichwa Kulia →',
    instruction: 'Geuza kichwa chako upande wa kulia kidogo',
  },
  {
    id: 'turn_left',
    short: 'Kushoto',
    title: '5/5: Geuza Kichwa Kushoto ←',
    instruction: 'Geuza kichwa chako upande wa kushoto kidogo',
  },
];

export default function RegisterCustomer() {
  const { t } = useLanguage();
  const { signUp, user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const isSubmittingRef = useRef(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    nidaNumber: '',
    gender: 'male' as 'male' | 'female',
    password: '',
    confirmPassword: '',
  });

  // Biometric Enrollment Mode ('face' | 'palm' | 'wakala_assist') — NO skip-to-unlock bypass
  const [bioMethod, setBioMethod] = useState<BiometricEnrollMethod>('face');
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [capturedDescriptor, setCapturedDescriptor] = useState<number[] | null>(null);
  const [capturedFaceTemplates, setCapturedFaceTemplates] = useState<Array<{ label: string; descriptor: number[] }> | null>(null);
  const [capturedHandedness, setCapturedHandedness] = useState<'Left' | 'Right' | 'Any'>('Any');
  const [capturedMode, setCapturedMode] = useState<'face' | 'palm' | null>(null);
  const [capturedFaceData, setCapturedFaceData] = useState<{
    photoUrl: string;
    descriptor: number[];
    templates: Array<{ label: string; descriptor: number[] }>;
  } | null>(null);
  const [capturedPalmData, setCapturedPalmData] = useState<{
    photoUrl: string;
    descriptor: number[];
    handedness: 'Left' | 'Right' | 'Any';
  } | null>(null);
  const [wakalaAssistAck, setWakalaAssistAck] = useState(false);

  const [facePin, setFacePin] = useState<string>('');
  const [isExtractingBio, setIsExtractingBio] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [phoneCollisionMsg, setPhoneCollisionMsg] = useState<string | null>(null);
  const [isCheckingPhoneNida, setIsCheckingPhoneNida] = useState(false);
  const [duplicateBioMsg, setDuplicateBioMsg] = useState<string | null>(null);
  const [duplicateBioHint, setDuplicateBioHint] = useState<string | null>(null);
  const [isCheckingDuplicateBio, setIsCheckingDuplicateBio] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [isVideoReady, setIsVideoReady] = useState(false);
  const [isOpeningCamera, setIsOpeningCamera] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [screenLightOn, setScreenLightOn] = useState(false);
  const [faceRegistryStatus, setFaceRegistryStatus] = useState<'idle' | 'checking' | 'new' | 'registered'>('idle');

  // Live Biometric Detection & 5-Stage Liveness State
  const [faceStageIdx, setFaceStageIdx] = useState(0);
  const [faceTrackInfo, setFaceTrackInfo] = useState<FaceTrackResult | null>(null);
  const [palmTrackInfo, setPalmTrackInfo] = useState<PalmTrackResult | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const faceStageIdxRef = useRef(0);
  const faceSamplesRef = useRef<
    Array<{ label: SignupFaceStageId; descriptor: number[]; photoUrl: string; qualityScore: number }>
  >([]);
  const steadyFramesRef = useRef(0);
  const stageBlinkBaseRef = useRef(0);
  const stageOpenEarRef = useRef(0);
  const isCheckingStageRef = useRef(false);
  const isCameraActiveRef = useRef(false);
  const bioMethodRef = useRef<BiometricEnrollMethod>('face');
  const cameraFacingRef = useRef<'user' | 'environment'>('user');
  const soundEnabledRef = useRef(true);
  const duplicateBioMsgRef = useRef<string | null>(null);
  const faceRegistryStatusRef = useRef<'idle' | 'checking' | 'new' | 'registered'>('idle');
  const lastLiveProbeAtRef = useRef(0);
  const liveFaceStableCountRef = useRef(0);
  const livePalmStableCountRef = useRef(0);
  const isBackgroundProbingRef = useRef(false);
  const bioCheckEpochRef = useRef(0);
  const lastMatchedFaceDescRef = useRef<number[] | null>(null);
  const lastFaceSeenAtRef = useRef(0);
  const noFaceFramesRef = useRef(0);
  const lastPalmSeenAtRef = useRef(0);
  const noPalmFramesRef = useRef(0);
  const localPhotoDescCacheRef = useRef<Map<string, number[]>>(new Map());

  faceStageIdxRef.current = faceStageIdx;
  isCameraActiveRef.current = isCameraActive;
  bioMethodRef.current = bioMethod;
  cameraFacingRef.current = cameraFacing;
  soundEnabledRef.current = soundEnabled;
  duplicateBioMsgRef.current = duplicateBioMsg;
  faceRegistryStatusRef.current = faceRegistryStatus;

  const speakPrompt = (text: string) => {
    if (!soundEnabledRef.current || typeof window === 'undefined') return;
    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'sw-TZ';
        u.rate = 1.04;
        window.speechSynthesis.speak(u);
      }
    } catch {}
  };

  const resetFaceLiveness = () => {
    setFaceStageIdx(0);
    faceStageIdxRef.current = 0;
    faceSamplesRef.current = [];
    steadyFramesRef.current = 0;
    stageBlinkBaseRef.current = 0;
    stageOpenEarRef.current = 0;
    isCheckingStageRef.current = false;
    lastLiveProbeAtRef.current = 0;
    liveFaceStableCountRef.current = 0;
    livePalmStableCountRef.current = 0;
    isBackgroundProbingRef.current = false;
    bioCheckEpochRef.current += 1;
    lastMatchedFaceDescRef.current = null;
    noFaceFramesRef.current = 0;
    noPalmFramesRef.current = 0;
    setDuplicateBioMsg(null);
    setDuplicateBioHint(null);
    setFaceRegistryStatus('idle');
    faceRegistryStatusRef.current = 'idle';
    setFaceTrackInfo(null);
    setPalmTrackInfo(null);
  };

  const maskLocalOwnerHint = (name?: string, phone?: string): string => {
    const cleanName = String(name || '').trim();
    const maskedName = cleanName
      ? `${cleanName.slice(0, 1)}${'*'.repeat(Math.min(4, Math.max(2, cleanName.length - 1)))}`
      : 'Mteja';
    const digits = String(phone || '').replace(/\D/g, '');
    const maskedPhone =
      digits.length >= 6 ? `${digits.slice(0, 4)}***${digits.slice(-2)}` : digits ? `***${digits.slice(-2)}` : '';
    return maskedPhone ? `${maskedName} (${maskedPhone})` : maskedName;
  };

  const checkSignupBiometricDuplicate = async (
    mode: 'face' | 'palm',
    descriptor: number[],
    handedness?: 'Left' | 'Right' | 'Any',
    alternateDescriptor?: number[]
  ): Promise<{ exists: boolean; message?: string; maskedHint?: string; stale?: boolean }> => {
    const myEpoch = bioCheckEpochRef.current;
    setIsCheckingDuplicateBio(true);
    setFaceRegistryStatus('checking');
    faceRegistryStatusRef.current = 'checking';
    try {
      const res = await fetchWithRetry(
        '/api/auth/check-biometric-duplicate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode,
            descriptor,
            ...(alternateDescriptor ? { alternateDescriptor } : {}),
            handedness,
          }),
        },
        { retries: 2, timeoutMs: 11000, retryUnsafe: true }
      );
      if (myEpoch !== bioCheckEpochRef.current) {
        return { exists: false, stale: true };
      }
      const json = await res.json().catch(() => null);
      if (myEpoch !== bioCheckEpochRef.current) {
        return { exists: false, stale: true };
      }
      if (json && res.ok) {
        console.log(
          mode === 'palm' ? 'Kiganja kilicho karibu zaidi:' : 'Uso ulio karibu zaidi:',
          {
            umbali: json.closestDistance ?? Infinity,
            kizingiti: json.threshold ?? (mode === 'palm' ? KIZINGITI_KIGANJA : KIZINGITI_USO),
            checkedCount: json.checkedCount ?? 0,
            biometricExists: Boolean(json.biometricExists),
          }
        );
      }
      if (json?.biometricExists) {
        const msg =
          String(json.message || '') ||
          (mode === 'palm'
            ? 'Kiganja hiki tayari kimesajiliwa kwenye akaunti nyingine ya PapoPay! Tafadhali ingia (Login).'
            : 'Uso huu tayari umesajiliwa kwenye akaunti nyingine ya PapoPay! Tafadhali ingia (Login).');
        setFaceRegistryStatus('registered');
        faceRegistryStatusRef.current = 'registered';
        if (mode === 'face') lastMatchedFaceDescRef.current = descriptor.slice();
        setDuplicateBioMsg(msg);
        setDuplicateBioHint(json.maskedHint ? String(json.maskedHint) : null);
        return { exists: true, message: msg, maskedHint: json.maskedHint };
      }

      // Fall back to local-browser comparison when the server check is unreachable OR returned
      // checkedCount === 0 (e.g. no Firebase Admin SDK / empty server vault after restart).
      const serverCheckedZero =
        res.ok && json && typeof json.checkedCount === 'number' && json.checkedCount === 0;
      if (!res.ok || serverCheckedZero) {
        try {
          const { readLocalRegisteredCustomers } = await import('../../lib/faceRegistry');
          const localCustomers = readLocalRegisteredCustomers();
          if (mode === 'face' && localCustomers.length > 0) {
            const { extractFaceBiometrics, euclideanDistance, cosineSimilarity } = await import('../../lib/faceBiometrics');
            const l2 = (v: number[]) => {
              const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
              return v.map((x) => x / norm);
            };
            const probes = [l2(descriptor), ...(alternateDescriptor ? [l2(alternateDescriptor)] : [])];
            for (const cust of localCustomers) {
              if (
                !cust.isRegistered ||
                !cust.hasFaceEnrolled ||
                !cust.photoUrl ||
                cust.photoUrl.includes('unsplash.com') ||
                cust.photoUrl === cust.palmPhotoUrl
              ) {
                continue;
              }
              let candDesc = localPhotoDescCacheRef.current.get(cust.photoUrl);
              if (!candDesc) {
                const ext = await extractFaceBiometrics(cust.photoUrl, { isReferencePortrait: true }).catch(() => null);
                if (ext?.ok && ext.descriptor) {
                  candDesc = ext.descriptor;
                  localPhotoDescCacheRef.current.set(cust.photoUrl, candDesc);
                }
              }
              if (!isValidDescriptorVector(candDesc, 128)) continue;
              const normCand = l2(candDesc);
              let bestDist = Infinity;
              let bestCos = -1;
              for (const p of probes) {
                if (!isValidDescriptorVector(p, 128)) continue;
                const d = euclideanDistance(p, normCand);
                const c = cosineSimilarity(p, normCand);
                if (d < bestDist) {
                  bestDist = d;
                  bestCos = c;
                }
              }
              console.log('Uso ulio karibu zaidi (local):', {
                id: cust.id,
                umbali: Number(bestDist.toFixed(4)),
                cosine: Number(bestCos.toFixed(4)),
                kizingiti: KIZINGITI_USO,
              });
              if (bestDist < Math.min(0.425, KIZINGITI_USO) && bestCos >= 0.909) {
                if (myEpoch !== bioCheckEpochRef.current) {
                  return { exists: false, stale: true };
                }
                const hint = maskLocalOwnerHint(cust.name, cust.phone);
                const msg =
                  'Uso huu tayari umesajiliwa kwenye akaunti nyingine ya PapoPay! Tafadhali ingia (Login) badala ya kufungua akaunti mpya.';
                setFaceRegistryStatus('registered');
                faceRegistryStatusRef.current = 'registered';
                lastMatchedFaceDescRef.current = descriptor.slice();
                setDuplicateBioMsg(msg);
                setDuplicateBioHint(hint);
                return { exists: true, message: msg, maskedHint: hint };
              }
            }
          }
        } catch (err) {
          console.warn('[RegisterCustomer] Offline local face check warning:', err);
        }
      } else if (mode === 'palm') {
        try {
          const { readLocalRegisteredCustomers } = await import('../../lib/faceRegistry');
          const localCustomers = readLocalRegisteredCustomers();
          if (localCustomers.length > 0) {
            const { extractPalmBiometrics, matchPalmDescriptor } = await import('../../lib/palmBiometrics');
            const palmCandidates: any[] = [];
            for (const cust of localCustomers) {
              if (!cust.hasPalmEnrolled || !cust.palmPhotoUrl) continue;
              const ext = await extractPalmBiometrics(cust.palmPhotoUrl, {
                enforceQuality: false,
                strictOpen: false,
              }).catch(() => null);
              if (ext?.ok && ext.descriptor) {
                palmCandidates.push({
                  ...cust,
                  palmDescriptor: ext.descriptor,
                  palmHandedness: cust.palmHandedness || ext.handedness || 'Any',
                });
              }
            }
            if (palmCandidates.length > 0) {
              const match = matchPalmDescriptor(
                descriptor,
                palmCandidates,
                0.66,
                handedness === 'Left' || handedness === 'Right' ? handedness : undefined
              );
              if (match.matched && match.candidate) {
                const hint = maskLocalOwnerHint(match.candidate.name, match.candidate.phone);
                const msg =
                  'Kiganja hiki tayari kimesajiliwa kwenye akaunti nyingine ya PapoPay! Tafadhali ingia (Login).';
                setFaceRegistryStatus('registered');
                faceRegistryStatusRef.current = 'registered';
                setDuplicateBioMsg(msg);
                setDuplicateBioHint(hint);
                return { exists: true, message: msg, maskedHint: hint };
              }
            }
          }
        } catch (err) {
          console.warn('[RegisterCustomer] Local palm check warning:', err);
        }
      }

      if (myEpoch !== bioCheckEpochRef.current) {
        return { exists: false, stale: true };
      }
      if (res.ok) {
        setFaceRegistryStatus('new');
        faceRegistryStatusRef.current = 'new';
        setDuplicateBioMsg(null);
        setDuplicateBioHint(null);
        setCameraError(null);
        lastMatchedFaceDescRef.current = null;
      } else {
        setFaceRegistryStatus('idle');
        faceRegistryStatusRef.current = 'idle';
        setCameraError(
          `Seva imeshindwa kukagua uso (HTTP ${res.status}). Hakikisha mtandao upo sawa au jaribu tena.`
        );
      }
      return { exists: false };
    } catch (err: any) {
      if (myEpoch !== bioCheckEpochRef.current) {
        return { exists: false, stale: true };
      }
      setFaceRegistryStatus('idle');
      faceRegistryStatusRef.current = 'idle';
      setCameraError(
        `Hitilafu ya mtandao wakati wa kukagua uso: ${formatNetworkErrorSw(err)}`
      );
      return { exists: false };
    } finally {
      if (myEpoch === bioCheckEpochRef.current) {
        setIsCheckingDuplicateBio(false);
      }
    }
  };

  const probeLiveBiometricRegistration = async (mode: 'face' | 'palm', recheckAfterDuplicate = false) => {
    if (
      isBackgroundProbingRef.current ||
      isCheckingStageRef.current ||
      (!recheckAfterDuplicate && duplicateBioMsgRef.current) ||
      !videoRef.current ||
      videoRef.current.readyState < 2 ||
      videoRef.current.videoWidth === 0
    ) {
      return;
    }
    const now = Date.now();
    const minInterval = recheckAfterDuplicate ? 2200 : 3200;
    if (now - lastLiveProbeAtRef.current < minInterval) return;
    lastLiveProbeAtRef.current = now;
    isBackgroundProbingRef.current = true;
    const isMirrored = cameraFacingRef.current === 'user';

    try {
      if (mode === 'face') {
        const { captureFrozenVideoCanvas, extractFaceBiometrics, euclideanDistance, l2Normalize } = await import('../../lib/faceBiometrics');
        const primaryCanvas = captureFrozenVideoCanvas(videoRef.current, isMirrored, 640);
        if (!primaryCanvas) return;

        // Require a clear, steady frontal frame before duplicate probing so blurry angles
        // never trigger false "already registered" alerts on unregistered users.
        const res = await extractFaceBiometrics(primaryCanvas, {
          mirrored: false,
          requireSingleFace: true,
          allowAngledPose: false,
          enforceQuality: true,
        });
        if (!res.ok) return;

        // If we are currently displaying a previous person's "already registered" warning,
        // skip re-hitting the server when the exact same face is still standing there.
        if (recheckAfterDuplicate && lastMatchedFaceDescRef.current) {
          const samePersonDist = euclideanDistance(
            l2Normalize(lastMatchedFaceDescRef.current),
            l2Normalize(res.descriptor)
          );
          if (samePersonDist < KIZINGITI_USO) {
            return;
          }
          // A different face stepped in — clear previous person's lock immediately before checking!
          bioCheckEpochRef.current += 1;
          lastMatchedFaceDescRef.current = null;
          faceSamplesRef.current = [];
          faceStageIdxRef.current = 0;
          setFaceStageIdx(0);
          setDuplicateBioMsg(null);
          setDuplicateBioHint(null);
          setFaceRegistryStatus('idle');
          faceRegistryStatusRef.current = 'idle';
        }

        const dup = await checkSignupBiometricDuplicate('face', res.descriptor);
        if (dup.stale) return;
        if (dup.exists) {
          toast.error(dup.message || 'Uso huu tayari umesajiliwa kwenye PapoPay!', { duration: 7000 });
          speakPrompt('Tahadhari: Uso huu tayari umesajiliwa kwenye PapoPay. Tafadhali ingia kwenye akaunti yako.');
        } else if (recheckAfterDuplicate) {
          toast.success('Uso mpya umegunduliwa! Unaweza kuendelea kujisajili.', { duration: 3000 });
        }
      } else {
        const { extractPalmBiometrics } = await import('../../lib/palmBiometrics');
        const res = await extractPalmBiometrics(videoRef.current, {
          mirrored: isMirrored,
          enforceQuality: false,
          strictOpen: false,
        });
        if (!res.ok) return;
        const detectedHand =
          res.handedness === 'Left' || res.handedness === 'Right' ? res.handedness : 'Any';
        const dup = await checkSignupBiometricDuplicate('palm', res.descriptor, detectedHand);
        if (dup.exists) {
          toast.error(dup.message || 'Kiganja hiki tayari kimesajiliwa kwenye PapoPay!', { duration: 7000 });
          speakPrompt('Tahadhari: Kiganja hiki tayari kimesajiliwa kwenye PapoPay.');
        }
      }
    } catch (err: any) {
      const msg = err?.message ? String(err.message) : 'Imeshindikana kuchambua picha ya kamera.';
      setCameraError(`Hitilafu ya kamera/AI: ${msg}`);
    } finally {
      isBackgroundProbingRef.current = false;
    }
  };

  useEffect(() => {
    if (!authLoading && user && !loading && !isSubmittingRef.current) {
      navigate('/papopay');
    }
  }, [user, authLoading, loading, navigate]);

  useEffect(() => {
    void prefetchAllBiometricModels({ includePalm: true, force: true });
    return () => {
      stopCamera();
    };
  }, []);

  // Ensure MediaStream is always attached AFTER the <video> mounts into the DOM
  useEffect(() => {
    if (!isCameraActive || !streamRef.current || !videoRef.current) return;
    let cancelled = false;
    attachStreamToVideo(videoRef.current, streamRef.current).then(() => {
      if (!cancelled && videoRef.current && videoRef.current.readyState >= 2) {
        setIsVideoReady(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isCameraActive, bioMethod, cameraFacing]);

  // Step 1 Gate: ALWAYS validate and verify Phone + NIDA in DB BEFORE opening camera or file picker
  const verifyPhoneAndNidaBeforeCamera = async (): Promise<boolean> => {
    setPhoneCollisionMsg(null);
    let canonicalPhone = '';
    let cleanNida = '';
    try {
      canonicalPhone = safishaSimu(formData.phone);
    } catch (err: any) {
      const msg = err?.message || 'Namba ya simu si sahihi';
      setPhoneCollisionMsg(msg);
      toast.error(msg);
      return false;
    }
    try {
      cleanNida = safishaNida(formData.nidaNumber);
    } catch (err: any) {
      const msg = err?.message || 'Namba ya NIDA lazima iwe na tarakimu 20';
      setPhoneCollisionMsg(msg);
      toast.error(msg);
      return false;
    }

    setIsCheckingPhoneNida(true);
    try {
      const checkRes = await fetchWithRetry(
        '/api/auth/check-registration',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: canonicalPhone,
            nidaNumber: cleanNida,
          }),
        },
        { retries: 1, timeoutMs: 10000, retryUnsafe: true }
      );
      const checkJson = await checkRes.json().catch(() => ({}));
      if (!checkRes.ok) {
        const msg = String(checkJson?.message || checkJson?.error || 'Imeshindwa kukagua namba ya simu na NIDA.');
        setPhoneCollisionMsg(msg);
        toast.error(msg, { duration: 7000 });
        return false;
      }
      if (checkJson?.phoneExists && checkJson?.nidaExists) {
        const msg = 'Namba ya simu na namba ya NIDA zimeshasajiliwa';
        setPhoneCollisionMsg(msg);
        toast.error(msg, { duration: 7000 });
        return false;
      }
      if (checkJson?.phoneExists) {
        const msg = 'Namba ya simu imeshasajiliwa';
        setPhoneCollisionMsg(msg);
        toast.error(msg, { duration: 7000 });
        return false;
      }
      if (checkJson?.nidaExists) {
        const msg = 'Namba ya NIDA imeshasajiliwa';
        setPhoneCollisionMsg(msg);
        toast.error(msg, { duration: 7000 });
        return false;
      }
      return true;
    } catch (err: any) {
      const msg = formatNetworkErrorSw(err, 'Imeshindwa kukagua namba ya simu na NIDA kwenye database.');
      setPhoneCollisionMsg(msg);
      toast.error(msg, { duration: 6000 });
      return false;
    } finally {
      setIsCheckingPhoneNida(false);
    }
  };

  const startCamera = async (
    modeOverride?: BiometricEnrollMethod,
    facingOverride?: 'user' | 'environment'
  ) => {
    const activeMode = modeOverride || bioMethod;
    if (activeMode !== 'wakala_assist') {
      const allowed = await verifyPhoneAndNidaBeforeCamera();
      if (!allowed) return;
    }
    const desiredFacing = facingOverride || (activeMode === 'palm' ? 'environment' : 'user');
    setCameraFacing(desiredFacing);
    setCameraError(null);
    resetFaceLiveness();
    setIsVideoReady(false);
    setIsOpeningCamera(true);
    try {
      stopMediaStream(streamRef.current, videoRef.current);
      streamRef.current = null;
      const modelWarmPromise =
        activeMode === 'palm' ? prefetchPalmModels(true) : prefetchFaceModels(true);
      const [cameraResult] = await Promise.all([
        openMobileCameraStream({
          facingMode: desiredFacing,
          idealWidth: 720,
          idealHeight: 720,
        }),
        modelWarmPromise.catch(() => false),
      ]);
      const { stream, torchSupported: hasTorch } = cameraResult;
      streamRef.current = stream;
      setTorchSupported(hasTorch);
      setTorchEnabled(false);
      setIsCameraActive(true);
      if (videoRef.current) {
        await attachStreamToVideo(videoRef.current, stream);
        if (videoRef.current.readyState >= 2) {
          setIsVideoReady(true);
        }
      }
      if (activeMode === 'face') {
        speakPrompt('Tazama kamera moja kwa moja, weka uso wako katikati.');
      } else if (activeMode === 'palm') {
        speakPrompt('Onyesha kiganja chako wazi mbele ya kamera.');
      }
    } catch (err: any) {
      console.warn('Camera access error:', err);
      const formattedErr = formatCameraPermissionErrorSw(err);
      setCameraError(
        `${formattedErr} Unaweza pia kutumia "Pakia Picha" au "Kwa Wakala".`
      );
      setIsCameraActive(false);
    } finally {
      setIsOpeningCamera(false);
    }
  };

  const stopCamera = () => {
    setTorchEnabled(false);
    setTorchSupported(false);
    setIsVideoReady(false);
    isCheckingStageRef.current = false;
    steadyFramesRef.current = 0;
    bioCheckEpochRef.current += 1;
    lastMatchedFaceDescRef.current = null;
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    setIsCameraActive(false);
  };

  const handleToggleCameraFacing = async () => {
    const nextFacing = cameraFacing === 'user' ? 'environment' : 'user';
    await startCamera(bioMethod, nextFacing);
  };

  const handleToggleTorch = async () => {
    const nextState = !torchEnabled;
    const ok = await setVideoTorchEnabled(streamRef.current, nextState);
    if (ok) {
      setTorchEnabled(nextState);
    } else {
      toast.error('Tochi ya kamera haipatikani kwenye kifaa hiki.');
    }
  };

  const advanceFaceLivenessStage = async (manualTrigger = false, currentBlinkCount = 0) => {
    if (isCheckingStageRef.current || !videoRef.current || videoRef.current.readyState < 2 || videoRef.current.videoWidth === 0) {
      if (manualTrigger) {
        toast.error('Kamera bado inawaka. Subiri picha ionekane au tumia Pakia Picha.');
      }
      return;
    }

    const idx = faceStageIdxRef.current;
    const stage = SIGNUP_FACE_STAGES[idx] || SIGNUP_FACE_STAGES[0];
    const isMirrored = cameraFacingRef.current === 'user';

    isCheckingStageRef.current = true;
    setIsExtractingBio(true);
    setCameraError(null);

    try {
      const { captureFrozenVideoCanvas, extractFaceBiometrics, averageDescriptors, computeStageCentroidWeight, euclideanDistance } = await import(
        '../../lib/faceBiometrics'
      );

      const frozenPrimary = captureFrozenVideoCanvas(videoRef.current, isMirrored, 640);
      const frozenAlt = idx === 0 ? captureFrozenVideoCanvas(videoRef.current, !isMirrored, 640) : null;

      const res = await extractFaceBiometrics(frozenPrimary || videoRef.current, {
        mirrored: frozenPrimary ? false : isMirrored,
        requireSingleFace: true,
        allowAngledPose: stage.id === 'turn_right' || stage.id === 'turn_left',
        enforceQuality: !manualTrigger,
      });

      if (!res.ok) {
        if (manualTrigger || (res.reason && res.reason !== 'no_face')) {
          setCameraError(res.message);
          if (manualTrigger || res.reason === 'multiple_faces') {
            toast.error(res.message, { icon: '⚠️' });
          }
        }
        return;
      }

      if (res.antiSpoof && !res.antiSpoof.ok && res.antiSpoof.antiSpoofScore < 40) {
        const spoofMsg = `Ulinzi wa Usajili: ${res.antiSpoof.hint}.`;
        setCameraError(spoofMsg);
        if (manualTrigger) toast.error(spoofMsg, { icon: '⚠️' });
        return;
      }

      // First stage: verify whether this aligned frontal face (mirrored or unmirrored) is already registered
      if (idx === 0) {
        const altRes = frozenAlt
          ? await extractFaceBiometrics(frozenAlt, {
              mirrored: false,
              requireSingleFace: true,
              allowAngledPose: false,
              enforceQuality: !manualTrigger,
            }).catch(() => null)
          : null;
        const dup = await checkSignupBiometricDuplicate(
          'face',
          res.descriptor,
          undefined,
          altRes?.ok ? altRes.descriptor : undefined
        );
        if (dup.exists) {
          toast.error(dup.message || 'Uso huu tayari umesajiliwa kwenye PapoPay!', { duration: 7000 });
          speakPrompt('Tahadhari: Uso huu tayari umesajiliwa kwenye PapoPay. Tafadhali ingia kwenye akaunti yako.');
          return;
        }
      } else if (faceSamplesRef.current.length > 0) {
        // Verify subsequent liveness poses belong to the same person
        const dist = euclideanDistance(faceSamplesRef.current[0].descriptor, res.descriptor);
        if (dist > 0.56) {
          const msg = 'Uso mwingine umeonekana! Anza upya na hakikisha ni mtu yule yule.';
          setCameraError(msg);
          toast.error(msg, { icon: '⚠️' });
          resetFaceLiveness();
          speakPrompt('Uso haufanani. Anza upya kwa kuweka uso wako katikati.');
          return;
        }
      }

      const nextSamples = [
        ...faceSamplesRef.current,
        {
          label: stage.id,
          descriptor: res.descriptor,
          photoUrl: res.photoUrl,
          qualityScore: res.quality.score,
        },
      ];
      faceSamplesRef.current = nextSamples;
      triggerHapticTap();
      steadyFramesRef.current = 0;

      if (idx + 1 < SIGNUP_FACE_STAGES.length) {
        const nextIdx = idx + 1;
        faceStageIdxRef.current = nextIdx;
        setFaceStageIdx(nextIdx);
        stageBlinkBaseRef.current = currentBlinkCount;
        stageOpenEarRef.current =
          faceTrackInfo?.ear && faceTrackInfo.ear >= 0.24 ? faceTrackInfo.ear : 0;
        const nextStage = SIGNUP_FACE_STAGES[nextIdx];
        toast.success(`Hatua ${idx + 1}/5 Imekamilika ✓`, { duration: 1800 });
        speakPrompt(
          nextStage.id === 'blink'
            ? 'Vizuri! Sasa pepesa macho yako.'
            : nextStage.id === 'smile'
            ? 'Safi! Sasa tabasamu au cheka kidogo.'
            : nextStage.id === 'turn_right'
            ? 'Vizuri! Sasa geuza kichwa chako kulia.'
            : 'Hatua ya mwisho: geuza kichwa chako kushoto.'
        );
      } else {
        // All 5 liveness stages passed — compute frontal-weighted centroid & do final duplicate check
        const centroid = averageDescriptors(
          nextSamples.map((s) => s.descriptor),
          nextSamples.map((s) => computeStageCentroidWeight(s.label))
        );
        const finalDup = await checkSignupBiometricDuplicate('face', centroid);
        if (finalDup.exists) {
          toast.error(finalDup.message || 'Uso huu tayari umesajiliwa kwenye PapoPay!', { duration: 7000 });
          speakPrompt('Uso huu tayari umesajiliwa kwenye PapoPay.');
          return;
        }

        const primaryPhoto = nextSamples[0]?.photoUrl || res.photoUrl;
        const faceTemplates = nextSamples.map((s) => ({ label: s.label, descriptor: s.descriptor }));
        setCapturedFaceData({
          photoUrl: primaryPhoto,
          descriptor: centroid,
          templates: faceTemplates,
        });
        setCapturedPhoto(primaryPhoto);
        setCapturedDescriptor(centroid);
        setCapturedFaceTemplates(faceTemplates);
        setCapturedMode('face');
        stopCamera();
        playPaymentChime();
        triggerHapticTap();
        if (!capturedPalmData) {
          setBioMethod('palm');
          speakPrompt('Hongera! Uso umekamilika. Sasa skani kiganja chako.');
          toast.success('Uso umekamilika ✓ Sasa endelea na usajili wa Kiganja (Palm Pay).', {
            icon: '🖐️',
            duration: 5000,
          });
        } else {
          speakPrompt('Hongera! Uso na kiganja vimekamilika.');
          toast.success('Uso na kiganja vimekamilika! Bonyeza Fungua Akaunti kuhifadhi.', { icon: '📸' });
        }
      }
    } catch (err: any) {
      const msg = err?.message ? String(err.message) : 'Imeshindikana kuchambua hatua ya uso.';
      setCameraError(`Hitilafu ya kamera/AI: ${msg}`);
      if (manualTrigger) toast.error(`Hitilafu ya kamera/AI: ${msg}`, { icon: '⚠️' });
    } finally {
      isCheckingStageRef.current = false;
      setIsExtractingBio(false);
    }
  };

  const handleFaceTracked = (info: FaceTrackResult) => {
    setFaceTrackInfo(info);

    if (!isCameraActiveRef.current || bioMethodRef.current !== 'face') {
      steadyFramesRef.current = 0;
      liveFaceStableCountRef.current = 0;
      return;
    }

    // When the previous person steps out of frame, clear stale "already registered" alerts
    // and discard any in-flight duplicate check so the next person starts completely fresh.
    if (!info.detected) {
      steadyFramesRef.current = 0;
      liveFaceStableCountRef.current = 0;
      noFaceFramesRef.current += 1;
      const absentMs = Date.now() - lastFaceSeenAtRef.current;
      if (
        (duplicateBioMsgRef.current || faceRegistryStatusRef.current !== 'idle') &&
        lastFaceSeenAtRef.current > 0 &&
        noFaceFramesRef.current >= 4 &&
        absentMs >= 900
      ) {
        bioCheckEpochRef.current += 1;
        lastMatchedFaceDescRef.current = null;
        faceSamplesRef.current = [];
        faceStageIdxRef.current = 0;
        setFaceStageIdx(0);
        setDuplicateBioMsg(null);
        setDuplicateBioHint(null);
        setFaceRegistryStatus('idle');
        faceRegistryStatusRef.current = 'idle';
        setIsCheckingDuplicateBio(false);
      }
      return;
    }

    lastFaceSeenAtRef.current = Date.now();
    noFaceFramesRef.current = 0;

    if (info.spoofSuspected) {
      steadyFramesRef.current = 0;
      liveFaceStableCountRef.current = 0;
      return;
    }

    // If a previous person's "already registered" alert is showing, keep gently probing
    // so if a DIFFERENT (unregistered) person steps in directly without a blank gap,
    // the old alert clears automatically!
    if (duplicateBioMsgRef.current) {
      steadyFramesRef.current = 0;
      if (info.usingRealLandmarks && !isBackgroundProbingRef.current) {
        probeLiveBiometricRegistration('face', true);
      }
      return;
    }

    if (info.usingRealLandmarks) {
      liveFaceStableCountRef.current += 1;
      if (
        liveFaceStableCountRef.current >= 4 &&
        faceRegistryStatusRef.current === 'idle' &&
        !isBackgroundProbingRef.current
      ) {
        probeLiveBiometricRegistration('face');
      }
    } else {
      liveFaceStableCountRef.current = 0;
    }

    if (isCheckingStageRef.current) {
      steadyFramesRef.current = 0;
      return;
    }

    const stage = SIGNUP_FACE_STAGES[faceStageIdxRef.current];
    if (!stage) return;

    const facing = cameraFacingRef.current;
    let stageMet = false;
    let requiredSteady = 2;

    if (stage.id === 'frontal') {
      stageMet = info.usingRealLandmarks && info.qualityOk && Math.abs(info.headYaw) <= 13;
    } else if (stage.id === 'blink') {
      if (info.ear >= 0.245 && info.ear <= 0.45 && info.ear > stageOpenEarRef.current) {
        stageOpenEarRef.current = info.ear;
      }
      const relativeBlinkDrop =
        stageOpenEarRef.current >= 0.245 && stageOpenEarRef.current - info.ear >= 0.028;
      stageMet =
        info.usingRealLandmarks &&
        (info.blinkCount > stageBlinkBaseRef.current ||
          info.isBlinking ||
          info.ear < 0.242 ||
          relativeBlinkDrop);
      requiredSteady = 1;
    } else if (stage.id === 'smile') {
      stageMet = info.usingRealLandmarks && (info.isSmiling || info.smileScore >= 0.38);
    } else if (stage.id === 'turn_right') {
      stageMet = info.usingRealLandmarks && (facing === 'user' ? info.headYaw >= 9 : info.headYaw <= -9);
    } else if (stage.id === 'turn_left') {
      stageMet = info.usingRealLandmarks && (facing === 'user' ? info.headYaw <= -9 : info.headYaw >= 9);
    }

    if (stageMet) {
      steadyFramesRef.current += 1;
      if (steadyFramesRef.current >= requiredSteady) {
        steadyFramesRef.current = 0;
        advanceFaceLivenessStage(false, info.blinkCount);
      }
    } else {
      steadyFramesRef.current = 0;
    }
  };

  const handlePalmTracked = (info: PalmTrackResult) => {
    setPalmTrackInfo(info);
    if (!isCameraActiveRef.current || bioMethodRef.current !== 'palm') {
      livePalmStableCountRef.current = 0;
      return;
    }
    if (!info.detected) {
      livePalmStableCountRef.current = 0;
      noPalmFramesRef.current += 1;
      const absentMs = Date.now() - lastPalmSeenAtRef.current;
      if (
        (duplicateBioMsgRef.current || faceRegistryStatusRef.current !== 'idle') &&
        lastPalmSeenAtRef.current > 0 &&
        noPalmFramesRef.current >= 4 &&
        absentMs >= 900
      ) {
        bioCheckEpochRef.current += 1;
        setDuplicateBioMsg(null);
        setDuplicateBioHint(null);
        setFaceRegistryStatus('idle');
        faceRegistryStatusRef.current = 'idle';
        setIsCheckingDuplicateBio(false);
      }
      return;
    }
    lastPalmSeenAtRef.current = Date.now();
    noPalmFramesRef.current = 0;

    if (Boolean(duplicateBioMsgRef.current) || !info.isPalmFacing || !info.usingRealLandmarks) {
      livePalmStableCountRef.current = 0;
      return;
    }
    livePalmStableCountRef.current += 1;
    if (
      livePalmStableCountRef.current >= 2 &&
      faceRegistryStatusRef.current === 'idle' &&
      !isBackgroundProbingRef.current
    ) {
      probeLiveBiometricRegistration('palm');
    }
  };

  const handleCaptureBiometric = async () => {
    if (!videoRef.current || videoRef.current.readyState < 2 || videoRef.current.videoWidth === 0) {
      toast.error('Kamera bado inawaka. Subiri picha ionekane au tumia Pakia Picha.');
      return;
    }
    const isMirrored = cameraFacing === 'user';

    if (bioMethod === 'face') {
      const stage = SIGNUP_FACE_STAGES[faceStageIdx];
      if (stage && stage.id !== 'frontal' && faceTrackInfo?.detected) {
        if (stage.id === 'blink') {
          const relativeBlinkDrop =
            stageOpenEarRef.current >= 0.245 && stageOpenEarRef.current - faceTrackInfo.ear >= 0.028;
          const blinked =
            faceTrackInfo.blinkCount > stageBlinkBaseRef.current ||
            faceTrackInfo.isBlinking ||
            faceTrackInfo.ear < 0.242 ||
            relativeBlinkDrop;
          if (!blinked) {
            toast.info('Pepesa macho yako kwanza (funga macho kwa sekunde 1 kisha fungua) mbele ya kamera.');
            speakPrompt('Pepesa macho yako mbele ya kamera.');
            return;
          }
        }
        if (stage.id === 'smile' && !(faceTrackInfo.isSmiling || faceTrackInfo.smileScore >= 0.36)) {
          toast.info('Tabasamu au cheka kidogo kwanza mbele ya kamera.');
          speakPrompt('Tabasamu au cheka kidogo.');
          return;
        }
        if (
          stage.id === 'turn_right' &&
          !(cameraFacing === 'user' ? faceTrackInfo.headYaw >= 8 : faceTrackInfo.headYaw <= -8)
        ) {
          toast.info('Geuza kichwa chako upande wa kulia kidogo kwanza.');
          speakPrompt('Geuza kichwa chako kulia.');
          return;
        }
        if (
          stage.id === 'turn_left' &&
          !(cameraFacing === 'user' ? faceTrackInfo.headYaw <= -8 : faceTrackInfo.headYaw >= 8)
        ) {
          toast.info('Geuza kichwa chako upande wa kushoto kidogo kwanza.');
          speakPrompt('Geuza kichwa chako kushoto.');
          return;
        }
      }
      await advanceFaceLivenessStage(true, faceTrackInfo?.blinkCount || 0);
      return;
    }

    setIsExtractingBio(true);
    setCameraError(null);
    setDuplicateBioMsg(null);
    try {
      const { extractPalmBiometrics } = await import('../../lib/palmBiometrics');
      const res = await extractPalmBiometrics(videoRef.current, {
        mirrored: isMirrored,
        enforceQuality: false,
        strictOpen: true,
      });
      if (!res.ok) {
        const msg =
          'message' in res
            ? res.message
            : 'Kiganja hakikuonekana wazi. Ongeza mwanga au tumia Wakala aliye karibu.';
        setCameraError(msg);
        toast.error(msg, { icon: '⚠️' });
        return;
      }

      const detectedHand =
        res.handedness === 'Left' || res.handedness === 'Right' ? res.handedness : 'Any';
      const dup = await checkSignupBiometricDuplicate('palm', res.descriptor, detectedHand);
      if (dup.exists) {
        toast.error(dup.message || 'Kiganja hiki tayari kimesajiliwa kwenye PapoPay!', { duration: 7000 });
        speakPrompt('Tahadhari: Kiganja hiki tayari kimesajiliwa kwenye PapoPay.');
        return;
      }

      setCapturedPalmData({
        photoUrl: res.photoUrl,
        descriptor: res.descriptor,
        handedness: detectedHand,
      });
      setCapturedPhoto(res.photoUrl);
      setCapturedDescriptor(res.descriptor);
      setCapturedHandedness(detectedHand);
      setCapturedMode('palm');
      stopCamera();
      playPaymentChime();
      toast.success(
        capturedFaceData
          ? 'Uso na Kiganja vimenaswa kikamilifu! Bonyeza Fungua Akaunti kuhifadhi.'
          : 'Kiganja kimenaswa kikamilifu!',
        { icon: '🖐️' }
      );
    } finally {
      setIsExtractingBio(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowed = await verifyPhoneAndNidaBeforeCamera();
    if (!allowed) {
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      const result = event.target?.result as string;
      if (!result) return;
      setIsExtractingBio(true);
      setCameraError(null);
      setDuplicateBioMsg(null);
      try {
        if (bioMethod === 'palm') {
          const { extractPalmBiometrics } = await import('../../lib/palmBiometrics');
          const res = await extractPalmBiometrics(result, {
            mirrored: false,
            enforceQuality: false,
            strictOpen: true,
          });
          if (!res.ok) {
            const msg = 'message' in res ? res.message : 'Kiganja hakijasomeka kwenye picha hii.';
            setCameraError(msg);
            toast.error(msg, { icon: '⚠️' });
            return;
          }
          const detectedHand =
            res.handedness === 'Left' || res.handedness === 'Right' ? res.handedness : 'Any';
          const dup = await checkSignupBiometricDuplicate('palm', res.descriptor, detectedHand);
          if (dup.exists) {
            toast.error(dup.message || 'Kiganja hiki tayari kimesajiliwa kwenye PapoPay!', { duration: 7000 });
            return;
          }
          setCapturedPalmData({
            photoUrl: res.photoUrl,
            descriptor: res.descriptor,
            handedness: detectedHand,
          });
          setCapturedPhoto(res.photoUrl);
          setCapturedDescriptor(res.descriptor);
          setCapturedHandedness(detectedHand);
          setCapturedMode('palm');
          stopCamera();
          toast.success(
            capturedFaceData
              ? 'Uso na Kiganja vimehakikiwa kikamilifu! Bonyeza Fungua Akaunti kuhifadhi.'
              : 'Picha ya kiganja imehakikiwa kikamilifu!',
            { icon: '✅' }
          );
        } else {
          const { extractFaceBiometrics } = await import('../../lib/faceBiometrics');
          const res = await extractFaceBiometrics(result, { mirrored: false, requireSingleFace: true });
          if (!res.ok) {
            setCameraError(res.message);
            toast.error(res.message, { icon: '⚠️' });
            return;
          }
          const dup = await checkSignupBiometricDuplicate('face', res.descriptor);
          if (dup.exists) {
            toast.error(dup.message || 'Uso huu tayari umesajiliwa kwenye PapoPay!', { duration: 7000 });
            return;
          }
          const faceTemplates = [{ label: 'uploaded_photo', descriptor: res.descriptor }];
          setCapturedFaceData({
            photoUrl: res.photoUrl,
            descriptor: res.descriptor,
            templates: faceTemplates,
          });
          setCapturedPhoto(res.photoUrl);
          setCapturedDescriptor(res.descriptor);
          setCapturedFaceTemplates(faceTemplates);
          setCapturedMode('face');
          stopCamera();
          if (!capturedPalmData) {
            setBioMethod('palm');
            toast.success('Picha ya uso imehakikiwa ✓ Sasa skani Kiganja (Palm Pay).', {
              icon: '🖐️',
              duration: 5000,
            });
          } else {
            toast.success('Uso na kiganja vimehakikiwa! Bonyeza Fungua Akaunti kuhifadhi.', { icon: '✅' });
          }
        }
      } finally {
        setIsExtractingBio(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRetake = () => {
    if (bioMethod === 'palm') {
      setCapturedPalmData(null);
    } else {
      setCapturedFaceData(null);
    }
    setCapturedPhoto(null);
    setCapturedDescriptor(null);
    setCapturedFaceTemplates(null);
    setCapturedMode(null);
    resetFaceLiveness();
    startCamera();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPhoneCollisionMsg(null);

    if (!formData.fullName.trim() || formData.fullName.trim().length < 2) {
      toast.error('Weka jina lako kamili.');
      return;
    }

    let canonicalPhone = '';
    try {
      canonicalPhone = safishaSimu(formData.phone);
    } catch (err: any) {
      const msg = err?.message || 'Namba ya simu si sahihi';
      setPhoneCollisionMsg(msg);
      toast.error(msg);
      return;
    }

    let cleanNida = '';
    try {
      cleanNida = safishaNida(formData.nidaNumber);
    } catch (err: any) {
      const msg = err?.message || 'Namba ya NIDA lazima iwe na tarakimu 20';
      setPhoneCollisionMsg(msg);
      toast.error(msg);
      return;
    }

    if (!formData.email || !formData.email.includes('@') || formData.email.length < 5) {
      toast.error('Tafadhali weka barua pepe sahihi.');
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      toast.error(t('passwords_dont_match'));
      return;
    }

    if (!/^\d{4}$/.test(facePin)) {
      toast.error('Weka PIN ya siri ya tarakimu 4 kwa ajili ya miamala ya PapoPay.');
      return;
    }

    const hasFace = Boolean(capturedFaceData?.descriptor?.length === 128);
    const hasPalm = Boolean(capturedPalmData?.descriptor?.length === 96);
    const hasCapturedBio = hasFace || hasPalm;
    if (bioMethod !== 'wakala_assist') {
      if (!hasFace) {
        setBioMethod('face');
        toast.error('Tafadhali sajili Uso wako kwanza, kisha Kiganja.');
        return;
      }
      if (!hasPalm) {
        setBioMethod('palm');
        toast.error('Uso umekamilika ✓ Sasa tafadhali skani Kiganja (Palm Pay) kukamilisha usajili.');
        return;
      }
    }
    if (bioMethod === 'wakala_assist' && !wakalaAssistAck) {
      toast.error('Thibitisha kuwa utatembelea Wakala wa PapoPay kusajili Uso/Kiganja kabla huduma zifunguke.');
      return;
    }

    isSubmittingRef.current = true;
    setLoading(true);
    let createdCred: any = null;
    try {
      // Pre-check Phone + NIDA + Face + Palm BEFORE creating any account
      const checkRes = await fetchWithRetry(
        '/api/auth/check-registration',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: canonicalPhone,
            nidaNumber: cleanNida,
            ...(hasFace && capturedFaceData ? { faceDescriptor: capturedFaceData.descriptor } : {}),
            ...(hasPalm && capturedPalmData
              ? { palmDescriptor: capturedPalmData.descriptor, palmHandedness: capturedPalmData.handedness }
              : {}),
          }),
        },
        {
          retries: 2,
          timeoutMs: 12000,
          retryUnsafe: true,
          onRetry: (attempt) => {
            if (attempt === 1) {
              toast.info('Mtandao uko polepole, tunajaribu kuhakiki tena...');
            }
          },
        }
      ).catch((err) => {
        throw new Error(formatNetworkErrorSw(err, 'Mtandao umekatika wakati wa kuhakiki usajili.'));
      });
      const checkJson = await checkRes.json().catch(() => ({}));
      if (!checkRes.ok) {
        const msg = String(checkJson?.message || checkJson?.error || 'Taarifa za usajili si sahihi.');
        setPhoneCollisionMsg(msg);
        toast.error(msg, { duration: 7000 });
        setLoading(false);
        return;
      }
      if (checkJson?.phoneExists && checkJson?.nidaExists) {
        const msg = 'Namba ya simu na namba ya NIDA zimeshasajiliwa';
        setPhoneCollisionMsg(msg);
        toast.error(msg, { duration: 7000 });
        setLoading(false);
        return;
      }
      if (checkJson?.phoneExists) {
        const msg = 'Namba ya simu imeshasajiliwa';
        setPhoneCollisionMsg(msg);
        toast.error(msg, { duration: 7000 });
        setLoading(false);
        return;
      }
      if (checkJson?.nidaExists) {
        const msg = 'Namba ya NIDA imeshasajiliwa';
        setPhoneCollisionMsg(msg);
        toast.error(msg, { duration: 7000 });
        setLoading(false);
        return;
      }
      if (checkJson?.biometricExists) {
        const bioMsg =
          String(checkJson.message || '') ||
          'Uso au kiganja hiki tayari kimesajiliwa kwenye akaunti nyingine ya PapoPay! Tafadhali ingia (Login).';
        setDuplicateBioMsg(bioMsg);
        setDuplicateBioHint(checkJson.maskedHint ? String(checkJson.maskedHint) : null);
        toast.error(bioMsg, { duration: 7000 });
        setLoading(false);
        return;
      }

      const faceEmbeddingId = hasFace ? `EMB-TZ-${Date.now()}` : '';
      const palmEmbeddingId = hasPalm ? `PALM-TZ-${Date.now()}` : '';

      // Create Auth account ONLY at the very end, with minimal safe profile (NO protected biometric fields)
      const extraPayload: any = {
        fullName: formData.fullName.trim(),
        phoneNumber: canonicalPhone,
        phone: canonicalPhone,
        normalizedPhone: canonicalPhone,
        nidaNumber: cleanNida,
        gender: formData.gender,
        walletActivated: false,
        activationDepositedTotalTzs: 0,
        walletBalance: 0,
      };

      const cred = await signUp(formData.email.trim(), formData.password, 'customer', extraPayload, {
        beforeProfileWrite: async (userCred: any) => {
          const idToken = userCred?.user ? await userCred.user.getIdToken().catch(() => '') : '';
          if (!userCred?.user?.uid || !idToken) {
            throw new Error('Imeshindwa kuthibitisha akaunti mpya. Tafadhali jaribu tena.');
          }

          // Single atomic server transaction: locks simu/{255...}, nida/{20-digits}, writes PIN hash + face + palm
          const finalizeRes = await fetchWithRetry(
            '/api/auth/finalize-registration',
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                name: formData.fullName.trim(),
                email: formData.email.trim().toLowerCase(),
                gender: formData.gender,
                phone: canonicalPhone,
                nidaNumber: cleanNida,
                pin: facePin,
                dailyLimit: 500000,
                ...(hasFace && capturedFaceData
                  ? {
                      faceEmbeddingId,
                      facePhotoUrl: capturedFaceData.photoUrl,
                      faceDescriptor: capturedFaceData.descriptor,
                      faceTemplates: capturedFaceData.templates,
                      biometricProfile: {
                        qualityScore: 92,
                        livenessVerified: Boolean(capturedFaceData.templates && capturedFaceData.templates.length >= 4),
                        capturedStages: capturedFaceData.templates.map((t) => t.label),
                        modelVersion: 'resnet34-68lm-v2',
                      },
                    }
                  : {}),
                ...(hasPalm && capturedPalmData
                  ? {
                      palmEmbeddingId,
                      palmPhotoUrl: capturedPalmData.photoUrl,
                      palmDescriptor: capturedPalmData.descriptor,
                      palmHandedness: capturedPalmData.handedness,
                    }
                  : {}),
              }),
            },
            { retries: 1, timeoutMs: 15000, retryUnsafe: true }
          );
          const finalizeJson = await finalizeRes.json().catch(() => ({}));
          if (!finalizeRes.ok || !finalizeJson?.ok) {
            const errMsg = String(
              finalizeJson?.error || finalizeJson?.message || 'Imeshindwa kuhifadhi usajili kwa usalama (transaction imesimamishwa).'
            );
            if (finalizeJson?.phoneExists || finalizeJson?.nidaExists) {
              setPhoneCollisionMsg(errMsg);
            }
            throw new Error(errMsg);
          }

          return {
            ...(hasFace && capturedFaceData?.photoUrl ? { facePhotoUrl: capturedFaceData.photoUrl } : {}),
            ...(hasPalm && capturedPalmData?.photoUrl ? { palmPhotoUrl: capturedPalmData.photoUrl } : {}),
          };
        },
      });
      createdCred = null;

      try {
        localStorage.setItem(
          'papopay_registered_face',
          JSON.stringify({
            id: cred.user.uid,
            uid: cred.user.uid,
            isEnrolled: hasFace,
            hasFaceEnrolled: hasFace,
            hasPalmEnrolled: hasPalm,
            name: formData.fullName.trim(),
            phone: canonicalPhone,
            normalizedPhone: canonicalPhone,
            nidaNumber: cleanNida,
          })
        );
      } catch {}

      toast.success(
        hasCapturedBio
          ? 'Akaunti, Uso na Kiganja vimesajiliwa! Hatua ya mwisho: Weka TZS 10,500+ kuwasha pochi.'
          : 'Akaunti imefunguliwa! Tembelea Wakala kusajili Uso/Kiganja na uweke TZS 10,500+.',
        { duration: 6000 }
      );

      navigate('/papopay?activate=1');
    } catch (error: any) {
      if (createdCred?.user) {
        try {
          await createdCred.user.delete();
        } catch {}
        createdCred = null;
      }
      console.error('Registration error:', error);
      const errorCode = error.code || '';
      const errorMessage = error.message || '';

      if (errorCode === 'auth/operation-not-allowed') {
        toast.error(t('auth_disabled_instructions'), { duration: 8000 });
      } else if (errorCode === 'auth/email-already-in-use' || errorMessage.includes('email-already-in-use')) {
        toast.error(t('email_already_exists'));
      } else if (errorCode === 'auth/weak-password') {
        toast.error(t('weak_password_error'));
      } else if (errorCode === 'auth/invalid-email') {
        toast.error(t('invalid_email_error'));
      } else {
        toast.error(errorMessage || t('signup_failed'));
      }
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      wide
      accent="orange"
      title="Fungua Akaunti"
      subtitle="Namba 1 = Akaunti 1 · NIDA Lazima · Uso au Kiganja"
      topLink={{ to: '/login', label: 'Ingia' }}
      highlights={[
        {
          icon: <CreditCard className="w-4 h-4 text-amber-400" />,
          title: 'NIDA & Usalama wa Akaunti',
          desc: 'Namba ya NIDA ni lazima mara ya kwanza, na namba 1 ya simu hutengeneza akaunti 1 pekee.',
          iconBg: 'bg-amber-500/15 border-amber-500/25',
        },
        {
          icon: <ScanFace className="w-4 h-4 text-cyan-400" />,
          title: 'Uso au Kiganja (Lazima)',
          desc: 'Chagua Uso (Face ID), Kiganja (Palm Pay) ikiwa kamera ya uso ni hafifu, au kamilisha kwa Wakala.',
          iconBg: 'bg-cyan-500/15 border-cyan-500/25',
        },
        {
          icon: <Wallet className="w-4 h-4 text-emerald-400" />,
          title: 'Kuwasha Pochi (TZS 10,500+)',
          desc: 'Baada ya kusajili, weka kuanzia TZS 10,500 kwa USSD Push, Wakala, au Lipa Namba 5656565 kufungua huduma zote.',
          iconBg: 'bg-emerald-500/15 border-emerald-500/25',
        },
      ]}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-300 block">
            Jina Kamili <span className="text-rose-400">*</span>
          </label>
          <div className="relative">
            <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <Input
              required
              placeholder="Mfano: Juma Hassan"
              className="pl-10 h-12 bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-xl"
              value={formData.fullName}
              onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Barua Pepe <span className="text-rose-400">*</span>
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="email"
                required
                placeholder="jina@papohapo.co.tz"
                className="pl-10 h-12 bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-xl"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Namba ya Simu (1 Namba = 1 Akaunti) <span className="text-rose-400">*</span>
            </label>
            <div className="relative">
              <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="tel"
                required
                placeholder="0754 000 000"
                className="pl-10 h-12 bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-xl tabular-nums"
                value={formData.phone}
                onChange={(e) => {
                  setPhoneCollisionMsg(null);
                  setFormData({ ...formData, phone: e.target.value });
                }}
              />
            </div>
          </div>
        </div>

        {phoneCollisionMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{phoneCollisionMsg}</span>
            </div>
            <Link
              to="/login"
              className="px-3 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs shrink-0"
            >
              Ingia (Login)
            </Link>
          </div>
        )}

        {/* Mandatory NIDA Number */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-zinc-300 block">
              Namba ya NIDA (Tarakimu 20) <span className="text-rose-400">*</span>
            </label>
            <span
              className={`text-[11px] font-mono font-bold tabular-nums ${
                formData.nidaNumber.replace(/\D/g, '').length === 20 ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {formData.nidaNumber.replace(/\D/g, '').length}/20
            </span>
          </div>
          <div className="relative">
            <CreditCard className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <Input
              required
              inputMode="numeric"
              maxLength={24}
              placeholder="Weka tarakimu 20 za NIDA"
              className="pl-10 h-12 bg-[#14151a] border border-white/10 text-white font-mono tabular-nums placeholder:font-sans placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-xl"
              value={formData.nidaNumber}
              onChange={(e) =>
                setFormData({ ...formData, nidaNumber: e.target.value.replace(/\D/g, '').slice(0, 20) })
              }
            />
          </div>
        </div>

        {/* Gender Selection */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-300 block">
            Jinsia <span className="text-rose-400">*</span>
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setFormData({ ...formData, gender: 'male' })}
              className={`min-h-[46px] rounded-xl border flex items-center justify-center gap-2 font-semibold text-sm transition-all cursor-pointer ${
                formData.gender === 'male'
                  ? 'bg-orange-500/15 border-orange-500 text-orange-200'
                  : 'bg-[#14151a] border-white/10 text-zinc-400 hover:border-white/25 hover:text-zinc-200'
              }`}
            >
              <span>Mwanaume</span>
            </button>

            <button
              type="button"
              onClick={() => setFormData({ ...formData, gender: 'female' })}
              className={`min-h-[46px] rounded-xl border flex items-center justify-center gap-2 font-semibold text-sm transition-all cursor-pointer ${
                formData.gender === 'female'
                  ? 'bg-orange-500/15 border-orange-500 text-orange-200'
                  : 'bg-[#14151a] border-white/10 text-zinc-400 hover:border-white/25 hover:text-zinc-200'
              }`}
            >
              <span>Mwanamke</span>
            </button>
          </div>
        </div>

        {/* Mandatory Biometric Enrollment Section (Hairline-separated instead of nested card-in-card) */}
        <div className="pt-4 mt-2 border-t border-white/[0.08] space-y-3.5">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/25 text-cyan-400 flex items-center justify-center shrink-0">
              {bioMethod === 'palm' ? (
                <Hand className="w-4 h-4 text-teal-300" />
              ) : bioMethod === 'wakala_assist' ? (
                <MapPin className="w-4 h-4 text-amber-400" />
              ) : (
                <ScanFace className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-white leading-tight">Sajili Uso au Kiganja</h4>
                <span className="text-[11px] font-semibold text-emerald-400 shrink-0">Lazima</span>
              </div>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                Chagua Uso (Face ID), Kiganja (Palm Pay) kwenye mwanga mdogo, au kamilisha kwa Wakala.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                setBioMethod('face');
                setCameraError(null);
                resetFaceLiveness();
                stopCamera();
                if (capturedMode !== 'face') {
                  setCapturedPhoto(null);
                  setCapturedDescriptor(null);
                  setCapturedFaceTemplates(null);
                  setCapturedMode(null);
                }
              }}
              className={`px-2.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-center min-h-[54px] ${
                bioMethod === 'face'
                  ? 'bg-cyan-500/15 border-cyan-400 text-cyan-100'
                  : 'bg-[#14151a] border-white/10 text-zinc-400 hover:border-white/25'
              }`}
            >
              <span className="text-xs font-bold flex items-center gap-1.5 text-white whitespace-nowrap">
                <ScanFace className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>Uso</span>
              </span>
              <span className="text-[10px] text-zinc-400 mt-0.5 truncate">Face ID</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setBioMethod('palm');
                setCameraError(null);
                resetFaceLiveness();
                stopCamera();
                if (capturedMode !== 'palm') {
                  setCapturedPhoto(null);
                  setCapturedDescriptor(null);
                  setCapturedFaceTemplates(null);
                  setCapturedMode(null);
                }
              }}
              className={`px-2.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-center min-h-[54px] ${
                bioMethod === 'palm'
                  ? 'bg-teal-500/15 border-teal-400 text-teal-100'
                  : 'bg-[#14151a] border-white/10 text-zinc-400 hover:border-white/25'
              }`}
            >
              <span className="text-xs font-bold flex items-center gap-1.5 text-white whitespace-nowrap">
                <Hand className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                <span>Kiganja</span>
              </span>
              <span className="text-[10px] text-zinc-400 mt-0.5 truncate">Palm Pay</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setBioMethod('wakala_assist');
                setCameraError(null);
                resetFaceLiveness();
                stopCamera();
              }}
              className={`px-2.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-center min-h-[54px] ${
                bioMethod === 'wakala_assist'
                  ? 'bg-amber-500/15 border-amber-500/70 text-amber-100'
                  : 'bg-[#14151a] border-white/10 text-zinc-400 hover:border-white/25'
              }`}
            >
              <span className="text-xs font-bold flex items-center gap-1.5 text-white whitespace-nowrap">
                <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Wakala</span>
              </span>
              <span className="text-[10px] text-zinc-400 mt-0.5 truncate">Karibu nawe</span>
            </button>
          </div>

            <AnimatePresence mode="wait">
              {bioMethod !== 'wakala_assist' ? (
                <motion.div
                  key={bioMethod}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="space-y-3 pt-1"
                >
                  {capturedPhoto && capturedMode === bioMethod ? (
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative w-14 h-14 rounded-2xl overflow-hidden border-2 border-emerald-400 shrink-0">
                          <img src={capturedPhoto} alt="Captured Biometric" className="w-full h-full object-cover" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-emerald-200 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>
                              {bioMethod === 'palm'
                                ? 'Kiganja Kimenaswa (Uso Mpya ✓)'
                                : 'Uso & Uhai (5/5) Vimenaswa ✓'}
                            </span>
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                            Imethibitishwa kuwa mpya • Tayari kwa PapoPay
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleRetake}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#26272e] hover:bg-[#31333c] border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Piga Upya</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {isCameraActive ? (
                        <div className="space-y-2.5">
                          {/* Live Viewfinder with Real 68-Landmark Face Mesh / Palm Overlay */}
                          <div
                            className={`transition-all rounded-2xl ${
                              screenLightOn && cameraFacing === 'user'
                                ? 'p-3 bg-white shadow-[0_0_90px_28px_rgba(255,255,255,0.9)]'
                                : ''
                            }`}
                          >
                          <div
                            className={`relative w-full aspect-[4/3] min-h-[250px] max-h-[310px] rounded-2xl overflow-hidden bg-zinc-950 border-2 transition-all ${
                              duplicateBioMsg
                                ? 'border-rose-500'
                                : screenLightOn && cameraFacing === 'user'
                                ? 'border-white'
                                : bioMethod === 'palm'
                                ? palmTrackInfo?.detected && palmTrackInfo?.isPalmFacing
                                  ? 'border-emerald-400/80'
                                  : 'border-teal-500/40'
                                : faceTrackInfo?.detected && faceTrackInfo?.qualityOk
                                ? 'border-emerald-400/80'
                                : 'border-cyan-500/40'
                            }`}
                          >
                            <video
                              ref={videoRef}
                              playsInline
                              muted
                              autoPlay
                              onLoadedMetadata={() => {
                                if (videoRef.current && videoRef.current.videoWidth > 0) {
                                  setIsVideoReady(true);
                                }
                              }}
                              onPlaying={() => setIsVideoReady(true)}
                              className={`w-full h-full object-cover ${cameraFacing === 'user' ? '-scale-x-100' : ''}`}
                            />

                            {bioMethod === 'face' ? (
                              <BiometricFaceCanvas
                                videoRef={videoRef}
                                isVideoActive={isVideoReady}
                                mirrored={cameraFacing === 'user'}
                                phase={
                                  duplicateBioMsg
                                    ? 'unregistered'
                                    : SIGNUP_FACE_STAGES[faceStageIdx]?.id === 'blink'
                                    ? 'blink_detect'
                                    : SIGNUP_FACE_STAGES[faceStageIdx]?.id === 'smile'
                                    ? 'smile_confirm'
                                    : SIGNUP_FACE_STAGES[faceStageIdx]?.id === 'turn_right'
                                    ? 'turn_right'
                                    : SIGNUP_FACE_STAGES[faceStageIdx]?.id === 'turn_left'
                                    ? 'turn_left'
                                    : 'align_center'
                                }
                                isUnregistered={Boolean(duplicateBioMsg)}
                                hudMode="mesh"
                                onFaceTracked={handleFaceTracked}
                              />
                            ) : (
                              <BiometricPalmCanvas
                                videoRef={videoRef}
                                isVideoActive={isVideoReady}
                                mirrored={cameraFacing === 'user'}
                                onPalmTracked={handlePalmTracked}
                              />
                            )}

                            {!isVideoReady && (
                              <div className="absolute inset-0 bg-zinc-950/85 flex flex-col items-center justify-center gap-2 z-20">
                                <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
                                <span className="text-[11px] font-medium text-zinc-300">
                                  Inawasha kamera na AI ya utambuzi...
                                </span>
                              </div>
                            )}

                            {/* Top Camera Controls */}
                            <div className="absolute top-2 inset-x-2 z-20 flex items-center justify-between gap-1.5">
                              <button
                                type="button"
                                onClick={handleToggleCameraFacing}
                                className="h-8 px-2 rounded-full bg-black/75 hover:bg-black text-white text-[10px] font-semibold flex items-center gap-1 border border-white/15 shrink-0 cursor-pointer"
                              >
                                <SwitchCamera className="w-3.5 h-3.5 text-cyan-400" />
                                <span>{cameraFacing === 'user' ? 'Mbele' : 'Nyuma'}</span>
                              </button>

                              {/* Live Detection & Registration Status Pill */}
                              <div
                                className={`min-w-0 flex-1 text-center px-2 py-1 rounded-full text-[9px] sm:text-[10px] font-mono font-bold border truncate ${
                                  duplicateBioMsg || faceRegistryStatus === 'registered'
                                    ? 'bg-rose-950/90 text-rose-200 border-rose-400/50'
                                    : cameraError
                                    ? 'bg-rose-950/95 text-rose-200 border-rose-400/70'
                                    : isCheckingDuplicateBio || faceRegistryStatus === 'checking'
                                    ? 'bg-cyan-950/90 text-cyan-200 border-cyan-400/40'
                                    : faceRegistryStatus === 'new'
                                    ? 'bg-emerald-950/90 text-emerald-300 border-emerald-400/50'
                                    : bioMethod === 'palm'
                                    ? palmTrackInfo?.detected && palmTrackInfo?.isPalmFacing
                                      ? 'bg-emerald-950/90 text-emerald-300 border-emerald-400/40'
                                      : 'bg-black/80 text-amber-300 border-amber-400/35'
                                    : faceTrackInfo?.detected
                                    ? faceTrackInfo.qualityOk
                                      ? 'bg-emerald-950/90 text-emerald-300 border-emerald-400/40'
                                      : 'bg-amber-950/90 text-amber-200 border-amber-400/40'
                                    : 'bg-black/80 text-amber-300 border-white/15'
                                }`}
                              >
                                {duplicateBioMsg || faceRegistryStatus === 'registered'
                                  ? 'TAYARI UMESAJILIWA!'
                                  : cameraError
                                  ? `KOSA: ${cameraError}`
                                  : isCheckingDuplicateBio || faceRegistryStatus === 'checking'
                                  ? 'INAKAGUA USAJILI...'
                                  : faceRegistryStatus === 'new'
                                  ? 'USO MPYA • TAYARI KUSAJILI ✓'
                                  : bioMethod === 'palm'
                                  ? palmTrackInfo?.detected
                                    ? palmTrackInfo.isPalmFacing
                                      ? `KIGANJA SAWA • ${palmTrackInfo.confidence}%`
                                      : 'ONYESHA NDANI YA KIGANJA'
                                    : 'WEKA KIGANJA WAZI'
                                  : faceTrackInfo?.detected
                                  ? faceTrackInfo.qualityOk
                                    ? `USO UMEONEKANA ✓`
                                    : faceTrackInfo.qualityHint.toUpperCase()
                                  : 'TAFUTA USO...'}
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {cameraFacing === 'user' && (
                                  <button
                                    type="button"
                                    onClick={() => setScreenLightOn((v) => !v)}
                                    aria-label="Mwanga wa skrini"
                                    title="Washa mwanga wa skrini kumulika uso"
                                    className={`w-8 h-8 rounded-full flex items-center justify-center border border-white/15 cursor-pointer ${
                                      screenLightOn ? 'bg-white text-zinc-950' : 'bg-black/75 text-amber-300'
                                    }`}
                                  >
                                    <Sun className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setSoundEnabled((v) => !v)}
                                  aria-label={soundEnabled ? 'Zima sauti' : 'Washa sauti'}
                                  className="w-8 h-8 rounded-full bg-black/75 hover:bg-black text-white flex items-center justify-center border border-white/15 cursor-pointer"
                                >
                                  {soundEnabled ? (
                                    <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                                  ) : (
                                    <VolumeX className="w-3.5 h-3.5 text-zinc-400" />
                                  )}
                                </button>
                                {torchSupported && cameraFacing === 'environment' && (
                                  <button
                                    type="button"
                                    onClick={handleToggleTorch}
                                    aria-label="Washa tochi"
                                    className={`w-8 h-8 rounded-full flex items-center justify-center border border-white/15 cursor-pointer ${
                                      torchEnabled ? 'bg-amber-400 text-zinc-950' : 'bg-black/75 text-white'
                                    }`}
                                  >
                                    <Flashlight className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setScreenLightOn(false);
                                    stopCamera();
                                  }}
                                  aria-label="Funga kamera"
                                  className="w-8 h-8 rounded-full bg-black/75 hover:bg-black text-white flex items-center justify-center border border-white/15 cursor-pointer"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            </div>

                            {/* Low-light quick fill-light helper pill when no face detected yet on front camera */}
                            {isVideoReady &&
                              cameraFacing === 'user' &&
                              !screenLightOn &&
                              !faceTrackInfo?.detected && (
                                <button
                                  type="button"
                                  onClick={() => setScreenLightOn(true)}
                                  className="absolute bottom-7 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-white/95 hover:bg-white text-zinc-950 text-[10px] font-extrabold flex items-center gap-1.5 shadow-lg cursor-pointer whitespace-nowrap"
                                >
                                  <Sun className="w-3.5 h-3.5 text-amber-500" />
                                  <span>Giza? Washa Mwanga wa Skrini</span>
                                </button>
                              )}
                          </div>
                          </div>

                          {/* Immediate Duplicate Alert Right Under Viewfinder (Above Action Buttons) */}
                          {duplicateBioMsg && (
                            <div className="p-3.5 rounded-xl bg-rose-500/20 border-2 border-rose-500/60 text-xs text-rose-100 space-y-2.5 shadow-lg shadow-rose-950/40">
                              <div className="flex items-start gap-2">
                                <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                                <div className="space-y-1">
                                  <p className="font-extrabold text-rose-200">{duplicateBioMsg}</p>
                                  {duplicateBioHint && (
                                    <p className="text-[11px] text-rose-200/90 font-mono">
                                      Akaunti inayolingana: {duplicateBioHint}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <Link
                                  to="/login"
                                  className="px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold text-[11px]"
                                >
                                  Ingia Kwenye Akaunti (Login)
                                </Link>
                                <button
                                  type="button"
                                  onClick={resetFaceLiveness}
                                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold text-[11px] cursor-pointer"
                                >
                                  Kagua Uso Mwingine
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Immediate Camera / AI / Network Error Banner Right Under Viewfinder */}
                          {cameraError && !duplicateBioMsg && (
                            <div className="p-3 rounded-xl bg-rose-950/75 border-2 border-rose-500/60 text-xs text-rose-100 space-y-2 shadow-lg shadow-rose-950/40">
                              <div className="flex items-start gap-2">
                                <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <p className="font-extrabold text-rose-200 text-[11px] uppercase tracking-wide">
                                    Kuna Tatizo Kwenye Kamera / Ukaguzi
                                  </p>
                                  <p className="font-medium text-rose-100 leading-snug">{cameraError}</p>
                                </div>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCameraError(null);
                                    resetFaceLiveness();
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold text-[11px] cursor-pointer"
                                >
                                  Jaribu Tena
                                </button>
                                {bioMethod === 'face' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setBioMethod('palm');
                                      setCameraError(null);
                                      resetFaceLiveness();
                                      stopCamera();
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-zinc-950 font-bold text-[11px] cursor-pointer"
                                  >
                                    Tumia Kiganja
                                  </button>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Guided 5-Stage Liveness & Registration Status Card (Face Mode) */}
                          {bioMethod === 'face' && !duplicateBioMsg && (
                            <div className="p-3 rounded-xl bg-cyan-950/35 border border-cyan-500/30 space-y-2.5">
                              {/* Real-time Face Recognition + DB Registration Status Row */}
                              <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                                <div className="px-2 py-1.5 rounded-lg bg-black/35 border border-white/10 flex items-center justify-between gap-1 min-w-0">
                                  <span className="text-zinc-400 shrink-0">Uso:</span>
                                  <span
                                    className={`font-bold truncate ${
                                      faceTrackInfo?.detected ? 'text-emerald-300' : 'text-amber-300'
                                    }`}
                                  >
                                    {faceTrackInfo?.detected ? 'Umepatikana ✓' : 'Inatafuta...'}
                                  </span>
                                </div>
                                <div className="px-2 py-1.5 rounded-lg bg-black/35 border border-white/10 flex items-center justify-between gap-1 min-w-0">
                                  <span className="text-zinc-400 shrink-0">Usajili:</span>
                                  <span
                                    className={`font-bold truncate ${
                                      faceRegistryStatus === 'new'
                                        ? 'text-emerald-300'
                                        : faceRegistryStatus === 'checking'
                                        ? 'text-cyan-300'
                                        : 'text-zinc-300'
                                    }`}
                                  >
                                    {faceRegistryStatus === 'new'
                                      ? 'Uso Mpya ✓'
                                      : faceRegistryStatus === 'checking'
                                      ? 'Inakagua...'
                                      : 'Unasubiri uso'}
                                  </span>
                                </div>
                              </div>

                              {/* Progress Stepper (Crisp short labels that never clip or overlap) */}
                              <div className="grid grid-cols-5 gap-1">
                                {SIGNUP_FACE_STAGES.map((st, idx) => {
                                  const done = idx < faceStageIdx;
                                  const active = idx === faceStageIdx;
                                  return (
                                    <div
                                      key={st.id}
                                      className={`px-1 py-1 rounded-lg text-center text-[9px] sm:text-[10px] font-bold border transition-all truncate overflow-hidden ${
                                        done
                                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                                          : active
                                          ? 'bg-cyan-500/25 border-cyan-400 text-white'
                                          : 'bg-black/30 border-white/10 text-zinc-500'
                                      }`}
                                    >
                                      {done ? `✓ ${st.short}` : st.short}
                                    </div>
                                  );
                                })}
                              </div>

                              {/* Current Active Instruction */}
                              {(() => {
                                const activeStage = SIGNUP_FACE_STAGES[faceStageIdx] || SIGNUP_FACE_STAGES[0];
                                return (
                                  <div className="flex items-center justify-between gap-2.5">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 flex items-center justify-center shrink-0">
                                        {activeStage.id === 'blink' ? (
                                          <Eye className="w-4 h-4 animate-pulse" />
                                        ) : activeStage.id === 'smile' ? (
                                          <Smile className="w-4 h-4 animate-bounce" />
                                        ) : activeStage.id === 'turn_right' ? (
                                          <ArrowRight className="w-4 h-4 animate-pulse" />
                                        ) : activeStage.id === 'turn_left' ? (
                                          <ArrowLeft className="w-4 h-4 animate-pulse" />
                                        ) : (
                                          <ScanFace className="w-4 h-4" />
                                        )}
                                      </div>
                                      <div className="min-w-0">
                                        <p className="text-xs font-extrabold text-white leading-tight">
                                          {activeStage.title}
                                        </p>
                                        <p className="text-[11px] text-cyan-200 leading-snug mt-0.5">
                                          {activeStage.instruction}
                                        </p>
                                      </div>
                                    </div>

                                    {faceTrackInfo?.detected && (
                                      <div className="text-right font-mono text-[10px] text-zinc-300 shrink-0">
                                        {activeStage.id === 'turn_right' || activeStage.id === 'turn_left' ? (
                                          <span>Pembe: {faceTrackInfo.headYaw}°</span>
                                        ) : activeStage.id === 'smile' ? (
                                          <span>Tabasamu: {Math.round(faceTrackInfo.smileScore * 100)}%</span>
                                        ) : activeStage.id === 'blink' ? (
                                          <span>Macho: {faceTrackInfo.ear.toFixed(2)}</span>
                                        ) : (
                                          <span>Mwanga: {faceTrackInfo.brightness}%</span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                              {(() => {
                                if (!faceTrackInfo?.detected) {
                                  return (
                                    <p className="mt-2 rounded-lg bg-zinc-900/70 border border-white/10 px-2.5 py-1.5 text-[11px] text-zinc-300">
                                      Weka uso wako katikati ya fremu na hakikisha kuna mwanga wa kutosha.
                                    </p>
                                  );
                                }
                                if (faceTrackInfo.brightness < 35) {
                                  return (
                                    <p className="mt-2 rounded-lg bg-amber-500/15 border border-amber-400/35 px-2.5 py-1.5 text-[11px] text-amber-200 font-medium">
                                      Mwanga hafifu ({faceTrackInfo.brightness}%) — sogea karibu na dirisha au taa ili uso uonekane vizuri.
                                    </p>
                                  );
                                }
                                if (faceTrackInfo.brightness > 92) {
                                  return (
                                    <p className="mt-2 rounded-lg bg-amber-500/15 border border-amber-400/35 px-2.5 py-1.5 text-[11px] text-amber-200 font-medium">
                                      Mwanga mkali sana — epuka jua au taa inayomulika moja kwa moja usoni.
                                    </p>
                                  );
                                }
                                if (!faceTrackInfo.qualityOk && faceTrackInfo.qualityHint) {
                                  return (
                                    <p className="mt-2 rounded-lg bg-cyan-500/15 border border-cyan-400/35 px-2.5 py-1.5 text-[11px] text-cyan-200 font-medium">
                                      Kidokezo: {faceTrackInfo.qualityHint}
                                    </p>
                                  );
                                }
                                return (
                                  <p className="mt-2 rounded-lg bg-emerald-500/15 border border-emerald-400/35 px-2.5 py-1.5 text-[11px] text-emerald-200 font-medium">
                                    Mwanga &amp; ubora ni mzuri ({faceTrackInfo.brightness}%) — tulia kidogo.
                                  </p>
                                );
                              })()}
                            </div>
                          )}

                          {/* Capture & Upload Controls Below Viewfinder */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <button
                              type="button"
                              disabled={isExtractingBio || !isVideoReady || Boolean(duplicateBioMsg)}
                              onClick={handleCaptureBiometric}
                              className={`sm:col-span-2 w-full min-h-[44px] py-2.5 px-4 rounded-xl ${
                                bioMethod === 'palm'
                                  ? 'bg-teal-400 hover:bg-teal-300'
                                  : 'bg-cyan-500 hover:bg-cyan-400'
                              } disabled:opacity-60 text-zinc-950 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer`}
                            >
                              {isExtractingBio || isCheckingDuplicateBio ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Camera className="w-4 h-4" />
                              )}
                              <span>
                                {isCheckingDuplicateBio
                                  ? 'Inakagua Kama Umesajiliwa...'
                                  : isExtractingBio
                                  ? 'Inachanganua...'
                                  : !isVideoReady
                                  ? 'Subiri Kamera Iwake...'
                                  : bioMethod === 'palm'
                                  ? 'Nasa Kiganja Sasa'
                                  : faceStageIdx === 0
                                  ? 'Piga & Kagua Uso Sasa'
                                  : `Thibitisha Hatua ${faceStageIdx + 1}/5`}
                              </span>
                            </button>

                            {bioMethod === 'face' && (faceStageIdx > 0 || duplicateBioMsg) ? (
                              <button
                                type="button"
                                disabled={isExtractingBio}
                                onClick={resetFaceLiveness}
                                className="w-full min-h-[44px] py-2.5 px-3 rounded-xl bg-[#26272e] hover:bg-[#30323b] border border-white/10 text-zinc-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <RefreshCw className="w-4 h-4" />
                                <span>Anza Upya</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isExtractingBio}
                                onClick={() => fileInputRef.current?.click()}
                                className="w-full min-h-[44px] py-2.5 px-3 rounded-xl bg-[#26272e] hover:bg-[#30323b] border border-white/10 text-zinc-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Upload className="w-4 h-4" />
                                <span>Pakia Picha</span>
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            disabled={isExtractingBio || isOpeningCamera}
                            onMouseEnter={() =>
                              void (bioMethod === 'palm' ? prefetchPalmModels(true) : prefetchFaceModels(true))
                            }
                            onTouchStart={() =>
                              void (bioMethod === 'palm' ? prefetchPalmModels(true) : prefetchFaceModels(true))
                            }
                            onFocus={() =>
                              void (bioMethod === 'palm' ? prefetchPalmModels(true) : prefetchFaceModels(true))
                            }
                            onClick={() => startCamera(bioMethod)}
                            className={`min-h-[46px] py-2.5 px-3 rounded-xl ${
                              bioMethod === 'palm'
                                ? 'bg-teal-400 hover:bg-teal-300'
                                : 'bg-cyan-500 hover:bg-cyan-400'
                            } disabled:opacity-60 text-zinc-950 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer`}
                          >
                            {isOpeningCamera ? (
                              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                            ) : (
                              <Camera className="w-4 h-4 shrink-0" />
                            )}
                            <span>
                              {isOpeningCamera
                                ? 'Inawasha...'
                                : bioMethod === 'palm'
                                ? 'Kamera Kiganja'
                                : 'Kamera ya Uso'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={isExtractingBio}
                            onClick={() => fileInputRef.current?.click()}
                            className="min-h-[46px] py-2.5 px-3 rounded-xl bg-[#14151a] hover:bg-[#23252f] border border-white/10 text-zinc-200 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                          >
                            {isExtractingBio ? (
                              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                            ) : (
                              <Upload className="w-4 h-4 shrink-0" />
                            )}
                            <span>{isExtractingBio ? 'Inahakiki...' : 'Pakia Picha'}</span>
                          </button>
                        </div>
                      )}

                      {duplicateBioMsg && !isCameraActive && (
                        <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/45 text-xs text-rose-100 space-y-2.5">
                          <div className="flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                            <div className="space-y-1">
                              <p className="font-bold text-rose-200">{duplicateBioMsg}</p>
                              {duplicateBioHint && (
                                <p className="text-[11px] text-rose-300/90 font-mono">
                                  Akaunti inayolingana: {duplicateBioHint}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Link
                              to="/login"
                              className="px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold text-[11px]"
                            >
                              Ingia Kwenye Akaunti (Login)
                            </Link>
                            <button
                              type="button"
                              onClick={resetFaceLiveness}
                              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold text-[11px] cursor-pointer"
                            >
                              Jaribu Tena
                            </button>
                          </div>
                        </div>
                      )}

                      {cameraError && !isCameraActive && (
                        <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200 space-y-2">
                          <p className="font-medium">{cameraError}</p>
                          <div className="flex flex-wrap gap-2">
                            {bioMethod === 'face' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setBioMethod('palm');
                                  setCameraError(null);
                                  resetFaceLiveness();
                                  stopCamera();
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-zinc-950 font-bold text-[11px] cursor-pointer"
                              >
                                Tumia Kiganja (Palm Pay)
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setBioMethod('wakala_assist');
                                resetFaceLiveness();
                                stopCamera();
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 font-bold text-[11px] cursor-pointer"
                            >
                              Tembelea Wakala Aliye Karibu
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <input
                    type="file"
                    ref={fileInputRef}
                    accept="image/*"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                  <canvas ref={canvasRef} className="hidden" />
                </motion.div>
              ) : (
                <motion.div
                  key="wakala_assist"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-100 space-y-2.5"
                >
                  <div className="flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-amber-200">
                        Kamera ya simu yako ni hafifu? Usijali!
                      </p>
                      <p className="text-zinc-300 mt-0.5 leading-relaxed">
                        Unaweza kuunda akaunti sasa, kisha ukishajiunga utaona orodha ya <strong>Mawakala wa PapoPay walio karibu</strong>. Vitufe vya Tuma/Toa/Lipa vitabaki <strong>vimefungwa</strong> mpaka Wakala akusajili Uso/Kiganja na uweke kuanzia <strong>TZS 10,500+</strong>.
                      </p>
                    </div>
                  </div>
                  <label className="flex items-start gap-2 cursor-pointer text-[11px] text-zinc-200">
                    <input
                      type="checkbox"
                      checked={wakalaAssistAck}
                      onChange={(e) => setWakalaAssistAck(e.target.checked)}
                      className="mt-0.5 accent-amber-500"
                    />
                    <span>
                      Naelewa kuwa pochi yangu itabaki imefungwa mpaka nisajili Uso/Kiganja (mimi au kwa Wakala) na kuweka TZS 10,500+.
                    </span>
                  </label>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 block">
                PIN ya Siri ya PapoPay (Tarakimu 4) <span className="text-rose-400">*</span>
              </label>
              <Input
                type="password"
                required
                inputMode="numeric"
                maxLength={4}
                placeholder="Mfano: 4829"
                value={facePin}
                onChange={(e) => setFacePin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="h-12 bg-[#14151a] border border-white/10 text-white placeholder:font-sans placeholder:text-zinc-500 rounded-xl font-mono tracking-widest text-sm"
              />
            </div>
        </div>

        {/* Password & Confirm Password */}
        <div className="pt-3 border-t border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Nenosiri <span className="text-rose-400">*</span>
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="Weka nenosiri"
                className="pl-10 pr-12 h-12 bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-xl"
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Ficha nenosiri' : 'Onyesha nenosiri'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Thibitisha Nenosiri <span className="text-rose-400">*</span>
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type={showConfirmPassword ? 'text' : 'password'}
                required
                placeholder="Rudia nenosiri"
                className="pl-10 pr-12 h-12 bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-xl"
                value={formData.confirmPassword}
                onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                aria-label={showConfirmPassword ? 'Ficha nenosiri' : 'Onyesha nenosiri'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
              >
                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        <div className="pt-3">
          <Button
            type="submit"
            disabled={loading}
            className="w-full h-13 bg-gradient-to-r from-[#ff5a00] to-[#ff7b00] hover:from-[#ff6814] hover:to-[#ff8a1c] text-white rounded-xl text-xs sm:text-sm font-bold shadow-lg shadow-orange-600/25 active:scale-[0.99] transition-all cursor-pointer whitespace-nowrap"
          >
            {loading ? (
              <span className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>Inakagua &amp; Inatengeneza Akaunti...</span>
              </span>
            ) : capturedPhoto && capturedMode ? (
              `Fungua Akaunti & Hifadhi ${capturedMode === 'palm' ? 'Kiganja' : 'Uso'}`
            ) : (
              'Fungua Akaunti & Endelea'
            )}
          </Button>
        </div>

        <p className="text-center text-xs text-zinc-400 pt-3 border-t border-white/[0.08]">
          Tayari una akaunti?{' '}
          <Link to="/login" className="text-orange-400 font-semibold hover:underline">
            Ingia hapa
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}

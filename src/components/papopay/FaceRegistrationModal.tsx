import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ScanFace,
  CheckCircle2,
  AlertCircle,
  X,
  ShieldCheck,
  Camera,
  RefreshCw,
  Sparkles,
  Volume2,
  VolumeX,
  Phone,
  User,
  Check,
  Lock,
  Upload,
  Smile,
  Eye,
  SwitchCamera,
  Flashlight,
  Hand,
  CreditCard,
  MapPin,
  Sun,
  ArrowLeft,
  ArrowRight
} from 'lucide-react';
import { playPaymentChime, triggerHapticTap } from '../../utils/nfcPayment';
import { BiometricFaceCanvas, FaceTrackResult } from './BiometricFaceCanvas';
import { toast } from 'sonner';
import {
  averageDescriptors,
  ensureFaceModelsLoaded,
  euclideanDistance,
  extractFaceBiometrics,
  FaceTemplateEntry,
  matchFaceDescriptor,
  maskBiometricOwnerHint,
  normalizeTzPhone
} from '../../lib/faceBiometrics';
import {
  safishaSimu,
  safishaNida,
  KIZINGITI_USO,
} from '../../lib/registrationValidation';
import {
  loadRegisteredFaceCustomers,
  RegisteredFaceCustomer,
  saveEnrolledFaceCustomer
} from '../../lib/faceRegistry';
import {
  attachStreamToVideo,
  formatCameraPermissionErrorSw,
  openMobileCameraStream,
  setVideoTorchEnabled,
  stopMediaStream,
} from '../../lib/mobileCamera';
import { prefetchFaceModels, triggerSwModelPrecache } from '../../lib/biometricPreload';

interface FaceRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (registeredData: {
    name: string;
    phone: string;
    embeddingId: string;
    photoUrl?: string;
    faceDescriptor?: number[];
    faceTemplates?: FaceTemplateEntry[];
    pin?: string;
    customer?: RegisteredFaceCustomer;
  }) => void;
  initialName?: string;
  initialPhone?: string;
  initialNida?: string;
  hasPinSet?: boolean;
  skipPhoneIfSet?: boolean;
  onSwitchToPalm?: () => void;
  nearbyWakalas?: Array<{ businessName?: string; stationCode?: string; location?: string }>;
  uid?: string;
  enrolledByWakalaUid?: string;
  enrolledByWakalaName?: string;
  enrolledAtStationId?: string;
  setAsCurrentDeviceProfile?: boolean;
}

type Step = 'info_form' | 'camera_capture' | 'analyzing_mesh' | 'completed';

interface CaptureStageDef {
  id: 'frontal' | 'blink' | 'smile' | 'turn_right' | 'turn_left';
  title: string;
  instruction: string;
}

const CAPTURE_STAGES: CaptureStageDef[] = [
  {
    id: 'frontal',
    title: '1. Tazama Moja kwa Moja',
    instruction: 'Weka uso wako katikati kwenye mwanga mzuri'
  },
  {
    id: 'blink',
    title: '2. Pepesa Macho',
    instruction: 'Pepesa macho yako mara moja au mbili'
  },
  {
    id: 'smile',
    title: '3. Tabasamu / Cheka Kidogo',
    instruction: 'Tabasamu au cheka kidogo kuonesha uhai'
  },
  {
    id: 'turn_right',
    title: '4. Geuza Kichwa Kulia →',
    instruction: 'Geuza kichwa chako upande wa kulia kidogo'
  },
  {
    id: 'turn_left',
    title: '5. Geuza Kichwa Kushoto ←',
    instruction: 'Geuza kichwa chako upande wa kushoto kidogo'
  }
];

export const FaceRegistrationModal: React.FC<FaceRegistrationModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialName = '',
  initialPhone = '',
  initialNida = '',
  hasPinSet = false,
  skipPhoneIfSet = true,
  onSwitchToPalm,
  nearbyWakalas = [],
  uid,
  enrolledByWakalaUid,
  enrolledByWakalaName,
  enrolledAtStationId,
  setAsCurrentDeviceProfile = true
}) => {
  const [step, setStep] = useState<Step>('info_form');
  const [fullName, setFullName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone);
  const [nidaNumber, setNidaNumber] = useState(initialNida);
  const [editingPhone, setEditingPhone] = useState(false);
  const [pin, setPin] = useState('');
  const [dailyLimit, setDailyLimit] = useState<number>(250000);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [embeddingId, setEmbeddingId] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);

  // Live tracker telemetry
  const [isFaceReady, setIsFaceReady] = useState(false);
  const [liveConfidence, setLiveConfidence] = useState(0);
  const [liveLux, setLiveLux] = useState(85);
  const [liveSharpness, setLiveSharpness] = useState(65);
  const [liveDistance, setLiveDistance] = useState(45);
  const [liveQualityOk, setLiveQualityOk] = useState(false);
  const [liveQualityScore, setLiveQualityScore] = useState(0);
  const [liveQualityHint, setLiveQualityHint] = useState('Weka uso katikati ya kamera');
  const [liveSmiling, setLiveSmiling] = useState(false);
  const [liveBlinks, setLiveBlinks] = useState(0);
  const [liveYaw, setLiveYaw] = useState(0);
  const [isCameraReady, setIsCameraReady] = useState(false);

  // Guided 3-stage multi-template capture state
  const [autoCaptureEnabled, setAutoCaptureEnabled] = useState(true);
  const [stageIndex, setStageIndex] = useState(0);
  const [capturedTemplates, setCapturedTemplates] = useState<
    Array<{ label: string; descriptor: number[]; photoUrl: string; confidence: number; qualityScore: number }>
  >([]);
  const [isStageBusy, setIsStageBusy] = useState(false);

  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [screenLightOn, setScreenLightOn] = useState(false);
  const effectiveScreenLight =
    step === 'camera_capture' && cameraFacing === 'user' && (screenLightOn || liveLux < 34);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const steadyFramesRef = useRef<number>(0);
  const stageBlinkBaseRef = useRef<number>(0);
  const prevOpenRef = useRef<boolean>(false);

  const speak = (text: string) => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'sw-TZ';
        utterance.rate = 1.05;
        window.speechSynthesis.speak(utterance);
      }
    } catch {}
  };

  const stopCamera = () => {
    setTorchEnabled(false);
    setTorchSupported(false);
    stopMediaStream(mediaStreamRef.current, videoRef.current);
    mediaStreamRef.current = null;
    setIsCameraReady(false);
  };

  const startCamera = async (facingOverride?: 'user' | 'environment') => {
    setCameraError(null);
    setCaptureError(null);
    setIsCameraReady(false);
    try {
      stopMediaStream(mediaStreamRef.current);
      mediaStreamRef.current = null;
      const mode = facingOverride || cameraFacing;
      const { stream, torchSupported: hasTorch } = await openMobileCameraStream({
        facingMode: mode,
        idealWidth: 640,
        idealHeight: 640,
      });
      mediaStreamRef.current = stream;
      setTorchSupported(hasTorch);
      setTorchEnabled(false);
      if (videoRef.current) {
        await attachStreamToVideo(videoRef.current, stream);
        setIsCameraReady(true);
      }
    } catch (err) {
      console.warn('Camera unavailable during face registration:', err);
      setCameraError(formatCameraPermissionErrorSw(err));
      setIsCameraReady(false);
    }
  };

  const toggleCameraFacing = async () => {
    const nextFacing = cameraFacing === 'user' ? 'environment' : 'user';
    setCameraFacing(nextFacing);
    if (step === 'camera_capture') {
      await startCamera(nextFacing);
    }
  };

  const toggleTorch = async () => {
    const nextState = !torchEnabled;
    const ok = await setVideoTorchEnabled(mediaStreamRef.current, nextState);
    if (ok) {
      setTorchEnabled(nextState);
    } else {
      toast.error('Tochi ya kamera haipatikani.');
    }
  };

  useEffect(() => {
    const justOpened = isOpen && !prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (justOpened) {
      setStep('info_form');
      setAnalysisProgress(0);
      setCapturedPhoto(null);
      setCaptureError(null);
      setCameraError(null);
      setIsFaceReady(false);
      setStageIndex(0);
      setCapturedTemplates([]);
      steadyFramesRef.current = 0;
      stageBlinkBaseRef.current = 0;
      setFullName(initialName && initialName !== 'Mteja Mpya' ? initialName : '');
      const cleanInitPhone = initialPhone && initialPhone !== '0755 000 111' ? initialPhone : '';
      setPhone(cleanInitPhone);
      setNidaNumber(initialNida ? String(initialNida).replace(/\D/g, '').slice(0, 20) : '');
      setEditingPhone(false);
      setPin('');
      const generatedId = `EMB-TZ-${Math.floor(1000 + Math.random() * 9000)}-REG`;
      setEmbeddingId(generatedId);
      void triggerSwModelPrecache(true);
      void prefetchFaceModels(true);
      speak('Karibu kwenye usajili wa uso wa PapoPay. Jaza taarifa zako kisha upige picha 5 za uhakika.');
    } else if (!isOpen) {
      stopCamera();
    }
  }, [isOpen, initialName, initialPhone, initialNida]);

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const hasSavedPhone = Boolean(skipPhoneIfSet && normalizeTzPhone(initialPhone).length >= 9);
  const hasSavedNida = Boolean(initialNida && String(initialNida).replace(/\D/g, '').length === 20);

  const handleProceedToCamera = async () => {
    if (!fullName.trim() || fullName.trim().length < 2) {
      toast.error('Tafadhali weka jina lako kamili!');
      return;
    }
    let canonicalPhone = '';
    try {
      canonicalPhone = safishaSimu(phone);
    } catch (err: any) {
      toast.error(err?.message || 'Namba ya simu si sahihi');
      return;
    }
    let cleanNida = '';
    if (!hasSavedNida) {
      try {
        cleanNida = safishaNida(nidaNumber);
      } catch (err: any) {
        toast.error(err?.message || 'Namba ya NIDA lazima iwe na tarakimu 20');
        return;
      }
    } else {
      cleanNida = String(nidaNumber || initialNida).replace(/\D/g, '');
    }
    if (!hasPinSet && !/^\d{4}$/.test(pin.trim())) {
      toast.error('Tafadhali weka PIN ya tarakimu 4 ya siri kwa ajili ya miamala!');
      return;
    }

    // Check phone & NIDA in DB BEFORE opening camera
    try {
      const checkRes = await fetch('/api/auth/check-registration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: canonicalPhone,
          nidaNumber: cleanNida.length === 20 ? cleanNida : undefined,
          ...(uid ? { excludeUid: uid } : {}),
        }),
      });
      const checkJson = await checkRes.json().catch(() => ({}));
      if (!checkRes.ok) {
        toast.error(String(checkJson?.message || checkJson?.error || 'Imeshindwa kukagua namba.'));
        return;
      }
      if (checkJson?.phoneExists || checkJson?.nidaExists) {
        toast.error(String(checkJson.message || 'Namba ya simu au NIDA imeshasajiliwa'), { duration: 7000 });
        return;
      }
    } catch {
      toast.error('Imeshindwa kukagua namba kwenye database. Hakikisha una mtandao kisha jaribu tena.');
      return;
    }

    setStageIndex(0);
    setCapturedTemplates([]);
    steadyFramesRef.current = 0;
    setStep('camera_capture');
    startCamera();
    speak('Hatua ya kwanza: Tazama kamera moja kwa moja.');
  };

  const finalizeBiometricEnrollment = async (
    templates: Array<{ label: string; descriptor: number[]; photoUrl: string; confidence: number; qualityScore: number }>,
    livenessVerified: boolean
  ) => {
    if (templates.length === 0) return;
    const centroid = averageDescriptors(templates.map((t) => t.descriptor));
    const bestSample = templates.reduce((a, b) => (b.qualityScore >= a.qualityScore ? b : a));
    const faceTemplates: FaceTemplateEntry[] = templates.map((t) => ({
      label: t.label,
      descriptor: t.descriptor
    }));

    setCaptureError(null);
    setCapturedPhoto(bestSample.photoUrl);
    setStep('analyzing_mesh');
    setAnalysisProgress(35);
    speak('Inachanganua alama 128 za uso na kuhifadhi kwenye mfumo salama wa PapoPay.');

    try {
      const existingCustomers = await loadRegisteredFaceCustomers();
      const myNormPhone = normalizeTzPhone(phone);
      const otherCustomers = existingCustomers.filter(
        (c) =>
          c.isRegistered &&
          c.hasFaceEnrolled !== false &&
          (!uid || (c.id !== uid && c.uid !== uid)) &&
          (!myNormPhone || !c.normalizedPhone || c.normalizedPhone !== myNormPhone)
      );

      setAnalysisProgress(65);
      const dupCheck = matchFaceDescriptor(centroid, otherCustomers, KIZINGITI_USO);
      console.log('Uso ulio karibu zaidi (modal local):', {
        id: dupCheck.candidate?.id ?? null,
        umbali: dupCheck.distance,
        kizingiti: KIZINGITI_USO,
        matched: dupCheck.matched,
      });
      if (dupCheck.matched && dupCheck.candidate && dupCheck.distance < KIZINGITI_USO) {
        setStep('camera_capture');
        setStageIndex(0);
        setCapturedTemplates([]);
        const ownerHint = maskBiometricOwnerHint(dupCheck.candidate.name, dupCheck.candidate.phone);
        const msg = `Tahadhari: Uso huu tayari umesajiliwa kwenye akaunti nyingine (${ownerHint}). Kila uso una akaunti yake.`;
        setCaptureError(msg);
        toast.error(msg, { duration: 6000 });
        speak('Uso huu tayari umesajiliwa na mteja mwingine kwenye mfumo.');
        return;
      }

      // Server-side authoritative duplicate check (excludes current user's own UID & phone so re-enrollment works cleanly)
      try {
        const srvDupRes = await fetch('/api/auth/check-biometric-duplicate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'face',
            descriptor: centroid,
            ...(uid ? { excludeUid: uid } : {}),
            ...(myNormPhone ? { excludePhone: myNormPhone } : {}),
          }),
        });
        const srvDupJson = await srvDupRes.json().catch(() => null);
        if (srvDupRes.ok && srvDupJson?.ok) {
          console.log('Uso ulio karibu zaidi (modal server):', {
            umbali: srvDupJson.closestDistance ?? Infinity,
            kizingiti: srvDupJson.threshold ?? KIZINGITI_USO,
            checkedCount: srvDupJson.checkedCount ?? 0,
            biometricExists: Boolean(srvDupJson.biometricExists),
          });
        }
        if (!srvDupRes.ok || !srvDupJson?.ok) {
          setStep('camera_capture');
          setStageIndex(0);
          setCapturedTemplates([]);
          const msg = String(
            srvDupJson?.error || 'Imeshindwa kukagua usajili wa uso kwenye seva. Hakikisha una mtandao kisha jaribu tena.'
          );
          setCaptureError(msg);
          toast.error(msg, { duration: 6000 });
          speak('Imeshindwa kukagua uso kwenye seva. Tafadhali jaribu tena.');
          return;
        }
        if (srvDupJson.biometricExists) {
          setStep('camera_capture');
          setStageIndex(0);
          setCapturedTemplates([]);
          const hintSuffix = srvDupJson.maskedHint ? ` (${srvDupJson.maskedHint})` : '';
          const msg = `${String(srvDupJson.message || 'Uso huu tayari umesajiliwa kwenye akaunti nyingine ya PapoPay.')}${hintSuffix}`;
          setCaptureError(msg);
          toast.error(msg, { duration: 6000 });
          speak('Uso huu tayari umesajiliwa kwenye akaunti nyingine.');
          return;
        }
      } catch (err) {
        console.warn('[FaceRegistrationModal] Server duplicate check failed:', err);
        setStep('camera_capture');
        setStageIndex(0);
        setCapturedTemplates([]);
        const msg = 'Imeshindwa kukagua usajili wa uso kwenye seva. Hakikisha una mtandao kisha jaribu tena.';
        setCaptureError(msg);
        toast.error(msg, { duration: 6000 });
        speak('Hakuna muunganisho wa seva. Tafadhali jaribu tena.');
        return;
      }

      setAnalysisProgress(85);
      const avgQuality = Math.round(templates.reduce((s, t) => s + t.qualityScore, 0) / templates.length);
      const cleanNida = nidaNumber.replace(/\D/g, '');
      const savedCustomer = await saveEnrolledFaceCustomer({
        uid,
        name: fullName.trim(),
        phone: phone.trim(),
        embeddingId,
        photoUrl: bestSample.photoUrl,
        faceDescriptor: centroid,
        faceTemplates,
        biometricProfile: {
          qualityScore: avgQuality,
          livenessVerified,
          capturedStages: templates.map((t) => t.label),
          modelVersion: 'resnet34-68lm-v2'
        },
        dailyLimit,
        nidaNumber: cleanNida.length === 20 ? cleanNida : undefined,
        pin: !hasPinSet && /^\d{4}$/.test(pin.trim()) ? pin.trim() : undefined,
        enrolledByWakalaUid,
        enrolledByWakalaName,
        enrolledAtStationId,
        setAsCurrentDeviceProfile
      });

      setAnalysisProgress(100);
      stopCamera();
      setStep('completed');
      playPaymentChime();
      triggerHapticTap();

      speak(
        `Hongera ${fullName.trim().split(' ')[0]}! Uso wako umesajiliwa kikamilifu kwa sampuli ${templates.length} za bayometriki.`
      );
      toast.success(`Uso wa ${fullName.trim()} umesajiliwa kikamilifu!`, {
        description: `Namba: ${phone.trim()} | Sampuli ${templates.length} (128-D) zimehifadhiwa.`,
        icon: '🎉'
      });

      setTimeout(() => {
        onSuccess({
          name: fullName.trim(),
          phone: phone.trim(),
          embeddingId,
          photoUrl: bestSample.photoUrl,
          faceDescriptor: centroid,
          faceTemplates,
          pin: pin.trim(),
          customer: savedCustomer
        });
        onClose();
      }, 1500);
    } catch (err: any) {
      console.error('Face enrollment error:', err);
      setStep('camera_capture');
      const errMsg = String(
        err?.message || 'Hitilafu imetokea wakati wa kuhifadhi uso. Tafadhali jaribu tena.'
      );
      setCaptureError(errMsg);
      toast.error(errMsg);
    }
  };

  const captureCurrentStage = async (manualTrigger = false) => {
    if (isStageBusy) return;
    if (!videoRef.current || !isCameraReady || videoRef.current.readyState < 2) {
      if (manualTrigger) {
        setCaptureError('Kamera bado haijawa tayari au imezuiwa. Tumia kitufe cha Pakia Picha.');
        toast.error('Kamera haipo tayari. Pakia picha ya uso au wezesha kamera.');
      }
      return;
    }

    const stage = CAPTURE_STAGES[stageIndex] || CAPTURE_STAGES[0];
    setIsStageBusy(true);
    setCaptureError(null);

    try {
      const extraction = await extractFaceBiometrics(videoRef.current, {
        mirrored: cameraFacing === 'user',
        requireSingleFace: true,
        allowAngledPose: stage.id === 'turn_right' || stage.id === 'turn_left',
        enforceQuality: !manualTrigger
      });

      if (!extraction.ok) {
        if (manualTrigger || extraction.reason === 'multiple_faces') {
          setCaptureError(extraction.message);
          toast.error(extraction.message);
        }
        setIsStageBusy(false);
        return;
      }

      if (extraction.antiSpoof && !extraction.antiSpoof.ok) {
        const spoofMsg = `Ulinzi wa Usajili: ${extraction.antiSpoof.hint}.`;
        setCaptureError(spoofMsg);
        if (manualTrigger) toast.error(spoofMsg);
        setIsStageBusy(false);
        return;
      }

      // Consistency guard: verify stages 2..5 belong to the SAME person as stage 1
      if (capturedTemplates.length > 0) {
        const dist = euclideanDistance(capturedTemplates[0].descriptor, extraction.descriptor);
        if (dist > 0.56) {
          setCaptureError('Mtu mwingine ameonekana mbele ya kamera. Tafadhali kamilisha hatua zote na uso ule ule.');
          toast.error('Uso haufanani na hatua ya 1! Anza upya.');
          setIsStageBusy(false);
          return;
        }
      }

      const nextTemplates = [
        ...capturedTemplates,
        {
          label: stage.id,
          descriptor: extraction.descriptor,
          photoUrl: extraction.photoUrl,
          confidence: extraction.confidence,
          qualityScore: extraction.quality.score
        }
      ];

      setCapturedTemplates(nextTemplates);
      triggerHapticTap();
      steadyFramesRef.current = 0;

      if (stageIndex + 1 < CAPTURE_STAGES.length) {
        const nextIdx = stageIndex + 1;
        setStageIndex(nextIdx);
        stageBlinkBaseRef.current = liveBlinks;
        speak(CAPTURE_STAGES[nextIdx].instruction);
        toast.success(`Hatua ${stageIndex + 1}/5 imenaswa ✓`);
      } else {
        await finalizeBiometricEnrollment(nextTemplates, true);
      }
    } finally {
      setIsStageBusy(false);
    }
  };

  const handleFaceTracked = (info: FaceTrackResult) => {
    setIsFaceReady(info.detected);
    setLiveConfidence(info.confidence);
    setLiveLux(info.brightness);
    setLiveSharpness(info.sharpness);
    setLiveDistance(info.distanceCm);
    setLiveQualityOk(info.qualityOk);
    setLiveQualityScore(info.qualityScore);
    setLiveQualityHint(info.qualityHint);
    setLiveSmiling(info.isSmiling);
    setLiveBlinks(info.blinkCount);
    setLiveYaw(info.headYaw);

    if (step !== 'camera_capture' || !autoCaptureEnabled || isStageBusy || !info.detected || info.spoofSuspected) {
      steadyFramesRef.current = 0;
      return;
    }

    const stage = CAPTURE_STAGES[stageIndex];
    if (!stage) return;

    let stageConditionMet = false;
    let requiredSteady = 2;
    if (stage.id === 'frontal') {
      stageConditionMet = info.qualityOk && Math.abs(info.headYaw) <= 13 && info.usingRealLandmarks;
    } else if (stage.id === 'blink') {
      stageConditionMet =
        info.usingRealLandmarks &&
        (info.blinkCount > stageBlinkBaseRef.current || info.isBlinking || info.ear < 0.228);
      requiredSteady = 1;
    } else if (stage.id === 'smile') {
      stageConditionMet = info.usingRealLandmarks && (info.isSmiling || info.smileScore >= 0.38);
    } else if (stage.id === 'turn_right') {
      stageConditionMet =
        info.usingRealLandmarks && (cameraFacing === 'user' ? info.headYaw >= 15 : info.headYaw <= -15);
    } else if (stage.id === 'turn_left') {
      stageConditionMet =
        info.usingRealLandmarks && (cameraFacing === 'user' ? info.headYaw <= -15 : info.headYaw >= 15);
    }

    if (stageConditionMet) {
      steadyFramesRef.current += 1;
      if (steadyFramesRef.current >= requiredSteady) {
        steadyFramesRef.current = 0;
        captureCurrentStage(false);
      }
    } else {
      steadyFramesRef.current = 0;
    }
  };

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCaptureError(null);

    const reader = new FileReader();
    reader.onload = async (ev) => {
      const dataUrl = ev.target?.result as string;
      if (!dataUrl) return;

      setStep('analyzing_mesh');
      setAnalysisProgress(25);
      const extraction = await extractFaceBiometrics(dataUrl, {
        mirrored: false,
        requireSingleFace: true,
        enforceQuality: true,
      });
      if (!extraction.ok) {
        setStep('camera_capture');
        setCaptureError(extraction.message);
        toast.error(extraction.message, { icon: '⚠️' });
        return;
      }
      if (extraction.antiSpoof && !extraction.antiSpoof.ok) {
        const spoofMsg = `Picha imekataliwa: ${extraction.antiSpoof.hint}. Tafadhali tumia picha halisi au kamera ya moja kwa moja.`;
        setStep('camera_capture');
        setCaptureError(spoofMsg);
        toast.error(spoofMsg, { icon: '🛡️' });
        return;
      }
      toast.info('Umesajili picha 1. Kwa usahihi zaidi, kamilisha skani ya kamera ya hatua 5 baadaye.');

      await finalizeBiometricEnrollment(
        [
          {
            label: 'uploaded_photo',
            descriptor: extraction.descriptor,
            photoUrl: extraction.photoUrl,
            confidence: extraction.confidence,
            qualityScore: extraction.quality.score
          }
        ],
        false
      );
    };
    reader.readAsDataURL(file);
  };

  if (!isOpen) return null;

  const activeStage = CAPTURE_STAGES[stageIndex] || CAPTURE_STAGES[0];

  return (
    <AnimatePresence>
      <div
        className={`fixed inset-0 z-[2800] flex items-center justify-center p-4 backdrop-blur-xl overflow-y-auto transition-colors duration-300 ${
          effectiveScreenLight ? 'bg-white/90' : 'bg-black/85'
        }`}
      >
        {effectiveScreenLight && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.96)_0%,rgba(241,245,249,0.88)_60%,rgba(255,255,255,0.98)_100%)]"
          />
        )}
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 15 }}
          className={`relative w-full max-w-md bg-[#0b1120] border rounded-[32px] overflow-hidden flex flex-col text-white my-auto transition-shadow duration-300 ${
            effectiveScreenLight
              ? 'border-white/80 shadow-[0_0_90px_rgba(255,255,255,0.9)]'
              : 'border-cyan-500/40 shadow-2xl shadow-cyan-950/80'
          }`}
        >
          {/* Header */}
          <div className="p-5 pb-3 flex items-center justify-between border-b border-white/10 bg-[#0e1628]">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-cyan-500/20 border border-cyan-400 text-cyan-400 flex items-center justify-center shadow-lg shadow-cyan-500/20">
                <ScanFace className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-white">Usajili wa Uso (Face Registration)</h3>
                <p className="text-[11px] text-cyan-300 font-mono">
                  68-Landmark &bull; Multi-Angle 128-D
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSoundEnabled(!soundEnabled)}
                className="w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                {soundEnabled ? <Volume2 className="w-4 h-4 text-cyan-400" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Stepper Wizard Indicator */}
          <div className="px-6 py-2 bg-black/40 border-b border-white/5 flex items-center justify-between text-[11px] font-mono text-neutral-400">
            <span className={step === 'info_form' ? 'text-cyan-400 font-bold' : 'text-emerald-400'}>
              1. Taarifa &amp; PIN
            </span>
            <span>&bull;</span>
            <span
              className={
                step === 'camera_capture'
                  ? 'text-cyan-400 font-bold'
                  : step === 'analyzing_mesh' || step === 'completed'
                  ? 'text-emerald-400'
                  : ''
              }
            >
              2. Sampuli 5 za Uso
            </span>
            <span>&bull;</span>
            <span className={step === 'completed' ? 'text-emerald-400 font-bold' : ''}>3. Imekamilika</span>
          </div>

          {/* Body Content */}
          <div className="p-6 space-y-4">
            {/* STEP 1: FORM */}
            {step === 'info_form' && (
              <div className="space-y-3.5">
                <div className="p-3 rounded-2xl bg-cyan-950/40 border border-cyan-500/20 text-xs text-cyan-200 flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <p>
                    Mfumo utakusanya hatua <strong>5 za uhai (kutazama kamera, kupepesa macho, kucheka, kulia na kushoto)</strong> ili kuhakikisha usalama wako.
                  </p>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-bold text-neutral-300 block mb-1 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-cyan-400" />
                      Jina Kamili (Full Name): *
                    </label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="k.m. Baraka Juma Mrema"
                      className="w-full px-4 py-2.5 rounded-2xl bg-white/5 border border-white/10 text-white font-medium text-sm focus:outline-hidden focus:border-cyan-400"
                    />
                  </div>

                  {hasSavedPhone && !editingPhone ? (
                    <div className="p-3 rounded-2xl bg-emerald-950/35 border border-emerald-500/25 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Phone className="w-4 h-4 text-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                            Namba ya Akaunti (Imethibitishwa)
                          </p>
                          <p className="text-xs font-mono font-bold text-white truncate">{phone}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingPhone(true)}
                        className="text-[11px] font-bold text-cyan-300 hover:underline shrink-0 cursor-pointer"
                      >
                        Badilisha
                      </button>
                    </div>
                  ) : (
                    <div>
                      <label className="text-xs font-bold text-neutral-300 block mb-1 flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-cyan-400" />
                        Namba ya Simu (1 Namba = 1 Akaunti): *
                      </label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="0754 123 456"
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-white/5 border border-white/10 text-white font-mono text-sm focus:outline-hidden focus:border-cyan-400"
                      />
                    </div>
                  )}

                  {!hasSavedNida && (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-neutral-300 flex items-center gap-1.5">
                          <CreditCard className="w-3.5 h-3.5 text-cyan-400" />
                          Namba ya NIDA (Tarakimu 20): *
                        </label>
                        <span className={`text-[10px] font-mono font-bold ${nidaNumber.replace(/\D/g, '').length === 20 ? 'text-emerald-400' : 'text-amber-300'}`}>
                          {nidaNumber.replace(/\D/g, '').length}/20
                        </span>
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={24}
                        value={nidaNumber}
                        onChange={(e) => setNidaNumber(e.target.value.replace(/\D/g, '').slice(0, 20))}
                        placeholder="Mf. 19950512123450000123"
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-white/5 border border-white/10 text-white font-mono text-sm focus:outline-hidden focus:border-cyan-400"
                      />
                    </div>
                  )}

                  {!hasPinSet && (
                    <div>
                      <label className="text-xs font-bold text-neutral-300 block mb-1 flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-cyan-400" />
                        PIN ya Siri ya PapoPay (Tarakimu 4): *
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        value={pin}
                        onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="Weka PIN ya siri (mf. 4829)"
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-white/5 border border-white/10 text-white font-mono text-sm tracking-widest focus:outline-hidden focus:border-cyan-400"
                      />
                    </div>
                  )}

                  <div>
                    <label className="text-xs font-bold text-neutral-300 block mb-1">
                      Kikomo cha Malipo ya Uso kwa Siku:
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {[100000, 250000, 500000].map((lim) => (
                        <button
                          key={lim}
                          type="button"
                          onClick={() => setDailyLimit(lim)}
                          className={`py-2.5 px-2 rounded-xl text-xs font-mono font-bold border transition-all cursor-pointer tabular-nums ${
                            dailyLimit === lim
                              ? 'bg-cyan-500/20 border-cyan-400 text-white shadow-xs'
                              : 'bg-white/5 border-white/5 text-neutral-400'
                          }`}
                        >
                          TZS {lim >= 1000000 ? `${lim / 1000000}M` : `${lim / 1000}k`}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={handleProceedToCamera}
                    className="w-full min-h-[44px] py-3.5 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-cyan-500/25 flex items-center justify-center gap-2 active:scale-98 transition-all cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Endelea Kupiga Picha 5 za Uso</span>
                  </button>

                  {onSwitchToPalm && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onSwitchToPalm();
                      }}
                      className="w-full min-h-[42px] py-2.5 rounded-2xl bg-teal-500/15 hover:bg-teal-500/25 border border-teal-400/35 text-teal-200 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Hand className="w-4 h-4 text-teal-300" />
                      <span>Kamera ya uso hafifu? Tumia Kiganja (Palm Pay)</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* STEP 2: GUIDED 5-STAGE MULTI-ANGLE CAPTURE */}
            {step === 'camera_capture' && (
              <div className="space-y-3.5 flex flex-col items-center">
                {/* Stage Progress Bars */}
                <div className="w-full grid grid-cols-5 gap-1.5">
                  {CAPTURE_STAGES.map((st, idx) => {
                    const done = idx < capturedTemplates.length;
                    const active = idx === stageIndex;
                    return (
                      <div
                        key={st.id}
                        className={`p-1.5 rounded-xl border text-center transition-all overflow-hidden ${
                          done
                            ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                            : active
                            ? 'bg-cyan-500/15 border-cyan-400 text-white'
                            : 'bg-white/5 border-white/10 text-neutral-500'
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1 text-[9px] font-mono font-bold">
                          <span>{idx + 1}/5</span>
                          {done && <Check className="w-2.5 h-2.5 text-emerald-400" />}
                        </div>
                        <p className="text-[9px] font-bold truncate mt-0.5">
                          {st.id === 'frontal'
                            ? 'Uso'
                            : st.id === 'blink'
                            ? 'Pepesa'
                            : st.id === 'smile'
                            ? 'Cheka'
                            : st.id === 'turn_right'
                            ? 'Kulia'
                            : 'Kushoto'}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Camera Controls Row (Flip Front/Rear + Torch) */}
                <div className="w-full flex items-center justify-between gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={toggleCameraFacing}
                    className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-cyan-300 font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <SwitchCamera className="w-3.5 h-3.5" />
                    <span>Kamera: {cameraFacing === 'user' ? 'Mbele (Selfie)' : 'Nyuma (Wakala/POS)'}</span>
                  </button>
                  {cameraFacing === 'user' ? (
                    <button
                      type="button"
                      onClick={() => setScreenLightOn((prev) => !prev)}
                      className={`px-3 py-1.5 rounded-xl border font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                        effectiveScreenLight
                          ? 'bg-amber-300 text-neutral-950 border-amber-200 shadow-sm'
                          : 'bg-white/5 hover:bg-white/10 border-white/10 text-amber-300'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" />
                      <span>{effectiveScreenLight ? 'Mwanga ON' : 'Mwanga'}</span>
                    </button>
                  ) : (
                    torchSupported && (
                      <button
                        type="button"
                        onClick={toggleTorch}
                        className={`px-3 py-1.5 rounded-xl border font-bold flex items-center gap-1.5 cursor-pointer ${
                          torchEnabled
                            ? 'bg-amber-400 text-neutral-950 border-amber-300'
                            : 'bg-white/5 hover:bg-white/10 border-white/10 text-amber-300'
                        }`}
                      >
                        <Flashlight className="w-3.5 h-3.5" />
                        <span>{torchEnabled ? 'Tochi ON' : 'Tochi'}</span>
                      </button>
                    )
                  )}
                </div>

                {/* Live Camera Viewport */}
                <div
                  className={`relative w-64 h-64 rounded-full overflow-hidden border-4 ${
                    effectiveScreenLight
                      ? 'border-white shadow-[0_0_60px_rgba(255,255,255,0.85)]'
                      : liveQualityOk && isFaceReady
                      ? 'border-emerald-400/80 shadow-2xl shadow-cyan-950/60'
                      : 'border-cyan-500/60 shadow-2xl shadow-cyan-950/60'
                  } bg-black flex items-center justify-center transition-all duration-300`}
                >
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className={`absolute inset-0 w-full h-full object-cover ${cameraFacing === 'user' ? 'scale-x-[-1]' : ''}`}
                  />

                  <BiometricFaceCanvas
                    videoRef={videoRef}
                    onFaceTracked={handleFaceTracked}
                    mirrored={cameraFacing === 'user'}
                    phase={
                      activeStage.id === 'smile'
                        ? 'smile_confirm'
                        : activeStage.id === 'blink'
                        ? 'blink_detect'
                        : activeStage.id === 'turn_right'
                        ? 'turn_right'
                        : activeStage.id === 'turn_left'
                        ? 'turn_left'
                        : 'align_center'
                    }
                    isUnregistered={false}
                    hudMode="mesh"
                    faceConfidence={liveConfidence}
                    lightingQuality={liveLux}
                    distanceCm={liveDistance}
                  />

                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    {activeStage.id === 'turn_right' && (
                      <div className="absolute right-3 flex items-center gap-1 px-2 py-1 rounded-full bg-cyan-500/85 text-neutral-950 font-black text-[10px] shadow-lg animate-pulse">
                        <span>Kulia</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </div>
                    )}
                    {activeStage.id === 'turn_left' && (
                      <div className="absolute left-3 flex items-center gap-1 px-2 py-1 rounded-full bg-cyan-500/85 text-neutral-950 font-black text-[10px] shadow-lg animate-pulse">
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Kushoto</span>
                      </div>
                    )}
                    <span
                      className={`absolute bottom-3 text-[9px] font-mono px-2.5 py-0.5 rounded-full border ${
                        isFaceReady && liveQualityOk
                          ? 'bg-emerald-950/90 text-emerald-300 border-emerald-400/40'
                          : 'bg-black/85 text-amber-300 border-amber-500/40'
                      }`}
                    >
                      {isFaceReady ? liveQualityHint.toUpperCase() : 'WEKA USO KATIKATI'}
                    </span>
                  </div>
                </div>

                {/* Live Quality Telemetry Bar */}
                <div className="w-full grid grid-cols-4 gap-1.5 text-center font-mono text-[10px] tabular-nums">
                  <div className="p-1.5 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-neutral-400 block text-[9px]">MWANGA</span>
                    <strong className={liveLux >= 24 ? 'text-emerald-400' : 'text-amber-400'}>{liveLux}%</strong>
                  </div>
                  <div className="p-1.5 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-neutral-400 block text-[9px]">UWAZI</span>
                    <strong className={liveSharpness >= 18 ? 'text-emerald-400' : 'text-amber-400'}>{liveSharpness}</strong>
                  </div>
                  <div className="p-1.5 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-neutral-400 block text-[9px]">UMBALI</span>
                    <strong className="text-cyan-300">{liveDistance}cm</strong>
                  </div>
                  <div className="p-1.5 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-neutral-400 block text-[9px]">UBORA</span>
                    <strong className={liveQualityOk ? 'text-emerald-400' : 'text-amber-400'}>{liveQualityScore}%</strong>
                  </div>
                </div>

                {(captureError || cameraError) && (
                  <div className="w-full p-3 rounded-2xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-100 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <span>{captureError || cameraError}</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-[11px] text-amber-100 space-y-1.5">
                      <p className="font-bold text-amber-300">
                        Uso haujapatikana au kamera ni hafifu?
                      </p>
                      <p>
                        Tumia <strong>Kiganja (Palm Pay)</strong>, tumia simu yenye kamera nzuri zaidi, au tembelea <strong>Wakala wa PapoPay aliye karibu nawe</strong> akusajili.
                      </p>
                      {onSwitchToPalm && (
                        <button
                          type="button"
                          onClick={() => {
                            stopCamera();
                            onClose();
                            onSwitchToPalm();
                          }}
                          className="w-full min-h-[38px] py-2 px-3 rounded-xl bg-teal-500 hover:bg-teal-400 text-neutral-950 font-black text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Hand className="w-3.5 h-3.5" />
                          <span>Badilisha kwenda Kiganja (Palm Pay)</span>
                        </button>
                      )}
                      {nearbyWakalas.length > 0 && (
                        <div className="pt-1 space-y-1">
                          <span className="text-[10px] font-bold text-amber-300 uppercase">Mawakala wa Karibu:</span>
                          {nearbyWakalas.slice(0, 3).map((w, i) => (
                            <div key={i} className="flex items-center justify-between text-[11px] bg-black/30 px-2 py-1 rounded-lg">
                              <span className="flex items-center gap-1 truncate">
                                <MapPin className="w-3 h-3 text-amber-400 shrink-0" />
                                {w.businessName || 'Wakala wa PapoPay'}
                              </span>
                              <span className="font-mono text-amber-300 shrink-0">{w.stationCode || ''}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Active Stage Prompt */}
                <div className="w-full p-3 rounded-2xl bg-cyan-950/30 border border-cyan-500/25 text-center space-y-1">
                  <div className="flex items-center justify-center gap-1.5 text-sm font-black text-white">
                    {activeStage.id === 'smile' ? (
                      <Smile className="w-4 h-4 text-emerald-400" />
                    ) : activeStage.id === 'blink' ? (
                      <Eye className="w-4 h-4 text-cyan-400" />
                    ) : (
                      <ScanFace className="w-4 h-4 text-cyan-400" />
                    )}
                    <span>{activeStage.title}</span>
                  </div>
                  <p className="text-xs text-neutral-300">{activeStage.instruction}</p>
                  {activeStage.id === 'smile' && liveSmiling && (
                    <p className="text-[11px] font-mono text-emerald-400 font-bold">✓ Tabasamu limeonekana!</p>
                  )}
                  {(activeStage.id === 'turn_right' || activeStage.id === 'turn_left') && Math.abs(liveYaw) >= 7 && (
                    <p className="text-[11px] font-mono text-emerald-400 font-bold">✓ Mkao wa pembe umeonekana!</p>
                  )}
                </div>

                <div className="flex flex-col w-full gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isStageBusy}
                    onClick={() => captureCurrentStage(true)}
                    className="w-full min-h-[44px] py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 active:scale-98 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {isStageBusy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    <span>
                      {stageIndex + 1 < CAPTURE_STAGES.length
                        ? `Nasa Hatua ${stageIndex + 1}/5 Sasa`
                        : 'Kamilisha & Hifadhi Alama 128-D'}
                    </span>
                  </button>

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setAutoCaptureEnabled(!autoCaptureEnabled)}
                      className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold cursor-pointer ${
                        autoCaptureEnabled
                          ? 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300'
                          : 'bg-white/5 border-white/10 text-neutral-400'
                      }`}
                    >
                      Auto-Capture: {autoCaptureEnabled ? 'ON' : 'OFF'}
                    </button>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Pakia Picha ya Uso</span>
                    </button>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleUploadPhoto}
                  />
                </div>
              </div>
            )}

            {/* STEP 3: ANALYZING MESH */}
            {step === 'analyzing_mesh' && (
              <div className="py-8 flex flex-col items-center justify-center space-y-4 text-center">
                <div className="relative w-24 h-24 rounded-3xl bg-cyan-500/10 border-2 border-cyan-400 flex items-center justify-center shadow-lg shadow-cyan-500/30 overflow-hidden">
                  {capturedPhoto ? (
                    <img src={capturedPhoto} alt="Captured" className="w-full h-full object-cover opacity-70" />
                  ) : (
                    <RefreshCw className="w-10 h-10 text-cyan-400 animate-spin" />
                  )}
                  <Sparkles className="w-5 h-5 text-amber-300 absolute top-2 right-2" />
                </div>

                <div className="space-y-1">
                  <h4 className="text-base font-black text-white">Inaunganisha Sampuli &amp; Alama 128-D...</h4>
                  <p className="text-xs text-neutral-400 font-mono">Vector ID: {embeddingId}</p>
                </div>

                <div className="w-full max-w-xs bg-neutral-800 rounded-full h-2 overflow-hidden mt-2">
                  <motion.div
                    className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400"
                    style={{ width: `${analysisProgress}%` }}
                    transition={{ duration: 0.3 }}
                  />
                </div>
                <span className="text-xs font-mono text-cyan-300 tabular-nums">{analysisProgress}% Complete</span>
              </div>
            )}

            {/* STEP 4: COMPLETED */}
            {step === 'completed' && (
              <div className="py-6 flex flex-col items-center justify-center space-y-3 text-center">
                <div className="w-20 h-20 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-[0_0_35px_#10b981]">
                  <Check className="w-10 h-10 stroke-[3]" />
                </div>

                <div className="space-y-1">
                  <h4 className="text-lg font-black text-white">Hongera, Uso Umesajiliwa!</h4>
                  <p className="text-xs text-emerald-300 font-bold">
                    {fullName} &bull; {phone}
                  </p>
                  <p className="text-xs text-neutral-400 max-w-xs mt-2">
                    Sampuli zako zimehifadhiwa. Sasa Wakala, Merchant POS, na Kiosk watakutambua kwa haraka zaidi!
                  </p>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

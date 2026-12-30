import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Store, Utensils, Building2, Banknote, ArrowDownLeft, ArrowUpRight, 
  ScanFace, Hand, CheckCircle2, AlertCircle, X, ShieldCheck, RefreshCw, 
  Volume2, VolumeX, Sparkles, UserX, UserPlus, Receipt, Printer, 
  Share2, QrCode, Search, Smartphone, Shield, Check, Clock, 
  ShoppingBag, Plus, Trash2, Coins, ArrowRight, User, Keyboard, Camera
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { playPaymentChime, triggerHapticTap } from '../../utils/nfcPayment';
import { pushNotificationService } from '../../utils/pushNotificationService';
import { BiometricFaceCanvas, BiometricHudMode, FaceTrackResult } from './BiometricFaceCanvas';
import { BiometricPalmCanvas, PalmTrackResult } from './BiometricPalmCanvas';
import { FaceRegistrationModal } from './FaceRegistrationModal';
import { PalmRegistrationModal } from './PalmRegistrationModal';
import { AirVirtualKeyboard } from './AirVirtualKeyboard';
import {
  captureFrozenVideoCanvas,
  ensureFaceModelsLoaded,
  FaceTemplateEntry,
  normalizeTzPhone
} from '../../lib/faceBiometrics';
import {
  ensurePalmModelsLoaded,
  PalmTemplateEntry
} from '../../lib/palmBiometrics';
import {
  prefetchFaceModels,
  prefetchPalmModels,
  triggerSwModelPrecache
} from '../../lib/biometricPreload';
import {
  subscribeEnrolledFaceCustomers,
  identifyCustomerFromCamera,
  identifyCustomerByPalm,
  recordWakalaFaceTransaction,
  RegisteredFaceCustomer,
  BiometricEnrollmentMeta
} from '../../lib/faceRegistry';
import {
  ActiveLivenessChallenge,
  createRandomLivenessChallenge,
  evaluateFaceChallengeFrame,
  evaluatePalmChallengeFrame,
} from './livenessChallenge';
import {
  computeWakalaCashInBreakdown,
  computeWakalaCashOutBreakdown,
  PapoPayFeeConfigLike
} from '../../lib/papopayFees';
import { toast } from 'sonner';

export type BusinessType = 'duka' | 'mgahawa' | 'hotel' | 'general_wakala';
export type WakalaOperation = 'face_deposit' | 'face_withdraw' | 'merchant_checkout';

export interface VerifiedCustomer {
  id: string;
  uid?: string;
  name: string;
  phone: string;
  normalizedPhone?: string;
  faceEmbeddingId: string;
  faceDescriptor?: number[];
  faceTemplates?: FaceTemplateEntry[];
  hasFaceEnrolled?: boolean;
  hasPalmEnrolled?: boolean;
  palmEmbeddingId?: string;
  palmDescriptor?: number[];
  palmTemplates?: PalmTemplateEntry[];
  palmPhotoUrl?: string;
  palmHandedness?: 'Left' | 'Right' | 'Any';
  biometricProfile?: BiometricEnrollmentMeta;
  avatar: string;
  isRegistered: boolean;
  matchConfidence?: number;
  biometricAssertionToken?: string;
  source?: 'firestore' | 'local';
}

const MERCHANT_ITEMS_PRESETS: Record<BusinessType, { id: string; name: string; price: number; icon: string }[]> = {
  duka: [
    { id: 'd1', name: 'Unga wa Ngano (2kg)', price: 4500, icon: '🌾' },
    { id: 'd2', name: 'Sukari Nyeupe (1kg)', price: 3200, icon: '🧂' },
    { id: 'd3', name: 'Mafuta ya Alizeti (1L)', price: 7800, icon: '🌻' },
    { id: 'd4', name: 'Mchele wa Mbeya (1kg)', price: 3500, icon: '🍚' },
    { id: 'd5', name: 'Maji ya Uhai (1.5L)', price: 1500, icon: '💧' },
    { id: 'd6', name: 'Sabuni ya Omo (500g)', price: 2800, icon: '🧼' }
  ],
  mgahawa: [
    { id: 'm1', name: 'Kuku Choma Nusu + Chips', price: 14000, icon: '🍗' },
    { id: 'm2', name: 'Samaki wa Kupaka & Ugali', price: 18500, icon: '🐟' },
    { id: 'm3', name: 'Mishkaki ya Ng’ombe (Mishikaki 5)', price: 7500, icon: '🍢' },
    { id: 'm4', name: 'Chips Mayai (Zege Maalum)', price: 4500, icon: '🍳' },
    { id: 'm5', name: 'Juisi Fresh ya Embe & Nanasi', price: 3500, icon: '🍹' },
    { id: 'm6', name: 'Kahawa Kubwa ya Tangawizi', price: 2500, icon: '☕' }
  ],
  hotel: [
    { id: 'h1', name: 'Chumba Standard (Usiku 1)', price: 65000, icon: '🛏️' },
    { id: 'h2', name: 'Chumba cha Deluxe Suite (Usiku 1)', price: 120000, icon: '🏨' },
    { id: 'h3', name: 'Buffet ya Asubuhi (Breakfast)', price: 25000, icon: '🥐' },
    { id: 'h4', name: 'Huduma ya Kufuliwa Nguo (Laundry)', price: 15000, icon: '🧺' },
    { id: 'h5', name: 'Huduma ya Uwanja wa Ndege (Cab)', price: 35000, icon: '🚖' },
    { id: 'h6', name: 'Kinywaji cha Welcome Cocktail', price: 12000, icon: '🍸' }
  ],
  general_wakala: [
    { id: 'w1', name: 'Kuweka Pesa (Cash-In) TZS 10,000', price: 10000, icon: '💵' },
    { id: 'w2', name: 'Kuweka Pesa (Cash-In) TZS 25,000', price: 25000, icon: '💵' },
    { id: 'w3', name: 'Kuweka Pesa (Cash-In) TZS 50,000', price: 50000, icon: '💵' },
    { id: 'w4', name: 'Kuweka Pesa (Cash-In) TZS 100,000', price: 100000, icon: '💵' }
  ]
};

interface PapoPayWakalaPOSProps {
  isOpen: boolean;
  onClose: () => void;
  onBalanceDeposit?: (amount: number, customerName: string) => void;
  onBalanceWithdraw?: (amount: number, customerName: string) => void;
}

export const PapoPayWakalaPOS: React.FC<PapoPayWakalaPOSProps> = ({
  isOpen,
  onClose,
  onBalanceDeposit,
  onBalanceWithdraw
}) => {
  // Business Setup State
  const [businessType, setBusinessType] = useState<BusinessType>('general_wakala');
  const [businessName, setBusinessName] = useState('Wakala wa PapoPay - Dar Express');
  const [wakalaId] = useState('TZ-WAKALA-0842-DAR');
  const [wakalaFloatBalance, setWakalaFloatBalance] = useState(8500000);
  const [totalCommissionEarned, setTotalCommissionEarned] = useState(38400);

  // Operation Mode
  const [operation, setOperation] = useState<WakalaOperation>('face_deposit');

  // Input amounts
  const [depositAmount, setDepositAmount] = useState<number>(50000);
  const [withdrawAmount, setWithdrawAmount] = useState<number>(30000);
  const [treasuryFeeConfig, setTreasuryFeeConfig] = useState<PapoPayFeeConfigLike>({
    wakalaDepositFeePercent: 0.5,
    wakalaDepositFeeMin: 100,
    wakalaDepositCommissionPercent: 0.3,
    wakalaWithdrawFeePercent: 1.8,
    wakalaWithdrawFeeMin: 300,
    wakalaWithdrawCommissionPercent: 1.2,
  });
  const cashInBreakdown = computeWakalaCashInBreakdown(
    depositAmount,
    treasuryFeeConfig,
    treasuryFeeConfig.wakalaDepositCommissionPercent ?? 0.3
  );
  const cashOutBreakdown = computeWakalaCashOutBreakdown(
    withdrawAmount,
    treasuryFeeConfig,
    treasuryFeeConfig.wakalaWithdrawCommissionPercent ?? 1.2
  );
  const [cartItems, setCartItems] = useState<{ id: string; name: string; price: number; qty: number; icon: string }[]>([]);

  // Camera & Face Tracking / System Search Pipeline
  // 'scanning' -> searching/tracking face in webcam
  // 'querying' -> face detected, searching database
  // 'matched' -> face exists in system (reveals name & phone; balance stays private to customer)
  // 'unregistered' -> face is NOT in system (prompts registration)
  const [faceSystemStatus, setFaceSystemStatus] = useState<'scanning' | 'querying' | 'matched' | 'unregistered'>('scanning');
  const [biometricMode, setBiometricMode] = useState<'face' | 'palm'>('face');
  const [matchedCustomer, setMatchedCustomer] = useState<VerifiedCustomer | null>(null);
  const [registeredPool, setRegisteredPool] = useState<RegisteredFaceCustomer[]>([]);
  const [customerPinInput, setCustomerPinInput] = useState('');
  const [isDepositIdentityConfirmed, setIsDepositIdentityConfirmed] = useState(false);
  const [airKeyboardTarget, setAirKeyboardTarget] = useState<'pin' | 'deposit' | 'withdraw' | null>(null);

  // UI state
  const [hudMode, setHudMode] = useState<BiometricHudMode>('mesh');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isFaceEnrollOpen, setIsFaceEnrollOpen] = useState(false);
  const [isPalmEnrollOpen, setIsPalmEnrollOpen] = useState(false);
  const [isConfirmingTx, setIsConfirmingTx] = useState(false);
  const [txSuccess, setTxSuccess] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<any | null>(null);

  // Telemetry & Liveness
  const [requireSmileOrBlink, setRequireSmileOrBlink] = useState(true);
  const [activeChallenge, setActiveChallenge] = useState<ActiveLivenessChallenge>(() =>
    createRandomLivenessChallenge('face')
  );
  const [liveConfidence, setLiveConfidence] = useState(0);
  const [liveDistance, setLiveDistance] = useState(45);
  const [liveLux, setLiveLux] = useState(85);
  const [liveYaw, setLiveYaw] = useState(0);
  const [liveSharpness, setLiveSharpness] = useState(65);
  const [liveQualityHint, setLiveQualityHint] = useState('Weka uso katikati ya kamera');
  const [liveBlinks, setLiveBlinks] = useState(0);
  const [liveSmiling, setLiveSmiling] = useState(false);
  const [livePalmConfidence, setLivePalmConfidence] = useState(0);
  const [livePalmQualityHint, setLivePalmQualityHint] = useState('Onyesha kiganja wazi mbele ya kamera');
  const [livePalmPinchCount, setLivePalmPinchCount] = useState(0);
  const [livePalmObserved, setLivePalmObserved] = useState(false);

  const requireSmileOrBlinkRef = useRef<boolean>(requireSmileOrBlink);
  const liveBlinksRef = useRef<number>(0);
  const liveSmilingRef = useRef<boolean>(false);
  const smileObservedRef = useRef<boolean>(false);
  const faceChallengeDoneRef = useRef<boolean>(false);
  const livePalmPinchCountRef = useRef<number>(0);
  const livePalmObservedRef = useRef<boolean>(false);
  const palmChallengeDoneRef = useRef<boolean>(false);
  const activeChallengeRef = useRef<ActiveLivenessChallenge>(activeChallenge);
  requireSmileOrBlinkRef.current = requireSmileOrBlink;

  const resetPosLivenessState = (mode: 'face' | 'palm') => {
    liveBlinksRef.current = 0;
    liveSmilingRef.current = false;
    smileObservedRef.current = false;
    faceChallengeDoneRef.current = false;
    livePalmPinchCountRef.current = 0;
    livePalmObservedRef.current = false;
    palmChallengeDoneRef.current = false;
    setLiveBlinks(0);
    setLiveSmiling(false);
    setLivePalmPinchCount(0);
    setLivePalmObserved(false);
    const fresh = createRandomLivenessChallenge(mode);
    activeChallengeRef.current = fresh;
    setActiveChallenge(fresh);
  };

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const isCameraOpenRef = useRef<boolean>(false);
  isCameraOpenRef.current = isCameraOpen;
  const cameraStartedAtRef = useRef<number>(0);
  const isPosSearchingRef = useRef<boolean>(false);
  const posFaceDebounceRef = useRef<number>(0);
  const posPalmDebounceRef = useRef<number>(0);
  const searchRunIdRef = useRef<number>(0);
  const biometricModeRef = useRef<'face' | 'palm'>(biometricMode);
  biometricModeRef.current = biometricMode;

  const switchBiometricMode = (nextMode: 'face' | 'palm') => {
    searchRunIdRef.current += 1;
    isPosSearchingRef.current = false;
    posFaceDebounceRef.current = 0;
    posPalmDebounceRef.current = 0;
    biometricModeRef.current = nextMode;
    stopCamera();
    setBiometricMode(nextMode);
    setMatchedCustomer(null);
    setFaceSystemStatus('scanning');
    setCustomerPinInput('');
    setIsDepositIdentityConfirmed(false);
    resetPosLivenessState(nextMode);
    triggerHapticTap();
  };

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
    posFaceDebounceRef.current = 0;
    posPalmDebounceRef.current = 0;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(t => t.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      const existing = videoRef.current.srcObject as MediaStream | null;
      if (existing) {
        existing.getTracks().forEach(t => t.stop());
      }
      videoRef.current.srcObject = null;
    }
    setIsCameraOpen(false);
  };

  const startCamera = async (): Promise<boolean> => {
    try {
      stopCamera();
      const warmModelPromise = (
        biometricMode === 'palm'
          ? prefetchPalmModels(true)
          : prefetchFaceModels(true)
      ).catch(() => {});

      const getStreamPromise = (async () => {
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false
          });
        } catch {
          try {
            return await navigator.mediaDevices.getUserMedia({
              video: { facingMode: 'user' },
              audio: false
            });
          } catch {
            return await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false
            });
          }
        }
      })();

      const [stream] = await Promise.all([getStreamPromise, warmModelPromise]);
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      cameraStartedAtRef.current = Date.now();
      posFaceDebounceRef.current = 0;
      posPalmDebounceRef.current = 0;
      resetPosLivenessState(biometricModeRef.current);
      setMatchedCustomer(null);
      setFaceSystemStatus('scanning');
      setIsCameraOpen(true);
      return true;
    } catch (err) {
      console.warn("Camera fallback active in PapoPayWakalaPOS", err);
      stopCamera();
      toast.error('Kamera haikufunguka. Tafadhali ruhusu kamera kwenye kivinjari chako.');
      return false;
    }
  };

  // Subscribe to real Firestore + localStorage face & palm registered customers
  useEffect(() => {
    if (!isOpen) return;
    triggerSwModelPrecache(true);
    prefetchFaceModels(true).catch(() => ensureFaceModelsLoaded().catch(() => {}));
    fetch('/api/wallet/settings')
      .then((r) => r.json())
      .then((json) => {
        if (json?.ok && json?.settings) {
          setTreasuryFeeConfig(json.settings);
        }
      })
      .catch(() => {});
    prefetchPalmModels(true).catch(() => ensurePalmModelsLoaded().catch(() => {}));
    const unsub = subscribeEnrolledFaceCustomers((loaded) => {
      setRegisteredPool(loaded);
    });
    return () => unsub();
  }, [isOpen]);

  // Open modal lifecycle — keep camera closed until user clicks camera button
  useEffect(() => {
    if (isOpen) {
      stopCamera();
      setMatchedCustomer(null);
      setFaceSystemStatus('scanning');
      setTxSuccess(false);
      setCustomerPinInput('');
      setIsDepositIdentityConfirmed(false);
      speak("Kituo cha Wakala kipo tayari. Weka kiasi kisha bofya kitufe cha kamera kuskani mteja.");
    } else {
      stopCamera();
      setMatchedCustomer(null);
      setFaceSystemStatus('scanning');
      setIsConfirmingTx(false);
      setIsDepositIdentityConfirmed(false);
    }
    return () => stopCamera();
  }, [isOpen]);

  useEffect(() => {
    if (isFaceEnrollOpen || isPalmEnrollOpen) {
      stopCamera();
    }
  }, [isFaceEnrollOpen, isPalmEnrollOpen]);

  // REAL 1:N BIOMETRIC SYSTEM SEARCH (FACE ID OR PALM PAY)
  const executeLiveSystemSearch = async () => {
    if (!isCameraOpenRef.current) {
      await startCamera();
      return;
    }

    const activeMode = biometricModeRef.current;
    const runId = ++searchRunIdRef.current;
    isPosSearchingRef.current = true;
    setFaceSystemStatus('querying');
    setMatchedCustomer(null);
    setCustomerPinInput('');
    setIsDepositIdentityConfirmed(false);

    speak(
      activeMode === 'palm'
        ? 'Kiganja kimeonekana. Inalinganisha alama za kiganja kwenye mfumo wa PapoPay...'
        : 'Uso umepatikana. Inalinganisha alama za uso kwenye mfumo wa PapoPay...'
    );

    try {
      // LIVE 1:N BIOMETRIC RECOGNITION — capture frozen frame while keeping camera open for retry if liveness/quality fails
      const frozenCanvas = captureFrozenVideoCanvas(videoRef.current, true, 640);
      const blinkSnap = liveBlinksRef.current;
      const smileSnap = liveSmilingRef.current;
      const smileObservedSnap = smileObservedRef.current || faceChallengeDoneRef.current;
      const palmPinchSnap = livePalmPinchCountRef.current;
      const palmObservedSnap = livePalmObservedRef.current || palmChallengeDoneRef.current;

      if (!frozenCanvas) {
        if (searchRunIdRef.current === runId) {
          setFaceSystemStatus('scanning');
          toast.error('Kamera haiko hewani. Washa kamera kuskani.');
        }
        return;
      }

      if (activeMode === 'palm') {
        const palmCandidates = registeredPool.filter((c) => c.hasPalmEnrolled === true);
        const res = await identifyCustomerByPalm(frozenCanvas, palmCandidates, {
          mirrored: false,
          sourceAlreadyMirrored: true,
          maxDistance: 0.70,
          enforceQuality: true,
          requireLiveness: requireSmileOrBlinkRef.current,
          livenessSignals: {
            pinchCount: palmPinchSnap,
            livenessObserved: palmObservedSnap
          }
        });

        if (searchRunIdRef.current !== runId || biometricModeRef.current !== 'palm') return;

        if (res.status === 'auth_error') {
          setFaceSystemStatus('scanning');
          toast.warning(res.message || 'Thibitisha akaunti au jaribu tena.');
          return;
        }

        if (res.status === 'no_hand' || res.status === 'low_quality') {
          setFaceSystemStatus('scanning');
          toast.warning(res.message || 'Onyesha ndani ya kiganja wazi mbele ya kamera kwenye mwanga mzuri.');
          return;
        }

        if (res.status === 'spoof_suspected') {
          setFaceSystemStatus('scanning');
          speak(activeChallenge.promptSw);
          toast.warning(res.message || activeChallenge.promptSw);
          return;
        }

        if (res.status === 'matched' && res.customer) {
          const c = res.customer;
          const verified: VerifiedCustomer = {
            id: c.id,
            uid: c.uid,
            name: c.name,
            phone: c.phone,
            normalizedPhone: c.normalizedPhone,
            faceEmbeddingId: c.faceEmbeddingId || c.palmEmbeddingId || '',
            faceDescriptor: c.faceDescriptor,
            faceTemplates: c.faceTemplates,
            hasFaceEnrolled: c.hasFaceEnrolled,
            hasPalmEnrolled: true,
            palmEmbeddingId: c.palmEmbeddingId,
            palmDescriptor: c.palmDescriptor,
            palmTemplates: c.palmTemplates,
            palmPhotoUrl: c.palmPhotoUrl,
            palmHandedness: c.palmHandedness,
            biometricProfile: c.biometricProfile,
            avatar: c.palmPhotoUrl || res.probePhotoUrl || c.photoUrl || '',
            isRegistered: true,
            matchConfidence: res.match?.confidencePct || 96.5,
            biometricAssertionToken: res.biometricAssertionToken || c.biometricAssertionToken,
            source: c.source === 'local' ? 'local' : 'firestore'
          };

          stopCamera();
          setMatchedCustomer(verified);
          setFaceSystemStatus('matched');
          playPaymentChime();
          triggerHapticTap();
          speak(`Kiganja cha ${verified.name.split(' ')[0]} kimetambuliwa kwa asilimia ${Math.round(verified.matchConfidence || 96)}.`);
          toast.success(`Kiganja Kimetambuliwa: ${verified.name} (${verified.matchConfidence}%)`, { icon: '✋' });
          return;
        }

        stopCamera();
        setFaceSystemStatus('unregistered');
        setMatchedCustomer(null);
        triggerHapticTap();
        speak('Samahani, kiganja hiki hakijasajiliwa kwenye PapoPay. Tafadhali sajili kiganja kwanza.');
        toast.error(res.message || 'Kiganja Hakijasajiliwa Kwenye Mfumo!', { icon: '⚠️' });
        return;
      }

      const enrolledCandidates = registeredPool.filter((c) => c.isRegistered);
      const res = await identifyCustomerFromCamera(frozenCanvas, enrolledCandidates, {
        mirrored: false,
        maxDistance: 0.47,
        enforceQuality: true,
        requireLiveness: requireSmileOrBlinkRef.current,
        livenessSignals: {
          blinkCount: blinkSnap,
          isSmiling: smileSnap,
          smileObserved: smileObservedSnap
        }
      });

      if (searchRunIdRef.current !== runId || biometricModeRef.current !== 'face') return;

      if (res.status === 'auth_error') {
        setFaceSystemStatus('scanning');
        toast.warning(res.message || 'Thibitisha akaunti au jaribu tena.');
        return;
      }

      if (res.status === 'no_face' || res.status === 'low_quality') {
        setFaceSystemStatus('scanning');
        toast.warning(res.message || 'Weka uso katikati ya kamera kwenye mwanga mzuri na ujaribu tena.');
        return;
      }

      if (res.status === 'spoof_suspected') {
        setFaceSystemStatus('scanning');
        speak('Tafadhali tabasamu kidogo au pepesa macho kuthibitisha uhai.');
        toast.warning(res.message || 'Tafadhali tabasamu kidogo au pepesa macho kuthibitisha uhai.');
        return;
      }

      if (res.status === 'matched' && res.customer) {
        const c = res.customer;
        const verified: VerifiedCustomer = {
          id: c.id,
          uid: c.uid,
          name: c.name,
          phone: c.phone,
          normalizedPhone: c.normalizedPhone,
          faceEmbeddingId: c.faceEmbeddingId,
          faceDescriptor: c.faceDescriptor,
          faceTemplates: c.faceTemplates,
          hasFaceEnrolled: true,
          hasPalmEnrolled: c.hasPalmEnrolled,
          palmEmbeddingId: c.palmEmbeddingId,
          palmDescriptor: c.palmDescriptor,
          palmTemplates: c.palmTemplates,
          palmPhotoUrl: c.palmPhotoUrl,
          palmHandedness: c.palmHandedness,
          biometricProfile: c.biometricProfile,
          avatar: c.photoUrl,
          isRegistered: true,
          matchConfidence: res.match?.confidencePct || 96.5,
          biometricAssertionToken: res.biometricAssertionToken || c.biometricAssertionToken,
          source: c.source === 'local' ? 'local' : 'firestore'
        };

        stopCamera();
        setMatchedCustomer(verified);
        setFaceSystemStatus('matched');
        playPaymentChime();
        triggerHapticTap();
        speak(`Mteja ${verified.name.split(' ')[0]} ametambuliwa kwa uhakika wa asilimia ${Math.round(verified.matchConfidence || 96)}.`);
        toast.success(`Mteja Ametambuliwa: ${verified.name} (${verified.matchConfidence}%)`, { icon: '✅' });
        return;
      }

      const nearMissRetry =
        res.reasonCode === 'ambiguous_match' ||
        res.reasonCode === 'needs_reenroll' ||
        (Number.isFinite(res.match?.distance) && Number(res.match?.distance) <= 0.55);
      if (nearMissRetry) {
        setFaceSystemStatus('scanning');
        setMatchedCustomer(null);
        const retryMsg =
          res.message ||
          (res.reasonCode === 'needs_reenroll'
            ? 'Usajili wa uso wa mteja unahitaji kusasishwa mara moja.'
            : 'Sura inakaribia kufanana — sogea kwenye mwanga mzuri, tazama kamera moja kwa moja, na skani tena.');
        speak(retryMsg);
        toast.warning(retryMsg, { icon: '💡', duration: 6000 });
        return;
      }

      // Unregistered / Unknown visitor -> NEVER fall back to Baraka!
      stopCamera();
      setFaceSystemStatus('unregistered');
      setMatchedCustomer(null);
      triggerHapticTap();
      speak("Samahani, uso huu haujasajiliwa kwenye mfumo wa PapoPay. Tafadhali sajili uso wa mteja kwanza.");
      toast.error(res.message || "Uso Haujasajiliwa Kwenye Mfumo!", { icon: '⚠️' });
    } finally {
      if (searchRunIdRef.current === runId) {
        isPosSearchingRef.current = false;
      }
    }
  };

  const handleFaceTracked = (data: FaceTrackResult) => {
    if (!isCameraOpenRef.current) return;
    setLiveConfidence(data.confidence);
    setLiveLux(data.brightness);
    setLiveDistance(data.distanceCm);
    setLiveYaw(data.headYaw);
    setLiveSharpness(data.sharpness);
    setLiveBlinks(data.blinkCount);
    setLiveSmiling(data.isSmiling);

    liveBlinksRef.current = Math.max(liveBlinksRef.current, data.blinkCount || 0);
    liveSmilingRef.current = Boolean(data.isSmiling);
    if (data.isSmiling || data.smileScore >= 0.42) {
      smileObservedRef.current = true;
    }

    if (requireSmileOrBlinkRef.current && biometricModeRef.current === 'face') {
      const prev = activeChallengeRef.current;
      if (prev.mode === 'face') {
        const next = evaluateFaceChallengeFrame(prev, { ...data, yawDeg: data.headYaw });
        activeChallengeRef.current = next;
        if (next.completed) faceChallengeDoneRef.current = true;
        if (next.completed !== prev.completed || next.progress !== prev.progress) {
          setActiveChallenge(next);
        }
      }
    }

    if (biometricModeRef.current !== 'face') return;
    if (Date.now() - cameraStartedAtRef.current < 900) {
      setLiveQualityHint(data.qualityHint);
      return;
    }

    const livenessReady =
      !requireSmileOrBlinkRef.current ||
      liveBlinksRef.current > 0 ||
      liveSmilingRef.current ||
      smileObservedRef.current ||
      faceChallengeDoneRef.current;

    if (
      data.detected &&
      data.usingRealLandmarks &&
      data.qualityOk &&
      data.qualityScore >= 50 &&
      data.sharpness >= 16
    ) {
      if (!livenessReady) {
        posFaceDebounceRef.current = 0;
        setLiveQualityHint('Tabasamu kidogo 😊 au pepesa macho 😉');
        return;
      }
      setLiveQualityHint('Uhai Umethibitishwa ✓ Inascan...');
      if (faceSystemStatus === 'scanning' && !isPosSearchingRef.current) {
        posFaceDebounceRef.current++;
        if (posFaceDebounceRef.current >= 3) {
          posFaceDebounceRef.current = 0;
          executeLiveSystemSearch();
        }
      }
    } else {
      setLiveQualityHint(data.qualityHint);
      posFaceDebounceRef.current = 0;
    }
  };

  const handlePalmTracked = (data: PalmTrackResult) => {
    if (!isCameraOpenRef.current) return;
    setLivePalmConfidence(data.confidence);
    setLiveLux(data.brightness);
    setLiveDistance(data.distanceCm);
    setLivePalmPinchCount(data.pinchCount);
    setLivePalmObserved(data.livenessObserved);

    livePalmPinchCountRef.current = Math.max(livePalmPinchCountRef.current, data.pinchCount || 0);
    if (data.livenessObserved) livePalmObservedRef.current = true;

    if (requireSmileOrBlinkRef.current && biometricModeRef.current === 'palm') {
      const prev = activeChallengeRef.current;
      if (prev.mode === 'palm') {
        const next = evaluatePalmChallengeFrame(prev, data);
        activeChallengeRef.current = next;
        if (next.completed) palmChallengeDoneRef.current = true;
        if (next.completed !== prev.completed || next.progress !== prev.progress) {
          setActiveChallenge(next);
        }
      }
    }

    if (biometricModeRef.current !== 'palm') return;
    if (Date.now() - cameraStartedAtRef.current < 850) {
      setLivePalmQualityHint(data.qualityHint);
      return;
    }

    const palmLivenessReady =
      !requireSmileOrBlinkRef.current ||
      livePalmObservedRef.current ||
      livePalmPinchCountRef.current > 0 ||
      palmChallengeDoneRef.current;

    if (data.detected && data.isPalmFacing && data.isPalmOpen && data.qualityOk) {
      if (!palmLivenessReady) {
        posPalmDebounceRef.current = 0;
        setLivePalmQualityHint('Fumbua kiganja kisha kunja vidole kidogo...');
        return;
      }
      setLivePalmQualityHint('Uhai Umethibitishwa ✓ Inascan...');
      if (faceSystemStatus === 'scanning' && !isPosSearchingRef.current) {
        posPalmDebounceRef.current++;
        if (posPalmDebounceRef.current >= 3) {
          posPalmDebounceRef.current = 0;
          executeLiveSystemSearch();
        }
      }
    } else {
      setLivePalmQualityHint(data.qualityHint);
      posPalmDebounceRef.current = 0;
    }
  };

  // Adjust Business Type
  const handleBusinessTypeChange = (type: BusinessType) => {
    setBusinessType(type);
    if (type === 'duka') {
      setBusinessName('Duka la Rejareja & Supermarket - Mikocheni');
      setOperation('merchant_checkout');
      setCartItems([
        { ...MERCHANT_ITEMS_PRESETS.duka[0], qty: 1 },
        { ...MERCHANT_ITEMS_PRESETS.duka[2], qty: 1 }
      ]);
    } else if (type === 'mgahawa') {
      setBusinessName('Mgahawa wa Papo Hapo & Grill - Masaki');
      setOperation('merchant_checkout');
      setCartItems([
        { ...MERCHANT_ITEMS_PRESETS.mgahawa[0], qty: 1 },
        { ...MERCHANT_ITEMS_PRESETS.mgahawa[4], qty: 2 }
      ]);
    } else if (type === 'hotel') {
      setBusinessName('Papo Luxury Hotel & Lodging - Serena Beach');
      setOperation('merchant_checkout');
      setCartItems([
        { ...MERCHANT_ITEMS_PRESETS.hotel[0], qty: 1 },
        { ...MERCHANT_ITEMS_PRESETS.hotel[2], qty: 1 }
      ]);
    } else {
      setBusinessName('Wakala wa PapoPay - Dar Express');
      setOperation('face_deposit');
    }
    triggerHapticTap();
  };

  const cartTotal = cartItems.reduce((sum, item) => sum + (item.price * item.qty), 0);

  // Cart Management
  const handleAddToCart = (item: { id: string; name: string; price: number; icon: string }) => {
    triggerHapticTap();
    setCartItems(prev => {
      const existing = prev.find(i => i.id === item.id);
      if (existing) {
        return prev.map(i => i.id === item.id ? { ...i, qty: i.qty + 1 } : i);
      }
      return [...prev, { ...item, qty: 1 }];
    });
    toast.success(`Imeongezwa: ${item.name}`);
  };

  const handleUpdateQty = (itemId: string, delta: number) => {
    triggerHapticTap();
    setCartItems(prev => prev.map(item => {
      if (item.id === itemId) {
        const newQty = item.qty + delta;
        return newQty > 0 ? { ...item, qty: newQty } : null;
      }
      return item;
    }).filter(Boolean) as any);
  };

  // CONFIRM TRANSACTION (ONLY WHEN CUSTOMER IS MATCHED & VERIFIED + PIN FOR CASH-OUT)
  const handleConfirmTransaction = async () => {
    if (!matchedCustomer || isConfirmingTx) return;

    let transactionAmount = 0;
    let operationTitle = '';
    let opType: 'deposit' | 'withdraw' | 'merchant_pos' = 'deposit';

    if (operation === 'face_deposit') {
      transactionAmount = depositAmount;
      operationTitle = 'Wakala Kuweka Pesa (Cash-In)';
      opType = 'deposit';
      if (transactionAmount <= 0) {
        toast.error("Weka kiasi sahihi cha kuweka!");
        return;
      }
      if (wakalaFloatBalance < transactionAmount) {
        toast.error(`Salio la float halitoshi! (Float: TZS ${wakalaFloatBalance.toLocaleString()})`);
        return;
      }
      if (!isDepositIdentityConfirmed) {
        toast.error('Tafadhali mteja athibitishe kwanza kama akaunti hii ni yake!');
        speak('Mteja athibitishe kwanza kama ndiye yeye.');
        triggerHapticTap();
        return;
      }
      if (!/^\d{4,6}$/.test(customerPinInput.trim())) {
        toast.error('Mteja aingize PIN yake ya siri ya tarakimu 4 kukamilisha kuweka pesa!');
        speak('Tafadhali mteja aweke PIN yake ya siri.');
        triggerHapticTap();
        return;
      }
    } else if (operation === 'face_withdraw') {
      transactionAmount = withdrawAmount;
      operationTitle = 'Wakala Kutoa Pesa (Cash-Out)';
      opType = 'withdraw';
      if (transactionAmount <= 0) {
        toast.error("Weka kiasi sahihi cha kutoa!");
        return;
      }
      if (!/^\d{4,6}$/.test(customerPinInput.trim())) {
        toast.error('Mteja aingize PIN yake ya siri ya tarakimu 4 ili kutoa pesa!');
        speak('Tafadhali weka PIN ya siri ya mteja.');
        triggerHapticTap();
        return;
      }
    } else {
      transactionAmount = cartTotal;
      operationTitle = `Malipo ya ${businessType === 'duka' ? 'Duka' : businessType === 'mgahawa' ? 'Mgahawa' : 'Hotel'}`;
      opType = 'merchant_pos';
      if (transactionAmount <= 0) {
        toast.error("Weka bidhaa au huduma kwenye bili!");
        return;
      }
    }

    setIsConfirmingTx(true);
    speak(
      biometricMode === 'palm'
        ? 'Inathibitisha muamala kwa bayometriki ya kiganja...'
        : 'Inathibitisha muamala kwa bayometriki ya uso...'
    );

    try {
      const activeBreakdown =
        operation === 'face_deposit'
          ? cashInBreakdown
          : operation === 'face_withdraw'
          ? cashOutBreakdown
          : null;
      const estCommission =
        operation === 'face_deposit'
          ? cashInBreakdown.wakalaCommission
          : operation === 'face_withdraw'
          ? cashOutBreakdown.wakalaCommission
          : Math.max(50, Math.round((transactionAmount * (treasuryFeeConfig.wakalaWithdrawCommissionPercent ?? 1.2)) / 100));
      const newTxId = `POS-TX-${Date.now().toString().slice(-6)}`;
      const needsPin = operation === 'face_withdraw' || operation === 'face_deposit';

      const txRes = await recordWakalaFaceTransaction({
        customer: {
          id: matchedCustomer.id,
          uid: matchedCustomer.uid,
          name: matchedCustomer.name,
          phone: matchedCustomer.phone,
          normalizedPhone: matchedCustomer.normalizedPhone || normalizeTzPhone(matchedCustomer.phone),
          faceEmbeddingId: matchedCustomer.faceEmbeddingId,
          faceDescriptor: matchedCustomer.faceDescriptor,
          palmEmbeddingId: matchedCustomer.palmEmbeddingId,
          hasPalmEnrolled: matchedCustomer.hasPalmEnrolled,
          photoUrl: matchedCustomer.avatar,
          isRegistered: true,
          biometricAssertionToken: matchedCustomer.biometricAssertionToken,
          source: matchedCustomer.source
        },
        txId: newTxId,
        type: opType,
        typeLabel: operationTitle,
        amount: transactionAmount,
        commission: estCommission,
        customerPin: needsPin ? customerPinInput.trim() : undefined,
        requirePin: needsPin,
        biometricAssertionToken: matchedCustomer.biometricAssertionToken,
        wakalaId,
        wakalaName: businessName,
        securityMethod:
          biometricMode === 'palm'
            ? operation === 'face_deposit'
              ? 'AI Palm Pay + Uthibitisho + PIN'
              : operation === 'face_withdraw'
              ? 'AI Palm Pay + PIN'
              : 'AI Palm Pay 1:N'
            : operation === 'face_deposit'
            ? 'AI Face ID + Uthibitisho + PIN'
            : operation === 'face_withdraw'
            ? 'AI Face ID + PIN'
            : 'AI Face ID 1:N',
        faceConfidence: matchedCustomer.matchConfidence
      });

      const finalCommission = typeof txRes?.commission === 'number' ? txRes.commission : estCommission;
      setTxSuccess(true);
      playPaymentChime();
      triggerHapticTap();
      if (typeof txRes?.wakalaNewCommission === 'number') {
        setTotalCommissionEarned(txRes.wakalaNewCommission);
      } else {
        setTotalCommissionEarned(prev => prev + finalCommission);
      }
      setCustomerPinInput('');
      setIsDepositIdentityConfirmed(false);

      if (operation === 'face_deposit') {
        if (typeof txRes?.wakalaNewFloat === 'number') {
          setWakalaFloatBalance(txRes.wakalaNewFloat);
        } else {
          setWakalaFloatBalance(prev => Math.max(0, prev - cashInBreakdown.wakalaFloatDebit));
        }
        if (onBalanceDeposit) onBalanceDeposit(transactionAmount, matchedCustomer.name);
        speak(`Pesa shilingi ${transactionAmount.toLocaleString()} zimewekwa kikamilifu kwenye akaunti ya ${matchedCustomer.name.split(' ')[0]}.`);
        toast.success(`✨ +TZS ${transactionAmount.toLocaleString()} • Pesa Imewekwa`, {
          description: `💎 Kamisheni +TZS ${finalCommission.toLocaleString()} • 📲 Risiti imetumwa WhatsApp`,
        });
        pushNotificationService.showPaymentNotification({
          kind: 'deposit',
          amount: transactionAmount,
          commission: finalCommission,
          customerName: matchedCustomer.name,
          customerPhone: matchedCustomer.phone,
          methodLabel: biometricMode === 'palm' ? 'Palm Pay + PIN' : 'Face ID + PIN',
          reference: newTxId,
          url: '/wakala',
        }).catch(() => {});
      } else if (operation === 'face_withdraw') {
        if (typeof txRes?.wakalaNewFloat === 'number') {
          setWakalaFloatBalance(txRes.wakalaNewFloat);
        } else {
          setWakalaFloatBalance(prev => prev + cashOutBreakdown.wakalaFloatCredit);
        }
        if (onBalanceWithdraw) onBalanceWithdraw(transactionAmount, matchedCustomer.name);
        speak(`Kutoa pesa shilingi ${transactionAmount.toLocaleString()} kumethibitishwa. Mkabidhi mteja pesa taslimu.`);
        toast.success(`💸 -TZS ${transactionAmount.toLocaleString()} • Kutoa Pesa`, {
          description: `Mkabidhi mteja taslimu • 📲 Risiti ya siri imetumwa WhatsApp`,
        });
        pushNotificationService.showPaymentNotification({
          kind: 'withdraw',
          amount: transactionAmount,
          commission: finalCommission,
          customerName: matchedCustomer.name,
          customerPhone: matchedCustomer.phone,
          methodLabel: biometricMode === 'palm' ? 'Palm Pay + PIN' : 'Face ID + PIN',
          reference: newTxId,
          url: '/wakala',
        }).catch(() => {});
      } else {
        if (typeof txRes?.wakalaNewFloat === 'number') {
          setWakalaFloatBalance(txRes.wakalaNewFloat);
        } else {
          setWakalaFloatBalance(prev => Math.max(0, prev - transactionAmount));
        }
        speak(`Malipo ya bili ya shilingi ${transactionAmount.toLocaleString()} yamethibitishwa.`);
        toast.success(`⚡ TZS ${transactionAmount.toLocaleString()} • Bili Imelipwa`, {
          description: `✅ Imekamilika • 💎 Kamisheni +TZS ${finalCommission.toLocaleString()}`,
        });
        pushNotificationService.showPaymentNotification({
          kind: 'bill',
          amount: transactionAmount,
          commission: finalCommission,
          customerName: matchedCustomer.name,
          customerPhone: matchedCustomer.phone,
          serviceLabel: operationTitle || 'Bili',
          methodLabel: biometricMode === 'palm' ? 'Palm Pay + PIN' : 'Face ID + PIN',
          reference: newTxId,
          url: '/wakala',
        }).catch(() => {});
      }

      setLastReceipt({
        id: newTxId,
        title: operationTitle,
        customerName: matchedCustomer.name,
        customerPhone: matchedCustomer.phone,
        amount: transactionAmount,
        commission: finalCommission,
        fee: typeof txRes?.fee === 'number' ? txRes.fee : activeBreakdown?.customerFee ?? 0,
        wakalaId,
        businessName,
        time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
        date: 'Leo'
      });

      setTimeout(() => setTxSuccess(false), 3000);
    } catch (err: any) {
      console.error('POS tx error:', err);
      toast.error(err?.message || 'Hitilafu imetokea wakati wa kuthibitisha muamala.');
    } finally {
      setIsConfirmingTx(false);
    }
  };

  // When Face Registration succeeds
  const handleEnrollSuccess = (data: {
    name: string;
    phone: string;
    embeddingId: string;
    photoUrl?: string;
    faceDescriptor?: number[];
    faceTemplates?: FaceTemplateEntry[];
    pin?: string;
    customer?: RegisteredFaceCustomer;
  }) => {
    setIsFaceEnrollOpen(false);

    const c = data.customer;
    const newCust: VerifiedCustomer = {
      id: c?.id || `cust_${Date.now()}`,
      uid: c?.uid,
      name: c?.name || data.name,
      phone: c?.phone || data.phone,
      normalizedPhone: c?.normalizedPhone || normalizeTzPhone(data.phone),
      faceEmbeddingId: c?.faceEmbeddingId || data.embeddingId,
      faceDescriptor: c?.faceDescriptor || data.faceDescriptor,
      faceTemplates: c?.faceTemplates || data.faceTemplates,
      avatar: c?.photoUrl || data.photoUrl || '',
      isRegistered: true,
      matchConfidence: 99.6,
      biometricAssertionToken: c?.biometricAssertionToken,
      source: 'firestore'
    };
    setMatchedCustomer(newCust);
    setFaceSystemStatus('matched');
    playPaymentChime();
    toast.success(`Hongera ${newCust.name}! Uso umesajiliwa na kutambuliwa.`, { icon: '🎉' });
    speak(`Uso wako sasa upo kwenye mfumo, ${newCust.name.split(' ')[0]}. Sasa unaweza kuweka au kutoa pesa.`);
  };

  // When Palm Registration succeeds
  const handlePalmEnrollSuccess = (data: {
    name: string;
    phone: string;
    palmEmbeddingId: string;
    palmPhotoUrl?: string;
    palmDescriptor?: number[];
    palmTemplates?: PalmTemplateEntry[];
    palmHandedness?: 'Left' | 'Right';
    customer?: RegisteredFaceCustomer;
  }) => {
    setIsPalmEnrollOpen(false);
    const c = data.customer;
    const newCust: VerifiedCustomer = {
      id: c?.id || `cust_${Date.now()}`,
      uid: c?.uid,
      name: c?.name || data.name,
      phone: c?.phone || data.phone,
      normalizedPhone: c?.normalizedPhone || normalizeTzPhone(data.phone),
      faceEmbeddingId: c?.faceEmbeddingId || data.palmEmbeddingId,
      hasFaceEnrolled: c?.hasFaceEnrolled,
      hasPalmEnrolled: true,
      palmEmbeddingId: c?.palmEmbeddingId || data.palmEmbeddingId,
      palmDescriptor: c?.palmDescriptor || data.palmDescriptor,
      palmTemplates: c?.palmTemplates || data.palmTemplates,
      palmPhotoUrl: c?.palmPhotoUrl || data.palmPhotoUrl,
      palmHandedness: c?.palmHandedness || data.palmHandedness,
      biometricProfile: c?.biometricProfile,
      avatar: c?.palmPhotoUrl || c?.photoUrl || data.palmPhotoUrl || '',
      isRegistered: true,
      matchConfidence: 99.4,
      biometricAssertionToken: c?.biometricAssertionToken,
      source: 'firestore'
    };
    setMatchedCustomer(newCust);
    setFaceSystemStatus('matched');
    playPaymentChime();
    toast.success(`Hongera ${newCust.name}! Kiganja kimesajiliwa na kutambuliwa.`, { icon: '✋' });
    speak(`Kiganja chako sasa kipo kwenye mfumo, ${newCust.name.split(' ')[0]}. Sasa unaweza kuweka au kutoa pesa.`);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-xl">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 15 }}
        className="relative w-full max-w-5xl bg-[#090e1a] border border-cyan-500/30 rounded-3xl sm:rounded-[36px] overflow-hidden shadow-2xl shadow-cyan-950/80 flex flex-col max-h-[95vh] sm:max-h-[92vh] text-white"
      >
        {/* TOP MODAL HEADER */}
        <div className="p-3 sm:p-5 flex items-center justify-between border-b border-white/10 bg-[#0c1424]">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-cyan-500/20 border border-cyan-400 text-cyan-400 flex items-center justify-center shadow-lg shadow-cyan-500/20 shrink-0">
              <Store className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <h3 className="text-sm sm:text-lg font-black tracking-tight text-white truncate">
                  PapoPay Wakala POS
                </h3>
                <span className="px-1.5 sm:px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-[9px] sm:text-[10px] font-mono font-bold border border-cyan-500/30 shrink-0">
                  {wakalaId}
                </span>
              </div>
              <p className="text-[10px] sm:text-xs text-neutral-400 font-medium truncate max-w-[180px] sm:max-w-md">
                {businessName} &bull; Malipo ya Uso &amp; Kiganja (Palm Pay)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="w-9 h-9 rounded-full bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center justify-center transition-colors"
              title={soundEnabled ? 'Zima sauti' : 'Washa sauti'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-cyan-400" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* BUSINESS TYPE & FLOAT METRICS BAR */}
        <div className="px-4 sm:px-6 py-2.5 bg-black/50 border-b border-white/5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            <span className="text-[11px] text-neutral-400 font-bold mr-1">Eneo Lako:</span>
            <button
              type="button"
              onClick={() => handleBusinessTypeChange('general_wakala')}
              className={`px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-all text-xs ${
                businessType === 'general_wakala'
                  ? 'bg-cyan-500 text-neutral-950 shadow-md font-black'
                  : 'bg-white/5 text-neutral-300 hover:bg-white/10'
              }`}
            >
              <Banknote className="w-3.5 h-3.5" />
              <span>Wakala Mkuu</span>
            </button>

            <button
              type="button"
              onClick={() => handleBusinessTypeChange('duka')}
              className={`px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-all text-xs ${
                businessType === 'duka'
                  ? 'bg-cyan-500 text-neutral-950 shadow-md font-black'
                  : 'bg-white/5 text-neutral-300 hover:bg-white/10'
              }`}
            >
              <Store className="w-3.5 h-3.5" />
              <span>Duka &amp; Supermarket</span>
            </button>

            <button
              type="button"
              onClick={() => handleBusinessTypeChange('mgahawa')}
              className={`px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-all text-xs ${
                businessType === 'mgahawa'
                  ? 'bg-cyan-500 text-neutral-950 shadow-md font-black'
                  : 'bg-white/5 text-neutral-300 hover:bg-white/10'
              }`}
            >
              <Utensils className="w-3.5 h-3.5" />
              <span>Mgahawa / Bar</span>
            </button>

            <button
              type="button"
              onClick={() => handleBusinessTypeChange('hotel')}
              className={`px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-all text-xs ${
                businessType === 'hotel'
                  ? 'bg-cyan-500 text-neutral-950 shadow-md font-black'
                  : 'bg-white/5 text-neutral-300 hover:bg-white/10'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Hotel &amp; Lodging</span>
            </button>
          </div>

          <div className="flex items-center gap-4 text-xs font-mono">
            <div className="flex items-center gap-1.5">
              <span className="text-neutral-400">Float ya Wakala:</span>
              <span className="font-bold text-cyan-400">
                TZS {wakalaFloatBalance.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-neutral-400">Kamisheni Yako:</span>
              <span className="font-bold text-emerald-400 flex items-center gap-1">
                <Coins className="w-3.5 h-3.5" />
                +TZS {totalCommissionEarned.toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        {/* MAIN GRID: 2 COLUMNS (CAMERA & CONTROLS) */}
        <div className="p-3 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 overflow-y-auto">
          {/* LEFT COLUMN: LIVE BIOMETRIC CAMERA & REAL-TIME FACE RECOGNITION (7 COLS) */}
          <div className="lg:col-span-7 flex flex-col items-center space-y-3 sm:space-y-4">
            {/* OPERATION TABS (DEPOSIT / WITHDRAW / POS BILL) */}
            <div className="w-full grid grid-cols-3 gap-1 sm:gap-2 bg-neutral-900/80 p-1 sm:p-1.5 rounded-2xl border border-white/5">
              <button
                type="button"
                onClick={() => {
                  setOperation('face_deposit');
                  triggerHapticTap();
                }}
                className={`py-2 sm:py-2.5 px-1 sm:px-2 rounded-xl text-[10px] sm:text-xs font-black uppercase tracking-tight sm:tracking-wider flex items-center justify-center gap-1 sm:gap-1.5 transition-all ${
                  operation === 'face_deposit'
                    ? 'bg-emerald-500 text-neutral-950 shadow-lg font-black'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <ArrowDownLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="truncate">Weka (Cash-In)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOperation('face_withdraw');
                  triggerHapticTap();
                }}
                className={`py-2 sm:py-2.5 px-1 sm:px-2 rounded-xl text-[10px] sm:text-xs font-black uppercase tracking-tight sm:tracking-wider flex items-center justify-center gap-1 sm:gap-1.5 transition-all ${
                  operation === 'face_withdraw'
                    ? 'bg-amber-500 text-neutral-950 shadow-lg font-black'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="truncate">Toa (Cash-Out)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOperation('merchant_checkout');
                  triggerHapticTap();
                }}
                className={`py-2 sm:py-2.5 px-1 sm:px-2 rounded-xl text-[10px] sm:text-xs font-black uppercase tracking-tight sm:tracking-wider flex items-center justify-center gap-1 sm:gap-1.5 transition-all ${
                  operation === 'merchant_checkout'
                    ? 'bg-cyan-500 text-neutral-950 shadow-lg font-black'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <ScanFace className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="truncate">Lipa Bili / POS</span>
              </button>
            </div>

            {/* BIOMETRIC MODE SWITCHER: FACE ID vs PALM PAY */}
            <div className="w-full flex items-center justify-between gap-2 bg-neutral-900/70 px-3 py-2 rounded-2xl border border-white/10">
              <span className="text-[11px] font-bold text-neutral-300">Njia ya Bayometriki:</span>
              <div className="flex items-center gap-1 bg-black/50 p-1 rounded-xl border border-white/10 text-[11px]">
                <button
                  type="button"
                  onClick={() => switchBiometricMode('face')}
                  className={`px-3 py-1 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    biometricMode === 'face'
                      ? 'bg-cyan-500 text-neutral-950 font-black'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  <ScanFace className="w-3.5 h-3.5" />
                  <span>Uso (Face ID)</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchBiometricMode('palm')}
                  className={`px-3 py-1 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    biometricMode === 'palm'
                      ? 'bg-emerald-500 text-neutral-950 font-black'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  <Hand className="w-3.5 h-3.5" />
                  <span>Kiganja (Palm Pay)</span>
                </button>
              </div>
            </div>

            {/* CAMERA VIEWPORT WITH BIOMETRIC HUD */}
            <div className={`relative w-full aspect-video sm:aspect-[4/3] rounded-3xl overflow-hidden border-4 bg-black flex items-center justify-center shadow-2xl ${
              biometricMode === 'palm' ? 'border-emerald-500/45 shadow-emerald-950/50' : 'border-cyan-500/40 shadow-cyan-950/60'
            }`}>
              {/* Live Video Feed */}
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`absolute inset-0 w-full h-full object-cover scale-x-[-1] transition-opacity duration-200 ${
                  isCameraOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />

              {/* Biometric Canvas Overlay: Face Mesh or Palm HandLandmarker */}
              {biometricMode === 'palm' ? (
                <BiometricPalmCanvas
                  videoRef={videoRef}
                  isVideoActive={isCameraOpen}
                  onPalmTracked={handlePalmTracked}
                  mirrored={true}
                  phase={
                    faceSystemStatus === 'unregistered'
                      ? 'unregistered'
                      : faceSystemStatus === 'matched'
                      ? 'success'
                      : faceSystemStatus === 'querying'
                      ? 'verifying'
                      : 'align_center'
                  }
                  isUnregistered={faceSystemStatus === 'unregistered'}
                  hudMode={hudMode}
                  palmConfidence={faceSystemStatus === 'matched' ? (matchedCustomer?.matchConfidence ?? livePalmConfidence) : livePalmConfidence}
                  lightingQuality={liveLux}
                  distanceCm={liveDistance}
                />
              ) : (
                <BiometricFaceCanvas
                  videoRef={videoRef}
                  isVideoActive={isCameraOpen}
                  onFaceTracked={handleFaceTracked}
                  mirrored={true}
                  phase={
                    faceSystemStatus === 'unregistered'
                      ? 'unregistered'
                      : faceSystemStatus === 'matched'
                      ? 'success'
                      : faceSystemStatus === 'querying'
                      ? 'verifying'
                      : 'align_center'
                  }
                  isUnregistered={faceSystemStatus === 'unregistered'}
                  hudMode={hudMode}
                  faceConfidence={faceSystemStatus === 'matched' ? (matchedCustomer?.matchConfidence ?? liveConfidence) : liveConfidence}
                  lightingQuality={liveLux}
                  distanceCm={liveDistance}
                  headYaw={liveYaw}
                />
              )}

              {/* Standby Overlay when Camera is Closed */}
              {!isCameraOpen && faceSystemStatus === 'scanning' && !txSuccess && (
                <div className="absolute inset-0 z-30 bg-[#060b16]/95 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center space-y-3">
                  <div className="w-16 h-16 rounded-2xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 flex items-center justify-center shadow-[0_0_25px_rgba(6,182,212,0.2)]">
                    <Camera className="w-8 h-8" />
                  </div>
                  <div className="space-y-1 max-w-xs">
                    <h4 className="text-sm sm:text-base font-black text-white">
                      Kamera Imezimwa (Standby)
                    </h4>
                    <p className="text-[11px] text-neutral-400 leading-relaxed">
                      Bofya kitufe hapa chini kufungua kamera kwa {biometricMode === 'palm' ? 'Kiganja (Palm Pay)' : 'Uso (Face ID)'}. Baada ya kuskani itajifunga kiotomatiki.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => startCamera()}
                    className="px-5 py-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center gap-2 cursor-pointer active:scale-95 transition-all"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Washa Kamera Kuskani</span>
                  </button>
                </div>
              )}

              {/* Top Corner AI Badge + Manual Close (Only while camera active or showing result) */}
              {(isCameraOpen || faceSystemStatus !== 'scanning') && (
                <>
                  <div className="absolute top-3 left-3 z-20 flex items-center gap-2 max-w-[64%]">
                    <span className={`px-2.5 py-1 rounded-xl backdrop-blur-md text-[10px] font-mono border flex items-center gap-1.5 truncate tabular-nums ${
                      faceSystemStatus === 'matched'
                        ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                        : faceSystemStatus === 'unregistered'
                        ? 'bg-amber-950/80 text-amber-300 border-amber-500/40'
                        : 'bg-black/75 text-cyan-300 border-cyan-500/30'
                    }`}>
                      {faceSystemStatus === 'querying' ? (
                        <RefreshCw className="w-3 h-3 text-cyan-400 animate-spin shrink-0" />
                      ) : faceSystemStatus === 'matched' ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                      ) : (
                        <Sparkles className="w-3 h-3 text-cyan-400 shrink-0" />
                      )}
                      <span className="truncate">
                        {faceSystemStatus === 'querying'
                          ? 'Inatafuta kwenye mfumo...'
                          : faceSystemStatus === 'matched'
                          ? `${biometricMode === 'palm' ? 'Kiganja' : 'Sura'} Imethibitishwa ${(matchedCustomer?.matchConfidence ?? 96.5).toFixed(1)}%`
                          : faceSystemStatus === 'unregistered'
                          ? `${biometricMode === 'palm' ? 'Kiganja Hakipo' : 'Sura Haipo'} Kwenye Mfumo`
                          : !isCameraOpen
                          ? 'Kamera Imezimwa'
                          : biometricMode === 'palm'
                          ? `${livePalmQualityHint} · ${Math.round(livePalmConfidence)}%`
                          : `${liveQualityHint} · Uwazi ${Math.round(liveSharpness)}%`}
                      </span>
                    </span>
                    {isCameraOpen && (
                      <button
                        type="button"
                        onClick={() => stopCamera()}
                        className="px-2.5 py-1 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <X className="w-3 h-3" />
                        <span>Funga</span>
                      </button>
                    )}
                  </div>

                  {/* HUD Mode Switcher button */}
                  {isCameraOpen && (
                    <div className="absolute top-3 right-3 z-20 flex items-center gap-1 bg-black/80 backdrop-blur-md p-1 rounded-xl border border-white/10 text-[10px]">
                      {(['mesh', 'neural_box', 'liveness_depth'] as BiometricHudMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setHudMode(m)}
                          className={`px-2 py-0.5 rounded-lg cursor-pointer ${
                            hudMode === m ? 'bg-cyan-500 text-neutral-950 font-bold' : 'text-neutral-400 hover:text-white'
                          }`}
                        >
                          {m === 'mesh' ? (biometricMode === 'palm' ? '21-Joints' : '68-Mesh') : m === 'neural_box' ? 'YOLO' : 'Depth'}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}

              {/* CASE 1: UNREGISTERED BIOMETRIC ALERT OVERLAY */}
              {faceSystemStatus === 'unregistered' && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="absolute inset-0 z-30 bg-amber-950/92 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center"
                >
                  <div className="w-16 h-16 rounded-full bg-amber-500 text-neutral-950 flex items-center justify-center mb-3 shadow-[0_0_35px_#f59e0b] animate-bounce">
                    <UserX className="w-8 h-8 stroke-[2.5]" />
                  </div>
                  <span className="px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-mono font-black border border-amber-500/40 uppercase mb-1">
                    {biometricMode === 'palm' ? 'KIGANJA HAKIPO KWENYE MFUMO!' : 'SURA HAIPO KWENYE MFUMO!'}
                  </span>
                  <h3 className="text-xl font-black text-white">
                    {biometricMode === 'palm' ? 'KIGANJA HAKIJASAJILIWA' : 'USO HAUJASAJILIWA'}
                  </h3>
                  <p className="text-amber-200 text-xs font-medium mt-1 max-w-xs">
                    {biometricMode === 'palm'
                      ? 'Kiganja chako hakijapatikana kwenye kanzidata ya PapoPay. Bofya hapa chini kukisajili papo hapo.'
                      : 'Sura yako haijapatikana kwenye kanzidata ya PapoPay. Ili uweze kuweka au kutoa pesa, tafadhali bofya kitufe cha chini ili usajiliwe hapo hapo.'}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => (biometricMode === 'palm' ? setIsPalmEnrollOpen(true) : setIsFaceEnrollOpen(true))}
                      className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center gap-2 active:scale-95 transition-all cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>
                        {biometricMode === 'palm'
                          ? 'Sajili Kiganja Chako Sasa'
                          : 'Sajili Uso Wako Sasa (Fomu ya Usajili)'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => startCamera()}
                      className="px-4 py-3.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Skani Tena</span>
                    </button>
                  </div>
                </motion.div>
              )}

              {/* SUCCESS POPUP AFTER CONFIRMATION */}
              {txSuccess && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="absolute inset-0 z-30 bg-emerald-950/92 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center"
                >
                  <div className="w-16 h-16 rounded-full bg-emerald-500 text-white flex items-center justify-center mb-2 shadow-[0_0_35px_#10b981] animate-bounce">
                    <CheckCircle2 className="w-9 h-9" />
                  </div>
                  <h3 className="text-xl font-black text-white">
                    MUAMALA UMEKAMILIKA!
                  </h3>
                  <p className="text-emerald-300 text-xs font-bold mt-1">
                    {matchedCustomer?.name} &bull; Uthibitisho {(matchedCustomer?.matchConfidence ?? 99.0).toFixed(1)}%
                  </p>
                </motion.div>
              )}

              {/* Active Liveness Prompt Overlay (Only while camera is active) */}
              {isCameraOpen && requireSmileOrBlink && faceSystemStatus === 'scanning' && (
                <div className="absolute bottom-3 left-3 right-3 z-20 flex justify-center pointer-events-none">
                  <div
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border backdrop-blur-md flex items-center gap-2 ${
                      activeChallenge.completed
                        ? 'bg-emerald-950/90 border-emerald-400/50 text-emerald-300'
                        : 'bg-black/80 border-amber-400/40 text-amber-200'
                    }`}
                  >
                    <span>
                      {activeChallenge.completed
                        ? 'Uhai Umethibitishwa ✓'
                        : `Zoezi la Uhai: ${activeChallenge.promptSw}`}
                    </span>
                  </div>
                </div>
              )}

              {/* CASE 2: MATCHED CUSTOMER */}
              {matchedCustomer && faceSystemStatus === 'matched' && (
                <div className="absolute bottom-3 inset-x-3 z-20 bg-black/85 backdrop-blur-md p-3 rounded-2xl border border-emerald-500/40 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    {matchedCustomer.avatar ? (
                      <img
                        src={matchedCustomer.avatar}
                        alt="Avatar"
                        className="w-10 h-10 rounded-full object-cover border-2 border-emerald-400"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-300 font-black text-sm flex items-center justify-center border-2 border-emerald-400">
                        {matchedCustomer.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-black text-white leading-tight">
                          {matchedCustomer.name}
                        </p>
                        <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-mono">
                          {biometricMode === 'palm' ? 'PALM VERIFIED ✓' : 'VERIFIED ✓'}
                        </span>
                      </div>
                      <p className="text-[10px] text-neutral-300 font-mono">
                        Simu: {matchedCustomer.phone}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* LIVE SYSTEM CONTROLS */}
            <div className="w-full bg-neutral-900/60 p-3.5 rounded-2xl border border-white/5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onMouseEnter={() =>
                    (biometricMode === 'palm' ? prefetchPalmModels(true) : prefetchFaceModels(true)).catch(() => {})
                  }
                  onTouchStart={() =>
                    (biometricMode === 'palm' ? prefetchPalmModels(true) : prefetchFaceModels(true)).catch(() => {})
                  }
                  onFocus={() =>
                    (biometricMode === 'palm' ? prefetchPalmModels(true) : prefetchFaceModels(true)).catch(() => {})
                  }
                  onClick={() => (isCameraOpen ? executeLiveSystemSearch() : startCamera())}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-300 font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isCameraOpen ? <RefreshCw className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
                  <span>
                    {isCameraOpen
                      ? biometricMode === 'palm'
                        ? 'Scan Kiganja Sasa'
                        : 'Scan Sura Sasa'
                      : biometricMode === 'palm'
                      ? 'Washa Kamera (Kiganja)'
                      : 'Washa Kamera Kuskani'}
                  </span>
                </button>
                {isCameraOpen && (
                  <button
                    type="button"
                    onClick={() => stopCamera()}
                    className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-rose-300 font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Funga Kamera</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setRequireSmileOrBlink(!requireSmileOrBlink)}
                  className={`px-3 py-2 rounded-xl border font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    requireSmileOrBlink
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                      : 'bg-white/5 border-white/10 text-neutral-400 hover:text-white'
                  }`}
                  title="Zuia picha/video feki kwa uthibitisho wa uhai"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>Liveness: {requireSmileOrBlink ? 'ON' : 'OFF'}</span>
                </button>

                {faceSystemStatus === 'unregistered' && (
                  <button
                    type="button"
                    onClick={() => (biometricMode === 'palm' ? setIsPalmEnrollOpen(true) : setIsFaceEnrollOpen(true))}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{biometricMode === 'palm' ? 'Sajili Kiganja' : 'Fungua Fomu ya Usajili'}</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setActiveChallenge(createRandomLivenessChallenge(biometricMode))}
                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-bold text-cyan-300"
              >
                Badilisha Zoezi la Uhai
              </button>
            </div>
          </div>

          {/* RIGHT COLUMN: CASH TRANSACTION FORM / POS CART (5 COLS) */}
          <div className="lg:col-span-5 flex flex-col space-y-4">
            {/* OPERATION 1: FACE CASH-IN (1. KIASI -> 2. SURA -> 3. THIBITISHA -> 4. PIN) */}
            {operation === 'face_deposit' && (
              <div className="bg-[#0e1628] p-5 rounded-3xl border border-cyan-500/30 space-y-4 shadow-xl">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                      <ArrowDownLeft className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-white">Kuweka Pesa (Cash-In)</h4>
                      <p className="text-[11px] text-neutral-400">
                        Kiasi → {biometricMode === 'palm' ? 'Kiganja' : 'Sura'} → Thibitisha → PIN
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-black uppercase">
                    {biometricMode === 'palm' ? 'Palm Deposit' : 'Face Deposit'}
                  </span>
                </div>

                {/* 4-Step Indicator */}
                <div className="grid grid-cols-4 gap-1 p-1.5 rounded-2xl bg-black/40 border border-white/5 text-[9px] font-bold text-center">
                  <div className={`py-1 px-1 rounded-xl ${depositAmount > 0 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/5 text-neutral-400'}`}>
                    1. Kiasi
                  </div>
                  <div className={`py-1 px-1 rounded-xl ${matchedCustomer && faceSystemStatus === 'matched' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/5 text-neutral-400'}`}>
                    2. {biometricMode === 'palm' ? 'Kiganja' : 'Sura'}
                  </div>
                  <div className={`py-1 px-1 rounded-xl ${isDepositIdentityConfirmed ? 'bg-emerald-500/20 text-emerald-300' : matchedCustomer && faceSystemStatus === 'matched' ? 'bg-cyan-500/25 text-cyan-300' : 'bg-white/5 text-neutral-400'}`}>
                    3. Thibitisha
                  </div>
                  <div className={`py-1 px-1 rounded-xl ${isDepositIdentityConfirmed ? 'bg-emerald-500 text-neutral-950 font-black' : 'bg-white/5 text-neutral-400'}`}>
                    4. PIN
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-neutral-300">
                      1. Kiasi Kinachowekwa (TZS):
                    </label>
                    <button
                      type="button"
                      onClick={() => setAirKeyboardTarget('deposit')}
                      className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Keyboard className="w-3.5 h-3.5" />
                      <span>Air-Keypad</span>
                    </button>
                  </div>
                  <input
                    type="number"
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(Number(e.target.value) || 0)}
                    className="w-full bg-black/60 border border-cyan-500/30 px-4 py-3 rounded-2xl text-xl font-mono font-black text-emerald-400 focus:outline-none focus:border-cyan-400"
                  />
                </div>

                {/* Quick Amount presets */}
                <div className="grid grid-cols-4 gap-2">
                  {[10000, 25000, 50000, 100000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setDepositAmount(amt);
                        triggerHapticTap();
                      }}
                      className={`py-2 px-1 rounded-xl text-xs font-mono font-bold border transition-all ${
                        depositAmount === amt
                          ? 'bg-emerald-500/20 border-emerald-400 text-white'
                          : 'bg-white/5 border-white/5 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {amt >= 1000000 ? `${amt/1000000}M` : `${amt/1000}k`}
                    </button>
                  ))}
                </div>

                {/* CUSTOMER VERIFICATION + IDENTITY CONFIRM + PIN */}
                {matchedCustomer && faceSystemStatus === 'matched' ? (
                  <div className="space-y-3">
                    <div className="p-4 rounded-2xl bg-black/50 border border-emerald-500/40 space-y-2 text-xs">
                      <div className="flex justify-between items-center text-neutral-400">
                        <span>Mteja Aliyetambuliwa:</span>
                        <span className="font-bold text-white text-sm">{matchedCustomer.name}</span>
                      </div>
                      <div className="flex justify-between text-neutral-400">
                        <span>Namba ya Simu / Akaunti:</span>
                        <span className="font-mono text-cyan-300 font-bold">{matchedCustomer.phone}</span>
                      </div>
                      <div className="flex justify-between text-neutral-400">
                        <span>Ada ya Kuweka (Mteja):</span>
                        <span className="font-mono font-bold text-amber-400">
                          TZS {cashInBreakdown.customerFee.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between text-neutral-400">
                        <span>Itakayoingia Pochi ya Mteja:</span>
                        <span className="font-mono font-bold text-white">
                          TZS {cashInBreakdown.netCreditedToCustomer.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between text-neutral-400">
                        <span>Kamisheni ya Wakala (Akaunti ya Kamisheni):</span>
                        <span className="font-mono font-bold text-emerald-400">
                          +TZS {cashInBreakdown.wakalaCommission.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between text-neutral-400">
                        <span>Float Yako Baada ya Kuweka:</span>
                        <span className="font-mono font-bold text-cyan-300">
                          TZS {Math.max(0, wakalaFloatBalance - cashInBreakdown.wakalaFloatDebit).toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between text-neutral-400 pt-1.5 border-t border-white/10">
                        <span>Risiti ya Salio Jipya:</span>
                        <span className="font-bold text-emerald-300">
                          Itatumwa WhatsApp ya Mteja
                        </span>
                      </div>
                    </div>

                    {/* Step 3: Mteja athibitishe kama ndiye yeye */}
                    {!isDepositIdentityConfirmed ? (
                      <div className="p-3.5 rounded-2xl bg-cyan-950/40 border border-cyan-500/40 space-y-2.5">
                        <p className="text-xs font-bold text-cyan-200">
                          3. Mteja athibitishe: Je, wewe ndiye <span className="text-white">{matchedCustomer.name}</span>?
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setIsDepositIdentityConfirmed(true);
                              triggerHapticTap();
                              speak('Sasa mteja aweke PIN yake ya siri.');
                            }}
                            className="py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-neutral-950 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Ndiyo, Ni Mimi</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsDepositIdentityConfirmed(false);
                              setMatchedCustomer(null);
                              setFaceSystemStatus('scanning');
                              executeLiveSystemSearch();
                            }}
                            className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-neutral-200 font-bold text-xs cursor-pointer"
                          >
                            Siye / Skani Tena
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* Step 4: PIN Input */
                      <div className="p-3 rounded-2xl bg-black/50 border border-emerald-500/35 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-bold text-emerald-300 block">
                            4. PIN ya Siri ya Mteja (Tarakimu 4) *
                          </label>
                          <button
                            type="button"
                            onClick={() => setAirKeyboardTarget('pin')}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Keyboard className="w-3.5 h-3.5" />
                            <span>Air-PIN</span>
                          </button>
                        </div>
                        <input
                          type="password"
                          maxLength={4}
                          inputMode="numeric"
                          value={customerPinInput}
                          onChange={(e) => setCustomerPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                          placeholder="Ingiza PIN ya siri (tarakimu 4)"
                          className="w-full bg-black/70 border border-emerald-500/35 px-3.5 py-2.5 rounded-xl text-sm font-mono font-black text-emerald-300 tracking-[0.4em] text-center focus:outline-none focus:border-emerald-400"
                        />
                      </div>
                    )}
                  </div>
                ) : faceSystemStatus === 'unregistered' ? (
                  <div className="p-4 rounded-2xl bg-amber-950/40 border border-amber-500/30 text-xs space-y-2 text-amber-200">
                    <p className="font-bold flex items-center gap-1.5 text-amber-300">
                      <AlertCircle className="w-4 h-4" />
                      <span>{biometricMode === 'palm' ? 'Kiganja hakipo kwenye mfumo!' : 'Sura haipo kwenye mfumo!'}</span>
                    </p>
                    <p className="text-[11px] opacity-90">
                      {biometricMode === 'palm'
                        ? 'Mteja hawezi kuweka pesa kwa kiganja hadi kisajiliwe. Bofya kitufe cha chini ili kukisajili.'
                        : 'Mteja hawezi kuweka pesa hadi asajiliwe. Bofya kitufe cha chini ili kufungua fomu ya usajili wa uso.'}
                    </p>
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-black/30 border border-white/5 text-center text-xs text-neutral-400 space-y-2 py-5">
                    <Search className="w-6 h-6 mx-auto text-cyan-400 animate-pulse" />
                    <p className="font-bold text-white">
                      {biometricMode === 'palm'
                        ? '2. Mteja Aweke Kiganja Chake Mbele ya Kamera'
                        : '2. Mteja Aweke Sura Yake Mbele ya Kamera'}
                    </p>
                    <button
                      type="button"
                      onClick={() => executeLiveSystemSearch()}
                      className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-black text-xs cursor-pointer"
                    >
                      {biometricMode === 'palm' ? 'Skani Kiganja cha Mteja Sasa' : 'Skani Sura ya Mteja Sasa'}
                    </button>
                  </div>
                )}

                {/* CONFIRMATION BUTTON */}
                {matchedCustomer && faceSystemStatus === 'matched' ? (
                  isDepositIdentityConfirmed ? (
                    <button
                      type="button"
                      disabled={isConfirmingTx || customerPinInput.length < 4}
                      onClick={handleConfirmTransaction}
                      className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 active:scale-98 transition-all disabled:opacity-60 cursor-pointer"
                    >
                      {isConfirmingTx ? (
                        <RefreshCw className="w-5 h-5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-5 h-5" />
                      )}
                      <span>
                        {isConfirmingTx
                          ? 'Inathibitisha Muamala...'
                          : `Weka TZS ${depositAmount.toLocaleString()} (${biometricMode === 'palm' ? 'Kiganja' : 'Sura'} + PIN)`}
                      </span>
                    </button>
                  ) : null
                ) : faceSystemStatus === 'unregistered' ? (
                  <button
                    type="button"
                    onClick={() => (biometricMode === 'palm' ? setIsPalmEnrollOpen(true) : setIsFaceEnrollOpen(true))}
                    className="w-full py-4 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <UserPlus className="w-5 h-5" />
                    <span>{biometricMode === 'palm' ? 'Sajili Kiganja cha Mteja Hapa' : 'Sajili Uso wa Mteja Hapa Kwanza'}</span>
                  </button>
                ) : (
                  <div className="w-full py-3.5 rounded-2xl bg-white/5 border border-white/5 text-neutral-500 text-xs font-bold text-center">
                    {biometricMode === 'palm' ? 'Subiri Utambuzi wa Kiganja...' : 'Subiri Utambuzi wa Sura...'}
                  </div>
                )}
              </div>
            )}

            {/* OPERATION 2: FACE CASH-OUT (KUTOA PESA) */}
            {operation === 'face_withdraw' && (
              <div className="bg-[#0e1628] p-5 rounded-3xl border border-cyan-500/30 space-y-4 shadow-xl">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
                      <ArrowUpRight className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-white">Kutoa Pesa (Cash-Out)</h4>
                      <p className="text-[11px] text-neutral-400">Mteja anatoa pesa taslimu kutoka kwa Wakala</p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-black uppercase">
                    {biometricMode === 'palm' ? 'Palm Withdraw' : 'Face Withdraw'}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-neutral-300">
                      Kiasi Kinachotolewa (TZS):
                    </label>
                    <button
                      type="button"
                      onClick={() => setAirKeyboardTarget('withdraw')}
                      className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Keyboard className="w-3.5 h-3.5" />
                      <span>Air-Keypad</span>
                    </button>
                  </div>
                  <input
                    type="number"
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(Number(e.target.value) || 0)}
                    className="w-full bg-black/60 border border-cyan-500/30 px-4 py-3 rounded-2xl text-xl font-mono font-black text-amber-400 focus:outline-none focus:border-cyan-400"
                  />
                </div>

                {/* Quick Presets */}
                <div className="grid grid-cols-4 gap-2">
                  {[10000, 20000, 50000, 100000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setWithdrawAmount(amt);
                        triggerHapticTap();
                      }}
                      className={`py-2 px-1 rounded-xl text-xs font-mono font-bold border transition-all ${
                        withdrawAmount === amt
                          ? 'bg-amber-500/20 border-amber-400 text-white'
                          : 'bg-white/5 border-white/5 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {amt/1000}k
                    </button>
                  ))}
                </div>

                {matchedCustomer && faceSystemStatus === 'matched' ? (
                  <div className="space-y-3">
                    <div className="p-4 rounded-2xl bg-black/50 border border-amber-500/40 space-y-2 text-xs">
                      <div className="flex justify-between items-center text-neutral-400">
                        <span>Mteja Aliyetambuliwa:</span>
                        <span className="font-bold text-white text-sm">{matchedCustomer.name}</span>
                      </div>
                      <div className="flex justify-between text-neutral-400">
                        <span>Namba ya Simu:</span>
                        <span className="font-mono text-cyan-300 font-bold">{matchedCustomer.phone}</span>
                      </div>
                      <div className="flex justify-between text-neutral-400">
                        <span>Ada ya Kutoa (Mteja):</span>
                        <span className="font-mono font-bold text-amber-400">
                          TZS {cashOutBreakdown.customerFee.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between text-neutral-400">
                        <span>Jumla Itakayokatwa Pochi:</span>
                        <span className="font-mono font-bold text-rose-400">
                          TZS {cashOutBreakdown.totalCustomerDebit.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between text-neutral-400">
                        <span>Kamisheni ya Wakala (Akaunti ya Kamisheni):</span>
                        <span className="font-mono font-bold text-emerald-400">
                          +TZS {cashOutBreakdown.wakalaCommission.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between text-neutral-400">
                        <span>Float Yako Baada ya Kutoa:</span>
                        <span className="font-mono font-bold text-cyan-300">
                          TZS {(wakalaFloatBalance + cashOutBreakdown.wakalaFloatCredit).toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <div className="p-3 rounded-2xl bg-black/50 border border-amber-500/30 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-bold text-amber-300 block">
                          PIN ya Siri ya Mteja (Tarakimu 4) *
                        </label>
                        <button
                          type="button"
                          onClick={() => setAirKeyboardTarget('pin')}
                          className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Keyboard className="w-3.5 h-3.5" />
                          <span>Air-PIN (Bila Kugusa)</span>
                        </button>
                      </div>
                      <input
                        type="password"
                        maxLength={4}
                        inputMode="numeric"
                        value={customerPinInput}
                        onChange={(e) => setCustomerPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="Ingiza PIN (mf. 1234)"
                        className="w-full bg-black/70 border border-amber-500/30 px-3.5 py-2.5 rounded-xl text-sm font-mono font-black text-amber-300 tracking-[0.4em] text-center focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>
                ) : faceSystemStatus === 'unregistered' ? (
                  <div className="p-4 rounded-2xl bg-amber-950/40 border border-amber-500/30 text-xs space-y-2 text-amber-200">
                    <p className="font-bold flex items-center gap-1.5 text-amber-300">
                      <AlertCircle className="w-4 h-4" />
                      <span>{biometricMode === 'palm' ? 'Kiganja hakipo kwenye mfumo!' : 'Sura haipo kwenye mfumo!'}</span>
                    </p>
                    <p className="text-[11px] opacity-90">
                      Mteja hawezi kutoa pesa hadi asajiliwe. Bofya kitufe cha chini ili kumwandikisha.
                    </p>
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-black/30 border border-white/5 text-center text-xs text-neutral-400 py-6">
                    <Search className="w-6 h-6 mx-auto text-amber-400 animate-pulse mb-1" />
                    <p className="font-bold text-white">
                      {biometricMode === 'palm' ? 'Inasubiri Utambuzi wa Kiganja...' : 'Inasubiri Utambuzi wa Sura...'}
                    </p>
                  </div>
                )}

                {matchedCustomer && faceSystemStatus === 'matched' ? (
                  <button
                    type="button"
                    disabled={isConfirmingTx || customerPinInput.length < 4}
                    onClick={handleConfirmTransaction}
                    className="w-full py-4 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-600 hover:from-amber-400 hover:to-yellow-500 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/25 flex items-center justify-center gap-2 active:scale-98 transition-all disabled:opacity-60 cursor-pointer"
                  >
                    {isConfirmingTx ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Coins className="w-5 h-5" />}
                    <span>
                      {isConfirmingTx
                        ? 'Inathibitisha Kutoa Pesa...'
                        : `Thibitisha Kutoa TZS ${withdrawAmount.toLocaleString()} (${biometricMode === 'palm' ? 'Palm' : 'Face'} + PIN)`}
                    </span>
                  </button>
                ) : faceSystemStatus === 'unregistered' ? (
                  <button
                    type="button"
                    onClick={() => (biometricMode === 'palm' ? setIsPalmEnrollOpen(true) : setIsFaceEnrollOpen(true))}
                    className="w-full py-4 rounded-2xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <UserPlus className="w-5 h-5" />
                    <span>{biometricMode === 'palm' ? 'Sajili Kiganja cha Mteja Hapa' : 'Sajili Uso wa Mteja Hapa'}</span>
                  </button>
                ) : (
                  <div className="w-full py-3.5 rounded-2xl bg-white/5 border border-white/5 text-neutral-500 text-xs font-bold text-center">
                    {biometricMode === 'palm' ? 'Subiri Utambuzi wa Kiganja...' : 'Subiri Utambuzi wa Sura...'}
                  </div>
                )}
              </div>
            )}

            {/* OPERATION 3: MERCHANT CHECKOUT / POS BILL */}
            {operation === 'merchant_checkout' && (
              <div className="bg-[#0e1628] p-5 rounded-3xl border border-cyan-500/30 space-y-4 shadow-xl">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center">
                      <ScanFace className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-white">Bili ya Kaunta (POS)</h4>
                      <p className="text-[11px] text-neutral-400">
                        Malipo ya papo hapo kwa {biometricMode === 'palm' ? 'kiganja' : 'sura'} ya mteja
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-black text-cyan-300">
                    Jumla: TZS {cartTotal.toLocaleString()}
                  </span>
                </div>

                {/* Preset Catalog */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold text-neutral-400 block">Bidhaa &amp; Huduma za Haraka:</span>
                  <div className="grid grid-cols-2 gap-2 max-h-44 overflow-y-auto">
                    {MERCHANT_ITEMS_PRESETS[businessType].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleAddToCart(item)}
                        className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/5 text-left flex items-center justify-between transition-colors"
                      >
                        <div className="flex items-center gap-2 overflow-hidden">
                          <span className="text-base">{item.icon}</span>
                          <div className="overflow-hidden">
                            <p className="text-xs font-bold truncate text-white">{item.name}</p>
                            <p className="text-[10px] font-mono text-cyan-400">TZS {item.price.toLocaleString()}</p>
                          </div>
                        </div>
                        <Plus className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>

                {/* Cart list */}
                {cartItems.length > 0 && (
                  <div className="p-3 rounded-2xl bg-black/40 border border-white/5 space-y-1.5 max-h-32 overflow-y-auto">
                    {cartItems.map(item => (
                      <div key={item.id} className="flex items-center justify-between text-xs">
                        <span className="truncate max-w-[150px]">{item.name}</span>
                        <div className="flex items-center gap-2 font-mono">
                          <button onClick={() => handleUpdateQty(item.id, -1)} className="px-1.5 bg-white/10 rounded">-</button>
                          <span>{item.qty}</span>
                          <button onClick={() => handleUpdateQty(item.id, 1)} className="px-1.5 bg-white/10 rounded">+</button>
                          <span className="text-cyan-400 font-bold">TZS {(item.price * item.qty).toLocaleString()}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {matchedCustomer && faceSystemStatus === 'matched' ? (
                  <div className="p-3.5 rounded-2xl bg-black/50 border border-cyan-500/40 text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-neutral-400">Mteja:</span>
                      <span className="font-bold text-white">{matchedCustomer.name}</span>
                    </div>
                  </div>
                ) : faceSystemStatus === 'unregistered' ? (
                  <div className="p-3 rounded-2xl bg-amber-950/40 border border-amber-500/30 text-xs text-amber-300">
                    {biometricMode === 'palm'
                      ? 'Kiganja hakipo kwenye mfumo! Mteja anapaswa kujisajili kwanza.'
                      : 'Sura haipo kwenye mfumo! Mteja anapaswa kujisajili kwanza.'}
                  </div>
                ) : null}

                {matchedCustomer && faceSystemStatus === 'matched' ? (
                  <button
                    type="button"
                    disabled={isConfirmingTx || cartItems.length === 0}
                    onClick={handleConfirmTransaction}
                    className="w-full py-4 rounded-2xl bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-98 transition-all disabled:opacity-60 cursor-pointer"
                  >
                    {isConfirmingTx ? <RefreshCw className="w-5 h-5 animate-spin" /> : biometricMode === 'palm' ? <Hand className="w-5 h-5" /> : <ScanFace className="w-5 h-5" />}
                    <span>
                      {isConfirmingTx
                        ? 'Inathibitisha...'
                        : `Lipa Bili ya TZS ${cartTotal.toLocaleString()} kwa ${biometricMode === 'palm' ? 'Kiganja' : 'Sura'}`}
                    </span>
                  </button>
                ) : faceSystemStatus === 'unregistered' ? (
                  <button
                    type="button"
                    onClick={() => (biometricMode === 'palm' ? setIsPalmEnrollOpen(true) : setIsFaceEnrollOpen(true))}
                    className="w-full py-4 rounded-2xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-xs uppercase tracking-wider cursor-pointer"
                  >
                    {biometricMode === 'palm' ? 'Sajili Kiganja cha Mteja Hapa' : 'Sajili Uso wa Mteja Hapa'}
                  </button>
                ) : (
                  <div className="w-full py-3.5 rounded-2xl bg-white/5 border border-white/5 text-neutral-500 text-xs font-bold text-center">
                    {biometricMode === 'palm' ? 'Subiri Utambuzi wa Kiganja...' : 'Subiri Utambuzi wa Sura...'}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </motion.div>

      {/* DIGITAL RECEIPT MODAL */}
      <AnimatePresence>
        {lastReceipt && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-[#0c1424] border border-cyan-500/40 rounded-3xl max-w-sm w-full p-5 text-white space-y-4"
            >
              <div className="text-center space-y-1">
                <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 mx-auto flex items-center justify-center">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <h3 className="text-base font-black">Risiti ya Malipo ya PapoPay</h3>
                <p className="text-[10px] font-mono text-cyan-300">{lastReceipt.id}</p>
              </div>

              <div className="p-3.5 rounded-2xl bg-black/50 border border-white/5 text-center">
                <span className="text-[10px] uppercase font-bold text-neutral-400 block">{lastReceipt.title}</span>
                <span className="text-2xl font-black font-mono text-cyan-300">
                  TZS {lastReceipt.amount.toLocaleString()}
                </span>
                <p className="text-[10px] text-emerald-400 font-mono mt-0.5">Kamisheni: +TZS {lastReceipt.commission.toLocaleString()}</p>
              </div>

              <div className="space-y-1 text-xs font-mono text-neutral-300 border-t border-b border-white/10 py-2.5">
                <div className="flex justify-between">
                  <span className="text-neutral-500">Mteja:</span>
                  <span className="font-bold text-white">{lastReceipt.customerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">Namba ya Simu:</span>
                  <span>{lastReceipt.customerPhone}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">Kituo:</span>
                  <span>{lastReceipt.businessName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">Uthibitisho:</span>
                  <span className="text-emerald-400 font-bold">
                    {biometricMode === 'palm' ? 'Palm Pay Verified ✓' : 'Face ID Verified ✓'}
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center p-2.5 bg-white rounded-2xl">
                <QRCodeSVG
                  value={`${typeof window !== 'undefined' ? window.location.origin : 'https://papopay.tz'}/verify-receipt/${encodeURIComponent(lastReceipt.id)}`}
                  size={75}
                />
                <span className="text-[9px] text-neutral-600 font-mono mt-1">Scan QR Kuhakiki Risiti</span>
              </div>

              <button
                type="button"
                onClick={() => setLastReceipt(null)}
                className="w-full py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs"
              >
                Funga Risiti
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* FACE REGISTRATION MODAL */}
      <FaceRegistrationModal
        isOpen={isFaceEnrollOpen}
        onClose={() => setIsFaceEnrollOpen(false)}
        onSuccess={handleEnrollSuccess}
        initialName=""
        initialPhone=""
        setAsCurrentDeviceProfile={false}
      />

      {/* PALM REGISTRATION MODAL */}
      <PalmRegistrationModal
        isOpen={isPalmEnrollOpen}
        onClose={() => setIsPalmEnrollOpen(false)}
        onSuccess={handlePalmEnrollSuccess}
        initialName=""
        initialPhone=""
        setAsCurrentDeviceProfile={false}
      />

      {/* REAL-TIME TOUCHLESS AIR-KEYBOARD (PIN & AMOUNT + PYTHON AGENT BRIDGE) */}
      <AirVirtualKeyboard
        isOpen={airKeyboardTarget !== null}
        onClose={() => setAirKeyboardTarget(null)}
        title={
          airKeyboardTarget === 'pin'
            ? 'Ingiza PIN Bila Kugusa Skrini (Air-PIN)'
            : airKeyboardTarget === 'deposit'
            ? 'Andika Kiasi cha Kuweka (Air-Keypad)'
            : 'Andika Kiasi cha Kutoa (Air-Keypad)'
        }
        mode={airKeyboardTarget === 'pin' ? 'pin' : 'amount'}
        allowModeSwitch={airKeyboardTarget !== 'pin'}
        masked={airKeyboardTarget === 'pin'}
        maxLength={airKeyboardTarget === 'pin' ? 4 : 9}
        externalVideoRef={videoRef}
        value={
          airKeyboardTarget === 'pin'
            ? customerPinInput
            : airKeyboardTarget === 'deposit'
            ? (depositAmount > 0 ? String(depositAmount) : '')
            : (withdrawAmount > 0 ? String(withdrawAmount) : '')
        }
        onChange={(nextVal) => {
          const digits = nextVal.replace(/\D/g, '');
          if (airKeyboardTarget === 'pin') {
            setCustomerPinInput(digits.slice(0, 4));
          } else if (airKeyboardTarget === 'deposit') {
            setDepositAmount(digits ? Number(digits) : 0);
          } else if (airKeyboardTarget === 'withdraw') {
            setWithdrawAmount(digits ? Number(digits) : 0);
          }
        }}
        onSubmit={() => {
          setAirKeyboardTarget(null);
          triggerHapticTap();
        }}
      />
    </div>
  );
};

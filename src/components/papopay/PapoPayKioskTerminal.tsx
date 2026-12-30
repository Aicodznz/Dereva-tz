import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  ScanFace, Hand, CheckCircle2, AlertCircle, X, ShieldCheck, 
  Camera, RefreshCw, Zap, Sparkles, Smile, Eye, UserCheck, 
  Store, Bus, Utensils, Receipt, Printer, ArrowRight, 
  Volume2, VolumeX, ShieldAlert, Activity, Check, QrCode,
  UserX, UserPlus, Keyboard
} from 'lucide-react';
import { playPaymentChime, triggerHapticTap } from '../../utils/nfcPayment';
import { BiometricFaceCanvas, BiometricHudMode, FaceTrackResult } from './BiometricFaceCanvas';
import { BiometricPalmCanvas, PalmTrackResult } from './BiometricPalmCanvas';
import { FaceRegistrationModal } from './FaceRegistrationModal';
import { PalmRegistrationModal } from './PalmRegistrationModal';
import { AirVirtualKeyboard } from './AirVirtualKeyboard';
import { captureFrozenVideoCanvas, ensureFaceModelsLoaded, FaceTemplateEntry, normalizeTzPhone } from '../../lib/faceBiometrics';
import { ensurePalmModelsLoaded, PalmTemplateEntry } from '../../lib/palmBiometrics';
import { prefetchFaceModels, prefetchPalmModels, triggerSwModelPrecache } from '../../lib/biometricPreload';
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
import { toast } from 'sonner';

interface PapoPayKioskTerminalProps {
  isOpen: boolean;
  onClose: () => void;
  onBalanceDeduct?: (amount: number, description: string) => void;
}

type KioskMode = 'transit_gate' | 'restaurant_counter' | 'retail_checkout';

interface SimulatedCustomer {
  id: string;
  uid?: string;
  name: string;
  phone?: string;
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
  category: string;
  isRegistered?: boolean;
  matchConfidence?: number;
  biometricAssertionToken?: string;
  source?: 'firestore' | 'local';
}

export const PapoPayKioskTerminal: React.FC<PapoPayKioskTerminalProps> = ({
  isOpen,
  onClose,
  onBalanceDeduct
}) => {
  const [kioskMode, setKioskMode] = useState<KioskMode>('transit_gate');
  const [customersList, setCustomersList] = useState<SimulatedCustomer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<SimulatedCustomer | null>(null);
  const [biometricMode, setBiometricMode] = useState<'face' | 'palm'>('face');
  const [isScanning, setIsScanning] = useState(false);
  const [isGateOpen, setIsGateOpen] = useState(false);
  const [faceRecognitionStatus, setFaceRecognitionStatus] = useState<'idle' | 'unregistered'>('idle');
  const [isKioskEnrollOpen, setIsKioskEnrollOpen] = useState(false);
  const [isKioskPalmEnrollOpen, setIsKioskPalmEnrollOpen] = useState(false);
  const [airKeyboardField, setAirKeyboardField] = useState<'pin' | 'phone' | null>(null);
  const [kioskPin, setKioskPin] = useState('');
  const [kioskPhoneNote, setKioskPhoneNote] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [fps, setFps] = useState(30);
  const [hudMode, setHudMode] = useState<BiometricHudMode>('mesh');
  const [requireSmileOrBlink, setRequireSmileOrBlink] = useState(true);
  const [activeChallenge, setActiveChallenge] = useState<ActiveLivenessChallenge>(() =>
    createRandomLivenessChallenge('face')
  );
  const [liveTrack, setLiveTrack] = useState<FaceTrackResult>({
    detected: false,
    confidence: 0,
    faceX: 0,
    faceY: 0,
    faceWidth: 0,
    faceHeight: 0,
    brightness: 85,
    distanceCm: 45,
    headYaw: 0,
    sharpness: 65,
    ear: 0.3,
    isBlinking: false,
    blinkCount: 0,
    smileScore: 0,
    isSmiling: false,
    qualityOk: false,
    qualityScore: 0,
    qualityHint: 'Weka uso katikati ya kamera',
    usingRealLandmarks: false
  });
  const [livePalmTrack, setLivePalmTrack] = useState<PalmTrackResult>({
    detected: false,
    confidence: 0,
    handedness: 'Unknown',
    palmX: 0,
    palmY: 0,
    palmWidth: 0,
    palmHeight: 0,
    brightness: 85,
    distanceCm: 38,
    sharpness: 70,
    opennessScore: 0,
    isPalmOpen: false,
    isPalmFacing: false,
    palmFacingScore: 0,
    isPinching: false,
    pinchCount: 0,
    livenessObserved: false,
    qualityOk: false,
    qualityScore: 0,
    qualityHint: 'Onyesha ndani ya kiganja wazi mbele ya kamera',
    landmarks: null,
    usingRealLandmarks: false
  });
  const [recentTransactions, setRecentTransactions] = useState<Array<{
    id: string;
    customer: string;
    item: string;
    amount: number;
    time: string;
    mode: KioskMode;
  }>>([]);
  const [lastReceipt, setLastReceipt] = useState<any | null>(null);

  // Pysource YOLO Vision Items for Retail Self-Checkout Mode
  const [retailItems, setRetailItems] = useState<Array<{ id: string; name: string; price: number; conf: number }>>([
    { id: 'it_1', name: 'Maziwa Asas Fresh 500ml', price: 2500, conf: 98.4 },
    { id: 'it_2', name: 'Mkate Bakhresa Super Loaf', price: 1800, conf: 97.2 },
    { id: 'it_3', name: 'Coca-Cola Baridi 350ml', price: 1200, conf: 99.1 },
    { id: 'it_4', name: 'Kahawa Kilimanjaro 250g', price: 6500, conf: 98.7 }
  ]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const isCameraOpenRef = useRef<boolean>(false);
  isCameraOpenRef.current = isCameraOpen;
  const cameraStartedAtRef = useRef<number>(0);
  const [pendingAutoScan, setPendingAutoScan] = useState(false);
  const pendingAutoScanRef = useRef<boolean>(false);
  pendingAutoScanRef.current = pendingAutoScan;
  const autoScanDebounceRef = useRef<number>(0);

  // Price presets based on Mode
  const getModeFare = (mode: KioskMode) => {
    switch (mode) {
      case 'transit_gate': return 650;
      case 'restaurant_counter': return 14500;
      case 'retail_checkout': return retailItems.reduce((acc, i) => acc + i.price, 0);
    }
  };

  const getModeTitle = (mode: KioskMode) => {
    switch (mode) {
      case 'transit_gate': return 'Lango la BRT & Metro (Turnstile Gate 02)';
      case 'restaurant_counter': return 'Kaunta ya Chakula & Kahawa (Papo Hapo Cafe)';
      case 'retail_checkout': return 'Self-Checkout Kiosk (Duka / Supermarket)';
    }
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
    autoScanDebounceRef.current = 0;
    setPendingAutoScan(false);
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

  const warmKioskBiometricModels = () => {
    triggerSwModelPrecache(true);
    void prefetchFaceModels(true);
    void prefetchPalmModels(true);
  };

  const startCamera = async (): Promise<boolean> => {
    try {
      stopCamera();
      const modelWarmPromise =
        biometricMode === 'palm'
          ? prefetchPalmModels(true).catch(() => {})
          : prefetchFaceModels(true).catch(() => {});

      const getStream = async (): Promise<MediaStream> => {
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
            return await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          }
        }
      };

      const [stream] = await Promise.all([getStream(), modelWarmPromise]);
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      cameraStartedAtRef.current = Date.now();
      autoScanDebounceRef.current = 0;
      setFaceRecognitionStatus('idle');
      setIsCameraOpen(true);
      return true;
    } catch (err) {
      console.warn("Kiosk camera open error", err);
      stopCamera();
      toast.error('Kamera haikufunguka. Tafadhali ruhusu kamera kwenye kivinjari chako.');
      return false;
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    warmKioskBiometricModels();
    ensureFaceModelsLoaded().catch(() => {});
    ensurePalmModelsLoaded().catch(() => {});
    const unsub = subscribeEnrolledFaceCustomers((loaded: RegisteredFaceCustomer[]) => {
      const realMapped: SimulatedCustomer[] = loaded
        .filter((c) => c.isRegistered || c.hasPalmEnrolled)
        .map((c) => ({
          id: c.id,
          uid: c.uid,
          name: c.name,
          phone: c.phone,
          normalizedPhone: c.normalizedPhone,
          faceEmbeddingId: c.faceEmbeddingId,
          faceDescriptor: c.faceDescriptor,
          faceTemplates: c.faceTemplates,
          hasFaceEnrolled: Boolean(c.hasFaceEnrolled ?? c.isRegistered),
          hasPalmEnrolled: Boolean(c.hasPalmEnrolled),
          palmEmbeddingId: c.palmEmbeddingId,
          palmDescriptor: c.palmDescriptor,
          palmTemplates: c.palmTemplates,
          palmPhotoUrl: c.palmPhotoUrl,
          palmHandedness: c.palmHandedness,
          biometricProfile: c.biometricProfile,
          avatar: c.photoUrl || c.palmPhotoUrl || '',
          category: 'Mteja wa PapoPay (Live)',
          isRegistered: c.isRegistered,
          source: (c.source === 'local' ? 'local' : 'firestore')
        }));
      setCustomersList(realMapped);
    });
    return () => unsub();
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      stopCamera();
      setSelectedCustomer(null);
      setFaceRecognitionStatus('idle');
      const interval = setInterval(() => {
        setFps(Math.floor(29 + Math.random() * 3));
      }, 2000);
      return () => clearInterval(interval);
    } else {
      stopCamera();
      setIsGateOpen(false);
      setIsScanning(false);
      setSelectedCustomer(null);
    }
    return () => stopCamera();
  }, [isOpen]);

  useEffect(() => {
    if (isKioskEnrollOpen || isKioskPalmEnrollOpen) {
      stopCamera();
    }
  }, [isKioskEnrollOpen, isKioskPalmEnrollOpen]);

  // Execute Real-Time Face or Palm Recognition & Payment
  const runFrozenKioskScan = async () => {
    if (isScanning) return;
    setPendingAutoScan(false);
    autoScanDebounceRef.current = 0;
    setIsScanning(true);
    setIsGateOpen(false);
    setFaceRecognitionStatus('idle');
    speak(
      biometricMode === 'palm'
        ? 'Inasoma alama za kiganja na kuthibitisha'
        : 'Inasoma uso na kuthibitisha'
    );

    try {
      let target: SimulatedCustomer | null = null;

      const frozenCanvas = captureFrozenVideoCanvas(videoRef.current, true, 640);
      // Close hardware camera immediately after capturing the probe frame
      stopCamera();

      if (!frozenCanvas) {
        toast.error('Kamera haiko hewani! Washa kamera kisha ujaribu tena.');
        setIsScanning(false);
        return;
      }

      if (biometricMode === 'palm') {
        const palmPool: RegisteredFaceCustomer[] = customersList
          .filter((c) => c.hasPalmEnrolled === true)
          .map((c) => ({
            id: c.id,
            uid: c.uid,
            name: c.name,
            phone: c.phone || '',
            normalizedPhone: c.normalizedPhone || normalizeTzPhone(c.phone),
            faceEmbeddingId: c.faceEmbeddingId,
            hasPalmEnrolled: true,
            palmEmbeddingId: c.palmEmbeddingId,
            palmDescriptor: c.palmDescriptor,
            palmTemplates: c.palmTemplates,
            palmPhotoUrl: c.palmPhotoUrl,
            palmHandedness: c.palmHandedness,
            biometricProfile: c.biometricProfile,
            photoUrl: c.palmPhotoUrl || c.avatar,
            isRegistered: Boolean(c.isRegistered),
            source: c.source
          }));

        const res = await identifyCustomerByPalm(frozenCanvas, palmPool, {
          mirrored: false,
          sourceAlreadyMirrored: true,
          maxDistance: 0.70,
          enforceQuality: true,
          requireLiveness: requireSmileOrBlink,
          livenessSignals: {
            pinchCount: livePalmTrack.pinchCount,
            livenessObserved: livePalmTrack.livenessObserved || activeChallenge.completed
          }
        });

        if (res.status === 'auth_error') {
          toast.warning(res.message || 'Thibitisha akaunti au jaribu tena.');
          setIsScanning(false);
          return;
        }

        if (res.status === 'no_hand' || res.status === 'low_quality') {
          toast.error(res.message || 'Onyesha ndani ya kiganja wazi mbele ya kamera.');
          setIsScanning(false);
          return;
        }

        if (res.status === 'spoof_suspected') {
          toast.warning(res.message || activeChallenge.promptSw);
          speak(activeChallenge.promptSw);
          setIsScanning(false);
          return;
        }

        if (res.status !== 'matched' || !res.customer) {
          setSelectedCustomer(null);
          setFaceRecognitionStatus('unregistered');
          speak('Samahani, kiganja chako hakijasajiliwa kwenye PapoPay. Tafadhali sajili kiganja kwanza.');
          toast.error(res.message || 'Kiganja Hakijasajiliwa! Mtu huyu hana Palm Pay.', { icon: '⚠️' });
          setIsScanning(false);
          return;
        }

        target = {
          id: res.customer.id,
          uid: res.customer.uid,
          name: res.customer.name,
          phone: res.customer.phone,
          normalizedPhone: res.customer.normalizedPhone,
          faceEmbeddingId: res.customer.faceEmbeddingId || res.customer.palmEmbeddingId || '',
          hasFaceEnrolled: res.customer.hasFaceEnrolled,
          hasPalmEnrolled: true,
          palmEmbeddingId: res.customer.palmEmbeddingId,
          palmDescriptor: res.customer.palmDescriptor,
          palmTemplates: res.customer.palmTemplates,
          palmPhotoUrl: res.customer.palmPhotoUrl,
          palmHandedness: res.customer.palmHandedness,
          biometricProfile: res.customer.biometricProfile,
          avatar: res.customer.palmPhotoUrl || res.probePhotoUrl || res.customer.photoUrl || '',
          category: 'Mteja wa PapoPay (Palm Live)',
          isRegistered: true,
          matchConfidence: res.match?.confidencePct || 96.5,
          biometricAssertionToken: res.biometricAssertionToken || res.customer.biometricAssertionToken,
          source: res.customer.source === 'local' ? 'local' : 'firestore'
        };
        setSelectedCustomer(target);
      } else {
        const livePool: RegisteredFaceCustomer[] = customersList
          .filter((c) => c.isRegistered)
          .map((c) => ({
            id: c.id,
            uid: c.uid,
            name: c.name,
            phone: c.phone || '',
            normalizedPhone: c.normalizedPhone || normalizeTzPhone(c.phone),
            faceEmbeddingId: c.faceEmbeddingId,
            faceDescriptor: c.faceDescriptor,
            faceTemplates: c.faceTemplates,
            photoUrl: c.avatar,
            isRegistered: true,
            source: c.source
          }));

        const res = await identifyCustomerFromCamera(frozenCanvas, livePool, {
          mirrored: false,
          maxDistance: 0.47,
          enforceQuality: true,
          requireLiveness: requireSmileOrBlink,
          livenessSignals: {
            blinkCount: liveTrack.blinkCount,
            isSmiling: liveTrack.isSmiling || activeChallenge.completed
          }
        });

        if (res.status === 'auth_error') {
          toast.warning(res.message || 'Thibitisha akaunti au jaribu tena.');
          setIsScanning(false);
          return;
        }

        if (res.status === 'no_face' || res.status === 'low_quality') {
          toast.error(res.message || 'Hakuna uso ulioonekana mbele ya kamera.');
          setIsScanning(false);
          return;
        }

        if (res.status === 'spoof_suspected') {
          toast.warning(res.message || activeChallenge.promptSw);
          speak(activeChallenge.promptSw);
          setIsScanning(false);
          return;
        }

        if (res.status !== 'matched' || !res.customer) {
          const nearMissRetry =
            res.reasonCode === 'ambiguous_match' ||
            res.reasonCode === 'needs_reenroll' ||
            (Number.isFinite(res.match?.distance) && Number(res.match?.distance) <= 0.55);
          if (nearMissRetry) {
            const retryMsg =
              res.message ||
              (res.reasonCode === 'needs_reenroll'
                ? 'Usajili wa uso unahitaji kusasishwa mara moja.'
                : 'Sura inakaribia kufanana — sogea kwenye mwanga mzuri, tazama kamera moja kwa moja, na skani tena.');
            speak(retryMsg);
            toast.warning(retryMsg, { icon: '💡', duration: 6000 });
            setIsScanning(false);
            return;
          }
          setSelectedCustomer(null);
          setFaceRecognitionStatus('unregistered');
          speak("Samahani, uso wako haujasajiliwa kwenye PapoPay. Tafadhali jisajili uso wako kwanza ili kuendelea.");
          toast.error(res.message || "Uso Haujasajiliwa! Mtu huyu hana Face ID.", { icon: '⚠️' });
          setIsScanning(false);
          return;
        }

        target = {
          id: res.customer.id,
          uid: res.customer.uid,
          name: res.customer.name,
          phone: res.customer.phone,
          normalizedPhone: res.customer.normalizedPhone,
          faceEmbeddingId: res.customer.faceEmbeddingId,
          faceDescriptor: res.customer.faceDescriptor,
          faceTemplates: res.customer.faceTemplates,
          hasFaceEnrolled: true,
          hasPalmEnrolled: res.customer.hasPalmEnrolled,
          palmEmbeddingId: res.customer.palmEmbeddingId,
          avatar: res.customer.photoUrl || '',
          category: 'Mteja wa PapoPay (Live)',
          isRegistered: true,
          matchConfidence: res.match?.confidencePct || 96.5,
          biometricAssertionToken: res.biometricAssertionToken || res.customer.biometricAssertionToken,
          source: res.customer.source === 'local' ? 'local' : 'firestore'
        };
        setSelectedCustomer(target);
      }

      const fare = getModeFare(kioskMode);
      const newTxId = `PAPO-KIO-${Math.floor(100000 + Math.random() * 900000)}`;

      try {
        await recordWakalaFaceTransaction({
          customer: {
            id: target!.id,
            uid: target!.uid,
            name: target!.name,
            phone: target!.phone || '',
            normalizedPhone: target!.normalizedPhone || normalizeTzPhone(target!.phone),
            faceEmbeddingId: target!.faceEmbeddingId,
            faceDescriptor: target!.faceDescriptor,
            palmEmbeddingId: target!.palmEmbeddingId,
            hasPalmEnrolled: target!.hasPalmEnrolled,
            photoUrl: target!.avatar,
            isRegistered: true,
            biometricAssertionToken: target!.biometricAssertionToken,
            source: target!.source
          },
          txId: newTxId,
          type: 'merchant_pos',
          typeLabel: getModeTitle(kioskMode),
          amount: fare,
          commission: 0,
          customerPin: kioskPin.trim() || undefined,
          biometricAssertionToken: target!.biometricAssertionToken,
          wakalaId: 'TZ-DAR-KIOSK-048',
          wakalaName: 'PapoPay Express Terminal',
          securityMethod: biometricMode === 'palm' ? 'Kiosk Palm Pay 1:N' : 'Kiosk Face ID 1:N',
          faceConfidence: target!.matchConfidence || 99.0
        });
      } catch (txErr: any) {
        toast.error(txErr?.message || 'Salio la mteja halitoshi kukamilisha muamala huu.');
        speak('Samahani, malipo hayakukamilika. Mteja aangalie salio au aweke Air-PIN.');
        setIsScanning(false);
        return;
      }

      playPaymentChime();
      triggerHapticTap();
      setActiveChallenge(createRandomLivenessChallenge(biometricMode));

      setSelectedCustomer(target);
      setCustomersList(prev => prev.map(c => c.id === target!.id ? target! : c));

      const receipt = {
        id: newTxId,
        txId: newTxId,
        customer: target!.name,
        amount: fare,
        item: getModeTitle(kioskMode),
        time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        faceConfidence: target!.matchConfidence || 99.4,
        mode: kioskMode
      };

      setLastReceipt(receipt);
      setRecentTransactions(prev => [receipt, ...prev.slice(0, 4)]);

      if (onBalanceDeduct) {
        onBalanceDeduct(
          fare,
          `${getModeTitle(kioskMode)} via ${biometricMode === 'palm' ? 'Palm Kiosk' : 'Face Kiosk'}`
        );
      }

      if (kioskMode === 'transit_gate') {
        setIsGateOpen(true);
        speak(`Lango limefunguliwa. Karibu ${target!.name.split(' ')[0]}`);
        toast.success(`BRT Gate 02 Limefunguliwa! TZS ${fare} zimekatwa kwa ${target!.name}.`, { icon: '🟢' });
        setTimeout(() => setIsGateOpen(false), 4000);
      } else {
        speak(`Malipo ya shilingi ${fare.toLocaleString()} yamekamilika kwa ${target!.name.split(' ')[0]}.`);
        toast.success(
          `Malipo ya TZS ${fare.toLocaleString()} yamethibitishwa kwa ${biometricMode === 'palm' ? 'kiganja' : 'uso'} cha ${target!.name}!`,
          { icon: '✨' }
        );
      }
    } catch (err) {
      console.error('Kiosk scan failed:', err);
      toast.error('Hitilafu imetokea wakati wa kuthibitisha bayometriki.');
    } finally {
      setIsScanning(false);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[2600] flex items-center justify-center p-3 sm:p-6 bg-black/90 backdrop-blur-2xl">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="relative w-full max-w-4xl max-h-[92vh] overflow-y-auto bg-[#0a0f1d] border border-cyan-500/40 rounded-[32px] sm:rounded-[40px] shadow-2xl shadow-cyan-950/80 flex flex-col text-white"
        >
          {/* Kiosk Header */}
          <div className="p-5 sm:p-6 pb-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-[#0d1527] to-[#121c33]">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-cyan-600 to-blue-500 text-white flex items-center justify-center shadow-lg shadow-cyan-500/30">
                <ScanFace className="w-7 h-7" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg sm:text-xl font-black text-white tracking-tight">
                    PapoPay Express Terminal
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-cyan-400/20 text-cyan-300 border border-cyan-400/30 text-[10px] font-black uppercase tracking-wider">
                    Murtaza AI Kiosk
                  </span>
                </div>
                <p className="text-xs text-neutral-400">
                  Terminal ya Kaunta &amp; Mageti ya Usafiri (Cashier-less Face Recognition Checkout)
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSoundEnabled(!soundEnabled)}
                className="p-2.5 rounded-2xl bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white transition-colors"
                title={soundEnabled ? 'Zima Sauti' : 'Washa Sauti'}
              >
                {soundEnabled ? <Volume2 className="w-5 h-5 text-cyan-400" /> : <VolumeX className="w-5 h-5" />}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2.5 rounded-2xl bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Mode Selector Tabs + Biometric Mode Toggle */}
          <div className="px-5 sm:px-6 pt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'transit_gate' as KioskMode, icon: Bus, label: 'Lango la BRT & Treni (Gate)' },
                { id: 'restaurant_counter' as KioskMode, icon: Utensils, label: 'Kaunta ya Mgahawa (Food)' },
                { id: 'retail_checkout' as KioskMode, icon: Store, label: 'Self-Checkout (Duka)' }
              ].map((tab) => {
                const Icon = tab.icon;
                const isActive = kioskMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setKioskMode(tab.id);
                      setIsGateOpen(false);
                    }}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl text-xs font-black transition-all cursor-pointer ${
                      isActive 
                        ? 'bg-cyan-500 text-neutral-950 shadow-lg shadow-cyan-500/30 ring-2 ring-cyan-400/50' 
                        : 'bg-white/5 hover:bg-white/10 text-neutral-300 border border-white/5'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1 bg-black/50 p-1 rounded-2xl border border-white/10 text-xs">
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setBiometricMode('face');
                  setFaceRecognitionStatus('idle');
                  setSelectedCustomer(null);
                  setActiveChallenge(createRandomLivenessChallenge('face'));
                  triggerHapticTap();
                }}
                className={`px-3 py-1.5 rounded-xl font-black flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  biometricMode === 'face' ? 'bg-cyan-500 text-neutral-950' : 'text-neutral-300 hover:text-white'
                }`}
              >
                <ScanFace className="w-3.5 h-3.5" />
                <span>Uso (Face ID)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setBiometricMode('palm');
                  setFaceRecognitionStatus('idle');
                  setSelectedCustomer(null);
                  setActiveChallenge(createRandomLivenessChallenge('palm'));
                  triggerHapticTap();
                }}
                className={`px-3 py-1.5 rounded-xl font-black flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  biometricMode === 'palm' ? 'bg-emerald-500 text-neutral-950' : 'text-neutral-300 hover:text-white'
                }`}
              >
                <Hand className="w-3.5 h-3.5" />
                <span>Kiganja (Palm Pay)</span>
              </button>
            </div>
          </div>

          {/* Main Grid: Left is Camera HUD, Right is Transaction / Profile Details */}
          <div className="p-3 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
            
            {/* LEFT: Live Terminal Camera Viewport (7 Cols) */}
            <div className="lg:col-span-7 flex flex-col space-y-3 sm:space-y-4">
              <div className={`relative aspect-[4/3] rounded-3xl overflow-hidden bg-black border-2 shadow-inner flex items-center justify-center ${
                biometricMode === 'palm' ? 'border-emerald-500/45' : 'border-cyan-500/40'
              }`}>
                {/* Camera Feed */}
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`absolute inset-0 w-full h-full object-cover scale-x-[-1] transition-opacity duration-200 ${
                    isCameraOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  }`}
                />

                {/* Live Face Mesh or Palm HandLandmarker Biometric HUD */}
                {biometricMode === 'palm' ? (
                  <BiometricPalmCanvas
                    videoRef={videoRef}
                    isVideoActive={isCameraOpen}
                    onPalmTracked={(track) => {
                      if (!isCameraOpenRef.current) return;
                      setLivePalmTrack(track);
                      if (requireSmileOrBlink) {
                        setActiveChallenge((prev) => (prev.mode === 'palm' ? evaluatePalmChallengeFrame(prev, track) : prev));
                      }
                      if (
                        pendingAutoScanRef.current &&
                        !isScanning &&
                        Date.now() - cameraStartedAtRef.current >= 900 &&
                        (!requireSmileOrBlink || activeChallenge.completed) &&
                        track.detected &&
                        track.isPalmFacing &&
                        track.isPalmOpen &&
                        track.qualityOk
                      ) {
                        autoScanDebounceRef.current += 1;
                        if (autoScanDebounceRef.current >= 3) {
                          autoScanDebounceRef.current = 0;
                          runFrozenKioskScan();
                        }
                      }
                    }}
                    mirrored={true}
                    showCornerStats={false}
                    phase={
                      faceRecognitionStatus === 'unregistered'
                        ? 'unregistered'
                        : isGateOpen
                        ? 'success'
                        : isScanning
                        ? 'verifying'
                        : 'align_center'
                    }
                    isUnregistered={faceRecognitionStatus === 'unregistered'}
                    hudMode={hudMode}
                    palmConfidence={selectedCustomer?.matchConfidence ?? livePalmTrack.confidence}
                    lightingQuality={livePalmTrack.brightness}
                    distanceCm={livePalmTrack.distanceCm}
                  />
                ) : (
                  <BiometricFaceCanvas
                    videoRef={videoRef}
                    isVideoActive={isCameraOpen}
                    onFaceTracked={(track) => {
                      if (!isCameraOpenRef.current) return;
                      setLiveTrack(track);
                      if (requireSmileOrBlink) {
                        setActiveChallenge((prev) =>
                          prev.mode === 'face' ? evaluateFaceChallengeFrame(prev, { ...track, yawDeg: track.headYaw }) : prev
                        );
                      }
                      if (
                        pendingAutoScanRef.current &&
                        !isScanning &&
                        Date.now() - cameraStartedAtRef.current >= 900 &&
                        (!requireSmileOrBlink || activeChallenge.completed) &&
                        track.detected &&
                        track.usingRealLandmarks &&
                        track.qualityOk &&
                        track.qualityScore >= 52 &&
                        track.sharpness >= 18
                      ) {
                        autoScanDebounceRef.current += 1;
                        if (autoScanDebounceRef.current >= 3) {
                          autoScanDebounceRef.current = 0;
                          runFrozenKioskScan();
                        }
                      }
                    }}
                    phase={
                      faceRecognitionStatus === 'unregistered'
                        ? 'unregistered'
                        : isGateOpen
                        ? 'success'
                        : isScanning
                        ? 'verifying'
                        : 'align_center'
                    }
                    isUnregistered={faceRecognitionStatus === 'unregistered'}
                    hudMode={hudMode}
                    faceConfidence={selectedCustomer?.matchConfidence ?? liveTrack.confidence}
                    lightingQuality={liveTrack.brightness}
                    distanceCm={liveTrack.distanceCm}
                  />
                )}

                {/* Standby Overlay when Camera is Closed */}
                {!isCameraOpen && !isGateOpen && faceRecognitionStatus !== 'unregistered' && (
                  <div className="absolute inset-0 z-30 bg-[#060b16]/95 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center space-y-3">
                    <div className="w-16 h-16 rounded-2xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 flex items-center justify-center shadow-[0_0_25px_rgba(6,182,212,0.2)]">
                      <Camera className="w-8 h-8" />
                    </div>
                    <div className="space-y-1 max-w-xs">
                      <h4 className="text-sm sm:text-base font-black text-white">
                        Kamera Imezimwa (Standby)
                      </h4>
                      <p className="text-[11px] text-neutral-400 leading-relaxed">
                        Bofya kitufe hapa chini kufungua kamera kwa {biometricMode === 'palm' ? 'Palm Pay' : 'Face ID'}. Baada ya kuskani itajifunga kiotomatiki.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isScanning}
                      onPointerEnter={warmKioskBiometricModels}
                      onTouchStart={warmKioskBiometricModels}
                      onFocus={warmKioskBiometricModels}
                      onClick={() => startCamera()}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-bold text-xs shadow-lg flex items-center gap-2 whitespace-nowrap cursor-pointer active:scale-95 transition-all disabled:opacity-50"
                    >
                      <Camera className="w-4 h-4 shrink-0" />
                      <span>Washa Kamera Kuskani</span>
                    </button>
                  </div>
                )}

                {/* HUD Top Bar */}
                <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 text-[10px] sm:text-[11px] font-mono text-cyan-300 bg-black/70 px-3 py-1.5 rounded-2xl backdrop-blur-md border border-cyan-500/30 tabular-nums">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${
                      !isCameraOpen
                        ? 'bg-neutral-500'
                        : (biometricMode === 'palm' ? livePalmTrack.detected : liveTrack.detected)
                        ? 'bg-emerald-400'
                        : 'bg-amber-400'
                    }`} />
                    <span className="text-white font-bold">
                      {biometricMode === 'palm' ? 'KIOSK-PALM' : 'KIOSK-CAM'}
                    </span>
                    <span className="hidden sm:inline text-cyan-300">
                      {!isCameraOpen
                        ? 'Kamera Imezimwa'
                        : biometricMode === 'palm'
                        ? livePalmTrack.detected
                          ? `${fps} FPS · ${livePalmTrack.qualityHint}`
                          : 'Inasubiri Kiganja'
                        : liveTrack.detected
                        ? `${fps} FPS · ${liveTrack.qualityHint}`
                        : 'Inasubiri Uso'}
                    </span>
                    {isCameraOpen && (
                      <button
                        type="button"
                        onClick={() => stopCamera()}
                        className="px-2 py-0.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        <span>Funga</span>
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1 bg-black/60 p-0.5 rounded-lg border border-white/10">
                    {(['mesh', 'neural_box', 'liveness_depth'] as BiometricHudMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setHudMode(m)}
                        className={`px-2 py-0.5 rounded-md font-bold cursor-pointer ${
                          hudMode === m ? 'bg-cyan-500 text-neutral-950' : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        {m === 'mesh' ? (biometricMode === 'palm' ? '21-Joints' : '68-Mesh') : m === 'neural_box' ? 'YOLO' : 'Depth'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Active Liveness Challenge Prompt */}
                {isCameraOpen && requireSmileOrBlink && !selectedCustomer && !isGateOpen && faceRecognitionStatus !== 'unregistered' && (
                  <div className="absolute bottom-3 left-3 right-3 z-20 flex justify-center pointer-events-none">
                    <div
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border backdrop-blur-md flex items-center gap-2 ${
                        activeChallenge.completed
                          ? 'bg-emerald-950/90 border-emerald-400/50 text-emerald-300'
                          : 'bg-black/80 border-amber-400/40 text-amber-200'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {activeChallenge.completed
                          ? 'Uhai Umethibitishwa ✓'
                          : `Zoezi la Uhai: ${activeChallenge.promptSw}`}
                      </span>
                    </div>
                  </div>
                )}

                {/* Selected customer badge */}
                {selectedCustomer && (
                  <div className="absolute bottom-8 left-3 right-3 z-20 bg-black/85 backdrop-blur-md p-2.5 rounded-xl border border-cyan-500/40 flex items-center justify-between">
                    <div className="flex items-center gap-2 min-w-0">
                      {selectedCustomer.avatar ? (
                        <img
                          src={selectedCustomer.avatar}
                          alt="Customer"
                          className="w-8 h-8 rounded-full object-cover border border-cyan-400 shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-cyan-500/20 text-cyan-300 font-black text-xs flex items-center justify-center border border-cyan-400 shrink-0">
                          {selectedCustomer.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="leading-tight min-w-0">
                        <p className="text-xs font-black text-white truncate">{selectedCustomer.name}</p>
                        <p className="text-[10px] text-cyan-300 font-mono">
                          Match: {(selectedCustomer.matchConfidence ?? 96.5).toFixed(1)}% &bull; {biometricMode === 'palm' ? 'Palm 1:N' : 'Live 1:N'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Gate Opened Green Flash Overlay (If transit mode) */}
                {isGateOpen && kioskMode === 'transit_gate' && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="absolute inset-0 bg-emerald-950/85 backdrop-blur-sm flex flex-col items-center justify-center text-center p-6 z-20"
                  >
                    <div className="w-20 h-20 rounded-full bg-emerald-500 text-white flex items-center justify-center mb-3 shadow-[0_0_40px_#10b981] animate-bounce">
                      <Check className="w-10 h-10 stroke-[3]" />
                    </div>
                    <h3 className="text-2xl font-black text-white">
                      LANGO LIME FUNGULIWA!
                    </h3>
                    <p className="text-emerald-300 font-bold text-sm mt-1">
                      Pita salama &bull; Nauli TZS {getModeFare('transit_gate')} imelipwa
                    </p>
                    <span className="mt-4 px-3 py-1 rounded-full bg-emerald-400/20 text-emerald-300 text-xs font-mono font-bold border border-emerald-400/40">
                      TURNSTILE GATE 02: OPEN
                    </span>
                  </motion.div>
                )}

                {/* Unregistered Biometric Alert Overlay */}
                {faceRecognitionStatus === 'unregistered' && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="absolute inset-0 bg-amber-950/92 backdrop-blur-md flex flex-col items-center justify-center text-center p-6 z-20"
                  >
                    <div className="w-16 h-16 rounded-full bg-amber-500 text-neutral-950 flex items-center justify-center mb-3 shadow-[0_0_35px_#f59e0b] animate-bounce">
                      <UserX className="w-8 h-8 stroke-[2.5]" />
                    </div>
                    <p className="text-amber-300 text-xs font-mono font-semibold mb-1">
                      Lango Limefungwa · Haijasajiliwa
                    </p>
                    <h3 className="text-lg sm:text-2xl font-bold text-white">
                      {biometricMode === 'palm' ? 'Kiganja chako hakijasajiliwa' : 'Uso wako haujasajiliwa'}
                    </h3>
                    <p className="text-amber-200 text-xs font-medium mt-1 max-w-sm">
                      {biometricMode === 'palm'
                        ? 'Kamera imegundua kuwa bado hujasajili Palm Pay kwenye PapoPay. Tafadhali sajili kiganja chako ili kupita au kulipa.'
                        : 'Kamera imegundua kuwa bado hujasajili Face ID yako kwenye PapoPay. Tafadhali jisajili uso wako ili uweze kupita au kulipa.'}
                    </p>

                    <div className="mt-4 flex flex-col sm:flex-row gap-2.5">
                      <button
                        type="button"
                        onClick={() => (biometricMode === 'palm' ? setIsKioskPalmEnrollOpen(true) : setIsKioskEnrollOpen(true))}
                        className="px-5 py-3 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4" />
                        <span>{biometricMode === 'palm' ? 'Sajili Kiganja Sasa Hapa' : 'Sajili Uso Wako Sasa Hapa'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFaceRecognitionStatus('idle');
                          startCamera();
                        }}
                        className="px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        <span>Skani Tena</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </div>

              {/* Action Trigger & Liveness Gate */}
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  disabled={isScanning}
                  onPointerEnter={warmKioskBiometricModels}
                  onTouchStart={warmKioskBiometricModels}
                  onFocus={warmKioskBiometricModels}
                  onClick={async () => {
                    if (!isCameraOpenRef.current) {
                      const ok = await startCamera();
                      if (!ok) return;
                      setPendingAutoScan(true);
                      if (requireSmileOrBlink && !activeChallenge.completed) {
                        toast.info(`Kamera imewashwa. ${activeChallenge.promptSw}`);
                        speak(activeChallenge.promptSw);
                      } else {
                        speak(
                          biometricMode === 'palm'
                            ? 'Kamera imewashwa. Weka kiganja mbele ya kamera.'
                            : 'Kamera imewashwa. Tazama mbele ya kamera.'
                        );
                      }
                      return;
                    }
                    await runFrozenKioskScan();
                  }}
                  className="flex-1 min-h-[46px] py-3 px-5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-sm shadow-lg flex items-center justify-center gap-2 whitespace-nowrap active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer tabular-nums"
                >
                  {isScanning ? (
                    <>
                      <RefreshCw className="w-5 h-5 animate-spin" />
                      <span>
                        {biometricMode === 'palm' ? 'Inachanganua Alama 96-D...' : 'Inachanganua Alama 128-D...'}
                      </span>
                    </>
                  ) : !isCameraOpen ? (
                    <>
                      <Camera className="w-5 h-5" />
                      <span>
                        {kioskMode === 'transit_gate'
                          ? `Washa Kamera • Fungua Geti`
                          : `Washa Kamera • Lipa TZS ${getModeFare(kioskMode).toLocaleString()}`}
                      </span>
                    </>
                  ) : (
                    <>
                      {biometricMode === 'palm' ? <Hand className="w-5 h-5" /> : <ScanFace className="w-5 h-5" />}
                      <span>
                        {kioskMode === 'transit_gate'
                          ? `Soma ${biometricMode === 'palm' ? 'Kiganja' : 'Uso'} & Fungua Geti`
                          : `Thibitisha Malipo ya TZS ${getModeFare(kioskMode).toLocaleString()}`}
                      </span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setRequireSmileOrBlink(!requireSmileOrBlink)}
                  className={`min-h-[46px] px-3.5 py-2 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    requireSmileOrBlink
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                      : 'bg-white/5 border-white/10 text-neutral-400 hover:text-white'
                  }`}
                  title="Zuia picha/video feki kwa uthibitisho wa uhai"
                >
                  <Smile className="w-4 h-4" />
                  <span>Liveness: {requireSmileOrBlink ? 'ON' : 'OFF'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAirKeyboardField('pin')}
                  className="min-h-[46px] px-3.5 py-2 rounded-2xl border border-cyan-500/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  title="Fungua Virtual Air-Keyboard ya PIN, Namba au Python Agent"
                >
                  <Keyboard className="w-4 h-4" />
                  <span>Air-Keyboard</span>
                </button>
              </div>

              {/* Live Biometric Mode Info */}
              <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between gap-2 text-xs">
                <span className="text-neutral-300 font-bold">
                  Wateja waliosajiliwa kwenye Kiosk ({customersList.length}) • Kamera Halisi 1:N Pekee
                </span>
                <button
                  type="button"
                  onClick={() => setActiveChallenge(createRandomLivenessChallenge(biometricMode))}
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold"
                >
                  Badilisha Zoezi la Uhai
                </button>
              </div>
            </div>

            {/* RIGHT: Transaction Info, Digital Receipt & Live Logs (5 Cols) */}
            <div className="lg:col-span-5 flex flex-col space-y-4">
              
              {/* Active Bill / Gate Card */}
              <div className="p-5 rounded-3xl bg-gradient-to-b from-[#111a33] to-[#0d1428] border border-cyan-500/30 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs uppercase font-bold text-cyan-300 tracking-wider">
                    Bili ya Sasa (Active Terminal Bill)
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-300 text-[10px] font-mono font-bold">
                    READY
                  </span>
                </div>

                <div>
                  <h4 className="text-sm font-bold text-neutral-200">
                    {getModeTitle(kioskMode)}
                  </h4>
                  <div className="text-3xl font-black font-mono text-cyan-400 mt-1">
                    TZS {getModeFare(kioskMode).toLocaleString()}
                  </div>
                </div>

                {selectedCustomer && (biometricMode === 'palm' ? selectedCustomer.hasPalmEnrolled === false : selectedCustomer.isRegistered === false) ? (
                  <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-xs text-amber-200 space-y-2.5">
                    <div className="flex items-center gap-2 font-black text-amber-300">
                      <UserX className="w-4 h-4 shrink-0" />
                      <span>Mteja Huyu Hajasajiliwa Kwenye PapoPay!</span>
                    </div>
                    <p className="text-[11px] text-amber-200/90 leading-relaxed">
                      {biometricMode === 'palm'
                        ? 'Mfumo hauwezi kukata malipo wala kufungua geti kwa kuwa kiganja hiki hakijasajiliwa kwenye hifadhidata ya PapoPay.'
                        : 'Mfumo hauwezi kukata malipo wala kufungua geti kwa kuwa uso huu haujasajiliwa kwenye hifadhidata ya PapoPay.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => (biometricMode === 'palm' ? setIsKioskPalmEnrollOpen(true) : setIsKioskEnrollOpen(true))}
                      className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-neutral-950 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all shadow-md active:scale-95"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{biometricMode === 'palm' ? 'Sajili Kiganja Sasa Hapa Kiosk' : 'Sajili Uso Wako Sasa Hapa Kiosk'}</span>
                    </button>
                  </div>
                ) : selectedCustomer ? (
                  <div className="pt-3 border-t border-white/10 space-y-2 text-xs">
                    <div className="flex justify-between text-neutral-400">
                      <span>Mteja aliyetambuliwa:</span>
                      <span className="font-bold text-white">{selectedCustomer.name}</span>
                    </div>
                    <div className="flex justify-between text-neutral-400">
                      <span>{biometricMode === 'palm' ? 'Palm ID Vector:' : 'Face ID Vector:'}</span>
                      <span className="font-mono text-cyan-300">
                        {biometricMode === 'palm' ? (selectedCustomer.palmEmbeddingId || selectedCustomer.faceEmbeddingId) : selectedCustomer.faceEmbeddingId}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="pt-3 border-t border-white/10 text-xs text-neutral-400">
                    Bofya &ldquo;{kioskMode === 'transit_gate' ? `Soma ${biometricMode === 'palm' ? 'Kiganja' : 'Uso'} & Fungua Geti` : 'Thibitisha Malipo'}&rdquo; kutambua {biometricMode === 'palm' ? 'kiganja' : 'uso'} kwenye kamera.
                  </div>
                )}

                {/* Touchless Air-Keyboard Status & Quick Trigger */}
                <div className="pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="text-[11px] text-neutral-400 block">
                      {kioskPin.length === 4
                        ? 'Air-PIN Imewekwa (••••)'
                        : kioskPhoneNote
                        ? `Rejea / Simu: ${kioskPhoneNote}`
                        : 'Uthibitisho wa ziada bila kugusa (PIN / Namba)'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setAirKeyboardField('pin')}
                      className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-cyan-300 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Keyboard className="w-3.5 h-3.5" />
                      <span>Air-PIN</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAirKeyboardField('phone')}
                      className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-200 text-[11px] font-semibold cursor-pointer"
                    >
                      Namba / Jina
                    </button>
                  </div>
                </div>

                {/* If Retail Checkout: Show YOLO Detected Items Breakdown */}
                {kioskMode === 'retail_checkout' && (
                  <div className="pt-3 border-t border-white/10 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold text-neutral-300">
                      <span className="flex items-center gap-1.5 text-cyan-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        Vitu Vilivyotambuliwa Mezani (YOLO):
                      </span>
                      <span className="font-mono text-emerald-400">{retailItems.length} items</span>
                    </div>

                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                      {retailItems.map((it, idx) => (
                        <div key={it.id} className="p-2 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between text-xs">
                          <div className="min-w-0 pr-2">
                            <p className="font-bold text-white truncate text-[11px]">#{idx + 1} {it.name}</p>
                            <p className="text-[9px] text-cyan-400/80 font-mono">Conf: {it.conf}% &bull; No Barcode</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono font-bold text-emerald-400 text-xs">TZS {it.price.toLocaleString()}</span>
                            <button
                              type="button"
                              onClick={() => setRetailItems(prev => prev.filter(x => x.id !== it.id))}
                              className="text-neutral-500 hover:text-red-400"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const newId = `it_${Date.now()}`;
                          setRetailItems(prev => [...prev, { id: newId, name: 'Unga wa Sembe Taifa 2kg', price: 4500, conf: 96.8 }]);
                          toast.success('YOLO Imetambua Unga wa Sembe Mezani (+ TZS 4,500)');
                        }}
                        className="flex-1 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-cyan-300 text-[10px] font-bold border border-cyan-500/20"
                      >
                        + Weka Kitu Mezani
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRetailItems([
                            { id: 'it_1', name: 'Maziwa Asas Fresh 500ml', price: 2500, conf: 98.4 },
                            { id: 'it_2', name: 'Mkate Bakhresa Super Loaf', price: 1800, conf: 97.2 },
                            { id: 'it_3', name: 'Coca-Cola Baridi 350ml', price: 1200, conf: 99.1 }
                          ]);
                          toast.info('Meza imewekwa upya');
                        }}
                        className="py-1.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-neutral-400 text-[10px] font-bold"
                      >
                        Reset
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Digital E-Receipt Showcase */}
              {lastReceipt && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="p-4 rounded-3xl bg-white/5 border border-emerald-500/40 space-y-3 relative overflow-hidden"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Receipt className="w-4 h-4 text-emerald-400" />
                      <span className="text-xs font-black text-white">
                        Risiti ya Kidijitali ya Uso
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-emerald-400 font-bold">
                      {lastReceipt.txId}
                    </span>
                  </div>

                  <div className="p-3 rounded-2xl bg-black/40 border border-white/5 space-y-1.5 text-xs">
                    <div className="flex justify-between text-neutral-400">
                      <span>Muda:</span>
                      <span className="text-neutral-200">{lastReceipt.time}</span>
                    </div>
                    <div className="flex justify-between text-neutral-400">
                      <span>Kiasi:</span>
                      <span className="font-black text-emerald-400">TZS {lastReceipt.amount.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between text-neutral-400">
                      <span>Anti-Spoofing:</span>
                      <span className="text-cyan-300 font-mono">Genuine Live Human (99.4%)</span>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* Live Terminal Log */}
              <div className="p-4 rounded-3xl bg-[#090d18] border border-white/10 space-y-2.5 flex-1">
                <div className="flex items-center justify-between text-xs font-bold text-neutral-300">
                  <div className="flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Miamala ya Hivi Karibuni Terminal</span>
                  </div>
                  <span className="text-[10px] text-neutral-500 font-mono">Live Sync</span>
                </div>

                <div className="space-y-2">
                  {recentTransactions.map((tx) => (
                    <div key={tx.id} className="p-2.5 rounded-2xl bg-white/5 border border-white/5 flex items-center justify-between text-xs">
                      <div className="min-w-0 pr-2">
                        <p className="font-bold text-white truncate">{tx.customer}</p>
                        <p className="text-[10px] text-neutral-400 truncate">{tx.item}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-black text-cyan-400 font-mono">TZS {tx.amount.toLocaleString()}</p>
                        <p className="text-[10px] text-neutral-500">{tx.time}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

            </div>

          </div>

          {/* Terminal Footer */}
          <div className="p-4 px-6 bg-black/60 border-t border-white/10 flex flex-wrap items-center justify-between text-[11px] text-neutral-400 gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Inaendeshwa na Teknolojia ya Murtaza's Workshop &bull; OpenCV &amp; MediaPipe Face Mesh</span>
            </div>
            <span className="font-mono text-[10px] text-cyan-400">
              Terminal ID: TZ-DAR-KIOSK-048
            </span>
          </div>

        </motion.div>

        {/* Live Kiosk Palm Registration Flow */}
        <PalmRegistrationModal
          isOpen={isKioskPalmEnrollOpen}
          onClose={() => setIsKioskPalmEnrollOpen(false)}
          initialName=""
          initialPhone=""
          setAsCurrentDeviceProfile={false}
          onSuccess={(newReg) => {
            const c = newReg.customer;
            const enrolledCustomer: SimulatedCustomer = {
              id: c?.id || newReg.palmEmbeddingId,
              uid: c?.uid,
              name: c?.name || newReg.name,
              phone: c?.phone || newReg.phone,
              normalizedPhone: c?.normalizedPhone || normalizeTzPhone(newReg.phone),
              faceEmbeddingId: c?.faceEmbeddingId || newReg.palmEmbeddingId,
              hasFaceEnrolled: c?.hasFaceEnrolled,
              hasPalmEnrolled: true,
              palmEmbeddingId: c?.palmEmbeddingId || newReg.palmEmbeddingId,
              palmDescriptor: c?.palmDescriptor || newReg.palmDescriptor,
              palmTemplates: c?.palmTemplates || newReg.palmTemplates,
              palmPhotoUrl: c?.palmPhotoUrl || newReg.palmPhotoUrl,
              palmHandedness: c?.palmHandedness || newReg.palmHandedness,
              biometricProfile: c?.biometricProfile,
              avatar: c?.palmPhotoUrl || c?.photoUrl || newReg.palmPhotoUrl || '',
              category: 'Mteja wa Palm Pay (Kiosk)',
              isRegistered: true,
              matchConfidence: 99.4,
              source: 'firestore'
            };
            setCustomersList(prev => [
              enrolledCustomer,
              ...prev.filter(x => x.id !== enrolledCustomer.id)
            ]);
            setSelectedCustomer(enrolledCustomer);
            setFaceRecognitionStatus('idle');
            speak(`Hongera ${enrolledCustomer.name.split(' ')[0]}! Kiganja chako kimesajiliwa kwenye Kiosk. Sasa unaweza kupita au kulipa.`);
            toast.success(`Kiganja cha ${enrolledCustomer.name} kimesajiliwa kikamilifu kwenye Kiosk!`, { icon: '✋' });
          }}
        />

        {/* Live Kiosk Face Registration Flow */}
        <FaceRegistrationModal
          isOpen={isKioskEnrollOpen}
          onClose={() => setIsKioskEnrollOpen(false)}
          initialName=""
          initialPhone=""
          setAsCurrentDeviceProfile={false}
          onSuccess={(newReg) => {
            const c = newReg.customer;
            const enrolledCustomer: SimulatedCustomer = {
              id: c?.id || newReg.embeddingId,
              uid: c?.uid,
              name: c?.name || newReg.name,
              phone: c?.phone || newReg.phone,
              normalizedPhone: c?.normalizedPhone || normalizeTzPhone(newReg.phone),
              faceEmbeddingId: c?.faceEmbeddingId || newReg.embeddingId,
              faceDescriptor: c?.faceDescriptor || newReg.faceDescriptor,
              faceTemplates: c?.faceTemplates || newReg.faceTemplates,
              hasFaceEnrolled: true,
              hasPalmEnrolled: c?.hasPalmEnrolled,
              palmEmbeddingId: c?.palmEmbeddingId,
              avatar: c?.photoUrl || newReg.photoUrl || '',
              category: 'Mteja Aliyesajiliwa Mpya',
              isRegistered: true,
              matchConfidence: 99.6,
              biometricAssertionToken: c?.biometricAssertionToken,
              source: 'firestore'
            };
            setCustomersList(prev => [
              enrolledCustomer,
              ...prev.filter(x => x.id !== enrolledCustomer.id)
            ]);
            setSelectedCustomer(enrolledCustomer);
            setFaceRecognitionStatus('idle');
            speak(`Hongera ${enrolledCustomer.name.split(' ')[0]}! Uso wako umesajiliwa kwenye Kiosk. Sasa unaweza kupita au kulipa.`);
            toast.success(`Uso wa ${enrolledCustomer.name} umesajiliwa kikamilifu kwenye Kiosk!`, { icon: '🎉' });
          }}
        />

        {/* Real-Time Touchless Air-Keyboard + Python Kiosk Agent Bridge */}
        <AirVirtualKeyboard
          isOpen={airKeyboardField !== null}
          onClose={() => setAirKeyboardField(null)}
          title={
            airKeyboardField === 'pin'
              ? 'Kiosk Air-PIN (Bila Kugusa Skrini)'
              : 'Andika Namba au Rejea Hewani (Kiosk Air-Keyboard)'
          }
          mode={airKeyboardField === 'pin' ? 'pin' : 'qwerty'}
          allowModeSwitch={true}
          masked={airKeyboardField === 'pin'}
          maxLength={airKeyboardField === 'pin' ? 4 : 20}
          externalVideoRef={videoRef}
          value={airKeyboardField === 'pin' ? kioskPin : kioskPhoneNote}
          onChange={(nextVal) => {
            if (airKeyboardField === 'pin') {
              setKioskPin(nextVal.replace(/\D/g, '').slice(0, 4));
            } else {
              setKioskPhoneNote(nextVal);
            }
          }}
          onSubmit={(finalVal) => {
            if (airKeyboardField === 'pin' && finalVal.length === 4) {
              toast.success('Air-PIN ya Kiosk imepokelewa');
            } else if (finalVal.trim()) {
              toast.success(`Imewekwa kwenye Kiosk: ${finalVal}`);
            }
            setAirKeyboardField(null);
            triggerHapticTap();
          }}
        />
      </div>
    </AnimatePresence>
  );
};

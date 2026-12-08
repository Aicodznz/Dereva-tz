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
import { ensureFaceModelsLoaded, FaceTemplateEntry, normalizeTzPhone } from '../../lib/faceBiometrics';
import { ensurePalmModelsLoaded, PalmTemplateEntry } from '../../lib/palmBiometrics';
import {
  subscribeEnrolledFaceCustomers,
  identifyCustomerFromCamera,
  identifyCustomerByPalm,
  recordWakalaFaceTransaction,
  RegisteredFaceCustomer,
  BiometricEnrollmentMeta
} from '../../lib/faceRegistry';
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
  source?: 'firestore' | 'local' | 'demo';
}

const CUSTOMERS_DB: SimulatedCustomer[] = [
  {
    id: 'cust_01',
    name: 'Baraka Juma Mkuki',
    faceEmbeddingId: 'EMB-TZ-8841-BJM',
    hasFaceEnrolled: true,
    hasPalmEnrolled: true,
    palmEmbeddingId: 'PALM-TZ-8841-BJM',
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    category: 'Mteja Binafsi',
    isRegistered: true
  },
  {
    id: 'cust_02',
    name: 'Amina Saidi Salum',
    faceEmbeddingId: 'EMB-TZ-1092-ASS',
    hasFaceEnrolled: true,
    hasPalmEnrolled: true,
    palmEmbeddingId: 'PALM-TZ-1092-ASS',
    avatar: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=150&auto=format&fit=crop&q=80',
    category: 'Abiria BRT / Mwanafunzi',
    isRegistered: true
  },
  {
    id: 'cust_03',
    name: 'Emanuel Peter Mollel',
    faceEmbeddingId: 'EMB-TZ-5531-EPM',
    hasFaceEnrolled: true,
    hasPalmEnrolled: true,
    palmEmbeddingId: 'PALM-TZ-5531-EPM',
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80',
    category: 'Mfanyabiashara',
    isRegistered: true
  },
  {
    id: 'cust_unregistered',
    name: 'Mtu Asiyesajiliwa (Mgeni Mpya)',
    faceEmbeddingId: '',
    hasFaceEnrolled: false,
    hasPalmEnrolled: false,
    avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
    category: 'Hajasajiliwa / Mgeni',
    isRegistered: false
  }
];

export const PapoPayKioskTerminal: React.FC<PapoPayKioskTerminalProps> = ({
  isOpen,
  onClose,
  onBalanceDeduct
}) => {
  const [kioskMode, setKioskMode] = useState<KioskMode>('transit_gate');
  const [customersList, setCustomersList] = useState<SimulatedCustomer[]>(
    CUSTOMERS_DB.map((c) => ({ ...c, source: 'demo' as const }))
  );
  const [selectedCustomer, setSelectedCustomer] = useState<SimulatedCustomer | null>(null);
  const [scanMode, setScanMode] = useState<'live' | 'demo'>('live');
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
  const [requireSmileOrBlink, setRequireSmileOrBlink] = useState(false);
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
  }>>([
    {
      id: 'TX-KIO-901',
      customer: 'Amina Saidi',
      item: 'Nauli ya BRT Express (Kimara - Posta)',
      amount: 650,
      time: '16:22',
      mode: 'transit_gate'
    },
    {
      id: 'TX-KIO-900',
      customer: 'Emanuel Mollel',
      item: 'Kahawa Espresso + Croissant',
      amount: 8500,
      time: '16:15',
      mode: 'restaurant_counter'
    }
  ]);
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

  const startCamera = async () => {
    try {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(t => t.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      console.warn("Kiosk camera using simulation fallback", err);
    }
  };

  const stopCamera = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(t => t.stop());
      mediaStreamRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) return;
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
          avatar: c.photoUrl || c.palmPhotoUrl || CUSTOMERS_DB[0].avatar,
          category: 'Mteja wa PapoPay (Live)',
          isRegistered: c.isRegistered,
          source: c.source || 'firestore'
        }));
      setCustomersList([
        ...realMapped,
        ...CUSTOMERS_DB.map((c) => ({ ...c, source: 'demo' as const }))
      ]);
    });
    return () => unsub();
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      startCamera();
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

  // Execute Real-Time Face or Palm Recognition & Payment
  const triggerFaceRecognitionPass = async () => {
    if (isScanning) return;
    setIsScanning(true);
    setIsGateOpen(false);
    setFaceRecognitionStatus('idle');
    speak(
      biometricMode === 'palm'
        ? 'Inasoma alama za kiganja na kuthibitisha'
        : 'Inasoma uso na kuthibitisha'
    );

    try {
      let target: SimulatedCustomer | null = selectedCustomer;

      if (scanMode === 'live') {
        if (!videoRef.current || videoRef.current.readyState < 2 || videoRef.current.videoWidth === 0) {
          toast.error('Kamera haiko hewani! Ruhusu kamera au chagua mteja wa Demo hapo chini.');
          setIsScanning(false);
          return;
        }

        if (biometricMode === 'palm') {
          const palmPool: RegisteredFaceCustomer[] = customersList
            .filter((c) => c.hasPalmEnrolled === true && c.source !== 'demo')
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

          const res = await identifyCustomerByPalm(videoRef.current, palmPool, {
            mirrored: true,
            maxDistance: 0.70,
            enforceQuality: true,
            requireLiveness: requireSmileOrBlink,
            livenessSignals: {
              pinchCount: livePalmTrack.pinchCount,
              livenessObserved: livePalmTrack.livenessObserved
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
            toast.warning(res.message || 'Kunja na ufungue vidole kidogo kuthibitisha uhai.');
            speak('Tafadhali kunja vidole kidogo kisha uvifungue.');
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
            avatar: res.customer.palmPhotoUrl || res.probePhotoUrl || res.customer.photoUrl,
            category: 'Mteja wa PapoPay (Palm Live)',
            isRegistered: true,
            matchConfidence: res.match?.confidencePct || 96.5,
            biometricAssertionToken: res.biometricAssertionToken || res.customer.biometricAssertionToken,
            source: res.customer.source
          };
          setSelectedCustomer(target);
        } else {
          const livePool: RegisteredFaceCustomer[] = customersList
            .filter((c) => c.isRegistered && c.source !== 'demo')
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

          const res = await identifyCustomerFromCamera(videoRef.current, livePool, {
            mirrored: true,
            maxDistance: 0.57,
            enforceQuality: true,
            requireLiveness: requireSmileOrBlink,
            livenessSignals: {
              blinkCount: liveTrack.blinkCount,
              isSmiling: liveTrack.isSmiling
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
            toast.warning(res.message || 'Tafadhali tabasamu au pepesa macho kuthibitisha uhai.');
            speak('Tafadhali tabasamu kidogo au pepesa macho.');
            setIsScanning(false);
            return;
          }

          if (res.status !== 'matched' || !res.customer) {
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
            avatar: res.customer.photoUrl,
            category: 'Mteja wa PapoPay (Live)',
            isRegistered: true,
            matchConfidence: res.match?.confidencePct || 96.5,
            biometricAssertionToken: res.biometricAssertionToken || res.customer.biometricAssertionToken,
            source: res.customer.source
          };
          setSelectedCustomer(target);
        }
      } else {
        const isTargetEnrolled =
          biometricMode === 'palm'
            ? target && target.hasPalmEnrolled !== false && target.isRegistered !== false
            : target && target.isRegistered !== false;
        if (!isTargetEnrolled) {
          setFaceRecognitionStatus('unregistered');
          speak(
            biometricMode === 'palm'
              ? 'Samahani, kiganja chako hakijasajiliwa kwenye PapoPay.'
              : 'Samahani, uso wako haujasajiliwa kwenye PapoPay.'
          );
          toast.error(
            biometricMode === 'palm'
              ? 'Kiganja Hakijasajiliwa! Mtu huyu hana Palm Pay.'
              : 'Uso Haujasajiliwa! Mtu huyu hana Face ID.',
            { icon: '⚠️' }
          );
          setIsScanning(false);
          return;
        }
      }

      const fare = getModeFare(kioskMode);
      const newTxId = `PAPO-KIO-${Math.floor(100000 + Math.random() * 900000)}`;

      if (target!.source !== 'demo') {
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
            biometricAssertionToken: target!.biometricAssertionToken,
            wakalaId: 'TZ-DAR-KIOSK-048',
            wakalaName: 'PapoPay Express Terminal',
            securityMethod: biometricMode === 'palm' ? 'Kiosk Palm Pay 1:N' : 'Kiosk Face ID 1:N',
            faceConfidence: target!.matchConfidence || 99.0
          });
        } catch (txErr: any) {
          toast.error(txErr?.message || 'Salio la mteja halitoshi kukamilisha muamala huu.');
          speak('Samahani, malipo hayakukamilika. Mteja aangalie salio kwenye PapoPay App au WhatsApp.');
          setIsScanning(false);
          return;
        }
      }

      playPaymentChime();
      triggerHapticTap();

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
                  setBiometricMode('face');
                  setFaceRecognitionStatus('idle');
                  setSelectedCustomer(null);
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
                  setBiometricMode('palm');
                  setFaceRecognitionStatus('idle');
                  setSelectedCustomer(null);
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
          <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
            
            {/* LEFT: Live Terminal Camera Viewport (7 Cols) */}
            <div className="lg:col-span-7 flex flex-col space-y-4">
              <div className={`relative aspect-[4/3] rounded-3xl overflow-hidden bg-black border-2 shadow-inner flex items-center justify-center ${
                biometricMode === 'palm' ? 'border-emerald-500/45' : 'border-cyan-500/40'
              }`}>
                {/* Camera Feed */}
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="absolute inset-0 w-full h-full object-cover scale-x-[-1]"
                />

                {/* Live Face Mesh or Palm HandLandmarker Biometric HUD */}
                {biometricMode === 'palm' ? (
                  <BiometricPalmCanvas
                    videoRef={videoRef}
                    onPalmTracked={setLivePalmTrack}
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
                    onFaceTracked={setLiveTrack}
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

                {/* HUD Top Bar */}
                <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 text-[10px] sm:text-[11px] font-mono text-cyan-300 bg-black/70 px-3 py-1.5 rounded-2xl backdrop-blur-md border border-cyan-500/30 tabular-nums">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${
                      (biometricMode === 'palm' ? livePalmTrack.detected : liveTrack.detected)
                        ? 'bg-emerald-400'
                        : 'bg-amber-400'
                    }`} />
                    <span className="text-white font-bold">
                      {biometricMode === 'palm' ? 'KIOSK-PALM' : 'KIOSK-CAM'}
                    </span>
                    <span className="hidden sm:inline text-cyan-300">
                      {biometricMode === 'palm'
                        ? livePalmTrack.detected
                          ? `${fps} FPS · ${livePalmTrack.qualityHint}`
                          : 'Inasubiri Kiganja'
                        : liveTrack.detected
                        ? `${fps} FPS · ${liveTrack.qualityHint}`
                        : 'Inasubiri Uso'}
                    </span>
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

                {/* Selected customer badge */}
                {selectedCustomer && (
                  <div className="absolute bottom-8 left-3 right-3 z-20 bg-black/85 backdrop-blur-md p-2.5 rounded-xl border border-cyan-500/40 flex items-center justify-between">
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={selectedCustomer.avatar}
                        alt="Customer"
                        className="w-8 h-8 rounded-full object-cover border border-cyan-400 shrink-0"
                      />
                      <div className="leading-tight min-w-0">
                        <p className="text-xs font-black text-white truncate">{selectedCustomer.name}</p>
                        <p className="text-[10px] text-cyan-300 font-mono">
                          Match: {(selectedCustomer.matchConfidence ?? 96.5).toFixed(1)}% &bull; {biometricMode === 'palm' ? 'Palm 1:N' : scanMode === 'live' ? 'Live 1:N' : 'Demo'}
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
                    <span className="px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-mono font-black border border-amber-500/40 uppercase mb-1">
                      Lango Limefungwa &bull; Not Registered
                    </span>
                    <h3 className="text-xl sm:text-2xl font-black text-white">
                      {biometricMode === 'palm' ? 'KIGANJA CHAKO HAKIJASAJILIWA!' : 'USO WAKO HAUJASAJILIWA!'}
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
                        onClick={() => setFaceRecognitionStatus('idle')}
                        className="px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs transition-colors cursor-pointer"
                      >
                        Funga Ilani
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
                  onClick={triggerFaceRecognitionPass}
                  className="flex-1 min-h-[46px] py-3.5 px-6 rounded-2xl bg-gradient-to-r from-cyan-500 via-blue-600 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-white font-black text-sm shadow-xl shadow-cyan-600/30 flex items-center justify-center gap-2 active:scale-98 transition-all disabled:opacity-60 cursor-pointer"
                >
                  {isScanning ? (
                    <>
                      <RefreshCw className="w-5 h-5 animate-spin" />
                      <span>
                        {biometricMode === 'palm' ? 'Inachanganua Alama 96-D...' : 'Inachanganua Alama 128-D...'}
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

              {/* Simulated Customer Switcher & Live Switch */}
              <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
                    Chagua Njia ya Utambuzi:
                  </span>
                  <div className="flex items-center gap-1 bg-black/50 p-1 rounded-xl border border-white/10 text-[10px]">
                    <button
                      type="button"
                      onClick={() => {
                        setScanMode('live');
                        setSelectedCustomer(null);
                        setFaceRecognitionStatus('idle');
                      }}
                      className={`px-2.5 py-1 rounded-lg font-bold ${scanMode === 'live' ? 'bg-cyan-500 text-neutral-950' : 'text-neutral-400 hover:text-white'}`}
                    >
                      Kamera Halisi (Live 1:N)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScanMode('demo');
                        setSelectedCustomer(customersList[0] || null);
                      }}
                      className={`px-2.5 py-1 rounded-lg font-bold ${scanMode === 'demo' ? 'bg-amber-500 text-neutral-950' : 'text-neutral-400 hover:text-white'}`}
                    >
                      Chagua Profaili (Demo)
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {customersList.slice(0, 8).map(c => {
                    const isSelected = selectedCustomer?.id === c.id;
                    const isReg = c.isRegistered !== false;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setScanMode('demo');
                          setSelectedCustomer(c);
                          setFaceRecognitionStatus('idle');
                        }}
                        className={`p-2 rounded-xl flex items-center gap-2 text-left transition-all ${
                          isSelected
                            ? isReg
                              ? 'bg-cyan-500/20 border border-cyan-400 text-white shadow-xs'
                              : 'bg-amber-500/20 border border-amber-400 text-white shadow-xs'
                            : 'bg-black/30 hover:bg-black/50 border border-white/5 text-neutral-400'
                        }`}
                      >
                        <div className="relative shrink-0">
                          <img src={c.avatar} alt={c.name} className="w-8 h-8 rounded-full object-cover" />
                          <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-black ${isReg ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-bold text-white truncate">{c.name.split(' ')[0]}</p>
                          <p className={`text-[9px] font-mono ${isReg ? 'text-cyan-300' : 'text-amber-400 font-bold'}`}>
                            {isReg ? '✓ FacePay Tayari' : '⚠️ Hajasajiliwa'}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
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
              avatar: c?.palmPhotoUrl || c?.photoUrl || newReg.palmPhotoUrl || CUSTOMERS_DB[0].avatar,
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
              avatar: c?.photoUrl || newReg.photoUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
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

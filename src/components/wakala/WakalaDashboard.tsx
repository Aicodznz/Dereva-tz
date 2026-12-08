import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Store, Banknote, ArrowDownLeft, ArrowUpRight, ScanFace, 
  CheckCircle2, AlertCircle, X, ShieldCheck, RefreshCw, 
  Volume2, VolumeX, Sparkles, UserX, UserPlus, Receipt, 
  Printer, Share2, QrCode, Search, Smartphone, Shield, 
  Check, Clock, Coins, Plus, Trash2, ArrowRight, User, 
  LogOut, Wallet, Building2, Sliders, MapPin, Phone,
  Zap, Droplets, Tv, Send, FileText, ChevronRight, Camera,
  AlertTriangle, SwitchCamera, ChevronDown, ChevronUp, Users, CreditCard,
  Lock, KeyRound, Download, Copy, Upload, Hand
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Link, useNavigate } from 'react-router-dom';
import { playPaymentChime, triggerHapticTap } from '../../utils/nfcPayment';
import { pushNotificationService } from '../../utils/pushNotificationService';
import { BiometricFaceCanvas, BiometricHudMode, FaceTrackResult } from '../papopay/BiometricFaceCanvas';
import { BiometricPalmCanvas, PalmTrackResult } from '../papopay/BiometricPalmCanvas';
import { FaceRegistrationModal } from '../papopay/FaceRegistrationModal';
import { PalmRegistrationModal } from '../papopay/PalmRegistrationModal';
import {
  captureFrozenVideoCanvas,
  captureMultiFrameFaceEnrollment,
  ensureFaceModelsLoaded,
  extractFaceBiometrics,
  FaceTemplateEntry,
  matchFaceDescriptor,
  normalizeTzPhone
} from '../../lib/faceBiometrics';
import {
  ensurePalmModelsLoaded,
  PALM_DESCRIPTOR_LENGTH,
  PalmTemplateEntry
} from '../../lib/palmBiometrics';
import {
  BiometricEnrollmentMeta,
  getCachedRegisteredCustomers,
  loadRegisteredFaceCustomers,
  subscribeEnrolledFaceCustomers,
  saveEnrolledFaceCustomer,
  identifyCustomerFromCamera,
  identifyCustomerByPalm,
  isInvalidPlaceholderName,
  recordWakalaFaceTransaction,
  sendCustomerBalanceToWhatsApp,
  RegisteredFaceCustomer
} from '../../lib/faceRegistry';
import { toast } from 'sonner';

export interface SimulatedCustomer {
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
  hasAccountButNoFace?: boolean;
  hasPinSet?: boolean;
  nidaNumber?: string;
  dailyLimit?: number;
  matchConfidence?: number;
  source?: 'firestore' | 'local' | 'demo';
}

const DEFAULT_WAKALA_CLIENTS: SimulatedCustomer[] = [
  {
    id: 'cust_baraka',
    name: 'Baraka Juma Mrema (Demo)',
    phone: '0754 892 100',
    faceEmbeddingId: 'EMB-TZ-DAR-9821-VERIFIED',
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80',
    isRegistered: true,
    nidaNumber: '19880412-14102-00001-24'
  },
  {
    id: 'cust_zawadi',
    name: 'Zawadi Bakari Said',
    phone: '0713 401 200',
    faceEmbeddingId: 'EMB-TZ-DAR-4102-VERIFIED',
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    isRegistered: true,
    nidaNumber: '19930725-21040-00002-18'
  },
  {
    id: 'cust_kelvin',
    name: 'Kelvin Mwamba',
    phone: '0788 619 450',
    faceEmbeddingId: 'EMB-TZ-DAR-7719-VERIFIED',
    avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&auto=format&fit=crop&q=80',
    isRegistered: true,
    nidaNumber: '19961103-31890-00003-91'
  },
  {
    id: 'cust_no_face',
    name: 'Amina Hamisi (Akaunti Ipo, Bado Uso)',
    phone: '0714 888 333',
    faceEmbeddingId: 'NOT_ENROLLED',
    avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150&auto=format&fit=crop&q=80',
    isRegistered: false,
    hasAccountButNoFace: true,
    nidaNumber: '19950312-51203-00004-55'
  },
  {
    id: 'cust_unregistered',
    name: 'Mgeni Hajajisajili (Unknown Visitor)',
    phone: '0769 000 000',
    faceEmbeddingId: 'UNREGISTERED_NULL',
    avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
    isRegistered: false
  }
];

export type WakalaServiceTab = 'deposit' | 'withdraw' | 'airtime' | 'bills' | 'send_money' | 'statement';

export default function WakalaDashboard() {
  const navigate = useNavigate();

  // Load wakala profile from storage
  const [wakalaProfile, setWakalaProfile] = useState(() => {
    try {
      const saved = localStorage.getItem('papopay_current_wakala');
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      wakalaId: 'TZ-WAKALA-0842-DAR',
      businessName: 'Wakala wa PapoPay - Dar Express',
      agentName: 'Amani Tarimo (Wakala)',
      phone: '0754 892 100',
      location: 'Dar es Salaam, Posta / Kariakoo',
      wakalaFloatBalance: 8500000,
      commissionEarned: 38400,
      role: 'wakala'
    };
  });

  const [floatBalance, setFloatBalance] = useState<number>(wakalaProfile.wakalaFloatBalance || 8500000);
  const [commissionEarned, setCommissionEarned] = useState<number>(wakalaProfile.commissionEarned || 38400);

  // Active top-level navigation: POS Kaunta Hub vs Wakala wa Kawaida vs Ledger
  const [portalMode, setPortalMode] = useState<'pos_hub' | 'wakala_kawaida' | 'terminal' | 'ledger' | 'float_mgmt'>('pos_hub');

  // Customer DB hydrated from Firestore + localStorage (+ optional Demo profiles)
  const [customers, setCustomers] = useState<SimulatedCustomer[]>(() => {
    return DEFAULT_WAKALA_CLIENTS.map(c => ({
      ...c,
      normalizedPhone: normalizeTzPhone(c.phone),
      source: 'demo' as const
    }));
  });
  const customersRef = useRef<SimulatedCustomer[]>(customers);
  useEffect(() => {
    customersRef.current = customers;
  }, [customers]);

  // Helper to merge real Firestore/cloud customers (face-enrolled first) ahead of demo fallbacks
  const mergeCustomersWithDemo = (realList: RegisteredFaceCustomer[]): SimulatedCustomer[] => {
    const merged: SimulatedCustomer[] = [];
    const seenPhones = new Set<string>();

    const sortedReal = [...realList].sort((a, b) => {
      if (a.isRegistered !== b.isRegistered) return a.isRegistered ? -1 : 1;
      const ta = a.enrolledAt ? Date.parse(a.enrolledAt) || 0 : 0;
      const tb = b.enrolledAt ? Date.parse(b.enrolledAt) || 0 : 0;
      return tb - ta;
    });

    sortedReal.forEach(r => {
      const norm = r.normalizedPhone || normalizeTzPhone(r.phone);
      const key = norm || r.id;
      if (key && !seenPhones.has(key)) {
        seenPhones.add(key);
        merged.push({
          id: r.id,
          uid: r.uid,
          name: r.name,
          phone: r.phone,
          normalizedPhone: norm,
          faceEmbeddingId: r.faceEmbeddingId,
          faceDescriptor: r.faceDescriptor,
          faceTemplates: r.faceTemplates,
          hasFaceEnrolled: r.hasFaceEnrolled ?? r.isRegistered,
          hasPalmEnrolled: Boolean(r.hasPalmEnrolled),
          palmEmbeddingId: r.palmEmbeddingId,
          palmDescriptor: r.palmDescriptor,
          palmTemplates: r.palmTemplates,
          palmPhotoUrl: r.palmPhotoUrl,
          palmHandedness: r.palmHandedness,
          biometricProfile: r.biometricProfile,
          avatar: r.photoUrl,
          isRegistered: r.isRegistered,
          hasAccountButNoFace: r.hasAccountButNoFace,
          hasPinSet: r.hasPinSet,
          nidaNumber: r.nidaNumber,
          dailyLimit: r.dailyLimit,
          source: r.source || 'firestore'
        });
      }
    });

    DEFAULT_WAKALA_CLIENTS.forEach(d => {
      const norm = normalizeTzPhone(d.phone);
      if (!seenPhones.has(norm)) {
        seenPhones.add(norm);
        merged.push({ ...d, normalizedPhone: norm, source: 'demo' });
      }
    });

    return merged;
  };

  const [isSyncingFaces, setIsSyncingFaces] = useState(false);
  const handleManualCloudFaceSync = async () => {
    setIsSyncingFaces(true);
    try {
      const fresh = await loadRegisteredFaceCustomers();
      const merged = mergeCustomersWithDemo(fresh);
      setCustomers(merged);
      const enrolledCount = merged.filter((c) => c.source !== 'demo' && c.isRegistered).length;
      if (searchStateRef.current === 'unregistered' && !isCustomerConfirmed && !isQuickEnrolling) {
        setSearchState('idle_no_face');
        setMatchedCustomer(null);
        setActiveSubject(null);
      }
      toast.success(`Imesawazisha wateja ${enrolledCount} waliosajiliwa uso kutoka mtandaoni.`);
    } catch {
      toast.error('Imeshindwa kusawazisha kwa muda huu.');
    } finally {
      setIsSyncingFaces(false);
    }
  };

  // Simulated target customer currently at counter in front of camera (Mteja Husika) - starts NULL so no false customer is pre-assumed!
  const [activeSubject, setActiveSubject] = useState<SimulatedCustomer | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Search & filter state for identifying relevant customer
  const [customerSearchQuery, setCustomerSearchQuery] = useState<string>('');
  const [customerFilter, setCustomerFilter] = useState<'all' | 'registered' | 'unregistered'>('all');

  // Mode: 'live_camera' (real camera tracking) or 'test_profiles' (testing preset customers)
  const [detectionMode, setDetectionMode] = useState<'live_camera' | 'test_profiles'>('live_camera');

  // Face Tracking & System Search Pipeline
  // 'idle_no_face' -> camera on, waiting for customer face
  // 'searching_db' -> face locked, searching system records
  // 'customer_found' -> customer verified, waiting for confirmation or services active
  // 'unregistered' -> face present but not in system, display registration form
  const [searchState, setSearchState] = useState<'idle_no_face' | 'searching_db' | 'customer_found' | 'unregistered'>('idle_no_face');
  const searchStateRef = useRef<'idle_no_face' | 'searching_db' | 'customer_found' | 'unregistered'>('idle_no_face');
  useEffect(() => {
    searchStateRef.current = searchState;
  }, [searchState]);
  const [searchProgress, setSearchProgress] = useState<number>(0);
  const [matchedCustomer, setMatchedCustomer] = useState<SimulatedCustomer | null>(null);
  const [isCustomerConfirmed, setIsCustomerConfirmed] = useState<boolean>(false);
  const [liveFaceDetected, setLiveFaceDetected] = useState<boolean>(false);

  // POS Kaunta Standby & Direct Operations State
  const [posSearchQuery, setPosSearchQuery] = useState<string>('');
  const [posStandbyTab, setPosStandbyTab] = useState<'queue' | 'direct_phone' | 'scan'>('queue');
  const [directPhone, setDirectPhone] = useState<string>('0754 123 456');
  const [directPhoneAmount, setDirectPhoneAmount] = useState<number>(50000);
  const [directCustomerName, setDirectCustomerName] = useState<string>('Mteja wa PapoPay');

  // DUAL SECURITY: Customer Secret PIN & Cash-In Confirmation State
  const [isPinModalOpen, setIsPinModalOpen] = useState<boolean>(false);
  const [enteredPin, setEnteredPin] = useState<string>('');
  const [pinModalMode, setPinModalMode] = useState<'deposit' | 'withdraw'>('withdraw');
  const [pinPendingAmount, setPinPendingAmount] = useState<number | null>(null);
  const [cashInIdentityConfirmed, setCashInIdentityConfirmed] = useState<boolean>(false);
  const [pendingCashInFromStandby, setPendingCashInFromStandby] = useState<boolean>(false);
  const [isCashInConfirmModalOpen, setIsCashInConfirmModalOpen] = useState<boolean>(false);

  // FULL NEW CUSTOMER FACE & PIN ENROLLMENT MODAL
  const [isNewCustomerModalOpen, setIsNewCustomerModalOpen] = useState<boolean>(false);
  const [regFullName, setRegFullName] = useState<string>('');
  const [regPhone, setRegPhone] = useState<string>('');
  const [regNida, setRegNida] = useState<string>('');
  const [regPin, setRegPin] = useState<string>('1234');
  const [regInitialBalance, setRegInitialBalance] = useState<number>(0);
  const [regPhotoPreview, setRegPhotoPreview] = useState<string | null>(null);
  const [regDescriptor, setRegDescriptor] = useState<number[] | null>(null);
  const [isRegisteringCustomer, setIsRegisteringCustomer] = useState<boolean>(false);

  // WAKALA WA KAWAIDA (STREET KIOSK) STATE
  const [streetWakalaTab, setStreetWakalaTab] = useState<'service' | 'queue' | 'direct_phone' | 'enroll'>('service');
  const [streetSearchQuery, setStreetSearchQuery] = useState<string>('');

  // In-Place Rapid Customer Registration State
  const [quickEnrollName, setQuickEnrollName] = useState('');
  const [quickEnrollPhone, setQuickEnrollPhone] = useState('');
  const [quickEnrollNida, setQuickEnrollNida] = useState('');
  const [isQuickEnrolling, setIsQuickEnrolling] = useState(false);

  // Active Wakala Service when customer is unlocked
  const [activeService, setActiveService] = useState<WakalaServiceTab>('deposit');

  // Inputs for services
  const [depositAmount, setDepositAmount] = useState<number>(50000);
  const [withdrawAmount, setWithdrawAmount] = useState<number>(30000);
  const [airtimeNetwork, setAirtimeNetwork] = useState<'Vodacom' | 'Tigo' | 'Airtel' | 'Halotel'>('Vodacom');
  const [airtimeAmount, setAirtimeAmount] = useState<number>(5000);
  const [billType, setBillType] = useState<'luku' | 'daway' | 'azam'>('luku');
  const [billMeterNumber, setBillMeterNumber] = useState('04291882901');
  const [billAmount, setBillAmount] = useState<number>(20000);
  const [sendRecipientPhone, setSendRecipientPhone] = useState('0712 345 678');
  const [sendAmount, setSendAmount] = useState<number>(25000);

  // Biometric camera controls ('face' vs 'palm')
  const [biometricMode, setBiometricMode] = useState<'face' | 'palm'>('face');
  const [hudMode, setHudMode] = useState<BiometricHudMode>('mesh');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isEnrollOpen, setIsEnrollOpen] = useState(false);
  const [isPalmEnrollOpen, setIsPalmEnrollOpen] = useState(false);
  const [isProcessingAction, setIsProcessingAction] = useState(false);
  const [isSendingBalanceWa, setIsSendingBalanceWa] = useState(false);

  // Live Telemetry from BiometricFaceCanvas / BiometricPalmCanvas
  const [requireSmileOrBlink, setRequireSmileOrBlink] = useState(false);
  const [liveConfidence, setLiveConfidence] = useState(0);
  const [liveDistance, setLiveDistance] = useState(45);
  const [liveLux, setLiveLux] = useState(85);
  const [liveYaw, setLiveYaw] = useState(0);
  const [liveSharpness, setLiveSharpness] = useState(65);
  const [liveQualityHint, setLiveQualityHint] = useState('Weka uso katikati ya kamera');
  const [liveBlinks, setLiveBlinks] = useState(0);
  const [liveSmiling, setLiveSmiling] = useState(false);
  const [livePalmPinchCount, setLivePalmPinchCount] = useState(0);
  const [livePalmObserved, setLivePalmObserved] = useState(false);
  const biometricModeRef = useRef<'face' | 'palm'>(biometricMode);
  useEffect(() => {
    biometricModeRef.current = biometricMode;
    setLiveFaceDetected(false);
    setLiveQualityHint(biometricMode === 'palm' ? 'Weka ndani ya kiganja wazi ndani ya fremu' : 'Weka uso katikati ya kamera');
  }, [biometricMode]);

  const switchBiometricMode = (nextMode: 'face' | 'palm') => {
    searchRunIdRef.current++;
    isSearchingRef.current = false;
    facePresenceCountRef.current = 0;
    if (faceAbsentTimeoutRef.current) {
      clearTimeout(faceAbsentTimeoutRef.current);
      faceAbsentTimeoutRef.current = null;
    }
    if (unregisteredRetryTimerRef.current) {
      clearTimeout(unregisteredRetryTimerRef.current);
      unregisteredRetryTimerRef.current = null;
    }
    biometricModeRef.current = nextMode;
    setBiometricMode(nextMode);
    setSearchState('idle_no_face');
    setMatchedCustomer(null);
    setActiveSubject(null);
    setIsCustomerConfirmed(false);
    setCashInIdentityConfirmed(false);
    setIsCashInConfirmModalOpen(false);
    setCapturedScanPreview(null);
    setLiveFaceDetected(false);
    setLiveConfidence(0);
    triggerHapticTap();
  };

  // Float modal & Receipt modal
  const [isFloatModalOpen, setIsFloatModalOpen] = useState(false);
  const [floatTopUpAmount, setFloatTopUpAmount] = useState('1000000');
  const [lastReceipt, setLastReceipt] = useState<any | null>(null);
  const [capturedScanPreview, setCapturedScanPreview] = useState<string | null>(null);
  const searchRunIdRef = useRef<number>(0);

  // History ledger
  const [transactions, setTransactions] = useState<any[]>([
    {
      id: 'WAK-DEP-9921',
      customer: 'Baraka Juma Mrema',
      type: 'Cash-In (Kuweka)',
      amount: 50000,
      commission: 600,
      time: '10:42 AM',
      date: 'Leo',
      status: 'completed'
    },
    {
      id: 'WAK-WTH-8812',
      customer: 'Zawadi Bakari Said',
      type: 'Cash-Out (Kutoa)',
      amount: 30000,
      commission: 360,
      time: '09:15 AM',
      date: 'Leo',
      status: 'completed'
    }
  ]);

  // Mobile Phone View Tabs ('camera' | 'pos' | 'customers' | 'ledger')
  const [mobileTab, setMobileTab] = useState<'camera' | 'pos' | 'customers' | 'ledger'>('camera');
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [isMetricsCollapsed, setIsMetricsCollapsed] = useState<boolean>(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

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

  const startCamera = async (facingModeParam?: 'user' | 'environment') => {
    try {
      setCameraError(null);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(t => t.stop());
      }
      const mode = facingModeParam || cameraFacing;
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: mode, width: { ideal: 640 }, height: { ideal: 640 } },
          audio: false
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: mode },
            audio: false
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false
          });
        }
      }
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err: any) {
      console.warn("Camera fallback active in Wakala", err);
      setCameraError("Kamera haipatikani au imezuiwa kwenye kivinjari. Unaweza kuchagua mteja hapa chini kuthibitisha.");
    }
  };

  const toggleCameraFacing = async () => {
    const nextMode = cameraFacing === 'user' ? 'environment' : 'user';
    setCameraFacing(nextMode);
    await startCamera(nextMode);
    triggerHapticTap();
    toast.info(`Kamera imebadilishwa: ${nextMode === 'environment' ? 'Kamera ya Nyuma (Kaunta)' : 'Kamera ya Mbele (Selfie)'}`, { icon: '📷' });
  };

  const stopCamera = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(t => t.stop());
      mediaStreamRef.current = null;
    }
  };

  const isSearchingRef = useRef<boolean>(false);
  const faceDetectedDebounceRef = useRef<number>(0);
  const faceAbsentTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Capture current video frame as high quality image
  const captureCurrentFrame = (): string => {
    if (videoRef.current) {
      try {
        const vid = videoRef.current;
        const canvas = document.createElement('canvas');
        canvas.width = 360;
        canvas.height = 360;
        const cCtx = canvas.getContext('2d');
        if (cCtx) {
          cCtx.translate(canvas.width, 0);
          cCtx.scale(-1, 1);
          cCtx.drawImage(vid, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', 0.85);
        }
      } catch {}
    }
    return 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80';
  };

  const lastCloudDescriptorSigRef = useRef<string>('');
  const unregisteredRetryTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    startCamera();
    ensureFaceModelsLoaded().catch(() => {});
    ensurePalmModelsLoaded().catch(() => {});
    speak(`Karibu kwenye Kituo cha Wakala cha PapoPay. Mfumo uko tayari kusubiri mteja.`);
    setSearchState('idle_no_face');
    setMatchedCustomer(null);
    setIsCustomerConfirmed(false);

    const unsubFaces = subscribeEnrolledFaceCustomers((realList) => {
      const merged = mergeCustomersWithDemo(realList);
      setCustomers(merged);
      const sig = realList
        .filter((c) => c.isRegistered && Array.isArray(c.faceDescriptor) && c.faceDescriptor.length === 128)
        .map((c) => c.normalizedPhone || c.id)
        .sort()
        .join(',');
      if (sig && sig !== lastCloudDescriptorSigRef.current) {
        lastCloudDescriptorSigRef.current = sig;
        if (searchStateRef.current === 'unregistered' && !isSearchingRef.current) {
          setSearchState('idle_no_face');
          setMatchedCustomer(null);
        }
      }
    });

    return () => {
      stopCamera();
      unsubFaces();
      if (unregisteredRetryTimerRef.current) {
        clearTimeout(unregisteredRetryTimerRef.current);
      }
    };
  }, []);

  // Sync balances to storage
  useEffect(() => {
    try {
      const updated = {
        ...wakalaProfile,
        wakalaFloatBalance: floatBalance,
        commissionEarned
      };
      localStorage.setItem('papopay_current_wakala', JSON.stringify(updated));
    } catch {}
  }, [floatBalance, commissionEarned]);

  // LIVE FACE TRACKER CALLBACK from BiometricFaceCanvas:
  // ONLY triggers recognition when an actual human face is verified in front of the camera!
  const facePresenceCountRef = useRef<number>(0);

  const handleFaceTracked = (data: FaceTrackResult) => {
    if (biometricModeRef.current !== 'face') return;
    setLiveConfidence(data.confidence);
    setLiveLux(data.brightness);
    setLiveDistance(data.distanceCm);
    setLiveYaw(data.headYaw);
    setLiveSharpness(data.sharpness);
    setLiveQualityHint(data.qualityHint);
    setLiveBlinks(data.blinkCount);
    setLiveSmiling(data.isSmiling);

    if (detectionMode !== 'live_camera') return;

    setLiveFaceDetected(Boolean(data.detected));

    if (data.detected) {
      if (faceAbsentTimeoutRef.current) {
        clearTimeout(faceAbsentTimeoutRef.current);
        faceAbsentTimeoutRef.current = null;
      }

      const readyToVerify = data.qualityOk || data.confidence >= 72;
      if (readyToVerify && searchState === 'idle_no_face' && !isSearchingRef.current) {
        facePresenceCountRef.current++;
        if (facePresenceCountRef.current >= 3) {
          facePresenceCountRef.current = 0;
          executeLiveCameraSearch();
        }
      } else if (
        readyToVerify &&
        searchState === 'unregistered' &&
        !isSearchingRef.current &&
        !isEnrollOpen &&
        !isPalmEnrollOpen &&
        !isQuickEnrolling &&
        !isNewCustomerModalOpen &&
        !quickEnrollName.trim() &&
        !quickEnrollPhone.trim() &&
        !unregisteredRetryTimerRef.current
      ) {
        unregisteredRetryTimerRef.current = setTimeout(() => {
          unregisteredRetryTimerRef.current = null;
          if (searchStateRef.current === 'unregistered' && !isSearchingRef.current && !isNewCustomerModalOpen && !isEnrollOpen && !isPalmEnrollOpen) {
            setSearchState('idle_no_face');
          }
        }, 4500);
      } else if (!readyToVerify) {
        facePresenceCountRef.current = 0;
      }
    } else {
      facePresenceCountRef.current = 0;
      if (unregisteredRetryTimerRef.current) {
        clearTimeout(unregisteredRetryTimerRef.current);
        unregisteredRetryTimerRef.current = null;
      }

      if (
        (searchState === 'customer_found' || searchState === 'unregistered') &&
        !isCustomerConfirmed &&
        !isEnrollOpen &&
        !isPalmEnrollOpen &&
        !isQuickEnrolling &&
        !quickEnrollName.trim() &&
        !quickEnrollPhone.trim() &&
        !faceAbsentTimeoutRef.current
      ) {
        faceAbsentTimeoutRef.current = setTimeout(() => {
          if (!isCustomerConfirmed && !isEnrollOpen && !isPalmEnrollOpen && !isQuickEnrolling) {
            setSearchState('idle_no_face');
            setMatchedCustomer(null);
            setActiveSubject(null);
          }
          faceAbsentTimeoutRef.current = null;
        }, searchState === 'unregistered' ? 5000 : 4000);
      }
    }
  };

  const handlePalmTracked = (data: PalmTrackResult) => {
    if (biometricModeRef.current !== 'palm') return;
    setLiveConfidence(data.confidence);
    setLiveLux(data.brightness);
    setLiveDistance(data.distanceCm);
    setLiveSharpness(data.sharpness);
    setLiveQualityHint(data.qualityHint);
    setLivePalmPinchCount(data.pinchCount);
    setLivePalmObserved(data.livenessObserved);

    if (detectionMode !== 'live_camera') return;
    setLiveFaceDetected(Boolean(data.detected));

    if (data.detected) {
      if (faceAbsentTimeoutRef.current) {
        clearTimeout(faceAbsentTimeoutRef.current);
        faceAbsentTimeoutRef.current = null;
      }
      // Strictly require inner palm surface facing the camera + open fingers + good quality
      const readyToVerify = data.isPalmFacing && data.isPalmOpen && data.qualityOk;
      if (readyToVerify && searchState === 'idle_no_face' && !isSearchingRef.current) {
        facePresenceCountRef.current++;
        if (facePresenceCountRef.current >= 3) {
          facePresenceCountRef.current = 0;
          executeLiveCameraSearch();
        }
      } else if (
        readyToVerify &&
        searchState === 'unregistered' &&
        !isSearchingRef.current &&
        !isEnrollOpen &&
        !isPalmEnrollOpen &&
        !isQuickEnrolling &&
        !unregisteredRetryTimerRef.current
      ) {
        unregisteredRetryTimerRef.current = setTimeout(() => {
          unregisteredRetryTimerRef.current = null;
          if (searchStateRef.current === 'unregistered' && !isSearchingRef.current && !isPalmEnrollOpen) {
            setSearchState('idle_no_face');
          }
        }, 4500);
      } else if (!readyToVerify) {
        facePresenceCountRef.current = 0;
      }
    } else {
      facePresenceCountRef.current = 0;
      if (unregisteredRetryTimerRef.current) {
        clearTimeout(unregisteredRetryTimerRef.current);
        unregisteredRetryTimerRef.current = null;
      }
      if (
        (searchState === 'customer_found' || searchState === 'unregistered') &&
        !isCustomerConfirmed &&
        !isEnrollOpen &&
        !isPalmEnrollOpen &&
        !faceAbsentTimeoutRef.current
      ) {
        faceAbsentTimeoutRef.current = setTimeout(() => {
          if (!isCustomerConfirmed && !isEnrollOpen && !isPalmEnrollOpen) {
            setSearchState('idle_no_face');
            setMatchedCustomer(null);
            setActiveSubject(null);
          }
          faceAbsentTimeoutRef.current = null;
        }, 4500);
      }
    }
  };

  // SELECT SPECIFIC CUSTOMER AT COUNTER (Mteja Husika)
  const handleSelectCustomerSubject = (customer: SimulatedCustomer, preferredService: WakalaServiceTab = 'deposit') => {
    setActiveSubject(customer);
    setMatchedCustomer(customer);
    setIsCustomerConfirmed(true);
    setCashInIdentityConfirmed(false);
    setSearchState('customer_found');
    setActiveService(preferredService);
    triggerHapticTap();
    playPaymentChime();
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileTab('pos');
    }

    speak(`Mteja ${customer.name.split(' ')[0]} amethibitishwa. Unaweza ${preferredService === 'deposit' ? 'kuweka pesa' : preferredService === 'withdraw' ? 'kumtolea pesa' : 'kumpatia huduma'} sasa.`);
    toast.success(`Mteja Yupo Tayari: ${customer.name}`, {
      description: `Simu: ${customer.phone}`,
      icon: '✅'
    });
  };

  // EXECUTE LIVE CAMERA SEARCH (Real 128-D 1:N biometric recognition of the exact customer in front of camera)
  const executeLiveCameraSearch = async () => {
    if (isSearchingRef.current) return;

    const videoEl = videoRef.current;
    if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
      setSearchState('idle_no_face');
      toast.error("Kamera bado haijaanza kutoa picha. Hakikisha ruhusa ya kamera imewashwa au tumia orodha ya wateja.", { icon: '📷' });
      return;
    }

    // CAPTURE FROZEN FRAME IMMEDIATELY AT T=0 BEFORE ANY NETWORK WAIT OR OVERLAY!
    // This guarantees that even if the customer steps out of camera while it says "Inatafuta...", we already captured their face!
    const isMirrored = cameraFacing === 'user';
    const frozenCanvas = captureFrozenVideoCanvas(videoEl, isMirrored, 640);
    if (!frozenCanvas) {
      setSearchState('idle_no_face');
      toast.error("Picha ya kamera haikupatikana. Tafadhali jaribu tena.", { icon: '📷' });
      return;
    }

    let frozenPreviewUrl = '';
    try {
      frozenPreviewUrl = frozenCanvas.toDataURL('image/jpeg', 0.85);
    } catch {}

    const runId = ++searchRunIdRef.current;
    const activeBiometricMode = biometricModeRef.current;
    const blinkSnap = liveBlinks;
    const smileSnap = liveSmiling;

    isSearchingRef.current = true;
    setCapturedScanPreview(frozenPreviewUrl || null);
    setSearchState('searching_db');
    setMatchedCustomer(null);
    setIsCustomerConfirmed(false);
    setSearchProgress(25);

    speak(
      activeBiometricMode === 'palm'
        ? "Picha ya kiganja imechukuliwa. Inatafuta kwenye Palm Pay..."
        : "Picha imechukuliwa. Inatafuta kwenye mfumo wa PapoPay..."
    );

    try {
      // Load freshest registered customers (with fast 2.2s timeout + instant local cache fallback)
      const freshReal = await loadRegisteredFaceCustomers().catch(() => getCachedRegisteredCustomers());
      if (searchRunIdRef.current !== runId || biometricModeRef.current !== activeBiometricMode) {
        isSearchingRef.current = false;
        return;
      }

      const mergedList = mergeCustomersWithDemo(freshReal);
      setCustomers(mergedList);
      setSearchProgress(62);

      // Prepare biometric candidates strictly isolated by activeBiometricMode
      const candidates: RegisteredFaceCustomer[] = mergedList
        .filter((c) => {
          if (c.source === 'demo') return false;
          if (activeBiometricMode === 'palm') {
            return (
              c.hasPalmEnrolled === true &&
              Array.isArray(c.palmDescriptor) &&
              c.palmDescriptor.length === PALM_DESCRIPTOR_LENGTH
            );
          }
          return c.isRegistered;
        })
        .map((c) => ({
          id: c.id,
          uid: c.uid,
          name: c.name,
          phone: c.phone,
          normalizedPhone: c.normalizedPhone || normalizeTzPhone(c.phone),
          faceEmbeddingId: c.faceEmbeddingId,
          faceDescriptor: c.faceDescriptor,
          faceTemplates: c.faceTemplates,
          hasFaceEnrolled: c.hasFaceEnrolled ?? c.isRegistered,
          hasPalmEnrolled: c.hasPalmEnrolled,
          palmEmbeddingId: c.palmEmbeddingId,
          palmDescriptor: c.palmDescriptor,
          palmTemplates: c.palmTemplates,
          palmPhotoUrl: c.palmPhotoUrl,
          palmHandedness: c.palmHandedness,
          biometricProfile: c.biometricProfile,
          photoUrl: c.avatar,
          isRegistered: c.isRegistered,
          hasPinSet: c.hasPinSet,
          nidaNumber: c.nidaNumber,
          dailyLimit: c.dailyLimit,
          source: c.source
        }));

      if (activeBiometricMode === 'palm') {
        const palmRes = await identifyCustomerByPalm(frozenCanvas, candidates, {
          mirrored: false,
          sourceAlreadyMirrored: isMirrored,
          maxDistance: 0.70,
          enforceQuality: true,
          requireLiveness: requireSmileOrBlink,
          livenessSignals: {
            pinchCount: livePalmPinchCount,
            livenessObserved: livePalmObserved
          }
        });

        if (searchRunIdRef.current !== runId || biometricModeRef.current !== 'palm') {
          isSearchingRef.current = false;
          return;
        }
        setSearchProgress(100);
        isSearchingRef.current = false;

        if (palmRes.status === 'auth_error') {
          setSearchState('idle_no_face');
          setMatchedCustomer(null);
          setActiveSubject(null);
          toast.warning(palmRes.message || 'Thibitisha akaunti au jaribu tena.');
          return;
        }

        if (palmRes.status === 'no_hand' || palmRes.status === 'low_quality') {
          setSearchState('idle_no_face');
          setMatchedCustomer(null);
          setActiveSubject(null);
          toast.warning(palmRes.message || 'Onyesha upande wa ndani wa kiganja wazi mbele ya kamera.', { icon: '✋' });
          return;
        }

        if (palmRes.status === 'spoof_suspected') {
          setSearchState('idle_no_face');
          setMatchedCustomer(null);
          setActiveSubject(null);
          speak('Fumbua kiganja kisha kunja vidole kidogo kuthibitisha uhai.');
          toast.warning(palmRes.message || 'Fumbua kiganja kisha kunja vidole kidogo.', { icon: '✋' });
          return;
        }

        if (palmRes.status === 'matched' && palmRes.customer) {
          const matched = palmRes.customer;
          const conf = palmRes.match?.confidencePct || 95.8;
          const verified: SimulatedCustomer = {
            id: matched.id,
            uid: matched.uid,
            name: matched.name,
            phone: matched.phone,
            normalizedPhone: matched.normalizedPhone,
            faceEmbeddingId: matched.palmEmbeddingId || matched.faceEmbeddingId,
            faceDescriptor: matched.faceDescriptor,
            faceTemplates: matched.faceTemplates,
            hasFaceEnrolled: matched.hasFaceEnrolled,
            hasPalmEnrolled: true,
            palmEmbeddingId: matched.palmEmbeddingId,
            palmDescriptor: matched.palmDescriptor,
            palmTemplates: matched.palmTemplates,
            palmPhotoUrl: matched.palmPhotoUrl,
            palmHandedness: matched.palmHandedness,
            biometricProfile: matched.biometricProfile,
            // Display Palm photo in Palm mode rather than showing face avatar
            avatar: matched.palmPhotoUrl || palmRes.probePhotoUrl || matched.photoUrl || '',
            isRegistered: true,
            hasPinSet: matched.hasPinSet,
            nidaNumber: matched.nidaNumber,
            dailyLimit: matched.dailyLimit,
            matchConfidence: conf,
            source: matched.source
          };
          setLiveConfidence(conf);
          setMatchedCustomer(verified);
          setActiveSubject(verified);
          setSearchState('customer_found');
          setIsCustomerConfirmed(true);
          setCashInIdentityConfirmed(false);
          if (pendingCashInFromStandby) {
            setActiveService('deposit');
            setPendingCashInFromStandby(false);
            setIsCashInConfirmModalOpen(true);
          }
          if (typeof window !== 'undefined' && window.innerWidth < 1024) {
            setMobileTab('pos');
          }
          playPaymentChime();
          triggerHapticTap();
          speak(`Kiganja cha ${verified.name.split(' ')[0]} kimetambuliwa. Mteja athibitishe kisha aweke PIN.`);
          toast.success(`Palm Pay Imetambuliwa (${conf}%): ${verified.name}`, {
            description: `Simu: ${verified.phone}`,
            icon: '✋'
          });
          return;
        }

        const unregPalmSubject: SimulatedCustomer = {
          id: 'cust_unreg_' + Date.now(),
          name: 'Kiganja Hakijasajiliwa',
          phone: '',
          faceEmbeddingId: 'UNREGISTERED_PALM',
          avatar: palmRes.probePhotoUrl || captureCurrentFrame(),
          isRegistered: false,
          hasPalmEnrolled: false
        };
        setActiveSubject(unregPalmSubject);
        setMatchedCustomer(null);
        setIsCustomerConfirmed(false);
        setSearchState('unregistered');
        setQuickEnrollName('');
        setQuickEnrollPhone('');
        setQuickEnrollNida('');
        triggerHapticTap();
        speak('Kiganja hiki hakijasajiliwa kwenye PapoPay Palm Pay. Msajili mteja sasa.');
        toast.error(palmRes.message || 'Kiganja Hakijasajiliwa Kwenye Palm Pay!', { icon: '✋' });
        return;
      }

      const result = await identifyCustomerFromCamera(frozenCanvas, candidates, {
        mirrored: false, // frozenCanvas was already mirrored when captured (with mirror-invariance fallback inside)
        maxDistance: 0.57,
        enforceQuality: false,
        requireLiveness: requireSmileOrBlink,
        livenessSignals: {
          blinkCount: blinkSnap,
          isSmiling: smileSnap
        }
      });

      if (searchRunIdRef.current !== runId) return;
      setSearchProgress(100);
      isSearchingRef.current = false;

      if (result.status === 'auth_error') {
        setSearchState('idle_no_face');
        setMatchedCustomer(null);
        setActiveSubject(null);
        toast.warning(result.message || 'Thibitisha akaunti au jaribu tena.');
        return;
      }

      if (result.status === 'no_face' || result.status === 'low_quality') {
        setSearchState('idle_no_face');
        setMatchedCustomer(null);
        setActiveSubject(null);
        toast.warning(result.message || "Hakikisha uso unaonekana wazi kwenye mwanga mzuri mbele ya kamera.", { icon: '📷' });
        return;
      }

      if (result.status === 'spoof_suspected') {
        setSearchState('idle_no_face');
        setMatchedCustomer(null);
        setActiveSubject(null);
        speak("Tafadhali tabasamu kidogo au pepesa macho kuthibitisha uhai.");
        toast.warning(result.message || "Tafadhali tabasamu kidogo au pepesa macho kuthibitisha uhai.", { icon: '👁️' });
        return;
      }

      if (result.status === 'matched' && result.customer) {
        const matched = result.customer;
        const conf = result.match?.confidencePct || 96.5;

        if (!matched.isRegistered || matched.hasAccountButNoFace) {
          const pendingCust: SimulatedCustomer = {
            id: matched.id,
            uid: matched.uid,
            name: matched.name,
            phone: matched.phone,
            normalizedPhone: matched.normalizedPhone,
            faceEmbeddingId: 'NOT_ENROLLED',
            avatar: matched.photoUrl,
            isRegistered: false,
            hasAccountButNoFace: true,
            hasPinSet: matched.hasPinSet,
            nidaNumber: matched.nidaNumber,
            source: matched.source
          };
          setActiveSubject(pendingCust);
          setMatchedCustomer(null);
          setIsCustomerConfirmed(false);
          setSearchState('unregistered');
          setQuickEnrollName(pendingCust.name);
          setQuickEnrollPhone(pendingCust.phone);
          setQuickEnrollNida(pendingCust.nidaNumber || '');
          triggerHapticTap();
          speak(`Mteja ${pendingCust.name.split(' ')[0]} ana akaunti lakini hajasajili uso bado! Weka uso wake sasa.`);
          toast.warning(`Akaunti Ipo, Bado Hajaweka Uso: ${pendingCust.name}`, { icon: '⚠️' });
          return;
        }

        const verified: SimulatedCustomer = {
          id: matched.id,
          uid: matched.uid,
          name: matched.name,
          phone: matched.phone,
          normalizedPhone: matched.normalizedPhone,
          faceEmbeddingId: matched.faceEmbeddingId,
          faceDescriptor: matched.faceDescriptor,
          faceTemplates: matched.faceTemplates,
          hasFaceEnrolled: matched.hasFaceEnrolled,
          hasPalmEnrolled: matched.hasPalmEnrolled,
          palmEmbeddingId: matched.palmEmbeddingId,
          palmDescriptor: matched.palmDescriptor,
          palmTemplates: matched.palmTemplates,
          palmPhotoUrl: matched.palmPhotoUrl,
          palmHandedness: matched.palmHandedness,
          avatar: matched.photoUrl || result.probePhotoUrl || '',
          isRegistered: true,
          hasPinSet: matched.hasPinSet,
          nidaNumber: matched.nidaNumber,
          dailyLimit: matched.dailyLimit,
          matchConfidence: conf,
          source: matched.source
        };

        setLiveConfidence(conf);
        setMatchedCustomer(verified);
        setActiveSubject(verified);
        setSearchState('customer_found');
        setIsCustomerConfirmed(true);
        setCashInIdentityConfirmed(false);
        if (pendingCashInFromStandby) {
          setActiveService('deposit');
          setPendingCashInFromStandby(false);
          setIsCashInConfirmModalOpen(true);
        }
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
          setMobileTab('pos');
        }
        playPaymentChime();
        triggerHapticTap();
        speak(`Uso wa ${verified.name.split(' ')[0]} umetambuliwa. Mteja athibitishe kama ndiye yeye kisha aweke PIN.`);
        toast.success(`Uso Umetambuliwa (${conf}%): ${verified.name}`, {
          description: `Simu: ${verified.phone}`,
          icon: '✅'
        });
        return;
      }

      // UNREGISTERED OR DIFFERENT PERSON: Strictly reject — never falsely match another customer!
      const unregSubject: SimulatedCustomer = {
        id: 'cust_unreg_' + Date.now(),
        name: 'Mteja Mpya (Hajasajiliwa)',
        phone: '',
        faceEmbeddingId: 'UNREGISTERED_NULL',
        avatar: result.probePhotoUrl || captureCurrentFrame(),
        isRegistered: false
      };
      setActiveSubject(unregSubject);
      setMatchedCustomer(null);
      setIsCustomerConfirmed(false);
      setSearchState('unregistered');
      setQuickEnrollName('');
      setQuickEnrollPhone('');
      setQuickEnrollNida('');
      setRegPhotoPreview(result.probePhotoUrl || null);
      setRegDescriptor(result.probeDescriptor || null);
      triggerHapticTap();
      speak("Samahani, sura hii haijatambuliwa kwenye mfumo wa PapoPay. Tafadhali sajili uso wa mteja kwanza.");
      toast.error(result.message || "Sura Haijatambuliwa Kwenye Mfumo!", {
        description: "Mteja huyu hajasajiliwa au hafanani na akaunti iliyosajiliwa. Msajili sasa hivi.",
        icon: '⚠️'
      });
    } catch (err) {
      console.error('[WakalaDashboard] Live recognition error:', err);
      isSearchingRef.current = false;
      setSearchState('idle_no_face');
      toast.error("Hitilafu ya kamera wakati wa kuchanganua bayometriki. Tafadhali jaribu tena.");
    }
  };

  // IN-PLACE QUICK REGISTRATION HANDLER (Real 128-D extraction + Firestore persistence)
  const handleQuickEnrollSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!quickEnrollName.trim()) {
      toast.error("Tafadhali weka jina kamili la mteja!");
      return;
    }
    const normPhone = normalizeTzPhone(quickEnrollPhone);
    if (!normPhone || normPhone.length < 9) {
      toast.error("Tafadhali weka namba sahihi ya simu ya mteja!");
      return;
    }

    setIsQuickEnrolling(true);
    speak("Inanasa alama za uso na kusajili kwenye kanzidata ya PapoPay...");

    try {
      let descriptor: number[] | null = null;
      let photo = '';

      if (videoRef.current && videoRef.current.readyState >= 2) {
        const res = await captureMultiFrameFaceEnrollment(videoRef.current, 2, cameraFacing === 'user');
        if (res.ok) {
          descriptor = res.descriptor;
          photo = res.photoUrl;
        }
      }

      if (!descriptor && regDescriptor && regDescriptor.length === 128) {
        descriptor = regDescriptor;
        photo = regPhotoPreview || activeSubject?.avatar || '';
      }

      if (!descriptor && activeSubject?.avatar && activeSubject.avatar.startsWith('data:')) {
        const res = await extractFaceBiometrics(activeSubject.avatar);
        if (res.ok) {
          descriptor = res.descriptor;
          photo = res.photoUrl;
        }
      }

      if (!descriptor) {
        setIsQuickEnrolling(false);
        toast.error("Hakikisha uso wa mteja unaonekana wazi mbele ya kamera ili kusajili!");
        return;
      }

      const embId = `EMB-TZ-${Date.now()}`;
      const existingUid = activeSubject?.hasAccountButNoFace ? activeSubject.uid || activeSubject.id : undefined;

      const saved = await saveEnrolledFaceCustomer({
        uid: existingUid,
        name: quickEnrollName.trim(),
        phone: quickEnrollPhone.trim(),
        embeddingId: embId,
        photoUrl: photo,
        faceDescriptor: descriptor,
        faceTemplates: [{ label: 'frontal', descriptor }],
        dailyLimit: 1000000,
        nidaNumber: quickEnrollNida.trim() || undefined,
        setAsCurrentDeviceProfile: false
      });

      const newCustomer: SimulatedCustomer = {
        id: saved.id,
        uid: saved.uid,
        name: saved.name,
        phone: saved.phone,
        normalizedPhone: saved.normalizedPhone,
        faceEmbeddingId: saved.faceEmbeddingId,
        faceDescriptor: saved.faceDescriptor,
        faceTemplates: saved.faceTemplates,
        avatar: saved.photoUrl,
        isRegistered: true,
        hasPinSet: saved.hasPinSet,
        nidaNumber: saved.nidaNumber,
        matchConfidence: 99.0,
        source: 'firestore'
      };

      setCustomers(prev => [newCustomer, ...prev.filter(c => c.normalizedPhone !== newCustomer.normalizedPhone)]);
      setActiveSubject(newCustomer);
      setMatchedCustomer(newCustomer);
      setIsQuickEnrolling(false);
      setSearchState('customer_found');
      setIsCustomerConfirmed(true);

      playPaymentChime();
      triggerHapticTap();
      speak(`Hongera! Uso wa ${newCustomer.name.split(' ')[0]} umesajiliwa kikamilifu na uko tayari kwa kuweka au kutoa pesa.`);
      toast.success(`Uso Umesajiliwa Kikamilifu: ${newCustomer.name}`, { icon: '🎉' });
    } catch (err) {
      console.error('Quick enroll error:', err);
      setIsQuickEnrolling(false);
      toast.error("Imeshindwa kusajili uso. Tafadhali jaribu tena.");
    }
  };

  // MANUAL / DEMO SUBJECT SEARCH (Used in Test Profiles mode)
  const triggerFaceSearch = (subject?: SimulatedCustomer | null) => {
    const target = subject || customers.find(c => c.isRegistered) || customers[0];
    if (!target) return;
    setActiveSubject(target);
    setSearchState('searching_db');
    setMatchedCustomer(null);
    setIsCustomerConfirmed(false);
    setSearchProgress(15);

    speak("Uso umepatikana. Inatafuta mteja kwenye mfumo wa PapoPay...");

    const pInterval = setInterval(() => {
      setSearchProgress(prev => {
        if (prev >= 90) {
          clearInterval(pInterval);
          return 90;
        }
        return prev + 25;
      });
    }, 240);

    setTimeout(() => {
      clearInterval(pInterval);
      setSearchProgress(100);

      if (target.isRegistered) {
        setMatchedCustomer(target);
        setSearchState('customer_found');
        setIsCustomerConfirmed(true);
        setCashInIdentityConfirmed(false);
        if (pendingCashInFromStandby) {
          setActiveService('deposit');
          setPendingCashInFromStandby(false);
          setIsCashInConfirmModalOpen(true);
        }
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
          setMobileTab('pos');
        }
        playPaymentChime();
        triggerHapticTap();
        speak(`Mteja ${target.name.split(' ')[0]} ametambuliwa kikamilifu. Unaweza kuweka au kutoa pesa sasa.`);
        toast.success(`Mteja Ametambuliwa: ${target.name}`, { 
          description: `Simu: ${target.phone}`,
          icon: '✅' 
        });
      } else if (target.hasAccountButNoFace) {
        setSearchState('unregistered');
        setMatchedCustomer(null);
        setQuickEnrollName(target.name);
        setQuickEnrollPhone(target.phone);
        triggerHapticTap();
        speak(`Mteja ${target.name.split(' ')[0]} ana akaunti lakini hajasajili uso bado! Weka uso wake sasa.`);
        toast.warning(`Akaunti Ipo, Bado Uso: ${target.name}`, { 
          description: "Mteja hakusajili uso wakati anajisajili. Weka uso wake sasa.",
          icon: '⚠️' 
        });
      } else {
        setSearchState('unregistered');
        setMatchedCustomer(null);
        setQuickEnrollName('');
        setQuickEnrollPhone('');
        triggerHapticTap();
        speak("Samahani, uso huu haujasajiliwa kwenye mfumo wa PapoPay. Tafadhali jaza fomu ya usajili sasa.");
        toast.error("Uso Haujasajiliwa! Jaza fomu ya usajili hapa chini.", { icon: '⚠️' });
      }
    }, 1200);
  };

  // Tuma Taarifa ya Salio kwa WhatsApp ya Mteja Pekee (Bila kuonyesha salio kwa Wakala)
  const handleSendBalanceWhatsApp = async (customer: SimulatedCustomer | null) => {
    if (!customer || !customer.phone) {
      toast.error('Mteja hana namba ya simu iliyosajiliwa.');
      return;
    }
    if (customer.source === 'demo') {
      toast.info(`Hii ni akaunti ya mfano (${customer.name}). Salio halisi linatumwa kwa wateja halisi kupitia WhatsApp.`);
      return;
    }
    setIsSendingBalanceWa(true);
    try {
      const res = await sendCustomerBalanceToWhatsApp({
        customerId: customer.uid || customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        normalizedPhone: customer.normalizedPhone,
        wakalaName: wakalaProfile.businessName
      });
      toast.success(res.message || 'Taarifa ya salio imetumwa kwa siri kwenye WhatsApp ya mteja!', { icon: '📲' });
      speak(`Taarifa ya salio imetumwa kwa siri kwenye WhatsApp ya ${customer.name.split(' ')[0]}.`);
    } catch (err: any) {
      toast.error(err?.message || 'Imeshindikana kutuma taarifa ya salio kwenye WhatsApp.');
    } finally {
      setIsSendingBalanceWa(false);
    }
  };

  // 1. KUWEKA PESA (CASH-IN DEPOSIT: AMOUNT -> FACE -> IDENTITY CONFIRM -> PIN)
  const handleStartStandbyCashInScan = () => {
    if (depositAmount <= 0) {
      toast.error('Weka kiasi sahihi cha kuweka pesa kwanza!');
      return;
    }
    if (floatBalance < depositAmount) {
      toast.error(`Salio la Float ya Wakala halitoshi! (Float: TZS ${floatBalance.toLocaleString()})`);
      speak('Salio lako la float halitoshi kufanya muamala huu. Tafadhali ongeza float.');
      return;
    }
    setPendingCashInFromStandby(true);
    setCashInIdentityConfirmed(false);
    setActiveService('deposit');
    triggerHapticTap();
    if (typeof window !== 'undefined' && window.innerWidth < 1024 && portalMode !== 'wakala_kawaida') {
      setMobileTab('camera');
    }
    speak(
      biometricModeRef.current === 'palm'
        ? `Kiasi cha shilingi ${depositAmount.toLocaleString()} kimewekwa. Mteja aweke ndani ya kiganja chake mbele ya kamera sasa.`
        : `Kiasi cha shilingi ${depositAmount.toLocaleString()} kimewekwa. Mteja aweke sura yake mbele ya kamera sasa.`
    );
    executeLiveCameraSearch();
  };

  const handleConfirmCashInIdentity = () => {
    if (!matchedCustomer) return;
    setCashInIdentityConfirmed(true);
    setIsCashInConfirmModalOpen(false);
    setEnteredPin('');
    setPinModalMode('deposit');
    setPinPendingAmount(depositAmount);
    setIsPinModalOpen(true);
    triggerHapticTap();
    speak(`Mteja ${matchedCustomer.name.split(' ')[0]} amethibitisha ni yeye. Sasa aweke PIN yake ya siri kuidhinisha kuweka shilingi ${depositAmount.toLocaleString()}.`);
  };

  const handleRejectCashInIdentity = () => {
    setCashInIdentityConfirmed(false);
    setIsCashInConfirmModalOpen(false);
    setMatchedCustomer(null);
    setActiveSubject(null);
    setIsCustomerConfirmed(false);
    setSearchState('idle_no_face');
    setPendingCashInFromStandby(true);
    triggerHapticTap();
    const isPalm = biometricModeRef.current === 'palm';
    speak(
      isPalm
        ? 'Sawa, tunaanza upya. Mteja sahihi aweke ndani ya kiganja chake mbele ya kamera.'
        : 'Sawa, tunaanza upya. Mteja sahihi aweke sura yake mbele ya kamera.'
    );
    toast.info(isPalm ? 'Skani upya kiganja cha mteja sahihi.' : 'Skani upya sura ya mteja sahihi.', {
      icon: isPalm ? '✋' : '📷'
    });
  };

  const handleExecuteDeposit = () => {
    if (!matchedCustomer || isProcessingAction) return;
    if (depositAmount <= 0) {
      toast.error('Weka kiasi sahihi cha kuweka pesa!');
      return;
    }
    if (floatBalance < depositAmount) {
      toast.error(`Salio la Float ya Wakala halitoshi! (Float: TZS ${floatBalance.toLocaleString()})`);
      speak('Salio lako la float halitoshi kufanya muamala huu. Tafadhali ongeza float.');
      return;
    }

    if (!cashInIdentityConfirmed) {
      setIsCashInConfirmModalOpen(true);
      triggerHapticTap();
      speak(`Mteja athibitishe kama yeye ndiye ${matchedCustomer.name.split(' ')[0]} kisha aweke PIN.`);
      return;
    }

    setEnteredPin('');
    setPinModalMode('deposit');
    setPinPendingAmount(depositAmount);
    setIsPinModalOpen(true);
    triggerHapticTap();
    speak(`Mteja aweke PIN yake ya siri kuidhinisha kuweka shilingi ${depositAmount.toLocaleString()}.`);
  };

  // 2. KUTOA PESA (CASH-OUT WITHDRAWAL - DUAL SECURITY: FACE + PIN, SERVER-AUTHORITATIVE)
  const handleExecuteWithdraw = (overrideAmount?: number) => {
    const amt = typeof overrideAmount === 'number' ? overrideAmount : withdrawAmount;
    if (!matchedCustomer || isProcessingAction) return;
    if (amt <= 0) {
      toast.error('Weka kiasi sahihi cha kutoa pesa!');
      return;
    }

    // Require Dual Security: Face Match + Customer Secret PIN (Verified securely on server)
    setEnteredPin('');
    setPinModalMode('withdraw');
    setPinPendingAmount(amt);
    setIsPinModalOpen(true);
    triggerHapticTap();
    speak(`Uso wa ${matchedCustomer.name.split(' ')[0]} umethibitishwa. Mteja aingize PIN ya siri kuidhinisha kutoa shilingi ${amt.toLocaleString()}.`);
  };

  const handleConfirmPinAction = async () => {
    if (!pinPendingAmount || !matchedCustomer) return;
    const cleanPin = enteredPin.trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      toast.error('Tafadhali muombe mteja aingize PIN ya tarakimu 4 hadi 6.');
      speak('Weka PIN ya siri ya tarakimu 4.');
      triggerHapticTap();
      return;
    }
    if (matchedCustomer.source === 'demo' && cleanPin !== '1234') {
      toast.error('PIN ya mfano si sahihi! Tumia PIN ya mfano 1234.');
      speak('PIN ya siri sio sahihi.');
      triggerHapticTap();
      return;
    }

    const amt = pinPendingAmount;
    const mode = pinModalMode;
    setIsPinModalOpen(false);
    setIsProcessingAction(true);

    if (mode === 'deposit') {
      speak(`Inathibitisha PIN na kuweka shilingi ${amt.toLocaleString()} kwenye akaunti ya ${matchedCustomer.name.split(' ')[0]}...`);
      try {
        const commission = Math.round(amt * 0.012);
        const newTxId = `WAK-DEP-${Math.floor(10000 + Math.random() * 89999)}`;

        await recordWakalaFaceTransaction({
          customer: {
            ...matchedCustomer,
            normalizedPhone: matchedCustomer.normalizedPhone || normalizeTzPhone(matchedCustomer.phone),
            photoUrl: matchedCustomer.avatar
          },
          txId: newTxId,
          type: 'deposit',
          typeLabel: 'Cash-In (Kuweka)',
          amount: amt,
          commission,
          customerPin: cleanPin,
          requirePin: true,
          wakalaId: wakalaProfile.wakalaId,
          wakalaName: wakalaProfile.businessName,
          securityMethod:
            biometricMode === 'palm'
              ? 'AI Palm Pay + Uthibitisho + PIN'
              : 'AI Face ID + Uthibitisho + PIN',
          faceConfidence: matchedCustomer.matchConfidence
        });

        playPaymentChime();
        triggerHapticTap();

        setCommissionEarned(prev => prev + commission);
        setFloatBalance(prev => prev - amt + commission);
        setCashInIdentityConfirmed(false);
        setEnteredPin('');

        const newTx = {
          id: newTxId,
          customer: matchedCustomer.name,
          type: 'Cash-In (Kuweka)',
          amount: amt,
          commission,
          time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
          date: 'Leo',
          status: 'completed',
          securityMethod:
            biometricMode === 'palm'
              ? 'AI Palm Pay + Uthibitisho + PIN'
              : 'AI Face ID + Uthibitisho + PIN'
        };

        setTransactions(prev => [newTx, ...prev]);
        setLastReceipt({
          ...newTx,
          customerPhone: matchedCustomer.phone,
          customerPhoto: matchedCustomer.avatar,
          wakalaId: wakalaProfile.wakalaId,
          businessName: wakalaProfile.businessName
        });

        speak(`Pesa shilingi ${amt.toLocaleString()} zimewekwa kikamilifu kwa ${matchedCustomer.name.split(' ')[0]}. Risiti ya siri imetumwa WhatsApp ya mteja.`);
        toast.success(`TZS ${amt.toLocaleString()} Zimewekwa Kikamilifu!`, {
          description: `Mteja: ${matchedCustomer.name} | Uthibitisho: ${biometricMode === 'palm' ? 'Kiganja' : 'Sura'} + PIN ✓ | Kamisheni: +TZS ${commission.toLocaleString()}`,
          icon: '💰'
        });

        pushNotificationService.showRichNotification({
          title: `💰 PapoPay: TZS ${amt.toLocaleString()} Zimewekwa!`,
          body: `Mteja: ${matchedCustomer.name} | Kamisheni: +TZS ${commission.toLocaleString()}`,
          image: matchedCustomer.avatar
        }).catch(() => {});
      } catch (err: any) {
        console.error('Deposit failed:', err);
        const errMsg = err?.message || 'Hitilafu imetokea wakati wa kuweka pesa. Hakiki PIN ya mteja.';
        toast.error(errMsg);
        speak(errMsg);
      } finally {
        setIsProcessingAction(false);
      }
      return;
    }

    speak(`Inathibitisha PIN na kukamilisha muamala wa shilingi ${amt.toLocaleString()}...`);

    try {
      const commission = Math.round(amt * 0.012);
      const newTxId = `WAK-WTH-${Math.floor(10000 + Math.random() * 89999)}`;

      await recordWakalaFaceTransaction({
        customer: {
          ...matchedCustomer,
          normalizedPhone: matchedCustomer.normalizedPhone || normalizeTzPhone(matchedCustomer.phone),
          photoUrl: matchedCustomer.avatar
        },
        txId: newTxId,
        type: 'withdraw',
        typeLabel: 'Cash-Out (Kutoa Taslimu)',
        amount: amt,
        commission,
        customerPin: cleanPin,
        requirePin: true,
        wakalaId: wakalaProfile.wakalaId,
        wakalaName: wakalaProfile.businessName,
        securityMethod:
          biometricMode === 'palm'
            ? 'AI Palm Pay + PIN ya Siri (Dual Security)'
            : 'AI Face ID + PIN ya Siri (Dual Security)',
        faceConfidence: matchedCustomer.matchConfidence
      });

      playPaymentChime();
      triggerHapticTap();

      setCommissionEarned(prev => prev + commission);
      setFloatBalance(prev => prev + amt + commission);

      const newTx = {
        id: newTxId,
        customer: matchedCustomer.name,
        type: 'Cash-Out (Kutoa Taslimu)',
        amount: amt,
        commission,
        time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
        date: 'Leo',
        status: 'completed',
        securityMethod: 'AI Face ID + PIN ya Siri (Dual Security)'
      };

      setTransactions(prev => [newTx, ...prev]);
      setLastReceipt({
        ...newTx,
        customerPhone: matchedCustomer.phone,
        customerPhoto: matchedCustomer.avatar,
        wakalaId: wakalaProfile.wakalaId,
        businessName: wakalaProfile.businessName
      });

      speak(`Kutoa pesa kwa shilingi ${amt.toLocaleString()} kumethibitishwa kwa uso na PIN. Mkabidhi mteja pesa taslimu.`);
      toast.success(`Kutoa Pesa Kumethibitishwa! Mkabidhi mteja TZS ${amt.toLocaleString()}`, {
        description: `Mteja: ${matchedCustomer.name} | Uthibitisho: Face ID + PIN ✓ | Risiti imetumwa WhatsApp`,
        icon: '💵'
      });

      pushNotificationService.showLockScreenNotification({
        title: `💵 PapoPay: Kutoa Pesa TZS ${amt.toLocaleString()}`,
        body: `Imethibitishwa kwa Sura na PIN ya ${matchedCustomer.name}. Risiti ya siri imetumwa WhatsApp ya mteja.`
      }).catch(() => {});
    } catch (err: any) {
      console.error('Withdraw failed:', err);
      const errMsg = err?.message || 'Imeshindikana kukamilisha kutoa pesa. Hakiki PIN au salio kwenye App/WhatsApp.';
      toast.error(errMsg);
      speak(errMsg);
    } finally {
      setIsProcessingAction(false);
    }
  };

  // FULL NEW CUSTOMER ENROLLMENT SUBMISSION (With Real 128-D Face, NIDA, PIN, and Initial Credit)
  const handleRegisterNewCustomerSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const normPhone = normalizeTzPhone(regPhone);
    if (!regFullName.trim() || !normPhone || normPhone.length < 9) {
      toast.error('Tafadhali weka jina kamili na namba sahihi ya simu ya mteja!');
      return;
    }
    if (!regPin || regPin.trim().length !== 4 || !/^\d{4}$/.test(regPin.trim())) {
      toast.error('Tafadhali weka PIN ya siri ya tarakimu 4 (namba pekee)!');
      return;
    }
    const initDeposit = Math.max(0, Number(regInitialBalance) || 0);
    if (initDeposit > 0 && floatBalance < initDeposit) {
      toast.error(`Salio la Float ya Wakala halitoshi kwa salio la kuanzia TZS ${initDeposit.toLocaleString()}!`);
      return;
    }

    setIsRegisteringCustomer(true);
    speak(`Inachambua bayometriki ya uso wa ${regFullName.split(' ')[0]} na kusajili kwenye mfumo...`);

    try {
      await ensureFaceModelsLoaded();
      let descriptor = regDescriptor;
      let photo = regPhotoPreview;

      if (!descriptor || descriptor.length !== 128) {
        if (photo) {
          const fromImg = await extractFaceBiometrics(photo, { requireSingleFace: true });
          if (!fromImg.ok) {
            toast.error(fromImg.message);
            setIsRegisteringCustomer(false);
            return;
          }
          descriptor = fromImg.descriptor;
          photo = fromImg.photoUrl;
        } else if (videoRef.current && videoRef.current.readyState >= 2 && videoRef.current.videoWidth > 0) {
          const fromCam = await captureMultiFrameFaceEnrollment(videoRef.current, 3, true);
          if (!fromCam.ok) {
            toast.error(fromCam.message);
            setIsRegisteringCustomer(false);
            return;
          }
          descriptor = fromCam.descriptor;
          photo = fromCam.photoUrl;
        } else {
          toast.error('Hakuna uso ulionaswa! Tafadhali bofya "Nasa Upya Uso" au "Pakia Picha".');
          setIsRegisteringCustomer(false);
          return;
        }
      }

      if (!photo) {
        toast.error('Picha ya uso inahitajika kukamilisha usajili.');
        setIsRegisteringCustomer(false);
        return;
      }

      // Check duplicate face against existing customers with different phone numbers
      const existingAll = await loadRegisteredFaceCustomers();
      const otherEnrolled = existingAll.filter(c => c.isRegistered && c.normalizedPhone !== normPhone);
      let dupCheck = matchFaceDescriptor(descriptor, otherEnrolled, 0.52);
      if (!dupCheck.matched && photo.startsWith('data:')) {
        const flippedRes = await extractFaceBiometrics(photo, {
          mirrored: true,
          isReferencePortrait: true
        });
        if (flippedRes.ok) {
          dupCheck = matchFaceDescriptor(flippedRes.descriptor, otherEnrolled, 0.52);
        }
      }
      if (dupCheck.matched && dupCheck.candidate) {
        toast.warning(
          `Uso huu tayari umesajiliwa kwa jina la ${dupCheck.candidate.name} (${dupCheck.candidate.phone}).`,
          { duration: 6000 }
        );
        speak(`Uso huu tayari umesajiliwa kwa ${dupCheck.candidate.name.split(' ')[0]}.`);
        setIsRegisteringCustomer(false);
        return;
      }

      const embId = `EMB-TZ-${Date.now()}`;
      const nidaVal = regNida.trim() || `2001${Math.floor(10000000 + Math.random() * 90000000)}-44210-00012-77`;

      const saved = await saveEnrolledFaceCustomer({
        name: regFullName.trim(),
        phone: regPhone.trim(),
        embeddingId: embId,
        photoUrl: photo,
        faceDescriptor: descriptor,
        faceTemplates: [{ label: 'frontal', descriptor }],
        nidaNumber: nidaVal,
        pin: regPin.trim(),
        dailyLimit: 1000000,
        setAsCurrentDeviceProfile: false
      });

      if (initDeposit > 0) {
        const comm = Math.round(initDeposit * 0.012);
        const txId = `WAK-DEP-${Math.floor(10000 + Math.random() * 89999)}`;
        await recordWakalaFaceTransaction({
          customer: saved,
          txId,
          type: 'deposit',
          typeLabel: 'Cash-In (Usajili + Kuweka)',
          amount: initDeposit,
          commission: comm,
          customerPin: regPin.trim(),
          requirePin: true,
          wakalaId: wakalaProfile.wakalaId,
          wakalaName: wakalaProfile.businessName,
          securityMethod: 'AI Face Enrollment 128-D + PIN'
        });
        setFloatBalance(prev => prev - initDeposit + comm);
        setCommissionEarned(prev => prev + comm);
        setTransactions(prev => [{
          id: txId,
          customer: saved.name,
          type: 'Cash-In (Usajili + Kuweka)',
          amount: initDeposit,
          commission: comm,
          time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
          date: 'Leo',
          status: 'completed'
        }, ...prev]);
      }

      const newCustomer: SimulatedCustomer = {
        id: saved.id,
        uid: saved.uid,
        name: saved.name,
        phone: saved.phone,
        normalizedPhone: saved.normalizedPhone,
        faceEmbeddingId: saved.faceEmbeddingId,
        faceDescriptor: saved.faceDescriptor,
        faceTemplates: saved.faceTemplates,
        avatar: saved.photoUrl,
        isRegistered: true,
        hasPinSet: true,
        nidaNumber: saved.nidaNumber,
        matchConfidence: 99.6,
        source: 'firestore'
      };

      setCustomers(prev => [
        newCustomer,
        ...prev.filter(c => normalizeTzPhone(c.phone) !== saved.normalizedPhone && c.id !== saved.id)
      ]);
      setActiveSubject(newCustomer);
      setMatchedCustomer(newCustomer);
      setIsCustomerConfirmed(true);
      setSearchState('customer_found');
      setIsNewCustomerModalOpen(false);

      // Reset fields
      setRegFullName('');
      setRegPhone('');
      setRegNida('');
      setRegPin('1234');
      setRegInitialBalance(0);
      setRegPhotoPreview(null);
      setRegDescriptor(null);

      playPaymentChime();
      triggerHapticTap();
      speak(`Hongera! Mteja ${newCustomer.name.split(' ')[0]} amesajiliwa kikamilifu kwa bayometriki ya uso. Anaweza kuweka au kutoa pesa sasa.`);
      toast.success(`Mteja Mpya Amesajiliwa Kikamilifu!`, {
        description: `Jina: ${newCustomer.name} | Simu: ${newCustomer.phone} | Taarifa ya siri imetumwa WhatsApp`,
        icon: '🎉'
      });
    } catch (err: any) {
      console.error('New customer registration failed:', err);
      toast.error(err?.message || 'Hitilafu wakati wa kusajili mteja. Jaribu tena.');
    } finally {
      setIsRegisteringCustomer(false);
    }
  };

  // ELECTRONIC RECEIPT ACTIONS
  const handlePrintReceipt = () => {
    if (!lastReceipt) return;
    toast.success("Inatuma risiti kwa printer...", { icon: '🖨️' });
    try {
      window.print();
    } catch {}
  };

  const handleShareReceipt = () => {
    if (!lastReceipt) return;
    const text = `RISITI YA WAKALA WA PAPOPAY\nMuamala: ${lastReceipt.id}\nMteja: ${lastReceipt.customer}\nKiasi: TZS ${lastReceipt.amount.toLocaleString()}\nKamisheni: TZS ${lastReceipt.commission.toLocaleString()}\nMuda: ${lastReceipt.date} ${lastReceipt.time}\nUthibitisho: AI Face ID + PIN ✓ (100% Salama)`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text);
      toast.success("Risiti imenakiliwa! Unaweza kuituma kupitia SMS au WhatsApp.", { icon: '📋' });
    } else {
      toast.success("Risiti iko tayari kushirikiwa!", { icon: '📱' });
    }
  };

  // DIRECT CASH-IN DEPOSIT BY PHONE NUMBER (Without requiring face scan)
  const handleExecuteDirectPhoneDeposit = async () => {
    const normPhone = normalizeTzPhone(directPhone);
    if (!normPhone || normPhone.length < 9 || directPhoneAmount <= 0) {
      toast.error('Weka namba ya simu na kiasi sahihi cha kuweka pesa!');
      return;
    }
    if (floatBalance < directPhoneAmount) {
      toast.error(`Salio la Float ya Wakala halitoshi! (Float: TZS ${floatBalance.toLocaleString()})`);
      speak("Salio lako la float halitoshi kufanya muamala huu. Tafadhali ongeza float.");
      return;
    }

    setIsProcessingAction(true);
    speak(`Inaweka shilingi ${directPhoneAmount.toLocaleString()} kwa namba ${directPhone}...`);

    try {
      let existingCust = customers.find(c => normalizeTzPhone(c.phone) === normPhone && c.source !== 'demo');
      if (!existingCust) {
        const latest = await loadRegisteredFaceCustomers();
        const foundLatest = latest.find(c => normalizeTzPhone(c.phone) === normPhone);
        if (foundLatest) {
          existingCust = {
            id: foundLatest.id,
            uid: foundLatest.uid,
            name: foundLatest.name,
            phone: foundLatest.phone,
            normalizedPhone: foundLatest.normalizedPhone,
            faceEmbeddingId: foundLatest.faceEmbeddingId,
            faceDescriptor: foundLatest.faceDescriptor,
            avatar: foundLatest.photoUrl,
            isRegistered: foundLatest.isRegistered,
            hasAccountButNoFace: foundLatest.hasAccountButNoFace,
            hasPinSet: foundLatest.hasPinSet,
            nidaNumber: foundLatest.nidaNumber,
            source: foundLatest.source
          };
        }
      }

      const commission = Math.round(directPhoneAmount * 0.012);
      const newTxId = `WAK-DEP-${Math.floor(10000 + Math.random() * 89999)}`;
      const targetName = existingCust?.name || directCustomerName.trim() || 'Mteja wa PapoPay';
      const targetAvatar = existingCust?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80';

      await recordWakalaFaceTransaction({
        customer: existingCust
          ? {
              ...existingCust,
              normalizedPhone: normPhone,
              photoUrl: targetAvatar
            }
          : {
              id: `cust_${normPhone}`,
              name: targetName,
              phone: directPhone.trim(),
              normalizedPhone: normPhone,
              faceEmbeddingId: 'DIRECT_PHONE',
              photoUrl: targetAvatar,
              isRegistered: false,
              source: 'firestore'
            },
        txId: newTxId,
        type: 'deposit',
        typeLabel: 'Cash-In (Kuweka kwa Namba)',
        amount: directPhoneAmount,
        commission,
        wakalaId: wakalaProfile.wakalaId,
        wakalaName: wakalaProfile.businessName,
        securityMethod: 'Direct Phone Deposit'
      });

      if (existingCust) {
        setMatchedCustomer(existingCust);
        setIsCustomerConfirmed(true);
      }

      playPaymentChime();
      triggerHapticTap();
      setCommissionEarned(prev => prev + commission);
      setFloatBalance(prev => prev - directPhoneAmount + commission);

      const newTx = {
        id: newTxId,
        customer: `${targetName} (${directPhone})`,
        type: 'Cash-In (Kuweka kwa Namba)',
        amount: directPhoneAmount,
        commission,
        time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
        date: 'Leo',
        status: 'completed'
      };

      setTransactions(prev => [newTx, ...prev]);
      setLastReceipt({
        ...newTx,
        customerPhone: directPhone,
        customerPhoto: targetAvatar,
        wakalaId: wakalaProfile.wakalaId,
        businessName: wakalaProfile.businessName
      });

      speak(`Pesa shilingi ${directPhoneAmount.toLocaleString()} zimewekwa kwa namba ${directPhone}. Kamisheni yako ni shilingi ${commission.toLocaleString()}. Risiti ya siri imetumwa WhatsApp ya mteja.`);
      toast.success(`TZS ${directPhoneAmount.toLocaleString()} Zimewekwa kwa Namba ya Simu!`, {
        description: `Akaunti: ${targetName} (${directPhone}) | Kamisheni: +TZS ${commission.toLocaleString()} | Risiti imetumwa WhatsApp`,
        icon: '📱'
      });
    } catch (err: any) {
      console.error('Direct deposit failed:', err);
      toast.error(err?.message || 'Hitilafu imetokea wakati wa kuweka pesa kwa namba.');
    } finally {
      setIsProcessingAction(false);
    }
  };

  // 3. NUNUA VOCHA (AIRTIME)
  const handleExecuteAirtime = async () => {
    if (!matchedCustomer || isProcessingAction) return;
    if (airtimeAmount <= 0) return;

    setIsProcessingAction(true);
    speak(`Inanunua vocha ya ${airtimeNetwork} shilingi ${airtimeAmount.toLocaleString()}...`);

    try {
      const commission = Math.round(airtimeAmount * 0.03);
      const newTxId = `WAK-AIR-${Math.floor(10000 + Math.random() * 89999)}`;

      await recordWakalaFaceTransaction({
        customer: {
          ...matchedCustomer,
          normalizedPhone: matchedCustomer.normalizedPhone || normalizeTzPhone(matchedCustomer.phone),
          photoUrl: matchedCustomer.avatar
        },
        txId: newTxId,
        type: 'airtime',
        typeLabel: `Vocha (${airtimeNetwork})`,
        amount: airtimeAmount,
        commission,
        wakalaId: wakalaProfile.wakalaId,
        wakalaName: wakalaProfile.businessName,
        securityMethod: 'AI Face ID 1:N',
        faceConfidence: matchedCustomer.matchConfidence
      });

      playPaymentChime();
      triggerHapticTap();
      setCommissionEarned(prev => prev + commission);

      const newTx = {
        id: newTxId,
        customer: matchedCustomer.name,
        type: `Vocha (${airtimeNetwork})`,
        amount: airtimeAmount,
        commission,
        time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
        date: 'Leo',
        status: 'completed'
      };
      setTransactions(prev => [newTx, ...prev]);

      speak(`Vocha ya ${airtimeNetwork} ya shilingi ${airtimeAmount.toLocaleString()} imetumwa kwenye simu ya ${matchedCustomer.name.split(' ')[0]}.`);
      toast.success(`Vocha ya ${airtimeNetwork} TZS ${airtimeAmount.toLocaleString()} Imetumwa!`, { icon: '📱' });
    } catch (err: any) {
      toast.error(err?.message || 'Imeshindwa kununua vocha. Mteja ahakiki salio lake kwenye App au WhatsApp.');
    } finally {
      setIsProcessingAction(false);
    }
  };

  // 4. LIPA BILI (LUKU / MAJI / AZAMTV)
  const handleExecuteBill = async () => {
    if (!matchedCustomer || isProcessingAction) return;
    if (billAmount <= 0) return;

    setIsProcessingAction(true);
    const billName = billType === 'luku' ? 'LUKU Umeme' : billType === 'daway' ? 'DAWASCO Maji' : 'AzamTV';
    speak(`Inalipia bili ya ${billName} shilingi ${billAmount.toLocaleString()}...`);

    try {
      const commission = 500;
      const newTxId = `WAK-BIL-${Math.floor(10000 + Math.random() * 89999)}`;
      const tokenLuku = billType === 'luku' ? `${Math.floor(1000 + Math.random()*9000)}-${Math.floor(1000 + Math.random()*9000)}-${Math.floor(1000 + Math.random()*9000)}-${Math.floor(1000 + Math.random()*9000)}` : undefined;

      await recordWakalaFaceTransaction({
        customer: {
          ...matchedCustomer,
          normalizedPhone: matchedCustomer.normalizedPhone || normalizeTzPhone(matchedCustomer.phone),
          photoUrl: matchedCustomer.avatar
        },
        txId: newTxId,
        type: 'bill',
        typeLabel: `Lipa Bili (${billName})`,
        amount: billAmount,
        commission,
        wakalaId: wakalaProfile.wakalaId,
        wakalaName: wakalaProfile.businessName,
        securityMethod: 'AI Face ID 1:N',
        faceConfidence: matchedCustomer.matchConfidence,
        extraNote: tokenLuku ? `Token: ${tokenLuku}` : undefined
      });

      playPaymentChime();
      triggerHapticTap();
      setCommissionEarned(prev => prev + commission);

      const newTx = {
        id: newTxId,
        customer: matchedCustomer.name,
        type: `Lipa Bili (${billName})`,
        amount: billAmount,
        commission,
        time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
        date: 'Leo',
        status: 'completed',
        extraNote: tokenLuku ? `Token: ${tokenLuku}` : undefined
      };
      setTransactions(prev => [newTx, ...prev]);

      speak(`Bili ya ${billName} imelipwa kikamilifu. ${tokenLuku ? 'Token ya LUKU imetolewa.' : ''}`);
      toast.success(`Bili ya ${billName} TZS ${billAmount.toLocaleString()} Imelipwa!`, { icon: '⚡' });
    } catch (err: any) {
      toast.error(err?.message || 'Imeshindwa kulipa bili. Mteja ahakiki salio lake kwenye App au WhatsApp.');
    } finally {
      setIsProcessingAction(false);
    }
  };

  // Float top up execution
  const handleTopUpFloat = () => {
    const amt = Number(floatTopUpAmount) || 0;
    if (amt <= 0) return;
    setFloatBalance(prev => prev + amt);
    setIsFloatModalOpen(false);
    toast.success(`Float ya TZS ${amt.toLocaleString()} imeongezwa kikamilifu kwenye kituo chako!`);
    speak(`Float ya shilingi ${amt >= 1000000 ? (amt/1000000).toFixed(1) + ' milioni' : amt.toLocaleString()} imeongezwa.`);
  };

  // Withdraw commission
  const handleWithdrawCommission = () => {
    if (commissionEarned <= 0) {
      toast.error('Huna kamisheni ya kutoa kwa sasa.');
      return;
    }
    const amt = commissionEarned;
    setCommissionEarned(0);
    toast.success(`Kamisheni ya TZS ${amt.toLocaleString()} imetumwa kwenye simu yako!`);
    speak(`Kamisheni ya shilingi ${amt.toLocaleString()} imetolewa kikamilifu.`);
  };

  // When face registration completes successfully
  const handleEnrollSuccess = (registeredData: {
    name: string;
    phone: string;
    embeddingId: string;
    photoUrl?: string;
    faceDescriptor?: number[];
    faceTemplates?: FaceTemplateEntry[];
    pin?: string;
    customer?: RegisteredFaceCustomer;
  }) => {
    const custData = registeredData.customer;
    const newClient: SimulatedCustomer = {
      id: custData?.id || `cust_${Date.now()}`,
      uid: custData?.uid,
      name: custData?.name || registeredData.name,
      phone: custData?.phone || registeredData.phone,
      normalizedPhone: custData?.normalizedPhone || normalizeTzPhone(registeredData.phone),
      faceEmbeddingId: custData?.faceEmbeddingId || registeredData.embeddingId,
      faceDescriptor: custData?.faceDescriptor || registeredData.faceDescriptor,
      faceTemplates: custData?.faceTemplates || registeredData.faceTemplates,
      avatar: custData?.photoUrl || registeredData.photoUrl || captureCurrentFrame(),
      isRegistered: true,
      hasAccountButNoFace: false,
      hasPinSet: Boolean(custData?.hasPinSet || registeredData.pin),
      nidaNumber: custData?.nidaNumber,
      matchConfidence: 99.6,
      source: 'firestore'
    };

    setCustomers(prev => [
      newClient,
      ...prev.filter(c => normalizeTzPhone(c.phone) !== newClient.normalizedPhone && c.id !== newClient.id)
    ]);
    setActiveSubject(newClient);
    setMatchedCustomer(newClient);
    setIsCustomerConfirmed(true);
    setSearchState('customer_found');
    setIsEnrollOpen(false);
    playPaymentChime();
    triggerHapticTap();
    toast.success(`Mteja ${newClient.name} amesajiliwa! Sasa mfumo umemtambua.`, { icon: '🎉' });
  };

  return (
    <div className="min-h-screen bg-[#070b14] text-white flex flex-col font-sans w-full max-w-full overflow-x-hidden pb-24 lg:pb-8">
      {/* TOP WAKALA PORTAL HEADER */}
      <header className="border-b border-white/10 bg-[#0c1222] sticky top-0 z-40 backdrop-blur-md w-full">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 sm:py-3.5 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-emerald-500/20 border border-emerald-400 text-emerald-400 flex items-center justify-center shadow-lg shadow-emerald-500/20 shrink-0">
              <Store className="w-4 h-4 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <h1 className="text-xs sm:text-lg font-black tracking-tight text-white truncate">
                  PapoPay Wakala
                </h1>
                <span className="px-1.5 sm:px-2.5 py-0.5 rounded-md sm:rounded-full bg-emerald-500/20 text-emerald-300 text-[8px] sm:text-[10px] font-mono font-bold border border-emerald-500/30 shrink-0">
                  {wakalaProfile.wakalaId}
                </span>
                <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-400/10 text-emerald-400 text-[10px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Kituo Kipo Hewani
                </span>
              </div>
              <p className="text-[10px] sm:text-xs text-neutral-400 flex items-center gap-1.5 sm:gap-2 mt-0.5 truncate">
                <span className="truncate max-w-[120px] sm:max-w-xs">{wakalaProfile.businessName}</span>
                <span className="hidden sm:inline">&bull;</span>
                <span className="hidden sm:flex items-center gap-1 text-neutral-500 truncate"><MapPin className="w-3 h-3 shrink-0" /> {wakalaProfile.location}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {/* Quick Float Pill on Mobile */}
            <button
              type="button"
              onClick={() => { setIsFloatModalOpen(true); triggerHapticTap(); }}
              className="flex sm:hidden items-center gap-1 px-2 py-1 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-[10px] font-mono font-bold active:scale-95 transition-all"
              title="Ongeza Float"
            >
              <Wallet className="w-3 h-3" />
              <span>{Math.round(floatBalance/1000000 * 10)/10}M</span>
              <Plus className="w-2.5 h-2.5 text-cyan-400" />
            </button>

            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center justify-center transition-colors shrink-0"
              title={soundEnabled ? 'Zima sauti' : 'Washa sauti'}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" /> : <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
            </button>

            <Link
              to="/papopay"
              className="hidden md:flex px-3.5 py-2 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-neutral-300 items-center gap-1.5 transition-colors"
            >
              <User className="w-3.5 h-3.5" />
              <span>Akaunti ya Mteja</span>
            </Link>

            <button
              type="button"
              onClick={() => {
                localStorage.removeItem('papopay_current_wakala');
                toast.info("Umetoka kwenye Portal ya Wakala.");
                navigate('/wakala/login');
              }}
              className="p-1.5 sm:px-3.5 sm:py-2 rounded-xl sm:rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 font-bold text-xs flex items-center gap-1.5 transition-colors shrink-0"
              title="Ondoka kwenye kituo"
            >
              <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="hidden sm:inline">Toka Kituoni</span>
            </button>
          </div>
        </div>
      </header>

      {/* METRICS & FLOAT BAR */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 sm:py-5 w-full">
        {/* Mobile Mini Financial Strip */}
        <div className="sm:hidden mb-2.5 p-2 rounded-2xl bg-black/40 border border-white/10 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-cyan-500/20 text-cyan-400 flex items-center justify-center">
              <Wallet className="w-3.5 h-3.5" />
            </div>
            <div>
              <p className="text-[8px] uppercase font-bold text-neutral-400">Float ya Wakala</p>
              <p className="text-xs font-mono font-bold text-cyan-300">TZS {floatBalance.toLocaleString()}</p>
            </div>
          </div>

          <div className="h-6 w-px bg-white/10" />

          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <Coins className="w-3.5 h-3.5" />
            </div>
            <div>
              <p className="text-[8px] uppercase font-bold text-neutral-400">Kamisheni Leo</p>
              <p className="text-xs font-mono font-bold text-emerald-400">+TZS {commissionEarned.toLocaleString()}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsMetricsCollapsed(!isMetricsCollapsed)}
            className="p-1.5 rounded-lg bg-white/5 text-neutral-400 hover:text-white"
            title={isMetricsCollapsed ? "Panua maelezo" : "Fupisha"}
          >
            {isMetricsCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Full Metrics Cards (Always visible on Desktop, collapsible on phone) */}
        <div className={`grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 ${isMetricsCollapsed ? 'hidden sm:grid' : 'grid'}`}>
          {/* Card 1: Float Balance */}
          <div className="p-3 sm:p-5 rounded-2xl sm:rounded-3xl bg-gradient-to-br from-[#0c1628] to-[#091120] border border-cyan-500/30 shadow-lg relative overflow-hidden flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[9px] sm:text-xs uppercase font-bold text-neutral-400 truncate">Float ya Wakala</span>
              <div className="w-6 h-6 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center shrink-0">
                <Wallet className="w-3.5 h-3.5 sm:w-5 sm:h-5" />
              </div>
            </div>
            <div className="my-1 sm:my-2">
              <div className="text-sm sm:text-2xl lg:text-3xl font-black font-mono text-cyan-300 truncate">
                TZS {floatBalance.toLocaleString()}
              </div>
              <p className="text-[9px] sm:text-[11px] text-neutral-400 mt-0.5 truncate">Kwa Kuweka (Cash-In)</p>
            </div>
            <button
              type="button"
              onClick={() => setIsFloatModalOpen(true)}
              className="mt-1 sm:mt-2 py-1.5 sm:py-2 px-2 sm:px-3 rounded-lg sm:rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-300 font-bold text-[9px] sm:text-xs flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="truncate">Ongeza Float</span>
            </button>
          </div>

          {/* Card 2: Commission Earned */}
          <div className="p-3 sm:p-5 rounded-2xl sm:rounded-3xl bg-gradient-to-br from-[#0a1b18] to-[#081512] border border-emerald-500/30 shadow-lg relative overflow-hidden flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[9px] sm:text-xs uppercase font-bold text-neutral-400 truncate">Kamisheni Yako</span>
              <div className="w-6 h-6 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                <Coins className="w-3.5 h-3.5 sm:w-5 sm:h-5" />
              </div>
            </div>
            <div className="my-1 sm:my-2">
              <div className="text-sm sm:text-2xl lg:text-3xl font-black font-mono text-emerald-400 truncate">
                +TZS {commissionEarned.toLocaleString()}
              </div>
              <p className="text-[9px] sm:text-[11px] text-neutral-400 mt-0.5 truncate">Faida ya leo</p>
            </div>
            <button
              type="button"
              onClick={handleWithdrawCommission}
              className="mt-1 sm:mt-2 py-1.5 sm:py-2 px-2 sm:px-3 rounded-lg sm:rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 font-bold text-[9px] sm:text-xs flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowDownLeft className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="truncate">Toa Kamisheni</span>
            </button>
          </div>

          {/* Card 3: Cash-In Completed */}
          <div className="p-3 sm:p-5 rounded-2xl sm:rounded-3xl bg-[#0e1424] border border-white/10 shadow-lg flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[9px] sm:text-xs uppercase font-bold text-neutral-400 truncate">Kuweka (Cash-In)</span>
              <div className="w-6 h-6 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-cyan-500/10 text-cyan-400 flex items-center justify-center shrink-0">
                <ArrowDownLeft className="w-3.5 h-3.5 sm:w-5 sm:h-5" />
              </div>
            </div>
            <div className="my-1 sm:my-2">
              <div className="text-sm sm:text-2xl font-black font-mono text-white truncate">
                {transactions.filter(t => t.type.includes('Kuweka')).length} Miamala
              </div>
              <p className="text-[9px] sm:text-[11px] text-neutral-400 mt-0.5 truncate">Uthibitisho wa Sura Papo Hapo</p>
            </div>
            <span className="text-[9px] sm:text-[10px] text-emerald-400 font-semibold truncate flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              Bila PIN au Kadi
            </span>
          </div>

          {/* Card 4: Cash-Out Completed */}
          <div className="p-3 sm:p-5 rounded-2xl sm:rounded-3xl bg-[#0e1424] border border-white/10 shadow-lg flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[9px] sm:text-xs uppercase font-bold text-neutral-400 truncate">Kutoa (Cash-Out)</span>
              <div className="w-6 h-6 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0">
                <ArrowUpRight className="w-3.5 h-3.5 sm:w-5 sm:h-5" />
              </div>
            </div>
            <div className="my-1 sm:my-2">
              <div className="text-sm sm:text-2xl font-black font-mono text-white truncate">
                {transactions.filter(t => t.type.includes('Kutoa') || t.type.includes('Vocha') || t.type.includes('Bili')).length} Miamala
              </div>
              <p className="text-[9px] sm:text-[11px] text-neutral-400 mt-0.5 truncate">Kutoa Pesa kwa Tabasamu</p>
            </div>
            <span className="text-[9px] sm:text-[10px] text-amber-400 font-semibold truncate flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              Uso Pekee (Cardless)
            </span>
          </div>
        </div>

        {/* MOBILE SEGMENTED VIEW CONTROLLER (< lg) */}
        <div className="lg:hidden w-full mt-3 sticky top-[48px] z-30 bg-[#0c1222]/95 backdrop-blur-md p-1 rounded-2xl border border-white/10 shadow-xl">
          <div className="grid grid-cols-4 gap-1">
            <button
              type="button"
              onClick={() => { setPortalMode('pos_hub'); setMobileTab('pos'); triggerHapticTap(); }}
              className={`py-2 px-1 rounded-xl text-[10px] font-black uppercase tracking-tight flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                (portalMode === 'pos_hub' || portalMode === 'terminal') && mobileTab === 'pos'
                  ? 'bg-emerald-500 text-neutral-950 shadow-md font-black'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Store className="w-4 h-4" />
              <span className="truncate">1. POS Kaunta</span>
            </button>

            <button
              type="button"
              onClick={() => { setPortalMode('wakala_kawaida'); setMobileTab('pos'); triggerHapticTap(); }}
              className={`py-2 px-1 rounded-xl text-[10px] font-black uppercase tracking-tight flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                portalMode === 'wakala_kawaida'
                  ? 'bg-cyan-500 text-neutral-950 shadow-md font-black'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              <span className="truncate">2. Wakala Mtaa</span>
            </button>

            <button
              type="button"
              onClick={() => { setMobileTab('camera'); setPortalMode('pos_hub'); triggerHapticTap(); }}
              className={`py-2 px-1 rounded-xl text-[10px] font-black uppercase tracking-tight flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                mobileTab === 'camera'
                  ? 'bg-purple-500 text-white shadow-md font-black'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Camera className="w-4 h-4" />
              <span className="truncate">3. Kamera</span>
            </button>

            <button
              type="button"
              onClick={() => { setPortalMode('ledger'); setMobileTab('ledger'); triggerHapticTap(); }}
              className={`py-2 px-1 rounded-xl text-[10px] font-black uppercase tracking-tight flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                portalMode === 'ledger' || mobileTab === 'ledger'
                  ? 'bg-amber-500 text-neutral-950 shadow-md font-black'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Receipt className="w-4 h-4" />
              <span className="truncate">4. Miamala ({transactions.length})</span>
            </button>
          </div>
        </div>

        {/* DESKTOP TAB CONTROLS: POS KAUNTA HUB vs WAKALA WA KAWAIDA vs LEDGER */}
        <div className="hidden lg:flex mt-6 flex-row items-center justify-between gap-3 border-b border-white/10 pb-4 w-full">
          {/* Main Mode Tabs */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPortalMode('pos_hub');
                triggerHapticTap();
              }}
              className={`py-3 px-4 rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer ${
                portalMode === 'pos_hub' || portalMode === 'terminal'
                  ? 'bg-emerald-500 text-neutral-950 shadow-lg shadow-emerald-500/30'
                  : 'bg-white/5 text-neutral-400 hover:text-white'
              }`}
            >
              <Store className="w-4 h-4 shrink-0" />
              <span>1. Kituo cha POS Kaunta</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPortalMode('wakala_kawaida');
                triggerHapticTap();
              }}
              className={`py-3 px-4 rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer ${
                portalMode === 'wakala_kawaida'
                  ? 'bg-cyan-500 text-neutral-950 shadow-lg shadow-cyan-500/30'
                  : 'bg-white/5 text-neutral-400 hover:text-white'
              }`}
            >
              <Smartphone className="w-4 h-4 shrink-0" />
              <span>2. Wakala wa Kawaida</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPortalMode('ledger');
                triggerHapticTap();
              }}
              className={`py-3 px-4 rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer ${
                portalMode === 'ledger'
                  ? 'bg-amber-500 text-neutral-950 shadow-lg shadow-amber-500/30'
                  : 'bg-white/5 text-neutral-400 hover:text-white'
              }`}
            >
              <Receipt className="w-4 h-4 shrink-0" />
              <span>3. Miamala ({transactions.length})</span>
            </button>
          </div>

          {/* Action buttons: Register New Customer & Biometric Mode & Camera Detection Controls */}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {/* Biometric Mode Segmented Switch: Uso (Face ID) | Kiganja (Palm Pay) */}
            <div className="flex items-center bg-black/50 p-1 rounded-2xl border border-teal-500/30 text-xs shrink-0">
              <button
                type="button"
                onClick={() => switchBiometricMode('face')}
                className={`px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  biometricMode === 'face'
                    ? 'bg-cyan-500 text-neutral-950 shadow-md'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <ScanFace className="w-3.5 h-3.5 shrink-0" />
                <span>Uso (Face ID)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  switchBiometricMode('palm');
                  speak('Modi ya Kiganja Palm Pay imewashwa.');
                }}
                className={`px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  biometricMode === 'palm'
                    ? 'bg-teal-400 text-neutral-950 shadow-md'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <Hand className="w-3.5 h-3.5 shrink-0" />
                <span>Kiganja (Palm Pay)</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (biometricMode === 'palm') {
                  setIsPalmEnrollOpen(true);
                } else {
                  setIsNewCustomerModalOpen(true);
                }
                triggerHapticTap();
              }}
              className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-neutral-950 font-black text-xs flex items-center gap-1.5 shadow-md shadow-emerald-500/20 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
            >
              {biometricMode === 'palm' ? <Hand className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
              <span>{biometricMode === 'palm' ? '+ Sajili Kiganja (Palm)' : '+ Sajili Mteja Mpya kwa Uso'}</span>
            </button>

            <div className="flex items-center bg-black/40 p-1 rounded-2xl border border-white/10 text-xs">
              <button
                type="button"
                onClick={() => {
                  setDetectionMode('live_camera');
                  setSearchState('idle_no_face');
                  setMatchedCustomer(null);
                  setIsCustomerConfirmed(false);
                  speak("Umechagua utambuzi wa kamera ya moja kwa moja. Simama mbele ya kamera.");
                }}
                className={`px-3 py-1.5 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-all text-xs cursor-pointer ${
                  detectionMode === 'live_camera'
                    ? 'bg-cyan-500 text-neutral-950 shadow-md'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span>Live Camera</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDetectionMode('test_profiles');
                  triggerFaceSearch(activeSubject);
                }}
                className={`px-3 py-1.5 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-all text-xs cursor-pointer ${
                  detectionMode === 'test_profiles'
                    ? 'bg-emerald-500 text-neutral-950 shadow-md'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <User className="w-3.5 h-3.5 shrink-0" />
                <span>Demo</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (detectionMode === 'live_camera') {
                  executeLiveCameraSearch();
                } else {
                  triggerFaceSearch(activeSubject);
                }
              }}
              className="px-3.5 py-2 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-bold text-white flex items-center gap-2 transition-colors cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>Scan Upya</span>
            </button>
          </div>
        </div>

        {/* TAB 1: TERMINAL WITH LIVE FACE/PALM TRACKING & DATABASE SEARCH */}
        {((portalMode === 'pos_hub' || portalMode === 'terminal') && mobileTab !== 'ledger') && (
          <div className="mt-4 sm:mt-6 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
            {/* LEFT COLUMN: LIVE BIOMETRIC CAMERA & TRACKING (6 COLS ON DESKTOP, CONDITIONAL ON PHONE) */}
            <div className={`lg:col-span-6 flex flex-col space-y-4 ${
              mobileTab === 'camera' || mobileTab === 'customers' ? 'flex' : 'hidden lg:flex'
            }`}>
              <div className={`relative w-full aspect-video sm:aspect-[4/3] rounded-3xl overflow-hidden border-4 ${biometricMode === 'palm' ? 'border-teal-400/50' : 'border-emerald-500/40'} bg-black flex items-center justify-center shadow-2xl shadow-emerald-950/60`}>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`absolute inset-0 w-full h-full object-cover ${cameraFacing === 'user' ? 'scale-x-[-1]' : ''}`}
                />

                {/* Biometric Face or Palm Mesh & Real Video Tracking HUD */}
                {biometricMode === 'palm' ? (
                  <BiometricPalmCanvas
                    videoRef={videoRef}
                    onPalmTracked={handlePalmTracked}
                    mirrored={cameraFacing === 'user'}
                    phase={
                      searchState === 'unregistered'
                        ? 'unregistered'
                        : searchState === 'customer_found'
                        ? 'success'
                        : searchState === 'searching_db'
                        ? 'verifying'
                        : 'align_center'
                    }
                    isUnregistered={searchState === 'unregistered'}
                    hudMode={hudMode}
                    palmConfidence={searchState === 'customer_found' ? (matchedCustomer?.matchConfidence ?? liveConfidence) : liveConfidence}
                    lightingQuality={liveLux}
                    distanceCm={liveDistance}
                    showCornerStats={false}
                  />
                ) : (
                  <BiometricFaceCanvas
                    videoRef={videoRef}
                    onFaceTracked={handleFaceTracked}
                    mirrored={cameraFacing === 'user'}
                    phase={
                      searchState === 'unregistered'
                        ? 'unregistered'
                        : searchState === 'customer_found'
                        ? 'success'
                        : searchState === 'searching_db'
                        ? 'verifying'
                        : 'align_center'
                    }
                    isUnregistered={searchState === 'unregistered'}
                    hudMode={hudMode}
                    faceConfidence={searchState === 'customer_found' ? (matchedCustomer?.matchConfidence ?? liveConfidence) : liveConfidence}
                    lightingQuality={liveLux}
                    distanceCm={liveDistance}
                    headYaw={liveYaw}
                  />
                )}

                {/* Top Floating Glass Header (Sleek, Single-Row, Zero-Collision) */}
                <div className="absolute top-3 inset-x-3 z-20 flex items-center justify-between pointer-events-none">
                  {/* Status Indicator */}
                  <div className="pointer-events-auto flex items-center gap-2">
                    <span className={`px-3 py-1 rounded-full backdrop-blur-md text-[10px] sm:text-[11px] font-semibold border flex items-center gap-2 shadow-lg transition-all ${
                      searchState === 'customer_found'
                        ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500/40 shadow-emerald-950/60'
                        : searchState === 'searching_db'
                        ? 'bg-cyan-950/90 text-cyan-300 border-cyan-500/40 animate-pulse'
                        : searchState === 'unregistered'
                        ? 'bg-amber-950/90 text-amber-300 border-amber-500/40'
                        : liveFaceDetected
                        ? 'bg-cyan-950/90 text-cyan-200 border-cyan-400/45 shadow-cyan-950/50'
                        : 'bg-black/75 text-neutral-300 border-white/10'
                    }`}>
                      <span className={`w-2 h-2 rounded-full shrink-0 ${
                        searchState === 'customer_found'
                          ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                          : searchState === 'searching_db'
                          ? 'bg-cyan-400 animate-ping'
                          : searchState === 'unregistered'
                          ? 'bg-amber-400'
                          : liveFaceDetected
                          ? 'bg-cyan-400 shadow-[0_0_8px_#22d3ee]'
                          : 'bg-neutral-500'
                      }`} />
                      <span className="font-medium tracking-tight truncate max-w-[185px] sm:max-w-[270px]">
                        {searchState === 'searching_db'
                          ? 'Inachanganua...'
                          : searchState === 'customer_found'
                          ? 'Mteja Ametambuliwa ✓'
                          : searchState === 'unregistered'
                          ? biometricMode === 'palm' ? 'Kiganja Hakipo' : 'Sura Haipo'
                          : liveFaceDetected
                          ? `${liveQualityHint} · ${Math.round(liveConfidence)}%`
                          : biometricMode === 'palm' ? 'Standby: Weka Kiganja' : 'Standby: Inasubiri Mteja'}
                      </span>
                    </span>
                  </div>

                  {/* Camera Flip Button */}
                  <div className="pointer-events-auto flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={toggleCameraFacing}
                      className="px-2.5 py-1 rounded-full bg-black/70 hover:bg-black/90 backdrop-blur-md text-cyan-300 border border-white/15 flex items-center gap-1.5 text-[10px] sm:text-[11px] font-bold shadow-lg cursor-pointer active:scale-95 transition-all"
                      title="Geuza Kamera (Mbele / Nyuma)"
                    >
                      <SwitchCamera className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="hidden sm:inline">{cameraFacing === 'user' ? 'Mbele' : 'Nyuma'}</span>
                    </button>
                  </div>
                </div>

                {/* SYSTEM SEARCHING OVERLAY (INATAFUTA KWENYE SISTIM) */}
                {searchState === 'searching_db' && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="absolute inset-0 z-30 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-4 sm:p-6 text-center"
                  >
                    <div className="relative w-16 h-16 rounded-full bg-cyan-500/20 border-2 border-cyan-400 text-cyan-400 flex items-center justify-center mb-2.5 shadow-[0_0_30px_#06b6d4] overflow-hidden">
                      {capturedScanPreview ? (
                        <img
                          src={capturedScanPreview}
                          alt="Picha Iliyonaswa"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Search className="w-8 h-8 animate-pulse" />
                      )}
                    </div>
                    <span className="px-3 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-[10px] font-mono font-bold uppercase mb-1">
                      Picha Imenaswa ✓ · 1:N Query
                    </span>
                    <h3 className="text-base sm:text-lg font-black text-white">
                      Inatafuta kwenye mfumo wa PapoPay...
                    </h3>
                    <p className="text-[11px] sm:text-xs text-neutral-300 mt-1 max-w-xs">
                      {biometricMode === 'palm'
                        ? 'Inalinganisha alama za kiganja na akaunti zilizosajili Palm Pay'
                        : 'Inalinganisha sura iliyonaswa na akaunti zilizosajiliwa'}
                    </p>

                    <div className="w-56 bg-white/10 rounded-full h-2 mt-3.5 overflow-hidden border border-white/20">
                      <div
                        className="bg-gradient-to-r from-cyan-400 to-emerald-400 h-full transition-all duration-300"
                        style={{ width: `${searchProgress}%` }}
                      />
                    </div>
                    <div className="flex items-center gap-3 mt-2">
                      <span className="text-[10px] font-mono text-cyan-300">{searchProgress}% Inachanganua</span>
                      <button
                        type="button"
                        onClick={() => {
                          searchRunIdRef.current++;
                          isSearchingRef.current = false;
                          setSearchState('idle_no_face');
                        }}
                        className="px-2.5 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold text-neutral-200 cursor-pointer"
                      >
                        Ghairi
                      </button>
                    </div>
                  </motion.div>
                )}

                {/* UNREGISTERED / NOT ENROLLED ALERT OVERLAY */}
                {searchState === 'unregistered' && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="absolute inset-0 z-30 bg-amber-950/92 backdrop-blur-md flex flex-col items-center justify-center p-4 sm:p-6 text-center"
                  >
                    <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-full bg-amber-500 text-neutral-950 flex items-center justify-center mb-2 shadow-[0_0_35px_#f59e0b] animate-bounce shrink-0">
                      <UserX className="w-6 h-6 sm:w-8 sm:h-8 stroke-[2.5]" />
                    </div>
                    <span className="px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full bg-amber-500/20 text-amber-300 text-[9px] sm:text-[10px] font-mono font-black border border-amber-500/40 uppercase mb-1">
                      {biometricMode === 'palm'
                        ? 'Kiganja Hakijapatikana Kwenye Palm Pay'
                        : activeSubject?.hasAccountButNoFace
                        ? 'Akaunti Ipo, Bado Hajaweka Uso ⚠️'
                        : 'Mteja Hajapatikana Kwenye Database ⚠️'}
                    </span>
                    <h3 className="text-base sm:text-xl font-black text-white">
                      {biometricMode === 'palm'
                        ? 'KIGANJA HAKIJASAJILIWA!'
                        : activeSubject?.hasAccountButNoFace
                        ? 'HUJAWEKA USO BADO!'
                        : 'USO HAUJASAJILIWA!'}
                    </h3>
                    <p className="text-amber-200 text-[11px] sm:text-xs font-medium mt-1 max-w-xs">
                      {biometricMode === 'palm'
                        ? 'Kiganja hiki bado hakijaunganishwa na akaunti ya PapoPay. Sajili kiganja sasa hivi.'
                        : activeSubject?.hasAccountButNoFace
                        ? `Mteja huyu (${activeSubject.name}) ana akaunti halali lakini hakusajili uso wake wakati anajisajili. Weka uso wake sasa ili kufanya miamala.`
                        : 'Sura hii haipo kwenye mfumo wa PapoPay. Mteja hawezi kuweka pesa hadi asajiliwe.'}
                    </p>

                    <button
                      type="button"
                      onClick={() => (biometricMode === 'palm' ? setIsPalmEnrollOpen(true) : setIsEnrollOpen(true))}
                      className="mt-3 sm:mt-4 px-4 sm:px-6 py-2.5 sm:py-3.5 rounded-xl sm:rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center gap-2 active:scale-95 transition-all cursor-pointer"
                    >
                      {biometricMode === 'palm' ? <Hand className="w-4 h-4 shrink-0" /> : <UserPlus className="w-4 h-4 shrink-0" />}
                      <span className="truncate">
                        {biometricMode === 'palm'
                          ? 'Sajili Kiganja cha Mteja Sasa'
                          : activeSubject?.hasAccountButNoFace
                          ? 'Weka Uso wa Mteja Sasa (Enroll Face)'
                          : 'Sajili Mteja Mpya kwa Uso Hapa'}
                      </span>
                    </button>
                  </motion.div>
                )}

                {/* Bottom Viewport Banner */}
                {matchedCustomer && searchState === 'customer_found' && (
                  <div className="absolute bottom-3 inset-x-3 z-20 bg-black/85 backdrop-blur-md p-3 rounded-2xl border border-emerald-500/40 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={matchedCustomer.avatar}
                        alt="Avatar"
                        className="w-10 h-10 rounded-full object-cover border-2 border-emerald-400"
                      />
                      <div>
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-black text-white leading-tight">
                            {matchedCustomer.name}
                          </p>
                          <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-mono">
                            VERIFIED
                          </span>
                        </div>
                        <p className="text-[10px] text-neutral-400 font-mono">
                          Simu: {matchedCustomer.phone}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* DEDICATED CAMERA ACTION & CONTROL STRIP (SLEEK & UNCLUTTERED) */}
              <div className="w-full bg-[#0c1322] p-2.5 sm:p-3.5 rounded-2xl border border-white/10 flex flex-wrap items-center justify-between gap-2.5 shadow-xl">
                {/* Primary Scan Button */}
                <div className="flex items-center gap-2 flex-1 sm:flex-initial">
                  {searchState === 'idle_no_face' ? (
                    <button
                      type="button"
                      onClick={() => executeLiveCameraSearch()}
                      className="w-full sm:w-auto px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-neutral-950 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 active:scale-95 transition-all cursor-pointer"
                    >
                      <ScanFace className="w-4 h-4 shrink-0" />
                      <span>Skani Mteja Sasa</span>
                    </button>
                  ) : searchState === 'customer_found' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchState('idle_no_face');
                        setMatchedCustomer(null);
                        setActiveSubject(null);
                        setIsCustomerConfirmed(false);
                      }}
                      className="w-full sm:w-auto px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold flex items-center justify-center gap-2 border border-white/10 active:scale-95 transition-all cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span>Skani Mteja Mwingine</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => executeLiveCameraSearch()}
                      disabled={isSearchingRef.current}
                      className="w-full sm:w-auto px-4 py-2 rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-400/30 text-xs font-bold flex items-center justify-center gap-2"
                    >
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Inachanganua...</span>
                    </button>
                  )}
                </div>

                {/* Telemetry info */}
                <div className="hidden md:flex items-center gap-2 text-[11px] font-mono text-neutral-400 tabular-nums">
                  <span>Mwanga: <strong className="text-white">{liveLux}%</strong></span>
                  <span>·</span>
                  <span>Uwazi: <strong className="text-cyan-300">{Math.round(liveSharpness)}%</strong></span>
                  <span>·</span>
                  <span>Umbali: <strong className="text-white">{liveDistance}cm</strong></span>
                  <span>·</span>
                  <span>Uaminifu: <strong className="text-emerald-400">{liveConfidence.toFixed(0)}%</strong></span>
                </div>

                {/* Liveness & HUD Vision Mode Switcher */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRequireSmileOrBlink(!requireSmileOrBlink)}
                    className={`px-2.5 py-1 rounded-xl border text-[10px] font-bold transition-all cursor-pointer ${
                      requireSmileOrBlink
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                        : 'bg-white/5 border-white/10 text-neutral-400 hover:text-white'
                    }`}
                    title="Zuia picha/video feki kwa kutaka tabasamu au kupepesa macho"
                  >
                    Liveness: {requireSmileOrBlink ? 'ON' : 'OFF'}
                  </button>

                  <div className="flex items-center gap-1 bg-black/60 p-1 rounded-xl border border-white/10 text-[10px]">
                    <button
                      type="button"
                      onClick={() => {
                        setHudMode('mesh');
                        triggerHapticTap();
                      }}
                      className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                        hudMode === 'mesh' ? 'bg-emerald-500 text-neutral-950 shadow-sm' : 'text-neutral-400 hover:text-white'
                      }`}
                    >
                      68-Mesh
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHudMode('neural_box');
                        triggerHapticTap();
                      }}
                      className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                        hudMode === 'neural_box' ? 'bg-emerald-500 text-neutral-950 shadow-sm' : 'text-neutral-400 hover:text-white'
                      }`}
                    >
                      YOLO
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHudMode('liveness_depth');
                        triggerHapticTap();
                      }}
                      className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                        hudMode === 'liveness_depth' ? 'bg-emerald-500 text-neutral-950 shadow-sm' : 'text-neutral-400 hover:text-white'
                      }`}
                    >
                      Depth
                    </button>
                  </div>
                </div>
              </div>

              {/* MOBILE QUICK ACTION PILL WHEN CUSTOMER IS RECOGNIZED */}
              {matchedCustomer && searchState === 'customer_found' && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="lg:hidden p-3 rounded-2xl bg-gradient-to-r from-emerald-950 via-[#0e2a22] to-neutral-900 border-2 border-emerald-500/60 text-white shadow-xl flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={matchedCustomer.avatar}
                      alt=""
                      className="w-10 h-10 rounded-xl object-cover border-2 border-emerald-400 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-black truncate">{matchedCustomer.name}</p>
                        <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[8px] font-mono font-bold">VERIFIED</span>
                      </div>
                      <p className="text-[10px] text-neutral-300 font-mono truncate">
                        Simu: {matchedCustomer.phone}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileTab('pos');
                      triggerHapticTap();
                    }}
                    className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 text-neutral-950 text-xs font-black shrink-0 flex items-center gap-1 shadow-md shadow-emerald-500/30 active:scale-95 transition-all cursor-pointer"
                  >
                    <span>Fungua POS</span>
                    <ArrowRight className="w-3.5 h-3.5 stroke-[3]" />
                  </button>
                </motion.div>
              )}

              {/* PERSON IN FRONT OF CAMERA / CUSTOMER IDENTIFICATION SECTION */}
              <div className={`w-full bg-[#0c1322] p-3.5 sm:p-5 rounded-3xl border border-white/10 space-y-3 sm:space-y-4 ${
                mobileTab === 'customers' ? 'block' : 'hidden lg:block'
              }`}>
                {/* Header: Mode & Targeted Customer */}
                <div className="flex items-center justify-between pb-2 border-b border-white/10">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse" />
                    <span className="text-xs font-black text-white uppercase tracking-wider">
                      Mteja Husika Mbele ya Kaunta (Relevant Customer)
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDetectionMode(detectionMode === 'live_camera' ? 'test_profiles' : 'live_camera')}
                      className="px-2.5 py-1 rounded-xl bg-white/5 hover:bg-white/10 text-[10px] text-cyan-300 font-mono border border-white/10 flex items-center gap-1.5 transition-colors"
                    >
                      {detectionMode === 'live_camera' ? <Camera className="w-3 h-3 text-cyan-400" /> : <User className="w-3 h-3 text-emerald-400" />}
                      <span>{detectionMode === 'live_camera' ? 'Modi ya Live Camera' : 'Modi ya Demo'}</span>
                    </button>
                  </div>
                </div>

                {/* CURRENT TARGET CUSTOMER CARD (MTEJA HUSIKA) */}
                {activeSubject ? (
                  <div className={`p-3.5 rounded-2xl border transition-all ${
                    activeSubject.isRegistered
                      ? 'bg-gradient-to-r from-emerald-950/40 to-black/60 border-emerald-500/40'
                      : activeSubject.hasAccountButNoFace
                      ? 'bg-gradient-to-r from-amber-950/40 to-black/60 border-amber-500/40'
                      : 'bg-black/40 border-white/10'
                  }`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                        <div className="relative shrink-0">
                          <img
                            src={activeSubject.avatar}
                            alt={activeSubject.name}
                            className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl object-cover border-2 ${
                              activeSubject.isRegistered ? 'border-emerald-400' : 'border-amber-400'
                            }`}
                          />
                          <span className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center text-[8px] font-black ${
                            activeSubject.isRegistered ? 'bg-emerald-500 text-neutral-950' : 'bg-amber-500 text-neutral-950'
                          }`}>
                            {activeSubject.isRegistered ? '✓' : '!'}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                            <p className="text-xs sm:text-sm font-black text-white truncate">{activeSubject.name}</p>
                            <span className={`px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-mono font-bold uppercase shrink-0 ${
                              activeSubject.isRegistered
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                : activeSubject.hasAccountButNoFace
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                : 'bg-neutral-800 text-neutral-400'
                            }`}>
                              {activeSubject.isRegistered ? 'Mteja Aliyesajiliwa' : activeSubject.hasAccountButNoFace ? 'Bado Uso' : 'Mgeni'}
                            </span>
                          </div>
                          <p className="text-[11px] text-neutral-400 font-mono mt-0.5 truncate">
                            Simu: <span className="text-white font-bold">{activeSubject.phone || 'Hakuna Namba'}</span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={() => {
                            if (detectionMode === 'live_camera') {
                              executeLiveCameraSearch();
                            } else {
                              triggerFaceSearch(activeSubject);
                            }
                          }}
                          disabled={isSearchingRef.current}
                          className="flex-1 sm:flex-initial px-3.5 py-2.5 sm:py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 active:scale-95 text-neutral-950 font-black text-xs flex items-center justify-center gap-1.5 transition-all shadow-md cursor-pointer shrink-0"
                        >
                          <ScanFace className={`w-3.5 h-3.5 ${isSearchingRef.current ? 'animate-spin' : ''}`} />
                          <span>{isSearchingRef.current ? 'Inatambua...' : 'Tambua Uso Sasa'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setActiveSubject(null);
                            setMatchedCustomer(null);
                            setSearchState('idle_no_face');
                          }}
                          className="p-2 sm:p-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-rose-400 transition-colors shrink-0"
                          title="Ondoa / Badili Mteja Huyu"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {detectionMode === 'live_camera' && (
                      <div className="mt-2.5 pt-2 border-t border-white/5 flex items-center justify-between text-[11px]">
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${liveFaceDetected ? 'bg-emerald-400 animate-pulse' : 'bg-neutral-600'}`} />
                          <span className="text-neutral-300">
                            {liveFaceDetected ? '📸 Uso Upo Kwenye Lensi (Tracking Active)' : 'Kamera inasubiri uso mbele ya simu/kamera'}
                          </span>
                        </div>
                        <span className="text-[10px] text-cyan-400 font-mono">
                          {liveFaceDetected ? `Alama: ${liveConfidence}% | Umbali: ~${liveDistance}cm` : 'Mteja asimame mbele ya lenzi'}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl border border-dashed border-cyan-500/30 bg-cyan-950/20 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-2xl bg-cyan-500/20 text-cyan-400 border border-cyan-400/30 flex items-center justify-center shrink-0">
                        <ScanFace className="w-5 h-5 animate-pulse" />
                      </div>
                      <div>
                        <p className="text-xs font-black text-white">Kamera Inasubiri Mteja Husika</p>
                        <p className="text-[11px] text-neutral-400">
                          {liveFaceDetected
                            ? 'Uso umegundulika! Inachanganua kanzidata...'
                            : 'Mteja asimame mbele ya kamera, au chagua kwenye orodha hapa chini.'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsEnrollOpen(true)}
                      className="px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 font-bold text-xs flex items-center gap-1.5 shrink-0 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Sajili Mpya</span>
                    </button>
                  </div>
                )}

                {/* SEARCH & SELECT RELEVANT CUSTOMER (KUTAMBUA MTEJA HUSIKA) */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-neutral-300">
                      Chagua au Tafuta Mteja Husika Aliyepo Kaunta:
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsEnrollOpen(true)}
                      className="text-[11px] text-cyan-400 hover:text-cyan-300 font-bold flex items-center gap-1"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>+ Sajili Mteja Mpya</span>
                    </button>
                  </div>

                  {/* Search Input Bar */}
                  <div className="relative">
                    <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Tafuta mteja kwa jina au namba ya simu (mf. Baraka, Zawadi, 0754...)"
                      value={customerSearchQuery}
                      onChange={(e) => setCustomerSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-8 py-2 bg-black/60 border border-white/10 rounded-xl text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-cyan-500 transition-colors"
                    />
                    {customerSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setCustomerSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Filter Chips */}
                  <div className="flex items-center gap-1.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setCustomerFilter('all')}
                      className={`px-2.5 py-1 rounded-lg font-bold transition-colors ${
                        customerFilter === 'all'
                          ? 'bg-cyan-500 text-neutral-950 font-black'
                          : 'bg-white/5 text-neutral-400 hover:text-white'
                      }`}
                    >
                      Wote ({customers.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomerFilter('registered')}
                      className={`px-2.5 py-1 rounded-lg font-bold transition-colors ${
                        customerFilter === 'registered'
                          ? 'bg-emerald-500 text-neutral-950 font-black'
                          : 'bg-white/5 text-neutral-400 hover:text-white'
                      }`}
                    >
                      Waliosajiliwa kwa Uso ({customers.filter(c => c.isRegistered).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomerFilter('unregistered')}
                      className={`px-2.5 py-1 rounded-lg font-bold transition-colors ${
                        customerFilter === 'unregistered'
                          ? 'bg-amber-500 text-neutral-950 font-black'
                          : 'bg-white/5 text-neutral-400 hover:text-white'
                      }`}
                    >
                      Hawana Uso ({customers.filter(c => !c.isRegistered).length})
                    </button>
                    <button
                      type="button"
                      onClick={handleManualCloudFaceSync}
                      disabled={isSyncingFaces}
                      className="ml-auto px-2.5 py-1 rounded-lg font-bold bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/25 flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${isSyncingFaces ? 'animate-spin' : ''}`} />
                      <span>Sync</span>
                    </button>
                  </div>

                  {/* Customer Cards Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-52 overflow-y-auto pr-1 custom-scrollbar">
                    {customers
                      .filter(c => {
                        const q = customerSearchQuery.toLowerCase().trim();
                        const matches = !q || c.name.toLowerCase().includes(q) || c.phone.includes(q);
                        if (!matches) return false;
                        if (customerFilter === 'registered') return c.isRegistered;
                        if (customerFilter === 'unregistered') return !c.isRegistered;
                        return true;
                      })
                      .map((c) => {
                        const isSelected = activeSubject?.id === c.id;
                        const initials = (c.name || 'M').trim().slice(0, 2).toUpperCase();
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => handleSelectCustomerSubject(c)}
                            className={`p-2.5 rounded-2xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-cyan-500/20 border-cyan-400 text-white shadow-lg shadow-cyan-500/20 ring-1 ring-cyan-400'
                                : 'bg-white/5 border-white/10 text-neutral-400 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            <div
                              className={`relative w-9 h-9 rounded-xl shrink-0 border overflow-hidden bg-gradient-to-br from-cyan-600/40 to-blue-700/40 flex items-center justify-center text-[11px] font-black text-cyan-200 ${
                                isSelected ? 'border-cyan-400' : 'border-white/10'
                              }`}
                            >
                              <span>{initials}</span>
                              {c.avatar && (
                                <img
                                  src={c.avatar}
                                  alt={c.name}
                                  onError={(e) => {
                                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                                  }}
                                  className="absolute inset-0 w-full h-full object-cover"
                                />
                              )}
                            </div>
                            <div className="overflow-hidden min-w-0">
                              <p className={`text-xs font-bold truncate ${isSelected ? 'text-cyan-300' : 'text-white'}`}>
                                {c.name.split(' ')[0]} {c.name.split(' ')[1]?.[0] || ''}.
                              </p>
                              <p className="text-[9px] text-neutral-400 font-mono truncate">{c.phone}</p>
                              <p className={`text-[8px] font-mono font-bold mt-0.5 ${
                                c.isRegistered ? 'text-emerald-400' : c.hasAccountButNoFace ? 'text-amber-400' : 'text-neutral-500'
                              }`}>
                                {c.isRegistered ? '✓ Verified' : c.hasAccountButNoFace ? '⚠️ Bado Uso' : '❌ Hajajisajili'}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: UNLOCKED WAKALA SERVICES (6 COLS ON DESKTOP, VISIBLE ON PHONE WHEN POS TAB SELECTED) */}
            <div className={`lg:col-span-6 flex flex-col space-y-4 ${
              mobileTab === 'pos' ? 'flex' : 'hidden lg:flex'
            }`}>
              {/* Mobile Quick Camera Switch (Sleek, no duplicate title) */}
              <div className="lg:hidden flex items-center justify-between px-3 py-1.5 rounded-xl bg-white/5 border border-white/5 text-xs">
                <span className="text-[11px] text-neutral-400 font-medium flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>Kaunta Ipo Hewani</span>
                </span>
                <button
                  type="button"
                  onClick={() => { setMobileTab('camera'); triggerHapticTap(); }}
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-300 text-[10px] font-bold flex items-center gap-1 hover:bg-cyan-500/25 active:scale-95 transition-all cursor-pointer border border-cyan-500/20"
                >
                  <Camera className="w-3 h-3 text-cyan-400" />
                  <span>Skani Uso (Kamera)</span>
                </button>
              </div>
              {matchedCustomer && searchState === 'customer_found' ? (
                <div className="bg-[#0c1322] p-5 sm:p-6 rounded-3xl border border-emerald-500/30 shadow-xl space-y-5">
                  {/* Verified Customer Header Banner */}
                  <div className="p-3.5 sm:p-4 rounded-xl sm:rounded-2xl bg-gradient-to-r from-emerald-950/80 to-[#0e1c28] border border-emerald-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                      <img
                        src={matchedCustomer.avatar}
                        alt="Customer Photo"
                        className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl object-cover border-2 border-emerald-400 shadow-lg shadow-emerald-500/20 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 sm:gap-2">
                          <h2 className="text-sm sm:text-base font-black text-white truncate">{matchedCustomer.name}</h2>
                          <span className="p-0.5 rounded-full bg-emerald-500 text-neutral-950 shrink-0" title="NIDA Verified">
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                        </div>
                        <p className="text-[11px] sm:text-xs text-neutral-300 font-mono mt-0.5 truncate">
                          Simu: <span className="text-emerald-400 font-bold">{matchedCustomer.phone}</span>
                        </p>
                        {matchedCustomer.nidaNumber && (
                          <p className="text-[9px] sm:text-[10px] text-neutral-400 font-mono truncate">
                            NIDA: {matchedCustomer.nidaNumber}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-1.5 pt-2 sm:pt-0 border-t sm:border-t-0 border-white/5">
                      <button
                        type="button"
                        onClick={() => {
                          setMatchedCustomer(null);
                          setIsCustomerConfirmed(false);
                          setCashInIdentityConfirmed(false);
                          setSearchState('idle_no_face');
                          triggerHapticTap();
                          speak("Chagua mteja mwingine au simama mbele ya kamera.");
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-neutral-300 hover:text-white text-[10px] sm:text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer border border-white/10 shrink-0"
                      >
                        <RefreshCw className="w-3 h-3 text-cyan-400" />
                        <span>Badili Mteja</span>
                      </button>
                    </div>
                  </div>

                  {/* SERVICE SELECTION TABS */}
                  <div className="space-y-2">
                    <span className="text-[10px] sm:text-xs font-bold text-neutral-400 uppercase tracking-wider block">
                      Chagua Huduma ya Kumpatia Mteja Huyu:
                    </span>
                    <div className="grid grid-cols-5 gap-1 p-1 bg-black/40 rounded-xl sm:rounded-2xl border border-white/5">
                      <button
                        type="button"
                        onClick={() => { setActiveService('deposit'); triggerHapticTap(); }}
                        className={`py-2 px-1 rounded-lg sm:rounded-xl text-xs font-black flex flex-col items-center gap-1 transition-all cursor-pointer ${
                          activeService === 'deposit'
                            ? 'bg-emerald-500 text-neutral-950 shadow-md'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        <ArrowDownLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        <span className="text-[9px] sm:text-[10px] truncate">1. Kuweka</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => { setActiveService('withdraw'); triggerHapticTap(); }}
                        className={`py-2 px-1 rounded-lg sm:rounded-xl text-xs font-black flex flex-col items-center gap-1 transition-all cursor-pointer ${
                          activeService === 'withdraw'
                            ? 'bg-amber-500 text-neutral-950 shadow-md'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        <ArrowUpRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        <span className="text-[9px] sm:text-[10px] truncate">2. Kutoa</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => { setActiveService('airtime'); triggerHapticTap(); }}
                        className={`py-2 px-1 rounded-lg sm:rounded-xl text-xs font-black flex flex-col items-center gap-1 transition-all cursor-pointer ${
                          activeService === 'airtime'
                            ? 'bg-purple-500 text-white shadow-md'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        <span className="text-[9px] sm:text-[10px] truncate">3. Vocha</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => { setActiveService('bills'); triggerHapticTap(); }}
                        className={`py-2 px-1 rounded-lg sm:rounded-xl text-xs font-black flex flex-col items-center gap-1 transition-all cursor-pointer ${
                          activeService === 'bills'
                            ? 'bg-cyan-500 text-neutral-950 shadow-md'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        <span className="text-[9px] sm:text-[10px] truncate">4. Bili</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => { setActiveService('statement'); triggerHapticTap(); }}
                        className={`py-2 px-1 rounded-lg sm:rounded-xl text-xs font-black flex flex-col items-center gap-1 transition-all cursor-pointer ${
                          activeService === 'statement'
                            ? 'bg-white/20 text-white shadow-md'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        <span className="text-[9px] sm:text-[10px] truncate">5. Salio WhatsApp</span>
                      </button>
                    </div>
                  </div>

                  {/* SERVICE 1: KUWEKA PESA (CASH-IN: 1. KIASI -> 2. SURA -> 3. THIBITISHA -> 4. PIN) */}
                  {activeService === 'deposit' && (
                    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
                      {/* 4-STEP CASH-IN PROGRESS */}
                      <div className="grid grid-cols-4 gap-1.5 p-2 rounded-2xl bg-black/40 border border-white/5 text-[10px] font-bold text-center">
                        <div className={`py-1.5 px-1 rounded-xl ${depositAmount > 0 ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-white/5 text-neutral-400'}`}>
                          1. Weka Kiasi
                        </div>
                        <div className="py-1.5 px-1 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          2. Sura Imewekwa
                        </div>
                        <div className={`py-1.5 px-1 rounded-xl ${cashInIdentityConfirmed ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'}`}>
                          3. Thibitisha Mteja
                        </div>
                        <div className={`py-1.5 px-1 rounded-xl ${cashInIdentityConfirmed ? 'bg-emerald-500 text-neutral-950 font-black' : 'bg-white/5 text-neutral-400'}`}>
                          4. Weka PIN
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-neutral-300">
                          Hatua 1 — Kiasi cha Pesa Mteja Anachotaka Kuweka (TZS):
                        </label>
                        <input
                          type="number"
                          value={depositAmount}
                          onChange={(e) => setDepositAmount(Number(e.target.value) || 0)}
                          className="w-full bg-black/60 border border-emerald-500/40 px-4 py-3.5 rounded-2xl text-2xl font-mono font-black text-emerald-400 focus:outline-none focus:border-emerald-400"
                        />
                      </div>

                      <div className="grid grid-cols-4 gap-2">
                        {[10000, 25000, 50000, 100000].map(amt => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => { setDepositAmount(amt); triggerHapticTap(); }}
                            className="py-2 rounded-xl text-xs font-mono font-bold bg-white/5 hover:bg-white/10 border border-white/5 text-neutral-300"
                          >
                            {amt >= 1000000 ? `${amt/1000000}M` : `${amt/1000}k`}
                          </button>
                        ))}
                      </div>

                      {/* HATUA 3: THIBITISHA KAMA NDIYE YEYE */}
                      <div className={`p-4 rounded-2xl border space-y-3 ${
                        cashInIdentityConfirmed
                          ? 'bg-emerald-950/40 border-emerald-500/50'
                          : 'bg-cyan-950/30 border-cyan-500/40'
                      }`}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-3 min-w-0">
                            <img
                              src={matchedCustomer.avatar}
                              alt={matchedCustomer.name}
                              className="w-12 h-12 rounded-2xl object-cover border-2 border-emerald-400 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                                {cashInIdentityConfirmed ? '✓ Mteja Amethibitisha Ni Yeye' : 'Hatua 3 — Mteja Athibitishe Ni Yeye'}
                              </p>
                              <p className="text-sm font-black text-white truncate">{matchedCustomer.name}</p>
                              <p className="text-[11px] font-mono text-neutral-300">{matchedCustomer.phone}</p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={handleRejectCashInIdentity}
                            className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-[10px] font-bold text-neutral-200 shrink-0 cursor-pointer"
                          >
                            Siye / Skani Tena
                          </button>
                        </div>

                        {!cashInIdentityConfirmed && (
                          <button
                            type="button"
                            onClick={handleConfirmCashInIdentity}
                            disabled={depositAmount <= 0 || isProcessingAction}
                            className="w-full py-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-black text-xs flex items-center justify-center gap-2 shadow-md cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Ndiyo, Ni Mimi ({matchedCustomer.name.split(' ')[0]}) — Endelea Weka PIN</span>
                          </button>
                        )}
                      </div>

                      <div className="p-4 rounded-2xl bg-black/40 border border-white/5 space-y-2 text-xs">
                        <div className="flex justify-between text-neutral-400">
                          <span>Kamisheni Yako ya Wakala (1.2%):</span>
                          <span className="font-mono font-bold text-emerald-400">
                            +TZS {Math.round(depositAmount * 0.012).toLocaleString()}
                          </span>
                        </div>
                        <div className="flex justify-between text-neutral-400 pt-2 border-t border-white/10">
                          <span>Float Yako Baada ya Kuweka:</span>
                          <span className="font-mono font-bold text-cyan-300">
                            TZS {(floatBalance - depositAmount).toLocaleString()}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isProcessingAction || depositAmount <= 0}
                        onClick={handleExecuteDeposit}
                        className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 active:scale-98 transition-all disabled:opacity-60 cursor-pointer"
                      >
                        {isProcessingAction ? <RefreshCw className="w-5 h-5 animate-spin" /> : <KeyRound className="w-5 h-5" />}
                        <span>
                          {isProcessingAction
                            ? 'Inaweka Pesa Kwenye Akaunti...'
                            : cashInIdentityConfirmed
                            ? `Weka PIN Kumalizia TZS ${depositAmount.toLocaleString()}`
                            : `Endelea: Thibitisha & Weka PIN (TZS ${depositAmount.toLocaleString()})`}
                        </span>
                      </button>
                    </motion.div>
                  )}

                  {/* SERVICE 2: KUTOA PESA (CASH-OUT) */}
                  {activeService === 'withdraw' && (
                    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-neutral-300">
                          Kiasi cha Pesa Mteja Anachotaka Kutoa (TZS):
                        </label>
                        <input
                          type="number"
                          value={withdrawAmount}
                          onChange={(e) => setWithdrawAmount(Number(e.target.value) || 0)}
                          className="w-full bg-black/60 border border-amber-500/40 px-4 py-3.5 rounded-2xl text-2xl font-mono font-black text-amber-400 focus:outline-none focus:border-amber-400"
                        />
                      </div>

                      <div className="grid grid-cols-4 gap-2">
                        {[10000, 20000, 30000, 50000].map(amt => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => { setWithdrawAmount(amt); triggerHapticTap(); }}
                            className="py-2 rounded-xl text-xs font-mono font-bold bg-white/5 hover:bg-white/10 border border-white/5 text-neutral-300"
                          >
                            {amt/1000}k
                          </button>
                        ))}
                      </div>

                      <div className="p-4 rounded-2xl bg-black/40 border border-white/5 space-y-2 text-xs">
                        <div className="flex justify-between text-neutral-400">
                          <span>Mteja Anayetoa Pesa:</span>
                          <span className="font-bold text-white">{matchedCustomer.name}</span>
                        </div>
                        <div className="flex justify-between text-neutral-400">
                          <span>Kamisheni Yako ya Wakala (1.2%):</span>
                          <span className="font-mono font-bold text-emerald-400">
                            +TZS {Math.round(withdrawAmount * 0.012).toLocaleString()}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isProcessingAction}
                        onClick={() => handleExecuteWithdraw()}
                        className="w-full py-4 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/25 flex items-center justify-center gap-2 active:scale-98 transition-all disabled:opacity-60"
                      >
                        {isProcessingAction ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Coins className="w-5 h-5" />}
                        <span>
                          {isProcessingAction ? 'Inaidhinisha Kutoa...' : `Idhinisha Kutoa TZS ${withdrawAmount.toLocaleString()} & Mkabidhi Fedha`}
                        </span>
                      </button>
                    </motion.div>
                  )}

                  {/* SERVICE 3: NUNUA VOCHA (AIRTIME) */}
                  {activeService === 'airtime' && (
                    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-neutral-300">Mtandao:</label>
                        <div className="grid grid-cols-4 gap-2">
                          {(['Vodacom', 'Tigo', 'Airtel', 'Halotel'] as const).map(net => (
                            <button
                              key={net}
                              type="button"
                              onClick={() => setAirtimeNetwork(net)}
                              className={`py-2 px-1 rounded-xl text-xs font-black border transition-all ${
                                airtimeNetwork === net
                                  ? 'bg-purple-500/20 border-purple-400 text-purple-300'
                                  : 'bg-white/5 border-white/5 text-neutral-400 hover:text-white'
                              }`}
                            >
                              {net}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-neutral-300">Kiasi cha Vocha (TZS):</label>
                        <input
                          type="number"
                          value={airtimeAmount}
                          onChange={(e) => setAirtimeAmount(Number(e.target.value) || 0)}
                          className="w-full bg-black/60 border border-purple-500/40 px-4 py-3 rounded-2xl font-mono text-xl font-black text-purple-300"
                        />
                      </div>

                      <div className="grid grid-cols-4 gap-2">
                        {[1000, 2000, 5000, 10000].map(amt => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setAirtimeAmount(amt)}
                            className="py-1.5 rounded-xl text-xs font-mono font-bold bg-white/5 hover:bg-white/10 text-neutral-300"
                          >
                            {amt/1000}k
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        disabled={isProcessingAction}
                        onClick={handleExecuteAirtime}
                        className="w-full py-4 rounded-2xl bg-purple-600 hover:bg-purple-500 text-white font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-98 transition-all disabled:opacity-60"
                      >
                        <Smartphone className="w-5 h-5" />
                        <span>Nunua Vocha ya TZS {airtimeAmount.toLocaleString()} kwa Akaunti ya Mteja</span>
                      </button>
                    </motion.div>
                  )}

                  {/* SERVICE 4: LIPA BILI (LUKU / MAJI / AZAMTV) */}
                  {activeService === 'bills' && (
                    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => setBillType('luku')}
                          className={`p-3 rounded-2xl border text-center transition-all ${
                            billType === 'luku' ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300 font-bold' : 'bg-white/5 border-white/5 text-neutral-400'
                          }`}
                        >
                          <Zap className="w-5 h-5 mx-auto mb-1 text-cyan-400" />
                          <span className="text-xs block">LUKU Umeme</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setBillType('daway')}
                          className={`p-3 rounded-2xl border text-center transition-all ${
                            billType === 'daway' ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300 font-bold' : 'bg-white/5 border-white/5 text-neutral-400'
                          }`}
                        >
                          <Droplets className="w-5 h-5 mx-auto mb-1 text-blue-400" />
                          <span className="text-xs block">DAWASCO Maji</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setBillType('azam')}
                          className={`p-3 rounded-2xl border text-center transition-all ${
                            billType === 'azam' ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300 font-bold' : 'bg-white/5 border-white/5 text-neutral-400'
                          }`}
                        >
                          <Tv className="w-5 h-5 mx-auto mb-1 text-amber-400" />
                          <span className="text-xs block">Azam TV</span>
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-neutral-300">
                          {billType === 'luku' ? 'Namba ya Mita ya LUKU:' : billType === 'daway' ? 'Namba ya Akaunti ya Maji:' : 'Namba ya Smartcard:'}
                        </label>
                        <input
                          type="text"
                          value={billMeterNumber}
                          onChange={(e) => setBillMeterNumber(e.target.value)}
                          className="w-full bg-black/60 border border-cyan-500/30 px-4 py-2.5 rounded-2xl font-mono text-sm text-cyan-300"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-neutral-300">Kiasi cha Bili (TZS):</label>
                        <input
                          type="number"
                          value={billAmount}
                          onChange={(e) => setBillAmount(Number(e.target.value) || 0)}
                          className="w-full bg-black/60 border border-cyan-500/30 px-4 py-2.5 rounded-2xl font-mono text-lg font-bold text-cyan-300"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={isProcessingAction}
                        onClick={handleExecuteBill}
                        className="w-full py-4 rounded-2xl bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-98 transition-all disabled:opacity-60"
                      >
                        <Zap className="w-5 h-5" />
                        <span>Lipia Bili ya TZS {billAmount.toLocaleString()} kwa Uso wa Mteja</span>
                      </button>
                    </motion.div>
                  )}

                  {/* SERVICE 5: TUMA SALIO KWA WHATSAPP YA MTEJA PEKEE */}
                  {activeService === 'statement' && (
                    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
                      <div className="p-4 rounded-2xl bg-black/50 border border-white/5 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-neutral-400">Jina la Akaunti:</span>
                          <span className="text-xs font-bold text-white">{matchedCustomer.name}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-neutral-400">Namba ya Simu:</span>
                          <span className="text-xs font-mono text-cyan-300">{matchedCustomer.phone}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-neutral-400">Ufunguo wa Bayometriki:</span>
                          <span className="text-[10px] font-mono text-neutral-300">{matchedCustomer.faceEmbeddingId}</span>
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-200 leading-relaxed">
                        Kwa usalama wa mteja, wakala na kaunta za POS hazionyeshi salio la mteja. Bofya hapa chini kutuma salio na linki salama moja kwa moja kwenye WhatsApp ya mteja.
                      </div>

                      <button
                        type="button"
                        disabled={isSendingBalanceWa}
                        onClick={() => handleSendBalanceWhatsApp(matchedCustomer)}
                        className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-60 text-neutral-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        <span>{isSendingBalanceWa ? 'Inatuma WhatsApp...' : 'Tuma Taarifa ya Salio kwa WhatsApp ya Mteja'}</span>
                      </button>
                    </motion.div>
                  )}

                  {/* Complete & Service Next Customer */}
                  <button
                    type="button"
                    onClick={() => {
                      setMatchedCustomer(null);
                      setIsCustomerConfirmed(false);
                      setSearchState('idle_no_face');
                      speak("Huduma imekamilika. Mfumo upo tayari kwa mteja mwingine.");
                    }}
                    className="w-full py-3 rounded-2xl bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white text-xs font-bold transition-all"
                  >
                    Kamilisha Muamala & Hudumia Mteja Mwingine
                  </button>
                </div>
              ) : searchState === 'unregistered' ? (
                  <div className="bg-[#0c1322] p-5 sm:p-6 rounded-3xl border-2 border-amber-500/50 shadow-2xl space-y-5">
                    <div className="text-center space-y-2">
                      <div className="w-14 h-14 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/40 mx-auto flex items-center justify-center shadow-lg shadow-amber-500/20">
                        <UserX className="w-7 h-7" />
                      </div>
                      <div>
                        <span className="px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-mono font-bold uppercase border border-amber-500/40">
                          {activeSubject?.hasAccountButNoFace ? 'Akaunti Ipo, Bado Hajaweka Uso' : 'Sura Haipo Kwenye Mfumo'}
                        </span>
                        <h3 className="text-xl font-black text-white mt-1">
                          {activeSubject?.hasAccountButNoFace ? 'HUJAWEKA USO BADO!' : 'SURA HII HAIJASAJILIWA!'}
                        </h3>
                        <p className="text-xs text-neutral-300 mt-1 max-w-sm mx-auto">
                          Mfumo umegundua sura mbele ya kamera lakini haijasajiliwa kwenye PapoPay. Mteja hawezi kuweka au kutoa pesa hadi asajiliwe.
                        </p>
                      </div>
                    </div>

                    {/* IN-PLACE RAPID REGISTRATION FORM */}
                    <form onSubmit={handleQuickEnrollSubmit} className="p-4 rounded-2xl bg-black/60 border border-amber-500/30 space-y-3.5 text-left">
                      <div className="flex items-center gap-3 pb-3 border-b border-white/10">
                        <div className="relative w-14 h-14 rounded-2xl overflow-hidden border-2 border-amber-400 shrink-0 bg-neutral-900">
                          <img
                            src={captureCurrentFrame()}
                            alt="Face Frame"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-amber-500/10 pointer-events-none" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-white">Usajili wa Haraka wa Uso</p>
                          <p className="text-[10px] text-amber-300 font-mono">Picha itanaswa mara moja toka kwenye video</p>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-bold text-neutral-300">Jina Kamili la Mteja:</label>
                        <input
                          type="text"
                          placeholder="mf. Juma Hamisi Bakari"
                          value={quickEnrollName}
                          onChange={(e) => setQuickEnrollName(e.target.value)}
                          className="w-full bg-black/50 border border-white/15 px-3.5 py-2.5 rounded-xl text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400"
                          required
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-bold text-neutral-300">Namba ya Simu ya Mteja:</label>
                        <input
                          type="tel"
                          placeholder="mf. 0754 123 456"
                          value={quickEnrollPhone}
                          onChange={(e) => setQuickEnrollPhone(e.target.value)}
                          className="w-full bg-black/50 border border-white/15 px-3.5 py-2.5 rounded-xl text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400 font-mono"
                          required
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-bold text-neutral-300">Namba ya NIDA (Hiari):</label>
                        <input
                          type="text"
                          placeholder="mf. 19950815-44210-00012-77"
                          value={quickEnrollNida}
                          onChange={(e) => setQuickEnrollNida(e.target.value)}
                          className="w-full bg-black/50 border border-white/15 px-3.5 py-2.5 rounded-xl text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400 font-mono"
                        />
                      </div>

                      {/* Submit Quick Enroll */}
                      <button
                        type="submit"
                        disabled={isQuickEnrolling}
                        className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer disabled:opacity-60"
                      >
                        {isQuickEnrolling ? <RefreshCw className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                        <span>{isQuickEnrolling ? 'Inasajili Uso Kwenye Mfumo...' : '📸 Nasa Uso & Sajili Mara Moja'}</span>
                      </button>
                    </form>

                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => setIsEnrollOpen(true)}
                        className="text-xs text-cyan-400 hover:text-cyan-300 font-bold underline cursor-pointer"
                      >
                        Au Fungua Fomu Kamili ya Usajili
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSearchState('idle_no_face');
                        }}
                        className="text-xs text-neutral-400 hover:text-white cursor-pointer"
                      >
                        Rudi Kusubiri Mteja
                      </button>
                    </div>
                  </div>
                ) : (
                  /* POS KAUNTA HUB: INSTANT CUSTOMER QUEUE, DIRECT PHONE DEPOSIT & BIOMETRIC SCAN */
                  <div className="bg-[#0c1322] p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-white/10 shadow-xl space-y-4">
                    {/* Header */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/10">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                          <h3 className="text-sm sm:text-base font-black text-white">Kaunta ya POS - Hudumia Mteja</h3>
                        </div>
                        <p className="text-[11px] text-neutral-400 mt-0.5">
                          Chagua mteja aliyepo kaunta, weka pesa kwa namba ya simu, au tumia utambuzi wa uso
                        </p>
                      </div>

                      {/* Standby Action Switcher Tabs */}
                      <div className="flex items-center gap-1 p-1 bg-black/50 rounded-xl border border-white/10 shrink-0 self-start sm:self-auto">
                        <button
                          type="button"
                          onClick={() => { setPosStandbyTab('queue'); triggerHapticTap(); }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                            posStandbyTab === 'queue'
                              ? 'bg-emerald-500 text-neutral-950 font-black shadow-md'
                              : 'text-neutral-400 hover:text-white'
                          }`}
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>Wateja Kaunta</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => { setPosStandbyTab('direct_phone'); triggerHapticTap(); }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                            posStandbyTab === 'direct_phone'
                              ? 'bg-cyan-500 text-neutral-950 font-black shadow-md'
                              : 'text-neutral-400 hover:text-white'
                          }`}
                        >
                          <Smartphone className="w-3.5 h-3.5" />
                          <span>Weka kwa Simu</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => { setPosStandbyTab('scan'); triggerHapticTap(); }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                            posStandbyTab === 'scan'
                              ? 'bg-purple-500 text-white font-black shadow-md'
                              : 'text-neutral-400 hover:text-white'
                          }`}
                        >
                          <ScanFace className="w-3.5 h-3.5" />
                          <span>Scan Uso</span>
                        </button>
                      </div>
                    </div>

                    {/* TAB 1: COUNTER QUEUE & SEARCH */}
                    {posStandbyTab === 'queue' && (
                      <div className="space-y-3">
                        {/* Search Input Bar */}
                        <div className="relative">
                          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Tafuta mteja kwa jina au namba ya simu (mf. Baraka, 0754...)"
                            value={posSearchQuery}
                            onChange={(e) => setPosSearchQuery(e.target.value)}
                            className="w-full pl-9 pr-8 py-2.5 bg-black/60 border border-white/15 rounded-xl text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-emerald-400 transition-colors"
                          />
                          {posSearchQuery && (
                            <button
                              type="button"
                              onClick={() => setPosSearchQuery('')}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {/* Customer Cards List with Instant Deposit / Withdraw Buttons */}
                        <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1 custom-scrollbar">
                          {customers
                            .filter(c => {
                              const q = posSearchQuery.toLowerCase().trim();
                              return !q || c.name.toLowerCase().includes(q) || c.phone.includes(q);
                            })
                            .map((c) => (
                              <div
                                key={c.id}
                                className="p-3 rounded-2xl bg-black/40 border border-white/10 hover:border-emerald-500/40 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="relative shrink-0">
                                    <img
                                      src={c.avatar}
                                      alt={c.name}
                                      className="w-11 h-11 rounded-xl object-cover border border-white/15"
                                    />
                                    <span className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-black ${
                                      c.isRegistered ? 'bg-emerald-500 text-neutral-950' : 'bg-amber-500 text-neutral-950'
                                    }`}>
                                      {c.isRegistered ? '✓' : '!'}
                                    </span>
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <p className="text-xs font-bold text-white truncate">{c.name}</p>
                                      <span className={`px-1.5 py-0.5 rounded text-[8px] font-mono font-bold uppercase shrink-0 ${
                                        c.isRegistered
                                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                          : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                      }`}>
                                        {c.isRegistered ? 'Verified' : 'Bado Uso'}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-neutral-400 font-mono mt-0.5">
                                      Simu: <span className="text-white font-semibold">{c.phone}</span>
                                    </p>
                                  </div>
                                </div>

                                {/* Instant 1-Tap Action Buttons */}
                                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                                  <button
                                    type="button"
                                    onClick={() => handleSelectCustomerSubject(c, 'deposit')}
                                    className="px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500 text-emerald-300 hover:text-neutral-950 border border-emerald-500/40 text-xs font-black transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer shadow-sm"
                                  >
                                    <ArrowDownLeft className="w-3.5 h-3.5" />
                                    <span>💰 Weka Pesa</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleSelectCustomerSubject(c, 'withdraw')}
                                    className="px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500 text-amber-300 hover:text-neutral-950 border border-amber-500/40 text-xs font-black transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer shadow-sm"
                                  >
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                    <span>💵 Toa Pesa</span>
                                  </button>
                                </div>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}

                    {/* TAB 2: DIRECT PHONE CASH-IN */}
                    {posStandbyTab === 'direct_phone' && (
                      <div className="space-y-4 p-2 sm:p-3 bg-black/40 rounded-2xl border border-cyan-500/20">
                        <div className="flex items-center gap-2 text-cyan-300 text-xs font-bold">
                          <Smartphone className="w-4 h-4 text-cyan-400" />
                          <span>Kuweka Pesa Moja kwa Moja kwa Namba ya Simu (Cash-In)</span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-neutral-300">Namba ya Simu ya Mteja:</label>
                            <input
                              type="tel"
                              value={directPhone}
                              onChange={(e) => setDirectPhone(e.target.value)}
                              placeholder="0754 123 456"
                              className="w-full bg-black/60 border border-white/15 px-3 py-2.5 rounded-xl text-xs text-white font-mono placeholder-neutral-500 focus:outline-none focus:border-cyan-400"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-neutral-300">Jina la Mteja (Hiari):</label>
                            <input
                              type="text"
                              value={directCustomerName}
                              onChange={(e) => setDirectCustomerName(e.target.value)}
                              placeholder="mf. Juma Hamisi"
                              className="w-full bg-black/60 border border-white/15 px-3 py-2.5 rounded-xl text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-cyan-400"
                            />
                          </div>
                        </div>

                        {/* Amount */}
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-bold text-neutral-300">Kiasi cha Kuweka (TZS):</label>
                          <input
                            type="number"
                            value={directPhoneAmount}
                            onChange={(e) => setDirectPhoneAmount(Number(e.target.value) || 0)}
                            className="w-full bg-black/60 border border-emerald-500/40 px-3.5 py-2.5 rounded-xl text-xl font-mono font-black text-emerald-400 focus:outline-none focus:border-emerald-400"
                          />
                        </div>

                        {/* Quick Presets */}
                        <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
                          {[10000, 25000, 50000, 100000, 200000, 500000].map(amt => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => { setDirectPhoneAmount(amt); triggerHapticTap(); }}
                              className={`py-1.5 rounded-xl text-xs font-mono font-bold transition-all ${
                                directPhoneAmount === amt
                                  ? 'bg-emerald-500 text-neutral-950'
                                  : 'bg-white/5 hover:bg-white/10 text-neutral-300'
                              }`}
                            >
                              {amt >= 1000000 ? `${amt/1000000}M` : `${amt/1000}k`}
                            </button>
                          ))}
                        </div>

                        {/* Breakdown */}
                        <div className="p-3 rounded-xl bg-black/50 border border-white/10 space-y-1.5 text-xs">
                          <div className="flex justify-between text-neutral-400">
                            <span>Kamisheni Yako (1.2%):</span>
                            <span className="font-mono font-bold text-emerald-400">
                              +TZS {Math.round(directPhoneAmount * 0.012).toLocaleString()}
                            </span>
                          </div>
                          <div className="flex justify-between text-neutral-400">
                            <span>Float ya Wakala Itakayobaki:</span>
                            <span className="font-mono font-bold text-cyan-300">
                              TZS {(floatBalance - directPhoneAmount).toLocaleString()}
                            </span>
                          </div>
                        </div>

                        {/* Submit */}
                        <button
                          type="button"
                          disabled={isProcessingAction}
                          onClick={handleExecuteDirectPhoneDeposit}
                          className="w-full py-3.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 active:scale-98 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {isProcessingAction ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Banknote className="w-4 h-4" />}
                          <span>{isProcessingAction ? 'Inaweka Pesa...' : `Weka TZS ${directPhoneAmount.toLocaleString()} kwa Namba ya Simu`}</span>
                        </button>
                      </div>
                    )}

                    {/* TAB 3: CASH-IN & BIOMETRIC FACE SCAN */}
                    {posStandbyTab === 'scan' && (
                      <div className="space-y-4 py-2">
                        {/* Quick Amount-First Cash-In Card */}
                        <div className="p-4 rounded-2xl bg-black/50 border border-emerald-500/30 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-emerald-300 uppercase tracking-wider">
                              Weka Pesa (Cash-In): 1. Kiasi → 2. Sura → 3. Thibitisha → 4. PIN
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-bold text-neutral-300">
                              Hatua 1 — Wakala Weka Kiasi cha Kuweka (TZS):
                            </label>
                            <input
                              type="number"
                              value={depositAmount || ''}
                              onChange={(e) => setDepositAmount(Number(e.target.value) || 0)}
                              placeholder="Weka kiasi (mf. 50000)"
                              className="w-full bg-black/70 border border-emerald-500/40 px-3.5 py-2.5 rounded-xl text-xl font-mono font-black text-emerald-400 focus:outline-none focus:border-emerald-400"
                            />
                          </div>
                          <div className="grid grid-cols-4 gap-1.5">
                            {[10000, 25000, 50000, 100000].map(amt => (
                              <button
                                key={amt}
                                type="button"
                                onClick={() => { setDepositAmount(amt); triggerHapticTap(); }}
                                className={`py-1.5 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                                  depositAmount === amt
                                    ? 'bg-emerald-500 text-neutral-950 font-black'
                                    : 'bg-white/5 hover:bg-white/10 text-neutral-300'
                                }`}
                              >
                                {amt / 1000}k
                              </button>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={handleStartStandbyCashInScan}
                            disabled={isSearchingRef.current || depositAmount <= 0}
                            className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 disabled:opacity-50 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 cursor-pointer transition-all"
                          >
                            <ScanFace className="w-4 h-4" />
                            <span>Endelea: Mteja Aweke Sura (TZS {depositAmount.toLocaleString()})</span>
                          </button>
                        </div>

                        <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full">
                          <button
                            type="button"
                            onClick={executeLiveCameraSearch}
                            disabled={isSearchingRef.current}
                            className="w-full sm:flex-1 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-cyan-500/20 flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-98"
                          >
                            <RefreshCw className={`w-4 h-4 ${isSearchingRef.current ? 'animate-spin' : ''}`} />
                            <span>{isSearchingRef.current ? 'Inachanganua...' : 'Skani Uso Pekee'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setDetectionMode('test_profiles');
                              triggerFaceSearch(activeSubject);
                            }}
                            className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs cursor-pointer transition-colors"
                          >
                            Demo Profiles
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              }
            </div>
          </div>
        )}

        {/* TAB: PANEL YA WAKALA WA KAWAIDA (STREET / KIOSK SMART AGENT) */}
        {(portalMode === 'wakala_kawaida' && mobileTab !== 'ledger') && (
          <div className="mt-4 sm:mt-6 space-y-4 sm:space-y-6">
            {/* WAKALA WA KAWAIDA BADGES & BANNER */}
            <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-[#0d1f2d] via-[#091522] to-[#141d2f] border border-cyan-500/30 shadow-xl space-y-3">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-neutral-950 font-black shadow-lg shadow-cyan-500/20 shrink-0">
                    <Smartphone className="w-6 h-6 text-white" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-[10px] font-mono font-bold uppercase tracking-wider">
                        Wakala wa Kawaida (Street & Kiosk)
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold">
                        Online • TZS {floatBalance.toLocaleString()} Float
                      </span>
                    </div>
                    <h2 className="text-lg sm:text-xl font-black text-white mt-0.5">
                      Kituo cha Wakala wa Mtaani — PapoPay Biometrics
                    </h2>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsPalmEnrollOpen(true);
                      triggerHapticTap();
                    }}
                    className="px-3.5 py-2.5 rounded-2xl bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/40 text-teal-200 font-black text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <Hand className="w-4 h-4 text-teal-300" />
                    <span>+ Sajili Kiganja (Palm)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsNewCustomerModalOpen(true);
                      triggerHapticTap();
                    }}
                    className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-neutral-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-95 transition-all cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>+ Sajili Mteja Mpya kwa Uso</span>
                  </button>
                </div>
              </div>

              {/* 5 KEY PROMISES BADGES REQUIRED BY USER */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 pt-2 border-t border-white/10 text-[11px]">
                <div className="p-2 rounded-xl bg-white/5 border border-white/5 flex items-center gap-2">
                  <ScanFace className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span className="text-neutral-200 font-medium">AI Face &amp; Palm Pay (Uso / Kiganja)</span>
                </div>
                <div className="p-2 rounded-xl bg-white/5 border border-white/5 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-neutral-200 font-medium">Hahitaji simu wala kadi (Uso au Kiganja)</span>
                </div>
                <div className="p-2 rounded-xl bg-white/5 border border-white/5 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="text-neutral-200 font-medium">Bayometriki ya mteja na PIN ufunguo salama</span>
                </div>
                <div className="p-2 rounded-xl bg-white/5 border border-white/5 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-purple-400 shrink-0" />
                  <span className="text-neutral-200 font-medium">Salama 100% (Akaunti inalingana na mteja)</span>
                </div>
                <div className="p-2 rounded-xl bg-white/5 border border-white/5 flex items-center gap-2 col-span-2 sm:col-span-1">
                  <Receipt className="w-4 h-4 text-teal-400 shrink-0" />
                  <span className="text-neutral-200 font-medium">Risiti za kielektroniki (EFD Digital)</span>
                </div>
              </div>
            </div>

            {/* TWO-COLUMN WORKFLOW: LEFT CAMERA SCANNER / RIGHT CUSTOMER PROFILE & CASH OPS */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
              {/* LEFT: COMPACT MOBILE-FIRST CAMERA HUD */}
              <div className="lg:col-span-5 flex flex-col space-y-4">
                <div className={`relative w-full aspect-[4/3] rounded-3xl overflow-hidden border-4 ${biometricMode === 'palm' ? 'border-teal-400/50' : 'border-cyan-500/40'} bg-black flex items-center justify-center shadow-2xl shadow-cyan-950/60`}>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className={`absolute inset-0 w-full h-full object-cover ${cameraFacing === 'user' ? 'scale-x-[-1]' : ''}`}
                  />

                  {/* Face or Palm Mesh Tracker */}
                  {biometricMode === 'palm' ? (
                    <BiometricPalmCanvas
                      videoRef={videoRef}
                      onPalmTracked={handlePalmTracked}
                      mirrored={cameraFacing === 'user'}
                      phase={
                        searchState === 'unregistered'
                          ? 'unregistered'
                          : searchState === 'customer_found'
                          ? 'success'
                          : searchState === 'searching_db'
                          ? 'verifying'
                          : 'align_center'
                      }
                      isUnregistered={searchState === 'unregistered'}
                      hudMode={hudMode}
                      palmConfidence={searchState === 'customer_found' ? (matchedCustomer?.matchConfidence ?? liveConfidence) : liveConfidence}
                      lightingQuality={liveLux}
                      distanceCm={liveDistance}
                      showCornerStats={false}
                    />
                  ) : (
                    <BiometricFaceCanvas
                      videoRef={videoRef}
                      onFaceTracked={handleFaceTracked}
                      mirrored={cameraFacing === 'user'}
                      phase={
                        searchState === 'unregistered'
                          ? 'unregistered'
                          : searchState === 'customer_found'
                          ? 'success'
                          : searchState === 'searching_db'
                          ? 'verifying'
                          : 'align_center'
                      }
                      isUnregistered={searchState === 'unregistered'}
                      hudMode={hudMode}
                      faceConfidence={searchState === 'customer_found' ? (matchedCustomer?.matchConfidence ?? liveConfidence) : liveConfidence}
                      lightingQuality={liveLux}
                      distanceCm={liveDistance}
                      headYaw={liveYaw}
                    />
                  )}

                  {/* Top Bar on Camera */}
                  <div className="absolute top-3 inset-x-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
                    <div className="pointer-events-auto flex items-center bg-black/75 p-0.5 rounded-full border border-white/15 text-[10px]">
                      <button
                        type="button"
                        onClick={() => switchBiometricMode('face')}
                        className={`px-2.5 py-1 rounded-full font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                          biometricMode === 'face' ? 'bg-cyan-500 text-neutral-950' : 'text-neutral-300'
                        }`}
                      >
                        <ScanFace className="w-3 h-3" />
                        <span>Uso</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => switchBiometricMode('palm')}
                        className={`px-2.5 py-1 rounded-full font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                          biometricMode === 'palm' ? 'bg-teal-400 text-neutral-950' : 'text-neutral-300'
                        }`}
                      >
                        <Hand className="w-3 h-3" />
                        <span>Kiganja (Palm)</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={toggleCameraFacing}
                      className="pointer-events-auto p-2 rounded-full bg-black/70 hover:bg-black/90 border border-white/20 text-white transition-all shadow-lg cursor-pointer"
                      title="Badilisha Kamera ya Mbele/Nyuma"
                    >
                      <SwitchCamera className="w-4 h-4 text-cyan-400" />
                    </button>
                  </div>

                  {/* Bottom Scan Overlay */}
                  <div className="absolute bottom-3 inset-x-3 z-20 pointer-events-none">
                    <div className="p-2.5 rounded-2xl bg-black/80 backdrop-blur-md border border-white/10 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {biometricMode === 'palm' ? (
                          <Hand className="w-4 h-4 text-teal-400" />
                        ) : (
                          <ScanFace className="w-4 h-4 text-cyan-400" />
                        )}
                        <span className="text-[11px] font-mono text-white">
                          {searchState === 'customer_found' ? (
                            <span className="text-emerald-400 font-bold">
                              {biometricMode === 'palm' ? 'Kiganja Kimetambuliwa:' : 'Uso Umetambuliwa:'}{' '}
                              {(matchedCustomer?.matchConfidence ?? liveConfidence).toFixed(1)}% Match
                            </span>
                          ) : searchState === 'searching_db' ? (
                            <span className="text-cyan-300 animate-pulse">
                              {biometricMode === 'palm'
                                ? 'Inachakata kiganja kwenye Palm Pay...'
                                : 'Inachakata uso kwenye kanzidata...'}
                            </span>
                          ) : (
                            <span className="text-neutral-300">
                              {biometricMode === 'palm'
                                ? 'Onyesha upande wa ndani wa kiganja'
                                : 'Elekeza kamera kwenye uso wa mteja'}
                            </span>
                          )}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-neutral-300">
                        {liveFaceDetected
                          ? `${biometricMode === 'palm' ? 'Kiganja Kipo' : 'Uso Upo'} (${Math.round(liveConfidence)}%) ✓`
                          : biometricMode === 'palm'
                          ? 'Subiri Kiganja...'
                          : 'Subiri Uso...'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* SCANNER CONTROLS FOR WAKALA */}
                <div className="p-3.5 rounded-2xl bg-[#0c1424] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center bg-black/40 p-1 rounded-xl border border-white/10 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setDetectionMode('live_camera');
                          setSearchState('idle_no_face');
                          setMatchedCustomer(null);
                          setIsCustomerConfirmed(false);
                          speak("Kamera ya Wakala imewashwa. Simamisha mteja mbele ya kamera.");
                        }}
                        className={`px-3 py-1.5 rounded-lg font-bold text-xs cursor-pointer transition-all ${
                          detectionMode === 'live_camera'
                            ? 'bg-cyan-500 text-neutral-950 font-black'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        Live Camera
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDetectionMode('test_profiles');
                          triggerFaceSearch(activeSubject);
                        }}
                        className={`px-3 py-1.5 rounded-lg font-bold text-xs cursor-pointer transition-all ${
                          detectionMode === 'test_profiles'
                            ? 'bg-emerald-500 text-neutral-950 font-black'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        Demo Mteja
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (detectionMode === 'live_camera') {
                          executeLiveCameraSearch();
                        } else {
                          triggerFaceSearch(activeSubject);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Skani Upya</span>
                    </button>
                  </div>

                  {/* SYNCED REGISTERED CUSTOMERS + DEMO SELECTOR */}
                  {(() => {
                    const realEnrolled = customers.filter((c) => c.source !== 'demo' && c.isRegistered);
                    const displayList =
                      realEnrolled.length > 0 ? realEnrolled.slice(0, 6) : customers.slice(0, 3);
                    return (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] uppercase font-bold text-neutral-400 tracking-wider">
                            {realEnrolled.length > 0
                              ? `Wateja Waliosajiliwa Uso (${realEnrolled.length} Mfumoni):`
                              : 'Wateja wa Mfano (Demo Biometric Profiles):'}
                          </span>
                          <button
                            type="button"
                            onClick={handleManualCloudFaceSync}
                            disabled={isSyncingFaces}
                            className="px-2 py-0.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <RefreshCw className={`w-2.5 h-2.5 ${isSyncingFaces ? 'animate-spin' : ''}`} />
                            <span>{isSyncingFaces ? 'Inasawazisha...' : 'Sync Sasa'}</span>
                          </button>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {displayList.map((cust) => {
                            const initials = (cust.name || 'M').trim().slice(0, 2).toUpperCase();
                            return (
                              <button
                                key={cust.id}
                                type="button"
                                onClick={() => {
                                  setDetectionMode('test_profiles');
                                  setActiveSubject(cust);
                                  triggerFaceSearch(cust);
                                }}
                                className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                                  matchedCustomer?.id === cust.id
                                    ? 'bg-cyan-500/20 border-cyan-400 text-white'
                                    : 'bg-white/5 border-white/5 text-neutral-300 hover:bg-white/10'
                                }`}
                              >
                                <div className="flex items-center gap-1.5">
                                  <div className="relative w-5 h-5 rounded-full overflow-hidden shrink-0 bg-gradient-to-br from-cyan-600/50 to-blue-700/50 flex items-center justify-center text-[8px] font-black text-cyan-100">
                                    <span>{initials}</span>
                                    {cust.avatar && (
                                      <img
                                        src={cust.avatar}
                                        alt={cust.name}
                                        onError={(e) => {
                                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                                        }}
                                        className="absolute inset-0 w-full h-full object-cover"
                                      />
                                    )}
                                  </div>
                                  <span className="text-xs font-bold truncate">{cust.name.split(' ')[0]}</span>
                                </div>
                                <p className="text-[9px] font-mono text-cyan-300 mt-0.5 truncate">
                                  {cust.isRegistered ? '✓ FacePay Tayari' : 'Bado Uso'}
                                </p>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* RIGHT: MATCHED CUSTOMER WALLET & CASH OPERATIONS (KUWEKA & KUTOA PESA) */}
              <div className="lg:col-span-7 flex flex-col space-y-4">
                {!matchedCustomer ? (
                  /* EMPTY OR UNREGISTERED STATE - PROMPT TO SCAN OR REGISTER */
                  <div className="p-8 rounded-3xl bg-[#0c1424] border border-white/10 flex flex-col items-center justify-center text-center space-y-4 min-h-[380px]">
                    <div className="relative">
                      <div className={`w-20 h-20 rounded-3xl border-2 border-dashed flex items-center justify-center ${
                        searchState === 'unregistered'
                          ? 'bg-amber-500/15 border-amber-400/50 text-amber-400'
                          : 'bg-cyan-500/10 border-cyan-500/40 text-cyan-400'
                      }`}>
                        {searchState === 'unregistered' ? (
                          <UserX className="w-10 h-10" />
                        ) : (
                          <ScanFace className="w-10 h-10 animate-pulse" />
                        )}
                      </div>
                      <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-amber-500 text-neutral-950 flex items-center justify-center text-xs font-black">
                        !
                      </span>
                    </div>

                    <div className="max-w-md space-y-1.5">
                      <h3 className="text-base font-bold text-white">
                        {searchState === 'unregistered'
                          ? 'Sura Haijatambuliwa Kwenye Mfumo'
                          : 'Elekeza Kamera Kwenye Uso wa Mteja'}
                      </h3>
                      <p className="text-xs text-neutral-400 leading-relaxed">
                        {searchState === 'unregistered'
                          ? 'Ikiwa mteja huyu tayari alisajiliwa (mf. kwenye simu au WhatsApp), hakikisha mwanga unatosha kisha bofya Skani Tena au Sync Sasa. Kama ni mgeni, msajili sasa.'
                          : 'Mteja hahitaji kubeba kadi wala simu! Mfumo wa AI Face Biometrics utamtambua moja kwa moja na kufungua pochi yake ya PapoPay.'}
                      </p>
                    </div>

                    <div className="w-full max-w-md p-4 rounded-2xl bg-black/50 border border-emerald-500/30 space-y-2.5 text-left">
                      <label className="text-[11px] font-bold text-emerald-300 block">
                        Kuweka Pesa (Cash-In): 1. Weka Kiasi → 2. Mteja Aweke Sura
                      </label>
                      <input
                        type="number"
                        value={depositAmount || ''}
                        onChange={(e) => setDepositAmount(Number(e.target.value) || 0)}
                        placeholder="Weka kiasi (TZS)"
                        className="w-full bg-black/70 border border-emerald-500/40 px-3.5 py-2.5 rounded-xl text-lg font-mono font-black text-emerald-400 focus:outline-none focus:border-emerald-400"
                      />
                      <div className="grid grid-cols-4 gap-1.5">
                        {[10000, 25000, 50000, 100000].map(amt => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => { setDepositAmount(amt); triggerHapticTap(); }}
                            className={`py-1 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${
                              depositAmount === amt
                                ? 'bg-emerald-500 text-neutral-950 font-black'
                                : 'bg-white/5 hover:bg-white/10 text-neutral-300'
                            }`}
                          >
                            {amt / 1000}k
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={handleStartStandbyCashInScan}
                        disabled={depositAmount <= 0}
                        className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 disabled:opacity-50 text-neutral-950 font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <ScanFace className="w-4 h-4" />
                        <span>Endelea: Mteja Aweke Sura (TZS {depositAmount.toLocaleString()})</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setDetectionMode('live_camera');
                          executeLiveCameraSearch();
                        }}
                        className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-bold text-xs flex items-center gap-2 cursor-pointer shadow-lg shadow-cyan-500/20"
                      >
                        <Camera className="w-4 h-4" />
                        <span>{searchState === 'unregistered' ? 'Skani Uso Tena Sasa' : 'Skani Uso wa Mteja Sasa'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsNewCustomerModalOpen(true);
                        }}
                        className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs flex items-center gap-2 cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4 text-emerald-400" />
                        <span>Sajili Mteja Mpya kwa Uso</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  /* VERIFIED CUSTOMER PROFILE & FINANCIAL OPERATIONS */
                  <div className="space-y-4">
                    {/* CUSTOMER PROFILE CARD - 100% FACE VERIFIED */}
                    <div className="p-4 sm:p-5 rounded-3xl bg-[#0c1424] border-2 border-emerald-500/40 shadow-xl space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="relative">
                            <img
                              src={matchedCustomer.avatar}
                              alt={matchedCustomer.name}
                              className="w-16 h-16 rounded-2xl object-cover border-2 border-emerald-400 shadow-md"
                            />
                            <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-emerald-500 text-neutral-950 flex items-center justify-center">
                              <CheckCircle2 className="w-4 h-4 stroke-[3]" />
                            </div>
                          </div>

                          <div>
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold">
                                Salama 100% • Akaunti Inalingana na Uso
                              </span>
                              <span className="text-[10px] font-mono text-cyan-300">
                                AI Match: {(matchedCustomer?.matchConfidence ?? liveConfidence).toFixed(1)}%
                              </span>
                            </div>
                            <h3 className="text-base sm:text-lg font-black text-white mt-0.5">
                              {matchedCustomer.name}
                            </h3>
                            <div className="flex items-center gap-3 text-xs text-neutral-400 font-mono mt-0.5">
                              <span>Simu: {matchedCustomer.phone}</span>
                              <span>•</span>
                              <span>NIDA: {matchedCustomer.nidaNumber || 'NIDA-2001-OK'}</span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setMatchedCustomer(null);
                            setSearchState('idle_no_face');
                            toast.info("Mteja amefungwa. Tayari kwa mteja mwingine.");
                          }}
                          className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer text-xs"
                          title="Maliza na Funga Mteja"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {/* WAKALA FLOAT SUMMARY */}
                      <div className="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-950/40 via-teal-950/30 to-[#0c1424] border border-emerald-500/30 flex items-center justify-between">
                        <span className="text-[10px] uppercase font-bold text-neutral-400 tracking-wider">
                          Float Yako ya Wakala:
                        </span>
                        <div className="text-base font-bold font-mono text-cyan-300">
                          TZS {floatBalance.toLocaleString()}
                        </div>
                      </div>
                    </div>

                    {/* DUAL OPERATION TABS: KUWEKA PESA (CASH-IN) & KUTOA PESA (CASH-OUT WITH PIN) */}
                    <div className="p-4 sm:p-5 rounded-3xl bg-[#0c1424] border border-white/10 space-y-4">
                      <div className="flex items-center gap-2 border-b border-white/10 pb-3">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveService('deposit');
                            triggerHapticTap();
                          }}
                          className={`flex-1 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
                            activeService === 'deposit'
                              ? 'bg-emerald-500 text-neutral-950 font-black shadow-lg shadow-emerald-500/20'
                              : 'bg-white/5 text-neutral-400 hover:text-white'
                          }`}
                        >
                          <ArrowDownLeft className="w-4 h-4" />
                          <span>1. Kuweka Pesa (Cash-In)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setActiveService('withdraw');
                            triggerHapticTap();
                          }}
                          className={`flex-1 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
                            activeService === 'withdraw'
                              ? 'bg-amber-500 text-neutral-950 font-black shadow-lg shadow-amber-500/20'
                              : 'bg-white/5 text-neutral-400 hover:text-white'
                          }`}
                        >
                          <ArrowUpRight className="w-4 h-4" />
                          <span>2. Kutoa Pesa (Cash-Out)</span>
                        </button>
                      </div>

                      {/* SUB-PANEL 1: KUWEKA PESA (CASH-IN: KIASI -> SURA -> THIBITISHA -> PIN) */}
                      {activeService === 'deposit' && (
                        <div className="space-y-3.5">
                          <div>
                            <label className="text-xs font-bold text-neutral-300 block mb-1">
                              1. Chagua au Andika Kiasi cha Kuweka (TZS):
                            </label>
                            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 mb-2">
                              {[5000, 10000, 20000, 50000, 100000].map(amt => (
                                <button
                                  key={amt}
                                  type="button"
                                  onClick={() => {
                                    setDepositAmount(amt);
                                    triggerHapticTap();
                                  }}
                                  className={`py-2 px-1 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                                    depositAmount === amt
                                      ? 'bg-emerald-500 text-neutral-950'
                                      : 'bg-white/5 text-neutral-300 hover:bg-white/10'
                                  }`}
                                >
                                  {amt.toLocaleString()}
                                </button>
                              ))}
                            </div>

                            <input
                              type="number"
                              value={depositAmount || ''}
                              onChange={(e) => setDepositAmount(Number(e.target.value))}
                              placeholder="Weka kiasi maalum..."
                              className="w-full px-4 py-2.5 rounded-xl bg-black/50 border border-white/15 text-white font-mono font-bold text-base focus:outline-none focus:border-emerald-400"
                            />
                          </div>

                          {/* STEP 3 CONFIRMATION CARD */}
                          <div className="p-3.5 rounded-2xl bg-cyan-950/30 border border-cyan-500/30 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-[10px] font-bold uppercase text-cyan-300">
                                  {cashInIdentityConfirmed ? '✓ Mteja Amethibitisha Ni Yeye' : '3. Mteja Athibitishe Ni Yeye'}
                                </p>
                                <p className="text-xs font-black text-white truncate">{matchedCustomer.name}</p>
                              </div>
                              <button
                                type="button"
                                onClick={handleRejectCashInIdentity}
                                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[10px] font-bold text-neutral-200 cursor-pointer shrink-0"
                              >
                                Siye / Skani Tena
                              </button>
                            </div>
                            {!cashInIdentityConfirmed && (
                              <button
                                type="button"
                                onClick={handleConfirmCashInIdentity}
                                disabled={depositAmount <= 0}
                                className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                <span>Ndiyo, Ni Mimi — Weka PIN</span>
                              </button>
                            )}
                          </div>

                          <div className="p-3 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between text-xs font-mono">
                            <span className="text-neutral-400">Kamisheni ya Wakala (1.2%):</span>
                            <span className="text-emerald-400 font-bold">
                              +TZS {Math.round(depositAmount * 0.012).toLocaleString()}
                            </span>
                          </div>

                          <button
                            type="button"
                            disabled={isProcessingAction || depositAmount <= 0}
                            onClick={handleExecuteDeposit}
                            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 disabled:opacity-40 text-neutral-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-[0.99] transition-all cursor-pointer"
                          >
                            <KeyRound className="w-5 h-5 stroke-[2.5]" />
                            <span>
                              {isProcessingAction
                                ? 'Inaweka Pesa Kwenye Akaunti...'
                                : `Thibitisha & Weka PIN (TZS ${depositAmount.toLocaleString()})`}
                            </span>
                          </button>
                        </div>
                      )}

                      {/* SUB-PANEL 2: KUTOA PESA (CASH-OUT) WITH DUAL FACTOR (FACE + SECRET PIN) */}
                      {activeService === 'withdraw' && (
                        <div className="space-y-3.5">
                          {/* DUAL SECURITY REMINDER CARD */}
                          <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5">
                            <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                            <div className="text-xs text-amber-200">
                              <span className="font-bold block">Uso wa Mteja + PIN ya Siri (Ufunguo Salama):</span>
                              Mteja ataingiza PIN yake ya siri (tarakimu 4) kwenye skrini ili kuidhinisha kutoa pesa. Hakuna mtu anayeweza kutoa pesa bila uso na PIN yake!
                            </div>
                          </div>

                          <div>
                            <label className="text-xs font-bold text-neutral-300 block mb-1">
                              Chagua au Andika Kiasi cha Kutoa Taslimu (TZS):
                            </label>
                            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 mb-2">
                              {[5000, 10000, 20000, 50000, 100000].map(amt => (
                                <button
                                  key={amt}
                                  type="button"
                                  onClick={() => {
                                    setWithdrawAmount(amt);
                                    triggerHapticTap();
                                  }}
                                  className={`py-2 px-1 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                                    withdrawAmount === amt
                                      ? 'bg-amber-500 text-neutral-950'
                                      : 'bg-white/5 text-neutral-300 hover:bg-white/10'
                                  }`}
                                >
                                  {amt.toLocaleString()}
                                </button>
                              ))}
                            </div>

                            <input
                              type="number"
                              value={withdrawAmount || ''}
                              onChange={(e) => setWithdrawAmount(Number(e.target.value))}
                              placeholder="Weka kiasi maalum cha kutoa..."
                              className="w-full px-4 py-2.5 rounded-xl bg-black/50 border border-white/15 text-white font-mono font-bold text-base focus:outline-none focus:border-amber-400"
                            />
                          </div>

                          <div className="p-3 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between text-xs font-mono">
                            <span className="text-neutral-400">Kamisheni ya Wakala (1.2%):</span>
                            <span className="text-amber-400 font-bold">
                              +TZS {Math.round(withdrawAmount * 0.012).toLocaleString()}
                            </span>
                          </div>

                          <button
                            type="button"
                            disabled={isProcessingAction || withdrawAmount <= 0}
                            onClick={() => handleExecuteWithdraw(withdrawAmount)}
                            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-400 hover:from-amber-400 hover:to-orange-300 disabled:opacity-40 text-neutral-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 active:scale-[0.99] transition-all cursor-pointer"
                          >
                            <KeyRound className="w-5 h-5 stroke-[2.5]" />
                            <span>
                              Idhinisha Kutoa TZS {withdrawAmount.toLocaleString()} kwa PIN
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        {(portalMode === 'ledger' || mobileTab === 'ledger') && (
          <div className="mt-4 sm:mt-6 bg-[#0c1322] rounded-2xl sm:rounded-3xl border border-white/10 p-3.5 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/5">
              <div>
                <h3 className="text-sm sm:text-base font-black text-white">Kumbukumbu ya Miamala ya Wakala</h3>
                <p className="text-[11px] sm:text-xs text-neutral-400">Miamala yote ya Cash-In na Cash-Out iliyoidhinishwa kwa uso</p>
              </div>
              <span className="self-start sm:self-auto px-2.5 sm:px-3 py-1 rounded-full bg-cyan-500/20 text-cyan-300 text-[10px] sm:text-xs font-mono font-bold">
                Jumla: {transactions.length} Miamala
              </span>
            </div>

            {/* Mobile View: Cards */}
            <div className="block sm:hidden space-y-2.5">
              {transactions.length === 0 ? (
                <div className="text-center py-8 text-neutral-500 text-xs font-mono">
                  Hakuna miamala iliyofanyika bado
                </div>
              ) : (
                transactions.map(tx => (
                  <div key={tx.id} className="p-3 rounded-xl bg-black/40 border border-white/10 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-xs text-cyan-300">{tx.id}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        tx.type.includes('Kuweka') ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                      }`}>
                        {tx.type}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-bold text-white">{tx.customer}</p>
                        <p className="text-[10px] text-neutral-400 font-mono">{tx.date} · {tx.time}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-black font-mono text-white">TZS {tx.amount.toLocaleString()}</p>
                        <p className="text-[10px] font-mono text-emerald-400">+TZS {tx.commission.toLocaleString()} faida</p>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop View: Full Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-neutral-400 font-bold uppercase text-[10px]">
                    <th className="py-3 px-3">Ref Code</th>
                    <th className="py-3 px-3">Mteja</th>
                    <th className="py-3 px-3">Aina ya Muamala</th>
                    <th className="py-3 px-3 text-right">Kiasi</th>
                    <th className="py-3 px-3 text-right">Kamisheni</th>
                    <th className="py-3 px-3 text-right">Muda</th>
                    <th className="py-3 px-3 text-center">Hali</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-mono">
                  {transactions.map(tx => (
                    <tr key={tx.id} className="hover:bg-white/5 transition-colors">
                      <td className="py-3.5 px-3 font-bold text-cyan-300">{tx.id}</td>
                      <td className="py-3.5 px-3 font-sans font-bold text-white">{tx.customer}</td>
                      <td className="py-3.5 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          tx.type.includes('Kuweka') ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                        }`}>
                          {tx.type}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-right font-bold text-white">TZS {tx.amount.toLocaleString()}</td>
                      <td className="py-3.5 px-3 text-right font-bold text-emerald-400">+TZS {tx.commission.toLocaleString()}</td>
                      <td className="py-3.5 px-3 text-right text-neutral-400">{tx.date} {tx.time}</td>
                      <td className="py-3.5 px-3 text-center">
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                          ✓ Imekamilika
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* FLOAT TOP UP MODAL */}
      <AnimatePresence>
        {isFloatModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-[#0c1424] border border-cyan-500/40 rounded-3xl max-w-sm w-full p-6 text-white space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-black">Ongeza Float ya Wakala</h3>
                <button type="button" onClick={() => setIsFloatModalOpen(false)} className="text-neutral-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-neutral-400">Kiasi cha Kuongeza (TZS):</label>
                <input
                  type="number"
                  value={floatTopUpAmount}
                  onChange={(e) => setFloatTopUpAmount(e.target.value)}
                  className="w-full bg-black/60 border border-cyan-500/30 px-4 py-3 rounded-2xl font-mono text-xl font-bold text-cyan-300"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                {[500000, 1000000, 2000000].map(amt => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setFloatTopUpAmount(amt.toString())}
                    className="py-2 px-1 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-mono font-bold"
                  >
                    {amt/1000000}M
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleTopUpFloat}
                className="w-full py-3.5 rounded-2xl bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-black text-xs uppercase"
              >
                Thibitisha Kuongeza Float
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* CASH-IN IDENTITY CONFIRMATION MODAL (Mteja athibitishe kama ndiye yeye kabla ya kuweka PIN) */}
      <AnimatePresence>
        {isCashInConfirmModalOpen && matchedCustomer && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-[#0d1627] border-2 border-cyan-500/50 rounded-3xl max-w-sm w-full p-5 text-white space-y-4 shadow-2xl shadow-cyan-950/60"
            >
              <div className="text-center space-y-1">
                <span className="px-3 py-1 rounded-full bg-cyan-500/20 text-cyan-300 text-[10px] font-mono font-bold uppercase">
                  Hatua ya 3 · Thibitisha Utambulisho
                </span>
                <h3 className="text-base font-black text-white pt-1">
                  Je, Huyu Ndiye Wewe?
                </h3>
                <p className="text-xs text-neutral-400">
                  Mteja athibitishe kama akaunti hii ni yake kabla ya kuweka PIN.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-black/50 border border-white/10 flex flex-col items-center text-center space-y-2">
                <img
                  src={matchedCustomer.avatar}
                  alt={matchedCustomer.name}
                  className="w-20 h-20 rounded-2xl object-cover border-2 border-emerald-400 shadow-lg"
                />
                <div>
                  <p className="text-base font-black text-white">{matchedCustomer.name}</p>
                  <p className="text-xs font-mono text-cyan-300">{matchedCustomer.phone}</p>
                </div>
                <div className="w-full pt-2 border-t border-white/10">
                  <span className="text-[10px] uppercase font-bold text-neutral-400 block">
                    Kiasi Kinachowekwa (Cash-In)
                  </span>
                  <span className="text-xl font-black font-mono text-emerald-400">
                    TZS {depositAmount.toLocaleString()}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleConfirmCashInIdentity}
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-neutral-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Ndiyo, Ni Mimi — Weka PIN Sasa</span>
                </button>
                <button
                  type="button"
                  onClick={handleRejectCashInIdentity}
                  className="w-full py-2.5 rounded-2xl bg-white/10 hover:bg-white/15 text-neutral-200 font-bold text-xs cursor-pointer"
                >
                  {biometricMode === 'palm' ? 'Siye / Skani Kiganja Tena' : 'Siye / Skani Sura Tena'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* CUSTOMER PIN VERIFICATION MODAL FOR DUAL SECURITY CASH-IN & CASH-OUT */}
      <AnimatePresence>
        {isPinModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className={`bg-[#0d1627] border-2 rounded-3xl max-w-sm w-full p-5 text-white space-y-4 shadow-2xl ${
                pinModalMode === 'deposit'
                  ? 'border-emerald-500/40 shadow-emerald-950/50'
                  : 'border-amber-500/40 shadow-amber-950/50'
              }`}
            >
              <div className="text-center space-y-1">
                <div className={`w-12 h-12 rounded-2xl mx-auto flex items-center justify-center shadow-lg border ${
                  pinModalMode === 'deposit'
                    ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-400'
                    : 'bg-amber-500/20 border-amber-500/30 text-amber-400'
                }`}>
                  <KeyRound className="w-6 h-6" />
                </div>
                <h3 className="text-base font-black text-white">
                  {pinModalMode === 'deposit'
                    ? 'Idhinisha Kuweka Pesa (Cash-In)'
                    : 'Idhinisha Kutoa Fedha Taslimu'}
                </h3>
                <p className="text-xs text-neutral-400">
                  {pinModalMode === 'deposit'
                    ? 'Sura na utambulisho vimethibitishwa. Mteja aingize PIN ya siri kukamilisha kuweka pesa.'
                    : 'Uso wa mteja umethibitishwa 100%. Mteja aingize PIN ya siri.'}
                </p>
              </div>

              {/* AMOUNT & CUSTOMER INFO */}
              <div className="p-3.5 rounded-2xl bg-black/50 border border-white/10 text-center space-y-1">
                <span className="text-[10px] uppercase font-bold text-neutral-400 block tracking-wider">
                  {pinModalMode === 'deposit' ? 'Kiasi cha Kuweka (Cash-In)' : 'Kiasi cha Kutoa Taslimu'}
                </span>
                <span className={`text-2xl font-black font-mono ${
                  pinModalMode === 'deposit' ? 'text-emerald-400' : 'text-amber-400'
                }`}>
                  TZS {pinPendingAmount?.toLocaleString()}
                </span>
                <div className="flex items-center justify-center gap-1.5 pt-1 text-xs text-neutral-300">
                  <img src={matchedCustomer?.avatar} alt="" className="w-4 h-4 rounded-full object-cover" />
                  <span className="font-bold">{matchedCustomer?.name}</span>
                </div>
              </div>

              {/* PIN DISPLAY */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-neutral-300 block text-center">
                  PIN ya Siri ya Mteja (Tarakimu 4):
                </label>
                <div className="flex items-center justify-center gap-3">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className={`w-11 h-12 rounded-2xl border flex items-center justify-center text-xl font-bold font-mono transition-all ${
                        enteredPin.length > idx
                          ? pinModalMode === 'deposit'
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300 shadow-md shadow-emerald-500/20'
                            : 'border-amber-400 bg-amber-500/20 text-amber-300 shadow-md shadow-amber-500/20'
                          : 'border-white/20 bg-black/40 text-neutral-600'
                      }`}
                    >
                      {enteredPin.length > idx ? '●' : ''}
                    </div>
                  ))}
                </div>
              </div>

              {/* NUMERIC KEYPAD */}
              <div className="grid grid-cols-3 gap-2">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => {
                      if (enteredPin.length < 4) {
                        setEnteredPin(prev => prev + digit);
                        triggerHapticTap();
                      }
                    }}
                    className="py-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/5 font-mono text-base font-bold text-white transition-all active:scale-95 cursor-pointer"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setEnteredPin('');
                    triggerHapticTap();
                  }}
                  className="py-3 rounded-2xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 font-bold text-xs active:scale-95 cursor-pointer"
                >
                  Futa
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (enteredPin.length < 4) {
                      setEnteredPin(prev => prev + '0');
                      triggerHapticTap();
                    }
                  }}
                  className="py-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/5 font-mono text-base font-bold text-white transition-all active:scale-95 cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEnteredPin(prev => prev.slice(0, -1));
                    triggerHapticTap();
                  }}
                  className="py-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/5 text-neutral-300 font-bold text-xs active:scale-95 cursor-pointer"
                >
                  ←
                </button>
              </div>

              {/* DEMO SHORTCUT BUTTON (Only shown for simulated demo profiles) */}
              {matchedCustomer?.source === 'demo' && (
                <button
                  type="button"
                  onClick={() => {
                    setEnteredPin('1234');
                    triggerHapticTap();
                  }}
                  className={`w-full py-1.5 rounded-xl text-[11px] font-mono font-bold border transition-colors cursor-pointer ${
                    pinModalMode === 'deposit'
                      ? 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/20'
                      : 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/20'
                  }`}
                >
                  Tumia PIN ya Mfano (1234)
                </button>
              )}

              {/* ACTION BUTTONS */}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsPinModalOpen(false);
                    setEnteredPin('');
                  }}
                  className="flex-1 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs cursor-pointer"
                >
                  Ghairi
                </button>

                <button
                  type="button"
                  disabled={enteredPin.length < 4}
                  onClick={handleConfirmPinAction}
                  className={`flex-1 py-3 rounded-2xl disabled:opacity-40 text-neutral-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-lg cursor-pointer ${
                    pinModalMode === 'deposit'
                      ? 'bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 shadow-emerald-500/20'
                      : 'bg-gradient-to-r from-amber-500 to-orange-400 hover:from-amber-400 hover:to-orange-300 shadow-amber-500/20'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>{pinModalMode === 'deposit' ? 'Weka Pesa Sasa' : 'Toa Pesa Sasa'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* NEW CUSTOMER REGISTRATION MODAL (USAJILI WA USO KWA MTEJA MPYA) */}
      <AnimatePresence>
        {isNewCustomerModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-[#0c1424] border-2 border-emerald-500/40 rounded-3xl max-w-md w-full p-5 text-white space-y-4 shadow-2xl shadow-emerald-950/60 my-auto"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
                    <UserPlus className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-white">
                      Usajili wa Uso kwa Mteja Mpya
                    </h3>
                    <p className="text-xs text-neutral-400">
                      Hahitaji simu wala kadi — sura yake inatosha!
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsNewCustomerModalOpen(false)}
                  className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* CAMERA CAPTURE PREVIEW (REAL 128-D BIOMETRIC CAPTURE) */}
              <div className="p-3 rounded-2xl bg-black/60 border border-white/10 flex items-center gap-3">
                <div className="w-16 h-16 rounded-xl bg-neutral-900 border border-cyan-500/40 overflow-hidden flex items-center justify-center shrink-0">
                  {regPhotoPreview ? (
                    <img src={regPhotoPreview} alt="Preview" className="w-full h-full object-cover" />
                  ) : (
                    <ScanFace className="w-8 h-8 text-cyan-400 animate-pulse" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white block">Alama za Uso za AI Biometrics</span>
                    {regDescriptor && regDescriptor.length === 128 && (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-mono font-bold">
                        128-D ✓
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-neutral-400">
                    {regDescriptor
                      ? 'Sura imehakikiwa na iko tayari kwa utambuzi wa Wakala.'
                      : 'Nasa uso mbele ya kamera au pakia picha halisi ya mteja.'}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!videoRef.current || videoRef.current.readyState < 2 || videoRef.current.videoWidth === 0) {
                          toast.error('Kamera haiko hewani! Ruhusu kamera au pakia picha.');
                          return;
                        }
                        toast.loading('Inanasa na kuchakata sura (128-D)...', { id: 'wakala-capture' });
                        const res = await captureMultiFrameFaceEnrollment(videoRef.current, 3, true);
                        toast.dismiss('wakala-capture');
                        if (!res.ok) {
                          toast.error(res.message);
                          return;
                        }
                        setRegPhotoPreview(res.photoUrl);
                        setRegDescriptor(res.descriptor);
                        toast.success(`Sura imenaswa kwa uhakika ${res.confidence}%!`);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Camera className="w-3 h-3" />
                      <span>Nasa Upya Uso</span>
                    </button>

                    <label className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer">
                      <Upload className="w-3 h-3" />
                      <span>Pakia Picha</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(ev) => {
                          const file = ev.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = async (loadEv) => {
                            const dataUrl = loadEv.target?.result as string;
                            if (!dataUrl) return;
                            toast.loading('Inachambua picha ya uso...', { id: 'wakala-upload' });
                            const res = await extractFaceBiometrics(dataUrl, { requireSingleFace: true });
                            toast.dismiss('wakala-upload');
                            if (!res.ok) {
                              toast.error(res.message);
                              return;
                            }
                            setRegPhotoPreview(res.photoUrl);
                            setRegDescriptor(res.descriptor);
                            toast.success(`Picha ya uso imehakikiwa (${res.confidence}%)!`);
                          };
                          reader.readAsDataURL(file);
                          ev.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
              </div>

              <form onSubmit={handleRegisterNewCustomerSubmit} className="space-y-3">
                <div>
                  <label className="text-xs font-bold text-neutral-300 block mb-1">
                    Jina Kamili la Mteja: *
                  </label>
                  <input
                    type="text"
                    required
                    value={regFullName}
                    onChange={(e) => setRegFullName(e.target.value)}
                    placeholder="mf. Fatma Rashidi"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-white text-xs font-bold focus:outline-none focus:border-emerald-400"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-neutral-300 block mb-1">
                      Namba ya Simu: *
                    </label>
                    <input
                      type="tel"
                      required
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="0755 890 123"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-white text-xs font-mono font-bold focus:outline-none focus:border-emerald-400"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-neutral-300 block mb-1">
                      Namba ya NIDA (Kitambulisho):
                    </label>
                    <input
                      type="text"
                      value={regNida}
                      onChange={(e) => setRegNida(e.target.value)}
                      placeholder="19950312-XXXXX-00001"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-neutral-300 block mb-1">
                      PIN ya Siri ya Mteja (Tarakimu 4): *
                    </label>
                    <input
                      type="password"
                      maxLength={4}
                      value={regPin}
                      onChange={(e) => setRegPin(e.target.value)}
                      placeholder="1234"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-white text-xs font-mono font-bold tracking-widest focus:outline-none focus:border-emerald-400"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-neutral-300 block mb-1">
                      Weka Pesa ya Kuanzia (Hiari - TZS):
                    </label>
                    <input
                      type="number"
                      value={regInitialBalance}
                      onChange={(e) => setRegInitialBalance(Number(e.target.value))}
                      placeholder="50000"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-white text-xs font-mono font-bold focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-200 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Akaunti itafunguliwa na kuunganishwa moja kwa moja na sura ya mteja.</span>
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsNewCustomerModalOpen(false)}
                    className="flex-1 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs"
                  >
                    Funga
                  </button>

                  <button
                    type="submit"
                    disabled={isRegisteringCustomer}
                    className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-neutral-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/20 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isRegisteringCustomer ? 'Inasajili...' : 'Kamilisha Usajili'}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* RISITI YA KIELEKTRONIKI (E-RECEIPT) ENHANCED WITH PRINT & SHARE */}
      <AnimatePresence>
        {lastReceipt && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-[#0c1424] border-2 border-emerald-500/40 rounded-3xl max-w-sm w-full p-5 text-white space-y-4 shadow-2xl shadow-emerald-950/60"
            >
              <div className="text-center space-y-1">
                <div className="w-12 h-12 rounded-full bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 mx-auto flex items-center justify-center shadow-lg">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <h3 className="text-base font-black">Risiti ya Kielektroniki ya PapoPay</h3>
                <p className="text-[10px] font-mono text-emerald-300">{lastReceipt.id}</p>
              </div>

              <div className="p-3.5 rounded-2xl bg-black/50 border border-white/5 text-center">
                <span className="text-[10px] uppercase font-bold text-neutral-400 block tracking-wider">
                  {lastReceipt.type}
                </span>
                <span className="text-2xl font-black font-mono text-emerald-400">
                  TZS {lastReceipt.amount.toLocaleString()}
                </span>
                <p className="text-[10px] text-emerald-300 font-mono mt-0.5">
                  Kamisheni ya Wakala: +TZS {lastReceipt.commission.toLocaleString()}
                </p>
              </div>

              <div className="space-y-1.5 text-xs font-mono text-neutral-300 border-t border-b border-white/10 py-2.5">
                <div className="flex justify-between">
                  <span className="text-neutral-500">Mteja:</span>
                  <span className="font-bold text-white">{lastReceipt.customer}</span>
                </div>
                {lastReceipt.customerPhone && (
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Simu:</span>
                    <span>{lastReceipt.customerPhone}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-neutral-500">Kituo cha Wakala:</span>
                  <span>{lastReceipt.businessName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">Muda:</span>
                  <span>{lastReceipt.date} {lastReceipt.time}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-neutral-500">Uthibitisho:</span>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-bold text-[10px]">
                    {lastReceipt.securityMethod || 'AI Face ID Verified ✓'}
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center p-2.5 bg-white rounded-2xl text-neutral-900">
                <QRCodeSVG value={`https://papopay.tz/receipt/${lastReceipt.id}`} size={80} />
                <span className="text-[9px] text-neutral-600 font-mono mt-1 font-bold">
                  EFD BOT Electronic Receipt Verified
                </span>
              </div>

              {/* ACTION BUTTONS: PRINT & SHARE */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handlePrintReceipt}
                  className="py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Chapisha</span>
                </button>

                <button
                  type="button"
                  onClick={handleShareReceipt}
                  className="py-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-bold text-xs flex items-center justify-center gap-1.5 border border-emerald-500/30 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>WhatsApp/SMS</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setLastReceipt(null)}
                className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs cursor-pointer"
              >
                Funga Risiti
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* FACE REGISTRATION MODAL FOR UNREGISTERED CUSTOMERS */}
      <FaceRegistrationModal
        isOpen={isEnrollOpen}
        onClose={() => setIsEnrollOpen(false)}
        onSuccess={handleEnrollSuccess}
        initialName={activeSubject?.hasAccountButNoFace ? activeSubject.name : ''}
        initialPhone={activeSubject?.hasAccountButNoFace ? activeSubject.phone : ''}
        uid={activeSubject?.hasAccountButNoFace ? activeSubject.uid : undefined}
        setAsCurrentDeviceProfile={false}
      />

      {/* PALM REGISTRATION MODAL FOR WAKALA & POS WALK-INS */}
      <PalmRegistrationModal
        isOpen={isPalmEnrollOpen}
        onClose={() => setIsPalmEnrollOpen(false)}
        initialName={
          activeSubject &&
          activeSubject.source === 'firestore' &&
          !activeSubject.id.startsWith('cust_unreg_') &&
          !isInvalidPlaceholderName(activeSubject.name)
            ? activeSubject.name
            : ''
        }
        initialPhone={
          activeSubject &&
          activeSubject.source === 'firestore' &&
          !activeSubject.id.startsWith('cust_unreg_')
            ? activeSubject.phone
            : ''
        }
        uid={
          activeSubject &&
          activeSubject.source === 'firestore' &&
          !activeSubject.id.startsWith('cust_unreg_')
            ? activeSubject.uid
            : undefined
        }
        setAsCurrentDeviceProfile={false}
        onSuccess={(regData) => {
          setIsPalmEnrollOpen(false);
          const savedCust = regData.customer;
          if (savedCust) {
            const verCust: SimulatedCustomer = {
              id: savedCust.id,
              uid: savedCust.uid,
              name: savedCust.name,
              phone: savedCust.phone,
              normalizedPhone: savedCust.normalizedPhone,
              faceEmbeddingId: savedCust.faceEmbeddingId,
              faceDescriptor: savedCust.faceDescriptor,
              faceTemplates: savedCust.faceTemplates,
              hasFaceEnrolled: savedCust.hasFaceEnrolled,
              hasPalmEnrolled: true,
              palmEmbeddingId: savedCust.palmEmbeddingId,
              palmDescriptor: savedCust.palmDescriptor,
              palmTemplates: savedCust.palmTemplates,
              palmPhotoUrl: savedCust.palmPhotoUrl,
              palmHandedness: savedCust.palmHandedness,
              biometricProfile: savedCust.biometricProfile,
              avatar: savedCust.palmPhotoUrl || regData.palmPhotoUrl || savedCust.photoUrl || '',
              isRegistered: Boolean(savedCust.isRegistered),
              hasPinSet: Boolean(savedCust.hasPinSet),
              nidaNumber: savedCust.nidaNumber,
              dailyLimit: savedCust.dailyLimit,
              matchConfidence: 99.0,
              source: 'firestore',
            };
            setCustomers((prev) => [verCust, ...prev.filter((c) => c.normalizedPhone !== verCust.normalizedPhone)]);
            setActiveSubject(verCust);
            setMatchedCustomer(verCust);
            setSearchState('customer_found');
            setIsCustomerConfirmed(true);
            setCashInIdentityConfirmed(false);
          }
          toast.success(`Palm Pay imesajiliwa: ${regData.name}`);
        }}
      />

      {/* MOBILE BOTTOM FLOATING DOCK (STICKY PHONE NAVIGATION) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0c1222]/95 backdrop-blur-xl border-t border-white/10 px-2 py-1.5 flex items-center justify-around shadow-2xl">
        <button
          type="button"
          onClick={() => { setPortalMode('pos_hub'); setMobileTab('pos'); triggerHapticTap(); }}
          className={`flex-1 py-1 px-1 flex flex-col items-center justify-center gap-0.5 rounded-xl transition-all relative cursor-pointer ${
            (portalMode === 'pos_hub' || portalMode === 'terminal') && mobileTab !== 'ledger'
              ? 'text-emerald-400 font-bold'
              : 'text-neutral-400 hover:text-white'
          }`}
        >
          <Store className="w-4 h-4" />
          <span className="text-[9px] font-medium tracking-tight">1. POS Kaunta</span>
        </button>

        <button
          type="button"
          onClick={() => { setPortalMode('wakala_kawaida'); setMobileTab('pos'); triggerHapticTap(); }}
          className={`flex-1 py-1 px-1 flex flex-col items-center justify-center gap-0.5 rounded-xl transition-all cursor-pointer ${
            portalMode === 'wakala_kawaida' && mobileTab !== 'ledger'
              ? 'text-cyan-400 font-bold'
              : 'text-neutral-400 hover:text-white'
          }`}
        >
          <Smartphone className="w-4 h-4" />
          <span className="text-[9px] font-medium tracking-tight">2. Wakala Mtaani</span>
        </button>

        <button
          type="button"
          onClick={() => { setIsNewCustomerModalOpen(true); triggerHapticTap(); }}
          className="mx-0.5 px-2.5 py-1.5 rounded-2xl bg-gradient-to-r from-cyan-500 to-emerald-500 text-neutral-950 flex flex-col items-center justify-center shadow-lg shadow-cyan-500/20 active:scale-95 transition-all cursor-pointer"
        >
          <UserPlus className="w-4 h-4 stroke-[2.5]" />
          <span className="text-[7.5px] font-black uppercase">+ Sajili</span>
        </button>

        <button
          type="button"
          onClick={() => { setIsFloatModalOpen(true); triggerHapticTap(); }}
          className="flex-1 py-1 px-1 flex flex-col items-center justify-center gap-0.5 rounded-xl transition-all text-neutral-400 hover:text-white cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span className="text-[9px] font-medium tracking-tight">Float</span>
        </button>

        <button
          type="button"
          onClick={() => { setPortalMode('ledger'); setMobileTab('ledger'); triggerHapticTap(); }}
          className={`flex-1 py-1 px-1 flex flex-col items-center justify-center gap-0.5 rounded-xl transition-all cursor-pointer ${
            portalMode === 'ledger' || mobileTab === 'ledger'
              ? 'text-amber-400 font-bold'
              : 'text-neutral-400 hover:text-white'
          }`}
        >
          <div className="relative">
            <Receipt className="w-4 h-4" />
            <span className="absolute -top-1 -right-2 px-1 rounded-full bg-white/10 text-[7px] font-mono">
              {transactions.length}
            </span>
          </div>
          <span className="text-[9px] font-medium tracking-tight">Miamala</span>
        </button>
      </nav>
    </div>
  );
}

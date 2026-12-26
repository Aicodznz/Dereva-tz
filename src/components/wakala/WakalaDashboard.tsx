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
  Lock, KeyRound, Download, Copy, Upload, Hand, Flashlight, Sun
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../AuthContext';
import { playPaymentChime, triggerHapticTap } from '../../utils/nfcPayment';
import { formatLocationText } from '../../utils/locationFormat';
import { pushNotificationService } from '../../utils/pushNotificationService';
import { BiometricFaceCanvas, BiometricHudMode, FaceTrackResult } from '../papopay/BiometricFaceCanvas';
import { BiometricPalmCanvas, PalmTrackResult } from '../papopay/BiometricPalmCanvas';
import { FaceRegistrationModal } from '../papopay/FaceRegistrationModal';
import { PalmRegistrationModal } from '../papopay/PalmRegistrationModal';
import {
  ActiveLivenessChallenge,
  createRandomLivenessChallenge,
  evaluateFaceChallengeFrame,
  evaluatePalmChallengeFrame,
} from '../papopay/livenessChallenge';
import {
  captureFrozenVideoCanvas,
  captureMultiFrameFaceEnrollment,
  ensureFaceModelsLoaded,
  extractFaceBiometrics,
  FaceTemplateEntry,
  matchFaceDescriptor,
  maskBiometricOwnerHint,
  normalizeTzPhone
} from '../../lib/faceBiometrics';
import {
  ensurePalmModelsLoaded,
  PALM_DESCRIPTOR_LENGTH,
  PalmTemplateEntry
} from '../../lib/palmBiometrics';
import {
  prefetchFaceModels,
  prefetchPalmModels,
  triggerSwModelPrecache,
} from '../../lib/biometricPreload';
import { createUniqueTxId } from '../../lib/biometricTxId';
import {
  BiometricEnrollmentMeta,
  getBiometricRequestHeaders,
  getCachedRegisteredCustomers,
  loadRegisteredFaceCustomers,
  subscribeEnrolledFaceCustomers,
  saveEnrolledFaceCustomer,
  identifyCustomerFromCamera,
  identifyCustomerByPalm,
  isInvalidPlaceholderName,
  loadPortalTransactions,
  PortalTransactionDTO,
  recordWakalaFaceTransaction,
  sendCustomerBalanceToWhatsApp,
  RegisteredFaceCustomer
} from '../../lib/faceRegistry';
import { toast } from 'sonner';
import { PWAInstallButton } from '../common/PWAInstallButton';
import {
  attachStreamToVideo,
  formatCameraPermissionErrorSw,
  openMobileCameraStream,
  setVideoTorchEnabled,
  stopMediaStream,
} from '../../lib/mobileCamera';
import {
  computeWakalaCashInBreakdown,
  computeWakalaCashOutBreakdown,
  type PapoPayFeeConfigLike,
} from '../../lib/papopayFees';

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
  dailySpentToday?: number;
  remainingDailyLimit?: number;
  enrolledAt?: string;
  biometricBlocked?: boolean;
  biometricBlockedReason?: string;
  biometricAssertionToken?: string;
  enrolledByWakalaUid?: string;
  enrolledByWakalaName?: string;
  enrolledAtStationId?: string;
  matchConfidence?: number;
  source?: 'firestore' | 'local' | 'demo';
}

const DEFAULT_WAKALA_CLIENTS: SimulatedCustomer[] = [];

export type WakalaServiceTab = 'deposit' | 'withdraw' | 'airtime' | 'bills' | 'send_money' | 'statement';

export default function WakalaDashboard() {
  const navigate = useNavigate();
  const { user, profile, loading: authLoading, logout } = useAuth();

  const profileRef = useRef(profile);
  profileRef.current = profile;

  const getCanonicalProfileStationId = (prof: any, uid?: string) =>
    String(
      prof?.wakalaStationId ||
        prof?.wakalaId ||
        prof?.wakalaCode ||
        (uid ? `TZ-WKL-${uid.slice(-5).toUpperCase()}` : '')
    ).trim();

  // Derive wakala profile from authenticated user profile (UID-scoped cache, no cross-user leakage)
  const [wakalaProfile, setWakalaProfile] = useState(() => {
    const profileExplicitId = String(
      (profile as any)?.wakalaStationId ||
        (profile as any)?.wakalaId ||
        (profile as any)?.wakalaCode ||
        ''
    ).trim();
    try {
      const saved = localStorage.getItem('papopay_current_wakala');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!parsed?.ownerUid || !user?.uid || parsed.ownerUid === user.uid) {
          return {
            ...parsed,
            ownerUid: parsed?.ownerUid || user?.uid || '',
            wakalaId: profileExplicitId || parsed?.wakalaId || getCanonicalProfileStationId(profile, user?.uid),
            businessName: (profile as any)?.businessName || parsed?.businessName || 'Kituo cha Wakala',
            location: formatLocationText((profile as any)?.location || parsed?.location, ''),
          };
        }
      }
    } catch {}
    return {
      ownerUid: user?.uid || '',
      wakalaId: getCanonicalProfileStationId(profile, user?.uid),
      businessName: (profile as any)?.businessName || 'Kituo cha Wakala',
      agentName: (profile as any)?.agentName || profile?.fullName || profile?.displayName || 'Wakala',
      phone: profile?.phoneNumber || profile?.phone || '',
      location: formatLocationText((profile as any)?.location, (profile as any)?.address || (profile as any)?.city || ''),
      wakalaFloatBalance: Number((profile as any)?.wakalaFloatBalance ?? 0),
      commissionEarned: Number((profile as any)?.commissionEarned ?? 0),
      role: profile?.role || 'wakala'
    };
  });

  useEffect(() => {
    if (!profile && !user) return;
    setWakalaProfile((prev: any) => {
      const sameOwner = !prev?.ownerUid || !user?.uid || prev.ownerUid === user.uid;
      const base = sameOwner ? prev : {};
      const explicitProfileId = String(
        (profile as any)?.wakalaStationId ||
          (profile as any)?.wakalaId ||
          (profile as any)?.wakalaCode ||
          ''
      ).trim();
      const nextOwnerUid = user?.uid || base.ownerUid || '';
      const nextWakalaId =
        explicitProfileId ||
        base.wakalaId ||
        (user?.uid ? `TZ-WKL-${user.uid.slice(-5).toUpperCase()}` : '');
      const nextBusinessName =
        (profile as any)?.businessName || base.businessName || 'Kituo cha Wakala';
      const nextAgentName =
        (profile as any)?.agentName ||
        profile?.fullName ||
        profile?.displayName ||
        base.agentName ||
        'Wakala';
      const nextPhone = profile?.phoneNumber || profile?.phone || base.phone || '';
      const nextLocation = formatLocationText(
        (profile as any)?.location,
        formatLocationText(base.location, (profile as any)?.address || (profile as any)?.city || '')
      );
      const nextFloat =
        typeof (profile as any)?.wakalaFloatBalance === 'number'
          ? (profile as any).wakalaFloatBalance
          : base.wakalaFloatBalance || 0;
      const nextComm =
        typeof (profile as any)?.commissionEarned === 'number'
          ? (profile as any).commissionEarned
          : base.commissionEarned || 0;

      if (
        sameOwner &&
        prev.ownerUid === nextOwnerUid &&
        prev.wakalaId === nextWakalaId &&
        prev.businessName === nextBusinessName &&
        prev.agentName === nextAgentName &&
        prev.phone === nextPhone &&
        prev.location === nextLocation &&
        prev.wakalaFloatBalance === nextFloat &&
        prev.commissionEarned === nextComm
      ) {
        return prev;
      }

      return {
        ...base,
        ownerUid: nextOwnerUid,
        wakalaId: nextWakalaId,
        businessName: nextBusinessName,
        agentName: nextAgentName,
        phone: nextPhone,
        location: nextLocation,
        wakalaFloatBalance: nextFloat,
        commissionEarned: nextComm,
      };
    });
    if (!serverBalanceLoadedRef.current) {
      if (typeof (profile as any)?.wakalaFloatBalance === 'number') {
        setFloatBalance((profile as any).wakalaFloatBalance);
      }
      const profComm = (profile as any)?.wakalaCommissionBalance ?? (profile as any)?.commissionEarned;
      if (typeof profComm === 'number') {
        setCommissionEarned(profComm);
      }
    }
  }, [profile, user?.uid]);

  const serverBalanceLoadedRef = useRef<boolean>(false);
  const lastTxMutationRef = useRef<{ ts: number; floatBalance?: number; commissionEarned?: number } | null>(null);
  const [floatBalance, setFloatBalance] = useState<number>(Number(wakalaProfile.wakalaFloatBalance || 0));
  const [commissionEarned, setCommissionEarned] = useState<number>(
    Number((wakalaProfile as any).wakalaCommissionBalance ?? wakalaProfile.commissionEarned ?? 0)
  );
  const [serverTodayCommission, setServerTodayCommission] = useState<number | null>(null);
  const [stationCommissionRate, setStationCommissionRate] = useState<number>(1.2);
  const [treasuryFeeConfig, setTreasuryFeeConfig] = useState<PapoPayFeeConfigLike>({
    wakalaDepositFeePercent: 0.5,
    wakalaDepositFeeMin: 100,
    wakalaDepositCommissionPercent: 0.3,
    wakalaWithdrawFeePercent: 1.8,
    wakalaWithdrawFeeMin: 300,
    wakalaWithdrawCommissionPercent: 1.2,
  });
  const [stationBlocked, setStationBlocked] = useState<boolean>(false);
  const [floatRequests, setFloatRequests] = useState<any[]>([]);

  // Active top-level navigation: Kituo cha Wakala vs Wateja Niliowasajili vs Miamala
  const [portalMode, setPortalMode] = useState<'wakala_kiosk' | 'my_customers' | 'ledger'>('wakala_kiosk');
  const [kioskQueueScope, setKioskQueueScope] = useState<'mine' | 'all'>('mine');
  const [myCustomersQuery, setMyCustomersQuery] = useState<string>('');

  // Customer DB hydrated from Firestore (real enrolled customers only)
  const [customers, setCustomers] = useState<SimulatedCustomer[]>([]);
  const customersRef = useRef<SimulatedCustomer[]>(customers);
  useEffect(() => {
    customersRef.current = customers;
  }, [customers]);
  const pendingWakalaTxIdRef = useRef<{ signature: string; txId: string } | null>(null);
  const getStableWakalaTxId = (signature: string, prefix: string) => {
    if (pendingWakalaTxIdRef.current?.signature === signature) {
      return pendingWakalaTxIdRef.current.txId;
    }
    const nextId = createUniqueTxId(prefix);
    pendingWakalaTxIdRef.current = { signature, txId: nextId };
    return nextId;
  };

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
          enrolledAt: r.enrolledAt,
          biometricBlocked: Boolean(r.biometricBlocked),
          biometricBlockedReason: r.biometricBlockedReason,
          enrolledByWakalaUid: r.enrolledByWakalaUid,
          enrolledByWakalaName: r.enrolledByWakalaName,
          enrolledAtStationId: r.enrolledAtStationId,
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
  const [posStandbyTab, setPosStandbyTab] = useState<'queue' | 'direct_phone' | 'withdraw_face' | 'scan'>('queue');
  const [directPhone, setDirectPhone] = useState<string>('0754 123 456');
  const [directPhoneAmount, setDirectPhoneAmount] = useState<number>(50000);
  const [directCustomerName, setDirectCustomerName] = useState<string>('Mteja wa PapoPay');

  // DUAL SECURITY: Customer Secret PIN & Cash-In / Cash-Out Confirmation State
  const [isPinModalOpen, setIsPinModalOpen] = useState<boolean>(false);
  const [enteredPin, setEnteredPin] = useState<string>('');
  const [pinModalMode, setPinModalMode] = useState<'deposit' | 'withdraw' | 'bill'>('withdraw');
  const [pinPendingAmount, setPinPendingAmount] = useState<number | null>(null);
  const [pinModalError, setPinModalError] = useState<string | null>(null);
  const [cashInIdentityConfirmed, setCashInIdentityConfirmed] = useState<boolean>(false);
  const [pendingCashInFromStandby, setPendingCashInFromStandby] = useState<boolean>(false);
  const [pendingCashOutFromStandby, setPendingCashOutFromStandby] = useState<boolean>(false);
  const [confirmModalMode, setConfirmModalMode] = useState<'deposit' | 'withdraw'>('deposit');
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
  const faceCashInBreakdown = computeWakalaCashInBreakdown(
    depositAmount,
    treasuryFeeConfig,
    treasuryFeeConfig.wakalaDepositCommissionPercent ?? 0.3
  );
  const faceCashOutBreakdown = computeWakalaCashOutBreakdown(
    withdrawAmount,
    treasuryFeeConfig,
    stationCommissionRate
  );
  const directDepositBreakdown = computeWakalaCashInBreakdown(
    directPhoneAmount,
    treasuryFeeConfig,
    treasuryFeeConfig.wakalaDepositCommissionPercent ?? 0.3
  );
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
  const livenessPromptSpokenRef = useRef<boolean>(false);
  useEffect(() => {
    requireSmileOrBlinkRef.current = requireSmileOrBlink;
  }, [requireSmileOrBlink]);
  useEffect(() => {
    activeChallengeRef.current = activeChallenge;
    if (activeChallenge.mode === 'face' && activeChallenge.completed) {
      faceChallengeDoneRef.current = true;
    } else if (activeChallenge.mode === 'palm' && activeChallenge.completed) {
      palmChallengeDoneRef.current = true;
    }
  }, [activeChallenge]);
  const resetLiveLivenessState = (mode: 'face' | 'palm' = biometricModeRef.current) => {
    liveBlinksRef.current = 0;
    liveSmilingRef.current = false;
    smileObservedRef.current = false;
    faceChallengeDoneRef.current = false;
    livePalmPinchCountRef.current = 0;
    livePalmObservedRef.current = false;
    palmChallengeDoneRef.current = false;
    livenessPromptSpokenRef.current = false;
    setLiveBlinks(0);
    setLiveSmiling(false);
    setLivePalmPinchCount(0);
    setLivePalmObserved(false);
    const freshChallenge = createRandomLivenessChallenge(mode);
    activeChallengeRef.current = freshChallenge;
    setActiveChallenge(freshChallenge);
  };
  const biometricModeRef = useRef<'face' | 'palm'>(biometricMode);
  useEffect(() => {
    biometricModeRef.current = biometricMode;
    setLiveFaceDetected(false);
    resetLiveLivenessState(biometricMode);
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
    stopCamera();
    biometricModeRef.current = nextMode;
    setBiometricMode(nextMode);
    setActiveChallenge(createRandomLivenessChallenge(nextMode));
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

  // Float modal, Commission modal & Receipt modal
  const [isFloatModalOpen, setIsFloatModalOpen] = useState(false);
  const [floatTopUpAmount, setFloatTopUpAmount] = useState('500000');
  const [floatTopUpMethod, setFloatTopUpMethod] = useState<'mpesa' | 'tigopesa' | 'airtel' | 'halotel' | 'bank' | 'lipanamba' | 'cash'>('mpesa');
  const [floatTopUpRef, setFloatTopUpRef] = useState('');
  const [floatTopUpSenderPhone, setFloatTopUpSenderPhone] = useState('');
  const [floatTopUpPayerName, setFloatTopUpPayerName] = useState('');
  const [floatTopUpOfficeBranch, setFloatTopUpOfficeBranch] = useState('');
  const [floatTopUpNote, setFloatTopUpNote] = useState('');
  const [isSubmittingFloatTopUp, setIsSubmittingFloatTopUp] = useState(false);
  const [isCommModalOpen, setIsCommModalOpen] = useState(false);
  const [commDest, setCommDest] = useState<'float' | 'wallet' | 'mpesa'>('float');
  const [commPhone, setCommPhone] = useState('');
  const [commAmountInput, setCommAmountInput] = useState('');
  const [isWithdrawingComm, setIsWithdrawingComm] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<any | null>(null);
  const [capturedScanPreview, setCapturedScanPreview] = useState<string | null>(null);
  const searchRunIdRef = useRef<number>(0);

  // Real Wakala transaction ledger (hydrated from server + UID-scoped local cache, zero mock entries)
  const wakalaTxCacheKey = `papo_wakala_tx_${user?.uid || 'anon'}`;
  const [transactions, setTransactions] = useState<any[]>(() => {
    try {
      const raw = localStorage.getItem(`papo_wakala_tx_${user?.uid || 'anon'}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  const [isLoadingTxs, setIsLoadingTxs] = useState<boolean>(false);

  const toEatDayKey = (val: Date | string | number): string => {
    const ms = val instanceof Date ? val.getTime() : typeof val === 'number' ? val : Date.parse(String(val || ''));
    if (!Number.isFinite(ms) || ms <= 0) return '';
    return new Date(ms + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  };

  const mapPortalTxToLedgerRow = (tx: PortalTransactionDTO) => {
    const dt = tx.createdAt ? new Date(tx.createdAt) : new Date();
    const isToday = toEatDayKey(dt) === toEatDayKey(Date.now());
    return {
      id: tx.txId || tx.id,
      customer: tx.customerPhone ? `${tx.customerName} (${tx.customerPhone})` : tx.customerName,
      type: tx.typeLabel || tx.type,
      amount: Number(tx.amount || 0),
      commission: Number(tx.commission || 0),
      time: dt.toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dar_es_Salaam' }),
      date: isToday ? 'Leo' : dt.toLocaleDateString('sw-TZ', { timeZone: 'Africa/Dar_es_Salaam' }),
      status: tx.status || 'completed',
      securityMethod: tx.securityMethod,
      extraNote: tx.extraNote
    };
  };

  useEffect(() => {
    if (!user?.uid) return;
    try {
      localStorage.setItem(wakalaTxCacheKey, JSON.stringify(transactions.slice(0, 120)));
    } catch {}
  }, [transactions, wakalaTxCacheKey, user?.uid]);

  const loadWakalaServerProfile = async () => {
    if (!user?.uid) return;
    try {
      const headers = await getBiometricRequestHeaders();
      const resp = await fetch('/api/wakala/profile', { headers, cache: 'no-store' });
      const json = await resp.json().catch(() => null);
      if (resp.ok && json?.profile) {
        const p = json.profile;
        serverBalanceLoadedRef.current = true;
        const serverUpdatedMs = Number(p.updatedAtMs || 0);
        const recentMut = lastTxMutationRef.current;
        const isStaleComparedToLocalTx = Boolean(
          recentMut &&
            Date.now() - recentMut.ts < 8000 &&
            (serverUpdatedMs === 0 || serverUpdatedMs < recentMut.ts - 500)
        );
        if (!isStaleComparedToLocalTx) {
          setFloatBalance(Number(p.floatBalance ?? p.wakalaFloatBalance ?? 0));
          setCommissionEarned(Number(p.commissionBalance ?? p.wakalaCommissionBalance ?? p.commissionEarned ?? 0));
        }
        if (typeof p.todayCommission === 'number' && Number.isFinite(p.todayCommission)) {
          setServerTodayCommission(Math.max(0, Math.round(p.todayCommission)));
        }
        setStationCommissionRate(Number(p.commissionRate ?? 1.2));
        setStationBlocked(Boolean(p.blocked));
        setFloatRequests(Array.isArray(p.floatRequests) ? p.floatRequests : []);
        if (!commPhone && p.phone) setCommPhone(String(p.phone));

        const clientProfile = profileRef.current as any;
        const clientHasExplicitId = Boolean(
          clientProfile?.wakalaStationId || clientProfile?.wakalaId || clientProfile?.wakalaCode
        );
        const serverId = String(p.wakalaId || '').trim();
        const serverIsFallbackId = /^TZ-WKL-[A-Z0-9]{4,8}$/i.test(serverId);
        const serverIsGenericName = !p.businessName || p.businessName === 'Wakala wa PapoPay';

        setWakalaProfile((prev: any) => {
          const nextWakalaId =
            clientHasExplicitId
              ? prev.wakalaId
              : serverId && (!prev.wakalaId || !serverIsFallbackId)
              ? serverId
              : prev.wakalaId;
          const nextBusinessName =
            clientProfile?.businessName
              ? prev.businessName
              : !serverIsGenericName
              ? p.businessName
              : prev.businessName || p.businessName;
          const nextLocation = formatLocationText(
            clientProfile?.location || p.location,
            prev.location || 'Tanzania'
          );
          const nextPhone = prev.phone || p.phone || '';

          if (
            prev.wakalaId === nextWakalaId &&
            prev.businessName === nextBusinessName &&
            prev.location === nextLocation &&
            prev.phone === nextPhone
          ) {
            return prev;
          }

          return {
            ...prev,
            wakalaId: nextWakalaId,
            businessName: nextBusinessName,
            location: nextLocation,
            phone: nextPhone,
          };
        });
      }
    } catch {}
  };

  useEffect(() => {
    if (!user?.uid) return;
    loadWakalaServerProfile();
    fetch('/api/wallet/settings')
      .then((r) => r.json())
      .then((json) => {
        if (json?.ok && json?.settings) {
          setTreasuryFeeConfig(json.settings);
        }
      })
      .catch(() => {});
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid) return;
    let active = true;
    const syncTx = async () => {
      setIsLoadingTxs(true);
      const serverTxs = await loadPortalTransactions('wakala', wakalaProfile.wakalaId);
      if (!active) return;
      setIsLoadingTxs(false);
      if (serverTxs.length > 0) {
        const mapped = serverTxs.map(mapPortalTxToLedgerRow);
        setTransactions((prev) => {
          const seen = new Set(mapped.map((m) => m.id));
          const merged = [...mapped, ...prev.filter((p) => !seen.has(p.id))];
          return merged.slice(0, 150);
        });
      }
    };
    syncTx();
    return () => {
      active = false;
    };
  }, [user?.uid, wakalaProfile.wakalaId]);

  const myRegisteredCustomers = customers.filter((c) => {
    if (c.source === 'demo') return false;
    const matchesEnroller = Boolean(user?.uid && c.enrolledByWakalaUid === user.uid);
    const matchesStation = Boolean(wakalaProfile.wakalaId && c.enrolledAtStationId === wakalaProfile.wakalaId);
    return matchesEnroller || matchesStation;
  });

  const kioskQueueCustomers =
    kioskQueueScope === 'mine' ? myRegisteredCustomers : customers;

  // Mobile Phone View Tabs ('camera' | 'pos' | 'customers' | 'ledger')
  const [mobileTab, setMobileTab] = useState<'camera' | 'pos' | 'customers' | 'ledger'>('camera');
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [torchSupported, setTorchSupported] = useState<boolean>(false);
  const [torchEnabled, setTorchEnabled] = useState<boolean>(false);
  const [screenLightOn, setScreenLightOn] = useState<boolean>(false);

  // Security auto-expiry: clear matched biometric identity & PIN after 90s so an abandoned counter session cannot be reused
  useEffect(() => {
    if (!matchedCustomer) return;
    const expiryTimer = setTimeout(() => {
      setMatchedCustomer(null);
      setActiveSubject(null);
      setEnteredPin('');
      setIsPinModalOpen(false);
      setCashInIdentityConfirmed(false);
      setSearchState('idle_no_face');
      toast.info('Muda wa uthibitisho wa uso umeisha. Skani mteja tena kwa usalama.');
    }, 90000);
    return () => clearTimeout(expiryTimer);
  }, [matchedCustomer?.id, matchedCustomer?.biometricAssertionToken]);
  const [isMetricsCollapsed, setIsMetricsCollapsed] = useState<boolean>(false);
  const [isCameraOpen, setIsCameraOpen] = useState<boolean>(false);
  const effectiveScreenLight = isCameraOpen && cameraFacing === 'user' && (screenLightOn || liveLux < 34);
  const isCameraOpenRef = useRef<boolean>(false);
  const cameraStartedAtRef = useRef<number>(0);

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

  const stopCamera = () => {
    isCameraOpenRef.current = false;
    setIsCameraOpen(false);
    setLiveFaceDetected(false);
    setLiveConfidence(0);
    setTorchEnabled(false);
    setTorchSupported(false);
    facePresenceCountRef.current = 0;
    stopMediaStream(mediaStreamRef.current, videoRef.current);
    mediaStreamRef.current = null;
  };

  const startCamera = async (facingModeParam?: 'user' | 'environment') => {
    try {
      setCameraError(null);
      stopMediaStream(mediaStreamRef.current);
      mediaStreamRef.current = null;
      const mode = facingModeParam || cameraFacing;
      const { stream, torchSupported: hasTorch } = await openMobileCameraStream({
        facingMode: mode,
        idealWidth: 640,
        idealHeight: 640,
      });
      mediaStreamRef.current = stream;
      setTorchSupported(hasTorch);
      setTorchEnabled(false);
      cameraStartedAtRef.current = Date.now();
      facePresenceCountRef.current = 0;
      resetLiveLivenessState(biometricModeRef.current);
      isCameraOpenRef.current = true;
      setIsCameraOpen(true);
      await attachStreamToVideo(videoRef.current, stream);
    } catch (err: any) {
      console.warn("Camera fallback active in Wakala", err);
      isCameraOpenRef.current = false;
      setIsCameraOpen(false);
      setTorchSupported(false);
      setTorchEnabled(false);
      const friendlyMsg = formatCameraPermissionErrorSw(err);
      setCameraError(friendlyMsg);
      toast.error(friendlyMsg);
    }
  };

  const toggleTorch = async () => {
    const nextState = !torchEnabled;
    const ok = await setVideoTorchEnabled(mediaStreamRef.current, nextState);
    if (ok) {
      setTorchEnabled(nextState);
    } else {
      toast.error("Tochi ya kamera haipatikani kwenye kifaa hiki.");
    }
  };

  const openCameraForScan = async (keepPending: boolean | 'deposit' | 'withdraw' = false) => {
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
    if (!keepPending) {
      setPendingCashInFromStandby(false);
      setPendingCashOutFromStandby(false);
    } else if (keepPending === 'deposit') {
      setPendingCashOutFromStandby(false);
    } else if (keepPending === 'withdraw') {
      setPendingCashInFromStandby(false);
    }
    setDetectionMode('live_camera');
    setSearchState('idle_no_face');
    setMatchedCustomer(null);
    setActiveSubject(null);
    setIsCustomerConfirmed(false);
    setCapturedScanPreview(null);
    triggerHapticTap();
    await startCamera();
    speak(
      biometricModeRef.current === 'palm'
        ? 'Kamera imewashwa. Mteja aweke ndani ya kiganja chake mbele ya kamera.'
        : 'Kamera imewashwa. Mteja atazame kamera moja kwa moja.'
    );
  };

  const toggleCameraFacing = async () => {
    const nextMode = cameraFacing === 'user' ? 'environment' : 'user';
    setCameraFacing(nextMode);
    if (isCameraOpenRef.current) {
      await startCamera(nextMode);
    }
    triggerHapticTap();
    toast.info(`Kamera imebadilishwa: ${nextMode === 'environment' ? 'Kamera ya Nyuma (Kaunta)' : 'Kamera ya Mbele (Selfie)'}`, { icon: '📷' });
  };

  const isSearchingRef = useRef<boolean>(false);
  const faceDetectedDebounceRef = useRef<number>(0);
  const faceAbsentTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Capture current video frame as high quality image
  const captureCurrentFrame = (): string => {
    if (videoRef.current && videoRef.current.readyState >= 2 && videoRef.current.videoWidth > 0) {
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
    return capturedScanPreview || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80';
  };

  const lastCloudDescriptorSigRef = useRef<string>('');
  const unregisteredRetryTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (portalMode !== 'wakala_kiosk' || isEnrollOpen || isPalmEnrollOpen || isNewCustomerModalOpen) {
      stopCamera();
    }
  }, [portalMode, isEnrollOpen, isPalmEnrollOpen, isNewCustomerModalOpen]);

  useEffect(() => {
    // Camera MUST stay closed until the user explicitly presses the Camera button
    triggerSwModelPrecache(true);
    void prefetchFaceModels(true);
    void prefetchPalmModels(true);
    ensureFaceModelsLoaded().catch(() => {});
    ensurePalmModelsLoaded().catch(() => {});
    speak(`Karibu kwenye Kituo cha Wakala cha PapoPay. Bonyeza kitufe cha kamera kuskani mteja.`);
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

  // Sync balances and canonical profile to UID-scoped storage
  useEffect(() => {
    try {
      const updated = {
        ...wakalaProfile,
        ownerUid: user?.uid || wakalaProfile.ownerUid || '',
        wakalaFloatBalance: floatBalance,
        commissionEarned
      };
      localStorage.setItem('papopay_current_wakala', JSON.stringify(updated));
    } catch {}
  }, [wakalaProfile, floatBalance, commissionEarned, user?.uid]);

  // LIVE FACE TRACKER CALLBACK from BiometricFaceCanvas:
  // ONLY triggers recognition when an actual human face is verified in front of the camera!
  const facePresenceCountRef = useRef<number>(0);

  const handleFaceTracked = (data: FaceTrackResult) => {
    if (!isCameraOpenRef.current || biometricModeRef.current !== 'face') return;
    setLiveConfidence(data.confidence);
    setLiveLux(data.brightness);
    setLiveDistance(data.distanceCm);
    setLiveYaw(data.headYaw);
    setLiveSharpness(data.sharpness);
    setLiveBlinks(data.blinkCount);
    setLiveSmiling(data.isSmiling);

    // Keep fresh refs in sync so auto-scan and manual scan never read stale React state
    liveBlinksRef.current = Math.max(liveBlinksRef.current, data.blinkCount || 0);
    liveSmilingRef.current = Boolean(data.isSmiling);
    if (data.isSmiling || data.smileScore >= 0.42) {
      smileObservedRef.current = true;
    }

    if (requireSmileOrBlinkRef.current) {
      const prev = activeChallengeRef.current;
      if (prev.mode === 'face') {
        const next = evaluateFaceChallengeFrame(prev, {
          detected: data.detected,
          isBlinking: data.isBlinking,
          ear: data.ear,
          isSmiling: data.isSmiling,
          smileScore: data.smileScore,
          yawDeg: data.headYaw,
        });
        activeChallengeRef.current = next;
        if (next.completed) {
          faceChallengeDoneRef.current = true;
        }
        if (next.completed !== prev.completed || next.progress !== prev.progress) {
          setActiveChallenge(next);
        }
      }
    }

    const livenessSatisfied =
      !requireSmileOrBlinkRef.current ||
      liveBlinksRef.current > 0 ||
      liveSmilingRef.current ||
      smileObservedRef.current ||
      faceChallengeDoneRef.current;

    if (detectionMode !== 'live_camera') {
      setLiveQualityHint(data.qualityHint);
      return;
    }

    setLiveFaceDetected(Boolean(data.detected));

    if (data.detected) {
      if (faceAbsentTimeoutRef.current) {
        clearTimeout(faceAbsentTimeoutRef.current);
        faceAbsentTimeoutRef.current = null;
      }

      // Enforce 900ms camera exposure/focus warmup and crisp neural landmark quality before auto-scanning
      const cameraWarmedUp = Date.now() - cameraStartedAtRef.current >= 900;
      const readyToVerify =
        cameraWarmedUp &&
        Boolean(data.usingRealLandmarks) &&
        Boolean(data.qualityOk) &&
        data.qualityScore >= 50 &&
        data.sharpness >= 16;

      if (readyToVerify && !livenessSatisfied) {
        facePresenceCountRef.current = 0;
        setLiveQualityHint('Tabasamu kidogo 😊 au pepesa macho 😉');
        if (!livenessPromptSpokenRef.current && searchStateRef.current === 'idle_no_face' && !isSearchingRef.current) {
          livenessPromptSpokenRef.current = true;
          speak('Tabasamu kidogo au pepesa macho mbele ya kamera.');
        }
        return;
      }

      setLiveQualityHint(readyToVerify && livenessSatisfied ? 'Uhai Umethibitishwa ✓ Inascan...' : data.qualityHint);

      if (readyToVerify && livenessSatisfied && searchStateRef.current === 'idle_no_face' && !isSearchingRef.current) {
        facePresenceCountRef.current++;
        if (facePresenceCountRef.current >= 3) {
          facePresenceCountRef.current = 0;
          executeLiveCameraSearch();
        }
      } else if (!readyToVerify) {
        facePresenceCountRef.current = 0;
      }
    } else {
      setLiveQualityHint(data.qualityHint);
      facePresenceCountRef.current = 0;
    }
  };

  const handlePalmTracked = (data: PalmTrackResult) => {
    if (!isCameraOpenRef.current || biometricModeRef.current !== 'palm') return;
    setLiveConfidence(data.confidence);
    setLiveLux(data.brightness);
    setLiveDistance(data.distanceCm);
    setLiveSharpness(data.sharpness);
    setLivePalmPinchCount(data.pinchCount);
    setLivePalmObserved(data.livenessObserved);

    livePalmPinchCountRef.current = Math.max(livePalmPinchCountRef.current, data.pinchCount || 0);
    if (data.livenessObserved) {
      livePalmObservedRef.current = true;
    }

    if (requireSmileOrBlinkRef.current) {
      const prev = activeChallengeRef.current;
      if (prev.mode === 'palm') {
        const next = evaluatePalmChallengeFrame(prev, {
          detected: data.detected,
          isPalmFacing: data.isPalmFacing,
          isPalmOpen: data.isPalmOpen,
          opennessScore: data.opennessScore,
          isPinching: data.isPinching,
          pinchCount: data.pinchCount,
          livenessObserved: data.livenessObserved,
        });
        activeChallengeRef.current = next;
        if (next.completed) {
          palmChallengeDoneRef.current = true;
        }
        if (next.completed !== prev.completed || next.progress !== prev.progress) {
          setActiveChallenge(next);
        }
      }
    }

    const palmLivenessSatisfied =
      !requireSmileOrBlinkRef.current ||
      livePalmObservedRef.current ||
      livePalmPinchCountRef.current > 0 ||
      palmChallengeDoneRef.current;

    if (detectionMode !== 'live_camera') {
      setLiveQualityHint(data.qualityHint);
      return;
    }
    setLiveFaceDetected(Boolean(data.detected));

    if (data.detected) {
      if (faceAbsentTimeoutRef.current) {
        clearTimeout(faceAbsentTimeoutRef.current);
        faceAbsentTimeoutRef.current = null;
      }
      const cameraWarmedUp = Date.now() - cameraStartedAtRef.current >= 850;
      const readyToVerify = cameraWarmedUp && data.isPalmFacing && data.isPalmOpen && data.qualityOk;
      if (readyToVerify && !palmLivenessSatisfied) {
        facePresenceCountRef.current = 0;
        setLiveQualityHint('Fumbua kiganja kisha kunja vidole kidogo...');
        if (!livenessPromptSpokenRef.current && searchStateRef.current === 'idle_no_face' && !isSearchingRef.current) {
          livenessPromptSpokenRef.current = true;
          speak('Fumbua kiganja kisha kunja vidole kidogo kuthibitisha uhai.');
        }
        return;
      }
      setLiveQualityHint(readyToVerify && palmLivenessSatisfied ? 'Uhai Umethibitishwa ✓ Inascan...' : data.qualityHint);
      if (readyToVerify && palmLivenessSatisfied && searchStateRef.current === 'idle_no_face' && !isSearchingRef.current) {
        facePresenceCountRef.current++;
        if (facePresenceCountRef.current >= 3) {
          facePresenceCountRef.current = 0;
          executeLiveCameraSearch();
        }
      } else if (!readyToVerify) {
        facePresenceCountRef.current = 0;
      }
    } else {
      setLiveQualityHint(data.qualityHint);
      facePresenceCountRef.current = 0;
    }
  };

  // SELECT SPECIFIC CUSTOMER AT STATION (Mteja Husika)
  const handleSelectCustomerSubject = (customer: SimulatedCustomer, preferredService: WakalaServiceTab = 'deposit') => {
    if (customer.biometricBlocked) {
      toast.error(`Akaunti ya ${customer.name} imezuiwa na Admin.`, {
        description: customer.biometricBlockedReason || 'Wasiliana na Admin kufungua bayometriki ya mteja huyu.',
        icon: '🚫'
      });
      speak(`Samahani, akaunti ya ${customer.name.split(' ')[0]} imezuiwa kwa sasa.`);
      return;
    }
    setActiveSubject(customer);
    setMatchedCustomer(customer);
    setIsCustomerConfirmed(true);
    setCashInIdentityConfirmed(false);
    setSearchState('customer_found');
    setActiveService(preferredService);
    setPortalMode('wakala_kiosk');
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
    if (!isCameraOpenRef.current || !videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
      await openCameraForScan(pendingCashOutFromStandby ? 'withdraw' : pendingCashInFromStandby ? 'deposit' : false);
      return;
    }

    // CAPTURE FROZEN FRAME IMMEDIATELY AT T=0 BEFORE STOPPING CAMERA!
    const isMirrored = cameraFacing === 'user';
    const frozenCanvas = captureFrozenVideoCanvas(videoEl, isMirrored, 640);
    if (!frozenCanvas) {
      stopCamera();
      setSearchState('idle_no_face');
      toast.error("Picha ya kamera haikupatikana. Bonyeza kitufe cha kamera kujaribu tena.", { icon: '📷' });
      return;
    }

    let frozenPreviewUrl = '';
    try {
      frozenPreviewUrl = frozenCanvas.toDataURL('image/jpeg', 0.85);
    } catch {}

    // Keep the live hardware camera open until we have a definitive match/unregistered result
    // so the customer can immediately blink/smile or adjust framing if liveness/quality asks for a retry.
    const runId = ++searchRunIdRef.current;
    const activeBiometricMode = biometricModeRef.current;
    const blinkSnap = liveBlinksRef.current;
    const smileSnap = liveSmilingRef.current;
    const smileObservedSnap = smileObservedRef.current || faceChallengeDoneRef.current;
    const palmPinchSnap = livePalmPinchCountRef.current;
    const palmObservedSnap = livePalmObservedRef.current || palmChallengeDoneRef.current;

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
          requireLiveness: requireSmileOrBlinkRef.current,
          livenessSignals: {
            pinchCount: palmPinchSnap,
            livenessObserved: palmObservedSnap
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
          if (palmRes.reasonCode === 'biometric_blocked') {
            toast.error(palmRes.message || 'Bayometriki ya mteja huyu imezuiwa na Admin.', { icon: '🚫' });
            speak('Akaunti ya bayometriki ya mteja huyu imezuiwa na msimamizi.');
          } else {
            toast.warning(palmRes.message || 'Thibitisha akaunti au jaribu tena.');
          }
          return;
        }

        if (palmRes.status === 'no_hand' || palmRes.status === 'low_quality') {
          setSearchState('idle_no_face');
          setMatchedCustomer(null);
          setActiveSubject(null);
          facePresenceCountRef.current = 0;
          toast.warning(palmRes.message || 'Onyesha upande wa ndani wa kiganja wazi mbele ya kamera.', { icon: '✋' });
          return;
        }

        if (palmRes.status === 'spoof_suspected') {
          setSearchState('idle_no_face');
          setMatchedCustomer(null);
          setActiveSubject(null);
          facePresenceCountRef.current = 0;
          setLiveQualityHint('Fumbua kiganja kisha kunja vidole kidogo...');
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
            dailySpentToday: matched.dailySpentToday,
            remainingDailyLimit: matched.remainingDailyLimit,
            biometricAssertionToken: palmRes.biometricAssertionToken || matched.biometricAssertionToken,
            matchConfidence: conf,
            source: matched.source
          };
          stopCamera();
          setLiveConfidence(conf);
          setMatchedCustomer(verified);
          setActiveSubject(verified);
          setSearchState('customer_found');
          setIsCustomerConfirmed(true);
          setCashInIdentityConfirmed(false);
          if (pendingCashOutFromStandby) {
            setActiveService('withdraw');
            setPendingCashOutFromStandby(false);
            setConfirmModalMode('withdraw');
            setIsCashInConfirmModalOpen(true);
          } else if (pendingCashInFromStandby) {
            setActiveService('deposit');
            setPendingCashInFromStandby(false);
            setConfirmModalMode('deposit');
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
        stopCamera();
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
        mirrored: false, // frozenCanvas was already mirrored when captured
        maxDistance: 0.47,
        enforceQuality: true,
        enforceAntiSpoof: true,
        requireLiveness: requireSmileOrBlinkRef.current,
        livenessSignals: {
          blinkCount: blinkSnap,
          isSmiling: smileSnap,
          smileObserved: smileObservedSnap
        }
      });

      if (searchRunIdRef.current !== runId) return;
      setSearchProgress(100);
      isSearchingRef.current = false;

      if (result.status === 'auth_error') {
        if (result.reasonCode === 'biometric_blocked') {
          stopCamera();
        }
        setSearchState('idle_no_face');
        setMatchedCustomer(null);
        setActiveSubject(null);
        if (result.reasonCode === 'biometric_blocked') {
          toast.error(result.message || 'Bayometriki ya mteja huyu imezuiwa na Admin.', { icon: '🚫' });
          speak('Akaunti ya bayometriki ya mteja huyu imezuiwa na msimamizi.');
        } else {
          toast.warning(result.message || 'Thibitisha akaunti au jaribu tena.');
        }
        return;
      }

      if (result.status === 'no_face' || result.status === 'low_quality') {
        setSearchState('idle_no_face');
        setMatchedCustomer(null);
        setActiveSubject(null);
        facePresenceCountRef.current = 0;
        toast.warning(result.message || "Hakikisha uso unaonekana wazi kwenye mwanga mzuri mbele ya kamera.", { icon: '📷' });
        return;
      }

      if (result.status === 'spoof_suspected') {
        setSearchState('idle_no_face');
        setMatchedCustomer(null);
        setActiveSubject(null);
        facePresenceCountRef.current = 0;
        setLiveQualityHint('Tabasamu kidogo 😊 au pepesa macho 😉');
        try { navigator.vibrate?.([100, 60, 100]); } catch {}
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
          dailySpentToday: matched.dailySpentToday,
          remainingDailyLimit: matched.remainingDailyLimit,
          biometricAssertionToken: result.biometricAssertionToken || matched.biometricAssertionToken,
          matchConfidence: conf,
          source: matched.source
        };

        stopCamera();
        setLiveConfidence(conf);
        setMatchedCustomer(verified);
        setActiveSubject(verified);
        setSearchState('customer_found');
        setIsCustomerConfirmed(true);
        setCashInIdentityConfirmed(false);
        if (pendingCashOutFromStandby) {
          setActiveService('withdraw');
          setPendingCashOutFromStandby(false);
          setConfirmModalMode('withdraw');
          setIsCashInConfirmModalOpen(true);
        } else if (pendingCashInFromStandby) {
          setActiveService('deposit');
          setPendingCashInFromStandby(false);
          setConfirmModalMode('deposit');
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
      stopCamera();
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
        setAsCurrentDeviceProfile: false,
        enrolledByWakalaUid: user?.uid,
        enrolledByWakalaName: wakalaProfile.businessName || wakalaProfile.agentName,
        enrolledAtStationId: wakalaProfile.wakalaId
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
        enrolledAt: saved.enrolledAt,
        enrolledByWakalaUid: saved.enrolledByWakalaUid || user?.uid,
        enrolledByWakalaName: saved.enrolledByWakalaName || wakalaProfile.businessName,
        enrolledAtStationId: saved.enrolledAtStationId || wakalaProfile.wakalaId,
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
    const target = subject || customers.find(c => c.isRegistered && !c.biometricBlocked) || customers[0];
    if (!target) return;
    if (target.biometricBlocked) {
      toast.error(`Akaunti ya ${target.name} imezuiwa na Admin.`, {
        description: target.biometricBlockedReason || 'Mteja hawezi kufanya muamala kwa sasa.',
        icon: '🚫'
      });
      return;
    }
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
        if (pendingCashOutFromStandby) {
          setActiveService('withdraw');
          setPendingCashOutFromStandby(false);
          setConfirmModalMode('withdraw');
          setIsCashInConfirmModalOpen(true);
        } else if (pendingCashInFromStandby) {
          setActiveService('deposit');
          setPendingCashInFromStandby(false);
          setConfirmModalMode('deposit');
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
  const handleStartStandbyCashInScan = async () => {
    if (depositAmount <= 0) {
      toast.error('Weka kiasi sahihi cha kuweka pesa kwanza!');
      return;
    }
    if (floatBalance < depositAmount) {
      toast.error(`Salio la Float ya Wakala halitoshi! (Float: TZS ${floatBalance.toLocaleString()})`);
      speak('Salio lako la float halitoshi kufanya muamala huu. Tafadhali ongeza float.');
      return;
    }
    setPendingCashOutFromStandby(false);
    setPendingCashInFromStandby(true);
    setConfirmModalMode('deposit');
    setCashInIdentityConfirmed(false);
    setActiveService('deposit');
    triggerHapticTap();
    setPortalMode('wakala_kiosk');
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileTab('camera');
    }
    speak(
      biometricModeRef.current === 'palm'
        ? `Kiasi cha shilingi ${depositAmount.toLocaleString()} kimewekwa. Mteja aweke ndani ya kiganja chake mbele ya kamera sasa.`
        : `Kiasi cha shilingi ${depositAmount.toLocaleString()} kimewekwa. Mteja aweke sura yake mbele ya kamera sasa.`
    );
    if (isCameraOpenRef.current && videoRef.current && videoRef.current.readyState >= 2) {
      executeLiveCameraSearch();
    } else {
      await openCameraForScan('deposit');
    }
  };

  // 1B. KUTOA PESA (CASH-OUT: 1. KIASI -> 2. SURA/KIGANJA -> 3. THIBITISHA -> 4. PIN -> ANGALIA SALIO KWENYE SERVER)
  const handleStartStandbyCashOutScan = async (overrideAmount?: number) => {
    const amt = typeof overrideAmount === 'number' ? overrideAmount : withdrawAmount;
    if (stationBlocked) {
      toast.error('Kituo chako kimesimamishwa na Admin kwa sasa.');
      return;
    }
    if (amt <= 0) {
      toast.error('Weka kiasi sahihi cha kutoa pesa kwanza!');
      return;
    }
    if (typeof overrideAmount === 'number' && overrideAmount !== withdrawAmount) {
      setWithdrawAmount(overrideAmount);
    }
    setPendingCashInFromStandby(false);
    setPendingCashOutFromStandby(true);
    setConfirmModalMode('withdraw');
    setCashInIdentityConfirmed(false);
    setActiveService('withdraw');
    triggerHapticTap();
    setPortalMode('wakala_kiosk');
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileTab('camera');
    }
    speak(
      biometricModeRef.current === 'palm'
        ? `Kiasi cha kutoa shilingi ${amt.toLocaleString()} kimewekwa. Mteja aweke ndani ya kiganja chake mbele ya kamera sasa.`
        : `Kiasi cha kutoa shilingi ${amt.toLocaleString()} kimewekwa. Mteja aweke sura yake mbele ya kamera sasa.`
    );
    if (isCameraOpenRef.current && videoRef.current && videoRef.current.readyState >= 2) {
      executeLiveCameraSearch();
    } else {
      await openCameraForScan('withdraw');
    }
  };

  const handleConfirmCashInIdentity = () => {
    if (!matchedCustomer) return;
    setCashInIdentityConfirmed(true);
    setIsCashInConfirmModalOpen(false);
    setEnteredPin('');
    setPinModalError(null);
    if (confirmModalMode === 'withdraw') {
      setPinModalMode('withdraw');
      setPinPendingAmount(withdrawAmount);
      setIsPinModalOpen(true);
      triggerHapticTap();
      speak(`Mteja ${matchedCustomer.name.split(' ')[0]} amethibitisha ni yeye. Sasa aweke PIN yake ya siri kutoa shilingi ${withdrawAmount.toLocaleString()}.`);
      return;
    }
    setPinModalMode('deposit');
    setPinPendingAmount(depositAmount);
    setIsPinModalOpen(true);
    triggerHapticTap();
    speak(`Mteja ${matchedCustomer.name.split(' ')[0]} amethibitisha ni yeye. Sasa aweke PIN yake ya siri kuidhinisha kuweka shilingi ${depositAmount.toLocaleString()}.`);
  };

  const handleRejectCashInIdentity = () => {
    const isWithdraw = confirmModalMode === 'withdraw';
    setCashInIdentityConfirmed(false);
    setIsCashInConfirmModalOpen(false);
    setMatchedCustomer(null);
    setActiveSubject(null);
    setIsCustomerConfirmed(false);
    setSearchState('idle_no_face');
    setPendingCashInFromStandby(!isWithdraw);
    setPendingCashOutFromStandby(isWithdraw);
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
      setConfirmModalMode('deposit');
      setIsCashInConfirmModalOpen(true);
      triggerHapticTap();
      speak(`Mteja athibitishe kama yeye ndiye ${matchedCustomer.name.split(' ')[0]} kisha aweke PIN.`);
      return;
    }

    setEnteredPin('');
    setPinModalError(null);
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

    // Require fresh live biometric verification (face/palm assertion) before PIN for real accounts
    if (matchedCustomer.source !== 'demo' && !matchedCustomer.biometricAssertionToken) {
      toast.info('Kwanza thibitisha sura au kiganja cha mteja kabla ya kuingiza PIN ya kutoa pesa.', { icon: '📷' });
      handleStartStandbyCashOutScan(amt);
      return;
    }

    // Require Dual Security: Face Match + Customer Secret PIN (Verified securely on server)
    setEnteredPin('');
    setPinModalError(null);
    setPinModalMode('withdraw');
    setPinPendingAmount(amt);
    setIsPinModalOpen(true);
    triggerHapticTap();
    speak(`Uso wa ${matchedCustomer.name.split(' ')[0]} umethibitishwa. Mteja aingize PIN ya siri kuidhinisha kutoa shilingi ${amt.toLocaleString()}.`);
  };

  // Reset active biometric identity after a single-use assertion token is consumed or invalidated
  const clearCompletedBiometricSession = () => {
    setIsPinModalOpen(false);
    setEnteredPin('');
    setPinModalError(null);
    setPinPendingAmount(null);
    setCashInIdentityConfirmed(false);
    setPendingCashInFromStandby(false);
    setPendingCashOutFromStandby(false);
    setIsCustomerConfirmed(false);
    setMatchedCustomer(null);
    setActiveSubject(null);
    setSearchState('idle_no_face');
  };

  const handleConfirmPinAction = async () => {
    if (!pinPendingAmount || !matchedCustomer || isProcessingAction) return;
    if (stationBlocked) {
      setPinModalError('Kituo chako kimesimamishwa na Admin kwa sasa.');
      toast.error('Kituo chako kimesimamishwa na Admin kwa sasa.');
      return;
    }
    const cleanPin = enteredPin.trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      const msg = 'Tafadhali muombe mteja aingize PIN ya tarakimu 4 hadi 6.';
      setPinModalError(msg);
      toast.error(msg);
      speak('Weka PIN ya siri ya tarakimu 4 hadi 6.');
      triggerHapticTap();
      return;
    }

    const amt = pinPendingAmount;
    const mode = pinModalMode;
    setPinModalError(null);
    setIsProcessingAction(true);

    if (mode === 'deposit') {
      speak(`Inathibitisha PIN na kuweka shilingi ${amt.toLocaleString()} kwenye akaunti ya ${matchedCustomer.name.split(' ')[0]}...`);
      try {
        const cashInCalc = computeWakalaCashInBreakdown(
          amt,
          treasuryFeeConfig,
          treasuryFeeConfig.wakalaDepositCommissionPercent ?? 0.3
        );
        const estCommission = cashInCalc.wakalaCommission;
        const newTxId = getStableWakalaTxId(`dep:${matchedCustomer.uid || matchedCustomer.id}:${amt}`, 'WAK-DEP');

        const txRes = await recordWakalaFaceTransaction({
          customer: {
            ...matchedCustomer,
            normalizedPhone: matchedCustomer.normalizedPhone || normalizeTzPhone(matchedCustomer.phone),
            photoUrl: matchedCustomer.avatar
          },
          txId: newTxId,
          type: 'deposit',
          typeLabel: 'Cash-In (Kuweka)',
          amount: amt,
          commission: estCommission,
          customerPin: cleanPin,
          requirePin: true,
          wakalaId: wakalaProfile.wakalaId,
          wakalaName: wakalaProfile.businessName,
          terminalScope: 'wakala',
          securityMethod:
            biometricMode === 'palm'
              ? 'AI Palm Pay + Uthibitisho + PIN'
              : 'AI Face ID + Uthibitisho + PIN',
          faceConfidence: matchedCustomer.matchConfidence
        });

        pendingWakalaTxIdRef.current = null;
        const finalCommission = typeof txRes?.commission === 'number' ? txRes.commission : estCommission;
        const netCustCredit = typeof txRes?.netCredited === 'number' ? txRes.netCredited : cashInCalc.netCreditedToCustomer;
        playPaymentChime();
        triggerHapticTap();

        const nextCommVal =
          typeof txRes?.wakalaNewCommission === 'number'
            ? txRes.wakalaNewCommission
            : commissionEarned + finalCommission;
        const nextFloatVal =
          typeof txRes?.wakalaNewFloat === 'number'
            ? txRes.wakalaNewFloat
            : Math.max(0, floatBalance - cashInCalc.wakalaFloatDebit);
        lastTxMutationRef.current = {
          ts: Date.now(),
          floatBalance: nextFloatVal,
          commissionEarned: nextCommVal,
        };
        setCommissionEarned(nextCommVal);
        setFloatBalance(nextFloatVal);
        setServerTodayCommission((prev) => (prev ?? 0) + finalCommission);
        void loadWakalaServerProfile();
        setCashInIdentityConfirmed(false);
        setEnteredPin('');

        const newTx = {
          id: newTxId,
          customer: matchedCustomer.name,
          type: 'Cash-In (Kuweka)',
          amount: amt,
          commission: finalCommission,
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

        speak(`Pesa shilingi ${netCustCredit.toLocaleString()} zimewekwa kikamilifu kwa ${matchedCustomer.name.split(' ')[0]}. Risiti ya siri imetumwa WhatsApp ya mteja.`);
        toast.success(`✨ +TZS ${amt.toLocaleString()} • Pesa Imewekwa`, {
          description: `Pochi +TZS ${netCustCredit.toLocaleString()} • 🛡️ ${biometricMode === 'palm' ? 'Palm Pay' : 'Face ID'} + PIN • 💎 Kamisheni +TZS ${finalCommission.toLocaleString()}`,
        });

        pushNotificationService.showPaymentNotification({
          kind: 'deposit',
          amount: amt,
          netAmount: netCustCredit,
          commission: finalCommission,
          customerName: matchedCustomer.name,
          customerPhone: matchedCustomer.phone,
          methodLabel: biometricMode === 'palm' ? 'Palm Pay + PIN' : 'Face ID + PIN',
          reference: newTxId,
          url: '/wakala',
        }).catch(() => {});

        // Clear matched biometric session after commit so next tx requires a fresh face/palm scan
        clearCompletedBiometricSession();
      } catch (err: any) {
        console.error('Deposit failed:', err);
        const errMsg = String(err?.message || 'Hitilafu imetokea wakati wa kuweka pesa. Hakiki PIN ya mteja.');
        if (/tayari umekamilishwa|CONFLICT/i.test(errMsg)) {
          pendingWakalaTxIdRef.current = null;
          clearCompletedBiometricSession();
          toast.info('Muamala huu tayari umekamilishwa awali. Hakiki historia ya miamala.');
        } else if (/tayari umetumika|umeisha muda wake|Uthibitisho halisi wa uso/i.test(errMsg)) {
          clearCompletedBiometricSession();
          toast.error(errMsg);
          speak('Uthibitisho wa uso umeisha. Skani mteja tena.');
        } else if (/imesimamishwa|amefungwa|LOCKED|majaribio mengi/i.test(errMsg)) {
          setIsPinModalOpen(false);
          setEnteredPin('');
          setPinModalError(null);
          toast.error(errMsg);
          speak(errMsg);
        } else {
          setEnteredPin('');
          setPinModalError(errMsg);
          toast.error(errMsg);
          speak(errMsg);
        }
      } finally {
        setIsProcessingAction(false);
      }
      return;
    }

    if (mode === 'bill') {
      const billName = billType === 'luku' ? 'LUKU Umeme' : billType === 'daway' ? 'DAWASCO Maji' : 'AzamTV';
      const meterNote = billMeterNumber.trim() ? `Mita/Akaunti: ${billMeterNumber.trim()}` : undefined;
      speak(`Inathibitisha PIN na kulipia bili ya ${billName} shilingi ${amt.toLocaleString()}...`);
      try {
        const commission = 500;
        const newTxId = getStableWakalaTxId(
          `bil:${matchedCustomer.uid || matchedCustomer.id}:${billType}:${billMeterNumber.trim()}:${amt}`,
          'WAK-BIL'
        );

        await recordWakalaFaceTransaction({
          customer: {
            ...matchedCustomer,
            normalizedPhone: matchedCustomer.normalizedPhone || normalizeTzPhone(matchedCustomer.phone),
            photoUrl: matchedCustomer.avatar
          },
          txId: newTxId,
          type: 'bill',
          typeLabel: `Lipa Bili (${billName})`,
          amount: amt,
          commission,
          customerPin: cleanPin,
          requirePin: true,
          wakalaId: wakalaProfile.wakalaId,
          wakalaName: wakalaProfile.businessName,
          terminalScope: 'wakala',
          securityMethod:
            biometricMode === 'palm'
              ? 'AI Palm Pay + PIN ya Siri (Dual Security)'
              : 'AI Face ID + PIN ya Siri (Dual Security)',
          faceConfidence: matchedCustomer.matchConfidence,
          extraNote: meterNote
        });

        pendingWakalaTxIdRef.current = null;
        playPaymentChime();
        triggerHapticTap();
        setCommissionEarned(prev => prev + commission);
        setFloatBalance(prev => Math.max(0, prev - amt));
        void loadWakalaServerProfile();

        const newTx = {
          id: newTxId,
          customer: matchedCustomer.name,
          type: `Lipa Bili (${billName})`,
          amount: amt,
          commission,
          time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
          date: 'Leo',
          status: 'completed',
          extraNote: meterNote
        };
        setTransactions(prev => [newTx, ...prev]);
        setLastReceipt({
          ...newTx,
          customerPhone: matchedCustomer.phone,
          customerPhoto: matchedCustomer.avatar,
          wakalaId: wakalaProfile.wakalaId,
          businessName: wakalaProfile.businessName
        });

        speak(`Bili ya ${billName} imelipwa kikamilifu. Risiti imetumwa.`);
        toast.success(`⚡ TZS ${amt.toLocaleString()} • ${billName} Imelipwa`, {
          description: `✅ Imekamilika • 💎 Kamisheni +TZS ${commission.toLocaleString()} • 🧾 Risiti imetumwa`,
        });
        pushNotificationService.showPaymentNotification({
          kind: 'bill',
          amount: amt,
          commission,
          customerName: matchedCustomer.name,
          customerPhone: matchedCustomer.phone,
          serviceLabel: billName,
          methodLabel: biometricMode === 'palm' ? 'Palm Pay + PIN' : 'Face ID + PIN',
          reference: newTxId,
          url: '/wakala',
        }).catch(() => {});

        // Clear matched biometric session after commit so next tx requires a fresh face/palm scan
        clearCompletedBiometricSession();
      } catch (err: any) {
        const errMsg = String(err?.message || 'Imeshindwa kulipa bili. Hakiki PIN au salio la mteja.');
        if (/tayari umekamilishwa|CONFLICT/i.test(errMsg)) {
          pendingWakalaTxIdRef.current = null;
          clearCompletedBiometricSession();
          toast.info('Muamala huu tayari umekamilishwa awali.');
        } else if (/tayari umetumika|umeisha muda wake|Uthibitisho halisi wa uso/i.test(errMsg)) {
          clearCompletedBiometricSession();
          toast.error(errMsg);
          speak('Uthibitisho wa uso umeisha. Skani mteja tena.');
        } else if (/imesimamishwa|amefungwa|LOCKED|majaribio mengi/i.test(errMsg)) {
          setIsPinModalOpen(false);
          setEnteredPin('');
          setPinModalError(null);
          toast.error(errMsg);
          speak(errMsg);
        } else {
          setEnteredPin('');
          setPinModalError(errMsg);
          toast.error(errMsg);
          speak(errMsg);
        }
      } finally {
        setIsProcessingAction(false);
      }
      return;
    }

    speak(`Inathibitisha PIN na kukamilisha muamala wa shilingi ${amt.toLocaleString()}...`);

    try {
      const cashOutCalc = computeWakalaCashOutBreakdown(amt, treasuryFeeConfig, stationCommissionRate);
      const estCommission = cashOutCalc.wakalaCommission;
      const newTxId = getStableWakalaTxId(`wth:${matchedCustomer.uid || matchedCustomer.id}:${amt}`, 'WAK-WTH');

      const txRes = await recordWakalaFaceTransaction({
        customer: {
          ...matchedCustomer,
          normalizedPhone: matchedCustomer.normalizedPhone || normalizeTzPhone(matchedCustomer.phone),
          photoUrl: matchedCustomer.avatar
        },
        txId: newTxId,
        type: 'withdraw',
        typeLabel: 'Cash-Out (Kutoa Taslimu)',
        amount: amt,
        commission: estCommission,
        customerPin: cleanPin,
        requirePin: true,
        wakalaId: wakalaProfile.wakalaId,
        wakalaName: wakalaProfile.businessName,
        terminalScope: 'wakala',
        securityMethod:
          biometricMode === 'palm'
            ? 'AI Palm Pay + PIN ya Siri (Dual Security)'
            : 'AI Face ID + PIN ya Siri (Dual Security)',
        faceConfidence: matchedCustomer.matchConfidence
      });

      pendingWakalaTxIdRef.current = null;
      const finalCommission = typeof txRes?.commission === 'number' ? txRes.commission : estCommission;
      playPaymentChime();
      triggerHapticTap();

      const nextCommVal =
        typeof txRes?.wakalaNewCommission === 'number'
          ? txRes.wakalaNewCommission
          : commissionEarned + finalCommission;
      const nextFloatVal =
        typeof txRes?.wakalaNewFloat === 'number'
          ? txRes.wakalaNewFloat
          : floatBalance + cashOutCalc.wakalaFloatCredit;
      lastTxMutationRef.current = {
        ts: Date.now(),
        floatBalance: nextFloatVal,
        commissionEarned: nextCommVal,
      };
      setCommissionEarned(nextCommVal);
      setFloatBalance(nextFloatVal);
      setServerTodayCommission((prev) => (prev ?? 0) + finalCommission);
      void loadWakalaServerProfile();

      const newTx = {
        id: newTxId,
        customer: matchedCustomer.name,
        type: 'Cash-Out (Kutoa Taslimu)',
        amount: amt,
        commission: finalCommission,
        time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
        date: 'Leo',
        status: 'completed',
        securityMethod: biometricMode === 'palm' ? 'AI Palm Pay + PIN ya Siri (Dual Security)' : 'AI Face ID + PIN ya Siri (Dual Security)'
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
      toast.success(`💸 -TZS ${amt.toLocaleString()} • Kutoa Pesa`, {
        description: `Mkabidhi mteja taslimu • 🛡️ ${biometricMode === 'palm' ? 'Palm Pay' : 'Face ID'} + PIN • 📲 Risiti imetumwa WhatsApp`,
      });

      pushNotificationService.showPaymentNotification({
        kind: 'withdraw',
        amount: amt,
        commission: finalCommission,
        customerName: matchedCustomer.name,
        customerPhone: matchedCustomer.phone,
        methodLabel: biometricMode === 'palm' ? 'Palm Pay + PIN' : 'Face ID + PIN',
        reference: newTxId,
        url: '/wakala',
      }).catch(() => {});

      // Clear matched biometric session after commit so next tx requires a fresh face/palm scan
      clearCompletedBiometricSession();
    } catch (err: any) {
      console.error('Withdraw failed:', err);
      const errMsg = String(err?.message || 'Imeshindikana kukamilisha kutoa pesa. Hakiki PIN au salio kwenye App/WhatsApp.');
      if (/tayari umekamilishwa|CONFLICT/i.test(errMsg)) {
        pendingWakalaTxIdRef.current = null;
        clearCompletedBiometricSession();
        toast.info('Muamala huu tayari umekamilishwa awali. Hakiki historia ya miamala.');
      } else if (/tayari umetumika|umeisha muda wake|Uthibitisho halisi wa uso/i.test(errMsg)) {
        clearCompletedBiometricSession();
        toast.error(errMsg);
        speak('Uthibitisho wa uso umeisha. Skani mteja tena.');
      } else if (/imesimamishwa|amefungwa|LOCKED|majaribio mengi/i.test(errMsg)) {
        setIsPinModalOpen(false);
        setEnteredPin('');
        setPinModalError(null);
        toast.error(errMsg);
        speak(errMsg);
      } else {
        setEnteredPin('');
        setPinModalError(errMsg);
        toast.error(errMsg);
        speak(errMsg);
      }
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

      // Check duplicate face against existing face-enrolled customers with different phone numbers
      const existingAll = await loadRegisteredFaceCustomers();
      const otherEnrolled = existingAll.filter(
        (c) => c.isRegistered && c.hasFaceEnrolled !== false && c.normalizedPhone !== normPhone
      );
      const dupCheck = matchFaceDescriptor(descriptor, otherEnrolled, 0.47);
      if (dupCheck.matched && dupCheck.candidate) {
        const ownerHint = maskBiometricOwnerHint(dupCheck.candidate.name, dupCheck.candidate.phone);
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([100, 60, 100]);
        }
        toast.warning(
          `Uso huu tayari umesajiliwa kwenye akaunti nyingine (${ownerHint}).`,
          { duration: 6000 }
        );
        speak('Uso huu tayari umesajiliwa kwenye akaunti nyingine ya PapoPay.');
        setIsRegisteringCustomer(false);
        return;
      }

      // Authoritative server-side duplicate face check (excludes this phone number so re-enrollment works cleanly)
      try {
        const srvDupRes = await fetch('/api/auth/check-biometric-duplicate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'face',
            descriptor,
            ...(normPhone ? { excludePhone: normPhone } : {}),
          }),
        });
        const srvDupJson = await srvDupRes.json().catch(() => null);
        if (!srvDupRes.ok || !srvDupJson?.ok) {
          toast.error(
            String(
              srvDupJson?.error ||
                'Imeshindwa kukagua usajili wa uso kwenye seva. Hakikisha una mtandao kisha jaribu tena.'
            ),
            { duration: 6000 }
          );
          speak('Imeshindwa kukagua uso kwenye seva. Tafadhali jaribu tena.');
          setIsRegisteringCustomer(false);
          return;
        }
        if (srvDupJson.biometricExists) {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate([100, 60, 100]);
          }
          const hintSuffix = srvDupJson.maskedHint ? ` (${srvDupJson.maskedHint})` : '';
          toast.warning(
            `${String(srvDupJson.message || 'Uso huu tayari umesajiliwa kwenye akaunti nyingine ya PapoPay.')}${hintSuffix}`,
            { duration: 6000 }
          );
          speak('Uso huu tayari umesajiliwa kwenye akaunti nyingine.');
          setIsRegisteringCustomer(false);
          return;
        }
      } catch (err) {
        console.warn('[WakalaDashboard] Server duplicate face check failed:', err);
        toast.error(
          'Imeshindwa kukagua usajili wa uso kwenye seva. Hakikisha una mtandao kisha jaribu tena.',
          { duration: 6000 }
        );
        speak('Hakuna muunganisho wa seva. Tafadhali jaribu tena.');
        setIsRegisteringCustomer(false);
        return;
      }

      const embId = `EMB-TZ-${Date.now()}`;
      const nidaVal = regNida.trim() || undefined;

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
        setAsCurrentDeviceProfile: false,
        enrolledByWakalaUid: user?.uid,
        enrolledByWakalaName: wakalaProfile.businessName || wakalaProfile.agentName,
        enrolledAtStationId: wakalaProfile.wakalaId
      });

      if (initDeposit > 0) {
        const cashInCalc = computeWakalaCashInBreakdown(
          initDeposit,
          treasuryFeeConfig,
          treasuryFeeConfig.wakalaDepositCommissionPercent ?? 0.3
        );
        const comm = cashInCalc.wakalaCommission;
        const txId = createUniqueTxId('WAK-DEP');
        const depRes = await recordWakalaFaceTransaction({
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
          terminalScope: 'wakala',
          securityMethod: 'AI Face Enrollment 128-D + PIN'
        });
        const finalComm = typeof depRes?.commission === 'number' ? depRes.commission : comm;
        const nextFloatVal =
          typeof depRes?.wakalaNewFloat === 'number'
            ? depRes.wakalaNewFloat
            : Math.max(0, floatBalance - cashInCalc.wakalaFloatDebit);
        const nextCommVal =
          typeof depRes?.wakalaNewCommission === 'number'
            ? depRes.wakalaNewCommission
            : commissionEarned + finalComm;
        lastTxMutationRef.current = {
          ts: Date.now(),
          floatBalance: nextFloatVal,
          commissionEarned: nextCommVal,
        };
        setFloatBalance(nextFloatVal);
        setCommissionEarned(nextCommVal);
        setServerTodayCommission((prev) => (prev ?? 0) + finalComm);
        void loadWakalaServerProfile();
        setTransactions(prev => [{
          id: txId,
          customer: saved.name,
          type: 'Cash-In (Usajili + Kuweka)',
          amount: initDeposit,
          commission: finalComm,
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
        enrolledAt: saved.enrolledAt,
        enrolledByWakalaUid: saved.enrolledByWakalaUid || user?.uid,
        enrolledByWakalaName: saved.enrolledByWakalaName || wakalaProfile.businessName,
        enrolledAtStationId: saved.enrolledAtStationId || wakalaProfile.wakalaId,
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

      const cashInCalc = computeWakalaCashInBreakdown(
        directPhoneAmount,
        treasuryFeeConfig,
        treasuryFeeConfig.wakalaDepositCommissionPercent ?? 0.3
      );
      const estCommission = cashInCalc.wakalaCommission;
      const newTxId = getStableWakalaTxId(`dir:${normPhone}:${directPhoneAmount}`, 'WAK-DEP');
      const targetName = existingCust?.name || directCustomerName.trim() || 'Mteja wa PapoPay';
      const targetAvatar = existingCust?.avatar || '';

      const txRes = await recordWakalaFaceTransaction({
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
        commission: estCommission,
        wakalaId: wakalaProfile.wakalaId,
        wakalaName: wakalaProfile.businessName,
        terminalScope: 'wakala',
        securityMethod: 'Direct Phone Deposit'
      });

      pendingWakalaTxIdRef.current = null;
      const commission = typeof txRes?.commission === 'number' ? txRes.commission : estCommission;
      if (existingCust) {
        setMatchedCustomer(existingCust);
        setIsCustomerConfirmed(true);
      }

      playPaymentChime();
      triggerHapticTap();
      const nextCommVal =
        typeof txRes?.wakalaNewCommission === 'number'
          ? txRes.wakalaNewCommission
          : commissionEarned + commission;
      const nextFloatVal =
        typeof txRes?.wakalaNewFloat === 'number'
          ? txRes.wakalaNewFloat
          : Math.max(0, floatBalance - cashInCalc.wakalaFloatDebit);
      lastTxMutationRef.current = {
        ts: Date.now(),
        floatBalance: nextFloatVal,
        commissionEarned: nextCommVal,
      };
      setCommissionEarned(nextCommVal);
      setFloatBalance(nextFloatVal);
      setServerTodayCommission((prev) => (prev ?? 0) + commission);
      void loadWakalaServerProfile();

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
      toast.success(`📲 +TZS ${directPhoneAmount.toLocaleString()} • Imewekwa kwa Simu`, {
        description: `${directPhone} • 💎 Kamisheni +TZS ${commission.toLocaleString()} • 🧾 Risiti imetumwa WhatsApp`,
      });
      pushNotificationService.showPaymentNotification({
        kind: 'direct_deposit',
        amount: directPhoneAmount,
        commission,
        customerName: targetName,
        customerPhone: directPhone,
        reference: newTxId,
        url: '/wakala',
      }).catch(() => {});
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
      const newTxId = getStableWakalaTxId(`air:${matchedCustomer.uid || matchedCustomer.id}:${airtimeNetwork}:${airtimeAmount}`, 'WAK-AIR');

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
        terminalScope: 'wakala',
        securityMethod: 'AI Face ID 1:N',
        faceConfidence: matchedCustomer.matchConfidence
      });

      pendingWakalaTxIdRef.current = null;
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
      toast.success(`⚡ TZS ${airtimeAmount.toLocaleString()} • Vocha ya ${airtimeNetwork}`, {
        description: `✅ Imetumwa kikamilifu • 💎 Kamisheni +TZS ${commission.toLocaleString()}`,
      });
      pushNotificationService.showPaymentNotification({
        kind: 'bill',
        amount: airtimeAmount,
        commission,
        customerName: matchedCustomer.name,
        customerPhone: matchedCustomer.phone,
        serviceLabel: `Vocha ${airtimeNetwork}`,
        methodLabel: biometricMode === 'palm' ? 'Palm Pay + PIN' : 'Face ID + PIN',
        reference: newTxId,
        url: '/wakala',
      }).catch(() => {});
    } catch (err: any) {
      const errMsg = String(err?.message || '');
      if (/tayari umekamilishwa|CONFLICT/i.test(errMsg)) {
        pendingWakalaTxIdRef.current = null;
        toast.info('Muamala huu tayari umekamilishwa awali.');
      } else {
        toast.error(errMsg || 'Imeshindwa kununua vocha. Mteja ahakiki salio lake kwenye App au WhatsApp.');
      }
    } finally {
      setIsProcessingAction(false);
    }
  };

  // 4. LIPA BILI (LUKU / MAJI / AZAMTV - DUAL SECURITY: FACE/PALM + PIN)
  const handleExecuteBill = () => {
    if (!matchedCustomer || isProcessingAction) return;
    if (billAmount <= 0) {
      toast.error('Weka kiasi sahihi cha bili!');
      return;
    }
    const billName = billType === 'luku' ? 'LUKU Umeme' : billType === 'daway' ? 'DAWASCO Maji' : 'AzamTV';
    setEnteredPin('');
    setPinModalError(null);
    setPinModalMode('bill');
    setPinPendingAmount(billAmount);
    setIsPinModalOpen(true);
    triggerHapticTap();
    speak(`Mteja aingize PIN yake ya siri kuidhinisha malipo ya ${billName} shilingi ${billAmount.toLocaleString()}.`);
  };

  // Server-backed Float Top-Up Request (persisted for Admin verification & settlement)
  const handleTopUpFloat = async () => {
    const amt = Math.round(Number(floatTopUpAmount) || 0);
    if (amt < 5000) {
      toast.error('Kiwango cha chini cha kuongeza Float ni TZS 5,000.');
      return;
    }
    const isCash = floatTopUpMethod === 'cash';
    const isBank = floatTopUpMethod === 'bank';
    if (!isCash && !floatTopUpRef.trim() && !floatTopUpSenderPhone.trim()) {
      toast.error(
        isBank
          ? 'Weka namba ya risiti/muamala wa benki au jina la mlipaji.'
          : 'Weka namba ya uthibitisho (SMS Ref) au namba ya simu uliyotumia kulipa.'
      );
      return;
    }
    if (isCash && !floatTopUpOfficeBranch.trim()) {
      toast.error('Taja ofisi au tawi la PapoPay utakapolipia / ulipolipia keshi.');
      return;
    }
    setIsSubmittingFloatTopUp(true);
    try {
      const headers = await getBiometricRequestHeaders();
      const resp = await fetch('/api/wakala/float-topup', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          amount: amt,
          method: floatTopUpMethod,
          reference: floatTopUpRef.trim() || undefined,
          senderPhone: floatTopUpSenderPhone.trim() || undefined,
          payerName: floatTopUpPayerName.trim() || undefined,
          officeBranch: floatTopUpOfficeBranch.trim() || undefined,
          note: floatTopUpNote.trim() || undefined,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Imeshindwa kutuma ombi la Float.');
        return;
      }
      setFloatTopUpRef('');
      setFloatTopUpSenderPhone('');
      setFloatTopUpPayerName('');
      setFloatTopUpOfficeBranch('');
      setFloatTopUpNote('');
      setIsFloatModalOpen(false);
      await loadWakalaServerProfile();
      toast.success(json.message || `Ombi la Float ya TZS ${amt.toLocaleString()} limetumwa kwa Admin!`);
      speak(`Ombi la Float ya shilingi ${amt >= 1000000 ? (amt / 1000000).toFixed(1) + ' milioni' : amt.toLocaleString()} limehifadhiwa. Subiri uthibitisho wa Admin.`);
    } catch (err: any) {
      toast.error(err?.message || 'Hitilafu ya mtandao wakati wa kuongeza Float.');
    } finally {
      setIsSubmittingFloatTopUp(false);
    }
  };

  // Open Commission Transfer Modal
  const handleWithdrawCommission = () => {
    if (commissionEarned < 500) {
      toast.error(`Kamisheni yako ni TZS ${commissionEarned.toLocaleString()} (Kima cha chini TZS 500).`);
      return;
    }
    setCommAmountInput(String(Math.round(commissionEarned)));
    setCommPhone(wakalaProfile.phone || '');
    setIsCommModalOpen(true);
  };

  const handleConfirmWithdrawCommission = async () => {
    const amt = Math.round(Number(commAmountInput || commissionEarned));
    if (!Number.isFinite(amt) || amt < 500) {
      toast.error('Weka kiasi cha kuanzia TZS 500.');
      return;
    }
    setIsWithdrawingComm(true);
    try {
      const headers = await getBiometricRequestHeaders();
      const resp = await fetch('/api/wakala/commission-withdraw', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          amount: amt,
          destination: commDest,
          phone: commPhone.trim() || wakalaProfile.phone,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Imeshindikana kuhamisha kamisheni.');
        return;
      }
      const nextCommVal = typeof json.newCommissionBalance === 'number' ? json.newCommissionBalance : commissionEarned;
      const nextFloatVal = typeof json.newFloatBalance === 'number' ? json.newFloatBalance : floatBalance;
      lastTxMutationRef.current = {
        ts: Date.now(),
        floatBalance: nextFloatVal,
        commissionEarned: nextCommVal,
      };
      if (typeof json.newCommissionBalance === 'number') setCommissionEarned(json.newCommissionBalance);
      if (typeof json.newFloatBalance === 'number') setFloatBalance(json.newFloatBalance);
      setIsCommModalOpen(false);
      await loadWakalaServerProfile();
      toast.success(json.message || `💎 TZS ${amt.toLocaleString()} • Kamisheni Imehamishwa`);
      pushNotificationService.showPaymentNotification({
        kind: 'commission',
        amount: amt,
        methodLabel: commDest === 'float' ? 'Umeongezwa kwenye Float' : `Imetumwa ${commPhone.trim() || wakalaProfile.phone}`,
        businessName: wakalaProfile.businessName,
        url: '/wakala',
      }).catch(() => {});
      speak(`Kamisheni ya shilingi ${amt.toLocaleString()} imehamishwa kikamilifu.`);
    } catch (err: any) {
      toast.error(err?.message || 'Hitilafu ya mtandao.');
    } finally {
      setIsWithdrawingComm(false);
    }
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
      enrolledAt: custData?.enrolledAt || new Date().toISOString(),
      enrolledByWakalaUid: custData?.enrolledByWakalaUid || user?.uid,
      enrolledByWakalaName: custData?.enrolledByWakalaName || wakalaProfile.businessName,
      enrolledAtStationId: custData?.enrolledAtStationId || wakalaProfile.wakalaId,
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

  if (authLoading) return null;
  if (!user) return <Navigate to="/wakala/login" replace />;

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
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h1 className="text-sm sm:text-lg font-bold tracking-tight text-white whitespace-nowrap">
                  PapoPay Wakala
                </h1>
                <span className="text-[10px] sm:text-xs font-mono text-emerald-300 tabular-nums whitespace-nowrap">
                  {wakalaProfile.wakalaId}
                </span>
              </div>
              <p className="text-[10px] sm:text-xs text-neutral-400 flex items-center gap-1.5 mt-0.5 truncate">
                <span className="truncate max-w-[140px] sm:max-w-xs">{wakalaProfile.businessName}</span>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                <span className="hidden sm:flex items-center gap-1 text-neutral-500 truncate"><MapPin className="w-3 h-3 shrink-0" /> {formatLocationText(wakalaProfile.location, 'Tanzania')}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <PWAInstallButton variant="dark" compact label="App ya Wakala" />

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
              onClick={async () => {
                localStorage.removeItem('papopay_current_wakala');
                localStorage.removeItem('papopay_active_role');
                await logout();
                toast.info("Umetoka kwenye Portal ya Wakala.");
                navigate('/wakala/login', { replace: true });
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
        {stationBlocked && (
          <div className="mb-3 p-3 rounded-2xl bg-red-950/70 border border-red-500/50 text-red-200 text-xs font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>Kituo chako kimesimamishwa kwa muda na Msimamizi (Admin). Miamala mipya imezuiwa hadi kitakapoidhinishwa.</span>
          </div>
        )}
        {!stationBlocked && (floatBalance <= 0 || floatRequests.some((fr: any) => fr.status === 'pending')) && (
          <div className="mb-3 p-3 rounded-2xl bg-cyan-950/50 border border-cyan-500/35 text-cyan-100 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start sm:items-center gap-2">
              <Wallet className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                {floatRequests.some((fr: any) => fr.status === 'pending')
                  ? `Una maombi ${floatRequests.filter((fr: any) => fr.status === 'pending').length} ya Float yanayosubiri uthibitisho wa Admin.`
                  : 'Float yako ni TZS 0. Omba kuongeza Float kwa M-Pesa, Tigo Pesa, Airtel Money, HaloPesa, Benki, Lipa Namba au Keshi ofisini ili uanze kufanya kazi.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsFloatModalOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-black text-[11px] uppercase whitespace-nowrap cursor-pointer shrink-0"
            >
              Ongeza Float
            </button>
          </div>
        )}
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
              <p className="text-xs font-mono font-bold text-emerald-400">
                +TZS {Math.max(
                  serverTodayCommission ?? 0,
                  transactions
                    .filter((t) => t.date === 'Leo' && t.status !== 'failed' && t.status !== 'cancelled')
                    .reduce((sum, t) => sum + Number(t.commission || 0), 0)
                ).toLocaleString()}
              </p>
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
              <div className="text-sm sm:text-2xl lg:text-3xl font-bold font-mono tabular-nums text-cyan-300 truncate">
                TZS {floatBalance.toLocaleString()}
              </div>
              <p className="text-[10px] sm:text-[11px] text-neutral-400 mt-0.5 truncate">Kwa Kuweka (Cash-In)</p>
            </div>
            <button
              type="button"
              onClick={() => setIsFloatModalOpen(true)}
              className="mt-1 sm:mt-2 min-h-[40px] py-2 px-3 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-300 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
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
              <div className="text-sm sm:text-2xl lg:text-3xl font-bold font-mono tabular-nums text-emerald-400 truncate">
                +TZS {commissionEarned.toLocaleString()}
              </div>
              <p className="text-[10px] sm:text-[11px] text-neutral-400 mt-0.5 truncate">
                Faida ya leo: +TZS {Math.max(
                  serverTodayCommission ?? 0,
                  transactions
                    .filter((t) => t.date === 'Leo' && t.status !== 'failed' && t.status !== 'cancelled')
                    .reduce((sum, t) => sum + Number(t.commission || 0), 0)
                ).toLocaleString()}
              </p>
            </div>
            <button
              type="button"
              onClick={handleWithdrawCommission}
              className="mt-1 sm:mt-2 min-h-[40px] py-2 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Toa Kamisheni</span>
            </button>
          </div>

          {/* Card 3: Cash-In Completed */}
          <div className="p-3 sm:p-5 rounded-2xl sm:rounded-3xl bg-[#0e1424] border border-white/10 shadow-lg flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[10px] sm:text-xs font-semibold text-neutral-400 truncate">Kuweka (Cash-In)</span>
              <div className="w-6 h-6 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-cyan-500/10 text-cyan-400 flex items-center justify-center shrink-0">
                <ArrowDownLeft className="w-3.5 h-3.5 sm:w-5 sm:h-5" />
              </div>
            </div>
            <div className="my-1 sm:my-2">
              <div className="text-sm sm:text-2xl font-bold font-mono tabular-nums text-white truncate">
                {transactions.filter(t => t.type.includes('Kuweka')).length} Miamala
              </div>
              <p className="text-[10px] sm:text-[11px] text-neutral-400 mt-0.5 truncate">Uthibitisho wa Sura Papo Hapo</p>
            </div>
            <span className="text-[10px] text-emerald-400 font-medium truncate">
              Bila PIN au Kadi
            </span>
          </div>

          {/* Card 4: Cash-Out Completed */}
          <div className="p-3 sm:p-5 rounded-2xl sm:rounded-3xl bg-[#0e1424] border border-white/10 shadow-lg flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[10px] sm:text-xs font-semibold text-neutral-400 truncate">Kutoa (Cash-Out)</span>
              <div className="w-6 h-6 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0">
                <ArrowUpRight className="w-3.5 h-3.5 sm:w-5 sm:h-5" />
              </div>
            </div>
            <div className="my-1 sm:my-2">
              <div className="text-sm sm:text-2xl font-bold font-mono tabular-nums text-white truncate">
                {transactions.filter(t => t.type.includes('Kutoa') || t.type.includes('Vocha') || t.type.includes('Bili')).length} Miamala
              </div>
              <p className="text-[10px] sm:text-[11px] text-neutral-400 mt-0.5 truncate">Kutoa Pesa kwa Tabasamu</p>
            </div>
            <span className="text-[10px] text-amber-400 font-medium truncate">
              Uso Pekee (Cardless)
            </span>
          </div>
        </div>

        {/* MOBILE SEGMENTED VIEW CONTROLLER (< lg) */}
        <div className="lg:hidden w-full mt-3 sticky top-[48px] z-30 bg-[#0c1222]/95 backdrop-blur-md p-1 rounded-2xl border border-white/10 shadow-xl">
          <div className="grid grid-cols-4 gap-1">
            <button
              type="button"
              onClick={() => { setPortalMode('wakala_kiosk'); setMobileTab('pos'); triggerHapticTap(); }}
              className={`py-2 px-1 rounded-xl text-[10px] font-black uppercase tracking-tight flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                portalMode === 'wakala_kiosk' && mobileTab === 'pos'
                  ? 'bg-emerald-500 text-neutral-950 shadow-md font-black'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Store className="w-4 h-4" />
              <span className="truncate">1. Kituo</span>
            </button>

            <button
              type="button"
              onClick={() => { setPortalMode('my_customers'); setMobileTab('customers'); triggerHapticTap(); }}
              className={`py-2 px-1 rounded-xl text-[10px] font-black uppercase tracking-tight flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                portalMode === 'my_customers'
                  ? 'bg-cyan-500 text-neutral-950 shadow-md font-black'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Users className="w-4 h-4" />
              <span className="truncate">2. Wateja ({myRegisteredCustomers.length})</span>
            </button>

            <button
              type="button"
              onClick={() => { setPortalMode('wakala_kiosk'); setMobileTab('camera'); triggerHapticTap(); }}
              className={`py-2 px-1 rounded-xl text-[10px] font-black uppercase tracking-tight flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                portalMode === 'wakala_kiosk' && mobileTab === 'camera'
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

        {/* DESKTOP TAB CONTROLS: KITUO CHA WAKALA vs WATEJA NILIOWASAJILI vs MIAMALA */}
        <div className="hidden lg:flex mt-6 flex-row items-center justify-between gap-3 border-b border-white/10 pb-4 w-full">
          {/* Main Mode Tabs */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPortalMode('wakala_kiosk');
                triggerHapticTap();
              }}
              className={`py-3 px-4 rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer ${
                portalMode === 'wakala_kiosk'
                  ? 'bg-emerald-500 text-neutral-950 shadow-lg shadow-emerald-500/30'
                  : 'bg-white/5 text-neutral-400 hover:text-white'
              }`}
            >
              <Store className="w-4 h-4 shrink-0" />
              <span>1. Kituo cha Wakala</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPortalMode('my_customers');
                triggerHapticTap();
              }}
              className={`py-3 px-4 rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer ${
                portalMode === 'my_customers'
                  ? 'bg-cyan-500 text-neutral-950 shadow-lg shadow-cyan-500/30'
                  : 'bg-white/5 text-neutral-400 hover:text-white'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>2. Wateja Niliowasajili ({myRegisteredCustomers.length})</span>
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
              <span>3. Miamala Yangu ({transactions.length})</span>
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
                  if (isCameraOpen) {
                    stopCamera();
                    toast.info('Kamera imefungwa.');
                  } else {
                    openCameraForScan();
                  }
                }}
                className={`px-3 py-1.5 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-all text-xs cursor-pointer ${
                  isCameraOpen
                    ? 'bg-emerald-500 text-neutral-950 shadow-md'
                    : 'bg-cyan-500 text-neutral-950 shadow-md hover:bg-cyan-400'
                }`}
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span>{isCameraOpen ? 'Funga Kamera' : 'Washa Kamera'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (detectionMode === 'live_camera') {
                  openCameraForScan();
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

        {/* TAB 1: KITUO CHA WAKALA WITH LIVE FACE/PALM TRACKING & DATABASE SEARCH */}
        {(portalMode === 'wakala_kiosk' && mobileTab !== 'ledger') && (
          <div className="mt-4 sm:mt-6 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
            {/* LEFT COLUMN: LIVE BIOMETRIC CAMERA & TRACKING (6 COLS ON DESKTOP, CONDITIONAL ON PHONE) */}
            <div className={`lg:col-span-6 flex flex-col space-y-4 ${
              mobileTab === 'camera' || mobileTab === 'customers' ? 'flex' : 'hidden lg:flex'
            }`}>
              <div className={`relative w-full min-h-[290px] sm:min-h-[340px] aspect-[4/3] rounded-3xl overflow-hidden border-2 transition-all duration-300 ${
                effectiveScreenLight
                  ? 'border-white shadow-[0_0_55px_rgba(255,255,255,0.75)] ring-4 ring-white/60'
                  : biometricMode === 'palm'
                  ? 'border-teal-400/50 shadow-2xl shadow-emerald-950/60'
                  : 'border-emerald-500/40 shadow-2xl shadow-emerald-950/60'
              } bg-black flex items-center justify-center`}>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-200 ${
                    isCameraOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  } ${cameraFacing === 'user' ? 'scale-x-[-1]' : ''}`}
                />

                {!isCameraOpen && capturedScanPreview && searchState !== 'idle_no_face' && (
                  <img
                    src={capturedScanPreview}
                    alt="Picha Iliyoskaniwa"
                    className="absolute inset-0 w-full h-full object-cover opacity-35"
                  />
                )}

                {/* Biometric Face or Palm Mesh & Real Video Tracking HUD (runs ONLY while camera is open) */}
                {isCameraOpen && (
                  biometricMode === 'palm' ? (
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
                  )
                )}

                {/* STANDBY CAMERA CLOSED PROMPT OVERLAY (Clean, Uncluttered, Zero Overlap) */}
                {!isCameraOpen && searchState === 'idle_no_face' && (
                  <div className="absolute inset-0 z-20 bg-gradient-to-br from-[#070f1d] via-[#091526] to-[#050a14] flex flex-col items-center justify-center p-5 sm:p-6 text-center">
                    <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-cyan-500/15 border border-cyan-400/35 text-cyan-300 flex items-center justify-center shadow-[0_0_24px_rgba(6,182,212,0.18)] mb-3 shrink-0">
                      {biometricMode === 'palm' ? <Hand className="w-7 h-7 sm:w-8 sm:h-8" /> : <Camera className="w-7 h-7 sm:w-8 sm:h-8" />}
                    </div>
                    <h3 className="text-sm sm:text-base font-black text-white leading-snug">
                      {biometricMode === 'palm'
                        ? 'Bonyeza Kufungua Kamera ya Kiganja'
                        : 'Bonyeza Kufungua Kamera ya Uso'}
                    </h3>
                    <p className="text-[11px] sm:text-xs text-neutral-400 leading-relaxed max-w-xs mt-1 mb-4">
                      Kamera itafunguka ukibonyeza kitufe hiki na itajifunga kiotomatiki baada ya kuskani mteja.
                    </p>
                    <button
                      type="button"
                      onClick={() => openCameraForScan()}
                      className="px-5 py-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-neutral-950 font-black text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg shadow-cyan-500/25 active:scale-95 transition-all cursor-pointer"
                    >
                      <Camera className="w-4 h-4 shrink-0" />
                      <span>Washa Kamera Kuskani</span>
                    </button>
                  </div>
                )}

                {/* Top Floating Glass Header (Shown ONLY when camera is active or showing scan result) */}
                {(isCameraOpen || searchState !== 'idle_no_face') && (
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
                        : isCameraOpen && liveFaceDetected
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
                          : isCameraOpen && liveFaceDetected
                          ? 'bg-cyan-400 shadow-[0_0_8px_#22d3ee]'
                          : isCameraOpen
                          ? 'bg-emerald-400'
                          : 'bg-neutral-500'
                      }`} />
                      <span className="font-medium tracking-tight truncate max-w-[185px] sm:max-w-[270px]">
                        {searchState === 'searching_db'
                          ? 'Inachanganua...'
                          : searchState === 'customer_found'
                          ? 'Mteja Ametambuliwa ✓'
                          : searchState === 'unregistered'
                          ? biometricMode === 'palm' ? 'Kiganja Hakipo' : 'Sura Haipo'
                          : !isCameraOpen
                          ? 'Kamera Imezimwa'
                          : liveFaceDetected
                          ? `${liveQualityHint} · ${Math.round(liveConfidence)}%`
                          : biometricMode === 'palm' ? 'Weka Kiganja Wazi' : 'Tazama Kamera Moja kwa Moja'}
                      </span>
                    </span>
                    {isCameraOpen && searchState === 'idle_no_face' && (pendingCashOutFromStandby || pendingCashInFromStandby) && (
                      <span className={`px-2.5 py-1 rounded-full backdrop-blur-md text-[10px] font-black font-mono border shadow-lg whitespace-nowrap ${
                        pendingCashOutFromStandby
                          ? 'bg-amber-500/90 text-neutral-950 border-amber-300'
                          : 'bg-emerald-500/90 text-neutral-950 border-emerald-300'
                      }`}>
                        {pendingCashOutFromStandby
                          ? `TOA: TZS ${withdrawAmount.toLocaleString()}`
                          : `WEKA: TZS ${depositAmount.toLocaleString()}`}
                      </span>
                    )}
                  </div>

                  {/* Camera Flip / Torch / Close Buttons */}
                  {isCameraOpen && (
                    <div className="pointer-events-auto flex items-center gap-1.5">
                      {cameraFacing === 'user' ? (
                        <button
                          type="button"
                          onClick={() => setScreenLightOn((prev) => !prev)}
                          className={`px-2.5 py-1 rounded-full backdrop-blur-md border flex items-center gap-1 text-[10px] sm:text-[11px] font-bold shadow-lg cursor-pointer active:scale-95 transition-all ${
                            effectiveScreenLight
                              ? 'bg-amber-300 text-neutral-950 border-amber-200'
                              : 'bg-black/70 hover:bg-black/90 text-amber-300 border-white/15'
                          }`}
                          title="Washa / Zima Mwanga wa Skrini (Usiku)"
                        >
                          <Sun className="w-3.5 h-3.5 shrink-0" />
                          <span className="hidden sm:inline">{effectiveScreenLight ? 'Mwanga ON' : 'Mwanga'}</span>
                        </button>
                      ) : (
                        torchSupported && (
                          <button
                            type="button"
                            onClick={toggleTorch}
                            className={`px-2.5 py-1 rounded-full backdrop-blur-md border flex items-center gap-1 text-[10px] sm:text-[11px] font-bold shadow-lg cursor-pointer active:scale-95 transition-all ${
                              torchEnabled
                                ? 'bg-amber-400 text-neutral-950 border-amber-300'
                                : 'bg-black/70 hover:bg-black/90 text-amber-300 border-white/15'
                            }`}
                            title="Washa / Zima Tochi"
                          >
                            <Flashlight className="w-3.5 h-3.5 shrink-0" />
                            <span className="hidden sm:inline">{torchEnabled ? 'Tochi ON' : 'Tochi'}</span>
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        onClick={toggleCameraFacing}
                        className="px-2.5 py-1 rounded-full bg-black/70 hover:bg-black/90 backdrop-blur-md text-cyan-300 border border-white/15 flex items-center gap-1.5 text-[10px] sm:text-[11px] font-bold shadow-lg cursor-pointer active:scale-95 transition-all"
                        title="Geuza Kamera (Mbele / Nyuma)"
                      >
                        <SwitchCamera className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span className="hidden sm:inline">{cameraFacing === 'user' ? 'Mbele' : 'Nyuma'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="px-2.5 py-1 rounded-full bg-rose-950/80 hover:bg-rose-900 backdrop-blur-md text-rose-200 border border-rose-500/40 flex items-center gap-1 text-[10px] sm:text-[11px] font-bold shadow-lg cursor-pointer active:scale-95 transition-all"
                        title="Funga Kamera"
                      >
                        <X className="w-3.5 h-3.5 shrink-0" />
                        <span className="hidden sm:inline">Funga</span>
                      </button>
                    </div>
                  )}
                  </div>
                )}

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

                    <div className="mt-3 sm:mt-4 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => (biometricMode === 'palm' ? setIsPalmEnrollOpen(true) : setIsEnrollOpen(true))}
                        className="px-4 sm:px-5 py-2.5 sm:py-3 rounded-xl sm:rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center gap-2 active:scale-95 transition-all cursor-pointer"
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
                      <button
                        type="button"
                        onClick={() => openCameraForScan()}
                        className="px-4 py-2.5 sm:py-3 rounded-xl sm:rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center gap-2 border border-white/15 active:scale-95 transition-all cursor-pointer"
                      >
                        <Camera className="w-4 h-4 text-cyan-300 shrink-0" />
                        <span>Skani Tena</span>
                      </button>
                    </div>
                  </motion.div>
                )}

                {/* Active Liveness Challenge Prompt HUD (ONLY while camera is open & scanning) */}
                {isCameraOpen && requireSmileOrBlink && searchState === 'idle_no_face' && (
                  <div className="absolute bottom-3 inset-x-3 z-20 flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-black/80 backdrop-blur-md border border-cyan-500/40 shadow-lg">
                    <div className="min-w-0">
                      <p className="text-[10px] font-black uppercase tracking-wider text-cyan-300 truncate">
                        {activeChallenge.completed
                          ? 'Uhai Umethibitishwa ✓'
                          : `Uhai: ${activeChallenge.promptSw} (${activeChallenge.progress}/${activeChallenge.targetCount})`}
                      </p>
                      <p className="text-[9px] text-neutral-400 truncate">{activeChallenge.subHintSw}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveChallenge(createRandomLivenessChallenge(biometricMode))}
                      className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[9px] font-bold text-white shrink-0 cursor-pointer"
                    >
                      Badili
                    </button>
                  </div>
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
                {/* Primary Scan / Rescan Button (avoid duplicate button while idle standby card already shows it) */}
                {(searchState === 'searching_db' || isCameraOpen || searchState === 'customer_found' || searchState === 'unregistered') && (
                  <div className="flex items-center gap-2 flex-1 sm:flex-initial">
                    {searchState === 'searching_db' ? (
                      <button
                        type="button"
                        disabled
                        className="w-full sm:w-auto px-4 py-2 rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-400/30 text-xs font-bold flex items-center justify-center gap-2"
                      >
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Inachanganua...</span>
                      </button>
                    ) : !isCameraOpen ? (
                      <button
                        type="button"
                        onClick={() => openCameraForScan()}
                        className="w-full sm:w-auto px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-neutral-950 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-cyan-500/25 active:scale-95 transition-all cursor-pointer"
                      >
                        <Camera className="w-4 h-4 shrink-0" />
                        <span>Washa Kamera (Skani Mwingine)</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => executeLiveCameraSearch()}
                          className="flex-1 sm:flex-initial px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-neutral-950 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 active:scale-95 transition-all cursor-pointer"
                        >
                          <ScanFace className="w-4 h-4 shrink-0" />
                          <span>Skani Mteja Sasa</span>
                        </button>
                        <button
                          type="button"
                          onClick={stopCamera}
                          className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Funga</span>
                        </button>
                      </>
                    )}
                  </div>
                )}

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
                <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto justify-between sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setRequireSmileOrBlink(!requireSmileOrBlink)}
                    className={`px-2.5 py-1 rounded-xl border text-[10px] font-bold transition-all cursor-pointer shrink-0 ${
                      requireSmileOrBlink
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                        : 'bg-white/5 border-white/10 text-neutral-400 hover:text-white'
                    }`}
                    title="Zuia picha/video feki kwa kutaka tabasamu au kupepesa macho"
                  >
                    Liveness: {requireSmileOrBlink ? 'ON' : 'OFF'}
                  </button>

                  <div className="flex items-center gap-0.5 bg-black/60 p-1 rounded-xl border border-white/10 text-[10px] shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setHudMode('mesh');
                        triggerHapticTap();
                      }}
                      className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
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
                      className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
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
                      className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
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
                    <span className="px-2.5 py-1 rounded-xl bg-white/5 text-[10px] text-cyan-300 font-mono border border-white/10 flex items-center gap-1.5">
                      <Camera className="w-3 h-3 text-cyan-400" />
                      <span>Modi ya Live Camera</span>
                    </span>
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
                          <span className={`w-2 h-2 rounded-full ${isCameraOpen && liveFaceDetected ? 'bg-emerald-400 animate-pulse' : isCameraOpen ? 'bg-cyan-400' : 'bg-neutral-600'}`} />
                          <span className="text-neutral-300">
                            {!isCameraOpen
                              ? 'Kamera imezimwa (Bofya Washa Kamera Kuskani)'
                              : liveFaceDetected
                              ? '📸 Uso Upo Kwenye Lensi (Tracking Active)'
                              : 'Kamera inasubiri uso mbele ya simu/kamera'}
                          </span>
                        </div>
                        <span className="text-[10px] text-cyan-400 font-mono">
                          {isCameraOpen && liveFaceDetected ? `Alama: ${liveConfidence}% | Umbali: ~${liveDistance}cm` : isCameraOpen ? 'Mteja asimame mbele ya lenzi' : 'Standby'}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl border border-dashed border-cyan-500/30 bg-cyan-950/20 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-2xl bg-cyan-500/20 text-cyan-400 border border-cyan-400/30 flex items-center justify-center shrink-0">
                        {isCameraOpen ? <ScanFace className="w-5 h-5 animate-pulse" /> : <Camera className="w-5 h-5" />}
                      </div>
                      <div>
                        <p className="text-xs font-black text-white">
                          {isCameraOpen ? 'Kamera Inasubiri Mteja Husika' : 'Kamera Imezimwa (Standby)'}
                        </p>
                        <p className="text-[11px] text-neutral-400">
                          {!isCameraOpen
                            ? 'Bofya kitufe cha kamera kufungua lenzi, kisha itajifunga kiotomatiki baada ya skani.'
                            : liveFaceDetected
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
                                c.biometricBlocked
                                  ? 'text-rose-400'
                                  : c.isRegistered
                                  ? 'text-emerald-400'
                                  : c.hasAccountButNoFace
                                  ? 'text-amber-400'
                                  : 'text-neutral-500'
                              }`}>
                                {c.biometricBlocked
                                  ? '🚫 Imeblokwa'
                                  : c.isRegistered
                                  ? '✓ Verified'
                                  : c.hasAccountButNoFace
                                  ? '⚠️ Bado Uso'
                                  : '❌ Hajajisajili'}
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
                          <span>Ada ya Kuweka (Mteja):</span>
                          <span className="font-mono font-bold text-amber-400">
                            TZS {faceCashInBreakdown.customerFee.toLocaleString()}
                          </span>
                        </div>
                        <div className="flex justify-between text-neutral-400">
                          <span>Itakayoingia Pochi ya Mteja:</span>
                          <span className="font-mono font-bold text-white">
                            TZS {faceCashInBreakdown.netCreditedToCustomer.toLocaleString()}
                          </span>
                        </div>
                        <div className="flex justify-between text-neutral-400">
                          <span>Kamisheni Yako (Akaunti ya Kamisheni):</span>
                          <span className="font-mono font-bold text-emerald-400">
                            +TZS {faceCashInBreakdown.wakalaCommission.toLocaleString()}
                          </span>
                        </div>
                        <div className="flex justify-between text-neutral-400 pt-2 border-t border-white/10">
                          <span>Float Yako Baada ya Kuweka:</span>
                          <span className="font-mono font-bold text-cyan-300">
                            TZS {Math.max(0, floatBalance - faceCashInBreakdown.wakalaFloatDebit).toLocaleString()}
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
                          <span>Ada ya Kutoa (Mteja):</span>
                          <span className="font-mono font-bold text-amber-400">
                            TZS {faceCashOutBreakdown.customerFee.toLocaleString()}
                          </span>
                        </div>
                        <div className="flex justify-between text-neutral-400">
                          <span>Jumla Itakayokatwa Pochi:</span>
                          <span className="font-mono font-bold text-rose-400">
                            TZS {faceCashOutBreakdown.totalCustomerDebit.toLocaleString()}
                          </span>
                        </div>
                        <div className="flex justify-between text-neutral-400 pt-2 border-t border-white/10">
                          <span>Kamisheni Yako (Akaunti ya Kamisheni · {stationCommissionRate.toFixed(1)}%):</span>
                          <span className="font-mono font-bold text-emerald-400">
                            +TZS {faceCashOutBreakdown.wakalaCommission.toLocaleString()}
                          </span>
                        </div>
                        <div className="flex justify-between text-neutral-400">
                          <span>Float Yako Baada ya Kutoa (+Keshi uliyompa):</span>
                          <span className="font-mono font-bold text-cyan-300">
                            TZS {(floatBalance + faceCashOutBreakdown.wakalaFloatCredit).toLocaleString()}
                          </span>
                        </div>
                        {typeof matchedCustomer.remainingDailyLimit === 'number' && (
                          <div className="flex justify-between text-neutral-400 pt-1">
                            <span>Kikomo cha Siku Kilichobaki:</span>
                            <span
                              className={`font-mono font-bold ${
                                faceCashOutBreakdown.totalCustomerDebit > matchedCustomer.remainingDailyLimit
                                  ? 'text-rose-400'
                                  : 'text-emerald-300'
                              }`}
                            >
                              TZS {matchedCustomer.remainingDailyLimit.toLocaleString()}
                            </span>
                          </div>
                        )}
                      </div>

                      {typeof matchedCustomer.remainingDailyLimit === 'number' &&
                        faceCashOutBreakdown.totalCustomerDebit > matchedCustomer.remainingDailyLimit && (
                          <div className="px-3 py-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-[11px] text-rose-200 flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                            <span>
                              Kiasi hiki (pamoja na ada) kinazidi kikomo cha siku kilichobaki (TZS {matchedCustomer.remainingDailyLimit.toLocaleString()}).
                            </span>
                          </div>
                        )}

                      {withdrawAmount >= 100000 && (
                        <div className="px-3 py-2.5 rounded-xl bg-amber-500/15 border border-amber-400/40 text-[11px] text-amber-200 flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                          <span>
                            Kutoa kiasi kikubwa: Hakikisha jina la mteja na tarakimu za <strong>TZS {withdrawAmount.toLocaleString()}</strong> ziko sahihi kabla ya kukabidhi fedha taslimu.
                          </span>
                        </div>
                      )}

                      {matchedCustomer.source !== 'demo' && !matchedCustomer.biometricAssertionToken && (
                        <div className="px-3 py-2.5 rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-[11px] text-cyan-200 flex items-start gap-2">
                          <ScanFace className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
                          <span>
                            Kwa usalama wa akaunti, thibitisha sura (au kiganja) ya mteja huyu kwanza, kisha ataweka PIN yake ili kutoa pesa.
                          </span>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={isProcessingAction || withdrawAmount <= 0}
                        onClick={() => handleExecuteWithdraw()}
                        className="w-full py-4 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/25 flex items-center justify-center gap-2 active:scale-98 transition-all disabled:opacity-60 cursor-pointer"
                      >
                        {isProcessingAction ? (
                          <RefreshCw className="w-5 h-5 animate-spin" />
                        ) : matchedCustomer.source !== 'demo' && !matchedCustomer.biometricAssertionToken ? (
                          <ScanFace className="w-5 h-5" />
                        ) : (
                          <Coins className="w-5 h-5" />
                        )}
                        <span>
                          {isProcessingAction
                            ? 'Inaidhinisha Kutoa...'
                            : matchedCustomer.source !== 'demo' && !matchedCustomer.biometricAssertionToken
                            ? `Thibitisha Sura ya Mteja (Toa TZS ${withdrawAmount.toLocaleString()})`
                            : `Weka PIN & Toa TZS ${withdrawAmount.toLocaleString()}`}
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
                  /* KITUO CHA WAKALA STANDBY HUB: INSTANT CUSTOMER QUEUE, DIRECT PHONE DEPOSIT & BIOMETRIC SCAN */
                  <div className="bg-[#0c1322] p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-white/10 shadow-xl space-y-4">
                    {/* Header */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/10">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                          <h3 className="text-sm sm:text-base font-black text-white">Kituo cha Wakala - Hudumia Mteja</h3>
                        </div>
                        <p className="text-[11px] text-neutral-400 mt-0.5">
                          Chagua mteja aliyepo kituoni, weka pesa kwa namba ya simu, au tumia utambuzi wa uso/kiganja
                        </p>
                      </div>

                      {/* Standby Action Switcher Tabs */}
                      <div className="flex flex-wrap items-center gap-1 p-1 bg-black/50 rounded-xl border border-white/10 shrink-0 self-start sm:self-auto">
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
                          <span>Wateja</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => { setPosStandbyTab('withdraw_face'); triggerHapticTap(); }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                            posStandbyTab === 'withdraw_face'
                              ? 'bg-amber-500 text-neutral-950 font-black shadow-md'
                              : 'text-amber-300/90 hover:text-amber-200'
                          }`}
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          <span>Toa Pesa</span>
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

                    {/* TAB 1: WAKALA CUSTOMER QUEUE & SEARCH */}
                    {posStandbyTab === 'queue' && (
                      <div className="space-y-3">
                        {/* Scope Filter Toggle: Niliowasajili vs Mtandao Wote */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1 bg-black/50 p-1 rounded-xl border border-white/10 text-[10px]">
                            <button
                              type="button"
                              onClick={() => setKioskQueueScope('mine')}
                              className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                                kioskQueueScope === 'mine'
                                  ? 'bg-emerald-500 text-neutral-950 font-black'
                                  : 'text-neutral-400 hover:text-white'
                              }`}
                            >
                              Niliowasajili ({myRegisteredCustomers.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setKioskQueueScope('all')}
                              className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                                kioskQueueScope === 'all'
                                  ? 'bg-cyan-500 text-neutral-950 font-black'
                                  : 'text-neutral-400 hover:text-white'
                              }`}
                            >
                              Mtandao Wote ({customers.length})
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPortalMode('my_customers')}
                            className="text-[11px] font-bold text-cyan-400 hover:text-cyan-300 cursor-pointer"
                          >
                            Simamia Wateja Wangu →
                          </button>
                        </div>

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
                          {kioskQueueCustomers
                            .filter(c => {
                              const q = posSearchQuery.toLowerCase().trim();
                              return !q || c.name.toLowerCase().includes(q) || c.phone.includes(q);
                            })
                            .length === 0 ? (
                            <div className="p-6 text-center rounded-2xl bg-black/30 border border-dashed border-white/10 space-y-2">
                              <p className="text-xs text-neutral-400">
                                {kioskQueueScope === 'mine'
                                  ? 'Bado hujasajili mteja yeyote chini ya kituo hiki.'
                                  : 'Hakuna mteja anayelingana na utafutaji.'}
                              </p>
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setIsEnrollOpen(true)}
                                  className="px-3 py-1.5 rounded-xl bg-emerald-500 text-neutral-950 font-black text-[11px] cursor-pointer"
                                >
                                  + Sajili Uso Mpya
                                </button>
                                {kioskQueueScope === 'mine' && customers.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setKioskQueueScope('all')}
                                    className="px-3 py-1.5 rounded-xl bg-white/10 text-white font-bold text-[11px] cursor-pointer"
                                  >
                                    Onyesha Mtandao Wote
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            kioskQueueCustomers
                              .filter(c => {
                                const q = posSearchQuery.toLowerCase().trim();
                                return !q || c.name.toLowerCase().includes(q) || c.phone.includes(q);
                              })
                              .map((c) => (
                                <div
                                  key={c.id}
                                  className={`p-3 rounded-2xl bg-black/40 border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                    c.biometricBlocked ? 'border-rose-500/40 opacity-85' : 'border-white/10 hover:border-emerald-500/40'
                                  }`}
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div className="relative shrink-0">
                                      <img
                                        src={c.avatar}
                                        alt={c.name}
                                        className="w-11 h-11 rounded-xl object-cover border border-white/15"
                                      />
                                      <span className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-black ${
                                        c.biometricBlocked
                                          ? 'bg-rose-500 text-white'
                                          : c.isRegistered
                                          ? 'bg-emerald-500 text-neutral-950'
                                          : 'bg-amber-500 text-neutral-950'
                                      }`}>
                                        {c.biometricBlocked ? '✕' : c.isRegistered ? '✓' : '!'}
                                      </span>
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <p className="text-xs font-bold text-white truncate">{c.name}</p>
                                        <span className={`px-1.5 py-0.5 rounded text-[8px] font-mono font-bold uppercase shrink-0 ${
                                          c.biometricBlocked
                                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                            : c.isRegistered
                                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                            : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                        }`}>
                                          {c.biometricBlocked ? 'IMEBLOKWA' : c.isRegistered ? 'Verified' : 'Bado Uso'}
                                        </span>
                                        {c.hasPalmEnrolled && (
                                          <span className="px-1.5 py-0.5 rounded text-[8px] font-mono font-bold bg-teal-500/20 text-teal-300 border border-teal-500/30">
                                            PalmPay
                                          </span>
                                        )}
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
                                      disabled={Boolean(c.biometricBlocked)}
                                      onClick={() => handleSelectCustomerSubject(c, 'deposit')}
                                      className="px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-emerald-300 hover:text-neutral-950 border border-emerald-500/40 text-xs font-black transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer shadow-sm"
                                    >
                                      <ArrowDownLeft className="w-3.5 h-3.5" />
                                      <span>Weka Pesa</span>
                                    </button>

                                    <button
                                      type="button"
                                      disabled={Boolean(c.biometricBlocked)}
                                      onClick={() => handleSelectCustomerSubject(c, 'withdraw')}
                                      className="px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed text-amber-300 hover:text-neutral-950 border border-amber-500/40 text-xs font-black transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer shadow-sm"
                                    >
                                      <ArrowUpRight className="w-3.5 h-3.5" />
                                      <span>Toa Pesa</span>
                                    </button>
                                  </div>
                                </div>
                              ))
                          )}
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
                            <span>Ada ya Kuweka (Mteja):</span>
                            <span className="font-mono font-bold text-amber-400">
                              TZS {directDepositBreakdown.customerFee.toLocaleString()}
                            </span>
                          </div>
                          <div className="flex justify-between text-neutral-400">
                            <span>Itakayoingia Pochi ya Mteja:</span>
                            <span className="font-mono font-bold text-white">
                              TZS {directDepositBreakdown.netCreditedToCustomer.toLocaleString()}
                            </span>
                          </div>
                          <div className="flex justify-between text-neutral-400">
                            <span>Kamisheni Yako (Akaunti ya Kamisheni):</span>
                            <span className="font-mono font-bold text-emerald-400">
                              +TZS {directDepositBreakdown.wakalaCommission.toLocaleString()}
                            </span>
                          </div>
                          <div className="flex justify-between text-neutral-400 pt-1 border-t border-white/10">
                            <span>Float ya Wakala Itakayobaki:</span>
                            <span className="font-mono font-bold text-cyan-300">
                              TZS {Math.max(0, floatBalance - directDepositBreakdown.wakalaFloatDebit).toLocaleString()}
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

                    {/* TAB: DEDICATED AMOUNT-FIRST CASH-OUT (TOA PESA KWA SURA + PIN) */}
                    {posStandbyTab === 'withdraw_face' && (
                      <div className="space-y-4 p-3 sm:p-4 bg-black/45 rounded-2xl border border-amber-500/35">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-amber-300 text-xs font-black uppercase tracking-wider">
                            <ArrowUpRight className="w-4 h-4 text-amber-400" />
                            <span>Toa Pesa (Cash-Out): 1. Kiasi → 2. Sura → 3. Thibitisha → 4. PIN</span>
                          </div>
                          <p className="text-[11px] text-neutral-400">
                            Weka kiasi mteja anachotaka kutoa. Baada ya kuthibitisha sura (au kiganja) na kuingiza PIN yake, mfumo utakagua salio lake na kukuruhusu kumkabidhi taslimu.
                          </p>
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-[11px] font-bold text-neutral-300">
                            Hatua 1 — Kiasi Mteja Anachotaka Kutoa (TZS):
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={withdrawAmount || ''}
                            onChange={(e) => setWithdrawAmount(Math.max(0, Number(e.target.value) || 0))}
                            placeholder="mf. 30000"
                            className="w-full bg-black/70 border border-amber-500/45 px-3.5 py-3 rounded-xl text-2xl font-mono font-black text-amber-400 focus:outline-none focus:border-amber-300"
                          />
                        </div>

                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                          {[10000, 20000, 30000, 50000, 100000, 200000].map(amt => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => { setWithdrawAmount(amt); triggerHapticTap(); }}
                              className={`py-2 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                                withdrawAmount === amt
                                  ? 'bg-amber-500 text-neutral-950 font-black'
                                  : 'bg-white/5 hover:bg-white/10 text-neutral-300'
                              }`}
                            >
                              {amt >= 1000000 ? `${amt / 1000000}M` : `${amt / 1000}k`}
                            </button>
                          ))}
                        </div>

                        <div className="p-3 rounded-xl bg-black/55 border border-white/10 space-y-1.5 text-xs">
                          <div className="flex justify-between text-neutral-400">
                            <span>Ada ya Kutoa (Mteja):</span>
                            <span className="font-mono font-bold text-amber-300">
                              TZS {faceCashOutBreakdown.customerFee.toLocaleString()}
                            </span>
                          </div>
                          <div className="flex justify-between text-neutral-400">
                            <span>Jumla Itakayokatwa Kwenye Akaunti:</span>
                            <span className="font-mono font-bold text-rose-300">
                              TZS {faceCashOutBreakdown.totalCustomerDebit.toLocaleString()}
                            </span>
                          </div>
                          <div className="flex justify-between text-neutral-400 pt-1.5 border-t border-white/10">
                            <span>Kamisheni Yako (Akaunti ya Kamisheni · {stationCommissionRate.toFixed(1)}%):</span>
                            <span className="font-mono font-bold text-emerald-400">
                              +TZS {faceCashOutBreakdown.wakalaCommission.toLocaleString()}
                            </span>
                          </div>
                          <div className="flex justify-between text-neutral-400">
                            <span>Float Yako Baada ya Kutoa:</span>
                            <span className="font-mono font-bold text-cyan-300">
                              TZS {(floatBalance + faceCashOutBreakdown.wakalaFloatCredit).toLocaleString()}
                            </span>
                          </div>
                        </div>

                        {withdrawAmount >= 100000 && (
                          <div className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/40 text-[11px] text-amber-200 flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                            <span>
                              Kiasi kikubwa: Hakikisha mteja anathibitisha jina lake na kiasi cha <strong>TZS {withdrawAmount.toLocaleString()}</strong> kabla ya kuweka PIN.
                            </span>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => handleStartStandbyCashOutScan()}
                          disabled={isSearchingRef.current || withdrawAmount <= 0}
                          className="w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-50 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/25 flex items-center justify-center gap-2 cursor-pointer transition-all"
                        >
                          <ScanFace className="w-4 h-4" />
                          <span>
                            {biometricMode === 'palm'
                              ? `Endelea: Thibitisha Kiganja (Toa TZS ${withdrawAmount.toLocaleString()})`
                              : `Endelea: Thibitisha Sura (Toa TZS ${withdrawAmount.toLocaleString()})`}
                          </span>
                        </button>
                      </div>
                    )}

                    {/* TAB 3: CASH-IN, CASH-OUT & BIOMETRIC FACE SCAN */}
                    {posStandbyTab === 'scan' && (
                      <div className="space-y-4 py-2">
                        {/* Quick Amount-First Cash-Out Card */}
                        <div className="p-4 rounded-2xl bg-black/50 border border-amber-500/35 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-amber-300 uppercase tracking-wider">
                              Toa Pesa (Cash-Out): 1. Kiasi → 2. Sura → 3. Thibitisha → 4. PIN
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-bold text-neutral-300">
                              Hatua 1 — Wakala Weka Kiasi cha Kutoa (TZS):
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={withdrawAmount || ''}
                              onChange={(e) => setWithdrawAmount(Math.max(0, Number(e.target.value) || 0))}
                              placeholder="Weka kiasi (mf. 30000)"
                              className="w-full bg-black/70 border border-amber-500/40 px-3.5 py-2.5 rounded-xl text-xl font-mono font-black text-amber-400 focus:outline-none focus:border-amber-300"
                            />
                          </div>
                          <div className="grid grid-cols-4 gap-1.5">
                            {[10000, 20000, 50000, 100000].map(amt => (
                              <button
                                key={amt}
                                type="button"
                                onClick={() => { setWithdrawAmount(amt); triggerHapticTap(); }}
                                className={`py-1.5 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                                  withdrawAmount === amt
                                    ? 'bg-amber-500 text-neutral-950 font-black'
                                    : 'bg-white/5 hover:bg-white/10 text-neutral-300'
                                }`}
                              >
                                {amt / 1000}k
                              </button>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleStartStandbyCashOutScan()}
                            disabled={isSearchingRef.current || withdrawAmount <= 0}
                            className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-50 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 cursor-pointer transition-all"
                          >
                            <ScanFace className="w-4 h-4" />
                            <span>Endelea: Thibitisha Sura (Toa TZS {withdrawAmount.toLocaleString()})</span>
                          </button>
                        </div>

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
                        </div>
                      </div>
                    )}
                  </div>
                )
              }
            </div>
          </div>
        )}

        {/* TAB 2: WATEJA NILIOWASAJILI KWENYE KITUO CHANGU */}
        {(portalMode === 'my_customers' && mobileTab !== 'ledger') && (
          <div className="mt-4 sm:mt-6 space-y-4">
            <div className="p-4 sm:p-6 rounded-3xl bg-[#0c1322] border border-cyan-500/30 shadow-xl space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-white/10">
                <div>
                  <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                    <Users className="w-5 h-5 text-cyan-400" />
                    <span>Wateja Niliowasajili ({myRegisteredCustomers.length})</span>
                  </h3>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    Orodha kamili ya wateja waliosajiliwa uso au kiganja kupitia kituo chako ({wakalaProfile.wakalaId})
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleManualCloudFaceSync}
                    disabled={isSyncingFaces}
                    className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-cyan-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingFaces ? 'animate-spin' : ''}`} />
                    <span>Sawazisha</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setIsPalmEnrollOpen(true); triggerHapticTap(); }}
                    className="px-3.5 py-2 rounded-xl bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/40 text-teal-200 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Hand className="w-4 h-4" />
                    <span>+ Sajili Kiganja</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setIsEnrollOpen(true); triggerHapticTap(); }}
                    className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-neutral-950 font-black text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>+ Sajili Uso Mpya</span>
                  </button>
                </div>
              </div>

              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="p-3 rounded-2xl bg-black/40 border border-white/10">
                  <span className="text-[10px] text-neutral-400 uppercase font-bold block">Wateja Wangu</span>
                  <span className="text-lg font-black font-mono text-white">{myRegisteredCustomers.length}</span>
                </div>
                <div className="p-3 rounded-2xl bg-black/40 border border-emerald-500/20">
                  <span className="text-[10px] text-neutral-400 uppercase font-bold block">FacePay Tayari</span>
                  <span className="text-lg font-black font-mono text-emerald-400">
                    {myRegisteredCustomers.filter((c) => c.isRegistered).length}
                  </span>
                </div>
                <div className="p-3 rounded-2xl bg-black/40 border border-teal-500/20">
                  <span className="text-[10px] text-neutral-400 uppercase font-bold block">PalmPay Tayari</span>
                  <span className="text-lg font-black font-mono text-teal-300">
                    {myRegisteredCustomers.filter((c) => c.hasPalmEnrolled).length}
                  </span>
                </div>
                <div className="p-3 rounded-2xl bg-black/40 border border-rose-500/20">
                  <span className="text-[10px] text-neutral-400 uppercase font-bold block">Walioblokwa</span>
                  <span className="text-lg font-black font-mono text-rose-400">
                    {myRegisteredCustomers.filter((c) => c.biometricBlocked).length}
                  </span>
                </div>
              </div>

              {/* Search Bar */}
              <div className="relative">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Tafuta mteja wako kwa jina au namba ya simu..."
                  value={myCustomersQuery}
                  onChange={(e) => setMyCustomersQuery(e.target.value)}
                  className="w-full pl-9 pr-8 py-2.5 bg-black/60 border border-white/15 rounded-xl text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-cyan-400"
                />
                {myCustomersQuery && (
                  <button
                    type="button"
                    onClick={() => setMyCustomersQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Customer List */}
              {(() => {
                const q = myCustomersQuery.toLowerCase().trim();
                const filtered = myRegisteredCustomers.filter(
                  (c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q)
                );
                if (filtered.length === 0) {
                  return (
                    <div className="py-10 text-center rounded-2xl bg-black/30 border border-dashed border-white/10 space-y-2">
                      <p className="text-sm font-bold text-white">Hakuna mteja bado katika orodha hii</p>
                      <p className="text-xs text-neutral-400 max-w-md mx-auto">
                        Wateja wote utakaowasajili uso au kiganja kwenye kituo chako wataonekana hapa moja kwa moja.
                      </p>
                    </div>
                  );
                }
                return (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {filtered.map((c) => (
                      <div
                        key={c.id}
                        className={`p-3.5 rounded-2xl bg-black/45 border flex items-center justify-between gap-3 ${
                          c.biometricBlocked ? 'border-rose-500/40' : 'border-white/10 hover:border-cyan-500/40'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={c.avatar}
                            alt={c.name}
                            className="w-12 h-12 rounded-2xl object-cover border border-white/15 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-black text-white truncate">{c.name}</span>
                              {c.biometricBlocked && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[9px] font-mono font-bold">
                                  IMEBLOKWA
                                </span>
                              )}
                              {!c.biometricBlocked && c.isRegistered && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-mono font-bold">
                                  FacePay ✓
                                </span>
                              )}
                              {!c.biometricBlocked && c.hasPalmEnrolled && (
                                <span className="px-1.5 py-0.5 rounded bg-teal-500/20 text-teal-300 text-[9px] font-mono font-bold">
                                  PalmPay ✓
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-mono text-neutral-400 mt-0.5">{c.phone}</p>
                            {c.enrolledAt && (
                              <p className="text-[10px] text-neutral-500 font-mono">
                                Alisajiliwa: {new Date(c.enrolledAt).toLocaleDateString('sw-TZ')}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={Boolean(c.biometricBlocked)}
                            onClick={() => handleSelectCustomerSubject(c, 'deposit')}
                            className="px-2.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500 text-emerald-300 hover:text-neutral-950 disabled:opacity-40 text-[11px] font-bold cursor-pointer"
                          >
                            Weka Pesa
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(c.biometricBlocked)}
                            onClick={() => handleSelectCustomerSubject(c, 'withdraw')}
                            className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-neutral-950 disabled:opacity-40 text-[11px] font-bold cursor-pointer"
                          >
                            Toa Pesa
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
        {(portalMode === 'ledger' || mobileTab === 'ledger') && (
          <div className="mt-4 sm:mt-6 bg-[#0c1322] rounded-2xl sm:rounded-3xl border border-white/10 p-3.5 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/5">
              <div>
                <h3 className="text-sm sm:text-base font-black text-white">Kumbukumbu ya Miamala ya Wakala</h3>
                <p className="text-[11px] sm:text-xs text-neutral-400">
                  Miamala yote halisi ya kituo chako ({wakalaProfile.wakalaId})
                </p>
              </div>
              <div className="flex items-center gap-2 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={async () => {
                    setIsLoadingTxs(true);
                    const fresh = await loadPortalTransactions('wakala', wakalaProfile.wakalaId);
                    setIsLoadingTxs(false);
                    if (fresh.length > 0) {
                      const mapped = fresh.map(mapPortalTxToLedgerRow);
                      setTransactions((prev) => {
                        const seen = new Set(mapped.map((m) => m.id));
                        return [...mapped, ...prev.filter((p) => !seen.has(p.id))].slice(0, 150);
                      });
                    }
                  }}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-neutral-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingTxs ? 'animate-spin' : ''}`} />
                  <span>Onyesha Upya</span>
                </button>
                <span className="text-xs font-mono text-cyan-300 tabular-nums whitespace-nowrap">
                  Jumla: {transactions.length}
                </span>
              </div>
            </div>

            {/* Mobile View: Cards */}
            <div className="block sm:hidden divide-y divide-white/10">
              {transactions.length === 0 ? (
                <div className="text-center py-8 text-neutral-500 text-xs">
                  Hakuna miamala iliyofanyika bado
                </div>
              ) : (
                transactions.map(tx => (
                  <div key={tx.id} className="py-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-xs text-cyan-300 tabular-nums truncate">{tx.id}</span>
                      <span className={`text-[11px] font-medium whitespace-nowrap ${
                        tx.type.includes('Kuweka') ? 'text-emerald-400' : 'text-amber-400'
                      }`}>
                        {tx.type}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{tx.customer}</p>
                        <p className="text-[11px] text-neutral-400 font-mono tabular-nums">{tx.date} · {tx.time}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-bold font-mono tabular-nums text-white">TZS {tx.amount.toLocaleString()}</p>
                        <p className="text-[11px] font-mono tabular-nums text-emerald-400">+TZS {tx.commission.toLocaleString()}</p>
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
                  <tr className="border-b border-white/10 text-neutral-400 font-semibold text-[11px]">
                    <th className="py-3 px-3">Ref Code</th>
                    <th className="py-3 px-3">Mteja</th>
                    <th className="py-3 px-3">Aina ya Muamala</th>
                    <th className="py-3 px-3 text-right">Kiasi</th>
                    <th className="py-3 px-3 text-right">Kamisheni</th>
                    <th className="py-3 px-3 text-right">Muda</th>
                    <th className="py-3 px-3 text-right">Hali</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-mono tabular-nums">
                  {transactions.map(tx => (
                    <tr key={tx.id} className="hover:bg-white/5 transition-colors">
                      <td className="py-3.5 px-3 font-semibold text-cyan-300">{tx.id}</td>
                      <td className="py-3.5 px-3 font-sans font-semibold text-white">{tx.customer}</td>
                      <td className="py-3.5 px-3 font-sans">
                        <span className={`text-xs font-medium ${
                          tx.type.includes('Kuweka') ? 'text-emerald-400' : 'text-amber-400'
                        }`}>
                          {tx.type}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-right font-semibold text-white">TZS {tx.amount.toLocaleString()}</td>
                      <td className="py-3.5 px-3 text-right font-semibold text-emerald-400">+TZS {tx.commission.toLocaleString()}</td>
                      <td className="py-3.5 px-3 text-right text-neutral-400">{tx.date} {tx.time}</td>
                      <td className="py-3.5 px-3 text-right font-sans text-emerald-400 font-medium">
                        Imekamilika
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* FLOAT TOP UP REQUEST MODAL (PERSISTED ON SERVER) */}
      <AnimatePresence>
        {isFloatModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-[#0c1424] border border-cyan-500/40 rounded-3xl max-w-md w-full p-6 text-white space-y-4 my-auto"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-black">Omba Kuongeza Float ya Wakala</h3>
                  <p className="text-[11px] text-neutral-400">Float Sasa: TZS {floatBalance.toLocaleString()} · Kamisheni: {stationCommissionRate.toFixed(1)}%</p>
                </div>
                <button type="button" onClick={() => setIsFloatModalOpen(false)} className="text-neutral-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-neutral-400">Chagua Njia ya Kuweka Float:</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {[
                    { id: 'mpesa' as const, label: 'M-Pesa' },
                    { id: 'tigopesa' as const, label: 'Tigo Pesa' },
                    { id: 'airtel' as const, label: 'Airtel Money' },
                    { id: 'halotel' as const, label: 'HaloPesa' },
                    { id: 'bank' as const, label: 'Benki' },
                    { id: 'lipanamba' as const, label: 'Lipa Namba' },
                    { id: 'cash' as const, label: 'Keshi Ofisini' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setFloatTopUpMethod(m.id)}
                      className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                        m.id === 'cash' ? 'col-span-2 sm:col-span-3' : ''
                      } ${
                        floatTopUpMethod === m.id
                          ? 'bg-cyan-500 text-neutral-950 border-cyan-400'
                          : 'bg-white/5 border-white/10 text-neutral-300 hover:bg-white/10'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-cyan-500/10 border border-cyan-500/25 text-[11px] text-cyan-100 leading-relaxed">
                {floatTopUpMethod === 'cash'
                  ? 'Fika kwenye ofisi zetu na fedha taslimu (keshi), taja tawi na jina lako hapa chini. Admin atahakiki risiti na kuidhinisha Float yako mara moja.'
                  : floatTopUpMethod === 'bank'
                  ? 'Hamisha fedha kwenda akaunti ya Hazina ya PapoPay (CRDB / NMB / NBC), kisha jaza namba ya risiti/muamala na jina la mlipaji ili Admin athibitishe.'
                  : floatTopUpMethod === 'lipanamba'
                  ? 'Lipa kupitia Lipa Namba ya PapoPay, kisha weka namba ya uthibitisho (SMS Ref) na namba uliyotumia kulipa ili Admin athibitishe.'
                  : `Tuma fedha kupitia ${
                      floatTopUpMethod === 'mpesa'
                        ? 'M-Pesa'
                        : floatTopUpMethod === 'tigopesa'
                        ? 'Tigo Pesa / Mixx by Yas'
                        : floatTopUpMethod === 'airtel'
                        ? 'Airtel Money'
                        : 'HaloPesa (Halotel)'
                    }, kisha jaza namba ya muamala (SMS Ref) na namba ya simu uliyotumia ili Admin athibitishe na kukuongezea Float.`}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-neutral-400">Kiasi cha Kuongeza (TZS):</label>
                <input
                  type="number"
                  min={5000}
                  value={floatTopUpAmount}
                  onChange={(e) => setFloatTopUpAmount(e.target.value)}
                  className="w-full bg-black/60 border border-cyan-500/30 px-4 py-3 rounded-2xl font-mono text-xl font-bold text-cyan-300"
                />
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {[50000, 100000, 250000, 500000, 1000000, 2000000].map(amt => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setFloatTopUpAmount(amt.toString())}
                    className="py-1.5 px-1 rounded-xl bg-white/5 hover:bg-white/10 text-[11px] font-mono font-bold cursor-pointer"
                  >
                    {amt >= 1000000 ? `${amt / 1000000}M` : `${amt / 1000}k`}
                  </button>
                ))}
              </div>

              {floatTopUpMethod === 'cash' ? (
                <div className="space-y-2.5">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-neutral-400">Ofisi / Tawi la PapoPay (Lazima):</label>
                    <input
                      type="text"
                      value={floatTopUpOfficeBranch}
                      onChange={(e) => setFloatTopUpOfficeBranch(e.target.value)}
                      placeholder="Mfano: Ofisi Kuu - Kariakoo / Kinondoni, Dar"
                      className="w-full bg-black/60 border border-white/15 px-3.5 py-2.5 rounded-xl text-xs text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-neutral-400">Jina la Anayelipa / Namba ya Risiti (Hiari):</label>
                    <input
                      type="text"
                      value={floatTopUpPayerName}
                      onChange={(e) => setFloatTopUpPayerName(e.target.value)}
                      placeholder="Jina kamili au risiti ya kaunta"
                      className="w-full bg-black/60 border border-white/15 px-3.5 py-2.5 rounded-xl text-xs text-white"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-neutral-400">
                      {floatTopUpMethod === 'bank' ? 'Namba ya Risiti / Muamala wa Benki:' : 'Namba ya Muamala (SMS Ref):'}
                    </label>
                    <input
                      type="text"
                      value={floatTopUpRef}
                      onChange={(e) => setFloatTopUpRef(e.target.value)}
                      placeholder={floatTopUpMethod === 'bank' ? 'Mfano: CRDB-20251225-001' : 'Mfano: MP240912.8812'}
                      className="w-full bg-black/60 border border-white/15 px-3.5 py-2.5 rounded-xl font-mono text-xs text-white"
                    />
                  </div>
                  {floatTopUpMethod === 'bank' ? (
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-neutral-400">Jina la Akaunti / Mlipaji:</label>
                      <input
                        type="text"
                        value={floatTopUpPayerName}
                        onChange={(e) => setFloatTopUpPayerName(e.target.value)}
                        placeholder="Mfano: Juma Hassan (CRDB)"
                        className="w-full bg-black/60 border border-white/15 px-3.5 py-2.5 rounded-xl text-xs text-white"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-neutral-400">Namba ya Simu Uliyotumia Kulipa:</label>
                      <input
                        type="tel"
                        value={floatTopUpSenderPhone}
                        onChange={(e) => setFloatTopUpSenderPhone(e.target.value)}
                        placeholder="Mfano: 0754 123 456"
                        className="w-full bg-black/60 border border-white/15 px-3.5 py-2.5 rounded-xl font-mono text-xs text-white"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-bold text-neutral-400">Maelezo ya Ziada kwa Admin (Hiari):</label>
                <input
                  type="text"
                  value={floatTopUpNote}
                  onChange={(e) => setFloatTopUpNote(e.target.value)}
                  placeholder="Mfano: Nimetuma muda huu, tafadhali thibitisha"
                  className="w-full bg-black/60 border border-white/15 px-3.5 py-2.5 rounded-xl text-xs text-white"
                />
              </div>

              <button
                type="button"
                disabled={isSubmittingFloatTopUp}
                onClick={handleTopUpFloat}
                className="w-full py-3.5 rounded-2xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-neutral-950 font-black text-xs uppercase cursor-pointer"
              >
                {isSubmittingFloatTopUp ? 'Inatuma Ombi...' : 'Tuma Ombi la Float kwa Admin'}
              </button>

              {floatRequests.length > 0 && (
                <div className="pt-2 border-t border-white/10 space-y-1.5 max-h-40 overflow-y-auto">
                  <p className="text-[10px] font-bold uppercase text-neutral-400">Maombi ya Hivi Karibuni:</p>
                  {floatRequests.slice(0, 5).map((fr: any) => (
                    <div key={fr.id} className="flex items-center justify-between gap-2 text-[11px] bg-white/5 px-3 py-1.5 rounded-xl">
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-cyan-300">TZS {Number(fr.amount || 0).toLocaleString()}</span>
                        <span className="text-neutral-400 ml-1.5">· {fr.methodLabel || fr.method}</span>
                        {fr.reference && (
                          <span className="block text-[10px] font-mono text-neutral-500 truncate">Ref: {fr.reference}</span>
                        )}
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                        fr.status === 'approved' ? 'bg-emerald-500/20 text-emerald-300'
                          : fr.status === 'rejected' ? 'bg-red-500/20 text-red-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}>
                        {fr.status === 'approved' ? 'Imeidhinishwa' : fr.status === 'rejected' ? 'Imekataliwa' : 'Inasubiri'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* COMMISSION TRANSFER MODAL */}
      <AnimatePresence>
        {isCommModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-[#0c1424] border border-emerald-500/40 rounded-3xl max-w-sm w-full p-6 text-white space-y-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-black">Hamisha Kamisheni ya Wakala</h3>
                  <p className="text-[11px] text-emerald-400 font-mono">Salio la Kamisheni: TZS {commissionEarned.toLocaleString()}</p>
                </div>
                <button type="button" onClick={() => setIsCommModalOpen(false)} className="text-neutral-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-neutral-400">Hamishia Wapi?</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'float' as const, label: 'Float ya Kituo' },
                    { id: 'wallet' as const, label: 'PapoWallet' },
                    { id: 'mpesa' as const, label: 'M-Pesa / Simu' },
                  ].map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setCommDest(d.id)}
                      className={`py-2 px-1.5 rounded-xl text-[11px] font-bold border cursor-pointer ${
                        commDest === d.id
                          ? 'bg-emerald-500 text-neutral-950 border-emerald-400'
                          : 'bg-white/5 border-white/10 text-neutral-300'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-neutral-400">Kiasi (TZS):</label>
                <input
                  type="number"
                  value={commAmountInput}
                  onChange={(e) => setCommAmountInput(e.target.value)}
                  className="w-full bg-black/60 border border-emerald-500/30 px-4 py-2.5 rounded-2xl font-mono text-lg font-bold text-emerald-300"
                />
              </div>

              {commDest === 'mpesa' && (
                <div className="space-y-1">
                  <label className="text-xs font-bold text-neutral-400">Namba ya Simu ya Kupokea:</label>
                  <input
                    type="text"
                    value={commPhone}
                    onChange={(e) => setCommPhone(e.target.value)}
                    placeholder="07XXXXXXXX"
                    className="w-full bg-black/60 border border-white/15 px-3.5 py-2 rounded-xl font-mono text-sm text-white"
                  />
                </div>
              )}

              <button
                type="button"
                disabled={isWithdrawingComm}
                onClick={handleConfirmWithdrawCommission}
                className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-neutral-950 font-black text-xs uppercase cursor-pointer"
              >
                {isWithdrawingComm ? 'Inahamisha...' : 'Thibitisha Uhamisho'}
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
              className={`bg-[#0d1627] border-2 rounded-3xl max-w-sm w-full p-5 text-white space-y-4 shadow-2xl ${
                confirmModalMode === 'withdraw'
                  ? 'border-amber-500/50 shadow-amber-950/60'
                  : 'border-cyan-500/50 shadow-cyan-950/60'
              }`}
            >
              <div className="text-center space-y-1">
                <span className={`px-3 py-1 rounded-full text-[10px] font-mono font-bold uppercase ${
                  confirmModalMode === 'withdraw'
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-cyan-500/20 text-cyan-300'
                }`}>
                  Hatua ya 3 · Thibitisha Utambulisho
                </span>
                <h3 className="text-base font-black text-white pt-1">
                  Je, Huyu Ndiye Wewe?
                </h3>
                <p className="text-xs text-neutral-400">
                  {confirmModalMode === 'withdraw'
                    ? 'Mteja athibitishe akaunti na kiasi kabla ya kuweka PIN ya kutoa pesa.'
                    : 'Mteja athibitishe kama akaunti hii ni yake kabla ya kuweka PIN.'}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-black/50 border border-white/10 flex flex-col items-center text-center space-y-2">
                <img
                  src={matchedCustomer.avatar}
                  alt={matchedCustomer.name}
                  className={`w-20 h-20 rounded-2xl object-cover border-2 shadow-lg ${
                    confirmModalMode === 'withdraw' ? 'border-amber-400' : 'border-emerald-400'
                  }`}
                />
                <div>
                  <p className="text-base font-black text-white">{matchedCustomer.name}</p>
                  <p className="text-xs font-mono text-cyan-300">{matchedCustomer.phone}</p>
                </div>
                <div className="w-full pt-2 border-t border-white/10 space-y-1">
                  <span className="text-[10px] uppercase font-bold text-neutral-400 block">
                    {confirmModalMode === 'withdraw'
                      ? 'Kiasi Kinachotolewa (Cash-Out)'
                      : 'Kiasi Kinachowekwa (Cash-In)'}
                  </span>
                  <span className={`text-xl font-black font-mono block ${
                    confirmModalMode === 'withdraw' ? 'text-amber-400' : 'text-emerald-400'
                  }`}>
                    TZS {(confirmModalMode === 'withdraw' ? withdrawAmount : depositAmount).toLocaleString()}
                  </span>
                  {confirmModalMode === 'withdraw' ? (() => {
                    const calc = computeWakalaCashOutBreakdown(withdrawAmount, treasuryFeeConfig, stationCommissionRate);
                    return (
                      <div className="pt-1.5 text-[11px] space-y-0.5 text-neutral-400 text-left">
                        <div className="flex justify-between">
                          <span>Ada ya Kutoa (Mteja):</span>
                          <span className="font-mono font-bold text-amber-300">TZS {calc.customerFee.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Jumla Itakayokatwa Pochi:</span>
                          <span className="font-mono font-bold text-rose-300">TZS {calc.totalCustomerDebit.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Float Yako Baada ya Kutoa:</span>
                          <span className="font-mono font-bold text-cyan-300">TZS {(floatBalance + calc.wakalaFloatCredit).toLocaleString()}</span>
                        </div>
                      </div>
                    );
                  })() : (() => {
                    const calc = computeWakalaCashInBreakdown(
                      depositAmount,
                      treasuryFeeConfig,
                      treasuryFeeConfig.wakalaDepositCommissionPercent ?? 0.3
                    );
                    return (
                      <div className="pt-1.5 text-[11px] space-y-0.5 text-neutral-400 text-left">
                        <div className="flex justify-between">
                          <span>Ada ya Kuweka (Mteja):</span>
                          <span className="font-mono font-bold text-amber-300">TZS {calc.customerFee.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Itakayoingia Pochi ya Mteja:</span>
                          <span className="font-mono font-bold text-emerald-300">TZS {calc.netCreditedToCustomer.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Float Yako Baada ya Kuweka:</span>
                          <span className="font-mono font-bold text-cyan-300">TZS {Math.max(0, floatBalance - calc.wakalaFloatDebit).toLocaleString()}</span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {confirmModalMode === 'withdraw' &&
                typeof matchedCustomer.remainingDailyLimit === 'number' &&
                faceCashOutBreakdown.totalCustomerDebit > matchedCustomer.remainingDailyLimit && (
                  <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/40 text-[11px] text-rose-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                    <span>
                      Kiasi hiki (pamoja na ada) kinazidi kikomo cha siku kilichobaki (TZS {matchedCustomer.remainingDailyLimit.toLocaleString()}).
                    </span>
                  </div>
                )}

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleConfirmCashInIdentity}
                  className={`w-full py-3.5 rounded-2xl text-neutral-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg cursor-pointer ${
                    confirmModalMode === 'withdraw'
                      ? 'bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 shadow-amber-500/20'
                      : 'bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 shadow-emerald-500/20'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {confirmModalMode === 'withdraw'
                      ? 'Ndiyo, Ni Mimi — Weka PIN Kutoa'
                      : 'Ndiyo, Ni Mimi — Weka PIN Sasa'}
                  </span>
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
                  : pinModalMode === 'bill'
                  ? 'border-cyan-500/40 shadow-cyan-950/50'
                  : 'border-amber-500/40 shadow-amber-950/50'
              }`}
            >
              <div className="text-center space-y-1">
                <div className={`w-12 h-12 rounded-2xl mx-auto flex items-center justify-center shadow-lg border ${
                  pinModalMode === 'deposit'
                    ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-400'
                    : pinModalMode === 'bill'
                    ? 'bg-cyan-500/20 border-cyan-500/30 text-cyan-400'
                    : 'bg-amber-500/20 border-amber-500/30 text-amber-400'
                }`}>
                  <KeyRound className="w-6 h-6" />
                </div>
                <h3 className="text-base font-black text-white">
                  {pinModalMode === 'deposit'
                    ? 'Idhinisha Kuweka Pesa (Cash-In)'
                    : pinModalMode === 'bill'
                    ? 'Idhinisha Malipo ya Bili'
                    : 'Idhinisha Kutoa Fedha Taslimu'}
                </h3>
                <p className="text-xs text-neutral-400">
                  {pinModalMode === 'deposit'
                    ? 'Sura na utambulisho vimethibitishwa. Mteja aingize PIN ya siri kukamilisha kuweka pesa.'
                    : pinModalMode === 'bill'
                    ? 'Mteja aingize PIN yake ya siri kuidhinisha malipo ya bili.'
                    : 'Uso wa mteja umethibitishwa. Mteja aingize PIN ya siri.'}
                </p>
              </div>

              {/* AMOUNT & CUSTOMER INFO */}
              <div className="p-3.5 rounded-2xl bg-black/50 border border-white/10 text-center space-y-1.5">
                <span className="text-[10px] uppercase font-bold text-neutral-400 block tracking-wider">
                  {pinModalMode === 'deposit'
                    ? 'Kiasi cha Kuweka (Cash-In)'
                    : pinModalMode === 'bill'
                    ? `Lipa Bili (${billType === 'luku' ? 'LUKU' : billType === 'daway' ? 'DAWASCO' : 'AzamTV'})`
                    : 'Kiasi cha Kutoa Taslimu'}
                </span>
                <span className={`text-2xl font-black font-mono ${
                  pinModalMode === 'deposit'
                    ? 'text-emerald-400'
                    : pinModalMode === 'bill'
                    ? 'text-cyan-400'
                    : 'text-amber-400'
                }`}>
                  TZS {pinPendingAmount?.toLocaleString()}
                </span>
                <div className="flex items-center justify-center gap-1.5 pt-0.5 text-xs text-neutral-300">
                  <img src={matchedCustomer?.avatar} alt="" className="w-4 h-4 rounded-full object-cover" />
                  <span className="font-bold">{matchedCustomer?.name}</span>
                </div>
                {pinModalMode === 'deposit' && pinPendingAmount ? (
                  <div className="pt-1.5 border-t border-white/10 text-[11px] flex items-center justify-between text-neutral-400">
                    <span>Itakayoingia Pochi:</span>
                    <span className="font-mono font-bold text-emerald-300">
                      TZS {computeWakalaCashInBreakdown(pinPendingAmount, treasuryFeeConfig, treasuryFeeConfig.wakalaDepositCommissionPercent ?? 0.3).netCreditedToCustomer.toLocaleString()}
                    </span>
                  </div>
                ) : pinModalMode === 'withdraw' && pinPendingAmount ? (() => {
                  const calc = computeWakalaCashOutBreakdown(pinPendingAmount, treasuryFeeConfig, stationCommissionRate);
                  return (
                    <div className="pt-1.5 border-t border-white/10 text-[11px] space-y-0.5 text-neutral-400">
                      <div className="flex items-center justify-between">
                        <span>Ada ya Kutoa:</span>
                        <span className="font-mono font-bold text-amber-300">TZS {calc.customerFee.toLocaleString()}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Jumla Itakayokatwa:</span>
                        <span className="font-mono font-bold text-rose-300">TZS {calc.totalCustomerDebit.toLocaleString()}</span>
                      </div>
                    </div>
                  );
                })() : pinModalMode === 'bill' && billMeterNumber.trim() ? (
                  <div className="pt-1.5 border-t border-white/10 text-[11px] text-neutral-400">
                    Mita/Akaunti: <span className="font-mono font-bold text-white">{billMeterNumber.trim()}</span>
                  </div>
                ) : null}
              </div>

              {(pinPendingAmount || 0) >= 100000 && (
                <div className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/40 text-[11px] text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <span>
                    Muamala mkubwa: Hakikisha jina la mteja na kiasi <strong>TZS {pinPendingAmount?.toLocaleString()}</strong> viko sahihi kabla ya kuweka PIN.
                  </span>
                </div>
              )}

              {pinModalError && (
                <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/40 text-[11px] text-rose-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                  <span>{pinModalError}</span>
                </div>
              )}

              {/* PIN DISPLAY (4–6 DIGITS) */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-neutral-300 block text-center">
                  PIN ya Siri ya Mteja (Tarakimu 4–6):
                </label>
                <div className="flex items-center justify-center gap-2">
                  {[0, 1, 2, 3, 4, 5].map((idx) => (
                    <div
                      key={idx}
                      className={`w-10 h-11 rounded-2xl border flex items-center justify-center text-lg font-bold font-mono transition-all ${
                        enteredPin.length > idx
                          ? pinModalMode === 'deposit'
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300 shadow-md shadow-emerald-500/20'
                            : pinModalMode === 'bill'
                            ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300 shadow-md shadow-cyan-500/20'
                            : 'border-amber-400 bg-amber-500/20 text-amber-300 shadow-md shadow-amber-500/20'
                          : idx >= 4
                          ? 'border-dashed border-white/15 bg-black/25 text-neutral-600'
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
                    disabled={isProcessingAction}
                    onClick={() => {
                      if (enteredPin.length < 6) {
                        setPinModalError(null);
                        setEnteredPin(prev => prev + digit);
                        triggerHapticTap();
                      }
                    }}
                    className="py-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/5 font-mono text-base font-bold text-white transition-all active:scale-95 cursor-pointer disabled:opacity-40"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={isProcessingAction}
                  onClick={() => {
                    setEnteredPin('');
                    setPinModalError(null);
                    triggerHapticTap();
                  }}
                  className="py-3 rounded-2xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 font-bold text-xs active:scale-95 cursor-pointer disabled:opacity-40"
                >
                  Futa
                </button>
                <button
                  type="button"
                  disabled={isProcessingAction}
                  onClick={() => {
                    if (enteredPin.length < 6) {
                      setPinModalError(null);
                      setEnteredPin(prev => prev + '0');
                      triggerHapticTap();
                    }
                  }}
                  className="py-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/5 font-mono text-base font-bold text-white transition-all active:scale-95 cursor-pointer disabled:opacity-40"
                >
                  0
                </button>
                <button
                  type="button"
                  disabled={isProcessingAction}
                  onClick={() => {
                    setPinModalError(null);
                    setEnteredPin(prev => prev.slice(0, -1));
                    triggerHapticTap();
                  }}
                  className="py-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/5 text-neutral-300 font-bold text-xs active:scale-95 cursor-pointer disabled:opacity-40"
                >
                  ←
                </button>
              </div>

              {/* ACTION BUTTONS */}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isProcessingAction}
                  onClick={() => {
                    setIsPinModalOpen(false);
                    setEnteredPin('');
                    setPinModalError(null);
                  }}
                  className="flex-1 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs cursor-pointer disabled:opacity-40"
                >
                  Ghairi
                </button>

                <button
                  type="button"
                  disabled={isProcessingAction || enteredPin.length < 4}
                  onClick={handleConfirmPinAction}
                  className={`flex-1 py-3 rounded-2xl disabled:opacity-40 text-neutral-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-lg cursor-pointer ${
                    pinModalMode === 'deposit'
                      ? 'bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 shadow-emerald-500/20'
                      : pinModalMode === 'bill'
                      ? 'bg-gradient-to-r from-cyan-500 to-blue-400 hover:from-cyan-400 hover:to-blue-300 shadow-cyan-500/20'
                      : 'bg-gradient-to-r from-amber-500 to-orange-400 hover:from-amber-400 hover:to-orange-300 shadow-amber-500/20'
                  }`}
                >
                  {isProcessingAction ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 stroke-[2.5]" />
                  )}
                  <span>
                    {isProcessingAction
                      ? 'Inathibitisha...'
                      : pinModalMode === 'deposit'
                      ? 'Weka Pesa Sasa'
                      : pinModalMode === 'bill'
                      ? 'Lipa Bili Sasa'
                      : 'Toa Pesa Sasa'}
                  </span>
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
                      placeholder="****"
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
                <QRCodeSVG
                  value={`${typeof window !== 'undefined' ? window.location.origin : ''}/verify-receipt/${encodeURIComponent(lastReceipt.id)}`}
                  size={84}
                />
                <span className="text-[9px] text-neutral-600 font-mono mt-1 font-bold">
                  PapoPay Verified Receipt QR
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
        enrolledByWakalaUid={user?.uid}
        enrolledByWakalaName={wakalaProfile.businessName || wakalaProfile.agentName}
        enrolledAtStationId={wakalaProfile.wakalaId}
        setAsCurrentDeviceProfile={false}
      />

      {/* PALM REGISTRATION MODAL FOR WAKALA WALK-INS */}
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
        enrolledByWakalaUid={user?.uid}
        enrolledByWakalaName={wakalaProfile.businessName || wakalaProfile.agentName}
        enrolledAtStationId={wakalaProfile.wakalaId}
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
              enrolledAt: savedCust.enrolledAt || new Date().toISOString(),
              enrolledByWakalaUid: savedCust.enrolledByWakalaUid || user?.uid,
              enrolledByWakalaName: savedCust.enrolledByWakalaName || wakalaProfile.businessName,
              enrolledAtStationId: savedCust.enrolledAtStationId || wakalaProfile.wakalaId,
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
          onClick={() => { setPortalMode('wakala_kiosk'); setMobileTab('pos'); triggerHapticTap(); }}
          className={`flex-1 py-1 px-1 flex flex-col items-center justify-center gap-0.5 rounded-xl transition-all relative cursor-pointer ${
            portalMode === 'wakala_kiosk' && mobileTab !== 'ledger'
              ? 'text-emerald-400 font-bold'
              : 'text-neutral-400 hover:text-white'
          }`}
        >
          <Store className="w-4 h-4" />
          <span className="text-[9px] font-medium tracking-tight">1. Kituo</span>
        </button>

        <button
          type="button"
          onClick={() => { setPortalMode('my_customers'); setMobileTab('customers'); triggerHapticTap(); }}
          className={`flex-1 py-1 px-1 flex flex-col items-center justify-center gap-0.5 rounded-xl transition-all cursor-pointer ${
            portalMode === 'my_customers' && mobileTab !== 'ledger'
              ? 'text-cyan-400 font-bold'
              : 'text-neutral-400 hover:text-white'
          }`}
        >
          <Users className="w-4 h-4" />
          <span className="text-[9px] font-medium tracking-tight">2. Wateja</span>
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

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Store, Utensils, Building2, ScanFace, Hand, CheckCircle2, 
  AlertCircle, X, ShieldCheck, RefreshCw, Volume2, 
  VolumeX, Sparkles, UserX, UserPlus, Receipt, Printer, 
  Share2, QrCode, Search, Smartphone, Shield, Check, 
  Clock, Coins, Plus, Trash2, ArrowRight, User, LogOut, 
  CreditCard, MapPin, Tag, ShoppingBag, Sliders, ChevronDown, Users, Lock, Edit3, AlertTriangle, Radio, Camera, SwitchCamera, Flashlight, Sun, TicketCheck
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../AuthContext';
import { playPaymentChime, triggerHapticTap } from '../../utils/nfcPayment';
import { pushNotificationService } from '../../utils/pushNotificationService';
import { formatLocationText } from '../../utils/locationFormat';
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
import { captureFrozenVideoCanvas, ensureFaceModelsLoaded, FaceTemplateEntry, normalizeTzPhone } from '../../lib/faceBiometrics';
import { ensurePalmModelsLoaded, PalmTemplateEntry } from '../../lib/palmBiometrics';
import { prefetchFaceModels, prefetchPalmModels, triggerSwModelPrecache } from '../../lib/biometricPreload';
import { createUniqueTxId } from '../../lib/biometricTxId';
import {
  getBiometricRequestHeaders,
  subscribeEnrolledFaceCustomers,
  identifyCustomerFromCamera,
  identifyCustomerByPalm,
  loadPortalTransactions,
  PortalTransactionDTO,
  recordWakalaFaceTransaction,
  RegisteredFaceCustomer,
  BiometricEnrollmentMeta
} from '../../lib/faceRegistry';
import { toast } from 'sonner';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { QrCameraScannerModal, ParsedPapoQrData } from '../common/QrCameraScannerModal';
import BiometricTicketCheckInModal from '../biometrics/BiometricTicketCheckInModal';
import {
  attachStreamToVideo,
  formatCameraPermissionErrorSw,
  openMobileCameraStream,
  setVideoTorchEnabled,
  stopMediaStream,
} from '../../lib/mobileCamera';

export type MerchantCategory = 'duka' | 'mgahawa' | 'hotel' | 'other';

interface ProductItem {
  id: string;
  name: string;
  price: number;
  stock: number;
  icon: string;
  category: string;
}

interface SimulatedCustomer {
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
  biometricAssertionToken?: string;
  dailyLimit?: number;
  dailySpentToday?: number;
  remainingDailyLimit?: number;
  avatar: string;
  isRegistered: boolean;
  enrolledAt?: string;
  biometricBlocked?: boolean;
  biometricBlockedReason?: string;
  enrolledByWakalaUid?: string;
  enrolledByWakalaName?: string;
  enrolledAtStationId?: string;
  matchConfidence?: number;
  source?: 'firestore' | 'local' | 'demo';
}

export default function MerchantPOSDashboard() {
  const navigate = useNavigate();
  const { user, profile, loading: authLoading, logout } = useAuth();

  // Derive merchant profile from authenticated user profile (UID-scoped, zero cross-user leakage)
  const [merchantProfile, setMerchantProfile] = useState(() => {
    try {
      const saved = localStorage.getItem('papopay_current_merchant');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!parsed?.ownerUid || !user?.uid || parsed.ownerUid === user.uid) {
          return {
            ...parsed,
            ownerUid: parsed?.ownerUid || user?.uid || '',
            location: formatLocationText(parsed?.location, ''),
          };
        }
      }
    } catch {}
    return {
      ownerUid: user?.uid || '',
      posTerminalId: (profile as any)?.posTerminalId || user?.uid?.slice(0, 12).toUpperCase() || '',
      merchantStoreName: (profile as any)?.merchantStoreName || (profile as any)?.businessName || 'Merchant POS',
      businessName: (profile as any)?.businessName || (profile as any)?.merchantStoreName || 'Merchant POS',
      merchantCategory: ((profile as any)?.merchantCategory || 'duka') as MerchantCategory,
      ownerName: (profile as any)?.ownerName || profile?.fullName || profile?.displayName || 'Mmiliki',
      phone: profile?.phoneNumber || profile?.phone || '',
      location: formatLocationText((profile as any)?.location, (profile as any)?.address || (profile as any)?.city || ''),
      settlementAccount: (profile as any)?.settlementAccount || '',
      todaySales: Number((profile as any)?.todaySales ?? 0),
      todayCustomers: Number((profile as any)?.todayCustomers ?? 0),
      role: profile?.role || 'merchant_pos'
    };
  });

  useEffect(() => {
    if (!profile && !user) return;
    setMerchantProfile((prev: any) => {
      const sameOwner = !prev?.ownerUid || !user?.uid || prev.ownerUid === user.uid;
      const base = sameOwner ? prev : {};
      return {
        ...base,
        ownerUid: user?.uid || base.ownerUid || '',
        posTerminalId: (profile as any)?.posTerminalId || base.posTerminalId || user?.uid?.slice(0, 12).toUpperCase() || '',
        merchantStoreName: (profile as any)?.merchantStoreName || (profile as any)?.businessName || base.merchantStoreName || 'Merchant POS',
        businessName: (profile as any)?.businessName || (profile as any)?.merchantStoreName || base.businessName || 'Merchant POS',
        merchantCategory: ((profile as any)?.merchantCategory || base.merchantCategory || 'duka') as MerchantCategory,
        ownerName: (profile as any)?.ownerName || profile?.fullName || profile?.displayName || base.ownerName || 'Mmiliki',
        phone: profile?.phoneNumber || profile?.phone || base.phone || '',
        location: formatLocationText(
          (profile as any)?.location,
          formatLocationText(base.location, (profile as any)?.address || (profile as any)?.city || '')
        ),
        settlementAccount: (profile as any)?.settlementAccount || base.settlementAccount || '',
      };
    });
  }, [profile, user?.uid]);

  const [merchantTab, setMerchantTab] = useState<'pos' | 'customers' | 'transactions'>('pos');
  const [merchantQueueScope, setMerchantQueueScope] = useState<'mine' | 'all'>('mine');
  const [merchantCustQuery, setMerchantCustQuery] = useState<string>('');
  const [activeCategory, setActiveCategory] = useState<MerchantCategory>(merchantProfile.merchantCategory || 'duka');
  const [todaySales, setTodaySales] = useState<number>(Number(merchantProfile.todaySales || 0));
  const [todayCustomers, setTodayCustomers] = useState<number>(Number(merchantProfile.todayCustomers || 0));

  const merchantTxCacheKey = `papo_merchant_tx_${user?.uid || 'anon'}`;
  const [merchantTransactions, setMerchantTransactions] = useState<PortalTransactionDTO[]>(() => {
    try {
      const raw = localStorage.getItem(`papo_merchant_tx_${user?.uid || 'anon'}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  const [isLoadingMerchantTxs, setIsLoadingMerchantTxs] = useState<boolean>(false);

  // Cart & Custom Charge Amount state
  const [cartItems, setCartItems] = useState<{ id: string; name: string; price: number; qty: number; icon: string }[]>([]);
  const [billingMode, setBillingMode] = useState<'custom' | 'catalog'>('custom');
  const [customAmountInput, setCustomAmountInput] = useState<string>('');
  const [customChargeNote, setCustomChargeNote] = useState<string>('');

  // Server-persisted Merchant Catalog & Profile state
  const [catalog, setCatalog] = useState<ProductItem[]>([]);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [newProductName, setNewProductName] = useState('');
  const [newProductPrice, setNewProductPrice] = useState('');
  const [newProductStock, setNewProductStock] = useState('20');
  const [editingProduct, setEditingProduct] = useState<ProductItem | null>(null);
  const [isSavingProduct, setIsSavingProduct] = useState(false);

  const [merchantUnsettledBalance, setMerchantUnsettledBalance] = useState<number>(0);
  const [merchantTotalSales, setMerchantTotalSales] = useState<number>(0);
  const [merchantFeeRate, setMerchantFeeRate] = useState<number>(0);
  const [merchantTerminalBlocked, setMerchantTerminalBlocked] = useState<boolean>(false);
  const [settlementHistory, setSettlementHistory] = useState<any[]>([]);
  const [settlementMethod, setSettlementMethod] = useState<'mpesa' | 'bank'>('mpesa');
  const [settlementAccountInput, setSettlementAccountInput] = useState<string>('');
  const [settlementAmountInput, setSettlementAmountInput] = useState<string>('');
  const [isSubmittingSettlement, setIsSubmittingSettlement] = useState(false);
  const [isSendingWaReceipt, setIsSendingWaReceipt] = useState(false);

  // Customer & Camera state (real enrolled Firestore customers only, no click-to-pay bypass)
  const [customers, setCustomers] = useState<SimulatedCustomer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<SimulatedCustomer | null>(null);
  const [pendingCheckoutPayer, setPendingCheckoutPayer] = useState<SimulatedCustomer | null>(null);
  const [pendingNfcCustomer, setPendingNfcCustomer] = useState<{
    uid: string;
    name: string;
    maskedPhone: string;
    walletId: string;
    photoUrl?: string;
    hasPin: boolean;
    identifier: string;
  } | null>(null);
  const [showPinModal, setShowPinModal] = useState(false);
  const [customerPinInput, setCustomerPinInput] = useState('');
  const [isSubmittingPinTx, setIsSubmittingPinTx] = useState(false);

  // NFCPay terminal state
  const [nfcCustomerInput, setNfcCustomerInput] = useState('');
  const [nfcMedium, setNfcMedium] = useState<'phone_nfc' | 'nfc_card' | 'qr_wallet'>('phone_nfc');
  const [isNfcReading, setIsNfcReading] = useState(false);
  const [isLookingUpNfc, setIsLookingUpNfc] = useState(false);
  const [isQrScannerOpen, setIsQrScannerOpen] = useState(false);
  const [isBioCheckInOpen, setIsBioCheckInOpen] = useState(false);

  // Payment method mode: FacePay / NFCPay / PalmPay + Randomized Active Liveness Challenge
  const [biometricMode, setBiometricMode] = useState<'face' | 'nfc' | 'palm'>('face');
  const [isVerifying, setIsVerifying] = useState(false);
  const [verificationPhase, setVerificationPhase] = useState<'idle' | 'align' | 'verifying' | 'success' | 'unregistered'>('idle');
  const [hudMode, setHudMode] = useState<BiometricHudMode>('mesh');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isEnrollOpen, setIsEnrollOpen] = useState(false);
  const [isPalmEnrollOpen, setIsPalmEnrollOpen] = useState(false);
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

  // Settlement & Receipt modals
  const [lastReceipt, setLastReceipt] = useState<any | null>(null);
  const [isSettlementModalOpen, setIsSettlementModalOpen] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [screenLightOn, setScreenLightOn] = useState(false);
  const effectiveScreenLight = isCameraOpen && cameraFacing === 'user' && (screenLightOn || liveTrack.brightness < 34);

  // Security auto-expiry: clear matched biometric payer & PIN after 90s so an abandoned checkout cannot be reused
  useEffect(() => {
    if (!pendingCheckoutPayer) return;
    const expiryTimer = setTimeout(() => {
      setPendingCheckoutPayer(null);
      setCustomerPinInput('');
      setShowPinModal(false);
      toast.info('Muda wa uthibitisho wa uso umeisha. Skani mteja tena kwa usalama.');
    }, 90000);
    return () => clearTimeout(expiryTimer);
  }, [pendingCheckoutPayer?.id, pendingCheckoutPayer?.biometricAssertionToken]);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const isCameraOpenRef = useRef<boolean>(false);
  isCameraOpenRef.current = isCameraOpen;
  const cameraStartedAtRef = useRef<number>(0);
  const [pendingAutoScanCheckout, setPendingAutoScanCheckout] = useState(false);
  const pendingAutoScanCheckoutRef = useRef<boolean>(false);
  pendingAutoScanCheckoutRef.current = pendingAutoScanCheckout;
  const autoScanDebounceRef = useRef<number>(0);
  const pendingCheckoutTxIdRef = useRef<{ signature: string; txId: string } | null>(null);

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
    setPendingAutoScanCheckout(false);
    setTorchEnabled(false);
    setTorchSupported(false);
    stopMediaStream(mediaStreamRef.current, videoRef.current);
    mediaStreamRef.current = null;
    setIsCameraOpen(false);
  };

  const startCamera = async (facingOverride?: 'user' | 'environment'): Promise<boolean> => {
    try {
      stopCamera();
      setCameraError(null);
      const facingMode = facingOverride || cameraFacing;
      const { stream, torchSupported: hasTorch } = await openMobileCameraStream({
        facingMode,
        idealWidth: 640,
        idealHeight: 640,
      });
      mediaStreamRef.current = stream;
      setTorchSupported(hasTorch);
      setTorchEnabled(false);
      await attachStreamToVideo(videoRef.current, stream);
      cameraStartedAtRef.current = Date.now();
      autoScanDebounceRef.current = 0;
      setVerificationPhase('idle');
      setIsCameraOpen(true);
      return true;
    } catch (err) {
      stopCamera();
      const friendlyErr = formatCameraPermissionErrorSw(err);
      setCameraError(friendlyErr);
      toast.error(friendlyErr);
      return false;
    }
  };

  const toggleCameraFacing = async () => {
    const nextFacing = cameraFacing === 'user' ? 'environment' : 'user';
    setCameraFacing(nextFacing);
    if (isCameraOpenRef.current) {
      await startCamera(nextFacing);
    }
    triggerHapticTap();
    toast.info(nextFacing === 'environment' ? 'Kamera ya Nyuma (Kaunta) imewashwa' : 'Kamera ya Mbele (Selfie) imewashwa');
  };

  const toggleTorch = async () => {
    const nextState = !torchEnabled;
    const ok = await setVideoTorchEnabled(mediaStreamRef.current, nextState);
    if (ok) {
      setTorchEnabled(nextState);
    } else {
      toast.error('Tochi ya kamera haipatikani kwenye kamera hii.');
    }
  };

  useEffect(() => {
    triggerSwModelPrecache(true);
    void prefetchFaceModels(true);
    void prefetchPalmModels(true);
    ensureFaceModelsLoaded().catch(() => {});
    ensurePalmModelsLoaded().catch(() => {});
    const unsub = subscribeEnrolledFaceCustomers((loaded: RegisteredFaceCustomer[]) => {
      const liveMapped: SimulatedCustomer[] = loaded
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
          isRegistered: c.isRegistered,
          enrolledAt: c.enrolledAt,
          biometricBlocked: Boolean(c.biometricBlocked),
          biometricBlockedReason: c.biometricBlockedReason,
          enrolledByWakalaUid: c.enrolledByWakalaUid,
          enrolledByWakalaName: c.enrolledByWakalaName,
          enrolledAtStationId: c.enrolledAtStationId,
          source: c.source || 'firestore'
        }));
      setCustomers(liveMapped);
    });
    speak(`Karibu kwenye Kaunta ya POS ya ${merchantProfile.merchantStoreName}. Mfumo wa malipo upo tayari.`);
    return () => {
      unsub();
      stopCamera();
    };
  }, []);

  useEffect(() => {
    if (merchantTab !== 'pos' || isEnrollOpen || isPalmEnrollOpen || showPinModal) {
      stopCamera();
    }
  }, [merchantTab, isEnrollOpen, isPalmEnrollOpen, showPinModal]);

  // Sync merchant profile to UID-scoped storage
  useEffect(() => {
    try {
      const updated = {
        ...merchantProfile,
        ownerUid: user?.uid || merchantProfile.ownerUid || '',
        todaySales,
        todayCustomers,
        merchantCategory: activeCategory
      };
      localStorage.setItem('papopay_current_merchant', JSON.stringify(updated));
    } catch {}
  }, [todaySales, todayCustomers, activeCategory, user?.uid]);

  useEffect(() => {
    if (!user?.uid) return;
    try {
      localStorage.setItem(merchantTxCacheKey, JSON.stringify(merchantTransactions.slice(0, 120)));
    } catch {}
  }, [merchantTransactions, merchantTxCacheKey, user?.uid]);

  const syncMerchantTransactions = async () => {
    if (!user?.uid) return;
    setIsLoadingMerchantTxs(true);
    const serverTxs = await loadPortalTransactions('merchant', merchantProfile.posTerminalId);
    setIsLoadingMerchantTxs(false);
    if (serverTxs.length > 0) {
      setMerchantTransactions((prev) => {
        const seen = new Set(serverTxs.map((m) => m.txId || m.id));
        const merged = [...serverTxs, ...prev.filter((p) => !seen.has(p.txId || p.id))].slice(0, 150);
        const todayStr = new Date().toDateString();
        const todaysList = merged.filter((t) => new Date(t.createdAt).toDateString() === todayStr);
        if (todaysList.length > 0) {
          setTodaySales(todaysList.reduce((acc, cur) => acc + Number(cur.amount || 0), 0));
          setTodayCustomers(todaysList.length);
        }
        return merged;
      });
    }
  };

  const loadMerchantServerState = async () => {
    if (!user?.uid) return;
    setIsLoadingCatalog(true);
    try {
      const headers = await getBiometricRequestHeaders();
      const [catRes, profRes] = await Promise.all([
        fetch('/api/merchant/catalog', { headers, cache: 'no-store' }),
        fetch('/api/merchant/profile', { headers, cache: 'no-store' }),
      ]);
      const catJson = await catRes.json().catch(() => null);
      if (catRes.ok && Array.isArray(catJson?.products)) {
        const iconMap: Record<string, string> = {
          Vyakula: '🍚',
          Mgahawa: '🍗',
          Vinywaji: '🥤',
          Hotel: '🏨',
          Duka: '🛍️',
          duka: '🛍️',
          mgahawa: '🍽️',
          hotel: '🏨',
        };
        setCatalog(
          catJson.products.map((p: any) => ({
            id: String(p.id),
            name: String(p.name),
            price: Number(p.price || 0),
            stock: Number(p.stock ?? 0),
            category: String(p.category || 'Bidhaa'),
            icon: iconMap[String(p.category || '')] || '📦',
          }))
        );
      }
      const profJson = await profRes.json().catch(() => null);
      if (profRes.ok && profJson?.profile) {
        const p = profJson.profile;
        setMerchantUnsettledBalance(Number(p.unsettledSalesBalance ?? p.walletBalance ?? 0));
        setMerchantTotalSales(Number(p.totalSalesVolume || 0));
        setMerchantFeeRate(Number(p.feeRate || 0));
        setMerchantTerminalBlocked(Boolean(p.blocked));
        setSettlementHistory(Array.isArray(p.settlements) ? p.settlements : []);
        if (!settlementAccountInput && (p.phone || merchantProfile.settlementAccount)) {
          setSettlementAccountInput(String(merchantProfile.settlementAccount || p.phone || ''));
        }
      }
    } catch {
    } finally {
      setIsLoadingCatalog(false);
    }
  };

  useEffect(() => {
    syncMerchantTransactions();
    loadMerchantServerState();
  }, [user?.uid, merchantProfile.posTerminalId]);

  // Keep camera off when switching payment modes until user explicitly opens it
  useEffect(() => {
    stopCamera();
    setActiveChallenge(createRandomLivenessChallenge(biometricMode === 'palm' ? 'palm' : 'face'));
  }, [biometricMode]);

  useEffect(() => {
    if (biometricMode !== 'face' || !requireSmileOrBlink) return;
    setActiveChallenge((prev) =>
      prev.mode === 'face'
        ? evaluateFaceChallengeFrame(prev, {
            detected: liveTrack.detected,
            isBlinking: liveTrack.isBlinking,
            ear: liveTrack.ear,
            isSmiling: liveTrack.isSmiling,
            smileScore: liveTrack.smileScore,
            yawDeg: liveTrack.headYaw,
          })
        : prev
    );
  }, [biometricMode, requireSmileOrBlink, liveTrack]);

  useEffect(() => {
    if (biometricMode !== 'palm' || !requireSmileOrBlink) return;
    setActiveChallenge((prev) =>
      prev.mode === 'palm'
        ? evaluatePalmChallengeFrame(prev, {
            detected: livePalmTrack.detected,
            isPalmFacing: livePalmTrack.isPalmFacing,
            isPalmOpen: livePalmTrack.isPalmOpen,
            opennessScore: livePalmTrack.opennessScore,
            isPinching: livePalmTrack.isPinching,
            pinchCount: livePalmTrack.pinchCount,
            livenessObserved: livePalmTrack.livenessObserved,
          })
        : prev
    );
  }, [biometricMode, requireSmileOrBlink, livePalmTrack]);

  const myRegisteredCustomers = customers.filter((c) => {
    if (c.source === 'demo') return false;
    const matchesUid = Boolean(user?.uid && c.enrolledByWakalaUid === user.uid);
    const matchesPos = Boolean(merchantProfile.posTerminalId && c.enrolledAtStationId === merchantProfile.posTerminalId);
    return matchesUid || matchesPos;
  });

  const queueCustomers = merchantQueueScope === 'mine' ? myRegisteredCustomers : customers;

  const cartTotal = cartItems.reduce((sum, item) => sum + (item.price * item.qty), 0);
  const customAmountNum = Math.max(0, Math.round(Number(customAmountInput || 0)));
  const activeBillTotal = billingMode === 'catalog' ? cartTotal : customAmountNum;

  // Cart operations (enforcing stock limit)
  const handleAddToCart = (product: ProductItem) => {
    if (product.stock <= 0) {
      toast.error(`Bidhaa "${product.name}" imeisha stoo (0).`);
      return;
    }
    const existing = cartItems.find(i => i.id === product.id);
    if (existing && existing.qty >= product.stock) {
      toast.warning(`Stoo ya "${product.name}" ina vipande ${product.stock} pekee.`);
      return;
    }
    triggerHapticTap();
    setBillingMode('catalog');
    setCartItems(prev => {
      const ex = prev.find(i => i.id === product.id);
      if (ex) {
        return prev.map(i => i.id === product.id ? { ...i, qty: i.qty + 1 } : i);
      }
      return [...prev, { id: product.id, name: product.name, price: product.price, qty: 1, icon: product.icon }];
    });
    toast.success(`Imeongezwa: ${product.name}`);
  };

  const handleUpdateQty = (itemId: string, delta: number) => {
    const catItem = catalog.find(c => c.id === itemId);
    if (delta > 0 && catItem) {
      const curItem = cartItems.find(i => i.id === itemId);
      if (curItem && curItem.qty + delta > catItem.stock) {
        toast.warning(`Stoo iliyobaki ni ${catItem.stock} pekee.`);
        return;
      }
    }
    triggerHapticTap();
    setCartItems(prev => prev.map(item => {
      if (item.id === itemId) {
        const newQty = item.qty + delta;
        return newQty > 0 ? { ...item, qty: newQty } : null;
      }
      return item;
    }).filter(Boolean) as any);
  };

  const handleClearCart = () => {
    setCartItems([]);
    triggerHapticTap();
    toast.info("Bili ya kaunta imesafishwa.");
  };

  // Add / Update Product in Server Catalog
  const handleSaveCatalogProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingProduct) return;
    if (editingProduct) {
      setIsSavingProduct(true);
      try {
        const headers = await getBiometricRequestHeaders();
        const res = await fetch('/api/merchant/catalog', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            id: editingProduct.id,
            name: editingProduct.name,
            price: editingProduct.price,
            stock: editingProduct.stock,
            category: editingProduct.category,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok) {
          toast.error(json?.error || 'Imeshindikana kuhariri bidhaa.');
          return;
        }
        setEditingProduct(null);
        await loadMerchantServerState();
        toast.success(`Bidhaa "${json.product.name}" imesasishwa!`);
      } finally {
        setIsSavingProduct(false);
      }
      return;
    }

    if (!newProductName.trim() || !newProductPrice) {
      toast.error('Weka jina na bei ya bidhaa.');
      return;
    }
    setIsSavingProduct(true);
    try {
      const headers = await getBiometricRequestHeaders();
      const catLabel =
        activeCategory === 'mgahawa' ? 'Mgahawa' : activeCategory === 'hotel' ? 'Hotel' : 'Duka';
      const res = await fetch('/api/merchant/catalog', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: newProductName.trim(),
          price: Number(newProductPrice) || 0,
          stock: Math.max(0, Number(newProductStock || 20)),
          category: catLabel,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || 'Imeshindikana kuongeza bidhaa.');
        return;
      }
      setNewProductName('');
      setNewProductPrice('');
      setNewProductStock('20');
      await loadMerchantServerState();
      toast.success(`Bidhaa mpya "${json.product.name}" imehifadhiwa kwenye katalogi!`);
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleDeleteCatalogProduct = async (productId: string, name: string) => {
    try {
      const headers = await getBiometricRequestHeaders();
      const res = await fetch(`/api/merchant/catalog/${encodeURIComponent(productId)}`, {
        method: 'DELETE',
        headers,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || 'Imeshindikana kufuta bidhaa.');
        return;
      }
      setCatalog(prev => prev.filter(p => p.id !== productId));
      setCartItems(prev => prev.filter(i => i.id !== productId));
      toast.success(`Bidhaa "${name}" imeondolewa.`);
    } catch {
      toast.error('Hitilafu ya mtandao.');
    }
  };

  const handleLookupNfcCustomer = async (rawIdentifier?: string, autoPromptPin = true) => {
    const idQuery = String(rawIdentifier ?? nfcCustomerInput).trim();
    if (!idQuery || idQuery.length < 3) {
      toast.error('Skani NFC, QR Pass, Wallet ID au weka namba ya simu ya mteja.');
      return;
    }
    if (merchantTerminalBlocked) {
      toast.error('Kituo hiki cha POS kimesimamishwa na Admin kwa sasa.');
      return;
    }
    setIsLookingUpNfc(true);
    try {
      const headers = await getBiometricRequestHeaders();
      const res = await fetch('/api/merchant/nfc-lookup', {
        method: 'POST',
        headers,
        body: JSON.stringify({ identifier: idQuery }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok || !json?.customer) {
        toast.error(json?.error || 'Mteja wa NFC/PapoPay hakupatikana.');
        return;
      }
      const c = json.customer;
      const nfcTarget = {
        uid: String(c.uid),
        name: String(c.name || 'Mteja wa PapoPay'),
        maskedPhone: String(c.maskedPhone || '***'),
        walletId: String(c.walletId || ''),
        photoUrl: c.photoUrl,
        hasPin: Boolean(c.hasPin),
        identifier: idQuery,
      };
      setPendingNfcCustomer(nfcTarget);
      setPendingCheckoutPayer(null);
      setNfcCustomerInput(c.walletId || idQuery);
      triggerHapticTap();

      if (activeBillTotal < 500) {
        toast.info(`${nfcTarget.name} ametambuliwa! Ingiza kiasi (kuanzia TZS 500) upande wa kulia kisha bofya Omba PIN.`);
        speak(`${nfcTarget.name.split(' ')[0]} ametambuliwa. Tafadhali ingiza kiasi cha malipo.`);
        return;
      }

      if (!c.hasPin) {
        toast.warning(`${nfcTarget.name} bado hajaweka PIN ya PapoPay kwenye app yake.`);
        return;
      }

      if (autoPromptPin) {
        setCustomerPinInput('');
        setShowPinModal(true);
        speak(`${nfcTarget.name.split(' ')[0]} ametambuliwa kwa NFC. Tafadhali mteja aweke PIN yake kuthibitisha malipo.`);
      }
    } catch {
      toast.error('Hitilafu ya mtandao wakati wa kutafuta mteja wa NFC.');
    } finally {
      setIsLookingUpNfc(false);
    }
  };

  const handleStartPosWebNfcScan = async () => {
    if (merchantTerminalBlocked) {
      toast.error('Kituo hiki cha POS kimesimamishwa na Admin kwa sasa.');
      return;
    }
    const NdefCtor = typeof window !== 'undefined' ? (window as any).NDEFReader : undefined;
    if (!NdefCtor) {
      toast.info('Kifaa/kivinjari hiki hakina kisoma NFC cha hardware (kawaida kwenye iPhone/Desktop). Bofya "Skani QR" au ingiza Wallet ID ya mteja.');
      return;
    }
    try {
      setIsNfcReading(true);
      const reader = new NdefCtor();
      await reader.scan();
      toast.success('Kisoma NFC kimewashwa! Mteja agusishe simu au kadi yake karibu na kifaa hiki.');
      speak('Kisoma NFC kipo tayari. Mteja agusishe simu au kadi yake.');
      reader.onreading = (event: any) => {
        try {
          let payload = String(event?.serialNumber || '').trim();
          const records = event?.message?.records || [];
          for (const rec of records) {
            if (rec?.data) {
              const decoded = new TextDecoder().decode(rec.data).trim();
              if (decoded) {
                payload = decoded;
                break;
              }
            }
          }
          setIsNfcReading(false);
          if (payload) {
            setNfcCustomerInput(payload);
            handleLookupNfcCustomer(payload, true);
          } else {
            toast.warning('Kadi/NFC haina taarifa za PapoWallet. Jaribu Wallet ID au simu.');
          }
        } catch {
          setIsNfcReading(false);
        }
      };
      reader.onreadingerror = () => {
        setIsNfcReading(false);
        toast.error('Imeshindikana kusoma NFC. Jaribu kugusisha tena au weka Wallet ID.');
      };
    } catch (err: any) {
      setIsNfcReading(false);
      toast.warning(err?.message || 'Ruhusa ya NFC haikupatikana. Tumia Wallet ID au namba ya simu ya mteja.');
    }
  };

  const runFrozenCheckoutCapture = async () => {
    if (isVerifying) return;
    if (merchantTerminalBlocked) {
      toast.error('Kituo hiki cha POS kimesimamishwa na Admin kwa sasa.');
      stopCamera();
      return;
    }
    if (activeBillTotal < 500) {
      toast.error(billingMode === 'catalog' ? 'Weka bidhaa kwenye bili kwanza!' : 'Ingiza kiasi cha malipo kuanzia TZS 500!');
      stopCamera();
      return;
    }

    setPendingAutoScanCheckout(false);
    autoScanDebounceRef.current = 0;
    setIsVerifying(true);
    setVerificationPhase('verifying');

    try {
      const isMirrored = cameraFacing === 'user';
      const frozenCanvas = captureFrozenVideoCanvas(videoRef.current, isMirrored, 640);
      // Close hardware camera immediately after capturing the probe frame
      stopCamera();

      if (!frozenCanvas) {
        toast.error('Kamera haiko hewani! Washa kamera kisha jaribu tena.');
        setVerificationPhase('idle');
        setIsVerifying(false);
        return;
      }

      let payer: SimulatedCustomer | null = null;

      if (biometricMode === 'palm') {
        const palmPool: RegisteredFaceCustomer[] = customers
          .filter((c) => c.hasPalmEnrolled === true && c.source !== 'demo')
          .map((c) => ({
            id: c.id,
            uid: c.uid,
            name: c.name,
            phone: c.phone,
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
          sourceAlreadyMirrored: isMirrored,
          maxDistance: 0.68,
          enforceQuality: true,
          requireLiveness: requireSmileOrBlink,
          livenessSignals: {
            pinchCount: Math.max(livePalmTrack.pinchCount, activeChallenge.completed ? 1 : 0),
            livenessObserved: livePalmTrack.livenessObserved || activeChallenge.completed
          }
        });

        if (res.status === 'auth_error') {
          if (res.reasonCode === 'biometric_blocked') {
            toast.error(res.message || 'Bayometriki ya mteja huyu imezuiwa na Admin.', { icon: '🚫' });
            speak('Akaunti ya bayometriki ya mteja huyu imezuiwa na msimamizi.');
          } else {
            toast.warning(res.message || 'Thibitisha akaunti au jaribu tena.');
          }
          setVerificationPhase('idle');
          setIsVerifying(false);
          return;
        }

        if (res.status === 'no_hand' || res.status === 'low_quality') {
          toast.warning(res.message || 'Onyesha ndani ya kiganja wazi mbele ya kamera.');
          setVerificationPhase('idle');
          setIsVerifying(false);
          return;
        }

        if (res.status === 'spoof_suspected') {
          toast.warning(res.message || 'Tafadhali kunja vidole kidogo kisha uvifungue kuthibitisha uhai.');
          speak('Tafadhali kunja vidole kidogo kisha uvifungue.');
          setVerificationPhase('idle');
          setIsVerifying(false);
          return;
        }

        if (res.status !== 'matched' || !res.customer) {
          setSelectedCustomer(null);
          setVerificationPhase('unregistered');
          setIsVerifying(false);
          speak('Samahani, kiganja chako hakijasajiliwa kwenye PapoPay. Tafadhali sajili kiganja kwanza.');
          toast.error(res.message || 'Kiganja Hakijasajiliwa! Mteja bado hajasajili Palm Pay.', { icon: '⚠️' });
          return;
        }

        payer = {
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
          biometricAssertionToken: res.biometricAssertionToken || res.customer.biometricAssertionToken,
          dailyLimit: res.customer.dailyLimit,
          dailySpentToday: res.customer.dailySpentToday,
          remainingDailyLimit: res.customer.remainingDailyLimit,
          avatar: res.customer.palmPhotoUrl || res.probePhotoUrl || res.customer.photoUrl,
          isRegistered: true,
          matchConfidence: res.match?.confidencePct || 96.5,
          source: res.customer.source
        };
      } else {
        const livePool: RegisteredFaceCustomer[] = customers
          .filter((c) => c.isRegistered && c.source !== 'demo')
          .map((c) => ({
            id: c.id,
            uid: c.uid,
            name: c.name,
            phone: c.phone,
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
          maxDistance: 0.45,
          enforceQuality: true,
          enforceAntiSpoof: true,
          requireLiveness: requireSmileOrBlink,
          livenessSignals: {
            blinkCount: Math.max(liveTrack.blinkCount, activeChallenge.completed ? 1 : 0),
            isSmiling: liveTrack.isSmiling || activeChallenge.completed
          }
        });

        if (res.status === 'auth_error') {
          if (res.reasonCode === 'biometric_blocked') {
            toast.error(res.message || 'Bayometriki ya mteja huyu imezuiwa na Admin.', { icon: '🚫' });
            speak('Akaunti ya bayometriki ya mteja huyu imezuiwa na msimamizi.');
          } else {
            toast.warning(res.message || 'Thibitisha akaunti au jaribu tena.');
          }
          setVerificationPhase('idle');
          setIsVerifying(false);
          return;
        }

        if (res.status === 'no_face' || res.status === 'low_quality') {
          toast.warning(res.message || 'Hakuna uso ulioonekana wazi mbele ya kamera.');
          setVerificationPhase('idle');
          setIsVerifying(false);
          return;
        }

        if (res.status === 'spoof_suspected') {
          try { navigator.vibrate?.([100, 60, 100]); } catch {}
          toast.warning(res.message || 'Tafadhali tabasamu kidogo au pepesa macho kuthibitisha uhai.');
          speak('Tafadhali tabasamu kidogo au pepesa macho.');
          setVerificationPhase('idle');
          setIsVerifying(false);
          return;
        }

        if (res.status !== 'matched' || !res.customer) {
          const nearMissRetry =
            res.reasonCode === 'ambiguous_match' ||
            res.reasonCode === 'needs_reenroll' ||
            (Number.isFinite(res.match?.distance) && Number(res.match?.distance) <= 0.49);
          if (nearMissRetry) {
            const retryMsg =
              res.message ||
              (res.reasonCode === 'needs_reenroll'
                ? 'Usajili wa uso wa mteja unahitaji kusasishwa mara moja.'
                : 'Sura inakaribia kufanana — sogea kwenye mwanga mzuri, tazama kamera moja kwa moja, na skani tena.');
            setVerificationPhase('idle');
            setIsVerifying(false);
            speak(retryMsg);
            toast.warning(retryMsg, { icon: '💡', duration: 6000 });
            return;
          }
          setSelectedCustomer(null);
          setVerificationPhase('unregistered');
          setIsVerifying(false);
          speak("Samahani, uso wako haujasajiliwa kwenye PapoPay. Tafadhali sajili uso wako ili uweze kulipa.");
          toast.error(res.message || "Uso Haujasajiliwa! Mteja bado hajasajili Face ID.", { icon: '⚠️' });
          return;
        }

        payer = {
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
          biometricAssertionToken: res.biometricAssertionToken || res.customer.biometricAssertionToken,
          dailyLimit: res.customer.dailyLimit,
          dailySpentToday: res.customer.dailySpentToday,
          remainingDailyLimit: res.customer.remainingDailyLimit,
          avatar: res.customer.photoUrl,
          isRegistered: true,
          matchConfidence: res.match?.confidencePct || 96.5,
          source: res.customer.source
        };
      }

      if (!payer?.biometricAssertionToken) {
        toast.error('Uthibitisho wa seva wa bayometriki haukupatikana. Washa kamera na uskani tena.');
        setVerificationPhase('idle');
        setIsVerifying(false);
        return;
      }

      // Open Customer PIN confirmation modal before completing payment
      setSelectedCustomer(payer);
      setPendingNfcCustomer(null);
      setPendingCheckoutPayer(payer);
      setShowPinModal(true);
      setCustomerPinInput('');
      setVerificationPhase('idle');
      setIsVerifying(false);
      speak(`${payer.name.split(' ')[0]} ametambuliwa. Tafadhali mteja aweke PIN yake kuthibitisha malipo.`);
    } catch (err) {
      console.error('POS biometric scan failed:', err);
      toast.error('Hitilafu imetokea wakati wa kuskani uso/kiganja.');
      setVerificationPhase('idle');
      setIsVerifying(false);
    } finally {
      stopCamera();
    }
  };

  useEffect(() => {
    if (!isCameraOpen || !pendingAutoScanCheckout || isVerifying || biometricMode === 'nfc') {
      autoScanDebounceRef.current = 0;
      return;
    }
    if (Date.now() - cameraStartedAtRef.current < 900) return;

    const livenessReady = !requireSmileOrBlink || activeChallenge.completed;
    if (!livenessReady) {
      autoScanDebounceRef.current = 0;
      return;
    }

    if (biometricMode === 'palm') {
      if (livePalmTrack.detected && livePalmTrack.isPalmFacing && livePalmTrack.isPalmOpen && livePalmTrack.qualityOk) {
        autoScanDebounceRef.current += 1;
        if (autoScanDebounceRef.current >= 3) {
          autoScanDebounceRef.current = 0;
          runFrozenCheckoutCapture();
        }
      } else {
        autoScanDebounceRef.current = 0;
      }
      return;
    }

    if (
      liveTrack.detected &&
      liveTrack.usingRealLandmarks &&
      liveTrack.qualityOk &&
      liveTrack.qualityScore >= 52 &&
      liveTrack.sharpness >= 18
    ) {
      autoScanDebounceRef.current += 1;
      if (autoScanDebounceRef.current >= 3) {
        autoScanDebounceRef.current = 0;
        runFrozenCheckoutCapture();
      }
    } else {
      autoScanDebounceRef.current = 0;
    }
  }, [isCameraOpen, pendingAutoScanCheckout, isVerifying, biometricMode, requireSmileOrBlink, activeChallenge.completed, liveTrack, livePalmTrack]);

  const handleExecuteFaceCheckout = async () => {
    if (biometricMode === 'nfc') {
      if (activeBillTotal < 500) {
        toast.error('Ingiza kiasi cha malipo kuanzia TZS 500 kwanza!');
        return;
      }
      if (pendingNfcCustomer) {
        setCustomerPinInput('');
        setShowPinModal(true);
        speak(`${pendingNfcCustomer.name.split(' ')[0]} aweke PIN yake kuthibitisha malipo.`);
      } else if (nfcCustomerInput.trim().length >= 3) {
        await handleLookupNfcCustomer(nfcCustomerInput.trim(), true);
      } else {
        toast.info('Gusa simu/kadi ya mteja kwenye NFC au ingiza Wallet ID / Simu yake upande wa kushoto.');
        await handleStartPosWebNfcScan();
      }
      return;
    }

    if (isVerifying) return;
    if (merchantTerminalBlocked) {
      toast.error('Kituo hiki cha POS kimesimamishwa na Admin kwa sasa.');
      return;
    }
    if (activeBillTotal < 500) {
      toast.error(billingMode === 'catalog' ? 'Weka bidhaa kwenye bili kwanza!' : 'Ingiza kiasi cha malipo kuanzia TZS 500!');
      return;
    }

    if (!isCameraOpenRef.current) {
      const opened = await startCamera();
      if (!opened) return;
      setVerificationPhase('align');
      setPendingAutoScanCheckout(true);
      if (requireSmileOrBlink && !activeChallenge.completed) {
        toast.info(`Kamera imewashwa. ${activeChallenge.promptSw}`);
        speak(activeChallenge.promptSw);
      } else {
        speak(
          biometricMode === 'palm'
            ? 'Kamera imewashwa. Mteja aweke kiganja chake mbele ya kamera.'
            : 'Kamera imewashwa. Mteja atazame mbele ya kamera.'
        );
      }
      return;
    }

    if (requireSmileOrBlink && !activeChallenge.completed) {
      toast.warning(`Kamilisha zoezi la uhai kwanza: ${activeChallenge.promptSw}`);
      speak(activeChallenge.promptSw);
      return;
    }

    await runFrozenCheckoutCapture();
  };

  const handleConfirmPinCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!pendingCheckoutPayer && !pendingNfcCustomer) || isSubmittingPinTx) return;
    const cleanPin = customerPinInput.trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      toast.error('Mteja aweke PIN ya tarakimu 4 hadi 6.');
      return;
    }
    const chargeAmt = activeBillTotal;
    if (chargeAmt < 500) {
      toast.error('Kiasi cha malipo lazima kiwe angalau TZS 500.');
      return;
    }

    setIsSubmittingPinTx(true);
    setVerificationPhase('verifying');
    const usedItems = billingMode === 'catalog' ? [...cartItems] : [];

    // 1. NFCPay + Customer PIN Flow
    if (pendingNfcCustomer) {
      const nfcPayer = pendingNfcCustomer;
      const txSignature = `nfc:${nfcPayer.uid}:${chargeAmt}:${nfcMedium}`;
      const txId =
        pendingCheckoutTxIdRef.current?.signature === txSignature
          ? pendingCheckoutTxIdRef.current.txId
          : createUniqueTxId('POS-NFC');
      pendingCheckoutTxIdRef.current = { signature: txSignature, txId };
      try {
        const headers = await getBiometricRequestHeaders();
        const res = await fetch('/api/merchant/nfc-checkout', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            txId,
            identifier: nfcPayer.identifier || nfcPayer.walletId || nfcPayer.uid,
            amount: chargeAmt,
            pin: cleanPin,
            merchantName: merchantProfile.merchantStoreName,
            posTerminalId: merchantProfile.posTerminalId,
            nfcMedium,
            cartItems: usedItems.map((it) => ({
              productId: it.id,
              name: it.name,
              qty: it.qty,
              price: it.price,
            })),
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok) {
          if (res.status === 409 || /tayari umekamilishwa|CONFLICT/i.test(String(json?.error || ''))) {
            pendingCheckoutTxIdRef.current = null;
            setShowPinModal(false);
            setPendingNfcCustomer(null);
            setNfcCustomerInput('');
            setCustomerPinInput('');
            setVerificationPhase('idle');
            loadMerchantServerState();
            toast.info('Muamala huu tayari umekamilishwa na kurekodiwa dukani.');
            return;
          }
          throw new Error(json?.error || 'Imeshindikana kukamilisha malipo ya NFCPay.');
        }

        pendingCheckoutTxIdRef.current = null;
        setShowPinModal(false);
        setPendingNfcCustomer(null);
        setNfcCustomerInput('');
        setCustomerPinInput('');
        setVerificationPhase('success');
        playPaymentChime();
        triggerHapticTap();

        const netCredited = typeof json.merchantNetCredited === 'number' ? json.merchantNetCredited : chargeAmt;
        setTodaySales(prev => prev + chargeAmt);
        setTodayCustomers(prev => prev + 1);
        setMerchantUnsettledBalance(prev =>
          typeof json.newMerchantUnsettledBalance === 'number' ? json.newMerchantUnsettledBalance : prev + netCredited
        );
        setMerchantTotalSales(prev => prev + chargeAmt);

        const secMethod =
          nfcMedium === 'nfc_card'
            ? 'Merchant POS NFCPay (Kadi + PIN)'
            : nfcMedium === 'qr_wallet'
            ? 'Merchant POS NFCPay (QR/Wallet + PIN)'
            : 'Merchant POS NFCPay (Simu + PIN)';

        const newPortalTx: PortalTransactionDTO = {
          id: txId,
          txId,
          type: 'merchant_pos',
          typeLabel:
            billingMode === 'custom' && customChargeNote.trim()
              ? `POS NFCPay (${customChargeNote.trim()})`
              : `POS NFCPay (${merchantProfile.merchantStoreName})`,
          amount: chargeAmt,
          commission: json.merchantFee || 0,
          customerId: nfcPayer.uid,
          customerName: json.customerName || nfcPayer.name,
          customerPhone: json.customerMaskedPhone || nfcPayer.maskedPhone,
          wakalaUid: user?.uid,
          wakalaId: merchantProfile.posTerminalId,
          wakalaName: merchantProfile.merchantStoreName,
          terminalScope: 'merchant',
          securityMethod: secMethod,
          faceConfidence: 100,
          status: 'completed',
          createdAt: new Date().toISOString()
        };
        setMerchantTransactions(prev => [newPortalTx, ...prev.filter(p => p.txId !== txId)]);

        speak(
          `Malipo ya NFCPay shilingi ${chargeAmt.toLocaleString()} yamethibitishwa kwa ${(json.customerName || nfcPayer.name).split(' ')[0]}.`
        );
        toast.success(`🛍️ +TZS ${chargeAmt.toLocaleString()} • Malipo Yamepokelewa`, {
          description: `🛡️ NFCPay + PIN • Dukani +TZS ${netCredited.toLocaleString()}`,
        });
        pushNotificationService.showPaymentNotification({
          kind: 'merchant',
          amount: chargeAmt,
          netAmount: netCredited,
          customerName: json.customerName || nfcPayer.name,
          customerPhone: json.customerMaskedPhone || nfcPayer.maskedPhone,
          methodLabel: 'NFCPay + PIN',
          reference: txId,
          url: '/merchant',
        }).catch(() => {});

        setLastReceipt({
          txId,
          customerName: json.customerName || nfcPayer.name,
          customerPhone: json.customerMaskedPhone || nfcPayer.maskedPhone,
          customerPhoto: nfcPayer.photoUrl,
          storeName: merchantProfile.merchantStoreName,
          posTerminalId: merchantProfile.posTerminalId,
          items: usedItems,
          extraNote: billingMode === 'custom' && customChargeNote.trim() ? customChargeNote.trim() : undefined,
          amount: chargeAmt,
          netCredited,
          biometricLabel: 'NFCPay + PIN',
          faceConfidence: 100.0,
          time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
          date: 'Leo'
        });
        if (billingMode === 'catalog') setCartItems([]);
        setCustomAmountInput('');
        setCustomChargeNote('');
        loadMerchantServerState();
        setTimeout(() => setVerificationPhase('idle'), 3500);
      } catch (txErr: any) {
        toast.error(txErr?.message || 'Imeshindikana kukamilisha malipo ya NFCPay. Hakiki PIN na salio.');
        setVerificationPhase('idle');
      } finally {
        setIsSubmittingPinTx(false);
      }
      return;
    }

    // 2. FacePay / PalmPay + Customer PIN Flow
    if (!pendingCheckoutPayer) {
      setIsSubmittingPinTx(false);
      return;
    }
    const payer = pendingCheckoutPayer;
    const bioSig = `bio:${payer.uid || payer.id}:${chargeAmt}:${biometricMode}`;
    const txId =
      pendingCheckoutTxIdRef.current?.signature === bioSig
        ? pendingCheckoutTxIdRef.current.txId
        : createUniqueTxId('POS-SALE');
    pendingCheckoutTxIdRef.current = { signature: bioSig, txId };

    try {
      const txRes = await recordWakalaFaceTransaction({
        customer: {
          id: payer.id,
          uid: payer.uid,
          name: payer.name,
          phone: payer.phone,
          normalizedPhone: payer.normalizedPhone || normalizeTzPhone(payer.phone),
          faceEmbeddingId: payer.faceEmbeddingId,
          faceDescriptor: payer.faceDescriptor,
          palmEmbeddingId: payer.palmEmbeddingId,
          hasPalmEnrolled: payer.hasPalmEnrolled,
          biometricAssertionToken: payer.biometricAssertionToken,
          photoUrl: payer.avatar,
          isRegistered: true,
          source: payer.source
        },
        txId,
        type: 'merchant_pos',
        typeLabel:
          billingMode === 'custom' && customChargeNote.trim()
            ? `POS Checkout (${customChargeNote.trim()})`
            : `POS Checkout (${merchantProfile.merchantStoreName})`,
        amount: chargeAmt,
        commission: 0,
        customerPin: cleanPin,
        requirePin: true,
        biometricAssertionToken: payer.biometricAssertionToken,
        wakalaId: merchantProfile.posTerminalId,
        wakalaName: merchantProfile.merchantStoreName,
        terminalScope: 'merchant',
        securityMethod: biometricMode === 'palm' ? 'Merchant POS PalmPay + PIN' : 'Merchant POS FacePay + PIN',
        faceConfidence: payer.matchConfidence || 99.0,
        extraNote: billingMode === 'custom' && customChargeNote.trim() ? customChargeNote.trim() : undefined,
        cartItems: usedItems.map((it) => ({
          productId: it.id,
          name: it.name,
          qty: it.qty,
          price: it.price,
        })),
      });

      pendingCheckoutTxIdRef.current = null;
      setShowPinModal(false);
      setPendingCheckoutPayer(null);
      setCustomerPinInput('');
      setVerificationPhase('success');
      playPaymentChime();
      triggerHapticTap();

      const netCredited = typeof txRes.merchantNetCredited === 'number' ? txRes.merchantNetCredited : chargeAmt;
      setTodaySales(prev => prev + chargeAmt);
      setTodayCustomers(prev => prev + 1);
      setMerchantUnsettledBalance(prev => prev + netCredited);
      setMerchantTotalSales(prev => prev + chargeAmt);
      setActiveChallenge(createRandomLivenessChallenge(biometricMode === 'palm' ? 'palm' : 'face'));

      const newPortalTx: PortalTransactionDTO = {
        id: txId,
        txId,
        type: 'merchant_pos',
        typeLabel: `POS Checkout (${merchantProfile.merchantStoreName})`,
        amount: chargeAmt,
        commission: txRes.commission || 0,
        customerId: payer.uid || payer.id,
        customerName: payer.name,
        customerPhone: payer.phone,
        wakalaUid: user?.uid,
        wakalaId: merchantProfile.posTerminalId,
        wakalaName: merchantProfile.merchantStoreName,
        terminalScope: 'merchant',
        securityMethod: biometricMode === 'palm' ? 'Merchant POS PalmPay + PIN' : 'Merchant POS FacePay + PIN',
        faceConfidence: payer.matchConfidence || 99.0,
        status: 'completed',
        createdAt: new Date().toISOString()
      };
      setMerchantTransactions(prev => [newPortalTx, ...prev.filter(p => p.txId !== txId)]);
      setCustomers(prev => prev.map(c => c.id === payer.id ? payer : c));

      speak(
        `Malipo ya shilingi ${chargeAmt.toLocaleString()} yamethibitishwa kwa ${payer.name.split(' ')[0]}. Risiti imetolewa.`
      );
      toast.success(`🛍️ +TZS ${chargeAmt.toLocaleString()} • Malipo Yamepokelewa`, {
        description: `🛡️ ${biometricMode === 'palm' ? 'PalmPay' : 'FacePay'} + PIN • Dukani +TZS ${netCredited.toLocaleString()}`,
      });
      pushNotificationService.showPaymentNotification({
        kind: 'merchant',
        amount: chargeAmt,
        netAmount: netCredited,
        customerName: payer.name,
        customerPhone: payer.phone,
        methodLabel: biometricMode === 'palm' ? 'PalmPay + PIN' : 'FacePay + PIN',
        reference: txId,
        url: '/merchant',
      }).catch(() => {});

      const receipt = {
        txId,
        customerName: payer.name,
        customerPhone: payer.phone,
        customerPhoto: payer.avatar,
        storeName: merchantProfile.merchantStoreName,
        posTerminalId: merchantProfile.posTerminalId,
        items: usedItems,
        extraNote: billingMode === 'custom' && customChargeNote.trim() ? customChargeNote.trim() : undefined,
        amount: chargeAmt,
        netCredited,
        biometricLabel: biometricMode === 'palm' ? 'PalmPay (Kiganja + PIN)' : 'FacePay (Uso + PIN)',
        faceConfidence: Number((payer.matchConfidence || 96.5).toFixed(1)),
        time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
        date: 'Leo'
      };

      setLastReceipt(receipt);
      if (billingMode === 'catalog') setCartItems([]);
      setCustomAmountInput('');
      setCustomChargeNote('');
      loadMerchantServerState();
      setTimeout(() => setVerificationPhase('idle'), 3500);
    } catch (txErr: any) {
      const errMsg = String(txErr?.message || '');
      if (/tayari umekamilishwa|CONFLICT/i.test(errMsg)) {
        pendingCheckoutTxIdRef.current = null;
        setShowPinModal(false);
        setPendingCheckoutPayer(null);
        setCustomerPinInput('');
        setVerificationPhase('idle');
        loadMerchantServerState();
        toast.info('Muamala huu tayari umekamilishwa na kurekodiwa dukani.');
      } else {
        toast.error(errMsg || 'Imeshindikana kukamilisha malipo. Hakiki PIN na salio la mteja.');
        setVerificationPhase('idle');
      }
    } finally {
      setIsSubmittingPinTx(false);
    }
  };

  const handleSubmitMerchantSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingSettlement) return;
    const amt = Math.round(Number(settlementAmountInput || merchantUnsettledBalance || 0));
    if (!amt || amt < 1000) {
      toast.error('Kiasi cha chini cha kuhamisha ni TZS 1,000.');
      return;
    }
    if (!settlementAccountInput.trim() || settlementAccountInput.trim().length < 5) {
      toast.error('Weka namba sahihi ya Benki au Simu (M-Pesa/Tigo).');
      return;
    }
    setIsSubmittingSettlement(true);
    try {
      const headers = await getBiometricRequestHeaders();
      const res = await fetch('/api/merchant/settlement', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          amount: amt,
          method: settlementMethod,
          accountNumber: settlementAccountInput.trim(),
          accountName: merchantProfile.merchantStoreName,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || 'Imeshindikana kutuma ombi la settlement.');
        return;
      }
      setSettlementAmountInput('');
      await loadMerchantServerState();
      setIsSettlementModalOpen(false);
      toast.success(json.message || 'Ombi la kuhamisha mauzo limetumwa kikamilifu!');
      speak('Ombi la kuhamisha mauzo limetumwa kwa Hazina.');
    } catch {
      toast.error('Hitilafu ya mtandao.');
    } finally {
      setIsSubmittingSettlement(false);
    }
  };

  const handleSendWhatsAppReceipt = async (receipt: any) => {
    if (!receipt?.txId || isSendingWaReceipt) return;
    setIsSendingWaReceipt(true);
    try {
      const headers = await getBiometricRequestHeaders();
      const res = await fetch('/api/payments/send-pos-receipt-whatsapp', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          txId: receipt.txId,
          customerPhone: receipt.customerPhone,
          amount: receipt.amount,
          storeName: receipt.storeName,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || 'Imeshindikana kutuma risiti kwa WhatsApp.');
        return;
      }
      toast.success(json.message || 'Risiti imetumwa kwa WhatsApp ya mteja!');
    } catch {
      toast.error('Hitilafu ya mtandao.');
    } finally {
      setIsSendingWaReceipt(false);
    }
  };

  const filteredCatalog = catalog;

  if (authLoading) return null;
  if (!user) return <Navigate to="/merchant/login" replace />;

  return (
    <div className="min-h-screen bg-[#060a12] text-white flex flex-col w-full max-w-full overflow-x-hidden">
      {/* TOP POS HEADER */}
      <header className="border-b border-white/10 bg-[#0a1120] sticky top-0 z-40 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 sm:py-3.5 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-cyan-500/20 border border-cyan-400/60 text-cyan-400 flex items-center justify-center shrink-0">
              <ScanFace className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h1 className="text-sm sm:text-lg font-bold tracking-tight text-white whitespace-nowrap">
                  PapoPay POS
                </h1>
                <span className="text-[10px] sm:text-xs font-mono text-cyan-300 tabular-nums whitespace-nowrap">
                  {merchantProfile.posTerminalId}
                </span>
              </div>
              <p className="text-[10px] sm:text-xs text-neutral-400 flex items-center gap-1.5 mt-0.5 truncate">
                <span className="truncate max-w-[140px] sm:max-w-xs">{merchantProfile.merchantStoreName}</span>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                <span className="hidden sm:flex items-center gap-1 text-neutral-500 truncate"><MapPin className="w-3 h-3 shrink-0" /> {formatLocationText(merchantProfile.location, 'Tanzania')}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setIsBioCheckInOpen(true)}
              className="min-h-[40px] px-3 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-400/50 text-indigo-200 text-[11px] sm:text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              title="Hakiki oda, tiketi au huduma iliyolipiwa bila simu"
            >
              <TicketCheck className="w-4 h-4 text-indigo-300 shrink-0" />
              <span className="hidden sm:inline">Hakiki Bila Simu</span>
            </button>

            <PWAInstallButton variant="dark" compact label="App ya POS" />

            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              title={soundEnabled ? 'Zima sauti' : 'Washa sauti'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-cyan-400" /> : <VolumeX className="w-4 h-4" />}
            </button>

            {profile?.role === 'admin' && (
              <Link
                to="/wakala/dashboard"
                className="hidden sm:flex min-h-[40px] px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-emerald-400 items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Store className="w-3.5 h-3.5" />
                <span>Portal ya Wakala</span>
              </Link>
            )}

            <button
              type="button"
              onClick={async () => {
                localStorage.removeItem('papopay_current_merchant');
                localStorage.removeItem('papopay_active_role');
                await logout();
                toast.info("Umetoka kwenye Merchant POS.");
                navigate('/merchant/login', { replace: true });
              }}
              className="min-h-[40px] min-w-[40px] sm:px-3.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              title="Ondoka kwenye POS"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Toka POS</span>
            </button>
          </div>
        </div>
      </header>

      {/* METRICS & SETTLEMENT BAR */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-3 sm:py-5 w-full">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
          {/* Card 1: Merchant Wallet & Unsettled Sales */}
          <div className="col-span-2 sm:col-span-1 p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl bg-gradient-to-br from-[#09152a] to-[#07101f] border border-cyan-500/30 shadow-lg flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-semibold text-neutral-400">Salio la Duka</span>
              {merchantFeeRate > 0 && (
                <span className="text-[11px] font-mono text-neutral-400 tabular-nums whitespace-nowrap">
                  Ada {merchantFeeRate}%
                </span>
              )}
            </div>
            <div className="my-1.5 sm:my-2">
              <div className="text-xl sm:text-2xl lg:text-3xl font-bold font-mono tabular-nums text-cyan-300 truncate">
                TZS {merchantUnsettledBalance.toLocaleString()}
              </div>
              <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
                Leo: <strong className="text-white">TZS {todaySales.toLocaleString()}</strong> · Jumla: TZS {merchantTotalSales.toLocaleString()}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSettlementAmountInput(String(Math.max(0, merchantUnsettledBalance)));
                setIsSettlementModalOpen(true);
              }}
              className="mt-1 min-h-[42px] py-2 px-3 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-300 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <CreditCard className="w-3.5 h-3.5 shrink-0" />
              <span>Toa kwenda Benki / Simu</span>
            </button>
          </div>

          {/* Card 2: Customers Served */}
          <div className="p-3 sm:p-5 rounded-2xl sm:rounded-3xl bg-[#091222] border border-white/10 shadow-lg flex flex-col justify-between">
            <span className="text-[11px] sm:text-xs font-semibold text-neutral-400 truncate">Wateja Leo</span>
            <div className="my-1.5 sm:my-2">
              <div className="text-lg sm:text-2xl lg:text-3xl font-bold font-mono tabular-nums text-white truncate">
                {todayCustomers}
              </div>
              <p className="text-[11px] text-emerald-400 mt-0.5 font-medium truncate">Wastani: Sekunde 2</p>
            </div>
            <span className="text-[11px] text-neutral-400 truncate">Bila Foleni Kaunta</span>
          </div>

          {/* Card 3: Average Bill */}
          <div className="p-3 sm:p-5 rounded-2xl sm:rounded-3xl bg-[#091222] border border-white/10 shadow-lg flex flex-col justify-between">
            <span className="text-[11px] sm:text-xs font-semibold text-neutral-400 truncate">Wastani wa Bili</span>
            <div className="my-1.5 sm:my-2">
              <div className="text-lg sm:text-2xl lg:text-3xl font-bold font-mono tabular-nums text-emerald-400 truncate">
                TZS {todayCustomers > 0 ? Math.round(todaySales / todayCustomers).toLocaleString() : '0'}
              </div>
              <p className="text-[11px] text-neutral-400 mt-0.5 truncate">Kwa kila ununuzi</p>
            </div>
            <span className="text-[11px] text-cyan-400 font-medium truncate">EFD Tayari</span>
          </div>

          {/* Card 4: Business Category Switcher */}
          <div className="col-span-2 sm:col-span-1 p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl bg-[#091222] border border-white/10 shadow-lg flex flex-col justify-between">
            <span className="text-[11px] sm:text-xs font-semibold text-neutral-400">Aina ya Kaunta Yako</span>
            <div className="grid grid-cols-3 gap-1.5 my-2">
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('duka');
                  triggerHapticTap();
                }}
                className={`py-2 px-1 rounded-xl text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                  activeCategory === 'duka' ? 'bg-cyan-500 text-neutral-950 font-black shadow-md' : 'bg-white/5 text-neutral-400'
                }`}
              >
                <Store className="w-3.5 h-3.5" />
                <span>Duka</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('mgahawa');
                  triggerHapticTap();
                }}
                className={`py-2 px-1 rounded-xl text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                  activeCategory === 'mgahawa' ? 'bg-cyan-500 text-neutral-950 font-black shadow-md' : 'bg-white/5 text-neutral-400'
                }`}
              >
                <Utensils className="w-3.5 h-3.5" />
                <span>Mgahawa</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('hotel');
                  triggerHapticTap();
                }}
                className={`py-2 px-1 rounded-xl text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                  activeCategory === 'hotel' ? 'bg-cyan-500 text-neutral-950 font-black shadow-md' : 'bg-white/5 text-neutral-400'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Hotel</span>
              </button>
            </div>
            <p className="text-[10px] text-neutral-400">Katalogi inabadilika kiotomatiki</p>
          </div>
        </div>

        {/* MERCHANT NAVIGATION TABS (SEPARATE FROM WAKALA) */}
        <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0 no-scrollbar">
            <button
              type="button"
              onClick={() => { setMerchantTab('pos'); triggerHapticTap(); }}
              className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                merchantTab === 'pos'
                  ? 'bg-cyan-500 text-neutral-950 shadow-md'
                  : 'bg-white/5 text-neutral-300 hover:text-white'
              }`}
            >
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span>Kaunta ya Mauzo</span>
            </button>

            <button
              type="button"
              onClick={() => { setMerchantTab('customers'); triggerHapticTap(); }}
              className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                merchantTab === 'customers'
                  ? 'bg-emerald-500 text-neutral-950 shadow-md'
                  : 'bg-white/5 text-neutral-300 hover:text-white'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>Wateja ({myRegisteredCustomers.length})</span>
            </button>

            <button
              type="button"
              onClick={() => { setMerchantTab('transactions'); triggerHapticTap(); }}
              className={`px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all cursor-pointer ${
                merchantTab === 'transactions'
                  ? 'bg-amber-500 text-neutral-950 shadow-lg shadow-amber-500/25'
                  : 'bg-white/5 text-neutral-400 hover:text-white'
              }`}
            >
              <Receipt className="w-4 h-4" />
              <span>3. Miamala ya Duka ({merchantTransactions.length})</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsEnrollOpen(true)}
              className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-cyan-300 flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>+ Sajili Uso</span>
            </button>
            <button
              type="button"
              onClick={() => setIsPalmEnrollOpen(true)}
              className="px-3 py-2 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 border border-teal-500/30 text-xs font-bold text-teal-300 flex items-center gap-1.5 cursor-pointer"
            >
              <Hand className="w-3.5 h-3.5" />
              <span>+ Sajili Kiganja</span>
            </button>
          </div>
        </div>

        {/* TAB 2: WATEJA WALIOSAJILIWA KWENYE DUKA HILI */}
        {merchantTab === 'customers' && (
          <div className="mt-6 bg-[#0a1120] border border-white/10 rounded-3xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/10">
              <div>
                <h2 className="text-base sm:text-lg font-black text-white">Wateja Niliowasajili Duka Hili ({myRegisteredCustomers.length})</h2>
                <p className="text-xs text-neutral-400">
                  Wateja waliosajiliwa uso au kiganja kwenye kituo cha POS ({merchantProfile.posTerminalId})
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Tafuta kwa jina au simu..."
                  value={merchantCustQuery}
                  onChange={(e) => setMerchantCustQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-black/60 border border-white/10 rounded-xl text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            {myRegisteredCustomers.length === 0 ? (
              <div className="py-10 text-center rounded-2xl bg-black/30 border border-dashed border-white/10 space-y-2">
                <p className="text-sm font-bold text-white">Bado hujasajili mteja yeyote kwenye kaunta hii</p>
                <p className="text-xs text-neutral-400">Bofya &quot;+ Sajili Uso&quot; au &quot;+ Sajili Kiganja&quot; ili kusajili mteja wako wa kwanza.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {myRegisteredCustomers
                  .filter((c) => {
                    const q = merchantCustQuery.toLowerCase().trim();
                    return !q || c.name.toLowerCase().includes(q) || c.phone.includes(q);
                  })
                  .map((c) => (
                    <div
                      key={c.id}
                      className={`p-3.5 rounded-2xl bg-black/45 border flex items-center justify-between gap-3 ${
                        c.biometricBlocked ? 'border-rose-500/40' : 'border-white/10'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img src={c.avatar} alt={c.name} className="w-11 h-11 rounded-xl object-cover border border-white/15 shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-xs font-black text-white truncate">{c.name}</p>
                            {c.biometricBlocked && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[9px] font-mono font-bold">
                                IMEBLOKWA
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-mono text-neutral-400 truncate">{c.phone}</p>
                          <div className="flex items-center gap-1 mt-1">
                            {c.isRegistered && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-mono">Face ✓</span>
                            )}
                            {c.hasPalmEnrolled && (
                              <span className="px-1.5 py-0.5 rounded bg-teal-500/20 text-teal-300 text-[9px] font-mono">Palm ✓</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(c.biometricBlocked)}
                        onClick={() => {
                          setSelectedCustomer(c);
                          setMerchantTab('pos');
                          toast.info(`Mteja ${c.name} — skani uso/kiganja chake kwenye kamera ya POS na weka PIN yake.`);
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500 text-cyan-300 hover:text-neutral-950 disabled:opacity-40 text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        Skani Kamera
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: MIAMALA YA DUKA (MERCHANT POS TRANSACTIONS) */}
        {merchantTab === 'transactions' && (
          <div className="mt-6 bg-[#0a1120] border border-white/10 rounded-3xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/10">
              <div>
                <h2 className="text-base sm:text-lg font-black text-white">Miamala ya Duka ({merchantProfile.merchantStoreName})</h2>
                <p className="text-xs text-neutral-400">
                  Mauzo halisi yaliyolipwa kupitia kaunta yako ({merchantProfile.posTerminalId})
                </p>
              </div>
              <button
                type="button"
                onClick={syncMerchantTransactions}
                className="self-start sm:self-auto px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-cyan-300 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMerchantTxs ? 'animate-spin' : ''}`} />
                <span>Onyesha Upya</span>
              </button>
            </div>

            {merchantTransactions.length === 0 ? (
              <div className="py-10 text-center text-xs text-neutral-500 font-mono">
                Hakuna mauzo yaliyorekodiwa kwenye kaunta hii bado.
              </div>
            ) : (
              <div className="space-y-2.5">
                {merchantTransactions.map((tx) => (
                  <div
                    key={tx.txId || tx.id}
                    className="p-3.5 rounded-2xl bg-black/45 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold text-cyan-300">{tx.txId || tx.id}</span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                          {tx.securityMethod}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-white mt-1">
                        {tx.customerName} {tx.customerPhone ? `(${tx.customerPhone})` : ''}
                      </p>
                      <p className="text-[10px] text-neutral-400 font-mono">
                        {new Date(tx.createdAt).toLocaleString('sw-TZ')}
                      </p>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-3">
                      <div className="text-left sm:text-right">
                        <p className="text-base font-black font-mono text-cyan-300">
                          TZS {Number(tx.amount || 0).toLocaleString()}
                        </p>
                        <span className="text-[10px] text-emerald-400 font-mono">✓ Imelipwa</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setLastReceipt({
                            txId: tx.txId || tx.id,
                            customerName: tx.customerName,
                            customerPhone: tx.customerPhone,
                            storeName: merchantProfile.merchantStoreName,
                            posTerminalId: merchantProfile.posTerminalId,
                            items: [],
                            amount: Number(tx.amount || 0),
                            biometricLabel: tx.securityMethod,
                            faceConfidence: tx.faceConfidence || 96.5,
                            time: new Date(tx.createdAt).toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
                            date: new Date(tx.createdAt).toLocaleDateString('sw-TZ'),
                          })
                        }
                        className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-cyan-500/20 border border-white/10 text-xs font-bold text-cyan-300 flex items-center gap-1 cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>Risiti</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* MAIN POS VIEW: CAMERA SCANNER (LEFT) & BILLING CART (RIGHT) */}
        {merchantTab === 'pos' && (
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* LEFT: PAYMENT METHOD TERMINAL (FacePay / NFCPay / PalmPay) (6 COLS) */}
          <div className="lg:col-span-6 flex flex-col items-center space-y-3">
            {/* 3 Payment Methods Selector */}
            <div className="w-full flex flex-wrap items-center justify-between gap-2 bg-[#0a1120] px-3.5 py-2.5 rounded-2xl border border-white/10">
              <span className="text-[11px] font-bold text-neutral-300">Chagua Njia ya Malipo:</span>
              <div className="flex items-center gap-1 bg-black/50 p-1 rounded-xl border border-white/10 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setBiometricMode('face');
                    setSelectedCustomer(null);
                    setPendingNfcCustomer(null);
                    setVerificationPhase('idle');
                    triggerHapticTap();
                  }}
                  className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    biometricMode === 'face'
                      ? 'bg-cyan-500 text-neutral-950 font-black'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  <ScanFace className="w-3.5 h-3.5" />
                  <span>FacePay</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBiometricMode('nfc');
                    setSelectedCustomer(null);
                    setPendingCheckoutPayer(null);
                    setVerificationPhase('idle');
                    triggerHapticTap();
                  }}
                  className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    biometricMode === 'nfc'
                      ? 'bg-violet-500 text-white font-black'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>NFCPay</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBiometricMode('palm');
                    setSelectedCustomer(null);
                    setPendingNfcCustomer(null);
                    setVerificationPhase('idle');
                    triggerHapticTap();
                  }}
                  className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    biometricMode === 'palm'
                      ? 'bg-emerald-500 text-neutral-950 font-black'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  <Hand className="w-3.5 h-3.5" />
                  <span>PalmPay</span>
                </button>
              </div>
            </div>

            {biometricMode === 'nfc' ? (
              <div className="relative w-full rounded-3xl overflow-hidden border-4 border-violet-500/45 bg-gradient-to-br from-[#0e1026] via-[#0b132b] to-[#080d1a] p-5 sm:p-6 shadow-2xl shadow-violet-950/50 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="px-3 py-1 rounded-xl bg-violet-500/20 text-violet-300 text-[10px] font-mono font-bold border border-violet-400/30 flex items-center gap-1.5">
                    <Radio className={`w-3.5 h-3.5 ${isNfcReading ? 'animate-ping' : ''}`} />
                    <span>NFCPay Terminal • Gusa Simu / Kadi + PIN</span>
                  </span>
                  <span className="text-[11px] font-mono font-bold text-cyan-300">
                    Bili: TZS {activeBillTotal.toLocaleString()}
                  </span>
                </div>

                {/* NFC Medium Pills */}
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'phone_nfc', label: 'Simu (NFC)' },
                    { id: 'nfc_card', label: 'Kadi ya NFC' },
                    { id: 'qr_wallet', label: 'QR / Wallet ID' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setNfcMedium(m.id as any)}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-bold cursor-pointer transition-all ${
                        nfcMedium === m.id
                          ? 'bg-violet-500/25 border-violet-400 text-white'
                          : 'bg-white/5 border-white/10 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {/* Contactless Tap Hero */}
                <div className="p-5 rounded-2xl bg-black/45 border border-violet-400/25 flex flex-col items-center text-center space-y-3">
                  <div className={`w-16 h-16 rounded-2xl flex items-center justify-center border ${
                    isNfcReading
                      ? 'bg-violet-500 text-white border-violet-300 animate-pulse shadow-[0_0_30px_rgba(139,92,246,0.55)]'
                      : 'bg-violet-500/15 text-violet-300 border-violet-400/30'
                  }`}>
                    <Radio className="w-8 h-8" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-white">
                      {isNfcReading
                        ? 'Inasubiri Mteja Agusishe Kifaa Chake...'
                        : 'Mteja Agusishe Simu, Kadi au Onyesha Wallet ID'}
                    </h4>
                    <p className="text-[11px] text-neutral-400 mt-0.5 max-w-sm">
                      Baada ya kugusa au kuingiza ID ya mteja, skrini ya kuweka PIN ya mteja itafunguka kuthibitisha malipo.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={handleStartPosWebNfcScan}
                      className="px-4 py-2.5 rounded-xl bg-violet-500 hover:bg-violet-400 text-white font-black text-xs uppercase tracking-wider flex items-center gap-2 cursor-pointer transition-all"
                    >
                      <Radio className="w-4 h-4" />
                      <span>{isNfcReading ? 'Inasikiliza NFC...' : 'Washa Kisoma NFC'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsQrScannerOpen(true)}
                      className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-black text-xs uppercase tracking-wider flex items-center gap-2 cursor-pointer transition-all"
                    >
                      <QrCode className="w-4 h-4" />
                      <span>Skani QR ya Mteja</span>
                    </button>
                  </div>
                </div>

                {/* Wallet ID / Phone / QR Input Lookup */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleLookupNfcCustomer(nfcCustomerInput, true);
                  }}
                  className="space-y-2"
                >
                  <label className="text-[11px] font-bold text-neutral-300 block">
                    Au Ingiza / Skani Wallet ID, Namba ya Simu, au NFC Tag ya Mteja:
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={nfcCustomerInput}
                      onChange={(e) => setNfcCustomerInput(e.target.value)}
                      placeholder="Mfano: PP1234567 au 0754..."
                      className="flex-1 min-w-0 bg-black/60 border border-white/15 px-3.5 py-2.5 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-violet-400"
                    />
                    <button
                      type="button"
                      onClick={() => setIsQrScannerOpen(true)}
                      className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-cyan-300 font-black text-xs flex items-center gap-1 cursor-pointer shrink-0"
                      title="Skani QR Pass ya Mteja kwa Kamera"
                    >
                      <QrCode className="w-4 h-4" />
                    </button>
                    <button
                      type="submit"
                      disabled={isLookingUpNfc}
                      className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {isLookingUpNfc ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      <span>Omba PIN</span>
                    </button>
                  </div>
                </form>

                {/* Matched NFC Customer Preview */}
                {pendingNfcCustomer && (
                  <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-400/40 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-black text-white truncate">{pendingNfcCustomer.name}</p>
                      <p className="text-[10px] font-mono text-emerald-300">
                        {pendingNfcCustomer.walletId} &bull; {pendingNfcCustomer.maskedPhone}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={activeBillTotal < 500}
                      onClick={() => {
                        setCustomerPinInput('');
                        setShowPinModal(true);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-emerald-500 text-neutral-950 font-black text-[11px] cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      Weka PIN ya Mteja
                    </button>
                  </div>
                )}

                {verificationPhase === 'success' && (
                  <div className="p-4 rounded-2xl bg-emerald-500/20 border border-emerald-400 text-center">
                    <p className="text-sm font-black text-emerald-300">✓ MALIPO YA NFCPAY YAMEKAMILIKA!</p>
                  </div>
                )}
              </div>
            ) : (
            <div className={`relative w-full aspect-video sm:aspect-[4/3] rounded-3xl overflow-hidden border-4 bg-black flex items-center justify-center transition-all duration-300 ${
              effectiveScreenLight
                ? 'border-white shadow-[0_0_55px_rgba(255,255,255,0.75)] ring-4 ring-white/60'
                : biometricMode === 'palm'
                ? 'border-emerald-500/45 shadow-2xl shadow-emerald-950/50'
                : 'border-cyan-500/40 shadow-2xl shadow-cyan-950/60'
            }`}>
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-200 ${
                  cameraFacing === 'user' ? 'scale-x-[-1]' : ''
                } ${isCameraOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
              />

              {/* Face Mesh or Palm HandLandmarker Biometric Canvas */}
              {biometricMode === 'palm' ? (
                <BiometricPalmCanvas
                  videoRef={videoRef}
                  isVideoActive={isCameraOpen}
                  onPalmTracked={setLivePalmTrack}
                  mirrored={cameraFacing === 'user'}
                  phase={
                    verificationPhase === 'unregistered'
                      ? 'unregistered'
                      : verificationPhase === 'success'
                      ? 'success'
                      : verificationPhase === 'verifying'
                      ? 'verifying'
                      : 'align_center'
                  }
                  isUnregistered={Boolean(selectedCustomer && !selectedCustomer.hasPalmEnrolled) || verificationPhase === 'unregistered'}
                  hudMode={hudMode}
                  palmConfidence={selectedCustomer?.hasPalmEnrolled ? (selectedCustomer.matchConfidence ?? livePalmTrack.confidence) : livePalmTrack.confidence}
                  lightingQuality={livePalmTrack.brightness}
                  distanceCm={livePalmTrack.distanceCm}
                />
              ) : (
                <BiometricFaceCanvas
                  videoRef={videoRef}
                  isVideoActive={isCameraOpen}
                  onFaceTracked={setLiveTrack}
                  mirrored={cameraFacing === 'user'}
                  phase={
                    verificationPhase === 'unregistered'
                      ? 'unregistered'
                      : verificationPhase === 'success'
                      ? 'success'
                      : verificationPhase === 'verifying'
                      ? 'verifying'
                      : 'align_center'
                  }
                  isUnregistered={Boolean(selectedCustomer && !selectedCustomer.isRegistered) || verificationPhase === 'unregistered'}
                  hudMode={hudMode}
                  faceConfidence={selectedCustomer?.isRegistered ? (selectedCustomer.matchConfidence ?? liveTrack.confidence) : liveTrack.confidence}
                  lightingQuality={liveTrack.brightness}
                  distanceCm={liveTrack.distanceCm}
                  headYaw={liveTrack.headYaw}
                />
              )}

              {/* Standby Overlay when Camera is Closed */}
              {!isCameraOpen && verificationPhase !== 'unregistered' && verificationPhase !== 'success' && (
                <div className="absolute inset-0 z-30 bg-[#060b16]/95 backdrop-blur-md flex flex-col items-center justify-center p-5 text-center space-y-3">
                  <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 flex items-center justify-center shadow-[0_0_25px_rgba(6,182,212,0.2)]">
                    <Camera className="w-7 h-7 sm:w-8 sm:h-8" />
                  </div>
                  <div className="space-y-1 max-w-xs">
                    <h4 className="text-sm sm:text-base font-black text-white">
                      Kamera Imezimwa (Standby)
                    </h4>
                    <p className="text-[11px] text-neutral-400 leading-relaxed">
                      {cameraError
                        ? cameraError
                        : `Bofya kitufe hapa chini kufungua kamera kwa ${biometricMode === 'palm' ? 'PalmPay' : 'FacePay'}. Baada ya kuskani itajifunga kiotomatiki.`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={isVerifying}
                      onClick={() => {
                        setVerificationPhase('idle');
                        startCamera();
                      }}
                      className="px-5 py-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center gap-2 cursor-pointer active:scale-95 transition-all disabled:opacity-50"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Washa Kamera Kuskani</span>
                    </button>
                    <button
                      type="button"
                      onClick={toggleCameraFacing}
                      className="px-3.5 py-3 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-cyan-300 font-bold text-xs flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                      title="Badili Kamera ya Mbele/Nyuma"
                    >
                      <SwitchCamera className="w-4 h-4" />
                      <span>{cameraFacing === 'user' ? 'Mbele' : 'Nyuma'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Top Corner AI Tag + Manual Camera Toggle (Only when camera is open) */}
              {isCameraOpen && (
                <>
                  <div className="absolute top-3 left-3 z-20 flex items-center gap-1.5 max-w-[60%]">
                    <span className="px-2.5 py-1 rounded-xl bg-black/80 backdrop-blur-md text-[10px] font-mono text-cyan-300 border border-cyan-500/30 flex items-center gap-1.5 truncate tabular-nums">
                      <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="truncate">
                        {biometricMode === 'palm'
                          ? livePalmTrack.detected
                            ? `${livePalmTrack.qualityHint} · ${Math.round(livePalmTrack.confidence)}%`
                            : 'PalmPay Scanner · Weka Kiganja + PIN'
                          : liveTrack.detected
                          ? `${liveTrack.qualityHint} · ${Math.round(liveTrack.sharpness)}%`
                          : 'FacePay Scanner · Tazama Kamera + PIN'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={toggleCameraFacing}
                      className="px-2 py-1 rounded-xl bg-black/80 hover:bg-black/95 border border-white/15 text-cyan-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                      title="Geuza Kamera (Mbele / Nyuma)"
                    >
                      <SwitchCamera className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{cameraFacing === 'user' ? 'Mbele' : 'Nyuma'}</span>
                    </button>
                    {cameraFacing === 'user' ? (
                      <button
                        type="button"
                        onClick={() => setScreenLightOn((prev) => !prev)}
                        className={`px-2 py-1 rounded-xl border text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0 transition-colors ${
                          effectiveScreenLight
                            ? 'bg-amber-300 text-neutral-950 border-amber-200'
                            : 'bg-black/80 hover:bg-black/95 border-white/15 text-amber-300'
                        }`}
                        title="Washa/Zima Mwanga wa Skrini (Usiku)"
                      >
                        <Sun className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      torchSupported && (
                        <button
                          type="button"
                          onClick={toggleTorch}
                          className={`px-2 py-1 rounded-xl border text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0 ${
                            torchEnabled
                              ? 'bg-amber-400 text-neutral-950 border-amber-300'
                              : 'bg-black/80 hover:bg-black/95 border-white/15 text-amber-300'
                          }`}
                          title="Washa/Zima Tochi ya Kamera"
                        >
                          <Flashlight className="w-3.5 h-3.5" />
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      onClick={() => stopCamera()}
                      className="px-2 py-1 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                      <span className="hidden sm:inline">Funga</span>
                    </button>
                  </div>

                  {/* HUD Mode Switcher */}
                  <div className="hidden sm:flex absolute top-3 right-3 z-20 items-center gap-1 bg-black/80 backdrop-blur-md p-1 rounded-xl border border-white/10 text-[10px]">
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
                </>
              )}

              {/* Unregistered Alert Overlay */}
              {verificationPhase === 'unregistered' && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="absolute inset-0 z-30 bg-amber-950/92 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center"
                >
                  <div className="w-16 h-16 rounded-full bg-amber-500 text-neutral-950 flex items-center justify-center mb-3 shadow-[0_0_35px_#f59e0b] animate-bounce">
                    <UserX className="w-8 h-8 stroke-[2.5]" />
                  </div>
                  <span className="px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-mono font-black border border-amber-500/40 uppercase mb-1">
                    {biometricMode === 'palm' ? 'Kiganja Hakijasajiliwa Kwenye PapoPay' : 'Uso Haujasajiliwa Kwenye PapoPay'}
                  </span>
                  <h3 className="text-xl font-black text-white">
                    MTEJA HAJAJISAJILI!
                  </h3>
                  <p className="text-amber-200 text-xs font-medium mt-1 max-w-xs">
                    {biometricMode === 'palm'
                      ? 'Mteja anaweza kusajili kiganja chake kwa sekunde 20 ili kulipa kwa PalmPay popote.'
                      : 'Mteja anaweza kujisajili kwa sekunde 30 tu ili kuanza kulipa kwa FacePay popote.'}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => (biometricMode === 'palm' ? setIsPalmEnrollOpen(true) : setIsEnrollOpen(true))}
                      className="px-5 py-3 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center gap-2 active:scale-95 transition-all cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>
                        {biometricMode === 'palm'
                          ? 'Sajili Mteja Mpya Hapa (PalmPay)'
                          : 'Sajili Mteja Mpya Hapa (FacePay)'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setVerificationPhase('idle');
                        startCamera();
                      }}
                      className="px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Skani Tena</span>
                    </button>
                  </div>
                </motion.div>
              )}

              {/* Success Flash Overlay */}
              {verificationPhase === 'success' && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="absolute inset-0 z-30 bg-emerald-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center"
                >
                  <div className="w-16 h-16 rounded-full bg-emerald-500 text-white flex items-center justify-center mb-2 shadow-[0_0_35px_#10b981] animate-bounce">
                    <CheckCircle2 className="w-9 h-9" />
                  </div>
                  <h3 className="text-xl font-black text-white">
                    BILI IMELIPWA KIKAMILIFU!
                  </h3>
                  <p className="text-emerald-300 text-xs font-bold mt-1">
                    {selectedCustomer?.name || 'Mteja'} &bull; TZS {activeBillTotal.toLocaleString()}
                  </p>
                </motion.div>
              )}

              {/* Randomized Active Liveness Challenge Banner (Only while camera is active) */}
              {isCameraOpen && requireSmileOrBlink && verificationPhase === 'idle' && (
                <div className={`absolute bottom-16 inset-x-3 z-20 px-3 py-2 rounded-2xl backdrop-blur-md border flex items-center justify-between gap-2 text-xs ${
                  activeChallenge.completed
                    ? 'bg-emerald-950/90 border-emerald-400/60 text-emerald-200'
                    : 'bg-amber-950/90 border-amber-400/60 text-amber-100'
                }`}>
                  <div className="flex items-center gap-2 min-w-0">
                    {activeChallenge.completed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0 animate-pulse" />
                    )}
                    <div className="min-w-0">
                      <p className="font-black text-[11px] truncate">
                        {activeChallenge.completed
                          ? '✓ Uhai Umethibitishwa! Bofya Lipa Bili sasa'
                          : `Zoezi la Uhai: ${activeChallenge.promptSw}`}
                      </p>
                      <p className="text-[10px] opacity-80 truncate">{activeChallenge.subHintSw}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="px-2 py-0.5 rounded-lg bg-black/50 font-mono text-[10px] font-bold">
                      {activeChallenge.progress}/{activeChallenge.targetCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveChallenge(createRandomLivenessChallenge(biometricMode === 'palm' ? 'palm' : 'face'))}
                      className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                      title="Badilisha zoezi"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}

              {/* Bottom Customer Info inside Camera Viewport */}
              {selectedCustomer ? (
                <div className="absolute bottom-3 inset-x-3 z-20 bg-black/85 backdrop-blur-md p-2.5 rounded-2xl border border-cyan-500/30 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    {selectedCustomer.avatar ? (
                      <img
                        src={selectedCustomer.avatar}
                        alt="Avatar"
                        className="w-9 h-9 rounded-full object-cover border border-cyan-400"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-cyan-500/20 border border-cyan-400 flex items-center justify-center text-xs font-black text-cyan-300">
                        {selectedCustomer.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <p className="text-xs font-black text-white leading-tight">
                        {selectedCustomer.name}
                      </p>
                      <p className="text-[10px] text-neutral-400 font-mono">
                        {selectedCustomer.phone}
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-cyan-300 bg-cyan-500/15 px-2 py-0.5 rounded-lg">
                    Live Camera + PIN
                  </span>
                </div>
              ) : isCameraOpen ? (
                <div className="absolute bottom-3 inset-x-3 z-20 bg-black/80 backdrop-blur-md p-2.5 rounded-2xl border border-cyan-500/20 flex items-center justify-between text-xs text-cyan-200">
                  <span>
                    {biometricMode === 'palm'
                      ? 'Kamera ipo hewani — Weka kiganja kisha itajifunga'
                      : 'Kamera ipo hewani — Tazama lenzi kisha itajifunga'}
                  </span>
                  <span className="font-mono text-[10px] text-emerald-400">1:N Ready</span>
                </div>
              ) : null}
            </div>
            )}

            {/* Registered Customers Quick Reference (Strict Live Scan Required — No Demo Click Bypass) */}
            <div className="w-full bg-[#0a1120] p-3.5 rounded-2xl border border-white/10 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-neutral-400">
                  Wateja Waliosajiliwa (Kamera Halisi + PIN Inahitajika):
                </span>
                <div className="flex items-center gap-1 bg-black/50 p-1 rounded-xl border border-white/10 text-[10px]">
                  <button
                    type="button"
                    onClick={() => setMerchantQueueScope('mine')}
                    className={`px-2 py-1 rounded-lg font-bold cursor-pointer ${
                      merchantQueueScope === 'mine' ? 'bg-emerald-500 text-neutral-950' : 'text-neutral-400'
                    }`}
                  >
                    Wangu ({myRegisteredCustomers.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setMerchantQueueScope('all')}
                    className={`px-2 py-1 rounded-lg font-bold cursor-pointer ${
                      merchantQueueScope === 'all' ? 'bg-purple-500 text-white' : 'text-neutral-400'
                    }`}
                  >
                    Wote ({customers.length})
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {queueCustomers.slice(0, 8).map((c) => (
                  <div
                    key={c.id}
                    className={`p-2 rounded-xl border text-left flex items-center gap-2 ${
                      c.biometricBlocked
                        ? 'bg-rose-500/10 border-rose-500/40 text-rose-300 opacity-75'
                        : selectedCustomer?.id === c.id
                        ? 'bg-cyan-500/20 border-cyan-400 text-white'
                        : 'bg-white/5 border-white/5 text-neutral-400'
                    }`}
                  >
                    {c.avatar ? (
                      <img src={c.avatar} alt={c.name} className="w-8 h-8 rounded-full object-cover shrink-0" />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-[10px] font-black shrink-0">
                        {c.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="overflow-hidden">
                      <p className="text-[11px] font-bold truncate">{c.name.split(' ')[0]}</p>
                      <p className="text-[9px] font-mono opacity-80">
                        {c.biometricBlocked ? '🚫 IMEBLOKWA' : c.hasPalmEnrolled ? '✓ Face/Palm' : '✓ Face ID'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* RIGHT: POS BILLING & CATALOG (6 COLS) */}
          <div className="lg:col-span-6 flex flex-col space-y-4">
            {/* Editable Server Catalog + Stock Items */}
            <div className="bg-[#0a1120] p-4 sm:p-5 rounded-3xl border border-cyan-500/30 space-y-3 shadow-xl">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-neutral-300">
                  Katalogi ya Duka &amp; Stoo ({filteredCatalog.length} Bidhaa):
                </span>
                <button
                  type="button"
                  onClick={loadMerchantServerState}
                  className="text-[11px] text-cyan-400 font-mono flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${isLoadingCatalog ? 'animate-spin' : ''}`} />
                  <span>Sasisha Stoo</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                {filteredCatalog.map(item => (
                  <div
                    key={item.id}
                    className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 transition-all ${
                      item.stock <= 0
                        ? 'bg-rose-500/5 border-rose-500/20 opacity-60'
                        : 'bg-white/5 hover:bg-white/10 border-white/10'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={item.stock <= 0}
                      onClick={() => handleAddToCart(item)}
                      className="flex-1 text-left flex items-center gap-2 min-w-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <span className="text-xl shrink-0">{item.icon}</span>
                      <div className="overflow-hidden">
                        <p className="text-xs font-bold text-white truncate">{item.name}</p>
                        <div className="flex items-center gap-2 text-[10px] font-mono">
                          <span className="text-cyan-300 font-bold">TZS {item.price.toLocaleString()}</span>
                          <span className={item.stock <= 5 ? 'text-amber-400 font-bold' : 'text-emerald-400'}>
                            Stoo: {item.stock}
                          </span>
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingProduct(item)}
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-cyan-500/20 text-neutral-400 hover:text-cyan-300 cursor-pointer"
                        title="Hariri bei/stoo"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCatalogProduct(item.id, item.name)}
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-neutral-400 hover:text-rose-400 cursor-pointer"
                        title="Futa bidhaa"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Add or Edit Product Form */}
              <form onSubmit={handleSaveCatalogProduct} className="pt-2 border-t border-white/10 flex flex-wrap gap-2">
                <input
                  type="text"
                  placeholder={editingProduct ? 'Hariri jina...' : 'Jina la Bidhaa Mpya...'}
                  value={editingProduct ? editingProduct.name : newProductName}
                  onChange={(e) =>
                    editingProduct
                      ? setEditingProduct({ ...editingProduct, name: e.target.value })
                      : setNewProductName(e.target.value)
                  }
                  className="flex-1 min-w-[140px] bg-black/50 border border-white/10 px-3 py-2 rounded-xl text-xs text-white"
                />
                <input
                  type="number"
                  placeholder="Bei (TZS)"
                  value={editingProduct ? String(editingProduct.price) : newProductPrice}
                  onChange={(e) =>
                    editingProduct
                      ? setEditingProduct({ ...editingProduct, price: Number(e.target.value || 0) })
                      : setNewProductPrice(e.target.value)
                  }
                  className="w-24 bg-black/50 border border-white/10 px-2.5 py-2 rounded-xl text-xs font-mono text-cyan-300"
                />
                <input
                  type="number"
                  placeholder="Stoo"
                  value={editingProduct ? String(editingProduct.stock) : newProductStock}
                  onChange={(e) =>
                    editingProduct
                      ? setEditingProduct({ ...editingProduct, stock: Math.max(0, Number(e.target.value || 0)) })
                      : setNewProductStock(e.target.value)
                  }
                  className="w-16 bg-black/50 border border-white/10 px-2 py-2 rounded-xl text-xs font-mono text-emerald-300"
                />
                <button
                  type="submit"
                  disabled={isSavingProduct}
                  className="px-3 py-2 bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-bold text-xs rounded-xl flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{editingProduct ? 'Hifadhi' : 'Ongeza'}</span>
                </button>
                {editingProduct && (
                  <button
                    type="button"
                    onClick={() => setEditingProduct(null)}
                    className="px-2.5 py-2 bg-white/10 hover:bg-white/20 text-white text-xs rounded-xl cursor-pointer"
                  >
                    Ghairi
                  </button>
                )}
              </form>
            </div>

            {/* Active Bill / Custom Amount Card */}
            <div className="bg-[#0a1120] p-4 sm:p-5 rounded-3xl border border-white/10 space-y-3 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-cyan-400" />
                  <span className="text-xs font-bold text-white">Kiasi cha Malipo Kaunta</span>
                </div>
                <div className="flex items-center gap-1 bg-black/50 p-1 rounded-xl border border-white/10 text-[10px]">
                  <button
                    type="button"
                    onClick={() => setBillingMode('custom')}
                    className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                      billingMode === 'custom' ? 'bg-cyan-500 text-neutral-950' : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Weka Kiasi Moja kwa Moja
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingMode('catalog')}
                    className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                      billingMode === 'catalog' ? 'bg-cyan-500 text-neutral-950' : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Katalogi ({cartItems.length})
                  </button>
                </div>
              </div>

              {billingMode === 'custom' ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={500}
                      value={customAmountInput}
                      onChange={(e) => setCustomAmountInput(e.target.value)}
                      placeholder="Ingiza kiasi (mf. 15000)"
                      className="bg-black/60 border border-cyan-500/40 px-3.5 py-2.5 rounded-2xl text-base font-mono font-black text-cyan-300 focus:outline-none focus:border-cyan-400"
                    />
                    <input
                      type="text"
                      value={customChargeNote}
                      onChange={(e) => setCustomChargeNote(e.target.value)}
                      placeholder="Maelezo (hiari, mf. Chakula / Bidhaa)"
                      className="bg-black/50 border border-white/10 px-3.5 py-2.5 rounded-2xl text-xs text-white focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[2000, 5000, 10000, 20000, 50000].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setCustomAmountInput(String(preset))}
                        className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-cyan-500/20 border border-white/10 text-[11px] font-mono font-bold text-neutral-200 cursor-pointer"
                      >
                        {preset.toLocaleString()}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-end">
                    {cartItems.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearCart}
                        className="text-[10px] text-rose-400 hover:text-rose-300 font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Safisha Bili</span>
                      </button>
                    )}
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                    {cartItems.length === 0 ? (
                      <div className="py-5 text-center text-xs text-neutral-500 italic">
                        Bili haina vitu. Chagua bidhaa kutoka katalogi hapo juu au tumia &ldquo;Weka Kiasi Moja kwa Moja&rdquo;.
                      </div>
                    ) : (
                      cartItems.map(item => (
                        <div key={item.id} className="p-2.5 rounded-2xl bg-black/40 border border-white/5 flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <span className="text-base">{item.icon}</span>
                            <span className="font-bold text-white truncate max-w-[140px] sm:max-w-[180px]">{item.name}</span>
                          </div>
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-cyan-300 font-bold">TZS {(item.price * item.qty).toLocaleString()}</span>
                            <div className="flex items-center gap-1 bg-white/10 rounded-lg p-0.5">
                              <button type="button" onClick={() => handleUpdateQty(item.id, -1)} className="w-5 h-5 flex items-center justify-center hover:bg-white/20 rounded font-bold">-</button>
                              <span className="px-1 text-[11px] font-mono">{item.qty}</span>
                              <button type="button" onClick={() => handleUpdateQty(item.id, 1)} className="w-5 h-5 flex items-center justify-center hover:bg-white/20 rounded font-bold">+</button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {/* Grand Total */}
              <div className="p-4 rounded-2xl bg-black/60 border border-cyan-500/30 flex items-center justify-between">
                <div>
                  <span className="text-xs uppercase font-bold text-neutral-400 block">Jumla ya Kulipwa</span>
                  <span className="text-[10px] text-emerald-400 font-mono">
                    {biometricMode === 'nfc'
                      ? 'NFCPay (Simu / Kadi) + PIN ya Mteja'
                      : biometricMode === 'palm'
                      ? 'PalmPay (Kiganja) + PIN ya Mteja'
                      : 'FacePay (Uso) + PIN ya Mteja'}
                  </span>
                </div>
                <span className="text-2xl font-black font-mono text-cyan-300">
                  TZS {activeBillTotal.toLocaleString()}
                </span>
              </div>

              {merchantTerminalBlocked && (
                <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Kituo chako kimesimamishwa na Admin. Malipo ya POS yamezuiwa kwa muda.</span>
                </div>
              )}

              {/* Checkout Action Button + Liveness Gate */}
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={isVerifying || isLookingUpNfc || activeBillTotal < 500 || merchantTerminalBlocked}
                  onClick={handleExecuteFaceCheckout}
                  className={`flex-1 min-h-[46px] py-4 rounded-2xl font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-98 transition-all disabled:opacity-50 cursor-pointer ${
                    biometricMode === 'nfc'
                      ? 'bg-gradient-to-r from-violet-500 via-indigo-600 to-blue-600 hover:from-violet-400 hover:to-blue-500 text-white shadow-violet-500/30'
                      : biometricMode === 'palm'
                      ? 'bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-neutral-950 shadow-emerald-500/30'
                      : 'bg-gradient-to-r from-cyan-500 via-blue-600 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-neutral-950 shadow-cyan-500/30'
                  }`}
                >
                  {isVerifying || isLookingUpNfc ? (
                    <RefreshCw className="w-5 h-5 animate-spin" />
                  ) : biometricMode === 'nfc' ? (
                    <Radio className="w-5 h-5" />
                  ) : biometricMode === 'palm' ? (
                    <Hand className="w-5 h-5" />
                  ) : (
                    <ScanFace className="w-5 h-5" />
                  )}
                  <span>
                    {isVerifying
                      ? biometricMode === 'palm'
                        ? 'Inasoma Kiganja...'
                        : 'Inasoma Uso...'
                      : biometricMode === 'nfc'
                      ? pendingNfcCustomer
                        ? `Omba PIN (${pendingNfcCustomer.name.split(' ')[0]}) • TZS ${activeBillTotal.toLocaleString()}`
                        : `Pokea NFCPay TZS ${activeBillTotal.toLocaleString()}`
                      : biometricMode === 'palm'
                      ? `Skani PalmPay & Lipa TZS ${activeBillTotal.toLocaleString()}`
                      : `Skani FacePay & Lipa TZS ${activeBillTotal.toLocaleString()}`}
                  </span>
                </button>

                {biometricMode !== 'nfc' && (
                  <button
                    type="button"
                    onClick={() => setRequireSmileOrBlink(!requireSmileOrBlink)}
                    className={`min-h-[46px] px-3.5 py-2 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 ${
                      requireSmileOrBlink
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                        : 'bg-white/5 border-white/10 text-neutral-400 hover:text-white'
                    }`}
                    title="Zuia picha/video feki kwa uthibitisho wa uhai"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Liveness: {requireSmileOrBlink ? 'ON' : 'OFF'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* CUSTOMER PIN CONFIRMATION MODAL FOR MERCHANT POS CHECKOUT (FacePay / NFCPay / PalmPay) */}
      <AnimatePresence>
        {showPinModal && (pendingCheckoutPayer || pendingNfcCustomer) && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
            <motion.form
              onSubmit={handleConfirmPinCheckout}
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-[#0b1222] border border-cyan-500/40 rounded-3xl max-w-sm w-full p-6 text-white space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Lock className="w-5 h-5 text-cyan-400" />
                  <h3 className="text-base font-black">Weka PIN ya Mteja</h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowPinModal(false);
                    setPendingCheckoutPayer(null);
                    setPendingNfcCustomer(null);
                    setCustomerPinInput('');
                  }}
                  className="text-neutral-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-3.5 rounded-2xl bg-black/50 border border-white/10 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-white truncate">
                    {pendingNfcCustomer ? pendingNfcCustomer.name : pendingCheckoutPayer?.name}
                  </p>
                  <span className="px-2 py-0.5 rounded-md bg-cyan-500/20 text-cyan-300 text-[10px] font-mono font-bold shrink-0">
                    {pendingNfcCustomer ? 'NFCPay' : biometricMode === 'palm' ? 'PalmPay' : 'FacePay'}
                  </span>
                </div>
                <p className="text-[11px] font-mono text-neutral-400">
                  {pendingNfcCustomer
                    ? `${pendingNfcCustomer.walletId} • ${pendingNfcCustomer.maskedPhone}`
                    : pendingCheckoutPayer?.phone}
                </p>
                <div className="pt-2 mt-2 border-t border-white/10 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-neutral-400">Jumla ya Bili (Mteja):</span>
                    <span className="text-lg font-black font-mono text-cyan-300">
                      TZS {activeBillTotal.toLocaleString()}
                    </span>
                  </div>
                  {merchantFeeRate > 0 && (() => {
                    const estFee = Math.round((activeBillTotal * merchantFeeRate) / 100);
                    const estNet = Math.max(0, activeBillTotal - estFee);
                    return (
                      <>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-neutral-400">Ada ya POS ({merchantFeeRate}%):</span>
                          <span className="font-mono font-bold text-amber-300">-TZS {estFee.toLocaleString()}</span>
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-neutral-400">Utakachopokea Duka:</span>
                          <span className="font-mono font-bold text-emerald-300">TZS {estNet.toLocaleString()}</span>
                        </div>
                      </>
                    );
                  })()}
                </div>
                {!pendingNfcCustomer && typeof pendingCheckoutPayer?.remainingDailyLimit === 'number' && (
                  <div className="pt-1 flex items-center justify-between text-[11px]">
                    <span className="text-neutral-400">Kikomo cha siku kilichobaki:</span>
                    <span
                      className={`font-mono font-bold ${
                        activeBillTotal > pendingCheckoutPayer.remainingDailyLimit
                          ? 'text-rose-400'
                          : 'text-emerald-300'
                      }`}
                    >
                      TZS {pendingCheckoutPayer.remainingDailyLimit.toLocaleString()}
                    </span>
                  </div>
                )}
              </div>

              {!pendingNfcCustomer &&
                typeof pendingCheckoutPayer?.remainingDailyLimit === 'number' &&
                activeBillTotal > pendingCheckoutPayer.remainingDailyLimit && (
                  <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/40 text-[11px] text-rose-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                    <span>
                      Bili hii inazidi kikomo cha siku kilichobaki (TZS {pendingCheckoutPayer.remainingDailyLimit.toLocaleString()}).
                    </span>
                  </div>
                )}

              {activeBillTotal >= 100000 && (
                <div className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/40 text-[11px] text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <span>
                    Malipo makubwa: Hakikisha jina la duka na kiasi <strong>TZS {activeBillTotal.toLocaleString()}</strong> viko sahihi kabla ya kuweka PIN.
                  </span>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-neutral-300 block">
                  Mteja aweke PIN yake ya PapoPay (tarakimu 4–6)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  autoFocus
                  value={customerPinInput}
                  onChange={(e) => setCustomerPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="w-full px-4 py-3.5 rounded-2xl bg-black/70 border border-cyan-500/40 text-center text-2xl font-mono tracking-[0.5em] text-white focus:outline-none focus:border-cyan-400"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmittingPinTx || customerPinInput.length < 4}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-neutral-950 font-black text-xs uppercase tracking-wider disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
              >
                {isSubmittingPinTx ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{isSubmittingPinTx ? 'Inathibitisha Malipo...' : 'Thibitisha & Lipa Sasa'}</span>
              </button>
            </motion.form>
          </div>
        )}
      </AnimatePresence>

      {/* REAL SERVER SETTLEMENT MODAL */}
      <AnimatePresence>
        {isSettlementModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <motion.form
              onSubmit={handleSubmitMerchantSettlement}
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-[#0b1222] border border-cyan-500/40 rounded-3xl max-w-md w-full p-6 text-white space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-black">Toa Mauzo kwenda Benki / M-Pesa</h3>
                <button type="button" onClick={() => setIsSettlementModalOpen(false)} className="text-neutral-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 rounded-2xl bg-black/50 border border-white/5 space-y-1">
                <span className="text-[10px] uppercase font-bold text-neutral-400">Salio Linaloweza Kutolewa (Seva)</span>
                <div className="text-2xl font-black font-mono text-cyan-300">
                  TZS {merchantUnsettledBalance.toLocaleString()}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSettlementMethod('mpesa')}
                  className={`py-2.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    settlementMethod === 'mpesa'
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                      : 'bg-white/5 border-white/10 text-neutral-400'
                  }`}
                >
                  📱 M-Pesa / Simu
                </button>
                <button
                  type="button"
                  onClick={() => setSettlementMethod('bank')}
                  className={`py-2.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    settlementMethod === 'bank'
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                      : 'bg-white/5 border-white/10 text-neutral-400'
                  }`}
                >
                  🏦 Akaunti ya Benki
                </button>
              </div>

              <div className="space-y-2.5">
                <input
                  type="text"
                  placeholder={settlementMethod === 'bank' ? 'Namba ya Akaunti ya Benki (CRDB/NMB)' : 'Namba ya Simu (mf. 0754...)'}
                  value={settlementAccountInput}
                  onChange={(e) => setSettlementAccountInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/60 border border-white/15 text-xs text-white"
                />
                <input
                  type="number"
                  placeholder="Kiasi cha Kuhamisha (TZS)"
                  value={settlementAmountInput}
                  onChange={(e) => setSettlementAmountInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/60 border border-white/15 text-sm font-mono font-bold text-cyan-300"
                />
              </div>

              {settlementHistory.length > 0 && (
                <div className="max-h-28 overflow-y-auto space-y-1.5 border-t border-white/10 pt-2">
                  <span className="text-[10px] uppercase font-bold text-neutral-400 block">Maombi ya Hivi Karibuni:</span>
                  {settlementHistory.slice(0, 4).map((s: any) => (
                    <div key={s.id} className="flex items-center justify-between text-[11px] font-mono bg-black/40 px-2.5 py-1.5 rounded-lg">
                      <span className="truncate">{s.methodLabel} • {s.accountNumber}</span>
                      <span className={s.status === 'completed' ? 'text-emerald-400' : s.status === 'rejected' ? 'text-rose-400' : 'text-amber-300'}>
                        TZS {Number(s.amount || 0).toLocaleString()} ({s.status})
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmittingSettlement || merchantUnsettledBalance < 1000}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-neutral-950 font-black text-xs uppercase disabled:opacity-50 cursor-pointer"
              >
                {isSubmittingSettlement ? 'Inatuma Ombi...' : 'Tuma Ombi la Kuhamisha Pesa'}
              </button>
            </motion.form>
          </div>
        )}
      </AnimatePresence>

      {/* DIGITAL RECEIPT MODAL (PRINT + REAL WHATSAPP + VERIFY QR) */}
      <AnimatePresence>
        {lastReceipt && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-[#0b1222] border border-cyan-500/40 rounded-3xl max-w-sm w-full p-5 text-white space-y-4"
            >
              <div className="text-center space-y-1">
                <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 mx-auto flex items-center justify-center">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <h3 className="text-base font-black">
                  Stakabadhi ya Malipo ya PapoPay POS
                </h3>
                <p className="text-[10px] font-mono text-cyan-300">{lastReceipt.txId}</p>
              </div>

              <div className="p-3 rounded-2xl bg-black/60 border border-white/5 text-center">
                <span className="text-[10px] uppercase font-bold text-neutral-400 block">{lastReceipt.storeName}</span>
                <span className="text-2xl font-black font-mono text-cyan-300">
                  TZS {Number(lastReceipt.amount || 0).toLocaleString()}
                </span>
                <p className="text-[10px] text-emerald-400 font-mono mt-0.5 tabular-nums">
                  {lastReceipt.biometricLabel || 'Kamera + PIN'}: {(lastReceipt.faceConfidence ?? 96.5).toFixed(1)}% Match
                </p>
              </div>

              <div className="space-y-1 text-xs font-mono text-neutral-300 border-t border-b border-white/10 py-2.5 max-h-32 overflow-y-auto">
                <div className="flex justify-between">
                  <span className="text-neutral-500">Mteja:</span>
                  <span className="font-bold text-white">{lastReceipt.customerName}</span>
                </div>
                {lastReceipt.items?.map((it: any) => (
                  <div key={it.id} className="flex justify-between text-neutral-400">
                    <span>{it.qty}x {it.name}</span>
                    <span>TZS {(it.price * it.qty).toLocaleString()}</span>
                  </div>
                ))}
              </div>

              <div className="flex flex-col items-center justify-center p-2.5 bg-white rounded-2xl">
                <QRCodeSVG
                  value={`${typeof window !== 'undefined' ? window.location.origin : ''}/verify-receipt/${encodeURIComponent(lastReceipt.txId)}`}
                  size={84}
                />
                <span className="text-[9px] text-neutral-600 font-mono mt-1">Skani QR Kuhakiki Risiti Rasmi</span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={isSendingWaReceipt}
                  onClick={() => handleSendWhatsAppReceipt(lastReceipt)}
                  className="py-2.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 text-xs font-bold border border-emerald-500/30 flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Chapisha</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLastReceipt(null)}
                  className="py-2.5 rounded-xl bg-cyan-500 text-neutral-950 font-black text-xs uppercase cursor-pointer"
                >
                  Funga
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ON-THE-SPOT ENROLLMENT MODAL (FACE ID) */}
      <FaceRegistrationModal
        isOpen={isEnrollOpen}
        onClose={() => setIsEnrollOpen(false)}
        initialName=""
        initialPhone=""
        enrolledByWakalaUid={user?.uid}
        enrolledByWakalaName={merchantProfile.merchantStoreName || merchantProfile.businessName}
        enrolledAtStationId={merchantProfile.posTerminalId}
        setAsCurrentDeviceProfile={false}
        onSuccess={(regData) => {
          const c = regData.customer;
          const newCust: SimulatedCustomer = {
            id: c?.id || `cust_${Date.now()}`,
            uid: c?.uid,
            name: c?.name || regData.name,
            phone: c?.phone || regData.phone,
            normalizedPhone: c?.normalizedPhone || normalizeTzPhone(regData.phone),
            faceEmbeddingId: c?.faceEmbeddingId || regData.embeddingId,
            faceDescriptor: c?.faceDescriptor || regData.faceDescriptor,
            faceTemplates: c?.faceTemplates || regData.faceTemplates,
            hasFaceEnrolled: true,
            hasPalmEnrolled: c?.hasPalmEnrolled,
            palmEmbeddingId: c?.palmEmbeddingId,
            avatar: c?.photoUrl || regData.photoUrl || '',
            isRegistered: true,
            enrolledAt: c?.enrolledAt || new Date().toISOString(),
            enrolledByWakalaUid: c?.enrolledByWakalaUid || user?.uid,
            enrolledByWakalaName: c?.enrolledByWakalaName || merchantProfile.merchantStoreName,
            enrolledAtStationId: c?.enrolledAtStationId || merchantProfile.posTerminalId,
            matchConfidence: 99.6,
            source: 'firestore'
          };
          setCustomers(prev => [newCust, ...prev.filter(x => x.id !== newCust.id)]);
          setSelectedCustomer(newCust);
          setVerificationPhase('idle');
          toast.success(`Uso wa ${newCust.name} umesajiliwa kikamilifu! Sasa anaweza kulipa bili kwa uso.`);
          speak(`Uso wa ${newCust.name.split(' ')[0]} umesajiliwa kikamilifu kwenye kaunta.`);
        }}
      />

      {/* ON-THE-SPOT ENROLLMENT MODAL (PALM PAY) */}
      <PalmRegistrationModal
        isOpen={isPalmEnrollOpen}
        onClose={() => setIsPalmEnrollOpen(false)}
        initialName=""
        initialPhone=""
        enrolledByWakalaUid={user?.uid}
        enrolledByWakalaName={merchantProfile.merchantStoreName || merchantProfile.businessName}
        enrolledAtStationId={merchantProfile.posTerminalId}
        setAsCurrentDeviceProfile={false}
        onSuccess={(regData) => {
          const c = regData.customer;
          const newCust: SimulatedCustomer = {
            id: c?.id || `cust_${Date.now()}`,
            uid: c?.uid,
            name: c?.name || regData.name,
            phone: c?.phone || regData.phone,
            normalizedPhone: c?.normalizedPhone || normalizeTzPhone(regData.phone),
            faceEmbeddingId: c?.faceEmbeddingId || regData.palmEmbeddingId,
            hasFaceEnrolled: c?.hasFaceEnrolled,
            hasPalmEnrolled: true,
            palmEmbeddingId: c?.palmEmbeddingId || regData.palmEmbeddingId,
            palmDescriptor: c?.palmDescriptor || regData.palmDescriptor,
            palmTemplates: c?.palmTemplates || regData.palmTemplates,
            palmPhotoUrl: c?.palmPhotoUrl || regData.palmPhotoUrl,
            palmHandedness: c?.palmHandedness || regData.palmHandedness,
            biometricProfile: c?.biometricProfile,
            avatar: c?.palmPhotoUrl || c?.photoUrl || regData.palmPhotoUrl || '',
            isRegistered: true,
            enrolledAt: c?.enrolledAt || new Date().toISOString(),
            enrolledByWakalaUid: c?.enrolledByWakalaUid || user?.uid,
            enrolledByWakalaName: c?.enrolledByWakalaName || merchantProfile.merchantStoreName,
            enrolledAtStationId: c?.enrolledAtStationId || merchantProfile.posTerminalId,
            matchConfidence: 99.4,
            source: 'firestore'
          };
          setCustomers(prev => [newCust, ...prev.filter(x => x.id !== newCust.id)]);
          setSelectedCustomer(newCust);
          setVerificationPhase('idle');
          toast.success(`Kiganja cha ${newCust.name} kimesajiliwa kikamilifu! Sasa anaweza kulipa bili kwa kiganja.`, { icon: '✋' });
          speak(`Kiganja cha ${newCust.name.split(' ')[0]} kimesajiliwa kikamilifu kwenye kaunta.`);
        }}
      />

      <QrCameraScannerModal
        isOpen={isQrScannerOpen}
        onClose={() => setIsQrScannerOpen(false)}
        title="Skani QR Pass ya Mteja"
        subtitle="Elekeza kamera kwenye QR Code ya PapoWallet ya mteja ili kumuomba PIN ya malipo."
        manualPlaceholder="Au ingiza Wallet ID / Simu (mf. PP1234567)"
        onScan={(parsed: ParsedPapoQrData) => {
          const id = parsed.walletId || parsed.phone || parsed.stationCode || parsed.raw;
          if (!id) return;
          setNfcMedium('qr_wallet');
          setNfcCustomerInput(id);
          handleLookupNfcCustomer(id, true);
        }}
      />

      <BiometricTicketCheckInModal
        isOpen={isBioCheckInOpen}
        onClose={() => setIsBioCheckInOpen(false)}
        scope="all"
        title="Hakiki Oda / Tiketi (Bila Simu)"
        subtitle="Skani Uso au Kiganja kuthibitisha malipo ya awali"
        redeemButtonLabel="Thibitisha & Kabidhi Huduma"
        emptyMessage="Mteja huyu hana oda, tiketi wala huduma iliyolipiwa awali."
        vehicleLabel={merchantProfile.merchantStoreName}
        onTicketRedeemed={(info) => {
          toast.success(`${info.title} imethibitishwa kwa ${info.passengerName}!`);
        }}
      />
    </div>
  );
}

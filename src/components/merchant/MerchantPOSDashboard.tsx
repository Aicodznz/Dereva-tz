import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Store, Utensils, Building2, ScanFace, Hand, CheckCircle2, 
  AlertCircle, X, ShieldCheck, RefreshCw, Volume2, 
  VolumeX, Sparkles, UserX, UserPlus, Receipt, Printer, 
  Share2, QrCode, Search, Smartphone, Shield, Check, 
  Clock, Coins, Plus, Trash2, ArrowRight, User, LogOut, 
  CreditCard, MapPin, Tag, ShoppingBag, Sliders, ChevronDown, Users
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../AuthContext';
import { playPaymentChime, triggerHapticTap } from '../../utils/nfcPayment';
import { formatLocationText } from '../../utils/locationFormat';
import { BiometricFaceCanvas, BiometricHudMode, FaceTrackResult } from '../papopay/BiometricFaceCanvas';
import { BiometricPalmCanvas, PalmTrackResult } from '../papopay/BiometricPalmCanvas';
import { FaceRegistrationModal } from '../papopay/FaceRegistrationModal';
import { PalmRegistrationModal } from '../papopay/PalmRegistrationModal';
import { ensureFaceModelsLoaded, FaceTemplateEntry, normalizeTzPhone } from '../../lib/faceBiometrics';
import { ensurePalmModelsLoaded, PalmTemplateEntry } from '../../lib/palmBiometrics';
import {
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

export type MerchantCategory = 'duka' | 'mgahawa' | 'hotel' | 'other';

interface ProductItem {
  id: string;
  name: string;
  price: number;
  icon: string;
  category: MerchantCategory;
}

const DEFAULT_CATALOG: ProductItem[] = [
  // Duka items
  { id: 'd1', name: 'Unga wa Ngano (2kg)', price: 4500, icon: '🌾', category: 'duka' },
  { id: 'd2', name: 'Sukari Nyeupe (1kg)', price: 3200, icon: '🧂', category: 'duka' },
  { id: 'd3', name: 'Mafuta ya Alizeti (1L)', price: 7800, icon: '🌻', category: 'duka' },
  { id: 'd4', name: 'Mchele wa Mbeya (1kg)', price: 3500, icon: '🍚', category: 'duka' },
  { id: 'd5', name: 'Maji ya Uhai (1.5L)', price: 1500, icon: '💧', category: 'duka' },
  { id: 'd6', name: 'Sabuni ya Omo (500g)', price: 2800, icon: '🧼', category: 'duka' },
  // Mgahawa items
  { id: 'm1', name: 'Kuku Choma Nusu + Chips', price: 14000, icon: '🍗', category: 'mgahawa' },
  { id: 'm2', name: 'Samaki wa Kupaka & Ugali', price: 18500, icon: '🐟', category: 'mgahawa' },
  { id: 'm3', name: 'Mishkaki ya Ng’ombe (Mishikaki 5)', price: 7500, icon: '🍢', category: 'mgahawa' },
  { id: 'm4', name: 'Chips Mayai (Zege Maalum)', price: 4500, icon: '🍳', category: 'mgahawa' },
  { id: 'm5', name: 'Juisi Fresh ya Embe & Nanasi', price: 3500, icon: '🍹', category: 'mgahawa' },
  { id: 'm6', name: 'Kahawa Kubwa ya Tangawizi', price: 2500, icon: '☕', category: 'mgahawa' },
  // Hotel items
  { id: 'h1', name: 'Chumba Standard (Usiku 1)', price: 65000, icon: '🛏️', category: 'hotel' },
  { id: 'h2', name: 'Chumba cha Deluxe Suite (Usiku 1)', price: 120000, icon: '🏨', category: 'hotel' },
  { id: 'h3', name: 'Buffet ya Asubuhi (Breakfast)', price: 25000, icon: '🥐', category: 'hotel' },
  { id: 'h4', name: 'Huduma ya Kufuliwa Nguo (Laundry)', price: 15000, icon: '🧺', category: 'hotel' },
  { id: 'h5', name: 'Taxi Cab / Uwanja wa Ndege', price: 35000, icon: '🚖', category: 'hotel' },
  { id: 'h6', name: 'Kinywaji cha Welcome Cocktail', price: 12000, icon: '🍸', category: 'hotel' }
];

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

  // Cart state
  const [cartItems, setCartItems] = useState<{ id: string; name: string; price: number; qty: number; icon: string }[]>([]);

  // Catalog state
  const [catalog, setCatalog] = useState<ProductItem[]>(DEFAULT_CATALOG);
  const [newProductName, setNewProductName] = useState('');
  const [newProductPrice, setNewProductPrice] = useState('');
  const [newProductIcon, setNewProductIcon] = useState('📦');

  // Customer & Camera state (real enrolled Firestore customers only)
  const [customers, setCustomers] = useState<SimulatedCustomer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<SimulatedCustomer | null>(null);
  const [scanMode, setScanMode] = useState<'live' | 'demo'>('live');

  // Biometric verification state
  const [biometricMode, setBiometricMode] = useState<'face' | 'palm'>('face');
  const [isVerifying, setIsVerifying] = useState(false);
  const [verificationPhase, setVerificationPhase] = useState<'idle' | 'align' | 'verifying' | 'success' | 'unregistered'>('idle');
  const [hudMode, setHudMode] = useState<BiometricHudMode>('mesh');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isEnrollOpen, setIsEnrollOpen] = useState(false);
  const [isPalmEnrollOpen, setIsPalmEnrollOpen] = useState(false);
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

  // Settlement & Receipt modals
  const [lastReceipt, setLastReceipt] = useState<any | null>(null);
  const [isSettlementModalOpen, setIsSettlementModalOpen] = useState(false);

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

  const startCamera = async () => {
    try {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(t => t.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } },
        audio: false
      });
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch {}
  };

  const stopCamera = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(t => t.stop());
      mediaStreamRef.current = null;
    }
  };

  useEffect(() => {
    startCamera();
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
    speak(`Karibu kwenye Kaunta ya POS ya ${merchantProfile.merchantStoreName}. Mfumo wa malipo ya uso na kiganja upo tayari.`);
    return () => {
      unsub();
      stopCamera();
    };
  }, []);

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

  useEffect(() => {
    syncMerchantTransactions();
  }, [user?.uid, merchantProfile.posTerminalId]);

  const myRegisteredCustomers = customers.filter((c) => {
    if (c.source === 'demo') return false;
    const matchesUid = Boolean(user?.uid && c.enrolledByWakalaUid === user.uid);
    const matchesPos = Boolean(merchantProfile.posTerminalId && c.enrolledAtStationId === merchantProfile.posTerminalId);
    return matchesUid || matchesPos;
  });

  const queueCustomers = merchantQueueScope === 'mine' ? myRegisteredCustomers : customers;

  const cartTotal = cartItems.reduce((sum, item) => sum + (item.price * item.qty), 0);

  // Cart operations
  const handleAddToCart = (product: ProductItem) => {
    triggerHapticTap();
    setCartItems(prev => {
      const existing = prev.find(i => i.id === product.id);
      if (existing) {
        return prev.map(i => i.id === product.id ? { ...i, qty: i.qty + 1 } : i);
      }
      return [...prev, { ...product, qty: 1 }];
    });
    toast.success(`Imeongezwa: ${product.name}`);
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

  const handleClearCart = () => {
    setCartItems([]);
    triggerHapticTap();
    toast.info("Bili ya kaunta imesafishwa.");
  };

  // Add custom product to catalog
  const handleAddCustomProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProductName.trim() || !newProductPrice) return;
    const price = Number(newProductPrice) || 0;
    const newItem: ProductItem = {
      id: `prod_${Date.now()}`,
      name: newProductName.trim(),
      price,
      icon: newProductIcon || '📦',
      category: activeCategory
    };
    setCatalog(prev => [newItem, ...prev]);
    handleAddToCart(newItem);
    setNewProductName('');
    setNewProductPrice('');
    toast.success(`Bidhaa mpya "${newItem.name}" imeongezwa kwenye katalogi!`);
  };

  // Execute Face or Palm Checkout (Live 1:N Biometrics or explicit Demo selection)
  const handleExecuteFaceCheckout = async () => {
    if (isVerifying) return;
    if (cartItems.length === 0) {
      toast.error("Weka bidhaa kwenye bili kwanza!");
      return;
    }

    setIsVerifying(true);
    setVerificationPhase('align');
    speak(
      biometricMode === 'palm'
        ? 'Mteja anaombwa kuweka kiganja chake mbele ya kamera ili kulipa bili.'
        : 'Mteja anaombwa kutazama mbele ya kamera ili kulipa bili.'
    );

    try {
      let payer: SimulatedCustomer | null = selectedCustomer;

      if (scanMode === 'live') {
        if (!videoRef.current || videoRef.current.readyState < 2 || videoRef.current.videoWidth === 0) {
          toast.error('Kamera haiko hewani! Ruhusu kamera au chagua mteja wa Demo.');
          setVerificationPhase('idle');
          setIsVerifying(false);
          return;
        }
        setVerificationPhase('verifying');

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
            toast.warning(res.message || 'Tafadhali tabasamu kidogo au pepesa macho kuthibitisha uhai.');
            speak('Tafadhali tabasamu kidogo au pepesa macho.');
            setVerificationPhase('idle');
            setIsVerifying(false);
            return;
          }

          if (res.status !== 'matched' || !res.customer) {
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
            avatar: res.customer.photoUrl,
            isRegistered: true,
            matchConfidence: res.match?.confidencePct || 96.5,
            source: res.customer.source
          };
        }
      } else {
        if (payer?.biometricBlocked) {
          toast.error(`Akaunti ya ${payer.name} imezuiwa na Admin.`, {
            description: payer.biometricBlockedReason || 'Mteja hawezi kufanya malipo kwa sasa.',
            icon: '🚫'
          });
          setVerificationPhase('idle');
          setIsVerifying(false);
          return;
        }
        const isTargetEnrolled =
          biometricMode === 'palm'
            ? payer && payer.hasPalmEnrolled !== false && payer.isRegistered !== false
            : payer && payer.isRegistered !== false;
        if (!isTargetEnrolled) {
          setVerificationPhase('unregistered');
          setIsVerifying(false);
          speak(
            biometricMode === 'palm'
              ? 'Samahani, kiganja chako hakijasajiliwa kwenye PapoPay.'
              : 'Samahani, uso wako haujasajiliwa kwenye PapoPay.'
          );
          toast.error(
            biometricMode === 'palm'
              ? 'Kiganja Hakijasajiliwa! Mteja bado hajasajili Palm Pay.'
              : 'Uso Haujasajiliwa! Mteja bado hajasajili Face ID.',
            { icon: '⚠️' }
          );
          return;
        }
        setVerificationPhase('verifying');
      }

      const txId = `POS-SALE-${Math.floor(100000 + Math.random() * 900000)}`;

      if (payer!.source !== 'demo') {
        try {
          await recordWakalaFaceTransaction({
            customer: {
              id: payer!.id,
              uid: payer!.uid,
              name: payer!.name,
              phone: payer!.phone,
              normalizedPhone: payer!.normalizedPhone || normalizeTzPhone(payer!.phone),
              faceEmbeddingId: payer!.faceEmbeddingId,
              faceDescriptor: payer!.faceDescriptor,
              palmEmbeddingId: payer!.palmEmbeddingId,
              hasPalmEnrolled: payer!.hasPalmEnrolled,
              photoUrl: payer!.avatar,
              isRegistered: true,
              source: payer!.source
            },
            txId,
            type: 'merchant_pos',
            typeLabel: `POS Checkout (${merchantProfile.merchantStoreName})`,
            amount: cartTotal,
            commission: 0,
            wakalaId: merchantProfile.posTerminalId,
            wakalaName: merchantProfile.merchantStoreName,
            terminalScope: 'merchant',
            securityMethod: biometricMode === 'palm' ? 'Merchant POS Palm Pay 1:N' : 'Merchant POS Face ID 1:N',
            faceConfidence: payer!.matchConfidence || 99.0
          });
        } catch (txErr: any) {
          toast.error(txErr?.message || 'Salio la mteja halitoshi kulipia bili hii.');
          speak('Samahani, malipo hayakukamilika. Mteja anaweza kuangalia salio lake kwenye PapoPay App au WhatsApp.');
          setVerificationPhase('idle');
          setIsVerifying(false);
          return;
        }
      }

      setVerificationPhase('success');
      setIsVerifying(false);
      playPaymentChime();
      triggerHapticTap();

      setTodaySales(prev => prev + cartTotal);
      setTodayCustomers(prev => prev + 1);

      const newPortalTx: PortalTransactionDTO = {
        id: txId,
        txId,
        type: 'merchant_pos',
        typeLabel: `POS Checkout (${merchantProfile.merchantStoreName})`,
        amount: cartTotal,
        commission: 0,
        customerId: payer!.uid || payer!.id,
        customerName: payer!.name,
        customerPhone: payer!.phone,
        wakalaUid: user?.uid,
        wakalaId: merchantProfile.posTerminalId,
        wakalaName: merchantProfile.merchantStoreName,
        terminalScope: 'merchant',
        securityMethod: biometricMode === 'palm' ? 'Merchant POS Palm Pay 1:N' : 'Merchant POS Face ID 1:N',
        faceConfidence: payer!.matchConfidence || 99.0,
        status: 'completed',
        createdAt: new Date().toISOString()
      };
      setMerchantTransactions(prev => [newPortalTx, ...prev.filter(p => p.txId !== txId)]);

      setCustomers(prev => prev.map(c => c.id === payer!.id ? payer! : c));
      setSelectedCustomer(payer);

      speak(
        `Malipo ya shilingi ${cartTotal.toLocaleString()} yamethibitishwa kwa ${biometricMode === 'palm' ? 'kiganja' : 'uso'} cha ${payer!.name.split(' ')[0]}. Risiti ya TRA imetolewa. Asante na karibu tena.`
      );
      toast.success(`Malipo ya TZS ${cartTotal.toLocaleString()} Yamethibitishwa (${payer!.name})!`, { icon: '✨' });

      const receipt = {
        txId,
        customerName: payer!.name,
        customerPhone: payer!.phone,
        customerPhoto: payer!.avatar,
        storeName: merchantProfile.merchantStoreName,
        posTerminalId: merchantProfile.posTerminalId,
        items: [...cartItems],
        amount: cartTotal,
        biometricLabel: biometricMode === 'palm' ? 'Kiganja Kimethibitishwa' : 'Uso Umethibitishwa',
        faceConfidence: Number((payer!.matchConfidence || 96.5).toFixed(1)),
        time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
        date: 'Leo'
      };

      setLastReceipt(receipt);
      setCartItems([]);
      setTimeout(() => setVerificationPhase('idle'), 3500);
    } catch (err) {
      console.error('POS checkout failed:', err);
      toast.error('Hitilafu imetokea wakati wa kuthibitisha malipo.');
      setVerificationPhase('idle');
      setIsVerifying(false);
    }
  };

  const filteredCatalog = catalog.filter(item => item.category === activeCategory);

  if (authLoading) return null;
  if (!user) return <Navigate to="/merchant/login" replace />;

  return (
    <div className="min-h-screen bg-[#060a12] text-white flex flex-col">
      {/* TOP POS HEADER */}
      <header className="border-b border-white/10 bg-[#0a1120] sticky top-0 z-40 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-cyan-500/20 border border-cyan-400 text-cyan-400 flex items-center justify-center shadow-lg shadow-cyan-500/20">
              <ScanFace className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-black tracking-tight text-white">
                  PapoPay Merchant POS
                </h1>
                <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-[10px] font-mono font-bold border border-cyan-500/30">
                  {merchantProfile.posTerminalId}
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-400/10 text-emerald-400 text-[10px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Kaunta Ipo Tayari
                </span>
              </div>
              <p className="text-xs text-neutral-400 flex items-center gap-2 mt-0.5">
                <span>{merchantProfile.merchantStoreName}</span>
                <span>&bull;</span>
                <span className="flex items-center gap-1 text-neutral-500"><MapPin className="w-3 h-3" /> {formatLocationText(merchantProfile.location, 'Tanzania')}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="w-10 h-10 rounded-2xl bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center justify-center transition-colors"
              title={soundEnabled ? 'Zima sauti' : 'Washa sauti'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-cyan-400" /> : <VolumeX className="w-4 h-4" />}
            </button>

            {profile?.role === 'admin' && (
              <Link
                to="/wakala/dashboard"
                className="hidden sm:flex px-3 py-2 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-emerald-400 items-center gap-1.5 transition-colors"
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
              className="p-2.5 sm:px-3.5 sm:py-2 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 font-bold text-xs flex items-center gap-1.5 transition-colors"
              title="Ondoka kwenye POS"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Toka POS</span>
            </button>
          </div>
        </div>
      </header>

      {/* METRICS & SETTLEMENT BAR */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 w-full">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Today's Sales */}
          <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-br from-[#09152a] to-[#07101f] border border-cyan-500/30 shadow-lg flex flex-col justify-between">
            <span className="text-xs uppercase font-bold text-neutral-400">Mauzo ya Leo (Face POS)</span>
            <div className="my-2">
              <div className="text-2xl sm:text-3xl font-black font-mono text-cyan-300">
                TZS {todaySales.toLocaleString()}
              </div>
              <p className="text-[11px] text-neutral-400 mt-0.5">Yamelipwa kwa Tabasamu (Smile-to-Pay)</p>
            </div>
            <button
              type="button"
              onClick={() => setIsSettlementModalOpen(true)}
              className="mt-1 py-2 px-3 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-300 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Toa kwenda Benki / M-Pesa</span>
            </button>
          </div>

          {/* Card 2: Customers Served */}
          <div className="p-4 sm:p-5 rounded-3xl bg-[#091222] border border-white/10 shadow-lg flex flex-col justify-between">
            <span className="text-xs uppercase font-bold text-neutral-400">Wateja Waliohudumiwa</span>
            <div className="my-2">
              <div className="text-2xl sm:text-3xl font-black font-mono text-white">
                {todayCustomers} Wateja
              </div>
              <p className="text-[11px] text-emerald-400 mt-0.5 font-bold">Wastani: Sekunde 2 kwa Bili</p>
            </div>
            <span className="text-[11px] text-neutral-400 font-mono">Bila Foleni Kaunta</span>
          </div>

          {/* Card 3: Average Bill */}
          <div className="p-4 sm:p-5 rounded-3xl bg-[#091222] border border-white/10 shadow-lg flex flex-col justify-between">
            <span className="text-xs uppercase font-bold text-neutral-400">Wastani wa Bili (Ticket Size)</span>
            <div className="my-2">
              <div className="text-2xl sm:text-3xl font-black font-mono text-emerald-400">
                TZS {todayCustomers > 0 ? Math.round(todaySales / todayCustomers).toLocaleString() : '0'}
              </div>
              <p className="text-[11px] text-neutral-400 mt-0.5">Kwa kila ununuzi wa mteja</p>
            </div>
            <span className="text-[11px] text-cyan-400 font-mono font-bold">BOT &amp; TRA EFD Verified</span>
          </div>

          {/* Card 4: Business Category Switcher */}
          <div className="p-4 sm:p-5 rounded-3xl bg-[#091222] border border-white/10 shadow-lg flex flex-col justify-between">
            <span className="text-xs uppercase font-bold text-neutral-400">Aina ya Kaunta Yako</span>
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
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => { setMerchantTab('pos'); triggerHapticTap(); }}
              className={`px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all cursor-pointer ${
                merchantTab === 'pos'
                  ? 'bg-cyan-500 text-neutral-950 shadow-lg shadow-cyan-500/25'
                  : 'bg-white/5 text-neutral-400 hover:text-white'
              }`}
            >
              <ShoppingBag className="w-4 h-4" />
              <span>1. Kaunta ya Mauzo</span>
            </button>

            <button
              type="button"
              onClick={() => { setMerchantTab('customers'); triggerHapticTap(); }}
              className={`px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all cursor-pointer ${
                merchantTab === 'customers'
                  ? 'bg-emerald-500 text-neutral-950 shadow-lg shadow-emerald-500/25'
                  : 'bg-white/5 text-neutral-400 hover:text-white'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>2. Wateja Niliowasajili ({myRegisteredCustomers.length})</span>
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
                          setScanMode('demo');
                          setSelectedCustomer(c);
                          setMerchantTab('pos');
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500 text-cyan-300 hover:text-neutral-950 disabled:opacity-40 text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        Lipa Bili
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
                    <div className="text-left sm:text-right">
                      <p className="text-base font-black font-mono text-cyan-300">
                        TZS {Number(tx.amount || 0).toLocaleString()}
                      </p>
                      <span className="text-[10px] text-emerald-400 font-mono">✓ Imelipwa</span>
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
          {/* LEFT: CUSTOMER CAMERA SCANNER & SIMULATOR (6 COLS) */}
          <div className="lg:col-span-6 flex flex-col items-center space-y-3">
            {/* Biometric Mode Toggle */}
            <div className="w-full flex items-center justify-between gap-2 bg-[#0a1120] px-3.5 py-2 rounded-2xl border border-white/10">
              <span className="text-[11px] font-bold text-neutral-300">Njia ya Malipo Kaunta:</span>
              <div className="flex items-center gap-1 bg-black/50 p-1 rounded-xl border border-white/10 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setBiometricMode('face');
                    setSelectedCustomer(null);
                    setVerificationPhase('idle');
                    triggerHapticTap();
                  }}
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
                  onClick={() => {
                    setBiometricMode('palm');
                    setSelectedCustomer(null);
                    setVerificationPhase('idle');
                    triggerHapticTap();
                  }}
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

            <div className={`relative w-full aspect-video sm:aspect-[4/3] rounded-3xl overflow-hidden border-4 bg-black flex items-center justify-center shadow-2xl ${
              biometricMode === 'palm' ? 'border-emerald-500/45 shadow-emerald-950/50' : 'border-cyan-500/40 shadow-cyan-950/60'
            }`}>
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="absolute inset-0 w-full h-full object-cover scale-x-[-1]"
              />

              {/* Face Mesh or Palm HandLandmarker Biometric Canvas */}
              {biometricMode === 'palm' ? (
                <BiometricPalmCanvas
                  videoRef={videoRef}
                  onPalmTracked={setLivePalmTrack}
                  mirrored={true}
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
                  onFaceTracked={setLiveTrack}
                  mirrored={true}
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

              {/* Top Corner AI Tag */}
              <div className="absolute top-3 left-3 z-20 flex items-center gap-2 max-w-[58%]">
                <span className="px-3 py-1 rounded-xl bg-black/80 backdrop-blur-md text-[10px] font-mono text-cyan-300 border border-cyan-500/30 flex items-center gap-1.5 truncate tabular-nums">
                  <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="truncate">
                    {biometricMode === 'palm'
                      ? livePalmTrack.detected
                        ? `${livePalmTrack.qualityHint} · ${Math.round(livePalmTrack.confidence)}%`
                        : 'Customer Palm Scanner · Wave-to-Pay'
                      : liveTrack.detected
                      ? `${liveTrack.qualityHint} · ${Math.round(liveTrack.sharpness)}%`
                      : 'Customer Face Scanner · Smile-to-Pay'}
                  </span>
                </span>
              </div>

              {/* HUD Mode Switcher */}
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
                      ? 'Mteja anaweza kusajili kiganja chake kwa sekunde 20 ili kulipa kwa Palm Pay popote.'
                      : 'Mteja anaweza kujisajili kwa sekunde 30 tu ili kuanza kulipa kwa uso popote.'}
                  </p>

                  <button
                    type="button"
                    onClick={() => (biometricMode === 'palm' ? setIsPalmEnrollOpen(true) : setIsEnrollOpen(true))}
                    className="mt-4 px-5 py-3 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center gap-2 active:scale-95 transition-all cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>
                      {biometricMode === 'palm'
                        ? 'Sajili Mteja Mpya Hapa (Palm Pay)'
                        : 'Sajili Mteja Mpya Hapa (Face ID)'}
                    </span>
                  </button>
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
                    {selectedCustomer?.name || 'Mteja'} &bull; TZS {cartTotal.toLocaleString()}
                  </p>
                </motion.div>
              )}

              {/* Bottom Customer Info inside Camera Viewport */}
              {selectedCustomer ? (
                <div className="absolute bottom-3 inset-x-3 z-20 bg-black/85 backdrop-blur-md p-3 rounded-2xl border border-cyan-500/30 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <img
                      src={selectedCustomer.avatar}
                      alt="Avatar"
                      className="w-10 h-10 rounded-full object-cover border border-cyan-400"
                    />
                    <div>
                      <p className="text-xs font-black text-white leading-tight">
                        {selectedCustomer.name}
                      </p>
                      <p className="text-[10px] text-neutral-400 font-mono">
                        {selectedCustomer.phone}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="absolute bottom-3 inset-x-3 z-20 bg-black/80 backdrop-blur-md p-3 rounded-2xl border border-cyan-500/20 flex items-center justify-between text-xs text-cyan-200">
                  <span>
                    {biometricMode === 'palm'
                      ? 'Inasubiri skani ya kamera halisi (Live Palm Pay)'
                      : 'Inasubiri skani ya kamera halisi (Live Face ID)'}
                  </span>
                  <span className="font-mono text-[10px] text-emerald-400">1:N Ready</span>
                </div>
              )}
            </div>

            {/* Customer Switcher & Live Switch */}
            <div className="w-full bg-[#0a1120] p-3.5 rounded-2xl border border-white/10 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-neutral-400">
                  Njia ya Kutambua Mteja Kaunta:
                </span>
                <div className="flex items-center gap-1 bg-black/50 p-1 rounded-xl border border-white/10 text-[10px]">
                  <button
                    type="button"
                    onClick={() => {
                      setScanMode('live');
                      setSelectedCustomer(null);
                      setVerificationPhase('idle');
                    }}
                    className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                      scanMode === 'live' ? 'bg-cyan-500 text-neutral-950' : 'text-neutral-300'
                    }`}
                  >
                    Kamera Halisi
                  </button>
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
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      if (c.biometricBlocked) {
                        toast.error(`Akaunti ya ${c.name} imezuiwa na Admin.`, {
                          description: c.biometricBlockedReason || 'Hawezi kulipa kwa sasa.',
                          icon: '🚫'
                        });
                        return;
                      }
                      setScanMode('demo');
                      setSelectedCustomer(c);
                      setVerificationPhase('idle');
                      triggerHapticTap();
                      speak(`Mteja aliyechaguliwa: ${c.name.split(' ')[0]}`);
                    }}
                    className={`p-2 rounded-xl border text-left flex items-center gap-2 transition-all ${
                      c.biometricBlocked
                        ? 'bg-rose-500/10 border-rose-500/40 text-rose-300 opacity-75 cursor-not-allowed'
                        : selectedCustomer?.id === c.id
                        ? c.isRegistered
                          ? 'bg-cyan-500/20 border-cyan-400 text-white shadow-xs'
                          : 'bg-amber-500/20 border-amber-400 text-amber-200 shadow-xs'
                        : 'bg-white/5 border-white/5 text-neutral-400 hover:text-white'
                    }`}
                  >
                    <img src={c.avatar} alt="Face" className="w-8 h-8 rounded-full object-cover shrink-0" />
                    <div className="overflow-hidden">
                      <p className="text-[11px] font-bold truncate">{c.name.split(' ')[0]}</p>
                      <p className="text-[9px] font-mono opacity-80">
                        {c.biometricBlocked ? '🚫 IMEBLOKWA' : c.isRegistered ? '✓ Registered' : '⚠️ Unregistered'}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* RIGHT: POS BILLING & CATALOG (6 COLS) */}
          <div className="lg:col-span-6 flex flex-col space-y-4">
            {/* Quick Catalog Items */}
            <div className="bg-[#0a1120] p-4 sm:p-5 rounded-3xl border border-cyan-500/30 space-y-3 shadow-xl">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-neutral-300">
                  Katalogi ya Haraka ({activeCategory.toUpperCase()}):
                </span>
                <span className="text-[11px] text-cyan-400 font-mono">Bofya kuongeza</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
                {filteredCatalog.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleAddToCart(item)}
                    className="p-2.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/5 text-left flex items-center gap-2 transition-all active:scale-95"
                  >
                    <span className="text-xl">{item.icon}</span>
                    <div className="overflow-hidden">
                      <p className="text-xs font-bold text-white truncate">{item.name}</p>
                      <p className="text-[10px] font-mono text-cyan-300">TZS {item.price.toLocaleString()}</p>
                    </div>
                  </button>
                ))}
              </div>

              {/* Add Custom Product Input */}
              <form onSubmit={handleAddCustomProduct} className="pt-2 border-t border-white/10 flex gap-2">
                <input
                  type="text"
                  placeholder="Kitu Maalum..."
                  value={newProductName}
                  onChange={(e) => setNewProductName(e.target.value)}
                  className="flex-1 bg-black/50 border border-white/10 px-3 py-2 rounded-xl text-xs text-white"
                />
                <input
                  type="number"
                  placeholder="Bei"
                  value={newProductPrice}
                  onChange={(e) => setNewProductPrice(e.target.value)}
                  className="w-24 bg-black/50 border border-white/10 px-3 py-2 rounded-xl text-xs font-mono text-cyan-300"
                />
                <button
                  type="submit"
                  className="px-3 py-2 bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-bold text-xs rounded-xl flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ongeza</span>
                </button>
              </form>
            </div>

            {/* Active Bill Cart */}
            <div className="bg-[#0a1120] p-4 sm:p-5 rounded-3xl border border-white/10 space-y-3 shadow-xl">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-cyan-400" />
                  <span className="text-xs font-bold text-white">Bili ya Sasa Kaunta ({cartItems.length} Vitu)</span>
                </div>
                {cartItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearCart}
                    className="text-[10px] text-rose-400 hover:text-rose-300 font-bold flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Safisha Bili</span>
                  </button>
                )}
              </div>

              <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                {cartItems.length === 0 ? (
                  <div className="py-6 text-center text-xs text-neutral-500 italic">
                    Bili haina vitu. Chagua bidhaa kutoka kwenye katalogi hapo juu.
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

              {/* Grand Total */}
              <div className="p-4 rounded-2xl bg-black/60 border border-cyan-500/30 flex items-center justify-between">
                <div>
                  <span className="text-xs uppercase font-bold text-neutral-400 block">Jumla ya Kulipwa</span>
                  <span className="text-[10px] text-emerald-400 font-mono">VAT (18%) Imejumuishwa</span>
                </div>
                <span className="text-2xl font-black font-mono text-cyan-300">
                  TZS {cartTotal.toLocaleString()}
                </span>
              </div>

              {/* Biometric Checkout Button + Liveness Gate */}
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={isVerifying || cartItems.length === 0}
                  onClick={handleExecuteFaceCheckout}
                  className="flex-1 min-h-[46px] py-4 rounded-2xl bg-gradient-to-r from-cyan-500 via-blue-600 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-cyan-500/30 flex items-center justify-center gap-2 active:scale-98 transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isVerifying ? (
                    <RefreshCw className="w-5 h-5 animate-spin" />
                  ) : biometricMode === 'palm' ? (
                    <Hand className="w-5 h-5" />
                  ) : (
                    <ScanFace className="w-5 h-5" />
                  )}
                  <span>
                    {isVerifying
                      ? biometricMode === 'palm'
                        ? 'Inasoma Kiganja na Kuthibitisha Malipo...'
                        : 'Inasoma Uso na Kuthibitisha Malipo...'
                      : biometricMode === 'palm'
                      ? `Lipa Bili TZS ${cartTotal.toLocaleString()} kwa Kiganja`
                      : `Lipa Bili TZS ${cartTotal.toLocaleString()} kwa Tabasamu`}
                  </span>
                </button>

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
              </div>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* SETTLEMENT MODAL */}
      <AnimatePresence>
        {isSettlementModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-[#0b1222] border border-cyan-500/40 rounded-3xl max-w-sm w-full p-6 text-white space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-black">Toa Mauzo kwenda Benki / M-Pesa</h3>
                <button type="button" onClick={() => setIsSettlementModalOpen(false)} className="text-neutral-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 rounded-2xl bg-black/50 border border-white/5 space-y-1">
                <span className="text-[10px] uppercase font-bold text-neutral-400">Salio Linaloweza Kutolewa</span>
                <div className="text-2xl font-black font-mono text-cyan-300">
                  TZS {todaySales.toLocaleString()}
                </div>
                <p className="text-[10px] text-neutral-400">{merchantProfile.settlementAccount}</p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setTodaySales(0);
                  setIsSettlementModalOpen(false);
                  toast.success("Pesa zimehamishwa kikamilifu kwenye akaunti yako ya biashara!");
                  speak("Pesa za mauzo zimehamishwa kikamilifu.");
                }}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-neutral-950 font-black text-xs uppercase"
              >
                Hamisha Pesa Zote Sasa (Instant Settlement)
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* DIGITAL RECEIPT MODAL */}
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
                  Stakabadhi ya Malipo ya {lastReceipt.biometricLabel?.includes('Kiganja') ? 'Kiganja' : 'Uso'}
                </h3>
                <p className="text-[10px] font-mono text-cyan-300">{lastReceipt.txId}</p>
              </div>

              <div className="p-3 rounded-2xl bg-black/60 border border-white/5 text-center">
                <span className="text-[10px] uppercase font-bold text-neutral-400 block">{lastReceipt.storeName}</span>
                <span className="text-2xl font-black font-mono text-cyan-300">
                  TZS {lastReceipt.amount.toLocaleString()}
                </span>
                <p className="text-[10px] text-emerald-400 font-mono mt-0.5 tabular-nums">
                  {lastReceipt.biometricLabel || 'Uso Umethibitishwa'}: {(lastReceipt.faceConfidence ?? 96.5).toFixed(1)}% Match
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
                <QRCodeSVG value={`https://papo.tz/pos/receipt/${lastReceipt.txId}`} size={80} />
                <span className="text-[9px] text-neutral-600 font-mono mt-1">EFD Digital Receipt BOT</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => toast.success("Risiti imetumwa kwa WhatsApp ya mteja!")}
                  className="py-2.5 rounded-xl bg-emerald-600/20 text-emerald-300 text-xs font-bold border border-emerald-500/30 flex items-center justify-center gap-1.5"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLastReceipt(null)}
                  className="py-2.5 rounded-xl bg-cyan-500 text-neutral-950 font-black text-xs uppercase"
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
            avatar: c?.photoUrl || regData.photoUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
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
    </div>
  );
}

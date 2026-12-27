import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Wallet, QrCode, CreditCard, ArrowUpRight, ArrowDownLeft, 
  Send, Users, Receipt, Zap, ShieldCheck, History, Bus, 
  CheckCircle2, AlertCircle, Copy, Check, ChevronRight, 
  Phone, Sparkles, Lock, RefreshCw, Eye, EyeOff, Plus, 
  Search, ExternalLink, ArrowLeft, Smartphone, Radio, 
  GraduationCap, Bell, Download, Share2, Info, ChevronDown,
  Utensils, Store, Banknote, ShoppingBag, Scissors, Pill, Building2, 
  Flame, MapPin, Coffee, LayoutGrid, Calendar, ArrowLeftRight, 
  Layers, TrendingUp, Gift, Tag, Link2, MessageSquare, Trophy, 
  UserCheck, X, FileText, Globe, Clock, Shield, Sliders, ScanFace, Smile, Hand,
  Scan, Activity, UserX, UserPlus, Delete, Menu
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { useAuth } from '../../AuthContext';
import { useLanguage } from '../../LanguageContext';
import { FacePaymentModal } from '../tegex/FacePaymentModal';
import { PapoPayKioskTerminal } from './PapoPayKioskTerminal';
import { PysourceVisionCheckout } from './PysourceVisionCheckout';
import { FaceRegistrationModal } from './FaceRegistrationModal';
import { PalmRegistrationModal } from './PalmRegistrationModal';
import { PapoPayWakalaPOS } from './PapoPayWakalaPOS';
import WhatsAppAIAssistantModal from '../common/WhatsAppAIAssistantModal';
import { PAPO_LIPA_NAMBA, PAPO_LIPA_NAMBA_NAME } from '../../constants/lipaNamba';
import { getAuthHeaders } from '../../lib/authHeaders';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { QrCameraScannerModal, ParsedPapoQrData } from '../common/QrCameraScannerModal';
import {
  computeMobileWithdrawalBreakdown,
  computeWakalaCashOutBreakdown,
  computeDepositFeeBreakdown,
} from '../../lib/papopayFees';
import { fetchWithRetry, formatNetworkErrorSw } from '../../lib/networkResilience';
import {
  prefetchFaceModels,
  prefetchPalmModels,
  triggerSwModelPrecache,
} from '../../lib/biometricPreload';
import {
  BIOMETRIC_UPDATED_EVENT,
  getMyBiometricStatus,
  hasProfileFaceEnrolled,
  hasProfilePalmEnrolled,
} from '../../lib/faceRegistry';

export type PapoPayNavSection = 
  | 'overview' 
  | 'add_withdraw' 
  | 'p2p' 
  | 'virtual_cards' 
  | 'subscriptions' 
  | 'wallet_earn' 
  | 'transfer_exchange' 
  | 'remittance' 
  | 'make_payment' 
  | 'vouchers' 
  | 'gift_cards' 
  | 'mobile_recharge' 
  | 'payment_links' 
  | 'history' 
  | 'support';

interface StudentCard {
  id: string;
  studentName: string;
  schoolName: string;
  cardNumber: string;
  balance: number;
  dailyLimit: number;
  status: 'active' | 'frozen';
  avatarColor: string;
  recentTrips: {
    id: string;
    route: string;
    busPlate: string;
    fare: number;
    time: string;
    date: string;
    status: 'completed';
  }[];
}

interface TransactionItem {
  id: string;
  transactionId?: string;
  title: string;
  subtitle: string;
  amount: number;
  fee?: number;
  type: 'debit' | 'credit';
  txType?: string;
  typeLabel?: string;
  category: 'transit' | 'student' | 'bill' | 'transfer' | 'topup' | 'merchant' | 'restaurant' | 'withdraw' | 'deposit' | 'service';
  date: string;
  time: string;
  refCode: string;
  status: 'completed' | 'pending' | 'processing' | 'failed';
  sender?: string;
  recipient?: string;
  paymentMethod?: string;
  externalReference?: string | null;
  meta?: any;
}

interface VerifiedRecipientCard {
  found: boolean;
  uid: string | null;
  displayName: string;
  username: string | null;
  photoURL: string | null;
  walletId: string | null;
  maskedWalletId: string | null;
  phone: string | null;
  verified: boolean;
  matchedBy?: 'username' | 'walletId' | 'phone';
}

interface WalletSettingsPayload {
  transferFeePercent: number;
  transferFeeFlat: number;
  transferFeeMin: number;
  withdrawalFeeMode?: 'clickpesa_markup' | 'percent';
  withdrawalMarkupPercent?: number;
  withdrawalMarkupMin?: number;
  withdrawalFeePercent: number;
  withdrawalFeeMin: number;
  withdrawalMinAmount: number;
  withdrawalMaxAmount: number;
  wakalaDepositFeePercent?: number;
  wakalaDepositFeeMin?: number;
  wakalaDepositCommissionPercent?: number;
  wakalaWithdrawFeePercent?: number;
  wakalaWithdrawFeeMin?: number;
  wakalaWithdrawCommissionPercent?: number;
  defaultMerchantFeePercent?: number;
  depositFeePercent?: number;
  depositFeeMin?: number;
  clickpesaConfigured?: boolean;
  snippeConfigured?: boolean;
  facePayDefaultDailyLimit?: number;
  lipaNambaNumber?: string;
  lipaNambaName?: string;
  enabledNetworks: Record<'MPESA' | 'TIGO' | 'AIRTEL' | 'HALOPESA', boolean>;
  features?: {
    papopayEnabled?: boolean;
    facePayEnabled?: boolean;
    p2pEnabled?: boolean;
    mobileWithdrawalsEnabled?: boolean;
    paymentLinksEnabled?: boolean;
    virtualCardsEnabled?: boolean;
    wakalaKioskEnabled?: boolean;
    maintenanceMode?: boolean;
  };
  b2cProvider?: string;
  daliPayDisbursementApiDisabled?: boolean;
}

export default function PapoPayHome() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { profile, user } = useAuth();
  const { language } = useLanguage();

  // Navigation state (supports ?tab=bills alias cleanly)
  const rawTabParam = searchParams.get('tab');
  const initialSection: PapoPayNavSection =
    rawTabParam === 'bills' || rawTabParam === 'luku' || rawTabParam === 'vocha'
      ? 'mobile_recharge'
      : ((rawTabParam as PapoPayNavSection) || 'overview');
  const [activeSection, setActiveSection] = useState<PapoPayNavSection>(initialSection);
  const [expandedMenus, setExpandedMenus] = useState<Record<string, boolean>>({
    add_withdraw: false,
    p2p: false,
    virtual_cards: false,
    subscriptions: false,
    wallet_earn: false,
    transfer_exchange: false,
    remittance: false,
  });

  // Currency toggle (TZS / USD)
  const [currency, setCurrency] = useState<'TZS' | 'USD'>('TZS');
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);

  const selectSection = (section: PapoPayNavSection) => {
    setActiveSection(section);
    setIsMobileDrawerOpen(false);
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {}
  };

  // Search filter
  const [searchQuery, setSearchQuery] = useState('');

  // Linked WhatsApp / Guest phone + HMAC-signed WhatsApp token (?phone=...&wt=...) from WhatsApp portal link
  const rawPhoneParam = (searchParams.get('phone') || '').trim();
  const rawWtParam = (searchParams.get('wt') || '').trim();
  const [waToken, setWaToken] = useState<string>(() => {
    if (rawWtParam) return rawWtParam;
    try {
      return sessionStorage.getItem('papopay_wa_token') || '';
    } catch {
      return '';
    }
  });
  const [linkedPhone, setLinkedPhone] = useState<string>(() => {
    const cleanParam = rawPhoneParam.replace(/\D/g, '');
    if (cleanParam.length >= 9 && rawWtParam) return `+255${cleanParam.slice(-9)}`;
    try {
      const savedToken = sessionStorage.getItem('papopay_wa_token') || '';
      const saved = sessionStorage.getItem('papopay_linked_phone') || '';
      if (savedToken && saved.replace(/\D/g, '').length >= 9) return saved;
    } catch {}
    return '';
  });
  const [linkedPhoneInput, setLinkedPhoneInput] = useState('');
  const [isSyncingLinkedWallet, setIsSyncingLinkedWallet] = useState(false);
  const [isRequestingWaBalance, setIsRequestingWaBalance] = useState(false);
  const [linkedWalletInfo, setLinkedWalletInfo] = useState<{
    found: boolean;
    uid?: string | null;
    walletId?: string;
    displayName?: string | null;
    phone?: string | null;
    nidaNumber?: string | null;
    hasFaceEnrolled?: boolean;
    hasPalmEnrolled?: boolean;
    hasNidaSet?: boolean;
    walletActivated?: boolean;
    activationDepositedTotalTzs?: number;
  } | null>(null);

  useEffect(() => {
    const cleanParam = rawPhoneParam.replace(/\D/g, '');
    if (rawWtParam) {
      setWaToken(rawWtParam);
      try {
        sessionStorage.setItem('papopay_wa_token', rawWtParam);
      } catch {}
    }
    if (cleanParam.length >= 9 && (rawWtParam || waToken)) {
      const canonical = `+255${cleanParam.slice(-9)}`;
      setLinkedPhone(canonical);
      try {
        sessionStorage.setItem('papopay_linked_phone', canonical);
      } catch {}
    }
  }, [rawPhoneParam, rawWtParam, waToken]);

  const requestWhatsAppBalance = React.useCallback(async (rawPhone: string) => {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    if (digits.length < 9) {
      toast.error('Weka namba sahihi ya simu (mf. 0687225353).');
      return;
    }
    setIsRequestingWaBalance(true);
    try {
      const resp = await fetchWithRetry(
        '/api/payments/request-whatsapp-balance',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: digits })
        },
        { retries: 1, timeoutMs: 14000, retryUnsafe: true }
      );
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Imeshindikana kutuma taarifa ya salio WhatsApp.');
        return;
      }
      setLinkedPhoneInput('');
      toast.success(
        json?.message || 'Salio lako na linki salama zimetumwa kwa siri kwenye WhatsApp yako!',
        { duration: 6000 }
      );
    } catch (err) {
      toast.error(formatNetworkErrorSw(err, 'Hitilafu ya mtandao wakati wa kuomba salio WhatsApp.'));
    } finally {
      setIsRequestingWaBalance(false);
    }
  }, []);

  // Balance state synced with Firestore profile or live API (never fake stale localStorage when unauthenticated)
  const [balanceTZS, setBalanceTZS] = useState<number>(() => {
    if (typeof profile?.walletBalance === 'number') return profile.walletBalance;
    return 0;
  });
  const [reservedBalanceTZS, setReservedBalanceTZS] = useState<number>(() => {
    if (typeof profile?.reservedBalance === 'number') return profile.reservedBalance;
    return 0;
  });
  const [usernameHandle, setUsernameHandle] = useState<string | null>(() =>
    profile?.username ? `@${String(profile.username).replace(/^@+/, '')}` : null
  );
  const [hasPinSet, setHasPinSet] = useState<boolean>(() => Boolean(profile?.hasPinSet));
  const [snapshotWalletActivated, setSnapshotWalletActivated] = useState<boolean>(() =>
    Boolean((profile as any)?.walletActivated)
  );
  const [snapshotNidaNumber, setSnapshotNidaNumber] = useState<string>(() =>
    String((profile as any)?.nidaNumber || '')
  );
  const [isEditingTopUpPhone, setIsEditingTopUpPhone] = useState(false);
  const [securityNidaInput, setSecurityNidaInput] = useState('');
  const [walletSettings, setWalletSettings] = useState<WalletSettingsPayload>({
    transferFeePercent: 0.3,
    transferFeeFlat: 0,
    transferFeeMin: 100,
    withdrawalFeeMode: 'clickpesa_markup',
    withdrawalMarkupPercent: 0.8,
    withdrawalMarkupMin: 250,
    withdrawalFeePercent: 2.5,
    withdrawalFeeMin: 900,
    withdrawalMinAmount: 2500,
    withdrawalMaxAmount: 5000000,
    wakalaDepositFeePercent: 0.5,
    wakalaDepositFeeMin: 100,
    wakalaDepositCommissionPercent: 0.3,
    wakalaWithdrawFeePercent: 1.8,
    wakalaWithdrawFeeMin: 300,
    wakalaWithdrawCommissionPercent: 1.2,
    defaultMerchantFeePercent: 1.0,
    depositFeePercent: 0,
    depositFeeMin: 0,
    enabledNetworks: { MPESA: true, TIGO: true, AIRTEL: true, HALOPESA: true },
  });

  const [coinsBalance, setCoinsBalance] = useState<number>(() => {
    if (typeof profile?.points === 'number') return profile.points;
    return 0;
  });

  const [showBalance, setShowBalance] = useState(true);
  const [isKycBannerVisible, setIsKycBannerVisible] = useState(true);

  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [securityPhoneInput, setSecurityPhoneInput] = useState('');
  const [securityUsernameInput, setSecurityUsernameInput] = useState('');
  const [securityNewPin, setSecurityNewPin] = useState('');
  const [securityCurrentPin, setSecurityCurrentPin] = useState('');
  const [isSavingSecurity, setIsSavingSecurity] = useState(false);
  const [securityError, setSecurityError] = useState<string | null>(null);
  const [isPinOnboardingDismissed, setIsPinOnboardingDismissed] = useState(false);
  const serverWalletSyncedRef = useRef<{ uid: string; balance: number; coins: number; updatedAtMs: number; ts: number } | null>(null);
  const serverPinSyncedRef = useRef<{ uid: string; hasPinSet: boolean; ts: number } | null>(null);
  const pendingNfcTxIdRef = useRef<{ signature: string; txId: string } | null>(null);
  const pendingStationTxIdRef = useRef<{ signature: string; txId: string } | null>(null);
  const pendingWithdrawKeyRef = useRef<{ signature: string; key: string } | null>(null);
  const pendingTransferKeyRef = useRef<{ signature: string; key: string } | null>(null);

  const getStableAttemptTxId = (
    ref: React.MutableRefObject<{ signature: string; txId: string } | null>,
    signature: string,
    prefix: string
  ) => {
    if (ref.current?.signature === signature) return ref.current.txId;
    const rand =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()
        : `${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const txId = `${prefix}-${rand}`;
    ref.current = { signature, txId };
    return txId;
  };

  useEffect(() => {
    if (!isSecurityModalOpen) return;
    setSecurityError(null);
    const currentPhone =
      linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || linkedPhone || '';
    if (currentPhone) setSecurityPhoneInput(currentPhone);
    if (usernameHandle) setSecurityUsernameInput(usernameHandle.replace(/^@+/, ''));
  }, [isSecurityModalOpen, linkedWalletInfo?.phone, profile?.phoneNumber, profile?.phone, linkedPhone, usernameHandle]);

  // Clear legacy fake demo balance/transactions cache if user is not authenticated
  useEffect(() => {
    if (!user?.uid) {
      try {
        localStorage.removeItem('papopay_wallet_balance');
        localStorage.removeItem('papopay_coins_balance');
        localStorage.removeItem('papopay_transactions');
      } catch {}
    }
  }, [user?.uid]);

  const syncWalletFromServer = React.useCallback(
    async (phoneStr: string, uidStr?: string, overrideWaToken?: string) => {
      const digits = String(phoneStr || '').replace(/\D/g, '');
      const activeWaToken = String(overrideWaToken ?? waToken ?? '').trim();
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';

      // Privacy Guard: Never query wallet balance or transactions without owner Firebase Auth or signed WhatsApp token
      if (!idToken && !activeWaToken) return;
      if (digits.length < 9 && !uidStr) return;

      setIsSyncingLinkedWallet(true);
      try {
        const qs = new URLSearchParams();
        if (digits.length >= 9) qs.set('phone', digits);
        if (uidStr) qs.set('uid', uidStr);
        if (activeWaToken) qs.set('wt', activeWaToken);

        const reqHeaders: Record<string, string> = {};
        if (idToken) reqHeaders.Authorization = `Bearer ${idToken}`;

        const resp = await fetchWithRetry(
          `/api/payments/papopay-wallet-balance?${qs.toString()}`,
          {
            headers: Object.keys(reqHeaders).length > 0 ? reqHeaders : undefined,
          },
          { retries: 2, timeoutMs: 14000 }
        );
        if (resp.status === 401 || resp.status === 403) {
          if (!uidStr) {
            setWaToken('');
            setLinkedPhone('');
            setLinkedWalletInfo(null);
            setBalanceTZS(0);
            setReservedBalanceTZS(0);
            setCoinsBalance(0);
            setTransactions([]);
            try {
              sessionStorage.removeItem('papopay_wa_token');
              sessionStorage.removeItem('papopay_linked_phone');
            } catch {}
          }
          return;
        }
        const json = await resp.json().catch(() => null);
        if (!resp.ok || !json) return;

        const cleanServerName = String(json.displayName || '').trim();
        const isGenericServerName =
          !cleanServerName ||
          cleanServerName.toLowerCase() === 'mteja wa papopay' ||
          cleanServerName.toLowerCase() === 'mteja' ||
          cleanServerName.toLowerCase() === 'papopay' ||
          cleanServerName.toLowerCase() === 'papopay wallet' ||
          /^mteja\s*\(?\+?\d/.test(cleanServerName.toLowerCase());
        setLinkedWalletInfo({
          found: Boolean(json.found),
          uid: json.uid || null,
          walletId: json.walletId || (digits.length >= 9 ? `PP${digits.slice(-7)}` : ''),
          displayName: isGenericServerName ? null : cleanServerName,
          phone: json.phone || (digits.length >= 9 ? `+255${digits.slice(-9)}` : null),
          nidaNumber: json.nidaNumber || null,
          hasFaceEnrolled: Boolean(json.hasFaceEnrolled),
          hasPalmEnrolled: Boolean(json.hasPalmEnrolled),
          hasNidaSet: Boolean(json.hasNidaSet),
          walletActivated: Boolean(json.walletActivated),
          activationDepositedTotalTzs: Number(json.activationDepositedTotalTzs || 0),
        });
        if (json.hasFaceEnrolled) setIsFaceRegistered(true);
        if (json.hasPalmEnrolled) setIsPalmRegistered(true);
        if (json.walletActivated) setSnapshotWalletActivated(true);
        if (json.nidaNumber) setSnapshotNidaNumber(String(json.nidaNumber));

        if (typeof json.reservedBalance === 'number') {
          setReservedBalanceTZS(Number(json.reservedBalance || 0));
        }
        if (json.username) {
          setUsernameHandle(String(json.username));
        }
        if (typeof json.hasPinSet === 'boolean') {
          serverPinSyncedRef.current = {
            uid: uidStr || String(json.uid || ''),
            hasPinSet: json.hasPinSet,
            ts: Date.now(),
          };
          setHasPinSet(json.hasPinSet);
        }

        const serverBal = Number(json.walletBalance || 0);
        const serverCoins = Number(json.points || 0);
        const serverUpdatedAtMs = Number(json.updatedAtMs || 0);
        if (json.found || serverBal > 0 || serverCoins > 0 || !uidStr) {
          serverWalletSyncedRef.current = {
            uid: uidStr || String(json.uid || ''),
            balance: serverBal,
            coins: serverCoins,
            updatedAtMs: serverUpdatedAtMs,
            ts: Date.now(),
          };
          setBalanceTZS(serverBal);
          setCoinsBalance(serverCoins);
        }

        // Fetch unified 8-type ledger alongside summary
        const txResp = await fetchWithRetry(
          `/api/wallet/transactions?${qs.toString()}&limit=60`,
          {
            headers: Object.keys(reqHeaders).length > 0 ? reqHeaders : undefined,
          },
          { retries: 2, timeoutMs: 14000 }
        ).catch(() => null);
        const txJson = txResp && txResp.ok ? await txResp.json().catch(() => null) : null;
        const serverRows = Array.isArray(txJson?.transactions) && txJson.transactions.length > 0
          ? txJson.transactions
          : Array.isArray(json.transactions)
          ? json.transactions
          : [];

        if (serverRows.length > 0) {
          const mapped: TransactionItem[] = serverRows.map((t: any) => {
            const ms = Number(t.createdAtMs || Date.parse(String(t.createdAt || '')) || 0);
            const dt = ms ? new Date(ms) : new Date();
            const txTypeStr =
              t.type && typeof t.type === 'string' && t.type !== 'credit' && t.type !== 'debit'
                ? t.type
                : t.txType;
            return {
              id: String(t.id || `tx_${ms}`),
              transactionId: String(t.transactionId || t.refCode || t.id),
              title: String(t.title || t.typeLabel || 'Muamala wa PapoPay'),
              subtitle: String(t.subtitle || 'PAPOWALLET • COMPLETED'),
              amount: Number(t.amount || 0),
              fee: Number(t.fee || 0),
              type: t.direction === 'credit' || t.type === 'credit' ? 'credit' : 'debit',
              txType: txTypeStr,
              typeLabel: t.typeLabel || undefined,
              category:
                txTypeStr === 'WALLET_DEPOSIT'
                  ? 'deposit'
                  : String(txTypeStr || '').includes('WITHDRAWAL')
                  ? 'withdraw'
                  : 'transfer',
              date: dt.toLocaleDateString(),
              time: dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              refCode: t.transactionId || t.refCode ? `TRX: ${t.transactionId || t.refCode}` : 'TRX: PAPO',
              status:
                t.status === 'failed'
                  ? 'failed'
                  : t.status === 'processing'
                  ? 'processing'
                  : t.status === 'pending'
                  ? 'pending'
                  : 'completed',
              sender: t.sender || undefined,
              recipient: t.recipient || undefined,
              paymentMethod: t.paymentMethod || 'PapoPay Wallet',
              externalReference: t.externalReference || null,
              meta: { createdMs: ms },
            };
          });
          setTransactions((prev) => {
            const seenKeys = new Set<string>();
            mapped.forEach((r) => {
              if (r.transactionId) seenKeys.add(r.transactionId);
              if (r.id) seenKeys.add(r.id);
            });
            return [
              ...mapped,
              ...prev.filter((p) => !seenKeys.has(p.transactionId || '') && !seenKeys.has(p.id)),
            ]
              .sort((a, b) => Number(b.meta?.createdMs || 0) - Number(a.meta?.createdMs || 0))
              .slice(0, 80);
          });
        } else if (!uidStr) {
          setTransactions([]);
        }
      } catch {
      } finally {
        setIsSyncingLinkedWallet(false);
      }
    },
    [profile?.walletBalance, waToken]
  );

  // Load Treasury settings (fees & enabled mobile money networks) & warm biometric models
  useEffect(() => {
    fetchWithRetry('/api/wallet/settings', undefined, { retries: 2, timeoutMs: 12000 })
      .then((r) => r.json())
      .then((json) => {
        if (json?.ok && json?.settings) {
          setWalletSettings(json.settings);
        }
      })
      .catch(() => {});

    triggerSwModelPrecache(false);
    prefetchFaceModels(false).catch(() => {});
  }, []);

  // Sync WhatsApp wallet ONLY when carrying a valid HMAC-signed WhatsApp token (wt)
  useEffect(() => {
    if (user?.uid) return;
    if (linkedPhone.replace(/\D/g, '').length >= 9 && waToken) {
      syncWalletFromServer(linkedPhone, undefined, waToken);
    } else {
      setBalanceTZS(0);
      setReservedBalanceTZS(0);
      setCoinsBalance(0);
      setLinkedWalletInfo(null);
      setTransactions([]);
    }
  }, [user?.uid, linkedPhone, waToken, syncWalletFromServer]);

  // Initial server wallet & PIN status sync as soon as Firebase Auth uid is available (even before users/{uid} doc exists)
  useEffect(() => {
    if (!user?.uid) return;
    const phoneCandidate = profile?.phoneNumber || profile?.phone || linkedPhone || '';
    syncWalletFromServer(phoneCandidate, user.uid);
    let cancelled = false;
    getMyBiometricStatus()
      .then((bio) => {
        if (cancelled || !bio?.ok) return;
        if (bio.hasFaceEnrolled) setIsFaceRegistered(true);
        if (bio.hasPalmEnrolled) setIsPalmRegistered(true);
        if (bio.hasPinSet) {
          serverPinSyncedRef.current = {
            uid: user.uid,
            hasPinSet: true,
            ts: Date.now(),
          };
          setHasPinSet(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.uid, profile?.phoneNumber, profile?.phone, linkedPhone, syncWalletFromServer]);

  // Live Firestore sync for logged-in user's PapoWallet, reservedBalance, username, PIN & points
  useEffect(() => {
    if (!user?.uid) return;
    const unsub = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data() as any;
        const bal = typeof d.walletBalance === 'number' ? d.walletBalance : 0;
        const parseSnapMs = (v: any): number => {
          if (typeof v === 'number' && Number.isFinite(v)) return v;
          if (v instanceof Date) return v.getTime() || 0;
          if (typeof v?.toMillis === 'function') return Number(v.toMillis()) || 0;
          if (typeof v === 'object' && v !== null) {
            const sec = Number(v.seconds ?? v._seconds);
            if (Number.isFinite(sec)) return Math.round(sec * 1000);
          }
          const parsed = Date.parse(String(v || ''));
          return Number.isFinite(parsed) ? parsed : 0;
        };
        const docUpdatedMs = Math.max(parseSnapMs(d.updatedAtMs), parseSnapMs(d.updatedAt));
        const synced = serverWalletSyncedRef.current;
        const shouldApplySnapshotBalances =
          !synced ||
          synced.uid !== user.uid ||
          (docUpdatedMs > 0 && synced.updatedAtMs > 0 && docUpdatedMs > synced.updatedAtMs);
        if (shouldApplySnapshotBalances) {
          setBalanceTZS(bal);
          setReservedBalanceTZS(typeof d.reservedBalance === 'number' ? d.reservedBalance : 0);
        }
        if (d.username) {
          setUsernameHandle(`@${String(d.username).replace(/^@+/, '')}`);
        }
        const docHasPin = Boolean(d.walletPinHash || d.walletPin || d.pin || d.hasPinSet || d.pinUpdatedAt);
        if (docHasPin) {
          serverPinSyncedRef.current = {
            uid: user.uid,
            hasPinSet: true,
            ts: Date.now(),
          };
          setHasPinSet(true);
        } else if (
          !serverPinSyncedRef.current ||
          serverPinSyncedRef.current.uid !== user.uid ||
          !serverPinSyncedRef.current.hasPinSet
        ) {
          setHasPinSet(false);
        }
        if (hasProfileFaceEnrolled(d)) setIsFaceRegistered(true);
        if (hasProfilePalmEnrolled(d)) setIsPalmRegistered(true);
        if (d.nidaNumber) setSnapshotNidaNumber(String(d.nidaNumber));
        if (
          d.walletActivated === true ||
          Number(d.activationDepositedTotalTzs || 0) >= 10500 ||
          bal >= 10500 ||
          Number(d.reservedBalance || 0) > 0
        ) {
          setSnapshotWalletActivated(true);
        }
        if (typeof d.points === 'number' && shouldApplySnapshotBalances) {
          setCoinsBalance(d.points);
        }
        const phoneToCheck = d.phoneNumber || d.phone || linkedPhone;
        syncWalletFromServer(phoneToCheck || '', user.uid);
      },
      () => {}
    );
    return () => unsub();
  }, [user?.uid, linkedPhone, syncWalletFromServer]);

  // Modals state
  const [isTopUpModalOpen, setIsTopUpModalOpen] = useState(false);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<TransactionItem | null>(null);
  const [isRegisterStudentModalOpen, setIsRegisterStudentModalOpen] = useState(false);

  // Top Up form state
  const [topUpAmount, setTopUpAmount] = useState('25000');
  const [topUpMethod, setTopUpMethod] = useState<'lipanamba' | 'snippe' | 'clickpesa' | 'mpesa' | 'tigopesa' | 'airtel' | 'halopesa' | 'card'>('lipanamba');
  const [topUpPhone, setTopUpPhone] = useState(
    profile?.phoneNumber || profile?.phone || linkedPhone || ''
  );
  const [topUpLipaRef, setTopUpLipaRef] = useState('');
  const [isProcessingTopUp, setIsProcessingTopUp] = useState(false);
  const [topUpStatusNote, setTopUpStatusNote] = useState('');

  useEffect(() => {
    const p = profile?.phoneNumber || profile?.phone || linkedPhone;
    if (p && !topUpPhone) {
      setTopUpPhone(p);
    }
  }, [profile?.phoneNumber, profile?.phone, linkedPhone]);

  // NFC & Face Payment Interactive state (100% live server-backed — no demo presets)
  const [nfcSubCategory, setNfcSubCategory] = useState<'nfc_qr' | 'face' | 'vision_checkout'>('nfc_qr');
  const [verifiedStations, setVerifiedStations] = useState<Array<{
    uid: string;
    stationCode: string;
    businessName: string;
    role: 'merchant' | 'wakala';
    location: string;
    category: string;
  }>>([]);
  const [stationsLoading, setStationsLoading] = useState(false);
  const [nfcCategoryChoice, setNfcCategoryChoice] = useState<'restaurant' | 'transport' | 'retail'>('restaurant');
  const [nfcMerchantQuery, setNfcMerchantQuery] = useState('');
  const [nfcSelectedStationCode, setNfcSelectedStationCode] = useState('');
  const [nfcMerchantNameInput, setNfcMerchantNameInput] = useState('');
  const [nfcReferenceInput, setNfcReferenceInput] = useState('');
  const [nfcAmountInput, setNfcAmountInput] = useState('');
  const [nfcPinInput, setNfcPinInput] = useState('');
  const [isWebNfcScanning, setIsWebNfcScanning] = useState(false);
  const [isFacePayModalOpen, setIsFacePayModalOpen] = useState(false);
  const [isKioskModalOpen, setIsKioskModalOpen] = useState(false);
  const [isVisionCheckoutOpen, setIsVisionCheckoutOpen] = useState(false);
  const [isWakalaModalOpen, setIsWakalaModalOpen] = useState(false);
  const [isFaceIdActive, setIsFaceIdActive] = useState(true);
  const [isFaceRegistered, setIsFaceRegistered] = useState(false);
  const [isFaceRegisterModalOpen, setIsFaceRegisterModalOpen] = useState(false);
  const [isPalmRegistered, setIsPalmRegistered] = useState(false);
  const [isPalmRegisterModalOpen, setIsPalmRegisterModalOpen] = useState(false);

  useEffect(() => {
    if (!user?.uid && !waToken) {
      setIsFaceRegistered(false);
      setIsPalmRegistered(false);
      return;
    }
    if (hasProfileFaceEnrolled(profile)) {
      setIsFaceRegistered(true);
    } else if (user?.uid) {
      try {
        const stored = localStorage.getItem('papopay_registered_face');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (
            (!parsed.uid || parsed.uid === user.uid) &&
            (parsed.isEnrolled || parsed.hasFaceEnrolled || parsed.isRegistered) &&
            !parsed.biometricDeleted
          ) {
            setIsFaceRegistered(true);
          }
        }
      } catch {}
    }
    if (hasProfilePalmEnrolled(profile)) {
      setIsPalmRegistered(true);
    } else if (user?.uid) {
      try {
        const stored = localStorage.getItem('papopay_registered_face');
        if (stored) {
          const parsed = JSON.parse(stored);
          if ((!parsed.uid || parsed.uid === user.uid) && parsed.hasPalmEnrolled && !parsed.biometricDeleted) {
            setIsPalmRegistered(true);
          }
        }
      } catch {}
    }
    const handleBioUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.uid && user?.uid && detail.uid !== user.uid) return;
      if (detail?.hasFaceEnrolled) setIsFaceRegistered(true);
      if (detail?.hasPalmEnrolled) setIsPalmRegistered(true);
    };
    window.addEventListener(BIOMETRIC_UPDATED_EVENT, handleBioUpdated);
    return () => window.removeEventListener(BIOMETRIC_UPDATED_EVENT, handleBioUpdated);
  }, [
    user?.uid,
    waToken,
    profile?.hasFaceEnrolled,
    (profile as any)?.encryptedFaceBundle,
    (profile as any)?.faceRegisteredAt,
    (profile as any)?.hasPalmEnrolled,
    (profile as any)?.encryptedPalmBundle,
    (profile as any)?.palmRegisteredAt,
    (profile as any)?.biometricDeleted,
  ]);

  const ACTIVATION_MIN_TZS = 10500;
  const isAuthenticatedSession = Boolean(user?.uid || (waToken && linkedWalletInfo?.found));
  const hasEnrolledBiometric = Boolean(
    isFaceRegistered ||
      isPalmRegistered ||
      hasProfileFaceEnrolled(profile) ||
      hasProfilePalmEnrolled(profile) ||
      linkedWalletInfo?.hasFaceEnrolled ||
      linkedWalletInfo?.hasPalmEnrolled
  );
  const activationDepositedTotal = Math.max(
    Number(linkedWalletInfo?.activationDepositedTotalTzs || 0),
    Number((profile as any)?.activationDepositedTotalTzs || 0)
  );
  const isWalletActivated = Boolean(
    linkedWalletInfo?.walletActivated ||
      snapshotWalletActivated ||
      (profile as any)?.walletActivated ||
      activationDepositedTotal >= ACTIVATION_MIN_TZS ||
      balanceTZS >= ACTIVATION_MIN_TZS ||
      reservedBalanceTZS > 0
  );
  const isWalletStateReady = !user?.uid || Boolean(profile) || Boolean(linkedWalletInfo?.found);
  const isLockedForOnboarding = isAuthenticatedSession && isWalletStateReady && (!hasEnrolledBiometric || !isWalletActivated);
  const nearbyWakalas = useMemo(
    () => verifiedStations.filter((st) => st.role === 'wakala'),
    [verifiedStations]
  );

  const prevLockedOnboardingRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!isWalletStateReady || !isAuthenticatedSession) {
      prevLockedOnboardingRef.current = null;
      return;
    }
    if (prevLockedOnboardingRef.current === true && !isLockedForOnboarding) {
      toast.success('Hongera! Pochi yako ya PapoPay imewashwa na huduma zote sasa zimefunguliwa!');
      setIsTopUpModalOpen(false);
    }
    prevLockedOnboardingRef.current = isLockedForOnboarding;
  }, [isWalletStateReady, isAuthenticatedSession, isLockedForOnboarding]);

  useEffect(() => {
    if (isWalletStateReady && isAuthenticatedSession && !isWalletActivated) {
      if (Number(topUpAmount || 0) < ACTIVATION_MIN_TZS) {
        setTopUpAmount(String(ACTIVATION_MIN_TZS));
      }
    }
  }, [isWalletStateReady, isAuthenticatedSession, isWalletActivated]);

  const activatePromptHandledRef = useRef(false);
  useEffect(() => {
    const activateParam = searchParams.get('activate') === '1';
    const registerFaceParam = searchParams.get('registerFace') === '1';
    const modeParam = (searchParams.get('mode') || '').trim();
    const facePayParam = searchParams.get('facePay') === '1' || modeParam === 'face';

    if (!activateParam || registerFaceParam || facePayParam) {
      activatePromptHandledRef.current = false;
      return;
    }
    if (!isAuthenticatedSession || !isWalletStateReady || activatePromptHandledRef.current) {
      return;
    }

    activatePromptHandledRef.current = true;
    setTopUpAmount(String(ACTIVATION_MIN_TZS));
    setTopUpMethod('clickpesa');
    if (!hasEnrolledBiometric) {
      setIsFaceRegisterModalOpen(true);
    } else if (!isWalletActivated) {
      setIsTopUpModalOpen(true);
    }
  }, [searchParams, isAuthenticatedSession, isWalletStateReady, hasEnrolledBiometric, isWalletActivated]);

  const requireUnlockedWallet = (actionLabel?: string): boolean => {
    if (!isAuthenticatedSession) return true;
    if (!hasEnrolledBiometric) {
      toast.error(
        `Sajili Uso (Face ID) au Kiganja (Palm Pay) kwanza kabla ya ${actionLabel || 'kutumia huduma hii'}.`
      );
      setIsFaceRegisterModalOpen(true);
      return false;
    }
    if (!isWalletActivated) {
      toast.error(
        `Pochi imefungwa. Weka kuanzia TZS ${ACTIVATION_MIN_TZS.toLocaleString()}+ kwa USSD Push, Wakala au Lipa Namba ${PAPO_LIPA_NAMBA} kufungua ${actionLabel || 'huduma zote'}.`
      );
      setTopUpAmount((prev) =>
        Number(prev || 0) >= ACTIVATION_MIN_TZS ? prev : String(ACTIVATION_MIN_TZS)
      );
      setTopUpMethod('clickpesa');
      setIsTopUpModalOpen(true);
      return false;
    }
    return true;
  };

  // WhatsApp Assistant & Express /pay Deep-Link Checkout State
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);
  const [expressCheckoutOpen, setExpressCheckoutOpen] = useState(false);
  const [expressStep, setExpressStep] = useState<'review' | 'pin' | 'paid'>('review');
  const [expressRecipientPhone, setExpressRecipientPhone] = useState('');
  const [expressRecipientName, setExpressRecipientName] = useState('PapoPay Merchant');
  const [expressAmount, setExpressAmount] = useState<number>(0);
  const [expressRef, setExpressRef] = useState('');
  const [expressOrderId, setExpressOrderId] = useState('');
  const [expressTitle, setExpressTitle] = useState('Malipo ya PapoPay');
  const [expressPurpose, setExpressPurpose] = useState('pay_vendor');
  const [expressBuyerPhone, setExpressBuyerPhone] = useState(
    profile?.phoneNumber || profile?.phone || user?.phoneNumber || linkedPhone || ''
  );
  const [expressMethod, setExpressMethod] = useState<
    'papowallet' | 'lipanamba' | 'mpesa' | 'tigopesa' | 'airtel' | 'halopesa' | 'card'
  >('papowallet');
  const [expressLipaRef, setExpressLipaRef] = useState('');
  const [expressPin, setExpressPin] = useState('');
  const [expressSubmitting, setExpressSubmitting] = useState(false);
  const [expressError, setExpressError] = useState('');
  const [expressReceipt, setExpressReceipt] = useState<{
    referenceId: string;
    amount: number;
    merchantName: string;
    methodLabel: string;
    status: 'paid' | 'pending' | 'pending_admin_confirm';
    token?: string | null;
    cashbackPoints?: number;
    message?: string;
  } | null>(null);

  // Enhanced Payment Link Creator & WhatsApp Checkout Template State
  const [isPayLinkModalOpen, setIsPayLinkModalOpen] = useState(false);
  const [payLinkTitle, setPayLinkTitle] = useState('');
  const [payLinkAmount, setPayLinkAmount] = useState('15000');
  const [payLinkCustomerPhone, setPayLinkCustomerPhone] = useState('');
  const [payLinkCreating, setPayLinkCreating] = useState(false);
  const [createdPayLink, setCreatedPayLink] = useState<{
    refCode: string;
    checkoutUrl: string;
    title: string;
    amount: number;
    whatsappSent?: boolean;
  } | null>(null);

  useEffect(() => {
    const p = profile?.phoneNumber || profile?.phone || user?.phoneNumber || linkedPhone || '';
    if (p && !expressBuyerPhone) {
      setExpressBuyerPhone(p);
    }
  }, [profile?.phoneNumber, profile?.phone, user?.phoneNumber, linkedPhone, expressBuyerPhone]);

  useEffect(() => {
    const amountRaw = Number(searchParams.get('amount') || 0);
    const toParam = (searchParams.get('to') || '').trim();
    const nameParam = (searchParams.get('name') || '').trim();
    const refParam = (searchParams.get('ref') || '').trim();
    const orderIdParam = (searchParams.get('orderId') || '').trim();
    const titleParam = (searchParams.get('title') || '').trim();
    const purposeParam = (searchParams.get('purpose') || '').trim();
    const modeParam = (searchParams.get('mode') || '').trim();
    const facePayParam = searchParams.get('facePay') === '1' || modeParam === 'face';
    const registerFaceParam = searchParams.get('registerFace') === '1';
    const activateParam = searchParams.get('activate') === '1';
    const waPhoneParam = (searchParams.get('whatsappPhone') || searchParams.get('phone') || '').trim();

    let cancelled = false;

    if (waPhoneParam && !expressBuyerPhone) {
      setExpressBuyerPhone(waPhoneParam);
    }

    if (registerFaceParam) {
      setWhatsappFaceMeta((prev) => ({
        ...prev,
        whatsappPhone: waPhoneParam || prev.whatsappPhone,
      }));
      setIsFaceRegisterModalOpen(true);
    } else if (facePayParam) {
      const targetAmt = Number.isFinite(amountRaw) && amountRaw >= 100 ? Math.round(amountRaw) : 5000;
      const targetName = nameParam || toParam || 'PapoPay Merchant';
      const targetRef = refParam || `PPF-${Math.floor(100000 + Math.random() * 899999)}`;
      setWhatsappFaceMeta({
        active: true,
        recipientPhone: toParam,
        refCode: targetRef,
        orderId: orderIdParam,
        purpose: purposeParam || 'pay_vendor',
        whatsappPhone: waPhoneParam,
      });
      setFacePayTarget({
        amount: targetAmt,
        recipient: targetName,
        service: titleParam || `Malipo kwenda ${targetName}`,
      });
      setExpressCheckoutOpen(false);
      setIsFacePayModalOpen(true);
    } else if (
      Number.isFinite(amountRaw) &&
      amountRaw >= 100 &&
      (toParam || nameParam || refParam || modeParam === 'whatsapp')
    ) {
      setExpressAmount(Math.round(amountRaw));
      setExpressRecipientPhone(toParam);
      setExpressRecipientName(nameParam || toParam || 'PapoPay Merchant');
      setExpressRef(refParam || `PP-${Math.floor(100000 + Math.random() * 899999)}`);
      setExpressOrderId(orderIdParam);
      setExpressTitle(titleParam || `Malipo kwenda ${nameParam || toParam || 'PapoPay'}`);
      setExpressPurpose(purposeParam || 'pay_vendor');
      setExpressStep('review');
      setExpressPin('');
      setExpressError('');
      setExpressReceipt(null);
      setExpressCheckoutOpen(true);
    }

    // Resolve Enhanced Payment Link by ?ref=... (works even without ?amount= in query string)
    if (refParam) {
      fetchWithRetry(`/api/payments/payment-link/${encodeURIComponent(refParam)}`, undefined, {
        retries: 2,
        timeoutMs: 14000,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (cancelled || !data?.ok || !data?.link) return;
          const link = data.link;
          if (facePayParam && link.status !== 'paid') {
            setWhatsappFaceMeta({
              active: true,
              recipientPhone: link.merchantPhone || toParam || '',
              refCode: link.refCode || refParam,
              orderId: link.orderId || orderIdParam || '',
              purpose: link.purpose || purposeParam || 'payment_request',
              whatsappPhone: waPhoneParam,
            });
            setFacePayTarget({
              amount: Number(link.amount || amountRaw || 5000),
              recipient: link.merchantName || nameParam || 'PapoPay Merchant',
              service: link.title || titleParam || 'Malipo ya PapoPay',
            });
            setExpressCheckoutOpen(false);
            setIsFacePayModalOpen(true);
            return;
          }
          setExpressAmount(Number(link.amount || amountRaw || 0));
          setExpressRecipientPhone(link.merchantPhone || toParam || '');
          setExpressRecipientName(link.merchantName || nameParam || 'PapoPay Merchant');
          setExpressRef(link.refCode || refParam);
          setExpressOrderId(link.orderId || orderIdParam || '');
          setExpressTitle(link.title || titleParam || 'Malipo ya PapoPay');
          setExpressPurpose(link.purpose || purposeParam || 'payment_request');
          setExpressError('');
          if (link.status === 'paid') {
            setIsFacePayModalOpen(false);
            setExpressReceipt({
              referenceId: link.refCode || refParam,
              amount: Number(link.amount || 0),
              merchantName: link.merchantName || 'PapoPay Merchant',
              methodLabel: link.paidMethod || 'PapoPay',
              status: 'paid',
              message: 'Link hii ya malipo imeshalipwa tayari ✅',
            });
            setExpressStep('paid');
          } else {
            setExpressReceipt(null);
            setExpressStep('review');
          }
          setExpressCheckoutOpen(true);
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [searchParams]);

  const handleCreateEnhancedPaymentLink = async (sendToWhatsApp: boolean) => {
    if (!requireUnlockedWallet('kuunda link ya malipo')) return;
    const cleanAmt = Math.max(0, Math.round(Number(String(payLinkAmount || '0').replace(/\D/g, '')) || 0));
    if (cleanAmt < 100) {
      toast.error('Weka kiasi kuanzia TZS 100.');
      return;
    }
    const cleanTitle = payLinkTitle.trim() || 'Ombi la Malipo PapoPay';
    const merchantName = profile?.displayName || profile?.fullName || user?.displayName || 'Mteja wa PapoPay';
    const merchantPhone = profile?.phoneNumber || profile?.phone || user?.phoneNumber || linkedPhone || '';
    const custPhone = payLinkCustomerPhone.trim();

    if (sendToWhatsApp && custPhone.replace(/\D/g, '').length < 9) {
      toast.error('Weka namba ya WhatsApp ya mteja unayemtumia ombi.');
      return;
    }

    setPayLinkCreating(true);
    try {
      const authHeaders = await getAuthHeaders();
      if (sendToWhatsApp) {
        const res = await fetch('/api/payments/create-payment-link', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            title: cleanTitle,
            amount: cleanAmt,
            merchantName,
            merchantPhone,
            purpose: 'payment_request',
            sendToWhatsapp: custPhone,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          toast.error(data.error || 'Imeshindikana kutuma link kwenda WhatsApp.');
          return;
        }
        setCreatedPayLink({
          refCode: data.link?.refCode || '',
          checkoutUrl: data.link?.checkoutUrl || '',
          title: cleanTitle,
          amount: cleanAmt,
          whatsappSent: Boolean(data.whatsappDispatched),
        });
        toast.success(
          data.whatsappDispatched
            ? 'Enhanced Payment Link imeundwa na kutumwa WhatsApp!'
            : 'Enhanced Payment Link imeundwa! Nakili link hapa chini.'
        );
      } else {
        const res = await fetch('/api/payments/create-payment-link', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            title: cleanTitle,
            amount: cleanAmt,
            merchantName,
            merchantPhone,
            purpose: 'payment_request',
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          toast.error(data.error || 'Imeshindikana kuunda link ya malipo.');
          return;
        }
        setCreatedPayLink({
          refCode: data.link.refCode,
          checkoutUrl: data.link.checkoutUrl,
          title: cleanTitle,
          amount: cleanAmt,
        });
        toast.success(`Link ya malipo #${data.link.refCode} imeundwa!`);
      }
    } catch {
      toast.error('Hitilafu ya mtandao wakati wa kuunda link.');
    } finally {
      setPayLinkCreating(false);
    }
  };

  const handleExpressCheckoutSubmit = async (pinOverride?: string) => {
    const cleanPhone = expressBuyerPhone.trim();
    if (cleanPhone.replace(/\D/g, '').length < 9) {
      setExpressError('Weka namba sahihi ya simu ya mlipaji (mf. 0712345678).');
      return;
    }

    const needsPin = expressMethod === 'papowallet' || expressMethod === 'card';
    const activePin = (pinOverride ?? expressPin).trim();
    if (needsPin && !/^\d{4,6}$/.test(activePin)) {
      setExpressError('Ingiza PIN yako ya tarakimu 4 hadi 6.');
      return;
    }

    setExpressSubmitting(true);
    setExpressError('');
    try {
      const resp = await fetch('/api/payments/papopay-whatsapp-checkout', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          amount: expressAmount,
          method: expressMethod,
          buyerPhone: cleanPhone,
          payerName: profile?.displayName || profile?.fullName || user?.displayName || 'Mteja wa PapoPay',
          recipientName: expressRecipientName,
          recipientPhone: expressRecipientPhone,
          title: expressTitle,
          purpose: expressPurpose,
          orderId: expressOrderId,
          referenceId: expressRef,
          pin: needsPin ? activePin : undefined,
          transactionRef: expressMethod === 'lipanamba' ? expressLipaRef.trim() || undefined : undefined,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        setExpressError(json?.error || json?.message || 'Malipo yameshindikana. Hakiki taarifa zako.');
        setExpressSubmitting(false);
        return;
      }

      if (typeof json.newBalance === 'number' && !user?.uid) {
        setBalanceTZS(json.newBalance);
      } else if (json.status === 'paid' && !user?.uid) {
        setBalanceTZS((prev) => Math.max(0, prev - expressAmount));
      }
      if (typeof json.cashbackPoints === 'number' && !user?.uid) {
        setCoinsBalance((prev) => prev + json.cashbackPoints);
      }

      const mappedStatus: 'paid' | 'pending' | 'pending_admin_confirm' =
        json.status === 'paid'
          ? 'paid'
          : json.status === 'pending_admin_confirm'
          ? 'pending_admin_confirm'
          : 'pending';

      const newTx: TransactionItem = {
        id: `tx_wa_${Date.now()}`,
        title: `${expressTitle} (${json.merchantName || expressRecipientName})`,
        subtitle: json.token
          ? `TOKEN: ${json.token} • ${json.methodLabel || expressMethod.toUpperCase()}`
          : `${json.methodLabel || expressMethod.toUpperCase()} • ${
              mappedStatus === 'paid'
                ? 'COMPLETED'
                : mappedStatus === 'pending_admin_confirm'
                ? `INASUBIRI ADMIN (Lipa Namba ${PAPO_LIPA_NAMBA})`
                : 'PENDING USSD'
            }`,
        amount: expressAmount,
        type: 'debit',
        category: expressPurpose === 'pay_bill' ? 'bill' : 'merchant',
        date: 'Leo',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        refCode: `TRX: ${json.referenceId || expressRef}`,
        status: mappedStatus === 'paid' ? 'completed' : 'pending',
      };
      setTransactions((prev) => [newTx, ...prev]);

      setExpressReceipt({
        referenceId: json.referenceId || expressRef,
        amount: expressAmount,
        merchantName: json.merchantName || expressRecipientName,
        methodLabel: json.methodLabel || expressMethod.toUpperCase(),
        status: mappedStatus,
        token: json.token || null,
        cashbackPoints: json.cashbackPoints || 0,
        message: json.message,
      });
      setExpressStep('paid');
      toast.success(
        mappedStatus === 'paid'
          ? `TZS ${expressAmount.toLocaleString()} zimelipwa kikamilifu!`
          : mappedStatus === 'pending_admin_confirm'
          ? `Taarifa ya Lipa Namba ${PAPO_LIPA_NAMBA} imetumwa kwa Admin kuthibitishwa!`
          : 'Ombi la malipo limetumwa kwenye simu yako!'
      );
    } catch (err: any) {
      setExpressError('Hitilafu ya mtandao: ' + (err?.message || 'Jaribu tena.'));
    } finally {
      setExpressSubmitting(false);
    }
  };
  const [faceDailyLimit, setFaceDailyLimit] = useState(500000);
  const [facePayTarget, setFacePayTarget] = useState<{ amount: number; recipient: string; service: string; stationCode?: string }>({
    amount: 0,
    recipient: '',
    service: 'Malipo ya Uso (Face Pay)'
  });
  const [whatsappFaceMeta, setWhatsappFaceMeta] = useState<{
    active: boolean;
    recipientPhone: string;
    refCode: string;
    orderId: string;
    purpose: string;
    whatsappPhone: string;
  }>({
    active: false,
    recipientPhone: '',
    refCode: '',
    orderId: '',
    purpose: 'pay_vendor',
    whatsappPhone: '',
  });

  const speakVoicePrompt = (text: string) => {
    if (typeof window === 'undefined') return;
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

  const handleTriggerFacePayment = (target: { amount: number; recipient: string; service: string; stationCode?: string }) => {
    if (!requireUnlockedWallet('kulipa kwa Uso (Face Pay)')) return;
    setWhatsappFaceMeta({
      active: false,
      recipientPhone: '',
      refCode: '',
      orderId: '',
      purpose: 'pay_vendor',
      whatsappPhone: profile?.phoneNumber || profile?.phone || '',
    });
    setFacePayTarget(target);
    setIsFacePayModalOpen(true);
  };
  const [isNfcPayingRestaurant, setIsNfcPayingRestaurant] = useState(false);
  const [isNfcWithdrawing, setIsNfcWithdrawing] = useState(false);
  const [isNfcDepositing, setIsNfcDepositing] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('50000');
  const [withdrawPhone, setWithdrawPhone] = useState(profile?.phoneNumber || profile?.phone || '');
  const [withdrawMode, setWithdrawMode] = useState<'mobile_money' | 'wakala'>('mobile_money');
  const [withdrawNetwork, setWithdrawNetwork] = useState<'MPESA' | 'TIGO' | 'AIRTEL' | 'HALOPESA'>('MPESA');
  const [withdrawPin, setWithdrawPin] = useState('');
  const [isMobileWithdrawing, setIsMobileWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [selectedAgent, setSelectedAgent] = useState('');
  const [stationCodeInput, setStationCodeInput] = useState('');
  const [stationOperationType, setStationOperationType] = useState<'wakala_withdraw' | 'merchant_pay'>('wakala_withdraw');
  const [stationPinInput, setStationPinInput] = useState('');
  const [qrScanTarget, setQrScanTarget] = useState<'station_withdraw' | 'merchant_nfc' | null>(null);
  const [pendingPinAction, setPendingPinAction] = useState<{
    title: string;
    subtitle: string;
    actionLabel: string;
    onConfirm: (pin: string) => Promise<void>;
  } | null>(null);
  const [pendingPinInput, setPendingPinInput] = useState('');
  const [pendingPinBusy, setPendingPinBusy] = useState(false);

  // Transfer & P2P State ("Send Money to PapoPay User")
  const [transferRecipient, setTransferRecipient] = useState('');
  const [lookupResult, setLookupResult] = useState<VerifiedRecipientCard | null>(null);
  const [isLookingUpRecipient, setIsLookingUpRecipient] = useState(false);
  const [transferAmount, setTransferAmount] = useState('10000');
  const [transferNote, setTransferNote] = useState('');
  const [transferPin, setTransferPin] = useState('');
  const [transferError, setTransferError] = useState<string | null>(null);
  const [isTransferring, setIsTransferring] = useState(false);

  // Split Fare Calculator state
  const [splitTotal, setSplitTotal] = useState('12000');
  const [splitPeople, setSplitPeople] = useState('4');

  // LUKU, Bills (DAWASA / King'amuzi) & Vocha Unified State
  const [savedBillAccounts, setSavedBillAccounts] = useState<Array<{ label: string; kind: 'luku' | 'dawasa' | 'tv' | 'vocha'; account: string }>>(() => {
    try {
      const raw = localStorage.getItem('papopay_saved_bills');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [
      { label: '⚡ Mita Nyumbani', kind: 'luku', account: '14285930219' },
      { label: '💧 Maji DAWASA', kind: 'dawasa', account: 'DW-4409128' },
      { label: '📺 AzamTV', kind: 'tv', account: '402918374' },
    ];
  });
  const saveBillAccountToMemory = (kind: 'luku' | 'dawasa' | 'tv' | 'vocha', account: string, label: string) => {
    const clean = account.trim();
    if (!clean) return;
    setSavedBillAccounts((prev) => {
      const next = [
        { label, kind, account: clean },
        ...prev.filter((item) => !(item.kind === kind && item.account === clean)),
      ].slice(0, 6);
      try {
        localStorage.setItem('papopay_saved_bills', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const [lukuMeter, setLukuMeter] = useState('14285930219');
  const [lukuAmount, setLukuAmount] = useState('20000');
  const [generatedLukuToken, setGeneratedLukuToken] = useState<string | null>(null);
  const [isBuyingLuku, setIsBuyingLuku] = useState(false);

  const [utilityProvider, setUtilityProvider] = useState<'DAWASA' | 'AzamTV' | 'DStv' | 'StarTimes'>('DAWASA');
  const [utilityAccount, setUtilityAccount] = useState('DW-4409128');
  const [utilityAmount, setUtilityAmount] = useState('15000');
  const [isPayingUtility, setIsPayingUtility] = useState(false);
  const [lastUtilityReceipt, setLastUtilityReceipt] = useState<TransactionItem | null>(null);

  const [vochaNetwork, setVochaNetwork] = useState<'Vodacom' | 'Tigo' | 'Airtel' | 'Halotel'>('Vodacom');
  const [vochaPhone, setVochaPhone] = useState(profile?.phoneNumber || profile?.phone || '0754123456');
  const [vochaAmount, setVochaAmount] = useState('2000');
  const [isBuyingVocha, setIsBuyingVocha] = useState(false);
  const [lastVochaMsg, setLastVochaMsg] = useState<string | null>(null);

  // One-time Papo Hero voice handoff prefill (PIN/Face ID always stays manual)
  const voicePayPrefillRef = useRef(false);
  useEffect(() => {
    if (voicePayPrefillRef.current) return;
    const billType = (searchParams.get('voiceBillType') || '').toLowerCase();
    const vRecipient = (searchParams.get('voiceRecipient') || '').trim();
    const vAmount = (searchParams.get('voiceAmount') || '').replace(/[^\d]/g, '');
    const vNote = (searchParams.get('voiceNote') || '').trim();
    if (!billType && !vRecipient && !vAmount) return;

    voicePayPrefillRef.current = true;
    if (billType === 'transfer' || (!billType && vRecipient)) {
      selectSection('transfer_exchange');
      if (vRecipient) setTransferRecipient(vRecipient);
      if (vAmount) setTransferAmount(vAmount);
      if (vNote) setTransferNote(vNote);
      toast.success('Nimejaza taarifa za kutuma pesa kutoka kwa Papo Hero! Weka PIN kuthibitisha.');
    } else if (billType === 'luku') {
      selectSection('mobile_recharge');
      if (vRecipient) setLukuMeter(vRecipient);
      if (vAmount) setLukuAmount(vAmount);
      toast.success('Nimejaza malipo ya LUKU kutoka kwa Papo Hero! Thibitisha kukamilisha.');
    } else if (billType === 'dawasa') {
      selectSection('mobile_recharge');
      setUtilityProvider('DAWASA');
      if (vRecipient) setUtilityAccount(vRecipient);
      if (vAmount) setUtilityAmount(vAmount);
      toast.success('Nimejaza bili ya maji DAWASA kutoka kwa Papo Hero! Thibitisha kukamilisha.');
    } else if (billType === 'tv') {
      selectSection('mobile_recharge');
      const lower = vRecipient.toLowerCase();
      if (lower.includes('dstv')) setUtilityProvider('DStv');
      else if (lower.includes('startimes')) setUtilityProvider('StarTimes');
      else setUtilityProvider('AzamTV');
      if (vRecipient && !['azamtv', 'dstv', 'startimes'].includes(lower)) {
        setUtilityAccount(vRecipient);
      }
      if (vAmount) setUtilityAmount(vAmount);
      toast.success('Nimejaza malipo ya king’amuzi kutoka kwa Papo Hero!');
    } else if (billType === 'vocha') {
      selectSection('mobile_recharge');
      if (vRecipient) setVochaPhone(vRecipient);
      if (vAmount) setVochaAmount(vAmount);
      toast.success('Nimejaza ununuzi wa vocha kutoka kwa Papo Hero!');
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('voiceBillType');
    nextParams.delete('voiceRecipient');
    nextParams.delete('voiceAmount');
    nextParams.delete('voiceNote');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  // Virtual Card State (hydrated per user from /api/wallet/virtual-card)
  const [virtualCard, setVirtualCard] = useState<{
    last4: string;
    maskedPan: string;
    expiry: string;
    cvv: string;
    cardHolder: string;
    isFrozen: boolean;
    dailyLimit: number;
    status: string;
  } | null>(null);
  const [virtualCardBusy, setVirtualCardBusy] = useState(false);
  const [isCardFrozen, setIsCardFrozen] = useState(false);
  const [showCardCvv, setShowCardCvv] = useState(false);
  const [cardDailyLimit, setCardDailyLimit] = useState(500000);

  // Student Smart Cards State (server-persisted via /api/wallet/student-cards)
  const [studentCards, setStudentCards] = useState<StudentCard[]>([]);
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentSchool, setNewStudentSchool] = useState('');
  const [newStudentLimit, setNewStudentLimit] = useState('2000');
  const [isSavingStudentCard, setIsSavingStudentCard] = useState(false);
  const [toppingUpCardId, setToppingUpCardId] = useState<string | null>(null);

  const loadVirtualAndStudentCards = React.useCallback(async () => {
    if (!user?.uid && !waToken) {
      setVirtualCard(null);
      setStudentCards([]);
      setVerifiedStations([]);
      return;
    }
    setStationsLoading(true);
    try {
      const headers = await getAuthHeaders({}, false);
      const waQs = !headers.Authorization && waToken && (linkedPhone || profile?.phoneNumber || profile?.phone)
        ? `?phone=${encodeURIComponent(String(linkedPhone || profile?.phoneNumber || profile?.phone || ''))}&waToken=${encodeURIComponent(waToken)}`
        : '';
      const stationReq = (headers.Authorization || waQs)
        ? fetchWithRetry(
            `/api/wallet/stations${waQs}`,
            headers.Authorization ? { headers } : undefined,
            { retries: 2, timeoutMs: 12000 }
          )
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null);

      if (!headers.Authorization) {
        const stRes = await stationReq;
        if (stRes?.ok && Array.isArray(stRes.stations)) {
          setVerifiedStations(stRes.stations);
        }
        return;
      }
      const [vcRes, scRes, stRes] = await Promise.all([
        fetchWithRetry('/api/wallet/virtual-card', { headers }, { retries: 2, timeoutMs: 12000 })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetchWithRetry('/api/wallet/student-cards', { headers }, { retries: 2, timeoutMs: 12000 })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        stationReq,
      ]);
      if (vcRes?.ok && vcRes.card) {
        setVirtualCard(vcRes.card);
        setIsCardFrozen(Boolean(vcRes.card.isFrozen));
        setCardDailyLimit(Number(vcRes.card.dailyLimit || 500000));
      }
      if (scRes?.ok && Array.isArray(scRes.cards)) {
        setStudentCards(scRes.cards);
      }
      if (stRes?.ok && Array.isArray(stRes.stations)) {
        setVerifiedStations(stRes.stations);
      }
    } catch {} finally {
      setStationsLoading(false);
    }
  }, [user?.uid, waToken, linkedPhone]);

  useEffect(() => {
    loadVirtualAndStudentCards();
  }, [loadVirtualAndStudentCards]);

  // Transactions State (live Firestore & server ledger only; no fake hardcoded demo history)
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);

  // Subscribe to live Firestore payment & wallet_transactions history for current user
  useEffect(() => {
    if (!user?.uid) return;

    const mergeIncomingRows = (rows: TransactionItem[]) => {
      if (rows.length === 0) return;
      setTransactions((prev) => {
        const seenKeys = new Set<string>();
        rows.forEach((r) => {
          if (r.transactionId) seenKeys.add(r.transactionId);
          if (r.id) seenKeys.add(r.id);
        });
        return [
          ...rows,
          ...prev.filter((p) => !seenKeys.has(p.transactionId || '') && !seenKeys.has(p.id)),
        ]
          .sort((a, b) => Number(b.meta?.createdMs || 0) - Number(a.meta?.createdMs || 0))
          .slice(0, 80);
      });
    };

    const qPayments = query(collection(db, 'payments'), where('uid', '==', user.uid), limit(50));
    const unsubPayments = onSnapshot(
      qPayments,
      (snap) => {
        if (snap.empty) return;
        const dbRows: TransactionItem[] = snap.docs
          .map((d) => {
            const p = d.data() as any;
            const createdMs =
              Number(p.createdAtMs || 0) ||
              (typeof p.createdAt?.toMillis === 'function' ? p.createdAt.toMillis() : Date.parse(String(p.createdAt || '')) || 0);
            const dt = createdMs ? new Date(createdMs) : new Date();
            const isCredit = p.operation === 'deposit' || p.type === 'credit';
            return {
              id: d.id,
              transactionId: String(p.txId || p.refCode || d.id),
              title: p.title || (p.operation === 'deposit' ? 'Weka Pesa kwa Wakala' : 'Muamala wa PapoPay'),
              subtitle: p.subtitle || (p.wakalaCode ? `WAKALA ${p.wakalaCode}` : 'PAPOWALLET • COMPLETED'),
              amount: Number(p.amount || 0),
              fee: Number(p.fee || 0),
              type: isCredit ? 'credit' : 'debit',
              txType: p.txType || (p.operation === 'deposit' ? 'WALLET_DEPOSIT' : p.operation === 'withdraw' ? 'WALLET_WITHDRAWAL' : undefined),
              typeLabel: p.typeLabel || undefined,
              category: p.category || (isCredit ? 'deposit' : 'withdraw'),
              date: dt.toLocaleDateString(),
              time: dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              refCode: p.refCode || p.txId ? `TRX: ${p.refCode || p.txId}` : `TRX: ${d.id.slice(-8).toUpperCase()}`,
              status: p.status === 'pending' ? 'pending' : p.status === 'failed' ? 'failed' : 'completed',
              meta: { createdMs },
            } as TransactionItem;
          })
          .sort((a, b) => Number(b.meta?.createdMs || 0) - Number(a.meta?.createdMs || 0));
        mergeIncomingRows(dbRows);
      },
      () => {}
    );

    const qLedger = query(collection(db, 'wallet_transactions'), where('ownerUid', '==', user.uid), limit(50));
    const unsubLedger = onSnapshot(
      qLedger,
      (snap) => {
        if (snap.empty) return;
        const dbRows: TransactionItem[] = snap.docs
          .map((d) => {
            const p = d.data() as any;
            const createdMs =
              Number(p.createdAtMs || 0) ||
              (typeof p.createdAt?.toMillis === 'function' ? p.createdAt.toMillis() : Date.parse(String(p.createdAt || '')) || 0);
            const dt = createdMs ? new Date(createdMs) : new Date();
            const isCredit = p.direction === 'credit' || p.type === 'credit';
            return {
              id: d.id,
              transactionId: String(p.transactionId || p.refCode || d.id),
              title: p.title || p.typeLabel || 'Muamala wa PapoPay',
              subtitle: p.subtitle || 'PAPOWALLET • COMPLETED',
              amount: Number(p.amount || 0),
              fee: Number(p.fee || 0),
              type: isCredit ? 'credit' : 'debit',
              txType: p.type || p.txType,
              typeLabel: p.typeLabel || undefined,
              category:
                p.type === 'WALLET_DEPOSIT'
                  ? 'deposit'
                  : String(p.type || '').includes('WITHDRAWAL')
                  ? 'withdraw'
                  : 'transfer',
              date: dt.toLocaleDateString(),
              time: dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              refCode: p.transactionId || p.refCode ? `TRX: ${p.transactionId || p.refCode}` : `TRX: ${d.id.slice(-8).toUpperCase()}`,
              status:
                p.status === 'failed'
                  ? 'failed'
                  : p.status === 'processing'
                  ? 'processing'
                  : p.status === 'pending'
                  ? 'pending'
                  : 'completed',
              sender: p.sender || undefined,
              recipient: p.recipient || undefined,
              paymentMethod: p.paymentMethod || 'PapoPay Wallet',
              externalReference: p.externalReference || null,
              meta: { createdMs },
            } as TransactionItem;
          })
          .sort((a, b) => Number(b.meta?.createdMs || 0) - Number(a.meta?.createdMs || 0));
        mergeIncomingRows(dbRows);
      },
      () => {}
    );

    return () => {
      unsubPayments();
      unsubLedger();
    };
  }, [user?.uid]);

  const toggleMenu = (menuKey: string) => {
    setExpandedMenus(prev => ({
      ...prev,
      [menuKey]: !prev[menuKey]
    }));
  };

  // Currency Converter helper
  const formatAmount = (amtTZS: number) => {
    if (currency === 'USD') {
      const inUSD = (amtTZS / 2600).toFixed(2);
      return `$${Number(inUSD).toLocaleString()}`;
    }
    return `TZS ${amtTZS.toLocaleString()}`;
  };

  // Top Up Handler via ClickPesa USSD Push, Lipa Namba 5656565 (Admin Confirm), or Mongike USSD Push
  const handleExecuteTopUp = async () => {
    const val = Math.round(Number(topUpAmount));
    const cleanPhone = (
      topUpPhone.trim() ||
      linkedWalletInfo?.phone ||
      profile?.phoneNumber ||
      profile?.phone ||
      linkedPhone ||
      ''
    ).trim();
    const minAllowed = isAuthenticatedSession && !isWalletActivated ? ACTIVATION_MIN_TZS : 500;
    if (!val || val < minAllowed) {
      toast.error(
        minAllowed >= ACTIVATION_MIN_TZS
          ? `Kiwango cha chini cha kuwasha pochi mpya ni TZS ${ACTIVATION_MIN_TZS.toLocaleString()}.`
          : 'Tafadhali ingiza kiasi sahihi kuanzia TZS 500.'
      );
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 9) {
      toast.error('Tafadhali weka namba sahihi ya simu ya Tanzania (mf. 0712345678).');
      return;
    }

    if (topUpMethod === 'snippe' || topUpMethod === 'clickpesa') {
      const isSnippe = topUpMethod === 'snippe';
      const providerName = isSnippe ? 'Snippe' : 'ClickPesa';
      setIsProcessingTopUp(true);
      setTopUpStatusNote(`Inaanzisha ombi la ${providerName} USSD Push kwenye simu yako...`);
      try {
        const headers = await getAuthHeaders();
        const resp = await fetchWithRetry(
          '/api/wallet/deposit',
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              phoneNumber: cleanPhone,
              waToken: waToken || undefined,
              amount: val,
              method: isSnippe ? 'snippe_ussd' : 'clickpesa_ussd',
            }),
          },
          { retries: 0, timeoutMs: 18000 }
        );
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok || !json?.ok) {
          setIsProcessingTopUp(false);
          setTopUpStatusNote('');
          toast.error(json?.error || `Imeshindikana kuanzisha malipo ya ${providerName}.`);
          return;
        }

        const refCode = String(json.refCode || '');
        const fellBackToLipa =
          json.method === 'lipanamba' ||
          (isSnippe ? json.snippeConfigured === false : json.clickpesaConfigured === false);

        if (fellBackToLipa) {
          setTopUpStatusNote(
            `${providerName} haijaunganishwa bado — lipa TZS ${Number(json.totalPayable || val).toLocaleString()} kwa Lipa Namba ${PAPO_LIPA_NAMBA} (#${refCode}).`
          );
          toast.info(`Tumia Lipa Namba ${PAPO_LIPA_NAMBA} (#${refCode}) wakati Admin anasubiri uthibitisho.`);
        } else {
          setTopUpStatusNote(
            json.message || `USSD Push ya ${providerName} imetumwa! Ingiza PIN kwenye simu yako kukamilisha.`
          );
          toast.info(`USSD Push ya ${providerName} imetumwa kwenye simu yako! Ingiza PIN.`);
        }

        const targetDoc = fellBackToLipa
          ? doc(db, 'orders', refCode)
          : doc(db, 'wallet_deposits', refCode);

        let unsubWatch: (() => void) | null = null;
        const timeoutHandle = window.setTimeout(() => {
          if (unsubWatch) unsubWatch();
          setIsProcessingTopUp(false);
          setTopUpStatusNote('');
        }, 120000);

        unsubWatch = onSnapshot(
          targetDoc,
          (snap) => {
            if (!snap.exists()) return;
            const d = snap.data() as any;
            const isSettled = fellBackToLipa
              ? String(d.paymentStatus || '').toLowerCase() === 'paid'
              : String(d.status || '').toLowerCase() === 'completed';
            if (isSettled) {
              window.clearTimeout(timeoutHandle);
              if (unsubWatch) unsubWatch();
              if (!user?.uid && waToken) {
                const cleanDigits = cleanPhone.replace(/\D/g, '');
                if (cleanDigits.length >= 9) {
                  syncWalletFromServer(`+255${cleanDigits.slice(-9)}`, undefined, waToken);
                }
              } else if (user?.uid) {
                syncWalletFromServer(cleanPhone, user.uid);
              }
              if (val >= ACTIVATION_MIN_TZS) {
                setSnapshotWalletActivated(true);
              }
              setIsProcessingTopUp(false);
              setTopUpStatusNote('');
              setIsTopUpModalOpen(false);
              toast.success(`🎉 TZS ${val.toLocaleString()} zimewekwa kwenye PapoWallet yako!`);
            } else if (!fellBackToLipa && String(d.status || '').toLowerCase() === 'failed') {
              window.clearTimeout(timeoutHandle);
              if (unsubWatch) unsubWatch();
              setIsProcessingTopUp(false);
              setTopUpStatusNote('');
              toast.error(`Malipo ya ${providerName} hayakukamilika. Jaribu tena au tumia Wakala/Lipa Namba.`);
            }
          },
          () => {}
        );
      } catch (err: any) {
        setIsProcessingTopUp(false);
        setTopUpStatusNote('');
        toast.error(formatNetworkErrorSw(err));
      }
      return;
    }

    const isLipaNamba = topUpMethod === 'lipanamba';
    const cleanLipaRef = topUpLipaRef.trim();
    const depositCode = `WT-${Math.floor(1000 + Math.random() * 9000)}`;

    setIsProcessingTopUp(true);
    setTopUpStatusNote(
      isLipaNamba
        ? `Inatuma taarifa ya Lipa Namba ${PAPO_LIPA_NAMBA} kwa Admin kuthibitisha...`
        : 'Inatuma ombi la Mongike USSD Push kwenye simu yako...'
    );

    try {
      const orderRef = await addDoc(collection(db, 'orders'), {
        bookingCode: depositCode,
        customerId: user?.uid || `web-${cleanPhone.replace(/\D/g, '')}`,
        payerUid: user?.uid || null,
        customerName: profile?.displayName || profile?.fullName || user?.displayName || 'Mteja wa PapoPay',
        customerPhone: cleanPhone,
        vendorId: 'papopay-wallet',
        vendorName: 'PapoWallet Deposit',
        service: 'PapoWallet TopUp',
        orderType: 'wallet_topup',
        paymentPurpose: 'wallet_topup',
        paymentMethod: isLipaNamba ? 'lipanamba' : topUpMethod === 'card' ? 'mongike' : topUpMethod,
        paymentMethodLabel: isLipaNamba
          ? `Lipa Namba ${PAPO_LIPA_NAMBA} (${PAPO_LIPA_NAMBA_NAME})`
          : `Mongike (${topUpMethod.toUpperCase()})`,
        ...(isLipaNamba
          ? {
              lipaNambaNumber: PAPO_LIPA_NAMBA,
              lipaNambaName: PAPO_LIPA_NAMBA_NAME,
              lipaNambaRef: cleanLipaRef || null,
              customerReportedPaid: true,
              paymentPushStatus: 'awaiting_admin_confirm',
              skipAutoMongikePush: true,
            }
          : {}),
        paymentStatus: 'pending',
        status: 'pending',
        totalAmount: val,
        subtotal: val,
        items: [{ name: 'Weka Pesa PapoWallet', price: val, quantity: 1 }],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (isLipaNamba) {
        await addDoc(collection(db, 'notifications'), {
          type: 'lipa_namba_confirm',
          title: `Lipa Namba ${PAPO_LIPA_NAMBA}: TZS ${val.toLocaleString()} (#${depositCode})`,
          message: `${profile?.displayName || cleanPhone} ametuma taarifa za kuweka TZS ${val.toLocaleString()}/= kupitia Lipa Namba ${PAPO_LIPA_NAMBA}.${cleanLipaRef ? ` Kumbukumbu: ${cleanLipaRef}` : ''}`,
          orderId: orderRef.id,
          bookingCode: depositCode,
          amount: val,
          customerPhone: cleanPhone,
          lipaNambaRef: cleanLipaRef || null,
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});

        setTopUpStatusNote(
          `Taarifa #${depositCode} imetumwa! Inasubiri Admin athibitishe malipo ya Lipa Namba ${PAPO_LIPA_NAMBA}...`
        );
        toast.info(`Taarifa #${depositCode} imepokelewa! Admin anathibitisha malipo yako.`);
      } else {
        const resp = await fetch('/api/payments/initiate', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            order_id: orderRef.id,
            amount: val,
            buyer_phone: cleanPhone,
            fee_payer: 'CUSTOMER',
            collection: 'orders',
          }),
        });
        const json = await resp.json().catch(() => ({}));

        if (!resp.ok || json.status === 'error') {
          setIsProcessingTopUp(false);
          setTopUpStatusNote('');
          toast.error(json?.message || 'Mongike imekataa ombi la malipo. Tumia Lipa Namba 5656565 au Wakala.');
          return;
        }

        setTopUpStatusNote(
          json.sandbox
            ? 'Ombi la majaribio (Sandbox) limetumwa! Inasubiri uthibitisho wa malipo...'
            : 'USSD Push imetumwa! Ingiza PIN kwenye simu yako kukamilisha.'
        );
        toast.info('Ombi la malipo limetumwa kwenye simu yako! Ingiza PIN kukamilisha.');
      }

      let unsubWatch: (() => void) | null = null;
      const timeoutHandle = window.setTimeout(() => {
        if (unsubWatch) unsubWatch();
        setIsProcessingTopUp(false);
        setTopUpStatusNote('');
      }, isLipaNamba ? 180000 : 90000);

      unsubWatch = onSnapshot(
        doc(db, 'orders', orderRef.id),
        (snap) => {
          if (!snap.exists()) return;
          const d = snap.data() as any;
          if (String(d.paymentStatus || '').toLowerCase() === 'paid') {
            window.clearTimeout(timeoutHandle);
            if (unsubWatch) unsubWatch();
            if (!user?.uid && waToken) {
              const cleanDigits = cleanPhone.replace(/\D/g, '');
              if (cleanDigits.length >= 9) {
                const canonical = `+255${cleanDigits.slice(-9)}`;
                syncWalletFromServer(canonical, undefined, waToken);
              }
            } else if (user?.uid) {
              syncWalletFromServer(cleanPhone, user.uid);
            }
            if (val >= ACTIVATION_MIN_TZS) {
              setSnapshotWalletActivated(true);
            }
            setIsProcessingTopUp(false);
            setTopUpStatusNote('');
            setTopUpLipaRef('');
            setIsTopUpModalOpen(false);
            toast.success(
              isLipaNamba
                ? `🎉 TZS ${val.toLocaleString()} zimeongezwa baada ya uthibitisho wa Lipa Namba ${PAPO_LIPA_NAMBA}!`
                : `🎉 TZS ${val.toLocaleString()} zimewekwa kwenye PapoWallet yako kupitia Mongike!`
            );
          }
        },
        () => {}
      );
    } catch (err: any) {
      setIsProcessingTopUp(false);
      setTopUpStatusNote('');
      toast.error('Hitilafu ya mtandao: ' + (err?.message || 'Jaribu tena.'));
    }
  };

  const mapServerTxToItem = (t: any, fallbackTitle: string): TransactionItem => {
    const dt = t?.createdAtMs ? new Date(Number(t.createdAtMs)) : new Date();
    return {
      id: String(t?.id || t?.txId || `tx_${Date.now()}`),
      transactionId: String(t?.transactionId || t?.refCode || t?.id || ''),
      title: String(t?.title || fallbackTitle),
      subtitle: String(t?.subtitle || 'PAPOWALLET • COMPLETED'),
      amount: Number(t?.amount || 0),
      fee: Number(t?.fee || 0),
      type: t?.direction === 'credit' ? 'credit' : 'debit',
      txType: t?.type,
      typeLabel: t?.typeLabel,
      category: t?.category || 'transfer',
      date: 'Leo',
      time: dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      refCode: `TRX: ${String(t?.refCode || t?.transactionId || t?.id || '')}`,
      status: 'completed',
      paymentMethod: t?.paymentMethod || 'PapoPay Wallet',
      meta: { createdMs: Number(t?.createdAtMs || Date.now()) },
    };
  };

  // Restaurant / Transit / Retail NFC Tap Handler (Server-Backed)
  const handleNfcRestaurantPay = async (
    restaurantName: string,
    tableNumber: string,
    itemsDesc: string,
    amount: number,
    nfcCategory: 'restaurant' | 'transport' | 'retail' = 'restaurant',
    pinOverride?: string
  ) => {
    if (!requireUnlockedWallet('kulipa kwa NFC')) return;
    if (!user?.uid && !waToken) {
      toast.error('Tafadhali ingia kwenye akaunti yako ya PapoPay kwanza.');
      return;
    }
    if (balanceTZS < amount) {
      toast.error(`Salio lako halitoshi (Una TZS ${balanceTZS.toLocaleString()}).`);
      setIsTopUpModalOpen(true);
      return;
    }
    if (hasPinSet && amount >= 20000 && !pinOverride) {
      setPendingPinInput('');
      setPendingPinAction({
        title: `Thibitisha Malipo ya NFC (${restaurantName})`,
        subtitle: `Weka PIN yako kuidhinisha malipo ya TZS ${amount.toLocaleString()} (${tableNumber}).`,
        actionLabel: `Lipa TZS ${amount.toLocaleString()}`,
        onConfirm: async (pin) => {
          await handleNfcRestaurantPay(restaurantName, tableNumber, itemsDesc, amount, nfcCategory, pin);
        },
      });
      return;
    }

    setIsNfcPayingRestaurant(true);
    try {
      const nfcSig = `${restaurantName}:${tableNumber}:${amount}:${nfcCategory}`;
      const txId = getStableAttemptTxId(pendingNfcTxIdRef, nfcSig, 'PAPONFC');
      const headers = await getAuthHeaders();
      const senderPhone = linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || linkedPhone || '';
      const resp = await fetch('/api/wallet/nfc-pay', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          txId,
          merchantName: restaurantName,
          description: `${tableNumber} • ${itemsDesc}`,
          category: nfcCategory,
          amount,
          pin: pinOverride || undefined,
          phone: senderPhone || undefined,
          waToken: waToken || undefined,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        if ((json?.code === 'INVALID_PIN' || json?.code === 'PIN_NOT_SET') && !pinOverride) {
          setPendingPinInput('');
          setPendingPinAction({
            title: `Thibitisha Malipo ya NFC (${restaurantName})`,
            subtitle: `Weka PIN yako kuidhinisha malipo ya TZS ${amount.toLocaleString()}.`,
            actionLabel: `Lipa TZS ${amount.toLocaleString()}`,
            onConfirm: async (pin) => {
              await handleNfcRestaurantPay(restaurantName, tableNumber, itemsDesc, amount, nfcCategory, pin);
            },
          });
          return;
        }
        toast.error(json?.error || 'Imeshindikana kukamilisha malipo ya NFC.');
        return;
      }

      pendingNfcTxIdRef.current = null;
      if (typeof json.newBalance === 'number') setBalanceTZS(json.newBalance);
      if (typeof json.newPoints === 'number') setCoinsBalance(json.newPoints);

      const newTx = mapServerTxToItem(
        json.txRecord || {
          id: json.txId,
          transactionId: json.txId,
          title: `Malipo ya NFC (${restaurantName})`,
          subtitle: `${tableNumber} • ${itemsDesc}`,
          amount,
          category: nfcCategory,
        },
        `Malipo ya NFC (${restaurantName})`
      );
      setTransactions((prev) => [newTx, ...prev.filter((p) => p.id !== newTx.id)]);
      setSelectedReceipt(newTx);
      setIsReceiptModalOpen(true);
      toast.success(json.message || `Malipo ya TZS ${amount.toLocaleString()} yamekamilika!`);
    } catch (err: any) {
      toast.error(err?.message || 'Hitilafu ya mtandao wakati wa kulipa NFC.');
    } finally {
      setIsNfcPayingRestaurant(false);
    }
  };

  const handleStartWebNfcScan = async () => {
    const NdefCtor = (window as any)?.NDEFReader;
    if (!NdefCtor) {
      toast.info('Kifaa/kivinjari hiki hakiauni Web NFC (mfano iPhone Safari). Tumia "Skani QR" au chagua kituo hapo chini.');
      setQrScanTarget('merchant_nfc');
      return;
    }
    setIsWebNfcScanning(true);
    try {
      const reader = new NdefCtor();
      await reader.scan();
      toast.info('Sogeza simu yako karibu na stika au kadi ya NFC ya PapoPay...');
      reader.onreading = (event: any) => {
        try {
          const records = event?.message?.records || [];
          let decoded = '';
          for (const rec of records) {
            if (rec.data) {
              decoded += new TextDecoder().decode(rec.data) + ' ';
            }
          }
          const text = decoded.trim();
          if (text) {
            try {
              const parsed = JSON.parse(text);
              if (parsed.stationCode) setNfcSelectedStationCode(String(parsed.stationCode).toUpperCase());
              if (parsed.merchantName || parsed.businessName) setNfcMerchantNameInput(String(parsed.merchantName || parsed.businessName));
              if (parsed.amount) setNfcAmountInput(String(parsed.amount));
              if (parsed.reference || parsed.table) setNfcReferenceInput(String(parsed.reference || parsed.table));
            } catch {
              const upper = text.toUpperCase();
              const matched = verifiedStations.find((s) => upper.includes(s.stationCode));
              if (matched) {
                setNfcSelectedStationCode(matched.stationCode);
                setNfcMerchantNameInput(matched.businessName);
              } else {
                setNfcSelectedStationCode(upper.slice(0, 40));
              }
            }
            toast.success('Stika ya NFC imesomwa! Hakikisha kiasi na PIN kisha uthibitishe.');
          }
        } catch {}
        setIsWebNfcScanning(false);
      };
      reader.onreadingerror = () => {
        setIsWebNfcScanning(false);
        toast.error('Imeshindikana kusoma stika ya NFC. Jaribu tena.');
      };
    } catch (err: any) {
      setIsWebNfcScanning(false);
      toast.error(err?.message || 'Ruhusa ya NFC imekataliwa au kifaa hakiauni NFC.');
    }
  };

  const handleWriteCustomerNfcTag = async () => {
    if (!requireUnlockedWallet('kuandika kadi ya NFC')) return;
    const wId = String(linkedWalletInfo?.walletId || profile?.walletId || user?.uid || '').trim();
    if (!wId) {
      toast.error('Wallet ID haijapatikana bado. Tafadhali subiri sekunde chache.');
      return;
    }
    const payload = `papopay://pay?wallet=${encodeURIComponent(wId)}`;
    const NdefCtor = (window as any)?.NDEFReader;
    if (!NdefCtor) {
      navigator.clipboard?.writeText(wId).catch(() => {});
      toast.info(`Simu/kivinjari hiki hakiauni kuandika stika ya NFC moja kwa moja — onyesha QR yako hapo juu au tumia Wallet ID (${wId}) iliyonakiliwa.`);
      return;
    }
    try {
      const ndef = new NdefCtor();
      toast.info('Gusa kadi au stika tupu ya NFC nyuma ya simu yako kuiunganisha na PapoWallet...');
      await ndef.write({
        records: [{ recordType: 'url', data: payload }],
      });
      toast.success(`Kadi ya NFCPay imeandikwa kikamilifu (${wId})! Sasa itumie kugusa kwenye Merchant POS.`);
    } catch (err: any) {
      toast.warning(err?.message || `Imeshindikana kuandika kadi ya NFC. Tumia Wallet ID (${wId}) au QR Pass dukani.`);
    }
  };

  const handleSubmitLiveNfcOrStationPayment = async (pinOverride?: string) => {
    if (!requireUnlockedWallet('kulipa duka au kituo')) return;
    const amt = Math.round(Number(nfcAmountInput || 0));
    const cleanStation = nfcSelectedStationCode.trim().toUpperCase();
    const cleanMerchant = nfcMerchantNameInput.trim();
    const cleanRef = nfcReferenceInput.trim() || (nfcCategoryChoice === 'transport' ? 'Nauli' : 'Malipo ya Kaunta');

    if (!cleanStation && cleanMerchant.length < 2) {
      toast.error('Chagua kituo kilichothibitishwa au weka jina/namba ya muuzaji.');
      return;
    }
    if (!Number.isFinite(amt) || amt < 500) {
      toast.error('Weka kiasi halisi kuanzia TZS 500.');
      return;
    }

    const effectivePin = (pinOverride || nfcPinInput).trim();
    if (cleanStation) {
      if (!user?.uid && !waToken) {
        toast.error('Tafadhali ingia kwenye akaunti yako ya PapoPay kwanza.');
        return;
      }
      if (balanceTZS < amt) {
        toast.error(`Salio lako halitoshi (Una TZS ${balanceTZS.toLocaleString()}).`);
        setIsTopUpModalOpen(true);
        return;
      }
      if (!/^\d{4,6}$/.test(effectivePin)) {
        setPendingPinInput('');
        setPendingPinAction({
          title: `Thibitisha Malipo (${cleanMerchant || cleanStation})`,
          subtitle: `Weka PIN yako kuidhinisha malipo ya TZS ${amt.toLocaleString()}.`,
          actionLabel: `Lipa TZS ${amt.toLocaleString()}`,
          onConfirm: async (pin) => {
            await handleSubmitLiveNfcOrStationPayment(pin);
          },
        });
        return;
      }
      setIsNfcPayingRestaurant(true);
      try {
        const stSig = `merchant_pay:${cleanStation}:${amt}:${cleanRef}`;
        const txId = getStableAttemptTxId(pendingStationTxIdRef, stSig, 'POSQR');
        const headers = await getAuthHeaders();
        const senderPhone = linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || linkedPhone || '';
        const resp = await fetch('/api/wallet/station-pay', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            txId,
            stationCode: cleanStation,
            operation: 'merchant_pay',
            amount: amt,
            pin: effectivePin,
            note: cleanRef,
            phone: senderPhone || undefined,
            waToken: waToken || undefined,
          }),
        });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok || !json?.ok) {
          toast.error(json?.error || 'Imeshindikana kukamilisha malipo kwa kituo.');
          return;
        }
        pendingStationTxIdRef.current = null;
        if (typeof json.newBalance === 'number') setBalanceTZS(json.newBalance);
        setNfcPinInput('');
        setNfcAmountInput('');
        setNfcReferenceInput('');
        const newTx = mapServerTxToItem(
          json.txRecord || {
            id: json.txId,
            transactionId: json.txId,
            title: `Lipa Duka / POS (${json.stationName || cleanMerchant || cleanStation})`,
            subtitle: `${cleanStation} • ${cleanRef}`,
            amount: amt,
            category: nfcCategoryChoice === 'transport' ? 'transit' : 'merchant',
          },
          `Malipo (${json.stationName || cleanStation})`
        );
        setTransactions((prev) => [newTx, ...prev.filter((p) => p.id !== newTx.id)]);
        setSelectedReceipt(newTx);
        setIsReceiptModalOpen(true);
        toast.success(json.message || `Malipo ya TZS ${amt.toLocaleString()} yamekamilika!`);
      } catch (err: any) {
        toast.error(err?.message || 'Hitilafu ya mtandao.');
      } finally {
        setIsNfcPayingRestaurant(false);
      }
      return;
    }

    await handleNfcRestaurantPay(cleanMerchant, cleanRef, cleanMerchant, amt, nfcCategoryChoice, effectivePin || undefined);
    setNfcPinInput('');
    setNfcAmountInput('');
    setNfcReferenceInput('');
  };

  // Auto-search verified PapoPay recipient by @username, Wallet ID, or Phone
  useEffect(() => {
    const q = transferRecipient.trim();
    if (q.length < 2) {
      setLookupResult(null);
      setIsLookingUpRecipient(false);
      return;
    }
    setIsLookingUpRecipient(true);
    const timer = setTimeout(async () => {
      try {
        const lookupParams = new URLSearchParams({ q });
        const senderPhone = profile?.phoneNumber || profile?.phone || linkedPhone || linkedWalletInfo?.phone || '';
        if (waToken && senderPhone) {
          lookupParams.set('wt', waToken);
          lookupParams.set('senderPhone', senderPhone);
        }
        const resp = await fetchWithRetry(
          `/api/wallet/recipient-lookup?${lookupParams.toString()}`,
          {
            headers: await getAuthHeaders({}, false),
          },
          { retries: 1, timeoutMs: 10000 }
        );
        const json = await resp.json().catch(() => null);
        if (json && json.found) {
          setLookupResult(json as VerifiedRecipientCard);
        } else {
          setLookupResult({
            found: false,
            uid: null,
            displayName: '',
            username: null,
            photoURL: null,
            walletId: null,
            maskedWalletId: null,
            phone: null,
            verified: false,
          });
        }
      } catch {
        setLookupResult(null);
      } finally {
        setIsLookingUpRecipient(false);
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [transferRecipient, waToken, profile?.phoneNumber, profile?.phone, linkedPhone, linkedWalletInfo?.phone]);

  // Save @username, linked phone & Transaction PIN securely on backend
  const handleSaveSecurityProfile = async () => {
    setSecurityError(null);
    setIsSavingSecurity(true);
    try {
      const headers = await getAuthHeaders();
      const phoneForReq =
        securityPhoneInput.trim() ||
        profile?.phoneNumber ||
        profile?.phone ||
        linkedPhone ||
        linkedWalletInfo?.phone ||
        '';
      const resp = await fetch('/api/wallet/profile', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          phone: phoneForReq || undefined,
          waToken: waToken || undefined,
          username: securityUsernameInput.trim() || undefined,
          nidaNumber: securityNidaInput.trim() || undefined,
          newPin: securityNewPin.trim() || undefined,
          currentPin: securityCurrentPin.trim() || undefined,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        const errMsg = json?.error || 'Imeshindikana kuhifadhi mipangilio ya usalama.';
        setSecurityError(errMsg);
        toast.error(errMsg);
        return;
      }
      if (json.username) setUsernameHandle(json.username);
      if (typeof json.hasPinSet === 'boolean') {
        serverPinSyncedRef.current = {
          uid: user?.uid || String(json.uid || ''),
          hasPinSet: json.hasPinSet,
          ts: Date.now(),
        };
        setHasPinSet(json.hasPinSet);
      }
      if (json.nidaNumber) setSnapshotNidaNumber(String(json.nidaNumber));
      const savedPhone = json.phone || phoneForReq;
      if (savedPhone) {
        setLinkedWalletInfo((prev) => ({
          ...(prev || { found: true }),
          found: prev?.found ?? true,
          uid: prev?.uid ?? user?.uid ?? null,
          walletId: prev?.walletId || `PP${String(savedPhone).replace(/\D/g, '').slice(-7)}`,
          displayName: prev?.displayName || null,
          phone: savedPhone,
          nidaNumber: json.nidaNumber || prev?.nidaNumber || null,
        }));
      }
      setSecurityNewPin('');
      setSecurityCurrentPin('');
      setSecurityError(null);
      setIsSecurityModalOpen(false);
      toast.success('Mipangilio ya usalama, namba ya simu na PIN imehifadhiwa salama!');
      if (user?.uid || savedPhone) {
        syncWalletFromServer(savedPhone || '', user?.uid);
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Hitilafu ya mtandao.';
      setSecurityError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSavingSecurity(false);
    }
  };

  // Server-computed fees for preview
  const transferAmtNum = Math.max(0, Math.round(Number(transferAmount || 0)));
  const computedP2PFee = React.useMemo(() => {
    if (!transferAmtNum || transferAmtNum < 100) return 0;
    const pct = Number(walletSettings.transferFeePercent || 0);
    const flat = Number(walletSettings.transferFeeFlat || 0);
    const minFee = Number(walletSettings.transferFeeMin || 0);
    if (pct <= 0 && flat <= 0) return 0;
    return Math.max(minFee, Math.round((transferAmtNum * pct) / 100) + flat);
  }, [transferAmtNum, walletSettings]);

  const withdrawAmtNum = Math.max(0, Math.round(Number(withdrawAmount || 0)));
  const mobileWithdrawBreakdown = React.useMemo(
    () => computeMobileWithdrawalBreakdown(withdrawAmtNum, walletSettings),
    [withdrawAmtNum, walletSettings]
  );
  const computedWithdrawFee = mobileWithdrawBreakdown.totalFee;
  const wakalaCashOutBreakdown = React.useMemo(
    () => computeWakalaCashOutBreakdown(withdrawAmtNum, walletSettings),
    [withdrawAmtNum, walletSettings]
  );
  const depositFeePreview = React.useMemo(
    () => computeDepositFeeBreakdown(Math.max(0, Math.round(Number(topUpAmount || 0))), walletSettings),
    [topUpAmount, walletSettings]
  );

  // Station QR / Station Code + PIN Handler (Wakala Cash-Out or Merchant POS Pay)
  const handleNfcWithdrawCash = async (stationCodeArg: string, amount: number) => {
    if (!requireUnlockedWallet('kutoa pesa kwa Wakala au kulipa Duka')) return;
    if (!user?.uid && !waToken) {
      toast.error('Tafadhali ingia kwenye akaunti yako ya PapoPay kwanza.');
      return;
    }
    const cleanStation = String(stationCodeArg || stationCodeInput || '').trim().toUpperCase();
    if (cleanStation.length < 3) {
      toast.error('Weka namba ya kituo (mf. TZ-WAKALA-... au TZ-POS-...).');
      return;
    }
    if (!Number.isFinite(amount) || amount < 500) {
      toast.error('Kiasi cha chini cha muamala wa kituo ni TZS 500.');
      return;
    }
    const requiredTotal =
      stationOperationType === 'wakala_withdraw'
        ? computeWakalaCashOutBreakdown(amount, walletSettings).totalCustomerDebit
        : amount;
    if (balanceTZS < requiredTotal) {
      toast.error(
        stationOperationType === 'wakala_withdraw'
          ? `Salio lako halitoshi (Una TZS ${balanceTZS.toLocaleString()}, unahitaji TZS ${requiredTotal.toLocaleString()} pamoja na ada).`
          : `Salio lako halitoshi (Una TZS ${balanceTZS.toLocaleString()}).`
      );
      return;
    }
    if (!/^\d{4,6}$/.test(stationPinInput.trim())) {
      toast.error('Weka Transaction PIN yako ya tarakimu 4–6 kuthibitisha.');
      return;
    }

    setIsNfcWithdrawing(true);
    try {
      const wklSig = `${stationOperationType}:${cleanStation}:${amount}`;
      const txId = getStableAttemptTxId(pendingStationTxIdRef, wklSig, 'WKLQR');
      const headers = await getAuthHeaders();
      const senderPhone = linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || linkedPhone || '';
      const resp = await fetch('/api/wallet/station-pay', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          txId,
          stationCode: cleanStation,
          operation: stationOperationType,
          amount,
          pin: stationPinInput.trim(),
          phone: senderPhone || undefined,
          waToken: waToken || undefined,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Imeshindikana kukamilisha muamala wa kituo.');
        return;
      }

      pendingStationTxIdRef.current = null;
      if (typeof json.newBalance === 'number') setBalanceTZS(json.newBalance);
      setStationPinInput('');
      const newTx = mapServerTxToItem(
        json.txRecord || {
          id: json.txId,
          transactionId: json.txId,
          title: `${stationOperationType === 'wakala_withdraw' ? 'Toa Pesa kwa Wakala' : 'Lipa Duka'} (${json.stationName || cleanStation})`,
          subtitle: `${cleanStation} • QR & PIN`,
          amount,
          category: stationOperationType === 'wakala_withdraw' ? 'withdraw' : 'merchant',
        },
        `Muamala wa Kituo (${cleanStation})`
      );
      setTransactions((prev) => [newTx, ...prev.filter((p) => p.id !== newTx.id)]);
      setSelectedReceipt(newTx);
      setIsReceiptModalOpen(true);
      toast.success(json.message || `Muamala wa kituo ${cleanStation} umekamilika!`);
    } catch (err: any) {
      toast.error(err?.message || 'Hitilafu ya mtandao.');
    } finally {
      setIsNfcWithdrawing(false);
    }
  };

  // Real Backend Mobile Money Withdrawal Handler (M-Pesa / Tigo Pesa / Airtel Money / HaloPesa)
  const handleExecuteMobileWithdrawal = async () => {
    setWithdrawError(null);
    if (!requireUnlockedWallet('kutoa pesa kwenda simu')) return;
    if (walletSettings.features?.maintenanceMode || walletSettings.features?.papopayEnabled === false) {
      const msg = 'Huduma za PapoPay ziko katika matengenezo ya muda mfupi. Tafadhali jaribu baadaye.';
      setWithdrawError(msg);
      toast.error(msg);
      return;
    }
    if (walletSettings.features?.mobileWithdrawalsEnabled === false) {
      const msg = 'Utoaji wa fedha kwenda mitandao ya simu umesimamishwa kwa muda na msimamizi.';
      setWithdrawError(msg);
      toast.error(msg);
      return;
    }
    const amt = Math.round(Number(withdrawAmount || 0));
    if (!amt || amt < Number(walletSettings.withdrawalMinAmount || 1000)) {
      const msg = `Kiwango cha chini cha kutoa kwenda mtandao wa simu ni TZS ${Number(walletSettings.withdrawalMinAmount || 1000).toLocaleString()}.`;
      setWithdrawError(msg);
      toast.error(msg);
      return;
    }
    if (!withdrawPhone || withdrawPhone.replace(/\D/g, '').length < 9) {
      const msg = 'Weka namba sahihi ya simu ya mpokeaji (mf. 0712345678).';
      setWithdrawError(msg);
      toast.error(msg);
      return;
    }
    if (!/^\d{4,6}$/.test(withdrawPin.trim())) {
      const msg = hasPinSet
        ? 'Weka Transaction PIN yako (tarakimu 4 hadi 6) kuthibitisha.'
        : 'Tafadhali weka Transaction PIN yako kwanza kwenye "PIN & @username".';
      setWithdrawError(msg);
      toast.error(msg);
      if (!hasPinSet) setIsSecurityModalOpen(true);
      return;
    }
    if (balanceTZS < amt + computedWithdrawFee) {
      const msg = `Salio halitoshi (Una TZS ${balanceTZS.toLocaleString()}, unahitaji TZS ${(amt + computedWithdrawFee).toLocaleString()} pamoja na ada).`;
      setWithdrawError(msg);
      toast.error(msg);
      return;
    }

    setIsMobileWithdrawing(true);
    try {
      const wthSig = `${withdrawNetwork}:${withdrawPhone.trim()}:${amt}`;
      const idempotencyKey =
        pendingWithdrawKeyRef.current?.signature === wthSig
          ? pendingWithdrawKeyRef.current.key
          : typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `wth-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      pendingWithdrawKeyRef.current = { signature: wthSig, key: idempotencyKey };

      const headers = await getAuthHeaders();
      const senderPhone = profile?.phoneNumber || profile?.phone || linkedPhone || linkedWalletInfo?.phone || '';
      const resp = await fetchWithRetry(
        '/api/wallet/withdraw',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            senderPhone: senderPhone || undefined,
            waToken: waToken || undefined,
            network: withdrawNetwork,
            recipientPhone: withdrawPhone.trim(),
            amount: amt,
            pin: withdrawPin.trim(),
            idempotencyKey,
          }),
        },
        {
          retries: 1,
          timeoutMs: 18000,
          retryUnsafe: true,
          onRetry: () => toast.info('Mtandao uko dhaifu — inajaribu kuthibitisha ombi tena...'),
        }
      );
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        const errMsg = json?.reason || json?.error || 'Imeshindikana kuanzisha ombi la kutoa pesa.';
        setWithdrawError(errMsg);
        toast.error(errMsg);
        return;
      }

      pendingWithdrawKeyRef.current = null;
      if (typeof json.newAvailableBalance === 'number') setBalanceTZS(json.newAvailableBalance);
      if (typeof json.newReservedBalance === 'number') setReservedBalanceTZS(json.newReservedBalance);
      setWithdrawPin('');

      const withdrawStatus: 'completed' | 'processing' | 'pending' =
        json.status === 'completed'
          ? 'completed'
          : json.status === 'processing'
          ? 'processing'
          : 'pending';

      const newTx: TransactionItem = {
        id: json.transactionId || `tx_${Date.now()}`,
        transactionId: json.refCode || json.transactionId,
        title:
          withdrawStatus === 'completed'
            ? `Mobile Money Withdrawal (${json.networkLabel || withdrawNetwork})`
            : withdrawStatus === 'processing'
            ? `Inatumwa Moja kwa Moja (${json.networkLabel || withdrawNetwork})`
            : `Pending Withdrawal (${json.networkLabel || withdrawNetwork})`,
        subtitle: `${json.recipientPhone || withdrawPhone} • ${withdrawStatus.toUpperCase()}`,
        amount: Number(json.amount || amt),
        fee: Number(json.fee || computedWithdrawFee),
        type: 'debit',
        txType: withdrawStatus === 'completed' ? 'MOBILE_MONEY_WITHDRAWAL' : 'PENDING_WITHDRAWAL',
        typeLabel:
          withdrawStatus === 'completed'
            ? 'Mobile Money Withdrawal'
            : withdrawStatus === 'processing'
            ? 'Auto-Payout Processing'
            : 'Pending Withdrawal',
        category: 'withdraw',
        date: new Date().toLocaleDateString(),
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        refCode: `TRX: ${json.refCode || 'WTH'}`,
        status: withdrawStatus,
        sender: profile?.displayName || linkedWalletInfo?.displayName || 'PapoPay Wallet',
        recipient: json.recipientPhone || withdrawPhone,
        paymentMethod: `${json.networkLabel || withdrawNetwork}`,
      };

      setTransactions((prev) => [newTx, ...prev]);
      setSelectedReceipt(newTx);
      setIsReceiptModalOpen(true);
      if (withdrawStatus === 'completed') {
        toast.success(`TZS ${amt.toLocaleString()} zimetumwa moja kwa moja kwenda ${json.networkLabel}!`);
      } else if (withdrawStatus === 'processing') {
        toast.info(
          `⏳ Ombi #${json.refCode} linatumwa moja kwa moja kupitia ${json.providerLabel || 'mtandao wa simu'}. Salio limetengwa salama na utapata uthibitisho ndani ya sekunde chache.`
        );
      } else {
        toast.success(
          `Ombi #${json.refCode} limehifadhiwa (PENDING) na fedha zimetengwa salama kusubiri utumaji.`
        );
      }
      syncWalletFromServer(senderPhone || '', user?.uid || linkedWalletInfo?.uid || undefined);
    } catch (err: any) {
      const msg = formatNetworkErrorSw(err);
      setWithdrawError(msg);
      toast.error(msg);
    } finally {
      setIsMobileWithdrawing(false);
    }
  };

  // Real Backend PapoPay-to-PapoPay Transfer Handler (@username, Wallet ID, or Phone + PIN)
  const handleExecuteTransfer = async () => {
    setTransferError(null);
    if (!requireUnlockedWallet('kutuma pesa P2P')) return;
    const amt = Math.round(Number(transferAmount || 0));
    if (!amt || amt < 100) {
      const msg = 'Kiasi cha chini cha kutuma ni TZS 100.';
      setTransferError(msg);
      toast.error(msg);
      return;
    }
    if (!transferRecipient.trim()) {
      const msg = 'Weka @username, Wallet ID, au namba ya simu ya mpokeaji.';
      setTransferError(msg);
      toast.error(msg);
      return;
    }
    if (lookupResult && !lookupResult.found) {
      const msg = 'Mpokeaji hakupatikana kwenye PapoPay. Hakiki @username, Wallet ID, au namba ya simu.';
      setTransferError(msg);
      toast.error(msg);
      return;
    }
    if (!/^\d{4,6}$/.test(transferPin.trim())) {
      const msg = hasPinSet
        ? 'Weka Transaction PIN yako (tarakimu 4 hadi 6) kuthibitisha.'
        : 'Weka Transaction PIN yako kwanza kwenye "PIN & @username" kabla ya kutuma pesa.';
      setTransferError(msg);
      toast.error(msg);
      if (!hasPinSet) setIsSecurityModalOpen(true);
      return;
    }
    if (balanceTZS < amt + computedP2PFee) {
      const msg = `Salio lako halitoshi (Una TZS ${balanceTZS.toLocaleString()}, unahitaji TZS ${(amt + computedP2PFee).toLocaleString()}).`;
      setTransferError(msg);
      toast.error(msg);
      return;
    }

    setIsTransferring(true);
    try {
      const trfSig = `${transferRecipient.trim().toLowerCase()}:${amt}:${transferNote.trim()}`;
      const idempotencyKey =
        pendingTransferKeyRef.current?.signature === trfSig
          ? pendingTransferKeyRef.current.key
          : typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `trf-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      pendingTransferKeyRef.current = { signature: trfSig, key: idempotencyKey };

      const headers = await getAuthHeaders();
      const senderPhone = profile?.phoneNumber || profile?.phone || linkedPhone || linkedWalletInfo?.phone || '';
      const resp = await fetchWithRetry(
        '/api/wallet/transfer',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            senderPhone: senderPhone || undefined,
            waToken: waToken || undefined,
            recipientQuery: transferRecipient.trim(),
            amount: amt,
            pin: transferPin.trim(),
            idempotencyKey,
            note: transferNote.trim() || 'PapoPay Transfer',
          }),
        },
        {
          retries: 1,
          timeoutMs: 18000,
          retryUnsafe: true,
          onRetry: () => toast.info('Mtandao uko dhaifu — inajaribu kukamilisha muamala tena...'),
        }
      );
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        const errMsg = json?.reason || json?.error || 'Imeshindikana kutuma pesa.';
        setTransferError(errMsg);
        toast.error(errMsg);
        return;
      }

      pendingTransferKeyRef.current = null;
      if (typeof json.newSenderBalance === 'number') {
        setBalanceTZS(json.newSenderBalance);
      }

      const recName = json.recipient?.displayName || lookupResult?.displayName || transferRecipient.trim();
      const recHandle = json.recipient?.username || lookupResult?.username || json.recipient?.maskedWalletId || '';
      const newTx: TransactionItem = {
        id: json.transactionId || `tx_${Date.now()}`,
        transactionId: json.refCode || json.transactionId,
        title: `Money Sent to ${recName}`,
        subtitle: `${recHandle ? `${recHandle} • ` : ''}PapoPay Wallet`,
        amount: Number(json.amount || amt),
        fee: Number(json.fee || 0),
        type: 'debit',
        txType: 'MONEY_SENT',
        typeLabel: 'Money Sent',
        category: 'transfer',
        date: new Date().toLocaleDateString(),
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        refCode: `TRX: ${json.refCode || 'TRF'}`,
        status: 'completed',
        sender: json.sender?.displayName || userDisplayName,
        recipient: `${recName}${recHandle ? ` (${recHandle})` : ''}`,
        paymentMethod: 'PapoPay Wallet',
        meta: {
          recipientQuery: recHandle || transferRecipient.trim(),
          recipientName: recName,
          createdMs: Date.now(),
        },
      };

      setTransactions((prev) => [newTx, ...prev]);
      setSelectedReceipt(newTx);
      setIsReceiptModalOpen(true);
      setTransferPin('');
      setTransferRecipient('');
      setLookupResult(null);
      toast.success(`TZS ${amt.toLocaleString()} zimetumwa kwa ${recName}!`);
      syncWalletFromServer(senderPhone || '', user?.uid || linkedWalletInfo?.uid || undefined);
    } catch (err: any) {
      const msg = err?.message || 'Hitilafu ya mtandao.';
      setTransferError(msg);
      toast.error(msg);
    } finally {
      setIsTransferring(false);
    }
  };

  // Unified Server-Backed Bill Payment Helper
  const submitBillPayment = async (
    params: {
      billType: 'luku' | 'dawasa' | 'tv' | 'vocha';
      provider: string;
      accountNumber: string;
      amount: number;
      pin?: string;
    },
    retryFn: (pin: string) => Promise<void>
  ) => {
    const headers = await getAuthHeaders();
    const senderPhone = linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || linkedPhone || '';
    const resp = await fetch('/api/wallet/pay-bill', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ...params,
        phone: senderPhone || undefined,
        waToken: waToken || undefined,
      }),
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json?.ok) {
      if ((json?.code === 'INVALID_PIN' || json?.code === 'PIN_NOT_SET') && !params.pin) {
        setPendingPinInput('');
        setPendingPinAction({
          title: `Thibitisha Malipo ya ${params.provider}`,
          subtitle: `Weka Transaction PIN yako kulipa TZS ${params.amount.toLocaleString()} (${params.accountNumber}).`,
          actionLabel: `Lipa TZS ${params.amount.toLocaleString()}`,
          onConfirm: retryFn,
        });
        return null;
      }
      throw new Error(json?.error || `Imeshindikana kukamilisha malipo ya ${params.provider}.`);
    }
    if (typeof json.newBalance === 'number') setBalanceTZS(json.newBalance);
    if (typeof json.newPoints === 'number') setCoinsBalance(json.newPoints);
    return json;
  };

  // LUKU Purchase Handler (Server-Backed)
  const handleBuyLuku = async (pinOverride?: string) => {
    if (!requireUnlockedWallet('kununua LUKU')) return;
    const amt = Math.round(Number(lukuAmount));
    if (!lukuMeter.trim() || lukuMeter.trim().length < 6) {
      toast.error('Weka namba sahihi ya mita ya LUKU.');
      return;
    }
    if (!amt || amt < 2000) {
      toast.error('Kiwango cha chini cha LUKU ni TZS 2,000.');
      return;
    }
    if (balanceTZS < amt) {
      toast.error('Salio lako halitoshi kununua LUKU.');
      return;
    }
    if (hasPinSet && !pinOverride) {
      setPendingPinInput('');
      setPendingPinAction({
        title: 'Thibitisha Ununuzi wa LUKU',
        subtitle: `Weka PIN yako kununua LUKU ya TZS ${amt.toLocaleString()} (Mita ${lukuMeter}).`,
        actionLabel: `Nunua LUKU TZS ${amt.toLocaleString()}`,
        onConfirm: async (pin) => {
          await handleBuyLuku(pin);
        },
      });
      return;
    }

    setIsBuyingLuku(true);
    try {
      const json = await submitBillPayment(
        { billType: 'luku', provider: 'LUKU TANESCO', accountNumber: lukuMeter.trim(), amount: amt, pin: pinOverride },
        async (pin) => {
          await handleBuyLuku(pin);
        }
      );
      if (!json) return;
      if (json.lukuToken) setGeneratedLukuToken(json.lukuToken);
      saveBillAccountToMemory('luku', lukuMeter, `⚡ Mita ${lukuMeter.slice(-4)}`);
      const newTx = mapServerTxToItem(json.txRecord, `LUKU Umeme (Mita: ${lukuMeter})`);
      setTransactions((prev) => [newTx, ...prev.filter((p) => p.id !== newTx.id)]);
      toast.success(json.message || '⚡ Token ya LUKU imezalishwa kikamilifu!');
    } catch (err: any) {
      toast.error(err?.message || 'Imeshindikana kununua LUKU.');
    } finally {
      setIsBuyingLuku(false);
    }
  };

  // DAWASA & King'amuzi (AzamTV / DStv / StarTimes) Handler (Server-Backed)
  const handlePayUtilityBill = async (pinOverride?: string) => {
    if (!requireUnlockedWallet(`kulipa ${utilityProvider}`)) return;
    const amt = Math.round(Number(utilityAmount));
    if (!utilityAccount.trim() || utilityAccount.trim().length < 4) {
      toast.error(`Weka namba sahihi ya akaunti ya ${utilityProvider}.`);
      return;
    }
    if (!amt || amt < 1000) {
      toast.error('Kiwango cha chini cha malipo ya bili ni TZS 1,000.');
      return;
    }
    if (balanceTZS < amt) {
      toast.error(`Salio lako halitoshi kulipa ${utilityProvider}.`);
      return;
    }
    if (hasPinSet && !pinOverride) {
      setPendingPinInput('');
      setPendingPinAction({
        title: `Thibitisha Malipo ya ${utilityProvider}`,
        subtitle: `Weka PIN yako kulipa TZS ${amt.toLocaleString()} (${utilityAccount}).`,
        actionLabel: `Lipa ${utilityProvider}`,
        onConfirm: async (pin) => {
          await handlePayUtilityBill(pin);
        },
      });
      return;
    }

    setIsPayingUtility(true);
    try {
      const kind = utilityProvider === 'DAWASA' ? 'dawasa' : 'tv';
      const json = await submitBillPayment(
        { billType: kind, provider: utilityProvider, accountNumber: utilityAccount.trim(), amount: amt, pin: pinOverride },
        async (pin) => {
          await handlePayUtilityBill(pin);
        }
      );
      if (!json) return;
      const emoji = utilityProvider === 'DAWASA' ? '💧' : '📺';
      saveBillAccountToMemory(kind, utilityAccount, `${emoji} ${utilityProvider}`);
      const newTx = mapServerTxToItem(json.txRecord, `Bili ya ${utilityProvider} (${utilityAccount})`);
      setTransactions((prev) => [newTx, ...prev.filter((p) => p.id !== newTx.id)]);
      setLastUtilityReceipt(newTx);
      toast.success(json.message || `✅ Malipo ya ${utilityProvider} yamekamilika!`);
    } catch (err: any) {
      toast.error(err?.message || `Imeshindikana kulipa ${utilityProvider}.`);
    } finally {
      setIsPayingUtility(false);
    }
  };

  // Vocha & Vifurushi Handler (Server-Backed with 5% Cashback)
  const handleBuyVochaBundle = async (pinOverride?: string) => {
    if (!requireUnlockedWallet('kununua vocha')) return;
    const amt = Math.round(Number(vochaAmount));
    const digits = vochaPhone.replace(/\D/g, '');
    if (digits.length < 9) {
      toast.error('Weka namba sahihi ya simu (mf. 0754123456).');
      return;
    }
    if (!amt || amt < 500) {
      toast.error('Kiasi cha chini cha vocha ni TZS 500.');
      return;
    }
    if (balanceTZS < amt) {
      toast.error('Salio lako halitoshi kununua vocha.');
      return;
    }
    if (hasPinSet && !pinOverride) {
      setPendingPinInput('');
      setPendingPinAction({
        title: `Thibitisha Vocha ${vochaNetwork}`,
        subtitle: `Weka PIN yako kununua vocha ya TZS ${amt.toLocaleString()} kwenda ${vochaPhone}.`,
        actionLabel: `Nunua Vocha`,
        onConfirm: async (pin) => {
          await handleBuyVochaBundle(pin);
        },
      });
      return;
    }

    setIsBuyingVocha(true);
    try {
      const json = await submitBillPayment(
        { billType: 'vocha', provider: vochaNetwork, accountNumber: vochaPhone.trim(), amount: amt, pin: pinOverride },
        async (pin) => {
          await handleBuyVochaBundle(pin);
        }
      );
      if (!json) return;
      saveBillAccountToMemory('vocha', vochaPhone, `📱 ${vochaNetwork}`);
      const newTx = mapServerTxToItem(json.txRecord, `Vocha ${vochaNetwork} (${vochaPhone})`);
      setTransactions((prev) => [newTx, ...prev.filter((p) => p.id !== newTx.id)]);
      const pts = Number(json.pointsEarned || Math.max(25, Math.round(amt * 0.05)));
      setLastVochaMsg(`Vocha ya ${vochaNetwork} TZS ${amt.toLocaleString()} imetumwa kwenda ${vochaPhone}. Umepata +${pts} pts!`);
      toast.success(`📱 Vocha ya ${vochaNetwork} imetumwa! (+${pts} pts)`);
    } catch (err: any) {
      toast.error(err?.message || 'Imeshindikana kununua vocha.');
    } finally {
      setIsBuyingVocha(false);
    }
  };

  // Register Student Smart Card on Server
  const handleCreateStudentCard = async () => {
    if (!requireUnlockedWallet('kusajili kadi ya mwanafunzi')) return;
    if (!user?.uid) {
      toast.error('Ingia kwenye akaunti yako kusajili kadi ya mwanafunzi.');
      return;
    }
    if (newStudentName.trim().length < 2 || newStudentSchool.trim().length < 2) {
      toast.error('Weka jina kamili la mwanafunzi na shule.');
      return;
    }
    setIsSavingStudentCard(true);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch('/api/wallet/student-cards', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          studentName: newStudentName.trim(),
          schoolName: newStudentSchool.trim(),
          dailyLimit: Math.max(500, Math.round(Number(newStudentLimit || 2000))),
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok || !json.card) {
        toast.error(json?.error || 'Imeshindikana kusajili kadi ya mwanafunzi.');
        return;
      }
      setStudentCards((prev) => [json.card, ...prev]);
      setNewStudentName('');
      setNewStudentSchool('');
      setNewStudentLimit('2000');
      setIsRegisterStudentModalOpen(false);
      toast.success(`Kadi ya ${json.card.studentName} (${json.card.cardNumber}) imesajiliwa!`);
    } catch (err: any) {
      toast.error(err?.message || 'Hitilafu ya mtandao.');
    } finally {
      setIsSavingStudentCard(false);
    }
  };

  // Student Card Balance Top up (Server-Backed)
  const handleStudentCardTopUp = async (cardId: string, amount: number, pinOverride?: string) => {
    if (!requireUnlockedWallet('kujaza kadi ya mwanafunzi')) return;
    if (!user?.uid) {
      toast.error('Tafadhali ingia kwenye akaunti yako kwanza.');
      return;
    }
    if (balanceTZS < amount) {
      toast.error('Salio lako halitoshi kujaza kadi ya mwanafunzi.');
      return;
    }
    if (hasPinSet && !pinOverride) {
      setPendingPinInput('');
      setPendingPinAction({
        title: 'Thibitisha Kujaza Kadi ya Mwanafunzi',
        subtitle: `Weka PIN yako kuhamisha TZS ${amount.toLocaleString()} kwenye kadi ya mwanafunzi.`,
        actionLabel: `Weka TZS ${amount.toLocaleString()}`,
        onConfirm: async (pin) => {
          await handleStudentCardTopUp(cardId, amount, pin);
        },
      });
      return;
    }

    setToppingUpCardId(cardId);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch('/api/wallet/student-cards/topup', {
        method: 'POST',
        headers,
        body: JSON.stringify({ cardId, amount, pin: pinOverride || undefined }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Imeshindikana kujaza kadi ya mwanafunzi.');
        return;
      }
      if (typeof json.newBalance === 'number') setBalanceTZS(json.newBalance);
      setStudentCards((prev) =>
        prev.map((c) => (c.id === cardId ? { ...c, balance: Number(json.newCardBalance ?? c.balance + amount) } : c))
      );
      if (json.txRecord) {
        const newTx = mapServerTxToItem(json.txRecord, 'Kujaza Kadi ya Mwanafunzi');
        setTransactions((prev) => [newTx, ...prev.filter((p) => p.id !== newTx.id)]);
      }
      toast.success(json.message || `💳 Kadi ya mwanafunzi imeongezewa TZS ${amount.toLocaleString()}!`);
    } catch (err: any) {
      toast.error(err?.message || 'Hitilafu ya mtandao.');
    } finally {
      setToppingUpCardId(null);
    }
  };

  // Virtual Mastercard Controls (Freeze / Regenerate CVV)
  const handleUpdateVirtualCard = async (patch: { isFrozen?: boolean; regenerateCvv?: boolean }) => {
    if (!requireUnlockedWallet('kudhibiti Virtual Mastercard')) return;
    if (!user?.uid) {
      toast.error('Tafadhali ingia kwenye akaunti yako kudhibiti kadi.');
      return;
    }
    setVirtualCardBusy(true);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch('/api/wallet/virtual-card', {
        method: 'POST',
        headers,
        body: JSON.stringify(patch),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok || !json.card) {
        toast.error(json?.error || 'Imeshindikana kusasisha kadi.');
        return;
      }
      setVirtualCard(json.card);
      setIsCardFrozen(Boolean(json.card.isFrozen));
      setCardDailyLimit(Number(json.card.dailyLimit || 500000));
      if (typeof patch.isFrozen === 'boolean') {
        toast.success(patch.isFrozen ? 'Kadi imegandishwa kwa usalama!' : 'Kadi imefunguliwa!');
      } else if (patch.regenerateCvv) {
        setShowCardCvv(true);
        toast.success('CVV mpya imetolewa!');
      }
    } catch {
      toast.error('Hitilafu ya mtandao.');
    } finally {
      setVirtualCardBusy(false);
    }
  };

  // User display metadata, role & real Wallet ID (synced across WhatsApp & Web)
  const userRoleNormalized = String(profile?.role || '').toLowerCase();
  const isAdminUser =
    userRoleNormalized === 'admin' ||
    user?.email?.toLowerCase() === 'aicodtznation@gmail.com';
  const isWakalaUser = userRoleNormalized === 'wakala';
  const isMerchantUser =
    userRoleNormalized === 'merchant' || userRoleNormalized === 'vendor';
  const isOperatorUser = isAdminUser || isWakalaUser || isMerchantUser;
  const isKycVerified = Boolean(
    profile?.kycVerified ||
      (profile as any)?.nidaNumber ||
      (linkedWalletInfo?.found && (isFaceRegistered || isPalmRegistered))
  );

  const resolvedPhoneDigits = String(
    linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || linkedPhone || ''
  ).replace(/\D/g, '');
  const activeWalletId =
    linkedWalletInfo?.walletId ||
    profile?.walletId ||
    (resolvedPhoneDigits.length >= 9
      ? `PP${resolvedPhoneDigits.slice(-7)}`
      : user?.uid
      ? `PP${user.uid.slice(-7).toUpperCase()}`
      : '');
  const isPlaceholderDisplayName = (raw: any) => {
    const s = String(raw || '').trim().toLowerCase();
    return (
      !s ||
      s === 'mteja wa papopay' ||
      s === 'mteja' ||
      s === 'papopay' ||
      s === 'papopay wallet' ||
      /^mteja\s*\(?\+?\d/.test(s)
    );
  };
  const userDisplayName =
    [
      linkedWalletInfo?.displayName,
      profile?.displayName,
      profile?.fullName,
      user?.displayName,
      user?.email?.split('@')[0],
    ].find((n) => !isPlaceholderDisplayName(n)) ||
    (resolvedPhoneDigits.length >= 9 ? `Mteja ${resolvedPhoneDigits.slice(-4)}` : 'PapoPay');
  const userInitials = (userDisplayName || 'PP').slice(0, 2).toUpperCase();

  // Compute real user KPIs and 7-day analytics directly from user's live transactions
  const {
    totalDepositsTZS,
    totalWithdrawsTZS,
    totalP2PTransferTZS,
    sevenDayDepositsTZS,
    sevenDaySpendTZS,
    sevenDayLabels,
    sevenDayDepositPath,
    sevenDaySpendPath,
  } = useMemo(() => {
    const valid = transactions.filter((t) => t.status !== 'failed');
    let deposits = 0;
    let withdraws = 0;
    let p2p = 0;

    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const todayStart = now.getTime();
    const dayMs = 24 * 60 * 60 * 1000;
    const swWeekdays = ['Jp', 'Jt', 'Jn', 'Tt', 'Al', 'Ij', 'Jm'];
    const labels: string[] = [];
    const depBuckets = [0, 0, 0, 0, 0, 0, 0];
    const spendBuckets = [0, 0, 0, 0, 0, 0, 0];

    for (let i = 6; i >= 0; i--) {
      const d = new Date(todayStart - i * dayMs);
      labels.push(swWeekdays[d.getDay()]);
    }

    for (const tx of valid) {
      const amt = Math.max(0, Number(tx.amount || 0));
      const txTypeUpper = String(tx.txType || '').toUpperCase();
      const catLower = String(tx.category || '').toLowerCase();
      const titleLower = String(tx.title || '').toLowerCase();

      const isDeposit =
        txTypeUpper === 'WALLET_DEPOSIT' ||
        catLower === 'deposit' ||
        catLower === 'topup' ||
        (tx.type === 'credit' &&
          !txTypeUpper.includes('TRANSFER') &&
          !titleLower.includes('p2p'));

      const isWithdraw =
        txTypeUpper.includes('WITHDRAWAL') ||
        txTypeUpper.includes('CASHOUT') ||
        catLower === 'withdraw' ||
        titleLower.includes('toa pesa');

      const isP2P =
        txTypeUpper.includes('TRANSFER') ||
        txTypeUpper.includes('P2P') ||
        catLower === 'transfer' ||
        catLower === 'p2p';

      if (isDeposit) deposits += amt;
      else if (isWithdraw) withdraws += amt;
      else if (isP2P) p2p += amt;

      const createdMs = Number(tx.meta?.createdMs || 0);
      if (createdMs > 0) {
        const txDay = new Date(createdMs);
        txDay.setHours(0, 0, 0, 0);
        const diffDays = Math.round((todayStart - txDay.getTime()) / dayMs);
        if (diffDays >= 0 && diffDays < 7) {
          const idx = 6 - diffDays;
          if (tx.type === 'credit' || isDeposit) {
            depBuckets[idx] += amt;
          } else {
            spendBuckets[idx] += amt;
          }
        }
      }
    }

    const buildSparklinePath = (values: number[]) => {
      const maxVal = Math.max(...values, 0);
      if (maxVal <= 0) return 'M 10 90 L 690 90';
      const coords = values.map((v, idx) => {
        const x = 10 + Math.round((idx / 6) * 680);
        const y = Math.round(90 - (v / maxVal) * 75);
        return { x, y };
      });
      return coords.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
    };

    return {
      totalDepositsTZS: deposits,
      totalWithdrawsTZS: withdraws,
      totalP2PTransferTZS: p2p,
      sevenDayDepositsTZS: depBuckets.reduce((a, b) => a + b, 0),
      sevenDaySpendTZS: spendBuckets.reduce((a, b) => a + b, 0),
      sevenDayLabels: labels,
      sevenDayDepositPath: buildSparklinePath(depBuckets),
      sevenDaySpendPath: buildSparklinePath(spendBuckets),
    };
  }, [transactions]);

  // Filtered transactions for search
  const filteredTransactions = transactions.filter(t => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return t.title.toLowerCase().includes(q) || t.subtitle.toLowerCase().includes(q) || t.refCode.toLowerCase().includes(q);
  });

  return (
    <div className="min-h-screen bg-[#f8f9fd] dark:bg-[#0b0f19] text-neutral-900 dark:text-neutral-100 font-sans selection:bg-blue-100 selection:text-blue-900">
      {(walletSettings.features?.maintenanceMode || walletSettings.features?.papopayEnabled === false) && (
        <div className="bg-amber-600 text-white px-4 py-2.5 text-center text-xs sm:text-sm font-bold">
          PapoPay ipo kwenye hali ya matengenezo (Maintenance Mode). Baadhi ya miamala imezuiwa kwa muda na msimamizi.
        </div>
      )}
      
      {/* ========================================================================= */}
      {/* PAPOPAY SUB-HEADER BAR (CLEAN & COLLISION-FREE ON MOBILE & DESKTOP) */}
      {/* ========================================================================= */}
      <header className="relative lg:sticky lg:top-[80px] z-30 bg-white/95 dark:bg-[#111625]/95 backdrop-blur-md border-b border-neutral-200/80 dark:border-neutral-800 px-3 sm:px-5 lg:px-8 py-2.5 transition-colors">
        <div className="max-w-[1920px] mx-auto flex items-center justify-between gap-2 sm:gap-4">
          
          {/* Left: Mobile Drawer Toggle + Back Link + Brand */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(true)}
              aria-label="Fungua Menyu ya PapoPay"
              className="lg:hidden min-h-[44px] min-w-[44px] rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => navigate('/services')}
              className="min-h-[44px] px-2.5 sm:px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5 shrink-0 transition-all cursor-pointer"
              title="Rudi kwenye Super Services Hub"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Rudi Hub</span>
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl sm:rounded-2xl bg-gradient-to-tr from-[#1f4fe4] to-[#3b66f5] text-white flex items-center justify-center font-black shadow-md shadow-blue-500/20 shrink-0">
                <Wallet className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="leading-tight min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm sm:text-base font-black tracking-tight text-neutral-900 dark:text-white truncate">
                    PapoPay
                  </span>
                  <span className="hidden xs:inline-flex sm:inline-flex px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono text-[9px] sm:text-[10px] font-bold border border-emerald-500/20 shrink-0">
                    BOT 🇹🇿
                  </span>
                </div>
                <span className="text-[10px] text-neutral-400 font-medium hidden md:inline truncate">
                  Super Fintech &amp; NFC Tap Ecosystem
                </span>
              </div>
            </div>
          </div>

          {/* Center: Live FX & Market Ticker (Desktop Web View Exclusive) */}
          <div className="hidden xl:flex items-center gap-4 px-4 py-1.5 rounded-full bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200/60 dark:border-neutral-700/60 text-xs font-mono font-medium">
            <div className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="font-bold">USD/TZS:</span>
              <span className="text-emerald-600 font-bold">2,610.50</span>
            </div>
            <span className="text-neutral-300 dark:text-neutral-700">|</span>
            <div className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
              <span className="font-bold">KES/TZS:</span>
              <span className="text-blue-600 font-bold">20.25</span>
            </div>
            <span className="text-neutral-300 dark:text-neutral-700">|</span>
            <div className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
              <Bus className="w-3.5 h-3.5 text-amber-500" />
              <span className="font-bold text-amber-600">Daladala &amp; BRT NFC:</span>
              <span className="bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 px-1.5 py-0.2 rounded text-[10px] font-bold">0% ADA</span>
            </div>
          </div>

          {/* Right: Compact Action Ribbon */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Quick Currency Toggle */}
            <div className="flex items-center bg-neutral-100 dark:bg-neutral-800 p-0.5 rounded-xl text-[11px] font-mono font-bold shrink-0">
              <button
                type="button"
                onClick={() => setCurrency('TZS')}
                className={`px-2 sm:px-2.5 py-1.5 rounded-lg transition-all cursor-pointer ${
                  currency === 'TZS'
                    ? 'bg-white dark:bg-neutral-900 text-[#3b66f5] shadow-xs'
                    : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                TZS
              </button>
              <button
                type="button"
                onClick={() => setCurrency('USD')}
                className={`px-2 sm:px-2.5 py-1.5 rounded-lg transition-all cursor-pointer ${
                  currency === 'USD'
                    ? 'bg-white dark:bg-neutral-900 text-[#3b66f5] shadow-xs'
                    : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                USD
              </button>
            </div>

            <PWAInstallButton variant="light" compact label="Weka App" />

            {/* Tumia PapoPay Kwenye WhatsApp Button (Desktop & Tablet) */}
            <button
              type="button"
              onClick={() => setIsWhatsAppModalOpen(true)}
              className="hidden md:flex min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black tracking-wide items-center gap-1.5 shadow-md shadow-emerald-600/20 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
              title="Tumia PapoPay Kwenye WhatsApp"
            >
              <MessageSquare className="w-4 h-4" />
              <span>PapoPay WhatsApp</span>
            </button>

            {/* Quick Deposit Button */}
            <button
              type="button"
              onClick={() => setIsTopUpModalOpen(true)}
              className="min-h-[44px] px-3 sm:px-3.5 py-2 rounded-xl bg-[#3b66f5] hover:bg-[#2f55e0] text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md shadow-blue-500/20 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="sm:hidden">Weka</span>
              <span className="hidden sm:inline">Weka Salio</span>
            </button>

            {/* User Avatar (Desktop) */}
            <div className="hidden sm:flex w-9 h-9 rounded-xl bg-gradient-to-tr from-[#3b66f5] to-[#703bf5] text-white font-black text-xs items-center justify-center shadow-xs shrink-0">
              {userInitials}
            </div>
          </div>

        </div>
      </header>

      {/* ========================================================================= */}
      {/* MOBILE SLIDE-OUT SIDE MENU DRAWER (ALL NAVIGATION + TERMINALS + REFERRAL) */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isMobileDrawerOpen && (
          <div className="fixed inset-0 z-[220] lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMobileDrawerOpen(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 280 }}
              className="relative z-10 w-[290px] max-w-[85vw] h-full bg-white dark:bg-[#111625] border-r border-neutral-200 dark:border-neutral-800 shadow-2xl flex flex-col overflow-y-auto"
            >
              {/* Drawer Header */}
              <div className="p-4 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-2 bg-gradient-to-r from-[#1f4fe4] to-[#3b66f5] text-white">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center font-black text-sm shrink-0">
                    {userInitials}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-black truncate">{userDisplayName}</p>
                    <p className="text-[11px] font-mono text-blue-100 truncate">
                      {activeWalletId ? `ID: ${activeWalletId}` : 'PapoPay Wallet'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileDrawerOpen(false)}
                  aria-label="Funga Menyu"
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Drawer Grouped Navigation */}
              <div className="flex-1 p-3.5 space-y-5 text-sm font-semibold">
                {/* Group 1: Huduma Kuu */}
                <div className="space-y-1">
                  <p className="px-2.5 text-[10px] font-black uppercase tracking-wider text-neutral-400">
                    Menyu Kuu
                  </p>
                  {[
                    { id: 'overview' as PapoPayNavSection, label: 'Muhtasari (Overview)', icon: LayoutGrid, locked: false },
                    { id: 'add_withdraw' as PapoPayNavSection, label: 'Weka & Toa Pesa', icon: Banknote, locked: false },
                    { id: 'make_payment' as PapoPayNavSection, label: 'NFC Tap & Uso', icon: Radio, badge: 'TAP', locked: isLockedForOnboarding && hasEnrolledBiometric },
                    { id: 'transfer_exchange' as PapoPayNavSection, label: 'Tuma & Gawana Nauli', icon: Send, locked: isLockedForOnboarding },
                    { id: 'mobile_recharge' as PapoPayNavSection, label: 'LUKU, Maji & Vocha', icon: Smartphone, locked: isLockedForOnboarding },
                  ].map((item) => {
                    const Icon = item.icon;
                    const active = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (item.locked) {
                            requireUnlockedWallet(item.label);
                            return;
                          }
                          selectSection(item.id);
                        }}
                        className={`w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl transition-all cursor-pointer ${
                          active
                            ? 'bg-[#3b66f5] text-white shadow-sm font-bold'
                            : item.locked
                            ? 'text-neutral-400 dark:text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800/60'
                            : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate text-[13px]">{item.label}</span>
                        </div>
                        {item.locked ? (
                          <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        ) : item.badge ? (
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-black ${active ? 'bg-white/20 text-white' : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'}`}>
                            {item.badge}
                          </span>
                        ) : (
                          <ChevronRight className="w-4 h-4 opacity-60 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Group 2: Kadi & Kumbukumbu */}
                <div className="space-y-1">
                  <p className="px-2.5 text-[10px] font-black uppercase tracking-wider text-neutral-400">
                    Kadi, Soko &amp; Historia
                  </p>
                  {[
                    { id: 'virtual_cards' as PapoPayNavSection, label: 'Kadi & Wanafunzi', icon: CreditCard, locked: isLockedForOnboarding },
                    { id: 'p2p' as PapoPayNavSection, label: 'Soko la P2P', icon: ArrowLeftRight, locked: isLockedForOnboarding },
                    { id: 'history' as PapoPayNavSection, label: 'Kumbukumbu & Stakabadhi', icon: Receipt, locked: false },
                  ].map((item) => {
                    const Icon = item.icon;
                    const active = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (item.locked) {
                            requireUnlockedWallet(item.label);
                            return;
                          }
                          selectSection(item.id);
                        }}
                        className={`w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl transition-all cursor-pointer ${
                          active
                            ? 'bg-[#3b66f5] text-white shadow-sm font-bold'
                            : item.locked
                            ? 'text-neutral-400 dark:text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800/60'
                            : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate text-[13px]">{item.label}</span>
                        </div>
                        {item.locked ? (
                          <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 opacity-60 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Group 3: WhatsApp & Usalama (Operator portals shown only to operator roles) */}
                <div className="space-y-1">
                  <p className="px-2.5 text-[10px] font-black uppercase tracking-wider text-neutral-400">
                    {isOperatorUser ? 'Vituo vya AI & Biashara' : 'WhatsApp & Usalama'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileDrawerOpen(false);
                      setIsWhatsAppModalOpen(true);
                    }}
                    className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/40 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <MessageSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="truncate text-[13px] font-bold">PapoPay WhatsApp</span>
                    </div>
                    <ChevronRight className="w-4 h-4 opacity-70 shrink-0" />
                  </button>

                  {isOperatorUser && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setIsMobileDrawerOpen(false);
                          setIsKioskModalOpen(true);
                        }}
                        className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ScanFace className="w-4 h-4 text-cyan-500 shrink-0" />
                          <span className="truncate text-[13px]">Kiosk &amp; Mageti BRT</span>
                        </div>
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300">
                          KIOSK
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsMobileDrawerOpen(false);
                          setIsVisionCheckoutOpen(true);
                        }}
                        className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Scan className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span className="truncate text-[13px]">Kaunta ya Vitu</span>
                        </div>
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                          YOLO
                        </span>
                      </button>

                      <Link
                        to="/wakala"
                        onClick={() => setIsMobileDrawerOpen(false)}
                        className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Store className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span className="truncate text-[13px]">Portal ya Wakala</span>
                        </div>
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                          WAKALA
                        </span>
                      </Link>

                      <Link
                        to="/merchant"
                        onClick={() => setIsMobileDrawerOpen(false)}
                        className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ScanFace className="w-4 h-4 text-cyan-500 shrink-0" />
                          <span className="truncate text-[13px]">Merchant POS</span>
                        </div>
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300">
                          POS
                        </span>
                      </Link>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileDrawerOpen(false);
                      setSecurityPhoneInput(
                        linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || linkedPhone || ''
                      );
                      setSecurityUsernameInput(usernameHandle ? usernameHandle.replace(/^@+/, '') : '');
                      setIsSecurityModalOpen(true);
                    }}
                    className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Lock className="w-4 h-4 text-[#3b66f5] shrink-0" />
                      <span className="truncate text-[13px]">
                        {hasPinSet ? 'Usalama: Simu, PIN & @user' : 'Weka Simu & Transaction PIN'}
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 opacity-60 shrink-0" />
                  </button>
                </div>

                {/* PWA Install in Drawer */}
                <div className="px-1">
                  <PWAInstallButton variant="light" label="Sakinisha App ya PapoPay" className="w-full" />
                </div>

                {/* Referral Boost inside Drawer */}
                <div className="p-3.5 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/40 flex items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <span className="text-[9px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1">
                      <Gift className="w-3 h-3" /> REFERRAL TZS 2,500
                    </span>
                    <p className="text-[11px] font-bold text-neutral-800 dark:text-neutral-200 truncate">
                      Alika marafiki upate zawadi
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText('https://papo.tz/invite/' + (user?.uid || 'user'));
                      toast.success('Kiunganishi cha mwaliko kimenakiliwa!');
                    }}
                    className="w-9 h-9 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MAIN LAYOUT: DESKTOP SIDEBAR + CONTENT AREA */}
      {/* ========================================================================= */}
      <div className="max-w-[1920px] mx-auto flex flex-col lg:flex-row min-h-[calc(100vh-61px)]">
        
        {/* ========================================================================= */}
        {/* LEFT SIDEBAR (STICKY ON DESKTOP WEB VIEW — HIDDEN ON MOBILE TO PREVENT BLOAT) */}
        {/* ========================================================================= */}
        <aside className="hidden lg:flex lg:w-72 xl:w-80 shrink-0 bg-white dark:bg-[#111625] border-r border-neutral-200/80 dark:border-neutral-800/80 p-4 xl:p-5 flex-col justify-between space-y-6 lg:sticky lg:top-[141px] lg:h-[calc(100vh-141px)] lg:overflow-y-auto">
          
          <div className="space-y-5">
            
            {/* 1. TOP FLOATING BLUE GRADIENT WALLET CARD */}
            <div className="rounded-3xl bg-gradient-to-br from-[#2f65f6] via-[#1f4fe4] to-[#1239c8] text-white p-5 shadow-[0_12px_28px_-6px_rgba(31,79,228,0.4)] relative overflow-hidden">
              <div className="absolute top-0 right-0 w-36 h-36 bg-white/10 rounded-full blur-2xl pointer-events-none" />

              <div className="relative z-10 space-y-3.5">
                {/* Top Header + Currency Toggle */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-100 min-w-0">
                    <Wallet className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{currency === 'TZS' ? 'Pochi Binafsi · TZS' : 'Pochi Binafsi · USD'}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setCurrency(currency === 'TZS' ? 'USD' : 'TZS')}
                    className="h-7 px-2 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    title="Badili Sarafu"
                  >
                    <span>{currency}</span>
                    <ArrowLeftRight className="w-3 h-3" />
                  </button>
                </div>

                {/* Wallet ID & @username with Security Setup */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-blue-100 font-mono tabular-nums">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="opacity-80">ID:</span>
                      <span className="font-bold truncate">{activeWalletId || 'Haijaunganishwa'}</span>
                      {activeWalletId && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(activeWalletId);
                            toast.success(`Wallet ID ${activeWalletId} imenakiliwa!`);
                          }}
                          className="p-1 hover:text-white transition-colors cursor-pointer"
                          title="Copy ID"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSecurityPhoneInput(
                          linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || linkedPhone || ''
                        );
                        setSecurityUsernameInput(usernameHandle ? usernameHandle.replace(/^@+/, '') : '');
                        setIsSecurityModalOpen(true);
                      }}
                      className="px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-sans font-bold text-white shrink-0 flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <Lock className="w-3 h-3" />
                      <span>{hasPinSet ? 'PIN & @user' : 'Weka PIN'}</span>
                    </button>
                  </div>
                  {usernameHandle && (
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-200">
                      <span>{usernameHandle}</span>
                      <span aria-hidden="true">·</span>
                      <span>Imethibitishwa</span>
                    </div>
                  )}
                </div>

                {/* Available Balance + Reserved Escrow Balance */}
                <div className="flex items-end justify-between gap-2 pt-0.5">
                  <div className="min-w-0">
                    <span className="text-[11px] font-medium text-blue-100/90 block">
                      Salio Linalopatikana
                    </span>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-2xl xl:text-[28px] font-black font-mono tabular-nums tracking-tight truncate">
                        {showBalance
                          ? (currency === 'TZS' ? `TZS ${balanceTZS.toLocaleString()}` : `$${(balanceTZS / 2600).toFixed(2)}`)
                          : '••••••••'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowBalance(!showBalance)}
                        className="p-1 hover:text-white transition-colors opacity-90 cursor-pointer shrink-0"
                        aria-label={showBalance ? 'Ficha salio' : 'Onyesha salio'}
                      >
                        {showBalance ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                      </button>
                    </div>
                    {reservedBalanceTZS > 0 && showBalance && (
                      <div className="mt-1 flex items-center gap-1 text-amber-200 text-[11px] font-semibold font-mono tabular-nums">
                        <Clock className="w-3 h-3 shrink-0" />
                        <span>Escrow: {formatAmount(reservedBalanceTZS)}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Primary Wallet Quick Actions: Weka, Tuma, Toa, Lipa */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsTopUpModalOpen(true)}
                    className="min-h-[40px] py-2 px-2.5 rounded-xl bg-white text-[#1f4fe4] hover:bg-blue-50 font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>Weka Pesa</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (isLockedForOnboarding) {
                        requireUnlockedWallet('kutuma pesa');
                        return;
                      }
                      selectSection('transfer_exchange');
                    }}
                    className="min-h-[40px] py-2 px-2.5 rounded-xl bg-white/18 hover:bg-white/25 text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    <span>Tuma Pesa</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (isLockedForOnboarding) {
                        requireUnlockedWallet('kutoa pesa');
                        return;
                      }
                      selectSection('add_withdraw');
                    }}
                    className="min-h-[40px] py-2 px-2.5 rounded-xl bg-white/18 hover:bg-white/25 text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all whitespace-nowrap cursor-pointer"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                    <span>Toa Pesa</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (isLockedForOnboarding) {
                        requireUnlockedWallet('kulipa kwa NFC au Uso');
                        return;
                      }
                      selectSection('make_payment');
                    }}
                    className="min-h-[40px] py-2 px-2.5 rounded-xl bg-white/18 hover:bg-white/25 text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Radio className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    <span>Lipa NFC</span>
                  </button>
                </div>

                {/* Authenticated Wallet Sync & Phone Link */}
                {user?.uid && (
                  <div className="pt-2 border-t border-white/15 flex items-center justify-between gap-2 text-[11px] text-blue-100">
                    {resolvedPhoneDigits.length >= 9 ? (
                      <span className="truncate font-mono">
                        📱 +255{resolvedPhoneDigits.slice(-9)}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSecurityPhoneInput('');
                          setSecurityUsernameInput(usernameHandle ? usernameHandle.replace(/^@+/, '') : '');
                          setIsSecurityModalOpen(true);
                        }}
                        className="text-left text-[11px] font-bold text-amber-200 hover:text-white underline cursor-pointer truncate"
                      >
                        + Unganisha Namba ya Simu
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => syncWalletFromServer(resolvedPhoneDigits || '', user.uid)}
                      disabled={isSyncingLinkedWallet}
                      className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white font-bold transition-colors shrink-0 cursor-pointer flex items-center gap-1"
                      title="Sasisha Salio na Miamala"
                    >
                      <RefreshCw className={`w-3 h-3 ${isSyncingLinkedWallet ? 'animate-spin' : ''}`} />
                      <span className="text-[10px]">Sasisha</span>
                    </button>
                  </div>
                )}

                {/* WhatsApp / Phone Wallet Sync Status when not logged in via Firebase */}
                {!user?.uid && (
                  <div className="pt-2 border-t border-white/15">
                    {resolvedPhoneDigits.length >= 9 && waToken ? (
                      <div className="flex items-center justify-between gap-2 text-[11px] text-blue-100">
                        <span className="truncate font-mono">
                          🟢 WhatsApp: +255{resolvedPhoneDigits.slice(-9)}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => syncWalletFromServer(resolvedPhoneDigits, undefined, waToken)}
                            disabled={isSyncingLinkedWallet}
                            className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white font-bold transition-colors"
                            title="Sasisha Salio"
                          >
                            {isSyncingLinkedWallet ? '...' : '🔄'}
                          </button>
                          <button
                            onClick={() => {
                              setLinkedPhone('');
                              setWaToken('');
                              setLinkedWalletInfo(null);
                              setBalanceTZS(0);
                              setCoinsBalance(0);
                              setTransactions([]);
                              try {
                                sessionStorage.removeItem('papopay_linked_phone');
                                sessionStorage.removeItem('papopay_wa_token');
                              } catch {}
                            }}
                            className="px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white text-[10px] font-bold"
                          >
                            Toka
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <p className="text-[10px] text-blue-100/90 leading-tight">
                          Ingia kwenye akaunti au omba salio litumwe WhatsApp yako pekee:
                        </p>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="tel"
                            placeholder="07xx / 06xx..."
                            value={linkedPhoneInput}
                            onChange={(e) => setLinkedPhoneInput(e.target.value)}
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/15 border border-white/25 text-white placeholder:text-blue-100/70 text-xs font-mono focus:outline-none focus:bg-white/25"
                          />
                          <button
                            type="button"
                            disabled={isRequestingWaBalance}
                            onClick={() => requestWhatsAppBalance(linkedPhoneInput)}
                            className="px-2.5 py-1.5 rounded-lg bg-white text-[#1f4fe4] hover:bg-blue-50 disabled:opacity-60 text-[11px] font-black shrink-0"
                          >
                            {isRequestingWaBalance ? '...' : 'Tuma WA'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

              </div>
            </div>

            {/* 2. ORGANIZED NAVIGATION SECTIONS */}
            <nav className="space-y-4 text-sm font-semibold">
              <div className="space-y-1">
                <p className="px-3 text-[10px] font-black uppercase tracking-wider text-neutral-400">
                  Menyu Kuu
                </p>
                {/* Dashboard Overview */}
                <button
                  onClick={() => selectSection('overview')}
                  className={`w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all ${
                    activeSection === 'overview'
                      ? 'bg-[#3b66f5] text-white shadow-md font-bold'
                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <LayoutGrid className="w-4 h-4" />
                    <span>Dashboard Overview</span>
                  </div>
                  <ChevronRight className="w-4 h-4 opacity-75" />
                </button>

                {/* Add & Withdraw Funds */}
                <button
                  onClick={() => selectSection('add_withdraw')}
                  className={`w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all ${
                    activeSection === 'add_withdraw'
                      ? 'bg-[#3b66f5] text-white shadow-md font-bold'
                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Banknote className="w-4 h-4" />
                    <span>Weka &amp; Toa Pesa</span>
                  </div>
                  <ChevronRight className="w-4 h-4 opacity-75" />
                </button>

                {/* Make Payment (NFC Tap & Nauli) */}
                <button
                  onClick={() => {
                    if (isLockedForOnboarding && hasEnrolledBiometric) {
                      requireUnlockedWallet('kulipa kwa NFC & Uso');
                      return;
                    }
                    selectSection('make_payment');
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all cursor-pointer ${
                    activeSection === 'make_payment'
                      ? 'bg-[#3b66f5] text-white shadow-md font-bold'
                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Radio className="w-4 h-4 text-emerald-500" />
                    <span>NFC Tap &amp; Uso</span>
                  </div>
                  {isLockedForOnboarding && hasEnrolledBiometric ? (
                    <Lock className="w-3.5 h-3.5 text-amber-500" />
                  ) : (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                      TAP
                    </span>
                  )}
                </button>

                {/* Transfer & Exchange */}
                <button
                  onClick={() => {
                    if (isLockedForOnboarding) {
                      requireUnlockedWallet('kutuma pesa');
                      return;
                    }
                    selectSection('transfer_exchange');
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all cursor-pointer ${
                    activeSection === 'transfer_exchange'
                      ? 'bg-[#3b66f5] text-white shadow-md font-bold'
                      : isLockedForOnboarding
                      ? 'text-neutral-400 dark:text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800/60'
                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Send className="w-4 h-4" />
                    <span>Tuma &amp; Gawana Nauli</span>
                  </div>
                  {isLockedForOnboarding ? <Lock className="w-3.5 h-3.5 text-amber-500" /> : <ChevronRight className="w-4 h-4 opacity-75" />}
                </button>

                {/* Mobile Recharge (LUKU & Vocha) */}
                <button
                  onClick={() => {
                    if (isLockedForOnboarding) {
                      requireUnlockedWallet('kulipa LUKU, Maji & Vocha');
                      return;
                    }
                    selectSection('mobile_recharge');
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all cursor-pointer ${
                    activeSection === 'mobile_recharge'
                      ? 'bg-[#3b66f5] text-white shadow-md font-bold'
                      : isLockedForOnboarding
                      ? 'text-neutral-400 dark:text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800/60'
                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Smartphone className="w-4 h-4" />
                    <span>LUKU, Maji &amp; Vocha</span>
                  </div>
                  {isLockedForOnboarding ? <Lock className="w-3.5 h-3.5 text-amber-500" /> : <ChevronRight className="w-4 h-4 opacity-75" />}
                </button>
              </div>

              <div className="space-y-1">
                <p className="px-3 text-[10px] font-black uppercase tracking-wider text-neutral-400">
                  Kadi, Soko &amp; Historia
                </p>
                <button
                  onClick={() => {
                    if (isLockedForOnboarding) {
                      requireUnlockedWallet('kutumia kadi za mtandaoni na wanafunzi');
                      return;
                    }
                    selectSection('virtual_cards');
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all cursor-pointer ${
                    activeSection === 'virtual_cards'
                      ? 'bg-[#3b66f5] text-white shadow-md font-bold'
                      : isLockedForOnboarding
                      ? 'text-neutral-400 dark:text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800/60'
                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <CreditCard className="w-4 h-4" />
                    <span>Virtual Cards &amp; Student</span>
                  </div>
                  {isLockedForOnboarding ? <Lock className="w-3.5 h-3.5 text-amber-500" /> : <ChevronRight className="w-4 h-4 opacity-75" />}
                </button>

                <button
                  onClick={() => {
                    if (isLockedForOnboarding) {
                      requireUnlockedWallet('kutumia Soko la P2P');
                      return;
                    }
                    selectSection('p2p');
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all cursor-pointer ${
                    activeSection === 'p2p'
                      ? 'bg-[#3b66f5] text-white shadow-md font-bold'
                      : isLockedForOnboarding
                      ? 'text-neutral-400 dark:text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800/60'
                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <ArrowLeftRight className="w-4 h-4" />
                    <span>P2P Marketplace</span>
                  </div>
                  {isLockedForOnboarding ? <Lock className="w-3.5 h-3.5 text-amber-500" /> : <ChevronRight className="w-4 h-4 opacity-75" />}
                </button>

                <button
                  onClick={() => selectSection('history')}
                  className={`w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all ${
                    activeSection === 'history'
                      ? 'bg-[#3b66f5] text-white shadow-md font-bold'
                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Receipt className="w-4 h-4" />
                    <span>Transaction History</span>
                  </div>
                  <ChevronRight className="w-4 h-4 opacity-75" />
                </button>
              </div>

              <div className="space-y-1">
                <p className="px-3 text-[10px] font-black uppercase tracking-wider text-neutral-400">
                  {isOperatorUser ? 'Vituo vya AI & Biashara' : 'WhatsApp & Usalama'}
                </p>
                <button
                  onClick={() => setIsWhatsAppModalOpen(true)}
                  className="w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200/80 dark:border-emerald-800/40 group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <MessageSquare className="w-4 h-4 text-emerald-600 group-hover:scale-110 transition-transform" />
                    <span className="font-bold">PapoPay WhatsApp</span>
                  </div>
                  <ChevronRight className="w-4 h-4 opacity-75" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSecurityPhoneInput(
                      linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || linkedPhone || ''
                    );
                    setSecurityUsernameInput(usernameHandle ? usernameHandle.replace(/^@+/, '') : '');
                    setIsSecurityModalOpen(true);
                  }}
                  className="w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <Lock className="w-4 h-4 text-[#3b66f5] group-hover:scale-110 transition-transform" />
                    <span>{hasPinSet ? 'Usalama: Simu, PIN & @user' : 'Weka Simu & Transaction PIN'}</span>
                  </div>
                  <ChevronRight className="w-4 h-4 opacity-75" />
                </button>

                {isOperatorUser && (
                  <>
                    <button
                      onClick={() => setIsKioskModalOpen(true)}
                      className="w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 group"
                    >
                      <div className="flex items-center gap-3">
                        <ScanFace className="w-4 h-4 text-cyan-500 group-hover:scale-110 transition-transform" />
                        <span>Kiosk &amp; Mageti BRT</span>
                      </div>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300 border border-cyan-400/30">
                        KIOSK
                      </span>
                    </button>

                    <button
                      onClick={() => setIsVisionCheckoutOpen(true)}
                      className="w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 group"
                    >
                      <div className="flex items-center gap-3">
                        <Scan className="w-4 h-4 text-emerald-500 group-hover:scale-110 transition-transform" />
                        <span>Kaunta ya Vitu (YOLO)</span>
                      </div>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-400/30">
                        YOLO
                      </span>
                    </button>

                    <Link
                      to="/wakala"
                      className="w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 group"
                    >
                      <div className="flex items-center gap-3">
                        <Banknote className="w-4 h-4 text-emerald-500 group-hover:scale-110 transition-transform" />
                        <span>Portal ya Wakala</span>
                      </div>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-400/30">
                        WAKALA
                      </span>
                    </Link>

                    <Link
                      to="/merchant"
                      className="w-full flex items-center justify-between px-3.5 py-2 rounded-2xl transition-all text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 group"
                    >
                      <div className="flex items-center gap-3">
                        <ScanFace className="w-4 h-4 text-cyan-500 group-hover:scale-110 transition-transform" />
                        <span>Merchant POS</span>
                      </div>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300 border border-cyan-400/30">
                        POS
                      </span>
                    </Link>
                  </>
                )}
              </div>
            </nav>

          </div>

          {/* 3. BOTTOM REFERRAL CARD */}
          <div className="p-4 rounded-3xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/40 relative overflow-hidden">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="text-[9px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/60 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                  <Gift className="w-3 h-3" />
                  REFERRAL BOOST
                </span>
                <h5 className="text-xs font-black text-neutral-900 dark:text-white mt-1">
                  Alika marafiki ujipatie TZS 2,500
                </h5>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Kila rafiki akilipa nauli ya kwanza kwa PapoPay unazawadiwa.
                </p>
              </div>

              <button 
                onClick={() => {
                  navigator.clipboard.writeText('https://papo.tz/invite/' + (user?.uid || 'user'));
                  toast.success('Kiunganishi cha mwaliko kimenakiliwa!');
                }}
                className="w-8 h-8 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-md transition-transform active:scale-95"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>
          </div>

        </aside>

        {/* ========================================================================= */}
        {/* MAIN DASHBOARD CONTENT AREA */}
        {/* ========================================================================= */}
        <main className="flex-1 px-3 py-3 sm:p-5 lg:p-7 pb-24 lg:pb-8 space-y-4 sm:space-y-5 overflow-y-auto">
          
          {/* MOBILE COMPACT WALLET CARD (ABOVE THE FOLD ON PHONES) */}
          <div className="lg:hidden rounded-2xl bg-gradient-to-br from-[#2f65f6] via-[#1f4fe4] to-[#1239c8] text-white p-4 shadow-[0_10px_24px_-6px_rgba(31,79,228,0.45)] relative overflow-hidden">
            <div className="absolute -top-6 -right-6 w-28 h-28 bg-white/10 rounded-full blur-2xl pointer-events-none" />
            <div className="relative z-10 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-100 min-w-0">
                  <Wallet className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{currency === 'TZS' ? 'PapoPay · TZS' : 'PapoPay · USD'}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSecurityPhoneInput(
                        linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || linkedPhone || ''
                      );
                      setSecurityUsernameInput(usernameHandle ? usernameHandle.replace(/^@+/, '') : '');
                      setIsSecurityModalOpen(true);
                    }}
                    className="min-h-[32px] px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <Lock className="w-3 h-3" />
                    <span>{hasPinSet ? 'PIN' : 'Weka PIN'}</span>
                  </button>
                  {activeWalletId && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(activeWalletId);
                        toast.success(`Wallet ID ${activeWalletId} imenakiliwa!`);
                      }}
                      className="min-h-[32px] px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-[11px] font-mono tabular-nums font-bold text-blue-100 flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <span>{activeWalletId}</span>
                      <Copy className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-[11px] font-medium text-blue-100/90 block">
                    Salio Linalopatikana
                  </span>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[26px] leading-tight font-black font-mono tabular-nums tracking-tight truncate">
                      {(user?.uid || (waToken && linkedWalletInfo?.found))
                        ? (showBalance
                            ? (currency === 'TZS' ? `TZS ${balanceTZS.toLocaleString()}` : `$${(balanceTZS / 2600).toFixed(2)}`)
                            : '••••••••')
                        : 'Siri · Ingia'}
                    </span>
                    {(user?.uid || (waToken && linkedWalletInfo?.found)) && (
                      <button
                        type="button"
                        onClick={() => setShowBalance(!showBalance)}
                        className="p-1.5 text-white/90 hover:text-white cursor-pointer shrink-0"
                        aria-label={showBalance ? 'Ficha salio' : 'Onyesha salio'}
                      >
                        {showBalance ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                      </button>
                    )}
                  </div>
                  {(user?.uid || (waToken && linkedWalletInfo?.found)) && reservedBalanceTZS > 0 && showBalance && (
                    <div className="mt-1 flex items-center gap-1 text-amber-200 text-[11px] font-mono tabular-nums font-semibold">
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>Escrow: {formatAmount(reservedBalanceTZS)}</span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setCurrency(currency === 'TZS' ? 'USD' : 'TZS')}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  title="Badili Sarafu"
                >
                  <span>{currency}</span>
                  <ArrowLeftRight className="w-3 h-3" />
                </button>
              </div>

              {/* Balanced 4-Column Quick Action Strip: Weka, Tuma, Toa, Lipa */}
              <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => setIsTopUpModalOpen(true)}
                  className="min-h-[44px] px-2 py-2 rounded-xl bg-white text-[#1f4fe4] hover:bg-blue-50 font-bold text-[11px] flex items-center justify-center gap-1 shadow-xs active:scale-95 transition-all whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>Weka</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isLockedForOnboarding) {
                      requireUnlockedWallet('kutuma pesa');
                      return;
                    }
                    selectSection('transfer_exchange');
                  }}
                  className="min-h-[44px] px-2 py-2 rounded-xl bg-white/18 hover:bg-white/25 text-white font-bold text-[11px] flex items-center justify-center gap-1 active:scale-95 transition-all whitespace-nowrap cursor-pointer"
                >
                  {isLockedForOnboarding ? (
                    <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                  ) : (
                    <Send className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Tuma</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isLockedForOnboarding) {
                      requireUnlockedWallet('kutoa pesa');
                      return;
                    }
                    selectSection('add_withdraw');
                  }}
                  className="min-h-[44px] px-2 py-2 rounded-xl bg-white/18 hover:bg-white/25 text-white font-bold text-[11px] flex items-center justify-center gap-1 active:scale-95 transition-all whitespace-nowrap cursor-pointer"
                >
                  {isLockedForOnboarding ? (
                    <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                  ) : (
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Toa</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isLockedForOnboarding) {
                      requireUnlockedWallet('kulipa kwa NFC');
                      return;
                    }
                    selectSection('make_payment');
                  }}
                  className="min-h-[44px] px-2 py-2 rounded-xl bg-white/18 hover:bg-white/25 text-white font-bold text-[11px] flex items-center justify-center gap-1 active:scale-95 transition-all whitespace-nowrap cursor-pointer"
                >
                  {isLockedForOnboarding ? (
                    <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                  ) : (
                    <Radio className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  )}
                  <span>Lipa</span>
                </button>
              </div>

              {user?.uid && (
                <div className="pt-2 border-t border-white/15 flex items-center justify-between gap-2 text-[11px] text-blue-100">
                  {resolvedPhoneDigits.length >= 9 ? (
                    <span className="truncate font-mono">
                      📱 +255{resolvedPhoneDigits.slice(-9)}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSecurityPhoneInput('');
                        setSecurityUsernameInput(usernameHandle ? usernameHandle.replace(/^@+/, '') : '');
                        setIsSecurityModalOpen(true);
                      }}
                      className="text-left text-[11px] font-bold text-amber-200 hover:text-white underline cursor-pointer truncate"
                    >
                      + Unganisha Namba ya Simu
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => syncWalletFromServer(resolvedPhoneDigits || '', user.uid)}
                    disabled={isSyncingLinkedWallet}
                    className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white font-bold shrink-0 cursor-pointer flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${isSyncingLinkedWallet ? 'animate-spin' : ''}`} />
                    <span className="text-[10px]">Sasisha</span>
                  </button>
                </div>
              )}

              {!user?.uid && (
                <div className="pt-2 border-t border-white/15">
                  {resolvedPhoneDigits.length >= 9 && waToken ? (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-blue-100">
                      <span className="truncate font-mono">
                        🟢 WhatsApp: +255{resolvedPhoneDigits.slice(-9)}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => syncWalletFromServer(resolvedPhoneDigits, undefined, waToken)}
                          disabled={isSyncingLinkedWallet}
                          className="px-2 py-0.5 rounded bg-white/20 text-white font-bold"
                        >
                          {isSyncingLinkedWallet ? '...' : '🔄'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setLinkedPhone('');
                            setWaToken('');
                            setLinkedWalletInfo(null);
                            setBalanceTZS(0);
                            setCoinsBalance(0);
                            setTransactions([]);
                            try {
                              sessionStorage.removeItem('papopay_linked_phone');
                              sessionStorage.removeItem('papopay_wa_token');
                            } catch {}
                          }}
                          className="px-2 py-0.5 rounded bg-white/15 text-white text-[10px] font-bold"
                        >
                          Toka
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="tel"
                        placeholder="Weka namba yako kupokea salio WhatsApp"
                        value={linkedPhoneInput}
                        onChange={(e) => setLinkedPhoneInput(e.target.value)}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/15 border border-white/25 text-white placeholder:text-blue-100/75 text-xs font-mono focus:outline-none focus:bg-white/25"
                      />
                      <button
                        type="button"
                        disabled={isRequestingWaBalance}
                        onClick={() => requestWhatsAppBalance(linkedPhoneInput)}
                        className="px-3 py-1.5 rounded-lg bg-white text-[#1f4fe4] disabled:opacity-60 text-[11px] font-black shrink-0"
                      >
                        {isRequestingWaBalance ? '...' : 'Tuma WA'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* TOP USER GREETING & SEARCH BAR */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-4">
            
            <div className="flex items-center gap-3">
              <div className="hidden sm:flex w-11 h-11 rounded-2xl bg-gradient-to-tr from-[#3b66f5] to-[#703bf5] text-white font-black text-base items-center justify-center shadow-md shrink-0">
                {userInitials}
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-lg sm:text-2xl font-black text-neutral-900 dark:text-white tracking-tight truncate">
                    Karibu, {userDisplayName}
                  </h1>
                  <span className="hidden sm:inline-block text-[10px] font-bold uppercase tracking-wider text-neutral-400 font-mono">
                    • HABARI YA LEO
                  </span>
                </div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                  {activeSection === 'overview' && "Muhtasari wa akaunti na huduma za PapoPay."}
                  {activeSection === 'add_withdraw' && "Weka au toa fedha kwa mawakala na mitandao ya simu."}
                  {activeSection === 'make_payment' && "Lipa mgahawani, daladala na madukani kwa NFC au Uso."}
                  {activeSection === 'virtual_cards' && "Simamia kadi yako ya mtandaoni na Kadi za Wanafunzi."}
                  {activeSection === 'transfer_exchange' && "Tuma pesa papo kwa papo bila makato au gawana bili."}
                  {activeSection === 'mobile_recharge' && "Nunua LUKU, Maji (DAWASA), King'amuzi na Vocha."}
                  {activeSection === 'p2p' && "Soko la P2P la kubadilishana sarafu kwa ulinzi wa BOT."}
                  {activeSection === 'history' && "Kumbukumbu na stakabadhi za EFD za miamala yako yote."}
                </p>
              </div>
            </div>

            {/* Search Bar & Fast Receipt Nav */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 md:min-w-[260px]">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Tafuta muamala au huduma..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl sm:rounded-2xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-[#3b66f5]"
                />
              </div>

              <button
                type="button"
                onClick={() => selectSection('history')}
                className="min-h-[38px] px-3 py-2 rounded-xl bg-white dark:bg-[#111625] hover:bg-neutral-50 dark:hover:bg-neutral-800 border border-neutral-200/80 dark:border-neutral-800 text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5 shadow-xs transition-colors shrink-0 cursor-pointer"
              >
                <Receipt className="w-4 h-4 text-[#3b66f5]" />
                <span className="hidden sm:inline">Stakabadhi</span>
              </button>
            </div>

          </div>

          {/* ACTIVATION GATE BANNER (LOCKED UNTIL FACE/PALM + TZS 10,500+ DEPOSIT) */}
          {isLockedForOnboarding && (
            <div className="rounded-2xl border border-amber-300/80 dark:border-amber-700/60 bg-white dark:bg-[#111625] overflow-hidden shadow-xs">
              <div className="p-4 sm:p-5 bg-amber-50/60 dark:bg-amber-950/20 border-b border-amber-200/70 dark:border-amber-800/40 flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-neutral-950 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm sm:text-base font-bold text-neutral-900 dark:text-white text-balance">
                      Kamilisha Hatua 2 Kufungua Pochi ya PapoPay
                    </h3>
                    <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      · Pochi Imefungwa
                    </span>
                  </div>
                  <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-0.5 leading-relaxed">
                    Vitufe vyote (Tuma, Toa, Lipa, Bili, Wakala) vimefungwa kwa usalama hadi usajili <strong>Uso au Kiganja</strong> na uweke kuanzia <strong className="tabular-nums">TZS {ACTIVATION_MIN_TZS.toLocaleString()}+</strong>.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-neutral-100 dark:divide-neutral-800">
                {/* Step 1: Face or Palm Biometrics */}
                <div className="p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
                      {hasEnrolledBiometric ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <ScanFace className="w-4 h-4 text-cyan-600 shrink-0" />
                      )}
                      <span>01. Sajili Uso au Kiganja</span>
                    </span>
                    <span className={`text-[11px] font-semibold ${
                      hasEnrolledBiometric
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}>
                      {hasEnrolledBiometric ? 'Imekamilika' : 'Inahitajika'}
                    </span>
                  </div>

                  {!hasEnrolledBiometric ? (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onMouseEnter={() => prefetchFaceModels(true).catch(() => {})}
                          onTouchStart={() => prefetchFaceModels(true).catch(() => {})}
                          onFocus={() => prefetchFaceModels(true).catch(() => {})}
                          onClick={() => {
                            prefetchFaceModels(true).catch(() => {});
                            setIsFaceRegisterModalOpen(true);
                          }}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <ScanFace className="w-4 h-4 shrink-0" />
                          <span>Sajili Uso</span>
                        </button>
                        <button
                          type="button"
                          onMouseEnter={() => prefetchPalmModels(true).catch(() => {})}
                          onTouchStart={() => prefetchPalmModels(true).catch(() => {})}
                          onFocus={() => prefetchPalmModels(true).catch(() => {})}
                          onClick={() => {
                            prefetchPalmModels(true).catch(() => {});
                            setIsPalmRegisterModalOpen(true);
                          }}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <Hand className="w-4 h-4 shrink-0" />
                          <span>Tumia Kiganja</span>
                        </button>
                      </div>
                      <p className="text-[11px] text-neutral-600 dark:text-neutral-300 leading-relaxed">
                        Kamera ya uso ikiwa hafifu, tumia <strong>Kiganja (Palm Pay)</strong> au tembelea <strong>Wakala aliye karibu</strong> akusajili.
                      </p>
                      {nearbyWakalas.length > 0 && (
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          Wakala karibu:{' '}
                          <span className="font-semibold text-neutral-700 dark:text-neutral-200">
                            {nearbyWakalas.slice(0, 3).map((w) => `${w.businessName} (${w.location})`).join(' · ')}
                          </span>
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                      Alama ya kibayometriki ({isFaceRegistered && isPalmRegistered ? 'Uso & Kiganja' : isPalmRegistered ? 'Kiganja' : 'Uso'}) imethibitishwa.
                    </p>
                  )}
                </div>

                {/* Step 2: Activation Deposit >= TZS 10,500 */}
                <div className="p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
                      {isWalletActivated ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Download className="w-4 h-4 text-[#3b66f5] shrink-0" />
                      )}
                      <span className="tabular-nums">02. Weka TZS {ACTIVATION_MIN_TZS.toLocaleString()}+</span>
                    </span>
                    <span className={`text-[11px] font-semibold ${
                      isWalletActivated
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}>
                      {isWalletActivated ? 'Imelipwa' : 'Inasubiri Malipo'}
                    </span>
                  </div>

                  {!isWalletActivated ? (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setTopUpAmount(String(ACTIVATION_MIN_TZS));
                            setTopUpMethod('clickpesa');
                            setIsTopUpModalOpen(true);
                          }}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-[#3b66f5] hover:bg-[#2f55e0] text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <Smartphone className="w-4 h-4 shrink-0" />
                          <span>USSD (10,500+)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTopUpAmount(String(ACTIVATION_MIN_TZS));
                            setTopUpMethod('lipanamba');
                            setIsTopUpModalOpen(true);
                          }}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <Banknote className="w-4 h-4 shrink-0" />
                          <span>Lipa {PAPO_LIPA_NAMBA}</span>
                        </button>
                      </div>
                      <p className="text-[11px] text-neutral-600 dark:text-neutral-300 leading-relaxed">
                        Thibitisha USSD Push, lipa Lipa Namba <strong className="tabular-nums">{PAPO_LIPA_NAMBA}</strong>, au weka kwa Wakala kufungua pochi papo hapo.
                      </p>
                    </>
                  ) : (
                    <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300 tabular-nums">
                      Malipo ya kuwasha pochi (TZS {ACTIVATION_MIN_TZS.toLocaleString()}+) yamethibitishwa.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* REAL ACCOUNT / KYC STATUS ALERT */}
          {isKycBannerVisible && !isLockedForOnboarding && (
            <div className={`px-3.5 py-3 rounded-2xl bg-white dark:bg-[#111625] border flex items-center justify-between gap-2.5 ${
              isKycVerified
                ? 'border-emerald-200/80 dark:border-emerald-900/40'
                : 'border-amber-200/80 dark:border-amber-900/40'
            }`}>
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={`w-8 h-8 rounded-xl text-white flex items-center justify-center shrink-0 ${
                  isKycVerified ? 'bg-emerald-500' : 'bg-amber-500'
                }`}>
                  {isKycVerified ? <Check className="w-4 h-4 stroke-[3]" /> : <Shield className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-white truncate">
                    {isKycVerified
                      ? 'Akaunti Imethibitishwa (NIDA & Face ID)'
                      : user?.uid && resolvedPhoneDigits.length < 9
                      ? 'Unganisha Namba ya Simu ya Mkoba Wako'
                      : 'Kamilisha Usalama wa Akaunti'}
                  </h4>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                    {isKycVerified
                      ? 'Salio na miamala yako inalindwa na usalama wa kiwango cha benki.'
                      : user?.uid && resolvedPhoneDigits.length < 9
                      ? 'Weka namba uliyotumia kwa Wakala au WhatsApp ili kuona salio na miamala yote.'
                      : 'Weka Transaction PIN na sajili Face ID kwa ulinzi kamili wa akaunti.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isKycVerified ? (
                  <span className="hidden sm:inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold whitespace-nowrap">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Imethibitishwa</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSecurityPhoneInput(
                        linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || linkedPhone || ''
                      );
                      setSecurityUsernameInput(usernameHandle ? usernameHandle.replace(/^@+/, '') : '');
                      setIsSecurityModalOpen(true);
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    Kamilisha
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsKycBannerVisible(false)}
                  aria-label="Funga taarifa"
                  className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-400 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* TRANSACTION PIN ONBOARDING BANNER (NON-BLOCKING) */}
          {(user?.uid || waToken) && !hasPinSet && !isPinOnboardingDismissed && (
            <div className="rounded-2xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-white truncate">
                    Weka Transaction PIN ya PapoPay (Tarakimu 4–6)
                  </p>
                  <p className="text-[11px] sm:text-xs text-neutral-600 dark:text-neutral-300">
                    PIN inahitajika kutuma pesa, kutoa kwa Wakala/Simu, au kulipa dukani kwa Face/Palm/NFC.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSecurityPhoneInput(
                      linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || linkedPhone || ''
                    );
                    setSecurityUsernameInput(usernameHandle ? usernameHandle.replace(/^@+/, '') : '');
                    setIsSecurityModalOpen(true);
                  }}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                >
                  Weka PIN Sasa
                </button>
                <button
                  type="button"
                  onClick={() => setIsPinOnboardingDismissed(true)}
                  aria-label="Funga tangazo la PIN"
                  className="p-1.5 rounded-lg hover:bg-amber-200/50 dark:hover:bg-amber-900/40 text-neutral-500 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 1: OVERVIEW (COMPACT & ORGANIZED DASHBOARD COCKPIT) */}
          {/* ========================================================================= */}
          {activeSection === 'overview' && (
            <div className="space-y-4 sm:space-y-5">
              
              {/* 1. COMPACT 4-COLUMN QUICK SERVICES GRID (NO MORE 12 GIANT STACKED BARS!) */}
              <section className="rounded-2xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800/80 p-3 sm:p-4">
                <div className="flex items-center justify-between mb-2.5 px-1">
                  <h2 className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                    Huduma za Haraka
                  </h2>
                  <button
                    type="button"
                    onClick={() => setIsMobileDrawerOpen(true)}
                    className="lg:hidden text-[11px] font-bold text-[#3b66f5] flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
                  >
                    <span>Menyu Yote</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-4 sm:grid-cols-4 lg:grid-cols-8 gap-1.5 sm:gap-2.5">
                  {[
                    {
                      label: 'Weka Pesa',
                      sub: 'Deposit',
                      icon: Download,
                      iconCls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400',
                      locked: false,
                      onClick: () => setIsTopUpModalOpen(true),
                    },
                    {
                      label: 'Toa Pesa',
                      sub: 'Withdraw',
                      icon: ArrowUpRight,
                      iconCls: 'bg-rose-50 dark:bg-rose-950/50 text-rose-500 dark:text-rose-400',
                      locked: isLockedForOnboarding,
                      onClick: () => {
                        if (!requireUnlockedWallet('kutoa pesa')) return;
                        selectSection('add_withdraw');
                      },
                    },
                    {
                      label: 'Tuma Pesa',
                      sub: '0% Ada',
                      icon: Send,
                      iconCls: 'bg-blue-50 dark:bg-blue-950/50 text-[#3b66f5] dark:text-blue-400',
                      locked: isLockedForOnboarding,
                      onClick: () => {
                        if (!requireUnlockedWallet('kutuma pesa')) return;
                        selectSection('transfer_exchange');
                      },
                    },
                    {
                      label: 'LUKU & Bili',
                      sub: 'Maji/TV',
                      icon: Zap,
                      iconCls: 'bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400',
                      locked: isLockedForOnboarding,
                      onClick: () => {
                        if (!requireUnlockedWallet('kulipa LUKU & bili')) return;
                        selectSection('mobile_recharge');
                      },
                    },
                    {
                      label: 'NFC Tap',
                      sub: 'Daladala',
                      icon: Radio,
                      iconCls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400',
                      locked: isLockedForOnboarding,
                      onClick: () => {
                        if (!requireUnlockedWallet('kulipa kwa NFC')) return;
                        selectSection('make_payment');
                      },
                    },
                    {
                      label: 'Face Pay',
                      sub: 'Uso',
                      icon: ScanFace,
                      iconCls: 'bg-cyan-50 dark:bg-cyan-950/50 text-cyan-600 dark:text-cyan-400',
                      locked: isLockedForOnboarding && hasEnrolledBiometric,
                      onHover: () => {
                        prefetchFaceModels(true).catch(() => {});
                      },
                      onClick: () => {
                        prefetchFaceModels(true).catch(() => {});
                        if (!hasEnrolledBiometric) {
                          setIsFaceRegisterModalOpen(true);
                          return;
                        }
                        if (!requireUnlockedWallet('kulipa kwa Uso (Face Pay)')) return;
                        selectSection('make_payment');
                        setNfcSubCategory('face');
                      },
                    },
                    {
                      label: 'Kadi & Basi',
                      sub: 'Wanafunzi',
                      icon: GraduationCap,
                      iconCls: 'bg-teal-50 dark:bg-teal-950/50 text-teal-600 dark:text-teal-400',
                      locked: isLockedForOnboarding,
                      onClick: () => {
                        if (!requireUnlockedWallet('kutumia kadi za wanafunzi na Mastercard')) return;
                        selectSection('virtual_cards');
                      },
                    },
                    {
                      label: 'WhatsApp',
                      sub: 'In-Chat',
                      icon: MessageSquare,
                      iconCls: 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300',
                      locked: false,
                      onClick: () => setIsWhatsAppModalOpen(true),
                    },
                  ].map((act) => {
                    const Icon = act.icon;
                    return (
                      <button
                        key={act.label}
                        type="button"
                        onMouseEnter={act.onHover}
                        onTouchStart={act.onHover}
                        onClick={act.onClick}
                        className={`relative min-h-[72px] p-1.5 sm:p-2 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800/60 border border-transparent hover:border-neutral-200/70 dark:hover:border-neutral-700/70 flex flex-col items-center justify-center text-center gap-1.5 transition-colors active:scale-95 cursor-pointer ${
                          act.locked ? 'opacity-70' : ''
                        }`}
                      >
                        {act.locked && (
                          <span
                            title="Pochi imefungwa"
                            className="absolute top-1 right-1 w-4 h-4 rounded-full bg-amber-500 text-neutral-950 flex items-center justify-center"
                          >
                            <Lock className="w-2.5 h-2.5" />
                          </span>
                        )}
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${act.iconCls}`}>
                          <Icon className="w-5 h-5" />
                        </div>
                        <span className="text-[11px] font-bold text-neutral-900 dark:text-white leading-tight truncate max-w-full">
                          {act.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 2. COMPACT 2x2 KPI & AI TERMINALS ROW */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
                
                {/* KPI 1: Deposit Total */}
                <div 
                  onClick={() => setIsTopUpModalOpen(true)}
                  className="p-3 sm:p-4 rounded-2xl sm:rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800/80 shadow-xs hover:shadow-md transition-all cursor-pointer flex items-center justify-between gap-2 group"
                >
                  <div className="min-w-0">
                    <span className="text-[10px] sm:text-xs text-neutral-500 font-semibold block truncate">
                      Jumla Deposit
                    </span>
                    <h3 className="text-sm sm:text-lg font-black font-mono tabular-nums text-neutral-900 dark:text-white truncate mt-0.5">
                      {formatAmount(totalDepositsTZS)}
                    </h3>
                  </div>
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center shrink-0">
                    <Download className="w-4 h-4 sm:w-5 sm:h-5" />
                  </div>
                </div>

                {/* KPI 2: Withdraw Total */}
                <div 
                  onClick={() => selectSection('add_withdraw')}
                  className="p-3 sm:p-4 rounded-2xl sm:rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800/80 shadow-xs hover:shadow-md transition-all cursor-pointer flex items-center justify-between gap-2 group"
                >
                  <div className="min-w-0">
                    <span className="text-[10px] sm:text-xs text-neutral-500 font-semibold block truncate">
                      Jumla Withdraw
                    </span>
                    <h3 className="text-sm sm:text-lg font-black font-mono tabular-nums text-neutral-900 dark:text-white truncate mt-0.5">
                      {formatAmount(totalWithdrawsTZS)}
                    </h3>
                  </div>
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-500 flex items-center justify-center shrink-0">
                    <ArrowUpRight className="w-4 h-4 sm:w-5 sm:h-5" />
                  </div>
                </div>

                {/* KPI 3: Sarafu & Exchange */}
                <div 
                  onClick={() => {
                    if (!requireUnlockedWallet('kutumia Soko la P2P na kutuma pesa')) return;
                    selectSection('transfer_exchange');
                  }}
                  className="p-3 sm:p-4 rounded-2xl sm:rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800/80 shadow-xs hover:shadow-md transition-all cursor-pointer flex items-center justify-between gap-2 group"
                >
                  <div className="min-w-0">
                    <span className="text-[10px] sm:text-xs text-neutral-500 font-semibold flex items-center gap-1 truncate">
                      Sarafu &amp; P2P
                      {isLockedForOnboarding && <Lock className="w-3 h-3 text-amber-500 shrink-0" />}
                    </span>
                    <h3 className="text-sm sm:text-lg font-black font-mono tabular-nums text-neutral-900 dark:text-white truncate mt-0.5">
                      {formatAmount(totalP2PTransferTZS)}
                    </h3>
                  </div>
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 flex items-center justify-center shrink-0">
                    {isLockedForOnboarding ? <Lock className="w-4 h-4 text-amber-500" /> : <ArrowLeftRight className="w-4 h-4 sm:w-5 sm:h-5" />}
                  </div>
                </div>

                {/* KPI 4: Reward Coins */}
                <div 
                  onClick={() => toast.success(`Una pointi ${coinsBalance} za zawadi za PapoPay!`)}
                  className="p-3 sm:p-4 rounded-2xl sm:rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800/80 shadow-xs hover:shadow-md transition-all cursor-pointer flex items-center justify-between gap-2 group"
                >
                  <div className="min-w-0">
                    <span className="text-[10px] sm:text-xs text-neutral-500 font-semibold block truncate">
                      Zawadi (CashBack)
                    </span>
                    <h3 className="text-sm sm:text-lg font-black font-mono tabular-nums text-neutral-900 dark:text-white truncate mt-0.5">
                      {coinsBalance} Coins
                    </h3>
                  </div>
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-500 flex items-center justify-center shrink-0">
                    <Trophy className="w-4 h-4 sm:w-5 sm:h-5" />
                  </div>
                </div>

              </div>

              {/* 3. VITUO VYA BIASHARA & AI (OPERATOR ROLES ONLY) */}
              {isOperatorUser && (
                <div className="grid grid-cols-3 gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setIsKioskModalOpen(true)}
                    className="p-2.5 sm:p-3.5 rounded-2xl bg-white dark:bg-[#111625] border border-cyan-300/60 dark:border-cyan-800/60 hover:border-cyan-500 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-all active:scale-95 cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                        <Store className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-neutral-900 dark:text-white truncate">Kiosk BRT</p>
                        <p className="text-[10px] text-cyan-600 dark:text-cyan-400 font-semibold truncate">Mageti AI</p>
                      </div>
                    </div>
                    <ArrowUpRight className="hidden sm:block w-4 h-4 text-cyan-500 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsVisionCheckoutOpen(true)}
                    className="p-2.5 sm:p-3.5 rounded-2xl bg-white dark:bg-[#111625] border border-emerald-300/60 dark:border-emerald-800/60 hover:border-emerald-500 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-all active:scale-95 cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <Scan className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-neutral-900 dark:text-white truncate">Kaunta YOLO</p>
                        <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold truncate">Smart Cart</p>
                      </div>
                    </div>
                    <ArrowUpRight className="hidden sm:block w-4 h-4 text-emerald-500 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsWakalaModalOpen(true)}
                    className="p-2.5 sm:p-3.5 rounded-2xl bg-white dark:bg-[#111625] border border-teal-300/60 dark:border-teal-800/60 hover:border-teal-500 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-all active:scale-95 cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-teal-500/15 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                        <Banknote className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-neutral-900 dark:text-white truncate">Wakala POS</p>
                        <p className="text-[10px] text-teal-600 dark:text-teal-400 font-semibold truncate">Cash-In/Out</p>
                      </div>
                    </div>
                    <ArrowUpRight className="hidden sm:block w-4 h-4 text-teal-500 shrink-0" />
                  </button>
                </div>
              )}

              {/* 4. ANALYTICS SPARKLINE CARDS (SIDE-BY-SIDE EVEN ON MOBILE FOR COMPACTNESS) */}
              <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
                
                {/* Deposits Chart Card */}
                <div className="p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800/80 shadow-xs space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <div>
                      <div className="flex items-center gap-1 text-emerald-600">
                        <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        <span className="text-xs sm:text-sm font-black text-neutral-900 dark:text-white">Deposits</span>
                      </div>
                      <span className="text-[10px] sm:text-xs text-neutral-400">Siku 7</span>
                    </div>
                    <span className="text-sm sm:text-lg font-black font-mono tabular-nums text-emerald-600">
                      {formatAmount(sevenDayDepositsTZS)}
                    </span>
                  </div>

                  {/* Sparkline chart */}
                  <div className="pt-1">
                    <div className="h-14 sm:h-24 w-full flex items-end justify-between border-b border-neutral-100 dark:border-neutral-800 pb-1.5 relative">
                      <svg className="w-full h-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 700 100">
                        <path
                          d={sevenDayDepositPath}
                          fill="none"
                          stroke="#10b981"
                          strokeWidth="4"
                        />
                      </svg>
                    </div>
                    <div className="flex justify-between text-[9px] sm:text-[11px] font-bold text-neutral-400 mt-1.5">
                      {sevenDayLabels.map((lbl, idx) => (
                        <span key={`dep-${idx}`}>{lbl}</span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Withdrawals Chart Card */}
                <div className="p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800/80 shadow-xs space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <div>
                      <div className="flex items-center gap-1 text-rose-500">
                        <ArrowUpRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        <span className="text-xs sm:text-sm font-black text-neutral-900 dark:text-white">Matumizi</span>
                      </div>
                      <span className="text-[10px] sm:text-xs text-neutral-400">Siku 7</span>
                    </div>
                    <span className="text-sm sm:text-lg font-black font-mono tabular-nums text-rose-500">
                      {formatAmount(sevenDaySpendTZS)}
                    </span>
                  </div>

                  {/* Sparkline chart */}
                  <div className="pt-1">
                    <div className="h-14 sm:h-24 w-full flex items-end justify-between border-b border-neutral-100 dark:border-neutral-800 pb-1.5 relative">
                      <svg className="w-full h-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 700 100">
                        <path
                          d={sevenDaySpendPath}
                          fill="none"
                          stroke="#f43f5e"
                          strokeWidth="4"
                        />
                      </svg>
                    </div>
                    <div className="flex justify-between text-[9px] sm:text-[11px] font-bold text-neutral-400 mt-1.5">
                      {sevenDayLabels.map((lbl, idx) => (
                        <span key={`spend-${idx}`}>{lbl}</span>
                      ))}
                    </div>
                  </div>
                </div>

              </div>

              {/* 5. COMPACT WHATSAPP & NFC PROMO STRIP */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 sm:gap-4">
                {/* WhatsApp In-Chat Compact Banner */}
                <div
                  onClick={() => setIsWhatsAppModalOpen(true)}
                  className="p-4 rounded-2xl sm:rounded-3xl bg-gradient-to-r from-[#075E54] via-[#0d7367] to-[#128C7E] text-white shadow-md hover:shadow-lg transition-all cursor-pointer flex flex-col justify-between gap-3 group"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-sm text-white flex items-center justify-center shrink-0">
                      <MessageSquare className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-black tracking-tight">
                        PapoPay Kwenye WhatsApp
                      </h3>
                      <p className="text-[11px] sm:text-xs text-emerald-100 mt-0.5 line-clamp-2">
                        Angalia salio, tuma pesa 0% ada, lipa LUKU na unda kadi za malipo moja kwa moja ndani ya WhatsApp.
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!requireUnlockedWallet('kuunda link ya malipo')) return;
                        setCreatedPayLink(null);
                        setIsPayLinkModalOpen(true);
                      }}
                      className="min-h-[40px] px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {isLockedForOnboarding ? <Lock className="w-3.5 h-3.5 text-amber-300" /> : <Link2 className="w-3.5 h-3.5" />}
                      <span>Unda Link</span>
                    </button>
                    <div className="min-h-[40px] px-3 py-2 rounded-xl bg-white text-[#075E54] font-black text-xs flex items-center justify-center gap-1.5 group-hover:bg-emerald-50 transition-colors">
                      <span>Fungua Chat</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </div>
                  </div>
                </div>

                {/* NFC Tap & FacePay Compact Banner */}
                <div className="p-4 rounded-2xl sm:rounded-3xl bg-gradient-to-r from-blue-900 via-indigo-950 to-neutral-900 text-white shadow-md flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold border border-emerald-500/30">
                      <Radio className="w-3 h-3 animate-pulse" />
                      <span>NFC, QR &amp; Lipa kwa Uso</span>
                    </div>
                    <h3 className="text-sm sm:text-base font-black tracking-tight">
                      Lipa Duka, Mgahawa au Kituo Papo Hapo
                    </h3>
                    <p className="text-[11px] sm:text-xs text-neutral-300 line-clamp-2">
                      Chagua kituo kilichothibitishwa au weka Namba ya Kituo kulipa kwa NFC, QR, PIN au Uso.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!requireUnlockedWallet('kulipa kituo / NFC')) return;
                        selectSection('make_payment');
                        setNfcSubCategory('nfc_qr');
                      }}
                      className="min-h-[40px] px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-neutral-950 font-black text-xs flex items-center justify-center gap-1.5 transition-transform active:scale-95 cursor-pointer"
                    >
                      {isLockedForOnboarding ? <Lock className="w-3.5 h-3.5" /> : <QrCode className="w-3.5 h-3.5" />}
                      <span>Lipa Kituo / NFC</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!hasEnrolledBiometric) {
                          setIsFaceRegisterModalOpen(true);
                          return;
                        }
                        if (!requireUnlockedWallet('kulipa kwa Uso / Kiganja')) return;
                        selectSection('make_payment');
                        setNfcSubCategory('face');
                      }}
                      className="min-h-[40px] px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-black text-xs flex items-center justify-center gap-1.5 backdrop-blur-md transition-transform active:scale-95 cursor-pointer"
                    >
                      <ScanFace className="w-3.5 h-3.5" />
                      <span>Uso &amp; Kiganja</span>
                    </button>
                  </div>
                </div>
              </div>

            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 2: ADD & WITHDRAW FUNDS (WEB VIEW COMPLETE SUITE) */}
          {/* ========================================================================= */}
          {activeSection === 'add_withdraw' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              
              {/* Left Column: Weka Salio (Deposit) */}
              <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-5">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                    <Download className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-neutral-900 dark:text-white">
                      Weka Salio (Deposit Funds)
                    </h3>
                    <p className="text-xs text-neutral-500">M-Pesa, Tigo Pesa, Airtel Money, Halopesa, Visa</p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="p-3.5 rounded-2xl bg-cyan-50 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800/60 text-xs text-cyan-900 dark:text-cyan-200 flex items-start gap-2.5">
                    <ScanFace className="w-4 h-4 text-cyan-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-black">Weka au Toa Cash Papo Hapo kwa Wakala (Uso / Kiganja)</p>
                      <p className="opacity-85 mt-0.5">
                        Kwa huduma ya pesa taslimu bila mtandao wa simu, fika kwa Wakala yeyote wa PapoPay ukiwa na <strong>Face ID, Palm Pay au Namba ya Simu</strong>.
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold uppercase text-neutral-400 block mb-2">
                      Chagua Mtandao / Njia ya Malipo
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {[
                        { id: 'snippe', name: 'Snippe Instant Push', color: 'border-indigo-500 text-indigo-700' },
                        { id: 'lipanamba', name: `Lipa Namba ${PAPO_LIPA_NAMBA}`, color: 'border-emerald-500 text-emerald-700' },
                        { id: 'clickpesa', name: 'ClickPesa USSD Push', color: 'border-amber-500 text-amber-700' },
                        { id: 'mpesa', name: 'M-Pesa', color: 'border-red-500 text-red-600' },
                        { id: 'tigopesa', name: 'Tigo Pesa', color: 'border-blue-500 text-blue-600' },
                        { id: 'airtel', name: 'Airtel Money', color: 'border-red-600 text-red-600' },
                        { id: 'halopesa', name: 'HaloPesa', color: 'border-orange-500 text-orange-600' },
                      ].map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setTopUpMethod(m.id as any)}
                          className={`p-3 rounded-2xl border text-xs font-bold text-center transition-all cursor-pointer ${
                            topUpMethod === m.id
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-600 text-emerald-700 dark:text-emerald-300 shadow-xs'
                              : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                          }`}
                        >
                          {m.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  {topUpMethod === 'snippe' && (
                    <div className="p-3.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-200 space-y-1">
                      <p className="font-black">Snippe Instant Mobile Money Push (M-Pesa, Mixx by Yas, Airtel, HaloPesa)</p>
                      <p className="opacity-85">
                        {walletSettings.snippeConfigured
                          ? 'Ingiza namba yako ya simu na kiasi — utapokea menu ya PIN moja kwa moja kwenye simu na salio litaongezeka papo hapo.'
                          : `Snippe bado haijawekewa API keys — mfumo utatengeneza ombi la Lipa Namba ${PAPO_LIPA_NAMBA} kiotomatiki bila kukwama.`}
                      </p>
                    </div>
                  )}

                  {topUpMethod === 'clickpesa' && (
                    <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                      <p className="font-black">ClickPesa Mobile Money USSD Push (M-Pesa, Mixx/Tigo, Airtel, Halopesa)</p>
                      <p className="opacity-85">
                        {walletSettings.clickpesaConfigured
                          ? 'Ingiza namba yako ya simu na kiasi — utapokea menu ya PIN papo hapo na pochi itaongezeka kiotomatiki.'
                          : `ClickPesa bado haijaunganishwa na funguo za moja kwa moja — mfumo utatengeneza ombi la Lipa Namba ${PAPO_LIPA_NAMBA} papo hapo bila kukwama.`}
                      </p>
                    </div>
                  )}

                  {topUpMethod === 'lipanamba' && (
                    <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                            Lipa Namba Rasmi • {PAPO_LIPA_NAMBA_NAME}
                          </p>
                          <p className="text-2xl font-black font-mono text-emerald-900 dark:text-emerald-100">
                            {PAPO_LIPA_NAMBA}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(PAPO_LIPA_NAMBA);
                            toast.success(`Lipa Namba ${PAPO_LIPA_NAMBA} imenakiliwa!`);
                          }}
                          className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>Nakili</span>
                        </button>
                      </div>
                      <p className="text-xs text-emerald-800 dark:text-emerald-200">
                        Lipa kwenda <strong>{PAPO_LIPA_NAMBA}</strong> ({PAPO_LIPA_NAMBA_NAME}) kisha weka namba ya muamala (SMS) hapa chini na ubonyeze kitufe ili Admin athibitishe:
                      </p>
                      <input
                        type="text"
                        value={topUpLipaRef}
                        onChange={(e) => setTopUpLipaRef(e.target.value)}
                        placeholder="Namba ya Muamala / SMS (mf. BH82K9...)"
                        className="w-full bg-white dark:bg-neutral-900 border border-emerald-200 dark:border-emerald-700 px-3.5 py-2.5 rounded-xl text-xs font-mono font-bold"
                      />
                    </div>
                  )}

                  <div>
                    <label className="text-xs font-bold uppercase text-neutral-400 block mb-2">
                      Kiasi cha Kuweka (TZS){isAuthenticatedSession && !isWalletActivated ? ` • Chini ni ${ACTIVATION_MIN_TZS.toLocaleString()}` : ''}
                    </label>
                    <div className="grid grid-cols-4 gap-2 mb-2">
                      {(isAuthenticatedSession && !isWalletActivated
                        ? ['10500', '20000', '50000', '100000']
                        : ['10000', '25000', '50000', '100000']
                      ).map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setTopUpAmount(amt)}
                          className={`py-2 rounded-xl text-xs font-mono font-bold transition-all border ${
                            topUpAmount === amt
                              ? 'bg-[#3b66f5] text-white border-[#3b66f5]'
                              : 'bg-neutral-50 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
                          }`}
                        >
                          {Number(amt).toLocaleString()}
                        </button>
                      ))}
                    </div>
                    <input
                      type="number"
                      min={isAuthenticatedSession && !isWalletActivated ? ACTIVATION_MIN_TZS : 500}
                      value={topUpAmount}
                      onChange={(e) => setTopUpAmount(e.target.value)}
                      className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-base font-mono font-bold focus:outline-none focus:border-[#3b66f5]"
                    />
                  </div>

                  {depositFeePreview.platformFee > 0 && (
                    <div className="p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700 text-xs space-y-1">
                      <div className="flex justify-between">
                        <span className="text-neutral-500">Itakayoingia Pochi:</span>
                        <span className="font-mono font-bold">TZS {depositFeePreview.amount.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-neutral-500">Ada ya Mfumo:</span>
                        <span className="font-mono font-bold text-amber-600">TZS {depositFeePreview.platformFee.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-neutral-200 dark:border-neutral-700 font-black">
                        <span>Jumla ya Kulipa:</span>
                        <span className="font-mono text-emerald-600">TZS {depositFeePreview.totalPayable.toLocaleString()}</span>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                      Namba ya Simu ya Malipo
                    </label>
                    {resolvedPhoneDigits.length >= 9 && !isEditingTopUpPhone ? (
                      <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs">
                        <span className="font-mono font-bold text-emerald-800 dark:text-emerald-200">
                          📱 +255{resolvedPhoneDigits.slice(-9)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsEditingTopUpPhone(true)}
                          className="text-[11px] font-bold text-[#3b66f5] underline cursor-pointer"
                        >
                          Badilisha
                        </button>
                      </div>
                    ) : (
                      <input
                        type="tel"
                        value={topUpPhone}
                        onChange={(e) => setTopUpPhone(e.target.value)}
                        placeholder="0712345678"
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-sm font-mono font-bold"
                      />
                    )}
                  </div>

                  {topUpStatusNote && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 font-semibold flex items-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                      <span>{topUpStatusNote}</span>
                    </div>
                  )}

                  <button
                    disabled={isProcessingTopUp}
                    onClick={handleExecuteTopUp}
                    className="w-full py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
                  >
                    {isProcessingTopUp ? (
                      <RefreshCw className="w-5 h-5 animate-spin" />
                    ) : (
                      <Download className="w-5 h-5" />
                    )}
                    <span>
                      {topUpMethod === 'lipanamba'
                        ? `Nimelipa TZS ${Number(topUpAmount || 0).toLocaleString()} (Lipa Namba ${PAPO_LIPA_NAMBA})`
                        : topUpMethod === 'snippe'
                        ? `Tuma Snippe Push (TZS ${depositFeePreview.totalPayable.toLocaleString()})`
                        : topUpMethod === 'clickpesa'
                        ? `Tuma ClickPesa Push (TZS ${depositFeePreview.totalPayable.toLocaleString()})`
                        : `Weka TZS ${Number(topUpAmount || 0).toLocaleString()} Kwenye PapoPay`}
                    </span>
                  </button>
                </div>
              </div>

              {/* Right Column: Withdraw Money (Mobile Money & Wakala Cash-Out) */}
              <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center font-bold">
                      {isLockedForOnboarding ? <Lock className="w-6 h-6 text-amber-500" /> : <ArrowUpRight className="w-6 h-6" />}
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-neutral-900 dark:text-white">
                        Withdraw Money (Toa Pesa)
                      </h3>
                      <p className="text-xs text-neutral-500">M-Pesa, Tigo Pesa, Airtel Money, HaloPesa au Wakala</p>
                    </div>
                  </div>
                  {isLockedForOnboarding && (
                    <span className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-black uppercase">
                      Imefungwa
                    </span>
                  )}
                </div>

                {isLockedForOnboarding && (
                  <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Kutoa pesa kumefungwa hadi usajili <strong>Uso au Kiganja</strong> na uweke kuanzia <strong>TZS {ACTIVATION_MIN_TZS.toLocaleString()}+</strong> upande wa kushoto.
                    </span>
                  </div>
                )}

                {/* Channel Toggle: Mobile Money Networks vs Wakala Cash-Out */}
                <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-neutral-100 dark:bg-neutral-800">
                  <button
                    type="button"
                    onClick={() => setWithdrawMode('mobile_money')}
                    className={`py-2.5 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${
                      withdrawMode === 'mobile_money'
                        ? 'bg-white dark:bg-neutral-900 text-rose-600 shadow-xs'
                        : 'text-neutral-600 dark:text-neutral-400'
                    }`}
                  >
                    📱 Mobile Money (M-Pesa / Tigo...)
                  </button>
                  <button
                    type="button"
                    onClick={() => setWithdrawMode('wakala')}
                    className={`py-2.5 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${
                      withdrawMode === 'wakala'
                        ? 'bg-white dark:bg-neutral-900 text-blue-600 shadow-xs'
                        : 'text-neutral-600 dark:text-neutral-400'
                    }`}
                  >
                    🏪 Wakala Cash-Out (NFC)
                  </button>
                </div>

                {withdrawMode === 'mobile_money' ? (
                  <div className="space-y-4">
                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-2">
                        Chagua Mtandao wa Simu
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { id: 'MPESA' as const, label: 'M-Pesa (Vodacom)' },
                          { id: 'TIGO' as const, label: 'Tigo Pesa (Mixx)' },
                          { id: 'AIRTEL' as const, label: 'Airtel Money' },
                          { id: 'HALOPESA' as const, label: 'HaloPesa' },
                        ].map((net) => {
                          const enabled = walletSettings.enabledNetworks?.[net.id] !== false;
                          return (
                            <button
                              key={net.id}
                              type="button"
                              disabled={!enabled}
                              onClick={() => setWithdrawNetwork(net.id)}
                              className={`p-3 rounded-2xl border text-xs font-bold text-left flex items-center justify-between transition-all cursor-pointer ${
                                !enabled
                                  ? 'opacity-45 cursor-not-allowed bg-neutral-100 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-400'
                                  : withdrawNetwork === net.id
                                  ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-500 text-rose-700 dark:text-rose-300 shadow-xs'
                                  : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                              }`}
                            >
                              <span>{net.label}</span>
                              {!enabled && <span className="text-[9px] uppercase text-red-500">Zimwa</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                        Namba ya Simu ya Mpokeaji
                      </label>
                      <input
                        type="tel"
                        placeholder="Mfano: 0754123456"
                        value={withdrawPhone}
                        onChange={(e) => setWithdrawPhone(e.target.value)}
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-sm font-mono font-bold focus:outline-none focus:border-rose-500"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                        Kiasi cha Kutoa (TZS)
                      </label>
                      <input
                        type="number"
                        value={withdrawAmount}
                        onChange={(e) => setWithdrawAmount(e.target.value)}
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-base font-mono font-bold focus:outline-none focus:border-rose-500"
                      />
                    </div>

                    {/* Fee & Total Summary */}
                    <div className="p-3.5 rounded-2xl bg-neutral-50 dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700 text-xs space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-neutral-500">Kiasi cha Kutoa:</span>
                        <span className="font-mono font-bold">TZS {withdrawAmtNum.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-neutral-500">
                          {mobileWithdrawBreakdown.mode === 'clickpesa_markup'
                            ? 'Ada ya Kutoa (Mtandao + Huduma):'
                            : `Ada ya Mtandao (${walletSettings.withdrawalFeePercent}%):`}
                        </span>
                        <span className="font-mono font-bold text-amber-600">TZS {computedWithdrawFee.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between pt-1.5 border-t border-neutral-200 dark:border-neutral-700 font-black">
                        <span>Jumla Itakayotengwa:</span>
                        <span className="font-mono text-rose-600">TZS {(withdrawAmtNum + computedWithdrawFee).toLocaleString()}</span>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold uppercase text-neutral-400">
                          Transaction PIN (Tarakimu 4–6)
                        </label>
                        {!hasPinSet && (
                          <button
                            type="button"
                            onClick={() => setIsSecurityModalOpen(true)}
                            className="text-[11px] font-bold text-[#3b66f5] underline cursor-pointer"
                          >
                            Weka PIN Kwanza
                          </button>
                        )}
                      </div>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="••••"
                        value={withdrawPin}
                        onChange={(e) => setWithdrawPin(e.target.value.replace(/\D/g, ''))}
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-base font-mono font-bold tracking-widest focus:outline-none focus:border-rose-500"
                      />
                    </div>

                    {withdrawError && (
                      <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-600 dark:text-red-300 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{withdrawError}</span>
                      </div>
                    )}

                    <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Kwa usalama wa fedha zako, kiasi kinachotolewa kinahifadhiwa kwenye <strong>Reserved Escrow (PENDING)</strong> hadi malipo yatakapothibitishwa kukamilika na mtandao. Kikishindikana, kinarudishwa kiotomatiki.
                      </span>
                    </div>

                    <button
                      disabled={isMobileWithdrawing}
                      onClick={handleExecuteMobileWithdrawal}
                      className="w-full py-4 rounded-2xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 disabled:opacity-60 text-white font-black text-sm uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
                    >
                      {isMobileWithdrawing ? <RefreshCw className="w-5 h-5 animate-spin" /> : <ArrowUpRight className="w-5 h-5" />}
                      <span>Thibitisha &amp; Toa TZS {withdrawAmtNum.toLocaleString()}</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-1.5">
                        Aina ya Muamala wa Kituo (QR / Code + PIN)
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setStationOperationType('wakala_withdraw')}
                          className={`py-2.5 px-3 rounded-xl text-xs font-black border transition-all ${
                            stationOperationType === 'wakala_withdraw'
                              ? 'bg-rose-600 text-white border-rose-600'
                              : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                          }`}
                        >
                          Toa Cash kwa Wakala
                        </button>
                        <button
                          type="button"
                          onClick={() => setStationOperationType('merchant_pay')}
                          className={`py-2.5 px-3 rounded-xl text-xs font-black border transition-all ${
                            stationOperationType === 'merchant_pay'
                              ? 'bg-[#3b66f5] text-white border-[#3b66f5]'
                              : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                          }`}
                        >
                          Lipa Duka / POS
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                        Namba ya Kituo cha Wakala / Duka (Station Code)
                      </label>
                      {verifiedStations.filter((st) => (stationOperationType === 'wakala_withdraw' ? st.role === 'wakala' : st.role === 'merchant')).length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mb-2">
                          {verifiedStations
                            .filter((st) => (stationOperationType === 'wakala_withdraw' ? st.role === 'wakala' : st.role === 'merchant'))
                            .slice(0, 6)
                            .map((st) => (
                              <button
                                key={st.uid}
                                type="button"
                                onClick={() => {
                                  setStationCodeInput(st.stationCode);
                                  setSelectedAgent(st.stationCode);
                                }}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                                  (stationCodeInput || selectedAgent) === st.stationCode
                                    ? 'bg-rose-600 text-white border-rose-600'
                                    : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:border-rose-400'
                                }`}
                              >
                                {st.businessName} ({st.stationCode})
                              </button>
                            ))}
                        </div>
                      )}
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Mfano: TZ-WAKALA-9689-DAR au TZ-POS-..."
                          value={stationCodeInput || selectedAgent}
                          onChange={(e) => {
                            setStationCodeInput(e.target.value.toUpperCase());
                            setSelectedAgent(e.target.value.toUpperCase());
                          }}
                          className="flex-1 min-w-0 bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-sm font-mono font-bold uppercase focus:outline-none focus:border-rose-500"
                        />
                        <button
                          type="button"
                          onClick={() => setQrScanTarget('station_withdraw')}
                          className="px-3.5 py-3 rounded-2xl bg-[#3b66f5] hover:bg-[#2f55e0] text-white font-black text-xs flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95 transition-all"
                          title="Skani QR Code ya Kituo"
                        >
                          <QrCode className="w-4 h-4" />
                          <span className="hidden sm:inline">Skani QR</span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                        Kiasi (TZS)
                      </label>
                      <input
                        type="number"
                        value={withdrawAmount}
                        onChange={(e) => setWithdrawAmount(e.target.value)}
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-base font-mono font-bold focus:outline-none focus:border-rose-500"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                        Transaction PIN Yako (Tarakimu 4–6)
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="••••"
                        value={stationPinInput}
                        onChange={(e) => setStationPinInput(e.target.value.replace(/\D/g, ''))}
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-base font-mono font-bold tracking-widest focus:outline-none focus:border-rose-500"
                      />
                    </div>

                    {stationOperationType === 'wakala_withdraw' && withdrawAmtNum > 0 && (
                      <div className="p-3.5 rounded-2xl bg-neutral-50 dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700 text-xs space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-neutral-500">Cash Utakayopokea kwa Wakala:</span>
                          <span className="font-mono font-bold">TZS {wakalaCashOutBreakdown.cashToCustomer.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-neutral-500">Ada ya Kutoa kwa Wakala:</span>
                          <span className="font-mono font-bold text-amber-600">TZS {wakalaCashOutBreakdown.customerFee.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between pt-1.5 border-t border-neutral-200 dark:border-neutral-700 font-black">
                          <span>Jumla Itakayokatwa Pochi:</span>
                          <span className="font-mono text-rose-600">TZS {wakalaCashOutBreakdown.totalCustomerDebit.toLocaleString()}</span>
                        </div>
                      </div>
                    )}

                    <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                      <Info className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>Kila muamala unathibitishwa moja kwa moja kwenye kanzidata ya seva na kituo husika kitapokea taarifa papo hapo.</span>
                    </div>

                    <button
                      disabled={isNfcWithdrawing}
                      onClick={() => handleNfcWithdrawCash(stationCodeInput || selectedAgent, Number(withdrawAmount || 0))}
                      className="w-full py-4 rounded-2xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 text-white font-black text-sm uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
                    >
                      {isNfcWithdrawing ? (
                        <RefreshCw className="w-5 h-5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-5 h-5" />
                      )}
                      <span>
                        {stationOperationType === 'wakala_withdraw'
                          ? `Thibitisha & Toa TZS ${Number(withdrawAmount || 0).toLocaleString()}`
                          : `Thibitisha & Lipa TZS ${Number(withdrawAmount || 0).toLocaleString()}`}
                      </span>
                    </button>
                  </div>
                )}
              </div>

            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 3: REAL SERVER-BACKED NFC, QR & BIOMETRIC PAYMENTS (NO DEMO DATA) */}
          {/* ========================================================================= */}
          {activeSection === 'make_payment' && (
            <div className="space-y-6">
              {/* Clean Segmented Navigation Header */}
              <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-black text-neutral-900 dark:text-white flex items-center gap-2">
                      <Radio className="w-5 h-5 text-emerald-600" />
                      <span>Malipo ya NFCPay, FacePay &amp; PalmPay</span>
                    </h3>
                    <p className="text-xs text-neutral-500">
                      Onyesha QR/NFC Pass yako kwenye Merchant POS (au sajili Uso na Kiganja), kisha weka PIN yako kuthibitisha malipo dukani au weka namba ya kituo hapa chini.
                    </p>
                  </div>
                </div>

                <div className={`grid gap-2 p-1 rounded-2xl bg-neutral-100 dark:bg-neutral-900 ${isOperatorUser ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  <button
                    type="button"
                    onClick={() => setNfcSubCategory('nfc_qr')}
                    className={`py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      nfcSubCategory === 'nfc_qr'
                        ? 'bg-[#3b66f5] text-white shadow-sm'
                        : 'text-neutral-600 dark:text-neutral-300 hover:bg-white/60 dark:hover:bg-neutral-800'
                    }`}
                  >
                    <QrCode className="w-4 h-4 shrink-0" />
                    <span>Lipa Kituo / NFC</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setNfcSubCategory('face')}
                    className={`py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      nfcSubCategory === 'face'
                        ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white shadow-sm'
                        : 'text-neutral-600 dark:text-neutral-300 hover:bg-white/60 dark:hover:bg-neutral-800'
                    }`}
                  >
                    <ScanFace className="w-4 h-4 shrink-0" />
                    <span>Uso &amp; Kiganja</span>
                  </button>

                  {isOperatorUser && (
                    <button
                      type="button"
                      onClick={() => setNfcSubCategory('vision_checkout')}
                      className={`py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        nfcSubCategory === 'vision_checkout'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-neutral-600 dark:text-neutral-300 hover:bg-white/60 dark:hover:bg-neutral-800'
                      }`}
                    >
                      <Scan className="w-4 h-4 shrink-0" />
                      <span>Kaunta (YOLO)</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 1. REAL NFC / QR / MERCHANT STATION PAYMENT */}
              {nfcSubCategory === 'nfc_qr' && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Left: Live Merchant Directory + Real Checkout Form */}
                  <div className="lg:col-span-2 p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h4 className="text-base font-black text-neutral-900 dark:text-white">
                          Lipa Mfanyabiashara au Kituo Halisi
                        </h4>
                        <p className="text-xs text-neutral-500">
                          Kiasi kinakatwa kwenye salio lako la seva na kuingia moja kwa moja kwenye akaunti ya mpokeaji.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setQrScanTarget('merchant_nfc')}
                          className="px-3.5 py-2 rounded-xl bg-[#3b66f5] hover:bg-[#2f55e0] text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer active:scale-95 transition-all"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>Skani QR</span>
                        </button>
                        <button
                          type="button"
                          disabled={isWebNfcScanning}
                          onClick={handleStartWebNfcScan}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer"
                        >
                          <Radio className={`w-3.5 h-3.5 ${isWebNfcScanning ? 'animate-ping' : ''}`} />
                          <span>{isWebNfcScanning ? 'Inasubiri NFC...' : 'Soma Stika ya NFC'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Category Selector */}
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { id: 'restaurant', label: 'Mgahawa / Chakula', icon: Utensils },
                        { id: 'transport', label: 'Usafiri / Nauli', icon: Bus },
                        { id: 'retail', label: 'Duka / Huduma', icon: Store },
                      ].map((opt) => {
                        const Icon = opt.icon;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setNfcCategoryChoice(opt.id as any)}
                            className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                              nfcCategoryChoice === opt.id
                                ? 'bg-[#3b66f5]/10 text-[#3b66f5] border-[#3b66f5]'
                                : 'bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Live Approved Stations Directory */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold uppercase text-neutral-400">
                          Vituo Vilivyothibitishwa ({verifiedStations.length})
                        </label>
                        <div className="relative w-48 sm:w-60">
                          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={nfcMerchantQuery}
                            onChange={(e) => setNfcMerchantQuery(e.target.value)}
                            placeholder="Tafuta jina au kodi..."
                            className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-xs focus:outline-none focus:border-[#3b66f5]"
                          />
                        </div>
                      </div>

                      {stationsLoading ? (
                        <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-900 text-xs text-neutral-500 flex items-center gap-2">
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Inapakia vituo vilivyothibitishwa...</span>
                        </div>
                      ) : (() => {
                        const q = nfcMerchantQuery.trim().toLowerCase();
                        const filtered = verifiedStations.filter((st) => {
                          if (!q) return true;
                          return (
                            st.businessName.toLowerCase().includes(q) ||
                            st.stationCode.toLowerCase().includes(q) ||
                            st.location.toLowerCase().includes(q)
                          );
                        });
                        if (filtered.length === 0) {
                          return (
                            <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-900/70 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                              {verifiedStations.length === 0
                                ? 'Hakuna maduka au vituo vilivyothibitishwa kwenye orodha kwa sasa. Weka Namba ya Kituo (Station Code) au Jina la Muuzaji hapa chini.'
                                : 'Hakuna kituo kinacholingana na utafutaji wako.'}
                            </div>
                          );
                        }
                        return (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-48 overflow-y-auto pr-1">
                            {filtered.map((st) => {
                              const isSelected = nfcSelectedStationCode === st.stationCode;
                              return (
                                <button
                                  key={st.uid}
                                  type="button"
                                  onClick={() => {
                                    setNfcSelectedStationCode(st.stationCode);
                                    setNfcMerchantNameInput(st.businessName);
                                  }}
                                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                                    isSelected
                                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-500 ring-1 ring-emerald-500/40'
                                      : 'bg-neutral-50 dark:bg-neutral-900/60 border-neutral-200 dark:border-neutral-800 hover:border-[#3b66f5]'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-black text-neutral-900 dark:text-white truncate">
                                      {st.businessName}
                                    </span>
                                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-neutral-200/80 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 shrink-0">
                                      {st.role === 'merchant' ? 'POS' : 'WAKALA'}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-neutral-500 mt-0.5 truncate">
                                    {st.stationCode} • {st.location}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Real Payment Input Form */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                          Namba ya Kituo (Station Code - Hiari)
                        </label>
                        <input
                          type="text"
                          value={nfcSelectedStationCode}
                          onChange={(e) => setNfcSelectedStationCode(e.target.value.toUpperCase())}
                          placeholder="Mfano: TZ-POS-..."
                          className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-mono font-bold uppercase focus:outline-none focus:border-[#3b66f5]"
                        />
                      </div>

                      <div>
                        <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                          Jina la Muuzaji / Huduma *
                        </label>
                        <input
                          type="text"
                          value={nfcMerchantNameInput}
                          onChange={(e) => setNfcMerchantNameInput(e.target.value)}
                          placeholder="Weka jina la duka, mgahawa au chombo"
                          className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-bold focus:outline-none focus:border-[#3b66f5]"
                        />
                      </div>

                      <div>
                        <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                          Kiasi cha Kulipa (TZS) *
                        </label>
                        <input
                          type="number"
                          min={500}
                          value={nfcAmountInput}
                          onChange={(e) => setNfcAmountInput(e.target.value)}
                          placeholder="Mfano: 10000"
                          className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-base font-mono font-black focus:outline-none focus:border-[#3b66f5]"
                        />
                      </div>

                      <div>
                        <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                          Kumbukumbu / Meza / Ruti (Hiari)
                        </label>
                        <input
                          type="text"
                          value={nfcReferenceInput}
                          onChange={(e) => setNfcReferenceInput(e.target.value)}
                          placeholder="Mfano: Kaunta / Risiti / Nauli"
                          className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm focus:outline-none focus:border-[#3b66f5]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                        Transaction PIN Yako (Tarakimu 4–6)
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={nfcPinInput}
                        onChange={(e) => setNfcPinInput(e.target.value.replace(/\D/g, ''))}
                        placeholder="••••"
                        className="w-full sm:w-56 bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-base font-mono font-bold tracking-widest focus:outline-none focus:border-[#3b66f5]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={isNfcPayingRestaurant}
                        onClick={() => handleSubmitLiveNfcOrStationPayment()}
                        className="py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-xs uppercase tracking-wider shadow-md flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
                      >
                        {isNfcPayingRestaurant ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                        <span>
                          Thibitisha &amp; Lipa{Number(nfcAmountInput) > 0 ? ` TZS ${Number(nfcAmountInput).toLocaleString()}` : ''}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const amt = Math.round(Number(nfcAmountInput || 0));
                          const recipient = nfcMerchantNameInput.trim() || nfcSelectedStationCode.trim();
                          if (!recipient || !Number.isFinite(amt) || amt < 500) {
                            toast.error('Chagua au weka jina la mpokeaji na kiasi kuanzia TZS 500 kwanza.');
                            return;
                          }
                          handleTriggerFacePayment({
                            amount: amt,
                            recipient,
                            service: nfcReferenceInput.trim() || 'Malipo ya Uso (Face Pay)',
                            stationCode: nfcSelectedStationCode.trim().toUpperCase() || undefined,
                          });
                        }}
                        className="py-3.5 px-4 rounded-2xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-black text-xs uppercase tracking-wider shadow-md flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
                      >
                        <ScanFace className="w-4 h-4" />
                        <span>Lipa kwa Uso (Face Pay)</span>
                      </button>
                    </div>
                  </div>

                  {/* Right: Customer NFCPay Pass, QR & Split Bill for Merchant POS */}
                  <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-4 text-center flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-300 text-[10px] font-black uppercase tracking-wider">
                        <Radio className="w-3.5 h-3.5" />
                        <span>Pasi Yako ya Merchant POS (NFCPay &amp; QR)</span>
                      </div>
                      <h4 className="text-sm font-black text-neutral-900 dark:text-white">
                        QR &amp; NFC Pass ya PapoWallet
                      </h4>
                      <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-800 inline-block mx-auto border border-neutral-200 dark:border-neutral-700">
                        <QRCodeSVG
                          value={`papopay://pay?wallet=${encodeURIComponent(String(linkedWalletInfo?.walletId || profile?.walletId || user?.uid || 'PAPO'))}`}
                          size={140}
                        />
                      </div>
                      <div className="flex items-center justify-center gap-2">
                        <p className="text-xs font-mono font-black text-neutral-800 dark:text-neutral-100 bg-neutral-100 dark:bg-neutral-800 px-3 py-1 rounded-lg">
                          {linkedWalletInfo?.walletId || profile?.walletId || profile?.username || 'PapoWallet'}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            const wId = String(linkedWalletInfo?.walletId || profile?.walletId || user?.uid || '');
                            if (wId) {
                              navigator.clipboard?.writeText(wId).catch(() => {});
                              toast.success(`Wallet ID (${wId}) imenakiliwa!`);
                            }
                          }}
                          className="p-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 text-neutral-600 dark:text-neutral-300 cursor-pointer"
                          title="Nakili Wallet ID"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                        Kwenye kaunta ya <strong>Merchant POS</strong>, muuzaji anaweka kiasi kisha unagusa simu/kadi hii (NFCPay), au unaonyesha QR/Wallet ID hii, au unatumia <strong>FacePay / PalmPay</strong> na kuweka PIN yako.
                      </p>
                      <button
                        type="button"
                        onClick={handleWriteCustomerNfcTag}
                        className="w-full py-2.5 px-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Radio className="w-3.5 h-3.5" />
                        <span>Andika Pasi Kwenye Kadi ya NFC</span>
                      </button>
                    </div>

                    <div className="pt-4 border-t border-neutral-100 dark:border-neutral-800 space-y-2">
                      <span className="text-xs font-bold text-neutral-600 dark:text-neutral-400 block">
                        Mko wengi? Gawana bili:
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSection('transfer_exchange');
                          if (Number(nfcAmountInput) > 0) setSplitTotal(String(Math.round(Number(nfcAmountInput))));
                        }}
                        className="w-full py-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-[#3b66f5] font-black text-xs uppercase hover:bg-blue-100 transition-colors cursor-pointer"
                      >
                        Gawana Bili (Split Bill)
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* 2. REAL BIOMETRICS: FACE & PALM ENROLLMENT + REAL MERCHANT PAYMENT */}
              {nfcSubCategory === 'face' && (
                <div className="space-y-6">
                  {/* Biometric Enrollment Hero (Real Server Status Only) */}
                  <div className="p-6 sm:p-8 rounded-[32px] bg-gradient-to-br from-[#0b162c] via-[#102447] to-[#0d121f] text-white border border-cyan-500/30 shadow-2xl relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-72 h-72 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
                    <div className="relative z-10 max-w-2xl space-y-4">
                      <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-400/10 border border-cyan-400/30 text-cyan-300 text-xs font-black uppercase tracking-wider">
                        <ScanFace className="w-3.5 h-3.5" />
                        <span>Face Pay &amp; Palm Pay</span>
                      </div>

                      <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                        Sajili Uso au Kiganja kwa Malipo Salama
                      </h3>

                      <p className="text-sm text-cyan-100/80 leading-relaxed">
                        Ukishasajili uso au kiganja chako kwenye mfumo, unaweza kulipa kwa mfanyabiashara au kutoa pesa kwa wakala kwa uthibitisho wa kamera na uhai (active liveness).
                      </p>

                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => setIsFaceRegisterModalOpen(true)}
                          className="px-5 py-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-neutral-950 font-black text-xs uppercase tracking-wider flex items-center gap-2 active:scale-95 transition-all cursor-pointer"
                        >
                          <UserPlus className="w-4 h-4" />
                          <span>{isFaceRegistered ? 'Sasisha Uso Wako' : 'Sajili Uso Wako'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setIsPalmRegisterModalOpen(true)}
                          className="px-5 py-3 rounded-2xl bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/40 text-teal-200 font-black text-xs uppercase tracking-wider flex items-center gap-2 active:scale-95 transition-all cursor-pointer"
                        >
                          <Hand className="w-4 h-4 text-teal-300" />
                          <span>{isPalmRegistered ? 'Sasisha Kiganja (Palm)' : 'Sajili Kiganja (Palm)'}</span>
                        </button>

                        <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-white/5 border border-white/10 text-xs font-bold">
                          {isFaceRegistered ? (
                            <span className="text-emerald-400 flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4" /> Uso Umesajiliwa
                            </span>
                          ) : (
                            <span className="text-amber-300 flex items-center gap-1.5">
                              <UserX className="w-4 h-4" /> Uso Haujasajiliwa
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Direct Face Payment for Real Station / Merchant */}
                  <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-4">
                    <h4 className="text-base font-black text-neutral-900 dark:text-white">
                      Lipa Mfanyabiashara kwa Uso
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <input
                        type="text"
                        value={nfcMerchantNameInput}
                        onChange={(e) => setNfcMerchantNameInput(e.target.value)}
                        placeholder="Jina la Duka / Mpokeaji"
                        className="bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-bold focus:outline-none focus:border-cyan-500"
                      />
                      <input
                        type="number"
                        min={500}
                        value={nfcAmountInput}
                        onChange={(e) => setNfcAmountInput(e.target.value)}
                        placeholder="Kiasi (TZS)"
                        className="bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-mono font-bold focus:outline-none focus:border-cyan-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const amt = Math.round(Number(nfcAmountInput || 0));
                          const recipient = nfcMerchantNameInput.trim() || nfcSelectedStationCode.trim();
                          if (!recipient || !Number.isFinite(amt) || amt < 500) {
                            toast.error('Weka jina la mpokeaji na kiasi kuanzia TZS 500.');
                            return;
                          }
                          handleTriggerFacePayment({
                            amount: amt,
                            recipient,
                            service: nfcReferenceInput.trim() || 'Malipo ya Uso (Face Pay)',
                            stationCode: nfcSelectedStationCode.trim().toUpperCase() || undefined,
                          });
                        }}
                        className="py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <ScanFace className="w-4 h-4" />
                        <span>Anzisha Malipo ya Uso</span>
                      </button>
                    </div>
                  </div>

                  {/* Operator Terminals Shortcut (Strictly Hidden for Normal Customers) */}
                  {isOperatorUser && (
                    <div className="p-6 rounded-3xl bg-gradient-to-r from-emerald-950/60 via-teal-950/40 to-cyan-950/60 border border-emerald-400/50 flex flex-col lg:flex-row items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400 text-emerald-400 flex items-center justify-center shrink-0">
                          <Building2 className="w-6 h-6" />
                        </div>
                        <div>
                          <h4 className="text-sm font-black text-white">Portals za Wakala, Kiosk &amp; Merchant POS</h4>
                          <p className="text-xs text-neutral-300">Fungua skrini yako ya kazi ya Wakala, POS au Kiosk.</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Link to="/wakala" className="px-4 py-2.5 rounded-xl bg-emerald-500 text-neutral-950 font-black text-xs">
                          Panel ya Wakala
                        </Link>
                        <Link to="/merchant" className="px-4 py-2.5 rounded-xl bg-cyan-500 text-neutral-950 font-black text-xs">
                          Merchant POS
                        </Link>
                        <button
                          type="button"
                          onClick={() => setIsKioskModalOpen(true)}
                          className="px-4 py-2.5 rounded-xl bg-white/10 text-white font-bold text-xs cursor-pointer"
                        >
                          Kiosk Mode
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Real Biometric Profile & Limit Card */}
                  <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 dark:border-neutral-800 pb-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center">
                          <ShieldCheck className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-sm font-black text-neutral-900 dark:text-white">
                            Usalama wa Face ID &amp; Palm Pay
                          </h4>
                          <p className="text-xs text-neutral-400">
                            Uthibitisho wa uhai (Active Liveness) &bull; Kikomo cha siku: TZS {faceDailyLimit.toLocaleString()}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                          isFaceRegistered ? 'bg-emerald-500/10 text-emerald-600' : 'bg-amber-500/10 text-amber-600'
                        }`}>
                          {isFaceRegistered ? 'Uso: Umesajiliwa' : 'Uso: Bado'}
                        </span>
                        <span className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                          isPalmRegistered ? 'bg-teal-500/10 text-teal-600' : 'bg-neutral-500/10 text-neutral-500'
                        }`}>
                          {isPalmRegistered ? 'Kiganja: Kimesajiliwa' : 'Kiganja: Bado'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-neutral-600 dark:text-neutral-400">Kikomo cha Siku:</span>
                        {[100000, 250000, 500000, 1000000].map((limit) => (
                          <button
                            key={limit}
                            type="button"
                            onClick={() => {
                              setFaceDailyLimit(limit);
                              toast.success(`Kikomo cha Face Pay kimewekwa kuwa TZS ${limit.toLocaleString()}`);
                            }}
                            className={`px-2.5 py-1 rounded-lg font-mono font-bold transition-all cursor-pointer ${
                              faceDailyLimit === limit
                                ? 'bg-cyan-500 text-white'
                                : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                            }`}
                          >
                            {limit >= 1000000 ? `${limit / 1000000}M` : `${limit / 1000}k`}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setIsFaceIdActive(!isFaceIdActive);
                          toast(isFaceIdActive ? 'Face Pay imesitishwa kwa muda' : 'Face Pay imewashwa tena!');
                        }}
                        className={`px-3 py-1.5 rounded-xl font-bold text-xs cursor-pointer ${
                          isFaceIdActive
                            ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 border border-rose-500/30'
                            : 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 border border-emerald-500/30'
                        }`}
                      >
                        {isFaceIdActive ? 'Sitisha Face Pay' : 'Washa Face Pay'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* 5. SMART SHOPPING CART & KAUNTA YA VITU (PYSOURCE YOLO VISION — OPERATOR ONLY) */}
              {isOperatorUser && nfcSubCategory === 'vision_checkout' && (
                <div className="space-y-6">
                  {/* Hero Showcase Banner */}
                  <div className="p-8 rounded-[36px] bg-gradient-to-br from-[#061817] via-[#092b28] to-[#0c1f2e] text-white border border-emerald-500/40 shadow-2xl relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
                    <div className="absolute -bottom-10 -left-10 w-80 h-80 bg-teal-500/10 rounded-full blur-2xl pointer-events-none" />

                    <div className="relative z-10 max-w-2xl space-y-4">
                      <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-400/10 border border-emerald-400/30 text-emerald-300 text-xs font-black uppercase tracking-wider">
                        <Scan className="w-3.5 h-3.5 animate-pulse text-emerald-400" />
                        <span>Teknolojia ya Pysource &bull; Sergio Canu Computer Vision</span>
                      </div>

                      <h3 className="text-2xl sm:text-4xl font-black tracking-tight leading-tight">
                        Kaunta ya Vitu &amp; Smart Shopping Cart <br />
                        <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-teal-300 to-cyan-400">
                          Bila Kuchanganua Barcode Moja Moja!
                        </span>
                      </h3>

                      <p className="text-sm text-neutral-300 leading-relaxed">
                        Mteja anapoweka bidhaa zake mezani au kwenye trei ya kaunta ya supermarket, kamera ya juu (Top-down Camera) inazitambua zote kwa wakati mmoja kwa kutumia <strong>YOLO Instance Detection</strong>, kuhesabu bili kamili, na kutoa fursa ya kulipa kwa uso au kadi kwa sekunde 1 tu.
                      </p>

                      <div className="flex flex-wrap items-center gap-4 pt-2">
                        <button
                          type="button"
                          onClick={() => setIsVisionCheckoutOpen(true)}
                          className="px-6 py-4 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-xl shadow-emerald-500/30 flex items-center gap-2.5 active:scale-95 transition-all"
                        >
                          <Scan className="w-4 h-4" />
                          <span>Fungua Kaunta ya Vitu Sasa (Live YOLO Scanner)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setIsKioskModalOpen(true)}
                          className="px-5 py-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/10 text-white font-bold text-xs uppercase tracking-wider transition-all"
                        >
                          Fungua Kiosk Terminal Mode
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Highlights Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center font-black">
                        <Zap className="w-6 h-6" />
                      </div>
                      <h4 className="text-base font-black text-neutral-900 dark:text-white">
                        Multi-Object YOLOv11 Tracking
                      </h4>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Inatambua bidhaa zaidi ya 10 zikiwa zimerundikwa au kupangwa pamoja mezani kwa chini ya milisekunde 18 bila kuhitaji kugeuza bidhaa kutafuta barcode.
                      </p>
                    </div>

                    <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-cyan-50 dark:bg-cyan-950/40 text-cyan-600 flex items-center justify-center font-black">
                        <Activity className="w-6 h-6" />
                      </div>
                      <h4 className="text-base font-black text-neutral-900 dark:text-white">
                        Uhesabuji wa Bili Kiotomatiki
                      </h4>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Bili inajisasisha mara moja kitu kinapowekwa au kuondolewa mezani, ikiwemo Kodi ya Ongezeko la Thamani (TRA VAT 18%) na punguzo la ofa.
                      </p>
                    </div>

                    <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center font-black">
                        <ScanFace className="w-6 h-6" />
                      </div>
                      <h4 className="text-base font-black text-neutral-900 dark:text-white">
                        Malipo ya Uso (Face Pay) Kauntani
                      </h4>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Baada ya YOLO kukokotoa vitu, mteja anatazama tu skrini ya kaunta, anathibitisha kwa kupepesa macho, na kiasi kinakatwa kutoka mkoba wa PapoPay papo hapo.
                      </p>
                    </div>
                  </div>
                </div>
              )}

            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 4: VIRTUAL CARDS & STUDENT SMART CARDS */}
          {/* ========================================================================= */}
          {activeSection === 'virtual_cards' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              
              {/* Virtual Mastercard Card */}
              <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-6">
                <div>
                  <h3 className="text-lg font-black text-neutral-900 dark:text-white">
                    PapoPay Virtual Mastercard 💳
                  </h3>
                  <p className="text-xs text-neutral-500">Kadi ya mtandaoni kwa ajili ya manunuzi, Netflix, Spotify &amp; Ads</p>
                </div>

                {/* 3D-effect Mastercard Graphic */}
                <div className={`p-6 rounded-3xl text-white shadow-2xl relative overflow-hidden transition-all ${
                  isCardFrozen 
                    ? 'bg-gradient-to-tr from-neutral-700 to-neutral-800 grayscale'
                    : 'bg-gradient-to-tr from-neutral-900 via-indigo-950 to-blue-900'
                }`}>
                  <div className="flex items-center justify-between mb-8">
                    <span className="text-xs font-black tracking-widest text-blue-300 uppercase">PAPOPAY PLATINUM</span>
                    <span className="text-sm font-black italic">mastercard</span>
                  </div>

                  <div className="w-10 h-8 rounded-lg bg-amber-400/80 border border-amber-300 mb-6 flex items-center justify-center">
                    <div className="w-6 h-5 border border-amber-600 rounded-xs opacity-75" />
                  </div>

                  <div className="space-y-4">
                    <div className="text-xl sm:text-2xl font-mono tracking-widest font-black">
                      {virtualCard?.maskedPan || '5399 •••• •••• ••••'}
                    </div>

                    <div className="flex items-center justify-between text-xs font-mono">
                      <div>
                        <span className="text-[10px] text-neutral-400 block uppercase">Card Holder</span>
                        <span className="font-bold">{virtualCard?.cardHolder || userDisplayName}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-neutral-400 block uppercase">Expires</span>
                        <span className="font-bold">{virtualCard?.expiry || '••/••'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-neutral-400 block uppercase">CVV</span>
                        <span className="font-bold">{showCardCvv ? (virtualCard?.cvv || '•••') : '•••'}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Controls */}
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowCardCvv(!showCardCvv)}
                    className="py-3 px-3 rounded-2xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 text-xs font-bold text-neutral-800 dark:text-neutral-200 flex items-center justify-center gap-1.5"
                  >
                    {showCardCvv ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    <span>{showCardCvv ? 'Ficha' : 'CVV'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={virtualCardBusy}
                    onClick={() => handleUpdateVirtualCard({ regenerateCvv: true })}
                    className="py-3 px-3 rounded-2xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 text-xs font-bold text-neutral-800 dark:text-neutral-200 flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${virtualCardBusy ? 'animate-spin' : ''}`} />
                    <span>CVV Mpya</span>
                  </button>

                  <button
                    type="button"
                    disabled={virtualCardBusy}
                    onClick={() => handleUpdateVirtualCard({ isFrozen: !isCardFrozen })}
                    className={`py-3 px-3 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 ${
                      isCardFrozen
                        ? 'bg-rose-600 text-white'
                        : 'bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 text-neutral-800 dark:text-neutral-200'
                    }`}
                  >
                    <Lock className="w-4 h-4" />
                    <span>{isCardFrozen ? 'Fungua' : 'Gandisha'}</span>
                  </button>
                </div>
              </div>

              {/* Student NFC Cards */}
              <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-black text-neutral-900 dark:text-white">
                      Kadi za NFC za Wanafunzi 🎓
                    </h3>
                    <p className="text-xs text-neutral-500">Watoto wanasafiri salama kwa TZS 200 bila chenji</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsRegisterStudentModalOpen(true)}
                    className="px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-[#3b66f5] hover:bg-blue-100 transition-colors flex items-center gap-1.5 text-xs font-black"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Ongeza</span>
                  </button>
                </div>

                <div className="space-y-4">
                  {studentCards.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-neutral-50 dark:bg-neutral-800/60 border border-dashed border-neutral-300 dark:border-neutral-700 text-center space-y-2">
                      <p className="text-xs font-bold text-neutral-600 dark:text-neutral-300">
                        Bado hujasajili kadi ya mwanafunzi.
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsRegisterStudentModalOpen(true)}
                        className="px-4 py-2 rounded-xl bg-[#3b66f5] text-white text-xs font-bold"
                      >
                        + Sajili Kadi ya Mwanafunzi
                      </button>
                    </div>
                  ) : (
                    studentCards.map((card) => (
                      <div key={card.id} className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className={`w-10 h-10 rounded-xl bg-gradient-to-tr ${card.avatarColor || 'from-blue-600 to-indigo-700'} text-white font-black text-sm flex items-center justify-center`}>
                              {card.studentName.slice(0, 2).toUpperCase()}
                            </div>
                            <div>
                              <h4 className="text-sm font-black text-neutral-900 dark:text-white">{card.studentName}</h4>
                              <p className="text-[11px] text-neutral-400">{card.schoolName}</p>
                            </div>
                          </div>
                          <div className="text-right">
                            <span className="text-xs font-mono font-black text-emerald-600 block">TZS {Number(card.balance || 0).toLocaleString()}</span>
                            <span className="text-[10px] text-neutral-400 font-mono">{card.cardNumber}</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-neutral-200/60 dark:border-neutral-700 text-xs">
                          <span className="text-neutral-500">Kikomo kwa siku: TZS {Number(card.dailyLimit || 2000).toLocaleString()}</span>
                          <button
                            type="button"
                            disabled={toppingUpCardId === card.id}
                            onClick={() => handleStudentCardTopUp(card.id, 5000)}
                            className="px-3 py-1 rounded-xl bg-[#3b66f5] text-white text-xs font-bold hover:bg-blue-600 transition-colors disabled:opacity-50"
                          >
                            {toppingUpCardId === card.id ? 'Inaweka...' : '+ Weka TZS 5,000'}
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 5: TRANSFER & SPLIT FARE */}
          {/* ========================================================================= */}
          {activeSection === 'transfer_exchange' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              
              {/* Send Money to PapoPay User (@username, Wallet ID, or Phone) */}
              <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#3b66f5] flex items-center justify-center font-bold">
                      <Send className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-neutral-900 dark:text-white">
                        Send Money to PapoPay User
                      </h3>
                      <p className="text-xs text-neutral-500">Tuma kwa @username (mf. @amourrashid), Wallet ID (PP...), au Simu</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSecurityUsernameInput(usernameHandle ? usernameHandle.replace(/^@+/, '') : '');
                      setIsSecurityModalOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-[11px] font-bold text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 cursor-pointer shrink-0"
                  >
                    {hasPinSet ? '🔐 PIN / @user' : '⚠️ Weka PIN'}
                  </button>
                </div>

                <div className="space-y-4">
                  {(() => {
                    const seenQueries = new Set<string>();
                    const quickRecipients: { label: string; query: string }[] = [];
                    for (const tx of transactions) {
                      if (tx.type !== 'debit' || (tx.txType !== 'MONEY_SENT' && tx.category !== 'transfer')) continue;
                      const rawSource = `${tx.meta?.recipientQuery || ''} ${tx.recipient || ''} ${tx.title || ''} ${tx.subtitle || ''}`;
                      const matchHandle = rawSource.match(/@[a-zA-Z0-9_]{2,}|PP[A-Z0-9]{5,}|(?:\+?255|0)[67]\d{8}/);
                      const query = String(tx.meta?.recipientQuery || matchHandle?.[0] || tx.recipient || '').trim();
                      if (!query || query === '-') continue;
                      const key = query.toLowerCase();
                      if (seenQueries.has(key)) continue;
                      seenQueries.add(key);
                      const displayLabel = String(tx.meta?.recipientName || tx.recipient || query).replace(/\s*\([^)]+\)\s*$/, '').trim();
                      quickRecipients.push({ label: displayLabel || query, query });
                      if (quickRecipients.length >= 4) break;
                    }
                    if (quickRecipients.length === 0) return null;
                    return (
                      <div>
                        <p className="text-[11px] font-bold uppercase text-neutral-400 mb-1.5">
                          Tuma Tena Haraka
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {quickRecipients.map((item) => (
                            <button
                              key={item.query}
                              type="button"
                              onClick={() => setTransferRecipient(item.query)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                                transferRecipient.trim().toLowerCase() === item.query.toLowerCase()
                                  ? 'bg-[#3b66f5] text-white border-[#3b66f5]'
                                  : 'bg-neutral-50 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700 hover:border-[#3b66f5]'
                              }`}
                            >
                              <span>{item.label}</span>
                              <span className="text-[10px] font-mono opacity-75">{item.query}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  <div>
                    <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                      Mpokeaji (@username, Wallet ID au Namba ya Simu)
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Mfano: @jumamohamed, PP4225358 au 0712345678"
                        value={transferRecipient}
                        onChange={(e) => setTransferRecipient(e.target.value)}
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-sm font-mono font-bold pr-10"
                      />
                      {isLookingUpRecipient && (
                        <RefreshCw className="w-4 h-4 animate-spin text-[#3b66f5] absolute right-3.5 top-1/2 -translate-y-1/2" />
                      )}
                    </div>

                    {/* Auto-Verified Recipient Profile Card */}
                    {lookupResult && (
                      <div
                        className={`mt-2.5 p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
                          lookupResult.found
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                            : 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800'
                        }`}
                      >
                        {lookupResult.found ? (
                          <>
                            <div className="flex items-center gap-3 min-w-0">
                              {lookupResult.photoURL ? (
                                <img
                                  src={lookupResult.photoURL}
                                  alt={lookupResult.displayName}
                                  className="w-10 h-10 rounded-xl object-cover border border-emerald-300 shrink-0"
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white font-black text-sm flex items-center justify-center shrink-0">
                                  {lookupResult.displayName.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-black text-sm text-neutral-900 dark:text-white truncate">
                                    {lookupResult.displayName}
                                  </span>
                                  {lookupResult.verified && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-black uppercase flex items-center gap-0.5">
                                      <CheckCircle2 className="w-2.5 h-2.5" /> Verified
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] font-mono text-neutral-600 dark:text-neutral-300 truncate">
                                  {lookupResult.username ? `${lookupResult.username} • ` : ''}
                                  ID: {lookupResult.maskedWalletId || 'PP****'}
                                </p>
                              </div>
                            </div>
                          </>
                        ) : (
                          <div className="flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-300">
                            <UserX className="w-4 h-4 shrink-0" />
                            <span>Mtumiaji hakupatikana kwenye PapoPay. Hakikisha @username au Wallet ID ni sahihi.</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                      Kiasi (TZS)
                    </label>
                    <input
                      type="number"
                      value={transferAmount}
                      onChange={(e) => setTransferAmount(e.target.value)}
                      className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-base font-mono font-bold"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                      Ujumbe / Sababu (Hiari)
                    </label>
                    <input
                      type="text"
                      placeholder="Mfano: Malipo ya bidhaa"
                      value={transferNote}
                      onChange={(e) => setTransferNote(e.target.value)}
                      className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-xs font-medium"
                    />
                  </div>

                  {/* Fee & Total Summary */}
                  <div className="p-3.5 rounded-2xl bg-neutral-50 dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700 text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-neutral-500">Transfer Amount:</span>
                      <span className="font-mono font-bold">TZS {transferAmtNum.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-500">Transaction Fee:</span>
                      <span className="font-mono font-bold text-emerald-600">
                        {computedP2PFee === 0 ? 'TZS 0 (FREE)' : `TZS ${computedP2PFee.toLocaleString()}`}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-neutral-200 dark:border-neutral-700 font-black">
                      <span>Total to be Deducted:</span>
                      <span className="font-mono text-[#3b66f5]">TZS {(transferAmtNum + computedP2PFee).toLocaleString()}</span>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold uppercase text-neutral-400">
                        Transaction PIN (Tarakimu 4–6)
                      </label>
                      {!hasPinSet && (
                        <button
                          type="button"
                          onClick={() => setIsSecurityModalOpen(true)}
                          className="text-[11px] font-bold text-[#3b66f5] underline cursor-pointer"
                        >
                          Weka PIN Kwanza
                        </button>
                      )}
                    </div>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="••••"
                      value={transferPin}
                      onChange={(e) => setTransferPin(e.target.value.replace(/\D/g, ''))}
                      className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-base font-mono font-bold tracking-widest"
                    />
                  </div>

                  {transferError && (
                    <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-600 dark:text-red-300 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{transferError}</span>
                    </div>
                  )}

                  <button
                    disabled={isTransferring || (Boolean(lookupResult) && !lookupResult?.found)}
                    onClick={handleExecuteTransfer}
                    className="w-full py-4 rounded-2xl bg-[#3b66f5] hover:bg-[#2f55e0] disabled:opacity-60 text-white font-black text-sm uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
                  >
                    {isTransferring ? (
                      <RefreshCw className="w-5 h-5 animate-spin" />
                    ) : (
                      <Send className="w-5 h-5" />
                    )}
                    <span>Thibitisha &amp; Tuma TZS {(transferAmtNum + computedP2PFee).toLocaleString()}</span>
                  </button>
                </div>
              </div>

              {/* Gawana Nauli (Split Fare Calculator) */}
              <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-5">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-500 flex items-center justify-center font-bold">
                    <Users className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-neutral-900 dark:text-white">
                      Gawana Nauli &amp; Bili ya Mgahawa (Split Bill)
                    </h3>
                    <p className="text-xs text-neutral-500">Mlipie pamoja bili ya meza, daladala au taxi kirahisi</p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                      Jumla ya Bili (TZS)
                    </label>
                    <input
                      type="number"
                      value={splitTotal}
                      onChange={(e) => setSplitTotal(e.target.value)}
                      className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-base font-mono font-bold"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                      Idadi ya Watu
                    </label>
                    <input
                      type="number"
                      min="2"
                      max="20"
                      value={splitPeople}
                      onChange={(e) => setSplitPeople(e.target.value)}
                      className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-base font-mono font-bold"
                    />
                  </div>

                  <div className="p-5 rounded-2xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/40 text-center space-y-1">
                    <span className="text-xs text-neutral-500 uppercase font-bold">Kila mtu analipa:</span>
                    <div className="text-3xl font-black font-mono text-[#3b66f5]">
                      TZS {Math.ceil(Number(splitTotal || 0) / Math.max(1, Number(splitPeople || 1))).toLocaleString()}
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      const perPerson = Math.ceil(Number(splitTotal || 0) / Math.max(1, Number(splitPeople || 1)));
                      const text = `Habari! Naomba unilipe sehemu yako ya TZS ${perPerson.toLocaleString()} kupitia PapoPay (${activeWalletId ? `Wallet ID: ${activeWalletId}` : 'PapoWallet'})`;
                      navigator.clipboard.writeText(text);
                      toast.success('Ujumbe wa mgawanyo umenakiliwa! Unaweza kuutuma WhatsApp.');
                    }}
                    className="w-full py-4 rounded-2xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-900 dark:text-white font-bold text-xs uppercase flex items-center justify-center gap-2"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>Nakili Ujumbe wa WhatsApp kwa Wenzako</span>
                  </button>
                </div>
              </div>

            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 6: LUKU, DAWASA, KING'AMUZI & VOCHA UNIFIED BILLS HUB */}
          {/* ========================================================================= */}
          {activeSection === 'mobile_recharge' && (
            <div className="space-y-6">
              {/* Quick Saved Accounts & Meters Bar */}
              {savedBillAccounts.length > 0 && (
                <div className="p-4 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black uppercase tracking-wider text-neutral-500">
                      Namba & Mita Zilizohifadhiwa (Lipa kwa Mbofyo 1)
                    </span>
                    <span className="text-[10px] font-bold text-emerald-600">App + WhatsApp Sync</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {savedBillAccounts.map((item, idx) => (
                      <button
                        key={`${item.kind}-${item.account}-${idx}`}
                        type="button"
                        onClick={() => {
                          if (item.kind === 'luku') {
                            setLukuMeter(item.account);
                          } else if (item.kind === 'dawasa') {
                            setUtilityProvider('DAWASA');
                            setUtilityAccount(item.account);
                          } else if (item.kind === 'tv') {
                            if (item.label.includes('DStv')) setUtilityProvider('DStv');
                            else if (item.label.includes('Star')) setUtilityProvider('StarTimes');
                            else setUtilityProvider('AzamTV');
                            setUtilityAccount(item.account);
                          } else if (item.kind === 'vocha') {
                            setVochaPhone(item.account);
                          }
                          toast.info(`Imejaza: ${item.label} (${item.account})`);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-neutral-100 hover:bg-amber-50 dark:bg-neutral-800 dark:hover:bg-amber-950/30 border border-neutral-200 dark:border-neutral-700 text-xs font-bold flex items-center gap-1.5 transition-all"
                      >
                        <span>{item.label}</span>
                        <span className="font-mono text-[11px] text-neutral-500">{item.account}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* 1. LUKU Umeme Purchase */}
                <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-5">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-500 flex items-center justify-center font-bold">
                      <Zap className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-neutral-900 dark:text-white">
                        LUKU Umeme TANESCO
                      </h3>
                      <p className="text-xs text-neutral-500">Tokeni ya umeme papo hapo</p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                        Namba ya Mita ya LUKU
                      </label>
                      <input
                        type="text"
                        value={lukuMeter}
                        onChange={(e) => setLukuMeter(e.target.value)}
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-sm font-mono font-bold"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                        Kiasi (TZS)
                      </label>
                      <div className="flex gap-1.5 mb-2">
                        {['5000', '10000', '20000', '50000'].map((amtPreset) => (
                          <button
                            key={amtPreset}
                            type="button"
                            onClick={() => setLukuAmount(amtPreset)}
                            className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold border ${
                              lukuAmount === amtPreset
                                ? 'bg-amber-500 text-neutral-950 border-amber-500'
                                : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700'
                            }`}
                          >
                            {(Number(amtPreset) / 1000)}k
                          </button>
                        ))}
                      </div>
                      <input
                        type="number"
                        value={lukuAmount}
                        onChange={(e) => setLukuAmount(e.target.value)}
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-base font-mono font-bold"
                      />
                    </div>

                    {generatedLukuToken && (
                      <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-center space-y-2">
                        <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">TOKEN YAKO YA LUKU:</span>
                        <div className="text-lg font-black font-mono tracking-wider text-emerald-900 dark:text-emerald-100 select-all">
                          {generatedLukuToken}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(generatedLukuToken);
                            toast.success('Token ya LUKU imenakiliwa!');
                          }}
                          className="px-3 py-1 bg-emerald-600 text-white rounded-lg text-xs font-bold"
                        >
                          Nakili Token
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={isBuyingLuku}
                      onClick={() => handleBuyLuku()}
                      className="w-full py-4 rounded-2xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-sm uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all"
                    >
                      {isBuyingLuku ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Zap className="w-5 h-5" />}
                      <span>Nunua LUKU TZS {Number(lukuAmount || 0).toLocaleString()}</span>
                    </button>
                  </div>
                </div>

                {/* 2. DAWASA Maji & King'amuzi (AzamTV / DStv / StarTimes) */}
                <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-5">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-cyan-50 text-cyan-600 flex items-center justify-center font-bold">
                      <Receipt className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-neutral-900 dark:text-white">
                        Maji (DAWASA) &amp; TV
                      </h3>
                      <p className="text-xs text-neutral-500">DAWASA, AzamTV, DStv &amp; StarTimes</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {(['DAWASA', 'AzamTV', 'DStv', 'StarTimes'] as const).map((prov) => (
                      <button
                        key={prov}
                        type="button"
                        onClick={() => setUtilityProvider(prov)}
                        className={`py-2.5 px-3 rounded-xl text-xs font-black border transition-all ${
                          utilityProvider === prov
                            ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm'
                            : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700'
                        }`}
                      >
                        {prov === 'DAWASA' ? '💧 DAWASA' : `📺 ${prov}`}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                        {utilityProvider === 'DAWASA' ? 'Namba ya Akaunti ya Maji' : `Namba ya Kadi (${utilityProvider})`}
                      </label>
                      <input
                        type="text"
                        value={utilityAccount}
                        onChange={(e) => setUtilityAccount(e.target.value)}
                        placeholder={utilityProvider === 'DAWASA' ? 'Mfano: DW-4409128' : 'Mfano: 402918374'}
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-sm font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                        Kiasi (TZS)
                      </label>
                      <input
                        type="number"
                        value={utilityAmount}
                        onChange={(e) => setUtilityAmount(e.target.value)}
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-base font-mono font-bold"
                      />
                    </div>
                  </div>

                  {lastUtilityReceipt && (
                    <div className="p-3 rounded-2xl bg-cyan-50 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800 text-xs space-y-1">
                      <span className="font-black text-cyan-700 dark:text-cyan-300 block">
                        ✅ {lastUtilityReceipt.title}
                      </span>
                      <span className="text-neutral-600 dark:text-neutral-300 block font-mono">
                        {lastUtilityReceipt.refCode}
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={isPayingUtility}
                    onClick={() => handlePayUtilityBill()}
                    className="w-full py-4 rounded-2xl bg-cyan-600 hover:bg-cyan-500 text-white font-black text-sm uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all"
                  >
                    {isPayingUtility ? <RefreshCw className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />}
                    <span>Lipa {utilityProvider} TZS {Number(utilityAmount || 0).toLocaleString()}</span>
                  </button>
                </div>

                {/* 3. Vocha & Data Bundles */}
                <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-5">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#3b66f5] flex items-center justify-center font-bold">
                      <Smartphone className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-neutral-900 dark:text-white">
                        Vocha &amp; Vifurushi
                      </h3>
                      <p className="text-xs text-neutral-500">Vodacom, Tigo, Airtel, Halotel (+5% pts)</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {(['Vodacom', 'Tigo', 'Airtel', 'Halotel'] as const).map((net) => (
                      <button
                        key={net}
                        type="button"
                        onClick={() => setVochaNetwork(net)}
                        className={`p-2.5 rounded-2xl border text-left transition-all ${
                          vochaNetwork === net
                            ? 'bg-[#3b66f5] text-white border-[#3b66f5] shadow-sm'
                            : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700'
                        }`}
                      >
                        <h5 className="font-black text-xs">{net}</h5>
                        <span className={`text-[10px] ${vochaNetwork === net ? 'text-blue-100' : 'text-neutral-400'}`}>
                          5% Cashback
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                        Namba ya Simu ya Kujaza
                      </label>
                      <input
                        type="tel"
                        value={vochaPhone}
                        onChange={(e) => setVochaPhone(e.target.value)}
                        placeholder="0754123456"
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-sm font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold uppercase text-neutral-400 block mb-1">
                        Kiasi cha Vocha / Kifurushi (TZS)
                      </label>
                      <div className="flex gap-1.5 mb-2">
                        {['1000', '2000', '5000', '10000'].map((vPreset) => (
                          <button
                            key={vPreset}
                            type="button"
                            onClick={() => setVochaAmount(vPreset)}
                            className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold border ${
                              vochaAmount === vPreset
                                ? 'bg-[#3b66f5] text-white border-[#3b66f5]'
                                : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700'
                            }`}
                          >
                            {Number(vPreset).toLocaleString()}
                          </button>
                        ))}
                      </div>
                      <input
                        type="number"
                        value={vochaAmount}
                        onChange={(e) => setVochaAmount(e.target.value)}
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-base font-mono font-bold"
                      />
                    </div>
                  </div>

                  {lastVochaMsg && (
                    <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                      ✅ {lastVochaMsg}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={isBuyingVocha}
                    onClick={() => handleBuyVochaBundle()}
                    className="w-full py-4 rounded-2xl bg-[#3b66f5] hover:bg-blue-600 text-white font-black text-sm uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all"
                  >
                    {isBuyingVocha ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Smartphone className="w-5 h-5" />}
                    <span>Nunua Vocha TZS {Number(vochaAmount || 0).toLocaleString()}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 7: P2P MARKETPLACE */}
          {/* ========================================================================= */}
          {activeSection === 'p2p' && (
            <div className="p-6 rounded-3xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-black text-neutral-900 dark:text-white">
                    Soko la P2P la Kubadilishana Sarafu (Escrow Protection)
                  </h3>
                  <p className="text-xs text-neutral-500">Nunua au uza TZS / USD kwa wafanyabiashara waliothibitishwa</p>
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 font-bold text-xs">
                  0% Maker Fee
                </span>
              </div>

              <div className="space-y-3">
                {[
                  { name: 'JumaKariakoo_FX', rating: '99.8%', trades: 1420, price: '2,610 TZS', limits: '50,000 - 5,000,000 TZS', methods: 'M-Pesa, NMB' },
                  { name: 'AminaExchange_TZ', rating: '100%', trades: 890, price: '2,608 TZS', limits: '20,000 - 2,000,000 TZS', methods: 'Tigo Pesa, CRDB' },
                  { name: 'MangiTrader24', rating: '99.4%', trades: 2150, price: '2,612 TZS', limits: '100,000 - 10,000,000 TZS', methods: 'M-Pesa, Airtel' }
                ].map((trader) => (
                  <div key={trader.name} className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-black text-sm text-neutral-900 dark:text-white">{trader.name}</span>
                        <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.2 rounded">✓ Verified</span>
                      </div>
                      <p className="text-xs text-neutral-400 mt-0.5">Ufanisi: {trader.rating} • Miamala: {trader.trades} • Njia: {trader.methods}</p>
                    </div>

                    <div className="flex items-center justify-between md:justify-end gap-6">
                      <div className="text-right">
                        <span className="text-xs text-neutral-400 block">Kiwango</span>
                        <span className="text-base font-black font-mono text-emerald-600">{trader.price}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (!requireUnlockedWallet('kufanya biashara ya P2P')) return;
                          toast.success(`Agizo la biashara na ${trader.name} limefunguliwa!`);
                        }}
                        className={`px-5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 ${
                          isLockedForOnboarding
                            ? 'bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300'
                            : 'bg-[#3b66f5] hover:bg-blue-600 text-white'
                        }`}
                      >
                        {isLockedForOnboarding && <Lock className="w-3.5 h-3.5 text-amber-500" />}
                        Nunua USD
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 8: TRANSACTION HISTORY & DIGITAL RECEIPTS */}
          {/* ========================================================================= */}
          {(activeSection === 'history' || activeSection === 'overview') && (
            <div className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-[#111625] border border-neutral-200/80 dark:border-neutral-800/80 space-y-4">
              
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                    Kumbukumbu za Miamala &amp; Risiti
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Bofya muamala wowote kuona stakabadhi kamili, hali ya malipo au kutuma risiti.
                  </p>
                </div>

                {activeSection === 'overview' && (
                  <button
                    type="button"
                    onClick={() => setActiveSection('history')}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-xs font-bold text-[#3b66f5] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <span>Ona Yote</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Transactions List */}
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                {filteredTransactions.length === 0 ? (
                  <p className="py-8 text-center text-xs text-neutral-400 font-semibold">
                    Bado hakuna miamala iliyorekodiwa kwenye akaunti hii.
                  </p>
                ) : (
                  filteredTransactions.map((tx) => {
                    const isFailed = tx.status === 'failed';
                    const isPendingOrProc = tx.status === 'pending' || tx.status === 'processing';
                    const statusLabel = isFailed
                      ? 'Imeshindikana'
                      : tx.status === 'processing'
                      ? 'Inachakatwa'
                      : tx.status === 'pending'
                      ? 'Inasubiri'
                      : 'Imekamilika';
                    const statusColorCls = isFailed
                      ? 'text-red-600 dark:text-red-400'
                      : isPendingOrProc
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400';

                    return (
                      <div
                        key={tx.id}
                        onClick={() => {
                          setSelectedReceipt(tx);
                          setIsReceiptModalOpen(true);
                        }}
                        className="py-3.5 px-2 -mx-2 rounded-xl flex items-start justify-between gap-3 hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40 cursor-pointer transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                            isFailed
                              ? 'bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400'
                              : isPendingOrProc
                              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400'
                              : tx.type === 'credit'
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                              : 'bg-rose-50 dark:bg-rose-950/40 text-rose-500 dark:text-rose-400'
                          }`}>
                            {isFailed ? (
                              <AlertCircle className="w-5 h-5" />
                            ) : isPendingOrProc ? (
                              <Clock className="w-5 h-5" />
                            ) : tx.type === 'credit' ? (
                              <Download className="w-5 h-5" />
                            ) : (
                              <ArrowUpRight className="w-5 h-5" />
                            )}
                          </div>

                          <div className="min-w-0 space-y-0.5">
                            <h4 className="text-sm font-bold text-neutral-900 dark:text-white truncate">
                              {tx.title}
                            </h4>
                            <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-neutral-500 dark:text-neutral-400">
                              <span className={`inline-flex items-center gap-1 font-semibold ${statusColorCls}`}>
                                {isFailed ? (
                                  <AlertCircle className="w-3 h-3 shrink-0" />
                                ) : isPendingOrProc ? (
                                  <Clock className="w-3 h-3 shrink-0" />
                                ) : (
                                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                                )}
                                <span>{statusLabel}</span>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{tx.typeLabel || tx.txType || (tx.type === 'credit' ? 'Mapokezi' : 'Malipo')}</span>
                              {tx.paymentMethod && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">{tx.paymentMethod}</span>
                                </>
                              )}
                            </div>
                            {(tx.sender || tx.recipient) && (
                              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                                {tx.sender ? `Kutoka: ${tx.sender}` : ''}
                                {tx.sender && tx.recipient ? ' → ' : ''}
                                {tx.recipient ? `Kwenda: ${tx.recipient}` : ''}
                              </p>
                            )}
                            {(isFailed || isPendingOrProc) && (
                              <p className={`text-[11px] font-medium ${statusColorCls}`}>
                                {isFailed
                                  ? 'Muamala haukukamilika — bofya kutazama maelezo.'
                                  : 'Unashughulikiwa — bofya kuona hali na rejea.'}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0 flex flex-col items-end gap-0.5">
                          <span className={`text-sm sm:text-base font-bold font-mono tabular-nums ${
                            tx.type === 'credit' ? 'text-emerald-600 dark:text-emerald-400' : 'text-neutral-900 dark:text-white'
                          }`}>
                            {tx.type === 'credit' ? '+' : '-'}{formatAmount(tx.amount)}
                          </span>
                          {Number(tx.fee || 0) > 0 && (
                            <span className="text-[11px] font-mono tabular-nums text-amber-600 dark:text-amber-400">
                              Ada: {formatAmount(Number(tx.fee || 0))}
                            </span>
                          )}
                          <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                            {tx.date} · {tx.time}
                          </span>
                          {tx.type === 'debit' && (tx.txType === 'MONEY_SENT' || tx.category === 'transfer') && (() => {
                            const rawSrc = `${tx.meta?.recipientQuery || ''} ${tx.recipient || ''} ${tx.title || ''} ${tx.subtitle || ''}`;
                            const matchHandle = rawSrc.match(/@[a-zA-Z0-9_]{2,}|PP[A-Z0-9]{5,}|(?:\+?255|0)[67]\d{8}/);
                            const repeatQuery = String(tx.meta?.recipientQuery || matchHandle?.[0] || tx.recipient || '').trim();
                            if (!repeatQuery || repeatQuery === '-') return null;
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setTransferRecipient(repeatQuery);
                                  selectSection('transfer_exchange');
                                }}
                                className="mt-1 min-h-[28px] px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-[#3b66f5] dark:text-blue-300 text-[11px] font-bold hover:bg-blue-100 whitespace-nowrap cursor-pointer inline-flex items-center gap-1"
                              >
                                <Send className="w-3 h-3" />
                                <span>Tuma Tena</span>
                              </button>
                            );
                          })()}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

            </div>
          )}

        </main>
      </div>

      {/* ========================================================================= */}
      {/* MOBILE FIXED BOTTOM BAR MENU (COMPACT THUMB NAVIGATION) */}
      {/* ========================================================================= */}
      <nav
        aria-label="Menyu ya Chini ya PapoPay"
        className="fixed bottom-0 inset-x-0 z-[140] lg:hidden bg-white/95 dark:bg-[#111625]/95 backdrop-blur-md border-t border-neutral-200/80 dark:border-neutral-800 px-1.5 pt-1 pb-1.5 shadow-[0_-6px_24px_rgba(0,0,0,0.08)]"
        style={{ paddingBottom: 'max(0.375rem, env(safe-area-inset-bottom))' }}
      >
        <div className="grid grid-cols-5 items-center max-w-lg mx-auto">
          {[
            { id: 'overview' as const, label: 'Nyumbani', icon: LayoutGrid, locked: false },
            { id: 'make_payment' as const, label: 'NFC/Uso', icon: Radio, locked: isLockedForOnboarding && hasEnrolledBiometric },
            { id: 'transfer_exchange' as const, label: 'Tuma', icon: Send, locked: isLockedForOnboarding },
            { id: 'mobile_recharge' as const, label: 'LUKU/Bili', icon: Zap, locked: isLockedForOnboarding },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSection === tab.id && !isMobileDrawerOpen;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.locked) {
                    requireUnlockedWallet(tab.label);
                    return;
                  }
                  selectSection(tab.id);
                }}
                className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#3b66f5] font-black'
                    : tab.locked
                    ? 'text-neutral-400 dark:text-neutral-600 font-semibold'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white font-semibold'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'scale-110' : ''} transition-transform`} />
                {tab.locked && <Lock className="w-2.5 h-2.5 text-amber-500 absolute top-1.5 right-3" />}
                <span className="text-[10px] leading-none">{tab.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setIsMobileDrawerOpen(true)}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors cursor-pointer ${
              isMobileDrawerOpen || !['overview', 'make_payment', 'transfer_exchange', 'mobile_recharge'].includes(activeSection)
                ? 'text-[#3b66f5] font-black'
                : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white font-semibold'
            }`}
          >
            <Menu className="w-4 h-4" />
            <span className="text-[10px] leading-none">Menyu</span>
          </button>
        </div>
      </nav>

      {/* ========================================================================= */}
      {/* MODAL 1: TOP-UP / DEPOSIT MODAL */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isTopUpModalOpen && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-[#111625] rounded-3xl max-w-md w-full p-6 shadow-2xl border border-neutral-200 dark:border-neutral-800 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-blue-50 text-[#3b66f5] flex items-center justify-center">
                    <Download className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-neutral-900 dark:text-white">
                      Weka Salio PapoPay
                    </h3>
                    <p className="text-xs text-neutral-500">M-Pesa, Tigo Pesa, Airtel Money, Halopesa</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsTopUpModalOpen(false)}
                  className="p-1 rounded-full text-neutral-400 hover:text-neutral-600 font-bold"
                >
                  ✕
                </button>
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase text-neutral-400 block mb-1.5">
                  Chagua Kiasi cha Kuweka (TZS){isAuthenticatedSession && !isWalletActivated ? ` • Chini ni ${ACTIVATION_MIN_TZS.toLocaleString()}` : ''}
                </label>
                {isAuthenticatedSession && !isWalletActivated && (
                  <div className="mb-2.5 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 font-semibold">
                    Kuwasha pochi mpya ya PapoPay, weka kuanzia <strong>TZS {ACTIVATION_MIN_TZS.toLocaleString()}+</strong> kwa USSD Push, Wakala au Lipa Namba {PAPO_LIPA_NAMBA}. Pochi itafunguka papo hapo.
                  </div>
                )}
                <div className="grid grid-cols-4 gap-2 mb-2">
                  {(isAuthenticatedSession && !isWalletActivated
                    ? ['10500', '20000', '50000', '100000']
                    : ['10000', '25000', '50000', '100000']
                  ).map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setTopUpAmount(amt)}
                      className={`py-2 rounded-xl text-xs font-mono font-bold transition-all border ${
                        topUpAmount === amt
                          ? 'bg-[#3b66f5] text-white border-[#3b66f5]'
                          : 'bg-neutral-50 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
                      }`}
                    >
                      {Number(amt).toLocaleString()}
                    </button>
                  ))}
                </div>
                <input 
                  type="number"
                  min={isAuthenticatedSession && !isWalletActivated ? ACTIVATION_MIN_TZS : 500}
                  value={topUpAmount}
                  onChange={(e) => setTopUpAmount(e.target.value)}
                  className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-mono font-bold focus:outline-none focus:border-[#3b66f5]"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase text-neutral-400 block mb-1.5">
                  Chagua Njia (Snippe / Lipa {PAPO_LIPA_NAMBA} / ClickPesa / Simu)
                </label>
                <div className="grid grid-cols-3 gap-1.5 mb-3">
                  {([
                    { id: 'snippe', label: 'Snippe Push' },
                    { id: 'lipanamba', label: `Lipa ${PAPO_LIPA_NAMBA}` },
                    { id: 'clickpesa', label: 'ClickPesa USSD' },
                    { id: 'mpesa', label: 'M-Pesa' },
                    { id: 'tigopesa', label: 'Mixx / Tigo' },
                    { id: 'airtel', label: 'Airtel' },
                    { id: 'halopesa', label: 'Halopesa' },
                  ] as const).map((net) => (
                    <button
                      key={net.id}
                      type="button"
                      onClick={() => setTopUpMethod(net.id)}
                      className={`py-2 px-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                        topUpMethod === net.id
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-neutral-50 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
                      }`}
                    >
                      {net.label}
                    </button>
                  ))}
                </div>

                {topUpMethod === 'snippe' && (
                  <div className="mb-3 p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-900 dark:text-indigo-200">
                    {walletSettings.snippeConfigured
                      ? 'USSD Push ya Snippe itatumwa moja kwa moja kwenye namba yako ya simu (M-Pesa, Mixx by Yas, Airtel, HaloPesa).'
                      : `Snippe haijawekewa funguo bado — utapewa ombi la Lipa Namba ${PAPO_LIPA_NAMBA} moja kwa moja bila kukwama.`}
                  </div>
                )}

                {topUpMethod === 'clickpesa' && (
                  <div className="mb-3 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200">
                    {walletSettings.clickpesaConfigured
                      ? 'USSD Push ya ClickPesa itatumwa moja kwa moja kwenye namba yako ya simu (M-Pesa, Mixx, Airtel, Halopesa).'
                      : `ClickPesa haijaunganishwa bado — utapewa ombi la Lipa Namba ${PAPO_LIPA_NAMBA} moja kwa moja.`}
                  </div>
                )}

                {topUpMethod === 'lipanamba' && (
                  <div className="mb-3 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-300">
                          Lipa Namba ({PAPO_LIPA_NAMBA_NAME})
                        </div>
                        <div className="text-lg font-black font-mono text-emerald-900 dark:text-emerald-100">
                          {PAPO_LIPA_NAMBA}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(PAPO_LIPA_NAMBA);
                          toast.success(`Lipa Namba ${PAPO_LIPA_NAMBA} imenakiliwa!`);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Nakili</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      value={topUpLipaRef}
                      onChange={(e) => setTopUpLipaRef(e.target.value)}
                      placeholder="Namba ya Muamala / SMS (hiari, mf. BH82K9...)"
                      className="w-full bg-white dark:bg-neutral-900 border border-emerald-200 dark:border-emerald-700 px-3 py-2 rounded-lg text-xs font-mono font-bold"
                    />
                  </div>
                )}

                <label className="text-[10px] font-bold uppercase text-neutral-400 block mb-1">
                  Namba ya Simu ya Malipo
                </label>
                {resolvedPhoneDigits.length >= 9 && !isEditingTopUpPhone ? (
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs">
                    <span className="font-mono font-bold text-emerald-800 dark:text-emerald-200">
                      📱 +255{resolvedPhoneDigits.slice(-9)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsEditingTopUpPhone(true)}
                      className="text-[11px] font-bold text-[#3b66f5] underline cursor-pointer"
                    >
                      Badilisha
                    </button>
                  </div>
                ) : (
                  <input 
                    type="tel"
                    value={topUpPhone}
                    onChange={(e) => setTopUpPhone(e.target.value)}
                    placeholder="0712345678"
                    className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-mono font-bold"
                  />
                )}
              </div>

              {topUpStatusNote && (
                <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs text-blue-700 dark:text-blue-300 font-semibold flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                  <span>{topUpStatusNote}</span>
                </div>
              )}

              <button
                disabled={isProcessingTopUp}
                onClick={handleExecuteTopUp}
                className="w-full py-3.5 rounded-2xl bg-[#3b66f5] hover:bg-[#2f55e0] disabled:opacity-60 text-white font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                {isProcessingTopUp ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Lock className="w-4 h-4" />
                )}
                <span>
                  {isProcessingTopUp
                    ? topUpMethod === 'lipanamba'
                      ? 'Inasubiri Uthibitisho wa Admin...'
                      : topUpMethod === 'snippe'
                      ? 'Inasubiri PIN ya Snippe...'
                      : topUpMethod === 'clickpesa'
                      ? 'Inasubiri PIN ya ClickPesa...'
                      : 'Inasubiri PIN ya Mongike...'
                    : topUpMethod === 'lipanamba'
                    ? `Nimelipa TZS ${Number(topUpAmount || 0).toLocaleString()} (${PAPO_LIPA_NAMBA})`
                    : topUpMethod === 'snippe'
                    ? `Tuma Snippe Push (TZS ${depositFeePreview.totalPayable.toLocaleString()})`
                    : topUpMethod === 'clickpesa'
                    ? `Tuma ClickPesa Push (TZS ${depositFeePreview.totalPayable.toLocaleString()})`
                    : `Tuma Push ya TZS ${Number(topUpAmount || 0).toLocaleString()}`}
                </span>
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 2: DIGITAL RECEIPT MODAL */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isReceiptModalOpen && selectedReceipt && (() => {
          const isFailed = selectedReceipt.status === 'failed';
          const isPending = selectedReceipt.status === 'pending' || selectedReceipt.status === 'processing';
          return (
            <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-white dark:bg-[#111625] rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-neutral-200 dark:border-neutral-800 space-y-4 max-h-[90vh] overflow-y-auto"
              >
                <div className="text-center space-y-1.5">
                  <div className={`w-12 h-12 rounded-2xl mx-auto flex items-center justify-center ${
                    isFailed
                      ? 'bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-400'
                      : isPending
                      ? 'bg-amber-100 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400'
                      : 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400'
                  }`}>
                    {isFailed ? (
                      <AlertCircle className="w-6 h-6" />
                    ) : isPending ? (
                      <Clock className="w-6 h-6" />
                    ) : (
                      <CheckCircle2 className="w-6 h-6" />
                    )}
                  </div>
                  <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                    Stakabadhi ya Malipo
                  </h3>
                  <div className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-neutral-500">
                    <span>{selectedReceipt.refCode}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(selectedReceipt.transactionId || selectedReceipt.refCode);
                        toast.success('Namba ya rejea imenakiliwa!');
                      }}
                      className="p-1 text-[#3b66f5] hover:opacity-80 cursor-pointer"
                      aria-label="Nakili namba ya rejea"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="py-3 border-y border-neutral-100 dark:border-neutral-800 text-center space-y-1">
                  <span className="text-xs text-neutral-500 dark:text-neutral-400 block">
                    {selectedReceipt.typeLabel || 'Kiasi cha Muamala'}
                  </span>
                  <span className="text-2xl font-black font-mono tabular-nums text-neutral-900 dark:text-white block">
                    {formatAmount(selectedReceipt.amount)}
                  </span>
                  <div className={`inline-flex items-center gap-1 text-xs font-semibold ${
                    isFailed
                      ? 'text-red-600 dark:text-red-400'
                      : isPending
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}>
                    {isFailed ? (
                      <AlertCircle className="w-3.5 h-3.5" />
                    ) : isPending ? (
                      <Clock className="w-3.5 h-3.5" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isFailed
                        ? 'Imeshindikana'
                        : selectedReceipt.status === 'processing'
                        ? 'Inachakatwa Mtandaoni'
                        : isPending
                        ? 'Inasubiri Uthibitisho'
                        : 'Imekamilika Kikamilifu'}
                    </span>
                  </div>
                </div>

                <div className="divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
                  <div className="py-2 flex justify-between gap-2">
                    <span className="text-neutral-500">Tarehe &amp; Muda</span>
                    <span className="font-mono tabular-nums font-semibold text-neutral-900 dark:text-white text-right">
                      {selectedReceipt.date} · {selectedReceipt.time}
                    </span>
                  </div>
                  {selectedReceipt.sender && (
                    <div className="py-2 flex justify-between gap-2">
                      <span className="text-neutral-500">Mtumaji</span>
                      <span className="font-semibold text-neutral-900 dark:text-white text-right">{selectedReceipt.sender}</span>
                    </div>
                  )}
                  {selectedReceipt.recipient && (
                    <div className="py-2 flex justify-between gap-2">
                      <span className="text-neutral-500">Mpokeaji</span>
                      <span className="font-semibold text-neutral-900 dark:text-white text-right">{selectedReceipt.recipient}</span>
                    </div>
                  )}
                  <div className="py-2 flex justify-between gap-2">
                    <span className="text-neutral-500">Ada ya Muamala</span>
                    <span className="font-mono tabular-nums font-bold text-neutral-900 dark:text-white">
                      {formatAmount(Number(selectedReceipt.fee || 0))}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between gap-2">
                    <span className="text-neutral-500">Njia ya Malipo</span>
                    <span className="font-semibold text-neutral-900 dark:text-white text-right">
                      {selectedReceipt.paymentMethod || 'PapoPay Wallet'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center py-2">
                  <QRCodeSVG value={`https://papo.tz/verify/${selectedReceipt.refCode}`} size={84} />
                  <span className="text-[11px] text-neutral-500 font-mono mt-1.5">Skani Kuhakiki Uhalali wa EFD</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(
                      `🧾 *STAKABADHI YA PAPOPAY*\n• Muamala: ${selectedReceipt.title}\n• Kiasi: ${formatAmount(selectedReceipt.amount)}\n• Rejea: ${selectedReceipt.refCode}\n• Hali: ${isFailed ? 'Imeshindikana' : isPending ? 'Inasubiri' : 'Imethibitishwa'}`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] py-2.5 px-3 rounded-xl bg-[#25D366] text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-[#1fb857] transition-colors whitespace-nowrap"
                  >
                    <Share2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Tuma WhatsApp</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setIsReceiptModalOpen(false)}
                    className="min-h-[44px] py-2.5 px-3 rounded-xl bg-[#3b66f5] text-white font-bold text-xs hover:bg-blue-600 whitespace-nowrap cursor-pointer"
                  >
                    Funga
                  </button>
                </div>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 2B: WHATSAPP EXPRESS /pay REVIEW & PAY CHECKOUT SHEET */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {expressCheckoutOpen && (
          <div className="fixed inset-0 z-[220] flex items-end sm:items-center justify-center sm:p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              className="bg-white dark:bg-[#111625] rounded-t-3xl sm:rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800"
            >
              {expressStep === 'paid' && expressReceipt ? (
                <div
                  className={`${
                    expressReceipt.status === 'paid'
                      ? 'bg-[#00A884]'
                      : expressReceipt.status === 'pending_admin_confirm'
                      ? 'bg-amber-600'
                      : 'bg-blue-600'
                  } text-white p-6 space-y-5 text-center`}
                >
                  <div
                    className={`w-16 h-16 rounded-full bg-white mx-auto flex items-center justify-center shadow-lg ${
                      expressReceipt.status === 'paid'
                        ? 'text-[#00A884]'
                        : expressReceipt.status === 'pending_admin_confirm'
                        ? 'text-amber-600'
                        : 'text-blue-600'
                    }`}
                  >
                    {expressReceipt.status === 'paid' ? (
                      <Check className="w-9 h-9 stroke-[3]" />
                    ) : (
                      <Clock className="w-9 h-9 stroke-[2.5]" />
                    )}
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-bold uppercase tracking-wider text-white/90">
                      {expressReceipt.status === 'paid'
                        ? 'Paid successfully'
                        : expressReceipt.status === 'pending_admin_confirm'
                        ? `Inasubiri Admin (${PAPO_LIPA_NAMBA})`
                        : 'Ombi la USSD Limetumwa'}
                    </p>
                    <h3 className="text-3xl font-black tabular-nums">
                      TZS {expressReceipt.amount.toLocaleString()}
                    </h3>
                    <p className="text-sm font-semibold text-white/95">
                      Kwenda: {expressReceipt.merchantName}
                    </p>
                    <p className="text-xs text-white/85 font-mono">
                      #{expressReceipt.referenceId} • {expressReceipt.methodLabel}
                    </p>
                  </div>

                  {expressReceipt.token && (
                    <div className="p-3.5 rounded-2xl bg-white/15 backdrop-blur-sm text-left space-y-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-white/90 block">
                        Tokeni yako ya LUKU
                      </span>
                      <span className="text-lg font-black font-mono tracking-wider block">
                        {expressReceipt.token}
                      </span>
                    </div>
                  )}

                  {expressReceipt.message && expressReceipt.status !== 'paid' && (
                    <p className="text-xs bg-white/15 rounded-xl p-3 text-white/95">
                      {expressReceipt.message}
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        const summary =
                          `✅ PapoPay Risiti\n` +
                          `Rejea: #${expressReceipt.referenceId}\n` +
                          `Mpokeaji: ${expressReceipt.merchantName}\n` +
                          `Kiasi: TZS ${expressReceipt.amount.toLocaleString()}/=\n` +
                          `Njia: ${expressReceipt.methodLabel}` +
                          (expressReceipt.token ? `\nLUKU Token: ${expressReceipt.token}` : '');
                        navigator.clipboard?.writeText(summary);
                        toast.success('Risiti imenakiliwa!');
                      }}
                      className="min-h-[44px] py-2.5 px-3 rounded-2xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-4 h-4" />
                      <span>Nakili Risiti</span>
                    </button>

                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(
                        `✅ *RISITI YA PAPOPAY*\n• Rejea: #${expressReceipt.referenceId}\n• Kwenda: ${expressReceipt.merchantName}\n• Kiasi: TZS ${expressReceipt.amount.toLocaleString()}/=\n• Njia: ${expressReceipt.methodLabel}` +
                          (expressReceipt.token ? `\n• LUKU Token: ${expressReceipt.token}` : '')
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] py-2.5 px-3 rounded-2xl bg-white text-[#075E54] hover:bg-emerald-50 text-xs font-black flex items-center justify-center gap-1.5"
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span>Tuma WhatsApp</span>
                    </a>
                  </div>

                  <button
                    type="button"
                    onClick={() => setExpressCheckoutOpen(false)}
                    className="w-full min-h-[44px] py-2.5 rounded-2xl border border-white/40 text-white text-xs font-bold hover:bg-white/10 cursor-pointer"
                  >
                    Rudi Kwenye PapoPay
                  </button>
                </div>
              ) : expressStep === 'pin' ? (
                <div>
                  <div className="bg-[#0B2D71] text-white px-5 py-4 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        setExpressStep('review');
                        setExpressPin('');
                        setExpressError('');
                      }}
                      className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-white/90 hover:text-white cursor-pointer"
                      aria-label="Rudi nyuma"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                    <div className="text-center min-w-0">
                      <p className="text-[11px] text-blue-200 truncate">{expressRecipientName}</p>
                      <p className="text-base font-black tabular-nums">TZS {expressAmount.toLocaleString()}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExpressCheckoutOpen(false)}
                      className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
                      aria-label="Funga"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  <div className="p-5 space-y-5">
                    <div className="text-center space-y-1">
                      <p className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                        Ingiza PIN ya PapoPay (Tarakimu 4–6)
                      </p>
                      <p className="text-[11px] text-neutral-400">
                        Namba: {expressBuyerPhone || '—'} · Bonyeza ✓ ukimaliza
                      </p>
                    </div>

                    <div className="flex items-center justify-center gap-2.5">
                      {[0, 1, 2, 3, 4, 5].map((idx) => {
                        if (idx >= 4 && expressPin.length <= 4) return null;
                        return (
                          <div
                            key={idx}
                            className={`w-11 h-12 rounded-2xl border-2 flex items-center justify-center text-xl font-black transition-all ${
                              expressPin.length > idx
                                ? 'border-[#008069] bg-emerald-50 dark:bg-emerald-950/40 text-neutral-900 dark:text-white'
                                : 'border-neutral-300 dark:border-neutral-700 text-neutral-300'
                            }`}
                          >
                            {expressPin.length > idx ? '•' : ''}
                          </div>
                        );
                      })}
                    </div>

                    {expressError && (
                      <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-semibold text-center">
                        {expressError}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2">
                      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                        <button
                          key={digit}
                          type="button"
                          disabled={expressSubmitting}
                          onClick={() => {
                            if (expressPin.length >= 6) return;
                            const next = expressPin + digit;
                            setExpressPin(next);
                            setExpressError('');
                          }}
                          className="min-h-[52px] rounded-2xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-lg font-black text-neutral-900 dark:text-white tabular-nums transition-colors cursor-pointer"
                        >
                          {digit}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={expressSubmitting}
                        onClick={() => setExpressPin((prev) => prev.slice(0, -1))}
                        className="min-h-[52px] rounded-2xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center text-neutral-700 dark:text-neutral-200 cursor-pointer"
                        aria-label="Futa tarakimu"
                      >
                        <Delete className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        disabled={expressSubmitting}
                        onClick={() => {
                          if (expressPin.length >= 6) return;
                          const next = expressPin + '0';
                          setExpressPin(next);
                          setExpressError('');
                        }}
                        className="min-h-[52px] rounded-2xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-lg font-black text-neutral-900 dark:text-white tabular-nums transition-colors cursor-pointer"
                      >
                        0
                      </button>
                      <button
                        type="button"
                        disabled={expressSubmitting || expressPin.length < 4}
                        onClick={() => handleExpressCheckoutSubmit()}
                        className="min-h-[52px] rounded-2xl bg-[#008069] hover:bg-[#016a56] disabled:opacity-50 text-white flex items-center justify-center font-black cursor-pointer"
                        aria-label="Thibitisha PIN"
                      >
                        {expressSubmitting ? (
                          <RefreshCw className="w-5 h-5 animate-spin" />
                        ) : (
                          <Check className="w-5 h-5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="bg-[#075E54] text-white px-5 py-4 flex items-center justify-between">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center font-black text-sm shrink-0">
                        {expressRecipientName.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-black truncate">Review and pay</h3>
                        <p className="text-[11px] text-emerald-100 font-mono truncate">
                          #{expressRef}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExpressCheckoutOpen(false)}
                      className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
                      aria-label="Funga"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  <div className="p-5 space-y-4">
                    <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 block">
                            Mpokeaji
                          </span>
                          <p className="text-sm font-black text-neutral-900 dark:text-white truncate">
                            {expressRecipientName}
                          </p>
                          <p className="text-xs text-neutral-500 truncate">{expressTitle}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 block">
                            Jumla
                          </span>
                          <span className="text-lg font-black font-mono tabular-nums text-[#075E54] dark:text-emerald-400">
                            TZS {expressAmount.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 block mb-1.5">
                        Namba Yako ya Simu (Mlipaji)
                      </label>
                      <input
                        type="tel"
                        value={expressBuyerPhone}
                        onChange={(e) => {
                          setExpressBuyerPhone(e.target.value);
                          setExpressError('');
                        }}
                        placeholder="0712345678"
                        className="w-full min-h-[44px] bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-mono font-bold text-neutral-900 dark:text-white focus:outline-none focus:border-[#008069]"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                          Chagua Njia ya Malipo
                        </label>
                        {(user?.uid || (waToken && linkedWalletInfo?.found)) && (
                          <span className="text-[11px] font-mono font-bold text-[#3b66f5] tabular-nums">
                            Salio: TZS {balanceTZS.toLocaleString()}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {([
                          { id: 'papowallet', label: 'PapoPay Wallet', sub: '0% Ada • Papo Hapo' },
                          { id: 'lipanamba', label: `Lipa Namba ${PAPO_LIPA_NAMBA}`, sub: `${PAPO_LIPA_NAMBA_NAME}` },
                          { id: 'mpesa', label: 'M-Pesa', sub: 'USSD Push' },
                          { id: 'tigopesa', label: 'Mixx by Yas', sub: 'Tigo Pesa Push' },
                          { id: 'airtel', label: 'Airtel Money', sub: 'USSD Push' },
                          { id: 'halopesa', label: 'HaloPesa', sub: 'USSD Push' },
                          { id: 'card', label: 'Mastercard / Visa', sub: 'Virtual Card' },
                        ] as const).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setExpressMethod(m.id);
                              setExpressError('');
                            }}
                            className={`min-h-[48px] p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              expressMethod === m.id
                                ? 'border-[#008069] bg-emerald-50 dark:bg-emerald-950/40'
                                : 'border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-neutral-50'
                            }`}
                          >
                            <div className="text-xs font-black text-neutral-900 dark:text-white">
                              {m.label}
                            </div>
                            <div className="text-[10px] text-neutral-500">{m.sub}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {expressMethod === 'lipanamba' && (
                      <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-300">
                              Lipa Namba ({PAPO_LIPA_NAMBA_NAME})
                            </div>
                            <div className="text-base font-black font-mono text-emerald-900 dark:text-emerald-100">
                              {PAPO_LIPA_NAMBA}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(PAPO_LIPA_NAMBA);
                              toast.success(`Lipa Namba ${PAPO_LIPA_NAMBA} imenakiliwa!`);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Nakili</span>
                          </button>
                        </div>
                        <input
                          type="text"
                          value={expressLipaRef}
                          onChange={(e) => setExpressLipaRef(e.target.value)}
                          placeholder="Namba ya Muamala / SMS (mf. BH82K9...)"
                          className="w-full bg-white dark:bg-neutral-900 border border-emerald-200 dark:border-emerald-700 px-3 py-2 rounded-lg text-xs font-mono font-bold"
                        />
                      </div>
                    )}

                    {expressError && (
                      <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-semibold">
                        {expressError}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={expressSubmitting}
                      onClick={() => {
                        if (expressBuyerPhone.replace(/\D/g, '').length < 9) {
                          setExpressError('Weka namba sahihi ya simu ya mlipaji (mf. 0712345678).');
                          return;
                        }
                        if (expressMethod === 'papowallet' || expressMethod === 'card') {
                          setExpressPin('');
                          setExpressError('');
                          setExpressStep('pin');
                        } else {
                          handleExpressCheckoutSubmit();
                        }
                      }}
                      className="w-full min-h-[48px] py-3 rounded-2xl bg-[#008069] hover:bg-[#016a56] disabled:opacity-60 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer"
                    >
                      {expressSubmitting ? (
                        <RefreshCw className="w-4 h-4 animate-spin" />
                      ) : (
                        <Lock className="w-4 h-4" />
                      )}
                      <span>
                        {expressMethod === 'papowallet' || expressMethod === 'card'
                          ? `Endelea Kulipa TZS ${expressAmount.toLocaleString()}`
                          : expressMethod === 'lipanamba'
                          ? `Nimelipa TZS ${expressAmount.toLocaleString()} (${PAPO_LIPA_NAMBA})`
                          : `Tuma Push ya TZS ${expressAmount.toLocaleString()}`}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={expressSubmitting}
                      onClick={() => {
                        setWhatsappFaceMeta({
                          active: true,
                          recipientPhone: expressRecipientPhone,
                          refCode: expressRef,
                          orderId: expressOrderId,
                          purpose: expressPurpose || 'pay_vendor',
                          whatsappPhone: expressBuyerPhone,
                        });
                        setFacePayTarget({
                          amount: expressAmount,
                          recipient: expressRecipientName,
                          service: expressTitle || `Malipo #${expressRef}`,
                        });
                        setExpressCheckoutOpen(false);
                        setIsFacePayModalOpen(true);
                      }}
                      className="w-full min-h-[48px] py-3 rounded-2xl bg-cyan-600 hover:bg-cyan-500 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-colors"
                    >
                      <ScanFace className="w-4 h-4" />
                      <span>Lipa kwa Uso (Face Pay + Anti-Spoof)</span>
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL 2C: ENHANCED PAYMENT LINK CREATOR & WHATSAPP SENDER */}
      <AnimatePresence>
        {isPayLinkModalOpen && (
          <div className="fixed inset-0 z-[225] flex items-end sm:items-center justify-center sm:p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ y: 36, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 36, opacity: 0 }}
              className="bg-white dark:bg-[#111625] rounded-t-3xl sm:rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800"
            >
              <div className="bg-[#075E54] text-white px-5 py-4 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center">
                    <Link2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black">Enhanced Payment Link</h3>
                    <p className="text-[11px] text-emerald-100">Unda link au tuma Review & Pay WhatsApp</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPayLinkModalOpen(false)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 block mb-1.5">
                    Jina la Huduma / Bidhaa
                  </label>
                  <input
                    type="text"
                    value={payLinkTitle}
                    onChange={(e) => setPayLinkTitle(e.target.value)}
                    placeholder="Mf. Oda ya Viatu / Chakula"
                    className="w-full min-h-[42px] bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 rounded-xl text-xs font-semibold text-neutral-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 block mb-1.5">
                    Kiasi cha Malipo (TZS)
                  </label>
                  <input
                    type="number"
                    value={payLinkAmount}
                    onChange={(e) => setPayLinkAmount(e.target.value)}
                    placeholder="15000"
                    className="w-full min-h-[42px] bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 rounded-xl text-sm font-black font-mono tabular-nums text-neutral-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 block mb-1.5">
                    Namba ya WhatsApp ya Mteja (Hiari kutuma moja kwa moja)
                  </label>
                  <input
                    type="tel"
                    value={payLinkCustomerPhone}
                    onChange={(e) => setPayLinkCustomerPhone(e.target.value)}
                    placeholder="0712345678"
                    className="w-full min-h-[42px] bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 rounded-xl text-xs font-mono font-bold text-neutral-900 dark:text-white"
                  />
                </div>

                {createdPayLink && (
                  <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-emerald-900 dark:text-emerald-200">
                      <span>Rejea #{createdPayLink.refCode}</span>
                      <span>TZS {createdPayLink.amount.toLocaleString()}</span>
                    </div>
                    <p className="text-[11px] font-mono break-all text-emerald-800 dark:text-emerald-300">
                      {createdPayLink.checkoutUrl}
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(createdPayLink.checkoutUrl);
                          toast.success('Link imenakiliwa!');
                        }}
                        className="flex-1 min-h-[36px] rounded-xl bg-white dark:bg-neutral-900 border border-emerald-300 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Nakili Link</span>
                      </button>
                      <a
                        href={`https://wa.me/${payLinkCustomerPhone.replace(/\D/g, '')}?text=${encodeURIComponent(
                          `💳 *Ombi la Malipo PapoPay* (#${createdPayLink.refCode})\n• Huduma: ${createdPayLink.title}\n• Kiasi: TZS ${createdPayLink.amount.toLocaleString()}/=\n\n👉 Lipa sasa: ${createdPayLink.checkoutUrl}`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[36px] rounded-xl bg-[#008069] text-white text-xs font-bold flex items-center justify-center gap-1"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Shiriki WA</span>
                      </a>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={payLinkCreating}
                    onClick={() => handleCreateEnhancedPaymentLink(false)}
                    className="min-h-[44px] rounded-2xl border border-[#008069] text-[#008069] hover:bg-emerald-50 font-black text-xs cursor-pointer disabled:opacity-50"
                  >
                    {payLinkCreating ? 'Inaunda...' : 'Unda Link Tu'}
                  </button>
                  <button
                    type="button"
                    disabled={payLinkCreating}
                    onClick={() => handleCreateEnhancedPaymentLink(true)}
                    className="min-h-[44px] rounded-2xl bg-[#008069] hover:bg-[#006b57] text-white font-black text-xs cursor-pointer disabled:opacity-50"
                  >
                    {payLinkCreating ? 'Inatuma...' : 'Tuma Order WhatsApp'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* PapoPay Kwenye WhatsApp Interactive Modal */}
      <WhatsAppAIAssistantModal
        isOpen={isWhatsAppModalOpen}
        onClose={() => setIsWhatsAppModalOpen(false)}
        initialMode="papopay"
      />

      {/* PapoPay Face Payment (Smile-to-Pay) Modal */}
      <FacePaymentModal
        isOpen={isFacePayModalOpen}
        amount={facePayTarget.amount}
        recipientName={facePayTarget.recipient}
        recipientPhone={whatsappFaceMeta.recipientPhone}
        refCode={whatsappFaceMeta.refCode}
        orderId={whatsappFaceMeta.orderId}
        whatsappPhone={whatsappFaceMeta.whatsappPhone}
        initialPhone={whatsappFaceMeta.whatsappPhone || profile?.phoneNumber || profile?.phone || expressBuyerPhone}
        payerName={profile?.displayName || (profile as any)?.name || 'Mteja wa PapoPay'}
        serviceTitle={facePayTarget.service}
        isRegistered={isFaceRegistered}
        onClose={() => setIsFacePayModalOpen(false)}
        onSuccess={async (receipt) => {
          setIsFacePayModalOpen(false);
          const val = receipt.amount;
          let finalRefCode = whatsappFaceMeta.refCode || receipt.txId;
          let settledRemotely = false;

          try {
            const resp = await fetch('/api/payments/papopay-face-checkout', {
              method: 'POST',
              headers: await getAuthHeaders(),
              body: JSON.stringify({
                amount: val,
                payerPhone:
                  receipt.matchedCustomer?.phone ||
                  whatsappFaceMeta.whatsappPhone ||
                  expressBuyerPhone ||
                  profile?.phoneNumber ||
                  '',
                payerUid: receipt.matchedCustomer?.id || user?.uid || profile?.uid || '',
                payerName: receipt.matchedCustomer?.name || profile?.displayName || '',
                biometricAssertionToken: receipt.matchedCustomer?.biometricAssertionToken || '',
                recipientName: facePayTarget.recipient,
                recipientPhone: whatsappFaceMeta.recipientPhone,
                stationCode: facePayTarget.stationCode,
                title: facePayTarget.service,
                purpose: whatsappFaceMeta.purpose || 'pay_vendor',
                orderId: whatsappFaceMeta.orderId,
                referenceId: finalRefCode,
                faceScore: receipt.faceScore,
                whatsappPhone: whatsappFaceMeta.whatsappPhone || receipt.matchedCustomer?.phone || '',
              }),
            });
            const data = await resp.json().catch(() => ({}));
            if (resp.ok && data?.ok) {
              settledRemotely = true;
              finalRefCode = data.referenceId || finalRefCode;
              if (typeof data.newBalance === 'number') {
                setBalanceTZS(data.newBalance);
              }
              toast.success('Malipo ya Face Pay yamekamilika na kuhifadhiwa kwenye seva!');
            } else {
              toast.error(data?.error || 'Imeshindikana kukamilisha malipo ya PapoWallet.');
              return;
            }
          } catch {
            toast.error('Hitilafu ya mtandao wakati wa kukamilisha malipo.');
            return;
          }

          if (!settledRemotely) return;

          const newTx: TransactionItem = {
            id: `tx_${Date.now()}`,
            title: `Malipo ya Uso (Face Pay) - ${facePayTarget.recipient}`,
            subtitle: `${facePayTarget.service} • Smile-to-Pay Verified (${receipt.faceScore}%)`,
            amount: val,
            type: 'debit',
            category: 'merchant',
            date: 'Leo',
            time: receipt.time,
            refCode: `TRX: ${finalRefCode}`,
            status: 'completed'
          };

          setTransactions(prev => [newTx, ...prev]);
          setSelectedReceipt(newTx);
          setIsReceiptModalOpen(true);
        }}
      />

      {/* PapoPay Express Terminal (Murtaza AI Kiosk & Mageti ya BRT — Operator Roles Only) */}
      {isOperatorUser && (
        <PapoPayKioskTerminal
          isOpen={isKioskModalOpen}
          onClose={() => setIsKioskModalOpen(false)}
          onBalanceDeduct={(amount, description) => {
            setBalanceTZS(prev => Math.max(0, prev - amount));
            const newTx: TransactionItem = {
              id: `tx_${Date.now()}`,
              title: `Kiosk Terminal - ${description}`,
              subtitle: `Murtaza AI Face Recognition Pass (TZ-DAR-KIOSK-048)`,
              amount,
              type: 'debit',
              category: 'merchant',
              date: 'Leo',
              time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
              refCode: `KIO-${Math.floor(100000 + Math.random() * 900000)}`,
              status: 'completed'
            };
            setTransactions(prev => [newTx, ...prev]);
          }}
        />
      )}

      {/* Smart Shopping Cart / Kaunta ya Vitu (Pysource YOLO Vision — Operator Roles Only) */}
      {isOperatorUser && (
        <PysourceVisionCheckout
          isOpen={isVisionCheckoutOpen}
          onClose={() => setIsVisionCheckoutOpen(false)}
          userBalance={user?.uid || (waToken && linkedWalletInfo?.found) ? balanceTZS : undefined}
          onPaymentSuccess={(amount, receiptDesc) => {
            setBalanceTZS(prev => Math.max(0, prev - amount));
            const newTx: TransactionItem = {
              id: `tx_${Date.now()}`,
              title: `Smart Kaunta (YOLO) - ${receiptDesc}`,
              subtitle: `Pysource Vision Multi-Item Checkout (No Barcode Required)`,
              amount,
              type: 'debit',
              category: 'merchant',
              date: 'Leo',
              time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
              refCode: `YOLO-${Math.floor(100000 + Math.random() * 900000)}`,
              status: 'completed'
            };
            setTransactions(prev => [newTx, ...prev]);
            setSelectedReceipt(newTx);
            setIsReceiptModalOpen(true);
          }}
        />
      )}

      {/* Biometric Face Registration Modal */}
      <FaceRegistrationModal
        isOpen={isFaceRegisterModalOpen}
        onClose={() => setIsFaceRegisterModalOpen(false)}
        uid={user?.uid}
        initialName={profile?.displayName || (profile as any)?.name || ''}
        initialPhone={whatsappFaceMeta.whatsappPhone || linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || expressBuyerPhone || ''}
        initialNida={snapshotNidaNumber || (profile as any)?.nidaNumber || linkedWalletInfo?.nidaNumber || ''}
        hasPinSet={hasPinSet}
        skipPhoneIfSet={true}
        nearbyWakalas={nearbyWakalas}
        onSwitchToPalm={() => {
          setIsFaceRegisterModalOpen(false);
          setIsPalmRegisterModalOpen(true);
        }}
        onSuccess={(regData) => {
          setIsFaceRegistered(true);
          if (user?.uid) {
            syncWalletFromServer(regData.phone || resolvedPhoneDigits || '', user.uid);
          }
          if (!isWalletActivated) {
            setTopUpAmount(String(ACTIVATION_MIN_TZS));
            setTopUpMethod('clickpesa');
            setIsTopUpModalOpen(true);
            toast.success(
              `Uso wa ${regData.name} umesajiliwa! Hatua ya mwisho: weka kuanzia TZS ${ACTIVATION_MIN_TZS.toLocaleString()}+ kuwasha pochi.`
            );
          } else {
            toast.success(`Uso wa ${regData.name} umesajiliwa kikamilifu! Sasa unaweza kulipa kwa uso.`);
          }
        }}
      />

      {/* Biometric Palm Pay Registration Modal */}
      <PalmRegistrationModal
        isOpen={isPalmRegisterModalOpen}
        onClose={() => setIsPalmRegisterModalOpen(false)}
        uid={user?.uid}
        initialName={profile?.displayName || (profile as any)?.name || ''}
        initialPhone={whatsappFaceMeta.whatsappPhone || linkedWalletInfo?.phone || profile?.phoneNumber || profile?.phone || expressBuyerPhone || ''}
        initialNida={snapshotNidaNumber || (profile as any)?.nidaNumber || linkedWalletInfo?.nidaNumber || ''}
        hasPinSet={hasPinSet}
        skipPhoneIfSet={true}
        nearbyWakalas={nearbyWakalas}
        onSuccess={(regData) => {
          setIsPalmRegistered(true);
          if (user?.uid) {
            syncWalletFromServer(regData.phone || resolvedPhoneDigits || '', user.uid);
          }
          if (!isWalletActivated) {
            setTopUpAmount(String(ACTIVATION_MIN_TZS));
            setTopUpMethod('clickpesa');
            setIsTopUpModalOpen(true);
            toast.success(
              `Kiganja cha ${regData.name} kimesajiliwa! Hatua ya mwisho: weka kuanzia TZS ${ACTIVATION_MIN_TZS.toLocaleString()}+ kuwasha pochi.`
            );
          } else {
            toast.success(`Kiganja cha ${regData.name} kimesajiliwa kwa Palm Pay!`);
          }
        }}
      />

      {/* PapoPay Wakala & Merchant POS (Operator Roles Only) */}
      {isOperatorUser && (
        <PapoPayWakalaPOS
          isOpen={isWakalaModalOpen}
          onClose={() => setIsWakalaModalOpen(false)}
          onBalanceDeposit={(amount, customerName) => {
            setBalanceTZS(prev => prev + amount);
            const newTx: TransactionItem = {
              id: `tx_${Date.now()}`,
              title: `Kuweka Pesa kwa Wakala (Face Cash-In)`,
              subtitle: `Wakala Kituo: TZ-WAKALA-0842-DAR • Uso Umethibitishwa (${customerName})`,
              amount,
              type: 'credit',
              category: 'deposit',
              date: 'Leo',
              time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
              refCode: `WAKALA-DEP-${Math.floor(100000 + Math.random() * 900000)}`,
              status: 'completed'
            };
            setTransactions(prev => [newTx, ...prev]);
            setSelectedReceipt(newTx);
            setIsReceiptModalOpen(true);
          }}
          onBalanceWithdraw={(amount, customerName) => {
            setBalanceTZS(prev => Math.max(0, prev - amount));
            const newTx: TransactionItem = {
              id: `tx_${Date.now()}`,
              title: `Kutoa Pesa kwa Wakala (Face Cash-Out)`,
              subtitle: `Wakala Kituo: TZ-WAKALA-0842-DAR • Pesa Taslimu kwa Uso (${customerName})`,
              amount,
              type: 'debit',
              category: 'withdraw',
              date: 'Leo',
              time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit' }),
              refCode: `WAKALA-WTH-${Math.floor(100000 + Math.random() * 900000)}`,
              status: 'completed'
            };
            setTransactions(prev => [newTx, ...prev]);
            setSelectedReceipt(newTx);
            setIsReceiptModalOpen(true);
          }}
        />
      )}

      {/* Security Settings Modal (@username, Phone Link & Transaction PIN) */}
      <AnimatePresence>
        {isSecurityModalOpen && (
          <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-[#111625] rounded-3xl max-w-md w-full p-6 shadow-2xl border border-neutral-200 dark:border-neutral-800 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-[#3b66f5] flex items-center justify-center">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-neutral-900 dark:text-white">
                      Usalama wa PapoPay &amp; @username
                    </h3>
                    <p className="text-[11px] text-neutral-500">Unganisha namba ya simu, @username na Transaction PIN</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSecurityModalOpen(false)}
                  className="p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-400"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                {user?.uid && (
                  <div>
                    <label className="text-[11px] font-bold uppercase text-neutral-400 block mb-1">
                      Namba ya Simu ya Mkoba (1 Namba = 1 Akaunti)
                    </label>
                    {resolvedPhoneDigits.length >= 9 ? (
                      <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-mono font-bold text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
                        <span>📱 +255{resolvedPhoneDigits.slice(-9)}</span>
                        <span className="text-[10px] uppercase text-emerald-600 dark:text-emerald-400 font-sans">Imeunganishwa</span>
                      </div>
                    ) : (
                      <input
                        type="tel"
                        placeholder="0754123456"
                        value={securityPhoneInput}
                        onChange={(e) => setSecurityPhoneInput(e.target.value)}
                        className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-mono font-bold"
                      />
                    )}
                  </div>
                )}

                {user?.uid && !snapshotNidaNumber && !(profile as any)?.nidaNumber && !linkedWalletInfo?.nidaNumber && (
                  <div>
                    <label className="text-[11px] font-bold uppercase text-neutral-400 block mb-1">
                      Namba ya NIDA (Tarakimu 20)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={24}
                      placeholder="19950101123450000123"
                      value={securityNidaInput}
                      onChange={(e) => setSecurityNidaInput(e.target.value.replace(/[^0-9-]/g, ''))}
                      className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-mono font-bold"
                    />
                  </div>
                )}

                {hasPinSet && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
                    <span>✓ Transaction PIN tayari imewekwa</span>
                    <span className="text-[10px] uppercase text-emerald-600 dark:text-emerald-400">Active</span>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold uppercase text-neutral-400">
                      PapoPay @username (Hiari — si lazima)
                    </label>
                    {(usernameHandle || profile?.displayName || linkedWalletInfo?.displayName) && (
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                        {usernameHandle || profile?.displayName || linkedWalletInfo?.displayName}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    placeholder={
                      usernameHandle
                        ? usernameHandle.replace(/^@+/, '')
                        : String(profile?.displayName || linkedWalletInfo?.displayName || 'amourrashid')
                            .toLowerCase()
                            .replace(/[^a-z0-9_]/g, '') || 'amourrashid'
                    }
                    value={securityUsernameInput}
                    onChange={(e) => setSecurityUsernameInput(e.target.value)}
                    className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-mono font-bold"
                  />
                  <p className="text-[10px] text-neutral-500 mt-1">
                    Unaweza kuacha wazi kama unataka kuweka au kubadilisha PIN pekee.
                  </p>
                </div>

                {hasPinSet && (
                  <div>
                    <label className="text-[11px] font-bold uppercase text-neutral-400 block mb-1">
                      Transaction PIN ya Sasa
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="••••"
                      value={securityCurrentPin}
                      onChange={(e) => setSecurityCurrentPin(e.target.value.replace(/\D/g, ''))}
                      className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-mono font-bold tracking-widest"
                    />
                  </div>
                )}

                <div>
                  <label className="text-[11px] font-bold uppercase text-neutral-400 block mb-1">
                    {hasPinSet ? 'Transaction PIN Mpya (hiari kubadili, tarakimu 4–6)' : 'Weka Transaction PIN Mpya (tarakimu 4–6)'}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="Mfano: 2580"
                    value={securityNewPin}
                    onChange={(e) => setSecurityNewPin(e.target.value.replace(/\D/g, ''))}
                    className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-mono font-bold tracking-widest"
                  />
                </div>

                {securityError && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300">
                    {securityError}
                  </div>
                )}
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsSecurityModalOpen(false)}
                  className="flex-1 py-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 text-xs font-bold cursor-pointer"
                >
                  Funga
                </button>
                <button
                  type="button"
                  disabled={isSavingSecurity}
                  onClick={handleSaveSecurityProfile}
                  className="flex-1 py-3 rounded-xl bg-[#3b66f5] hover:bg-[#2f55e0] text-white text-xs font-black uppercase cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {isSavingSecurity ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                  <span>Hifadhi Salama</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Register Student Smart Card Modal */}
      <AnimatePresence>
        {isRegisterStudentModalOpen && (
          <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-[#111625] rounded-3xl max-w-md w-full p-6 shadow-2xl border border-neutral-200 dark:border-neutral-800 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-black text-neutral-900 dark:text-white">
                  Sajili Kadi ya Mwanafunzi 🎓
                </h3>
                <button
                  type="button"
                  onClick={() => setIsRegisterStudentModalOpen(false)}
                  className="p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-400"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="text-[11px] font-bold uppercase text-neutral-400 block mb-1">
                    Jina Kamili la Mwanafunzi
                  </label>
                  <input
                    type="text"
                    placeholder="Mfano: Neema Hassan"
                    value={newStudentName}
                    onChange={(e) => setNewStudentName(e.target.value)}
                    className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold uppercase text-neutral-400 block mb-1">
                    Jina la Shule / Chuo
                  </label>
                  <input
                    type="text"
                    placeholder="Mfano: Jangwani Secondary"
                    value={newStudentSchool}
                    onChange={(e) => setNewStudentSchool(e.target.value)}
                    className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold uppercase text-neutral-400 block mb-1">
                    Kikomo cha Matumizi kwa Siku (TZS)
                  </label>
                  <input
                    type="number"
                    value={newStudentLimit}
                    onChange={(e) => setNewStudentLimit(e.target.value)}
                    className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3.5 py-2.5 rounded-xl text-sm font-mono font-bold"
                  />
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsRegisterStudentModalOpen(false)}
                  className="flex-1 py-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 text-xs font-bold"
                >
                  Ghairi
                </button>
                <button
                  type="button"
                  disabled={isSavingStudentCard}
                  onClick={handleCreateStudentCard}
                  className="flex-1 py-3 rounded-xl bg-[#3b66f5] hover:bg-blue-600 text-white text-xs font-black uppercase flex items-center justify-center gap-1.5"
                >
                  {isSavingStudentCard ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>Sajili Kadi</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Shared Transaction PIN Confirmation Modal for Bills / NFC / Cards */}
      <AnimatePresence>
        {pendingPinAction && (
          <div className="fixed inset-0 z-[230] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-[#111625] rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-neutral-200 dark:border-neutral-800 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-[#3b66f5] flex items-center justify-center">
                    <Lock className="w-4 h-4" />
                  </div>
                  <h3 className="text-sm font-black text-neutral-900 dark:text-white">{pendingPinAction.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingPinAction(null)}
                  className="p-1.5 rounded-lg text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-neutral-500">{pendingPinAction.subtitle}</p>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                placeholder="Weka PIN (tarakimu 4–6)"
                value={pendingPinInput}
                onChange={(e) => setPendingPinInput(e.target.value.replace(/\D/g, ''))}
                className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3 rounded-2xl text-center text-lg font-mono font-bold tracking-[0.4em]"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPendingPinAction(null)}
                  className="flex-1 py-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-xs font-bold"
                >
                  Ghairi
                </button>
                <button
                  type="button"
                  disabled={pendingPinBusy || !/^\d{4,6}$/.test(pendingPinInput.trim())}
                  onClick={async () => {
                    if (!pendingPinAction) return;
                    const fn = pendingPinAction.onConfirm;
                    const pin = pendingPinInput.trim();
                    setPendingPinBusy(true);
                    setPendingPinAction(null);
                    try {
                      await fn(pin);
                    } finally {
                      setPendingPinBusy(false);
                    }
                  }}
                  className="flex-1 py-3 rounded-xl bg-[#3b66f5] hover:bg-blue-600 text-white text-xs font-black uppercase disabled:opacity-50"
                >
                  {pendingPinBusy ? 'Inathibitisha...' : pendingPinAction.actionLabel}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <QrCameraScannerModal
        isOpen={Boolean(qrScanTarget)}
        onClose={() => setQrScanTarget(null)}
        title={qrScanTarget === 'station_withdraw' ? 'Skani QR ya Wakala / Duka' : 'Skani QR ya Muuzaji / POS'}
        subtitle="Elekeza kamera kwenye msimbo wa QR ili kujaza taarifa za malipo kiotomatiki."
        manualPlaceholder="Au bandika Station Code (mf. TZ-WAKALA-... au TZ-POS-...)"
        onScan={(parsed: ParsedPapoQrData) => {
          const code = (parsed.stationCode || parsed.raw || '').trim().toUpperCase();
          const matchedStation = verifiedStations.find(
            (st) => st.stationCode.toUpperCase() === code
          );
          if (qrScanTarget === 'station_withdraw') {
            if (code) {
              setStationCodeInput(code);
              setSelectedAgent(code);
            }
            if (parsed.amount && parsed.amount >= 500) {
              setWithdrawAmount(String(parsed.amount));
            }
            toast.success(
              matchedStation
                ? `Kituo kimepatikana: ${matchedStation.businessName} (${matchedStation.stationCode})`
                : `Kodi ${code} imejazwa! Weka PIN kuthibitisha.`
            );
          } else {
            if (code) {
              setNfcSelectedStationCode(code);
            }
            if (parsed.merchantName || matchedStation?.businessName) {
              setNfcMerchantNameInput(parsed.merchantName || matchedStation?.businessName || '');
            }
            if (parsed.amount && parsed.amount >= 500) {
              setNfcAmountInput(String(parsed.amount));
            }
            if (parsed.reference) {
              setNfcReferenceInput(parsed.reference);
            }
            toast.success(
              matchedStation
                ? `Duka limepatikana: ${matchedStation.businessName}. Hakikisha kiasi na PIN!`
                : `QR imesomwa! Hakikisha kiasi na PIN kisha uthibitishe.`
            );
          }
          setQrScanTarget(null);
        }}
      />
    </div>
  );
}

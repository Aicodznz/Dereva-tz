import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  Download,
  ExternalLink,
  FileText,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  ScanFace,
  Search,
  ShieldCheck,
  Sliders,
  Store,
  Trash2,
  Unlock,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { auth } from '../../firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { formatLocationText } from '../../utils/locationFormat';
import {
  computeClickPesaPayoutCost,
  computeMobileWithdrawalBreakdown,
  computeWakalaCashInBreakdown,
  computeWakalaCashOutBreakdown,
} from '../../lib/papopayFees';
import { fetchWithRetry, formatNetworkErrorSw } from '../../lib/networkResilience';

type SubTabId = 'wallets' | 'withdrawals' | 'wakala' | 'merchants' | 'facepay' | 'links' | 'ledger' | 'config';

interface PapoPayOverviewPayload {
  summary: {
    totalWallets: number;
    frozenWallets: number;
    totalAvailableFloat: number;
    totalReservedFloat: number;
    totalPoints: number;
    totalWakalas: number;
    activeWakalas: number;
    totalWakalaFloat: number;
    totalMerchants?: number;
    activeMerchants?: number;
    pendingFloatRequestsCount?: number;
    pendingSettlementsCount?: number;
    faceEnrolledCount: number;
    faceDescriptorReadyCount: number;
    pendingDisbursementsCount: number;
    stuckDisbursementsCount?: number;
    pendingWithdrawalAmount: number;
    collectedFees: number;
    totalPlatformProfit?: number;
    profitBySource?: Record<string, number>;
    clickpesaConfigured?: boolean;
    snippeConfigured?: boolean;
    activePaymentLinksCount: number;
    paidPaymentLinksCount: number;
    paidPaymentLinksVolume: number;
    pendingLipaNambaOrdersCount: number;
  };
  settings: {
    transferFeePercent: number;
    transferFeeFlat: number;
    transferFeeMin: number;
    withdrawalFeeMode: 'clickpesa_markup' | 'percent';
    withdrawalMarkupPercent: number;
    withdrawalMarkupMin: number;
    withdrawalFeePercent: number;
    withdrawalFeeMin: number;
    withdrawalMinAmount: number;
    withdrawalMaxAmount: number;
    wakalaDepositFeePercent: number;
    wakalaDepositFeeMin: number;
    wakalaDepositCommissionPercent: number;
    wakalaWithdrawFeePercent: number;
    wakalaWithdrawFeeMin: number;
    wakalaWithdrawCommissionPercent: number;
    defaultMerchantFeePercent: number;
    depositFeePercent: number;
    depositFeeMin: number;
    facePayDefaultDailyLimit: number;
    lipaNambaNumber: string;
    lipaNambaName: string;
    enabledNetworks: Record<'MPESA' | 'TIGO' | 'AIRTEL' | 'HALOPESA', boolean>;
    features: {
      papopayEnabled: boolean;
      facePayEnabled: boolean;
      p2pEnabled: boolean;
      mobileWithdrawalsEnabled: boolean;
      paymentLinksEnabled: boolean;
      virtualCardsEnabled: boolean;
      wakalaKioskEnabled: boolean;
      maintenanceMode: boolean;
    };
    b2cProvider: 'manual_settlement' | 'snippe_api' | 'clickpesa_api' | 'dalipay_api' | 'custom_b2c';
    daliPayDisbursementApiDisabled: boolean;
  };
  wallets: any[];
  wakalas: any[];
  merchants?: any[];
  floatRequests?: any[];
  settlementRequests?: any[];
  faceProfiles: any[];
  disbursements: any[];
  paymentLinks: any[];
  transactions: any[];
  payments: any[];
  papopayOrders: any[];
  platformRevenue?: any[];
  auditLogs: any[];
}

interface PapoPayAdminCenterProps {
  onConfirmLipaNambaOrder?: (order: any) => Promise<void>;
  confirmingOrderId?: string | null;
  initialSubTab?: SubTabId;
  onOpenDossier?: (target: { uid?: string; orderId?: string; label?: string }) => void;
}

export function PapoPayAdminCenter({
  onConfirmLipaNambaOrder,
  confirmingOrderId,
  initialSubTab,
  onOpenDossier,
}: PapoPayAdminCenterProps) {
  const [subTab, setSubTab] = useState<SubTabId>(initialSubTab || 'wallets');
  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  const [data, setData] = useState<PapoPayOverviewPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filters
  const [walletSearch, setWalletSearch] = useState('');
  const [walletFilter, setWalletFilter] = useState<'all' | 'has_balance' | 'has_escrow' | 'frozen' | 'face_enrolled'>('all');
  const [withdrawalFilter, setWithdrawalFilter] = useState<'all' | 'pending' | 'stuck' | 'processing' | 'completed' | 'blocked' | 'failed'>('pending');
  const [wakalaSearch, setWakalaSearch] = useState('');
  const [wakalaStatusFilter, setWakalaStatusFilter] = useState<'all' | 'pending' | 'active' | 'suspended'>('all');
  const [merchantSearch, setMerchantSearch] = useState('');
  const [merchantStatusFilter, setMerchantStatusFilter] = useState<'all' | 'pending' | 'active' | 'suspended'>('all');
  const [faceSearch, setFaceSearch] = useState('');
  const [linkSearch, setLinkSearch] = useState('');
  const [ledgerView, setLedgerView] = useState<'transactions' | 'payments' | 'audit'>('transactions');
  const [ledgerSearch, setLedgerSearch] = useState('');

  // Payout action inline inputs
  const [payoutRefInputs, setPayoutRefInputs] = useState<Record<string, string>>({});
  const [payoutReasonInputs, setPayoutReasonInputs] = useState<Record<string, string>>({});
  const [settlementRefInputs, setSettlementRefInputs] = useState<Record<string, string>>({});
  const [floatReviewNotes, setFloatReviewNotes] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Wallet Manage Modal
  const [selectedWallet, setSelectedWallet] = useState<any | null>(null);
  const [walletModalAction, setWalletModalAction] = useState<'credit' | 'debit' | 'adjust_points' | 'release_reserved'>('credit');
  const [walletAmountInput, setWalletAmountInput] = useState('');
  const [walletReasonInput, setWalletReasonInput] = useState('');
  const [notifyWhatsApp, setNotifyWhatsApp] = useState(true);

  // Single & Bulk Wallet Delete State
  const [selectedWalletUids, setSelectedWalletUids] = useState<string[]>([]);
  const [walletDeleteTarget, setWalletDeleteTarget] = useState<{
    mode: 'single' | 'selected' | 'all_visible';
    wallets: any[];
  } | null>(null);
  const [walletDeleteReason, setWalletDeleteReason] = useState('');

  // Create New Wallet Modal
  const [isCreateWalletOpen, setIsCreateWalletOpen] = useState(false);
  const [newWalletPhone, setNewWalletPhone] = useState('');
  const [newWalletName, setNewWalletName] = useState('');
  const [newWalletUsername, setNewWalletUsername] = useState('');
  const [newWalletInitialBal, setNewWalletInitialBal] = useState('0');

  // Wakala Manage Modal
  const [selectedWakala, setSelectedWakala] = useState<any | null>(null);
  const [wakalaModalAction, setWakalaModalAction] = useState<'topup_float' | 'deduct_float' | 'update_details'>('topup_float');
  const [wakalaFloatInput, setWakalaFloatInput] = useState('');
  const [wakalaBusinessInput, setWakalaBusinessInput] = useState('');
  const [wakalaLocationInput, setWakalaLocationInput] = useState('');
  const [wakalaPhoneInput, setWakalaPhoneInput] = useState('');
  const [wakalaStationIdInput, setWakalaStationIdInput] = useState('');
  const [wakalaCommissionInput, setWakalaCommissionInput] = useState('1.2');
  const [wakalaReasonInput, setWakalaReasonInput] = useState('');
  const [confirmDemoteWakala, setConfirmDemoteWakala] = useState(false);

  // Provision / Promote Wakala Modal
  const [isProvisionWakalaOpen, setIsProvisionWakalaOpen] = useState(false);
  const [provWakalaIdentifier, setProvWakalaIdentifier] = useState('');
  const [provWakalaName, setProvWakalaName] = useState('');
  const [provWakalaLocation, setProvWakalaLocation] = useState('Dar es Salaam');
  const [provWakalaStationId, setProvWakalaStationId] = useState('');
  const [provWakalaCommission, setProvWakalaCommission] = useState('1.2');
  const [provWakalaFloat, setProvWakalaFloat] = useState('0');

  // Merchant Manage Modal
  const [selectedMerchant, setSelectedMerchant] = useState<any | null>(null);
  const [merchantModalAction, setMerchantModalAction] = useState<'update_merchant_rates' | 'credit_merchant' | 'debit_merchant'>('update_merchant_rates');
  const [merchantFeeInput, setMerchantFeeInput] = useState('0');
  const [merchantBusinessInput, setMerchantBusinessInput] = useState('');
  const [merchantLocationInput, setMerchantLocationInput] = useState('');
  const [merchantPhoneInput, setMerchantPhoneInput] = useState('');
  const [merchantStationIdInput, setMerchantStationIdInput] = useState('');
  const [merchantSettlementAccInput, setMerchantSettlementAccInput] = useState('');
  const [merchantCategoryInput, setMerchantCategoryInput] = useState('duka');
  const [merchantAmountInput, setMerchantAmountInput] = useState('');
  const [merchantReasonInput, setMerchantReasonInput] = useState('');
  const [confirmDemoteMerchant, setConfirmDemoteMerchant] = useState(false);

  // Provision / Promote Merchant POS Modal
  const [isProvisionMerchantOpen, setIsProvisionMerchantOpen] = useState(false);
  const [provMerchantIdentifier, setProvMerchantIdentifier] = useState('');
  const [provMerchantName, setProvMerchantName] = useState('');
  const [provMerchantCategory, setProvMerchantCategory] = useState('duka');
  const [provMerchantLocation, setProvMerchantLocation] = useState('Dar es Salaam');
  const [provMerchantStationId, setProvMerchantStationId] = useState('');
  const [provMerchantSettlementAcc, setProvMerchantSettlementAcc] = useState('');
  const [provMerchantFeeRate, setProvMerchantFeeRate] = useState('0');
  const [provMerchantInitialBal, setProvMerchantInitialBal] = useState('0');

  // FacePay Limit / Block / Delete State
  const [faceLimitDrafts, setFaceLimitDrafts] = useState<Record<string, string>>({});
  const [faceToRevoke, setFaceToRevoke] = useState<any | null>(null);
  const [faceModalAction, setFaceModalAction] = useState<'delete_face' | 'revoke_face'>('delete_face');
  const [faceModalReason, setFaceModalReason] = useState('');

  // Payment Link Create Modal & Inline Paid Ref
  const [isCreateLinkOpen, setIsCreateLinkOpen] = useState(false);
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkAmount, setNewLinkAmount] = useState('');
  const [newLinkPhone, setNewLinkPhone] = useState('');
  const [newLinkName, setNewLinkName] = useState('');
  const [linkPaidRefs, setLinkPaidRefs] = useState<Record<string, string>>({});

  // Config Draft
  const [configDraft, setConfigDraft] = useState<PapoPayOverviewPayload['settings'] | null>(null);
  const [isSavingConfig, setIsSavingConfig] = useState(false);

  const getAdminHeaders = async (withJson = false): Promise<Record<string, string>> => {
    const token = await auth.currentUser?.getIdToken().catch(() => '');
    const h: Record<string, string> = {};
    if (withJson) h['Content-Type'] = 'application/json';
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  };

  const fetchOverview = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setErrorMsg(null);
    try {
      const headers = await getAdminHeaders();
      const resp = await fetchWithRetry('/api/admin/papopay/overview', { headers }, {
        retries: 2,
        timeoutMs: 14000,
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        throw new Error(json?.error || 'Imeshindwa kupakia taarifa za PapoPay.');
      }
      setData(json);
      if (json.settings) {
        setConfigDraft(json.settings);
      }
    } catch (err: any) {
      setErrorMsg(formatNetworkErrorSw(err, 'Hitilafu imetokea wakati wa kupakia ripoti.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const handleWalletAction = async (payload: Record<string, any>, busyId = 'wallet') => {
    setBusyKey(busyId);
    try {
      const headers = await getAdminHeaders(true);
      const resp = await fetchWithRetry('/api/admin/papopay/wallet-action', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      }, { retries: 0, timeoutMs: 16000 });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Hatua imeshindikana.');
        return false;
      }
      toast.success(json.message || 'Imefanikiwa.');
      await fetchOverview(true);
      return true;
    } catch (err: any) {
      toast.error(formatNetworkErrorSw(err));
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const toggleWalletSelection = (uid: string) => {
    setSelectedWalletUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleConfirmDeleteWallets = async () => {
    if (!walletDeleteTarget || walletDeleteTarget.wallets.length === 0) return;
    const uids = walletDeleteTarget.wallets
      .filter((w) => String(w?.role || '').toLowerCase() !== 'admin')
      .map((w) => String(w.uid || ''))
      .filter(Boolean);
    if (uids.length === 0) {
      toast.error('Akaunti za Admin haziwezi kufutwa.');
      setWalletDeleteTarget(null);
      return;
    }
    setBusyKey('delete-wallets');
    try {
      const headers = await getAdminHeaders(true);
      const resp = await fetchWithRetry(
        '/api/admin/papopay/wallets/delete',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            uids,
            reason: walletDeleteReason.trim() || undefined,
          }),
        },
        { retries: 0, timeoutMs: 25000 }
      );
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Imeshindikana kufuta pochi.');
        return;
      }
      toast.success(json.message || 'Pochi zimefutwa kikamilifu.');
      const deletedSet = new Set<string>(Array.isArray(json.deletedUids) ? json.deletedUids : uids);
      setSelectedWalletUids((prev) => prev.filter((id) => !deletedSet.has(id)));
      setWalletDeleteTarget(null);
      setWalletDeleteReason('');
      await fetchOverview(true);
    } catch (err: any) {
      toast.error(formatNetworkErrorSw(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubmitWalletModal = async () => {
    if (!selectedWallet) return;
    const numericVal = Math.round(Number(walletAmountInput || 0));
    const ok = await handleWalletAction(
      {
        action: walletModalAction,
        uid: selectedWallet.uid,
        amount: walletModalAction === 'adjust_points' ? undefined : numericVal,
        pointsDelta: walletModalAction === 'adjust_points' ? numericVal : undefined,
        reason: walletReasonInput.trim() || undefined,
        notifyUser: notifyWhatsApp,
      },
      `wallet-${selectedWallet.uid}`
    );
    if (ok) {
      setWalletAmountInput('');
      setWalletReasonInput('');
      setSelectedWallet(null);
    }
  };

  const handleCreateWallet = async () => {
    const ok = await handleWalletAction(
      {
        action: 'create_wallet',
        phone: newWalletPhone.trim(),
        displayName: newWalletName.trim(),
        username: newWalletUsername.trim() || undefined,
        amount: Math.max(0, Math.round(Number(newWalletInitialBal || 0))),
      },
      'create-wallet'
    );
    if (ok) {
      setIsCreateWalletOpen(false);
      setNewWalletPhone('');
      setNewWalletName('');
      setNewWalletUsername('');
      setNewWalletInitialBal('0');
    }
  };

  const handlePayoutAction = async (
    refCode: string,
    action:
      | 'mark_processing'
      | 'approve_complete'
      | 'reject_or_fail'
      | 'retry_auto_payout'
      | 'sync_provider_status'
      | 'block_and_refund',
    providerOverride?: 'snippe_api' | 'clickpesa_api'
  ) => {
    const externalReference = (payoutRefInputs[refCode] || '').trim();
    const rawReason = (payoutReasonInputs[refCode] || '').trim();
    const reason =
      action === 'block_and_refund' && rawReason.length < 3
        ? 'Imezuiwa na Admin — pesa zisizotoka zibaki PapoWallet'
        : rawReason;
    if (action === 'approve_complete' && externalReference.length < 5) {
      toast.error('Weka External Transaction Reference (angalau herufi/namba 5).');
      return;
    }
    if (action === 'reject_or_fail' && reason.length < 3) {
      toast.error('Weka sababu fupi ya kukataa ili salio lirudishwe.');
      return;
    }
    setBusyKey(`payout-${refCode}`);
    try {
      const headers = await getAdminHeaders(true);
      const isReadLikeAction = action === 'sync_provider_status';
      const resp = await fetchWithRetry('/api/admin/wallet/payout-action', {
        method: 'POST',
        headers,
        body: JSON.stringify({ refCode, action, externalReference, reason, providerOverride }),
      }, { retries: isReadLikeAction ? 1 : 0, timeoutMs: 18000, retryUnsafe: isReadLikeAction });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Imeshindwa kuchakata malipo.');
        return;
      }
      toast.success(json.message || 'Muamala umesasishwa.');
      await fetchOverview(true);
    } catch (err: any) {
      toast.error(formatNetworkErrorSw(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleWakalaAction = async (payload: Record<string, any>, busyId = 'wakala') => {
    setBusyKey(busyId);
    try {
      const headers = await getAdminHeaders(true);
      const resp = await fetchWithRetry('/api/admin/papopay/wakala-action', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      }, { retries: 0, timeoutMs: 16000 });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Hatua kwa Wakala imeshindikana.');
        return false;
      }
      toast.success(json.message || 'Taarifa za Wakala zimesasishwa.');
      await fetchOverview(true);
      return true;
    } catch (err: any) {
      toast.error(formatNetworkErrorSw(err));
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubmitWakalaModal = async () => {
    if (!selectedWakala) return;
    const payload: Record<string, any> = {
      uid: selectedWakala.uid,
      action: wakalaModalAction,
      reason: wakalaReasonInput.trim() || undefined,
    };
    if (wakalaModalAction === 'topup_float' || wakalaModalAction === 'deduct_float') {
      payload.amount = Math.round(Number(wakalaFloatInput || 0));
    } else {
      payload.businessName = wakalaBusinessInput.trim();
      payload.location = wakalaLocationInput.trim();
      payload.phone = wakalaPhoneInput.trim() || undefined;
      payload.stationId = wakalaStationIdInput.trim() || undefined;
      payload.commissionRate = Number(wakalaCommissionInput || 1.2);
    }
    const ok = await handleWakalaAction(payload, `wakala-${selectedWakala.uid}`);
    if (ok) {
      setSelectedWakala(null);
      setWakalaFloatInput('');
      setWakalaReasonInput('');
      setConfirmDemoteWakala(false);
    }
  };

  const handleProvisionWakala = async () => {
    const raw = provWakalaIdentifier.trim();
    if (!raw || !provWakalaName.trim()) {
      toast.error('Weka namba ya simu/barua pepe na jina la kituo cha Wakala.');
      return;
    }
    const isEmail = raw.includes('@');
    const ok = await handleWakalaAction(
      {
        action: 'create_or_promote',
        phone: isEmail ? undefined : raw,
        email: isEmail ? raw : undefined,
        businessName: provWakalaName.trim(),
        displayName: provWakalaName.trim(),
        location: provWakalaLocation.trim() || 'Tanzania',
        stationId: provWakalaStationId.trim() || undefined,
        commissionRate: Number(provWakalaCommission || 1.2),
        amount: Math.max(0, Math.round(Number(provWakalaFloat || 0))),
      },
      'provision-wakala'
    );
    if (ok) {
      setIsProvisionWakalaOpen(false);
      setProvWakalaIdentifier('');
      setProvWakalaName('');
      setProvWakalaStationId('');
      setProvWakalaFloat('0');
    }
  };

  const handleTerminalAction = async (payload: Record<string, any>, busyId = 'terminal') => {
    setBusyKey(busyId);
    try {
      const headers = await getAdminHeaders(true);
      const resp = await fetchWithRetry('/api/admin/papopay/terminal-action', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      }, { retries: 0, timeoutMs: 16000 });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Hatua imeshindikana.');
        return false;
      }
      toast.success(json.message || 'Imefanikiwa.');
      await fetchOverview(true);
      return true;
    } catch (err: any) {
      toast.error(formatNetworkErrorSw(err));
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubmitMerchantModal = async () => {
    if (!selectedMerchant) return;
    const payload: Record<string, any> = {
      action: merchantModalAction,
      uid: selectedMerchant.uid,
      reason: merchantReasonInput.trim() || undefined,
    };
    if (merchantModalAction === 'update_merchant_rates') {
      payload.feeRate = Number(merchantFeeInput || 0);
      payload.businessName = merchantBusinessInput.trim();
      payload.location = merchantLocationInput.trim();
      payload.phone = merchantPhoneInput.trim() || undefined;
      payload.stationId = merchantStationIdInput.trim() || undefined;
      payload.settlementAccount = merchantSettlementAccInput.trim() || undefined;
      payload.merchantCategory = merchantCategoryInput.trim() || undefined;
    } else {
      payload.amount = Math.round(Number(merchantAmountInput || 0));
    }
    const ok = await handleTerminalAction(payload, `merchant-${selectedMerchant.uid}`);
    if (ok) {
      setSelectedMerchant(null);
      setMerchantAmountInput('');
      setMerchantReasonInput('');
      setConfirmDemoteMerchant(false);
    }
  };

  const handleProvisionMerchant = async () => {
    const raw = provMerchantIdentifier.trim();
    if (!raw || !provMerchantName.trim()) {
      toast.error('Weka namba ya simu/barua pepe na jina la biashara/duka.');
      return;
    }
    const isEmail = raw.includes('@');
    const ok = await handleTerminalAction(
      {
        action: 'create_or_promote_merchant',
        phone: isEmail ? undefined : raw,
        email: isEmail ? raw : undefined,
        businessName: provMerchantName.trim(),
        displayName: provMerchantName.trim(),
        merchantCategory: provMerchantCategory,
        location: provMerchantLocation.trim() || 'Tanzania',
        stationId: provMerchantStationId.trim() || undefined,
        settlementAccount: provMerchantSettlementAcc.trim() || undefined,
        feeRate: Number(provMerchantFeeRate || 0),
        amount: Math.max(0, Math.round(Number(provMerchantInitialBal || 0))),
      },
      'provision-merchant'
    );
    if (ok) {
      setIsProvisionMerchantOpen(false);
      setProvMerchantIdentifier('');
      setProvMerchantName('');
      setProvMerchantStationId('');
      setProvMerchantSettlementAcc('');
      setProvMerchantInitialBal('0');
    }
  };

  const handleFaceAction = async (
    uid: string,
    action: 'update_daily_limit' | 'block_face' | 'unblock_face' | 'revoke_face' | 'delete_face',
    dailyLimit?: number,
    reason?: string
  ) => {
    setBusyKey(`face-${uid}`);
    try {
      const headers = await getAdminHeaders(true);
      const resp = await fetchWithRetry('/api/admin/papopay/face-action', {
        method: 'POST',
        headers,
        body: JSON.stringify({ uid, action, dailyLimit, reason }),
      }, { retries: 0, timeoutMs: 16000 });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Hatua ya FacePay imeshindikana.');
        return;
      }
      toast.success(json.message || 'FacePay imesasishwa.');
      setFaceToRevoke(null);
      setFaceModalReason('');
      await fetchOverview(true);
    } catch (err: any) {
      toast.error(formatNetworkErrorSw(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handlePaymentLinkAction = async (payload: Record<string, any>, busyId = 'link') => {
    setBusyKey(busyId);
    try {
      const headers = await getAdminHeaders(true);
      const resp = await fetchWithRetry('/api/admin/papopay/payment-link-action', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      }, { retries: 0, timeoutMs: 16000 });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Hatua ya Payment Link imeshindikana.');
        return false;
      }
      toast.success(json.message || 'Payment Link imesasishwa.');
      await fetchOverview(true);
      return true;
    } catch (err: any) {
      toast.error(formatNetworkErrorSw(err));
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreatePaymentLink = async () => {
    const ok = await handlePaymentLinkAction(
      {
        action: 'create',
        title: newLinkTitle.trim(),
        amountTZS: Math.round(Number(newLinkAmount || 0)),
        customerPhone: newLinkPhone.trim() || undefined,
        customerName: newLinkName.trim() || undefined,
      },
      'create-link'
    );
    if (ok) {
      setIsCreateLinkOpen(false);
      setNewLinkTitle('');
      setNewLinkAmount('');
      setNewLinkPhone('');
      setNewLinkName('');
    }
  };

  const handleSaveConfig = async () => {
    if (!configDraft) return;
    setIsSavingConfig(true);
    try {
      const headers = await getAdminHeaders(true);
      const resp = await fetchWithRetry('/api/admin/papopay/config', {
        method: 'POST',
        headers,
        body: JSON.stringify(configDraft),
      }, { retries: 0, timeoutMs: 16000 });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Imeshindwa kuhifadhi mipangilio.');
        return;
      }
      toast.success('Mipangilio yote ya PapoPay imehifadhiwa na kuanza kufanya kazi mara moja!');
      await fetchOverview(true);
    } catch (err: any) {
      toast.error(formatNetworkErrorSw(err));
    } finally {
      setIsSavingConfig(false);
    }
  };

  const filteredWallets = useMemo(() => {
    const list = data?.wallets || [];
    const q = walletSearch.trim().toLowerCase();
    return list.filter((w) => {
      if (walletFilter === 'has_balance' && Number(w.walletBalance || 0) <= 0) return false;
      if (walletFilter === 'has_escrow' && Number(w.reservedBalance || 0) <= 0) return false;
      if (walletFilter === 'frozen' && !w.walletFrozen) return false;
      if (walletFilter === 'face_enrolled' && !w.hasFaceEnrolled) return false;
      if (!q) return true;
      return (
        String(w.displayName || '').toLowerCase().includes(q) ||
        String(w.walletId || '').toLowerCase().includes(q) ||
        String(w.phone || '').toLowerCase().includes(q) ||
        String(w.username || '').toLowerCase().includes(q) ||
        String(w.email || '').toLowerCase().includes(q) ||
        String(w.uid || '').toLowerCase().includes(q)
      );
    });
  }, [data?.wallets, walletSearch, walletFilter]);

  const filteredDisbursements = useMemo(() => {
    const list = data?.disbursements || [];
    const now = Date.now();
    return list.filter((d) => {
      if (withdrawalFilter === 'all') return true;
      if (withdrawalFilter === 'blocked') return Boolean(d.blockedByAdmin);
      if (withdrawalFilter === 'stuck') {
        return (
          !d.blockedByAdmin &&
          (d.stuckOnProvider === true ||
            d.status === 'failed' ||
            (d.status === 'processing' && now - Number(d.createdAtMs || 0) > 120_000))
        );
      }
      if (withdrawalFilter === 'pending') {
        return (
          !d.blockedByAdmin &&
          (d.status === 'pending' ||
            d.status === 'pending_admin_settlement' ||
            d.status === 'pending_provider_webhook')
        );
      }
      if (withdrawalFilter === 'failed') {
        return d.status === 'failed' && !d.blockedByAdmin;
      }
      return d.status === withdrawalFilter;
    });
  }, [data?.disbursements, withdrawalFilter]);

  const filteredWakalas = useMemo(() => {
    const list = data?.wakalas || [];
    const q = wakalaSearch.trim().toLowerCase();
    return list.filter((w) => {
      const isSusp = w.status === 'blocked' || w.approvalStatus === 'suspended';
      const isPend = !isSusp && w.approvalStatus === 'pending';
      if (wakalaStatusFilter === 'pending' && !isPend) return false;
      if (wakalaStatusFilter === 'suspended' && !isSusp) return false;
      if (wakalaStatusFilter === 'active' && (isSusp || isPend)) return false;
      if (!q) return true;
      return (
        String(w.businessName || '').toLowerCase().includes(q) ||
        String(w.displayName || '').toLowerCase().includes(q) ||
        String(w.phone || '').toLowerCase().includes(q) ||
        String(w.stationId || '').toLowerCase().includes(q) ||
        String(w.email || '').toLowerCase().includes(q) ||
        formatLocationText(w.location).toLowerCase().includes(q)
      );
    });
  }, [data?.wakalas, wakalaSearch, wakalaStatusFilter]);

  const filteredMerchants = useMemo(() => {
    const list = data?.merchants || [];
    const q = merchantSearch.trim().toLowerCase();
    return list.filter((m) => {
      const isSusp = m.status === 'blocked' || m.approvalStatus === 'suspended';
      const isPend = !isSusp && m.approvalStatus === 'pending';
      if (merchantStatusFilter === 'pending' && !isPend) return false;
      if (merchantStatusFilter === 'suspended' && !isSusp) return false;
      if (merchantStatusFilter === 'active' && (isSusp || isPend)) return false;
      if (!q) return true;
      return (
        String(m.businessName || '').toLowerCase().includes(q) ||
        String(m.displayName || '').toLowerCase().includes(q) ||
        String(m.phone || '').toLowerCase().includes(q) ||
        String(m.stationId || '').toLowerCase().includes(q) ||
        String(m.email || '').toLowerCase().includes(q) ||
        formatLocationText(m.location).toLowerCase().includes(q)
      );
    });
  }, [data?.merchants, merchantSearch, merchantStatusFilter]);

  const filteredFaces = useMemo(() => {
    const list = data?.faceProfiles || [];
    const q = faceSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (f) =>
        String(f.displayName || '').toLowerCase().includes(q) ||
        String(f.phone || '').toLowerCase().includes(q) ||
        String(f.faceEmbeddingId || '').toLowerCase().includes(q) ||
        String(f.palmEmbeddingId || '').toLowerCase().includes(q) ||
        String(f.enrolledByWakalaName || '').toLowerCase().includes(q) ||
        String(f.walletId || '').toLowerCase().includes(q)
    );
  }, [data?.faceProfiles, faceSearch]);

  const filteredLinks = useMemo(() => {
    const list = data?.paymentLinks || [];
    const q = linkSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (l) =>
        String(l.refCode || l.id || '').toLowerCase().includes(q) ||
        String(l.title || '').toLowerCase().includes(q) ||
        String(l.customerPhone || '').toLowerCase().includes(q) ||
        String(l.customerName || '').toLowerCase().includes(q)
    );
  }, [data?.paymentLinks, linkSearch]);

  const filteredLedgerRows = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    const raw =
      ledgerView === 'transactions'
        ? data?.transactions || []
        : ledgerView === 'payments'
        ? data?.payments || []
        : data?.auditLogs || [];
    if (!q) return raw;
    return raw.filter((row) => JSON.stringify(row).toLowerCase().includes(q));
  }, [data?.transactions, data?.payments, data?.auditLogs, ledgerView, ledgerSearch]);

  const handleExportCsv = () => {
    if (!filteredLedgerRows.length) {
      toast.error('Hakuna rekodi za kuhamisha kwenye CSV.');
      return;
    }
    const keys = Array.from(
      new Set(
        filteredLedgerRows.slice(0, 50).flatMap((r) => Object.keys(r).filter((k) => typeof r[k] !== 'object'))
      )
    );
    const lines = [
      keys.join(','),
      ...filteredLedgerRows.map((r) =>
        keys
          .map((k) => {
            const v = String(r[k] ?? '').replace(/"/g, '""');
            return `"${v}"`;
          })
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `papopay-${ledgerView}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Faili la CSV limepakuliwa.');
  };

  const summary = data?.summary;

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl p-4 sm:p-6">
        <div className="min-w-0">
          <h3 className="text-lg sm:text-2xl font-bold tracking-tight text-neutral-900 dark:text-white text-balance">
            PapoPay Central Command Center
          </h3>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            Usimamizi kamili wa PapoWallets, Escrow, Wakala, FacePay Biometrics, Payment Links na Ada.
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => setIsCreateWalletOpen(true)}
            className="min-h-[40px] h-10 px-3 rounded-xl text-xs font-semibold gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>Fungua Pochi</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setIsCreateLinkOpen(true)}
            className="min-h-[40px] h-10 px-3 rounded-xl text-xs font-semibold gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span>Payment Link</span>
          </Button>
          <Button
            type="button"
            onClick={() => fetchOverview(false)}
            disabled={loading}
            className="col-span-2 sm:col-span-1 min-h-[40px] h-10 px-4 rounded-xl bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 text-white text-xs font-semibold gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
            <span>Onyesha Upya</span>
          </Button>
        </div>
      </div>

      {errorMsg && (
        <div className="border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 rounded-2xl p-4 text-xs font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <Button size="sm" variant="outline" onClick={() => fetchOverview(false)} className="min-h-[38px] h-9 px-3 rounded-xl text-xs whitespace-nowrap shrink-0 cursor-pointer">
            Jaribu Tena
          </Button>
        </div>
      )}

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl p-3.5 sm:p-5">
          <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs text-neutral-500 font-medium">
            <span className="truncate">Salio la PapoWallets</span>
            <Wallet className="w-4 h-4 text-neutral-400 shrink-0" />
          </div>
          <p className="text-base sm:text-2xl font-bold font-mono tabular-nums text-neutral-900 dark:text-white mt-1.5 truncate">
            TZS {Number(summary?.totalAvailableFloat || 0).toLocaleString()}
          </p>
          <p className="text-[11px] text-neutral-500 font-mono tabular-nums mt-1 leading-snug">
            Escrow: {Number(summary?.totalReservedFloat || 0).toLocaleString()} · Pochi {summary?.totalWallets || 0}
          </p>
        </div>

        <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl p-3.5 sm:p-5">
          <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs text-neutral-500 font-medium">
            <span className="truncate">Faida &amp; Foleni</span>
            <ArrowUpRight className="w-4 h-4 text-emerald-500 shrink-0" />
          </div>
          <p className="text-base sm:text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1.5 truncate">
            TZS {Number(summary?.totalPlatformProfit ?? summary?.collectedFees ?? 0).toLocaleString()}
          </p>
          <p className="text-[11px] text-neutral-500 font-mono tabular-nums mt-1 leading-snug">
            Foleni: {summary?.pendingDisbursementsCount || 0} ·{' '}
            {summary?.snippeConfigured
              ? 'Snippe Live'
              : summary?.clickpesaConfigured
              ? 'ClickPesa Active'
              : 'Lipa Namba'}
          </p>
        </div>

        <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl p-3.5 sm:p-5">
          <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs text-neutral-500 font-medium">
            <span className="truncate">Wakala &amp; Float</span>
            <Store className="w-4 h-4 text-neutral-400 shrink-0" />
          </div>
          <p className="text-base sm:text-2xl font-bold font-mono tabular-nums text-neutral-900 dark:text-white mt-1.5 truncate">
            TZS {Number(summary?.totalWakalaFloat || 0).toLocaleString()}
          </p>
          <p className="text-[11px] text-neutral-500 font-mono tabular-nums mt-1 leading-snug">
            Hai {summary?.activeWakalas || 0}/{summary?.totalWakalas || 0} · Lipa Namba: {summary?.pendingLipaNambaOrdersCount || 0}
          </p>
        </div>

        <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl p-3.5 sm:p-5">
          <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs text-neutral-500 font-medium">
            <span className="truncate">FacePay &amp; Links</span>
            <ScanFace className="w-4 h-4 text-neutral-400 shrink-0" />
          </div>
          <p className="text-base sm:text-2xl font-bold font-mono tabular-nums text-neutral-900 dark:text-white mt-1.5 truncate">
            {summary?.faceEnrolledCount || 0} Nyuso
          </p>
          <p className="text-[11px] text-neutral-500 font-mono tabular-nums mt-1 leading-snug">
            128-D: {summary?.faceDescriptorReadyCount || 0} · Links: {summary?.activePaymentLinksCount || 0} hai
          </p>
        </div>
      </div>

      {/* Sub-Navigation Bar */}
      <div className="flex overflow-x-auto sm:flex-wrap gap-1.5 border-b border-neutral-200 dark:border-neutral-800 pb-3">
        {[
          { id: 'wallets' as const, label: 'Pochi & Watumiaji', count: summary?.totalWallets },
          { id: 'withdrawals' as const, label: 'Kutoa Pesa & Lipa Namba', count: (summary?.pendingDisbursementsCount || 0) + (summary?.pendingLipaNambaOrdersCount || 0) },
          { id: 'wakala' as const, label: 'Wakala & Float', count: (summary?.totalWakalas || 0) + (summary?.pendingFloatRequestsCount || 0) },
          { id: 'merchants' as const, label: 'Merchant POS', count: (summary?.totalMerchants || 0) + (summary?.pendingSettlementsCount || 0) },
          { id: 'facepay' as const, label: 'FacePay Biometrics', count: summary?.faceEnrolledCount },
          { id: 'links' as const, label: 'Payment Links', count: data?.paymentLinks?.length },
          { id: 'ledger' as const, label: 'Ledger & Ripoti' },
          { id: 'config' as const, label: 'Ada & Mitandao' },
        ].map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                active
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                  : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span className={`font-mono text-[11px] tabular-nums ${active ? 'opacity-80' : 'text-neutral-400'}`}>
                  ({tab.count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ============================================================ */}
      {/* TAB 1: PAPOWALLETS & USERS MANAGER                           */}
      {/* ============================================================ */}
      {subTab === 'wallets' && (
        <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-neutral-200 dark:border-neutral-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={walletSearch}
                onChange={(e) => setWalletSearch(e.target.value)}
                placeholder="Tafuta jina, simu, PP Wallet ID, au @username..."
                className="pl-9 h-10 rounded-xl text-xs"
              />
            </div>
            <div className="flex overflow-x-auto sm:flex-wrap items-center gap-1.5">
              {[
                { id: 'all' as const, label: 'Zote' },
                { id: 'has_balance' as const, label: 'Zenye Salio' },
                { id: 'has_escrow' as const, label: 'Zenye Escrow' },
                { id: 'frozen' as const, label: 'Zilizofungwa' },
                { id: 'face_enrolled' as const, label: 'Zina FacePay' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setWalletFilter(f.id)}
                  className={`min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                    walletFilter === f.id
                      ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {(() => {
            const visibleWallets = filteredWallets.slice(0, 100);
            const deletableVisible = visibleWallets.filter(
              (w) => String(w.role || '').toLowerCase() !== 'admin'
            );
            const selectedDeletable = filteredWallets.filter(
              (w) =>
                selectedWalletUids.includes(w.uid) &&
                String(w.role || '').toLowerCase() !== 'admin'
            );
            const allVisibleChecked =
              deletableVisible.length > 0 &&
              deletableVisible.every((w) => selectedWalletUids.includes(w.uid));

            return (
              <div className="px-4 py-2.5 bg-neutral-50/80 dark:bg-neutral-800/40 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-neutral-700 dark:text-neutral-200">
                    <input
                      type="checkbox"
                      checked={allVisibleChecked}
                      disabled={deletableVisible.length === 0}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedWalletUids(deletableVisible.map((w) => w.uid));
                        } else {
                          setSelectedWalletUids([]);
                        }
                      }}
                      className="w-4 h-4 rounded border-neutral-300 text-red-600 focus:ring-red-500 cursor-pointer"
                    />
                    <span>Chagua zote ({deletableVisible.length})</span>
                  </label>
                  {selectedDeletable.length > 0 && (
                    <span className="text-red-600 dark:text-red-400 font-semibold">
                      Imechaguliwa: {selectedDeletable.length}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedDeletable.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setSelectedWalletUids([])}
                        className="text-[11px] font-medium text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
                      >
                        Ondoa uchaguzi
                      </button>
                      <Button
                        size="sm"
                        disabled={busyKey === 'delete-wallets'}
                        onClick={() => {
                          setWalletDeleteReason('');
                          setWalletDeleteTarget({
                            mode: 'selected',
                            wallets: selectedDeletable,
                          });
                        }}
                        className="h-8 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Futa Zilizochaguliwa ({selectedDeletable.length})</span>
                      </Button>
                    </>
                  )}
                  {deletableVisible.length > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyKey === 'delete-wallets'}
                      onClick={() => {
                        setWalletDeleteReason('');
                        const allFilteredDeletable = filteredWallets.filter(
                          (w) => String(w.role || '').toLowerCase() !== 'admin'
                        );
                        setWalletDeleteTarget({
                          mode: 'all_visible',
                          wallets: allFilteredDeletable,
                        });
                      }}
                      className="h-8 px-3 rounded-xl text-xs font-semibold text-red-600 border-red-200 hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950/40 gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        Futa Zote (
                        {
                          filteredWallets.filter(
                            (w) => String(w.role || '').toLowerCase() !== 'admin'
                          ).length
                        }
                        )
                      </span>
                    </Button>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Mobile Wallets List */}
          <div className="md:hidden divide-y divide-neutral-100 dark:divide-neutral-800">
            {filteredWallets.slice(0, 100).map((w) => {
              const isAdminRow = String(w.role || '').toLowerCase() === 'admin';
              const isChecked = selectedWalletUids.includes(w.uid);
              return (
              <div
                key={w.uid}
                className={`p-4 space-y-2.5 text-xs ${
                  isChecked ? 'bg-red-50/50 dark:bg-red-950/20' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={isAdminRow}
                      onChange={() => toggleWalletSelection(w.uid)}
                      title={isAdminRow ? 'Akaunti ya Admin imelindwa' : 'Chagua pochi hii'}
                      className="mt-1 w-4 h-4 rounded border-neutral-300 text-red-600 focus:ring-red-500 cursor-pointer disabled:opacity-30 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-neutral-900 dark:text-white truncate">
                        {w.displayName}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-neutral-500 mt-0.5">
                        {w.walletId} {w.username ? `· ${w.username}` : ''} · {w.phone || '-'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono tabular-nums font-bold text-sm text-neutral-900 dark:text-white">
                      TZS {Number(w.walletBalance || 0).toLocaleString()}
                    </div>
                    {Number(w.reservedBalance || 0) > 0 && (
                      <div className="text-[11px] font-mono tabular-nums text-amber-600 font-semibold">
                        Escrow: {Number(w.reservedBalance).toLocaleString()}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500">
                  <span className={w.walletFrozen ? 'text-red-600 font-semibold' : 'text-emerald-600 font-semibold'}>
                    {w.walletFrozen ? 'Imefungwa' : 'Active'}
                  </span>
                  <span>
                    {w.hasPinSet ? 'PIN Ipo' : 'Hana PIN'} · {w.kycVerified ? 'KYC OK' : 'Pending KYC'}
                    {w.hasFaceEnrolled ? ' · FacePay' : ''}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {onOpenDossier && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onOpenDossier({ uid: w.uid, label: w.displayName || w.phone })}
                      className="min-h-[36px] h-9 px-2.5 rounded-xl text-xs font-semibold whitespace-nowrap gap-1 text-orange-600 border-orange-200 hover:bg-orange-50 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Dossier</span>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSelectedWallet(w);
                      setWalletModalAction('credit');
                      setWalletAmountInput('');
                      setWalletReasonInput('');
                    }}
                    className="min-h-[36px] h-9 px-3 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Simamia Salio
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyKey === `freeze-${w.uid}`}
                    onClick={() =>
                      handleWalletAction(
                        {
                          action: w.walletFrozen ? 'unfreeze_wallet' : 'freeze_wallet',
                          uid: w.uid,
                        },
                        `freeze-${w.uid}`
                      )
                    }
                    className={`min-h-[36px] h-9 px-2.5 rounded-xl text-xs whitespace-nowrap cursor-pointer ${
                      w.walletFrozen ? 'text-emerald-600' : 'text-red-600'
                    }`}
                  >
                    {w.walletFrozen ? 'Fungua' : 'Zuia'}
                  </Button>
                  {!isAdminRow && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyKey === 'delete-wallets'}
                      onClick={() => {
                        setWalletDeleteReason('');
                        setWalletDeleteTarget({ mode: 'single', wallets: [w] });
                      }}
                      className="min-h-[36px] h-9 px-2.5 rounded-xl text-xs text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Futa</span>
                    </Button>
                  )}
                </div>
              </div>
              );
            })}
            {!loading && filteredWallets.length === 0 && (
              <p className="py-10 text-center text-xs text-neutral-400">
                Hakuna PapoWallet iliyopatikana kwa kichujio hiki.
              </p>
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 bg-neutral-50/70 dark:bg-neutral-800/40">
                  <th className="py-3 pl-4 pr-2 w-10">
                    <span className="sr-only">Chagua</span>
                  </th>
                  <th className="py-3 px-4 font-semibold">Mteja / Wallet ID</th>
                  <th className="py-3 px-4 font-semibold">Mawasiliano</th>
                  <th className="py-3 px-4 font-semibold text-right">Salio Kuu (TZS)</th>
                  <th className="py-3 px-4 font-semibold text-right">Escrow</th>
                  <th className="py-3 px-4 font-semibold text-right">PapoPoints</th>
                  <th className="py-3 px-4 font-semibold">Usalama &amp; Hali</th>
                  <th className="py-3 px-4 font-semibold text-right">Hatua</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {filteredWallets.slice(0, 100).map((w) => {
                  const isAdminRow = String(w.role || '').toLowerCase() === 'admin';
                  const isChecked = selectedWalletUids.includes(w.uid);
                  return (
                  <tr
                    key={w.uid}
                    className={
                      isChecked
                        ? 'bg-red-50/50 dark:bg-red-950/20'
                        : 'hover:bg-neutral-50/80 dark:hover:bg-neutral-800/30'
                    }
                  >
                    <td className="py-3 pl-4 pr-2">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={isAdminRow}
                        onChange={() => toggleWalletSelection(w.uid)}
                        title={isAdminRow ? 'Akaunti ya Admin imelindwa' : 'Chagua pochi hii'}
                        className="w-4 h-4 rounded border-neutral-300 text-red-600 focus:ring-red-500 cursor-pointer disabled:opacity-30"
                      />
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-neutral-900 dark:text-white">{w.displayName}</div>
                      <div className="text-[11px] font-mono text-neutral-500 mt-0.5">
                        {w.walletId} {w.username ? `· ${w.username}` : ''} · {w.role}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-neutral-600 dark:text-neutral-300">
                      <div>{w.phone || '-'}</div>
                      {w.email && <div className="text-[11px] text-neutral-400 truncate max-w-[170px]">{w.email}</div>}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-neutral-900 dark:text-white">
                      {Number(w.walletBalance || 0).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-600 font-semibold">
                      {Number(w.reservedBalance || 0) > 0 ? Number(w.reservedBalance).toLocaleString() : '-'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
                      {Number(w.points || 0).toLocaleString()}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={`font-semibold ${
                            w.walletFrozen
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {w.walletFrozen ? 'Imefungwa' : 'Active'}
                        </span>
                        <span className="text-neutral-500">
                          · {w.hasPinSet ? 'PIN Ipo' : 'Hana PIN'} · {w.kycVerified ? 'KYC OK' : 'Pending KYC'}
                          {w.hasFaceEnrolled ? ' · FacePay' : ''}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {onOpenDossier && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onOpenDossier({ uid: w.uid, label: w.displayName || w.phone })}
                            className="h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap gap-1 text-orange-600 border-orange-200 hover:bg-orange-50 cursor-pointer"
                            title="Maelezo Yote & Print"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Dossier</span>
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedWallet(w);
                            setWalletModalAction('credit');
                            setWalletAmountInput('');
                            setWalletReasonInput('');
                          }}
                          className="h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
                        >
                          Simamia Salio
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyKey === `freeze-${w.uid}`}
                          onClick={() =>
                            handleWalletAction(
                              {
                                action: w.walletFrozen ? 'unfreeze_wallet' : 'freeze_wallet',
                                uid: w.uid,
                              },
                              `freeze-${w.uid}`
                            )
                          }
                          className={`h-8 px-2 rounded-lg text-xs whitespace-nowrap cursor-pointer ${
                            w.walletFrozen ? 'text-emerald-600' : 'text-red-600'
                          }`}
                          title={w.walletFrozen ? 'Fungua Pochi' : 'Zuia Pochi'}
                        >
                          {w.walletFrozen ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                        </Button>
                        {!isAdminRow && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busyKey === 'delete-wallets'}
                            onClick={() => {
                              setWalletDeleteReason('');
                              setWalletDeleteTarget({ mode: 'single', wallets: [w] });
                            }}
                            className="h-8 px-2 rounded-lg text-xs text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap cursor-pointer"
                            title="Futa Pochi Hii"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {!loading && filteredWallets.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-neutral-400">
                      Hakuna PapoWallet iliyopatikana kwa kichujio hiki.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 2: WITHDRAWALS QUEUE & LIPA NAMBA CONFIRMATIONS          */}
      {/* ============================================================ */}
      {subTab === 'withdrawals' && (
        <div className="space-y-6">
          <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                  Foleni ya Kutoa Pesa Kwenda Mitandao ya Simu
                </h4>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Fedha za maombi yanayosubiri zimehifadhiwa kwenye Escrow. Ukikataa, salio lote litarudishwa kwa mteja papo hapo.
                </p>
              </div>
              <div className="flex overflow-x-auto sm:flex-wrap gap-1.5">
                {([
                  { id: 'pending', label: 'Zinasubiri' },
                  { id: 'stuck', label: `Zilizokwama (${summary?.stuckDisbursementsCount || 0})` },
                  { id: 'processing', label: 'Zinachakatwa' },
                  { id: 'completed', label: 'Zilizokamilika' },
                  { id: 'blocked', label: 'Zilizozuiwa' },
                  { id: 'failed', label: 'Zilizofeli' },
                  { id: 'all', label: 'Zote' },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setWithdrawalFilter(tab.id)}
                    className={`min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      withdrawalFilter === tab.id
                        ? tab.id === 'stuck'
                          ? 'bg-red-600 text-white'
                          : 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                        : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {(summary?.stuckDisbursementsCount || 0) > 0 && withdrawalFilter !== 'stuck' && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Kuna maombi <strong>{summary?.stuckDisbursementsCount}</strong> yaliyokwama mtandaoni au kurudishwa kiotomatiki. Unaweza kuyatuma tena au kuyazuia kabisa yasitoke.
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setWithdrawalFilter('stuck')}
                  className="min-h-[36px] h-9 rounded-xl text-xs font-bold border-amber-400 text-amber-900 dark:text-amber-100 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Ona Zilizokwama
                </Button>
              </div>
            )}

            <div className="space-y-3">
              {filteredDisbursements.map((d) => {
                const refCode = String(d.refCode || d.id);
                const isBlocked = Boolean(d.blockedByAdmin);
                const isCompleted = d.status === 'completed';
                const canAdminAct = !isCompleted && !isBlocked;
                const isStuck =
                  !isBlocked &&
                  !isCompleted &&
                  (d.stuckOnProvider === true ||
                    d.status === 'failed' ||
                    (d.status === 'processing' && Date.now() - Number(d.createdAtMs || 0) > 120_000));
                const isBusy = busyKey === `payout-${refCode}`;
                const statusLabel = isBlocked
                  ? 'Imezuiwa na Admin'
                  : isCompleted
                  ? 'Imekamilika'
                  : d.status === 'failed'
                  ? 'Imeshindikana'
                  : d.status === 'processing'
                  ? 'Inachakatwa'
                  : 'Inasubiri';

                return (
                  <div
                    key={refCode}
                    className={`p-4 rounded-xl border space-y-3 ${
                      isBlocked
                        ? 'border-red-300 dark:border-red-900 bg-red-50/40 dark:bg-red-950/20'
                        : isStuck
                        ? 'border-amber-300 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/20'
                        : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/30'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono tabular-nums font-bold text-sm text-neutral-900 dark:text-white">
                            #{refCode}
                          </span>
                          <span aria-hidden="true" className="text-neutral-400">·</span>
                          <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                            {d.networkLabel || d.network || 'Mobile Money'}
                          </span>
                          <span aria-hidden="true" className="text-neutral-400">·</span>
                          <span className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            isBlocked || d.status === 'failed'
                              ? 'text-red-600 dark:text-red-400'
                              : isCompleted
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}>
                            {isBlocked || d.status === 'failed' ? (
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            ) : isCompleted ? (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{statusLabel}</span>
                          </span>
                        </div>

                        <div className="text-xs text-neutral-600 dark:text-neutral-300 space-y-0.5">
                          <p>
                            Mtumaji: <span className="font-semibold text-neutral-900 dark:text-white">{d.payerName || d.senderName || d.payerPhone || d.payerUid}</span>
                            {' → '}
                            Mpokeaji: <span className="font-mono tabular-nums font-semibold text-neutral-900 dark:text-white">{d.recipientPhone}</span>
                          </p>
                          <p className="text-[11px] font-mono tabular-nums text-neutral-500">
                            {d.createdAt ? new Date(d.createdAt).toLocaleString() : '-'}
                            {d.provider ? ` · ${d.provider}` : ''}
                            {d.gatewayRef ? ` · GW: ${d.gatewayRef}` : ''}
                            {d.externalReference ? ` · ExtRef: ${d.externalReference}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-2 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-neutral-200/70 dark:border-neutral-700/70">
                        <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-neutral-900 dark:text-white">
                          TZS {Number(d.amount || 0).toLocaleString()}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-neutral-500">
                          Ada: {Number(d.fee || 0).toLocaleString()} · Escrow: {Number(d.totalDebit || d.amount || 0).toLocaleString()}
                        </p>
                      </div>
                    </div>

                    {(isStuck || d.failureReason) && (
                      <div className="p-2.5 rounded-xl bg-red-50/80 dark:bg-red-950/30 border border-red-200/80 dark:border-red-800/50 text-xs text-red-800 dark:text-red-200 flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="font-semibold block">
                              {d.refundedOnFailure ? 'Auto-Refund Imefanyika — Tayari Kutuma Tena' : isStuck ? 'Imekwama Mtandaoni' : 'Maelezo ya Hitilafu'}
                            </span>
                            {d.failureReason && (
                              <span className="text-[11px] text-red-700 dark:text-red-300 break-words block">
                                Sababu: {d.failureReason}
                              </span>
                            )}
                          </div>
                        </div>
                        {onOpenDossier && (d.payerUid || d.uid) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onOpenDossier({ uid: d.payerUid || d.uid, label: d.payerName || d.recipientPhone })}
                            className="h-8 px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 gap-1 cursor-pointer"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Dossier</span>
                          </Button>
                        )}
                      </div>
                    )}

                    {!isStuck && !d.failureReason && onOpenDossier && (d.payerUid || d.uid) && (
                      <div className="flex justify-start">
                        <button
                          type="button"
                          onClick={() => onOpenDossier({ uid: d.payerUid || d.uid, label: d.payerName || d.recipientPhone })}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-600 hover:underline cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          <span>Fungua Dossier &amp; Risiti</span>
                        </button>
                      </div>
                    )}

                    {canAdminAct && (
                      <div className="space-y-2.5 pt-3 border-t border-neutral-200/80 dark:border-neutral-700/80">
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2">
                          <div className="lg:col-span-6">
                            <Input
                              placeholder="External Tx Ref (angalau herufi 5 kama umelipa mkononi)"
                              value={payoutRefInputs[refCode] || ''}
                              onChange={(e) => setPayoutRefInputs((prev) => ({ ...prev, [refCode]: e.target.value }))}
                              className="h-10 rounded-xl text-xs font-mono"
                            />
                          </div>
                          <div className="lg:col-span-6">
                            <Input
                              placeholder="Sababu (kama unakataa au kuzuia zisitoke)"
                              value={payoutReasonInputs[refCode] || ''}
                              onChange={(e) => setPayoutReasonInputs((prev) => ({ ...prev, [refCode]: e.target.value }))}
                              className="h-10 rounded-xl text-xs"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 justify-end">
                          <Button
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handlePayoutAction(refCode, 'retry_auto_payout', 'snippe_api')}
                            className="min-h-[40px] h-10 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            Tuma Tena (Auto)
                          </Button>
                          {(d.status === 'processing' || Boolean(d.gatewayRef)) && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => handlePayoutAction(refCode, 'sync_provider_status')}
                              className="min-h-[40px] h-10 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer"
                            >
                              Angalia Hali
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => handlePayoutAction(refCode, 'block_and_refund')}
                            className="min-h-[40px] h-10 text-red-700 border-red-300 hover:bg-red-50 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            Zuia Zisitoke
                          </Button>
                          {d.status === 'pending' && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => handlePayoutAction(refCode, 'mark_processing')}
                              className="min-h-[40px] h-10 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer"
                            >
                              Processing
                            </Button>
                          )}
                          {d.status !== 'failed' && (
                            <>
                              <Button
                                size="sm"
                                disabled={isBusy}
                                onClick={() => handlePayoutAction(refCode, 'approve_complete')}
                                className="min-h-[40px] h-10 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer"
                              >
                                Thibitisha &amp; Kamilisha
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={isBusy}
                                onClick={() => handlePayoutAction(refCode, 'reject_or_fail')}
                                className="min-h-[40px] h-10 text-red-600 border-red-200 hover:bg-red-50 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer"
                              >
                                Kataa &amp; Rudisha
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {filteredDisbursements.length === 0 && (
                <p className="py-8 text-center text-xs text-neutral-400">
                  Hakuna maombi ya kutoa pesa kwa kichujio hiki.
                </p>
              )}
            </div>
          </div>

          {/* Lipa Namba & PapoPay Orders */}
          {(data?.papopayOrders?.length || 0) > 0 && (
            <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl p-4 sm:p-6 space-y-4">
              <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                Oda na Malipo ya Lipa Namba / PapoPay ({data?.papopayOrders.length})
              </h4>
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {data?.papopayOrders.slice(0, 25).map((o) => {
                  const isPending = o.paymentStatus !== 'paid' && o.status !== 'completed';
                  return (
                    <div
                      key={o.id}
                      className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="space-y-0.5 text-xs min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono tabular-nums font-bold text-neutral-900 dark:text-white">
                            #{o.bookingCode || o.id.slice(-8).toUpperCase()}
                          </span>
                          <span aria-hidden="true" className="text-neutral-400">·</span>
                          <span
                            className={`font-semibold ${
                              isPending ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {isPending ? 'Inasubiri Uthibitisho' : 'Imelipwa'}
                          </span>
                          {o.lipaNambaRef && (
                            <>
                              <span aria-hidden="true" className="text-neutral-400">·</span>
                              <span className="font-mono tabular-nums text-neutral-500">SMS Ref: {o.lipaNambaRef}</span>
                            </>
                          )}
                        </div>
                        <p className="text-neutral-600 dark:text-neutral-300 truncate">
                          {o.customerName || 'Mteja'} · <span className="font-mono tabular-nums">{o.customerPhone || '-'}</span> · {o.paymentMethodLabel || o.paymentMethod}
                        </p>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <span className="font-mono tabular-nums font-bold text-sm text-neutral-900 dark:text-white">
                          TZS {Number(o.totalAmount || o.amount || 0).toLocaleString()}
                        </span>
                        {isPending && onConfirmLipaNambaOrder && (
                          <Button
                            size="sm"
                            disabled={confirmingOrderId === o.id}
                            onClick={async () => {
                              await onConfirmLipaNambaOrder(o);
                              await fetchOverview(true);
                            }}
                            className="min-h-[38px] h-9 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Thibitisha Malipo
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 3: WAKALA & KIOSKS NETWORK + FLOAT TOP-UP QUEUE          */}
      {/* ============================================================ */}
      {subTab === 'wakala' && (
        <div className="space-y-4">
          <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-neutral-200 dark:border-neutral-800 flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                    Wakala wa Mtaani, Ripoti ya Siku/Wiki &amp; Float
                  </h4>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Sajili Wakala mpya, idhinisha au simamisha kituo, weka/kata Float, hariri kamisheni au reset PIN.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      value={wakalaSearch}
                      onChange={(e) => setWakalaSearch(e.target.value)}
                      placeholder="Tafuta Wakala, ID, eneo au simu..."
                      className="pl-9 h-9 rounded-xl text-xs"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setIsProvisionWakalaOpen(true)}
                    className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Sajili / Pandisha Wakala</span>
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all' as const, label: 'Wote' },
                  { id: 'pending' as const, label: 'Wanaosubiri Idhini' },
                  { id: 'active' as const, label: 'Active' },
                  { id: 'suspended' as const, label: 'Waliosimamishwa' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setWakalaStatusFilter(f.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      wakalaStatusFilter === f.id
                        ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                        : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 bg-neutral-50/70 dark:bg-neutral-800/40">
                    <th className="py-3 px-4 font-semibold">Biashara / Wakala</th>
                    <th className="py-3 px-4 font-semibold">Eneo &amp; Simu</th>
                    <th className="py-3 px-4 font-semibold text-right">Leo (24h) / Wiki (7d)</th>
                    <th className="py-3 px-4 font-semibold text-right">Wakala Float (TZS)</th>
                    <th className="py-3 px-4 font-semibold text-right">Kamisheni (%)</th>
                    <th className="py-3 px-4 font-semibold">Hali</th>
                    <th className="py-3 px-4 font-semibold text-right">Hatua</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {filteredWakalas.map((wk) => {
                    const isSuspended = wk.status === 'blocked' || wk.approvalStatus === 'suspended';
                    const isPending = !isSuspended && wk.approvalStatus === 'pending';
                    const needsApproval = isSuspended || isPending;
                    return (
                      <tr key={wk.uid} className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/30">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-neutral-900 dark:text-white">{wk.businessName}</div>
                          <div className="text-[11px] font-mono text-neutral-500">
                            {wk.displayName} · {wk.stationId || wk.walletId}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-neutral-600 dark:text-neutral-300">
                          <div>{formatLocationText(wk.location, '-')}</div>
                          <div className="text-[11px] font-mono text-neutral-400">{wk.phone || wk.email || '-'}</div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          <div className="text-neutral-900 dark:text-white font-semibold">
                            Leo: {wk.todayCount || 0} (TZS {Number(wk.todayVolume || 0).toLocaleString()})
                          </div>
                          <div className="text-[11px] text-neutral-500">
                            Wiki: {wk.weekCount || 0} (TZS {Number(wk.weekVolume || 0).toLocaleString()})
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-neutral-900 dark:text-white">
                          {Number(wk.wakalaFloatBalance || 0).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {Number(wk.commissionRate ?? 1.2).toFixed(1)}%
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              isSuspended
                                ? 'bg-red-100 text-red-700'
                                : isPending
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {isSuspended ? 'Imesimamishwa' : isPending ? 'Inasubiri' : 'Active'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                            {onOpenDossier && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => onOpenDossier({ uid: wk.uid, label: wk.businessName || wk.displayName })}
                                className="h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap gap-1 text-orange-600 border-orange-200 hover:bg-orange-50 cursor-pointer"
                                title="Maelezo Yote & Print"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>Dossier</span>
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSelectedWakala(wk);
                                setWakalaModalAction('topup_float');
                                setWakalaFloatInput('');
                                setWakalaBusinessInput(wk.businessName || '');
                                setWakalaLocationInput(formatLocationText(wk.location, ''));
                                setWakalaPhoneInput(wk.phone || '');
                                setWakalaStationIdInput(wk.stationId || '');
                                setWakalaCommissionInput(String(wk.commissionRate ?? 1.2));
                                setWakalaReasonInput('');
                                setConfirmDemoteWakala(false);
                              }}
                              className="h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
                            >
                              Simamia Kituo
                            </Button>
                            {needsApproval && (
                              <Button
                                size="sm"
                                disabled={busyKey === `wk-app-${wk.uid}`}
                                onClick={() =>
                                  handleWakalaAction({ uid: wk.uid, action: 'approve' }, `wk-app-${wk.uid}`)
                                }
                                className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                              >
                                Idhinisha
                              </Button>
                            )}
                            {!isSuspended && (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busyKey === `wk-st-${wk.uid}`}
                                onClick={() =>
                                  handleWakalaAction({ uid: wk.uid, action: 'suspend' }, `wk-st-${wk.uid}`)
                                }
                                className="h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer text-red-600"
                              >
                                Simamisha
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredWakalas.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-neutral-400">
                        Hakuna akaunti ya Wakala iliyopatikana.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* FLOAT TOP-UP REQUESTS QUEUE */}
          <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-neutral-200 dark:border-neutral-800">
              <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                Maombi ya Kuongeza Float ya Mawakala ({(data?.floatRequests || []).filter((f: any) => f.status === 'pending').length} yanasubiri)
              </h4>
              <p className="text-xs text-neutral-500 mt-0.5">
                Thibitisha malipo ya Wakala yaliyotumwa kwa Hazina ili Float iongezeke moja kwa moja kwenye kituo chake.
              </p>
            </div>
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {(data?.floatRequests || []).slice(0, 30).map((fr: any) => (
                <div key={fr.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-neutral-900 dark:text-white">{fr.wakalaName}</span>
                      <span className="font-mono text-neutral-500">#{fr.id}</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        fr.status === 'approved' ? 'bg-emerald-100 text-emerald-700'
                          : fr.status === 'rejected' ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}>
                        {fr.status === 'approved' ? 'Imeidhinishwa' : fr.status === 'rejected' ? 'Imekataliwa' : 'Inasubiri'}
                      </span>
                    </div>
                    <p className="text-neutral-500 font-mono mt-0.5">
                      Kiasi: <strong className="text-neutral-900 dark:text-white">TZS {Number(fr.amount || 0).toLocaleString()}</strong> · <span className="font-sans font-semibold text-neutral-700 dark:text-neutral-200">{fr.methodLabel || fr.method}</span> · Ref: {fr.reference || '-'}
                    </p>
                    {(fr.wakalaPhone || fr.senderPhone || fr.payerName || fr.officeBranch || fr.note) && (
                      <p className="text-[11px] text-neutral-500 mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                        {fr.wakalaPhone && <span>Simu ya Wakala: <strong className="font-mono text-neutral-700 dark:text-neutral-300">{fr.wakalaPhone}</strong></span>}
                        {fr.senderPhone && <span>Kutoka Namba: <strong className="font-mono text-neutral-700 dark:text-neutral-300">{fr.senderPhone}</strong></span>}
                        {fr.payerName && <span>Mlipaji: <strong className="text-neutral-700 dark:text-neutral-300">{fr.payerName}</strong></span>}
                        {fr.officeBranch && <span>Ofisi/Tawi: <strong className="text-neutral-700 dark:text-neutral-300">{fr.officeBranch}</strong></span>}
                        {fr.note && <span>Maelezo: <strong className="text-neutral-700 dark:text-neutral-300">{fr.note}</strong></span>}
                      </p>
                    )}
                  </div>
                  {fr.status === 'pending' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={floatReviewNotes[fr.id] || ''}
                        onChange={(e) => setFloatReviewNotes((p) => ({ ...p, [fr.id]: e.target.value }))}
                        placeholder="Maelezo / Rejea (hiari)..."
                        className="h-8 w-44 rounded-lg text-xs"
                      />
                      <Button
                        size="sm"
                        disabled={busyKey === `fl-app-${fr.id}`}
                        onClick={() =>
                          handleTerminalAction(
                            { action: 'approve_float_request', requestId: fr.id, reason: floatReviewNotes[fr.id] },
                            `fl-app-${fr.id}`
                          )
                        }
                        className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        Idhinisha Float
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyKey === `fl-rej-${fr.id}`}
                        onClick={() =>
                          handleTerminalAction(
                            { action: 'reject_float_request', requestId: fr.id, reason: floatReviewNotes[fr.id] || 'Haikuhakikiwa' },
                            `fl-rej-${fr.id}`
                          )
                        }
                        className="h-8 px-3 rounded-lg text-red-600 text-xs font-semibold cursor-pointer"
                      >
                        Kataa
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {(!data?.floatRequests || data.floatRequests.length === 0) && (
                <p className="py-8 text-center text-xs text-neutral-400">Hakuna maombi ya kuongeza Float bado.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 3B: MERCHANT POS TERMINALS & SETTLEMENT REQUESTS         */}
      {/* ============================================================ */}
      {subTab === 'merchants' && (
        <div className="space-y-4">
          <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-neutral-200 dark:border-neutral-800 flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                    Vituo vya Merchant POS, Ripoti ya Siku/Wiki &amp; Ada
                  </h4>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Sajili Merchant POS mpya, idhinisha au simamisha kituo, hariri ada (%) au rekebisha salio la mauzo.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      value={merchantSearch}
                      onChange={(e) => setMerchantSearch(e.target.value)}
                      placeholder="Tafuta Duka, POS ID au simu..."
                      className="pl-9 h-9 rounded-xl text-xs"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setIsProvisionMerchantOpen(true)}
                    className="h-9 px-3.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Sajili / Pandisha POS</span>
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all' as const, label: 'Zote' },
                  { id: 'pending' as const, label: 'Zinasubiri Idhini' },
                  { id: 'active' as const, label: 'Active' },
                  { id: 'suspended' as const, label: 'Zilizosimamishwa' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setMerchantStatusFilter(f.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      merchantStatusFilter === f.id
                        ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                        : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 bg-neutral-50/70 dark:bg-neutral-800/40">
                    <th className="py-3 px-4 font-semibold">Duka / Merchant POS</th>
                    <th className="py-3 px-4 font-semibold">Eneo &amp; Simu</th>
                    <th className="py-3 px-4 font-semibold text-right">Leo (24h) / Wiki (7d)</th>
                    <th className="py-3 px-4 font-semibold text-right">Salio la Mauzo</th>
                    <th className="py-3 px-4 font-semibold text-right">Ada (%)</th>
                    <th className="py-3 px-4 font-semibold">Hali</th>
                    <th className="py-3 px-4 font-semibold text-right">Hatua</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {filteredMerchants.map((mc) => {
                    const isSuspended = mc.status === 'blocked' || mc.approvalStatus === 'suspended';
                    const isPending = !isSuspended && mc.approvalStatus === 'pending';
                    const needsApproval = isSuspended || isPending;
                    return (
                      <tr key={mc.uid} className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/30">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-neutral-900 dark:text-white">{mc.businessName}</div>
                          <div className="text-[11px] font-mono text-neutral-500">
                            {mc.displayName} · {mc.stationId || mc.walletId}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-neutral-600 dark:text-neutral-300">
                          <div>{formatLocationText(mc.location, '-')}</div>
                          <div className="text-[11px] font-mono text-neutral-400">{mc.phone || mc.email || '-'}</div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          <div className="text-neutral-900 dark:text-white font-semibold">
                            Leo: {mc.todayCount || 0} (TZS {Number(mc.todayVolume || 0).toLocaleString()})
                          </div>
                          <div className="text-[11px] text-neutral-500">
                            Wiki: {mc.weekCount || 0} (TZS {Number(mc.weekVolume || 0).toLocaleString()})
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-neutral-900 dark:text-white">
                          {Number(mc.unsettledSalesBalance || 0).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {Number(mc.feeRate || 0).toFixed(1)}%
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              isSuspended
                                ? 'bg-red-100 text-red-700'
                                : isPending
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {isSuspended ? 'Imesimamishwa' : isPending ? 'Inasubiri' : 'Active'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                            {onOpenDossier && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => onOpenDossier({ uid: mc.uid, label: mc.businessName || mc.displayName })}
                                className="h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap gap-1 text-orange-600 border-orange-200 hover:bg-orange-50 cursor-pointer"
                                title="Maelezo Yote & Print"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>Dossier</span>
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSelectedMerchant(mc);
                                setMerchantModalAction('update_merchant_rates');
                                setMerchantFeeInput(String(mc.feeRate ?? 0));
                                setMerchantBusinessInput(mc.businessName || '');
                                setMerchantLocationInput(formatLocationText(mc.location, ''));
                                setMerchantPhoneInput(mc.phone || '');
                                setMerchantStationIdInput(mc.stationId || '');
                                setMerchantSettlementAccInput(mc.settlementAccount || '');
                                setMerchantCategoryInput(mc.merchantCategory || 'duka');
                                setMerchantAmountInput('');
                                setMerchantReasonInput('');
                                setConfirmDemoteMerchant(false);
                              }}
                              className="h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
                            >
                              Simamia POS
                            </Button>
                            {needsApproval && (
                              <Button
                                size="sm"
                                disabled={busyKey === `mc-app-${mc.uid}`}
                                onClick={() =>
                                  handleTerminalAction(
                                    { uid: mc.uid, action: 'approve_merchant' },
                                    `mc-app-${mc.uid}`
                                  )
                                }
                                className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                              >
                                Idhinisha
                              </Button>
                            )}
                            {!isSuspended && (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busyKey === `mc-st-${mc.uid}`}
                                onClick={() =>
                                  handleTerminalAction(
                                    { uid: mc.uid, action: 'suspend_merchant' },
                                    `mc-st-${mc.uid}`
                                  )
                                }
                                className="h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer text-red-600"
                              >
                                Simamisha
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredMerchants.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-neutral-400">
                        Hakuna akaunti ya Merchant POS iliyopatikana.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* MERCHANT SETTLEMENT REQUESTS QUEUE */}
          <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-neutral-200 dark:border-neutral-800">
              <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                Maombi ya Kuhamisha Mauzo ya Merchant (Settlement Requests · {(data?.settlementRequests || []).filter((s: any) => s.status === 'pending').length} yanasubiri)
              </h4>
              <p className="text-xs text-neutral-500 mt-0.5">
                Kagua maombi ya wafanyabiashara kuhamisha mauzo kwenda Benki au M-Pesa.
              </p>
            </div>
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {(data?.settlementRequests || []).slice(0, 30).map((sr: any) => (
                <div key={sr.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-neutral-900 dark:text-white">{sr.merchantName}</span>
                      <span className="font-mono text-neutral-500">#{sr.id}</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        sr.status === 'completed' ? 'bg-emerald-100 text-emerald-700'
                          : sr.status === 'rejected' ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}>
                        {sr.status === 'completed' ? 'Imelipwa' : sr.status === 'rejected' ? 'Imekataliwa' : 'Inasubiri'}
                      </span>
                    </div>
                    <p className="text-neutral-500 font-mono mt-0.5">
                      Kiasi: <strong className="text-neutral-900 dark:text-white">TZS {Number(sr.amount || 0).toLocaleString()}</strong> · {sr.methodLabel || sr.method} · Akaunti: {sr.accountNumber}
                    </p>
                  </div>
                  {sr.status === 'pending' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={settlementRefInputs[sr.id] || ''}
                        onChange={(e) => setSettlementRefInputs((p) => ({ ...p, [sr.id]: e.target.value }))}
                        placeholder="Rejea ya Benki/M-Pesa..."
                        className="h-8 w-44 rounded-lg text-xs font-mono"
                      />
                      <Button
                        size="sm"
                        disabled={busyKey === `st-app-${sr.id}`}
                        onClick={() =>
                          handleTerminalAction(
                            {
                              action: 'approve_settlement_request',
                              requestId: sr.id,
                              externalReference: settlementRefInputs[sr.id],
                            },
                            `st-app-${sr.id}`
                          )
                        }
                        className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        Idhinisha &amp; Lipa
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyKey === `st-rej-${sr.id}`}
                        onClick={() =>
                          handleTerminalAction(
                            {
                              action: 'reject_settlement_request',
                              requestId: sr.id,
                              reason: settlementRefInputs[sr.id] || 'Imesitishwa kwa uhakiki',
                            },
                            `st-rej-${sr.id}`
                          )
                        }
                        className="h-8 px-3 rounded-lg text-red-600 text-xs font-semibold cursor-pointer"
                      >
                        Kataa &amp; Rudisha
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {(!data?.settlementRequests || data.settlementRequests.length === 0) && (
                <p className="py-8 text-center text-xs text-neutral-400">Hakuna maombi ya Settlement bado.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 4: FACEPAY BIOMETRICS REGISTRY                           */}
      {/* ============================================================ */}
      {subTab === 'facepay' && (
        <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                Usajili wa Nyuso &amp; Viganja (FacePay / PalmPay Biometrics)
              </h4>
              <p className="text-xs text-neutral-500 mt-0.5">
                Simamia ukomo kwa siku, bloku/fungua matumizi ya uso na kiganja, au futa kabisa wasifu wa mteja.
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={faceSearch}
                onChange={(e) => setFaceSearch(e.target.value)}
                placeholder="Tafuta jina, simu, wakala au ID..."
                className="pl-9 h-9 rounded-xl text-xs"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 bg-neutral-50/70 dark:bg-neutral-800/40">
                  <th className="py-3 px-4 font-semibold">Mteja &amp; Aliyemsajili</th>
                  <th className="py-3 px-4 font-semibold">Face / Palm ID</th>
                  <th className="py-3 px-4 font-semibold text-right">Salio (TZS)</th>
                  <th className="py-3 px-4 font-semibold">Kikomo kwa Siku (TZS)</th>
                  <th className="py-3 px-4 font-semibold text-right">Hatua (Bloku / Futa)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {filteredFaces.map((f) => {
                  const draftLim = faceLimitDrafts[f.uid] ?? String(f.dailyLimit || 500000);
                  const isBlocked = Boolean(f.biometricBlocked);
                  return (
                    <tr key={f.uid} className={`hover:bg-neutral-50/80 dark:hover:bg-neutral-800/30 ${isBlocked ? 'bg-red-50/40 dark:bg-red-950/15' : ''}`}>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={f.photoUrl || '/favicon.ico'}
                            alt={f.displayName}
                            className="w-9 h-9 rounded-lg object-cover border border-neutral-200 dark:border-neutral-700 bg-neutral-100"
                          />
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-neutral-900 dark:text-white">{f.displayName}</span>
                              {isBlocked && (
                                <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold uppercase tracking-wide">
                                  IMEBLOKWA
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-neutral-500">
                              {f.phone || '-'} · {f.walletId}
                            </div>
                            {f.enrolledByWakalaName && (
                              <div className="text-[10px] text-neutral-500 mt-0.5">
                                Alisajiliwa na: <span className="font-semibold text-neutral-700 dark:text-neutral-300">{f.enrolledByWakalaName}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono">
                        {f.hasFaceEnrolled && (
                          <div>
                            <div className="text-neutral-800 dark:text-neutral-200">{f.faceEmbeddingId}</div>
                            <div className={`text-[11px] ${f.hasDescriptor ? 'text-emerald-600' : 'text-amber-600'}`}>
                              {f.hasDescriptor ? `Face 128-D OK (${f.templateCount || 1} angles)` : 'Face Pending Re-scan'}
                            </div>
                          </div>
                        )}
                        {f.hasPalmEnrolled && (
                          <div className="mt-1 text-[11px] text-teal-600 dark:text-teal-400">
                            PalmPay: {f.palmEmbeddingId || 'Enrolled'} ({f.palmTemplateCount || 1}x)
                          </div>
                        )}
                        {isBlocked && (
                          <div className="mt-1 text-[10px] text-red-600 dark:text-red-400 font-sans">
                            {f.biometricBlockedReason || 'Matumizi ya uso/kiganja yamezuiwa'}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold">
                        {Number(f.walletBalance || 0).toLocaleString()}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="number"
                            value={draftLim}
                            onChange={(e) => setFaceLimitDrafts((prev) => ({ ...prev, [f.uid]: e.target.value }))}
                            className="h-8 w-28 rounded-lg text-xs font-mono tabular-nums"
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyKey === `face-${f.uid}`}
                            onClick={() =>
                              handleFaceAction(f.uid, 'update_daily_limit', Number(draftLim || 500000))
                            }
                            className="h-8 px-2.5 rounded-lg text-xs whitespace-nowrap cursor-pointer"
                          >
                            Hifadhi
                          </Button>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyKey === `face-${f.uid}`}
                            onClick={() =>
                              handleFaceAction(
                                f.uid,
                                isBlocked ? 'unblock_face' : 'block_face',
                                undefined,
                                isBlocked ? 'Admin amefungua akaunti' : 'Imeblokwa na Admin'
                              )
                            }
                            className={`h-8 px-2.5 rounded-lg text-xs whitespace-nowrap cursor-pointer gap-1 ${
                              isBlocked
                                ? 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                                : 'text-amber-700 border-amber-200 hover:bg-amber-50'
                            }`}
                          >
                            {isBlocked ? <Unlock className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                            <span>{isBlocked ? 'Fungua' : 'Bloku'}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyKey === `face-${f.uid}`}
                            onClick={() => {
                              setFaceModalAction('delete_face');
                              setFaceModalReason('');
                              setFaceToRevoke(f);
                            }}
                            className="h-8 px-2.5 rounded-lg text-xs text-red-600 border-red-200 hover:bg-red-50 whitespace-nowrap cursor-pointer gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Futa</span>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredFaces.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-neutral-400">
                      Hakuna wasifu wa FacePay uliosajiliwa bado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 5: PAYMENT LINKS MANAGER                                 */}
      {/* ============================================================ */}
      {subTab === 'links' && (
        <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={linkSearch}
                onChange={(e) => setLinkSearch(e.target.value)}
                placeholder="Tafuta RefCode, jina la bidhaa au simu ya mteja..."
                className="pl-9 h-9 rounded-xl text-xs"
              />
            </div>
            <Button
              size="sm"
              onClick={() => setIsCreateLinkOpen(true)}
              className="h-9 px-4 rounded-xl bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 text-white text-xs font-semibold gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Unda Link Mpya</span>
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 bg-neutral-50/70 dark:bg-neutral-800/40">
                  <th className="py-3 px-4 font-semibold">RefCode &amp; Bidhaa</th>
                  <th className="py-3 px-4 font-semibold">Mteja</th>
                  <th className="py-3 px-4 font-semibold text-right">Kiasi (TZS)</th>
                  <th className="py-3 px-4 font-semibold">Hali</th>
                  <th className="py-3 px-4 font-semibold text-right">Hatua</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {filteredLinks.map((lnk) => {
                  const ref = String(lnk.refCode || lnk.id);
                  const isPending = lnk.status === 'pending';
                  return (
                    <tr key={ref} className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/30">
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-neutral-900 dark:text-white">#{ref}</div>
                        <div className="text-neutral-600 dark:text-neutral-300 mt-0.5">{lnk.title || 'Malipo ya PapoPay'}</div>
                      </td>
                      <td className="py-3 px-4 text-neutral-600 dark:text-neutral-300">
                        <div>{lnk.customerName || '-'}</div>
                        <div className="text-[11px] font-mono text-neutral-400">{lnk.customerPhone || '-'}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold">
                        {Number(lnk.amount || 0).toLocaleString()}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold uppercase ${
                            lnk.status === 'paid'
                              ? 'bg-emerald-100 text-emerald-700'
                              : lnk.status === 'cancelled' || lnk.status === 'expired'
                              ? 'bg-neutral-200 text-neutral-600'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {lnk.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {lnk.checkoutUrl && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                navigator.clipboard.writeText(lnk.checkoutUrl);
                                toast.success('Link imenakiliwa!');
                              }}
                              className="h-8 px-2 rounded-lg text-xs cursor-pointer"
                              title="Nakili URL"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {isPending && (
                            <>
                              <Input
                                placeholder="TxRef (hiari)"
                                value={linkPaidRefs[ref] || ''}
                                onChange={(e) => setLinkPaidRefs((prev) => ({ ...prev, [ref]: e.target.value }))}
                                className="h-8 w-28 rounded-lg text-xs font-mono"
                              />
                              <Button
                                size="sm"
                                disabled={busyKey === `lnk-${ref}`}
                                onClick={() =>
                                  handlePaymentLinkAction(
                                    {
                                      action: 'mark_paid',
                                      refCode: ref,
                                      transactionRef: linkPaidRefs[ref] || undefined,
                                    },
                                    `lnk-${ref}`
                                  )
                                }
                                className="h-8 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
                              >
                                Thibitisha PAID
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyKey === `lnk-${ref}`}
                                onClick={() =>
                                  handlePaymentLinkAction({ action: 'cancel', refCode: ref }, `lnk-${ref}`)
                                }
                                className="h-8 px-2.5 text-red-600 border-red-200 hover:bg-red-50 rounded-lg text-xs whitespace-nowrap cursor-pointer"
                              >
                                Futa
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredLinks.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-neutral-400">
                      Hakuna Payment Link iliyoundwa bado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 6: IMMUTABLE LEDGER, PAYMENTS & ADMIN AUDIT TRAIL        */}
      {/* ============================================================ */}
      {subTab === 'ledger' && (
        <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-neutral-200 dark:border-neutral-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex overflow-x-auto sm:flex-wrap gap-1.5">
              {[
                { id: 'transactions' as const, label: `Wallet Transactions (${data?.transactions?.length || 0})` },
                { id: 'payments' as const, label: `PapoPay Payments (${data?.payments?.length || 0})` },
                { id: 'audit' as const, label: `Admin Audit Trail (${data?.auditLogs?.length || 0})` },
              ].map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setLedgerView(v.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    ledgerView === v.id
                      ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="Chuja kumbukumbu..."
                  className="pl-9 h-10 rounded-xl text-xs"
                />
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={handleExportCsv}
                className="min-h-[40px] h-10 px-3 rounded-xl text-xs font-semibold gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </Button>
            </div>
          </div>

          {ledgerView !== 'audit' ? (
            <>
              {/* Mobile Ledger Cards */}
              <div className="md:hidden divide-y divide-neutral-100 dark:divide-neutral-800">
                {filteredLedgerRows.slice(0, 120).map((row) => {
                  const statusStr = String(row.status || 'completed').toLowerCase();
                  const isFailed = statusStr === 'failed' || statusStr === 'rejected';
                  const isPending = statusStr === 'pending' || statusStr === 'processing';
                  return (
                    <div key={row.id} className="p-4 space-y-1.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono tabular-nums font-bold text-neutral-900 dark:text-white block truncate">
                            {row.transactionId || row.txId || row.refCode || row.id}
                          </span>
                          <span className="text-[11px] text-neutral-500 block">
                            {row.typeLabel || row.operation || row.type || 'Payment'} · {row.paymentMethod || row.securityMethod || 'PapoWallet'}
                          </span>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono tabular-nums font-bold text-sm text-neutral-900 dark:text-white block">
                            TZS {Number(row.amount || 0).toLocaleString()}
                          </span>
                          {Number(row.fee || 0) > 0 && (
                            <span className="font-mono tabular-nums text-[11px] text-amber-600 block">
                              Ada: {Number(row.fee).toLocaleString()}
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="text-neutral-600 dark:text-neutral-300 truncate">
                        {row.senderName || row.customerName || '-'} → {row.recipientName || row.wakalaName || row.title || '-'}
                      </p>
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className={`font-semibold ${
                          isFailed
                            ? 'text-red-600 dark:text-red-400'
                            : isPending
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}>
                          {statusStr}
                        </span>
                        <span className="font-mono tabular-nums text-neutral-400">
                          {row.createdAtMs ? new Date(row.createdAtMs).toLocaleString() : '-'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Ledger Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 bg-neutral-50/70 dark:bg-neutral-800/40">
                      <th className="py-3 px-4 font-semibold">Ref / Tx ID</th>
                      <th className="py-3 px-4 font-semibold">Aina &amp; Njia</th>
                      <th className="py-3 px-4 font-semibold">Mhusika</th>
                      <th className="py-3 px-4 font-semibold text-right">Kiasi (TZS)</th>
                      <th className="py-3 px-4 font-semibold">Hali</th>
                      <th className="py-3 px-4 font-semibold text-right">Muda</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {filteredLedgerRows.slice(0, 120).map((row) => (
                      <tr key={row.id} className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/30">
                        <td className="py-3 px-4 font-mono tabular-nums font-semibold text-neutral-900 dark:text-white">
                          {row.transactionId || row.txId || row.refCode || row.id}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium">{row.typeLabel || row.operation || row.type || 'Payment'}</div>
                          <div className="text-[11px] text-neutral-400">{row.paymentMethod || row.securityMethod || 'PapoWallet'}</div>
                        </td>
                        <td className="py-3 px-4 text-neutral-600 dark:text-neutral-300">
                          {row.senderName || row.customerName || '-'} → {row.recipientName || row.wakalaName || row.title || '-'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold">
                          {Number(row.amount || 0).toLocaleString()}
                          {Number(row.fee || 0) > 0 && (
                            <span className="text-amber-600 text-[11px] ml-1">(+{Number(row.fee).toLocaleString()})</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-[11px] font-semibold">{row.status || 'completed'}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[11px] text-neutral-400">
                          {row.createdAtMs ? new Date(row.createdAtMs).toLocaleString() : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {filteredLedgerRows.slice(0, 100).map((log) => (
                <div key={log.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-neutral-900 dark:text-white">{log.action}</span>
                    <p className="text-neutral-500 mt-0.5 break-words">
                      Admin: {log.actorEmail || log.actorUid}
                      {log.targetUid ? ` · Target: ${log.targetUid}` : ''}
                      {log.refCode ? ` · Ref: #${log.refCode}` : ''}
                      {typeof log.amount === 'number' ? ` · TZS ${Number(log.amount).toLocaleString()}` : ''}
                    </p>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-neutral-400 shrink-0">
                    {log.createdAtMs ? new Date(log.createdAtMs).toLocaleString() : '-'}
                  </span>
                </div>
              ))}
            </div>
          )}
          {filteredLedgerRows.length === 0 && (
            <p className="py-10 text-center text-xs text-neutral-400">Hakuna rekodi zilizopatikana.</p>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 7: FEES, LIMITS, NETWORKS & PAPOPAY MODULE CONTROLS      */}
      {/* ============================================================ */}
      {subTab === 'config' && configDraft && (
        <div className="space-y-6">
          <div className="border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-2xl p-5 sm:p-6 space-y-6">
            <div>
              <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                Ada za Miamala, Mipaka &amp; Lipa Namba
              </h4>
              <p className="text-xs text-neutral-500 mt-0.5">
                Mabadiliko haya yanaanza kufanya kazi moja kwa moja kwenye PapoPay Web na WhatsApp Flows.
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="space-y-1">
                <div>
                  <span className="font-bold text-neutral-900 dark:text-white">
                    Snippe Instant Gateway:{' '}
                    <span className={summary?.snippeConfigured ? 'text-emerald-600' : 'text-amber-600'}>
                      {summary?.snippeConfigured ? 'IMEUNGANISHWA (Live)' : 'INASUBIRI FUNGUO (SNIPPE_API_KEY & SNIPPE_WEBHOOK_SECRET)'}
                    </span>
                  </span>
                </div>
                <div>
                  <span className="font-bold text-neutral-900 dark:text-white">
                    Hali ya ClickPesa Gateway:{' '}
                    <span className={summary?.clickpesaConfigured ? 'text-emerald-600' : 'text-amber-600'}>
                      {summary?.clickpesaConfigured ? 'IMEUNGANISHWA (Live)' : 'INASUBIRI FUNGUO (CLICKPESA_CLIENT_ID & CLICKPESA_API_KEY)'}
                    </span>
                  </span>
                </div>
                <p className="text-neutral-500">
                  Modi ya Zero-Loss huweka faida ya Papo Hapo juu ya gharama halisi ya mtandao kwa kila kiwango.
                </p>
              </div>
              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                Faida Zilizokusanywa: TZS {Number(summary?.totalPlatformProfit || 0).toLocaleString()}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <Label className="text-xs text-neutral-500">P2P Transfer Fee (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={configDraft.transferFeePercent}
                  onChange={(e) => setConfigDraft({ ...configDraft, transferFeePercent: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">P2P Min Fee (TZS)</Label>
                <Input
                  type="number"
                  value={configDraft.transferFeeMin}
                  onChange={(e) => setConfigDraft({ ...configDraft, transferFeeMin: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Mtindo wa Ada ya Kutoa Simu</Label>
                <select
                  value={configDraft.withdrawalFeeMode || 'clickpesa_markup'}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      withdrawalFeeMode: e.target.value === 'percent' ? 'percent' : 'clickpesa_markup',
                    })
                  }
                  className="mt-1 h-9 w-full rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 text-xs font-medium"
                >
                  <option value="clickpesa_markup">Zero-Loss (Gharama ClickPesa + Faida Yetu)</option>
                  <option value="percent">Asilimia (% + Floor Kinga ya Hasara)</option>
                </select>
              </div>
              <div>
                <Label className="text-xs text-neutral-500">B2C Payout Provider</Label>
                <select
                  value={configDraft.b2cProvider}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      b2cProvider: e.target.value as any,
                    })
                  }
                  className="mt-1 h-9 w-full rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 text-xs font-medium"
                >
                  <option value="snippe_api">Snippe Automated B2C API (M-Pesa, Mixx, Airtel, HaloPesa)</option>
                  <option value="clickpesa_api">ClickPesa Automated B2C API</option>
                  <option value="manual_settlement">Admin Settlement Queue (Manual Escrow)</option>
                  <option value="dalipay_api">DaliPay Automated B2C API</option>
                  <option value="custom_b2c">External B2C Webhook Adapter</option>
                </select>
              </div>

              <div>
                <Label className="text-xs text-neutral-500">Faida Yetu Kutoa Simu (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={configDraft.withdrawalMarkupPercent ?? 0.8}
                  onChange={(e) => setConfigDraft({ ...configDraft, withdrawalMarkupPercent: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Faida ya Chini Kutoa Simu (TZS)</Label>
                <Input
                  type="number"
                  value={configDraft.withdrawalMarkupMin ?? 250}
                  onChange={(e) => setConfigDraft({ ...configDraft, withdrawalMarkupMin: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Fallback Withdrawal Fee (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={configDraft.withdrawalFeePercent}
                  onChange={(e) => setConfigDraft({ ...configDraft, withdrawalFeePercent: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Fallback Withdrawal Min (TZS)</Label>
                <Input
                  type="number"
                  value={configDraft.withdrawalFeeMin}
                  onChange={(e) => setConfigDraft({ ...configDraft, withdrawalFeeMin: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>

              <div>
                <Label className="text-xs text-neutral-500">Wakala Kuweka Pesa Fee (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={configDraft.wakalaDepositFeePercent ?? 0.5}
                  onChange={(e) => setConfigDraft({ ...configDraft, wakalaDepositFeePercent: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Wakala Kuweka Min (TZS)</Label>
                <Input
                  type="number"
                  value={configDraft.wakalaDepositFeeMin ?? 100}
                  onChange={(e) => setConfigDraft({ ...configDraft, wakalaDepositFeeMin: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Kamisheni Wakala Kuweka (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={configDraft.wakalaDepositCommissionPercent ?? 0.3}
                  onChange={(e) => setConfigDraft({ ...configDraft, wakalaDepositCommissionPercent: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Merchant POS Default Fee (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={configDraft.defaultMerchantFeePercent ?? 1.0}
                  onChange={(e) => setConfigDraft({ ...configDraft, defaultMerchantFeePercent: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>

              <div>
                <Label className="text-xs text-neutral-500">Wakala Kutoa Cash Fee (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={configDraft.wakalaWithdrawFeePercent ?? 1.8}
                  onChange={(e) => setConfigDraft({ ...configDraft, wakalaWithdrawFeePercent: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Wakala Kutoa Cash Min (TZS)</Label>
                <Input
                  type="number"
                  value={configDraft.wakalaWithdrawFeeMin ?? 300}
                  onChange={(e) => setConfigDraft({ ...configDraft, wakalaWithdrawFeeMin: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Kamisheni Wakala Kutoa (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={configDraft.wakalaWithdrawCommissionPercent ?? 1.2}
                  onChange={(e) => setConfigDraft({ ...configDraft, wakalaWithdrawCommissionPercent: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Customer Deposit Fee (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={configDraft.depositFeePercent ?? 0}
                  onChange={(e) => setConfigDraft({ ...configDraft, depositFeePercent: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>

              <div>
                <Label className="text-xs text-neutral-500">Kiwango cha Chini Kutoa (TZS)</Label>
                <Input
                  type="number"
                  value={configDraft.withdrawalMinAmount}
                  onChange={(e) => setConfigDraft({ ...configDraft, withdrawalMinAmount: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Kiwango cha Juu Kutoa (TZS)</Label>
                <Input
                  type="number"
                  value={configDraft.withdrawalMaxAmount}
                  onChange={(e) => setConfigDraft({ ...configDraft, withdrawalMaxAmount: Number(e.target.value) })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">FacePay Default Daily Limit (TZS)</Label>
                <Input
                  type="number"
                  value={configDraft.facePayDefaultDailyLimit}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, facePayDefaultDailyLimit: Number(e.target.value) })
                  }
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Lipa Namba Rasmi</Label>
                <Input
                  value={configDraft.lipaNambaNumber}
                  onChange={(e) => setConfigDraft({ ...configDraft, lipaNambaNumber: e.target.value })}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <Label className="text-xs text-neutral-500">Jina la Lipa Namba</Label>
                <Input
                  value={configDraft.lipaNambaName}
                  onChange={(e) => setConfigDraft({ ...configDraft, lipaNambaName: e.target.value })}
                  className="mt-1 h-9 rounded-xl"
                />
              </div>
            </div>

            {/* Live Zero-Loss Profit Simulator */}
            <div className="p-4 rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  Muhtasari wa Faida ya Papo Hapo (Zero-Loss Simulator)
                </p>
                <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  Kila muamala una faida safi bila hasara kwa ClickPesa au Wakala
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {[10000, 50000, 100000].map((sampleAmt) => {
                  const cpCost = computeClickPesaPayoutCost(sampleAmt);
                  const mobBreak = computeMobileWithdrawalBreakdown(sampleAmt, configDraft);
                  const wklIn = computeWakalaCashInBreakdown(sampleAmt, configDraft);
                  const wklOut = computeWakalaCashOutBreakdown(sampleAmt, configDraft);
                  return (
                    <div
                      key={sampleAmt}
                      className="p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-[11px] space-y-1.5 font-mono"
                    >
                      <div className="font-bold text-neutral-900 dark:text-white text-xs">
                        Mfano: TZS {sampleAmt.toLocaleString()}
                      </div>
                      <div className="flex justify-between text-neutral-500">
                        <span>Simu (ClickPesa {cpCost.toLocaleString()}):</span>
                        <span className="text-neutral-800 dark:text-neutral-200">Ada {mobBreak.totalFee.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between text-emerald-600 font-semibold">
                        <span>Faida Simu:</span>
                        <span>+TZS {mobBreak.platformProfit.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between text-neutral-500 pt-1 border-t border-neutral-100 dark:border-neutral-800">
                        <span>Wakala Weka (Ada {wklIn.customerFee.toLocaleString()}):</span>
                        <span className="text-emerald-600">+TZS {wklIn.platformProfit.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between text-neutral-500">
                        <span>Wakala Toa (Ada {wklOut.customerFee.toLocaleString()}):</span>
                        <span className="text-emerald-600">+TZS {wklOut.platformProfit.toLocaleString()}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Mobile Money Network Switches */}
            <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-3">
              <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                Mitandao ya Simu Inayoruhusiwa Kutoa Pesa
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {(['MPESA', 'TIGO', 'AIRTEL', 'HALOPESA'] as const).map((net) => (
                  <div
                    key={net}
                    className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 flex items-center justify-between"
                  >
                    <span className="text-xs font-semibold">{net}</span>
                    <Switch
                      checked={configDraft.enabledNetworks[net]}
                      onCheckedChange={(checked) =>
                        setConfigDraft({
                          ...configDraft,
                          enabledNetworks: { ...configDraft.enabledNetworks, [net]: Boolean(checked) },
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* PapoPay Master Feature Toggles */}
            <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-3">
              <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                Moduli na Huduma za PapoPay (Washa / Zima Mfumo Mzima)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  { key: 'papopayEnabled' as const, label: 'PapoPay Mfumo Mkuu' },
                  { key: 'facePayEnabled' as const, label: 'FacePay Biometrics' },
                  { key: 'p2pEnabled' as const, label: 'Kutuma P2P (@username)' },
                  { key: 'mobileWithdrawalsEnabled' as const, label: 'Kutoa Pesa Kwenda Simu' },
                  { key: 'paymentLinksEnabled' as const, label: 'Payment Links' },
                  { key: 'virtualCardsEnabled' as const, label: 'Kadi za Kidijitali (Virtual Cards)' },
                  { key: 'wakalaKioskEnabled' as const, label: 'Wakala & Kiosk POS' },
                  { key: 'maintenanceMode' as const, label: 'Hali ya Matengenezo (Maintenance)' },
                ].map((item) => (
                  <div
                    key={item.key}
                    className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2"
                  >
                    <span className="text-xs font-medium">{item.label}</span>
                    <Switch
                      checked={Boolean(configDraft.features?.[item.key])}
                      onCheckedChange={(checked) =>
                        setConfigDraft({
                          ...configDraft,
                          features: { ...configDraft.features, [item.key]: Boolean(checked) },
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                disabled={isSavingConfig}
                onClick={handleSaveConfig}
                className="h-10 px-6 rounded-xl bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 text-white text-xs font-semibold cursor-pointer"
              >
                {isSavingConfig ? 'Inahifadhi...' : 'Hifadhi Mipangilio Yote ya PapoPay'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: MANAGE SINGLE WALLET                                  */}
      {/* ============================================================ */}
      {selectedWallet && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-bold text-neutral-900 dark:text-white">
                  Simamia Pochi: {selectedWallet.displayName}
                </h4>
                <p className="text-xs font-mono text-neutral-500 mt-0.5">
                  {selectedWallet.walletId} · {selectedWallet.phone || selectedWallet.uid} · Salio: TZS{' '}
                  {Number(selectedWallet.walletBalance || 0).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedWallet(null)}
                className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Security Actions */}
            <div className="flex flex-wrap gap-2 pb-3 border-b border-neutral-200 dark:border-neutral-800">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  handleWalletAction(
                    {
                      action: selectedWallet.walletFrozen ? 'unfreeze_wallet' : 'freeze_wallet',
                      uid: selectedWallet.uid,
                    },
                    `sec-${selectedWallet.uid}`
                  ).then((ok) => ok && setSelectedWallet(null))
                }
                className="h-8 text-xs rounded-lg gap-1 cursor-pointer"
              >
                {selectedWallet.walletFrozen ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>{selectedWallet.walletFrozen ? 'Fungua Pochi' : 'Zuia Pochi'}</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  handleWalletAction({ action: 'reset_pin', uid: selectedWallet.uid }, `pin-${selectedWallet.uid}`).then(
                    (ok) => ok && setSelectedWallet(null)
                  )
                }
                className="h-8 text-xs rounded-lg gap-1 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Reset PIN</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  handleWalletAction(
                    {
                      action: selectedWallet.kycVerified ? 'revoke_kyc' : 'approve_kyc',
                      uid: selectedWallet.uid,
                    },
                    `kyc-${selectedWallet.uid}`
                  ).then((ok) => ok && setSelectedWallet(null))
                }
                className="h-8 text-xs rounded-lg gap-1 cursor-pointer"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>{selectedWallet.kycVerified ? 'Ondoa KYC' : 'Thibitisha KYC'}</span>
              </Button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {[
                { id: 'credit' as const, label: '+ Ongeza TZS' },
                { id: 'debit' as const, label: '- Kata TZS' },
                { id: 'adjust_points' as const, label: 'PapoPoints' },
                { id: 'release_reserved' as const, label: 'Achilia Escrow' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setWalletModalAction(m.id)}
                  className={`py-2 px-2.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    walletModalAction === m.id
                      ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              <div>
                <Label className="text-xs text-neutral-500">
                  {walletModalAction === 'adjust_points'
                    ? 'Idadi ya Pointi (mfano 500 au -200)'
                    : walletModalAction === 'release_reserved'
                    ? `Kiasi cha Escrow cha Kuachilia (Ana TZS ${Number(selectedWallet.reservedBalance || 0).toLocaleString()} — acha wazi kuachilia yote)`
                    : 'Kiasi (TZS)'}
                </Label>
                <Input
                  type="number"
                  value={walletAmountInput}
                  onChange={(e) => setWalletAmountInput(e.target.value)}
                  placeholder={walletModalAction === 'release_reserved' ? 'Yote' : 'Mfano: 10000'}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Sababu / Maelezo ya Muamala</Label>
                <Input
                  value={walletReasonInput}
                  onChange={(e) => setWalletReasonInput(e.target.value)}
                  placeholder="Mfano: Malipo ya Lipa Namba yamethibitishwa"
                  className="mt-1 h-9 rounded-xl text-xs"
                />
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-neutral-600 dark:text-neutral-300">Tuma ujumbe WhatsApp kwa mteja</span>
                <Switch checked={notifyWhatsApp} onCheckedChange={setNotifyWhatsApp} />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setSelectedWallet(null)} className="h-9 rounded-xl text-xs">
                Ghairi
              </Button>
              <Button
                disabled={busyKey === `wallet-${selectedWallet.uid}`}
                onClick={handleSubmitWalletModal}
                className="h-9 px-5 rounded-xl bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 text-white text-xs font-semibold cursor-pointer"
              >
                Tekeleza Sasa
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: CREATE NEW PAPOWALLET                                 */}
      {/* ============================================================ */}
      {isCreateWalletOpen && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold">Fungua PapoWallet Mpya</h4>
              <button type="button" onClick={() => setIsCreateWalletOpen(false)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <Label className="text-xs text-neutral-500">Namba ya Simu (Tanzania)</Label>
                <Input
                  value={newWalletPhone}
                  onChange={(e) => setNewWalletPhone(e.target.value)}
                  placeholder="0712345678"
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Jina Kamili</Label>
                <Input
                  value={newWalletName}
                  onChange={(e) => setNewWalletName(e.target.value)}
                  placeholder="Juma Hassan"
                  className="mt-1 h-9 rounded-xl"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">@username (Hiari)</Label>
                <Input
                  value={newWalletUsername}
                  onChange={(e) => setNewWalletUsername(e.target.value)}
                  placeholder="@jumahassan"
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Salio la Kuanzia TZS (Hiari)</Label>
                <Input
                  type="number"
                  value={newWalletInitialBal}
                  onChange={(e) => setNewWalletInitialBal(e.target.value)}
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setIsCreateWalletOpen(false)} className="h-9 rounded-xl text-xs">
                Ghairi
              </Button>
              <Button
                disabled={busyKey === 'create-wallet'}
                onClick={handleCreateWallet}
                className="h-9 px-5 rounded-xl bg-neutral-900 dark:bg-white dark:text-neutral-900 text-white text-xs font-semibold cursor-pointer"
              >
                Fungua Pochi
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: MANAGE MERCHANT POS FEE, BALANCE & SECURITY           */}
      {/* ============================================================ */}
      {selectedMerchant && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between">
              <div>
                <h4 className="text-base font-bold">Simamia Merchant POS: {selectedMerchant.businessName}</h4>
                <p className="text-xs font-mono text-neutral-500 mt-0.5">
                  {selectedMerchant.stationId} · Salio la Mauzo: TZS {Number(selectedMerchant.unsettledSalesBalance || 0).toLocaleString()}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedMerchant(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Security Actions */}
            <div className="flex flex-wrap gap-1.5 pb-2 border-b border-neutral-100 dark:border-neutral-800">
              {(selectedMerchant.status === 'blocked' || selectedMerchant.approvalStatus !== 'approved') ? (
                <Button
                  size="sm"
                  onClick={() =>
                    handleTerminalAction(
                      { uid: selectedMerchant.uid, action: 'approve_merchant' },
                      `mc-mod-app-${selectedMerchant.uid}`
                    ).then((ok) => ok && setSelectedMerchant(null))
                  }
                  className="h-8 text-xs rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Idhinisha POS</span>
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    handleTerminalAction(
                      { uid: selectedMerchant.uid, action: 'suspend_merchant' },
                      `mc-mod-susp-${selectedMerchant.uid}`
                    ).then((ok) => ok && setSelectedMerchant(null))
                  }
                  className="h-8 text-xs rounded-lg text-red-600 gap-1 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Simamisha</span>
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  handleTerminalAction(
                    { uid: selectedMerchant.uid, action: 'unblock_merchant_terminal' },
                    `mc-mod-unblk-${selectedMerchant.uid}`
                  ).then((ok) => ok && setSelectedMerchant(null))
                }
                className="h-8 text-xs rounded-lg gap-1 cursor-pointer"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>Fungua Terminal</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  handleTerminalAction(
                    { uid: selectedMerchant.uid, action: 'reset_merchant_pin' },
                    `mc-mod-pin-${selectedMerchant.uid}`
                  ).then((ok) => ok && setSelectedMerchant(null))
                }
                className="h-8 text-xs rounded-lg gap-1 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Reset PIN</span>
              </Button>
              {!confirmDemoteMerchant ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmDemoteMerchant(true)}
                  className="h-8 text-xs rounded-lg text-red-600 gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Ondoa POS</span>
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() =>
                    handleTerminalAction(
                      { uid: selectedMerchant.uid, action: 'demote_merchant' },
                      `mc-mod-dem-${selectedMerchant.uid}`
                    ).then((ok) => ok && setSelectedMerchant(null))
                  }
                  className="h-8 text-xs rounded-lg bg-red-600 hover:bg-red-700 text-white gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Thibitisha Kuondoa</span>
                </Button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'update_merchant_rates' as const, label: 'Hariri POS & Ada' },
                { id: 'credit_merchant' as const, label: '+ Ongeza Salio' },
                { id: 'debit_merchant' as const, label: '- Kata Salio' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMerchantModalAction(m.id)}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold cursor-pointer ${
                    merchantModalAction === m.id
                      ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {merchantModalAction === 'update_merchant_rates' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs text-neutral-500">Jina la Duka / Merchant</Label>
                    <Input
                      value={merchantBusinessInput}
                      onChange={(e) => setMerchantBusinessInput(e.target.value)}
                      className="mt-1 h-9 rounded-xl"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-neutral-500">POS Terminal ID</Label>
                    <Input
                      value={merchantStationIdInput}
                      onChange={(e) => setMerchantStationIdInput(e.target.value)}
                      className="mt-1 h-9 rounded-xl font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs text-neutral-500">Eneo</Label>
                    <Input
                      value={merchantLocationInput}
                      onChange={(e) => setMerchantLocationInput(e.target.value)}
                      className="mt-1 h-9 rounded-xl"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-neutral-500">Namba ya Simu</Label>
                    <Input
                      value={merchantPhoneInput}
                      onChange={(e) => setMerchantPhoneInput(e.target.value)}
                      className="mt-1 h-9 rounded-xl font-mono"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs text-neutral-500">Akaunti ya Settlement</Label>
                    <Input
                      value={merchantSettlementAccInput}
                      onChange={(e) => setMerchantSettlementAccInput(e.target.value)}
                      placeholder="M-Pesa / CRDB"
                      className="mt-1 h-9 rounded-xl text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-neutral-500">Ada ya POS (%) kwa Muamala</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={merchantFeeInput}
                      onChange={(e) => setMerchantFeeInput(e.target.value)}
                      className="mt-1 h-9 rounded-xl font-mono"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <Label className="text-xs text-neutral-500">Kiasi (TZS)</Label>
                  <Input
                    type="number"
                    value={merchantAmountInput}
                    onChange={(e) => setMerchantAmountInput(e.target.value)}
                    placeholder="Mfano: 50000"
                    className="mt-1 h-9 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs text-neutral-500">Sababu / Maelezo</Label>
                  <Input
                    value={merchantReasonInput}
                    onChange={(e) => setMerchantReasonInput(e.target.value)}
                    placeholder="Mfano: Marekebisho ya mauzo ya POS"
                    className="mt-1 h-9 rounded-xl text-xs"
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setSelectedMerchant(null)} className="h-9 rounded-xl text-xs">
                Ghairi
              </Button>
              <Button
                disabled={busyKey === `merchant-${selectedMerchant.uid}`}
                onClick={handleSubmitMerchantModal}
                className="h-9 px-5 rounded-xl bg-neutral-900 dark:bg-white dark:text-neutral-900 text-white text-xs font-semibold cursor-pointer"
              >
                {merchantModalAction === 'update_merchant_rates' ? 'Hifadhi Mipangilio' : 'Tekeleza Sasa'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: MANAGE WAKALA, FLOAT & SECURITY                       */}
      {/* ============================================================ */}
      {selectedWakala && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between">
              <div>
                <h4 className="text-base font-bold">Simamia Wakala: {selectedWakala.businessName}</h4>
                <p className="text-xs font-mono text-neutral-500 mt-0.5">
                  {selectedWakala.stationId} · Float Sasa: TZS {Number(selectedWakala.wakalaFloatBalance || 0).toLocaleString()}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedWakala(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Security Actions */}
            <div className="flex flex-wrap gap-1.5 pb-2 border-b border-neutral-100 dark:border-neutral-800">
              {(selectedWakala.status === 'blocked' || selectedWakala.approvalStatus !== 'approved') ? (
                <Button
                  size="sm"
                  onClick={() =>
                    handleWakalaAction(
                      { uid: selectedWakala.uid, action: 'approve' },
                      `wk-mod-app-${selectedWakala.uid}`
                    ).then((ok) => ok && setSelectedWakala(null))
                  }
                  className="h-8 text-xs rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Idhinisha Wakala</span>
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    handleWakalaAction(
                      { uid: selectedWakala.uid, action: 'suspend' },
                      `wk-mod-susp-${selectedWakala.uid}`
                    ).then((ok) => ok && setSelectedWakala(null))
                  }
                  className="h-8 text-xs rounded-lg text-red-600 gap-1 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Simamisha</span>
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  handleWakalaAction(
                    { uid: selectedWakala.uid, action: 'unblock_terminal' },
                    `wk-mod-unblk-${selectedWakala.uid}`
                  ).then((ok) => ok && setSelectedWakala(null))
                }
                className="h-8 text-xs rounded-lg gap-1 cursor-pointer"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>Fungua Kituo</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  handleWakalaAction(
                    { uid: selectedWakala.uid, action: 'reset_pin' },
                    `wk-mod-pin-${selectedWakala.uid}`
                  ).then((ok) => ok && setSelectedWakala(null))
                }
                className="h-8 text-xs rounded-lg gap-1 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Reset PIN</span>
              </Button>
              {!confirmDemoteWakala ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmDemoteWakala(true)}
                  className="h-8 text-xs rounded-lg text-red-600 gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Ondoa Wakala</span>
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() =>
                    handleWakalaAction(
                      { uid: selectedWakala.uid, action: 'demote' },
                      `wk-mod-dem-${selectedWakala.uid}`
                    ).then((ok) => ok && setSelectedWakala(null))
                  }
                  className="h-8 text-xs rounded-lg bg-red-600 hover:bg-red-700 text-white gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Thibitisha Kuondoa</span>
                </Button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'topup_float' as const, label: '+ Ongeza Float' },
                { id: 'deduct_float' as const, label: '- Kata Float' },
                { id: 'update_details' as const, label: 'Hariri Kituo' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setWakalaModalAction(m.id)}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold cursor-pointer ${
                    wakalaModalAction === m.id
                      ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {wakalaModalAction !== 'update_details' ? (
              <div className="space-y-3">
                <div>
                  <Label className="text-xs text-neutral-500">Kiasi cha Float (TZS)</Label>
                  <Input
                    type="number"
                    value={wakalaFloatInput}
                    onChange={(e) => setWakalaFloatInput(e.target.value)}
                    placeholder="Mfano: 500000"
                    className="mt-1 h-9 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs text-neutral-500">Sababu / Rejea</Label>
                  <Input
                    value={wakalaReasonInput}
                    onChange={(e) => setWakalaReasonInput(e.target.value)}
                    placeholder="Mfano: Wakala Float Top-Up"
                    className="mt-1 h-9 rounded-xl text-xs"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs text-neutral-500">Jina la Kiosk / Biashara</Label>
                    <Input
                      value={wakalaBusinessInput}
                      onChange={(e) => setWakalaBusinessInput(e.target.value)}
                      className="mt-1 h-9 rounded-xl"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-neutral-500">Wakala Station ID</Label>
                    <Input
                      value={wakalaStationIdInput}
                      onChange={(e) => setWakalaStationIdInput(e.target.value)}
                      className="mt-1 h-9 rounded-xl font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs text-neutral-500">Eneo</Label>
                    <Input
                      value={wakalaLocationInput}
                      onChange={(e) => setWakalaLocationInput(e.target.value)}
                      className="mt-1 h-9 rounded-xl"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-neutral-500">Namba ya Simu</Label>
                    <Input
                      value={wakalaPhoneInput}
                      onChange={(e) => setWakalaPhoneInput(e.target.value)}
                      className="mt-1 h-9 rounded-xl font-mono"
                    />
                  </div>
                </div>
                <div>
                  <Label className="text-xs text-neutral-500">Kamisheni (%)</Label>
                  <Input
                    type="number"
                    step="0.1"
                    value={wakalaCommissionInput}
                    onChange={(e) => setWakalaCommissionInput(e.target.value)}
                    className="mt-1 h-9 rounded-xl font-mono"
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setSelectedWakala(null)} className="h-9 rounded-xl text-xs">
                Ghairi
              </Button>
              <Button
                disabled={busyKey === `wakala-${selectedWakala.uid}`}
                onClick={handleSubmitWakalaModal}
                className="h-9 px-5 rounded-xl bg-neutral-900 dark:bg-white dark:text-neutral-900 text-white text-xs font-semibold cursor-pointer"
              >
                Hifadhi
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: PROVISION / PROMOTE WAKALA                            */}
      {/* ============================================================ */}
      {isProvisionWakalaOpen && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold">Sajili / Pandisha Wakala Mpya</h4>
              <button type="button" onClick={() => setIsProvisionWakalaOpen(false)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-neutral-500">
              Weka namba ya simu au barua pepe ya mtumiaji (aliyesajiliwa au mpya) kumpa hadhi ya Wakala wa PapoPay papo hapo.
            </p>
            <div className="space-y-3">
              <div>
                <Label className="text-xs text-neutral-500">Simu au Barua Pepe</Label>
                <Input
                  value={provWakalaIdentifier}
                  onChange={(e) => setProvWakalaIdentifier(e.target.value)}
                  placeholder="0712345678 au wakala@papo.tz"
                  className="mt-1 h-9 rounded-xl font-mono text-xs"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Jina la Kituo / Wakala</Label>
                <Input
                  value={provWakalaName}
                  onChange={(e) => setProvWakalaName(e.target.value)}
                  placeholder="Mf. Kariakoo Express Wakala"
                  className="mt-1 h-9 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs text-neutral-500">Eneo</Label>
                  <Input
                    value={provWakalaLocation}
                    onChange={(e) => setProvWakalaLocation(e.target.value)}
                    placeholder="Dar es Salaam"
                    className="mt-1 h-9 rounded-xl"
                  />
                </div>
                <div>
                  <Label className="text-xs text-neutral-500">Station ID (Hiari)</Label>
                  <Input
                    value={provWakalaStationId}
                    onChange={(e) => setProvWakalaStationId(e.target.value)}
                    placeholder="Otomatiki"
                    className="mt-1 h-9 rounded-xl font-mono text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs text-neutral-500">Kamisheni (%)</Label>
                  <Input
                    type="number"
                    step="0.1"
                    value={provWakalaCommission}
                    onChange={(e) => setProvWakalaCommission(e.target.value)}
                    className="mt-1 h-9 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs text-neutral-500">Float ya Kuanzia (TZS)</Label>
                  <Input
                    type="number"
                    value={provWakalaFloat}
                    onChange={(e) => setProvWakalaFloat(e.target.value)}
                    className="mt-1 h-9 rounded-xl font-mono"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setIsProvisionWakalaOpen(false)} className="h-9 rounded-xl text-xs">
                Ghairi
              </Button>
              <Button
                disabled={busyKey === 'provision-wakala'}
                onClick={handleProvisionWakala}
                className="h-9 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                Sajili &amp; Idhinisha
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: PROVISION / PROMOTE MERCHANT POS                      */}
      {/* ============================================================ */}
      {isProvisionMerchantOpen && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold">Sajili / Pandisha Merchant POS</h4>
              <button type="button" onClick={() => setIsProvisionMerchantOpen(false)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-neutral-500">
              Weka namba ya simu au barua pepe ya mmiliki ili kumfungulia Terminal ya Merchant POS na kumuidhinisha mara moja.
            </p>
            <div className="space-y-3">
              <div>
                <Label className="text-xs text-neutral-500">Simu au Barua Pepe</Label>
                <Input
                  value={provMerchantIdentifier}
                  onChange={(e) => setProvMerchantIdentifier(e.target.value)}
                  placeholder="0713000222 au pos@duka.co.tz"
                  className="mt-1 h-9 rounded-xl font-mono text-xs"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Jina la Duka / Biashara</Label>
                <Input
                  value={provMerchantName}
                  onChange={(e) => setProvMerchantName(e.target.value)}
                  placeholder="Mf. Shoppers Mikocheni"
                  className="mt-1 h-9 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs text-neutral-500">Aina ya Biashara</Label>
                  <select
                    value={provMerchantCategory}
                    onChange={(e) => setProvMerchantCategory(e.target.value)}
                    className="mt-1 w-full h-9 px-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-transparent text-xs"
                  >
                    <option value="duka">Duka &amp; Market</option>
                    <option value="mgahawa">Mgahawa / Bar</option>
                    <option value="hotel">Hotel &amp; Lodging</option>
                  </select>
                </div>
                <div>
                  <Label className="text-xs text-neutral-500">Eneo</Label>
                  <Input
                    value={provMerchantLocation}
                    onChange={(e) => setProvMerchantLocation(e.target.value)}
                    placeholder="Dar es Salaam"
                    className="mt-1 h-9 rounded-xl"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs text-neutral-500">POS Terminal ID (Hiari)</Label>
                  <Input
                    value={provMerchantStationId}
                    onChange={(e) => setProvMerchantStationId(e.target.value)}
                    placeholder="Otomatiki"
                    className="mt-1 h-9 rounded-xl font-mono text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs text-neutral-500">Ada ya POS (%)</Label>
                  <Input
                    type="number"
                    step="0.1"
                    value={provMerchantFeeRate}
                    onChange={(e) => setProvMerchantFeeRate(e.target.value)}
                    className="mt-1 h-9 rounded-xl font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs text-neutral-500">Akaunti ya Settlement (Hiari)</Label>
                  <Input
                    value={provMerchantSettlementAcc}
                    onChange={(e) => setProvMerchantSettlementAcc(e.target.value)}
                    placeholder="M-Pesa / Benki"
                    className="mt-1 h-9 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs text-neutral-500">Salio la Kuanzia (TZS)</Label>
                  <Input
                    type="number"
                    value={provMerchantInitialBal}
                    onChange={(e) => setProvMerchantInitialBal(e.target.value)}
                    className="mt-1 h-9 rounded-xl font-mono"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setIsProvisionMerchantOpen(false)} className="h-9 rounded-xl text-xs">
                Ghairi
              </Button>
              <Button
                disabled={busyKey === 'provision-merchant'}
                onClick={handleProvisionMerchant}
                className="h-9 px-5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold cursor-pointer"
              >
                Sajili &amp; Idhinisha
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: CREATE PAYMENT LINK                                   */}
      {/* ============================================================ */}
      {isCreateLinkOpen && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold">Unda Payment Link ya PapoPay</h4>
              <button type="button" onClick={() => setIsCreateLinkOpen(false)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <Label className="text-xs text-neutral-500">Maelezo / Kichwa cha Malipo</Label>
                <Input
                  value={newLinkTitle}
                  onChange={(e) => setNewLinkTitle(e.target.value)}
                  placeholder="Mfano: Malipo ya Oda #402"
                  className="mt-1 h-9 rounded-xl"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Kiasi (TZS)</Label>
                <Input
                  type="number"
                  value={newLinkAmount}
                  onChange={(e) => setNewLinkAmount(e.target.value)}
                  placeholder="25000"
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Namba ya Mteja (Hiari)</Label>
                <Input
                  value={newLinkPhone}
                  onChange={(e) => setNewLinkPhone(e.target.value)}
                  placeholder="0712345678"
                  className="mt-1 h-9 rounded-xl font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-neutral-500">Jina la Mteja (Hiari)</Label>
                <Input
                  value={newLinkName}
                  onChange={(e) => setNewLinkName(e.target.value)}
                  placeholder="Amina Mohamed"
                  className="mt-1 h-9 rounded-xl"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setIsCreateLinkOpen(false)} className="h-9 rounded-xl text-xs">
                Ghairi
              </Button>
              <Button
                disabled={busyKey === 'create-link'}
                onClick={handleCreatePaymentLink}
                className="h-9 px-5 rounded-xl bg-neutral-900 text-white text-xs font-semibold cursor-pointer"
              >
                Unda Link
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: CONFIRM DELETE / REVOKE FACE & PALM BIOMETRICS        */}
      {/* ============================================================ */}
      {faceToRevoke && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 space-y-4 shadow-2xl">
            <h4 className="text-base font-bold text-red-600">
              {faceModalAction === 'delete_face'
                ? 'Futa Kabisa Usajili wa Mteja?'
                : 'Ondoa Usajili wa Uso & Kiganja Tu?'}
            </h4>
            <p className="text-xs text-neutral-600 dark:text-neutral-300">
              Unachagua hatua kwa <strong>{faceToRevoke.displayName}</strong> ({faceToRevoke.phone || faceToRevoke.faceEmbeddingId}).
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFaceModalAction('delete_face')}
                className={`p-2.5 rounded-xl border text-left text-xs transition-all cursor-pointer ${
                  faceModalAction === 'delete_face'
                    ? 'border-red-500 bg-red-50 text-red-700 font-semibold'
                    : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                }`}
              >
                <div>Futa Kabisa</div>
                <div className="text-[10px] font-normal opacity-80">Ondoa kabisa kwenye orodha ya FacePay/PalmPay</div>
              </button>
              <button
                type="button"
                onClick={() => setFaceModalAction('revoke_face')}
                className={`p-2.5 rounded-xl border text-left text-xs transition-all cursor-pointer ${
                  faceModalAction === 'revoke_face'
                    ? 'border-amber-500 bg-amber-50 text-amber-800 font-semibold'
                    : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                }`}
              >
                <div>Ondoa Uso Tu</div>
                <div className="text-[10px] font-normal opacity-80">Futa bayometriki ili aweze kusajili upya</div>
              </button>
            </div>
            <div>
              <Label className="text-xs text-neutral-500">Sababu (Hiari)</Label>
              <Input
                value={faceModalReason}
                onChange={(e) => setFaceModalReason(e.target.value)}
                placeholder="Mfano: Usajili wa uso ulifanyika kimakosa"
                className="mt-1 h-9 rounded-xl text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setFaceToRevoke(null)} className="h-9 rounded-xl text-xs">
                Ghairi
              </Button>
              <Button
                disabled={busyKey === `face-${faceToRevoke.uid}`}
                onClick={() => handleFaceAction(faceToRevoke.uid, faceModalAction, undefined, faceModalReason.trim() || undefined)}
                className="h-9 px-5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                {faceModalAction === 'delete_face' ? 'Ndio, Futa Kabisa' : 'Ndio, Ondoa Uso'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Single / Bulk Delete Wallets Modal */}
      {walletDeleteTarget && (() => {
        const targetCount = walletDeleteTarget.wallets.length;
        const totalBalance = walletDeleteTarget.wallets.reduce(
          (sum, w) => sum + Number(w.walletBalance || 0),
          0
        );
        const totalEscrow = walletDeleteTarget.wallets.reduce(
          (sum, w) => sum + Number(w.reservedBalance || 0),
          0
        );
        const single = targetCount === 1 ? walletDeleteTarget.wallets[0] : null;
        return (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-red-100 dark:bg-red-950/60 text-red-600 flex items-center justify-center shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                      {single
                        ? `Futa Pochi: ${single.displayName || single.walletId}`
                        : `Futa Pochi ${targetCount} kwa Pamoja`}
                    </h4>
                    <p className="text-[11px] text-neutral-500 mt-0.5">
                      Hatua hii itafuta rekodi za pochi, username, na data za uso za akaunti hizi.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setWalletDeleteTarget(null)}
                  className="text-neutral-400 hover:text-neutral-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {(totalBalance > 0 || totalEscrow > 0) && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                  <div className="font-bold">Tahadhari: Kuna salio kwenye pochi hizi!</div>
                  <div>
                    Salio Kuu: <span className="font-mono font-bold">TZS {totalBalance.toLocaleString()}</span>
                    {totalEscrow > 0 && (
                      <>
                        {' · '}Escrow: <span className="font-mono font-bold">TZS {totalEscrow.toLocaleString()}</span>
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700 p-3 text-[11px] text-neutral-600 dark:text-neutral-300 space-y-1 max-h-36 overflow-y-auto">
                {walletDeleteTarget.wallets.slice(0, 12).map((w) => (
                  <div key={w.uid} className="flex items-center justify-between gap-2">
                    <span className="font-medium truncate">
                      {w.displayName || w.walletId} {w.phone ? `· ${w.phone}` : ''}
                    </span>
                    <span className="font-mono text-neutral-500 shrink-0">
                      TZS {Number(w.walletBalance || 0).toLocaleString()}
                    </span>
                  </div>
                ))}
                {targetCount > 12 && (
                  <div className="text-neutral-400 pt-1">
                    ...na pochi nyingine {targetCount - 12}.
                  </div>
                )}
              </div>

              <div>
                <Label className="text-xs text-neutral-500">Sababu (Hiari)</Label>
                <Input
                  value={walletDeleteReason}
                  onChange={(e) => setWalletDeleteReason(e.target.value)}
                  placeholder="Mfano: Akaunti za majaribio / nakala"
                  className="mt-1 h-9 rounded-xl text-xs"
                />
              </div>

              <p className="text-[11px] text-neutral-500">
                Akaunti za <strong>Admin</strong> zinalindwa na hazitafutwa.
              </p>

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  variant="outline"
                  onClick={() => setWalletDeleteTarget(null)}
                  className="h-9 rounded-xl text-xs cursor-pointer"
                >
                  Ghairi
                </Button>
                <Button
                  disabled={busyKey === 'delete-wallets'}
                  onClick={handleConfirmDeleteWallets}
                  className="h-9 px-5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold gap-1.5 cursor-pointer"
                >
                  {busyKey === 'delete-wallets' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {single ? 'Ndio, Futa Pochi' : `Ndio, Futa Zote (${targetCount})`}
                  </span>
                </Button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

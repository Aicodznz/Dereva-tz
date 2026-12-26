import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BadgeCheck,
  Building2,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Fingerprint,
  Loader2,
  Printer,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import {
  DossierSectionId,
  exportDossierToExcel,
  exportDossierToPdf,
  filterRowsByDateRange,
  fmtDate,
  fmtTzs,
  getAvailableDossierSections,
  getDossierTitleName,
  roleLabelSw,
  safeStr,
  statusLabelSw,
} from '../../lib/adminDossierExport';

export interface DossierTarget {
  uid?: string;
  vendorId?: string;
  orderId?: string;
  phone?: string;
  label?: string;
}

interface AdminParticipantDossierModalProps {
  target: DossierTarget | null;
  onClose: () => void;
  onSelectTarget?: (next: DossierTarget) => void;
  getAuthHeaders: () => Promise<Record<string, string>>;
  adminName?: string;
}

type DossierTab = 'overview' | 'wallet' | 'business' | 'orders_trips' | 'logs';

export function AdminParticipantDossierModal({
  target,
  onClose,
  onSelectTarget,
  getAuthHeaders,
  adminName,
}: AdminParticipantDossierModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dossier, setDossier] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState<DossierTab>('overview');
  const [showExportBuilder, setShowExportBuilder] = useState(false);
  const [selectedSections, setSelectedSections] = useState<Set<DossierSectionId>>(new Set());
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'credit' | 'debit' | 'deposit' | 'withdraw'>('all');
  const [isPrinting, setIsPrinting] = useState(false);
  const [isExporting, setIsExporting] = useState<'pdf' | 'excel' | null>(null);

  const loadDossier = async (t: DossierTarget) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (t.uid) params.set('uid', t.uid);
      if (t.vendorId) params.set('vendorId', t.vendorId);
      if (t.orderId) params.set('orderId', t.orderId);
      if (t.phone) params.set('phone', t.phone);
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/participant-dossier?${params.toString()}`, {
        headers,
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      setDossier(json);
    } catch (err: any) {
      setError(err?.message || 'Imeshindikana kupakia maelezo ya mhusika.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!target) {
      setDossier(null);
      setError(null);
      setShowExportBuilder(false);
      return;
    }
    setActiveTab('overview');
    setLedgerFilter('all');
    setDateFrom('');
    setDateTo('');
    loadDossier(target);
  }, [target?.uid, target?.vendorId, target?.orderId, target?.phone]);

  const availableSections = useMemo(() => getAvailableDossierSections(dossier), [dossier]);

  useEffect(() => {
    if (availableSections.length === 0) return;
    setSelectedSections(
      new Set(availableSections.filter((s) => s.defaultSelected).map((s) => s.id))
    );
  }, [availableSections]);

  useEffect(() => {
    const onAfterPrint = () => {
      document.body.classList.remove('printing-admin-dossier');
      setIsPrinting(false);
    };
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('afterprint', onAfterPrint);
      document.body.classList.remove('printing-admin-dossier');
    };
  }, []);

  if (!target) return null;

  const p = dossier?.participant || null;
  const ws = dossier?.walletSummary || {};
  const caps = dossier?.capabilities || {
    isVendor: false,
    isWakala: false,
    isMerchant: false,
    isDriver: false,
    isCustomerOnly: true,
  };
  const hasBusinessProfile = Boolean(caps.isVendor || caps.isWakala || caps.isMerchant || caps.isDriver);
  const vendors: any[] = dossier?.vendors || [];
  const wakala = dossier?.wakalaProfile || null;
  const face = dossier?.faceProfile || null;
  const order = dossier?.order || null;
  const orderParties = dossier?.orderParties || null;
  const unifiedLedger: any[] = dossier?.unifiedLedger || dossier?.walletTransactions || [];
  const deposits: any[] = dossier?.deposits || [];
  const disbursements: any[] = dossier?.disbursements || [];
  const orders: any[] = dossier?.orders || [];
  const rides: any[] = dossier?.rides || [];
  const parcels: any[] = dossier?.parcels || [];
  const floatRequests: any[] = dossier?.floatRequests || [];
  const settlementRequests: any[] = dossier?.settlementRequests || [];
  const activityLogs: any[] = dossier?.activityLogs || [];
  const linkedUids: string[] = dossier?.linkedUids || [];

  const titleName = getDossierTitleName(dossier, target.label);

  const filteredLedger = unifiedLedger.filter((tx) => {
    if (ledgerFilter === 'credit') return tx.direction === 'credit';
    if (ledgerFilter === 'debit') return tx.direction === 'debit';
    if (ledgerFilter === 'deposit') {
      const t = String(tx.type || '').toUpperCase();
      return t.includes('DEPOSIT') || t.includes('TOPUP') || t.includes('CASH_IN');
    }
    if (ledgerFilter === 'withdraw') {
      const t = String(tx.type || '').toUpperCase();
      return t.includes('WITHDRAW') || t.includes('CASH_OUT');
    }
    return true;
  });

  const exportLedger = filterRowsByDateRange(unifiedLedger, dateFrom, dateTo);
  const exportDeposits = filterRowsByDateRange(deposits, dateFrom, dateTo);
  const exportDisbursements = filterRowsByDateRange(disbursements, dateFrom, dateTo);
  const exportOrders = filterRowsByDateRange(orders, dateFrom, dateTo);
  const exportRides = filterRowsByDateRange(rides, dateFrom, dateTo);
  const exportParcels = filterRowsByDateRange(parcels, dateFrom, dateTo);
  const exportLogs = filterRowsByDateRange(activityLogs, dateFrom, dateTo);

  const docThumbnails: Array<{ label: string; url?: string | null; meta?: string }> = [
    { label: 'Picha ya Akaunti', url: p?.photoURL },
    { label: 'Uso (Face ID)', url: face?.photoUrl || p?.faceImageUrl },
    { label: 'Kiganja (Palm)', url: face?.palmPhotoUrl || p?.palmPhotoUrl },
    { label: 'NIDA', url: p?.nidaUrl, meta: p?.nidaNumber ? `NIDA: ${p.nidaNumber}` : undefined },
    ...(caps.isDriver
      ? [
          { label: 'Leseni (Mbele)', url: p?.licenseFrontUrl, meta: p?.licenseNumber ? `No: ${p.licenseNumber}` : undefined },
          { label: 'Leseni (Nyuma)', url: p?.licenseBackUrl },
          { label: 'LATRA', url: p?.latraUrl, meta: p?.latraNumber ? `LATRA: ${p.latraNumber}` : undefined },
        ]
      : []),
    ...(caps.isVendor
      ? [
          { label: 'Leseni ya Biashara', url: vendors[0]?.businessDocs?.licenseUrl },
          { label: 'Cheti cha TRA / TIN', url: vendors[0]?.businessDocs?.taxCertUrl, meta: vendors[0]?.tin ? `TIN: ${vendors[0].tin}` : undefined },
        ]
      : []),
  ].filter((d) => Boolean(d.url));

  const toggleSection = (id: DossierSectionId) => {
    setSelectedSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const applyPreset = (preset: 'all' | 'essential' | 'finance' | 'none') => {
    if (preset === 'none') {
      setSelectedSections(new Set());
      return;
    }
    if (preset === 'all') {
      setSelectedSections(new Set(availableSections.map((s) => s.id)));
      return;
    }
    if (preset === 'finance') {
      const allowed = new Set<DossierSectionId>(['identity', 'wallet_summary', 'ledger', 'deposits_withdrawals', 'business_wakala', 'business_merchant']);
      setSelectedSections(new Set(availableSections.filter((s) => allowed.has(s.id)).map((s) => s.id)));
      return;
    }
    const essential = new Set<DossierSectionId>(['order_info', 'identity', 'wallet_summary', 'ledger']);
    setSelectedSections(new Set(availableSections.filter((s) => essential.has(s.id)).map((s) => s.id)));
  };

  const handlePrintDossier = () => {
    if (!dossier) {
      toast.error('Subiri maelezo yakamilike kupakia kabla ya kuprint.');
      return;
    }
    if (selectedSections.size === 0) {
      toast.error('Chagua angalau kipengele kimoja kabla ya kuprint.');
      setShowExportBuilder(true);
      return;
    }
    setIsPrinting(true);
    document.body.classList.add('printing-admin-dossier');
    requestAnimationFrame(() => {
      setTimeout(() => {
        try {
          window.print();
        } catch (err: any) {
          document.body.classList.remove('printing-admin-dossier');
          setIsPrinting(false);
          toast.error(err?.message || 'Imeshindikana kufungua dirisha la print.');
        }
      }, 120);
    });
  };

  const handleDownloadPdf = () => {
    if (!dossier) return;
    if (selectedSections.size === 0) {
      toast.error('Chagua angalau kipengele kimoja kabla ya kupakua PDF.');
      setShowExportBuilder(true);
      return;
    }
    setIsExporting('pdf');
    try {
      const filename = exportDossierToPdf(dossier, selectedSections, {
        adminName,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        docThumbnails,
      });
      toast.success(`PDF imepakuliwa: ${filename}`);
    } catch (err: any) {
      toast.error(err?.message || 'Imeshindikana kutengeneza PDF.');
    } finally {
      setIsExporting(null);
    }
  };

  const handleDownloadExcel = () => {
    if (!dossier) return;
    if (selectedSections.size === 0) {
      toast.error('Chagua angalau kipengele kimoja kabla ya kupakua Excel.');
      setShowExportBuilder(true);
      return;
    }
    setIsExporting('excel');
    try {
      const filename = exportDossierToExcel(dossier, selectedSections, {
        adminName,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
      toast.success(`Excel imepakuliwa: ${filename}`);
    } catch (err: any) {
      toast.error(err?.message || 'Imeshindikana kutengeneza Excel.');
    } finally {
      setIsExporting(null);
    }
  };

  const hasSel = (id: DossierSectionId) => selectedSections.has(id);

  // Printable A4 Portal — strictly includes ONLY sections selected by Admin!
  const printablePortal =
    dossier &&
    typeof document !== 'undefined' &&
    createPortal(
      <div id="admin-printable-dossier-portal">
        <div className="p-4 text-neutral-900 bg-white space-y-4 font-sans">
          <div className="border-b-2 border-neutral-900 pb-3 flex items-start justify-between gap-4 print-avoid-break">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-orange-600">
                PAPO HAPO / PAPOPAY • RIPOTI RASMI YA MHUSIKA
              </p>
              <h1 className="text-xl font-black tracking-tight mt-0.5">{titleName}</h1>
              <p className="text-[10px] text-neutral-600">
                {dossier.mode === 'order' ? `Oda #${order?.bookingCode || order?.id}` : roleLabelSw(p?.role)}
                {p?.walletId ? ` • Wallet ID: ${p.walletId}` : ''}
                {p?.phone ? ` • Simu: ${p.phone}` : ''}
              </p>
            </div>
            <div className="text-right text-[10px] text-neutral-600">
              <p className="font-bold text-neutral-900">Tarehe: {fmtDate(dossier.generatedAt)}</p>
              <p>Msimamizi: {adminName || 'System Admin'}</p>
              {(dateFrom || dateTo) && (
                <p>Kipindi: {dateFrom || 'Mwanzo'} — {dateTo || 'Leo'}</p>
              )}
            </div>
          </div>

          {hasSel('order_info') && order && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2 print-avoid-break">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Maelezo ya Oda & Wahusika ({order.bookingCode || order.id})
              </h2>
              <div className="grid grid-cols-3 gap-2 text-[10px]">
                <div><span className="text-neutral-500 block">Kiasi & Malipo:</span><strong>{fmtTzs(order.totalAmount)} ({statusLabelSw(order.paymentStatus)})</strong></div>
                <div><span className="text-neutral-500 block">Hali ya Oda:</span><strong>{statusLabelSw(order.status)}</strong></div>
                <div><span className="text-neutral-500 block">Tarehe:</span><strong>{fmtDate(order.createdAtIso || order.createdAt)}</strong></div>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-[10px]">
                <div className="border border-neutral-200 rounded p-2">
                  <p className="font-bold uppercase text-neutral-500">Mteja</p>
                  <p className="font-bold">{safeStr(orderParties?.customer?.displayName || order.customerName)}</p>
                  <p>{safeStr(orderParties?.customer?.phone || order.customerPhone)}</p>
                </div>
                <div className="border border-neutral-200 rounded p-2">
                  <p className="font-bold uppercase text-neutral-500">Muuzaji / Duka</p>
                  <p className="font-bold">{safeStr(orderParties?.vendor?.businessName || order.vendorName)}</p>
                  <p>{safeStr(orderParties?.vendor?.phoneNumber || orderParties?.vendorOwner?.phone)}</p>
                </div>
                <div className="border border-neutral-200 rounded p-2">
                  <p className="font-bold uppercase text-neutral-500">Dereva</p>
                  <p className="font-bold">{safeStr(orderParties?.driver?.displayName || order.driverName, 'Hajapangiwa')}</p>
                  <p>{safeStr(orderParties?.driver?.phone)}</p>
                </div>
              </div>
            </div>
          )}

          {hasSel('identity') && p && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2 print-avoid-break">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Utambulisho, Mawasiliano & KYC
              </h2>
              <div className="grid grid-cols-3 gap-x-4 gap-y-1.5 text-[10px]">
                <div><span className="text-neutral-500">Jina:</span> <strong>{safeStr(p.displayName || p.fullName || p.name)}</strong></div>
                <div><span className="text-neutral-500">Username:</span> <strong>{p.username ? `@${String(p.username).replace(/^@+/, '')}` : '—'}</strong></div>
                <div><span className="text-neutral-500">Nafasi:</span> <strong>{roleLabelSw(p.role)}</strong></div>
                <div><span className="text-neutral-500">Simu:</span> <strong>{safeStr(p.phone || p.phoneNumber)}</strong></div>
                <div><span className="text-neutral-500">WhatsApp:</span> <strong>{safeStr(p.whatsappPhone || p.phone)}</strong></div>
                <div><span className="text-neutral-500">Email:</span> <strong>{safeStr(p.email)}</strong></div>
                <div><span className="text-neutral-500">NIDA:</span> <strong>{safeStr(p.nidaNumber)}</strong></div>
                <div><span className="text-neutral-500">PIN ya Pochi:</span> <strong>{p.walletPinSet ? 'Imewekwa' : 'Haijawekwa'}</strong></div>
                <div><span className="text-neutral-500">Biometrics:</span> <strong>Uso: {p.hasFaceEnrolled ? 'Ndiyo' : 'Hapana'} | Kiganja: {p.hasPalmEnrolled ? 'Ndiyo' : 'Hapana'}</strong></div>
                <div><span className="text-neutral-500">Hali:</span> <strong>{statusLabelSw(p.status || 'active')}</strong></div>
                <div><span className="text-neutral-500">Eneo:</span> <strong>{safeStr(p.address || [p.ward, p.district, p.region].filter(Boolean).join(', ') || p.locationName)}</strong></div>
                <div><span className="text-neutral-500">Alijiunga:</span> <strong>{fmtDate(p.createdAtIso)}</strong></div>
              </div>
            </div>
          )}

          {hasSel('wallet_summary') && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2 print-avoid-break">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Muhtasari wa Fedha & Salio Halisi (PapoPay)
              </h2>
              <div className="grid grid-cols-4 gap-2 text-[10px]">
                <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                  <span className="text-neutral-500 block">Salio la Sasa</span>
                  <strong className="text-xs">{fmtTzs(ws.walletBalance)}</strong>
                </div>
                <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                  <span className="text-neutral-500 block">Huru / Escrow</span>
                  <strong className="text-xs">{fmtTzs(ws.availableBalance)} / {fmtTzs(ws.reservedBalance)}</strong>
                </div>
                <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                  <span className="text-neutral-500 block">Jumla Kuweka / Kutoa</span>
                  <strong className="text-xs">{fmtTzs(ws.totalDepositsTzs)} / {fmtTzs(ws.totalWithdrawalsTzs)}</strong>
                </div>
                <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                  <span className="text-neutral-500 block">Ada / Pointi</span>
                  <strong className="text-xs">{fmtTzs(ws.totalFeesTzs)} • {Number(ws.papoPoints || 0).toLocaleString()} pts</strong>
                </div>
                {caps.isWakala && (
                  <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                    <span className="text-neutral-500 block">Wakala Float / Kamisheni</span>
                    <strong className="text-xs">{fmtTzs(ws.wakalaFloatBalance)} / {fmtTzs(ws.wakalaCommissionBalance)}</strong>
                  </div>
                )}
                {caps.isMerchant && (
                  <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                    <span className="text-neutral-500 block">Merchant Mauzo / Haijalipwa</span>
                    <strong className="text-xs">{fmtTzs(ws.merchantSalesTotal)} / {fmtTzs(ws.merchantUnsettledBalance)}</strong>
                  </div>
                )}
                {caps.isDriver && (
                  <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                    <span className="text-neutral-500 block">Dereva Salio / Mapato</span>
                    <strong className="text-xs">{fmtTzs(ws.driverBalance)} / {fmtTzs(ws.driverTotalEarnings)}</strong>
                  </div>
                )}
              </div>
            </div>
          )}

          {(hasSel('business_vendor') || hasSel('business_wakala') || hasSel('business_merchant') || hasSel('business_driver')) && hasBusinessProfile && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2 print-avoid-break">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Taarifa za Biashara / Kituo / Chombo
              </h2>
              {hasSel('business_vendor') && vendors.map((v) => (
                <p key={v.id} className="text-[10px]">
                  <strong>Duka: {v.businessName}</strong> ({safeStr(v.category)}) • Hali: {statusLabelSw(v.status)} • TIN: {safeStr(v.tin)} • Simu: {safeStr(v.phoneNumber)}
                </p>
              ))}
              {hasSel('business_wakala') && caps.isWakala && (
                <p className="text-[10px]">
                  <strong>Kituo cha Wakala:</strong> {safeStr(wakala?.businessName)} • ID: <span className="font-mono">{safeStr(wakala?.stationId || p?.wakalaStationId)}</span> • Eneo: {safeStr(wakala?.locationName)}
                </p>
              )}
              {hasSel('business_merchant') && caps.isMerchant && (
                <p className="text-[10px]">
                  <strong>Merchant POS:</strong> {safeStr(p?.merchantStoreName)} • Terminal: <span className="font-mono">{safeStr(p?.posTerminalId || p?.merchantStationId)}</span>
                </p>
              )}
              {hasSel('business_driver') && caps.isDriver && (
                <p className="text-[10px]">
                  <strong>Dereva & Chombo:</strong> {safeStr(p?.vehicleBrand)} {safeStr(p?.vehicleModel)} • Plate: <strong>{safeStr(p?.licensePlate)}</strong> • Leseni: {safeStr(p?.licenseNumber)} • LATRA: {safeStr(p?.latraNumber)}
                </p>
              )}
            </div>
          )}

          {hasSel('ledger') && exportLedger.length > 0 && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Leja ya Miamala Yote ({exportLedger.length})
              </h2>
              <table className="text-[9px]">
                <thead>
                  <tr className="bg-neutral-100 text-left border-b border-neutral-300">
                    <th className="p-1.5">Tarehe</th>
                    <th className="p-1.5">Maelezo</th>
                    <th className="p-1.5">Rejea</th>
                    <th className="p-1.5">Hali</th>
                    <th className="p-1.5 text-right">Ada</th>
                    <th className="p-1.5 text-right">Kiasi</th>
                  </tr>
                </thead>
                <tbody>
                  {exportLedger.slice(0, 100).map((tx) => (
                    <tr key={`${tx.source}-${tx.id}`} className="border-b border-neutral-100">
                      <td className="p-1.5">{fmtDate(tx.createdAtIso || tx.createdAt)}</td>
                      <td className="p-1.5"><strong>{safeStr(tx.title || tx.type)}</strong>{tx.subtitle ? ` • ${tx.subtitle}` : ''}</td>
                      <td className="p-1.5 font-mono">{safeStr(tx.refCode || tx.id)}</td>
                      <td className="p-1.5">{statusLabelSw(tx.status)}</td>
                      <td className="p-1.5 text-right font-mono">{tx.fee > 0 ? fmtTzs(tx.fee) : '—'}</td>
                      <td className="p-1.5 text-right font-mono font-bold">
                        {tx.direction === 'credit' ? '+' : '-'}{fmtTzs(tx.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {hasSel('deposits_withdrawals') && (exportDeposits.length > 0 || exportDisbursements.length > 0) && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Maombi ya Kuweka ({exportDeposits.length}) & Kutoa ({exportDisbursements.length})
              </h2>
              <table className="text-[9px]">
                <thead>
                  <tr className="bg-neutral-100 text-left border-b border-neutral-300">
                    <th className="p-1.5">Aina</th>
                    <th className="p-1.5">Tarehe</th>
                    <th className="p-1.5">Njia / Simu</th>
                    <th className="p-1.5">Hali</th>
                    <th className="p-1.5 text-right">Kiasi</th>
                  </tr>
                </thead>
                <tbody>
                  {exportDeposits.map((d) => (
                    <tr key={`dep-${d.id}`} className="border-b border-neutral-100">
                      <td className="p-1.5">Kuweka</td>
                      <td className="p-1.5">{fmtDate(d.createdAtIso || d.createdAt)}</td>
                      <td className="p-1.5">{safeStr(d.channel || d.method)} • {safeStr(d.phone)}</td>
                      <td className="p-1.5">{statusLabelSw(d.status)}</td>
                      <td className="p-1.5 text-right font-mono font-bold">+{fmtTzs(d.amount)}</td>
                    </tr>
                  ))}
                  {exportDisbursements.map((d) => (
                    <tr key={`dis-${d.id}`} className="border-b border-neutral-100">
                      <td className="p-1.5">Kutoa</td>
                      <td className="p-1.5">{fmtDate(d.createdAtIso || d.createdAt)}</td>
                      <td className="p-1.5">{safeStr(d.network)} • {safeStr(d.phone)}</td>
                      <td className="p-1.5">{statusLabelSw(d.status)}</td>
                      <td className="p-1.5 text-right font-mono font-bold">-{fmtTzs(d.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {hasSel('orders') && exportOrders.length > 0 && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Historia ya Oda ({exportOrders.length})
              </h2>
              <table className="text-[9px]">
                <thead>
                  <tr className="bg-neutral-100 text-left border-b border-neutral-300">
                    <th className="p-1.5">Tarehe</th>
                    <th className="p-1.5">Rejea</th>
                    <th className="p-1.5">Aina / Duka</th>
                    <th className="p-1.5">Hali</th>
                    <th className="p-1.5 text-right">Thamani</th>
                  </tr>
                </thead>
                <tbody>
                  {exportOrders.slice(0, 50).map((o) => (
                    <tr key={o.id} className="border-b border-neutral-100">
                      <td className="p-1.5">{fmtDate(o.createdAtIso || o.createdAt)}</td>
                      <td className="p-1.5 font-mono">#{o.bookingCode || o.id?.slice(-8)}</td>
                      <td className="p-1.5">{safeStr(o.subType || o.type, 'Oda')} • {safeStr(o.vendorName || o.customerName)}</td>
                      <td className="p-1.5">{statusLabelSw(o.status)} / {statusLabelSw(o.paymentStatus)}</td>
                      <td className="p-1.5 text-right font-mono font-bold">{fmtTzs(o.totalAmount || o.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {hasSel('rides_parcels') && (exportRides.length > 0 || exportParcels.length > 0) && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Safari ({exportRides.length}) & Vifurushi ({exportParcels.length})
              </h2>
              <table className="text-[9px]">
                <thead>
                  <tr className="bg-neutral-100 text-left border-b border-neutral-300">
                    <th className="p-1.5">Aina</th>
                    <th className="p-1.5">Tarehe</th>
                    <th className="p-1.5">Njia</th>
                    <th className="p-1.5">Hali</th>
                    <th className="p-1.5 text-right">Thamani</th>
                  </tr>
                </thead>
                <tbody>
                  {exportRides.map((r) => (
                    <tr key={r.id} className="border-b border-neutral-100">
                      <td className="p-1.5">Safari</td>
                      <td className="p-1.5">{fmtDate(r.createdAtIso || r.createdAt)}</td>
                      <td className="p-1.5">{safeStr(r.pickupAddress)} → {safeStr(r.dropoffAddress)}</td>
                      <td className="p-1.5">{statusLabelSw(r.status)}</td>
                      <td className="p-1.5 text-right font-mono font-bold">{fmtTzs(r.price || r.fare)}</td>
                    </tr>
                  ))}
                  {exportParcels.map((pc) => (
                    <tr key={pc.id} className="border-b border-neutral-100">
                      <td className="p-1.5">Kifurushi</td>
                      <td className="p-1.5">{fmtDate(pc.createdAtIso || pc.createdAt)}</td>
                      <td className="p-1.5">{safeStr(pc.pickupAddress)} → {safeStr(pc.dropoffAddress)}</td>
                      <td className="p-1.5">{statusLabelSw(pc.status)}</td>
                      <td className="p-1.5 text-right font-mono font-bold">{fmtTzs(pc.price || pc.fee)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {hasSel('kyc_docs') && docThumbnails.length > 0 && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2 print-avoid-break">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Picha & Nyaraka ({docThumbnails.length})
              </h2>
              <div className="grid grid-cols-4 gap-2">
                {docThumbnails.map((d, i) => (
                  <div key={i} className="border border-neutral-200 rounded p-1.5 text-center">
                    <img src={d.url!} alt={d.label} className="w-full h-24 object-cover rounded mb-1" />
                    <p className="text-[9px] font-bold">{d.label}</p>
                    {d.meta && <p className="text-[8px] font-mono text-neutral-600">{d.meta}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {hasSel('activity_logs') && exportLogs.length > 0 && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Kumbukumbu za Matumizi ({exportLogs.length})
              </h2>
              <table className="text-[9px]">
                <tbody>
                  {exportLogs.slice(0, 40).map((l) => (
                    <tr key={l.id} className="border-b border-neutral-100">
                      <td className="p-1.5 whitespace-nowrap">{fmtDate(l.createdAtIso || l.createdAt || l.timestamp)}</td>
                      <td className="p-1.5 font-bold">{safeStr(l.action || l.event || l.type)}</td>
                      <td className="p-1.5">{safeStr(l.details || l.pageLabel)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {hasSel('account_fields') && p && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Data Zote za Akaunti
              </h2>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[8px]">
                {Object.entries(p)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([k, v]) => (
                    <div key={k} className="border-b border-neutral-100 py-0.5 truncate">
                      <span className="font-mono text-neutral-500">{k}:</span> <strong>{safeStr(v)}</strong>
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-neutral-300 flex justify-between text-[9px] text-neutral-500 print-avoid-break">
            <span>Nyaraka rasmi ya ukaguzi wa ndani • Papo Hapo / PapoPay Tanzania</span>
            <span>Sahihi: _________________________ Tarehe: _____________</span>
          </div>
        </div>
      </div>,
      document.body
    );

  // Build clean, role-aware tabs
  const tabs: Array<{ id: DossierTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Muhtasari & KYC', icon: User },
    { id: 'wallet', label: `Pochi & Miamala (${unifiedLedger.length})`, icon: Wallet },
    ...(hasBusinessProfile ? [{ id: 'business' as const, label: 'Biashara / Kituo', icon: Building2 }] : []),
    ...(orders.length + rides.length + parcels.length > 0 || caps.isVendor || caps.isDriver
      ? [{ id: 'orders_trips' as const, label: `Oda & Safari (${orders.length + rides.length + parcels.length})`, icon: ShoppingBag }]
      : []),
    { id: 'logs', label: 'Kumbukumbu', icon: FileText },
  ];

  return (
    <>
      <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5">
        <div className="w-full max-w-5xl max-h-[94vh] rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-4 sm:px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {p?.photoURL ? (
                <img src={p.photoURL} alt={titleName} className="w-11 h-11 rounded-2xl object-cover border border-neutral-200 shrink-0" />
              ) : (
                <div className="w-11 h-11 rounded-2xl bg-orange-600 text-white flex items-center justify-center font-black text-lg shrink-0">
                  {String(titleName).charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base sm:text-lg font-black text-neutral-900 dark:text-white truncate">{titleName}</h3>
                  {p?.role && (
                    <Badge className="bg-orange-100 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300 border-none text-[10px] font-bold">
                      {roleLabelSw(p.role)}
                    </Badge>
                  )}
                  {p?.status && (
                    <Badge className={`${p.status === 'blocked' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'} border-none text-[10px] font-bold`}>
                      {statusLabelSw(p.status)}
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-neutral-500 font-mono truncate">
                  {p?.phone || order?.customerPhone || '—'} • {p?.email || 'Hakuna email'}
                  {p?.walletId ? ` • ${p.walletId}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => loadDossier(target)}
                disabled={loading}
                className="h-9 rounded-xl text-xs gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden md:inline">Onyesha Upya</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={showExportBuilder ? 'default' : 'outline'}
                onClick={() => setShowExportBuilder((v) => !v)}
                disabled={loading || !dossier}
                className={`h-9 rounded-xl text-xs font-bold gap-1.5 cursor-pointer ${
                  showExportBuilder ? 'bg-orange-600 hover:bg-orange-700 text-white border-none' : ''
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Chagua Ripoti ({selectedSections.size})</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleDownloadPdf}
                disabled={loading || !dossier || Boolean(isExporting)}
                className="h-9 rounded-xl text-xs font-bold gap-1.5 cursor-pointer border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300"
              >
                {isExporting === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                <span>PDF</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleDownloadExcel}
                disabled={loading || !dossier || Boolean(isExporting)}
                className="h-9 rounded-xl text-xs font-bold gap-1.5 cursor-pointer border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900/60 dark:text-emerald-300"
              >
                {isExporting === 'excel' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
                <span>Excel</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handlePrintDossier}
                disabled={loading || !dossier || isPrinting}
                className="h-9 rounded-xl bg-neutral-900 hover:bg-neutral-800 dark:bg-orange-600 dark:hover:bg-orange-700 text-white text-xs font-bold gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Print</span>
              </Button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-500 cursor-pointer"
                aria-label="Funga"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Selectable Export & Print Builder Panel */}
          {dossier && showExportBuilder && (
            <div className="px-4 sm:px-6 py-4 border-b border-orange-200 dark:border-orange-900/40 bg-orange-50/70 dark:bg-orange-950/20 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-black text-neutral-900 dark:text-white">
                    Chagua Vipengele vya Kuprint au Kupakua (PDF / Excel)
                  </p>
                  <p className="text-[11px] text-neutral-500">
                    Ripoti itakuwa na vipengele ulivyochagua pekee — hakuna taarifa zisizomhusu mhusika.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button type="button" onClick={() => applyPreset('all')} className="px-2.5 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-[11px] font-bold hover:border-orange-500 cursor-pointer">Chagua Zote</button>
                  <button type="button" onClick={() => applyPreset('essential')} className="px-2.5 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-[11px] font-bold hover:border-orange-500 cursor-pointer">Muhimu Tu</button>
                  <button type="button" onClick={() => applyPreset('finance')} className="px-2.5 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-[11px] font-bold hover:border-orange-500 cursor-pointer">Fedha Pekee</button>
                  <button type="button" onClick={() => applyPreset('none')} className="px-2.5 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-[11px] font-bold text-neutral-500 hover:border-red-400 cursor-pointer">Futa Zote</button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-1">
                {availableSections.map((sec) => {
                  const checked = selectedSections.has(sec.id);
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => toggleSection(sec.id)}
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        checked
                          ? 'border-orange-500 bg-white dark:bg-neutral-900 shadow-xs'
                          : 'border-neutral-200 dark:border-neutral-800 bg-white/60 dark:bg-neutral-900/40 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                          checked ? 'bg-orange-600 border-orange-600 text-white' : 'border-neutral-300 dark:border-neutral-600'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </span>
                      <span className="min-w-0">
                        <span className="text-xs font-bold block leading-tight">
                          {sec.label}
                          {typeof sec.count === 'number' && <span className="text-neutral-400 font-normal"> ({sec.count})</span>}
                        </span>
                        <span className="text-[10px] text-neutral-500 block leading-snug mt-0.5">{sec.description}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2 text-[11px] flex-wrap">
                  <Calendar className="w-3.5 h-3.5 text-neutral-500" />
                  <span className="font-semibold text-neutral-600 dark:text-neutral-300">Kipindi:</span>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="h-8 px-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-[11px]"
                    aria-label="Kuanzia tarehe"
                  />
                  <span className="text-neutral-400">—</span>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="h-8 px-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-[11px]"
                    aria-label="Hadi tarehe"
                  />
                  {(dateFrom || dateTo) && (
                    <button
                      type="button"
                      onClick={() => { setDateFrom(''); setDateTo(''); }}
                      className="text-[10px] text-orange-600 font-bold underline cursor-pointer"
                    >
                      Ondoa
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={handleDownloadExcel} disabled={selectedSections.size === 0 || Boolean(isExporting)} className="h-8 rounded-xl text-xs font-bold gap-1.5 cursor-pointer border-emerald-300 text-emerald-700">
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Pakua Excel
                  </Button>
                  <Button size="sm" variant="outline" onClick={handleDownloadPdf} disabled={selectedSections.size === 0 || Boolean(isExporting)} className="h-8 rounded-xl text-xs font-bold gap-1.5 cursor-pointer border-rose-300 text-rose-700">
                    <Download className="w-3.5 h-3.5" /> Pakua PDF
                  </Button>
                  <Button size="sm" onClick={handlePrintDossier} disabled={selectedSections.size === 0 || isPrinting} className="h-8 rounded-xl text-xs font-bold gap-1.5 bg-neutral-900 text-white cursor-pointer">
                    <Printer className="w-3.5 h-3.5" /> Print (A4)
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Clean Role-Aware Navigation Tabs */}
          {dossier && (
            <div className="px-4 sm:px-6 py-2.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-2 overflow-x-auto bg-white dark:bg-neutral-950">
              {tabs.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                      active
                        ? 'bg-orange-600 text-white'
                        : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
            {loading && (
              <div className="py-20 flex flex-col items-center justify-center gap-3 text-neutral-500">
                <Loader2 className="w-8 h-8 animate-spin text-orange-600" />
                <p className="text-xs font-semibold">Inakusanya salio halisi na maelezo yote ya mhusika...</p>
              </div>
            )}

            {!loading && error && (
              <div className="p-6 rounded-2xl border border-red-200 bg-red-50 text-red-700 text-center space-y-3">
                <p className="text-sm font-bold">{error}</p>
                <Button size="sm" variant="outline" onClick={() => loadDossier(target)} className="rounded-xl">
                  Jaribu Tena
                </Button>
              </div>
            )}

            {!loading && !error && dossier && activeTab === 'overview' && (
              <div className="space-y-5">
                {order && (
                  <div className="rounded-2xl border border-orange-200 dark:border-orange-900/40 bg-orange-50/50 dark:bg-orange-950/20 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-orange-600">Oda & Wahusika</p>
                        <h4 className="text-base font-black">
                          #{order.bookingCode || order.id} • {fmtTzs(order.totalAmount)} ({statusLabelSw(order.paymentStatus)})
                        </h4>
                      </div>
                      <Badge className="bg-neutral-900 text-white border-none text-[10px]">{statusLabelSw(order.status)}</Badge>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {[
                        { roleLabel: 'Mteja', rec: orderParties?.customer, fallbackName: order.customerName, fallbackPhone: order.customerPhone },
                        { roleLabel: 'Duka / Muuzaji', rec: orderParties?.vendorOwner, fallbackName: orderParties?.vendor?.businessName || order.vendorName, fallbackPhone: orderParties?.vendor?.phoneNumber },
                        { roleLabel: 'Dereva', rec: orderParties?.driver, fallbackName: order.driverName || 'Hajapangiwa', fallbackPhone: orderParties?.driver?.phone },
                      ].map((party, i) => (
                        <div key={i} className="p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-1">
                          <p className="text-[10px] font-black uppercase text-neutral-400">{party.roleLabel}</p>
                          <p className="text-sm font-bold">{safeStr(party.rec?.displayName || party.fallbackName)}</p>
                          <p className="text-xs text-neutral-500">{safeStr(party.rec?.phone || party.fallbackPhone)}</p>
                          {party.rec?.uid && onSelectTarget && (
                            <Button size="sm" variant="outline" onClick={() => onSelectTarget({ uid: party.rec.uid, label: party.rec.displayName })} className="h-7 text-[10px] rounded-lg mt-1 cursor-pointer">
                              Fungua Dossier
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Prominent Real Wallet Balance Hero */}
                <div className="rounded-2xl bg-neutral-900 dark:bg-neutral-900 border border-neutral-800 text-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
                        Salio Halisi la PapoPay (Sasa)
                      </p>
                      <p className="text-3xl font-black font-mono tracking-tight mt-1">
                        {fmtTzs(ws.walletBalance)}
                      </p>
                      <p className="text-xs text-neutral-400 mt-1">
                        Huru: <strong className="text-emerald-400 font-mono">{fmtTzs(ws.availableBalance)}</strong>
                        {ws.reservedBalance > 0 && (
                          <> · Escrow: <strong className="text-amber-400 font-mono">{fmtTzs(ws.reservedBalance)}</strong></>
                        )}
                        {' · '}Pointi: <strong className="text-orange-400 font-mono">{Number(ws.papoPoints || 0).toLocaleString()} pts</strong>
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <Badge className={`${ws.walletActivated ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'} border-none text-[11px] font-bold`}>
                        {ws.walletActivated ? 'Pochi Imewashwa' : 'Haijawashwa'}
                      </Badge>
                      {linkedUids.length > 1 && (
                        <span className="text-[10px] text-neutral-400">
                          Akaunti {linkedUids.length} zilizounganishwa
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-white/10">
                    <div>
                      <p className="text-[10px] text-neutral-400 uppercase">Jumla Kuweka</p>
                      <p className="text-sm font-black font-mono text-emerald-400 mt-0.5">+{fmtTzs(ws.totalDepositsTzs)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-neutral-400 uppercase">Jumla Kutoa</p>
                      <p className="text-sm font-black font-mono text-orange-400 mt-0.5">-{fmtTzs(ws.totalWithdrawalsTzs)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-neutral-400 uppercase">Jumla Ada</p>
                      <p className="text-sm font-black font-mono text-neutral-200 mt-0.5">{fmtTzs(ws.totalFeesTzs)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-neutral-400 uppercase">Jumla Miamala</p>
                      <p className="text-sm font-black font-mono text-white mt-0.5">{unifiedLedger.length}</p>
                    </div>
                  </div>
                </div>

                {/* Security & Verification Status Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { label: 'PIN ya Pochi', ok: Boolean(p?.walletPinSet), okText: 'Imewekwa', noText: 'Haijawekwa' },
                    { label: 'Uso (Face ID)', ok: Boolean(p?.hasFaceEnrolled), okText: 'Imesajiliwa', noText: 'Bado' },
                    { label: 'Kiganja (Palm)', ok: Boolean(p?.hasPalmEnrolled), okText: 'Imesajiliwa', noText: 'Bado' },
                    { label: 'NIDA', ok: Boolean(p?.nidaNumber), okText: 'Imesajiliwa', noText: 'Bado' },
                  ].map((item) => (
                    <div key={item.label} className="p-3.5 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900">
                      <p className="text-[10px] uppercase font-bold text-neutral-400 flex items-center gap-1">
                        {item.ok ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <Fingerprint className="w-3.5 h-3.5 text-neutral-400" />}
                        {item.label}
                      </p>
                      <p className={`text-xs font-black mt-1 ${item.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-neutral-500'}`}>
                        {item.ok ? item.okText : item.noText}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Clean Identity & Contact Details */}
                {p && (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-4">
                    <h4 className="text-xs font-black uppercase tracking-wider text-neutral-500 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-orange-600" />
                      <span>Utambulisho & Mawasiliano</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Jina Kamili</span><span className="font-bold">{safeStr(p.displayName || p.fullName || p.name)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Username</span><span className="font-mono font-bold">{p.username ? `@${String(p.username).replace(/^@+/, '')}` : '—'}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Wallet ID</span><span className="font-mono font-bold">{safeStr(p.walletId)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Simu</span><span className="font-mono font-bold">{safeStr(p.phone || p.phoneNumber)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">WhatsApp</span><span className="font-mono font-bold">{safeStr(p.whatsappPhone || p.phone)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Email</span><span className="font-bold break-all">{safeStr(p.email)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Namba ya NIDA</span><span className="font-mono font-bold">{safeStr(p.nidaNumber)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Anwani / Eneo</span><span className="font-bold">{safeStr(p.address || [p.ward, p.district, p.region].filter(Boolean).join(', ') || p.locationName)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Alijiunga</span><span className="font-bold">{fmtDate(p.createdAtIso)}</span></div>
                    </div>
                  </div>
                )}

                {/* Document & Photo Gallery */}
                {docThumbnails.length > 0 && (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-3">
                    <h4 className="text-xs font-black uppercase tracking-wider text-neutral-500">
                      Picha & Nyaraka ({docThumbnails.length})
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {docThumbnails.map((d, i) => (
                        <a
                          key={i}
                          href={d.url!}
                          target="_blank"
                          rel="noreferrer"
                          className="group rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-hidden bg-neutral-50 dark:bg-neutral-900 hover:border-orange-500 transition-colors"
                        >
                          <img src={d.url!} alt={d.label} className="w-full h-28 object-cover" />
                          <div className="p-2 flex items-center justify-between gap-1">
                            <div className="min-w-0">
                              <p className="text-[11px] font-bold truncate">{d.label}</p>
                              {d.meta && <p className="text-[10px] font-mono text-neutral-500 truncate">{d.meta}</p>}
                            </div>
                            <ExternalLink className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                          </div>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {!loading && !error && dossier && activeTab === 'wallet' && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    <p className="text-[10px] uppercase text-neutral-400 font-bold">Salio la Sasa</p>
                    <p className="text-base font-black font-mono mt-1">{fmtTzs(ws.walletBalance)}</p>
                  </div>
                  <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    <p className="text-[10px] uppercase text-neutral-400 font-bold">Huru / Escrow</p>
                    <p className="text-sm font-black font-mono mt-1">{fmtTzs(ws.availableBalance)}</p>
                    {ws.reservedBalance > 0 && <p className="text-[10px] text-amber-600 font-mono">Escrow: {fmtTzs(ws.reservedBalance)}</p>}
                  </div>
                  <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    <p className="text-[10px] uppercase text-neutral-400 font-bold">P2P Kutuma / Kupokea</p>
                    <p className="text-xs font-black font-mono mt-1 text-orange-600">-{fmtTzs(ws.totalP2PSentTzs)}</p>
                    <p className="text-xs font-black font-mono text-emerald-600">+{fmtTzs(ws.totalP2PReceivedTzs)}</p>
                  </div>
                  <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    <p className="text-[10px] uppercase text-neutral-400 font-bold">Ada / Matumizi POS</p>
                    <p className="text-xs font-black font-mono mt-1">Ada: {fmtTzs(ws.totalFeesTzs)}</p>
                    <p className="text-[11px] text-neutral-500 font-mono">POS/Bili: {fmtTzs(ws.totalMerchantSpentTzs)}</p>
                  </div>
                  {caps.isWakala && (
                    <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50">
                      <p className="text-[10px] uppercase text-emerald-700 font-bold">Wakala Float / Kamisheni</p>
                      <p className="text-sm font-black font-mono mt-1">{fmtTzs(ws.wakalaFloatBalance)}</p>
                      <p className="text-[11px] text-emerald-700 font-mono">Kamisheni: {fmtTzs(ws.wakalaCommissionBalance)}</p>
                    </div>
                  )}
                  {caps.isMerchant && (
                    <div className="p-4 rounded-2xl bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-900/50">
                      <p className="text-[10px] uppercase text-purple-700 font-bold">Merchant Mauzo / Haijalipwa</p>
                      <p className="text-sm font-black font-mono mt-1">{fmtTzs(ws.merchantSalesTotal)}</p>
                      <p className="text-[11px] text-purple-700 font-mono">Haijalipwa: {fmtTzs(ws.merchantUnsettledBalance)}</p>
                    </div>
                  )}
                  {caps.isDriver && (
                    <div className="p-4 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/50">
                      <p className="text-[10px] uppercase text-sky-700 font-bold">Dereva Salio / Mapato</p>
                      <p className="text-sm font-black font-mono mt-1">{fmtTzs(ws.driverBalance)}</p>
                      <p className="text-[11px] text-sky-700 font-mono">Jumla: {fmtTzs(ws.driverTotalEarnings)}</p>
                    </div>
                  )}
                </div>

                {/* Filter + Unified Ledger */}
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                  <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-xs">Leja ya Miamala ({filteredLedger.length})</span>
                    <div className="flex items-center gap-1 flex-wrap">
                      {[
                        { id: 'all' as const, label: 'Yote' },
                        { id: 'deposit' as const, label: 'Kuweka' },
                        { id: 'withdraw' as const, label: 'Kutoa' },
                        { id: 'credit' as const, label: 'Kuingia +' },
                        { id: 'debit' as const, label: 'Kutoka -' },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setLedgerFilter(f.id)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                            ledgerFilter === f.id
                              ? 'bg-neutral-900 text-white dark:bg-orange-600'
                              : 'bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-neutral-50/70 dark:bg-neutral-900/60 text-left text-[10px] uppercase text-neutral-400">
                        <tr>
                          <th className="p-3">Tarehe</th>
                          <th className="p-3">Aina / Maelezo</th>
                          <th className="p-3">Rejea</th>
                          <th className="p-3">Hali</th>
                          <th className="p-3 text-right">Ada</th>
                          <th className="p-3 text-right">Kiasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                        {filteredLedger.map((tx) => (
                          <tr key={`${tx.source}-${tx.id}`}>
                            <td className="p-3 whitespace-nowrap text-neutral-500">{fmtDate(tx.createdAtIso || tx.createdAt)}</td>
                            <td className="p-3">
                              <p className="font-bold">{safeStr(tx.title || tx.type)}</p>
                              {(tx.subtitle || tx.channel) && (
                                <p className="text-[10px] text-neutral-500">{[tx.channel, tx.subtitle].filter(Boolean).join(' • ')}</p>
                              )}
                            </td>
                            <td className="p-3 font-mono text-[11px]">{safeStr(tx.refCode || tx.id)}</td>
                            <td className="p-3 text-[10px] font-bold">{statusLabelSw(tx.status)}</td>
                            <td className="p-3 text-right font-mono text-neutral-500">{tx.fee > 0 ? fmtTzs(tx.fee) : '—'}</td>
                            <td className={`p-3 text-right font-mono font-black whitespace-nowrap ${tx.direction === 'credit' ? 'text-emerald-600' : 'text-rose-600'}`}>
                              {tx.direction === 'credit' ? '+' : '-'}{fmtTzs(tx.amount)}
                            </td>
                          </tr>
                        ))}
                        {filteredLedger.length === 0 && (
                          <tr><td colSpan={6} className="p-6 text-center text-neutral-400">Hakuna miamala katika kichujio hiki.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {!loading && !error && dossier && activeTab === 'business' && hasBusinessProfile && (
              <div className="space-y-4">
                {vendors.map((v) => (
                  <div key={v.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2"><Store className="w-5 h-5 text-orange-600" /><h4 className="font-black text-base">{v.businessName}</h4></div>
                      <Badge>{statusLabelSw(v.status)} • {safeStr(v.category)}</Badge>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div><span className="text-[10px] uppercase text-neutral-400 block">TIN</span><span className="font-mono font-bold">{safeStr(v.tin)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Simu ya Duka</span><span className="font-mono font-bold">{safeStr(v.phoneNumber)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Anwani</span><span className="font-bold">{safeStr(v.address)}</span></div>
                    </div>
                  </div>
                ))}

                {caps.isDriver && (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-3">
                    <div className="flex items-center gap-2"><Car className="w-5 h-5 text-blue-600" /><h4 className="font-black text-base">Dereva & Chombo</h4></div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Chombo</span><span className="font-bold">{safeStr([p?.vehicleBrand, p?.vehicleModel, p?.vehicleColor].filter(Boolean).join(' '))}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Plate Number</span><span className="font-mono font-black">{safeStr(p?.licensePlate)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Leseni</span><span className="font-mono font-bold">{safeStr(p?.licenseNumber)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">LATRA</span><span className="font-mono font-bold">{safeStr(p?.latraNumber)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Salio / Mapato</span><span className="font-mono font-bold">{fmtTzs(ws.driverBalance)} / {fmtTzs(ws.driverTotalEarnings)}</span></div>
                    </div>
                  </div>
                )}

                {caps.isWakala && (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-3">
                    <div className="flex items-center gap-2"><BadgeCheck className="w-5 h-5 text-emerald-600" /><h4 className="font-black text-base">Kituo cha Wakala ({safeStr(wakala?.stationId || p?.wakalaStationId)})</h4></div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Jina la Kituo</span><span className="font-bold">{safeStr(wakala?.businessName)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Eneo</span><span className="font-bold">{safeStr(wakala?.locationName)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Maombi ya Float</span><span className="font-bold">{floatRequests.length}</span></div>
                    </div>
                  </div>
                )}

                {caps.isMerchant && (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-3">
                    <div className="flex items-center gap-2"><CreditCard className="w-5 h-5 text-purple-600" /><h4 className="font-black text-base">Merchant POS ({safeStr(p?.posTerminalId || p?.merchantStationId)})</h4></div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Duka</span><span className="font-bold">{safeStr(p?.merchantStoreName)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Ada (%)</span><span className="font-bold">{p?.merchantFeeRate ?? p?.merchantFeePct ? `${p.merchantFeeRate ?? p.merchantFeePct}%` : '—'}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Maombi ya Malipo</span><span className="font-bold">{settlementRequests.length}</span></div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!loading && !error && dossier && activeTab === 'orders_trips' && (
              <div className="space-y-5">
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                  <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 font-bold text-xs">Oda ({orders.length})</div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-neutral-50/70 dark:bg-neutral-900/60 text-left text-[10px] uppercase text-neutral-400">
                        <tr><th className="p-3">Kumbukumbu</th><th className="p-3">Aina</th><th className="p-3">Hali</th><th className="p-3">Tarehe</th><th className="p-3 text-right">Thamani</th></tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                        {orders.map((o) => (
                          <tr key={o.id}>
                            <td className="p-3 font-mono font-bold">#{o.bookingCode || o.id?.slice(-8)}</td>
                            <td className="p-3">{safeStr(o.subType || o.type, 'Oda')}</td>
                            <td className="p-3 text-[10px] font-bold">{statusLabelSw(o.status)} / {statusLabelSw(o.paymentStatus)}</td>
                            <td className="p-3 text-neutral-500">{fmtDate(o.createdAtIso || o.createdAt)}</td>
                            <td className="p-3 text-right font-mono font-bold">{fmtTzs(o.totalAmount || o.amount)}</td>
                          </tr>
                        ))}
                        {orders.length === 0 && <tr><td colSpan={5} className="p-5 text-center text-neutral-400">Hakuna oda.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </div>

                {(rides.length > 0 || parcels.length > 0) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                      <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 font-bold text-xs">Safari ({rides.length})</div>
                      <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-60 overflow-y-auto">
                        {rides.map((r) => (
                          <div key={r.id} className="p-3 text-xs">
                            <div className="flex justify-between font-bold"><span>{fmtTzs(r.price || r.fare)}</span><span className="text-[10px]">{statusLabelSw(r.status)}</span></div>
                            <p className="text-[11px] text-neutral-500 mt-0.5">{safeStr(r.pickupAddress)} → {safeStr(r.dropoffAddress)}</p>
                          </div>
                        ))}
                        {rides.length === 0 && <p className="p-4 text-xs text-neutral-400">Hakuna safari.</p>}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                      <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 font-bold text-xs">Vifurushi ({parcels.length})</div>
                      <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-60 overflow-y-auto">
                        {parcels.map((pc) => (
                          <div key={pc.id} className="p-3 text-xs">
                            <div className="flex justify-between font-bold"><span>{safeStr(pc.trackingCode || pc.id)}</span><span className="text-[10px]">{statusLabelSw(pc.status)}</span></div>
                            <p className="text-[11px] text-neutral-500 mt-0.5">{safeStr(pc.pickupAddress)} → {safeStr(pc.dropoffAddress)}</p>
                          </div>
                        ))}
                        {parcels.length === 0 && <p className="p-4 text-xs text-neutral-400">Hakuna vifurushi.</p>}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!loading && !error && dossier && activeTab === 'logs' && (
              <div className="space-y-5">
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                  <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 font-bold text-xs">
                    Matukio & Kumbukumbu ({activityLogs.length})
                  </div>
                  <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-64 overflow-y-auto">
                    {activityLogs.map((l) => (
                      <div key={l.id} className="p-3 text-xs flex justify-between items-center gap-2">
                        <div>
                          <p className="font-bold">{safeStr(l.action || l.event || l.path || l.type)}</p>
                          <p className="text-[10px] text-neutral-500">{safeStr(l.details || l.pageLabel)}</p>
                        </div>
                        <span className="text-[10px] text-neutral-400 whitespace-nowrap">{fmtDate(l.createdAtIso || l.createdAt || l.timestamp)}</span>
                      </div>
                    ))}
                    {activityLogs.length === 0 && <p className="p-4 text-xs text-neutral-400">Hakuna kumbukumbu za hivi karibuni.</p>}
                  </div>
                </div>

                {p && (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                    <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 font-bold text-xs">
                      Taarifa za Akaunti (Zilizosafishwa Siri)
                    </div>
                    <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-72 overflow-y-auto">
                      {Object.entries(p)
                        .sort(([a], [b]) => a.localeCompare(b))
                        .map(([key, val]) => (
                          <div key={key} className="px-4 py-2 text-xs grid grid-cols-3 gap-2">
                            <span className="font-mono text-neutral-500 truncate">{key}</span>
                            <span className="col-span-2 font-mono text-[11px] break-all">{safeStr(val)}</span>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      {printablePortal}
    </>
  );
}

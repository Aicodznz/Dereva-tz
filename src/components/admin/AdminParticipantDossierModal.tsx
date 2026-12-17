import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  BadgeCheck,
  Building2,
  Car,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  FileText,
  Fingerprint,
  Loader2,
  Mail,
  MapPin,
  Package,
  Phone,
  Printer,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Store,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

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

type DossierTab = 'overview' | 'wallet' | 'credentials' | 'activity_records' | 'logs_raw';

function fmtTzs(val: any): string {
  const num = Math.round(Number(val || 0));
  return `TZS ${num.toLocaleString()}`;
}

function fmtDate(val: any): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString('sw-TZ', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function safeStr(val: any, fallback = '—'): string {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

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
  const [isPrinting, setIsPrinting] = useState(false);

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
      return;
    }
    setActiveTab('overview');
    loadDossier(target);
  }, [target?.uid, target?.vendorId, target?.orderId, target?.phone]);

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

  const handlePrintDossier = () => {
    if (!dossier) {
      toast.error('Subiri maelezo yakamilike kupakia kabla ya kuprint.');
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

  if (!target) return null;

  const p = dossier?.participant || null;
  const ws = dossier?.walletSummary || {};
  const vendors: any[] = dossier?.vendors || [];
  const wakala = dossier?.wakalaProfile || null;
  const face = dossier?.faceProfile || null;
  const order = dossier?.order || null;
  const orderParties = dossier?.orderParties || null;
  const walletTransactions: any[] = dossier?.walletTransactions || [];
  const deposits: any[] = dossier?.deposits || [];
  const disbursements: any[] = dossier?.disbursements || [];
  const orders: any[] = dossier?.orders || [];
  const rides: any[] = dossier?.rides || [];
  const parcels: any[] = dossier?.parcels || [];
  const floatRequests: any[] = dossier?.floatRequests || [];
  const settlementRequests: any[] = dossier?.settlementRequests || [];
  const activityLogs: any[] = dossier?.activityLogs || [];

  const titleName =
    p?.displayName ||
    p?.name ||
    order?.customerName ||
    vendors[0]?.businessName ||
    target.label ||
    'Mhusika wa Mfumo';

  const docThumbnails: Array<{ label: string; url?: string | null; meta?: string }> = [
    { label: 'Picha ya Akaunti', url: p?.photoURL },
    { label: 'Uso (Biometric Face)', url: face?.photoUrl || p?.faceImageUrl },
    { label: 'Kiganja (Palm Scan)', url: face?.palmPhotoUrl || p?.palmPhotoUrl },
    { label: 'Kitambulisho cha NIDA', url: p?.nidaUrl, meta: p?.nidaNumber ? `NIDA: ${p.nidaNumber}` : undefined },
    { label: 'Leseni (Mbele)', url: p?.licenseFrontUrl, meta: p?.licenseNumber ? `No: ${p.licenseNumber}` : undefined },
    { label: 'Leseni (Nyuma)', url: p?.licenseBackUrl },
    { label: 'Cheti cha LATRA', url: p?.latraUrl, meta: p?.latraNumber ? `LATRA: ${p.latraNumber}` : undefined },
    { label: 'Leseni ya Biashara', url: vendors[0]?.businessDocs?.licenseUrl },
    { label: 'Cheti cha TRA / TIN', url: vendors[0]?.businessDocs?.taxCertUrl, meta: vendors[0]?.tin ? `TIN: ${vendors[0].tin}` : undefined },
  ].filter((d) => Boolean(d.url));

  const printablePortal =
    dossier &&
    typeof document !== 'undefined' &&
    createPortal(
      <div id="admin-printable-dossier-portal">
        <div className="p-4 text-neutral-900 bg-white space-y-5 font-sans">
          {/* Official Print Header */}
          <div className="border-b-2 border-neutral-900 pb-3 flex items-start justify-between gap-4 print-avoid-break">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-orange-600">
                PAPO HAPO / PAPOPAY • RIPOTI KAMILI YA MHUSIKA (ADMIN DOSSIER)
              </p>
              <h1 className="text-xl font-black uppercase tracking-tight mt-0.5">{titleName}</h1>
              <p className="text-[11px] text-neutral-600">
                Aina: {dossier.mode === 'order' ? `Oda #${order?.bookingCode || order?.id}` : safeStr(p?.role, 'Mhusika')} •
                UID: <span className="font-mono">{safeStr(p?.uid || target.uid)}</span>
              </p>
            </div>
            <div className="text-right text-[10px] text-neutral-600">
              <p className="font-bold text-neutral-900">Imechapishwa: {fmtDate(dossier.generatedAt)}</p>
              <p>Msimamizi: {adminName || 'System Admin'}</p>
              <p className="font-mono">Ref: {target.orderId || target.vendorId || p?.uid || target.uid || 'DOC'}</p>
            </div>
          </div>

          {/* Order Parties Summary if Order Mode */}
          {order && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2 print-avoid-break">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                1. Maelezo ya Oda & Wahusika Wote ({order.bookingCode || order.id})
              </h2>
              <div className="grid grid-cols-3 gap-2 text-[10px]">
                <div><span className="text-neutral-500 block">Kiasi / Malipo:</span><strong>{fmtTzs(order.totalAmount)} ({safeStr(order.paymentStatus)} • {safeStr(order.paymentMethod)})</strong></div>
                <div><span className="text-neutral-500 block">Hali ya Oda:</span><strong>{safeStr(order.status)} ({safeStr(order.subType || order.type)})</strong></div>
                <div><span className="text-neutral-500 block">Tarehe / Kumbukumbu:</span><strong>{fmtDate(order.createdAtIso || order.createdAt)} • {safeStr(order.lipaNambaRef)}</strong></div>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-[10px]">
                <div className="border border-neutral-200 rounded p-2">
                  <p className="font-bold uppercase text-neutral-500">Mteja (Customer)</p>
                  <p className="font-bold">{safeStr(orderParties?.customer?.displayName || order.customerName)}</p>
                  <p>Simu: {safeStr(orderParties?.customer?.phone || order.customerPhone)}</p>
                  <p>Email: {safeStr(orderParties?.customer?.email)}</p>
                </div>
                <div className="border border-neutral-200 rounded p-2">
                  <p className="font-bold uppercase text-neutral-500">Muuzaji / Duka</p>
                  <p className="font-bold">{safeStr(orderParties?.vendor?.businessName || order.vendorName)}</p>
                  <p>Mmiliki: {safeStr(orderParties?.vendorOwner?.displayName)}</p>
                  <p>Simu: {safeStr(orderParties?.vendor?.phoneNumber || orderParties?.vendorOwner?.phone)}</p>
                </div>
                <div className="border border-neutral-200 rounded p-2">
                  <p className="font-bold uppercase text-neutral-500">Dereva / Msafirishaji</p>
                  <p className="font-bold">{safeStr(orderParties?.driver?.displayName || order.driverName, 'Hajapangiwa')}</p>
                  <p>Simu: {safeStr(orderParties?.driver?.phone)}</p>
                  <p>Chombo: {safeStr(orderParties?.driver?.licensePlate)}</p>
                </div>
              </div>
            </div>
          )}

          {/* Identity & KYC */}
          {p && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2 print-avoid-break">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Taarifa Binafsi, Mawasiliano & KYC
              </h2>
              <div className="grid grid-cols-3 gap-x-4 gap-y-1.5 text-[10px]">
                <div><span className="text-neutral-500">Jina Kamili:</span> <strong>{safeStr(p.displayName || p.name)}</strong></div>
                <div><span className="text-neutral-500">Username:</span> <strong>{safeStr(p.username)}</strong></div>
                <div><span className="text-neutral-500">Nafasi (Role):</span> <strong className="uppercase">{safeStr(p.role)}</strong></div>
                <div><span className="text-neutral-500">Simu:</span> <strong>{safeStr(p.phone)}</strong></div>
                <div><span className="text-neutral-500">WhatsApp:</span> <strong>{safeStr(p.whatsappPhone || p.phone)}</strong></div>
                <div><span className="text-neutral-500">Barua Pepe:</span> <strong>{safeStr(p.email)}</strong></div>
                <div><span className="text-neutral-500">Hali ya Akaunti:</span> <strong className="uppercase">{safeStr(p.status, 'active')} / {safeStr(p.approvalStatus, '—')}</strong></div>
                <div><span className="text-neutral-500">Namba ya NIDA:</span> <strong>{safeStr(p.nidaNumber)} ({safeStr(p.nidaStatus, '—')})</strong></div>
                <div><span className="text-neutral-500">Anwani / Eneo:</span> <strong>{safeStr(p.address || p.locationName || p.district || p.region)}</strong></div>
                <div><span className="text-neutral-500">PIN ya Pochi:</span> <strong>{p.walletPinSet ? 'Imewekwa (Salama)' : 'Haijawekwa'}</strong></div>
                <div><span className="text-neutral-500">Biometrics:</span> <strong>Uso: {p.hasFaceEnrolled ? 'Ndiyo' : 'Hapana'} | Kiganja: {p.hasPalmEnrolled ? 'Ndiyo' : 'Hapana'}</strong></div>
                <div><span className="text-neutral-500">Alijiunga / Kuingia Mwisho:</span> <strong>{fmtDate(p.createdAtIso)} / {fmtDate(p.lastLoginAtIso || p.lastActiveAtIso)}</strong></div>
              </div>
            </div>
          )}

          {/* Wallet & Financial Summary */}
          <div className="border border-neutral-300 rounded-lg p-3 space-y-2 print-avoid-break">
            <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
              Muhtasari wa Fedha & Pochi (PapoPay)
            </h2>
            <div className="grid grid-cols-4 gap-2 text-[10px]">
              <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                <span className="text-neutral-500 block">Salio la Pochi</span>
                <strong className="text-xs">{fmtTzs(ws.walletBalance)}</strong>
              </div>
              <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                <span className="text-neutral-500 block">Salio Huru / Escrow</span>
                <strong className="text-xs">{fmtTzs(ws.availableBalance)} / {fmtTzs(ws.reservedBalance)}</strong>
              </div>
              <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                <span className="text-neutral-500 block">Jumla Kuweka / Kutoa</span>
                <strong className="text-xs">{fmtTzs(ws.totalDepositsTzs)} / {fmtTzs(ws.totalWithdrawalsTzs)}</strong>
              </div>
              <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                <span className="text-neutral-500 block">P2P Kutuma / Kupokea</span>
                <strong className="text-xs">{fmtTzs(ws.totalP2PSentTzs)} / {fmtTzs(ws.totalP2PReceivedTzs)}</strong>
              </div>
              {(ws.wakalaFloatBalance > 0 || wakala) && (
                <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                  <span className="text-neutral-500 block">Wakala Float / Kamisheni</span>
                  <strong className="text-xs">{fmtTzs(ws.wakalaFloatBalance)} / {fmtTzs(ws.wakalaCommissionBalance)}</strong>
                </div>
              )}
              {(ws.merchantSalesTotal > 0 || p?.posTerminalId) && (
                <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                  <span className="text-neutral-500 block">Merchant POS Mauzo / Haijalipwa</span>
                  <strong className="text-xs">{fmtTzs(ws.merchantSalesTotal)} / {fmtTzs(ws.merchantUnsettledBalance)}</strong>
                </div>
              )}
              {(ws.driverTotalEarnings > 0 || p?.licensePlate) && (
                <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                  <span className="text-neutral-500 block">Dereva Salio / Mapato</span>
                  <strong className="text-xs">{fmtTzs(ws.driverBalance)} / {fmtTzs(ws.driverTotalEarnings)}</strong>
                </div>
              )}
              <div className="bg-neutral-50 border border-neutral-200 p-2 rounded">
                <span className="text-neutral-500 block">Uanzishaji & Pointi</span>
                <strong className="text-xs">{ws.walletActivated ? 'Imewashwa' : 'Bado'} • {Number(ws.papoPoints || 0).toLocaleString()} pts</strong>
              </div>
            </div>
          </div>

          {/* Role Credentials: Vendor / Driver / Wakala / Merchant */}
          {(vendors.length > 0 || wakala || p?.licensePlate || p?.posTerminalId) && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2 print-avoid-break">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Taarifa za Biashara / Chombo / Kituo
              </h2>
              {vendors.map((v) => (
                <div key={v.id} className="text-[10px] border-b border-neutral-100 pb-1.5 last:border-none">
                  <strong>Duka: {v.businessName}</strong> ({v.category}) • Hali: {v.status} • TIN: {safeStr(v.tin)} • Simu: {safeStr(v.phoneNumber)} • Anwani: {safeStr(v.address)}
                </div>
              ))}
              {p?.licensePlate && (
                <div className="text-[10px]">
                  <strong>Chombo cha Dereva:</strong> {safeStr(p.vehicleBrand)} {safeStr(p.vehicleModel)} ({safeStr(p.vehicleColor)}) • Plate: <strong>{p.licensePlate}</strong> • Leseni: {safeStr(p.licenseNumber)} ({safeStr(p.licenseStatus)}) • LATRA: {safeStr(p.latraNumber)} ({safeStr(p.latraStatus)})
                </div>
              )}
              {wakala && (
                <div className="text-[10px]">
                  <strong>Kituo cha Wakala:</strong> {safeStr(wakala.businessName)} • ID: <span className="font-mono">{safeStr(wakala.stationId || p?.wakalaStationId)}</span> • Eneo: {safeStr(wakala.locationName)}
                </div>
              )}
              {p?.posTerminalId && (
                <div className="text-[10px]">
                  <strong>Merchant POS:</strong> {safeStr(p.merchantStoreName)} • Terminal ID: <span className="font-mono">{p.posTerminalId}</span> • Ada: {Number(p.merchantFeePct ?? 1.5)}%
                </div>
              )}
            </div>
          )}

          {/* Document & Photo Thumbnails */}
          {docThumbnails.length > 0 && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2 print-avoid-break">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Picha & Nyaraka za Utambulisho ({docThumbnails.length})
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

          {/* Transactions Table */}
          {(walletTransactions.length > 0 || disbursements.length > 0 || deposits.length > 0) && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Miamala ya Pochi, Kuweka & Kutoa Pesa ({walletTransactions.length + deposits.length + disbursements.length})
              </h2>
              <table className="text-[9px]">
                <thead>
                  <tr className="bg-neutral-100 text-left border-b border-neutral-300">
                    <th className="p-1.5">Tarehe</th>
                    <th className="p-1.5">Aina / Maelezo</th>
                    <th className="p-1.5">Rejea</th>
                    <th className="p-1.5">Hali</th>
                    <th className="p-1.5 text-right">Kiasi</th>
                  </tr>
                </thead>
                <tbody>
                  {walletTransactions.slice(0, 35).map((tx) => (
                    <tr key={tx.id} className="border-b border-neutral-100">
                      <td className="p-1.5">{fmtDate(tx.createdAtIso || tx.createdAt)}</td>
                      <td className="p-1.5">{safeStr(tx.description || tx.title || tx.type)}</td>
                      <td className="p-1.5 font-mono">{safeStr(tx.refCode || tx.id)}</td>
                      <td className="p-1.5 uppercase">{safeStr(tx.status, 'completed')}</td>
                      <td className="p-1.5 text-right font-mono font-bold">{fmtTzs(tx.amount)}</td>
                    </tr>
                  ))}
                  {disbursements.slice(0, 15).map((d) => (
                    <tr key={`d-${d.id}`} className="border-b border-neutral-100 bg-orange-50/40">
                      <td className="p-1.5">{fmtDate(d.createdAtIso || d.createdAt)}</td>
                      <td className="p-1.5">Kutoa Pesa ({safeStr(d.network)} • {safeStr(d.phone)})</td>
                      <td className="p-1.5 font-mono">{safeStr(d.refCode || d.id)}</td>
                      <td className="p-1.5 uppercase">{safeStr(d.status)}</td>
                      <td className="p-1.5 text-right font-mono font-bold">{fmtTzs(d.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Orders / Rides / Parcels */}
          {(orders.length > 0 || rides.length > 0 || parcels.length > 0) && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-2">
              <h2 className="text-xs font-black uppercase tracking-wider border-b border-neutral-200 pb-1">
                Oda ({orders.length}), Safari ({rides.length}) & Vifurushi ({parcels.length})
              </h2>
              <table className="text-[9px]">
                <thead>
                  <tr className="bg-neutral-100 text-left border-b border-neutral-300">
                    <th className="p-1.5">Tarehe</th>
                    <th className="p-1.5">Kumbukumbu</th>
                    <th className="p-1.5">Maelezo</th>
                    <th className="p-1.5">Hali</th>
                    <th className="p-1.5 text-right">Thamani</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.slice(0, 25).map((o) => (
                    <tr key={o.id} className="border-b border-neutral-100">
                      <td className="p-1.5">{fmtDate(o.createdAtIso || o.createdAt)}</td>
                      <td className="p-1.5 font-mono">#{o.bookingCode || o.id?.slice(-8)}</td>
                      <td className="p-1.5">Oda ({safeStr(o.subType || o.type, 'order')}) • {safeStr(o.vendorName || o.customerName)}</td>
                      <td className="p-1.5 uppercase">{safeStr(o.status)} / {safeStr(o.paymentStatus)}</td>
                      <td className="p-1.5 text-right font-mono font-bold">{fmtTzs(o.totalAmount || o.amount)}</td>
                    </tr>
                  ))}
                  {rides.slice(0, 15).map((r) => (
                    <tr key={r.id} className="border-b border-neutral-100">
                      <td className="p-1.5">{fmtDate(r.createdAtIso || r.createdAt)}</td>
                      <td className="p-1.5 font-mono">RIDE-{r.id?.slice(-6)}</td>
                      <td className="p-1.5">{safeStr(r.pickupAddress)} → {safeStr(r.dropoffAddress)}</td>
                      <td className="p-1.5 uppercase">{safeStr(r.status)}</td>
                      <td className="p-1.5 text-right font-mono font-bold">{fmtTzs(r.price || r.fare)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Print Footer */}
          <div className="pt-4 border-t border-neutral-300 flex justify-between text-[9px] text-neutral-500 print-avoid-break">
            <span>Nyaraka rasmi ya ukaguzi wa ndani • Papo Hapo / PapoPay Tanzania</span>
            <span>Sahihi ya Msimamizi: ___________________________ Tarehe: _______________</span>
          </div>
        </div>
      </div>,
      document.body
    );

  return (
    <>
      <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
        <div className="w-full max-w-5xl max-h-[92vh] rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {p?.photoURL ? (
                <img src={p.photoURL} alt={titleName} className="w-11 h-11 rounded-2xl object-cover border border-neutral-200" />
              ) : (
                <div className="w-11 h-11 rounded-2xl bg-orange-600 text-white flex items-center justify-center font-black text-lg shrink-0">
                  {String(titleName).charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg font-black text-neutral-900 dark:text-white truncate">{titleName}</h3>
                  {p?.role && (
                    <Badge className="bg-orange-100 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300 border-none text-[10px] uppercase font-bold">
                      {p.role}
                    </Badge>
                  )}
                  {p?.status && (
                    <Badge className={`${p.status === 'blocked' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'} border-none text-[10px] uppercase font-bold`}>
                      {p.status}
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-neutral-500 font-mono truncate">
                  {p?.phone || order?.customerPhone || '—'} • {p?.email || 'Hakuna email'} • ID: {p?.uid || target.orderId || target.vendorId || '—'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => loadDossier(target)}
                disabled={loading}
                className="h-9 rounded-xl text-xs gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Onyesha Upya</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handlePrintDossier}
                disabled={loading || !dossier || isPrinting}
                className="h-9 rounded-xl bg-neutral-900 hover:bg-neutral-800 dark:bg-orange-600 dark:hover:bg-orange-700 text-white text-xs font-bold gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Print Ripoti Yote (A4)</span>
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

          {/* Sub-navigation Tabs */}
          {dossier && (
            <div className="px-6 py-2.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-2 overflow-x-auto bg-white dark:bg-neutral-950">
              {[
                { id: 'overview' as const, label: 'Muhtasari & KYC', icon: User },
                { id: 'wallet' as const, label: `Pochi & Miamala (${walletTransactions.length + deposits.length + disbursements.length})`, icon: Wallet },
                { id: 'credentials' as const, label: 'Biashara / Chombo / Kituo', icon: Building2 },
                { id: 'activity_records' as const, label: `Oda, Safari & Vifurushi (${orders.length + rides.length + parcels.length})`, icon: ShoppingBag },
                { id: 'logs_raw' as const, label: 'Kumbukumbu & Data Zote', icon: FileText },
              ].map((t) => {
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
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {loading && (
              <div className="py-20 flex flex-col items-center justify-center gap-3 text-neutral-500">
                <Loader2 className="w-8 h-8 animate-spin text-orange-600" />
                <p className="text-xs font-semibold">Inakusanya maelezo yote ya mhusika kutoka mfumo...</p>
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
              <div className="space-y-6">
                {/* Multi-party Order Breakdown if opened from Order */}
                {order && (
                  <div className="rounded-2xl border border-orange-200 dark:border-orange-900/40 bg-orange-50/50 dark:bg-orange-950/20 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-orange-600">
                          Oda & Wahusika Wote
                        </p>
                        <h4 className="text-base font-black">
                          #{order.bookingCode || order.id} • {fmtTzs(order.totalAmount)} ({safeStr(order.paymentStatus)})
                        </h4>
                      </div>
                      <Badge className="bg-neutral-900 text-white border-none text-[10px] uppercase">
                        {safeStr(order.status)} • {safeStr(order.paymentMethod)}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {[
                        { roleLabel: 'Mteja (Customer)', rec: orderParties?.customer, fallbackName: order.customerName, fallbackPhone: order.customerPhone },
                        { roleLabel: 'Mmiliki wa Duka / Muuzaji', rec: orderParties?.vendorOwner, fallbackName: orderParties?.vendor?.businessName || order.vendorName, fallbackPhone: orderParties?.vendor?.phoneNumber },
                        { roleLabel: 'Dereva / Msafirishaji', rec: orderParties?.driver, fallbackName: order.driverName || 'Hajapangiwa', fallbackPhone: orderParties?.driver?.phone },
                      ].map((party, i) => (
                        <div key={i} className="p-3.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-1.5">
                          <p className="text-[10px] font-black uppercase text-neutral-400">{party.roleLabel}</p>
                          <p className="text-sm font-bold text-neutral-900 dark:text-white">{safeStr(party.rec?.displayName || party.fallbackName)}</p>
                          <p className="text-xs text-neutral-500">{safeStr(party.rec?.phone || party.fallbackPhone)}</p>
                          {party.rec?.uid && onSelectTarget && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => onSelectTarget({ uid: party.rec.uid, label: party.rec.displayName })}
                              className="h-7 text-[10px] rounded-lg mt-1 cursor-pointer"
                            >
                              Fungua Dossier Kamili
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Financial & Activity KPIs */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900">
                    <p className="text-[10px] font-bold uppercase text-neutral-400">Salio la PapoPay</p>
                    <p className="text-lg font-black font-mono mt-1">{fmtTzs(ws.walletBalance)}</p>
                    <p className="text-[10px] text-neutral-500 mt-0.5">Huru: {fmtTzs(ws.availableBalance)}</p>
                  </div>
                  <div className="p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900">
                    <p className="text-[10px] font-bold uppercase text-neutral-400">Kuweka / Kutoa</p>
                    <p className="text-sm font-black font-mono mt-1 text-emerald-600">+{fmtTzs(ws.totalDepositsTzs)}</p>
                    <p className="text-xs font-bold font-mono text-orange-600">-{fmtTzs(ws.totalWithdrawalsTzs)}</p>
                  </div>
                  <div className="p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900">
                    <p className="text-[10px] font-bold uppercase text-neutral-400">Oda / Safari / Vifurushi</p>
                    <p className="text-lg font-black mt-1">{ws.totalOrdersCount} / {ws.totalRidesCount} / {ws.totalParcelsCount}</p>
                    <p className="text-[10px] text-neutral-500 mt-0.5">Thamani Oda: {fmtTzs(ws.totalOrdersValueTzs)}</p>
                  </div>
                  <div className="p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900">
                    <p className="text-[10px] font-bold uppercase text-neutral-400">Biometrics & PIN</p>
                    <p className="text-xs font-bold mt-1.5 flex items-center gap-1">
                      <Fingerprint className="w-3.5 h-3.5 text-orange-600" />
                      <span>Uso: {p?.hasFaceEnrolled ? 'Ndiyo' : 'Bado'} · Kiganja: {p?.hasPalmEnrolled ? 'Ndiyo' : 'Bado'}</span>
                    </p>
                    <p className="text-[10px] text-neutral-500 mt-0.5">
                      PIN: {p?.walletPinSet ? 'Imewekwa' : 'Haijawekwa'} · {ws.walletActivated ? 'Imewashwa' : 'Haijawashwa'}
                    </p>
                  </div>
                </div>

                {/* Full Identity & Contact Card */}
                {p && (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-4">
                    <h4 className="text-xs font-black uppercase tracking-wider text-neutral-500 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-orange-600" />
                      <span>Utambulisho Kamili & Mawasiliano</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Jina Kamili</span><span className="font-bold">{safeStr(p.displayName || p.name)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Username / Handle</span><span className="font-mono font-bold">{safeStr(p.username)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Simu</span><span className="font-mono font-bold">{safeStr(p.phone)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">WhatsApp</span><span className="font-mono font-bold">{safeStr(p.whatsappPhone || p.phone)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Email</span><span className="font-bold">{safeStr(p.email)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">NIDA</span><span className="font-mono font-bold">{safeStr(p.nidaNumber)} ({safeStr(p.nidaStatus)})</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Anwani / Mkoa / Wilaya</span><span className="font-bold">{safeStr(p.address || [p.ward, p.district, p.region].filter(Boolean).join(', ') || p.locationName)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Alijiunga Tarehe</span><span className="font-bold">{fmtDate(p.createdAtIso)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Kuingia Mwisho & Kifaa</span><span className="font-bold">{fmtDate(p.lastLoginAtIso || p.lastActiveAtIso)} ({safeStr(p.device, 'Haijulikani')})</span></div>
                    </div>
                  </div>
                )}

                {/* Document & Photo Gallery */}
                {docThumbnails.length > 0 && (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-3">
                    <h4 className="text-xs font-black uppercase tracking-wider text-neutral-500">
                      Picha & Nyaraka Zote Zilizopakiwa ({docThumbnails.length})
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                      {docThumbnails.map((d, i) => (
                        <a
                          key={i}
                          href={d.url!}
                          target="_blank"
                          rel="noreferrer"
                          className="group rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-hidden bg-neutral-50 dark:bg-neutral-900 hover:border-orange-500 transition-colors"
                        >
                          <img src={d.url!} alt={d.label} className="w-full h-32 object-cover" />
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
                    <p className="text-[10px] uppercase text-neutral-400 font-bold">Salio Sasa</p>
                    <p className="text-base font-black font-mono mt-1">{fmtTzs(ws.walletBalance)}</p>
                  </div>
                  <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    <p className="text-[10px] uppercase text-neutral-400 font-bold">Reserved (Escrow)</p>
                    <p className="text-base font-black font-mono mt-1 text-amber-600">{fmtTzs(ws.reservedBalance)}</p>
                  </div>
                  <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    <p className="text-[10px] uppercase text-neutral-400 font-bold">Wakala Float / Kamisheni</p>
                    <p className="text-sm font-black font-mono mt-1">{fmtTzs(ws.wakalaFloatBalance)} / {fmtTzs(ws.wakalaCommissionBalance)}</p>
                  </div>
                  <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                    <p className="text-[10px] uppercase text-neutral-400 font-bold">Merchant Mauzo / Haijalipwa</p>
                    <p className="text-sm font-black font-mono mt-1">{fmtTzs(ws.merchantSalesTotal)} / {fmtTzs(ws.merchantUnsettledBalance)}</p>
                  </div>
                </div>

                {/* Ledger Table */}
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                  <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 font-bold text-xs">
                    Leja ya Miamala ya Pochi ({walletTransactions.length})
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-neutral-50/70 dark:bg-neutral-900/60 text-left text-[10px] uppercase text-neutral-400">
                        <tr>
                          <th className="p-3">Tarehe</th>
                          <th className="p-3">Maelezo</th>
                          <th className="p-3">Rejea</th>
                          <th className="p-3">Hali</th>
                          <th className="p-3 text-right">Kiasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                        {walletTransactions.map((tx) => (
                          <tr key={tx.id}>
                            <td className="p-3 whitespace-nowrap text-neutral-500">{fmtDate(tx.createdAtIso || tx.createdAt)}</td>
                            <td className="p-3">{safeStr(tx.description || tx.title || tx.type)}</td>
                            <td className="p-3 font-mono text-[11px]">{safeStr(tx.refCode || tx.id)}</td>
                            <td className="p-3 uppercase text-[10px] font-bold">{safeStr(tx.status, 'completed')}</td>
                            <td className="p-3 text-right font-mono font-bold">{fmtTzs(tx.amount)}</td>
                          </tr>
                        ))}
                        {walletTransactions.length === 0 && (
                          <tr><td colSpan={5} className="p-6 text-center text-neutral-400">Hakuna miamala ya pochi iliyopatikana.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Disbursements & Deposits */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                    <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 font-bold text-xs">
                      Maombi ya Kutoa Pesa ({disbursements.length})
                    </div>
                    <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-64 overflow-y-auto">
                      {disbursements.map((d) => (
                        <div key={d.id} className="p-3 text-xs flex justify-between items-center gap-2">
                          <div>
                            <p className="font-bold">{fmtTzs(d.amount)} · {safeStr(d.network)}</p>
                            <p className="text-[10px] text-neutral-500 font-mono">{safeStr(d.refCode || d.id)} · {fmtDate(d.createdAtIso || d.createdAt)}</p>
                          </div>
                          <Badge variant="outline" className="text-[10px] uppercase">{safeStr(d.status)}</Badge>
                        </div>
                      ))}
                      {disbursements.length === 0 && <p className="p-4 text-xs text-neutral-400">Hakuna maombi ya kutoa pesa.</p>}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                    <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 font-bold text-xs">
                      Historia ya Kuweka Pesa ({deposits.length})
                    </div>
                    <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-64 overflow-y-auto">
                      {deposits.map((d) => (
                        <div key={d.id} className="p-3 text-xs flex justify-between items-center gap-2">
                          <div>
                            <p className="font-bold">{fmtTzs(d.amount)} · {safeStr(d.channel || d.method)}</p>
                            <p className="text-[10px] text-neutral-500 font-mono">{safeStr(d.refCode || d.id)} · {fmtDate(d.createdAtIso || d.createdAt)}</p>
                          </div>
                          <Badge variant="outline" className="text-[10px] uppercase">{safeStr(d.status)}</Badge>
                        </div>
                      ))}
                      {deposits.length === 0 && <p className="p-4 text-xs text-neutral-400">Hakuna rekodi za kuweka pesa.</p>}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {!loading && !error && dossier && activeTab === 'credentials' && (
              <div className="space-y-5">
                {vendors.map((v) => (
                  <div key={v.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Store className="w-5 h-5 text-orange-600" />
                        <h4 className="font-black text-base">{v.businessName}</h4>
                      </div>
                      <Badge>{safeStr(v.status)} • {safeStr(v.category)}</Badge>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div><span className="text-[10px] uppercase text-neutral-400 block">TIN</span><span className="font-mono font-bold">{safeStr(v.tin)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Simu ya Duka</span><span className="font-mono font-bold">{safeStr(v.phoneNumber)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Saa za Kazi</span><span className="font-bold">{safeStr(v.operatingHours)}</span></div>
                      <div className="sm:col-span-3"><span className="text-[10px] uppercase text-neutral-400 block">Anwani</span><span className="font-bold">{safeStr(v.address)}</span></div>
                    </div>
                  </div>
                ))}

                {(p?.licensePlate || p?.licenseNumber || p?.latraNumber) && (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <Car className="w-5 h-5 text-blue-600" />
                      <h4 className="font-black text-base">Taarifa za Dereva & Chombo</h4>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Aina</span><span className="font-bold">{safeStr(p.driverType)} ({safeStr(p.vehicleType)})</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Gari / Pikipiki</span><span className="font-bold">{safeStr(p.vehicleBrand)} {safeStr(p.vehicleModel)} ({safeStr(p.vehicleColor)})</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Plate Number</span><span className="font-mono font-black">{safeStr(p.licensePlate)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Leseni ya Udereva</span><span className="font-mono font-bold">{safeStr(p.licenseNumber)} ({safeStr(p.licenseStatus)})</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">LATRA</span><span className="font-mono font-bold">{safeStr(p.latraNumber)} ({safeStr(p.latraStatus)})</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Kiwango (Rating)</span><span className="font-bold">{Number(p.rating || 5).toFixed(1)} ★</span></div>
                    </div>
                  </div>
                )}

                {wakala && (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <BadgeCheck className="w-5 h-5 text-emerald-600" />
                      <h4 className="font-black text-base">Kituo cha Wakala ({safeStr(wakala.stationId || p?.wakalaStationId)})</h4>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Jina la Kiosk</span><span className="font-bold">{safeStr(wakala.businessName)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Eneo</span><span className="font-bold">{safeStr(wakala.locationName)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Float Requests</span><span className="font-bold">{floatRequests.length}</span></div>
                    </div>
                  </div>
                )}

                {p?.posTerminalId && (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-5 h-5 text-purple-600" />
                      <h4 className="font-black text-base">Merchant POS ({p.posTerminalId})</h4>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Duka</span><span className="font-bold">{safeStr(p.merchantStoreName)}</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Kamisheni (%)</span><span className="font-bold">{Number(p.merchantFeePct ?? 1.5)}%</span></div>
                      <div><span className="text-[10px] uppercase text-neutral-400 block">Maombi ya Malipo</span><span className="font-bold">{settlementRequests.length}</span></div>
                    </div>
                  </div>
                )}

                {vendors.length === 0 && !wakala && !p?.licensePlate && !p?.posTerminalId && (
                  <div className="p-8 text-center text-xs text-neutral-400 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-2xl">
                    Mhusika huyu ni mtumiaji wa kawaida (hana duka, chombo cha udereva, kituo cha Wakala au Merchant POS).
                  </div>
                )}
              </div>
            )}

            {!loading && !error && dossier && activeTab === 'activity_records' && (
              <div className="space-y-5">
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                  <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 font-bold text-xs">
                    Oda Zote ({orders.length})
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-neutral-50/70 dark:bg-neutral-900/60 text-left text-[10px] uppercase text-neutral-400">
                        <tr>
                          <th className="p-3">Kumbukumbu</th>
                          <th className="p-3">Aina</th>
                          <th className="p-3">Hali</th>
                          <th className="p-3">Tarehe</th>
                          <th className="p-3 text-right">Thamani</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                        {orders.map((o) => (
                          <tr key={o.id}>
                            <td className="p-3 font-mono font-bold">#{o.bookingCode || o.id?.slice(-8)}</td>
                            <td className="p-3">{safeStr(o.subType || o.type, 'order')}</td>
                            <td className="p-3 uppercase text-[10px] font-bold">{safeStr(o.status)} / {safeStr(o.paymentStatus)}</td>
                            <td className="p-3 text-neutral-500">{fmtDate(o.createdAtIso || o.createdAt)}</td>
                            <td className="p-3 text-right font-mono font-bold">{fmtTzs(o.totalAmount || o.amount)}</td>
                          </tr>
                        ))}
                        {orders.length === 0 && (
                          <tr><td colSpan={5} className="p-5 text-center text-neutral-400">Hakuna oda.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                    <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 font-bold text-xs">
                      Safari / Taksi ({rides.length})
                    </div>
                    <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-60 overflow-y-auto">
                      {rides.map((r) => (
                        <div key={r.id} className="p-3 text-xs">
                          <div className="flex justify-between font-bold">
                            <span>{fmtTzs(r.price || r.fare)}</span>
                            <span className="uppercase text-[10px]">{safeStr(r.status)}</span>
                          </div>
                          <p className="text-[11px] text-neutral-500 mt-0.5">{safeStr(r.pickupAddress)} → {safeStr(r.dropoffAddress)}</p>
                        </div>
                      ))}
                      {rides.length === 0 && <p className="p-4 text-xs text-neutral-400">Hakuna safari.</p>}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                    <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 font-bold text-xs">
                      Vifurushi / Parcels ({parcels.length})
                    </div>
                    <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-60 overflow-y-auto">
                      {parcels.map((pc) => (
                        <div key={pc.id} className="p-3 text-xs">
                          <div className="flex justify-between font-bold">
                            <span>{safeStr(pc.trackingCode || pc.id)}</span>
                            <span className="uppercase text-[10px]">{safeStr(pc.status)}</span>
                          </div>
                          <p className="text-[11px] text-neutral-500 mt-0.5">{safeStr(pc.pickupAddress)} → {safeStr(pc.dropoffAddress)}</p>
                        </div>
                      ))}
                      {parcels.length === 0 && <p className="p-4 text-xs text-neutral-400">Hakuna vifurushi.</p>}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {!loading && !error && dossier && activeTab === 'logs_raw' && (
              <div className="space-y-5">
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                  <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 font-bold text-xs">
                    Matukio & Kumbukumbu za Matumizi ({activityLogs.length})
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
                    {activityLogs.length === 0 && <p className="p-4 text-xs text-neutral-400">Hakuna rekodi za matumizi ya hivi karibuni.</p>}
                  </div>
                </div>

                {p && (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                    <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 font-bold text-xs">
                      Taarifa Zote za Akaunti (Zilizosafishwa Siri)
                    </div>
                    <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-80 overflow-y-auto">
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

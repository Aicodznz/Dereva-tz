import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  Loader2,
  MapPin,
  Send,
  ShoppingBasket,
  Store,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { db } from '../../firebase';
import { getAuthHeaders } from '../../lib/authHeaders';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { computeHybridRevenueReport, resolveVendorModeState } from '../../lib/vendorMode';

interface HybridAndShopperPanelProps {
  orders: any[];
  users?: any[];
  businessConfig: Record<string, any>;
}

const SHOPPER_STATUS_OPTIONS = [
  { value: 'pending', label: 'Inasubiri' },
  { value: 'shopping', label: 'Inanunuliwa Sokoni' },
  { value: 'out_for_delivery', label: 'Iko Njiani' },
  { value: 'delivered', label: 'Imefikishwa' },
  { value: 'cancelled', label: 'Imeghairiwa' },
];

function normalizeEpoch(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val?.toMillis === 'function') return val.toMillis();
  if (typeof val?.seconds === 'number') return val.seconds * 1000;
  const parsed = Date.parse(String(val));
  return Number.isNaN(parsed) ? 0 : parsed;
}

export default function HybridAndShopperPanel({
  orders,
  users = [],
  businessConfig,
}: HybridAndShopperPanelProps) {
  const modeState = resolveVendorModeState(businessConfig);
  const report = useMemo(() => computeHybridRevenueReport(orders, businessConfig), [orders, businessConfig]);

  const shopperOrders = useMemo(
    () =>
      (Array.isArray(orders) ? orders : [])
        .filter((o) => o && (o.type === 'personal_shopper' || o.category === 'personal_shopper'))
        .sort((a, b) => normalizeEpoch(b.createdAt) - normalizeEpoch(a.createdAt)),
    [orders]
  );

  const driverOptions = useMemo(
    () =>
      (Array.isArray(users) ? users : []).filter(
        (u) => u && (u.role === 'driver' || u.role === 'rider' || u.isDriver === true)
      ),
    [users]
  );

  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'active' | 'done'>('all');
  const [drafts, setDrafts] = useState<
    Record<string, { actualTotal: string; serviceFee: string; assignedTo: string; status: string; note: string }>
  >({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const visibleShopperOrders = useMemo(() => {
    return shopperOrders.filter((o) => {
      const st = String(o.status || 'pending').toLowerCase();
      if (statusFilter === 'pending') return st === 'pending';
      if (statusFilter === 'active') return st === 'shopping' || st === 'out_for_delivery';
      if (statusFilter === 'done') return st === 'delivered' || st === 'completed' || st === 'cancelled';
      return true;
    });
  }, [shopperOrders, statusFilter]);

  const getDraft = (order: any) => {
    return (
      drafts[order.id] || {
        actualTotal: String(order.actualTotal ?? (order.estimatedBudget || '')),
        serviceFee: String(order.serviceFee ?? 0),
        assignedTo: String(order.assignedShopperName || order.driverName || ''),
        status: String(order.status || 'pending'),
        note: String(order.shopperNote || ''),
      }
    );
  };

  const setDraftField = (orderId: string, order: any, field: string, value: string) => {
    const current = getDraft(order);
    setDrafts((prev) => ({
      ...prev,
      [orderId]: { ...current, [field]: value },
    }));
  };

  const handleSaveShopperOrder = async (order: any, notifyCustomer: boolean) => {
    if (!order?.id) return;
    const d = getDraft(order);
    const actualNum = Math.max(0, Math.round(Number(d.actualTotal) || 0));
    const feeNum = Math.max(0, Math.round(Number(d.serviceFee) || 0));
    const combinedTotal = actualNum + feeNum;

    setSavingId(order.id);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        status: d.status,
        actualTotal: actualNum,
        serviceFee: feeNum,
        totalAmount: combinedTotal || Number(order.estimatedBudget || 0),
        assignedShopperName: d.assignedTo.trim(),
        shopperNote: d.note.trim(),
        updatedAt: serverTimestamp(),
      });

      if (notifyCustomer && order.customerPhone) {
        const resp = await fetch('/api/meta/personal-shopper-notify', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            orderId: order.id,
            bookingCode: order.bookingCode || order.id.slice(-4).toUpperCase(),
            customerPhone: order.customerPhone,
            metaSenderId: order.metaSenderId || '',
            status: d.status,
            actualTotal: actualNum,
            serviceFee: feeNum,
            assignedShopperName: d.assignedTo.trim(),
            shopperNote: d.note.trim(),
          }),
        }).catch(() => null);

        if (resp?.ok) {
          toast.success(`Oda #${order.bookingCode || order.id.slice(-4)} imehifadhiwa na mteja amejulishwa WhatsApp.`);
        } else {
          toast.success(`Oda #${order.bookingCode || order.id.slice(-4)} imehifadhiwa (ujumbe wa WhatsApp haukutumwa).`);
        }
      } else {
        toast.success(`Oda #${order.bookingCode || order.id.slice(-4)} imesasishwa.`);
      }
    } catch (err: any) {
      console.error('[HybridAndShopperPanel] Update failed:', err);
      toast.error(err?.message || 'Imeshindikana kusasisha oda.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* 1. Separated Hybrid / Platform Revenue & Commission Report */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-lg sm:text-xl font-bold tracking-tight text-neutral-900 dark:text-white">
              Ripoti ya Mapato & Kamisheni ({modeState.isHybrid ? 'Hybrid' : modeState.isSingleVendor ? 'Single Vendor' : 'Multi-Vendor'})
            </h3>
            <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400">
              Inatenganisha mauzo ya Duka Lako Rasmi, Kamisheni ya Washirika, na oda za Ninunulie Sokoni.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <Card className="rounded-3xl border border-indigo-200 dark:border-indigo-900/60 bg-white dark:bg-neutral-900 shadow-sm">
            <CardContent className="p-6 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-400">
                  Duka Lako Rasmi
                </span>
                <Store className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-neutral-900 dark:text-white">
                TZS {report.ownStore.revenueTzs.toLocaleString()}
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Oda {report.ownStore.orderCount} · Kamisheni: TZS {report.ownStore.commissionTzs.toLocaleString()}
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-3xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-neutral-900 shadow-sm">
            <CardContent className="p-6 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  Kamisheni ya Washirika
                </span>
                <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-neutral-900 dark:text-white">
                TZS {report.partners.commissionEarnedTzs.toLocaleString()}
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Oda {report.partners.orderCount} · Mauzo yao: TZS {report.partners.gmvTzs.toLocaleString()}
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-3xl border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-neutral-900 shadow-sm">
            <CardContent className="p-6 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                  Ninunulie Sokoni (#SHP)
                </span>
                <ShoppingBasket className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-neutral-900 dark:text-white">
                {report.personalShopper.orderCount} <span className="text-sm font-medium text-neutral-500">oda</span>
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Zinasubiri: {report.personalShopper.pendingCount} · Zimekamilika: {report.personalShopper.completedCount}
              </p>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* 2. Personal Shopper (#SHP-...) Queue */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-lg sm:text-xl font-bold tracking-tight text-neutral-900 dark:text-white">
              Oda za Ninunulie Sokoni (WhatsApp & App)
            </h3>
            <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400">
              Weka bei halisi ya sokoni, ada ya huduma, mteue mnunuzi/dereva, kisha umjulishe mteja moja kwa moja.
            </p>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-800">
            {[
              { id: 'all', label: `Zote (${shopperOrders.length})` },
              { id: 'pending', label: 'Zinasubiri' },
              { id: 'active', label: 'Zinaendelea' },
              { id: 'done', label: 'Zilizokamilika' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {visibleShopperOrders.length === 0 ? (
          <Card className="rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/60">
            <CardContent className="p-8 text-center space-y-2">
              <ShoppingBasket className="w-8 h-8 mx-auto text-neutral-400" />
              <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                Hakuna oda za Ninunulie Sokoni kwa kichujio hiki.
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Wateja wakituma orodha WhatsApp (*Ninunulie sokoni*) au kwenye App, oda zitaonekana hapa papo hapo.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {visibleShopperOrders.map((order) => {
              const draft = getDraft(order);
              const items: string[] = Array.isArray(order.shoppingList)
                ? order.shoppingList
                : Array.isArray(order.items)
                ? order.items.map((it: any) => (typeof it === 'string' ? it : it.name)).filter(Boolean)
                : [];
              const code = String(order.bookingCode || order.id.slice(-4)).toUpperCase();
              const isSaving = savingId === order.id;

              return (
                <Card
                  key={order.id}
                  className="rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm"
                >
                  <CardContent className="p-5 sm:p-6 space-y-4">
                    <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-neutral-900 dark:text-white">#{code}</span>
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                            {order.source === 'app' ? 'App/Web' : 'WhatsApp'}
                          </span>
                          <span className="text-xs text-neutral-500 dark:text-neutral-400">
                            · {order.customerName || 'Mteja'} ({order.customerPhone || '-'})
                          </span>
                        </div>
                        <p className="text-xs text-neutral-600 dark:text-neutral-300 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                          <span>
                            <strong>Soko:</strong> {order.marketArea || '-'} · <strong>Kuletewa:</strong> {order.deliveryAddress || '-'}
                          </span>
                        </p>
                      </div>
                      {Number(order.estimatedBudget || 0) > 0 && (
                        <div className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 shrink-0">
                          Bajeti ya mteja: <span className="tabular-nums">TZS {Number(order.estimatedBudget).toLocaleString()}</span>
                        </div>
                      )}
                    </div>

                    {items.length > 0 && (
                      <div className="rounded-2xl bg-neutral-50 dark:bg-neutral-800/70 p-3.5 text-xs text-neutral-800 dark:text-neutral-200 space-y-1">
                        <p className="font-semibold text-neutral-600 dark:text-neutral-400">Orodha ya bidhaa:</p>
                        <ul className="list-disc list-inside space-y-0.5">
                          {items.map((it, idx) => (
                            <li key={`${order.id}-it-${idx}`}>{it}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
                          Bei Halisi Sokoni (TZS)
                        </label>
                        <Input
                          type="number"
                          min={0}
                          value={draft.actualTotal}
                          onChange={(e) => setDraftField(order.id, order, 'actualTotal', e.target.value)}
                          placeholder="Mf. 24000"
                          className="h-10 rounded-xl tabular-nums text-xs"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
                          Ada ya Huduma (TZS)
                        </label>
                        <Input
                          type="number"
                          min={0}
                          value={draft.serviceFee}
                          onChange={(e) => setDraftField(order.id, order, 'serviceFee', e.target.value)}
                          placeholder="Mf. 3000"
                          className="h-10 rounded-xl tabular-nums text-xs"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 flex items-center gap-1">
                          <UserCheck className="w-3 h-3" /> Mnunuzi / Dereva
                        </label>
                        <Input
                          list={`shopper-drivers-${order.id}`}
                          value={draft.assignedTo}
                          onChange={(e) => setDraftField(order.id, order, 'assignedTo', e.target.value)}
                          placeholder="Andika jina / chagua"
                          className="h-10 rounded-xl text-xs"
                        />
                        {driverOptions.length > 0 && (
                          <datalist id={`shopper-drivers-${order.id}`}>
                            {driverOptions.map((drv, i) => (
                              <option key={drv.id || i} value={drv.displayName || drv.name || drv.phoneNumber || ''} />
                            ))}
                          </datalist>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
                          Hali ya Oda
                        </label>
                        <select
                          value={draft.status}
                          onChange={(e) => setDraftField(order.id, order, 'status', e.target.value)}
                          className="w-full h-10 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 text-xs text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                        >
                          {SHOPPER_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                      <Input
                        value={draft.note}
                        onChange={(e) => setDraftField(order.id, order, 'note', e.target.value)}
                        placeholder="Ujumbe wa ziada kwa mteja (hiari, mf. Nyanya zilikuwa Tsh 2,500/kg)"
                        className="h-10 rounded-xl text-xs flex-1"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          disabled={isSaving}
                          onClick={() => handleSaveShopperOrder(order, false)}
                          className="h-10 rounded-xl text-xs font-semibold"
                        >
                          {isSaving ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />}
                          Hifadhi
                        </Button>
                        <Button
                          type="button"
                          disabled={isSaving || !order.customerPhone}
                          onClick={() => handleSaveShopperOrder(order, true)}
                          className="h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                        >
                          <Send className="w-3.5 h-3.5 mr-1.5" />
                          Hifadhi & Mjulishe WhatsApp
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Check, Loader2, ShieldCheck, Store, Building2 } from 'lucide-react';
import { toast } from 'sonner';
import { db } from '../../firebase';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  DEFAULT_MULTI_VENDOR_SETTINGS,
  DEFAULT_SINGLE_VENDOR_SETTINGS,
  MultiVendorSettings,
  SingleVendorSettings,
  VendorPlatformMode,
  normalizeMultiVendorSettings,
  normalizeSingleVendorSettings,
  resolveVendorModeState,
} from '../../lib/vendorMode';

interface VendorOption {
  id?: string;
  businessName?: string;
  category?: string;
  status?: string;
}

interface VendorModeSwitchPanelProps {
  businessConfig: Record<string, any>;
  setBusinessConfig: React.Dispatch<React.SetStateAction<any>>;
  vendors: VendorOption[];
}

export default function VendorModeSwitchPanel({
  businessConfig,
  setBusinessConfig,
  vendors,
}: VendorModeSwitchPanelProps) {
  const resolved = resolveVendorModeState(businessConfig);
  const [mode, setMode] = useState<VendorPlatformMode>(resolved.mode);
  const [singleSettings, setSingleSettings] = useState<SingleVendorSettings>(resolved.singleVendor);
  const [multiSettings, setMultiSettings] = useState<MultiVendorSettings>(resolved.multiVendor);
  const [savingTarget, setSavingTarget] = useState<'mode' | 'single' | 'multi' | null>(null);

  // Sync local drafts when Firestore snapshot updates
  useEffect(() => {
    const next = resolveVendorModeState(businessConfig);
    setMode(next.mode);
    setSingleSettings(next.singleVendor);
    setMultiSettings(next.multiVendor);
  }, [
    businessConfig?.vendorMode,
    JSON.stringify(businessConfig?.singleVendorSettings || DEFAULT_SINGLE_VENDOR_SETTINGS),
    JSON.stringify(businessConfig?.multiVendorSettings || DEFAULT_MULTI_VENDOR_SETTINGS),
  ]);

  const activeVendors = vendors.filter((v) => v && v.id && v.businessName);

  const persistModeSwitch = async (nextMode: VendorPlatformMode) => {
    if (nextMode === 'single_vendor' && singleSettings.restrictCatalogToPrimary && !singleSettings.primaryVendorId) {
      toast.warning(
        'Umechagua Single Vendor, lakini bado hujachagua Duka Kuu. Chagua Duka Kuu hapo chini ili wateja waone duka hilo pekee.'
      );
    }
    setSavingTarget('mode');
    try {
      // Only update vendorMode via merge:true so BOTH singleVendorSettings and multiVendorSettings remain untouched
      await setDoc(
        doc(db, 'config', 'business'),
        {
          vendorMode: nextMode,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setMode(nextMode);
      setBusinessConfig((prev: any) => ({
        ...prev,
        vendorMode: nextMode,
      }));
      toast.success(
        nextMode === 'single_vendor'
          ? 'Mfumo umehamia Single Vendor. Mipangilio na data ya Multi-Vendor imehifadhiwa salama.'
          : 'Mfumo umehamia Multi-Vendor. Mipangilio na data ya Single Vendor imehifadhiwa salama.'
      );
    } catch (err: any) {
      console.error('[VendorModeSwitchPanel] Failed to switch vendorMode:', err);
      toast.error(err?.message || 'Imeshindikana kubadili hali ya mfumo.');
    } finally {
      setSavingTarget(null);
    }
  };

  const persistSingleVendorSettings = async () => {
    setSavingTarget('single');
    try {
      const clean = normalizeSingleVendorSettings(singleSettings);
      // Isolated write: updates ONLY singleVendorSettings
      await setDoc(
        doc(db, 'config', 'business'),
        {
          singleVendorSettings: clean,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setSingleSettings(clean);
      setBusinessConfig((prev: any) => ({
        ...prev,
        singleVendorSettings: clean,
      }));
      toast.success('Mipangilio ya Single Vendor imehifadhiwa bila kuathiri Multi-Vendor.');
    } catch (err: any) {
      console.error('[VendorModeSwitchPanel] Failed to save singleVendorSettings:', err);
      toast.error(err?.message || 'Imeshindikana kuhifadhi mipangilio ya Single Vendor.');
    } finally {
      setSavingTarget(null);
    }
  };

  const persistMultiVendorSettings = async () => {
    setSavingTarget('multi');
    try {
      const clean = normalizeMultiVendorSettings(multiSettings);
      // Isolated write: updates ONLY multiVendorSettings
      await setDoc(
        doc(db, 'config', 'business'),
        {
          multiVendorSettings: clean,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setMultiSettings(clean);
      setBusinessConfig((prev: any) => ({
        ...prev,
        multiVendorSettings: clean,
      }));
      toast.success('Mipangilio ya Multi-Vendor imehifadhiwa bila kuathiri Single Vendor.');
    } catch (err: any) {
      console.error('[VendorModeSwitchPanel] Failed to save multiVendorSettings:', err);
      toast.error(err?.message || 'Imeshindikana kuhifadhi mipangilio ya Multi-Vendor.');
    } finally {
      setSavingTarget(null);
    }
  };

  const selectedPrimaryVendor = activeVendors.find((v) => v.id === singleSettings.primaryVendorId);

  return (
    <section className="space-y-6">
      <Card className="rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm overflow-hidden">
        <CardContent className="p-6 sm:p-8 space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1.5">
              <h3 className="text-lg sm:text-xl font-bold tracking-tight text-neutral-900 dark:text-white">
                Hali ya Mfumo wa Wauzaji (Single Vendor / Multi-Vendor)
              </h3>
              <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 max-w-2xl leading-relaxed">
                Badilisha mfumo kati ya duka moja (Single Vendor) na soko la maduka mengi (Multi-Vendor).
                Kila hali ina mipangilio yake iliyotenganishwa — kubadili hakufuti maduka, bidhaa, oda wala salio lolote.
              </p>
            </div>

            <div className="inline-flex items-center p-1 rounded-xl bg-neutral-100 dark:bg-neutral-800 shrink-0">
              <button
                type="button"
                disabled={savingTarget !== null}
                onClick={() => persistModeSwitch('single_vendor')}
                className={`min-h-[42px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                  mode === 'single_vendor'
                    ? 'bg-orange-600 text-white shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <Store className="w-4 h-4 shrink-0" />
                <span>Single Vendor</span>
              </button>
              <button
                type="button"
                disabled={savingTarget !== null}
                onClick={() => persistModeSwitch('multi_vendor')}
                className={`min-h-[42px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                  mode === 'multi_vendor'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <Building2 className="w-4 h-4 shrink-0" />
                <span>Multi-Vendor</span>
              </button>
            </div>
          </div>

          <div className="flex items-start gap-2.5 text-xs text-neutral-600 dark:text-neutral-300 pt-3 border-t border-neutral-100 dark:border-neutral-800">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Hali inayotumika sasa:{' '}
              <strong className="text-neutral-900 dark:text-white">
                {mode === 'single_vendor' ? 'Single Vendor (Duka Moja)' : 'Multi-Vendor (Maduka Mengi)'}
              </strong>
              {' · '}Mipangilio ya hali nyingine inabaki imehifadhiwa bila kubadilishwa.
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Two strictly isolated settings panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Single Vendor Isolated Configuration */}
        <Card
          className={`rounded-3xl border shadow-sm transition-colors flex flex-col ${
            mode === 'single_vendor'
              ? 'border-orange-500/60 bg-white dark:bg-neutral-900'
              : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/60'
          }`}
        >
          <CardContent className="p-6 sm:p-7 space-y-5 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h4 className="text-base font-bold text-neutral-900 dark:text-white">
                  Mipangilio ya Single Vendor
                </h4>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {mode === 'single_vendor' ? 'Inatumika sasa · Imetenganishwa' : 'Imehifadhiwa salama · Haigusi Multi-Vendor'}
                </p>
              </div>
              <Store className={`w-5 h-5 shrink-0 ${mode === 'single_vendor' ? 'text-orange-600' : 'text-neutral-400'}`} />
            </div>

            <div className="space-y-4 flex-1">
              <div className="space-y-1.5">
                <Label htmlFor="sv-primary-vendor" className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Chagua Duka Kuu (Primary Store)
                </Label>
                <select
                  id="sv-primary-vendor"
                  value={singleSettings.primaryVendorId}
                  onChange={(e) =>
                    setSingleSettings((prev) => ({ ...prev, primaryVendorId: e.target.value }))
                  }
                  className="w-full h-11 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 text-sm text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="">-- Chagua duka kuu --</option>
                  {activeVendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.businessName} {v.category ? `(${v.category})` : ''}
                    </option>
                  ))}
                </select>
                {selectedPrimaryVendor && (
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Duka lililochaguliwa: <strong className="text-neutral-800 dark:text-neutral-200">{selectedPrimaryVendor.businessName}</strong>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sv-title" className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Kichwa cha Duka Kuu (Hiari)
                </Label>
                <Input
                  id="sv-title"
                  value={singleSettings.storefrontTitle}
                  onChange={(e) =>
                    setSingleSettings((prev) => ({ ...prev, storefrontTitle: e.target.value }))
                  }
                  placeholder="Mf. Duka Kuu la Papo Hapo"
                  className="h-11 rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sv-subtitle" className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Maelezo mafupi
                </Label>
                <Input
                  id="sv-subtitle"
                  value={singleSettings.storefrontSubtitle}
                  onChange={(e) =>
                    setSingleSettings((prev) => ({ ...prev, storefrontSubtitle: e.target.value }))
                  }
                  placeholder="Agiza moja kwa moja kutoka duka letu kuu."
                  className="h-11 rounded-xl"
                />
              </div>

              <div className="space-y-3 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      Ficha maduka mengine kwa wateja
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Inaficha tu kwenye orodha; haifuti data ya maduka mengine.
                    </p>
                  </div>
                  <Switch
                    checked={singleSettings.restrictCatalogToPrimary}
                    onCheckedChange={(val) =>
                      setSingleSettings((prev) => ({ ...prev, restrictCatalogToPrimary: val }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      Sitisha usajili wa wauzaji wapya
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Inaficha chaguo la kujisajili kama Muuzaji ukiwa Single Vendor.
                    </p>
                  </div>
                  <Switch
                    checked={singleSettings.pauseNewVendorSignups}
                    onCheckedChange={(val) =>
                      setSingleSettings((prev) => ({ ...prev, pauseNewVendorSignups: val }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      Onyesha bango la duka kuu
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Kitufe cha moja kwa moja kuingia dukani kutoka ukurasa mkuu.
                    </p>
                  </div>
                  <Switch
                    checked={singleSettings.highlightStoreBanner}
                    onCheckedChange={(val) =>
                      setSingleSettings((prev) => ({ ...prev, highlightStoreBanner: val }))
                    }
                  />
                </div>
              </div>
            </div>

            <Button
              type="button"
              onClick={persistSingleVendorSettings}
              disabled={savingTarget !== null}
              className="w-full h-11 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
            >
              {savingTarget === 'single' ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Check className="w-4 h-4 mr-2" />
              )}
              Hifadhi Mipangilio ya Single Vendor
            </Button>
          </CardContent>
        </Card>

        {/* Multi-Vendor Isolated Configuration */}
        <Card
          className={`rounded-3xl border shadow-sm transition-colors flex flex-col ${
            mode === 'multi_vendor'
              ? 'border-emerald-500/60 bg-white dark:bg-neutral-900'
              : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/60'
          }`}
        >
          <CardContent className="p-6 sm:p-7 space-y-5 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h4 className="text-base font-bold text-neutral-900 dark:text-white">
                  Mipangilio ya Multi-Vendor
                </h4>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {mode === 'multi_vendor' ? 'Inatumika sasa · Imetenganishwa' : 'Imehifadhiwa salama · Haigusi Single Vendor'}
                </p>
              </div>
              <Building2 className={`w-5 h-5 shrink-0 ${mode === 'multi_vendor' ? 'text-emerald-600' : 'text-neutral-400'}`} />
            </div>

            <div className="space-y-4 flex-1">
              <div className="flex items-center justify-between gap-4 py-2">
                <div>
                  <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                    Ruhusu wauzaji wapya kujisajili
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Wafanyabiashara wa nje wanaweza kufungua maduka yao mtandaoni.
                  </p>
                </div>
                <Switch
                  checked={multiSettings.allowVendorSelfSignup}
                  onCheckedChange={(val) =>
                    setMultiSettings((prev) => ({ ...prev, allowVendorSelfSignup: val }))
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4 py-2 border-t border-neutral-100 dark:border-neutral-800">
                <div>
                  <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                    Onyesha orodha ya maduka yote
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Wateja wanaona na kulinganisha maduka yote yaliyosajiliwa.
                  </p>
                </div>
                <Switch
                  checked={multiSettings.showAllVendorsSection}
                  onCheckedChange={(val) =>
                    setMultiSettings((prev) => ({ ...prev, showAllVendorsSection: val }))
                  }
                />
              </div>

              <div className="space-y-1.5 pt-3 border-t border-neutral-100 dark:border-neutral-800">
                <Label htmlFor="mv-commission" className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Kamisheni ya kawaida ya soko (%)
                </Label>
                <Input
                  id="mv-commission"
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={multiSettings.defaultCommissionPercent}
                  onChange={(e) =>
                    setMultiSettings((prev) => ({
                      ...prev,
                      defaultCommissionPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                    }))
                  }
                  className="h-11 rounded-xl tabular-nums max-w-[180px]"
                />
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Inahifadhiwa kwa ajili ya Multi-Vendor pekee; haiathiri mauzo ya Single Vendor.
                </p>
              </div>
            </div>

            <Button
              type="button"
              onClick={persistMultiVendorSettings}
              disabled={savingTarget !== null}
              className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              {savingTarget === 'multi' ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Check className="w-4 h-4 mr-2" />
              )}
              Hifadhi Mipangilio ya Multi-Vendor
            </Button>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

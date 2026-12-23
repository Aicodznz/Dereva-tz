import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Check, Loader2, ShieldCheck, Store, Building2, Layers } from 'lucide-react';
import { toast } from 'sonner';
import { db } from '../../firebase';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  DEFAULT_HYBRID_SETTINGS,
  DEFAULT_MULTI_VENDOR_SETTINGS,
  DEFAULT_SINGLE_VENDOR_SETTINGS,
  HybridSettings,
  MultiVendorSettings,
  PLATFORM_SERVICE_OPTIONS,
  SingleVendorSettings,
  VendorPlatformMode,
  normalizeHybridSettings,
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
  const [hybridSettings, setHybridSettings] = useState<HybridSettings>(resolved.hybrid);
  const [multiSettings, setMultiSettings] = useState<MultiVendorSettings>(resolved.multiVendor);
  const [savingTarget, setSavingTarget] = useState<'mode' | 'single' | 'hybrid' | 'multi' | null>(null);

  // Sync local drafts when Firestore snapshot updates
  useEffect(() => {
    const next = resolveVendorModeState(businessConfig);
    setMode(next.mode);
    setSingleSettings(next.singleVendor);
    setHybridSettings(next.hybrid);
    setMultiSettings(next.multiVendor);
  }, [
    businessConfig?.vendorMode,
    JSON.stringify(businessConfig?.singleVendorSettings || DEFAULT_SINGLE_VENDOR_SETTINGS),
    JSON.stringify(businessConfig?.hybridSettings || DEFAULT_HYBRID_SETTINGS),
    JSON.stringify(businessConfig?.multiVendorSettings || DEFAULT_MULTI_VENDOR_SETTINGS),
  ]);

  const activeVendors = vendors.filter((v) => v && v.id && v.businessName);

  const persistModeSwitch = async (nextMode: VendorPlatformMode) => {
    if (nextMode === 'single_vendor' && singleSettings.restrictCatalogToPrimary && !singleSettings.primaryVendorId) {
      toast.warning(
        'Umechagua Single Vendor, lakini bado hujachagua Duka Kuu. Chagua Duka Kuu hapo chini ili wateja waone duka hilo pekee.'
      );
    }
    if (nextMode === 'hybrid' && !hybridSettings.primaryVendorId) {
      toast.warning(
        'Umechagua Hybrid, lakini bado hujachagua Duka Lako Rasmi. Chagua duka lako hapo chini ili liwekwe juu kabisa.'
      );
    }
    setSavingTarget('mode');
    try {
      // Only update vendorMode via merge:true so ALL three settings buckets remain completely untouched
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
          ? 'Mfumo umehamia Single Vendor. Mipangilio ya Hybrid na Multi-Vendor imehifadhiwa salama.'
          : nextMode === 'hybrid'
          ? 'Mfumo umehamia Hybrid (Duka Lako + Washirika). Mipangilio mingine imehifadhiwa salama.'
          : 'Mfumo umehamia Multi-Vendor. Mipangilio ya Single Vendor na Hybrid imehifadhiwa salama.'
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
      toast.success('Mipangilio ya Single Vendor imehifadhiwa bila kuathiri Hybrid au Multi-Vendor.');
    } catch (err: any) {
      console.error('[VendorModeSwitchPanel] Failed to save singleVendorSettings:', err);
      toast.error(err?.message || 'Imeshindikana kuhifadhi mipangilio ya Single Vendor.');
    } finally {
      setSavingTarget(null);
    }
  };

  const persistHybridSettings = async () => {
    setSavingTarget('hybrid');
    try {
      const clean = normalizeHybridSettings(hybridSettings);
      // Isolated write: updates ONLY hybridSettings
      await setDoc(
        doc(db, 'config', 'business'),
        {
          hybridSettings: clean,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setHybridSettings(clean);
      setBusinessConfig((prev: any) => ({
        ...prev,
        hybridSettings: clean,
      }));
      toast.success('Mipangilio ya Hybrid imehifadhiwa bila kuathiri Single Vendor au Multi-Vendor.');
    } catch (err: any) {
      console.error('[VendorModeSwitchPanel] Failed to save hybridSettings:', err);
      toast.error(err?.message || 'Imeshindikana kuhifadhi mipangilio ya Hybrid.');
    } finally {
      setSavingTarget(null);
    }
  };

  const persistMultiVendorSettings = async () => {
    setSavingTarget('multi');
    try {
      const clean = normalizeMultiVendorSettings(multiSettings);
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
      toast.success('Mipangilio ya Multi-Vendor imehifadhiwa bila kuathiri Single Vendor au Hybrid.');
    } catch (err: any) {
      console.error('[VendorModeSwitchPanel] Failed to save multiVendorSettings:', err);
      toast.error(err?.message || 'Imeshindikana kuhifadhi mipangilio ya Multi-Vendor.');
    } finally {
      setSavingTarget(null);
    }
  };

  const toggleHiddenService = (
    list: string[],
    serviceId: string
  ): string[] => {
    const id = serviceId.toLowerCase();
    return list.includes(id) ? list.filter((s) => s !== id) : [...list, id];
  };

  const renderServicePicker = (
    hiddenServices: string[],
    onToggle: (serviceId: string) => void,
    accentClass: string
  ) => (
    <div className="space-y-2 pt-3 border-t border-neutral-100 dark:border-neutral-800">
      <div>
        <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
          Huduma zinazoonekana (App & WhatsApp)
        </p>
        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
          Bonyeza kuficha au kuonyesha huduma kwenye hali hii pekee.
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {PLATFORM_SERVICE_OPTIONS.map((srv) => {
          const isHidden = hiddenServices.includes(srv.id);
          return (
            <button
              key={srv.id}
              type="button"
              onClick={() => onToggle(srv.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer border ${
                isHidden
                  ? 'border-neutral-200 dark:border-neutral-700 text-neutral-400 line-through bg-transparent'
                  : accentClass
              }`}
            >
              {srv.label}
            </button>
          );
        })}
      </div>
    </div>
  );

  const selectedPrimaryVendor = activeVendors.find((v) => v.id === singleSettings.primaryVendorId);
  const selectedHybridVendor = activeVendors.find((v) => v.id === hybridSettings.primaryVendorId);

  const activeModeLabel =
    mode === 'single_vendor'
      ? 'Single Vendor (Duka Moja)'
      : mode === 'hybrid'
      ? 'Hybrid (Duka Lako + Washirika)'
      : 'Multi-Vendor (Maduka Mengi)';

  return (
    <section className="space-y-6">
      <Card className="rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm overflow-hidden">
        <CardContent className="p-6 sm:p-8 space-y-6">
          <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
            <div className="space-y-1.5">
              <h3 className="text-lg sm:text-xl font-bold tracking-tight text-neutral-900 dark:text-white">
                Hali ya Mfumo wa Wauzaji (Single / Hybrid / Multi-Vendor)
              </h3>
              <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 max-w-2xl leading-relaxed">
                Badilisha kati ya Duka Moja, Hybrid (duka lako rasmi juu pamoja na maduka ya washirika), au
                Multi-Vendor. Kila hali ina mipangilio yake iliyotenganishwa — kubadili hakufuti maduka, bidhaa, oda wala salio.
              </p>
            </div>

            <div className="inline-flex flex-wrap items-center p-1 rounded-xl bg-neutral-100 dark:bg-neutral-800 shrink-0 gap-1">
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
                onClick={() => persistModeSwitch('hybrid')}
                className={`min-h-[42px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                  mode === 'hybrid'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <Layers className="w-4 h-4 shrink-0" />
                <span>Hybrid</span>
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
              <strong className="text-neutral-900 dark:text-white">{activeModeLabel}</strong>
              {' · '}Mipangilio ya hali nyingine mbili inabaki imehifadhiwa bila kubadilishwa.
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Three strictly isolated settings panels */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-stretch">
        {/* 1. Single Vendor Isolated Configuration */}
        <Card
          className={`rounded-3xl border shadow-sm transition-colors flex flex-col ${
            mode === 'single_vendor'
              ? 'border-orange-500/60 bg-white dark:bg-neutral-900'
              : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/60'
          }`}
        >
          <CardContent className="p-6 space-y-5 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h4 className="text-base font-bold text-neutral-900 dark:text-white">
                  Single Vendor
                </h4>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {mode === 'single_vendor' ? 'Inatumika sasa · Imetenganishwa' : 'Imehifadhiwa salama'}
                </p>
              </div>
              <Store className={`w-5 h-5 shrink-0 ${mode === 'single_vendor' ? 'text-orange-600' : 'text-neutral-400'}`} />
            </div>

            <div className="space-y-4 flex-1">
              <div className="space-y-1.5">
                <Label htmlFor="sv-primary-vendor" className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Chagua Duka Kuu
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
                    Duka: <strong className="text-neutral-800 dark:text-neutral-200">{selectedPrimaryVendor.businessName}</strong>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sv-title" className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Kichwa cha Duka (Hiari)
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
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      Ficha maduka mengine
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Inaficha tu kwenye orodha; haifuti data.
                    </p>
                  </div>
                  <Switch
                    checked={singleSettings.restrictCatalogToPrimary}
                    onCheckedChange={(val) =>
                      setSingleSettings((prev) => ({ ...prev, restrictCatalogToPrimary: val }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      Sitisha usajili mpya
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Inasitisha usajili wa wauzaji wapya Web & WhatsApp.
                    </p>
                  </div>
                  <Switch
                    checked={singleSettings.pauseNewVendorSignups}
                    onCheckedChange={(val) =>
                      setSingleSettings((prev) => ({ ...prev, pauseNewVendorSignups: val }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      Onyesha bango kuu
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Bango la kuingia dukani juu ya ukurasa.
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

              {renderServicePicker(
                singleSettings.hiddenServices,
                (id) =>
                  setSingleSettings((prev) => ({
                    ...prev,
                    hiddenServices: toggleHiddenService(prev.hiddenServices, id),
                  })),
                'border-orange-500/40 bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300'
              )}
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
              Hifadhi Single Vendor
            </Button>
          </CardContent>
        </Card>

        {/* 2. Hybrid Isolated Configuration */}
        <Card
          className={`rounded-3xl border shadow-sm transition-colors flex flex-col ${
            mode === 'hybrid'
              ? 'border-indigo-500/70 bg-white dark:bg-neutral-900'
              : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/60'
          }`}
        >
          <CardContent className="p-6 space-y-5 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h4 className="text-base font-bold text-neutral-900 dark:text-white">
                  Hybrid (Inayopendekezwa)
                </h4>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {mode === 'hybrid' ? 'Inatumika sasa · Duka Lako + Washirika' : 'Imehifadhiwa salama'}
                </p>
              </div>
              <Layers className={`w-5 h-5 shrink-0 ${mode === 'hybrid' ? 'text-indigo-600' : 'text-neutral-400'}`} />
            </div>

            <div className="space-y-4 flex-1">
              <div className="space-y-1.5">
                <Label htmlFor="hyb-primary-vendor" className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Chagua Duka Lako Rasmi
                </Label>
                <select
                  id="hyb-primary-vendor"
                  value={hybridSettings.primaryVendorId}
                  onChange={(e) =>
                    setHybridSettings((prev) => ({ ...prev, primaryVendorId: e.target.value }))
                  }
                  className="w-full h-11 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 text-sm text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">-- Chagua duka lako rasmi --</option>
                  {activeVendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.businessName} {v.category ? `(${v.category})` : ''}
                    </option>
                  ))}
                </select>
                {selectedHybridVendor && (
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Duka Rasmi: <strong className="text-neutral-800 dark:text-neutral-200">{selectedHybridVendor.businessName}</strong>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="hyb-badge" className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    Lebo Rasmi
                  </Label>
                  <Input
                    id="hyb-badge"
                    value={hybridSettings.officialBadgeText}
                    onChange={(e) =>
                      setHybridSettings((prev) => ({ ...prev, officialBadgeText: e.target.value }))
                    }
                    placeholder="Duka Rasmi"
                    className="h-11 rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="hyb-title" className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    Kichwa (Hiari)
                  </Label>
                  <Input
                    id="hyb-title"
                    value={hybridSettings.storefrontTitle}
                    onChange={(e) =>
                      setHybridSettings((prev) => ({ ...prev, storefrontTitle: e.target.value }))
                    }
                    placeholder="Papo Hapo Store"
                    className="h-11 rounded-xl"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="hyb-subtitle" className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Maelezo mafupi
                </Label>
                <Input
                  id="hyb-subtitle"
                  value={hybridSettings.storefrontSubtitle}
                  onChange={(e) =>
                    setHybridSettings((prev) => ({ ...prev, storefrontSubtitle: e.target.value }))
                  }
                  placeholder="Duka letu rasmi pamoja na washirika waliothibitishwa."
                  className="h-11 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="hyb-comm-own" className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    Kamisheni yako (%)
                  </Label>
                  <Input
                    id="hyb-comm-own"
                    type="number"
                    min={0}
                    max={100}
                    step={0.5}
                    value={hybridSettings.flagshipCommissionPercent}
                    onChange={(e) =>
                      setHybridSettings((prev) => ({
                        ...prev,
                        flagshipCommissionPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      }))
                    }
                    className="h-11 rounded-xl tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="hyb-comm-partner" className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    Washirika (%)
                  </Label>
                  <Input
                    id="hyb-comm-partner"
                    type="number"
                    min={0}
                    max={100}
                    step={0.5}
                    value={hybridSettings.partnerCommissionPercent}
                    onChange={(e) =>
                      setHybridSettings((prev) => ({
                        ...prev,
                        partnerCommissionPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      }))
                    }
                    className="h-11 rounded-xl tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      Weka duka lako juu kabisa
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Linatangulia kwenye App na WhatsApp.
                    </p>
                  </div>
                  <Switch
                    checked={hybridSettings.pinFlagshipFirst}
                    onCheckedChange={(val) =>
                      setHybridSettings((prev) => ({ ...prev, pinFlagshipFirst: val }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      Ruhusu washirika kujiunga
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Wafanyabiashara wengine wanajisajili Web & WhatsApp.
                    </p>
                  </div>
                  <Switch
                    checked={hybridSettings.allowVendorSelfSignup}
                    onCheckedChange={(val) =>
                      setHybridSettings((prev) => ({ ...prev, allowVendorSelfSignup: val }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      Onyesha maduka mengine chini
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Washirika wanaonekana chini ya duka lako rasmi.
                    </p>
                  </div>
                  <Switch
                    checked={hybridSettings.showAllVendorsSection}
                    onCheckedChange={(val) =>
                      setHybridSettings((prev) => ({ ...prev, showAllVendorsSection: val }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      Onyesha bango la duka rasmi
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Bango maalum juu ya ukurasa wa mteja.
                    </p>
                  </div>
                  <Switch
                    checked={hybridSettings.highlightStoreBanner}
                    onCheckedChange={(val) =>
                      setHybridSettings((prev) => ({ ...prev, highlightStoreBanner: val }))
                    }
                  />
                </div>
              </div>

              {renderServicePicker(
                hybridSettings.hiddenServices,
                (id) =>
                  setHybridSettings((prev) => ({
                    ...prev,
                    hiddenServices: toggleHiddenService(prev.hiddenServices, id),
                  })),
                'border-indigo-500/40 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
              )}
            </div>

            <Button
              type="button"
              onClick={persistHybridSettings}
              disabled={savingTarget !== null}
              className="w-full h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
            >
              {savingTarget === 'hybrid' ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Check className="w-4 h-4 mr-2" />
              )}
              Hifadhi Hybrid
            </Button>
          </CardContent>
        </Card>

        {/* 3. Multi-Vendor Isolated Configuration */}
        <Card
          className={`rounded-3xl border shadow-sm transition-colors flex flex-col ${
            mode === 'multi_vendor'
              ? 'border-emerald-500/60 bg-white dark:bg-neutral-900'
              : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/60'
          }`}
        >
          <CardContent className="p-6 space-y-5 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h4 className="text-base font-bold text-neutral-900 dark:text-white">
                  Multi-Vendor
                </h4>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {mode === 'multi_vendor' ? 'Inatumika sasa · Imetenganishwa' : 'Imehifadhiwa salama'}
                </p>
              </div>
              <Building2 className={`w-5 h-5 shrink-0 ${mode === 'multi_vendor' ? 'text-emerald-600' : 'text-neutral-400'}`} />
            </div>

            <div className="space-y-4 flex-1">
              <div className="flex items-center justify-between gap-3 py-2">
                <div>
                  <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                    Ruhusu wauzaji wapya kujisajili
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Wafanyabiashara wa nje wanaweza kufungua maduka yao.
                  </p>
                </div>
                <Switch
                  checked={multiSettings.allowVendorSelfSignup}
                  onCheckedChange={(val) =>
                    setMultiSettings((prev) => ({ ...prev, allowVendorSelfSignup: val }))
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3 py-2 border-t border-neutral-100 dark:border-neutral-800">
                <div>
                  <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                    Onyesha orodha ya maduka yote
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Wateja wanaona na kulinganisha maduka yote.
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
                  Kamisheni ya kawaida (%)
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
                  Inahifadhiwa kwa Multi-Vendor pekee; haigusi Single Vendor wala Hybrid.
                </p>
              </div>

              {renderServicePicker(
                multiSettings.hiddenServices,
                (id) =>
                  setMultiSettings((prev) => ({
                    ...prev,
                    hiddenServices: toggleHiddenService(prev.hiddenServices, id),
                  })),
                'border-emerald-500/40 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
              )}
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
              Hifadhi Multi-Vendor
            </Button>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}


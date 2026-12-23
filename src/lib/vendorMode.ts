export type VendorPlatformMode = 'multi_vendor' | 'single_vendor' | 'hybrid';

export interface PlatformServiceOption {
  id: string;
  label: string;
  group: 'core' | 'storefront';
}

export const PLATFORM_SERVICE_OPTIONS: PlatformServiceOption[] = [
  { id: 'chakula', label: 'PapoFood', group: 'storefront' },
  { id: 'sokoni', label: 'PapoMart', group: 'storefront' },
  { id: 'maduka', label: 'PapoMall', group: 'storefront' },
  { id: 'dawa', label: 'PapoMed', group: 'storefront' },
  { id: 'saluni', label: 'PapoStyle', group: 'storefront' },
  { id: 'hoteli', label: 'PapoStay', group: 'storefront' },
  { id: 'print', label: 'PapoPrint', group: 'storefront' },
  { id: 'teksi', label: 'PapoRide', group: 'core' },
  { id: 'daladala', label: 'PapoDaladala', group: 'core' },
  { id: 'papopay', label: 'PapoPay', group: 'core' },
  { id: 'vifurushi', label: 'PapoSend', group: 'core' },
  { id: 'fundi', label: 'PapoFix', group: 'core' },
  { id: 'matukio', label: 'PapoTicket', group: 'core' },
  { id: 'bus_ticket', label: 'PapoBus', group: 'core' },
  { id: 'car_rental', label: 'PapoRent', group: 'core' },
  { id: 'supersplat', label: 'Papo3D', group: 'core' },
  { id: 'ramani', label: 'PapoMap', group: 'core' },
];

export interface SingleVendorSettings {
  /** ID of the flagship vendor shown when the platform is in Single Vendor mode */
  primaryVendorId: string;
  /** Custom headline shown for the Single Vendor flagship storefront */
  storefrontTitle: string;
  /** Custom subtitle shown for the Single Vendor flagship storefront */
  storefrontSubtitle: string;
  /** When true, hide other vendors and their products in customer discovery (never deletes them) */
  restrictCatalogToPrimary: boolean;
  /** When true, pause new third-party vendor self-registration while in Single Vendor mode */
  pauseNewVendorSignups: boolean;
  /** When true, display a dedicated flagship storefront banner on the customer dashboard */
  highlightStoreBanner: boolean;
  /** Service IDs hidden exclusively when running in Single Vendor mode */
  hiddenServices: string[];
}

export interface MultiVendorSettings {
  /** Allow new third-party merchants/vendors to register when in Multi-Vendor mode */
  allowVendorSelfSignup: boolean;
  /** Show the multi-vendor marketplace directory section on the customer dashboard */
  showAllVendorsSection: boolean;
  /** Default marketplace commission percentage saved exclusively for Multi-Vendor mode */
  defaultCommissionPercent: number;
  /** Service IDs hidden exclusively when running in Multi-Vendor mode */
  hiddenServices: string[];
}

export interface HybridSettings {
  /** ID of the founder's own official store pinned first in Hybrid mode */
  primaryVendorId: string;
  /** Custom headline shown for the official flagship banner in Hybrid mode */
  storefrontTitle: string;
  /** Custom subtitle shown for the official flagship banner in Hybrid mode */
  storefrontSubtitle: string;
  /** Short badge label shown on the official flagship store (e.g. "Duka Rasmi") */
  officialBadgeText: string;
  /** Pin the flagship store and its products to the top of discovery lists */
  pinFlagshipFirst: boolean;
  /** Display the dedicated flagship storefront banner at the top of the customer dashboard */
  highlightStoreBanner: boolean;
  /** Allow external merchants to self-register while in Hybrid mode */
  allowVendorSelfSignup: boolean;
  /** Show partner stores below the flagship store */
  showAllVendorsSection: boolean;
  /** Commission percent applied to your own flagship store (usually 0%) */
  flagshipCommissionPercent: number;
  /** Commission percent applied to external partner stores in Hybrid mode */
  partnerCommissionPercent: number;
  /** Service IDs hidden exclusively when running in Hybrid mode */
  hiddenServices: string[];
}

export interface ResolvedVendorModeState {
  mode: VendorPlatformMode;
  isSingleVendor: boolean;
  isMultiVendor: boolean;
  isHybrid: boolean;
  singleVendor: SingleVendorSettings;
  multiVendor: MultiVendorSettings;
  hybrid: HybridSettings;
  /** Active flagship vendor ID (set in Single Vendor and Hybrid; empty in Multi-Vendor) */
  activePrimaryVendorId: string;
  /** Service IDs hidden in the currently active mode only */
  activeHiddenServices: string[];
}

export interface OrderCommissionBreakdown {
  vendorMode: VendorPlatformMode;
  isFlagshipOrder: boolean;
  commissionRate: number;
  commissionAmount: number;
  vendorNetAmount: number;
}

export interface HybridRevenueReport {
  ownStore: {
    orderCount: number;
    revenueTzs: number;
    commissionTzs: number;
  };
  partners: {
    orderCount: number;
    gmvTzs: number;
    commissionEarnedTzs: number;
    vendorNetTzs: number;
  };
  personalShopper: {
    orderCount: number;
    pendingCount: number;
    completedCount: number;
    estimatedTotalTzs: number;
    actualTotalTzs: number;
  };
}

export const DEFAULT_SINGLE_VENDOR_SETTINGS: SingleVendorSettings = {
  primaryVendorId: '',
  storefrontTitle: '',
  storefrontSubtitle: 'Agiza moja kwa moja kutoka duka letu kuu kwa huduma ya haraka.',
  restrictCatalogToPrimary: true,
  pauseNewVendorSignups: true,
  highlightStoreBanner: true,
  hiddenServices: [],
};

export const DEFAULT_MULTI_VENDOR_SETTINGS: MultiVendorSettings = {
  allowVendorSelfSignup: true,
  showAllVendorsSection: true,
  defaultCommissionPercent: 10,
  hiddenServices: [],
};

export const DEFAULT_HYBRID_SETTINGS: HybridSettings = {
  primaryVendorId: '',
  storefrontTitle: '',
  storefrontSubtitle: 'Duka letu rasmi pamoja na wafanyabiashara wengine waliothibitishwa.',
  officialBadgeText: 'Duka Rasmi',
  pinFlagshipFirst: true,
  highlightStoreBanner: true,
  allowVendorSelfSignup: true,
  showAllVendorsSection: true,
  flagshipCommissionPercent: 0,
  partnerCommissionPercent: 10,
  hiddenServices: [],
};

function normalizeHiddenServices(raw: any): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((id) => String(id || '').trim().toLowerCase())
        .filter(Boolean)
    )
  );
}

/**
 * Safely merge Single Vendor settings without touching Multi-Vendor or Hybrid fields.
 */
export function normalizeSingleVendorSettings(raw?: any): SingleVendorSettings {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    primaryVendorId: typeof src.primaryVendorId === 'string' ? src.primaryVendorId.trim() : '',
    storefrontTitle: typeof src.storefrontTitle === 'string' ? src.storefrontTitle : '',
    storefrontSubtitle:
      typeof src.storefrontSubtitle === 'string'
        ? src.storefrontSubtitle
        : DEFAULT_SINGLE_VENDOR_SETTINGS.storefrontSubtitle,
    restrictCatalogToPrimary: src.restrictCatalogToPrimary !== false,
    pauseNewVendorSignups: src.pauseNewVendorSignups !== false,
    highlightStoreBanner: src.highlightStoreBanner !== false,
    hiddenServices: normalizeHiddenServices(src.hiddenServices),
  };
}

/**
 * Safely merge Multi-Vendor settings without touching Single Vendor or Hybrid fields.
 */
export function normalizeMultiVendorSettings(raw?: any): MultiVendorSettings {
  const src = raw && typeof raw === 'object' ? raw : {};
  const parsedCommission = Number(src.defaultCommissionPercent);
  return {
    allowVendorSelfSignup: src.allowVendorSelfSignup !== false,
    showAllVendorsSection: src.showAllVendorsSection !== false,
    defaultCommissionPercent:
      Number.isFinite(parsedCommission) && parsedCommission >= 0 && parsedCommission <= 100
        ? parsedCommission
        : DEFAULT_MULTI_VENDOR_SETTINGS.defaultCommissionPercent,
    hiddenServices: normalizeHiddenServices(src.hiddenServices),
  };
}

/**
 * Safely merge Hybrid settings without touching Single Vendor or Multi-Vendor fields.
 */
export function normalizeHybridSettings(raw?: any): HybridSettings {
  const src = raw && typeof raw === 'object' ? raw : {};
  const parsedFlagshipComm = Number(src.flagshipCommissionPercent);
  const parsedPartnerComm = Number(src.partnerCommissionPercent);
  const rawBadge = typeof src.officialBadgeText === 'string' ? src.officialBadgeText.trim() : '';
  return {
    primaryVendorId: typeof src.primaryVendorId === 'string' ? src.primaryVendorId.trim() : '',
    storefrontTitle: typeof src.storefrontTitle === 'string' ? src.storefrontTitle : '',
    storefrontSubtitle:
      typeof src.storefrontSubtitle === 'string'
        ? src.storefrontSubtitle
        : DEFAULT_HYBRID_SETTINGS.storefrontSubtitle,
    officialBadgeText: rawBadge || DEFAULT_HYBRID_SETTINGS.officialBadgeText,
    pinFlagshipFirst: src.pinFlagshipFirst !== false,
    highlightStoreBanner: src.highlightStoreBanner !== false,
    allowVendorSelfSignup: src.allowVendorSelfSignup !== false,
    showAllVendorsSection: src.showAllVendorsSection !== false,
    flagshipCommissionPercent:
      Number.isFinite(parsedFlagshipComm) && parsedFlagshipComm >= 0 && parsedFlagshipComm <= 100
        ? parsedFlagshipComm
        : DEFAULT_HYBRID_SETTINGS.flagshipCommissionPercent,
    partnerCommissionPercent:
      Number.isFinite(parsedPartnerComm) && parsedPartnerComm >= 0 && parsedPartnerComm <= 100
        ? parsedPartnerComm
        : DEFAULT_HYBRID_SETTINGS.partnerCommissionPercent,
    hiddenServices: normalizeHiddenServices(src.hiddenServices),
  };
}

export function normalizeVendorMode(rawMode: any): VendorPlatformMode {
  const lower = String(rawMode || '').trim().toLowerCase();
  if (lower === 'single_vendor') return 'single_vendor';
  if (lower === 'hybrid') return 'hybrid';
  return 'multi_vendor';
}

/**
 * Single source of truth for reading the current platform vendor mode.
 * Switching `vendorMode` never mutates any nested settings object or any vendor/product record.
 */
export function resolveVendorModeState(config?: Record<string, any> | null): ResolvedVendorModeState {
  const mode = normalizeVendorMode(config?.vendorMode);
  const singleVendor = normalizeSingleVendorSettings(config?.singleVendorSettings);
  const multiVendor = normalizeMultiVendorSettings(config?.multiVendorSettings);
  const hybrid = normalizeHybridSettings(config?.hybridSettings);
  const activePrimaryVendorId =
    mode === 'single_vendor'
      ? singleVendor.primaryVendorId
      : mode === 'hybrid'
      ? hybrid.primaryVendorId
      : '';
  const activeHiddenServices =
    mode === 'single_vendor'
      ? singleVendor.hiddenServices
      : mode === 'hybrid'
      ? hybrid.hiddenServices
      : multiVendor.hiddenServices;
  return {
    mode,
    isSingleVendor: mode === 'single_vendor',
    isMultiVendor: mode === 'multi_vendor',
    isHybrid: mode === 'hybrid',
    singleVendor,
    multiVendor,
    hybrid,
    activePrimaryVendorId,
    activeHiddenServices,
  };
}

/**
 * Build an isolated Firestore merge payload preserving all three mode buckets.
 */
export function buildVendorModePatch(params: {
  mode: VendorPlatformMode;
  singleVendorSettings: SingleVendorSettings;
  multiVendorSettings: MultiVendorSettings;
  hybridSettings?: HybridSettings;
}) {
  return {
    vendorMode: params.mode,
    singleVendorSettings: normalizeSingleVendorSettings(params.singleVendorSettings),
    multiVendorSettings: normalizeMultiVendorSettings(params.multiVendorSettings),
    ...(params.hybridSettings ? { hybridSettings: normalizeHybridSettings(params.hybridSettings) } : {}),
  };
}

/**
 * Checks whether a service icon should be shown under the globally enabled config AND active mode's hiddenServices.
 */
export function isServiceVisibleInMode(
  serviceId: string,
  config?: Record<string, any> | null
): boolean {
  const id = String(serviceId || '').trim().toLowerCase();
  if (!id) return true;
  const globalCfg = (config?.services || {})[serviceId] || (config?.services || {})[id];
  if (globalCfg && globalCfg.enabled === false) {
    return false;
  }
  const state = resolveVendorModeState(config);
  return !state.activeHiddenServices.includes(id);
}

/**
 * Determine whether a vendor card should be shown in customer discovery lists.
 * Direct links to /vendor/:id and existing orders remain unaffected for backward compatibility.
 */
export function shouldShowVendorInDiscovery(
  vendor: { id?: string } | null | undefined,
  config?: Record<string, any> | null
): boolean {
  if (!vendor) return false;
  const state = resolveVendorModeState(config);
  if (state.isSingleVendor) {
    if (state.singleVendor.restrictCatalogToPrimary && state.singleVendor.primaryVendorId) {
      return vendor.id === state.singleVendor.primaryVendorId;
    }
    return true;
  }
  if (state.isHybrid) {
    if (state.hybrid.primaryVendorId && vendor.id === state.hybrid.primaryVendorId) {
      return true;
    }
    return state.hybrid.showAllVendorsSection;
  }
  return state.multiVendor.showAllVendorsSection;
}

/**
 * Determine whether a product card should be shown in customer discovery lists.
 * Existing orders, carts, and direct product links remain untouched.
 */
export function shouldShowProductInDiscovery(
  product: { vendorId?: string } | null | undefined,
  config?: Record<string, any> | null
): boolean {
  if (!product) return false;
  const state = resolveVendorModeState(config);
  if (state.isSingleVendor && state.singleVendor.restrictCatalogToPrimary && state.singleVendor.primaryVendorId) {
    return product.vendorId === state.singleVendor.primaryVendorId;
  }
  if (state.isHybrid && !state.hybrid.showAllVendorsSection && state.hybrid.primaryVendorId) {
    return product.vendorId === state.hybrid.primaryVendorId;
  }
  return true;
}

/**
 * Check whether new vendor/merchant self-registration is currently open according to the active mode only.
 */
export function isVendorSignupAllowed(config?: Record<string, any> | null): boolean {
  const state = resolveVendorModeState(config);
  if (state.isSingleVendor) {
    return !state.singleVendor.pauseNewVendorSignups;
  }
  if (state.isHybrid) {
    return state.hybrid.allowVendorSelfSignup;
  }
  return state.multiVendor.allowVendorSelfSignup;
}

/**
 * Keep flagship store first when Hybrid mode has `pinFlagshipFirst` enabled.
 */
export function sortVendorsForMode<T extends { id?: string }>(
  vendors: T[],
  config?: Record<string, any> | null
): T[] {
  const state = resolveVendorModeState(config);
  if (!state.isHybrid || !state.hybrid.pinFlagshipFirst || !state.hybrid.primaryVendorId) {
    return vendors;
  }
  const flagshipId = state.hybrid.primaryVendorId;
  return [...vendors].sort((a, b) => {
    const aPin = a?.id === flagshipId ? 0 : 1;
    const bPin = b?.id === flagshipId ? 0 : 1;
    return aPin - bPin;
  });
}

/**
 * Keep flagship store's products first when Hybrid mode has `pinFlagshipFirst` enabled.
 */
export function sortProductsForMode<T extends { vendorId?: string }>(
  products: T[],
  config?: Record<string, any> | null
): T[] {
  const state = resolveVendorModeState(config);
  if (!state.isHybrid || !state.hybrid.pinFlagshipFirst || !state.hybrid.primaryVendorId) {
    return products;
  }
  const flagshipId = state.hybrid.primaryVendorId;
  return [...products].sort((a, b) => {
    const aPin = a?.vendorId === flagshipId ? 0 : 1;
    const bPin = b?.vendorId === flagshipId ? 0 : 1;
    return aPin - bPin;
  });
}

/**
 * Automatic commission calculator for Single Vendor, Hybrid, and Multi-Vendor orders.
 */
export function computeOrderCommission(params: {
  totalAmount: number;
  vendorId?: string;
  config?: Record<string, any> | null;
}): OrderCommissionBreakdown {
  const amount = Math.max(0, Math.round(Number(params.totalAmount) || 0));
  const vendorId = String(params.vendorId || '').trim();
  const state = resolveVendorModeState(params.config);

  if (state.isSingleVendor) {
    const isFlagshipOrder = !state.singleVendor.primaryVendorId || vendorId === state.singleVendor.primaryVendorId;
    return {
      vendorMode: state.mode,
      isFlagshipOrder,
      commissionRate: 0,
      commissionAmount: 0,
      vendorNetAmount: amount,
    };
  }

  if (state.isHybrid) {
    const isFlagshipOrder = Boolean(state.hybrid.primaryVendorId) && vendorId === state.hybrid.primaryVendorId;
    const rate = isFlagshipOrder
      ? state.hybrid.flagshipCommissionPercent
      : state.hybrid.partnerCommissionPercent;
    const commissionAmount = Math.round((amount * rate) / 100);
    return {
      vendorMode: state.mode,
      isFlagshipOrder,
      commissionRate: rate,
      commissionAmount,
      vendorNetAmount: Math.max(0, amount - commissionAmount),
    };
  }

  const rate = state.multiVendor.defaultCommissionPercent;
  const commissionAmount = Math.round((amount * rate) / 100);
  return {
    vendorMode: state.mode,
    isFlagshipOrder: false,
    commissionRate: rate,
    commissionAmount,
    vendorNetAmount: Math.max(0, amount - commissionAmount),
  };
}

/**
 * Compute separated revenue & commission breakdown for Admin:
 * Own Flagship Store vs External Partner Stores vs Personal Shopper requests.
 */
export function computeHybridRevenueReport(
  orders: any[],
  config?: Record<string, any> | null
): HybridRevenueReport {
  const state = resolveVendorModeState(config);
  const flagshipId = state.hybrid.primaryVendorId || state.singleVendor.primaryVendorId;

  const report: HybridRevenueReport = {
    ownStore: { orderCount: 0, revenueTzs: 0, commissionTzs: 0 },
    partners: { orderCount: 0, gmvTzs: 0, commissionEarnedTzs: 0, vendorNetTzs: 0 },
    personalShopper: {
      orderCount: 0,
      pendingCount: 0,
      completedCount: 0,
      estimatedTotalTzs: 0,
      actualTotalTzs: 0,
    },
  };

  for (const o of Array.isArray(orders) ? orders : []) {
    if (!o || typeof o !== 'object') continue;
    const status = String(o.status || 'pending').toLowerCase();
    const isCancelled = status === 'cancelled' || status === 'rejected' || status === 'declined';

    if (o.type === 'personal_shopper' || o.category === 'personal_shopper') {
      report.personalShopper.orderCount += 1;
      if (status === 'delivered' || status === 'completed') {
        report.personalShopper.completedCount += 1;
      } else if (!isCancelled) {
        report.personalShopper.pendingCount += 1;
      }
      if (!isCancelled) {
        report.personalShopper.estimatedTotalTzs += Math.max(0, Number(o.estimatedBudget || 0) || 0);
        report.personalShopper.actualTotalTzs += Math.max(
          0,
          Number(o.actualTotal || o.totalAmount || o.estimatedBudget || 0) || 0
        );
      }
      continue;
    }

    if (isCancelled) continue;
    const amount = Math.max(0, Math.round(Number(o.totalAmount ?? o.total ?? o.subtotal ?? 0) || 0));
    const vendorId = String(o.vendorId || '').trim();
    const isOwn =
      o.isFlagshipOrder === true || (Boolean(flagshipId) && vendorId === flagshipId);

    const hasStoredComm =
      typeof o.commissionAmount === 'number' && Number.isFinite(o.commissionAmount);
    const commAmount = hasStoredComm
      ? Math.max(0, Math.round(o.commissionAmount))
      : computeOrderCommission({
          totalAmount: amount,
          vendorId,
          config: {
            ...config,
            vendorMode: isOwn ? 'hybrid' : state.mode,
          },
        }).commissionAmount;

    if (isOwn) {
      report.ownStore.orderCount += 1;
      report.ownStore.revenueTzs += amount;
      report.ownStore.commissionTzs += commAmount;
    } else {
      report.partners.orderCount += 1;
      report.partners.gmvTzs += amount;
      report.partners.commissionEarnedTzs += commAmount;
      report.partners.vendorNetTzs += Math.max(0, amount - commAmount);
    }
  }

  return report;
}



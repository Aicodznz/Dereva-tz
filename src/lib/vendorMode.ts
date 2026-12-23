export type VendorPlatformMode = 'multi_vendor' | 'single_vendor';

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
}

export interface MultiVendorSettings {
  /** Allow new third-party merchants/vendors to register when in Multi-Vendor mode */
  allowVendorSelfSignup: boolean;
  /** Show the multi-vendor marketplace directory section on the customer dashboard */
  showAllVendorsSection: boolean;
  /** Default marketplace commission percentage saved exclusively for Multi-Vendor mode */
  defaultCommissionPercent: number;
}

export interface ResolvedVendorModeState {
  mode: VendorPlatformMode;
  isSingleVendor: boolean;
  isMultiVendor: boolean;
  singleVendor: SingleVendorSettings;
  multiVendor: MultiVendorSettings;
  /** Active flagship vendor ID (empty if unset or if in Multi-Vendor mode) */
  activePrimaryVendorId: string;
}

export const DEFAULT_SINGLE_VENDOR_SETTINGS: SingleVendorSettings = {
  primaryVendorId: '',
  storefrontTitle: '',
  storefrontSubtitle: 'Agiza moja kwa moja kutoka duka letu kuu kwa huduma ya haraka.',
  restrictCatalogToPrimary: true,
  pauseNewVendorSignups: true,
  highlightStoreBanner: true,
};

export const DEFAULT_MULTI_VENDOR_SETTINGS: MultiVendorSettings = {
  allowVendorSelfSignup: true,
  showAllVendorsSection: true,
  defaultCommissionPercent: 10,
};

/**
 * Safely merge Single Vendor settings without ever reading or touching Multi-Vendor fields.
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
  };
}

/**
 * Safely merge Multi-Vendor settings without ever reading or touching Single Vendor fields.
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
  };
}

/**
 * Single source of truth for reading the current platform vendor mode.
 * Switching `vendorMode` never mutates either nested settings object or any vendor/product record.
 */
export function resolveVendorModeState(config?: Record<string, any> | null): ResolvedVendorModeState {
  const rawMode = String(config?.vendorMode || '').trim().toLowerCase();
  const mode: VendorPlatformMode = rawMode === 'single_vendor' ? 'single_vendor' : 'multi_vendor';
  const singleVendor = normalizeSingleVendorSettings(config?.singleVendorSettings);
  const multiVendor = normalizeMultiVendorSettings(config?.multiVendorSettings);
  return {
    mode,
    isSingleVendor: mode === 'single_vendor',
    isMultiVendor: mode === 'multi_vendor',
    singleVendor,
    multiVendor,
    activePrimaryVendorId: mode === 'single_vendor' ? singleVendor.primaryVendorId : '',
  };
}

/**
 * Build an isolated Firestore merge payload that only updates the requested mode settings
 * and leaves unrelated BusinessConfig keys and the opposite mode's settings completely untouched.
 */
export function buildVendorModePatch(params: {
  mode: VendorPlatformMode;
  singleVendorSettings: SingleVendorSettings;
  multiVendorSettings: MultiVendorSettings;
}) {
  return {
    vendorMode: params.mode,
    singleVendorSettings: normalizeSingleVendorSettings(params.singleVendorSettings),
    multiVendorSettings: normalizeMultiVendorSettings(params.multiVendorSettings),
  };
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
  return state.multiVendor.allowVendorSelfSignup;
}

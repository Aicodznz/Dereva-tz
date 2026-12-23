import { cleanUndefined } from '../getFirestoreDb.js';
import type { PartnerBotDeps, PartnerSessionLike } from '../whatsappPartnerAndLoyalty.js';

export type BotVendorMode = 'multi_vendor' | 'single_vendor' | 'hybrid';

export interface BotSingleVendorSettings {
  primaryVendorId: string;
  storefrontTitle: string;
  storefrontSubtitle: string;
  restrictCatalogToPrimary: boolean;
  pauseNewVendorSignups: boolean;
  highlightStoreBanner: boolean;
  hiddenServices: string[];
}

export interface BotMultiVendorSettings {
  allowVendorSelfSignup: boolean;
  showAllVendorsSection: boolean;
  defaultCommissionPercent: number;
  hiddenServices: string[];
}

export interface BotHybridSettings {
  primaryVendorId: string;
  storefrontTitle: string;
  storefrontSubtitle: string;
  officialBadgeText: string;
  pinFlagshipFirst: boolean;
  highlightStoreBanner: boolean;
  allowVendorSelfSignup: boolean;
  showAllVendorsSection: boolean;
  flagshipCommissionPercent: number;
  partnerCommissionPercent: number;
  hiddenServices: string[];
}

export interface BotVendorModeConfig {
  mode: BotVendorMode;
  isSingleVendor: boolean;
  isMultiVendor: boolean;
  isHybrid: boolean;
  singleVendor: BotSingleVendorSettings;
  multiVendor: BotMultiVendorSettings;
  hybrid: BotHybridSettings;
  activePrimaryVendorId: string;
  activeHiddenServices: string[];
  legacyVendorSelfRegistration: boolean;
  botPhoneDigits: string;
}

export interface BotOrderCommissionBreakdown {
  vendorMode: BotVendorMode;
  isFlagshipOrder: boolean;
  commissionRate: number;
  commissionAmount: number;
  vendorNetAmount: number;
}

export interface VendorSalesBucket {
  totalOrders: number;
  completed: number;
  pending: number;
  cancelled: number;
  revenueTzs: number;
}

export interface TopSellingProduct {
  name: string;
  qty: number;
  revenueTzs: number;
}

export interface VendorSalesReport {
  today: VendorSalesBucket;
  last7Days: VendorSalesBucket;
  topProducts: TopSellingProduct[];
}

const DEFAULT_VENDOR_MODE_TTL_MS = 15_000;
let cachedModeEntry: { expiresAt: number; value: BotVendorModeConfig } | null = null;

export function clearVendorModeCache(): void {
  cachedModeEntry = null;
}

function normalizeEpochMs(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'object') {
    if (typeof val.toMillis === 'function') {
      try {
        return val.toMillis();
      } catch {
        // Ignore invalid Timestamp
      }
    }
    if (typeof val._seconds === 'number') return val._seconds * 1000;
    if (typeof val.seconds === 'number') return val.seconds * 1000;
  }
  const parsed = Date.parse(String(val));
  return Number.isNaN(parsed) ? 0 : parsed;
}

function normalizeDigits(raw: any): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length === 10) return `255${digits.slice(1)}`;
  if (digits.length === 9 && (digits.startsWith('6') || digits.startsWith('7'))) return `255${digits}`;
  return digits;
}

/**
 * Mirrors src/lib/vendorMode.ts on the server so WhatsApp Bot stays strictly aligned
 * with Admin's isolated Single Vendor <-> Multi-Vendor switch.
 */
export function resolveBotVendorModeConfig(rawConfig?: Record<string, any> | null): BotVendorModeConfig {
  const cfg = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
  const rawMode = String(cfg.vendorMode || '').trim().toLowerCase();
  const mode: BotVendorMode =
    rawMode === 'single_vendor' ? 'single_vendor' : rawMode === 'hybrid' ? 'hybrid' : 'multi_vendor';

  const sv = cfg.singleVendorSettings && typeof cfg.singleVendorSettings === 'object' ? cfg.singleVendorSettings : {};
  const mv = cfg.multiVendorSettings && typeof cfg.multiVendorSettings === 'object' ? cfg.multiVendorSettings : {};
  const hy = cfg.hybridSettings && typeof cfg.hybridSettings === 'object' ? cfg.hybridSettings : {};
  const parsedComm = Number(mv.defaultCommissionPercent);
  const parsedFlagshipComm = Number(hy.flagshipCommissionPercent);
  const parsedPartnerComm = Number(hy.partnerCommissionPercent);

  const normHidden = (raw: any): string[] => {
    if (!Array.isArray(raw)) return [];
    return Array.from(
      new Set(
        raw
          .map((id) => String(id || '').trim().toLowerCase())
          .filter(Boolean)
      )
    );
  };

  const singleVendor: BotSingleVendorSettings = {
    primaryVendorId: typeof sv.primaryVendorId === 'string' ? sv.primaryVendorId.trim() : '',
    storefrontTitle: typeof sv.storefrontTitle === 'string' ? sv.storefrontTitle : '',
    storefrontSubtitle: typeof sv.storefrontSubtitle === 'string' ? sv.storefrontSubtitle : '',
    restrictCatalogToPrimary: sv.restrictCatalogToPrimary !== false,
    pauseNewVendorSignups: sv.pauseNewVendorSignups !== false,
    highlightStoreBanner: sv.highlightStoreBanner !== false,
    hiddenServices: normHidden(sv.hiddenServices),
  };

  const multiVendor: BotMultiVendorSettings = {
    allowVendorSelfSignup: mv.allowVendorSelfSignup !== false,
    showAllVendorsSection: mv.showAllVendorsSection !== false,
    defaultCommissionPercent: Number.isFinite(parsedComm) && parsedComm >= 0 && parsedComm <= 100 ? parsedComm : 10,
    hiddenServices: normHidden(mv.hiddenServices),
  };

  const hybrid: BotHybridSettings = {
    primaryVendorId: typeof hy.primaryVendorId === 'string' ? hy.primaryVendorId.trim() : '',
    storefrontTitle: typeof hy.storefrontTitle === 'string' ? hy.storefrontTitle : '',
    storefrontSubtitle: typeof hy.storefrontSubtitle === 'string' ? hy.storefrontSubtitle : '',
    officialBadgeText:
      typeof hy.officialBadgeText === 'string' && hy.officialBadgeText.trim()
        ? hy.officialBadgeText.trim()
        : 'Duka Rasmi',
    pinFlagshipFirst: hy.pinFlagshipFirst !== false,
    highlightStoreBanner: hy.highlightStoreBanner !== false,
    allowVendorSelfSignup: hy.allowVendorSelfSignup !== false,
    showAllVendorsSection: hy.showAllVendorsSection !== false,
    flagshipCommissionPercent:
      Number.isFinite(parsedFlagshipComm) && parsedFlagshipComm >= 0 && parsedFlagshipComm <= 100
        ? parsedFlagshipComm
        : 0,
    partnerCommissionPercent:
      Number.isFinite(parsedPartnerComm) && parsedPartnerComm >= 0 && parsedPartnerComm <= 100
        ? parsedPartnerComm
        : 10,
    hiddenServices: normHidden(hy.hiddenServices),
  };

  const rawBotPhone =
    process.env.META_WHATSAPP_BOT_PHONE ||
    process.env.WHATSAPP_BOT_PHONE ||
    cfg.whatsappNumber ||
    cfg.supportWhatsapp ||
    cfg.botPhone ||
    '';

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
    legacyVendorSelfRegistration: cfg.vendorSelfRegistration !== false,
    botPhoneDigits: normalizeDigits(rawBotPhone),
  };
}

export async function getCachedVendorModeConfig(
  dbAdmin: any,
  opts?: { forceRefresh?: boolean; ttlMs?: number }
): Promise<BotVendorModeConfig> {
  const now = Date.now();
  if (!opts?.forceRefresh && cachedModeEntry && cachedModeEntry.expiresAt > now) {
    return cachedModeEntry.value;
  }

  let rawConfig: Record<string, any> | null = null;
  if (dbAdmin) {
    try {
      const snap = await dbAdmin.collection('config').doc('business').get();
      if (snap?.exists) {
        rawConfig = snap.data() || null;
      }
    } catch (err) {
      console.warn('[WA VendorMode] Failed to load config/business:', err instanceof Error ? err.message : err);
    }
  }

  const resolved = resolveBotVendorModeConfig(rawConfig);
  cachedModeEntry = {
    value: resolved,
    expiresAt: now + (opts?.ttlMs ?? DEFAULT_VENDOR_MODE_TTL_MS),
  };
  return resolved;
}

export function isStrictSingleVendorCatalog(modeCfg?: BotVendorModeConfig | null): boolean {
  if (!modeCfg) return false;
  return modeCfg.isSingleVendor && modeCfg.singleVendor.restrictCatalogToPrimary && Boolean(modeCfg.activePrimaryVendorId);
}

export function filterVendorsForWhatsAppMode<T extends { id?: string }>(
  vendors: T[],
  modeCfg?: BotVendorModeConfig | null
): T[] {
  if (!Array.isArray(vendors)) return [];
  if (!modeCfg) return vendors;
  if (isStrictSingleVendorCatalog(modeCfg)) {
    return vendors.filter((v) => v && v.id === modeCfg.activePrimaryVendorId);
  }
  if (modeCfg.isHybrid && !modeCfg.hybrid.showAllVendorsSection && modeCfg.hybrid.primaryVendorId) {
    return vendors.filter((v) => v && v.id === modeCfg.hybrid.primaryVendorId);
  }
  if (modeCfg.isHybrid && modeCfg.hybrid.pinFlagshipFirst && modeCfg.hybrid.primaryVendorId) {
    const flagshipId = modeCfg.hybrid.primaryVendorId;
    return [...vendors].sort((a, b) => (a?.id === flagshipId ? 0 : 1) - (b?.id === flagshipId ? 0 : 1));
  }
  return vendors;
}

export function sortWhatsAppItemsHybridFirst<T extends { id?: string; vendorId?: string }>(
  items: T[],
  modeCfg?: BotVendorModeConfig | null
): T[] {
  if (!Array.isArray(items) || !modeCfg) return items;
  if (!modeCfg.isHybrid || !modeCfg.hybrid.pinFlagshipFirst || !modeCfg.hybrid.primaryVendorId) {
    return items;
  }
  const flagshipId = modeCfg.hybrid.primaryVendorId;
  return [...items].sort((a, b) => {
    const aPin = a?.vendorId === flagshipId || a?.id === flagshipId ? 0 : 1;
    const bPin = b?.vendorId === flagshipId || b?.id === flagshipId ? 0 : 1;
    return aPin - bPin;
  });
}

export function isWhatsAppVendorSignupPaused(modeCfg?: BotVendorModeConfig | null): boolean {
  if (!modeCfg) return false;
  if (modeCfg.legacyVendorSelfRegistration === false) return true;
  if (modeCfg.isSingleVendor) {
    return modeCfg.singleVendor.pauseNewVendorSignups === true;
  }
  if (modeCfg.isHybrid) {
    return modeCfg.hybrid.allowVendorSelfSignup === false;
  }
  return modeCfg.multiVendor.allowVendorSelfSignup === false;
}

/**
 * Shallow-clones the global services config and disables any service ID listed in the active mode's hiddenServices.
 * Never mutates Firestore or other modes.
 */
export function applyModeHiddenServicesToConfig(
  servicesCfg: Record<string, any> | null | undefined,
  modeCfg?: BotVendorModeConfig | null
): Record<string, any> {
  const base: Record<string, any> = servicesCfg && typeof servicesCfg === 'object' ? { ...servicesCfg } : {};
  const hidden = modeCfg?.activeHiddenServices;
  if (!Array.isArray(hidden) || hidden.length === 0) return base;
  for (const rawId of hidden) {
    const id = String(rawId || '').trim().toLowerCase();
    if (!id) continue;
    const existing = base[id] && typeof base[id] === 'object' ? base[id] : {};
    base[id] = { ...existing, enabled: false };
  }
  return base;
}

/**
 * Mirrors src/lib/vendorMode.ts computeOrderCommission for server-side WhatsApp orders.
 */
export function computeBotOrderCommission(params: {
  totalAmount: number;
  vendorId?: string;
  modeCfg?: BotVendorModeConfig | null;
}): BotOrderCommissionBreakdown {
  const amount = Math.max(0, Math.round(Number(params.totalAmount) || 0));
  const vendorId = String(params.vendorId || '').trim();
  const modeCfg = params.modeCfg;

  if (!modeCfg) {
    const commissionAmount = Math.round(amount * 0.1);
    return {
      vendorMode: 'multi_vendor',
      isFlagshipOrder: false,
      commissionRate: 10,
      commissionAmount,
      vendorNetAmount: Math.max(0, amount - commissionAmount),
    };
  }

  if (modeCfg.isSingleVendor) {
    const isFlagshipOrder =
      !modeCfg.singleVendor.primaryVendorId || vendorId === modeCfg.singleVendor.primaryVendorId;
    return {
      vendorMode: modeCfg.mode,
      isFlagshipOrder,
      commissionRate: 0,
      commissionAmount: 0,
      vendorNetAmount: amount,
    };
  }

  if (modeCfg.isHybrid) {
    const isFlagshipOrder =
      Boolean(modeCfg.hybrid.primaryVendorId) && vendorId === modeCfg.hybrid.primaryVendorId;
    const rate = isFlagshipOrder
      ? modeCfg.hybrid.flagshipCommissionPercent
      : modeCfg.hybrid.partnerCommissionPercent;
    const commissionAmount = Math.round((amount * rate) / 100);
    return {
      vendorMode: modeCfg.mode,
      isFlagshipOrder,
      commissionRate: rate,
      commissionAmount,
      vendorNetAmount: Math.max(0, amount - commissionAmount),
    };
  }

  const rate = modeCfg.multiVendor.defaultCommissionPercent;
  const commissionAmount = Math.round((amount * rate) / 100);
  return {
    vendorMode: modeCfg.mode,
    isFlagshipOrder: false,
    commissionRate: rate,
    commissionAmount,
    vendorNetAmount: Math.max(0, amount - commissionAmount),
  };
}

/**
 * Parses flexible Tanzanian Shilling price inputs:
 * - "15000" -> 15000
 * - "15,000" -> 15000
 * - "15k" / "15.5k" -> 15000 / 15500
 * - "TZS 15,000/=" -> 15000
 * - "25 elfu" -> 25000
 */
export function parseTzsPriceInput(raw: string): number | null {
  const input = String(raw || '').trim();
  if (!input) return null;

  // Reject negative inputs explicitly
  if (/^\s*-/.test(input)) return null;

  const cleaned = input
    .replace(/\b(tzs|tsh|sh|tshs|bei|ni|mpya|sasa|price)\b/gi, ' ')
    .replace(/\/=|\//g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return null;

  // Handle "15k", "15.5 k", "25 elfu"
  const shortMatch = cleaned.match(/^(\d+(?:[.,]\d{1,2})?)\s*(k|elfu)$/i);
  if (shortMatch) {
    const numStr = shortMatch[1].replace(',', '.');
    const base = parseFloat(numStr);
    if (!Number.isFinite(base) || base <= 0) return null;
    const val = Math.round(base * 1000);
    return val >= 50 && val <= 100_000_000 ? val : null;
  }

  // Handle plain numbers with optional thousand separators (commas, dots, or spaces)
  const digitsMatch = cleaned.match(/^(\d{1,3}(?:[.,\s]\d{3})+|\d+)(?:\.\d{1,2})?$/);
  if (!digitsMatch) return null;

  const intPart = digitsMatch[1].replace(/[.,\s]/g, '');
  const val = parseInt(intPart, 10);
  if (!Number.isFinite(val) || val < 50 || val > 100_000_000) return null;
  return val;
}

function emptyBucket(): VendorSalesBucket {
  return { totalOrders: 0, completed: 0, pending: 0, cancelled: 0, revenueTzs: 0 };
}

function isSameLocalDay(tsMs: number, refMs: number): boolean {
  if (!tsMs) return false;
  const a = new Date(tsMs);
  const b = new Date(refMs);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function computeVendorSalesReport(orders: any[], nowMs: number = Date.now()): VendorSalesReport {
  const today = emptyBucket();
  const last7Days = emptyBucket();
  const sevenDaysAgo = nowMs - 7 * 24 * 60 * 60 * 1000;
  const productMap = new Map<string, TopSellingProduct>();

  const list = Array.isArray(orders) ? orders : [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const createdMs = normalizeEpochMs(raw.createdAt);
    if (!createdMs || createdMs < sevenDaysAgo) continue;

    const status = String(raw.status || 'pending').trim().toLowerCase();
    const isCancelled = status === 'cancelled' || status === 'rejected' || status === 'declined';
    const isCompleted = status === 'completed' || status === 'delivered' || status === 'served';
    const amount = Math.max(0, Number(raw.totalAmount ?? raw.total ?? raw.amount ?? 0) || 0);

    const applyToBucket = (bucket: VendorSalesBucket) => {
      bucket.totalOrders += 1;
      if (isCancelled) {
        bucket.cancelled += 1;
      } else if (isCompleted) {
        bucket.completed += 1;
        bucket.revenueTzs += amount;
      } else {
        bucket.pending += 1;
        bucket.revenueTzs += amount;
      }
    };

    applyToBucket(last7Days);
    if (isSameLocalDay(createdMs, nowMs)) {
      applyToBucket(today);
    }

    if (!isCancelled && Array.isArray(raw.items)) {
      for (const it of raw.items) {
        if (!it || typeof it !== 'object') continue;
        const name = String(it.name || it.title || it.productName || '').trim();
        if (!name) continue;
        const qty = Math.max(1, Number(it.quantity ?? it.qty ?? 1) || 1);
        const unitPrice = Math.max(0, Number(it.price ?? it.unitPrice ?? 0) || 0);
        const key = name.toLowerCase();
        const existing = productMap.get(key) || { name, qty: 0, revenueTzs: 0 };
        existing.qty += qty;
        existing.revenueTzs += unitPrice * qty;
        productMap.set(key, existing);
      }
    }
  }

  const topProducts = Array.from(productMap.values())
    .sort((a, b) => (b.qty !== a.qty ? b.qty - a.qty : b.revenueTzs - a.revenueTzs))
    .slice(0, 3);

  return { today, last7Days, topProducts };
}

export function formatVendorSalesReport(params: {
  vendorName: string;
  report: VendorSalesReport;
  lang: 'sw' | 'en';
}): string {
  const { vendorName, report, lang } = params;
  const isEn = lang === 'en';
  const topLines =
    report.topProducts.length > 0
      ? report.topProducts
          .map(
            (p, idx) =>
              `${idx + 1}. *${p.name}* — ${p.qty}x` +
              (p.revenueTzs > 0 ? ` (TZS ${p.revenueTzs.toLocaleString()})` : '')
          )
          .join('\n')
      : isEn
      ? '_No item-level sales recorded in the last 7 days yet._'
      : '_Bado hakuna mauzo ya bidhaa yaliyorekodiwa siku 7 zilizopita._';

  if (isEn) {
    return (
      `[[EN_NATIVE]]📊 *SALES REPORT — ${vendorName}*\n\n` +
      `📅 *Today:*\n` +
      `• Orders: *${report.today.totalOrders}* (✅ ${report.today.completed} | ⏳ ${report.today.pending} | ❌ ${report.today.cancelled})\n` +
      `• Revenue: *TZS ${report.today.revenueTzs.toLocaleString()}/=*\n\n` +
      `🗓️ *Last 7 Days:*\n` +
      `• Orders: *${report.last7Days.totalOrders}* (✅ ${report.last7Days.completed} | ⏳ ${report.last7Days.pending} | ❌ ${report.last7Days.cancelled})\n` +
      `• Revenue: *TZS ${report.last7Days.revenueTzs.toLocaleString()}/=*\n\n` +
      `🏆 *Top 3 Best Sellers:*\n${topLines}`
    );
  }

  return (
    `📊 *RIPOTI YA MAUZO — ${vendorName}*\n\n` +
    `📅 *Leo:*\n` +
    `• Oda: *${report.today.totalOrders}* (✅ ${report.today.completed} | ⏳ ${report.today.pending} | ❌ ${report.today.cancelled})\n` +
    `• Mapato: *TZS ${report.today.revenueTzs.toLocaleString()}/=*\n\n` +
    `🗓️ *Siku 7 Zilizopita:*\n` +
    `• Oda: *${report.last7Days.totalOrders}* (✅ ${report.last7Days.completed} | ⏳ ${report.last7Days.pending} | ❌ ${report.last7Days.cancelled})\n` +
    `• Mapato: *TZS ${report.last7Days.revenueTzs.toLocaleString()}/=*\n\n` +
    `🏆 *Bidhaa 3 Zinazouzwa Zaidi:*\n${topLines}`
  );
}

export function buildVendorShareLinks(params: {
  vendorId: string;
  storeName: string;
  appUrl?: string;
  botPhoneDigits?: string;
}): { webUrl: string; waDeepLink: string } {
  const baseUrl = (
    params.appUrl ||
    process.env.APP_PUBLIC_URL ||
    process.env.APP_URL ||
    'https://dereva-tz.onrender.com'
  ).replace(/\/+$/, '');
  const cleanId = encodeURIComponent(String(params.vendorId || '').trim());
  const webUrl = `${baseUrl}/vendor/${cleanId}`;

  const cleanPhone = normalizeDigits(params.botPhoneDigits || '');
  const cleanName = String(params.storeName || 'duka').trim();
  const waText = encodeURIComponent(`katalogi ${cleanName}`);
  const waDeepLink = cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${waText}`
    : `https://wa.me/?text=${waText}`;

  return { webUrl, waDeepLink };
}

/**
 * Handles the 4 new Vendor Hub commands inside WhatsApp:
 * 1) Edit product price ("badili bei")
 * 2) Delete product with safe confirmation ("futa bidhaa")
 * 3) Sales summary report ("mauzo yangu" / "ripoti")
 * 4) Shareable shop web link + WhatsApp deep link ("link ya duka" / "share duka")
 */
export async function handleVendorEnhancedCommands(params: {
  senderId: string;
  cleanInput: string;
  dbAdmin: any;
  session: PartnerSessionLike;
  lang: 'sw' | 'en';
  vendor: any | null;
  deps: PartnerBotDeps;
  botPhoneDigits?: string;
  appUrl?: string;
}): Promise<string | null> {
  const { cleanInput, dbAdmin, session, lang, vendor, deps } = params;
  const trimmed = cleanInput.trim();
  const isEn = lang === 'en';

  const isEditPriceCmd = /^(?:✏️\s*|💰\s*)?(badili\s*bei|rekebisha\s*bei|change\s*price|edit\s*price|update\s*price|CMD:VENDOR_EDIT_PRICE|VENDOR_EDIT_PRICE)$/i.test(trimmed);
  const isDeleteProdCmd = /^(?:🗑️\s*|❌\s*)?(futa\s*bidhaa|ondoa\s*bidhaa|delete\s*product|remove\s*product|CMD:VENDOR_DELETE_PRODUCT|VENDOR_DELETE_PRODUCT)$/i.test(trimmed);
  const isSalesReportCmd = /^(?:📊\s*)?(mauzo\s*yangu|ripoti(?:\s*ya\s*mauzo)?|sales\s*report|my\s*sales|CMD:VENDOR_SALES_REPORT|VENDOR_SALES_REPORT)$/i.test(trimmed);
  const isShareLinkCmd = /^(?:🔗\s*|📲\s*)?(link(?:i)?\s*ya\s*duka|share\s*duka|shiriki\s*duka|shop\s*link|share\s*shop|CMD:VENDOR_SHARE_LINK|VENDOR_SHARE_LINK)$/i.test(trimmed);

  const prodPriceMatch = trimmed.match(/^(?:CMD:)?PRD_PRICE:([A-Za-z0-9_-]+)$/i);
  const prodDelMatch = trimmed.match(/^(?:CMD:)?PRD_DEL:([A-Za-z0-9_-]+)$/i);
  const prodDelConfirmMatch = trimmed.match(/^(?:CMD:)?PRD_DEL_CONFIRM:([A-Za-z0-9_-]+)$/i);

  const isActiveStep =
    session.step === 'VENDOR_EDIT_PRICE_PICK' ||
    session.step === 'VENDOR_EDIT_PRICE_VALUE' ||
    session.step === 'VENDOR_DELETE_PROD_PICK' ||
    session.step === 'VENDOR_DELETE_PROD_CONFIRM';

  if (
    !isActiveStep &&
    !isEditPriceCmd &&
    !isDeleteProdCmd &&
    !isSalesReportCmd &&
    !isShareLinkCmd &&
    !prodPriceMatch &&
    !prodDelMatch &&
    !prodDelConfirmMatch
  ) {
    return null;
  }

  if (!vendor) {
    session.details.quickReplyButtons = [
      { id: 'CMD:VENDOR_LINK_SHOP', title: isEn ? '🔗 Link Web Shop' : '🔗 Unganisha Duka' },
      { id: 'CMD:REGISTER_SHOP', title: isEn ? '🏪 Register New' : '🏪 Sajili Duka Jipya' },
      { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
    ];
    await deps.saveSession(session, dbAdmin);
    return isEn
      ? `[[EN_NATIVE]]ℹ️ This WhatsApp number is not linked to a shop yet. Tap *Link Web Shop* or *Register New*:`
      : `ℹ️ Namba hii ya WhatsApp haijaunganishwa na duka bado. Bonyeza *🔗 Unganisha Duka* au *🏪 Sajili Duka Jipya*:`;
  }

  const vendorName = String(vendor.businessName || vendor.name || 'Duka');

  const clearVendorEditState = () => {
    delete session.details.vendorEditProductId;
    delete session.details.vendorEditProductName;
    delete session.details.vendorEditOldPrice;
    delete session.details.vendorDeleteProductId;
    delete session.details.vendorDeleteProductName;
    delete session.details.vendorProductsList;
  };

  // Global cancel inside edit/delete sub-steps
  if (isActiveStep && /^(ghairi|cancel|hapana|no|acha)$/i.test(trimmed)) {
    clearVendorEditState();
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details.quickReplyButtons = [
      { id: 'CMD:MY_SHOP', title: '🏪 Duka Langu' },
      { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
    ];
    await deps.saveSession(session, dbAdmin);
    return isEn
      ? `[[EN_NATIVE]]❎ Cancelled. Your products were not changed.`
      : `❎ Umeghairi. Hakuna bidhaa iliyobadilishwa.`;
  }

  // --- STEP: Confirm deletion of selected product ---
  if (session.step === 'VENDOR_DELETE_PROD_CONFIRM' || prodDelConfirmMatch) {
    const targetId = prodDelConfirmMatch ? prodDelConfirmMatch[1] : String(session.details.vendorDeleteProductId || '');
    const isYes = Boolean(prodDelConfirmMatch) || /^(ndio|ndiyo|yes|futa|delete|confirm|thibitisha|1)$/i.test(trimmed);
    const isNo = /^(hapana|no|ghairi|cancel|2)$/i.test(trimmed);

    if (isNo) {
      clearVendorEditState();
      session.step = 'COLLECTING_ROUTE';
      delete session.service;
      session.details.quickReplyButtons = [
        { id: 'CMD:MY_SHOP', title: '🏪 Duka Langu' },
        { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
      ];
      await deps.saveSession(session, dbAdmin);
      return isEn
        ? `[[EN_NATIVE]]❎ Deletion cancelled. Your product is still safe.`
        : `❎ Umeghairi kufuta. Bidhaa yako bado ipo dukani.`;
    }

    if (!isYes) {
      session.details.quickReplyButtons = [
        { id: `CMD:PRD_DEL_CONFIRM:${targetId}`, title: isEn ? '🗑️ Yes, Delete' : '🗑️ Ndio, Futa' },
        { id: 'CMD:MY_SHOP', title: isEn ? '❎ Cancel' : '❎ Ghairi' },
      ];
      await deps.saveSession(session, dbAdmin);
      return isEn
        ? `[[EN_NATIVE]]⚠️ Reply *YES* to confirm deleting *${session.details.vendorDeleteProductName || 'this product'}*, or *NO* to cancel:`
        : `⚠️ Andika *NDIO* kuthibitisha kufuta *${session.details.vendorDeleteProductName || 'bidhaa hii'}*, au *HAPANA* kughairi:`;
    }

    if (!dbAdmin || !targetId) {
      clearVendorEditState();
      session.step = 'COLLECTING_ROUTE';
      await deps.saveSession(session, dbAdmin);
      return isEn ? `[[EN_NATIVE]]⚠️ Product not found.` : `⚠️ Bidhaa haikupatikana.`;
    }

    const docRef = dbAdmin.collection('products').doc(targetId);
    const snap = await docRef.get().catch(() => null);
    if (!snap?.exists) {
      clearVendorEditState();
      session.step = 'COLLECTING_ROUTE';
      await deps.saveSession(session, dbAdmin);
      return isEn ? `[[EN_NATIVE]]⚠️ This product was already removed.` : `⚠️ Bidhaa hii tayari ilishafutwa au haipatikani.`;
    }
    const pData = snap.data() || {};
    // Strict ownership enforcement
    if (String(pData.vendorId || '') !== String(vendor.id)) {
      clearVendorEditState();
      session.step = 'COLLECTING_ROUTE';
      await deps.saveSession(session, dbAdmin);
      return isEn
        ? `[[EN_NATIVE]]⛔ You do not have permission to delete a product from another shop.`
        : `⛔ Huna ruhusa ya kufuta bidhaa ya duka lingine.`;
    }

    const deletedName = String(pData.name || session.details.vendorDeleteProductName || 'Bidhaa');
    await docRef.delete();
    clearVendorEditState();
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details.quickReplyButtons = [
      { id: 'CMD:VENDOR_DELETE_PRODUCT', title: isEn ? '🗑️ Delete Another' : '🗑️ Futa Nyingine' },
      { id: 'CMD:MY_SHOP', title: '🏪 Duka Langu' },
      { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
    ];
    await deps.saveSession(session, dbAdmin);
    return isEn
      ? `[[EN_NATIVE]]🗑️ *${deletedName}* has been permanently deleted from *${vendorName}*.`
      : `🗑️ *${deletedName}* imefutwa kabisa kutoka kwenye *${vendorName}*.`;
  }

  // --- STEP: Save new product price ---
  if (session.step === 'VENDOR_EDIT_PRICE_VALUE') {
    const newPrice = parseTzsPriceInput(trimmed);
    const targetId = String(session.details.vendorEditProductId || '');
    const targetName = String(session.details.vendorEditProductName || 'Bidhaa');
    if (newPrice === null) {
      return isEn
        ? `[[EN_NATIVE]]⚠️ Enter a valid price in TZS (e.g. *15000*, *15,000*, or *15k*), or reply *Cancel*:`
        : `⚠️ Andika bei sahihi kwa TZS (mfano: *15000*, *15,000*, au *15k*), au andika *Ghairi*:`;
    }
    if (!dbAdmin || !targetId) {
      clearVendorEditState();
      session.step = 'COLLECTING_ROUTE';
      await deps.saveSession(session, dbAdmin);
      return isEn ? `[[EN_NATIVE]]⚠️ Product not found.` : `⚠️ Bidhaa haikupatikana.`;
    }
    const docRef = dbAdmin.collection('products').doc(targetId);
    const snap = await docRef.get().catch(() => null);
    if (!snap?.exists) {
      clearVendorEditState();
      session.step = 'COLLECTING_ROUTE';
      await deps.saveSession(session, dbAdmin);
      return isEn ? `[[EN_NATIVE]]⚠️ This product is no longer available.` : `⚠️ Bidhaa hii haipatikani tena.`;
    }
    const pData = snap.data() || {};
    // Strict ownership enforcement
    if (String(pData.vendorId || '') !== String(vendor.id)) {
      clearVendorEditState();
      session.step = 'COLLECTING_ROUTE';
      await deps.saveSession(session, dbAdmin);
      return isEn
        ? `[[EN_NATIVE]]⛔ You do not have permission to edit a product from another shop.`
        : `⛔ Huna ruhusa ya kubadili bei ya bidhaa ya duka lingine.`;
    }
    const oldPrice = Number(pData.price || session.details.vendorEditOldPrice || 0);
    await docRef.set({ price: newPrice, updatedAt: new Date() }, { merge: true });
    clearVendorEditState();
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details.quickReplyButtons = [
      { id: 'CMD:VENDOR_EDIT_PRICE', title: isEn ? '✏️ Edit Another' : '✏️ Badili Nyingine' },
      { id: 'CMD:MY_SHOP', title: '🏪 Duka Langu' },
      { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
    ];
    await deps.saveSession(session, dbAdmin);
    return isEn
      ? `[[EN_NATIVE]]✅ *PRICE UPDATED!*\n\n🏷️ *${targetName}*\nOld: TZS ${oldPrice.toLocaleString()}/=\nNew: *TZS ${newPrice.toLocaleString()}/=*`
      : `✅ *BEI IMEBADILISHWA!*\n\n🏷️ *${targetName}*\nBei ya zamani: TZS ${oldPrice.toLocaleString()}/=\nBei mpya: *TZS ${newPrice.toLocaleString()}/=*`;
  }

  // --- STEP: Pick product to edit price ---
  if (session.step === 'VENDOR_EDIT_PRICE_PICK' || prodPriceMatch) {
    const list: any[] = Array.isArray(session.details.vendorProductsList) ? session.details.vendorProductsList : [];
    let picked = prodPriceMatch ? list.find((p) => p.id === prodPriceMatch[1]) : null;
    if (!picked && /^\d{1,2}$/.test(trimmed)) {
      picked = list[parseInt(trimmed, 10) - 1] || null;
    }
    if (!picked && prodPriceMatch && dbAdmin) {
      const snap = await dbAdmin.collection('products').doc(prodPriceMatch[1]).get().catch(() => null);
      if (snap?.exists) {
        const d = snap.data() || {};
        if (String(d.vendorId || '') === String(vendor.id)) {
          picked = { id: snap.id, ...d };
        }
      }
    }
    if (picked) {
      session.details.vendorEditProductId = picked.id;
      session.details.vendorEditProductName = picked.name || 'Bidhaa';
      session.details.vendorEditOldPrice = Number(picked.price || 0);
      session.step = 'VENDOR_EDIT_PRICE_VALUE';
      session.details.quickReplyButtons = [{ id: 'GHAIRI', title: isEn ? '❎ Cancel' : '❎ Ghairi' }];
      await deps.saveSession(session, dbAdmin);
      return isEn
        ? `[[EN_NATIVE]]✏️ *EDIT PRICE — ${picked.name}*\nCurrent price: *TZS ${Number(picked.price || 0).toLocaleString()}/=*\n\nType the new price _(e.g. *15000*, *15,000*, or *15k*)_:`
        : `✏️ *BADILI BEI — ${picked.name}*\nBei ya sasa: *TZS ${Number(picked.price || 0).toLocaleString()}/=*\n\nAndika bei mpya _(mfano: *15000*, *15,000*, au *15k*)_:`;
    }
  }

  // --- STEP: Pick product to delete ---
  if (session.step === 'VENDOR_DELETE_PROD_PICK' || prodDelMatch) {
    const list: any[] = Array.isArray(session.details.vendorProductsList) ? session.details.vendorProductsList : [];
    let picked = prodDelMatch ? list.find((p) => p.id === prodDelMatch[1]) : null;
    if (!picked && /^\d{1,2}$/.test(trimmed)) {
      picked = list[parseInt(trimmed, 10) - 1] || null;
    }
    if (!picked && prodDelMatch && dbAdmin) {
      const snap = await dbAdmin.collection('products').doc(prodDelMatch[1]).get().catch(() => null);
      if (snap?.exists) {
        const d = snap.data() || {};
        if (String(d.vendorId || '') === String(vendor.id)) {
          picked = { id: snap.id, ...d };
        }
      }
    }
    if (picked) {
      session.details.vendorDeleteProductId = picked.id;
      session.details.vendorDeleteProductName = picked.name || 'Bidhaa';
      session.step = 'VENDOR_DELETE_PROD_CONFIRM';
      session.details.quickReplyButtons = [
        { id: `CMD:PRD_DEL_CONFIRM:${picked.id}`, title: isEn ? '🗑️ Yes, Delete' : '🗑️ Ndio, Futa' },
        { id: 'GHAIRI', title: isEn ? '❎ Cancel' : '❎ Ghairi' },
      ];
      await deps.saveSession(session, dbAdmin);
      return isEn
        ? `[[EN_NATIVE]]⚠️ *CONFIRM DELETE*\n\nAre you sure you want to permanently delete *${picked.name}* (TZS ${Number(picked.price || 0).toLocaleString()}/=)?`
        : `⚠️ *THIBITISHA KUFUTA*\n\nUna uhakika unataka kufuta kabisa *${picked.name}* (TZS ${Number(picked.price || 0).toLocaleString()}/=)?\n\nAndika *NDIO* kufuta au *HAPANA* kughairi.`;
    }
  }

  // --- COMMAND: Open Edit Price List ---
  if (isEditPriceCmd) {
    const pSnap = dbAdmin
      ? await dbAdmin.collection('products').where('vendorId', '==', vendor.id).limit(20).get().catch(() => ({ docs: [] }))
      : { docs: [] };
    const prods = (pSnap.docs || []).map((d: any) => ({ id: d.id, ...(d.data() || {}) }));
    if (prods.length === 0) {
      session.details.quickReplyButtons = [
        { id: 'CMD:VENDOR_ADD_PRODUCT', title: isEn ? '➕ Add Product' : '➕ Ongeza Bidhaa' },
        { id: 'CMD:MY_SHOP', title: '🏪 Duka Langu' },
      ];
      await deps.saveSession(session, dbAdmin);
      return isEn
        ? `[[EN_NATIVE]]📦 Your shop has no products yet. Tap *Add Product* first:`
        : `📦 Duka lako bado halina bidhaa. Bonyeza *Ongeza Bidhaa* kwanza:`;
    }
    const shown = prods.slice(0, 9);
    session.details.vendorProductsList = shown;
    session.step = 'VENDOR_EDIT_PRICE_PICK';
    await deps.saveSession(session, dbAdmin);
    const lines = shown.map(
      (p: any, i: number) => `${i + 1}. *${p.name}* — TZS ${Number(p.price || 0).toLocaleString()}/=`
    );
    return isEn
      ? `[[EN_NATIVE]]✏️ *EDIT PRICE — ${vendorName}*\n\nReply with the product number (*1–${shown.length}*):\n\n${lines.join('\n')}`
      : `✏️ *BADILI BEI YA BIDHAA — ${vendorName}*\n\nChagua namba ya bidhaa (*1–${shown.length}*):\n\n${lines.join('\n')}\n\n_Andika *Ghairi* kuacha._`;
  }

  // --- COMMAND: Open Delete Product List ---
  if (isDeleteProdCmd) {
    const pSnap = dbAdmin
      ? await dbAdmin.collection('products').where('vendorId', '==', vendor.id).limit(20).get().catch(() => ({ docs: [] }))
      : { docs: [] };
    const prods = (pSnap.docs || []).map((d: any) => ({ id: d.id, ...(d.data() || {}) }));
    if (prods.length === 0) {
      session.details.quickReplyButtons = [
        { id: 'CMD:VENDOR_ADD_PRODUCT', title: isEn ? '➕ Add Product' : '➕ Ongeza Bidhaa' },
        { id: 'CMD:MY_SHOP', title: '🏪 Duka Langu' },
      ];
      await deps.saveSession(session, dbAdmin);
      return isEn
        ? `[[EN_NATIVE]]📦 Your shop has no products to delete.`
        : `📦 Duka lako halina bidhaa za kufuta kwa sasa.`;
    }
    const shown = prods.slice(0, 9);
    session.details.vendorProductsList = shown;
    session.step = 'VENDOR_DELETE_PROD_PICK';
    await deps.saveSession(session, dbAdmin);
    const lines = shown.map(
      (p: any, i: number) => `${i + 1}. *${p.name}* — TZS ${Number(p.price || 0).toLocaleString()}/=`
    );
    return isEn
      ? `[[EN_NATIVE]]🗑️ *DELETE PRODUCT — ${vendorName}*\n\nReply with the number (*1–${shown.length}*) of the item to remove:\n\n${lines.join('\n')}`
      : `🗑️ *FUTA BIDHAA — ${vendorName}*\n\nChagua namba ya bidhaa (*1–${shown.length}*) unayotaka kufuta:\n\n${lines.join('\n')}\n\n_Andika *Ghairi* kuacha._`;
  }

  // --- COMMAND: Sales Summary Report ---
  if (isSalesReportCmd) {
    const oSnap = dbAdmin
      ? await dbAdmin.collection('orders').where('vendorId', '==', vendor.id).limit(200).get().catch(() => ({ docs: [] }))
      : { docs: [] };
    const orders = (oSnap.docs || []).map((d: any) => d.data() || {});
    const report = computeVendorSalesReport(orders);
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details.quickReplyButtons = [
      { id: 'CMD:VENDOR_ORDERS', title: isEn ? '📦 Orders' : '📦 Oda za Duka' },
      { id: 'CMD:VENDOR_SHARE_LINK', title: isEn ? '🔗 Share Link' : '🔗 Link ya Duka' },
      { id: 'CMD:MY_SHOP', title: '🏪 Duka Langu' },
    ];
    await deps.saveSession(session, dbAdmin);
    return formatVendorSalesReport({ vendorName, report, lang });
  }

  // --- COMMAND: Shareable Storefront & WhatsApp Deep Links ---
  if (isShareLinkCmd) {
    const modeCfg = await getCachedVendorModeConfig(dbAdmin).catch(() => null);
    const botPhone = params.botPhoneDigits || modeCfg?.botPhoneDigits || '';
    const { webUrl, waDeepLink } = buildVendorShareLinks({
      vendorId: vendor.id,
      storeName: vendorName,
      appUrl: params.appUrl,
      botPhoneDigits: botPhone,
    });
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details.quickReplyButtons = [
      { id: 'CMD:VENDOR_SALES_REPORT', title: isEn ? '📊 Sales Report' : '📊 Mauzo Yangu' },
      { id: 'CMD:MY_SHOP', title: '🏪 Duka Langu' },
      { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
    ];
    await deps.saveSession(session, dbAdmin);
    if (isEn) {
      return (
        `[[EN_NATIVE]]🔗 *SHARE YOUR SHOP — ${vendorName}*\n\n` +
        `🌐 *Web Storefront:*\n${webUrl}\n\n` +
        `💬 *WhatsApp Direct Order Link:*\n${waDeepLink}\n\n` +
        `_Post these links on your WhatsApp Status, Instagram bio, or TikTok so customers order straight from you!_`
      );
    }
    return (
      `🔗 *LINK YA KUSHARE DUKA — ${vendorName}*\n\n` +
      `🌐 *Tovuti ya Duka:*\n${webUrl}\n\n` +
      `💬 *Link ya Kuagiza Moja kwa Moja WhatsApp:*\n${waDeepLink}\n\n` +
      `_Weka link hizi kwenye WhatsApp Status, Instagram bio, au TikTok wateja waagize moja kwa moja!_`
    );
  }

  return null;
}

export function parsePersonalShopperItems(raw: string): string[] {
  return String(raw || '')
    .split(/[\r\n,;]+/)
    .map((s) => s.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((s) => s.length >= 2)
    .slice(0, 25);
}

export function parseAddressAndBudget(raw: string): { address: string; estimatedBudget?: number } {
  const input = String(raw || '').trim();
  const budgetMatch = input.match(
    /(?:,?\s*(?:bajeti|budget|pesa|hela|tzs|tsh)\s*[:=-]?\s*)([\d.,]+\s*(?:k|elfu)?)\s*(?:\/=)?\s*$/i
  );
  if (budgetMatch) {
    const parsedBudget = parseTzsPriceInput(budgetMatch[1]);
    const address = input.slice(0, budgetMatch.index).replace(/[,-\s]+$/, '').trim();
    return {
      address: address || input,
      ...(parsedBudget !== null ? { estimatedBudget: parsedBudget } : {}),
    };
  }
  return { address: input };
}

/**
 * 3-step "Ninunulie Sokoni" (Personal Shopper — Nunua Pro style) WhatsApp flow:
 * 1) PSHOP_ITEMS — shopping list items
 * 2) PSHOP_MARKET — market or nearby shop area
 * 3) PSHOP_DELIVERY_BUDGET — delivery address + optional estimated budget
 * Creates a real Firestore order (`type: 'personal_shopper'`, `status: 'pending'`, `#SHP-...`).
 */
export async function handlePersonalShopperFlow(params: {
  senderId: string;
  cleanInput: string;
  dbAdmin: any;
  session: PartnerSessionLike;
  lang: 'sw' | 'en';
  customerName?: string;
  customerPhone?: string;
  deps: PartnerBotDeps;
}): Promise<string | null> {
  const { senderId, cleanInput, dbAdmin, session, lang, customerName, customerPhone, deps } = params;
  const trimmed = cleanInput.trim();
  const isEn = lang === 'en';

  const isTrigger =
    /^(?:🛒\s*|🧺\s*|🛍️\s*)?(ninunulie(?:\s+sokoni)?|nitafutie(?:\s+.+)?|nunua\s+sokoni|orodha\s+ya\s+sokoni|personal\s*shopper|shop\s*for\s*me|CMD:PERSONAL_SHOPPER|PERSONAL_SHOPPER)$/i.test(
      trimmed
    );
  const isPShopStep =
    session.step === 'PSHOP_ITEMS' ||
    session.step === 'PSHOP_MARKET' ||
    session.step === 'PSHOP_DELIVERY_BUDGET';

  if (!isTrigger && !isPShopStep) {
    return null;
  }

  const clearState = () => {
    delete session.details.pshopItems;
    delete session.details.pshopMarketArea;
    delete session.details.pshopCancelCode;
  };

  if (isPShopStep && /^(ghairi|cancel|acha)$/i.test(trimmed)) {
    clearState();
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details.quickReplyButtons = [{ id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' }];
    await deps.saveSession(session, dbAdmin);
    return isEn
      ? `[[EN_NATIVE]]❎ Personal Shopper request cancelled.`
      : `❎ Ombi la Ninunulie Sokoni limeghairiwa.`;
  }

  if (isTrigger) {
    clearState();
    session.step = 'PSHOP_ITEMS';
    delete session.service;
    session.details.quickReplyButtons = [{ id: 'GHAIRI', title: isEn ? '❎ Cancel' : '❎ Ghairi' }];
    await deps.saveSession(session, dbAdmin);
    return isEn
      ? `[[EN_NATIVE]]🧺 *PERSONAL SHOPPER — SHOP FOR ME*\n\nSend your *shopping list* (separate items by comma or new line):\n_Example: Tomatoes 1kg, Onions 1kg, Cooking Oil 1L, Sugar 2kg_`
      : `🧺 *NINUNULIE SOKONI (PERSONAL SHOPPER)*\n\nAndika *orodha ya vitu unavyohitaji* (tenganisha kwa koma au mstari mpya):\n_Mfano: Nyanya kilo 1, Vitunguu kilo 1, Mafuta lita 1, Sukari kilo 2_`;
  }

  if (session.step === 'PSHOP_ITEMS') {
    const items = parsePersonalShopperItems(trimmed);
    if (items.length === 0) {
      return isEn
        ? `[[EN_NATIVE]]⚠️ Please write at least one item to buy (e.g. *Rice 2kg, Beans 1kg*):`
        : `⚠️ Tafadhali andika angalau bidhaa moja unayohitaji (mfano: *Mchele kilo 2, Maharage kilo 1*):`;
    }
    session.details.pshopItems = items;
    session.step = 'PSHOP_MARKET';
    session.details.quickReplyButtons = [
      { id: 'Kariakoo', title: 'Kariakoo' },
      { id: 'Mwenge', title: 'Mwenge' },
      { id: 'Duka la karibu', title: isEn ? 'Nearby Shop' : 'Duka la karibu' },
    ];
    await deps.saveSession(session, dbAdmin);
    const preview = items.map((it, i) => `${i + 1}. ${it}`).join('\n');
    return isEn
      ? `[[EN_NATIVE]]📝 *List Saved (${items.length} item${items.length === 1 ? '' : 's'}):*\n${preview}\n\nWhich *market or shop area* should our shopper buy from? _(e.g. Kariakoo, Buguruni, or Nearby Shop)_:`
      : `📝 *Orodha Imehifadhiwa (${items.length}):*\n${preview}\n\nUnataka tukanunue *soko au eneo gani*? _(Chagua chini au andika, mfano: Kariakoo, Buguruni, au Duka la karibu)_:`;
  }

  if (session.step === 'PSHOP_MARKET') {
    if (trimmed.length < 2) {
      return isEn
        ? `[[EN_NATIVE]]⚠️ Please enter a market or area name (e.g. *Kariakoo*):`
        : `⚠️ Tafadhali andika jina la soko au eneo (mfano: *Kariakoo*):`;
    }
    session.details.pshopMarketArea = trimmed.startsWith('__GPS_PIN__:') ? 'Soko la Karibu (GPS)' : trimmed;
    session.step = 'PSHOP_DELIVERY_BUDGET';
    session.details.quickReplyButtons = [{ id: 'GHAIRI', title: isEn ? '❎ Cancel' : '❎ Ghairi' }];
    await deps.saveSession(session, dbAdmin);
    return isEn
      ? `[[EN_NATIVE]]📍 *Shopping Area:* ${session.details.pshopMarketArea}\n\nNow enter your *delivery address* and optional *estimated budget*:\n_Example: Sinza Palestina, budget 35000_`
      : `📍 *Soko/Eneo:* ${session.details.pshopMarketArea}\n\nSasa andika *mahali pa kuletewa* na _(hiari)_ *bajeti yako*:\n_Mfano: Sinza Palestina, bajeti 35000_`;
  }

  // Step 3: PSHOP_DELIVERY_BUDGET
  const rawAddr = trimmed.startsWith('__GPS_PIN__:') ? 'Eneo la GPS la Mteja' : trimmed;
  if (rawAddr.length < 3) {
    return isEn
      ? `[[EN_NATIVE]]⚠️ Enter a valid delivery address (e.g. *Kinondoni Studio, budget 30000*):`
      : `⚠️ Andika anwani sahihi ya kuletewa (mfano: *Kinondoni Studio, bajeti 30000*):`;
  }

  const items: string[] = Array.isArray(session.details.pshopItems) ? session.details.pshopItems : [];
  const marketArea = String(session.details.pshopMarketArea || 'Duka la karibu');
  const { address: deliveryAddress, estimatedBudget } = parseAddressAndBudget(rawAddr);
  const randSuffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const bookingCode = `SHP-${randSuffix}`;
  const orderPhone = String(customerPhone || session.details.phone || normalizeDigits(senderId) || senderId).trim();
  const orderCustomerName = String(customerName || session.details.customerName || 'Mteja wa WhatsApp').trim();
  const nowDate = new Date();

  const orderDoc = cleanUndefined({
    type: 'personal_shopper',
    category: 'personal_shopper',
    vendorId: 'personal-shopper-network',
    vendorName: 'Papo Hapo Personal Shopper',
    status: 'pending',
    bookingCode,
    items: items.map((name) => ({ name, quantity: 1, price: 0 })),
    shoppingList: items,
    marketArea,
    deliveryAddress,
    estimatedBudget: estimatedBudget ?? 0,
    totalAmount: estimatedBudget ?? 0,
    customerName: orderCustomerName,
    customerPhone: orderPhone,
    metaSenderId: senderId,
    source: 'whatsapp',
    notes: `Ninunulie Sokoni (${marketArea}): ${items.join(', ')}`,
    createdAt: nowDate,
    updatedAt: nowDate,
  });

  if (dbAdmin) {
    await dbAdmin.collection('orders').add(orderDoc).catch((err: any) => {
      console.warn('[Personal Shopper] Failed saving order:', err instanceof Error ? err.message : err);
    });
  }

  clearState();
  session.step = 'COLLECTING_ROUTE';
  delete session.service;
  session.details.quickReplyButtons = [
    { id: 'CMD:MY_ORDERS', title: isEn ? '📋 My Orders' : '📋 Oda Zangu' },
    { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
  ];
  await deps.saveSession(session, dbAdmin);

  const trackUrl = deps.buildOrdersTrackingUrl(orderPhone, bookingCode);
  const budgetLineSw = estimatedBudget ? `💰 *Bajeti:* ~TZS ${estimatedBudget.toLocaleString()}/=\n` : '';
  const budgetLineEn = estimatedBudget ? `💰 *Estimated Budget:* ~TZS ${estimatedBudget.toLocaleString()}/=\n` : '';
  const itemBullets = items.map((it) => `• ${it}`).join('\n');

  if (isEn) {
    return (
      `[[EN_NATIVE]]✅ *PERSONAL SHOPPER ORDER RECEIVED!* (#${bookingCode})\n\n` +
      `🛍️ *List:*\n${itemBullets}\n\n` +
      `🏪 *Market/Area:* ${marketArea}\n` +
      `📍 *Deliver To:* ${deliveryAddress}\n` +
      budgetLineEn +
      `\n⏳ A Papo Hapo shopper will confirm exact market prices & deliver to your door!\n` +
      `🔗 *Track:* ${trackUrl}\n` +
      `_To cancel, reply #${bookingCode} or contact support._`
    );
  }

  return (
    `✅ *OMBI LA NINUNULIE SOKONI LIMEPOKELEWA!* (#${bookingCode})\n\n` +
    `🛍️ *Orodha:*\n${itemBullets}\n\n` +
    `🏪 *Soko/Eneo:* ${marketArea}\n` +
    `📍 *Kuletewa:* ${deliveryAddress}\n` +
    budgetLineSw +
    `\n⏳ Mnunuzi wetu wa karibu atathibitisha bei halisi ya sokoni na kukuletea mzigo!\n` +
    `🔗 *Fuatilia:* ${trackUrl}\n` +
    `_Kughairi ombi, wasiliana na Huduma kwa Wateja ukitaja *#${bookingCode}*._`
  );
}

/**
 * Shared zero-loss fee & ClickPesa pricing engine used by both server (/api/_lib/*)
 * and client UI (/src/components/*) so previews match server-authoritative billing 100%.
 */

export interface ClickPesaFeeTier {
  min: number;
  max: number;
  fee: number;
}

/**
 * Official ClickPesa Tanzania Mobile Money & TanQR Payout Fee Schedule (TZS)
 */
export const CLICKPESA_PAYOUT_TIERS: ClickPesaFeeTier[] = [
  { min: 100, max: 999, fee: 52 },
  { min: 1000, max: 1999, fee: 72 },
  { min: 2000, max: 2999, fee: 104 },
  { min: 3000, max: 3999, fee: 116 },
  { min: 4000, max: 4999, fee: 168 },
  { min: 5000, max: 6999, fee: 234 },
  { min: 7000, max: 7999, fee: 360 },
  { min: 8000, max: 9999, fee: 430 },
  { min: 10000, max: 14999, fee: 642 },
  { min: 15000, max: 19999, fee: 680 },
  { min: 20000, max: 29999, fee: 700 },
  { min: 30000, max: 39999, fee: 980 },
  { min: 40000, max: 49999, fee: 1038 },
  { min: 50000, max: 99999, fee: 1460 },
  { min: 100000, max: 199999, fee: 1868 },
  { min: 200000, max: 299999, fee: 2220 },
  { min: 300000, max: 399999, fee: 3180 },
  { min: 400000, max: 499999, fee: 3764 },
  { min: 500000, max: 599999, fee: 4672 },
  { min: 600000, max: 699999, fee: 5712 },
  { min: 700000, max: 799999, fee: 6560 },
  { min: 800000, max: 899999, fee: 7800 },
  { min: 900000, max: 1000000, fee: 8508 },
  { min: 1000001, max: 3000000, fee: 9346 },
  { min: 3000001, max: 5000000, fee: 9890 },
];

export const CLICKPESA_USSD_COLLECTION_TIERS_STD: ClickPesaFeeTier[] = [
  { min: 500, max: 899, fee: 54 },
  { min: 900, max: 1999, fee: 92 },
  { min: 2000, max: 2999, fee: 124 },
  { min: 3000, max: 3999, fee: 230 },
  { min: 4000, max: 4399, fee: 380 },
  { min: 4400, max: 8999, fee: 580 },
  { min: 9000, max: 19999, fee: 920 },
  { min: 20000, max: 39999, fee: 1150 },
  { min: 40000, max: 49999, fee: 1572 },
  { min: 50000, max: 95999, fee: 2136 },
  { min: 96000, max: 199999, fee: 3240 },
  { min: 200000, max: 299999, fee: 3660 },
  { min: 300000, max: 399999, fee: 4080 },
  { min: 400000, max: 499999, fee: 4340 },
  { min: 500000, max: 599999, fee: 4820 },
  { min: 600000, max: 799999, fee: 5230 },
  { min: 800000, max: 999999, fee: 6146 },
  { min: 1000000, max: 1999999, fee: 7210 },
  { min: 2000000, max: 3000000, fee: 7960 },
];

export const CLICKPESA_USSD_COLLECTION_TIERS_YAS: ClickPesaFeeTier[] = [
  { min: 500, max: 899, fee: 64 },
  { min: 900, max: 1999, fee: 102 },
  { min: 2000, max: 2999, fee: 134 },
  { min: 3000, max: 3999, fee: 270 },
  { min: 4000, max: 4399, fee: 424 },
  { min: 4400, max: 4999, fee: 560 },
  { min: 5000, max: 5999, fee: 640 },
  { min: 6000, max: 6999, fee: 740 },
  { min: 7000, max: 7999, fee: 840 },
  { min: 8000, max: 8999, fee: 940 },
  { min: 9000, max: 19999, fee: 1140 },
  { min: 20000, max: 39999, fee: 1550 },
  { min: 40000, max: 49999, fee: 2072 },
  { min: 50000, max: 95999, fee: 3096 },
  { min: 96000, max: 199999, fee: 5240 },
  { min: 200000, max: 299999, fee: 4598 },
  { min: 300000, max: 399999, fee: 6000 },
  { min: 400000, max: 499999, fee: 7500 },
  { min: 500000, max: 599999, fee: 9000 },
  { min: 600000, max: 799999, fee: 10000 },
  { min: 800000, max: 999999, fee: 10500 },
  { min: 1000000, max: 1399999, fee: 12000 },
  { min: 1400000, max: 1999999, fee: 13000 },
  { min: 2000000, max: 3000000, fee: 15000 },
];

export interface PapoPayFeeConfigLike {
  transferFeePercent?: number;
  transferFeeFlat?: number;
  transferFeeMin?: number;
  withdrawalFeeMode?: 'clickpesa_markup' | 'percent';
  withdrawalMarkupPercent?: number;
  withdrawalMarkupMin?: number;
  withdrawalFeePercent?: number;
  withdrawalFeeMin?: number;
  wakalaDepositFeePercent?: number;
  wakalaDepositFeeMin?: number;
  wakalaDepositCommissionPercent?: number;
  wakalaWithdrawFeePercent?: number;
  wakalaWithdrawFeeMin?: number;
  wakalaWithdrawCommissionPercent?: number;
  defaultMerchantFeePercent?: number;
  depositFeePercent?: number;
  depositFeeMin?: number;
}

export function computeClickPesaPayoutCost(amount: number): number {
  const cleanAmt = Math.max(0, Math.round(Number(amount || 0)));
  if (cleanAmt <= 0) return 0;
  for (const tier of CLICKPESA_PAYOUT_TIERS) {
    if (cleanAmt >= tier.min && cleanAmt <= tier.max) {
      return tier.fee;
    }
  }
  if (cleanAmt < 100) return 52;
  return Math.max(9890, Math.round(cleanAmt * 0.005));
}

export function computeClickPesaUssdCollectionFee(amount: number, network?: string): number {
  const cleanAmt = Math.max(0, Math.round(Number(amount || 0)));
  if (cleanAmt <= 0) return 0;
  const upper = String(network || '').toUpperCase();
  const isYas = upper.includes('TIGO') || upper.includes('YAS') || upper.includes('MIXX');
  const tiers = isYas ? CLICKPESA_USSD_COLLECTION_TIERS_YAS : CLICKPESA_USSD_COLLECTION_TIERS_STD;
  for (const tier of tiers) {
    if (cleanAmt >= tier.min && cleanAmt <= tier.max) {
      return tier.fee;
    }
  }
  if (cleanAmt < 500) return isYas ? 64 : 54;
  return isYas ? 15000 : 7960;
}

export interface MobileWithdrawalFeeBreakdown {
  amount: number;
  gatewayCost: number;
  platformProfit: number;
  totalFee: number;
  totalDebit: number;
  mode: 'clickpesa_markup' | 'percent';
}

/**
 * Computes mobile money withdrawal fee.
 * Default mode (`clickpesa_markup`) guarantees ZERO loss against ClickPesa's tiered payout fees
 * by adding PapoPay's profit markup directly on top of ClickPesa's exact bracket cost.
 */
export function computeMobileWithdrawalBreakdown(
  amount: number,
  settings?: PapoPayFeeConfigLike | null
): MobileWithdrawalFeeBreakdown {
  const cleanAmt = Math.max(0, Math.round(Number(amount || 0)));
  if (cleanAmt <= 0) {
    return { amount: 0, gatewayCost: 0, platformProfit: 0, totalFee: 0, totalDebit: 0, mode: 'clickpesa_markup' };
  }

  const mode = settings?.withdrawalFeeMode === 'percent' ? 'percent' : 'clickpesa_markup';
  const gatewayCost = computeClickPesaPayoutCost(cleanAmt);
  const markupPct = Math.max(0, Number(settings?.withdrawalMarkupPercent ?? 0.8));
  const markupMin = Math.max(0, Math.round(Number(settings?.withdrawalMarkupMin ?? 250)));
  const rawProfit = Math.max(markupMin, Math.round((cleanAmt * markupPct) / 100));

  if (mode === 'clickpesa_markup') {
    const totalFee = gatewayCost + rawProfit;
    return {
      amount: cleanAmt,
      gatewayCost,
      platformProfit: rawProfit,
      totalFee,
      totalDebit: cleanAmt + totalFee,
      mode,
    };
  }

  const pct = Math.max(0, Number(settings?.withdrawalFeePercent ?? 2.5));
  const minFee = Math.max(0, Math.round(Number(settings?.withdrawalFeeMin ?? 900)));
  const pctFee = pct === 0 && minFee === 0 ? 0 : Math.max(minFee, Math.round((cleanAmt * pct) / 100));
  // Zero-loss safeguard: never go below ClickPesa cost + markupMin when markupMin > 0
  const floorFee = gatewayCost + markupMin;
  const totalFee = Math.max(pctFee, floorFee);
  return {
    amount: cleanAmt,
    gatewayCost,
    platformProfit: Math.max(0, totalFee - gatewayCost),
    totalFee,
    totalDebit: cleanAmt + totalFee,
    mode,
  };
}

export interface WakalaCashOutBreakdown {
  cashToCustomer: number;
  customerFee: number;
  totalCustomerDebit: number;
  wakalaCommission: number;
  platformProfit: number;
  wakalaFloatCredit: number;
}

/**
 * Zero-sum accounting for Wakala Cash-Out (Face, Palm, or QR+PIN).
 * Customer pays fee >= Wakala commission so PapoPay ALWAYS keeps platformProfit >= 0.
 */
export function computeWakalaCashOutBreakdown(
  amount: number,
  settings?: PapoPayFeeConfigLike | null,
  stationCommissionRatePct?: number | null
): WakalaCashOutBreakdown {
  const cleanAmt = Math.max(0, Math.round(Number(amount || 0)));
  if (cleanAmt <= 0) {
    return {
      cashToCustomer: 0,
      customerFee: 0,
      totalCustomerDebit: 0,
      wakalaCommission: 0,
      platformProfit: 0,
      wakalaFloatCredit: 0,
    };
  }

  const wakalaRate = Math.max(
    0,
    Math.min(10, Number(stationCommissionRatePct ?? settings?.wakalaWithdrawCommissionPercent ?? 1.2))
  );
  const rawWakalaComm = wakalaRate > 0 ? Math.max(100, Math.round((cleanAmt * wakalaRate) / 100)) : 0;

  const feePct = Math.max(0, Math.min(15, Number(settings?.wakalaWithdrawFeePercent ?? 1.8)));
  const feeMin = Math.max(0, Math.round(Number(settings?.wakalaWithdrawFeeMin ?? 300)));
  const baseCustomerFee = feePct === 0 && feeMin === 0 ? 0 : Math.max(feeMin, Math.round((cleanAmt * feePct) / 100));

  // Ensure PapoPay never pays Wakala out of pocket: customerFee >= rawWakalaComm + min margin
  const minPlatformMargin = rawWakalaComm > 0 ? Math.max(50, Math.round(cleanAmt * 0.002)) : 0;
  const customerFee = Math.max(baseCustomerFee, rawWakalaComm + minPlatformMargin);
  const wakalaCommission = Math.min(rawWakalaComm, customerFee);
  const platformProfit = Math.max(0, customerFee - wakalaCommission);

  return {
    cashToCustomer: cleanAmt,
    customerFee,
    totalCustomerDebit: cleanAmt + customerFee,
    wakalaCommission,
    platformProfit,
    wakalaFloatCredit: cleanAmt,
  };
}

export interface WakalaCashInBreakdown {
  cashFromCustomer: number;
  customerFee: number;
  netCreditedToCustomer: number;
  wakalaCommission: number;
  platformProfit: number;
  wakalaFloatDebit: number;
}

/**
 * Zero-sum accounting for Wakala Cash-In (Face, Palm, or Direct Phone Deposit).
 * Customer hands Wakala `cashFromCustomer` cash; Wakala float drops by `cashFromCustomer`.
 * Customer wallet receives `cashFromCustomer - customerFee`; Wakala commission + PapoPay profit come ONLY from `customerFee`.
 * If Admin sets `wakalaDepositFeePercent = 0` (promo), commission automatically caps to 0 so PapoPay NEVER suffers a loss.
 */
export function computeWakalaCashInBreakdown(
  amount: number,
  settings?: PapoPayFeeConfigLike | null,
  stationDepositCommissionPct?: number | null
): WakalaCashInBreakdown {
  const cleanAmt = Math.max(0, Math.round(Number(amount || 0)));
  if (cleanAmt <= 0) {
    return {
      cashFromCustomer: 0,
      customerFee: 0,
      netCreditedToCustomer: 0,
      wakalaCommission: 0,
      platformProfit: 0,
      wakalaFloatDebit: 0,
    };
  }

  const feePct = Math.max(0, Math.min(10, Number(settings?.wakalaDepositFeePercent ?? 0.5)));
  const feeMin = Math.max(0, Math.round(Number(settings?.wakalaDepositFeeMin ?? 100)));
  const customerFee =
    feePct === 0 && feeMin === 0
      ? 0
      : Math.min(Math.floor(cleanAmt * 0.5), Math.max(feeMin, Math.round((cleanAmt * feePct) / 100)));

  const commRate = Math.max(
    0,
    Math.min(10, Number(stationDepositCommissionPct ?? settings?.wakalaDepositCommissionPercent ?? 0.3))
  );
  const desiredComm = commRate > 0 ? Math.round((cleanAmt * commRate) / 100) : 0;
  // Strictly funded from customerFee so net platform profit >= 0
  const wakalaCommission = Math.min(customerFee, desiredComm);
  const platformProfit = Math.max(0, customerFee - wakalaCommission);
  const netCreditedToCustomer = Math.max(0, cleanAmt - customerFee);

  return {
    cashFromCustomer: cleanAmt,
    customerFee,
    netCreditedToCustomer,
    wakalaCommission,
    platformProfit,
    wakalaFloatDebit: cleanAmt,
  };
}

export function computeDepositFeeBreakdown(
  amount: number,
  settings?: PapoPayFeeConfigLike | null
): { amount: number; platformFee: number; totalPayable: number } {
  const cleanAmt = Math.max(0, Math.round(Number(amount || 0)));
  if (cleanAmt <= 0) return { amount: 0, platformFee: 0, totalPayable: 0 };
  const pct = Math.max(0, Math.min(15, Number(settings?.depositFeePercent ?? 0)));
  const min = Math.max(0, Math.round(Number(settings?.depositFeeMin ?? 0)));
  const platformFee = pct === 0 && min === 0 ? 0 : Math.max(min, Math.round((cleanAmt * pct) / 100));
  return {
    amount: cleanAmt,
    platformFee,
    totalPayable: cleanAmt + platformFee,
  };
}

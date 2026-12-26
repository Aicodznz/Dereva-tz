import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export type DossierSectionId =
  | 'order_info'
  | 'identity'
  | 'wallet_summary'
  | 'ledger'
  | 'deposits_withdrawals'
  | 'business_vendor'
  | 'business_wakala'
  | 'business_merchant'
  | 'business_driver'
  | 'orders'
  | 'rides_parcels'
  | 'kyc_docs'
  | 'activity_logs'
  | 'account_fields';

export interface DossierSectionDef {
  id: DossierSectionId;
  label: string;
  description: string;
  count?: number;
  defaultSelected: boolean;
}

export interface DossierExportOptions {
  adminName?: string;
  dateFrom?: string;
  dateTo?: string;
  docThumbnails?: Array<{ label: string; url?: string | null; meta?: string }>;
}

export function fmtTzs(val: any): string {
  const num = Math.round(Number(val || 0));
  return `TZS ${num.toLocaleString()}`;
}

export function fmtDate(val: any): string {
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

export function safeStr(val: any, fallback = '—'): string {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'boolean') return val ? 'Ndiyo' : 'Hapana';
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch {
      return fallback;
    }
  }
  return String(val);
}

/** Guard against CSV / Excel formula injection in user-controlled strings */
function safeExcelCell(val: any): string | number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const s = safeStr(val, '');
  if (!s) return '';
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

export function roleLabelSw(role?: string): string {
  const r = String(role || 'customer').toLowerCase();
  if (r === 'admin' || r === 'superadmin') return 'Msimamizi (Admin)';
  if (r === 'wakala' || r === 'agent') return 'Wakala';
  if (r === 'merchant' || r === 'merchant_pos') return 'Merchant POS';
  if (r === 'vendor') return 'Muuzaji (Vendor)';
  if (r === 'driver' || r === 'rider') return 'Dereva / Msafirishaji';
  return 'Mteja (Customer)';
}

export function statusLabelSw(status?: string): string {
  const s = String(status || '').toLowerCase();
  if (!s || s === 'completed' || s === 'success' || s === 'paid' || s === 'credited') return 'Imekamilika';
  if (s === 'approved' || s === 'active' || s === 'verified') return 'Imethibitishwa';
  if (s === 'pending' || s === 'processing') return 'Inasubiri';
  if (s === 'failed') return 'Imeshindikana';
  if (s === 'cancelled' || s === 'canceled') return 'Imeghairiwa';
  if (s === 'rejected') return 'Imekataliwa';
  if (s === 'blocked' || s === 'suspended') return 'Imesimamishwa';
  return s.toUpperCase();
}

export function filterRowsByDateRange<T extends { createdAtIso?: string | null; createdAt?: any; sortMs?: number }>(
  rows: T[],
  dateFrom?: string,
  dateTo?: string
): T[] {
  if (!dateFrom && !dateTo) return rows;
  const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : 0;
  const toMs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : Number.POSITIVE_INFINITY;
  return rows.filter((r) => {
    const raw = r.sortMs || (r.createdAtIso ? Date.parse(r.createdAtIso) : r.createdAt ? Date.parse(String(r.createdAt)) : 0);
    if (!raw || Number.isNaN(raw)) return true;
    return raw >= fromMs && raw <= toMs;
  });
}

function makeFileSlug(name: string): string {
  const clean = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const datePart = new Date().toISOString().slice(0, 10);
  return `PapoPay_${clean || 'Mhusika'}_${datePart}`;
}

export function getDossierTitleName(dossier: any, fallbackLabel?: string): string {
  const p = dossier?.participant;
  const order = dossier?.order;
  const vendors: any[] = dossier?.vendors || [];
  const candidates = [
    p?.displayName,
    p?.fullName,
    p?.name,
    order?.customerName,
    vendors[0]?.businessName,
    fallbackLabel,
    p?.email?.split?.('@')?.[0],
  ];
  for (const c of candidates) {
    const s = String(c || '').trim();
    if (s && s.toLowerCase() !== 'mteja wa papopay') return s;
  }
  return p?.phone ? `Mteja (${p.phone})` : 'Mhusika wa PapoPay';
}

export function getAvailableDossierSections(dossier: any): DossierSectionDef[] {
  if (!dossier) return [];
  const caps = dossier.capabilities || {};
  const ledger: any[] = dossier.unifiedLedger || dossier.walletTransactions || [];
  const depCount = (dossier.deposits || []).length;
  const disCount = (dossier.disbursements || []).length;
  const ordersCount = (dossier.orders || []).length;
  const ridesCount = (dossier.rides || []).length;
  const parcelsCount = (dossier.parcels || []).length;
  const vendorsCount = (dossier.vendors || []).length;
  const logsCount = (dossier.activityLogs || []).length;
  const p = dossier.participant;
  const face = dossier.faceProfile;

  const docsCount = [
    p?.photoURL,
    face?.photoUrl || p?.faceImageUrl,
    face?.palmPhotoUrl || p?.palmPhotoUrl,
    p?.nidaUrl,
    p?.licenseFrontUrl,
    p?.licenseBackUrl,
    p?.latraUrl,
    dossier.vendors?.[0]?.businessDocs?.licenseUrl,
    dossier.vendors?.[0]?.businessDocs?.taxCertUrl,
  ].filter(Boolean).length;

  const list: DossierSectionDef[] = [];

  if (dossier.order) {
    list.push({
      id: 'order_info',
      label: 'Maelezo ya Oda & Wahusika',
      description: 'Kiasi, hali ya malipo, mteja, muuzaji na dereva',
      defaultSelected: true,
    });
  }

  if (p) {
    list.push({
      id: 'identity',
      label: 'Utambulisho, Mawasiliano & KYC',
      description: 'Jina, simu, WhatsApp, email, NIDA, PIN & Biometrics',
      defaultSelected: true,
    });
  }

  list.push({
    id: 'wallet_summary',
    label: 'Muhtasari wa Fedha & Salio Halisi',
    description: 'Salio la pochi, escrow, jumla kuweka/kutoa, ada & pointi',
    defaultSelected: true,
  });

  if (ledger.length > 0) {
    list.push({
      id: 'ledger',
      label: 'Leja ya Miamala Yote',
      description: 'Cash-In, Cash-Out, P2P, malipo ya POS & bili',
      count: ledger.length,
      defaultSelected: true,
    });
  }

  if (depCount + disCount > 0) {
    list.push({
      id: 'deposits_withdrawals',
      label: 'Maombi ya Kuweka & Kutoa',
      description: 'Rekodi za mobile money deposits & disbursements',
      count: depCount + disCount,
      defaultSelected: true,
    });
  }

  if (caps.isVendor || vendorsCount > 0) {
    list.push({
      id: 'business_vendor',
      label: 'Taarifa za Duka / Biashara',
      description: 'TIN, mawasiliano, anwani na hali ya duka',
      count: vendorsCount,
      defaultSelected: true,
    });
  }

  if (caps.isWakala) {
    list.push({
      id: 'business_wakala',
      label: 'Kituo cha Wakala & Float',
      description: 'Salio la float, kamisheni na maombi ya float',
      count: (dossier.floatRequests || []).length,
      defaultSelected: true,
    });
  }

  if (caps.isMerchant) {
    list.push({
      id: 'business_merchant',
      label: 'Merchant POS & Mauzo',
      description: 'Terminal ID, mauzo, salio lisilolipwa & settlements',
      count: (dossier.settlementRequests || []).length,
      defaultSelected: true,
    });
  }

  if (caps.isDriver) {
    list.push({
      id: 'business_driver',
      label: 'Dereva, Chombo & Mapato',
      description: 'Plate number, leseni, LATRA & mapato ya safari',
      defaultSelected: true,
    });
  }

  if (ordersCount > 0) {
    list.push({
      id: 'orders',
      label: 'Historia ya Oda',
      description: 'Oda zote za chakula, bidhaa au huduma',
      count: ordersCount,
      defaultSelected: true,
    });
  }

  if (ridesCount + parcelsCount > 0) {
    list.push({
      id: 'rides_parcels',
      label: 'Safari & Vifurushi',
      description: 'Historia ya taksi/bodaboda na usafirishaji wa mizigo',
      count: ridesCount + parcelsCount,
      defaultSelected: true,
    });
  }

  if (docsCount > 0) {
    list.push({
      id: 'kyc_docs',
      label: 'Picha & Nyaraka (KYC)',
      description: 'Huonekana kwenye Print / A4',
      count: docsCount,
      defaultSelected: false,
    });
  }

  if (logsCount > 0) {
    list.push({
      id: 'activity_logs',
      label: 'Kumbukumbu za Matumizi',
      description: 'Matukio na historia ya kuingia kwenye mfumo',
      count: logsCount,
      defaultSelected: false,
    });
  }

  if (p) {
    list.push({
      id: 'account_fields',
      label: 'Data Zote za Akaunti (Kiufundi)',
      description: 'Viashiria vya ndani vilivyosafishwa siri',
      defaultSelected: false,
    });
  }

  return list;
}

function fitSheetColumns(ws: XLSX.WorkSheet, rows: Array<Array<any>>) {
  const colWidths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, idx) => {
      const len = String(cell ?? '').length;
      colWidths[idx] = Math.min(48, Math.max(colWidths[idx] || 10, len + 3));
    });
  }
  ws['!cols'] = colWidths.map((wch) => ({ wch }));
}

export function exportDossierToExcel(
  dossier: any,
  selected: Set<DossierSectionId>,
  opts: DossierExportOptions = {}
): string {
  const p = dossier?.participant || {};
  const ws = dossier?.walletSummary || {};
  const caps = dossier?.capabilities || {};
  const titleName = getDossierTitleName(dossier);
  const wb = XLSX.utils.book_new();
  const hasAny = (id: DossierSectionId) => selected.has(id);

  // Sheet 1: Muhtasari (Identity + Financial Summary + Role profiles)
  const summaryRows: Array<Array<any>> = [
    ['PAPO HAPO / PAPOPAY — RIPOTI YA MHUSIKA'],
    ['Jina Kamili', safeExcelCell(titleName)],
    ['Nafasi (Role)', safeExcelCell(roleLabelSw(p.role))],
    ['UID', safeExcelCell(p.uid || dossier?.order?.id || '')],
    ['Imechapishwa', safeExcelCell(fmtDate(dossier?.generatedAt || new Date().toISOString()))],
    ['Msimamizi', safeExcelCell(opts.adminName || 'System Admin')],
    ...(opts.dateFrom || opts.dateTo
      ? [['Kipindi cha Tarehe', safeExcelCell(`${opts.dateFrom || 'Mwanzo'} hadi ${opts.dateTo || 'Leo'}`)]]
      : []),
    [],
  ];

  if (hasAny('identity') && dossier?.participant) {
    summaryRows.push(
      ['=== UTAMBULISHO, MAWASILIANO & KYC ==='],
      ['Kipengele', 'Taarifa'],
      ['Jina Kamili', safeExcelCell(p.displayName || p.fullName || p.name)],
      ['Username', safeExcelCell(p.username ? `@${String(p.username).replace(/^@+/, '')}` : '—')],
      ['Wallet ID', safeExcelCell(p.walletId || '—')],
      ['Simu', safeExcelCell(p.phone || p.phoneNumber || '—')],
      ['WhatsApp', safeExcelCell(p.whatsappPhone || p.phone || '—')],
      ['Barua Pepe', safeExcelCell(p.email || '—')],
      ['Namba ya NIDA', safeExcelCell(p.nidaNumber || '—')],
      ['Hali ya NIDA', safeExcelCell(statusLabelSw(p.nidaStatus))],
      ['Hali ya Akaunti', safeExcelCell(statusLabelSw(p.status || 'active'))],
      ['Anwani / Eneo', safeExcelCell(p.address || [p.ward, p.district, p.region].filter(Boolean).join(', ') || p.locationName || '—')],
      ['PIN ya Pochi', p.walletPinSet ? 'Imewekwa (Salama)' : 'Haijawekwa'],
      ['Usajili wa Uso (Face ID)', p.hasFaceEnrolled ? 'Imesajiliwa' : 'Bado'],
      ['Usajili wa Kiganja (Palm)', p.hasPalmEnrolled ? 'Imesajiliwa' : 'Bado'],
      ['Alijiunga', safeExcelCell(fmtDate(p.createdAtIso))],
      ['Kuingia Mwisho', safeExcelCell(fmtDate(p.lastLoginAtIso || p.lastActiveAtIso))],
      []
    );
  }

  if (hasAny('wallet_summary')) {
    summaryRows.push(
      ['=== MUHTASARI WA FEDHA & SALIO HALISI ==='],
      ['Kipengele', 'Kiasi / Hali'],
      ['Salio la Pochi (Sasa)', Number(ws.walletBalance || 0)],
      ['Salio Lililoshikiliwa (Escrow)', Number(ws.reservedBalance || 0)],
      ['Salio Huru (Linalopatikana)', Number(ws.availableBalance || 0)],
      ['Jumla Kuweka (Deposits)', Number(ws.totalDepositsTzs || 0)],
      ['Jumla Kutoa (Withdrawals)', Number(ws.totalWithdrawalsTzs || 0)],
      ['Jumla Ada Zilizokatwa', Number(ws.totalFeesTzs || 0)],
      ['Jumla P2P Alizotuma', Number(ws.totalP2PSentTzs || 0)],
      ['Jumla P2P Alizopokea', Number(ws.totalP2PReceivedTzs || 0)],
      ['Jumla Matumizi POS / Bili', Number(ws.totalMerchantSpentTzs || 0)],
      ['Pointi (PapoCoins)', Number(ws.papoPoints || 0)],
      ['Hali ya Uanzishaji', ws.walletActivated ? 'Imewashwa' : 'Haijawashwa']
    );
    if (caps.isWakala) {
      summaryRows.push(
        ['Wakala Float', Number(ws.wakalaFloatBalance || 0)],
        ['Wakala Kamisheni', Number(ws.wakalaCommissionBalance || 0)]
      );
    }
    if (caps.isMerchant) {
      summaryRows.push(
        ['Merchant POS Mauzo', Number(ws.merchantSalesTotal || 0)],
        ['Merchant Salio Haijalipwa', Number(ws.merchantUnsettledBalance || 0)]
      );
    }
    if (caps.isDriver) {
      summaryRows.push(
        ['Dereva Salio', Number(ws.driverBalance || 0)],
        ['Dereva Jumla Mapato', Number(ws.driverTotalEarnings || 0)]
      );
    }
    summaryRows.push([]);
  }

  if (summaryRows.length > 7) {
    const sheet = XLSX.utils.aoa_to_sheet(summaryRows);
    fitSheetColumns(sheet, summaryRows);
    XLSX.utils.book_append_sheet(wb, sheet, 'Muhtasari');
  }

  // Sheet 2: Leja ya Miamala
  if (hasAny('ledger')) {
    const ledger = filterRowsByDateRange(
      (dossier?.unifiedLedger || dossier?.walletTransactions || []) as any[],
      opts.dateFrom,
      opts.dateTo
    );
    const rows: Array<Array<any>> = [
      ['Tarehe', 'Kumbukumbu', 'Aina', 'Maelezo', 'Mwelekeo', 'Kiasi (TZS)', 'Ada (TZS)', 'Njia', 'Mshirika', 'Hali'],
      ...ledger.map((tx) => [
        safeExcelCell(fmtDate(tx.createdAtIso || tx.createdAt)),
        safeExcelCell(tx.refCode || tx.id),
        safeExcelCell(tx.title || tx.type),
        safeExcelCell(tx.subtitle || tx.description || ''),
        tx.direction === 'credit' ? 'Kuingia (+)' : 'Kutoka (-)',
        tx.direction === 'credit' ? Number(tx.amount || 0) : -Number(tx.amount || 0),
        Number(tx.fee || 0),
        safeExcelCell(tx.channel || tx.paymentMethod || ''),
        safeExcelCell(tx.counterparty || ''),
        safeExcelCell(statusLabelSw(tx.status)),
      ]),
    ];
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    fitSheetColumns(sheet, rows);
    XLSX.utils.book_append_sheet(wb, sheet, 'Miamala');
  }

  // Sheet 3: Kuweka & Kutoa
  if (hasAny('deposits_withdrawals')) {
    const deps = filterRowsByDateRange((dossier?.deposits || []) as any[], opts.dateFrom, opts.dateTo);
    const diss = filterRowsByDateRange((dossier?.disbursements || []) as any[], opts.dateFrom, opts.dateTo);
    const rows: Array<Array<any>> = [
      ['Aina', 'Tarehe', 'Rejea', 'Njia / Mtandao', 'Simu', 'Kiasi (TZS)', 'Ada (TZS)', 'Hali'],
      ...deps.map((d) => [
        'Kuweka (Deposit)',
        safeExcelCell(fmtDate(d.createdAtIso || d.createdAt)),
        safeExcelCell(d.refCode || d.id),
        safeExcelCell(d.channel || d.method || ''),
        safeExcelCell(d.phone || ''),
        Number(d.amount || 0),
        Number(d.fee || 0),
        safeExcelCell(statusLabelSw(d.status)),
      ]),
      ...diss.map((d) => [
        'Kutoa (Disbursement)',
        safeExcelCell(fmtDate(d.createdAtIso || d.createdAt)),
        safeExcelCell(d.refCode || d.id),
        safeExcelCell(d.network || ''),
        safeExcelCell(d.phone || ''),
        Number(d.amount || 0),
        Number(d.fee || 0),
        safeExcelCell(statusLabelSw(d.status)),
      ]),
    ];
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    fitSheetColumns(sheet, rows);
    XLSX.utils.book_append_sheet(wb, sheet, 'Kuweka_na_Kutoa');
  }

  // Sheet 4: Oda
  if (hasAny('orders')) {
    const orders = filterRowsByDateRange((dossier?.orders || []) as any[], opts.dateFrom, opts.dateTo);
    const rows: Array<Array<any>> = [
      ['Tarehe', 'Kumbukumbu', 'Aina', 'Duka / Mteja', 'Hali ya Oda', 'Hali ya Malipo', 'Kiasi (TZS)'],
      ...orders.map((o) => [
        safeExcelCell(fmtDate(o.createdAtIso || o.createdAt)),
        safeExcelCell(o.bookingCode || o.id),
        safeExcelCell(o.subType || o.type || 'Oda'),
        safeExcelCell(o.vendorName || o.customerName || ''),
        safeExcelCell(statusLabelSw(o.status)),
        safeExcelCell(statusLabelSw(o.paymentStatus)),
        Number(o.totalAmount || o.amount || 0),
      ]),
    ];
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    fitSheetColumns(sheet, rows);
    XLSX.utils.book_append_sheet(wb, sheet, 'Oda');
  }

  // Sheet 5: Safari & Vifurushi
  if (hasAny('rides_parcels')) {
    const rides = filterRowsByDateRange((dossier?.rides || []) as any[], opts.dateFrom, opts.dateTo);
    const parcels = filterRowsByDateRange((dossier?.parcels || []) as any[], opts.dateFrom, opts.dateTo);
    const rows: Array<Array<any>> = [
      ['Aina', 'Tarehe', 'Kumbukumbu', 'Kuanzia', 'Kwenda', 'Hali', 'Thamani (TZS)'],
      ...rides.map((r) => [
        'Safari / Taksi',
        safeExcelCell(fmtDate(r.createdAtIso || r.createdAt)),
        safeExcelCell(r.id),
        safeExcelCell(r.pickupAddress || ''),
        safeExcelCell(r.dropoffAddress || ''),
        safeExcelCell(statusLabelSw(r.status)),
        Number(r.price || r.fare || 0),
      ]),
      ...parcels.map((pc) => [
        'Kifurushi',
        safeExcelCell(fmtDate(pc.createdAtIso || pc.createdAt)),
        safeExcelCell(pc.trackingCode || pc.id),
        safeExcelCell(pc.pickupAddress || ''),
        safeExcelCell(pc.dropoffAddress || ''),
        safeExcelCell(statusLabelSw(pc.status)),
        Number(pc.price || pc.fee || 0),
      ]),
    ];
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    fitSheetColumns(sheet, rows);
    XLSX.utils.book_append_sheet(wb, sheet, 'Safari_Vifurushi');
  }

  // Sheet 6: Biashara / Kituo (only if selected & applicable)
  if (
    hasAny('business_vendor') ||
    hasAny('business_wakala') ||
    hasAny('business_merchant') ||
    hasAny('business_driver')
  ) {
    const rows: Array<Array<any>> = [['Kitengo', 'Kipengele', 'Taarifa']];
    if (hasAny('business_vendor')) {
      for (const v of dossier?.vendors || []) {
        rows.push(
          ['Duka (Vendor)', 'Jina', safeExcelCell(v.businessName)],
          ['Duka (Vendor)', 'Aina', safeExcelCell(v.category)],
          ['Duka (Vendor)', 'TIN', safeExcelCell(v.tin || '—')],
          ['Duka (Vendor)', 'Simu', safeExcelCell(v.phoneNumber || '—')],
          ['Duka (Vendor)', 'Anwani', safeExcelCell(v.address || '—')],
          ['Duka (Vendor)', 'Hali', safeExcelCell(statusLabelSw(v.status))]
        );
      }
    }
    if (hasAny('business_wakala') && dossier?.wakalaProfile) {
      const wk = dossier.wakalaProfile;
      rows.push(
        ['Wakala', 'Jina la Kituo', safeExcelCell(wk.businessName || '—')],
        ['Wakala', 'Station ID', safeExcelCell(wk.stationId || p.wakalaStationId || '—')],
        ['Wakala', 'Eneo', safeExcelCell(wk.locationName || '—')],
        ['Wakala', 'Float', Number(ws.wakalaFloatBalance || 0)],
        ['Wakala', 'Kamisheni', Number(ws.wakalaCommissionBalance || 0)]
      );
    }
    if (hasAny('business_merchant') && caps.isMerchant) {
      rows.push(
        ['Merchant POS', 'Duka', safeExcelCell(p.merchantStoreName || '—')],
        ['Merchant POS', 'Terminal ID', safeExcelCell(p.posTerminalId || p.merchantStationId || '—')],
        ['Merchant POS', 'Ada (%)', safeExcelCell(p.merchantFeeRate ?? p.merchantFeePct ?? '—')],
        ['Merchant POS', 'Jumla Mauzo', Number(ws.merchantSalesTotal || 0)],
        ['Merchant POS', 'Salio Lisilolipwa', Number(ws.merchantUnsettledBalance || 0)]
      );
    }
    if (hasAny('business_driver') && caps.isDriver) {
      rows.push(
        ['Dereva', 'Chombo', safeExcelCell([p.vehicleBrand, p.vehicleModel, p.vehicleColor].filter(Boolean).join(' ') || '—')],
        ['Dereva', 'Plate Number', safeExcelCell(p.licensePlate || '—')],
        ['Dereva', 'Leseni', safeExcelCell(p.licenseNumber || '—')],
        ['Dereva', 'LATRA', safeExcelCell(p.latraNumber || '—')],
        ['Dereva', 'Salio', Number(ws.driverBalance || 0)],
        ['Dereva', 'Jumla Mapato', Number(ws.driverTotalEarnings || 0)]
      );
    }
    if (rows.length > 1) {
      const sheet = XLSX.utils.aoa_to_sheet(rows);
      fitSheetColumns(sheet, rows);
      XLSX.utils.book_append_sheet(wb, sheet, 'Biashara_Kituo');
    }
  }

  // Sheet 7: Activity Logs
  if (hasAny('activity_logs')) {
    const logs = filterRowsByDateRange((dossier?.activityLogs || []) as any[], opts.dateFrom, opts.dateTo);
    const rows: Array<Array<any>> = [
      ['Tarehe', 'Tukio', 'Maelezo'],
      ...logs.map((l) => [
        safeExcelCell(fmtDate(l.createdAtIso || l.createdAt || l.timestamp)),
        safeExcelCell(l.action || l.event || l.path || l.type),
        safeExcelCell(l.details || l.pageLabel || ''),
      ]),
    ];
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    fitSheetColumns(sheet, rows);
    XLSX.utils.book_append_sheet(wb, sheet, 'Kumbukumbu');
  }

  // Sheet 8: Raw sanitized account fields
  if (hasAny('account_fields') && dossier?.participant) {
    const rows: Array<Array<any>> = [
      ['Sehemu (Field)', 'Thamani'],
      ...Object.entries(p)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, safeExcelCell(v)]),
    ];
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    fitSheetColumns(sheet, rows);
    XLSX.utils.book_append_sheet(wb, sheet, 'Data_Zote');
  }

  if (wb.SheetNames.length === 0) {
    throw new Error('Tafadhali chagua angalau kipengele kimoja kabla ya kupakua Excel.');
  }

  const filename = `${makeFileSlug(titleName)}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export function exportDossierToPdf(
  dossier: any,
  selected: Set<DossierSectionId>,
  opts: DossierExportOptions = {}
): string {
  if (selected.size === 0) {
    throw new Error('Tafadhali chagua angalau kipengele kimoja kabla ya kupakua PDF.');
  }

  const p = dossier?.participant || {};
  const ws = dossier?.walletSummary || {};
  const caps = dossier?.capabilities || {};
  const titleName = getDossierTitleName(dossier);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const hasAny = (id: DossierSectionId) => selected.has(id);

  // Header accent strip
  doc.setFillColor(234, 88, 12); // PapoPay orange-600
  doc.rect(0, 0, pageW, 3.5, 'F');

  doc.setFontSize(8.5);
  doc.setTextColor(234, 88, 12);
  doc.setFont('helvetica', 'bold');
  doc.text('PAPO HAPO / PAPOPAY  •  RIPOTI RASMI YA MHUSIKA (ADMIN DOSSIER)', 14, 12);

  doc.setFontSize(17);
  doc.setTextColor(17, 24, 39);
  doc.text(titleName, 14, 20);

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(107, 114, 128);
  const metaLeft = `${roleLabelSw(p.role)}  •  ${p.phone || '—'}  •  Wallet ID: ${p.walletId || '—'}`;
  doc.text(metaLeft, 14, 25.5);
  const metaRight = `Tarehe: ${fmtDate(dossier?.generatedAt || new Date().toISOString())}`;
  doc.text(metaRight, pageW - 14, 12, { align: 'right' });
  doc.text(`Msimamizi: ${opts.adminName || 'System Admin'}`, pageW - 14, 17, { align: 'right' });
  if (opts.dateFrom || opts.dateTo) {
    doc.text(`Kipindi: ${opts.dateFrom || 'Mwanzo'} - ${opts.dateTo || 'Leo'}`, pageW - 14, 22, { align: 'right' });
  }

  doc.setDrawColor(229, 231, 235);
  doc.line(14, 29, pageW - 14, 29);

  let cursorY = 34;

  const ensureSpace = (neededMm: number) => {
    if (cursorY + neededMm > 276) {
      doc.addPage();
      cursorY = 16;
    }
  };

  const sectionHeading = (label: string) => {
    ensureSpace(14);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(17, 24, 39);
    doc.text(label, 14, cursorY);
    cursorY += 2;
    doc.setDrawColor(234, 88, 12);
    doc.setLineWidth(0.5);
    doc.line(14, cursorY, 48, cursorY);
    doc.setLineWidth(0.2);
    cursorY += 3;
  };

  const lastY = () => ((doc as any).lastAutoTable?.finalY ? Number((doc as any).lastAutoTable.finalY) : cursorY);

  // Order Info
  if (hasAny('order_info') && dossier?.order) {
    const o = dossier.order;
    const parties = dossier.orderParties || {};
    sectionHeading(`Maelezo ya Oda #${o.bookingCode || o.id}`);
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      headStyles: { fillColor: [24, 24, 27], textColor: 255 },
      head: [['Kipengele', 'Maelezo']],
      body: [
        ['Kiasi & Hali ya Malipo', `${fmtTzs(o.totalAmount)} (${statusLabelSw(o.paymentStatus)} • ${safeStr(o.paymentMethod)})`],
        ['Hali ya Oda', `${statusLabelSw(o.status)} (${safeStr(o.subType || o.type)})`],
        ['Mteja', `${safeStr(parties.customer?.displayName || o.customerName)} • ${safeStr(parties.customer?.phone || o.customerPhone)}`],
        ['Duka / Muuzaji', `${safeStr(parties.vendor?.businessName || o.vendorName)} • ${safeStr(parties.vendor?.phoneNumber)}`],
        ['Dereva', `${safeStr(parties.driver?.displayName || o.driverName, 'Hajapangiwa')} • ${safeStr(parties.driver?.phone)}`],
      ],
    });
    cursorY = lastY() + 7;
  }

  // Identity & KYC
  if (hasAny('identity') && dossier?.participant) {
    sectionHeading('Utambulisho, Mawasiliano & KYC');
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 14, right: 14 },
      theme: 'striped',
      styles: { fontSize: 8.2, cellPadding: 2.3 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 38 }, 2: { fontStyle: 'bold', cellWidth: 38 } },
      body: [
        ['Jina Kamili', safeStr(p.displayName || p.fullName || p.name), 'Simu', safeStr(p.phone || p.phoneNumber)],
        ['Username', p.username ? `@${String(p.username).replace(/^@+/, '')}` : '—', 'WhatsApp', safeStr(p.whatsappPhone || p.phone)],
        ['Barua Pepe', safeStr(p.email), 'Namba ya NIDA', `${safeStr(p.nidaNumber)} (${statusLabelSw(p.nidaStatus)})`],
        ['Hali ya Akaunti', statusLabelSw(p.status || 'active'), 'PIN ya Pochi', p.walletPinSet ? 'Imewekwa (Salama)' : 'Haijawekwa'],
        ['Uso (Face ID)', p.hasFaceEnrolled ? 'Imesajiliwa' : 'Bado', 'Kiganja (Palm)', p.hasPalmEnrolled ? 'Imesajiliwa' : 'Bado'],
        ['Anwani / Eneo', safeStr(p.address || [p.ward, p.district, p.region].filter(Boolean).join(', ') || p.locationName), 'Alijiunga', fmtDate(p.createdAtIso)],
      ],
    });
    cursorY = lastY() + 7;
  }

  // Financial Summary
  if (hasAny('wallet_summary')) {
    sectionHeading('Muhtasari wa Fedha & Salio Halisi (PapoPay)');
    const finBody: Array<[string, string, string, string]> = [
      ['Salio la Pochi (Sasa)', fmtTzs(ws.walletBalance), 'Salio Huru', fmtTzs(ws.availableBalance)],
      ['Escrow (Reserved)', fmtTzs(ws.reservedBalance), 'Pointi (PapoCoins)', `${Number(ws.papoPoints || 0).toLocaleString()} pts`],
      ['Jumla Kuweka (Cash-In)', fmtTzs(ws.totalDepositsTzs), 'Jumla Kutoa (Cash-Out)', fmtTzs(ws.totalWithdrawalsTzs)],
      ['Jumla P2P Kutuma', fmtTzs(ws.totalP2PSentTzs), 'Jumla P2P Kupokea', fmtTzs(ws.totalP2PReceivedTzs)],
      ['Jumla Ada Zilizokatwa', fmtTzs(ws.totalFeesTzs), 'Hali ya Pochi', ws.walletActivated ? 'Imewashwa' : 'Haijawashwa'],
    ];
    if (caps.isWakala) {
      finBody.push(['Wakala Float', fmtTzs(ws.wakalaFloatBalance), 'Wakala Kamisheni', fmtTzs(ws.wakalaCommissionBalance)]);
    }
    if (caps.isMerchant) {
      finBody.push(['Merchant Mauzo', fmtTzs(ws.merchantSalesTotal), 'Haijalipwa', fmtTzs(ws.merchantUnsettledBalance)]);
    }
    if (caps.isDriver) {
      finBody.push(['Dereva Salio', fmtTzs(ws.driverBalance), 'Jumla Mapato', fmtTzs(ws.driverTotalEarnings)]);
    }
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      styles: { fontSize: 8.2, cellPadding: 2.6 },
      columnStyles: {
        0: { fillColor: [249, 250, 251], fontStyle: 'bold', cellWidth: 44 },
        1: { halign: 'right', fontStyle: 'bold', textColor: [17, 24, 39] },
        2: { fillColor: [249, 250, 251], fontStyle: 'bold', cellWidth: 44 },
        3: { halign: 'right', fontStyle: 'bold', textColor: [17, 24, 39] },
      },
      body: finBody,
    });
    cursorY = lastY() + 7;
  }

  // Unified Ledger
  if (hasAny('ledger')) {
    const ledger = filterRowsByDateRange(
      (dossier?.unifiedLedger || dossier?.walletTransactions || []) as any[],
      opts.dateFrom,
      opts.dateTo
    );
    sectionHeading(`Leja ya Miamala (${ledger.length})`);
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 14, right: 14 },
      theme: 'striped',
      styles: { fontSize: 7.4, cellPadding: 2 },
      headStyles: { fillColor: [24, 24, 27], textColor: 255, fontSize: 7.5 },
      columnStyles: { 4: { halign: 'right' }, 5: { halign: 'right' } },
      head: [['Tarehe', 'Aina / Maelezo', 'Rejea', 'Hali', 'Ada', 'Kiasi']],
      body: ledger.length
        ? ledger.slice(0, 120).map((tx) => [
            fmtDate(tx.createdAtIso || tx.createdAt),
            `${safeStr(tx.title || tx.type)}${tx.subtitle ? `\n${tx.subtitle}` : ''}`,
            safeStr(tx.refCode || tx.id),
            statusLabelSw(tx.status),
            tx.fee > 0 ? fmtTzs(tx.fee) : '—',
            `${tx.direction === 'credit' ? '+' : '-'}${fmtTzs(tx.amount)}`,
          ])
        : [['—', 'Hakuna miamala katika kipindi hiki.', '—', '—', '—', '—']],
    });
    cursorY = lastY() + 7;
  }

  // Deposits & Disbursements
  if (hasAny('deposits_withdrawals')) {
    const deps = filterRowsByDateRange((dossier?.deposits || []) as any[], opts.dateFrom, opts.dateTo);
    const diss = filterRowsByDateRange((dossier?.disbursements || []) as any[], opts.dateFrom, opts.dateTo);
    sectionHeading(`Kuweka & Kutoa Pesa (${deps.length + diss.length})`);
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 14, right: 14 },
      theme: 'striped',
      styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [234, 88, 12], textColor: 255 },
      columnStyles: { 4: { halign: 'right' } },
      head: [['Aina', 'Tarehe', 'Njia / Simu', 'Hali', 'Kiasi']],
      body: [
        ...deps.map((d) => ['Kuweka', fmtDate(d.createdAtIso || d.createdAt), `${safeStr(d.channel || d.method)} • ${safeStr(d.phone)}`, statusLabelSw(d.status), `+${fmtTzs(d.amount)}`]),
        ...diss.map((d) => ['Kutoa', fmtDate(d.createdAtIso || d.createdAt), `${safeStr(d.network)} • ${safeStr(d.phone)}`, statusLabelSw(d.status), `-${fmtTzs(d.amount)}`]),
      ],
    });
    cursorY = lastY() + 7;
  }

  // Role sections
  if (hasAny('business_vendor') && (dossier?.vendors || []).length > 0) {
    sectionHeading('Taarifa za Duka / Biashara');
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2.2 },
      headStyles: { fillColor: [24, 24, 27], textColor: 255 },
      head: [['Jina la Duka', 'Aina', 'TIN', 'Simu', 'Hali']],
      body: (dossier.vendors || []).map((v: any) => [safeStr(v.businessName), safeStr(v.category), safeStr(v.tin), safeStr(v.phoneNumber), statusLabelSw(v.status)]),
    });
    cursorY = lastY() + 7;
  }

  if (hasAny('business_wakala') && caps.isWakala) {
    const wk = dossier?.wakalaProfile || {};
    sectionHeading('Kituo cha Wakala & Float');
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2.2 },
      body: [
        ['Jina la Kituo', safeStr(wk.businessName), 'Station ID', safeStr(wk.stationId || p.wakalaStationId)],
        ['Eneo', safeStr(wk.locationName), 'Float / Kamisheni', `${fmtTzs(ws.wakalaFloatBalance)} / ${fmtTzs(ws.wakalaCommissionBalance)}`],
      ],
    });
    cursorY = lastY() + 7;
  }

  if (hasAny('business_merchant') && caps.isMerchant) {
    sectionHeading('Merchant POS & Mauzo');
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2.2 },
      body: [
        ['Duka', safeStr(p.merchantStoreName), 'Terminal ID', safeStr(p.posTerminalId || p.merchantStationId)],
        ['Jumla Mauzo', fmtTzs(ws.merchantSalesTotal), 'Haijalipwa', fmtTzs(ws.merchantUnsettledBalance)],
      ],
    });
    cursorY = lastY() + 7;
  }

  if (hasAny('business_driver') && caps.isDriver) {
    sectionHeading('Dereva & Chombo');
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2.2 },
      body: [
        ['Chombo', [p.vehicleBrand, p.vehicleModel, p.vehicleColor].filter(Boolean).join(' ') || '—', 'Plate No', safeStr(p.licensePlate)],
        ['Leseni', safeStr(p.licenseNumber), 'LATRA', safeStr(p.latraNumber)],
      ],
    });
    cursorY = lastY() + 7;
  }

  // Orders
  if (hasAny('orders')) {
    const orders = filterRowsByDateRange((dossier?.orders || []) as any[], opts.dateFrom, opts.dateTo);
    sectionHeading(`Historia ya Oda (${orders.length})`);
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 14, right: 14 },
      theme: 'striped',
      styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [24, 24, 27], textColor: 255 },
      columnStyles: { 4: { halign: 'right' } },
      head: [['Tarehe', 'Kumbukumbu', 'Aina / Duka', 'Hali', 'Thamani']],
      body: orders.length
        ? orders.slice(0, 60).map((o) => [
            fmtDate(o.createdAtIso || o.createdAt),
            `#${o.bookingCode || String(o.id).slice(-8)}`,
            `${safeStr(o.subType || o.type, 'Oda')} • ${safeStr(o.vendorName || o.customerName)}`,
            `${statusLabelSw(o.status)} / ${statusLabelSw(o.paymentStatus)}`,
            fmtTzs(o.totalAmount || o.amount),
          ])
        : [['—', '—', 'Hakuna oda katika kipindi hiki.', '—', '—']],
    });
    cursorY = lastY() + 7;
  }

  // Rides & Parcels
  if (hasAny('rides_parcels')) {
    const rides = filterRowsByDateRange((dossier?.rides || []) as any[], opts.dateFrom, opts.dateTo);
    const parcels = filterRowsByDateRange((dossier?.parcels || []) as any[], opts.dateFrom, opts.dateTo);
    sectionHeading(`Safari & Vifurushi (${rides.length + parcels.length})`);
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 14, right: 14 },
      theme: 'striped',
      styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [24, 24, 27], textColor: 255 },
      columnStyles: { 4: { halign: 'right' } },
      head: [['Aina', 'Tarehe', 'Njia / Mwelekeo', 'Hali', 'Thamani']],
      body: [
        ...rides.map((r) => ['Safari', fmtDate(r.createdAtIso || r.createdAt), `${safeStr(r.pickupAddress)} -> ${safeStr(r.dropoffAddress)}`, statusLabelSw(r.status), fmtTzs(r.price || r.fare)]),
        ...parcels.map((pc) => ['Kifurushi', fmtDate(pc.createdAtIso || pc.createdAt), `${safeStr(pc.pickupAddress)} -> ${safeStr(pc.dropoffAddress)}`, statusLabelSw(pc.status), fmtTzs(pc.price || pc.fee)]),
      ],
    });
    cursorY = lastY() + 7;
  }

  // Activity Logs
  if (hasAny('activity_logs')) {
    const logs = filterRowsByDateRange((dossier?.activityLogs || []) as any[], opts.dateFrom, opts.dateTo);
    sectionHeading(`Kumbukumbu za Matumizi (${logs.length})`);
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 14, right: 14 },
      theme: 'striped',
      styles: { fontSize: 7.4, cellPadding: 1.8 },
      headStyles: { fillColor: [24, 24, 27], textColor: 255 },
      head: [['Tarehe', 'Tukio', 'Maelezo']],
      body: logs.slice(0, 60).map((l) => [fmtDate(l.createdAtIso || l.createdAt || l.timestamp), safeStr(l.action || l.event || l.type), safeStr(l.details || l.pageLabel)]),
    });
    cursorY = lastY() + 7;
  }

  // Technical Fields
  if (hasAny('account_fields') && dossier?.participant) {
    sectionHeading('Data Zote za Akaunti (Zilizosafishwa Siri)');
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 14, right: 14 },
      theme: 'striped',
      styles: { fontSize: 7, cellPadding: 1.5 },
      headStyles: { fillColor: [75, 85, 99], textColor: 255 },
      head: [['Sehemu (Field)', 'Thamani']],
      body: Object.entries(p)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, safeStr(v).slice(0, 120)]),
    });
  }

  // Footer with page numbers
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(229, 231, 235);
    doc.line(14, 285, pageW - 14, 285);
    doc.setFontSize(7.5);
    doc.setTextColor(107, 114, 128);
    doc.text('Nyaraka rasmi ya ukaguzi wa ndani • Papo Hapo / PapoPay Tanzania', 14, 290);
    doc.text(`Ukurasa ${i} / ${totalPages}`, pageW - 14, 290, { align: 'right' });
  }

  const filename = `${makeFileSlug(titleName)}.pdf`;
  doc.save(filename);
  return filename;
}

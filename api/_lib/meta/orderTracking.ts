/**
 * Customer order/ride/parcel/table tracking helpers for WhatsApp & Meta channels.
 */
export function buildPhoneVariants(rawPhone?: string): { digits: string; phoneVariants: string[]; customerIdVariants: string[] } {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits || digits.length < 7) {
    return { digits: '', phoneVariants: [], customerIdVariants: [] };
  }
  const last9 = digits.length >= 9 ? digits.slice(-9) : digits;
  const phoneVariants = Array.from(
    new Set([
      digits,
      `+${digits}`,
      `0${last9}`,
      `255${last9}`,
      `+255${last9}`,
    ])
  ).slice(0, 10);

  const customerIdVariants = Array.from(
    new Set([
      `whatsapp-client-255${last9}`,
      `whatsapp-client-0${last9}`,
      `whatsapp-client-${digits}`,
      `app-guest-0${last9}`,
      `app-guest-255${last9}`,
      `app-guest-${digits}`,
    ])
  ).slice(0, 10);

  return { digits, phoneVariants, customerIdVariants };
}

export function buildOrdersTrackingUrl(rawPhone?: string, bookingCode?: string): string {
  const base = (process.env.APP_PUBLIC_URL || 'https://dereva-tz.onrender.com').replace(/\/+$/, '');
  const digits = String(rawPhone || '').replace(/\D/g, '');
  const qs = new URLSearchParams();
  if (digits.length >= 7) {
    qs.set('phone', digits);
  }
  if (bookingCode) {
    qs.set('code', bookingCode.replace(/^#/, ''));
  }
  const qStr = qs.toString();
  return `${base}/my-orders${qStr ? `?${qStr}` : ''}`;
}

export function normalizeEpochMs(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'object') {
    if (typeof val.toMillis === 'function') {
      try { return val.toMillis(); } catch { /* Timestamp object without callable toMillis() */ }
    }
    if (typeof val.seconds === 'number') {
      return val.seconds * 1000;
    }
  }
  const parsed = new Date(val).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function formatSwahiliTrackStatus(status: string, kind: string): string {
  const s = (status || 'pending').toLowerCase();
  if (kind === 'table' || s === 'reserved') {
    if (s === 'reserved') return '🪑 Imeshikiliwa (Reserved)';
    if (s === 'seated' || s === 'occupied') return '🍽️ Umeketi Mezani';
    if (s === 'completed') return '✅ Imekamilika';
    if (s === 'cancelled') return '❌ Imeghairiwa';
  }
  if (kind === 'ride') {
    if (s === 'pending' || s === 'searching') return '⏳ Inatafuta Dereva';
    if (s === 'accepted' || s === 'driver_assigned') return '🚖 Dereva Amekubali';
    if (s === 'arrived') return '📍 Dereva Amefika';
    if (s === 'in_progress' || s === 'started') return '🛣️ Safarini';
    if (s === 'completed') return '✅ Safari Imekamilika';
    if (s === 'cancelled') return '❌ Imeghairiwa';
  }
  switch (s) {
    case 'pending': return '⏳ Imepokelewa (Inasubiri)';
    case 'accepted': return '👍 Imethibitishwa';
    case 'preparing': return '👨‍🍳 Inaandaliwa Jikoni';
    case 'prepared':
    case 'ready': return '🍲 Tayari';
    case 'out_for_delivery':
    case 'picked_up':
    case 'in_transit': return '🛵 Njiani Inakuja';
    case 'delivered':
    case 'completed': return '✅ Imekamilika / Imefika';
    case 'cancelled': return '❌ Imeghairiwa';
    default: return status || 'Pending';
  }
}

export interface TrackedCustomerOrder {
  id: string;
  collection: 'orders' | 'tables' | 'rides' | 'parcels';
  code: string;
  kind: 'food' | 'table' | 'ride' | 'parcel' | 'shop';
  title: string;
  subtitle: string;
  status: string;
  statusLabel: string;
  totalAmount: number;
  channel?: string;
  vendorId?: string;
  createdAtMs: number;
  raw: any;
}

export async function lookupCustomerAllTrackables(
  dbAdmin: any,
  params: { phone?: string; uid?: string; code?: string; senderId?: string }
): Promise<TrackedCustomerOrder[]> {
  if (!dbAdmin) return [];
  const { digits, phoneVariants, customerIdVariants } = buildPhoneVariants(params.phone);
  const cleanCode = params.code ? params.code.trim().replace(/^#/, '').toUpperCase() : '';
  const sender = (params.senderId || '').trim();

  const allCustomerIds = Array.from(
    new Set([
      ...(params.uid ? [params.uid] : []),
      ...customerIdVariants,
      ...(sender ? [`whatsapp-client-${sender}`, `messenger-client-${sender}`, `instagram-client-${sender}`, `meta-client-${sender}`] : [])
    ])
  ).slice(0, 10);

  const ordersMap = new Map<string, any>();
  const tablesMap = new Map<string, any>();
  const ridesMap = new Map<string, any>();
  const parcelsMap = new Map<string, any>();

  const runSafeQuery = async (colName: string, field: string, op: '==' | 'in', val: any, target: Map<string, any>) => {
    try {
      if (op === 'in' && (!Array.isArray(val) || val.length === 0)) return;
      if (op === '==' && !val) return;
      const snap = await dbAdmin.collection(colName).where(field, op, val).limit(25).get();
      snap.forEach((d: any) => target.set(d.id, { id: d.id, ...d.data() }));
    } catch (err) {
      console.warn(`[Order Tracker] Query warning ${colName}.${field}:`, err);
    }
  };

  const tasks: Promise<void>[] = [];

  if (phoneVariants.length > 0) {
    tasks.push(runSafeQuery('orders', 'customerPhone', 'in', phoneVariants, ordersMap));
    tasks.push(runSafeQuery('tables', 'customerPhone', 'in', phoneVariants, tablesMap));
    tasks.push(runSafeQuery('rides', 'customerInfo.phone', 'in', phoneVariants, ridesMap));
    tasks.push(runSafeQuery('parcels', 'senderPhone', 'in', phoneVariants, parcelsMap));
  }

  if (allCustomerIds.length > 0) {
    tasks.push(runSafeQuery('orders', 'customerId', 'in', allCustomerIds, ordersMap));
    tasks.push(runSafeQuery('rides', 'customerId', 'in', allCustomerIds, ridesMap));
  }

  if (params.uid) {
    tasks.push(runSafeQuery('rides', 'passengerId', '==', params.uid, ridesMap));
    tasks.push(runSafeQuery('parcels', 'senderId', '==', params.uid, parcelsMap));
  }

  if (sender) {
    tasks.push(runSafeQuery('rides', 'metaSenderId', '==', sender, ridesMap));
  }

  if (cleanCode) {
    tasks.push(runSafeQuery('orders', 'bookingCode', '==', cleanCode, ordersMap));
    tasks.push(runSafeQuery('tables', 'bookingCode', '==', cleanCode, tablesMap));
    tasks.push(runSafeQuery('rides', 'bookingId', '==', cleanCode, ridesMap));
    tasks.push(runSafeQuery('parcels', 'trackingNumber', '==', cleanCode, parcelsMap));
    // Direct document ID lookup for tables/rides/orders
    tasks.push(
      (async () => {
        for (const col of ['tables', 'orders', 'rides', 'parcels']) {
          try {
            const docSnap = await dbAdmin.collection(col).doc(cleanCode).get();
            if (docSnap.exists) {
              const target = col === 'tables' ? tablesMap : col === 'rides' ? ridesMap : col === 'parcels' ? parcelsMap : ordersMap;
              target.set(docSnap.id, { id: docSnap.id, ...docSnap.data() });
            }
          } catch (err) { console.warn("[Meta Bot tracking] Non-fatal error:", err instanceof Error ? err.message : err); }
        }
      })()
    );
  }

  await Promise.all(tasks);

  const results: TrackedCustomerOrder[] = [];
  const seenTableCodes = new Set<string>();

  for (const [id, ord] of ordersMap.entries()) {
    const code = String(ord.bookingCode || id.slice(-6)).toUpperCase();
    if (ord.isTableBooking && ord.bookingCode) {
      seenTableCodes.add(ord.bookingCode.toUpperCase());
    }
    const isTable = Boolean(ord.isTableBooking || ord.subType === 'table_booking');
    const isFood = ord.type === 'restaurant' || ord.type === 'food' || String(code).startsWith('FD-');
    const kind: TrackedCustomerOrder['kind'] = isTable ? 'table' : isFood ? 'food' : ord.type === 'parcel' ? 'parcel' : 'shop';

    const itemsArr = Array.isArray(ord.items) ? ord.items : [];
    const itemsDesc = itemsArr.map((it: any) => `${it.name}${it.quantity > 1 ? ` x${it.quantity}` : ''}`).filter(Boolean).slice(0, 3).join(', ');
    const tableInfo = isTable && ord.tableNumber ? `Meza #${ord.tableNumber} • ${ord.reservationTime || ''}` : '';

    // Enrich with linked table doc status if present
    const linkedTable = ord.bookingCode ? tablesMap.get(ord.bookingCode) : null;
    const effectiveStatus = linkedTable?.status && ord.status === 'pending' ? linkedTable.status : (ord.status || 'pending');

    results.push({
      id,
      collection: 'orders',
      code,
      kind,
      title: ord.vendorName || (isTable ? 'Booking ya Meza' : isFood ? 'Oda ya Chakula' : 'Oda ya Papo Hapo'),
      subtitle: tableInfo || itemsDesc || ord.deliveryAddress || ord.notes || 'Oda',
      status: effectiveStatus,
      statusLabel: formatSwahiliTrackStatus(effectiveStatus, kind),
      totalAmount: Number(ord.totalAmount || 0),
      channel: ord.orderSource || ord.channel,
      vendorId: ord.vendorId,
      createdAtMs: normalizeEpochMs(ord.createdAt),
      raw: { ...ord, id, bookingCode: code, createdAtMs: normalizeEpochMs(ord.createdAt) }
    });
  }

  for (const [id, tbl] of tablesMap.entries()) {
    const code = String(tbl.bookingCode || id).toUpperCase();
    if (seenTableCodes.has(code)) continue;
    results.push({
      id,
      collection: 'tables',
      code,
      kind: 'table',
      title: tbl.vendorName || 'Booking ya Meza',
      subtitle: `Meza #${tbl.tableNumber || '-'} • Viti ${tbl.seatsCount || 2} • ${tbl.scheduledTime || ''}`,
      status: tbl.status || 'reserved',
      statusLabel: formatSwahiliTrackStatus(tbl.status || 'reserved', 'table'),
      totalAmount: Number(tbl.totalAmount || 0),
      channel: tbl.channel,
      vendorId: tbl.vendorId,
      createdAtMs: normalizeEpochMs(tbl.createdAt),
      raw: { ...tbl, id, bookingCode: code, createdAtMs: normalizeEpochMs(tbl.createdAt) }
    });
  }

  for (const [id, ride] of ridesMap.entries()) {
    const code = String(ride.bookingId || `TR-${id.slice(-4)}`).toUpperCase();
    const fromAddr = ride.pickup?.address || ride.pickupAddress || 'Kuchukuliwa';
    const toAddr = ride.destination?.address || ride.dropoffAddress || 'Kwenda';
    results.push({
      id,
      collection: 'rides',
      code,
      kind: 'ride',
      title: `Safari ya ${(ride.vehicleType || 'Taxi').toUpperCase()}`,
      subtitle: `${fromAddr} ➔ ${toAddr}`,
      status: ride.status || 'pending',
      statusLabel: formatSwahiliTrackStatus(ride.status || 'pending', 'ride'),
      totalAmount: Number(ride.fare || ride.estimatedFare || 0),
      channel: ride.channel || ride.metaChannel,
      createdAtMs: normalizeEpochMs(ride.createdAt),
      raw: { ...ride, id, bookingId: code, createdAtMs: normalizeEpochMs(ride.createdAt) }
    });
  }

  for (const [id, parcel] of parcelsMap.entries()) {
    const code = String(parcel.trackingNumber || `PR-${id.slice(-4)}`).toUpperCase();
    results.push({
      id,
      collection: 'parcels',
      code,
      kind: 'parcel',
      title: `Mzigo / Parcel (${parcel.category || 'Express'})`,
      subtitle: `${parcel.pickupAddress || ''} ➔ ${parcel.dropoffAddress || ''}`,
      status: parcel.status || 'pending',
      statusLabel: formatSwahiliTrackStatus(parcel.status || 'pending', 'parcel'),
      totalAmount: Number(parcel.fare || parcel.price || 0),
      channel: parcel.channel || 'app',
      createdAtMs: normalizeEpochMs(parcel.createdAt),
      raw: { ...parcel, id, trackingNumber: code, createdAtMs: normalizeEpochMs(parcel.createdAt) }
    });
  }

  results.sort((a, b) => b.createdAtMs - a.createdAtMs);
  if (cleanCode) {
    const matched = results.filter(
      (r) =>
        r.code.toUpperCase() === cleanCode ||
        r.id.toUpperCase() === cleanCode ||
        r.id.slice(-6).toUpperCase() === cleanCode
    );
    return matched;
  }
  return digits || params.uid ? results : [];
}

export function formatTrackedOrdersWhatsAppMessage(
  items: TrackedCustomerOrder[],
  phone?: string,
  filterCode?: string,
  lang: 'sw' | 'en' = 'sw'
): string {
  const trackLink = buildOrdersTrackingUrl(phone, filterCode);
  const isEn = lang === 'en';
  if (!items || items.length === 0) {
    if (isEn) {
      return `[[EN_NATIVE]]📦 *YOUR ORDERS & BOOKINGS*\n\n` +
             `No orders or bookings found ${filterCode ? `for code *#${filterCode}* ` : ''}on this number yet.\n\n` +
             `🔗 *Track online:* ${trackLink}\n` +
             `_(Reply *Hi* or *Menu* to place a new order)_`;
    }
    return `📦 *UFUATILIAJI WA ODA ZAKO*\n\n` +
           `Hatujapata oda au booking yoyote ${filterCode ? `ya namba *#${filterCode}* ` : ''}kwa namba hii bado.\n\n` +
           `🔗 *Fungua ukurasa wa kufuatilia:* ${trackLink}\n` +
           `_(Andika *Hi* au *Menu* kuanza oda mpya)_`;
  }

  const topItems = items.slice(0, 8);
  let msg = filterCode
    ? `${isEn ? '[[EN_NATIVE]]' : ''}🔍 *${isEn ? 'ORDER STATUS' : 'HALI YA ODA'} #${filterCode.replace(/^#/, '').toUpperCase()}*\n\n`
    : `${isEn ? '[[EN_NATIVE]]' : ''}📋 *${isEn ? `ALL YOUR ORDERS & BOOKINGS (${items.length})` : `ODA & BOOKING ZAKO ZOTE (${items.length})`}*\n\n`;

  topItems.forEach((item, idx) => {
    const codeUpper = String(item.code || '').toUpperCase();
    const icon =
      item.kind === 'table' ? '🪑' :
      item.kind === 'food' ? '🍔' :
      item.kind === 'ride' ? '🚖' :
      item.kind === 'parcel' ? '📦' :
      codeUpper.startsWith('PFX-') ? '🛠️' :
      codeUpper.startsWith('TK-') ? '🎟️' :
      codeUpper.startsWith('PP-') ? '💳' : '🛍️';
    const priceText = item.totalAmount > 0 ? ` — *TZS ${item.totalAmount.toLocaleString()}*` : '';
    const dateStr = item.createdAtMs
      ? new Date(item.createdAtMs).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
      : '';
    msg += `*${idx + 1}. ${icon} #${item.code}* — *${item.title}*\n` +
           `   📌 ${isEn ? 'Status' : 'Hali'}: *${item.statusLabel}*${priceText}\n` +
           `   📝 ${item.subtitle}${dateStr ? `\n   🕒 ${dateStr}` : ''}\n\n`;
  });

  if (items.length > 8) {
    msg += isEn
      ? `_...and ${items.length - 8} more orders._\n\n`
      : `_...na oda nyingine ${items.length - 8} zaidi._\n\n`;
  }

  msg += isEn
    ? `🔗 *Live Order Tracker:*\n${trackLink}\n\n_(Reply with an order code like *FD-3441* or *Menu*)_`
    : `🔗 *Fuatilia Live kwenye Simu/Mtandao (Oda Zote):*\n${trackLink}\n\n_(Unaweza pia kuandika namba ya oda mfano *FD-3441* au *Hi* kurudi kwenye Menu)_`;
  return msg;
}

import { collection, doc, getDocs, limit, query, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import type { Product } from '../types';

export interface VoiceProductMatch {
  id: string;
  name: string;
  price: number;
  vendorId: string;
  vendorName?: string;
  imageUrl?: string;
  category?: string;
  vendorCategory?: string;
  description?: string;
  stock?: number;
}

export interface VoiceOrderSummary {
  id: string;
  status: string;
  statusLabelSw: string;
  totalAmount: number;
  items: Array<{
    id?: string;
    name: string;
    price: number;
    quantity: number;
    vendorId?: string;
    imageUrl?: string;
  }>;
  createdAtMs: number;
}

export interface VoiceRideSummary {
  id: string;
  status: string;
  statusLabelSw: string;
  pickup: string;
  destination: string;
  vehicleType: string;
  fare?: number;
  createdAtMs: number;
}

function toTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val === 'object' && val !== null) {
    const rec = val as { seconds?: number; toMillis?: () => number };
    if (typeof rec.toMillis === 'function') return rec.toMillis();
    if (typeof rec.seconds === 'number') return rec.seconds * 1000;
  }
  return 0;
}

export function mapVehicleTypeToTaxiOption(vehicleType?: string): 'bike' | 'bajaj' | 'mini' {
  const v = String(vehicleType || '').toLowerCase();
  if (v.includes('boda') || v.includes('bike') || v.includes('pikipiki')) return 'bike';
  if (v.includes('bajaj')) return 'bajaj';
  return 'mini';
}

export function formatVehicleLabelSw(vehicleType?: string): string {
  const v = String(vehicleType || '').toLowerCase();
  if (v.includes('ambulance') || v.includes('ambulansi')) return 'Ambulansi';
  if (v.includes('fire') || v.includes('zimamoto')) return 'Zimamoto';
  if (v.includes('boda') || v.includes('bike') || v.includes('pikipiki')) return 'Boda';
  if (v.includes('bajaj')) return 'Bajaji';
  return 'Taxi';
}

export function estimateRideFareTsh(vehicleType?: string, destination?: string): { min: number; max: number } {
  const mapped = mapVehicleTypeToTaxiOption(vehicleType);
  const dest = String(destination || '').toLowerCase();
  const isLong =
    dest.includes('airport') ||
    dest.includes('uwanja') ||
    dest.includes('jnia') ||
    dest.includes('kigamboni') ||
    dest.includes('tegeta') ||
    dest.includes('mbezi') ||
    dest.includes('bagamoyo') ||
    dest.includes('kibaha');

  if (mapped === 'bike') {
    return isLong ? { min: 4000, max: 8000 } : { min: 1000, max: 3500 };
  }
  if (mapped === 'bajaj') {
    return isLong ? { min: 6000, max: 12000 } : { min: 2000, max: 5000 };
  }
  return isLong ? { min: 12000, max: 25000 } : { min: 4000, max: 9000 };
}

export function translateOrderStatusSw(status: string): string {
  switch (String(status || '').toLowerCase()) {
    case 'pending':
      return 'inasubiri kuthibitishwa';
    case 'accepted':
    case 'confirmed':
      return 'imepokelewa na muuzaji';
    case 'preparing':
    case 'cooking':
      return 'inaandaliwa sasa';
    case 'ready':
      return 'iko tayari kuchukuliwa';
    case 'picked_up':
    case 'on_the_way':
    case 'delivering':
    case 'out_for_delivery':
      return 'iko njiani kuletwa kwako';
    case 'delivered':
    case 'completed':
      return 'imeshafika kwako';
    case 'cancelled':
      return 'imeghairiwa';
    default:
      return status || 'inaendelea';
  }
}

export function translateRideStatusSw(status: string): string {
  switch (String(status || '').toLowerCase()) {
    case 'pending':
    case 'searching':
      return 'inatafuta dereva wa karibu';
    case 'accepted':
    case 'driver_assigned':
      return 'dereva amekubali na anakuja';
    case 'driver_arriving':
    case 'arriving':
      return 'dereva yuko njiani anafika';
    case 'driver_arrived':
    case 'arrived':
      return 'dereva amefika eneo lako';
    case 'on_trip':
    case 'in_progress':
    case 'started':
      return 'safari inaendelea';
    case 'completed':
      return 'safari imekamilika';
    case 'cancelled':
      return 'safari imeghairiwa';
    default:
      return status || 'inaendelea';
  }
}

const SWAHILI_FOOD_SYNONYMS: Record<string, string[]> = {
  zege: ['chipsi mayai', 'chips mayai', 'chips', 'mayai'],
  mayai: ['zege', 'egg', 'chipsi mayai'],
  mshikaki: ['mishkaki', 'nyama', 'skewers', 'kebab'],
  mishkaki: ['mshikaki', 'nyama', 'skewers'],
  nyama: ['beef', 'mishkaki', 'mbuzi', 'choma', 'nyama choma'],
  choma: ['nyama choma', 'kuku choma', 'samaki choma', 'grill', 'roast'],
  kuku: ['chicken', 'chips kuku', 'kuku choma', 'kuku fry'],
  chips: ['chipsi', 'fries', 'potato', 'zege'],
  chipsi: ['chips', 'fries', 'zege'],
  kinywaji: ['juice', 'juisi', 'soda', 'maji', 'drink', 'beverage'],
  juisi: ['juice', 'parachichi', 'pasheni', 'ukwaju', 'embe'],
  juice: ['juisi', 'parachichi', 'pasheni', 'ukwaju', 'embe'],
  maji: ['water', 'kilimanjaro', 'uhai', 'dasani'],
  soda: ['coca', 'fanta', 'sprite', 'pepsi', 'mirinda', 'drink'],
  wali: ['rice', 'biryani', 'pilau', 'maharage'],
  pilau: ['biryani', 'rice', 'wali'],
  biryani: ['pilau', 'wali', 'rice'],
  samaki: ['fish', 'sato', 'sangara', 'dagaa', 'makange'],
  sukari: ['sugar'],
  maziwa: ['milk'],
  mkate: ['bread'],
  dawa: ['medicine', 'pharmacy', 'panadol', 'paracetamol', 'vitamin'],
  mafuta: ['oil', 'cooking oil'],
};

function expandSearchTokens(tokens: string[]): string[] {
  const expanded = new Set<string>();
  for (const t of tokens) {
    expanded.add(t);
    const syns = SWAHILI_FOOD_SYNONYMS[t];
    if (syns) {
      for (const s of syns) expanded.add(s);
    }
  }
  return Array.from(expanded);
}

export async function searchLiveProducts(rawQuery: string): Promise<VoiceProductMatch[]> {
  const cleaned = String(rawQuery || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim();
  if (!cleaned) return [];

  const baseTokens = cleaned
    .split(/\s+/)
    .filter(
      (t) =>
        t.length >= 2 &&
        ![
          'na', 'ya', 'wa', 'za', 'kwa', 'niletee', 'agiza', 'nunua', 'nataka',
          'naomba', 'tafuta', 'weka', 'kikapuni', 'bila', 'baridi', 'moto', 'moja',
          'mbili', 'tatu', 'sana', 'tafadhali', 'please', 'buy', 'order', 'get',
        ].includes(t)
    );

  if (baseTokens.length === 0) return [];
  const expandedTokens = expandSearchTokens(baseTokens);

  try {
    const snap = await getDocs(query(collection(db, 'products'), limit(100)));
    const scored: Array<{ score: number; item: VoiceProductMatch }> = [];

    for (const docSnap of snap.docs) {
      const data = docSnap.data() as Partial<Product> & Record<string, unknown>;
      if (data.hidden === true) continue;
      if (typeof data.stock === 'number' && data.stock <= 0) continue;

      const name = String(data.name || '').trim();
      if (!name) continue;
      const lowerName = name.toLowerCase();
      const desc = String(data.description || '');
      const cat = String(data.category || data.vendorCategory || '');
      const haystack = `${name} ${desc} ${cat}`.toLowerCase();

      let score = 0;
      if (lowerName.includes(cleaned)) score += 12;
      for (const token of baseTokens) {
        if (lowerName.includes(token)) score += 5;
        else if (haystack.includes(token)) score += 2;
      }
      if (score === 0) {
        for (const syn of expandedTokens) {
          if (lowerName.includes(syn)) score += 3;
          else if (haystack.includes(syn)) score += 1;
        }
      }

      if (score > 0) {
        scored.push({
          score,
          item: {
            id: docSnap.id,
            name,
            price: Number(data.price || 0),
            vendorId: String(data.vendorId || ''),
            vendorName: typeof data.vendorName === 'string' ? data.vendorName : undefined,
            imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : undefined,
            category: typeof data.category === 'string' ? data.category : undefined,
            vendorCategory: typeof data.vendorCategory === 'string' ? data.vendorCategory : undefined,
            description: desc || undefined,
            stock: typeof data.stock === 'number' ? data.stock : undefined,
          },
        });
      }
    }

    scored.sort((a, b) => b.score - a.score || a.item.price - b.item.price);
    return scored.slice(0, 5).map((s) => s.item);
  } catch {
    return [];
  }
}

export interface VoiceCompareOption extends VoiceProductMatch {
  discountPercent?: number;
}

export async function compareLiveProducts(rawQuery: string): Promise<VoiceCompareOption[]> {
  const matches = await searchLiveProducts(rawQuery);
  if (matches.length === 0) return [];

  // Prefer distinct vendors so the user can actually compare shops/prices
  const byVendor = new Map<string, VoiceCompareOption>();
  for (const item of matches) {
    const key = item.vendorId || item.vendorName || item.id;
    const existing = byVendor.get(key);
    if (!existing || item.price < existing.price) {
      byVendor.set(key, { ...item });
    }
  }
  const unique = Array.from(byVendor.values());
  const pool = unique.length >= 2 ? unique : matches.map((m) => ({ ...m }));
  pool.sort((a, b) => a.price - b.price);
  return pool.slice(0, 3);
}

export async function fetchUserOrdersAndRides(uid: string): Promise<{
  latestOrder: VoiceOrderSummary | null;
  latestRide: VoiceRideSummary | null;
}> {
  if (!uid) return { latestOrder: null, latestRide: null };

  const [ordersSnap, ridesByCustomerSnap, ridesByPassengerSnap] = await Promise.all([
    getDocs(query(collection(db, 'orders'), where('customerId', '==', uid), limit(8))).catch(() => null),
    getDocs(query(collection(db, 'rides'), where('customerId', '==', uid), limit(8))).catch(() => null),
    getDocs(query(collection(db, 'rides'), where('passengerId', '==', uid), limit(8))).catch(() => null),
  ]);

  const rideDocsMap = new Map<string, Record<string, unknown>>();
  if (ridesByCustomerSnap && !ridesByCustomerSnap.empty) {
    for (const d of ridesByCustomerSnap.docs) rideDocsMap.set(d.id, d.data() as Record<string, unknown>);
  }
  if (ridesByPassengerSnap && !ridesByPassengerSnap.empty) {
    for (const d of ridesByPassengerSnap.docs) rideDocsMap.set(d.id, d.data() as Record<string, unknown>);
  }

  let latestOrder: VoiceOrderSummary | null = null;
  if (ordersSnap && !ordersSnap.empty) {
    const parsedOrders: VoiceOrderSummary[] = ordersSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const status = String(data.status || 'pending');
      const rawItems = Array.isArray(data.items) ? data.items : [];
      return {
        id: d.id,
        status,
        statusLabelSw: translateOrderStatusSw(status),
        totalAmount: Number(data.totalAmount ?? data.total ?? 0),
        items: rawItems
          .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
          .map((it) => ({
            id: typeof it.id === 'string' ? it.id : undefined,
            name: String(it.name || 'Bidhaa'),
            price: Number(it.price || 0),
            quantity: Math.max(1, Number(it.quantity || 1)),
            vendorId: typeof it.vendorId === 'string' ? it.vendorId : undefined,
            imageUrl: typeof it.imageUrl === 'string' ? it.imageUrl : undefined,
          })),
        createdAtMs: toTimestampMs(data.createdAt || data.timestamp),
      };
    });
    parsedOrders.sort((a, b) => b.createdAtMs - a.createdAtMs);
    latestOrder = parsedOrders[0] || null;
  }

  let latestRide: VoiceRideSummary | null = null;
  if (rideDocsMap.size > 0) {
    const parsedRides: VoiceRideSummary[] = Array.from(rideDocsMap.entries()).map(([id, data]) => {
      const status = String(data.status || 'pending');
      const pickupObj = data.pickup as Record<string, unknown> | undefined;
      const destObj = data.destination as Record<string, unknown> | undefined;
      return {
        id,
        status,
        statusLabelSw: translateRideStatusSw(status),
        pickup: String(pickupObj?.address || data.pickupAddress || 'Eneo lako'),
        destination: String(destObj?.address || data.destinationAddress || 'Unakoenda'),
        vehicleType: String(data.vehicleType || 'boda'),
        fare: typeof data.fare === 'number' ? data.fare : typeof data.price === 'number' ? data.price : undefined,
        createdAtMs: toTimestampMs(data.createdAt || data.timestamp),
      };
    });
    parsedRides.sort((a, b) => b.createdAtMs - a.createdAtMs);
    latestRide = parsedRides[0] || null;
  }

  return { latestOrder, latestRide };
}

export function isSpokenAffirmative(text: string): boolean {
  const clean = text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '');
  return /^(ndiyo|ndio|sawa|thibitisha|fanya|endelea|yes|yeah|ok|okay|hakika|nakubali)\b/.test(clean);
}

export function isSpokenNegative(text: string): boolean {
  const clean = text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '');
  return /^(hapana|ghairi|sitisha|acha|usifanye|no|cancel|stop)\b/.test(clean);
}

export function resolveSavedPlaceAddress(
  rawPlace: string | undefined,
  savedPlaces: { home?: string; work?: string },
  currentLocation: string,
  customPlaces?: Record<string, string>
): string {
  const val = String(rawPlace || '').trim();
  const lower = val.toLowerCase();
  if (!val || lower === 'hapa' || lower === 'nilipo' || lower === 'current') {
    return currentLocation;
  }
  if (lower.includes('nyumbani') || lower === 'home') {
    return savedPlaces.home || val;
  }
  if (lower.includes('kazini') || lower === 'work' || lower === 'ofisini') {
    return savedPlaces.work || val;
  }
  if (customPlaces) {
    for (const [k, addr] of Object.entries(customPlaces)) {
      if (k && addr && (lower.includes(k.toLowerCase()) || k.toLowerCase().includes(lower))) {
        return addr;
      }
    }
  }
  return val;
}

export interface VoiceCartItemLike {
  id?: string;
  name: string;
  price: number;
  quantity: number;
  variation?: string;
  addons?: string[];
  vendorId?: string;
  imageUrl?: string;
}

export function findMatchingCartItem(
  items: VoiceCartItemLike[],
  rawQuery: string
): VoiceCartItemLike | null {
  const cleaned = String(rawQuery || '').toLowerCase().trim();
  if (!cleaned || items.length === 0) return null;
  const tokens = expandSearchTokens(cleaned.split(/\s+/).filter((t) => t.length >= 2));

  let best: { score: number; item: VoiceCartItemLike } | null = null;
  for (const item of items) {
    const name = String(item.name || '').toLowerCase();
    let score = 0;
    if (name.includes(cleaned)) score += 10;
    for (const token of tokens) {
      if (name.includes(token)) score += 3;
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { score, item };
    }
  }
  return best?.item || null;
}

export function summarizeCartSw(items: VoiceCartItemLike[], totalAmount: number): string {
  if (!items || items.length === 0) {
    return 'Kikapu chako kiko wazi kwa sasa. Ungependa nikuongezee nini?';
  }
  const parts = items.slice(0, 4).map((it) => `${it.quantity} ${it.name}`);
  const extra = items.length > 4 ? ` na vitu vingine ${items.length - 4}` : '';
  return `Kwenye kikapu kuna ${parts.join(', ')}${extra}. Jumla ni TSH ${Number(totalAmount || 0).toLocaleString('en-US')}. Unataka kulipa au kubadilisha kitu?`;
}

export async function cancelLatestActiveRide(uid: string): Promise<{ ok: boolean; destination?: string }> {
  if (!uid) return { ok: false };
  try {
    const { latestRide } = await fetchUserOrdersAndRides(uid);
    if (!latestRide) return { ok: false };
    const statusLower = latestRide.status.toLowerCase();
    if (!['pending', 'searching', 'accepted', 'driver_assigned', 'driver_arriving'].includes(statusLower)) {
      return { ok: false };
    }
    await updateDoc(doc(db, 'rides', latestRide.id), {
      status: 'cancelled',
      cancelledBy: 'passenger_voice',
    });
    return { ok: true, destination: latestRide.destination };
  } catch {
    return { ok: false };
  }
}

export interface VoiceDailySummary {
  ordersCount: number;
  ordersTotal: number;
  ridesCount: number;
  ridesTotal: number;
  grandTotal: number;
  summarySw: string;
}

export async function fetchDailySummary(uid: string): Promise<VoiceDailySummary> {
  const empty: VoiceDailySummary = {
    ordersCount: 0,
    ordersTotal: 0,
    ridesCount: 0,
    ridesTotal: 0,
    grandTotal: 0,
    summarySw: 'Leo bado huna oda wala safari iliyokamilika.',
  };
  if (!uid) return empty;

  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const todayStartMs = start.getTime();

  try {
    const [ordersSnap, ridesCustSnap, ridesPassSnap] = await Promise.all([
      getDocs(query(collection(db, 'orders'), where('customerId', '==', uid), limit(30))).catch(() => null),
      getDocs(query(collection(db, 'rides'), where('customerId', '==', uid), limit(25))).catch(() => null),
      getDocs(query(collection(db, 'rides'), where('passengerId', '==', uid), limit(25))).catch(() => null),
    ]);

    let ordersCount = 0;
    let ordersTotal = 0;
    if (ordersSnap && !ordersSnap.empty) {
      for (const d of ordersSnap.docs) {
        const data = d.data() as Record<string, unknown>;
        const ts = toTimestampMs(data.createdAt || data.timestamp);
        const status = String(data.status || '').toLowerCase();
        if (ts >= todayStartMs && status !== 'cancelled') {
          ordersCount += 1;
          ordersTotal += Number(data.totalAmount ?? data.total ?? 0);
        }
      }
    }

    const rideMap = new Map<string, Record<string, unknown>>();
    if (ridesCustSnap && !ridesCustSnap.empty) {
      for (const d of ridesCustSnap.docs) rideMap.set(d.id, d.data() as Record<string, unknown>);
    }
    if (ridesPassSnap && !ridesPassSnap.empty) {
      for (const d of ridesPassSnap.docs) rideMap.set(d.id, d.data() as Record<string, unknown>);
    }

    let ridesCount = 0;
    let ridesTotal = 0;
    for (const data of rideMap.values()) {
      const ts = toTimestampMs(data.createdAt || data.timestamp);
      const status = String(data.status || '').toLowerCase();
      if (ts >= todayStartMs && status !== 'cancelled') {
        ridesCount += 1;
        ridesTotal += Number(data.fare ?? data.price ?? 0);
      }
    }

    const grandTotal = Math.round(ordersTotal + ridesTotal);
    const summarySw =
      ordersCount === 0 && ridesCount === 0
        ? 'Leo bado hujafanya oda wala safari.'
        : `Muhtasari wa leo: oda ${ordersCount} (TSH ${Math.round(ordersTotal).toLocaleString('en-US')}) na safari ${ridesCount} (TSH ${Math.round(ridesTotal).toLocaleString('en-US')}). Jumla ni TSH ${grandTotal.toLocaleString('en-US')}.`;

    return {
      ordersCount,
      ordersTotal: Math.round(ordersTotal),
      ridesCount,
      ridesTotal: Math.round(ridesTotal),
      grandTotal,
      summarySw,
    };
  } catch {
    return empty;
  }
}

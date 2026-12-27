import { collection, getDocs, limit, query, where } from 'firebase/firestore';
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
    case 'arriving':
    case 'arrived':
      return 'dereva amefika eneo lako';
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

export async function searchLiveProducts(rawQuery: string): Promise<VoiceProductMatch[]> {
  const cleaned = String(rawQuery || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim();
  if (!cleaned) return [];

  const tokens = cleaned
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !['na', 'ya', 'wa', 'za', 'kwa', 'niletee', 'agiza', 'nunua', 'nataka', 'naomba', 'tafuta', 'weka', 'kikapuni'].includes(t));

  if (tokens.length === 0) return [];

  try {
    const snap = await getDocs(query(collection(db, 'products'), limit(80)));
    const scored: Array<{ score: number; item: VoiceProductMatch }> = [];

    for (const docSnap of snap.docs) {
      const data = docSnap.data() as Partial<Product> & Record<string, unknown>;
      if (data.hidden === true) continue;
      if (typeof data.stock === 'number' && data.stock <= 0) continue;

      const name = String(data.name || '').trim();
      if (!name) continue;
      const desc = String(data.description || '');
      const cat = String(data.category || data.vendorCategory || '');
      const haystack = `${name} ${desc} ${cat}`.toLowerCase();

      let score = 0;
      if (name.toLowerCase().includes(cleaned)) score += 10;
      for (const token of tokens) {
        if (name.toLowerCase().includes(token)) score += 4;
        else if (haystack.includes(token)) score += 1;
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

export async function fetchUserOrdersAndRides(uid: string): Promise<{
  latestOrder: VoiceOrderSummary | null;
  latestRide: VoiceRideSummary | null;
}> {
  if (!uid) return { latestOrder: null, latestRide: null };

  const [ordersSnap, ridesSnap] = await Promise.all([
    getDocs(query(collection(db, 'orders'), where('customerId', '==', uid), limit(8))).catch(() => null),
    getDocs(query(collection(db, 'rides'), where('passengerId', '==', uid), limit(8))).catch(() => null),
  ]);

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
  if (ridesSnap && !ridesSnap.empty) {
    const parsedRides: VoiceRideSummary[] = ridesSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const status = String(data.status || 'pending');
      const pickupObj = data.pickup as Record<string, unknown> | undefined;
      const destObj = data.destination as Record<string, unknown> | undefined;
      return {
        id: d.id,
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
  currentLocation: string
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
  return val;
}

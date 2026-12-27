import { collection, doc, getDocs, limit, query, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';

function startOfTodayMs(): number {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now.getTime();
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

export function detectSpeechLang(text: string): 'en-US' | 'sw-TZ' {
  const clean = String(text || '').toLowerCase();
  const words = clean.split(/[^\p{L}]+/u).filter((w) => w.length >= 2);
  if (words.length === 0) return 'sw-TZ';

  const enMarkers = new Set([
    'the', 'and', 'you', 'your', 'please', 'order', 'ride', 'cart', 'balance', 'today',
    'total', 'ready', 'driver', 'arrived', 'cancel', 'hello', 'hey', 'what', 'where',
    'how', 'much', 'want', 'need', 'send', 'money', 'pay', 'bill', 'compare', 'price',
    'with', 'without', 'food', 'burger', 'cold', 'help', 'sorry', 'here', 'sure', 'done',
    'added', 'removed', 'confirm', 'screen', 'open', 'take', 'home', 'work',
  ]);
  const swMarkers = new Set([
    'na', 'ya', 'wa', 'kwa', 'ni', 'nina', 'sawa', 'habari', 'mambo', 'ndiyo', 'hapana',
    'kikapu', 'kikapuni', 'oda', 'safari', 'dereva', 'boda', 'bajaji', 'chakula', 'malipo',
    'salio', 'leo', 'nyumbani', 'kazini', 'weka', 'toa', 'futa', 'ghairi', 'tafadhali',
    'shilingi', 'bei', 'nimepata', 'nimeweka', 'nimefuta', 'karibu', 'asante', 'ndio',
  ]);

  let en = 0;
  let sw = 0;
  for (const w of words) {
    if (enMarkers.has(w)) en += 1;
    if (swMarkers.has(w)) sw += 1;
  }
  return en > sw && en >= 2 ? 'en-US' : 'sw-TZ';
}

export interface RoleActionResult {
  ok: boolean;
  reply: string;
  route?: string;
}

export async function executeDriverVoiceAction(
  uid: string,
  action: 'mark_arrived' | 'today_earnings' | 'open_dashboard' | 'accept_ride'
): Promise<RoleActionResult> {
  if (!uid) {
    return { ok: false, reply: 'Tafadhali ingia kwenye akaunti yako ya dereva kwanza.' };
  }
  if (action === 'open_dashboard' || action === 'accept_ride') {
    return {
      ok: true,
      reply:
        action === 'accept_ride'
          ? 'Ninakufungulia skrini ya dereva ukague na ukubali ombi jipya.'
          : 'Ninafungua dashibodi yako ya dereva.',
      route: '/driver',
    };
  }
  try {
    const snap = await getDocs(query(collection(db, 'rides'), where('driverId', '==', uid), limit(25)));
    if (action === 'today_earnings') {
      const todayStart = startOfTodayMs();
      let count = 0;
      let earnings = 0;
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        const ts = toTimestampMs(data.completedAt || data.updatedAt || data.createdAt);
        const status = String(data.status || '').toLowerCase();
        if (ts >= todayStart && status === 'completed') {
          count += 1;
          earnings += Number(data.driverEarning ?? data.fare ?? data.price ?? 0);
        }
      }
      return {
        ok: true,
        reply:
          count === 0
            ? 'Leo bado hujakamilisha safari kwenye mfumo.'
            : `Leo umekamilisha safari ${count} na mapato ni TSH ${Math.round(earnings).toLocaleString('en-US')}.`,
      };
    }

    if (action === 'mark_arrived') {
      const active = snap.docs
        .map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }))
        .filter((r) => ['accepted', 'driver_assigned', 'driver_arriving', 'arriving'].includes(String(r.data.status || '').toLowerCase()))
        .sort((a, b) => toTimestampMs(b.data.updatedAt || b.data.createdAt) - toTimestampMs(a.data.updatedAt || a.data.createdAt))[0];
      if (!active) {
        return { ok: false, reply: 'Kwa sasa huna safari inayoendelea ya kuweka kuwa umefika.' };
      }
      await updateDoc(doc(db, 'rides', active.id), {
        status: 'driver_arrived',
      });
      return { ok: true, reply: 'Sawa, abiria amearifiwa kuwa umefika eneo lake!' };
    }
  } catch {
    return { ok: false, reply: 'Imeshindikana kusasisha safari kwa sasa. Kagua dashibodi ya dereva.', route: '/driver' };
  }
  return { ok: false, reply: 'Sijaelewa amri hiyo ya dereva.' };
}

export async function executeVendorVoiceAction(
  uid: string,
  action: 'mark_order_ready' | 'today_sales' | 'open_store' | 'close_store' | 'open_dashboard'
): Promise<RoleActionResult> {
  if (!uid) {
    return { ok: false, reply: 'Tafadhali ingia kwenye akaunti yako ya muuzaji kwanza.' };
  }
  if (action === 'open_dashboard') {
    return { ok: true, reply: 'Ninafungua dashibodi yako ya muuzaji.', route: '/vendor' };
  }
  try {
    const vSnap = await getDocs(query(collection(db, 'vendors'), where('ownerUid', '==', uid), limit(1)));
    if (vSnap.empty) {
      return { ok: false, reply: 'Sikupata duka lililounganishwa na akaunti yako.', route: '/vendor' };
    }
    const vendorDoc = vSnap.docs[0];
    const vendorId = vendorDoc.id;
    const vendorName = String(vendorDoc.data()?.name || 'duka lako');

    if (action === 'open_store' || action === 'close_store') {
      const nextOpen = action === 'open_store';
      await updateDoc(doc(db, 'vendors', vendorId), { isOpen: nextOpen });
      return {
        ok: true,
        reply: nextOpen ? `Sawa, ${vendorName} sasa liko WAZI kupokea oda.` : `Sawa, ${vendorName} limefungwa kwa muda.`,
      };
    }

    const ordersSnap = await getDocs(query(collection(db, 'orders'), where('vendorId', '==', vendorId), limit(30)));

    if (action === 'today_sales') {
      const todayStart = startOfTodayMs();
      let count = 0;
      let total = 0;
      for (const d of ordersSnap.docs) {
        const data = d.data() as Record<string, unknown>;
        const ts = toTimestampMs(data.createdAt || data.timestamp);
        const status = String(data.status || '').toLowerCase();
        if (ts >= todayStart && status !== 'cancelled') {
          count += 1;
          total += Number(data.totalAmount ?? data.total ?? 0);
        }
      }
      return {
        ok: true,
        reply:
          count === 0
            ? `Leo bado huna oda mpya kwenye ${vendorName}.`
            : `Leo ${vendorName} lina oda ${count} za jumla ya TSH ${Math.round(total).toLocaleString('en-US')}.`,
      };
    }

    if (action === 'mark_order_ready') {
      const active = ordersSnap.docs
        .map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }))
        .filter((o) => ['pending', 'accepted', 'confirmed', 'preparing', 'cooking'].includes(String(o.data.status || '').toLowerCase()))
        .sort((a, b) => toTimestampMs(b.data.createdAt || b.data.timestamp) - toTimestampMs(a.data.createdAt || a.data.timestamp))[0];
      if (!active) {
        return { ok: false, reply: 'Kwa sasa huna oda inayongojea kuwekwa tayari.' };
      }
      await updateDoc(doc(db, 'orders', active.id), {
        status: 'ready',
      });
      return { ok: true, reply: 'Sawa, oda ya hivi karibuni imewekwa kuwa TAYARI kuchukuliwa!' };
    }
  } catch {
    return { ok: false, reply: 'Imeshindikana kutekeleza amri ya duka kwa sasa.', route: '/vendor' };
  }
  return { ok: false, reply: 'Sijaelewa amri hiyo ya muuzaji.' };
}

export function executeWakalaVoiceAction(
  action: 'open_portal' | 'today_summary'
): RoleActionResult {
  if (action === 'today_summary') {
    return {
      ok: true,
      reply: 'Ninafungua ukurasa wa Wakala ukague kamisheni na miamala yako ya leo.',
      route: '/wakala',
    };
  }
  return {
    ok: true,
    reply: 'Ninafungua Wakala Portal.',
    route: '/wakala',
  };
}

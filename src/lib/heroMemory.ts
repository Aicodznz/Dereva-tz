import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';

export interface SavedRecipient {
  name: string;
  phoneOrAccount: string;
  kind?: 'person' | 'luku' | 'dawasa' | 'tv' | 'vocha';
}

export interface HeroPersonalMemory {
  nickname?: string;
  favoriteFoods: string[];
  favoritePlaces: Record<string, string>;
  preferredPayment?: string;
  recentRecipients: SavedRecipient[];
  notes: string[];
  updatedAt?: number;
}

const DEFAULT_MEMORY: HeroPersonalMemory = {
  favoriteFoods: [],
  favoritePlaces: {},
  recentRecipients: [],
  notes: [],
};

function getMemoryStorageKey(uid?: string): string {
  return `papo_hero_memory_${uid || 'guest'}`;
}

function sanitizeMemory(raw: unknown): HeroPersonalMemory {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_MEMORY };
  const parsed = raw as Partial<HeroPersonalMemory>;
  return {
    nickname: typeof parsed.nickname === 'string' && parsed.nickname.trim() ? parsed.nickname.trim().slice(0, 32) : undefined,
    favoriteFoods: Array.isArray(parsed.favoriteFoods)
      ? parsed.favoriteFoods.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 8)
      : [],
    favoritePlaces:
      parsed.favoritePlaces && typeof parsed.favoritePlaces === 'object'
        ? Object.fromEntries(
            Object.entries(parsed.favoritePlaces)
              .filter(([k, v]) => k.trim().length > 0 && typeof v === 'string' && v.trim().length > 0)
              .slice(0, 10)
          )
        : {},
    preferredPayment:
      typeof parsed.preferredPayment === 'string' && parsed.preferredPayment.trim()
        ? parsed.preferredPayment.trim().slice(0, 24)
        : undefined,
    recentRecipients: Array.isArray(parsed.recentRecipients)
      ? parsed.recentRecipients
          .filter(
            (r): r is SavedRecipient =>
              Boolean(r && typeof r === 'object' && typeof r.name === 'string' && typeof r.phoneOrAccount === 'string')
          )
          .slice(0, 8)
      : [],
    notes: Array.isArray(parsed.notes)
      ? parsed.notes.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 6)
      : [],
    updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : undefined,
  };
}

export function loadHeroMemory(uid?: string): HeroPersonalMemory {
  if (typeof window === 'undefined') return { ...DEFAULT_MEMORY };
  try {
    const raw = window.localStorage.getItem(getMemoryStorageKey(uid));
    if (!raw) return { ...DEFAULT_MEMORY };
    return sanitizeMemory(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_MEMORY };
  }
}

export function saveHeroMemory(uid: string | undefined, next: HeroPersonalMemory): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getMemoryStorageKey(uid), JSON.stringify(next));
  } catch {
    // Ignore storage quota or private-mode failures
  }
}

export function pushHeroMemoryToCloud(uid: string | undefined, next: HeroPersonalMemory): void {
  if (!uid) return;
  void updateDoc(doc(db, 'users', uid), {
    heroMemory: {
      nickname: next.nickname || null,
      favoriteFoods: next.favoriteFoods,
      favoritePlaces: next.favoritePlaces,
      preferredPayment: next.preferredPayment || null,
      recentRecipients: next.recentRecipients,
      notes: next.notes,
      updatedAt: next.updatedAt || Date.now(),
    },
  }).catch(() => {
    // Ignore offline / transient permission errors; localStorage still has it
  });
}

function hasAnyMemory(m: HeroPersonalMemory): boolean {
  return Boolean(
    m.nickname ||
      m.preferredPayment ||
      m.favoriteFoods.length > 0 ||
      Object.keys(m.favoritePlaces).length > 0 ||
      m.recentRecipients.length > 0 ||
      m.notes.length > 0
  );
}

export async function syncHeroMemoryFromCloud(uid: string | undefined): Promise<HeroPersonalMemory> {
  const local = loadHeroMemory(uid);
  if (!uid) return local;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return local;
    const remoteRaw = snap.data()?.heroMemory;
    if (!remoteRaw) {
      if (hasAnyMemory(local)) pushHeroMemoryToCloud(uid, local);
      return local;
    }
    const remote = sanitizeMemory(remoteRaw);
    const localTime = local.updatedAt || 0;
    const remoteTime = remote.updatedAt || 0;
    if (localTime > remoteTime && hasAnyMemory(local)) {
      pushHeroMemoryToCloud(uid, local);
      return local;
    }
    const merged: HeroPersonalMemory = {
      nickname: remote.nickname || local.nickname,
      preferredPayment: remote.preferredPayment || local.preferredPayment,
      favoriteFoods: Array.from(new Set([...remote.favoriteFoods, ...local.favoriteFoods])).slice(0, 8),
      favoritePlaces: { ...local.favoritePlaces, ...remote.favoritePlaces },
      recentRecipients: [
        ...remote.recentRecipients,
        ...local.recentRecipients.filter(
          (lr) => !remote.recentRecipients.some((rr) => rr.phoneOrAccount === lr.phoneOrAccount)
        ),
      ].slice(0, 8),
      notes: Array.from(new Set([...remote.notes, ...local.notes])).slice(0, 6),
      updatedAt: Math.max(remoteTime, localTime) || Date.now(),
    };
    saveHeroMemory(uid, merged);
    return merged;
  } catch {
    return local;
  }
}

export function rememberHeroPreference(
  uid: string | undefined,
  current: HeroPersonalMemory,
  update: {
    kind: 'nickname' | 'favorite_food' | 'favorite_place' | 'payment_method' | 'recipient' | 'note';
    label?: string;
    value: string;
  }
): HeroPersonalMemory {
  const val = String(update.value || '').trim();
  const label = String(update.label || '').trim();
  if (!val) return current;

  const next: HeroPersonalMemory = {
    ...current,
    favoriteFoods: [...current.favoriteFoods],
    favoritePlaces: { ...current.favoritePlaces },
    recentRecipients: [...current.recentRecipients],
    notes: [...current.notes],
    updatedAt: Date.now(),
  };

  switch (update.kind) {
    case 'nickname':
      next.nickname = val.slice(0, 32);
      break;
    case 'favorite_food': {
      const lower = val.toLowerCase();
      next.favoriteFoods = [
        val.slice(0, 48),
        ...next.favoriteFoods.filter((f) => f.toLowerCase() !== lower),
      ].slice(0, 8);
      break;
    }
    case 'favorite_place': {
      const key = (label || 'sehemu').toLowerCase().slice(0, 28);
      next.favoritePlaces[key] = val.slice(0, 96);
      break;
    }
    case 'payment_method':
      next.preferredPayment = val.toLowerCase().slice(0, 24);
      break;
    case 'recipient': {
      const name = (label || val).slice(0, 40);
      next.recentRecipients = [
        { name, phoneOrAccount: val.slice(0, 32), kind: 'person' as const },
        ...next.recentRecipients.filter(
          (r) => r.name.toLowerCase() !== name.toLowerCase() && r.phoneOrAccount !== val
        ),
      ].slice(0, 8);
      break;
    }
    case 'note': {
      const lower = val.toLowerCase();
      next.notes = [val.slice(0, 80), ...next.notes.filter((n) => n.toLowerCase() !== lower)].slice(0, 6);
      break;
    }
  }

  saveHeroMemory(uid, next);
  pushHeroMemoryToCloud(uid, next);
  return next;
}

export function removeHeroMemoryEntry(
  uid: string | undefined,
  current: HeroPersonalMemory,
  kind: 'nickname' | 'favorite_food' | 'favorite_place' | 'payment_method' | 'recipient' | 'note',
  keyOrValue: string
): HeroPersonalMemory {
  const next: HeroPersonalMemory = {
    ...current,
    favoriteFoods: [...current.favoriteFoods],
    favoritePlaces: { ...current.favoritePlaces },
    recentRecipients: [...current.recentRecipients],
    notes: [...current.notes],
    updatedAt: Date.now(),
  };

  switch (kind) {
    case 'nickname':
      next.nickname = undefined;
      break;
    case 'payment_method':
      next.preferredPayment = undefined;
      break;
    case 'favorite_food':
      next.favoriteFoods = next.favoriteFoods.filter((f) => f !== keyOrValue);
      break;
    case 'favorite_place':
      delete next.favoritePlaces[keyOrValue];
      break;
    case 'recipient':
      next.recentRecipients = next.recentRecipients.filter((r) => r.phoneOrAccount !== keyOrValue);
      break;
    case 'note':
      next.notes = next.notes.filter((n) => n !== keyOrValue);
      break;
  }

  saveHeroMemory(uid, next);
  pushHeroMemoryToCloud(uid, next);
  return next;
}

export function clearAllHeroMemory(uid: string | undefined): HeroPersonalMemory {
  const cleared: HeroPersonalMemory = {
    favoriteFoods: [],
    favoritePlaces: {},
    recentRecipients: [],
    notes: [],
    updatedAt: Date.now(),
  };
  saveHeroMemory(uid, cleared);
  pushHeroMemoryToCloud(uid, cleared);
  return cleared;
}

export function findSavedRecipient(
  memory: HeroPersonalMemory,
  rawQuery: string
): SavedRecipient | null {
  const q = String(rawQuery || '').toLowerCase().trim();
  if (!q) return null;
  for (const r of memory.recentRecipients) {
    const lowerName = r.name.toLowerCase();
    if (lowerName === q || lowerName.includes(q) || q.includes(lowerName)) return r;
  }
  return null;
}

export function formatMemoryForPrompt(memory: HeroPersonalMemory): string {
  const parts: string[] = [];
  if (memory.nickname) parts.push(`Jina analopenda kuitwa: ${memory.nickname}`);
  if (memory.favoriteFoods.length > 0) parts.push(`Vyakula anavyopenda: ${memory.favoriteFoods.slice(0, 4).join(', ')}`);
  const places = Object.entries(memory.favoritePlaces).slice(0, 4);
  if (places.length > 0) {
    parts.push(`Maeneo yake: ${places.map(([k, v]) => `${k}=${v}`).join(', ')}`);
  }
  if (memory.preferredPayment) parts.push(`Njia ya malipo anayopendelea: ${memory.preferredPayment}`);
  if (memory.recentRecipients.length > 0) {
    parts.push(
      `Majina ya malipo: ${memory.recentRecipients
        .slice(0, 4)
        .map((r) => `${r.name} (${r.phoneOrAccount})`)
        .join(', ')}`
    );
  }
  if (memory.notes.length > 0) parts.push(`Mapendeleo: ${memory.notes.slice(0, 3).join('; ')}`);
  return parts.join('. ');
}

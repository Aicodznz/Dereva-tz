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

export function loadHeroMemory(uid?: string): HeroPersonalMemory {
  if (typeof window === 'undefined') return { ...DEFAULT_MEMORY };
  try {
    const raw = window.localStorage.getItem(getMemoryStorageKey(uid));
    if (!raw) return { ...DEFAULT_MEMORY };
    const parsed = JSON.parse(raw) as Partial<HeroPersonalMemory> | null;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_MEMORY };
    return {
      nickname: typeof parsed.nickname === 'string' ? parsed.nickname.trim() : undefined,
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
      preferredPayment: typeof parsed.preferredPayment === 'string' ? parsed.preferredPayment.trim() : undefined,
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
    };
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
  return next;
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

import type { HeroPersonalMemory } from '../../lib/heroMemory';
import type { HeroMood } from '../../lib/heroMascotEvents';
import {
  parseOfflineVoiceCommandText,
  type AIRole,
  type SavedPlaces,
} from './mayaHelpers';

export type TimeOfDaySlot = 'asubuhi' | 'mchana' | 'jioni' | 'usiku';

export type SmartActionIcon =
  | 'repeat'
  | 'truck'
  | 'bike'
  | 'wallet'
  | 'food'
  | 'home'
  | 'work'
  | 'trending'
  | 'store'
  | 'orders'
  | 'sparkles';

export interface SmartQuickAction {
  id: string;
  label: string;
  prompt: string;
  route?: string;
  icon: SmartActionIcon;
  tone?: 'emerald' | 'amber' | 'cyan' | 'orange' | 'neutral';
}

export function getTimeOfDaySlot(date = new Date()): TimeOfDaySlot {
  const hour = date.getHours();
  if (hour >= 5 && hour <= 11) return 'asubuhi';
  if (hour >= 12 && hour <= 16) return 'mchana';
  if (hour >= 17 && hour <= 20) return 'jioni';
  return 'usiku';
}

export function getTimeAwareGreetingWord(slot: TimeOfDaySlot = getTimeOfDaySlot()): string {
  switch (slot) {
    case 'asubuhi':
      return 'Habari za asubuhi';
    case 'mchana':
      return 'Habari za mchana';
    case 'jioni':
      return 'Habari za jioni';
    case 'usiku':
      return 'Usiku mwema';
  }
}

export function getTimeAwareCallout(options: {
  slot?: TimeOfDaySlot;
  nickname?: string;
  favoriteFood?: string;
  homePlace?: string;
  activeRole?: AIRole;
}): string {
  const slot = options.slot ?? getTimeOfDaySlot();
  const name = options.nickname?.trim() ? `, ${options.nickname.trim()}` : '';
  if (options.activeRole === 'dereva') {
    if (slot === 'asubuhi') return `Asubuhi njema${name}! Wateja wengi wako njiani`;
    if (slot === 'jioni') return `Jioni hii${name}! Saa za abiria wengi`;
    return `Tayari kwa safari${name}? 🛵`;
  }
  if (options.activeRole === 'vendor') {
    return slot === 'mchana'
      ? `Mchana wa oda${name}! Kagua mauzo`
      : `Simamia duka lako${name} 🏪`;
  }
  if (slot === 'asubuhi') {
    return options.homePlace
      ? `Asubuhi njema${name}! Unatoka kwenda kazini?`
      : `Asubuhi njema${name}! Chai au usafiri? ☕`;
  }
  if (slot === 'mchana') {
    return options.favoriteFood
      ? `Mchana mwema${name}! Tukupatie ${options.favoriteFood}?`
      : `Mchana mwema${name}! Chakula cha mchana? 🍛`;
  }
  if (slot === 'jioni') {
    return options.homePlace
      ? `Jioni njema${name}! Tuite boda hadi Nyumbani?`
      : `Jioni njema${name}! Unahitaji usafiri? 🛵`;
  }
  return `Usiku mwema${name}! Tuko macho 24/7 🌙`;
}

export function getPersonalWelcomeAddon(
  memory: HeroPersonalMemory,
  slot: TimeOfDaySlot = getTimeOfDaySlot()
): string {
  const parts: string[] = [];
  const greeting = getTimeAwareGreetingWord(slot);
  const nickname = memory.nickname?.trim();
  const favFood = memory.favoriteFoods?.[0];
  const preferredPay = memory.preferredPayment?.trim();

  if (nickname) {
    parts.push(`${greeting}, **${nickname}**!`);
  } else {
    parts.push(`${greeting}!`);
  }
  if (favFood && (slot === 'mchana' || slot === 'jioni' || slot === 'usiku')) {
    parts.push(`Ninakumbuka unapenda **${favFood}** — nikusaidie kuagiza sasa?`);
  }
  if (preferredPay) {
    parts.push(`Malipo yako ya kawaida: **${preferredPay}**.`);
  }
  return parts.join(' ');
}

/**
 * Normalizes common Tanzanian Kiswahili & place-name STT misrecognitions so
 * commands match reliably across both streaming SpeechRecognition and cloud ASR.
 */
export function normalizeSwahiliTranscript(raw: string): string {
  if (!raw) return '';
  let text = raw.trim().replace(/\s+/g, ' ');

  const replacements: Array<[RegExp, string]> = [
    [/\bkaria\s*koo\b/gi, 'Kariakoo'],
    [/\bkarikoo\b/gi, 'Kariakoo'],
    [/\bboda\s+boda\b/gi, 'bodaboda'],
    [/\bmboda\s*boda\b/gi, 'bodaboda'],
    [/\bpapo\s+pei\b/gi, 'PapoPay'],
    [/\bpapopay\b/gi, 'PapoPay'],
    [/\bpapo\s+fud\b/gi, 'PapoFood'],
    [/\bpapo\s+raidi\b/gi, 'PapoRide'],
    [/\bubungu\b/gi, 'Ubungo'],
    [/\bmlimani\s+siti\b/gi, 'Mlimani City'],
    [/\bmbezi\s+magufuri\b/gi, 'Mbezi Magufuli'],
    [/\bmbezi\s+maji\s*furi\b/gi, 'Mbezi Magufuli'],
    [/\bdar\s+es\s+salam\b/gi, 'Dar es Salaam'],
    [/\bdarisalam\b/gi, 'Dar es Salaam'],
    [/\bchipskuku\b/gi, 'chips kuku'],
    [/\bm\s*pesa\b/gi, 'M-Pesa'],
    [/\btigo\s*pesa\b/gi, 'Tigo Pesa'],
    [/\bairtel\s*mani\b/gi, 'Airtel Money'],
    [/\bhalo\s*pesa\b/gi, 'HaloPesa'],
    [/\bmikochen\b/gi, 'Mikocheni'],
    [/\bmasak\b/gi, 'Masaki'],
    [/\bsinza\s+maduka\b/gi, 'Sinza Madukani'],
    [/\bmajengo\b/gi, 'Majengo'],
  ];

  for (const [pattern, replacement] of replacements) {
    text = text.replace(pattern, replacement);
  }
  return text;
}

export function buildSmartQuickActions(params: {
  activeRole: AIRole;
  pathname: string;
  routeMood: HeroMood | null;
  memory: HeroPersonalMemory;
  savedPlaces: SavedPlaces;
}): SmartQuickAction[] {
  const { activeRole, pathname, memory, savedPlaces } = params;
  const path = pathname.toLowerCase();
  const favFood = memory.favoriteFoods?.[0];
  const homeAddr = savedPlaces.home || memory.favoritePlaces?.nyumbani || memory.favoritePlaces?.home;
  const payLabel = memory.preferredPayment?.trim() || 'PapoPay';

  if (activeRole === 'dereva') {
    return [
      {
        id: 'drv-hotspots',
        label: 'Maeneo yenye wateja',
        prompt: 'Nionyeshe maeneo yenye wateja wengi sasa hivi',
        icon: 'trending',
        tone: 'amber',
      },
      {
        id: 'drv-earnings',
        label: 'Mapato ya leo',
        prompt: 'Niambie mapato yangu ya leo na safari nilizokamilisha',
        icon: 'wallet',
        tone: 'emerald',
      },
      {
        id: 'drv-orders',
        label: 'Oda za sasa',
        prompt: 'Onyesha maombi ya safari au delivery yaliyo wazi',
        route: '/driver',
        icon: 'orders',
        tone: 'cyan',
      },
    ];
  }

  if (activeRole === 'vendor') {
    return [
      {
        id: 'vnd-sales',
        label: 'Mauzo ya leo',
        prompt: 'Nipe muhtasari wa mauzo ya duka langu leo',
        icon: 'trending',
        tone: 'emerald',
      },
      {
        id: 'vnd-orders',
        label: 'Oda mpya',
        prompt: 'Nina oda ngapi mpya zinazosubiri kushughulikiwa?',
        route: '/vendor',
        icon: 'orders',
        tone: 'amber',
      },
      {
        id: 'vnd-store',
        label: 'Fungua duka',
        prompt: 'Nifungulie ukurasa wa kusimamia bidhaa na stoo',
        route: '/vendor',
        icon: 'store',
        tone: 'cyan',
      },
    ];
  }

  if (path.includes('/wakala')) {
    return [
      {
        id: 'wkl-summary',
        label: 'Muhtasari wa leo',
        prompt: 'Nipe muhtasari wa miamala ya wakala leo',
        icon: 'trending',
        tone: 'emerald',
      },
      {
        id: 'wkl-balance',
        label: 'Salio PapoPay',
        prompt: 'Angalia salio langu la PapoPay',
        icon: 'wallet',
        tone: 'cyan',
      },
    ];
  }

  // Customer (mteja) 1-tap smart actions
  const actions: SmartQuickAction[] = [
    {
      id: 'repeat-last',
      label: 'Rudia oda ya mwisho',
      prompt: 'Rudia oda yangu ya mwisho',
      icon: 'repeat',
      tone: 'orange',
    },
    {
      id: 'track-order',
      label: 'Fuatilia oda',
      prompt: 'Fuatilia oda yangu au safari yangu ya sasa',
      icon: 'truck',
      tone: 'cyan',
    },
    {
      id: 'boda-home',
      label: homeAddr ? 'Ita boda Nyumbani' : 'Ita boda karibu',
      prompt: homeAddr
        ? `Ita bodaboda kwenda Nyumbani (${homeAddr})`
        : 'Ita bodaboda kutoka hapa nilipo',
      icon: 'bike',
      tone: 'amber',
    },
    {
      id: 'check-wallet',
      label: `Salio ${payLabel}`,
      prompt: `Angalia salio langu la ${payLabel}`,
      icon: 'wallet',
      tone: 'emerald',
    },
  ];

  if (favFood) {
    actions.splice(1, 0, {
      id: 'fav-food',
      label: `Agiza ${favFood}`,
      prompt: `Nitafutie ${favFood} karibu na hapa niagize`,
      icon: 'food',
      tone: 'orange',
    });
  }

  return actions;
}

export function buildOfflineHeroReply(params: {
  text: string;
  activeRole: AIRole;
  userName: string;
  userLocation: string;
  memory: HeroPersonalMemory;
}): ReturnType<typeof parseOfflineVoiceCommandText> {
  const normalized = normalizeSwahiliTranscript(params.text);
  const base = parseOfflineVoiceCommandText(
    normalized,
    params.activeRole,
    params.userName,
    params.userLocation
  );

  // If the base parser returned a generic fallback, offer warm, natural offline Kiswahili guidance.
  const lower = normalized.toLowerCase();
  if (lower.includes('rudia') && lower.includes('oda')) {
    return {
      reply:
        'Sasa hivi mtandao umepungua, lakini nimehifadhi ombi lako la kurudia oda ya mwisho. Fungua sehemu ya **Oda** ili urudie kwa mguso mmoja.',
      functionCalls: [{ name: 'openService', args: { service: 'orders' } }],
    };
  }
  if (lower.includes('fuatilia') || lower.includes('wapi oda')) {
    return {
      reply:
        'Unaweza kuona hali ya oda au dereva wako moja kwa moja kwenye ukurasa wa **Oda** hata ukiwa na bando dogo.',
      functionCalls: [{ name: 'openService', args: { service: 'orders' } }],
    };
  }
  if (lower.includes('salio') || lower.includes('papopay') || lower.includes('pochi')) {
    const payHint = params.memory.preferredPayment
      ? ` (malipo yako pendwa: ${params.memory.preferredPayment})`
      : '';
    return {
      reply: `Mtandao uko chini kidogo, ninakufungulia **PapoPay**${payHint} ili uangalie salio lako haraka.`,
      functionCalls: [{ name: 'checkBalance', args: {} }],
    };
  }
  if (!base.functionCalls || base.functionCalls.length === 0) {
    const slotWord = getTimeAwareGreetingWord();
    const fav = params.memory.favoriteFoods?.[0];
    const hint = fav
      ? `Mfano: "Ita boda", "Fungua PapoFood", "Angalia salio", au "Agiza ${fav}".`
      : 'Mfano: "Ita boda", "Fungua PapoFood", "Oda zangu", au "Angalia salio".';
    return {
      reply: `${slotWord}! Kwa sasa uko nje ya mtandao (au mtandao ni dhaifu), lakini bado naweza kukusaidia amri za haraka. ${hint}`,
      functionCalls: [],
    };
  }
  return base;
}

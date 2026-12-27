import type { HeroMood } from '../../lib/heroMascotEvents';

export type AIRole = 'mteja' | 'dereva' | 'vendor';

export type HeroPosture = 'walk' | 'sit' | 'stand' | 'sleep';

export interface SavedPlaces {
  home?: string;
  work?: string;
}

export interface Message {
  id: string;
  sender: 'user' | 'maya';
  text: string;
  timestamp: Date;
  imagePreview?: string;
  functionCalls?: Array<{
    name: string;
    args: any;
  }>;
  pendingConfirmation?: {
    type: 'payment' | 'booking' | 'food';
    title: string;
    details: any;
  };
  actionSuccess?: boolean;
}

export const HERO_CALLOUTS = [
  'Niulize chochote! ✨',
  'Boda / Taxi chap 🚖',
  'Lipa na PapoPay 💳',
  'Agiza chakula 🍔',
  'Gusa 2× kwa ofa 🎁',
];

export const DOUBLE_TAP_OFFERS = [
  'Hongera! Punguzo la 10% PapoFood leo! 🍔✨',
  'Safari salama na PapoRide kuanzia TSH 1,000! 🚖',
  'Lipa papo kwa uso ukitumia PapoPay Face ID! 💳',
  'Agiza vifurushi haraka kupitia PapoSend! 📦',
];

export const HERO_MOOD_OPTIONS: Array<{ mood: HeroMood; label: string; msg?: string }> = [
  { mood: 'welcome', label: 'Karibu 👋', msg: 'Karibu Papo Hapo! 👋' },
  { mood: 'idle', label: 'Idle 😊' },
  { mood: 'payment_success', label: 'Malipo Safi ✅', msg: 'Malipo yamekamilika! Hongera ✅' },
  { mood: 'payment_failed', label: 'Malipo Shida ⚠️', msg: 'Malipo yameshindwa — hakiki salio au namba ujaribu tena 💡' },
  { mood: 'papo_ride', label: 'PapoRide 🚖', msg: 'Twende safari na PapoRide! 🚖' },
  { mood: 'papo_daladala', label: 'Daladala 🚌', msg: 'Live GPS na nauli za Daladala! 🚌' },
  { mood: 'papo_pay', label: 'PapoPay 💳', msg: 'Lipa haraka kwa PapoPay! 💳' },
  { mood: 'papo_food', label: 'PapoFood 👨‍🍳', msg: 'Mpishi wa PapoFood yuko tayari! 🍲' },
  { mood: 'papo_mart', label: 'PapoMart 🛒', msg: 'Bidhaa fresh za sokoni! 🛒' },
  { mood: 'papo_send', label: 'PapoSend 📦', msg: 'Vifurushi chapchap! 📦' },
  { mood: 'papo_med', label: 'PapoMed 💊', msg: 'Dawa na huduma za afya! 💊' },
  { mood: 'papo_style', label: 'PapoStyle ✂️', msg: 'Saluni na urembo! ✂️' },
  { mood: 'papo_fix', label: 'PapoFix 🔧', msg: 'Mafundi hodari tayari! 🔧' },
  { mood: 'papo_stay', label: 'PapoStay 🏨', msg: 'Hoteli na malazi bora! 🏨' },
  { mood: 'papo_print', label: 'PapoPrint 🖨️', msg: 'Chapa nyaraka haraka! 🖨️' },
  { mood: 'papo_ticket', label: 'PapoTicket 🎟️', msg: 'Tiketi za matamasha! 🎟️' },
  { mood: 'papo_bus', label: 'PapoBus 🚌', msg: 'Tiketi za mabasi mikoani! 🚌' },
  { mood: 'papo_rent', label: 'PapoRent 🚘', msg: 'Kodi gari kwa urahisi! 🚘' },
  { mood: 'papo_mall', label: 'PapoMall 🛍️', msg: 'Soko la mtandaoni! 🛍️' },
  { mood: 'papo_3d', label: 'Papo3D 🌐', msg: 'Mandhari ya 3D! 🌐' },
  { mood: 'papo_map', label: 'PapoMap 📍', msg: 'Ramani ya karibu! 📍' },
  { mood: 'celebration', label: 'Dansi TZ 💃', msg: 'Hongera! Dansi ya ushindi! 💃🇹🇿' },
  { mood: 'sleeping', label: 'Usingizi 😴', msg: 'Zzz... Gusa niamke 😴' },
  { mood: 'thinking', label: 'Kufikiri 💡', msg: 'Nafikiria wazo bora... 💡' },
  { mood: 'talking', label: 'Kuongea 🗣️', msg: 'Habari! Naongea kwa Kiswahili 🗣️' },
  { mood: 'goodbye', label: 'Kwaheri 👋', msg: 'Tutaonana tena! 👋' },
];

export const getHistoryStorageKey = (uid?: string) => `papo_hero_chat_history_${uid || 'guest'}`;
export const getPlacesStorageKey = (uid?: string) => `papo_hero_saved_places_${uid || 'guest'}`;

export const saveMessagesToStorage = (uid: string | undefined, msgs: Message[]) => {
  try {
    const compact = msgs.slice(-35).map((m) => ({
      id: m.id,
      sender: m.sender,
      text: m.text,
      timestamp: m.timestamp instanceof Date ? m.timestamp.toISOString() : m.timestamp,
      functionCalls: m.functionCalls,
      actionSuccess: m.actionSuccess,
    }));
    localStorage.setItem(getHistoryStorageKey(uid), JSON.stringify(compact));
  } catch {}
};

export const loadMessagesFromStorage = (uid: string | undefined): Message[] | null => {
  try {
    const raw = localStorage.getItem(getHistoryStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed.map((m: any) => ({
      id: String(m.id || `msg-${Date.now()}`),
      sender: m.sender === 'user' ? 'user' : 'maya',
      text: String(m.text || '')
        .replace(/\*\*MAYA Mteja AI\*\*/g, '**Papo Hero AI**')
        .replace(/MAYA Mteja AI/g, 'Papo Hero AI')
        .replace(/Mimi ni MAYA/g, 'Mimi ni **Papo Hero AI**')
        .replace(/\*\*SAFARI Dereva AI\*\*/g, '**Papo Hero Dereva AI**')
        .replace(/SAFARI Dereva AI/g, 'Papo Hero Dereva AI')
        .replace(/\*\*BIASHARA Vendor AI\*\*/g, '**Papo Hero Vendor AI**')
        .replace(/BIASHARA Vendor AI/g, 'Papo Hero Vendor AI'),
      timestamp: m.timestamp ? new Date(m.timestamp) : new Date(),
      functionCalls: Array.isArray(m.functionCalls) ? m.functionCalls : undefined,
      actionSuccess: Boolean(m.actionSuccess),
    }));
  } catch {
    return null;
  }
};

export const loadSavedPlacesFromStorage = (uid: string | undefined): SavedPlaces => {
  try {
    const raw = localStorage.getItem(getPlacesStorageKey(uid));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return {
      home: typeof parsed?.home === 'string' && parsed.home.trim() ? parsed.home.trim() : undefined,
      work: typeof parsed?.work === 'string' && parsed.work.trim() ? parsed.work.trim() : undefined,
    };
  } catch {
    return {};
  }
};

export const resolveAIRole = (pathname: string, currentUser: any, currentProfile: any): AIRole => {
  // Never expose Vendor or Driver AI to unauthenticated visitors
  if (!currentUser || !currentProfile) {
    return 'mteja';
  }

  const path = pathname.toLowerCase();
  const isCustomerFacingRoute =
    path.startsWith('/vendor/') ||
    path.startsWith('/table/') ||
    path.startsWith('/product/') ||
    path.startsWith('/instant-ride/') ||
    path.startsWith('/ride/qr/') ||
    path.startsWith('/register/') ||
    path.startsWith('/events') ||
    path.startsWith('/mabasi') ||
    path.startsWith('/hotel') ||
    path === '/login';

  if (isCustomerFacingRoute) {
    return 'mteja';
  }

  if (currentProfile.role === 'rider' || currentProfile.role === 'driver') {
    return 'dereva';
  }
  if (currentProfile.role === 'vendor') {
    return 'vendor';
  }
  return 'mteja';
};

export const buildWelcomeMessage = (role: AIRole, userName: string, currentLoc: string) => {
  if (role === 'dereva') {
    return `Habari Dereva ${userName}! 🚖 Mimi ni **Papo Hero Dereva AI**.\n\nUpo eneo la **${currentLoc}**. Msaidizi wako wa safari kutoa maelezo ya maeneo yenye maombi mengi ya usafiri (hotspots), ushauri wa kuokoa mafuta, na mahesabu ya mapato!`;
  }
  if (role === 'vendor') {
    return `Habari Mfanyabiashara ${userName}! 🏪 Mimi ni **Papo Hero Vendor AI**.\n\nUpo tayari kukuza mauzo yako? Ninaweza kukusaidia kuchanganua oda, kuweka ofa za discounts, na kusimamia stoki ya mgahawa/duka lako!`;
  }
  return `Habari ${userName}! 👋 Mimi ni **Papo Hero AI** wa Papo Hapo Super App 🇹🇿.\n\nNinaona upo karibu na **${currentLoc}**. Ninaweza kukusaidia kuitisha Usafiri (Boda, Bajaji, Taxi, Ambulansi, Zimamoto), kuagiza Chakula, au kufanya Malipo salama. Nikupe msaada gani leo?`;
};

export const getRoleFabStyle = (activeRole: AIRole) => {
  if (activeRole === 'dereva') {
    return 'bg-gradient-to-r from-emerald-600 via-teal-500 to-emerald-500 border-emerald-400/40 text-white shadow-[0_10px_25px_rgba(16,185,129,0.4)]';
  }
  if (activeRole === 'vendor') {
    return 'bg-gradient-to-r from-purple-600 via-indigo-500 to-fuchsia-500 border-purple-400/40 text-white shadow-[0_10px_25px_rgba(147,51,234,0.4)]';
  }
  return 'bg-gradient-to-r from-orange-600 via-amber-500 to-orange-500 border-amber-400/40 text-white shadow-[0_10px_25px_rgba(234,88,12,0.4)]';
};

export const getRoleTitle = (activeRole: AIRole) => {
  if (activeRole === 'dereva') return 'PAPO HERO DEREVA AI';
  if (activeRole === 'vendor') return 'PAPO HERO VENDOR AI';
  return 'PAPO HERO AI';
};

export const getRoleSubtitle = (activeRole: AIRole) => {
  if (activeRole === 'dereva') return 'Dereva Voice 🚖';
  if (activeRole === 'vendor') return 'Vendor Voice 🏪';
  return 'Mteja Voice 🛍️';
};

export const getTabTipForX = (
  centerX: number,
  bounds: { left: number; width: number },
  cartCount: number
): string | null => {
  if (bounds.width <= 0) return null;
  const ratio = Math.max(0, Math.min(0.999, (centerX - bounds.left) / bounds.width));
  const slot = Math.floor(ratio * 5);
  switch (slot) {
    case 0:
      return 'Tafuta huduma hapa 🏠';
    case 1:
      return 'Fuatilia oda zako 📦';
    case 2:
      return cartCount > 0 ? `Bidhaa ${cartCount} kikapuni! 🛒` : 'Kikapu kipo tayari! 🛒';
    case 3:
      return 'Tuma ujumbe haraka 💬';
    case 4:
      return 'Wasifu & mipangilio 👤';
    default:
      return null;
  }
};

export const isNightTimeNow = (): boolean => {
  const h = new Date().getHours();
  return h >= 19 || h < 6;
};

export interface OfflineVoiceCommandResult {
  reply: string;
  functionCalls: Array<{ name: string; args: any }>;
}

export const parseOfflineVoiceCommandText = (
  text: string,
  activeRole: AIRole,
  userName: string,
  userLocation: string
): OfflineVoiceCommandResult => {
  const lower = text.toLowerCase();

  if (activeRole === 'dereva') {
    if (lower.includes('nimefika') || lower.includes('arrived')) {
      return {
        reply: 'Ninajaribu kuweka hali ya kuwa umefika eneo la abiria.',
        functionCalls: [{ name: 'roleAction', args: { action: 'mark_arrived' } }],
      };
    }
    if (lower.includes('kubali') || lower.includes('accept')) {
      return {
        reply: 'Ninafungua dashibodi ya dereva ukubali safari mpya.',
        functionCalls: [{ name: 'roleAction', args: { action: 'accept_ride' } }],
      };
    }
    if (lower.includes('maombi') || lower.includes('wapi') || lower.includes('abiria') || lower.includes('hotspot')) {
      return {
        reply: `Habari Dereva ${userName}! Kulingana na eneo lako la **${userLocation}**, maeneo yenye maombi mengi ya usafiri hivi sasa ni:\n1. 📍 **Kariakoo Sokoni** (Maombi mengi ya Boda & Bajaji)\n2. ✈️ **Uwanja wa Ndege (JNIA)** (Maombi ya Taxi/Gari)\n3. 🚌 **Stendi Kuu ya Mbezi Magufuli**\n4. 🏢 **Posta Mpya & Mlimani City**`,
        functionCalls: [],
      };
    }
    if (lower.includes('mapato') || lower.includes('faida') || lower.includes('pesa') || lower.includes('hesabu')) {
      return {
        reply: `Ninakagua mapato yako ya leo ya dereva.`,
        functionCalls: [{ name: 'roleAction', args: { action: 'today_earnings' } }],
      };
    }
    if (lower.includes('mafuta') || lower.includes('fuel')) {
      return {
        reply: `Mbinu za kuokoa mafuta kulingana na muongozo wa Papo Ride:\n1. Usiache engine inaguruma ovyo (idling) ukiwa unawasiliana na mteja.\n2. Angalia upepo wa tairi kila asubuhi.\n3. Endesha kwa mwendo wa wastani usiovunjika vunjika.`,
        functionCalls: [],
      };
    }
  }

  if (activeRole === 'vendor') {
    if (lower.includes('tayari') || lower.includes('ready')) {
      return {
        reply: 'Ninaweka oda yako ya hivi karibuni kuwa tayari.',
        functionCalls: [{ name: 'roleAction', args: { action: 'mark_order_ready' } }],
      };
    }
    if (lower.includes('funga duka') || lower.includes('close store')) {
      return {
        reply: 'Ninakuomba uthibitishe kufunga duka lako.',
        functionCalls: [{ name: 'roleAction', args: { action: 'close_store' } }],
      };
    }
    if (lower.includes('fungua duka') || lower.includes('open store')) {
      return {
        reply: 'Ninafungua duka lako sasa hivi.',
        functionCalls: [{ name: 'roleAction', args: { action: 'open_store' } }],
      };
    }
    if (lower.includes('mauzo') || lower.includes('oda') || lower.includes('sales')) {
      return {
        reply: 'Ninakagua mauzo na oda zako za leo.',
        functionCalls: [{ name: 'roleAction', args: { action: 'today_sales' } }],
      };
    }
    if (lower.includes('stoki') || lower.includes('inventory') || lower.includes('bidhaa')) {
      return {
        reply: `Kusimamia stoki ya duka/mgahawa:\n- Sasisha 'Restaurant Inventory' kwenye Vendor Dashboard yako ili kuzuia wateja kuagiza vitu vilivyotoka (out of stock).\n- Weka tahadhari wakati bidhaa inapobaki chini ya vitengo 5.`,
        functionCalls: [],
      };
    }
  }

  if (lower.includes('wakala') || (lower.includes('kamisheni') && activeRole !== 'dereva' && activeRole !== 'vendor')) {
    return {
      reply: 'Ninafungua Wakala Portal ukague kamisheni zako za leo.',
      functionCalls: [{ name: 'roleAction', args: { action: 'today_summary' } }],
    };
  }

  if (lower.includes('nina nini kikapuni') || lower.includes('soma kikapu') || lower.includes('view cart') || lower.includes('what is in my cart')) {
    return {
      reply: 'Ninasoma vitu vilivyomo kwenye kikapu chako.',
      functionCalls: [{ name: 'viewCart', args: {} }],
    };
  }

  if (lower.includes('futa kikapu') || lower.includes('empty cart') || lower.includes('clear cart')) {
    return {
      reply: 'Una uhakika unataka kufuta vitu vyote kwenye kikapu?',
      functionCalls: [{ name: 'clearCart', args: {} }],
    };
  }

  if (lower.includes('rudia oda') || lower.includes('reorder')) {
    return {
      reply: 'Ninajaribu kurudia oda yako ya mwisho.',
      functionCalls: [{ name: 'reorderLastOrder', args: { confirm: true } }],
    };
  }

  if (lower.includes('muhtasari wa leo') || lower.includes('nimetumia') || lower.includes('matumizi') || lower.includes('daily summary') || lower.includes('spent today')) {
    return {
      reply: 'Ninakusomea muhtasari wako wa leo.',
      functionCalls: [{ name: 'getDailySummary', args: {} }],
    };
  }

  if (lower.includes('oda zangu') || lower.includes('maagizo yangu') || lower.includes('my orders')) {
    return {
      reply: 'Ninafungua ukurasa wa oda zako.',
      functionCalls: [{ name: 'openService', args: { service: 'orders' } }],
    };
  }

  if (lower.includes('niko wapi') || lower.includes('location') || lower.includes('nilipo')) {
    return {
      reply: `Habari ${userName}! Kwa mujibu wa GPS yako, hivi sasa upo eneo la **${userLocation}**.`,
      functionCalls: [],
    };
  }

  if (lower.includes('salio') || lower.includes('balance') || lower.includes('papo wallet')) {
    return {
      reply: 'Ninafungua PapoPay ukague salio lako halisi.',
      functionCalls: [{ name: 'checkBalance', args: { account_type: 'papo_wallet' } }],
    };
  }

  if (lower.includes('ambulansi') || lower.includes('ambulance') || lower.includes('dharura') || lower.includes('emergency')) {
    return {
      reply: `⚠️ Wito wa Dharura: Nimeandaa wito wa Ambulansi kuja ${userLocation}. Thibitisha hapa chini.`,
      functionCalls: [{ name: 'bookTaxi', args: { vehicle_type: 'ambulance', pickup_location: userLocation, destination: 'Hospitali ya Rufaa' } }],
    };
  }

  if (lower.includes('zimamoto') || lower.includes('moto') || lower.includes('fire')) {
    return {
      reply: `⚠️ Wito wa Zimamoto: Nimeandaa wito kuja ${userLocation}. Thibitisha hapa chini.`,
      functionCalls: [{ name: 'bookTaxi', args: { vehicle_type: 'fire', pickup_location: userLocation, destination: userLocation } }],
    };
  }

  if (lower.includes('boda') || lower.includes('pikipiki') || lower.includes('gari') || lower.includes('bajaji')) {
    const vType = lower.includes('boda') ? 'boda' : lower.includes('bajaji') ? 'bajaji' : 'car';
    return {
      reply: `Nimeandaa usafiri wa ${vType.toUpperCase()} kuanzia **${userLocation}**. Nitakuelekeza kwenye ukurasa wa usafiri ili kukamilisha.`,
      functionCalls: [{ name: 'bookTaxi', args: { vehicle_type: vType, pickup_location: userLocation, destination: '' } }],
    };
  }

  return {
    reply: `Mtandao uko chini kidogo, ${userName}, lakini bado naweza kusoma kikapu, kufungua oda, usafiri au PapoPay. Niambie nifanye lipi.`,
    functionCalls: [],
  };
};

export interface QuickPromptItem {
  label: string;
  prompt: string;
}

export const getQuickPromptsForContext = (params: {
  activeRole: AIRole;
  pathname: string;
  routeMood: HeroMood | null;
  userLocation: string;
  savedPlaces: SavedPlaces;
}): QuickPromptItem[] => {
  const { activeRole, pathname, routeMood, userLocation, savedPlaces } = params;

  if (activeRole === 'dereva') {
    return [
      { label: '📍 Maeneo yenye maombi mengi (Hotspots)', prompt: 'Ni maeneo gani sasa hivi yana maombi mengi ya usafiri wa taxi na boda Dar es Salaam?' },
      { label: '💰 Mbinu za kuongeza mapato ya siku', prompt: 'Nipe mbinu bora za kuongeza mapato na kupata nyota 5 kutoka kwa abiria' },
      { label: '⛽ Mbinu za kuokoa mafuta', prompt: 'Je, ninawezaje kuokoa mafuta kwenye gari/boda yangu wakati wa kazi?' },
      { label: '🛠️ Ukaguzi wa Usalama wa Chombo', prompt: 'Nipe muongozo wa ukaguzi wa haraka wa usalama wa gari/boda kabla ya kuanza kazi' },
      { label: '🚨 Msaada wa Dharura Barabarani', prompt: 'Msaada wa dharura endapo chombo changu kikitatizika barabarani' },
    ];
  }
  if (activeRole === 'vendor') {
    return [
      { label: '📊 Changanua mauzo na oda za leo', prompt: 'Nipe ushauri jinsi ya kuchanganua mauzo ya duka/mgahawa wangu na kuongeza oda' },
      { label: '🍗 Vyakula/Bidhaa zinazouza zaidi', prompt: 'Ni vyakula na vinywaji gani vinavyopendwa na kuagizwa zaidi na wateja?' },
      { label: '🏷️ Weka Punguzo na Ofa za Masoko', prompt: 'Nipe mbinu za kuweka ofa na promo discounts za kuvutia wateja wapya' },
      { label: '📦 Usimamizi wa Stoki na Inventory', prompt: 'Jinsi ya kusimamia inventory ya mgahawa/duka langu ili kuzuia kukosa bidhaa' },
      { label: '⭐ Kuboresha Rating ya Duka', prompt: 'Jinsi ya kupata rating za juu (5 Stars) na maoni mazuri kutoka kwa wateja' },
    ];
  }

  const path = pathname.toLowerCase();
  if (path.startsWith('/checkout')) {
    return [
      { label: '💳 Msaada wa Kulipa PapoPay', prompt: 'Nielekeze njia salama za kukamilisha malipo yangu hapa Checkout' },
      { label: '📱 Lipa kwa M-Pesa / Mixx', prompt: 'Ninawezaje kulipa kwa M-Pesa, Mixx by Yas au Airtel Money?' },
      { label: '🛡️ Usalama wa Malipo', prompt: 'Je, malipo yangu na uso wangu ni salama kwenye PapoPay?' },
    ];
  }
  if (path.startsWith('/my-orders') || path.startsWith('/orders') || path.startsWith('/track')) {
    return [
      { label: '🛵 Hali ya Oda Yangu', prompt: 'Nisaidie kufuatilia oda yangu ya mwisho ilipofikia' },
      { label: '📞 Wasiliana na Mjumbe', prompt: 'Nifanyeje kuwasiliana na dereva au mjumbe wa oda yangu?' },
      { label: '🧾 Risiti & Malipo', prompt: 'Nawezaje kuona risiti ya oda yangu?' },
    ];
  }

  switch (routeMood) {
    case 'papo_ride':
    case 'papo_daladala':
      return [
        { label: '🏠 Boda kwenda Nyumbani', prompt: `Ita Boda kutoka ${userLocation} kwenda ${savedPlaces.home || 'Nyumbani'}` },
        { label: '💼 Taxi kwenda Kazini', prompt: `Ita Taxi kutoka ${userLocation} kwenda ${savedPlaces.work || 'Posta'}` },
        { label: '💸 Makadirio ya Nauli', prompt: `Nauli ya kawaida kutoka ${userLocation} kwenda Kariakoo ni kiasi gani?` },
        { label: '🚑 Ambulansi ya Dharura', prompt: `Nahitaji Ambulansi ya dharura haraka ${userLocation}` },
      ];
    case 'papo_pay':
      return [
        { label: '💰 Angalia Salio Langu', prompt: 'Angalia salio langu la Papo Wallet' },
        { label: '🤳 Jinsi ya Kulipa kwa Uso', prompt: 'Nielekeze jinsi ya kutumia PapoPay Face ID kwa Wakala au dukani' },
        { label: '💸 Tuma Pesa Salama', prompt: 'Nataka kutuma pesa kupitia PapoPay Wallet' },
      ];
    case 'papo_food':
      return [
        { label: '🍲 Pendekeza Chakula Kitamu', prompt: `Nipendekezee chakula kizuri cha kuagiza karibu na ${userLocation}` },
        { label: '🍔 Chips Kuku Chapchap', prompt: `Nahitaji Chips Kuku niletee ${savedPlaces.home || userLocation}` },
        { label: '🍹 Vinywaji Baridi', prompt: 'Nipendekezee juisi au vinywaji baridi vya kuongeza kwenye oda' },
      ];
    case 'papo_mart':
    case 'papo_mall':
    case 'papo_med':
      return [
        { label: '🛒 Bidhaa Muhimu za Leo', prompt: 'Niorodheshee mahitaji muhimu ya haraka ninayoweza kuagiza sasa' },
        { label: '💊 Ushauri wa Dawa & Afya', prompt: 'Nipendekezee huduma ya dawa na vitamini kutoka PapoMed' },
        { label: '🚚 Muda wa Kufika', prompt: 'Bidhaa zikiamriwa hapa huchukua muda gani kufika?' },
      ];
    case 'papo_send':
    case 'papo_stay':
    case 'papo_fix':
      return [
        { label: '📦 Tuma Kifurushi Haraka', prompt: `Nataka kutuma kifurushi kutoka ${userLocation}` },
        { label: '🏨 Tafuta Hoteli Nzuri', prompt: 'Nipendekezee malazi au hoteli nafuu na bora karibu' },
        { label: '🔧 Ita Fundi wa Haraka', prompt: `Nahitaji fundi wa umeme au maji eneo la ${userLocation}` },
      ];
    default:
      return [
        { label: '🚖 Boda / Taxi kwenda Kariakoo', prompt: `Nahitaji usafiri wa Boda kutoka ${userLocation} kwenda Kariakoo Dar es Salaam` },
        { label: '🍔 Chips Kuku (PapoFood)', prompt: `Nahitaji Chips Kuku kutoka Mgahawa wa Papo Fast Food niletee ${savedPlaces.home || userLocation}` },
        { label: '💰 Angalia Salio la Papo Wallet', prompt: 'Angalia salio langu la Papo Wallet' },
        { label: '🚑 Ambulansi ya Dharura', prompt: `Nahitaji Ambulansi ya dharura haraka sana ${userLocation}` },
      ];
  }
};

export interface MoodSpeechTextParams {
  isFabDragging: boolean;
  isFabHeld: boolean;
  currentlySpeakingId: string | null;
  spokenMessageText?: string;
  isLoading: boolean;
  overrideMessage?: string;
  isDockedNavActive: boolean;
  heroPosture: HeroPosture;
  activeNavTabTip: string | null;
  effectiveMood: HeroMood;
  isNightMode: boolean;
  isWakalaRoute?: boolean;
  calloutIndex: number;
}

export const getMoodSpeechTextForState = (params: MoodSpeechTextParams): string => {
  const {
    isFabDragging,
    isFabHeld,
    currentlySpeakingId,
    spokenMessageText,
    isLoading,
    overrideMessage,
    isDockedNavActive,
    heroPosture,
    activeNavTabTip,
    effectiveMood,
    isNightMode,
    isWakalaRoute,
    calloutIndex,
  } = params;

  if (isFabDragging) return 'Tunapaa! 🚀';
  if (isFabHeld) return 'Nipo tayari! ⚡';
  if (currentlySpeakingId) {
    const spoken = (spokenMessageText || 'Naongea nawe...').replace(/[*#`_]/g, '');
    return `🗣️ ${spoken.slice(0, 34)}${spoken.length > 34 ? '...' : ''}`;
  }
  if (isLoading) return 'Nafikiria wazo bora... 💡';
  if (overrideMessage) return overrideMessage;
  if (isDockedNavActive && heroPosture === 'walk' && activeNavTabTip && effectiveMood === 'idle') {
    return activeNavTabTip;
  }
  if (isWakalaRoute && effectiveMood === 'idle') {
    return 'Karibu Wakala! Kagua Float na faida ya leo 💼';
  }
  switch (effectiveMood) {
    case 'welcome':
      return isNightMode ? 'Usiku mwema! 👋✨' : 'Karibu Papo Hapo! 👋';
    case 'payment_success':
      return 'Malipo yamekamilika! Hongera ✅';
    case 'payment_failed':
      return 'Malipo hayakukamilika — hakiki salio/namba ujaribu tena 💡';
    case 'papo_ride':
      return 'Gusa kutafuta Boda / Taxi ya karibu 🚖';
    case 'papo_daladala':
      return 'Live GPS na nauli za Daladala! 🚌';
    case 'papo_pay':
      return 'Lipa salama kwa PIN au Face ID! 💳';
    case 'papo_food':
      return 'Njaa? Agiza chakula moto sasa 🍲';
    case 'papo_mart':
      return 'Karibu PapoMart! Bidhaa fresh za sokoni 🛒';
    case 'papo_send':
      return 'Tuma vifurushi chapchap na PapoSend! 📦';
    case 'papo_med':
      return 'PapoMed: Dawa & huduma za afya 💊';
    case 'papo_style':
      return 'Karibu PapoStyle! Pendeza leo ✂️✨';
    case 'papo_fix':
      return 'Mafundi hodari wa PapoFix wapo tayari! 🔧';
    case 'papo_stay':
      return 'Karibu PapoStay! Chagua malazi bora 🏨';
    case 'papo_print':
      return 'Chapa nyaraka zako haraka na PapoPrint! 🖨️';
    case 'papo_ticket':
      return 'Pata tiketi za matukio na PapoTicket! 🎟️';
    case 'papo_bus':
      return 'Safari njema na PapoBus! Kata tiketi 🚌';
    case 'papo_rent':
      return 'Chagua gari la kukodi kwenye PapoRent! 🚘';
    case 'papo_mall':
      return 'Karibu PapoMall! Furahia ununuzi 🛍️';
    case 'papo_3d':
      return 'Mandhari halisi ya 3D na Papo3D! 🌐';
    case 'papo_map':
      return 'Tafuta maeneo karibu kwenye PapoMap! 📍';
    case 'celebration':
      return 'Hongera! Tumefanikiwa! 💃🇹🇿';
    case 'sleeping':
      return isNightMode ? 'Usiku mwema... Zzz 🌙' : 'Zzz... Gusa niamke 😴';
    case 'thinking':
      return 'Nafikiria kidogo... 💡';
    case 'goodbye':
      return 'Tutaonana tena! 👋';
    case 'idle':
    default:
      return isNightMode && calloutIndex === 0 ? 'Usiku mwema! Niulize ✨' : HERO_CALLOUTS[calloutIndex];
  }
};

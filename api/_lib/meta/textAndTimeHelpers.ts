/**
 * Pure text, Swahili voice/number parsing, distance, and Tanzania operating-hours helpers
 * extracted from metaBot.ts for modularity and testability.
 */

export type SwahiliVoiceIntent =
  | { kind: 'send_p2p'; target: string; amount: number }
  | { kind: 'bill_luku'; meter: string; amount: number }
  | { kind: 'taxi'; routeText: string };

export function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Radius of the earth in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Extracts vehicle type, clean pickup, and clean destination from free-form Swahili/English text.
 */
export function extractRideDetailsFromText(rawText: string): {
  vehicleType?: 'bike' | 'bajaj' | 'mini';
  vehicleTypeName?: string;
  pickupName?: string;
  destName?: string;
} {
  const text = (rawText || '').trim();

  let vehicleType: 'bike' | 'bajaj' | 'mini' | undefined;
  let vehicleTypeName: string | undefined;

  if (/\b(boda|bodaboda|pikipiki|piki|bike|motorcycle)\b/i.test(text)) {
    vehicleType = 'bike';
    vehicleTypeName = 'Boda Boda 🏍️';
  } else if (/\b(bajaj|bajaji|sharo|tuk[\s-]?tuk|keke)\b/i.test(text)) {
    vehicleType = 'bajaj';
    vehicleTypeName = 'Bajaji 🛺';
  } else if (/\b(gari|teksi|taxi|cab|uber|bolt|car|mini)\b/i.test(text)) {
    vehicleType = 'mini';
    vehicleTypeName = 'Gari la Teksi 🚕';
  }

  let clean = text
    .replace(/^(habari|mambo|vip|hallo|hello|hi|je|tafadhali)[,\s]+/i, '')
    .replace(/^(naomba|nahitaji|nataka|omba|agiza|tuma|nisaidie)\s+(usafiri|huduma|oda)?\s*(wa|ya|la)?\s*/i, '')
    .replace(/^(nauli|bei|gharama)\s+(ya|za)?\s*/i, '')
    .replace(/\b(usafiri|huduma)\s+(wa|ya|la)?\s*/i, '')
    .replace(/\b(wa|ya|la)?\s*(boda\s*boda|boda|pikipiki|bajaji|bajaj|gari\s*la\s*teksi|gari|teksi|taxi)\b/gi, '')
    .replace(/\b(ni\s+ngapi|ngapi|kwa\s+bei\s+gani|\?)\s*$/gi, '')
    .trim();

  let pickup: string | undefined;
  let dest: string | undefined;

  const matchA = clean.match(/(?:kutoka|toka|from)\s+([^,]+?)\s+(?:kwenda|kuelekea|hadi|mpaka|to)\s+(.+)/i);
  if (matchA && matchA[1] && matchA[2]) {
    pickup = matchA[1].trim();
    dest = matchA[2].trim();
  } else {
    const matchB = clean.match(/^([^,]+?)\s+(?:kwenda|kuelekea|hadi|mpaka|to)\s+(.+)/i);
    if (matchB && matchB[1] && matchB[2]) {
      pickup = matchB[1].trim();
      dest = matchB[2].trim();
    } else {
      const sepMatch = clean.match(/^([^-–/]+?)\s*(?:-|–|\/)\s*(.+)$/);
      if (sepMatch && sepMatch[1] && sepMatch[2]) {
        pickup = sepMatch[1].trim();
        dest = sepMatch[2].trim();
      }
    }
  }

  if (pickup) {
    pickup = pickup
      .replace(/^(kutoka|toka|from|hapa)\s+/i, '')
      .replace(/^(naomba|nahitaji|nataka)\s+(usafiri|gari|boda|bajaj)?\s*(wa|ya|la)?\s*/i, '')
      .replace(/\s+(kwenda|kuelekea|hadi|to)$/i, '')
      .trim();
    pickup = pickup
      .split(' ')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  }

  if (dest) {
    dest = dest
      .replace(/^(kwenda|kuelekea|hadi|mpaka|to)\s+/i, '')
      .replace(/\s+(kwa|kutumia|na)\s+(boda|bajaji|gari|teksi|taxi).*$/i, '')
      .replace(/\s*\?+$/, '')
      .trim();
    dest = dest
      .split(' ')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  }

  return {
    vehicleType,
    vehicleTypeName,
    pickupName: pickup,
    destName: dest,
  };
}

export function getTanzaniaNowMinutes(nowMs: number = Date.now()): number {
  const tzDate = new Date(nowMs + 3 * 60 * 60 * 1000); // Africa/Dar_es_Salaam (UTC+3)
  return tzDate.getUTCHours() * 60 + tzDate.getUTCMinutes();
}

export function parseTimeTokenToMinutes(token: string): number | null {
  const cleaned = String(token || '').trim().toUpperCase().replace(/\./g, ':');
  const match = cleaned.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!match) return null;
  let hour = parseInt(match[1], 10);
  const minute = parseInt(match[2] || '0', 10);
  const meridiem = match[3] ? match[3].toUpperCase() : '';
  if (isNaN(hour) || isNaN(minute) || minute < 0 || minute > 59 || hour < 0 || hour > 24) {
    return null;
  }
  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;
  if (hour === 24 && minute === 0) return 24 * 60;
  if (hour >= 24) return null;
  return hour * 60 + minute;
}

export function evaluateOperatingHoursStatus(
  rawHours?: string,
  flags?: { isOpen?: any; isClosed?: any; openTime?: string; closeTime?: string; status?: string },
  nowMs?: number
): { isOpen: boolean; hoursLabel?: string } {
  const combinedHours =
    String(rawHours || '').trim() ||
    (flags?.openTime && flags?.closeTime ? `${flags.openTime} - ${flags.closeTime}` : '');
  const cleanHours = combinedHours.replace(/\s+/g, ' ').trim();
  const statusStr = String(flags?.status || '').trim().toLowerCase();

  if (
    flags?.isOpen === false ||
    flags?.isClosed === true ||
    statusStr === 'closed' ||
    statusStr === 'offline' ||
    statusStr === 'unavailable'
  ) {
    return { isOpen: false, hoursLabel: cleanHours || undefined };
  }

  if (!cleanHours) {
    return { isOpen: true };
  }

  if (/\b(24\s*h|24\s*hours?|24\/7|masaa\s*24|always\s*open)\b/i.test(cleanHours)) {
    return { isOpen: true, hoursLabel: '24/7' };
  }

  if (/^(closed|imefungwa)$/i.test(cleanHours)) {
    return { isOpen: false };
  }

  const rangeMatch = cleanHours.match(
    /(\d{1,2}(?:[:.]\d{2})?\s*(?:AM|PM)?)\s*(?:-|–|—|\bto\b|\bhadi\b|\bmpaka\b)\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:AM|PM)?)/i
  );
  if (rangeMatch) {
    const startMins = parseTimeTokenToMinutes(rangeMatch[1]);
    const endMins = parseTimeTokenToMinutes(rangeMatch[2]);
    if (startMins !== null && endMins !== null) {
      if (startMins === endMins) {
        return { isOpen: true, hoursLabel: cleanHours };
      }
      const nowMins = getTanzaniaNowMinutes(nowMs);
      const isOpenNow =
        endMins > startMins
          ? nowMins >= startMins && nowMins < endMins
          : nowMins >= startMins || nowMins < endMins;
      return { isOpen: isOpenNow, hoursLabel: cleanHours };
    }
  }

  return { isOpen: true, hoursLabel: cleanHours };
}

export function parseSwahiliNumberExpression(rawText: string): number {
  const s = String(rawText || '').toLowerCase();
  const unitMap: Record<string, number> = {
    moja: 1, mosi: 1, mbili: 2, tatu: 3, nne: 4, tano: 5, sita: 6, saba: 7, nane: 8, tisa: 9,
    kumi: 10, ishirini: 20, thelathini: 30, arobaini: 40, hamsini: 50, sitini: 60, sabini: 70, themanini: 80, tisini: 90, mia: 100,
  };
  const digitAmtMatch = s.match(/(?:tzs|tsh|sh|pesa)?\s*(\d[\d,.\s]{2,10})\b/);
  if (digitAmtMatch) {
    const num = parseInt(digitAmtMatch[1].replace(/\D/g, ''), 10);
    if (Number.isFinite(num) && num >= 100) return num;
  }
  const elfuMatch = s.match(/elfu\s+(mia\s+(?:moja|mbili|tatu|nne|tano)|[a-z]+)/i);
  if (elfuMatch) {
    const phrase = elfuMatch[1].trim();
    if (phrase.startsWith('mia')) {
      const subWord = phrase.split(/\s+/)[1] || 'moja';
      return (unitMap[subWord] || 1) * 100000;
    }
    const val = unitMap[phrase];
    if (val) return val * 1000;
  }
  const lakiMatch = s.match(/laki\s+([a-z]+)/i);
  if (lakiMatch && unitMap[lakiMatch[1]]) {
    return unitMap[lakiMatch[1]] * 100000;
  }
  const milMatch = s.match(/milioni\s+([a-z]+)/i);
  if (milMatch && unitMap[milMatch[1]]) {
    return unitMap[milMatch[1]] * 1000000;
  }
  if (/\belfu\b/i.test(s)) return 1000;
  if (/\blaki\b/i.test(s)) return 100000;
  return 0;
}

export function parseSwahiliVoicePaymentIntent(transcript: string): SwahiliVoiceIntent | null {
  const text = String(transcript || '').trim();
  if (!text) return null;
  const lower = text.toLowerCase();

  if (/\b(luku|tanesco|umeme|tokeni)\b/i.test(lower)) {
    const meterMatch = text.match(/(?:mita|meter|namba|akaunti|acc)?\s*[:#]?\s*(\d{7,15})\b/i);
    const strippedForAmt = meterMatch ? text.replace(meterMatch[0], ' ') : text;
    const amt = parseSwahiliNumberExpression(strippedForAmt) || 5000;
    if (meterMatch?.[1]) {
      return { kind: 'bill_luku', meter: meterMatch[1], amount: amt };
    }
  }

  if (/\b(tuma|mlipe|lipa|send|transfer|peleka)\b/i.test(lower)) {
    const handleMatch = text.match(/@[a-zA-Z0-9_.-]{2,32}/);
    const walletMatch = text.match(/\bPP\d{6,}\b/i);
    const phoneMatch = text.match(/(?:\+?255|0)[67]\d[\d\s-]{7,10}/);
    const target = handleMatch?.[0] || walletMatch?.[0] || (phoneMatch?.[0] ? phoneMatch[0].replace(/[\s-]+/g, '') : '');
    if (target) {
      const textWithoutTarget = text.replace(handleMatch?.[0] || walletMatch?.[0] || phoneMatch?.[0] || '', ' ');
      const amt = parseSwahiliNumberExpression(textWithoutTarget);
      if (amt >= 100) {
        return { kind: 'send_p2p', target, amount: amt };
      }
    }
  }

  if (/\b(kutoka|toka|from)\b.+\b(kwenda|hadi|kuelekea|to)\b/i.test(lower) && /\b(boda|bajaji|taxi|teksi|usafiri|gari)\b/i.test(lower)) {
    return { kind: 'taxi', routeText: text };
  }

  return null;
}

import type { HeroMood } from '../../lib/heroMascotEvents';

export interface DirectNavTarget {
  route?: string;
  event?: string;
  mood: HeroMood;
  label: string;
}

export function resolveServiceRoute(serviceId: string): DirectNavTarget | null {
  switch (String(serviceId || '').trim().toLowerCase()) {
    case 'home':
      return { route: '/', mood: 'welcome', label: 'Mwanzo' };
    case 'taxi':
    case 'ride':
    case 'boda':
    case 'bajaji':
      return { route: '/taxi', mood: 'papo_ride', label: 'PapoRide' };
    case 'daladala':
      return { route: '/daladala', mood: 'papo_daladala', label: 'PapoDaladala' };
    case 'food':
    case 'chakula':
      return { route: '/service/chakula', mood: 'papo_food', label: 'PapoFood' };
    case 'mart':
    case 'sokoni':
      return { route: '/service/sokoni', mood: 'papo_mart', label: 'PapoMart' };
    case 'parcel':
    case 'send':
    case 'vifurushi':
      return { route: '/service/vifurushi', mood: 'papo_send', label: 'PapoSend' };
    case 'med':
    case 'dawa':
      return { route: '/service/dawa', mood: 'papo_med', label: 'PapoMed' };
    case 'stay':
    case 'hoteli':
      return { route: '/service/hoteli', mood: 'papo_stay', label: 'PapoStay' };
    case 'fix':
    case 'fundi':
      return { route: '/service/fundi', mood: 'papo_fix', label: 'PapoFix' };
    case 'mall':
    case 'maduka':
      return { route: '/service/maduka', mood: 'papo_mall', label: 'PapoMall' };
    case 'print':
      return { route: '/print', mood: 'papo_print', label: 'PapoPrint' };
    case 'events':
    case 'ticket':
    case 'matukio':
      return { route: '/events', mood: 'papo_ticket', label: 'PapoTicket' };
    case 'car_rental':
    case 'rent':
      return { route: '/car-rental', mood: 'papo_rent', label: 'PapoRent' };
    case 'papopay':
    case 'pay':
    case 'wallet':
      return { route: '/papopay', mood: 'papo_pay', label: 'PapoPay' };
    case 'orders':
      return { route: '/my-orders', mood: 'papo_food', label: 'Oda Zangu' };
    case 'checkout':
    case 'cart':
      return { route: '/checkout', mood: 'papo_pay', label: 'Kikapu & Malipo' };
    case 'chat':
      return { route: '/chat', mood: 'talking', label: 'Ujumbe' };
    case 'notifications':
      return { route: '/notifications', mood: 'welcome', label: 'Taarifa' };
    case 'profile':
      return { route: '/profile', mood: 'welcome', label: 'Wasifu' };
    case 'wakala':
      return { route: '/wakala', mood: 'papo_pay', label: 'Wakala' };
    case 'papo3d':
      return { event: 'open_supersplat_modal', mood: 'papo_3d', label: 'Papo3D' };
    case 'papomap':
      return { event: 'open_papomap_modal', route: '/', mood: 'papo_map', label: 'PapoMap' };
    default:
      return null;
  }
}

export function matchDirectNavCommand(rawText: string): DirectNavTarget | null {
  const clean = rawText.trim().toLowerCase();
  const words = clean.split(/\s+/).filter(Boolean);
  const hasNavVerb = /(fungua|nenda|niende|peleka|onyesha|ingia|open|go to|leta|nipeleke)\b/.test(clean);
  if (!hasNavVerb && words.length > 4) return null;

  if (clean.includes('papopay') || (hasNavVerb && (clean.includes('malipo') || clean.includes('wallet')))) {
    return resolveServiceRoute('papopay');
  }
  if (
    !/\b(weka|ongeza|tia|add|futa|toa|ondoa|nina|soma|angalia|badili|punguza|idadi|clear|remove|empty)\b/.test(clean) &&
    (clean.includes('kikapu') || clean.includes('checkout') || clean.includes('cart'))
  ) {
    return resolveServiceRoute('checkout');
  }
  if (
    !/\b(ghairi|futa|cancel|sitisha|acha)\b/.test(clean) &&
    (clean.includes('paporide') ||
      (hasNavVerb && (clean.includes('teksi') || clean.includes('taxi') || clean.includes('usafiri') || clean.includes('boda') || clean.includes('bajaji'))))
  ) {
    return resolveServiceRoute('taxi');
  }
  if (clean.includes('daladala')) {
    return resolveServiceRoute('daladala');
  }
  if (clean.includes('papofood') || (hasNavVerb && (clean.includes('chakula') || clean.includes('mgahawa')))) {
    return resolveServiceRoute('food');
  }
  if (clean.includes('papomart') || (hasNavVerb && clean.includes('sokoni'))) {
    return resolveServiceRoute('mart');
  }
  if (clean.includes('paposend') || (hasNavVerb && clean.includes('kifurushi'))) {
    return resolveServiceRoute('parcel');
  }
  if (clean.includes('papomed') || (hasNavVerb && clean.includes('dawa'))) {
    return resolveServiceRoute('med');
  }
  if (clean.includes('papostay') || (hasNavVerb && clean.includes('hoteli'))) {
    return resolveServiceRoute('stay');
  }
  if (clean.includes('papofix') || (hasNavVerb && clean.includes('fundi'))) {
    return resolveServiceRoute('fix');
  }
  if (clean.includes('papomall') || (hasNavVerb && clean.includes('maduka'))) {
    return resolveServiceRoute('mall');
  }
  if (clean.includes('papoprint') || (hasNavVerb && (clean.includes('print') || clean.includes('chapa')))) {
    return resolveServiceRoute('print');
  }
  if (clean.includes('papoticket') || (hasNavVerb && (clean.includes('tiketi') || clean.includes('matukio') || clean.includes('event')))) {
    return resolveServiceRoute('events');
  }
  if (clean.includes('paporent') || (hasNavVerb && (clean.includes('kodi gari') || clean.includes('rental')))) {
    return resolveServiceRoute('car_rental');
  }
  if (clean.includes('oda zangu') || clean.includes('maagizo yangu') || clean.includes('orders')) {
    return resolveServiceRoute('orders');
  }
  if (hasNavVerb && (clean.includes('ujumbe') || clean.includes('meseji') || clean.includes('chat'))) {
    return resolveServiceRoute('chat');
  }
  if (hasNavVerb && (clean.includes('taarifa') || clean.includes('notification'))) {
    return resolveServiceRoute('notifications');
  }
  if (hasNavVerb && (clean.includes('wasifu') || clean.includes('profile') || clean.includes('akaunti'))) {
    return resolveServiceRoute('profile');
  }
  if (hasNavVerb && clean.includes('wakala')) {
    return resolveServiceRoute('wakala');
  }
  if (clean.includes('papo3d') || clean.includes('3d splat')) {
    return resolveServiceRoute('papo3d');
  }
  if (clean.includes('papomap') || (hasNavVerb && clean.includes('ramani'))) {
    return resolveServiceRoute('papomap');
  }
  if (hasNavVerb && (clean.includes('mwanzo') || clean.includes('nyumbani') || clean.includes('home'))) {
    return resolveServiceRoute('home');
  }
  return null;
}

export interface CompressedImageResult {
  previewUrl: string;
  base64: string;
  mimeType: string;
}

export function compressImageForMaya(file: File): Promise<CompressedImageResult> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Tafadhali chagua picha halisi (JPG, PNG au WebP).'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Imeshindikana kusoma picha hii.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imeshindikana kufungua picha hii.'));
      img.onload = () => {
        const maxDim = 1024;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Imeshindikana kusoma picha hii.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.82);
        const base64Part = compressedDataUrl.split(',')[1] || '';
        if (base64Part.length > 3.8 * 1024 * 1024) {
          reject(new Error('Picha ni kubwa sana. Chagua picha ndogo zaidi.'));
          return;
        }
        resolve({
          previewUrl: compressedDataUrl,
          base64: base64Part,
          mimeType: 'image/jpeg',
        });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

import type { HeroMood } from '../../lib/heroMascotEvents';

export interface DirectNavTarget {
  route?: string;
  event?: string;
  mood: HeroMood;
  label: string;
}

export function matchDirectNavCommand(rawText: string): DirectNavTarget | null {
  const clean = rawText.trim().toLowerCase();
  const words = clean.split(/\s+/).filter(Boolean);
  const hasNavVerb = /(fungua|nenda|niende|peleka|onyesha|ingia|open|go to)\b/.test(clean);
  if (!hasNavVerb && words.length > 4) return null;

  if (clean.includes('papopay') || clean.includes('malipo') || clean.includes('wallet')) {
    return { route: '/papopay', mood: 'papo_pay', label: 'PapoPay' };
  }
  if (
    clean.includes('paporide') ||
    (hasNavVerb && (clean.includes('teksi') || clean.includes('taxi') || clean.includes('usafiri')))
  ) {
    return { route: '/taxi', mood: 'papo_ride', label: 'PapoRide' };
  }
  if (clean.includes('daladala')) {
    return { route: '/daladala', mood: 'papo_daladala', label: 'PapoDaladala' };
  }
  if (clean.includes('papofood') || (hasNavVerb && (clean.includes('chakula') || clean.includes('mgahawa')))) {
    return { route: '/service/chakula', mood: 'papo_food', label: 'PapoFood' };
  }
  if (clean.includes('papomart') || (hasNavVerb && clean.includes('sokoni'))) {
    return { route: '/service/sokoni', mood: 'papo_mart', label: 'PapoMart' };
  }
  if (clean.includes('paposend') || (hasNavVerb && clean.includes('kifurushi'))) {
    return { route: '/service/vifurushi', mood: 'papo_send', label: 'PapoSend' };
  }
  if (clean.includes('papomed') || (hasNavVerb && clean.includes('dawa'))) {
    return { route: '/service/dawa', mood: 'papo_med', label: 'PapoMed' };
  }
  if (clean.includes('papostay') || (hasNavVerb && clean.includes('hoteli'))) {
    return { route: '/service/hoteli', mood: 'papo_stay', label: 'PapoStay' };
  }
  if (clean.includes('papofix') || (hasNavVerb && clean.includes('fundi'))) {
    return { route: '/service/fundi', mood: 'papo_fix', label: 'PapoFix' };
  }
  if (clean.includes('papomall') || (hasNavVerb && clean.includes('maduka'))) {
    return { route: '/service/maduka', mood: 'papo_mall', label: 'PapoMall' };
  }
  if (clean.includes('oda zangu') || clean.includes('maagizo yangu') || clean.includes('orders')) {
    return { route: '/my-orders', mood: 'papo_food', label: 'Oda Zangu' };
  }
  if (clean.includes('papo3d') || clean.includes('3d splat')) {
    return { event: 'open_supersplat_modal', mood: 'papo_3d', label: 'Papo3D' };
  }
  if (clean.includes('papomap') || (hasNavVerb && clean.includes('ramani'))) {
    return { event: 'open_papomap_modal', route: '/', mood: 'papo_map', label: 'PapoMap' };
  }
  if (hasNavVerb && (clean.includes('mwanzo') || clean.includes('nyumbani') || clean.includes('home'))) {
    return { route: '/', mood: 'welcome', label: 'Mwanzo' };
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

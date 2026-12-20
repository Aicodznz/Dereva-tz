/**
 * Shared public image URL resolver and branded Papo Hapo WhatsApp fallback
 * assets (replaces unrelated external stock photography URLs).
 */
export function resolvePublicImageUrl(rawUrl?: string): string {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  if (url.startsWith('https://') || url.startsWith('http://') || url.startsWith('data:image/')) {
    return url;
  }
  if (url.startsWith('/')) {
    const base = (process.env.APP_PUBLIC_URL || 'https://dereva-tz.onrender.com').replace(/\/+$/, '');
    return `${base}${url}`;
  }
  return '';
}

export function getDefaultBrandImageUrl(variant: 'badge' | 'icon' | 'logo' = 'badge'): string {
  if (variant === 'logo') {
    return resolvePublicImageUrl('/brand/logo-full.png');
  }
  if (variant === 'icon') {
    return resolvePublicImageUrl('/brand/icon-512.png');
  }
  return resolvePublicImageUrl('/brand/whatsapp-badge.png');
}

export const PAPO_BRAND_CARD_IMAGE = getDefaultBrandImageUrl('badge');
export const PAPO_BRAND_ICON_IMAGE = getDefaultBrandImageUrl('icon');

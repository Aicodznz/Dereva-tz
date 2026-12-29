/**
 * Pure formatting and visual fallback helpers for CustomerDashboard.
 * Prevents raw underscore codes (e.g. BUS_TICKET) and misleading stock photo fallbacks.
 */

const CATEGORY_LABELS_SW: Record<string, string> = {
  restaurant: 'Mgahawa',
  food: 'Chakula',
  chakula: 'Chakula',
  grocery: 'Sokoni',
  sokoni: 'Sokoni',
  pharmacy: 'Duka la Dawa',
  dawa: 'Dawa',
  hotel: 'Hoteli',
  hoteli: 'Hoteli',
  salon: 'Saluni',
  saluni: 'Saluni',
  handyman: 'Mafundi',
  home_services: 'Mafundi',
  fundi: 'Mafundi',
  bus_ticket: 'Tiketi ya Basi',
  car_rental: 'Kukodi Gari',
  car_sale: 'Magari',
  taxi: 'Usafiri',
  teksi: 'Usafiri',
  daladala: 'Daladala',
  parcel: 'Vifurushi',
  vifurushi: 'Vifurushi',
  ecommerce: 'Duka',
  maduka: 'Maduka',
  stationery: 'Print & Nyaraka',
  print: 'Print & Nyaraka',
  events: 'Matukio',
  matukio: 'Matukio',
  papopay: 'PapoPay',
  supersplat: 'Papo3D',
};

const CATEGORY_LABELS_EN: Record<string, string> = {
  restaurant: 'Restaurant',
  food: 'Food',
  chakula: 'Food',
  grocery: 'Grocery',
  sokoni: 'Grocery',
  pharmacy: 'Pharmacy',
  dawa: 'Pharmacy',
  hotel: 'Hotel',
  hoteli: 'Hotel',
  salon: 'Salon',
  saluni: 'Salon',
  handyman: 'Handyman',
  home_services: 'Home Services',
  fundi: 'Handyman',
  bus_ticket: 'Bus Ticket',
  car_rental: 'Car Rental',
  car_sale: 'Vehicles',
  taxi: 'Rides',
  teksi: 'Rides',
  daladala: 'Daladala',
  parcel: 'Parcel',
  vifurushi: 'Parcel',
  ecommerce: 'Store',
  maduka: 'Store',
  stationery: 'Print',
  print: 'Print',
  events: 'Events',
  matukio: 'Events',
  papopay: 'PapoPay',
  supersplat: 'Papo3D',
};

export function formatCategoryLabel(category?: string, language: string = 'sw'): string {
  if (!category) return '';
  const key = category.trim().toLowerCase();
  const dict = language === 'en' ? CATEGORY_LABELS_EN : CATEGORY_LABELS_SW;
  if (dict[key]) return dict[key];
  return key
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatVendorTitle(name?: string): string {
  const clean = (name || '').trim();
  if (!clean) return 'Duka';
  // Only normalize shouting all-caps strings longer than 4 characters
  if (clean.length > 4 && clean === clean.toUpperCase()) {
    return clean
      .toLowerCase()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return clean;
}

export function formatDistanceLabel(
  distanceKm: number,
  hasLocation: boolean,
  veryCloseText: string
): string {
  if (!hasLocation || !Number.isFinite(distanceKm) || distanceKm >= 999) {
    return '';
  }
  if (distanceKm < 0.5) {
    return veryCloseText;
  }
  if (distanceKm < 1) {
    return `${Math.round(distanceKm * 1000)} m`;
  }
  return `${distanceKm.toFixed(1)} km`;
}

export interface CategoryVisualStyle {
  coverGradient: string;
  softBg: string;
  accentText: string;
}

export function getCategoryVisualStyle(category?: string): CategoryVisualStyle {
  const key = (category || '').trim().toLowerCase();
  switch (key) {
    case 'restaurant':
    case 'food':
    case 'chakula':
      return {
        coverGradient: 'from-rose-500/90 via-orange-500/90 to-amber-500/90',
        softBg: 'bg-rose-50 dark:bg-rose-500/15',
        accentText: 'text-rose-600 dark:text-rose-400',
      };
    case 'grocery':
    case 'sokoni':
      return {
        coverGradient: 'from-emerald-500/90 via-teal-500/90 to-cyan-600/90',
        softBg: 'bg-emerald-50 dark:bg-emerald-500/15',
        accentText: 'text-emerald-600 dark:text-emerald-400',
      };
    case 'pharmacy':
    case 'dawa':
      return {
        coverGradient: 'from-sky-500/90 via-blue-500/90 to-indigo-600/90',
        softBg: 'bg-sky-50 dark:bg-sky-500/15',
        accentText: 'text-sky-600 dark:text-sky-400',
      };
    case 'hotel':
    case 'hoteli':
      return {
        coverGradient: 'from-indigo-500/90 via-violet-500/90 to-purple-600/90',
        softBg: 'bg-indigo-50 dark:bg-indigo-500/15',
        accentText: 'text-indigo-600 dark:text-indigo-400',
      };
    case 'daladala':
      return {
        coverGradient: 'from-sky-500/90 via-cyan-600/90 to-sky-700/90',
        softBg: 'bg-sky-50 dark:bg-sky-500/15',
        accentText: 'text-sky-600 dark:text-sky-400',
      };
    case 'bus_ticket':
      return {
        coverGradient: 'from-blue-600/90 via-indigo-600/90 to-blue-700/90',
        softBg: 'bg-blue-50 dark:bg-blue-500/15',
        accentText: 'text-blue-600 dark:text-blue-400',
      };
    case 'taxi':
    case 'teksi':
    case 'car_rental':
      return {
        coverGradient: 'from-amber-500/90 via-orange-500/90 to-amber-600/90',
        softBg: 'bg-amber-50 dark:bg-amber-500/15',
        accentText: 'text-amber-600 dark:text-amber-400',
      };
    case 'salon':
    case 'saluni':
      return {
        coverGradient: 'from-pink-500/90 via-rose-500/90 to-fuchsia-500/90',
        softBg: 'bg-pink-50 dark:bg-pink-500/15',
        accentText: 'text-pink-600 dark:text-pink-400',
      };
    case 'parcel':
    case 'vifurushi':
      return {
        coverGradient: 'from-orange-500/90 via-amber-500/90 to-orange-600/90',
        softBg: 'bg-orange-50 dark:bg-orange-500/15',
        accentText: 'text-orange-600 dark:text-orange-400',
      };
    case 'handyman':
    case 'home_services':
    case 'fundi':
      return {
        coverGradient: 'from-slate-600/90 via-neutral-700/90 to-zinc-800/90',
        softBg: 'bg-slate-100 dark:bg-slate-500/15',
        accentText: 'text-slate-700 dark:text-slate-300',
      };
    case 'papopay':
      return {
        coverGradient: 'from-teal-500/90 via-emerald-600/90 to-teal-700/90',
        softBg: 'bg-teal-50 dark:bg-teal-500/15',
        accentText: 'text-teal-600 dark:text-teal-400',
      };
    case 'events':
    case 'matukio':
      return {
        coverGradient: 'from-orange-500/90 via-red-500/90 to-rose-600/90',
        softBg: 'bg-orange-50 dark:bg-orange-500/15',
        accentText: 'text-orange-600 dark:text-orange-400',
      };
    case 'ecommerce':
    case 'maduka':
    case 'supersplat':
      return {
        coverGradient: 'from-purple-500/90 via-violet-600/90 to-indigo-600/90',
        softBg: 'bg-purple-50 dark:bg-purple-500/15',
        accentText: 'text-purple-600 dark:text-purple-400',
      };
    case 'map':
    case 'ramani':
      return {
        coverGradient: 'from-rose-500/90 via-red-500/90 to-orange-600/90',
        softBg: 'bg-rose-50 dark:bg-rose-500/15',
        accentText: 'text-rose-600 dark:text-rose-400',
      };
    default:
      return {
        coverGradient: 'from-neutral-600/90 via-neutral-700/90 to-neutral-800/90',
        softBg: 'bg-neutral-100 dark:bg-white/10',
        accentText: 'text-neutral-700 dark:text-neutral-300',
      };
  }
}

export function getVendorInitials(name?: string): string {
  const words = (name || 'D')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
}

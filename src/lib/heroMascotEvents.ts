export type HeroMood =
  | 'welcome'
  | 'idle'
  | 'payment_success'
  | 'payment_failed'
  | 'papo_ride'
  | 'papo_daladala'
  | 'papo_pay'
  | 'papo_food'
  | 'papo_mart'
  | 'papo_send'
  | 'papo_med'
  | 'papo_style'
  | 'papo_fix'
  | 'papo_stay'
  | 'papo_print'
  | 'papo_ticket'
  | 'papo_bus'
  | 'papo_rent'
  | 'papo_mall'
  | 'papo_3d'
  | 'papo_map'
  | 'celebration'
  | 'sleeping'
  | 'thinking'
  | 'talking'
  | 'goodbye';

export interface HeroMoodEventDetail {
  mood: HeroMood;
  message?: string;
  durationMs?: number;
}

export function emitHeroMood(mood: HeroMood, message?: string, durationMs?: number) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<HeroMoodEventDetail>('papo_hero_state', {
      detail: { mood, message, durationMs },
    })
  );
}

export function getServiceMoodFromPath(pathname: string): HeroMood | null {
  const path = pathname.toLowerCase();
  if (path.startsWith('/taxi') || path.startsWith('/service/teksi') || path.startsWith('/services/teksi')) {
    return 'papo_ride';
  }
  if (path.startsWith('/daladala') || path.startsWith('/service/daladala') || path.startsWith('/services/daladala')) {
    return 'papo_daladala';
  }
  if (
    path.startsWith('/papopay') ||
    path.startsWith('/service/papopay') ||
    path.startsWith('/services/papopay') ||
    path.startsWith('/pay')
  ) {
    return 'papo_pay';
  }
  if (
    path.startsWith('/service/chakula') ||
    path.startsWith('/services/chakula') ||
    path.startsWith('/vendor/') ||
    path.startsWith('/table/') ||
    path.startsWith('/product/')
  ) {
    return 'papo_food';
  }
  if (path.startsWith('/service/sokoni') || path.startsWith('/services/sokoni')) {
    return 'papo_mart';
  }
  if (
    path.startsWith('/service/vifurushi') ||
    path.startsWith('/services/vifurushi') ||
    path.startsWith('/parcel-request') ||
    path.startsWith('/parcel/history')
  ) {
    return 'papo_send';
  }
  if (path.startsWith('/service/dawa') || path.startsWith('/services/dawa')) {
    return 'papo_med';
  }
  if (path.startsWith('/service/saluni') || path.startsWith('/services/saluni')) {
    return 'papo_style';
  }
  if (path.startsWith('/service/fundi') || path.startsWith('/services/fundi')) {
    return 'papo_fix';
  }
  if (path.startsWith('/service/hoteli') || path.startsWith('/services/hoteli')) {
    return 'papo_stay';
  }
  if (path.startsWith('/print') || path.startsWith('/service/print') || path.startsWith('/services/print')) {
    return 'papo_print';
  }
  if (
    path.startsWith('/events') ||
    path.startsWith('/service/matukio') ||
    path.startsWith('/services/matukio')
  ) {
    return 'papo_ticket';
  }
  if (path.startsWith('/service/bus_ticket') || path.startsWith('/services/bus_ticket')) {
    return 'papo_bus';
  }
  if (
    path.startsWith('/car-rental') ||
    path.startsWith('/service/car_rental') ||
    path.startsWith('/services/car_rental')
  ) {
    return 'papo_rent';
  }
  if (
    path.startsWith('/service/maduka') ||
    path.startsWith('/services/maduka') ||
    path.startsWith('/service/all-stores')
  ) {
    return 'papo_mall';
  }
  return null;
}

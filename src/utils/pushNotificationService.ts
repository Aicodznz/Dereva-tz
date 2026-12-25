// Push Notification Service for Papo Hapo & PapoPay
// Implements all 9 Native Notification Types:
// 1. 🔔 Lock Screen (Inaonekana simu ikiwa imefungwa)
// 2. 📱 Notification Banner (Ujumbe unajitokeza juu ya skrini)
// 3. 📥 Notification Panel (Inaonekana ukishusha sehemu ya juu ya simu)
// 4. 🔴 App Badge (Alama ya idadi kwenye icon ya app)
// 5. 🖼️ Rich Notification (Huonyesha picha, thumbnail ya risiti/video/mtumaji)
// 6. ⚡ Action Notification (Vitufe kama Jibu, Angalia, Kubali au Kataa)
// 7. 📚 Grouped Notification (Hukusanya taarifa nyingi ili panel isijazwe)
// 8. 🤫 Silent Notification (Haina sauti wala banner, inajaza panel kimyakimya)
// 9. ⏳ Progress Notification (Maendeleo ya kazi kama kutuma pesa au kupakua faili)

export type NotificationTypeKey = 
  | 'lock_screen'
  | 'banner'
  | 'panel'
  | 'badge'
  | 'rich'
  | 'action'
  | 'grouped'
  | 'silent'
  | 'progress';

export type PaymentNotificationKind =
  | 'deposit'
  | 'withdraw'
  | 'direct_deposit'
  | 'bill'
  | 'merchant'
  | 'commission';

export interface PaymentNotificationParams {
  kind: PaymentNotificationKind;
  amount: number;
  netAmount?: number;
  fee?: number;
  commission?: number;
  customerName?: string;
  customerPhone?: string;
  methodLabel?: string;
  serviceLabel?: string;
  reference?: string;
  businessName?: string;
  url?: string;
}

export const NOTIFICATION_BANNERS = {
  deposit: '/brand/notif-deposit.jpg',
  withdraw: '/brand/notif-withdraw.jpg',
  payment: '/brand/notif-payment.jpg',
} as const;

export function formatNotificationCustomerName(rawName?: string, rawPhone?: string): string {
  const clean = String(rawName || '').trim();
  const lower = clean.toLowerCase();
  const isGeneric =
    !clean ||
    lower === 'mteja wa papopay' ||
    lower === 'mteja' ||
    lower === 'papopay' ||
    lower === 'papopay wallet' ||
    lower === 'customer' ||
    /^mteja\s*\(?\+?\d/.test(lower);
  if (!isGeneric) return clean;
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length >= 3) {
    return `Mteja ••• ${digits.slice(-3)}`;
  }
  return 'Mteja';
}

function shortRef(ref?: string): string {
  const s = String(ref || '').trim();
  if (!s) return '';
  return s.length > 14 ? `#${s.slice(-8).toUpperCase()}` : `#${s.replace(/^#+/, '').toUpperCase()}`;
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  image?: string;
  tag?: string;
  data?: Record<string, any>;
  actions?: Array<{ action: string; title: string; icon?: string }>;
  vibrate?: number[];
  silent?: boolean;
  requireInteraction?: boolean;
  renotify?: boolean;
  badgeCount?: number;
  timestamp?: number;
}

export interface ActionClickEvent {
  action: string;
  tag?: string;
  title?: string;
  data?: Record<string, any>;
}

class PushNotificationService {
  private listeners: Set<(event: ActionClickEvent) => void> = new Set();
  private defaultIcon = '/brand/app-icon.png';
  private defaultBadge = '/brand/whatsapp-badge.png';

  constructor() {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data?.type === 'PUSH_NOTIFICATION_ACTION') {
          const actionEvent: ActionClickEvent = {
            action: event.data.action || 'click',
            tag: event.data.tag,
            title: event.data.title,
            data: event.data.data,
          };
          this.notifyActionListeners(actionEvent);
        }
      });
    }
  }

  // 1. Browser Support Checks
  public isSupported(): boolean {
    return typeof window !== 'undefined' && 'Notification' in window;
  }

  public isServiceWorkerSupported(): boolean {
    return typeof window !== 'undefined' && 'serviceWorker' in navigator;
  }

  public isBadgingSupported(): boolean {
    return typeof navigator !== 'undefined' && 'setAppBadge' in navigator;
  }

  public getPermission(): NotificationPermission {
    if (!this.isSupported()) return 'denied';
    return Notification.permission;
  }

  // 2. Request System Permission
  public async requestPermission(): Promise<NotificationPermission> {
    if (!this.isSupported()) return 'denied';
    try {
      const permission = await Notification.requestPermission();
      return permission;
    } catch (e) {
      console.warn('[PushNotificationService] Failed to request permission:', e);
      return 'denied';
    }
  }

  // 3. Get or Ensure Service Worker Registration
  public async getRegistration(): Promise<ServiceWorkerRegistration | null> {
    if (!this.isServiceWorkerSupported()) return null;
    try {
      const reg = await navigator.serviceWorker.ready;
      return reg;
    } catch {
      try {
        const regs = await navigator.serviceWorker.getRegistrations();
        return regs[0] || null;
      } catch {
        return null;
      }
    }
  }

  // 4. Subscribe to Action Click Events (from Action Notification buttons)
  public onAction(callback: (event: ActionClickEvent) => void): () => void {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  private notifyActionListeners(event: ActionClickEvent) {
    this.listeners.forEach((fn) => {
      try {
        fn(event);
      } catch (err) {
        console.error('[PushNotificationService] Action listener error:', err);
      }
    });
  }

  // ==========================================
  // Core Dispatcher
  // ==========================================
  public async sendNotification(payload: PushNotificationPayload): Promise<boolean> {
    if (!this.isSupported()) {
      console.warn('[PushNotificationService] Notifications are not supported in this environment');
      return false;
    }

    if (Notification.permission !== 'granted') {
      const perm = await this.requestPermission();
      if (perm !== 'granted') return false;
    }

    const title = payload.title;
    const options: NotificationOptions & {
      image?: string;
      actions?: any[];
      vibrate?: number[];
      renotify?: boolean;
      timestamp?: number;
    } = {
      body: payload.body,
      icon: payload.icon || this.defaultIcon,
      badge: payload.badge || this.defaultBadge,
      image: payload.image || undefined,
      tag: payload.tag || undefined,
      dir: 'auto',
      timestamp: payload.timestamp ?? Date.now(),
      data: payload.data || { url: window.location.pathname },
      vibrate: payload.vibrate !== undefined ? payload.vibrate : [160, 80, 160],
      silent: Boolean(payload.silent),
      requireInteraction: Boolean(payload.requireInteraction),
      renotify: Boolean(payload.renotify),
    };

    // Actions require serviceWorker showNotification
    if (payload.actions && payload.actions.length > 0) {
      (options as any).actions = payload.actions;
    }

    // Try Service Worker registration first (supports full Actions, Rich Media & Badging)
    const swReg = await this.getRegistration();
    if (swReg && 'showNotification' in swReg) {
      try {
        await swReg.showNotification(title, options);
        if (typeof payload.badgeCount === 'number') {
          await this.setAppBadge(payload.badgeCount);
        }
        return true;
      } catch (err) {
        console.warn('[PushNotificationService] SW showNotification failed, trying fallback:', err);
      }
    }

    // Fallback: Standard window Notification constructor
    try {
      const notif = new Notification(title, {
        body: options.body,
        icon: options.icon,
        badge: options.badge,
        tag: options.tag,
        data: options.data,
        silent: options.silent,
      });

      notif.onclick = () => {
        window.focus();
        notif.close();
        this.notifyActionListeners({
          action: 'click',
          tag: payload.tag,
          title: payload.title,
          data: payload.data,
        });
      };

      if (typeof payload.badgeCount === 'number') {
        this.setAppBadge(payload.badgeCount);
      }
      return true;
    } catch (fallbackErr) {
      console.error('[PushNotificationService] Window Notification failed:', fallbackErr);
      return false;
    }
  }

  // ==========================================
  // 1. 🔔 LOCK SCREEN NOTIFICATION
  // Inaonekana simu ikiwa imefungwa (Lock Screen)
  // ==========================================
  public async showLockScreenNotification(params?: {
    title?: string;
    body?: string;
    amount?: number;
    customerName?: string;
  }): Promise<boolean> {
    const cust = formatNotificationCustomerName(params?.customerName);
    const title = params?.title || '✨ PapoPay • Muamala Umeidhinishwa';
    const body = params?.body || (params?.amount
      ? `✅ TZS ${params.amount.toLocaleString()} • 👤 ${cust}\n🛡️ Face ID + PIN  •  Bofya kufungua risiti`
      : '🛡️ Uthibitisho wa uso na PIN umefaulu.\n✨ Salio lako limelindwa kikamilifu.');

    return this.sendNotification({
      title,
      body,
      image: NOTIFICATION_BANNERS.payment,
      tag: 'papopay_lockscreen',
      renotify: true,
      requireInteraction: true,
      vibrate: [180, 80, 180],
      actions: [
        { action: 'view_receipt', title: '🧾 Risiti' },
        { action: 'view_txs', title: '📊 Miamala' },
      ],
      data: { url: '/wakala', type: 'lock_screen' },
      badgeCount: 1,
    });
  }

  // ==========================================
  // 2. 📱 NOTIFICATION BANNER
  // Ujumbe unajitokeza juu ya skrini (Heads-Up Banner)
  // ==========================================
  public async showBannerNotification(params?: {
    title?: string;
    body?: string;
  }): Promise<boolean> {
    const title = params?.title || '📱 Papo Hapo: Arifa ya Moja kwa Moja';
    const body = params?.body || 'Dereva wako amewasili kituoni. Tafadhali jitokeze barabarani.';

    return this.sendNotification({
      title,
      body,
      tag: 'papopay_banner',
      renotify: true,
      vibrate: [400, 100, 400],
      requireInteraction: false,
      data: { url: '/taxi', type: 'banner' },
      badgeCount: 2,
    });
  }

  // ==========================================
  // 3. 📥 NOTIFICATION PANEL (TRAY)
  // Inaonekana ukishusha sehemu ya juu ya simu
  // ==========================================
  public async showPanelNotification(params?: {
    title?: string;
    body?: string;
  }): Promise<boolean> {
    const title = params?.title || '📥 PapoPay: Taarifa Imehifadhiwa Kwenye Panel';
    const body = params?.body || 'Risiti yako ya EFD Namba #TZ-8921 imehifadhiwa. Bofya hapa kupakua PDF.';

    return this.sendNotification({
      title,
      body,
      tag: 'papopay_panel_tray',
      vibrate: [200, 100, 200],
      data: { url: '/notifications', type: 'panel' },
    });
  }

  // ==========================================
  // 4. 🔴 APP BADGE
  // Alama ya idadi kwenye icon ya app (Badge API)
  // ==========================================
  public async setAppBadge(count: number): Promise<boolean> {
    try {
      localStorage.setItem('papopay_app_badge_count', count.toString());
      if (typeof navigator !== 'undefined' && 'setAppBadge' in navigator) {
        await (navigator as any).setAppBadge(count);
        return true;
      }
      return false;
    } catch (err) {
      console.warn('[PushNotificationService] Failed to set badge:', err);
      return false;
    }
  }

  public async clearAppBadge(): Promise<boolean> {
    try {
      localStorage.setItem('papopay_app_badge_count', '0');
      if (typeof navigator !== 'undefined' && 'clearAppBadge' in navigator) {
        await (navigator as any).clearAppBadge();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  public getAppBadgeCount(): number {
    if (typeof localStorage === 'undefined') return 0;
    return Number(localStorage.getItem('papopay_app_badge_count')) || 0;
  }

  // ==========================================
  // 5. 🖼️ RICH NOTIFICATION
  // Huonyesha picha kubwa ya kisasa ya fintech
  // ==========================================
  public async showRichNotification(params?: {
    title?: string;
    body?: string;
    image?: string;
    actions?: Array<{ action: string; title: string }>;
    tag?: string;
    url?: string;
  }): Promise<boolean> {
    const title = params?.title || '✨ +TZS 250,000 • Malipo Yamekamilika';
    const body = params?.body || '👤 Baraka Mrema  •  🛡️ Face ID + PIN\n🧾 Risiti ya siri imetumwa WhatsApp';
    const image = params?.image || NOTIFICATION_BANNERS.payment;

    return this.sendNotification({
      title,
      body,
      image,
      tag: params?.tag || 'papopay_rich_receipt',
      renotify: true,
      vibrate: [160, 80, 160],
      actions: params?.actions || [
        { action: 'view_receipt', title: '🧾 Risiti' },
        { action: 'view_txs', title: '📊 Miamala' },
      ],
      data: { url: params?.url || '/wakala', type: 'rich' },
      badgeCount: 3,
    });
  }

  // ==========================================
  // 5B. 💳 MODERN PAYMENT NOTIFICATION (Unified Fintech Alert)
  // Muonekano wa kisasa kwa Cash-In, Cash-Out, Bili, POS & Kamisheni
  // ==========================================
  public async showPaymentNotification(params: PaymentNotificationParams): Promise<boolean> {
    const amtText = Math.max(0, Math.round(Number(params.amount || 0))).toLocaleString();
    const cust = formatNotificationCustomerName(params.customerName, params.customerPhone);
    const ref = shortRef(params.reference);
    const commText =
      typeof params.commission === 'number' && params.commission > 0
        ? `💎 Kamisheni +TZS ${Math.round(params.commission).toLocaleString()}`
        : '';
    const feeText =
      typeof params.fee === 'number' && params.fee > 0
        ? `Ada TZS ${Math.round(params.fee).toLocaleString()}`
        : '';
    const method = params.methodLabel || 'Face ID + PIN';

    let title = '';
    let lines: string[] = [];
    let image: string = NOTIFICATION_BANNERS.payment;
    let tag = 'papopay_tx_alert';
    let url = params.url || '/wakala';
    let requireInteraction = false;
    let actions: Array<{ action: string; title: string }> = [
      { action: 'view_receipt', title: '🧾 Risiti' },
      { action: 'view_txs', title: '📊 Miamala' },
    ];

    if (params.kind === 'deposit') {
      const netLine =
        typeof params.netAmount === 'number' && params.netAmount !== params.amount
          ? `Pochi +TZS ${Math.round(params.netAmount).toLocaleString()}`
          : '';
      title = `✨ +TZS ${amtText} • Pesa Imewekwa`;
      lines = [
        [`👤 ${cust}`, netLine].filter(Boolean).join('  •  '),
        [`🛡️ ${method}`, commText || feeText].filter(Boolean).join('  •  '),
        ['📲 Risiti imetumwa WhatsApp', ref].filter(Boolean).join('  •  '),
      ];
      image = NOTIFICATION_BANNERS.deposit;
      tag = `papopay_deposit_${params.reference || Date.now()}`;
    } else if (params.kind === 'direct_deposit') {
      const phoneLabel = params.customerPhone ? ` (${params.customerPhone})` : '';
      title = `📲 +TZS ${amtText} • Imewekwa kwa Simu`;
      lines = [
        `👤 ${cust}${phoneLabel}`,
        ['✅ Imekamilika papo hapo', commText].filter(Boolean).join('  •  '),
        ['🧾 Risiti imetumwa WhatsApp', ref].filter(Boolean).join('  •  '),
      ];
      image = NOTIFICATION_BANNERS.deposit;
      tag = `papopay_direct_${params.reference || Date.now()}`;
    } else if (params.kind === 'withdraw') {
      title = `💸 -TZS ${amtText} • Kutoa Pesa`;
      lines = [
        `👤 ${cust}  •  Mkabidhi taslimu`,
        [`🛡️ ${method}`, commText || feeText].filter(Boolean).join('  •  '),
        ['📲 Risiti ya siri WhatsApp', ref].filter(Boolean).join('  •  '),
      ];
      image = NOTIFICATION_BANNERS.withdraw;
      tag = `papopay_withdraw_${params.reference || Date.now()}`;
      requireInteraction = true;
    } else if (params.kind === 'bill') {
      const svc = params.serviceLabel || 'Bili';
      title = `⚡ TZS ${amtText} • ${svc} Imelipwa`;
      lines = [
        `👤 ${cust}`,
        ['✅ Malipo yamekamilika', commText].filter(Boolean).join('  •  '),
        [`🛡️ ${method}`, ref].filter(Boolean).join('  •  '),
      ];
      image = NOTIFICATION_BANNERS.payment;
      tag = `papopay_bill_${params.reference || Date.now()}`;
    } else if (params.kind === 'merchant') {
      const netLine =
        typeof params.netAmount === 'number'
          ? `Dukani +TZS ${Math.round(params.netAmount).toLocaleString()}`
          : 'Salio limeingia dukani';
      title = `🛍️ +TZS ${amtText} • Malipo Yamepokelewa`;
      lines = [
        [`👤 ${cust}`, `🛡️ ${method}`].filter(Boolean).join('  •  '),
        [`✅ ${netLine}`, ref].filter(Boolean).join('  •  '),
      ];
      image = NOTIFICATION_BANNERS.payment;
      tag = `papopay_pos_${params.reference || Date.now()}`;
      url = params.url || '/merchant';
      actions = [
        { action: 'view_receipt', title: '🧾 Risiti' },
        { action: 'view_txs', title: '📈 Mauzo' },
      ];
    } else {
      title = `💎 TZS ${amtText} • Kamisheni Imehamishwa`;
      lines = [
        [`✅ ${params.methodLabel || 'Imekamilika'}`, ref].filter(Boolean).join('  •  '),
        params.businessName ? `🏪 ${params.businessName}` : '💰 Faida yako ya Wakala imesafirishwa',
      ];
      image = NOTIFICATION_BANNERS.deposit;
      tag = `papopay_comm_${Date.now()}`;
    }

    return this.sendNotification({
      title,
      body: lines.filter(Boolean).join('\n'),
      image,
      tag,
      renotify: true,
      requireInteraction,
      vibrate: params.kind === 'withdraw' ? [200, 90, 200] : [140, 60, 140],
      actions,
      data: { url, type: `payment_${params.kind}`, ref: params.reference || null },
      badgeCount: 1,
    });
  }

  // ==========================================
  // 6. ⚡ ACTION NOTIFICATION
  // Ina vitufe vya haraka: Kubali, Kataa, Jibu, Angalia
  // ==========================================
  public async showActionNotification(params?: {
    title?: string;
    body?: string;
    actions?: Array<{ action: string; title: string }>;
  }): Promise<boolean> {
    const title = params?.title || '⚡ PapoPay Ombi la Malipo: TZS 45,000';
    const body = params?.body || 'Kituo cha Kaunta ya Kariakoo kinaomba uidhinishe malipo ya chakula.';

    const actions = params?.actions || [
      { action: 'accept', title: '✅ Kubali' },
      { action: 'decline', title: '❌ Kataa' },
      { action: 'view', title: '👁️ Angalia' },
    ];

    return this.sendNotification({
      title,
      body,
      tag: 'papopay_actionable_request',
      requireInteraction: true,
      actions,
      vibrate: [500, 200, 500],
      data: { url: '/notifications', requestId: 'REQ-TZ-' + Date.now(), type: 'action' },
      badgeCount: 4,
    });
  }

  // ==========================================
  // 7. 📚 GROUPED NOTIFICATION
  // Hukusanya taarifa nyingi kutoka app moja (Stack/Summary)
  // ==========================================
  public async showGroupedNotification(itemIndex: number = 1): Promise<boolean> {
    const titles = [
      '📚 Miamala ya PapoPay (Ujumbe 1 wa 3): Kuweka TZS 50,000',
      '📚 Miamala ya PapoPay (Ujumbe 2 wa 3): Kutoa TZS 20,000',
      '📚 Miamala ya PapoPay (Ujumbe 3 wa 3): Kamisheni +TZS 1,200',
    ];

    const bodies = [
      'Wakala Kaunta: TZS 50,000 zimewekwa kikamilifu kwenye pochi.',
      'ATM Cardless: TZS 20,000 zimetolewa kwa uthibitisho wa uso.',
      'Faida ya Leo: Kamisheni yako imeongezeka kufikia TZS 38,400.',
    ];

    const idx = (itemIndex - 1) % 3;

    return this.sendNotification({
      title: titles[idx],
      body: bodies[idx],
      tag: 'papopay_transactions_group', // Shared tag keeps panel clean!
      renotify: true,
      data: { url: '/wakala', groupTag: 'transactions', type: 'grouped' },
    });
  }

  // ==========================================
  // 8. 🤫 SILENT NOTIFICATION
  // Inawasilisha taarifa bila sauti wala mtikisiko wala banner
  // ==========================================
  public async showSilentNotification(params?: {
    title?: string;
    body?: string;
  }): Promise<boolean> {
    const title = params?.title || '🤫 PapoPay: Sasisho Kimyakimya';
    const body = params?.body || 'Viweka vya kiusalama vya AI Face Biometrics vimesasishwa kwa mafanikio.';

    return this.sendNotification({
      title,
      body,
      silent: true,
      vibrate: [], // Zero vibration
      tag: 'papopay_silent_sync',
      requireInteraction: false,
      data: { url: '/notifications', type: 'silent' },
    });
  }

  // ==========================================
  // 9. ⏳ PROGRESS NOTIFICATION
  // Huonyesha maendeleo ya dereva kwa wakati halisi: Upau wa asilimia [████▒▒▒▒] dk 6 zimebaki
  // ==========================================
  public generateProgressBar(percent: number, length: number = 8): string {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    const filledCount = Math.round((clamped / 100) * length);
    const emptyCount = length - filledCount;
    return '█'.repeat(filledCount) + '▒'.repeat(emptyCount);
  }

  public async updateTripProgressNotification(params: {
    stage: 'driver_approaching' | 'on_trip';
    driverName?: string;
    carInfo?: string;
    destinationName?: string;
    etaMinutes: number;
    distanceKm?: number;
    percentCompleted: number;
  }): Promise<boolean> {
    const { stage, driverName, carInfo, destinationName, etaMinutes, distanceKm, percentCompleted } = params;
    const bar = this.generateProgressBar(percentCompleted, 8);
    const clampedPercent = Math.max(5, Math.min(98, Math.round(percentCompleted)));

    let title = "";
    let body = "";

    if (stage === 'driver_approaching') {
      const etaText = etaMinutes <= 1 ? "dk 1 (Anakaribia)" : `dk ${etaMinutes} zimebaki`;
      title = `⏳ PapoRide: Dereva Anakuja [${bar}] ${etaText}`;
      body = `${driverName || 'Dereva'} (${carInfo || 'Chombo'}) yupo njiani. Umbali: ${distanceKm ? `${distanceKm.toFixed(1)} km` : 'karibu'} • [${clampedPercent}%]`;
    } else {
      const etaText = etaMinutes <= 1 ? "dk 1 (Unakaribia)" : `dk ${etaMinutes} zimebaki`;
      title = `⏳ PapoRide: Safarini [${bar}] ${etaText}`;
      body = `Kuelekea: ${destinationName || 'Hatima'}. Maendeleo: [${bar}] ${clampedPercent}%.`;
    }

    return this.sendNotification({
      title,
      body,
      tag: 'paporide_live_trip_progress',
      renotify: true,
      silent: true,
      data: { url: '/taxi', type: 'trip_progress' }
    });
  }

  public async startProgressNotificationDemo(onUpdate?: (percent: number) => void): Promise<void> {
    const steps = [
      { percent: 15, bar: '█▒▒▒▒▒▒▒', mins: 8, km: 3.8, label: 'Dereva Juma (Toyota IST - T 412 DKP) yupo njiani. Umbali: 3.8 km.' },
      { percent: 45, bar: '████▒▒▒▒', mins: 6, km: 2.5, label: 'Dereva anazidi kukaribia eneo lako. Umbali: 2.5 km.' },
      { percent: 70, bar: '██████▒▒', mins: 3, km: 1.1, label: 'Dereva amekata kona ya mwisho kuelekea kwako. Umbali: 1.1 km.' },
      { percent: 90, bar: '███████▒', mins: 1, km: 0.3, label: 'Dereva amekaribia kabisa! Jiandae kutoka nje.' },
      { percent: 100, bar: '████████', mins: 0, km: 0, label: 'Dereva amewasili langoni pako! Safari iko tayari.' },
    ];

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      onUpdate?.(step.percent);

      const title = step.mins > 0 
        ? `⏳ Dereva Anakaribia [${step.bar}] dk ${step.mins} zimebaki`
        : `🔔 Dereva Amewasili [${step.bar}] dk 0`;

      await this.sendNotification({
        title,
        body: step.label,
        tag: 'paporide_live_trip_progress',
        renotify: false,
        silent: i < steps.length - 1,
        vibrate: i === steps.length - 1 ? [200, 100, 200] : [],
        data: { url: '/taxi', progress: step.percent, type: 'progress' },
      });

      if (i < steps.length - 1) {
        await new Promise((r) => setTimeout(r, 1400));
      }
    }
  }
}

export const pushNotificationService = new PushNotificationService();

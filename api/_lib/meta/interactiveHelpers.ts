import fs from 'fs';
import path from 'path';
import { PAPO_BRAND_CARD_IMAGE, resolvePublicImageUrl } from './mediaFallback.js';
import type { WhatsAppCarouselCard, WhatsAppInteractivePayload } from '../metaBot.js';

/**
 * Pure WhatsApp interactive payload clamping, sanitization, pagination,
 * and carousel construction helpers.
 */
export function clampMetaPlainStr(raw: string, maxLen: number, ellipsis = true): string {
  const cleaned = String(raw || '')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  const targetLen = ellipsis && maxLen > 3 ? maxLen - 1 : maxLen;
  let sliced = cleaned.slice(0, targetLen).replace(/[\uD800-\uDBFF]$/, '').trim();
  return ellipsis && maxLen > 3 ? `${sliced}…` : sliced;
}

export function clampMetaIdStr(raw: string, maxLen = 200): string {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.length <= maxLen ? cleaned : cleaned.slice(0, maxLen).trim();
}

export function clampMetaBodyText(raw: string, maxLen = 1024): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return 'Chagua hapa chini:';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 3).replace(/[\uD800-\uDBFF]$/, '').trim()}...`;
}

export function stripBotNavHintLines(raw: string): string {
  return String(raw || '')
    .replace(/\n*_\(\s*0\.\s*Rudi nyuma\s*•\s*00\.\s*Anza upya\s*\)_\s*$/i, '')
    .replace(/\n*_\(\s*0\.\s*Back\s*•\s*00\.\s*Start over\s*\)_\s*$/i, '')
    .replace(/\n*_\(Andika \*Rudi\*.*\)_\s*$/i, '')
    .replace(/\n*_\(Reply \*Back\*.*\)_\s*$/i, '')
    .trim();
}

export function getWhatsAppFlowAndCatalogConfig(): {
  catalogId: string;
  paymentConfiguration?: string;
  flowIds: {
    default?: string;
    hub?: string;
    papopay?: string;
    checkout?: string;
    register?: string;
    ride?: string;
    food?: string;
    booking?: string;
  };
} {
  let catalogId = String(process.env.META_WHATSAPP_CATALOG_ID || '').trim();
  let paymentConfiguration = String(process.env.META_WHATSAPP_PAYMENT_CONFIGURATION || '').trim() || undefined;
  const flowIds: {
    default?: string;
    hub?: string;
    papopay?: string;
    checkout?: string;
    register?: string;
    ride?: string;
    food?: string;
    booking?: string;
  } = {
    default: String(process.env.META_WHATSAPP_FLOW_ID || '').trim() || undefined,
    hub: String(process.env.META_WHATSAPP_FLOW_ID_HUB || '').trim() || undefined,
    papopay: String(process.env.META_WHATSAPP_FLOW_ID_PAPOPAY || '').trim() || undefined,
    checkout: String(process.env.META_WHATSAPP_FLOW_ID_CHECKOUT || '').trim() || undefined,
    register: String(process.env.META_WHATSAPP_FLOW_ID_REGISTER || '').trim() || undefined,
    ride: String(process.env.META_WHATSAPP_FLOW_ID_RIDE || '').trim() || undefined,
    food: String(process.env.META_WHATSAPP_FLOW_ID_FOOD || '').trim() || undefined,
    booking: String(process.env.META_WHATSAPP_FLOW_ID_BOOKING || '').trim() || undefined,
  };
  try {
    const localPath = path.join(process.cwd(), 'meta_config.json');
    if (fs.existsSync(localPath)) {
      const cfg = JSON.parse(fs.readFileSync(localPath, 'utf8'));
      if (!catalogId && cfg?.catalogId) catalogId = String(cfg.catalogId).trim();
      if (!paymentConfiguration && cfg?.paymentConfiguration) {
        paymentConfiguration = String(cfg.paymentConfiguration).trim() || undefined;
      }
      if (cfg?.flowIds && typeof cfg.flowIds === 'object') {
        flowIds.default = flowIds.default || String(cfg.flowIds.default || '').trim() || undefined;
        flowIds.hub = flowIds.hub || String(cfg.flowIds.hub || cfg.flowIds.default || '').trim() || undefined;
        flowIds.papopay = flowIds.papopay || String(cfg.flowIds.papopay || '').trim() || undefined;
        flowIds.checkout = flowIds.checkout || String(cfg.flowIds.checkout || '').trim() || undefined;
        flowIds.register = flowIds.register || String(cfg.flowIds.register || '').trim() || undefined;
        flowIds.ride = flowIds.ride || String(cfg.flowIds.ride || '').trim() || undefined;
        flowIds.food = flowIds.food || String(cfg.flowIds.food || '').trim() || undefined;
        flowIds.booking = flowIds.booking || String(cfg.flowIds.booking || '').trim() || undefined;
      }
    }
  } catch (err) { console.warn("[Meta Bot interactive] Non-fatal error:", err instanceof Error ? err.message : err); }
  return { catalogId, paymentConfiguration, flowIds };
}

export function sanitizeWhatsAppInteractivePayload(
  payload: WhatsAppInteractivePayload | undefined
): WhatsAppInteractivePayload | undefined {
  if (!payload) return undefined;

  if (payload.type === 'button') {
    const seen = new Set<string>();
    const buttons = (payload.action?.buttons || [])
      .map((b, idx) => {
        const id = clampMetaIdStr(b?.reply?.id || String(idx + 1), 256) || String(idx + 1);
        const title = clampMetaPlainStr(b?.reply?.title || `Chaguo ${idx + 1}`, 20);
        return { type: 'reply' as const, reply: { id, title } };
      })
      .filter((b) => {
        if (!b.reply.title || seen.has(b.reply.id)) return false;
        seen.add(b.reply.id);
        return true;
      })
      .slice(0, 3);
    if (buttons.length === 0) return undefined;
    return {
      type: 'button',
      ...(payload.header?.text ? { header: { type: 'text', text: clampMetaPlainStr(payload.header.text, 60) } } : {}),
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      action: { buttons },
    };
  }

  if (payload.type === 'list') {
    const seen = new Set<string>();
    let totalRows = 0;
    const sections: Array<{ title?: string; rows: Array<{ id: string; title: string; description?: string }> }> = [];
    for (const sec of payload.action?.sections || []) {
      if (totalRows >= 10) break;
      const rows: Array<{ id: string; title: string; description?: string }> = [];
      for (const r of sec.rows || []) {
        if (totalRows >= 10) break;
        const id = clampMetaIdStr(r.id || String(totalRows + 1), 200) || String(totalRows + 1);
        if (seen.has(id)) continue;
        const title = clampMetaPlainStr(r.title || `Chaguo ${totalRows + 1}`, 24);
        if (!title) continue;
        const desc = r.description ? clampMetaPlainStr(r.description, 72) : undefined;
        seen.add(id);
        totalRows += 1;
        rows.push({ id, title, ...(desc ? { description: desc } : {}) });
      }
      if (rows.length > 0) {
        sections.push({
          ...(sec.title ? { title: clampMetaPlainStr(sec.title, 24) } : {}),
          rows,
        });
      }
    }
    if (totalRows === 0 || sections.length === 0) return undefined;
    return {
      type: 'list',
      ...(payload.header?.text ? { header: { type: 'text', text: clampMetaPlainStr(payload.header.text, 60) } } : {}),
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      action: {
        button: clampMetaPlainStr(payload.action?.button || 'Chagua', 20) || 'Chagua',
        sections,
      },
    };
  }

  if (payload.type === 'location_request_message') {
    return {
      type: 'location_request_message',
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      action: { name: 'send_location' },
    };
  }

  if (payload.type === 'cta_url') {
    const url = String(payload.action?.parameters?.url || '').trim();
    if (!/^https:\/\//i.test(url)) return undefined;
    return {
      type: 'cta_url',
      ...(payload.header?.text ? { header: { type: 'text', text: clampMetaPlainStr(payload.header.text, 60) } } : {}),
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      action: {
        name: 'cta_url',
        parameters: {
          display_text: clampMetaPlainStr(payload.action?.parameters?.display_text || 'Fungua', 20) || 'Fungua',
          url,
        },
      },
    };
  }

  if (payload.type === 'flow') {
    const flowId = String(payload.action?.parameters?.flow_id || '').trim();
    if (!flowId) return undefined;
    const cleanFallback =
      payload.fallbackInteractive && payload.fallbackInteractive.type !== 'flow'
        ? sanitizeWhatsAppInteractivePayload(payload.fallbackInteractive)
        : undefined;
    return {
      type: 'flow',
      ...(payload.header?.text ? { header: { type: 'text', text: clampMetaPlainStr(payload.header.text, 60) } } : {}),
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      action: {
        name: 'flow',
        parameters: {
          flow_message_version: '3',
          flow_id: flowId,
          flow_cta: clampMetaPlainStr(payload.action?.parameters?.flow_cta || 'Fungua Fomu', 20) || 'Fungua Fomu',
          ...(payload.action?.parameters?.flow_action ? { flow_action: payload.action.parameters.flow_action } : {}),
          ...(payload.action?.parameters?.flow_action_payload
            ? { flow_action_payload: payload.action.parameters.flow_action_payload }
            : {}),
          ...(payload.action?.parameters?.flow_token ? { flow_token: payload.action.parameters.flow_token } : {}),
          ...(payload.action?.parameters?.mode ? { mode: payload.action.parameters.mode } : {}),
        },
      },
      ...(payload.papopayFlowMeta ? { papopayFlowMeta: payload.papopayFlowMeta } : {}),
      ...(cleanFallback ? { fallbackInteractive: cleanFallback } : {}),
    };
  }

  if (payload.type === 'catalog_message') {
    return {
      type: 'catalog_message',
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      action: {
        name: 'catalog_message',
        ...(payload.action?.parameters ? { parameters: payload.action.parameters } : {}),
      },
    };
  }

  if (payload.type === 'carousel') {
    const cleanFallback =
      payload.fallbackInteractive && payload.fallbackInteractive.type !== 'carousel'
        ? sanitizeWhatsAppInteractivePayload(payload.fallbackInteractive)
        : undefined;

    const rawCards = Array.isArray(payload.action?.cards) ? payload.action.cards : [];
    const seenQrIds = new Set<string>();

    // Determine uniform action mode from first valid card
    let expectedMode: 'cta_url' | 'quick_reply' | null = null;
    let expectedBtnCount = 0;
    const cleanedCards: WhatsAppCarouselCard[] = [];

    for (const rawCard of rawCards) {
      if (cleanedCards.length >= 10) break;
      const imgLink = String(rawCard?.header?.image?.link || '').trim();
      const imgId = String(rawCard?.header?.image?.id || '').trim();
      if (!imgLink && !imgId) continue;

      const cardBodyText = clampMetaBodyText(rawCard?.body?.text || '', 160);
      if (!cardBodyText) continue;

      const rawAction = rawCard?.action as any;
      if (rawAction && rawAction.name === 'cta_url') {
        const url = String(rawAction?.parameters?.url || '').trim();
        if (!/^https:\/\//i.test(url)) continue;
        if (expectedMode && expectedMode !== 'cta_url') continue;
        expectedMode = 'cta_url';
        cleanedCards.push({
          card_index: cleanedCards.length,
          header: {
            type: 'image',
            image: imgId ? { id: imgId } : { link: imgLink },
          },
          body: { text: cardBodyText },
          action: {
            name: 'cta_url',
            parameters: {
              display_text: clampMetaPlainStr(rawAction?.parameters?.display_text || 'Fungua', 20) || 'Fungua',
              url,
            },
          },
        });
      } else if (rawAction && Array.isArray(rawAction.buttons) && rawAction.buttons.length > 0) {
        if (expectedMode && expectedMode !== 'quick_reply') continue;
        const buttons = rawAction.buttons.slice(0, 2).map((btn: any, bIdx: number) => {
          const qr = btn?.quick_reply || btn?.reply || {};
          let qrId = clampMetaIdStr(qr.id || `CMD:${cleanedCards.length + 1}#c${cleanedCards.length}`, 256);
          if (seenQrIds.has(qrId)) {
            qrId = `${qrId}#c${cleanedCards.length}_${bIdx}`;
          }
          seenQrIds.add(qrId);
          const qrTitle = clampMetaPlainStr(qr.title || `Chaguo ${bIdx + 1}`, 20) || `Chaguo ${bIdx + 1}`;
          return {
            type: 'quick_reply' as const,
            quick_reply: { id: qrId, title: qrTitle },
          };
        });
        if (buttons.length === 0) continue;
        if (!expectedMode) {
          expectedMode = 'quick_reply';
          expectedBtnCount = buttons.length;
        } else if (buttons.length !== expectedBtnCount) {
          continue;
        }
        cleanedCards.push({
          card_index: cleanedCards.length,
          header: {
            type: 'image',
            image: imgId ? { id: imgId } : { link: imgLink },
          },
          body: { text: cardBodyText },
          action: { buttons },
        });
      }
    }

    // Meta strictly requires 2..10 cards for interactive carousels
    if (cleanedCards.length < 2) {
      return cleanFallback;
    }

    return {
      type: 'carousel',
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      action: { cards: cleanedCards },
      ...(cleanFallback ? { fallbackInteractive: cleanFallback } : {}),
    };
  }

  if (payload.type === 'order_details') {
    const cleanFallback =
      payload.fallbackInteractive && payload.fallbackInteractive.type !== 'order_details'
        ? sanitizeWhatsAppInteractivePayload(payload.fallbackInteractive)
        : undefined;
    return {
      ...payload,
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      ...(cleanFallback ? { fallbackInteractive: cleanFallback } : {}),
    };
  }

  if (payload.type === 'order_status') {
    const cleanFallback =
      payload.fallbackInteractive && payload.fallbackInteractive.type !== 'order_status'
        ? sanitizeWhatsAppInteractivePayload(payload.fallbackInteractive)
        : undefined;
    return {
      ...payload,
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      ...(cleanFallback ? { fallbackInteractive: cleanFallback } : {}),
    };
  }

  return payload;
}

export function buildPaginatedListInteractive(params: {
  header?: string;
  bodyText: string;
  footer?: string;
  buttonLabel: string;
  sectionTitle: string;
  items: Array<{ id: string; title: string; description?: string }>;
  page?: number;
  extraRows?: Array<{ sectionTitle?: string; rows: Array<{ id: string; title: string; description?: string }> }>;
  isEn?: boolean;
}): WhatsAppInteractivePayload | undefined {
  const { header, bodyText, footer, buttonLabel, sectionTitle, items, page = 0, extraRows = [], isEn = false } = params;
  const reservedExtraCount = extraRows.reduce((acc, s) => acc + s.rows.length, 0);
  const maxMainCapacity = Math.max(1, 10 - reservedExtraCount);
  let rowsToUse = items;
  const navRows: Array<{ id: string; title: string; description?: string }> = [];

  if (items.length > maxMainCapacity) {
    const perPageNoNav = Math.max(1, maxMainCapacity - 2);
    const totalPages = Math.ceil(items.length / perPageNoNav);
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const start = safePage * perPageNoNav;
    const sliceSize =
      safePage === 0
        ? Math.min(items.length - start, maxMainCapacity - 1)
        : safePage === totalPages - 1
        ? Math.min(items.length - start, maxMainCapacity - 1)
        : perPageNoNav;
    rowsToUse = items.slice(start, start + sliceSize);
    if (safePage > 0) {
      navRows.push({
        id: '__LIST_PAGE_PREV__',
        title: isEn ? '⬅️ Previous Page' : '⬅️ Orodha Iliyopita',
        description: isEn ? `Show items ${Math.max(1, start - perPageNoNav + 1)}–${start}` : `Angalia machaguo yaliyotangulia`,
      });
    }
    if (safePage < totalPages - 1 && start + sliceSize < items.length) {
      navRows.push({
        id: '__LIST_PAGE_NEXT__',
        title: isEn ? '➡️ More Options' : '➡️ Machaguo Zaidi',
        description: isEn
          ? `Show ${start + sliceSize + 1}–${items.length}`
          : `Ona zilizobaki (${start + sliceSize + 1}–${items.length})`,
      });
    }
  }

  const sections: Array<{ title?: string; rows: Array<{ id: string; title: string; description?: string }> }> = [
    ...extraRows.map((ex) => ({ title: ex.sectionTitle, rows: ex.rows })),
    {
      title: sectionTitle,
      rows: rowsToUse,
    },
  ];
  if (navRows.length > 0) {
    sections.push({
      title: isEn ? 'Navigation' : 'Ukurasa',
      rows: navRows,
    });
  }

  return sanitizeWhatsAppInteractivePayload({
    type: 'list',
    ...(header ? { header: { type: 'text', text: header } } : {}),
    body: { text: bodyText },
    ...(footer ? { footer: { text: footer } } : {}),
    action: {
      button: buttonLabel,
      sections,
    },
  });
}

export function parseNumberedOptionsFromText(rawText: string): Array<{ id: string; title: string; description?: string }> {
  const lines = String(rawText || '').split('\n');
  const results: Array<{ id: string; title: string; description?: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const m = line.match(/^(?:[^\w\d\s]{1,3}\s*)?\*?(\d{1,2})\.\s*(.+?)\*?(?:\s*[–—-]\s*(.+))?$/);
    if (!m) continue;
    const id = m[1];
    let title = m[2].replace(/\*/g, '').trim();
    let desc = m[3] ? m[3].replace(/[*_]/g, '').trim() : '';
    const nextLine = (lines[i + 1] || '').trim();
    if (!desc && nextLine && !/^(?:[^\w\d\s]{1,3}\s*)?\*?\d{1,2}\./.test(nextLine) && !/^Andika|^Reply|^Chagua/i.test(nextLine)) {
      desc = nextLine.replace(/[*_]/g, '').trim();
    }
    if (title) {
      results.push({ id, title, ...(desc ? { description: desc } : {}) });
    }
  }
  return results;
}

export const PAPO_PROMO_OFFERS = [
  {
    cmd: 'PapoRide',
    keywords: /taxi|teksi|ride|boda|bajaji|usafiri|paporide|dereva/i,
    swTitle: '🚖 PapoRide — 20% Off',
    enTitle: '🚖 PapoRide — 20% Off',
    swDesc: 'Agiza Teksi, Bajaji au Boda karibu nawe haraka! Lipa Cash au Simu.',
    enDesc: 'Fast Taxi, Bajaji & Boda pickups near you! Pay Cash or Mobile.',
    imageUrl: PAPO_BRAND_CARD_IMAGE,
  },
  {
    cmd: 'PapoFood',
    keywords: /food|chakula|pizza|burger|biryani|mgahawa|restaurant|meza|papofood/i,
    swTitle: '🍔 PapoFood Combos',
    enTitle: '🍔 PapoFood Combos',
    swDesc: 'Agiza chakula moto au weka meza migahawani papo hapo!',
    enDesc: 'Order hot meals delivered fast or reserve a restaurant table!',
    imageUrl: PAPO_BRAND_CARD_IMAGE,
  },
  {
    cmd: 'PapoMall',
    keywords: /mall|duka|maduka|shop|simu|watch|electronics|papomall|bidhaa/i,
    swTitle: '🛒 PapoMall Flash Deals',
    enTitle: '🛒 PapoMall Flash Deals',
    swDesc: 'Simu, Saa, Electronics & Mitindo bei poa! Tunakuletea mlangoni.',
    enDesc: 'Phones, Smartwatches & Gadgets at flash prices! Doorstep delivery.',
    imageUrl: PAPO_BRAND_CARD_IMAGE,
  },
  {
    cmd: 'PapoTicket',
    keywords: /ticket|tiketi|mechi|simba|yanga|tamasha|concert|event|papoticket/i,
    swTitle: '🎟️ PapoTicket Events',
    enTitle: '🎟️ PapoTicket Events',
    swDesc: 'Tiketi za Mechi, Tamasha & Comedy papo hapo na QR Code yako!',
    enDesc: 'Instant Match, Concert & Comedy passes with QR e-ticket!',
    imageUrl: PAPO_BRAND_CARD_IMAGE,
  },
];

export function buildMediaCarouselInteractive(params: {
  bodyText: string;
  items: Array<{
    id: string;
    title: string;
    subtitle?: string;
    imageUrl?: string;
    primaryButtonTitle?: string;
  }>;
  defaultPrimaryTitle: string;
  secondaryButton?: { id: string; title: string };
  fallbackInteractive?: WhatsAppInteractivePayload;
}): WhatsAppInteractivePayload | undefined {
  const withImages = (params.items || [])
    .map((item) => ({
      ...item,
      resolvedImg: resolvePublicImageUrl(item.imageUrl),
    }))
    .filter((item) => Boolean(item.resolvedImg))
    .slice(0, 10);

  if (withImages.length < 2) {
    return params.fallbackInteractive;
  }

  const cards: WhatsAppCarouselCard[] = withImages.map((item, idx) => {
    const cleanTitle = clampMetaPlainStr(item.title, 58) || `Chaguo ${idx + 1}`;
    const cleanSub = item.subtitle ? clampMetaPlainStr(item.subtitle, 96) : '';
    const cardText = cleanSub ? `*${cleanTitle}*\n${cleanSub}` : `*${cleanTitle}*`;
    const primaryTitle = clampMetaPlainStr(item.primaryButtonTitle || params.defaultPrimaryTitle, 20) || '✅ Chagua';

    const buttons: Array<{ type: 'quick_reply'; quick_reply: { id: string; title: string } }> = [
      {
        type: 'quick_reply',
        quick_reply: {
          id: `CMD:${item.id}#c${idx}`,
          title: primaryTitle,
        },
      },
    ];

    if (params.secondaryButton?.id && params.secondaryButton?.title) {
      buttons.push({
        type: 'quick_reply',
        quick_reply: {
          id: `CMD:${params.secondaryButton.id}#c${idx}`,
          title: clampMetaPlainStr(params.secondaryButton.title, 20) || 'Menyu',
        },
      });
    }

    return {
      card_index: idx,
      header: {
        type: 'image',
        image: { link: item.resolvedImg },
      },
      body: { text: clampMetaBodyText(cardText, 160) },
      action: { buttons },
    };
  });

  return sanitizeWhatsAppInteractivePayload({
    type: 'carousel',
    body: { text: clampMetaBodyText(params.bodyText, 1024) },
    action: { cards },
    ...(params.fallbackInteractive ? { fallbackInteractive: params.fallbackInteractive } : {}),
  });
}

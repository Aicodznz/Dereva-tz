import crypto from 'crypto';

export interface ExtractedMetaWebhookMessage {
  channel: 'whatsapp' | 'messenger' | 'instagram';
  senderId: string;
  textBody: string;
  phoneNumberId: string;
  messageId: string;
  senderName?: string;
  mediaAttachment?: {
    kind: 'audio' | 'image' | 'video' | 'document';
    mediaId: string;
    mimeType?: string;
    caption?: string;
    filename?: string;
  };
  catalogOrder?: {
    catalogId?: string;
    text?: string;
    productItems: Array<{
      product_retailer_id: string;
      quantity: number;
      item_price?: number;
      currency?: string;
    }>;
  };
}

const processedMetaMessageIds = new Map<string, number>();
const META_DEDUP_TTL_MS = 24 * 60 * 60 * 1000;
const metaSenderQueues = new Map<string, Promise<void>>();

/**
 * Timing-safe comparison for Meta webhook GET verification tokens.
 */
export function verifyMetaVerifyToken(
  receivedToken: string | undefined,
  expectedToken: string | undefined
): boolean {
  const received = String(receivedToken || '').trim();
  const expected = String(expectedToken || '').trim();
  if (!received || !expected) return false;
  const a = crypto.createHash('sha256').update(received, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Extracts all actionable incoming messages from a Meta webhook payload
 * (WhatsApp Cloud API, Facebook Messenger, Instagram Messaging), skipping
 * status callbacks, delivery receipts, and echo events.
 */
export function extractMetaWebhookMessages(body: any): ExtractedMetaWebhookMessage[] {
  const results: ExtractedMetaWebhookMessage[] = [];
  if (!body || typeof body !== 'object') return results;

  const entries = Array.isArray(body.entry) ? body.entry : [];

  if (body.object === 'whatsapp_business_account') {
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value;
        if (!value || !Array.isArray(value.messages) || value.messages.length === 0) {
          continue;
        }
        const phoneNumberId = String(value?.metadata?.phone_number_id || '');
        const contactNameMap = new Map<string, string>();
        if (Array.isArray(value.contacts)) {
          for (const contact of value.contacts) {
            const waId = String(contact?.wa_id || '').trim();
            const profileName = String(contact?.profile?.name || '').trim();
            if (waId && profileName) {
              contactNameMap.set(waId, profileName);
            }
          }
        }
        for (const message of value.messages) {
          const senderId = String(message?.from || '').trim();
          const messageId = String(message?.id || '').trim();
          const senderName = contactNameMap.get(senderId) || '';

          const pickInteractiveReply = (replyObj?: { id?: string; title?: string }): string => {
            if (!replyObj) return '';
            const rid = String(replyObj.id || '').trim();
            const rtitle = String(replyObj.title || '').trim();
            const normalizedRid = rid.replace(/#c\d+(?:_\d+)?$/i, '');
            const legacyMap: Record<string, string> = {
              MENUPAGE1: '__MENU_PAGE_1__',
              MENUPAGE2: '__MENU_PAGE_2__',
              ASKGPSPIN: '__ASK_GPS_PIN__',
              LISTPAGENEXT: '__LIST_PAGE_NEXT__',
              LISTPAGEPREV: '__LIST_PAGE_PREV__',
              MY_ORDERS: 'oda zangu',
              'CMD:MY_ORDERS': 'oda zangu',
              REGISTER_SHOP: 'sajili duka',
              'CMD:REGISTER_SHOP': 'sajili duka',
              REGISTER_DRIVER: 'sajili dereva',
              'CMD:REGISTER_DRIVER': 'sajili dereva',
              REGISTER_FUNDI: 'sajili fundi',
              'CMD:REGISTER_FUNDI': 'sajili fundi',
              MY_SHOP: 'duka langu',
              'CMD:MY_SHOP': 'duka langu',
              DRIVER_HUB: 'dereva',
              'CMD:DRIVER_HUB': 'dereva',
              LOYALTY_INFO: 'pointi',
              'CMD:LOYALTY_INFO': 'pointi',
              REORDER_LAST: 'agiza tena',
              'CMD:REORDER_LAST': 'agiza tena',
              FUNDI_HUB: 'ufundi wangu',
              'CMD:FUNDI_HUB': 'ufundi wangu',
              FUNDI_JOBS: 'CMD:FUNDI_JOBS',
              'CMD:FUNDI_JOBS': 'CMD:FUNDI_JOBS',
              FUNDI_TOGGLE_OPEN: 'CMD:FUNDI_TOGGLE_OPEN',
              'CMD:FUNDI_TOGGLE_OPEN': 'CMD:FUNDI_TOGGLE_OPEN',
              HUMAN_HANDOVER: 'ongea na mhudumu',
              'CMD:HUMAN_HANDOVER': 'ongea na mhudumu',
              END_HANDOVER: 'rudi kwa boti',
              'CMD:END_HANDOVER': 'rudi kwa boti',
              SCHEDULE_RIDE: 'ratiba',
              'CMD:SCHEDULE_RIDE': 'ratiba',
              SCHED_DO_CONFIRM: 'SCHED_DO_CONFIRM',
              OPEN_CATALOG: 'katalogi',
              'CMD:OPEN_CATALOG': 'katalogi',
              VIEW_CART: 'kikapu',
              'CMD:VIEW_CART': 'kikapu',
              CLEAR_CART: 'safisha kikapu',
              'CMD:CLEAR_CART': 'safisha kikapu',
              CHECKOUT_CART: 'lipia kikapu',
              'CMD:CHECKOUT_CART': 'lipia kikapu',
              REFERRAL_INFO: 'alika rafiki',
              'CMD:REFERRAL_INFO': 'alika rafiki',
              REDEEM_POINTS: 'komboa',
              'CMD:REDEEM_POINTS': 'komboa',
              GET_RECEIPT: 'risiti',
              'CMD:GET_RECEIPT': 'risiti',
              RIDE_SOS: 'sos',
              'CMD:RIDE_SOS': 'sos',
              SHARE_TRIP: 'shiriki safari',
              'CMD:SHARE_TRIP': 'shiriki safari',
              SET_SOS_CONTACT: 'mtu wa dharura',
              'CMD:SET_SOS_CONTACT': 'mtu wa dharura',
            };
            const upperNoSpace = normalizedRid.toUpperCase();
            if (legacyMap[upperNoSpace]) {
              return legacyMap[upperNoSpace];
            }
            if (
              normalizedRid &&
              (/^(\d{1,2}|M\d+|lugha|ruka|papomed|papofix|REORDER_CONF_(?:CASH|MOMO)|SCHED_DO_CONFIRM|__[A-Z0-9_]+__)$/i.test(normalizedRid) ||
                /^(?:CMD:)?VENDOR_(?:ACCEPT|REJECT|READY):[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?PRD_TOGGLE:[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?DRV_(?:CLAIM|SKIP):(?:ride|order):[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?DRV_(?:RIDE_ARRIVED|RIDE_START|RIDE_DONE|ORD_PICKED|ORD_ARRIVED|ORD_POD|ORD_DONE):[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?FND_(?:ACCEPT|QUOTE|START|DONE):[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?CUST_(?:ACCEPT|REJECT)_QUOTE:[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?CAT_ADD:[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?RATE_ORD:[A-Za-z0-9_-]+:[1-5]$/i.test(normalizedRid) ||
                normalizedRid.startsWith('CMD:'))
            ) {
              return normalizedRid.startsWith('CMD:') ? normalizedRid.slice(4) : normalizedRid;
            }
            if (/^(?:➡️\s*)?(?:huduma zaidi|huduma nyingine|more services|more\s*\(\d+)/i.test(rtitle)) {
              return '__MENU_PAGE_2__';
            }
            if (/^(?:⬅️\s*)?(?:huduma kuu|main services)/i.test(rtitle)) {
              return '__MENU_PAGE_1__';
            }
            if (/tafuta wa karibu gps|find nearest gps|tuma gps/i.test(rtitle)) {
              return '__ASK_GPS_PIN__';
            }
            return rtitle || normalizedRid;
          };

          const nfmRaw = message?.interactive?.nfm_reply?.response_json;
          const nfmText = typeof nfmRaw === 'string' && nfmRaw.trim() ? `__FLOW_DATA__:${nfmRaw.trim()}` : '';
          const msgType = String(message?.type || '').toLowerCase();
          const isWelcomeRequest = msgType === 'request_welcome';

          let mediaAttachment: ExtractedMetaWebhookMessage['mediaAttachment'] | undefined;
          let catalogOrder: ExtractedMetaWebhookMessage['catalogOrder'] | undefined;
          let mediaOrOrderText = '';

          if (message?.audio?.id || msgType === 'audio') {
            const mediaId = String(message?.audio?.id || '').trim();
            if (mediaId) {
              mediaAttachment = {
                kind: 'audio',
                mediaId,
                mimeType: String(message?.audio?.mime_type || 'audio/ogg').split(';')[0].trim(),
              };
              mediaOrOrderText = '__WA_VOICE_NOTE__';
            }
          } else if (message?.image?.id || msgType === 'image') {
            const mediaId = String(message?.image?.id || '').trim();
            if (mediaId) {
              const caption = String(message?.image?.caption || '').trim();
              mediaAttachment = {
                kind: 'image',
                mediaId,
                mimeType: String(message?.image?.mime_type || 'image/jpeg').split(';')[0].trim(),
                ...(caption ? { caption } : {}),
              };
              mediaOrOrderText = caption ? `__WA_IMAGE__:${caption}` : '__WA_IMAGE__';
            }
          } else if (message?.video?.id || msgType === 'video') {
            const mediaId = String(message?.video?.id || '').trim();
            if (mediaId) {
              const caption = String(message?.video?.caption || '').trim();
              mediaAttachment = {
                kind: 'video',
                mediaId,
                mimeType: String(message?.video?.mime_type || 'video/mp4').split(';')[0].trim(),
                ...(caption ? { caption } : {}),
              };
              mediaOrOrderText = caption ? `__WA_VIDEO__:${caption}` : '__WA_VIDEO__';
            }
          } else if (message?.document?.id || msgType === 'document') {
            const mediaId = String(message?.document?.id || '').trim();
            if (mediaId) {
              const caption = String(message?.document?.caption || message?.document?.filename || '').trim();
              mediaAttachment = {
                kind: 'document',
                mediaId,
                mimeType: String(message?.document?.mime_type || 'application/pdf').split(';')[0].trim(),
                ...(caption ? { caption } : {}),
                ...(message?.document?.filename ? { filename: String(message.document.filename) } : {}),
              };
              mediaOrOrderText = caption ? `__WA_DOCUMENT__:${caption}` : '__WA_DOCUMENT__';
            }
          } else if (Array.isArray(message?.order?.product_items) && message.order.product_items.length > 0) {
            catalogOrder = {
              catalogId: message.order.catalog_id ? String(message.order.catalog_id) : undefined,
              text: message.order.text ? String(message.order.text) : undefined,
              productItems: message.order.product_items.map((pi: any) => ({
                product_retailer_id: String(pi?.product_retailer_id || '').trim(),
                quantity: Math.max(1, Number(pi?.quantity || 1)),
                ...(pi?.item_price !== undefined ? { item_price: Number(pi.item_price) } : {}),
                ...(pi?.currency ? { currency: String(pi.currency) } : {}),
              })),
            };
            mediaOrOrderText = `__WA_CATALOG_ORDER__:${JSON.stringify(catalogOrder)}`;
          } else if (Array.isArray(message?.contacts) && message.contacts.length > 0) {
            const firstContact = message.contacts[0] || {};
            const phoneEntry = Array.isArray(firstContact.phones) ? firstContact.phones[0] : null;
            const sharedPhone = String(phoneEntry?.wa_id || phoneEntry?.phone || '').trim();
            const sharedName = String(
              firstContact?.name?.formatted_name ||
                [firstContact?.name?.first_name, firstContact?.name?.last_name].filter(Boolean).join(' ') ||
                ''
            )
              .replace(/\|/g, ' ')
              .trim();
            if (sharedPhone) {
              mediaOrOrderText = `__WA_CONTACT__:${sharedPhone}|${sharedName}`;
            }
          }

          const rawTextOrInteractive = String(
            (isWelcomeRequest ? '__REQUEST_WELCOME__' : '') ||
              message?.text?.body ||
              pickInteractiveReply(message?.interactive?.button_reply) ||
              pickInteractiveReply(message?.interactive?.list_reply) ||
              nfmText ||
              pickInteractiveReply({ id: message?.button?.payload, title: message?.button?.text }) ||
              (message?.location
                ? `__GPS_PIN__:${message.location.latitude},${message.location.longitude}|${message.location.name || ''}|${message.location.address || ''}`
                : '') ||
              mediaOrOrderText ||
              ''
          ).trim();

          let textBody = rawTextOrInteractive;
          if (message?.referral && typeof message.referral === 'object') {
            const refHeadline = String(message.referral.headline || '').replace(/\|/g, ' ').trim();
            const refBody = String(message.referral.body || '').replace(/\|/g, ' ').trim();
            textBody = `__AD_REFERRAL__:${refHeadline}|${refBody}|${rawTextOrInteractive}`;
          }

          if (senderId && textBody) {
            results.push({
              channel: 'whatsapp',
              senderId,
              textBody,
              phoneNumberId,
              messageId,
              ...(senderName ? { senderName } : {}),
              ...(mediaAttachment ? { mediaAttachment } : {}),
              ...(catalogOrder ? { catalogOrder } : {}),
            });
          }
        }
      }
    }
  } else if (body.object === 'page' || body.object === 'instagram') {
    const channel: 'messenger' | 'instagram' = body.object === 'instagram' ? 'instagram' : 'messenger';
    for (const entry of entries) {
      const messagingEvents = Array.isArray(entry?.messaging) ? entry.messaging : [];
      for (const messaging of messagingEvents) {
        const isEcho = Boolean(messaging?.message?.is_echo);
        if (!messaging || isEcho) continue;
        const senderId = String(messaging?.sender?.id || '').trim();
        const messageId = String(messaging?.message?.mid || '').trim();
        const textBody = String(
          messaging?.message?.text ||
            messaging?.message?.quick_reply?.payload ||
            messaging?.postback?.title ||
            messaging?.postback?.payload ||
            ''
        ).trim();

        if (senderId && textBody) {
          results.push({
            channel,
            senderId,
            textBody,
            phoneNumberId: '',
            messageId,
          });
        }
      }
    }
  }

  return results;
}

/**
 * Claims a Meta webhook message ID synchronously in-memory and persistently in
 * Firestore (`meta_sessions/dedup_*`) so webhook retries or duplicate deliveries
 * never send a double reply. Returns `true` only the first time a message ID is seen.
 */
export async function claimMetaWebhookMessage(
  messageId: string | undefined,
  dbAdmin: any
): Promise<boolean> {
  const key = (messageId || '').trim();
  if (!key) return true;

  const now = Date.now();
  if (processedMetaMessageIds.size > 5000) {
    for (const [k, ts] of processedMetaMessageIds.entries()) {
      if (now - ts > META_DEDUP_TTL_MS) {
        processedMetaMessageIds.delete(k);
      }
    }
  }

  const prevTs = processedMetaMessageIds.get(key);
  if (prevTs && now - prevTs < META_DEDUP_TTL_MS) {
    return false;
  }

  // Synchronously claim BEFORE any await to stop concurrent duplicate deliveries
  processedMetaMessageIds.set(key, now);

  if (dbAdmin) {
    const safeId = `dedup_${key.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 110)}`;
    try {
      const docRef = dbAdmin.collection('meta_sessions').doc(safeId);
      const existing = await docRef.get();
      if (existing?.exists) {
        return false;
      }
      await docRef.set({
        type: 'webhook_dedup',
        messageId: key,
        processedAt: now,
      });
    } catch (err) {
      console.warn('[Meta Dedup] Firestore dedup check warning (continuing via memory lock):', err);
    }
  }

  return true;
}

/**
 * Runs async webhook tasks for the same sender strictly sequentially so
 * session reads/writes never race when messages arrive close together.
 */
export function enqueueMetaSenderTask(senderKey: string, task: () => Promise<void>): void {
  const previous = metaSenderQueues.get(senderKey) || Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(task)
    .catch((err) => {
      console.error(`[Meta Queue] Error processing task for ${senderKey}:`, err);
    })
    .finally(() => {
      if (metaSenderQueues.get(senderKey) === next) {
        metaSenderQueues.delete(senderKey);
      }
    });
  metaSenderQueues.set(senderKey, next);
}

export interface ExtractedMetaWebhookStatus {
  messageId: string;
  recipientId: string;
  status: 'sent' | 'delivered' | 'read' | 'failed' | string;
  timestampMs: number;
  phoneNumberId: string;
  errorCode?: number;
  errorTitle?: string;
  errorMessage?: string;
  conversationCategory?: string;
}

const recentMetaMessageStatuses = new Map<string, ExtractedMetaWebhookStatus>();
const MAX_RECENT_STATUSES = 500;

/**
 * Extracts outbound message delivery status callbacks (sent, delivered, read,
 * failed) from a Meta WhatsApp Cloud API webhook payload so admins can monitor
 * delivery health and diagnose failure codes (e.g. 131047, 131026).
 */
export function extractMetaWebhookStatuses(body: any): ExtractedMetaWebhookStatus[] {
  const out: ExtractedMetaWebhookStatus[] = [];
  if (!body || typeof body !== 'object' || body.object !== 'whatsapp_business_account') {
    return out;
  }
  const entries = Array.isArray(body.entry) ? body.entry : [];
  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value;
      if (!value || !Array.isArray(value.statuses) || value.statuses.length === 0) {
        continue;
      }
      const phoneNumberId = String(value?.metadata?.phone_number_id || '').trim();
      for (const st of value.statuses) {
        const messageId = String(st?.id || '').trim();
        const status = String(st?.status || '').trim().toLowerCase();
        if (!messageId || !status) continue;
        const recipientId = String(st?.recipient_id || '').trim();
        const rawTs = Number(st?.timestamp);
        const timestampMs = Number.isFinite(rawTs) && rawTs > 0 ? rawTs * 1000 : Date.now();
        const firstErr = Array.isArray(st?.errors) && st.errors.length > 0 ? st.errors[0] : null;
        const errorCode = firstErr?.code !== undefined ? Number(firstErr.code) : undefined;
        const errorTitle = firstErr?.title ? String(firstErr.title).slice(0, 120) : undefined;
        const errorMessage = firstErr?.message
          ? String(firstErr.message).slice(0, 240)
          : firstErr?.error_data?.details
          ? String(firstErr.error_data.details).slice(0, 240)
          : undefined;
        const conversationCategory = st?.conversation?.origin?.type
          ? String(st.conversation.origin.type).slice(0, 60)
          : undefined;

        out.push({
          messageId,
          recipientId,
          status,
          timestampMs,
          phoneNumberId,
          ...(errorCode !== undefined && Number.isFinite(errorCode) ? { errorCode } : {}),
          ...(errorTitle ? { errorTitle } : {}),
          ...(errorMessage ? { errorMessage } : {}),
          ...(conversationCategory ? { conversationCategory } : {}),
        });
      }
    }
  }
  return out;
}

/**
 * Records outbound WhatsApp delivery status updates in memory and Firestore
 * (`meta_message_statuses`), masking recipient digits in logs.
 */
export async function recordMetaMessageStatuses(
  statuses: ExtractedMetaWebhookStatus[],
  dbAdmin: any
): Promise<void> {
  if (!Array.isArray(statuses) || statuses.length === 0) return;

  for (const st of statuses) {
    if (recentMetaMessageStatuses.size >= MAX_RECENT_STATUSES) {
      const oldestKey = recentMetaMessageStatuses.keys().next().value;
      if (oldestKey) recentMetaMessageStatuses.delete(oldestKey);
    }
    recentMetaMessageStatuses.set(st.messageId, st);

    if (st.status === 'failed') {
      const masked = st.recipientId ? `***${st.recipientId.slice(-4)}` : 'unknown';
      console.warn(
        `[Meta Delivery Status] Failed message ${st.messageId} to ${masked} (code=${st.errorCode ?? 'n/a'}, title=${st.errorTitle ?? 'n/a'})`
      );
    }

    if (dbAdmin) {
      const safeDocId = st.messageId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      if (!safeDocId) continue;
      try {
        await dbAdmin
          .collection('meta_message_statuses')
          .doc(safeDocId)
          .set(
            {
              messageId: st.messageId,
              recipientId: st.recipientId,
              status: st.status,
              phoneNumberId: st.phoneNumberId,
              timestampMs: st.timestampMs,
              updatedAt: new Date(),
              ...(st.errorCode !== undefined ? { errorCode: st.errorCode } : {}),
              ...(st.errorTitle ? { errorTitle: st.errorTitle } : {}),
              ...(st.errorMessage ? { errorMessage: st.errorMessage } : {}),
              ...(st.conversationCategory ? { conversationCategory: st.conversationCategory } : {}),
            },
            { merge: true }
          );
      } catch (err) {
        console.warn('[Meta Delivery Status] Firestore write warning:', err);
      }
    }
  }
}

export async function listRecentMetaMessageStatuses(
  dbAdmin: any,
  limitCount = 50
): Promise<ExtractedMetaWebhookStatus[]> {
  const safeLimit = Math.max(1, Math.min(200, Number(limitCount) || 50));
  if (dbAdmin) {
    try {
      const snap = await dbAdmin
        .collection('meta_message_statuses')
        .orderBy('timestampMs', 'desc')
        .limit(safeLimit)
        .get();
      if (snap?.docs?.length) {
        return snap.docs.map((d: any) => d.data() as ExtractedMetaWebhookStatus);
      }
    } catch {
      // Fallback to in-memory cache below
    }
  }
  return Array.from(recentMetaMessageStatuses.values())
    .sort((a, b) => b.timestampMs - a.timestampMs)
    .slice(0, safeLimit);
}

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getFirestoreDb } from '../_lib/getFirestoreDb';
import {
  handleMetaInputWithMedia,
  recordInboundMetaPhoneNumberId,
  sendMetaOutboundMessage,
  sendWhatsAppReadAndTyping,
} from '../_lib/metaBot';
import {
  checkMetaSenderRateLimit,
  evaluateMetaWebhookSignaturePolicy,
  extractMetaWebhookMessages,
  extractMetaWebhookStatuses,
  claimMetaWebhookMessage,
  enqueueMetaSenderTask,
  recordMetaMessageStatuses,
  verifyMetaVerifyToken,
} from '../_lib/meta/webhookUtils';
import { verifyMetaXHubSignature } from '../_lib/whatsappFlows';

function scheduleBackgroundWork(work: Promise<void>): boolean {
  try {
    const ctxSymbol = Symbol.for('@vercel/request-context');
    const reqCtx = (globalThis as any)[ctxSymbol]?.get?.();
    if (reqCtx && typeof reqCtx.waitUntil === 'function') {
      reqCtx.waitUntil(work);
      return true;
    }
  } catch {
    // Fallback below
  }
  if (!process.env.VERCEL) {
    return true;
  }
  return false;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    // 1. GET METHOD: Strict Meta Webhook Verification or Status Check
    if (req.method === 'GET') {
      const getQueryParam = (key: string): string => {
        if (req.query[key]) return String(req.query[key]);
        if (key.startsWith('hub.')) {
          const subKey = key.substring(4);
          const hub = req.query.hub;
          if (hub && typeof hub === 'object' && (hub as any)[subKey]) {
            return String((hub as any)[subKey]);
          }
        }
        const altKey = key.replace('.', '_');
        if (req.query[altKey]) return String(req.query[altKey]);
        return '';
      };

      const mode = getQueryParam('hub.mode') || String(req.query['mode'] || '');
      const token =
        getQueryParam('hub.verify_token') ||
        String(req.query['verify_token'] || '') ||
        String(req.query['token'] || '');
      const challenge =
        getQueryParam('hub.challenge') || String(req.query['challenge'] || '');

      const expectedToken = String(
        process.env.META_VERIFY_TOKEN || 'papo_hapo_meta_secure_token_2026'
      ).trim();

      if (mode || token || challenge) {
        if (mode === 'subscribe' && verifyMetaVerifyToken(token, expectedToken)) {
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          return res.status(200).send(String(challenge || 'OK'));
        }
        console.warn('[Meta Webhook Vercel] Verification rejected (mode/token mismatch).');
        return res.status(403).send('Forbidden');
      }

      // Public status check must never expose verify tokens or internal credentials
      return res.status(200).json({
        status: 'active',
        service: 'Papo Hapo Meta Webhook',
        timestamp: new Date().toISOString(),
      });
    }

    // 2. POST METHOD: Meta Webhook Incoming Event Callbacks
    if (req.method === 'POST') {
      const appSecret = String(process.env.META_APP_SECRET || '').trim();
      const body = req.body || {};

      const sig = String(req.headers['x-hub-signature-256'] || '');
      const rawBody =
        (req as any).rawBody ||
        (Buffer.isBuffer(body)
          ? body
          : typeof body === 'string'
          ? body
          : JSON.stringify(body));
      const sigDecision = evaluateMetaWebhookSignaturePolicy({
        appSecret,
        signatureHeader: sig,
        rawBody,
        verifyFn: verifyMetaXHubSignature,
      });
      if (sigDecision.allowed === false) {
        console.warn(`[Meta Webhook Vercel] Rejected POST (${sigDecision.status}): ${sigDecision.error}`);
        return res.status(sigDecision.status).json({ error: sigDecision.error });
      }

      const incomingMessages = extractMetaWebhookMessages(body);
      const incomingStatuses = extractMetaWebhookStatuses(body);
      console.log(`[Meta Webhook Vercel] Received webhook POST event (${incomingMessages.length} message(s), ${incomingStatuses.length} status update(s))`);

      const dbAdmin = incomingMessages.length > 0 || incomingStatuses.length > 0 ? getFirestoreDb() : null;
      const processMessages = async () => {
        if (incomingStatuses.length > 0) {
          await recordMetaMessageStatuses(incomingStatuses, dbAdmin);
        }
        for (const msg of incomingMessages) {
          await new Promise<void>((resolve) => {
            enqueueMetaSenderTask(`${msg.channel}:${msg.senderId}`, async () => {
              try {
                if (!checkMetaSenderRateLimit(`${msg.channel}:${msg.senderId}`)) {
                  const masked = msg.senderId ? `***${msg.senderId.slice(-4)}` : 'unknown';
                  console.warn(`[Meta Webhook Vercel] Rate limit exceeded for ${msg.channel}:${masked}`);
                  return;
                }
                const claimed = await claimMetaWebhookMessage(msg.messageId, dbAdmin);
                if (!claimed) {
                  console.log(`[Meta Webhook Vercel] Duplicate message ignored (${msg.channel}:${msg.senderId}, id=${msg.messageId})`);
                  return;
                }

                recordInboundMetaPhoneNumberId(msg.senderId, msg.phoneNumberId);
                if (msg.channel === 'whatsapp' && msg.messageId) {
                  void sendWhatsAppReadAndTyping({
                    phoneNumberId: msg.phoneNumberId,
                    messageId: msg.messageId,
                    senderId: msg.senderId,
                  });
                }

                const { text: reply, media, interactive } = await handleMetaInputWithMedia(
                  msg.senderId,
                  msg.textBody,
                  msg.channel,
                  dbAdmin,
                  {
                    mediaAttachment: msg.mediaAttachment,
                    catalogOrder: msg.catalogOrder,
                    senderName: msg.senderName,
                  }
                );

                await sendMetaOutboundMessage({
                  channel: msg.channel,
                  recipientId: msg.senderId,
                  text: reply,
                  phoneNumberId: msg.phoneNumberId,
                  media,
                  interactive,
                });

                if (dbAdmin) {
                  await dbAdmin.collection('meta_chats').add({
                    channel: msg.channel,
                    senderId: msg.senderId,
                    messageId: msg.messageId || undefined,
                    message: msg.textBody,
                    reply,
                    mediaCount: media.length,
                    timestamp: new Date(),
                  });
                }
              } catch (innerErr) {
                console.error('[Meta Webhook Vercel] Error processing message:', innerErr);
              } finally {
                resolve();
              }
            });
          });
        }
      };

      if (incomingMessages.length === 0 && incomingStatuses.length === 0) {
        return res.status(200).send('EVENT_RECEIVED');
      }

      const workPromise = processMessages();
      const canRunInBackground = scheduleBackgroundWork(workPromise);

      if (canRunInBackground) {
        // Acknowledge Meta immediately to prevent timeouts and duplicate retries
        return res.status(200).send('EVENT_RECEIVED');
      }

      // Serverless fallback without waitUntil: guard with timeout so Meta never hangs indefinitely
      await Promise.race([
        workPromise,
        new Promise<void>((resolve) => setTimeout(resolve, 12000)),
      ]);
      return res.status(200).send('EVENT_RECEIVED');
    }

    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ message: 'Method Not Allowed' });
  } catch (error) {
    console.error('[Meta Webhook Vercel] Fatal error:', error);
    return res.status(500).json({ status: 'error' });
  }
}

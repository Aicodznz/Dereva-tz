import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyAdminRequest } from '../_lib/adminAuth';
import { applyCorsHeaders } from '../_lib/userAuth';
import { getFirestoreDb } from '../_lib/getFirestoreDb';
import { handleMetaInputWithMedia } from '../_lib/metaBot';
import { addMessageToHistory } from '../_lib/historyStore';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (applyCorsHeaders(req, res)) {
    return;
  }

  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', ['POST']);
      return res.status(405).json({ message: 'Method Not Allowed' });
    }

    const dbAdmin = getFirestoreDb();
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if (adminAuth.ok === false) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }

    const { senderId, message, channel, audioBase64, imageBase64, videoBase64, mimeType, caption, catalogOrder } = req.body || {};
    const effectiveMessage =
      message ||
      (audioBase64 ? '__WA_VOICE_NOTE__' : '') ||
      (videoBase64 ? (caption ? `__WA_VIDEO__:${caption}` : '__WA_VIDEO__') : '') ||
      (imageBase64 ? (caption ? `__WA_IMAGE__:${caption}` : '__WA_IMAGE__') : '') ||
      (catalogOrder ? `__WA_CATALOG_ORDER__:${JSON.stringify(catalogOrder)}` : '');

    if (!senderId || !effectiveMessage || !channel) {
      return res.status(400).json({ error: 'senderId, message, and channel are required' });
    }

    const { text: reply, media, interactive } = await handleMetaInputWithMedia(
      senderId,
      effectiveMessage,
      channel,
      dbAdmin,
      { audioBase64, imageBase64, videoBase64, mimeType, caption, catalogOrder }
    );

    addMessageToHistory(channel, senderId, effectiveMessage, reply);

    if (dbAdmin) {
      try {
        await dbAdmin.collection('meta_chats').add({
          channel,
          senderId,
          message: effectiveMessage,
          reply,
          mediaCount: media.length,
          timestamp: new Date(),
        });
      } catch (err) {
        console.warn('[Meta Simulator Vercel] Could not write chat to Firestore:', err);
      }
    }

    return res.status(200).json({ reply, media, interactive, status: 'success' });
  } catch (error) {
    console.error('[Meta Simulator Vercel] Processing error:', error);
    return res.status(500).json({ error: 'Failed to simulate Meta response' });
  }
}

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyAdminRequest } from '../_lib/adminAuth';
import { applyCorsHeaders } from '../_lib/userAuth';
import { getFirestoreDb } from '../_lib/getFirestoreDb';
import {
  getMetaWelcomeSettings,
  saveMetaWelcomeSettings,
  syncMetaConversationalAutomation,
  getMetaConversationalAutomationStatus,
} from '../_lib/metaBot';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (applyCorsHeaders(req, res)) {
    return;
  }

  try {
    const dbAdmin = getFirestoreDb();
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if (adminAuth.ok === false) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }

    if (req.method === 'GET') {
      const settings = await getMetaWelcomeSettings(dbAdmin);
      const phoneId =
        typeof req.query.phoneNumberId === 'string'
          ? req.query.phoneNumberId
          : settings.phoneNumberId;
      const metaStatus = await getMetaConversationalAutomationStatus(phoneId);
      return res.status(200).json({ status: 'ok', settings, metaStatus });
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      const syncToMeta = body.syncToMeta !== false;
      if (syncToMeta) {
        const result = await syncMetaConversationalAutomation(body, dbAdmin);
        const metaStatus = await getMetaConversationalAutomationStatus(
          result.phoneNumberId || result.settings.phoneNumberId
        );
        return res.status(200).json({ status: 'ok', ...result, metaStatus });
      }
      const settings = await saveMetaWelcomeSettings(body, dbAdmin);
      const metaStatus = await getMetaConversationalAutomationStatus(settings.phoneNumberId);
      return res.status(200).json({
        status: 'ok',
        settings,
        synced: false,
        message: 'Mipangilio ya ujumbe wa karibu imehifadhiwa kwenye mfumo.',
        metaStatus,
      });
    }

    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ message: 'Method Not Allowed' });
  } catch (error) {
    console.error('[Meta Welcome Config Vercel] Error:', error);
    return res.status(500).json({
      error: 'Failed to handle welcome config',
    });
  }
}

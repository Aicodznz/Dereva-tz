import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCorsHeaders, verifyUserBearerToken } from '../_lib/userAuth';
import { getFirestoreDb } from '../_lib/getFirestoreDb';
import { notifyVendorNewOrderToWhatsApp } from '../_lib/metaBot';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (applyCorsHeaders(req, res)) {
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const authRes = await verifyUserBearerToken(req.headers.authorization);
    if (!authRes.ok) {
      return res.status(authRes.status || 401).json({ error: authRes.error || 'Unauthorized' });
    }

    const { orderId, orderData } = req.body || {};
    if (!orderId) {
      return res.status(400).json({ error: 'orderId is required' });
    }

    const dbAdmin = getFirestoreDb();
    const result = await notifyVendorNewOrderToWhatsApp({ orderId, orderData }, dbAdmin);
    return res.status(200).json({ status: 'ok', ...result });
  } catch (err) {
    console.error('[Vendor Order Notify Vercel] Error:', err);
    return res.status(500).json({ error: 'Failed to notify vendor on WhatsApp' });
  }
}

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyAdminRequest } from '../_lib/adminAuth';
import { applyCorsHeaders } from '../_lib/userAuth';
import { clearHistory } from '../_lib/historyStore';
import { getFirestoreDb } from '../_lib/getFirestoreDb';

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

    clearHistory();
    console.log('[Meta Clear Logs] Logs successfully cleared by admin.');
    return res.status(200).json({ status: 'success', message: 'Logs cleared successfully' });
  } catch (error) {
    console.error('[Meta Clear Logs] Error:', error);
    return res.status(500).json({ error: 'Failed to clear logs' });
  }
}

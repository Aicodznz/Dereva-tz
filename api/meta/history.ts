import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyAdminRequest } from '../_lib/adminAuth';
import { applyCorsHeaders } from '../_lib/userAuth';
import { getFirestoreDb } from '../_lib/getFirestoreDb';
import { getHistory } from '../_lib/historyStore';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (applyCorsHeaders(req, res)) {
    return;
  }

  try {
    if (req.method !== 'GET') {
      res.setHeader('Allow', ['GET']);
      return res.status(405).json({ message: 'Method Not Allowed' });
    }

    const dbAdmin = getFirestoreDb();
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if (adminAuth.ok === false) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }

    const chats = getHistory();
    return res.status(200).json({ chats });
  } catch (error) {
    console.error('[Meta History Vercel] Error:', error);
    return res.status(500).json({ error: 'Failed to fetch history' });
  }
}

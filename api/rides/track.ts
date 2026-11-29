import { getFirestoreDb } from '../_lib/getFirestoreDb';
import { lookupPublicRideByIdOrCode, pingPublicRideViewer } from '../_lib/publicRideTracker';

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const dbAdmin = getFirestoreDb();
    if (req.method === 'POST') {
      const rideId = String(req.body?.rideId || req.query?.id || '').trim();
      const viewerId = String(req.body?.viewerId || '').trim();
      const remove = Boolean(req.body?.remove);
      const ok = await pingPublicRideViewer(dbAdmin, rideId, viewerId, remove);
      return res.status(200).json({ ok });
    }

    const idOrCode = typeof req.query?.id === 'string' ? req.query.id : typeof req.query?.code === 'string' ? req.query.code : '';
    if (!idOrCode.trim()) {
      return res.status(400).json({ found: false, ride: null, error: 'Missing ride id or booking code' });
    }

    const result = await lookupPublicRideByIdOrCode(dbAdmin, idOrCode);
    return res.status(200).json(result);
  } catch (err: any) {
    console.error('[Vercel Rides Track] Error:', err);
    return res.status(500).json({ found: false, ride: null, error: 'Failed to load ride' });
  }
}

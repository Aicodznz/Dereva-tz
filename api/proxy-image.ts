import type { VercelRequest, VercelResponse } from '@vercel/node';
import { fetchGuardedImageBuffer } from './_lib/imageProxyGuard.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  const rawUrl = Array.isArray(req.query.url) ? req.query.url[0] : req.query.url;
  if (!rawUrl || typeof rawUrl !== 'string') {
    return res.status(400).send('url parameter is required');
  }

  const fetched = await fetchGuardedImageBuffer(rawUrl);
  if (!fetched.ok || !fetched.buffer) {
    return res.status(fetched.status).send(fetched.error || 'Error proxying image');
  }

  res.setHeader('Content-Type', fetched.contentType || 'image/png');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.status(200).send(fetched.buffer);
}

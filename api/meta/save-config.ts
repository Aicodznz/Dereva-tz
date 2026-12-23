import type { VercelRequest, VercelResponse } from '@vercel/node';
import fs from 'fs';
import path from 'path';
import { verifyAdminRequest } from '../_lib/adminAuth';
import { applyCorsHeaders } from '../_lib/userAuth';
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

    const config = req.body;
    if (!config || typeof config !== 'object') {
      return res.status(400).json({ error: 'Missing config body' });
    }

    const localPath = path.join(process.cwd(), 'meta_config.json');
    let existing: Record<string, any> = {};
    if (fs.existsSync(localPath)) {
      try {
        existing = JSON.parse(fs.readFileSync(localPath, 'utf8')) || {};
      } catch {
        existing = {};
      }
    }
    const merged = {
      ...existing,
      ...config,
      ...(existing.welcomeSettings && !config.welcomeSettings ? { welcomeSettings: existing.welcomeSettings } : {}),
    };
    fs.writeFileSync(localPath, JSON.stringify(merged, null, 2), 'utf8');

    console.log('[Meta Config Save] Config successfully saved by admin.');
    return res.status(200).json({ status: 'success', message: 'Config saved successfully' });
  } catch (error) {
    console.error('[Meta Config Save] Error saving config:', error);
    return res.status(500).json({ error: 'Failed to save config' });
  }
}

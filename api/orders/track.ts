import { getFirestoreDb } from '../_lib/getFirestoreDb';
import { lookupCustomerAllTrackables } from '../_lib/metaBot';
import { applyCorsHeaders, authorizePortalRole, authorizeWalletOwnerOrAdmin, normalizeTz9Digits } from '../_lib/userAuth';

export default async function handler(req: any, res: any) {
  if (applyCorsHeaders(req, res)) return;
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed', items: [] });
  }

  try {
    const dbAdmin = getFirestoreDb();
    const rawPhone = typeof req.query?.phone === 'string' ? req.query.phone.trim() : '';
    const rawUid = typeof req.query?.uid === 'string' ? req.query.uid.trim() : '';
    const code = typeof req.query?.code === 'string' ? req.query.code.trim() : '';
    const senderId = typeof req.query?.senderId === 'string' ? req.query.senderId.trim() : '';

    const adminCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, ['admin']);
    let callerUid = adminCheck.ok ? adminCheck.user?.uid || '' : '';
    let isAdmin = adminCheck.ok;

    if (!isAdmin) {
      const ownerAuth = await authorizeWalletOwnerOrAdmin(req.headers.authorization, dbAdmin, {
        uid: rawUid || undefined,
        phone: rawPhone || undefined,
      });
      if (!ownerAuth.ok) {
        return res.status(ownerAuth.status || 401).json({
          error: ownerAuth.error || 'Tafadhali ingia kwenye akaunti yako kwanza.',
          items: [],
        });
      }
      isAdmin = ownerAuth.via === 'admin';
      callerUid = ownerAuth.callerUid || '';
    }

    const effectiveUid = isAdmin ? rawUid : (callerUid || rawUid);
    if (!rawPhone && !effectiveUid && !code && !senderId) {
      return res.status(200).json({ items: [] });
    }

    let items = await lookupCustomerAllTrackables(dbAdmin, {
      phone: rawPhone,
      uid: effectiveUid,
      code,
      senderId,
    });

    if (!isAdmin && callerUid) {
      const callerPhone9 = normalizeTz9Digits(rawPhone);
      items = (items || []).filter((it: any) => {
        const raw = it?.raw || {};
        const docUid = String(raw.customerId || raw.passengerId || raw.userId || raw.uid || '').trim();
        if (docUid && docUid === callerUid) return true;
        const docPhone9 = normalizeTz9Digits(
          raw.customerPhone || raw.phone || raw.phoneNumber || raw.senderPhone || raw.customerInfo?.phone || ''
        );
        return Boolean(callerPhone9 && docPhone9 && docPhone9 === callerPhone9);
      });
    }

    return res.status(200).json({ items });
  } catch (err: any) {
    console.error('[Vercel Orders Track] Error:', err);
    return res.status(500).json({ error: 'Failed to load orders', items: [] });
  }
}

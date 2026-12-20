import { cleanUndefined } from '../getFirestoreDb.js';
import { removeSenderFromHistory } from '../historyStore.js';

export interface MetaAdminCustomerRecord {
  id: string;
  senderId: string;
  channel: 'whatsapp' | 'messenger' | 'instagram';
  name: string;
  phone: string;
  lang: 'sw' | 'en';
  blocked: boolean;
  status: 'active' | 'blocked';
  blockedReason?: string;
  blockedAt?: number | null;
  step?: string;
  service?: string;
  lastLocationName?: string;
  createdAt: number;
  lastActiveAt: number;
}

export interface MetaCustomerAdminDeps {
  metaCustomers: Map<string, any>;
  metaSessions: Map<string, any>;
  readLocalMetaCustomersMap: () => Record<string, any>;
  writeLocalMetaCustomersMap: (map: Record<string, any>) => void;
  getMetaCustomerProfile: (senderId: string, channel: 'whatsapp' | 'messenger' | 'instagram', dbAdmin: any) => Promise<any>;
  getMetaSession: (senderId: string, channel: 'whatsapp' | 'messenger' | 'instagram', dbAdmin: any) => Promise<any>;
}

export async function isMetaCustomerBlockedImpl(
  deps: MetaCustomerAdminDeps,
  senderId: string,
  channel: 'whatsapp' | 'messenger' | 'instagram',
  dbAdmin?: any,
  existingProfile?: any | null
): Promise<{ blocked: boolean; reason?: string }> {
  const key = `${channel}:${senderId}`;

  if (existingProfile?.blocked || existingProfile?.status === 'blocked') {
    return { blocked: true, reason: existingProfile.blockedReason };
  }

  const localMap = deps.readLocalMetaCustomersMap();
  const localRec = localMap[key];
  if (localRec?.blocked || localRec?.status === 'blocked') {
    return { blocked: true, reason: localRec.blockedReason };
  }

  if (dbAdmin) {
    try {
      const custSnap = await dbAdmin.collection('meta_customers').doc(key).get();
      if (custSnap.exists) {
        const d = custSnap.data() || {};
        if (d.blocked === true || d.status === 'blocked') {
          return { blocked: true, reason: d.blockedReason };
        }
      }
      const cleanId = senderId.replace(/[^a-zA-Z0-9]/g, '');
      if (cleanId) {
        const userSnap = await dbAdmin.collection('users').doc(`meta-${channel}-${cleanId}`).get();
        if (userSnap.exists) {
          const ud = userSnap.data() || {};
          if (ud.status === 'blocked' || ud.blocked === true) {
            return { blocked: true, reason: ud.blockedReason };
          }
        }
      }
    } catch (err) {
      console.warn('[Meta Block Check] Firestore check warning:', err);
    }
  } else {
    const cached = deps.metaCustomers.get(key);
    if (cached?.blocked || cached?.status === 'blocked') {
      return { blocked: true, reason: cached.blockedReason };
    }
  }

  return { blocked: false };
}

export async function listMetaCustomersForAdminImpl(
  deps: MetaCustomerAdminDeps,
  dbAdmin?: any,
  opts?: { channel?: string; search?: string }
): Promise<MetaAdminCustomerRecord[]> {
  const records = new Map<string, MetaAdminCustomerRecord>();

  const normalizeEpoch = (val: any): number => {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    if (typeof val?.toMillis === 'function') return val.toMillis();
    if (typeof val?._seconds === 'number') return val._seconds * 1000;
    const parsed = Date.parse(String(val));
    return Number.isNaN(parsed) ? 0 : parsed;
  };

  const upsertRecord = (
    partial: Partial<MetaAdminCustomerRecord> & {
      channel: 'whatsapp' | 'messenger' | 'instagram';
      senderId: string;
    }
  ) => {
    const id = `${partial.channel}:${partial.senderId}`;
    const existing = records.get(id);
    const digits = partial.senderId.replace(/\D/g, '');
    const defaultPhone = partial.channel === 'whatsapp' && digits.length >= 9 ? `+${digits}` : partial.senderId;
    const nextBlocked =
      typeof partial.blocked === 'boolean'
        ? partial.blocked
        : existing?.blocked ?? false;
    records.set(id, {
      id,
      senderId: partial.senderId,
      channel: partial.channel,
      name: partial.name || existing?.name || 'Mteja wa WhatsApp',
      phone: partial.phone || existing?.phone || defaultPhone,
      lang: (partial.lang || existing?.lang || 'sw') as 'sw' | 'en',
      blocked: nextBlocked,
      status: nextBlocked ? 'blocked' : 'active',
      blockedReason: partial.blockedReason !== undefined ? partial.blockedReason : existing?.blockedReason,
      blockedAt: partial.blockedAt !== undefined ? partial.blockedAt : existing?.blockedAt,
      step: partial.step || existing?.step,
      service: partial.service || existing?.service,
      lastLocationName: partial.lastLocationName || existing?.lastLocationName,
      createdAt: partial.createdAt || existing?.createdAt || Date.now(),
      lastActiveAt: Math.max(partial.lastActiveAt || 0, existing?.lastActiveAt || 0, partial.createdAt || 0) || Date.now(),
    });
  };

  const localMap = deps.readLocalMetaCustomersMap();
  for (const prof of [...Object.values(localMap), ...Array.from(deps.metaCustomers.values())]) {
    if (!prof?.senderId || !prof?.channel) continue;
    upsertRecord({
      senderId: prof.senderId,
      channel: prof.channel,
      name: prof.name || (prof.channel === 'whatsapp' ? 'Mteja wa WhatsApp' : 'Mteja'),
      phone: prof.phone || prof.senderId,
      lang: prof.lang || 'sw',
      blocked: Boolean(prof.blocked || prof.status === 'blocked'),
      blockedReason: prof.blockedReason,
      blockedAt: prof.blockedAt,
      lastLocationName: prof.lastLocation?.name,
      createdAt: normalizeEpoch(prof.createdAt) || Date.now(),
      lastActiveAt: normalizeEpoch(prof.updatedAt || prof.createdAt) || Date.now(),
    });
  }

  for (const sess of Array.from(deps.metaSessions.values())) {
    if (!sess?.senderId || !sess?.channel) continue;
    upsertRecord({
      senderId: sess.senderId,
      channel: sess.channel,
      name: sess.details?.customerName,
      phone: sess.details?.phone,
      lang: sess.details?.lang,
      step: sess.step,
      service: sess.service,
      lastLocationName: sess.details?.lastLocation?.name,
      lastActiveAt: normalizeEpoch(sess.lastUpdated),
    });
  }

  if (dbAdmin) {
    try {
      const [custSnap, sessSnap, usersSnap] = await Promise.all([
        dbAdmin.collection('meta_customers').limit(400).get(),
        dbAdmin.collection('meta_sessions').limit(400).get(),
        dbAdmin.collection('users').where('channel', 'in', ['whatsapp', 'messenger', 'instagram']).limit(400).get().catch(() => ({ docs: [] })),
      ]);

      for (const docItem of custSnap.docs) {
        const d = docItem.data() || {};
        const docId = String(docItem.id || '');
        const splitIdx = docId.indexOf(':');
        const ch = (d.channel || (splitIdx > 0 ? docId.slice(0, splitIdx) : 'whatsapp')) as 'whatsapp' | 'messenger' | 'instagram';
        const sid = String(d.senderId || (splitIdx > 0 ? docId.slice(splitIdx + 1) : docId)).trim();
        if (!sid || docId.startsWith('dedup_')) continue;
        upsertRecord({
          senderId: sid,
          channel: ch,
          name: d.name,
          phone: d.phone,
          lang: d.lang,
          blocked: Boolean(d.blocked === true || d.status === 'blocked'),
          blockedReason: d.blockedReason,
          blockedAt: normalizeEpoch(d.blockedAt) || null,
          lastLocationName: d.lastLocation?.name,
          createdAt: normalizeEpoch(d.createdAt),
          lastActiveAt: normalizeEpoch(d.updatedAt || d.createdAt),
        });
      }

      for (const docItem of sessSnap.docs) {
        const docId = String(docItem.id || '');
        if (docId.startsWith('dedup_')) continue;
        const d = docItem.data() || {};
        if (d.type === 'webhook_dedup') continue;
        const splitIdx = docId.indexOf(':');
        const ch = (d.channel || (splitIdx > 0 ? docId.slice(0, splitIdx) : 'whatsapp')) as 'whatsapp' | 'messenger' | 'instagram';
        const sid = String(d.senderId || (splitIdx > 0 ? docId.slice(splitIdx + 1) : docId)).trim();
        if (!sid) continue;
        upsertRecord({
          senderId: sid,
          channel: ch,
          name: d.details?.customerName,
          phone: d.details?.phone,
          lang: d.details?.lang,
          step: d.step,
          service: d.service,
          lastLocationName: d.details?.lastLocation?.name,
          lastActiveAt: normalizeEpoch(d.lastUpdated),
        });
      }

      for (const uDoc of usersSnap.docs) {
        const u = uDoc.data() || {};
        const sid = String(u.metaSenderId || '').trim();
        const ch = (u.channel || 'whatsapp') as 'whatsapp' | 'messenger' | 'instagram';
        if (!sid) continue;
        const id = `${ch}:${sid}`;
        const existing = records.get(id);
        upsertRecord({
          senderId: sid,
          channel: ch,
          name: existing?.name || u.displayName || u.name,
          phone: existing?.phone || u.phone,
          blocked: existing ? existing.blocked || u.status === 'blocked' : u.status === 'blocked',
          lastActiveAt: existing?.lastActiveAt || normalizeEpoch(u.updatedAt),
        });
      }
    } catch (err) {
      console.warn('[Meta Customers List] Firestore read warning:', err);
    }
  }

  let list = Array.from(records.values());
  if (opts?.channel && opts.channel !== 'all') {
    list = list.filter((c) => c.channel === opts.channel);
  }
  if (opts?.search && opts.search.trim()) {
    const q = opts.search.trim().toLowerCase();
    list = list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.senderId.toLowerCase().includes(q)
    );
  }

  return list.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
}

export async function setMetaCustomerBlockedStateImpl(
  deps: MetaCustomerAdminDeps,
  params: {
    channel: 'whatsapp' | 'messenger' | 'instagram';
    senderId: string;
    blocked: boolean;
    reason?: string;
  },
  dbAdmin?: any
): Promise<MetaAdminCustomerRecord> {
  const { channel, senderId, blocked, reason } = params;
  const key = `${channel}:${senderId}`;
  const cleanDigits = senderId.replace(/\D/g, '');
  const defaultPhone = channel === 'whatsapp' && cleanDigits.length >= 9 ? `+${cleanDigits}` : senderId;

  const existingProfile = await deps.getMetaCustomerProfile(senderId, channel, dbAdmin);
  const existingSession =
    deps.metaSessions.get(key) || (await deps.getMetaSession(senderId, channel, dbAdmin).catch(() => null));
  const rawCandidateName = String(existingProfile?.name || existingSession?.details?.customerName || '').trim();
  const isRawPhone = /^\+?\d{7,15}$/.test(rawCandidateName.replace(/[\s-]/g, ''));
  const resolvedName =
    rawCandidateName && !isRawPhone
      ? rawCandidateName
      : channel === 'whatsapp'
      ? 'Mteja wa WhatsApp'
      : 'Mteja';
  const resolvedPhone = existingProfile?.phone || existingSession?.details?.phone || defaultPhone;
  const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 240) : undefined;

  const nextProfile = {
    ...(existingProfile || {}),
    senderId,
    channel,
    name: resolvedName,
    phone: resolvedPhone,
    lang: existingProfile?.lang || existingSession?.details?.lang || 'sw',
    blocked,
    status: blocked ? 'blocked' : 'active',
    blockedReason: blocked ? cleanReason || 'Imesitishwa na Admin' : undefined,
    blockedAt: blocked ? Date.now() : null,
    createdAt: existingProfile?.createdAt || Date.now(),
    updatedAt: Date.now(),
  };

  deps.metaCustomers.set(key, nextProfile);
  const localMap = deps.readLocalMetaCustomersMap();
  localMap[key] = nextProfile;
  deps.writeLocalMetaCustomersMap(localMap);

  if (dbAdmin) {
    try {
      await dbAdmin.collection('meta_customers').doc(key).set(
        cleanUndefined({
          ...nextProfile,
          ...(blocked ? {} : { blockedReason: null, blockedAt: null }),
        }),
        { merge: true }
      );
      const cleanId = senderId.replace(/[^a-zA-Z0-9]/g, '');
      if (cleanId) {
        const userRef = dbAdmin.collection('users').doc(`meta-${channel}-${cleanId}`);
        const userSnap = await userRef.get();
        if (userSnap.exists) {
          await userRef.set(
            {
              status: blocked ? 'blocked' : 'active',
              blocked,
              ...(blocked && cleanReason ? { blockedReason: cleanReason } : { blockedReason: null }),
              updatedAt: new Date(),
            },
            { merge: true }
          );
        }
      }
    } catch (err) {
      console.warn('[Meta Customer Block] Firestore update warning:', err);
    }
  }

  return {
    id: key,
    senderId,
    channel,
    name: nextProfile.name,
    phone: nextProfile.phone,
    lang: (nextProfile.lang || 'sw') as 'sw' | 'en',
    blocked: Boolean(nextProfile.blocked),
    status: nextProfile.blocked ? 'blocked' : 'active',
    blockedReason: nextProfile.blockedReason,
    blockedAt: nextProfile.blockedAt,
    step: existingSession?.step,
    service: existingSession?.service,
    lastLocationName: nextProfile.lastLocation?.name || existingSession?.details?.lastLocation?.name,
    createdAt: nextProfile.createdAt,
    lastActiveAt: Date.now(),
  };
}

export async function deleteMetaCustomerCompletelyImpl(
  deps: MetaCustomerAdminDeps,
  params: {
    channel: 'whatsapp' | 'messenger' | 'instagram';
    senderId: string;
  },
  dbAdmin?: any
): Promise<{ deleted: boolean; key: string }> {
  const { channel, senderId } = params;
  const trimmedSender = String(senderId || '').trim();
  const key = `${channel}:${trimmedSender}`;
  const digits = trimmedSender.replace(/\D/g, '');
  const candidateSenders = Array.from(
    new Set([
      trimmedSender,
      ...(channel === 'whatsapp' && digits.length >= 9 ? [digits, `+${digits}`] : []),
    ])
  ).filter(Boolean);
  const candidateKeys = Array.from(new Set(candidateSenders.map((sid) => `${channel}:${sid}`)));

  for (const candKey of candidateKeys) {
    deps.metaCustomers.delete(candKey);
    deps.metaSessions.delete(candKey);
  }
  if (digits.length >= 9) {
    for (const [k, v] of Array.from(deps.metaCustomers.entries())) {
      if (v?.channel === channel && String(v?.senderId || '').replace(/\D/g, '') === digits) {
        deps.metaCustomers.delete(k);
      }
    }
    for (const [k, v] of Array.from(deps.metaSessions.entries())) {
      if (v?.channel === channel && String(v?.senderId || '').replace(/\D/g, '') === digits) {
        deps.metaSessions.delete(k);
      }
    }
  }

  const localMap = deps.readLocalMetaCustomersMap();
  let localChanged = false;
  for (const [lk, lv] of Object.entries(localMap)) {
    const sameKey = candidateKeys.includes(lk);
    const sameDigits =
      digits.length >= 9 &&
      lv?.channel === channel &&
      String(lv?.senderId || '').replace(/\D/g, '') === digits;
    if (sameKey || sameDigits) {
      delete localMap[lk];
      localChanged = true;
    }
  }
  if (localChanged) {
    deps.writeLocalMetaCustomersMap(localMap);
  }

  removeSenderFromHistory(channel, trimmedSender);

  if (dbAdmin) {
    try {
      const directDeletes: Promise<any>[] = [];
      for (const candKey of candidateKeys) {
        directDeletes.push(dbAdmin.collection('meta_customers').doc(candKey).delete());
        directDeletes.push(dbAdmin.collection('meta_sessions').doc(candKey).delete());
      }
      for (const candSender of candidateSenders) {
        const cleanId = candSender.replace(/[^a-zA-Z0-9]/g, '');
        if (cleanId) {
          directDeletes.push(dbAdmin.collection('users').doc(`meta-${channel}-${cleanId}`).delete());
        }
      }
      await Promise.allSettled(directDeletes);

      for (const candSender of candidateSenders) {
        const [custQ, sessQ, usersQ, chatsQ] = await Promise.all([
          dbAdmin.collection('meta_customers').where('senderId', '==', candSender).limit(20).get().catch(() => null),
          dbAdmin.collection('meta_sessions').where('senderId', '==', candSender).limit(20).get().catch(() => null),
          dbAdmin.collection('users').where('metaSenderId', '==', candSender).limit(20).get().catch(() => null),
          dbAdmin.collection('meta_chats').where('senderId', '==', candSender).limit(50).get().catch(() => null),
        ]);

        const batch = typeof dbAdmin.batch === 'function' ? dbAdmin.batch() : null;
        const refsToDelete: any[] = [];
        for (const snap of [custQ, sessQ, usersQ, chatsQ]) {
          if (!snap || snap.empty) continue;
          for (const d of snap.docs) {
            const dChan = d.data()?.channel;
            if (!dChan || dChan === channel) {
              refsToDelete.push(d.ref);
            }
          }
        }
        if (refsToDelete.length > 0) {
          if (batch) {
            refsToDelete.forEach((ref) => batch.delete(ref));
            await batch.commit().catch(() => {});
          } else {
            await Promise.allSettled(refsToDelete.map((ref) => ref.delete?.()));
          }
        }
      }
    } catch (err) {
      console.warn('[Meta Customer Delete] Firestore delete warning:', err);
    }
  }

  return { deleted: true, key };
}

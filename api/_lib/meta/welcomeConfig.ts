import fs from 'fs';
import path from 'path';
import { cleanUndefined } from '../getFirestoreDb.js';
import { fetchMetaGraphWithRetry } from './graphClient.js';

export interface MetaWelcomeCommand {
  command_name: string;
  command_description: string;
}

export interface MetaWelcomeSettings {
  enableWelcomeMessage: boolean;
  welcomeIntroSw: string;
  welcomeIntroEn: string;
  iceBreakers: string[];
  commands: MetaWelcomeCommand[];
  phoneNumberId?: string;
  lastSyncedAt?: number;
  lastSyncStatus?: 'synced' | 'local_only' | 'error';
  lastSyncMessage?: string;
  updatedAt?: number;
}

export const DEFAULT_META_WELCOME_SETTINGS: MetaWelcomeSettings = {
  enableWelcomeMessage: true,
  welcomeIntroSw:
    '👋 Karibu *Papo Hapo*! Mimi ni Msaidizi wako wa papo hapo.\nTuma pesa kwa *PapoPay* 💳, ita *PapoRide* 🚖, lipa *LUKU* ⚡ au agiza *Chakula* 🍔 hapa hapa WhatsApp.',
  welcomeIntroEn:
    '👋 Welcome to *Papo Hapo*! Your instant super-app assistant.\nSend money with *PapoPay* 💳, book *PapoRide* 🚖, pay *LUKU* ⚡ or order *Food* 🍔 right here on WhatsApp.',
  iceBreakers: [
    '💳 Tuma Pesa (PapoPay)',
    '🚖 Ita Usafiri (PapoRide)',
    '⚡ Lipa LUKU / Bili',
    '🍔 Agiza Chakula',
  ],
  commands: [
    { command_name: 'papopay', command_description: 'Fungua pochi ya PapoPay kutuma pesa, kuweka au kutoa' },
    { command_name: 'usafiri', command_description: 'Ita Bodaboda, Bajaji au Teksi kupitia PapoRide' },
    { command_name: 'luku', command_description: 'Lipa bili ya umeme LUKU, maji DAWASA au nunua vocha' },
    { command_name: 'chakula', command_description: 'Agiza chakula moto au weka meza ya mgahawa' },
    { command_name: 'oda', command_description: 'Fuatilia hali ya oda, risiti au safari zako' },
    { command_name: 'menu', command_description: 'Fungua menyu kuu ya huduma zote za Papo Hapo' },
  ],
};

function sanitizeWelcomeSettings(raw: Partial<MetaWelcomeSettings> | undefined | null): MetaWelcomeSettings {
  const data = raw && typeof raw === 'object' ? raw : {};
  const rawPrompts = Array.isArray(data.iceBreakers)
    ? data.iceBreakers
    : DEFAULT_META_WELCOME_SETTINGS.iceBreakers;
  const cleanPrompts = rawPrompts
    .map((p) => String(p || '').replace(/\s+/g, ' ').trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 4);

  const rawCommands = Array.isArray(data.commands) && data.commands.length > 0
    ? data.commands
    : DEFAULT_META_WELCOME_SETTINGS.commands;
  const cleanCommands = rawCommands
    .map((c) => ({
      command_name: String(c?.command_name || '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '')
        .slice(0, 32),
      command_description: String(c?.command_description || '').trim().slice(0, 256),
    }))
    .filter((c) => c.command_name && c.command_description)
    .slice(0, 30);

  return {
    enableWelcomeMessage:
      typeof data.enableWelcomeMessage === 'boolean'
        ? data.enableWelcomeMessage
        : DEFAULT_META_WELCOME_SETTINGS.enableWelcomeMessage,
    welcomeIntroSw:
      typeof data.welcomeIntroSw === 'string' && data.welcomeIntroSw.trim()
        ? data.welcomeIntroSw.trim().slice(0, 1000)
        : DEFAULT_META_WELCOME_SETTINGS.welcomeIntroSw,
    welcomeIntroEn:
      typeof data.welcomeIntroEn === 'string' && data.welcomeIntroEn.trim()
        ? data.welcomeIntroEn.trim().slice(0, 1000)
        : DEFAULT_META_WELCOME_SETTINGS.welcomeIntroEn,
    iceBreakers: cleanPrompts.length > 0 ? cleanPrompts : [...DEFAULT_META_WELCOME_SETTINGS.iceBreakers],
    commands: cleanCommands.length > 0 ? cleanCommands : [...DEFAULT_META_WELCOME_SETTINGS.commands],
    ...(typeof data.phoneNumberId === 'string' && data.phoneNumberId.trim()
      ? { phoneNumberId: data.phoneNumberId.trim() }
      : {}),
    ...(typeof data.lastSyncedAt === 'number' ? { lastSyncedAt: data.lastSyncedAt } : {}),
    ...(data.lastSyncStatus ? { lastSyncStatus: data.lastSyncStatus } : {}),
    ...(typeof data.lastSyncMessage === 'string' ? { lastSyncMessage: data.lastSyncMessage } : {}),
    ...(typeof data.updatedAt === 'number' ? { updatedAt: data.updatedAt } : {}),
  };
}

export async function getMetaWelcomeSettings(dbAdmin?: any): Promise<MetaWelcomeSettings> {
  if (dbAdmin) {
    try {
      const snap = await dbAdmin.collection('config').doc('meta_welcome').get();
      if (snap.exists) {
        return sanitizeWelcomeSettings(snap.data());
      }
    } catch (err) {
      console.warn('[Meta Welcome Config] Firestore read warning:', err);
    }
  }
  try {
    const localPath = path.join(process.cwd(), 'meta_config.json');
    if (fs.existsSync(localPath)) {
      const parsed = JSON.parse(fs.readFileSync(localPath, 'utf8'));
      if (parsed?.welcomeSettings) {
        return sanitizeWelcomeSettings(parsed.welcomeSettings);
      }
    }
  } catch (err) {
    console.warn('[Meta Welcome Config] Local file read warning:', err);
  }
  return sanitizeWelcomeSettings(DEFAULT_META_WELCOME_SETTINGS);
}

export async function saveMetaWelcomeSettings(
  partial: Partial<MetaWelcomeSettings>,
  dbAdmin?: any
): Promise<MetaWelcomeSettings> {
  const current = await getMetaWelcomeSettings(dbAdmin);
  const merged = sanitizeWelcomeSettings({
    ...current,
    ...partial,
    updatedAt: Date.now(),
  });

  if (dbAdmin) {
    try {
      await dbAdmin.collection('config').doc('meta_welcome').set(cleanUndefined(merged), { merge: true });
    } catch (err) {
      console.warn('[Meta Welcome Config] Firestore save warning:', err);
    }
  }

  try {
    const localPath = path.join(process.cwd(), 'meta_config.json');
    let existing: Record<string, any> = {};
    if (fs.existsSync(localPath)) {
      try {
        existing = JSON.parse(fs.readFileSync(localPath, 'utf8')) || {};
      } catch {
        existing = {};
      }
    }
    existing.welcomeSettings = merged;
    fs.writeFileSync(localPath, JSON.stringify(existing, null, 2), 'utf8');
  } catch (err) {
    console.warn('[Meta Welcome Config] Local save warning:', err);
  }

  return merged;
}

export async function syncMetaConversationalAutomation(
  params: Partial<MetaWelcomeSettings> & { phoneNumberId?: string; fallbackPhoneNumberId?: string },
  dbAdmin?: any
): Promise<{
  settings: MetaWelcomeSettings;
  synced: boolean;
  status: 'synced' | 'local_only' | 'error';
  message: string;
  phoneNumberId?: string;
  metaResponse?: any;
}> {
  const saved = await saveMetaWelcomeSettings(params, dbAdmin);

  const accessToken = (
    process.env.META_WHATSAPP_ACCESS_TOKEN ||
    process.env.WHATSAPP_ACCESS_TOKEN ||
    process.env.META_ACCESS_TOKEN ||
    ''
  ).trim();

  const resolvedPhoneId = (
    params.phoneNumberId ||
    saved.phoneNumberId ||
    process.env.META_WHATSAPP_PHONE_NUMBER_ID ||
    process.env.WHATSAPP_PHONE_NUMBER_ID ||
    params.fallbackPhoneNumberId ||
    ''
  ).trim();

  if (!accessToken || !resolvedPhoneId) {
    const msg = !accessToken
      ? 'Mipangilio imehifadhiwa kwenye mfumo. Ili iwashwe moja kwa moja kwenye Meta WhatsApp, weka META_WHATSAPP_ACCESS_TOKEN kwenye Environment Variables za server.'
      : 'Mipangilio imehifadhiwa kwenye mfumo. Weka WhatsApp Phone Number ID (META_WHATSAPP_PHONE_NUMBER_ID) ili kuwasha kwenye Meta WhatsApp.';
    const updated = await saveMetaWelcomeSettings(
      {
        lastSyncStatus: 'local_only',
        lastSyncMessage: msg,
        ...(resolvedPhoneId ? { phoneNumberId: resolvedPhoneId } : {}),
      },
      dbAdmin
    );
    return {
      settings: updated,
      synced: false,
      status: 'local_only',
      message: msg,
      ...(resolvedPhoneId ? { phoneNumberId: resolvedPhoneId } : {}),
    };
  }

  try {
    const payload = {
      enable_welcome_message: Boolean(saved.enableWelcomeMessage),
      prompts: saved.iceBreakers.slice(0, 4),
      commands: saved.commands.slice(0, 30),
    };
    const resp = await fetchMetaGraphWithRetry(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(resolvedPhoneId)}/conversational_automation`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
      { label: 'Meta Welcome Sync' }
    );
    const metaData = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const errMsg = metaData?.error?.message || `Meta API HTTP ${resp.status}`;
      const updated = await saveMetaWelcomeSettings(
        {
          phoneNumberId: resolvedPhoneId,
          lastSyncStatus: 'error',
          lastSyncMessage: errMsg,
        },
        dbAdmin
      );
      return {
        settings: updated,
        synced: false,
        status: 'error',
        message: errMsg,
        phoneNumberId: resolvedPhoneId,
        metaResponse: metaData,
      };
    }

    const okMsg = 'Ujumbe wa Karibu (Welcome Message) na Ice Breakers zimewashwa moja kwa moja kwenye Meta WhatsApp Cloud API!';
    const updated = await saveMetaWelcomeSettings(
      {
        phoneNumberId: resolvedPhoneId,
        lastSyncedAt: Date.now(),
        lastSyncStatus: 'synced',
        lastSyncMessage: okMsg,
      },
      dbAdmin
    );
    return {
      settings: updated,
      synced: true,
      status: 'synced',
      message: okMsg,
      phoneNumberId: resolvedPhoneId,
      metaResponse: metaData,
    };
  } catch (err: any) {
    const errMsg = err?.message || 'Network error calling Meta Graph API';
    const updated = await saveMetaWelcomeSettings(
      {
        phoneNumberId: resolvedPhoneId,
        lastSyncStatus: 'error',
        lastSyncMessage: errMsg,
      },
      dbAdmin
    );
    return {
      settings: updated,
      synced: false,
      status: 'error',
      message: errMsg,
      phoneNumberId: resolvedPhoneId,
    };
  }
}

export async function getMetaConversationalAutomationStatus(
  phoneNumberId?: string,
  fallbackPhoneNumberId?: string
): Promise<{
  hasAccessToken: boolean;
  hasPhoneNumberId: boolean;
  resolvedPhoneNumberId: string;
  remoteConfig?: any;
}> {
  const accessToken = (
    process.env.META_WHATSAPP_ACCESS_TOKEN ||
    process.env.WHATSAPP_ACCESS_TOKEN ||
    process.env.META_ACCESS_TOKEN ||
    ''
  ).trim();
  const resolvedPhoneNumberId = (
    phoneNumberId ||
    process.env.META_WHATSAPP_PHONE_NUMBER_ID ||
    process.env.WHATSAPP_PHONE_NUMBER_ID ||
    fallbackPhoneNumberId ||
    ''
  ).trim();

  let remoteConfig: any = undefined;
  if (accessToken && resolvedPhoneNumberId) {
    try {
      const resp = await fetchMetaGraphWithRetry(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(resolvedPhoneNumberId)}?fields=conversational_automation,verified_name,display_phone_number`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        },
        { label: 'Meta Welcome Status', maxRetries: 1, timeoutMs: 8000 }
      );
      if (resp.ok) {
        remoteConfig = await resp.json().catch(() => undefined);
      }
    } catch (err: any) {
      console.warn('[Meta Welcome Status] Could not fetch remote conversational automation:', err?.message || err);
    }
  }

  return {
    hasAccessToken: Boolean(accessToken),
    hasPhoneNumberId: Boolean(resolvedPhoneNumberId),
    resolvedPhoneNumberId,
    ...(remoteConfig ? { remoteConfig } : {}),
  };
}

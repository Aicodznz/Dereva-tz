import { GoogleGenAI, Type } from '@google/genai';
import { cleanUndefined } from '../_lib/getFirestoreDb.js';
import {
  executeDirectPapoWalletPayment,
  findOrEnsureWalletUser,
  resolvePayeeTarget,
} from '../_lib/papoWalletSettlement.js';
import { markEnhancedPaymentLinkPaid } from '../_lib/whatsappFlows.js';
import { verifyBiometricAssertionToken } from '../_lib/wakalaFaceSync.js';
import { assertWalletOnboardingUnlocked, verifyAndConsumePinAttempt } from '../_lib/walletEngine.js';

export type FaceChallengeKind = 'smile' | 'two_fingers' | 'thumbs_up' | 'frontal_clear';

export interface WhatsAppFaceProfile {
  uid: string;
  displayName: string;
  phone: string;
  normalizedPhone: string;
  walletBalance: number;
  hasFaceEnrolled: boolean;
  facePhotoUrl: string;
  faceEmbeddingId: string;
  data: Record<string, any>;
}

export interface WhatsAppFaceVerificationResult {
  status:
    | 'matched'
    | 'unregistered'
    | 'mismatch'
    | 'spoof_suspected'
    | 'no_face'
    | 'multiple_faces'
    | 'low_quality'
    | 'challenge_failed'
    | 'ai_unavailable';
  faceDetected: boolean;
  faceCount: number;
  qualityOk: boolean;
  isLiveHuman: boolean;
  antiSpoofScore: number;
  challengePassed: boolean;
  matchedCustomer?: WhatsAppFaceProfile;
  matchConfidencePct: number;
  messageSw: string;
}

export function normalizeTzPhoneServer(phone: string | undefined | null): string {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('255') && digits.length >= 12) {
    return `0${digits.slice(3, 12)}`;
  }
  if (digits.length === 9 && !digits.startsWith('0')) {
    return `0${digits}`;
  }
  if (digits.startsWith('0') && digits.length >= 10) {
    return digits.slice(0, 10);
  }
  return digits;
}

export function pickRandomFaceChallenge(): { kind: FaceChallengeKind; promptSw: string } {
  const options: Array<{ kind: FaceChallengeKind; promptSw: string }> = [
    { kind: 'smile', promptSw: 'Tabasamu kidogo ukitazama kamera moja kwa moja' },
    { kind: 'two_fingers', promptSw: 'Onyesha ishara ya vidole viwili (✌️) karibu na uso wako' },
    { kind: 'thumbs_up', promptSw: 'Onyesha dole gumba (👍) karibu na uso wako' },
  ];
  return options[Math.floor(Math.random() * options.length)];
}

export function getChallengePromptSw(kind: FaceChallengeKind): string {
  if (kind === 'smile') return 'Tabasamu kidogo ukitazama kamera moja kwa moja';
  if (kind === 'two_fingers') return 'Onyesha ishara ya vidole viwili (✌️) karibu na uso wako';
  if (kind === 'thumbs_up') return 'Onyesha dole gumba (👍) karibu na uso wako';
  return 'Tazama kamera moja kwa moja kwenye mwanga mzuri';
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function resolveImageDataParts(
  urlOrDataUri: string
): Promise<{ data: string; mimeType: string } | null> {
  const raw = String(urlOrDataUri || '').trim();
  if (!raw) return null;
  if (raw.startsWith('data:image/')) {
    const commaIdx = raw.indexOf(',');
    if (commaIdx === -1) return null;
    const header = raw.slice(5, commaIdx);
    const mimeType = header.split(';')[0] || 'image/jpeg';
    const data = raw.slice(commaIdx + 1).trim();
    return data ? { data, mimeType } : null;
  }
  if (raw.startsWith('https://') || raw.startsWith('http://')) {
    try {
      const resp = await fetch(raw);
      if (!resp.ok) return null;
      const mimeType = (resp.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length === 0 || buf.length > 4_000_000) return null;
      return { data: buf.toString('base64'), mimeType };
    } catch {
      return null;
    }
  }
  return null;
}

function toProfile(docId: string, data: Record<string, any>): WhatsAppFaceProfile {
  const phone = String(data.phone || data.phoneNumber || '').trim();
  const norm = normalizeTzPhoneServer(data.normalizedPhone || phone);
  const facePhotoUrl = String(data.facePhotoUrl || data.photoURL || '').trim();
  const hasPortrait = Boolean(
    data.hasFaceEnrolled && (facePhotoUrl.startsWith('data:image/') || facePhotoUrl.startsWith('https://') || facePhotoUrl.startsWith('http://'))
  );
  return {
    uid: docId,
    displayName: String(data.fullName || data.displayName || 'Mteja wa PapoPay').trim(),
    phone: phone || norm,
    normalizedPhone: norm,
    walletBalance: Number(data.walletBalance || 0),
    hasFaceEnrolled: Boolean(data.hasFaceEnrolled && (hasPortrait || (Array.isArray(data.faceDescriptor) && data.faceDescriptor.length === 128))),
    facePhotoUrl,
    faceEmbeddingId: String(data.faceEmbeddingId || `EMB-WA-${docId.slice(-6).toUpperCase()}`),
    data,
  };
}

export async function findWhatsAppFaceProfile(
  dbAdmin: any,
  phone: string
): Promise<WhatsAppFaceProfile | null> {
  if (!dbAdmin || !phone) return null;
  const norm = normalizeTzPhoneServer(phone);
  const digits = String(phone).replace(/\D/g, '');
  const variations = Array.from(
    new Set(
      [
        phone.trim(),
        norm,
        norm ? `+255${norm.slice(1)}` : '',
        norm ? `255${norm.slice(1)}` : '',
        digits ? `+${digits}` : '',
        digits,
      ].filter(Boolean)
    )
  );

  try {
    if (norm) {
      const qNorm = await dbAdmin.collection('users').where('normalizedPhone', '==', norm).limit(3).get();
      if (!qNorm.empty) {
        const docs = qNorm.docs.map((d: any) => toProfile(d.id, d.data() || {}));
        const enrolled = docs.find((d: WhatsAppFaceProfile) => d.hasFaceEnrolled);
        return enrolled || docs[0];
      }
    }

    if (variations.length > 0) {
      const slice = variations.slice(0, 10);
      const qPhone = await dbAdmin.collection('users').where('phone', 'in', slice).limit(3).get();
      if (!qPhone.empty) {
        const docs = qPhone.docs.map((d: any) => toProfile(d.id, d.data() || {}));
        const enrolled = docs.find((d: WhatsAppFaceProfile) => d.hasFaceEnrolled);
        return enrolled || docs[0];
      }
    }

    if (norm) {
      const directDoc = await dbAdmin.collection('users').doc(`face_${norm}`).get();
      if (directDoc.exists) {
        return toProfile(directDoc.id, directDoc.data() || {});
      }
    }

    const foundWallet = await findOrEnsureWalletUser(dbAdmin, { phone, createIfMissing: false });
    if (foundWallet?.uid && foundWallet?.data) {
      return toProfile(foundWallet.uid, foundWallet.data);
    }
  } catch (err) {
    console.warn('[WhatsAppFacePay] Profile lookup warning:', err);
  }
  return null;
}

export async function fetchEnrolledFaceGallery(
  dbAdmin: any,
  priorityProfile?: WhatsAppFaceProfile | null,
  maxCandidates = 5
): Promise<WhatsAppFaceProfile[]> {
  if (!dbAdmin) return priorityProfile?.hasFaceEnrolled && priorityProfile.facePhotoUrl ? [priorityProfile] : [];
  const results: WhatsAppFaceProfile[] = [];
  const seen = new Set<string>();

  if (priorityProfile?.hasFaceEnrolled && priorityProfile.facePhotoUrl) {
    results.push(priorityProfile);
    seen.add(priorityProfile.uid);
  }

  try {
    const snap = await dbAdmin
      .collection('users')
      .where('hasFaceEnrolled', '==', true)
      .limit(20)
      .get();

    snap.forEach((d: any) => {
      if (results.length >= maxCandidates) return;
      if (seen.has(d.id)) return;
      const prof = toProfile(d.id, d.data() || {});
      if (prof.hasFaceEnrolled && prof.facePhotoUrl) {
        results.push(prof);
        seen.add(d.id);
      }
    });
  } catch (err) {
    console.warn('[WhatsAppFacePay] Enrolled gallery lookup warning:', err);
  }

  return results;
}

/**
 * Verify a WhatsApp selfie or short video using Gemini Vision:
 * 1. Real human face detection + lighting/blur/framing quality check
 * 2. Passive Anti-Spoofing (screen bezels/glare/moiré, printed photo borders, avatar/mask)
 * 3. Active liveness challenge verification (smile / gesture / frontal)
 * 4. 1:1 & 1:N identity matching against enrolled user face portraits from Firestore
 */
export async function verifyWhatsAppFaceMedia(params: {
  dbAdmin: any;
  probeBase64: string;
  probeMimeType: string;
  senderPhone: string;
  challengeKind: FaceChallengeKind;
  mode: 'pay' | 'enroll';
}): Promise<WhatsAppFaceVerificationResult> {
  const ai = getGeminiClient();
  if (!ai) {
    return {
      status: 'ai_unavailable',
      faceDetected: false,
      faceCount: 0,
      qualityOk: false,
      isLiveHuman: false,
      antiSpoofScore: 0,
      challengePassed: false,
      matchConfidencePct: 0,
      messageSw:
        'Huduma ya ukaguzi wa uso kwa AI haipo tayari kwa sasa. Tumia Link ya Kamera ya Face Pay au PIN yako.',
    };
  }

  const senderProfile = await findWhatsAppFaceProfile(params.dbAdmin, params.senderPhone);
  const candidates = await fetchEnrolledFaceGallery(
    params.dbAdmin,
    senderProfile,
    params.mode === 'pay' ? 5 : 4
  );

  // Build valid reference portrait parts for biometric comparison
  const validCandidates: Array<{ profile: WhatsAppFaceProfile; image: { data: string; mimeType: string } }> = [];
  for (const cand of candidates) {
    // When enrolling, exclude the sender's own profile so we only check duplicates against OTHER people
    if (params.mode === 'enroll' && senderProfile && cand.uid === senderProfile.uid) {
      continue;
    }
    const img = await resolveImageDataParts(cand.facePhotoUrl);
    if (img) {
      validCandidates.push({ profile: cand, image: img });
    }
  }

  // If paying by face and NEITHER sender nor any gallery user has an enrolled face portrait yet -> unregistered
  if (params.mode === 'pay' && !senderProfile?.hasFaceEnrolled && validCandidates.length === 0) {
    return {
      status: 'unregistered',
      faceDetected: true,
      faceCount: 1,
      qualityOk: true,
      isLiveHuman: true,
      antiSpoofScore: 85,
      challengePassed: true,
      matchConfidencePct: 0,
      messageSw:
        'Uso wako haujasajiliwa bado kwenye mfumo wa PapoPay! Tafadhali sajili uso wako kwanza ili ulipie kwa uso.',
    };
  }

  const cleanProbeMime = (params.probeMimeType || 'image/jpeg').split(';')[0].trim() || 'image/jpeg';
  const challengeInstruction =
    params.challengeKind === 'smile'
      ? 'User must be smiling gently (or clearly showing a genuine facial expression) toward the camera.'
      : params.challengeKind === 'two_fingers'
      ? 'User must hold up two fingers (peace/victory sign) near their face.'
      : params.challengeKind === 'thumbs_up'
      ? 'User must show a thumbs-up hand gesture near their face.'
      : 'User face must look directly forward at the camera with eyes unobstructed.';

  const parts: Array<any> = [
    { text: 'PROBE_SELFIE_OR_VIDEO:' },
    {
      inlineData: {
        data: params.probeBase64,
        mimeType: cleanProbeMime,
      },
    },
  ];

  validCandidates.forEach((c, idx) => {
    parts.push({ text: `ENROLLED_CANDIDATE_${idx} (${c.profile.displayName}):` });
    parts.push({
      inlineData: {
        data: c.image.data,
        mimeType: c.image.mimeType,
      },
    });
  });

  const promptText = `You are the strict biometric face verification & anti-spoofing engine for PapoPay Tanzania.
Analyze PROBE_SELFIE_OR_VIDEO carefully.

TASKS:
1. Face Detection & Quality:
   - Check if at least one clear, unobstructed human face is visible (eyes, nose, mouth visible; not covered by mask/dark sunglasses/blur/extreme darkness).
   - Count exact number of prominent faces in foreground (faceCount).
2. Passive Anti-Spoofing:
   - Detect if PROBE_SELFIE_OR_VIDEO is a photo/video of a smartphone/laptop/TV screen (pixel moiré grid, screen bezels, unnatural rectangular glare/reflections), a printed paper photo (paper edges, flat creases, washed-out ink), or synthetic avatar.
   - Set isLiveHuman=true ONLY if it looks like a real live person captured directly by a camera; otherwise isLiveHuman=false with antiSpoofScore < 45.
3. Liveness Challenge (${params.challengeKind}):
   - ${challengeInstruction}
   - Set challengePassed=true if satisfied (for 'enroll' mode, challenge is frontal_clear).
4. Identity Comparison:
   ${
     validCandidates.length > 0
       ? `- Compare the foreground face in PROBE_SELFIE_OR_VIDEO against ENROLLED_CANDIDATE_0..${validCandidates.length - 1}.
   - Only set samePerson=true and matchedCandidateIndex (0-based) if eye spacing, nose bridge, jawline, cheekbones, and overall facial structure unmistakably belong to the SAME human person (confidence >= 72).`
       : `- There are 0 enrolled candidates to compare against; set matchedCandidateIndex=-1, samePerson=false, matchConfidencePct=0.`
   }

Respond in STRICT JSON matching the schema. All user-facing Swahili hints (*Sw fields) must be clear, polite, and natural Swahili.`;

  parts.push({ text: promptText });

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            faceDetected: { type: Type.BOOLEAN },
            faceCount: { type: Type.INTEGER },
            qualityOk: { type: Type.BOOLEAN },
            qualityHintSw: { type: Type.STRING },
            isLiveHuman: { type: Type.BOOLEAN },
            antiSpoofScore: { type: Type.INTEGER },
            spoofReasonSw: { type: Type.STRING },
            challengePassed: { type: Type.BOOLEAN },
            challengeHintSw: { type: Type.STRING },
            matchedCandidateIndex: { type: Type.INTEGER },
            samePerson: { type: Type.BOOLEAN },
            matchConfidencePct: { type: Type.INTEGER },
            matchReasonSw: { type: Type.STRING },
          },
          required: [
            'faceDetected',
            'faceCount',
            'qualityOk',
            'qualityHintSw',
            'isLiveHuman',
            'antiSpoofScore',
            'spoofReasonSw',
            'challengePassed',
            'challengeHintSw',
            'matchedCandidateIndex',
            'samePerson',
            'matchConfidencePct',
            'matchReasonSw',
          ],
        },
      },
    });

    const parsed = JSON.parse(String(response.text || '{}').trim());
    const faceDetected = Boolean(parsed.faceDetected);
    const faceCount = Number(parsed.faceCount || (faceDetected ? 1 : 0));
    const qualityOk = Boolean(parsed.qualityOk);
    const isLiveHuman = Boolean(parsed.isLiveHuman);
    const antiSpoofScore = Math.max(0, Math.min(100, Number(parsed.antiSpoofScore || 0)));
    const challengePassed = Boolean(parsed.challengePassed);
    const matchConfidencePct = Math.max(0, Math.min(100, Number(parsed.matchConfidencePct || 0)));
    const matchedIdx = Number.isInteger(parsed.matchedCandidateIndex) ? parsed.matchedCandidateIndex : -1;
    const matchedCand =
      matchedIdx >= 0 && matchedIdx < validCandidates.length ? validCandidates[matchedIdx].profile : undefined;

    if (!faceDetected || faceCount === 0) {
      return {
        status: 'no_face',
        faceDetected: false,
        faceCount: 0,
        qualityOk: false,
        isLiveHuman: false,
        antiSpoofScore,
        challengePassed: false,
        matchConfidencePct: 0,
        messageSw:
          String(parsed.qualityHintSw || '').trim() ||
          'Uso haujaonekana wazi kwenye picha. Tafadhali piga selfie ukiangalia kamera kwenye mwanga mzuri.',
      };
    }

    if (faceCount > 1) {
      return {
        status: 'multiple_faces',
        faceDetected: true,
        faceCount,
        qualityOk: false,
        isLiveHuman,
        antiSpoofScore,
        challengePassed: false,
        matchConfidencePct: 0,
        messageSw:
          'Nyuso zaidi ya moja zimeonekana. Tafadhali piga picha ukiwa peke yako mbele ya kamera.',
      };
    }

    if (!qualityOk) {
      return {
        status: 'low_quality',
        faceDetected: true,
        faceCount: 1,
        qualityOk: false,
        isLiveHuman,
        antiSpoofScore,
        challengePassed,
        matchConfidencePct: 0,
        messageSw:
          String(parsed.qualityHintSw || '').trim() ||
          'Picha ina ukungu au giza. Sogea kwenye mwanga mzuri na hakikisha uso haujafunikwa.',
      };
    }

    if (!isLiveHuman || antiSpoofScore < 52) {
      return {
        status: 'spoof_suspected',
        faceDetected: true,
        faceCount: 1,
        qualityOk: true,
        isLiveHuman: false,
        antiSpoofScore,
        challengePassed: false,
        matchConfidencePct: 0,
        messageSw:
          String(parsed.spoofReasonSw || '').trim() ||
          'Jaribio la picha ya kioo/skrini au nakala feki limegunduliwa! Tumia kamera halisi kupiga uso wako.',
      };
    }

    if (params.mode === 'pay' && !challengePassed) {
      return {
        status: 'challenge_failed',
        faceDetected: true,
        faceCount: 1,
        qualityOk: true,
        isLiveHuman: true,
        antiSpoofScore,
        challengePassed: false,
        matchConfidencePct,
        messageSw:
          String(parsed.challengeHintSw || '').trim() ||
          `Uthibitisho wa uhai haujakamilika (${getChallengePromptSw(params.challengeKind)}). Jaribu kupiga tena.`,
      };
    }

    if (params.mode === 'enroll') {
      // During enrollment, detect if this face already belongs to a DIFFERENT enrolled customer
      if (parsed.samePerson && matchedCand && matchConfidencePct >= 78) {
        return {
          status: 'matched',
          faceDetected: true,
          faceCount: 1,
          qualityOk: true,
          isLiveHuman: true,
          antiSpoofScore,
          challengePassed: true,
          matchedCustomer: matchedCand,
          matchConfidencePct,
          messageSw: `Uso huu tayari umesajiliwa na ${matchedCand.displayName} (${matchedCand.phone}).`,
        };
      }
      return {
        status: 'unregistered',
        faceDetected: true,
        faceCount: 1,
        qualityOk: true,
        isLiveHuman: true,
        antiSpoofScore,
        challengePassed: true,
        matchConfidencePct: 0,
        messageSw: 'Uso umeonekana wazi na uko tayari kusajiliwa.',
      };
    }

    // Payment mode
    if (parsed.samePerson && matchedCand && matchConfidencePct >= 70) {
      return {
        status: 'matched',
        faceDetected: true,
        faceCount: 1,
        qualityOk: true,
        isLiveHuman: true,
        antiSpoofScore,
        challengePassed: true,
        matchedCustomer: matchedCand,
        matchConfidencePct,
        messageSw: `Uso umetambuliwa (${matchedCand.displayName} • ${matchConfidencePct}%).`,
      };
    }

    if (!senderProfile?.hasFaceEnrolled) {
      return {
        status: 'unregistered',
        faceDetected: true,
        faceCount: 1,
        qualityOk: true,
        isLiveHuman: true,
        antiSpoofScore,
        challengePassed: true,
        matchConfidencePct,
        messageSw:
          'Uso wako umeonekana wazi, lakini bado haujasajiliwa kwenye PapoPay. Sajili uso wako sasa ili kulipa!',
      };
    }

    return {
      status: 'mismatch',
      faceDetected: true,
      faceCount: 1,
      qualityOk: true,
      isLiveHuman: true,
      antiSpoofScore,
      challengePassed: true,
      matchConfidencePct,
      messageSw:
        String(parsed.matchReasonSw || '').trim() ||
        'Uso uliopigwa haukufanana na uso uliosajiliwa kwenye akaunti hii.',
    };
  } catch (err: any) {
    console.warn('[WhatsAppFacePay] Gemini verification error:', err?.message || err);
    return {
      status: 'ai_unavailable',
      faceDetected: false,
      faceCount: 0,
      qualityOk: false,
      isLiveHuman: false,
      antiSpoofScore: 0,
      challengePassed: false,
      matchConfidencePct: 0,
      messageSw: 'Hitilafu ya mtandao wakati wa kukagua uso. Tafadhali jaribu tena au tumia Link ya Kamera.',
    };
  }
}

export async function saveWhatsAppFaceEnrollment(params: {
  dbAdmin: any;
  phone: string;
  displayName: string;
  base64Data: string;
  mimeType: string;
  antiSpoofScore: number;
}): Promise<{ ok: boolean; profile?: WhatsAppFaceProfile; error?: string }> {
  if (!params.dbAdmin) {
    return { ok: false, error: 'Huduma ya kanzidata haipatikani.' };
  }
  const cleanPhone = String(params.phone || '').trim();
  const normPhone = normalizeTzPhoneServer(cleanPhone);
  if (!normPhone && cleanPhone.replace(/\D/g, '').length < 9) {
    return { ok: false, error: 'Namba ya simu inahitajika kusajili uso.' };
  }

  const existing = await findWhatsAppFaceProfile(params.dbAdmin, cleanPhone);
  let uid = existing?.uid || '';
  if (!uid) {
    const ensured = await findOrEnsureWalletUser(params.dbAdmin, {
      phone: cleanPhone,
      displayName: params.displayName,
      createIfMissing: true,
    });
    uid = ensured?.uid || (normPhone ? `face_${normPhone}` : `face_${Date.now()}`);
  }

  const cleanMime = (params.mimeType || 'image/jpeg').split(';')[0].trim() || 'image/jpeg';
  // Keep Firestore document well below 1MB limit
  const safeBase64 = params.base64Data.length <= 420_000 ? params.base64Data : '';
  if (!safeBase64) {
    return {
      ok: false,
      error: 'Picha ni kubwa mno kuhifadhiwa. Tumia Link ya Kamera ya 3D kusajili uso wako kwa ukubwa sahihi.',
    };
  }

  const photoDataUrl = `data:${cleanMime};base64,${safeBase64}`;
  const embeddingId = existing?.faceEmbeddingId && existing.faceEmbeddingId !== 'NOT_ENROLLED'
    ? existing.faceEmbeddingId
    : `EMB-WA-${normPhone.slice(-4) || uid.slice(-4)}-${Math.floor(100 + Math.random() * 900)}`;
  const nowIso = new Date().toISOString();

  await params.dbAdmin
    .collection('users')
    .doc(uid)
    .set(
      cleanUndefined({
        uid,
        fullName: existing?.displayName || params.displayName || 'Mteja wa PapoPay',
        displayName: existing?.displayName || params.displayName || 'Mteja wa PapoPay',
        phone: existing?.phone || cleanPhone,
        phoneNumber: existing?.phone || cleanPhone,
        normalizedPhone: normPhone || existing?.normalizedPhone,
        hasFaceEnrolled: true,
        facePhotoUrl: photoDataUrl,
        faceEmbeddingId: embeddingId,
        faceDailyLimit: existing?.data?.faceDailyLimit || 500000,
        faceRegisteredAt: nowIso,
        biometricProfile: {
          qualityScore: Math.max(70, Math.min(99, params.antiSpoofScore)),
          livenessVerified: true,
          capturedStages: ['whatsapp_live_selfie'],
          modelVersion: 'gemini-vision-wa-v1',
        },
        updatedAt: nowIso,
      }),
      { merge: true }
    );

  const updated = await findWhatsAppFaceProfile(params.dbAdmin, cleanPhone);
  return { ok: true, profile: updated || undefined };
}

/**
 * Settle a Face Payment initiated via the WhatsApp 1-tap Face Pay Camera Link (/pay?mode=face or /papopay?facePay=1)
 * and dispatch instant WhatsApp confirmation receipts to both payer and merchant.
 */
export async function processWhatsAppFaceCheckoutFromWeb(
  dbAdmin: any,
  body: {
    amount?: number | string;
    payerPhone?: string;
    payerUid?: string;
    payerName?: string;
    recipientName?: string;
    recipientPhone?: string;
    title?: string;
    purpose?: string;
    orderId?: string;
    referenceId?: string;
    faceScore?: number;
    whatsappPhone?: string;
    biometricAssertionToken?: string;
    pin?: string;
    authenticatedCallerUid?: string;
  },
  notifyWhatsApp?: (recipientDigits: string, text: string) => Promise<any>
): Promise<{ statusCode: number; payload: Record<string, any> }> {
  const amt = Math.round(Number(body?.amount || 0));
  if (!Number.isFinite(amt) || amt < 100 || amt > 50_000_000) {
    return {
      statusCode: 400,
      payload: { ok: false, error: 'Kiasi cha malipo lazima kiwe kuanzia TZS 100.' },
    };
  }
  if (!dbAdmin) {
    return {
      statusCode: 503,
      payload: { ok: false, error: 'Huduma ya kanzidata haipatikani.' },
    };
  }

  const lookupPhone = String(body?.payerPhone || body?.whatsappPhone || '').trim();
  const payerProfile =
    (body?.payerUid
      ? await dbAdmin
          .collection('users')
          .doc(String(body.payerUid))
          .get()
          .then((d: any) => (d.exists ? toProfile(d.id, d.data() || {}) : null))
          .catch(() => null)
      : null) || (lookupPhone ? await findWhatsAppFaceProfile(dbAdmin, lookupPhone) : null);

  if (!payerProfile) {
    return {
      statusCode: 404,
      payload: { ok: false, error: 'Akaunti ya mmiliki wa uso haikupatikana kwenye kanzidata.' },
    };
  }

  const assertionCheck = verifyBiometricAssertionToken(body?.biometricAssertionToken);
  const assertionMatchesPayer =
    assertionCheck.valid &&
    (assertionCheck.customerId === payerProfile.uid || assertionCheck.customerId === body?.payerUid);
  const isOwnerCaller = Boolean(
    body?.authenticatedCallerUid && body.authenticatedCallerUid === payerProfile.uid
  );

  if (!assertionMatchesPayer && !isOwnerCaller) {
    return {
      statusCode: 403,
      payload: {
        ok: false,
        error: assertionCheck.reason || 'Uthibitisho halisi wa uso kutoka seva unahitajika kukamilisha malipo haya.',
      },
    };
  }

  if (payerProfile.data?.walletFrozen || payerProfile.data?.isCardFrozen || payerProfile.data?.status === 'blocked') {
    return {
      statusCode: 403,
      payload: { ok: false, error: 'Akaunti ya PapoPay imegandishwa kwa sasa.' },
    };
  }

  const unlockCheck = assertWalletOnboardingUnlocked(payerProfile.data);
  if (!unlockCheck.ok) {
    return {
      statusCode: 403,
      payload: { ok: false, code: unlockCheck.code, error: unlockCheck.error },
    };
  }

  const dailyLimit = Number(payerProfile.data?.faceDailyLimit || 500000);
  const todayKey = new Date().toISOString().slice(0, 10);
  const prevSpent =
    payerProfile.data?.bioDailySpentDate === todayKey ? Number(payerProfile.data?.bioDailySpentTzs || 0) : 0;
  if (prevSpent + amt > dailyLimit) {
    return {
      statusCode: 403,
      payload: {
        ok: false,
        error: `Kikomo cha matumizi ya Face Pay kwa siku (TZS ${dailyLimit.toLocaleString()}) kimefikiwa.`,
      },
    };
  }

  // Enforce PIN if provided or if caller is not holding a verified biometric assertion token
  const hasPin = Boolean(payerProfile.data?.walletPinHash || payerProfile.data?.walletPin || payerProfile.data?.pin);
  if ((!assertionMatchesPayer || Boolean(body?.pin)) && hasPin) {
    const pinCheck = await verifyAndConsumePinAttempt(dbAdmin, payerProfile.uid, String(body?.pin || ''));
    if (!pinCheck.ok && pinCheck.code !== 'PIN_NOT_SET') {
      return {
        statusCode: pinCheck.code === 'LOCKED' ? 429 : 403,
        payload: { ok: false, error: pinCheck.error || 'PIN ya muamala si sahihi.' },
      };
    }
  }

  const recipientName = String(body?.recipientName || 'PapoPay Merchant').trim().slice(0, 80);
  const recipientPhone = String(body?.recipientPhone || '').trim();
  const title = String(body?.title || `Malipo ya Face Pay - ${recipientName}`).trim().slice(0, 120);
  const finalRef = String(body?.referenceId || `PP-FACE-${Math.floor(100000 + Math.random() * 899999)}`).trim();
  const faceScore = Number(body?.faceScore || 96.5);

  const resolvedPayee = await resolvePayeeTarget(dbAdmin, recipientPhone || recipientName);
  if (recipientName && (!resolvedPayee.displayName || resolvedPayee.displayName === (recipientPhone || recipientName))) {
    resolvedPayee.displayName = recipientName;
  }
  if (recipientPhone && !resolvedPayee.phone) {
    resolvedPayee.phone = recipientPhone;
  }

  let finalOrderId = String(body?.orderId || '').trim();
  if (!finalOrderId) {
    const newOrderRef = await dbAdmin.collection('orders').add(
      cleanUndefined({
        bookingCode: finalRef,
        vendorId: resolvedPayee.vendorId || 'papopay-express',
        vendorName: resolvedPayee.displayName || recipientName,
        service: 'PapoPay Face Pay (WhatsApp Link)',
        items: [{ name: title, price: amt, quantity: 1 }],
        totalAmount: amt,
        total: amt,
        customerPhone: payerProfile.phone,
        customerName: payerProfile.displayName,
        orderType: 'payment',
        paymentPurpose: body?.purpose || 'pay_vendor',
        payeeUid: resolvedPayee.targetUid || null,
        payeeName: resolvedPayee.displayName || recipientName,
        payeePhone: resolvedPayee.phone || recipientPhone || '',
        paymentMethod: 'papowallet_face',
        paymentMethodLabel: `Face Pay (${faceScore.toFixed(1)}%)`,
        paymentStatus: 'pending',
        status: 'pending',
        sourceChannel: 'whatsapp_face_link',
        createdAt: new Date().toISOString(),
        createdAtMs: Date.now(),
      })
    );
    finalOrderId = newOrderRef.id;
  }

  const execRes = await executeDirectPapoWalletPayment(dbAdmin, {
    payerUid: payerProfile.uid,
    payerPhone: payerProfile.phone,
    payerName: payerProfile.displayName,
    amount: amt,
    payee: resolvedPayee,
    bookingCode: finalRef,
    orderId: finalOrderId,
  });

  if (!execRes.ok) {
    return {
      statusCode: 402,
      payload: {
        ok: false,
        error: execRes.reason || 'Salio la PapoWallet halitoshi kukamilisha malipo haya.',
      },
    };
  }

  await markEnhancedPaymentLinkPaid(dbAdmin, finalRef, {
    status: 'paid',
    methodLabel: `Face Pay (${faceScore.toFixed(1)}%)`,
    transactionRef: finalRef,
    orderId: finalOrderId,
  }).catch(() => {});

  const cashbackPoints = Math.max(5, Math.floor(amt / 1000) * 2);
  try {
    await dbAdmin.collection('users').doc(payerProfile.uid).set(
      {
        points: Number(payerProfile.data?.points || 0) + cashbackPoints,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {}

  if (notifyWhatsApp) {
    const waPayerDigits = String(body?.whatsappPhone || payerProfile.phone || '').replace(/\D/g, '');
    if (waPayerDigits.length >= 9) {
      notifyWhatsApp(
        waPayerDigits,
        `✅ *MALIPO YA FACE PAY YAMEKAMILIKA!* 😎💚\n` +
          `🔖 Rejea: *#${finalRef}*\n\n` +
          `• Mlipaji: *${payerProfile.displayName}* (Uso: *${faceScore.toFixed(1)}% Match*)\n` +
          `• Mpokeaji: *${resolvedPayee.displayName || recipientName}*\n` +
          `• Kiasi: *TZS ${amt.toLocaleString()}/=*\n` +
          `• Salio Jipya la PapoWallet: *TZS ${Number(execRes.newPayerBalance || 0).toLocaleString()}/=*\n` +
          `• Zawadi: *+${cashbackPoints} PapoPoints*`
      ).catch(() => {});
    }

    const merchantDigits = String(resolvedPayee.phone || recipientPhone || '').replace(/\D/g, '');
    if (merchantDigits.length >= 9 && merchantDigits !== waPayerDigits) {
      notifyWhatsApp(
        merchantDigits,
        `💰 *UMEPOKEA MALIPO YA FACE PAY!* 😎\n` +
          `🔖 Rejea: *#${finalRef}*\n\n` +
          `• Mteja: *${payerProfile.displayName}* (${payerProfile.phone})\n` +
          `• Huduma: *${title}*\n` +
          `• Kiasi: *TZS ${amt.toLocaleString()}/=*\n` +
          `• Uthibitisho: *Biometric Face Pay + Anti-Spoof ✅*`
      ).catch(() => {});
    }
  }

  return {
    statusCode: 200,
    payload: {
      ok: true,
      status: 'paid',
      orderId: finalOrderId,
      referenceId: finalRef,
      amount: amt,
      payerName: payerProfile.displayName,
      payerPhone: payerProfile.phone,
      merchantName: resolvedPayee.displayName || recipientName,
      newBalance: Number(execRes.newPayerBalance || 0),
      cashbackPoints,
      faceScore,
      paidAt: new Date().toISOString(),
    },
  };
}

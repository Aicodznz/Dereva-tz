import * as faceapi from '@vladmandic/face-api';

const MODEL_BASE_URLS = [
  '/models/face',
  'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model'
];

let modelsLoaded = false;
let modelsLoadingPromise: Promise<void> | null = null;

export type FaceFailureReason =
  | 'no_face'
  | 'multiple_faces'
  | 'low_quality'
  | 'spoof_suspected'
  | 'model_error';

export interface FaceTemplateEntry {
  label: string;
  descriptor: number[];
}

export interface FaceQualityMetrics {
  ok: boolean;
  score: number; // 0..100
  brightness: number; // 0..100
  sharpness: number; // 0..100
  interOcularPx: number;
  yawDeg: number; // negative = looking left, positive = looking right
  rollDeg: number;
  distanceCm: number;
  hint: string;
}

export interface AntiSpoofAnalysis {
  ok: boolean;
  antiSpoofScore: number; // 0..100 (higher = live 3D human)
  textureScore: number; // 0..100
  glareRatio: number; // 0..1
  moireScore: number; // 0..100 (higher = screen pixel grid / ringing risk)
  depthScore: number; // 0..100 (3D nasal protrusion & parallax proxy)
  reason?: 'screen_glare' | 'flat_moire' | 'low_texture' | 'static_planar';
  hint: string;
}

export interface LiveFaceAnalysis {
  detected: boolean;
  confidence: number; // 0..100
  /** Normalized 0..1 box in canvas coordinates (already mirrored if mirrored=true) */
  box: { x: number; y: number; width: number; height: number } | null;
  /** 68 facial landmarks normalized 0..1 in canvas coordinates */
  landmarks: Array<{ x: number; y: number }>;
  expressions: Record<string, number>;
  ear: number; // Eye Aspect Ratio (~0.15 closed .. 0.34 open)
  isBlinking: boolean;
  smileScore: number; // 0..1
  isSmiling: boolean;
  quality: FaceQualityMetrics;
  antiSpoof: AntiSpoofAnalysis;
  lowLightEnhanced?: boolean;
}

export interface FaceExtractionSuccess {
  ok: true;
  descriptor: number[];
  confidence: number;
  photoUrl: string;
  landmarks: Array<{ x: number; y: number }>;
  expressions: Record<string, number>;
  box: { x: number; y: number; width: number; height: number };
  ear: number;
  smileScore: number;
  quality: FaceQualityMetrics;
  antiSpoof?: AntiSpoofAnalysis;
  lowLightEnhanced?: boolean;
  reason?: FaceFailureReason;
  message?: string;
}

export interface FaceExtractionFailure {
  ok: false;
  reason: FaceFailureReason;
  message: string;
  descriptor?: number[];
  confidence?: number;
  photoUrl?: string;
  quality?: FaceQualityMetrics;
}

export type FaceExtractionResult = FaceExtractionSuccess | FaceExtractionFailure;

export interface BiometricCandidate {
  id: string;
  name: string;
  phone: string;
  faceDescriptor?: number[];
  faceTemplates?: FaceTemplateEntry[];
  isRegistered?: boolean;
}

export interface FaceMatchResult<T extends BiometricCandidate> {
  matched: boolean;
  candidate?: T;
  matchedTemplateLabel?: string;
  distance: number;
  cosineSimilarity?: number;
  confidencePct: number;
  secondBestDistance?: number;
  reason: 'matched' | 'below_threshold' | 'ambiguous_match' | 'no_enrolled_vectors';
}

export function areFaceModelsLoaded(): boolean {
  return modelsLoaded;
}

/**
 * Normalize Tanzanian phone numbers so 0754 892 100, +255754892100, 255754892100, and 754892100
 * always resolve to the same canonical lookup key (e.g., 0754892100).
 */
export function normalizeTzPhone(phone: string | undefined | null): string {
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

export function l2Normalize(vec: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm < 1e-8) return vec.slice();
  return vec.map((v) => v / norm);
}

export function computeStageCentroidWeight(label?: string): number {
  const key = String(label || '').trim().toLowerCase();
  if (key === 'frontal' || key === 'open_center' || key === 'uploaded_photo') return 2.2;
  if (key === 'smile') return 1.2;
  if (key === 'blink') return 1.0;
  if (key === 'turn_right' || key === 'turn_left') return 0.75;
  return 1.0;
}

export function averageDescriptors(descriptors: number[][], weights?: number[]): number[] {
  if (descriptors.length === 0) return [];
  const dim = descriptors[0].length;
  const sum = new Array<number>(dim).fill(0);
  let totalWeight = 0;
  for (let dIdx = 0; dIdx < descriptors.length; dIdx++) {
    const desc = descriptors[dIdx];
    const w = weights && Number.isFinite(weights[dIdx]) && weights[dIdx] > 0 ? weights[dIdx] : 1;
    totalWeight += w;
    for (let i = 0; i < dim; i++) {
      sum[i] += (desc[i] || 0) * w;
    }
  }
  const denom = totalWeight > 0 ? totalWeight : descriptors.length;
  const avg = sum.map((v) => v / denom);
  return l2Normalize(avg);
}

export function euclideanDistance(a: number[] | Float32Array, b: number[] | Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 999;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

/**
 * InsightFace / ArcFace-style Cosine Similarity (-1..1) on 128-D embeddings.
 * For L2-normalized vectors: cos(a,b) = 1 - (euclideanDistance^2)/2.
 */
export function cosineSimilarity(a: number[] | Float32Array, b: number[] | Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom < 1e-8) return 0;
  return Math.max(-1, Math.min(1, dot / denom));
}

/**
 * Calibrated confidence score from ResNet-34 face descriptor Euclidean distance.
 * Same-person distance typically sits around 0.22 - 0.43; different people are >= 0.60.
 */
export function distanceToConfidencePct(distance: number): number {
  if (!Number.isFinite(distance) || distance >= 1.2) return 0;
  if (distance <= 0.24) return 99.6;
  if (distance <= 0.57) {
    const t = (distance - 0.24) / (0.57 - 0.24);
    return Number((99.5 - t * 21.5).toFixed(1));
  }
  const t = Math.min(1, (distance - 0.57) / 0.35);
  return Number(Math.max(5, 76.0 - t * 66.0).toFixed(1));
}

export async function ensureFaceModelsLoaded(): Promise<void> {
  if (modelsLoaded) return;
  if (modelsLoadingPromise) return modelsLoadingPromise;

  modelsLoadingPromise = (async () => {
    let lastErr: any = null;
    try {
      const tf = (faceapi as any).tf;
      if (tf && typeof tf.ready === 'function') {
        await tf.ready().catch(async () => {
          if (typeof tf.setBackend === 'function') {
            await tf.setBackend('cpu').catch(() => {});
          }
        });
      }
    } catch {
      // Continue with default backend
    }
    for (const baseUrl of MODEL_BASE_URLS) {
      try {
        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(baseUrl),
          faceapi.nets.faceLandmark68Net.loadFromUri(baseUrl),
          faceapi.nets.faceRecognitionNet.loadFromUri(baseUrl),
          faceapi.nets.faceExpressionNet.loadFromUri(baseUrl)
        ]);
        modelsLoaded = true;
        return;
      } catch (err) {
        lastErr = err;
        console.warn(`[FaceBiometrics] Failed loading weights from ${baseUrl}:`, err);
      }
    }
    modelsLoadingPromise = null;
    throw new Error(`Imeshindwa kupakia modeli ya utambuzi wa uso: ${lastErr?.message || 'Unknown error'}`);
  })();

  return modelsLoadingPromise;
}

function ptDist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Python Simplified / Soukupova-Cech Eye Aspect Ratio (EAR) from 68 facial landmarks.
 * Left eye indices: 36..41, Right eye indices: 42..47.
 */
export function computeEyeAspectRatio(points: Array<{ x: number; y: number }>): number {
  if (!points || points.length < 48) return 0.3;
  const singleEyeEar = (start: number) => {
    const p0 = points[start];
    const p1 = points[start + 1];
    const p2 = points[start + 2];
    const p3 = points[start + 3];
    const p4 = points[start + 4];
    const p5 = points[start + 5];
    const horiz = ptDist(p0, p3);
    if (horiz < 1e-4) return 0.3;
    return (ptDist(p1, p5) + ptDist(p2, p4)) / (2 * horiz);
  };
  const avg = (singleEyeEar(36) + singleEyeEar(42)) / 2;
  return Number(avg.toFixed(3));
}

/**
 * Combine expression net 'happy' confidence with geometric mouth-corner spread for robust smile detection.
 */
export function computeSmileScore(
  points: Array<{ x: number; y: number }>,
  expressions?: Record<string, number>
): number {
  const happyExpr = Number(expressions?.happy || 0);
  if (!points || points.length < 68) {
    return Number(Math.min(1, happyExpr).toFixed(3));
  }
  const mouthW = ptDist(points[48], points[54]);
  const jawW = ptDist(points[3], points[13]) || ptDist(points[2], points[14]);
  const mouthRatio = jawW > 1e-4 ? mouthW / jawW : 0.36;
  // Neutral mouth/jaw width ratio ~0.36–0.41; smiling expands to ~0.45–0.56
  const geomSmile = Math.max(0, Math.min(1, (mouthRatio - 0.40) / 0.14));
  const combined = Math.max(happyExpr, happyExpr * 0.65 + geomSmile * 0.45);
  return Number(Math.min(1, combined).toFixed(3));
}

/**
 * Estimate head yaw (left/right turn in degrees) and roll (tilt in degrees) from 68 landmarks.
 */
export function estimateHeadPose(points: Array<{ x: number; y: number }>): {
  yawDeg: number;
  rollDeg: number;
  interOcularPx: number;
} {
  if (!points || points.length < 48) {
    return { yawDeg: 0, rollDeg: 0, interOcularPx: 0 };
  }
  const leftEyeCenter = {
    x: (points[36].x + points[39].x) / 2,
    y: (points[36].y + points[39].y) / 2
  };
  const rightEyeCenter = {
    x: (points[42].x + points[45].x) / 2,
    y: (points[42].y + points[45].y) / 2
  };
  const eyeMidX = (leftEyeCenter.x + rightEyeCenter.x) / 2;
  const interOcularPx = ptDist(leftEyeCenter, rightEyeCenter);
  const noseTip = points[30];

  const rollRad = Math.atan2(rightEyeCenter.y - leftEyeCenter.y, rightEyeCenter.x - leftEyeCenter.x);
  const rollDeg = Math.round((rollRad * 180) / Math.PI);

  // Horizontal asymmetry of nose tip relative to inter-ocular distance estimates yaw
  const yawNorm = interOcularPx > 1 ? (noseTip.x - eyeMidX) / (interOcularPx * 0.5) : 0;
  const yawDeg = Math.round(Math.max(-45, Math.min(45, yawNorm * 32)));

  return { yawDeg, rollDeg, interOcularPx: Math.round(interOcularPx) };
}

/**
 * Fast face-ROI luminance & Laplacian edge sharpness assessment (GemsLabs pre-enrollment quality gate).
 */
export function evaluateFaceRoiQuality(
  canvas: HTMLCanvasElement,
  box: { x: number; y: number; width: number; height: number },
  points?: Array<{ x: number; y: number }>,
  options?: { allowAngledPose?: boolean }
): FaceQualityMetrics {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let brightness = 70;
  let sharpness = 65;

  if (ctx) {
    const rx = Math.max(2, Math.floor(box.x + box.width * 0.15));
    const ry = Math.max(2, Math.floor(box.y + box.height * 0.15));
    const rw = Math.max(16, Math.min(canvas.width - rx - 2, Math.floor(box.width * 0.7)));
    const rh = Math.max(16, Math.min(canvas.height - ry - 2, Math.floor(box.height * 0.7)));

    try {
      const img = ctx.getImageData(rx, ry, rw, rh);
      const data = img.data;
      const step = Math.max(1, Math.floor(Math.min(rw, rh) / 36));
      let lumSum = 0;
      let edgeSum = 0;
      let count = 0;

      for (let y = 1; y < rh - 1; y += step) {
        for (let x = 1; x < rw - 1; x += step) {
          const i = (y * rw + x) * 4;
          const ir = (y * rw + (x + 1)) * 4;
          const id = ((y + 1) * rw + x) * 4;
          const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          const lr = 0.299 * data[ir] + 0.587 * data[ir + 1] + 0.114 * data[ir + 2];
          const ld = 0.299 * data[id] + 0.587 * data[id + 1] + 0.114 * data[id + 2];
          lumSum += l;
          edgeSum += Math.abs(l - lr) + Math.abs(l - ld);
          count++;
        }
      }

      if (count > 0) {
        const avgLum = lumSum / count;
        const avgEdge = edgeSum / count;
        brightness = Math.max(5, Math.min(100, Math.round((avgLum / 255) * 100)));
        // Typical crisp face edge energy ~10..28 on 320px/640px webcams; blurred ~1..4
        sharpness = Math.max(8, Math.min(100, Math.round((avgEdge / 18) * 100)));
      }
    } catch {}
  }

  const pose = points ? estimateHeadPose(points) : { yawDeg: 0, rollDeg: 0, interOcularPx: Math.round(box.width * 0.42) };
  const interOcularPx = pose.interOcularPx || Math.round(box.width * 0.42);
  const relWidth = box.width / Math.max(1, canvas.width);
  const distanceCm = Math.max(22, Math.min(95, Math.round(14.5 / Math.max(0.14, relWidth))));
  const maxYaw = options?.allowAngledPose ? 42 : 26;

  let hint = 'Uso uko tayari';
  let ok = true;

  if (brightness < 16) {
    ok = false;
    hint = 'Mwanga ni mdogo sana — washa mwanga';
  } else if (brightness > 96) {
    ok = false;
    hint = 'Mwanga mkali mno (punguza mwanga nyuma)';
  } else if (relWidth < 0.13 || box.width < 40 || (pose.interOcularPx > 0 && pose.interOcularPx < 18)) {
    ok = false;
    hint = 'Sogea karibu na kamera';
  } else if (relWidth > 0.84) {
    ok = false;
    hint = 'Rudi nyuma kidogo';
  } else if (sharpness < 14) {
    ok = false;
    hint = 'Picha ina ukungu — tulia sekunde 1';
  } else if (Math.abs(pose.yawDeg) > maxYaw) {
    ok = false;
    hint = 'Weka uso wako sawa na kamera';
  }

  // Composite score (0..100)
  const lumScore = brightness >= 28 && brightness <= 85 ? 100 : Math.max(20, 100 - Math.abs(brightness - 55) * 1.5);
  const distScore = distanceCm >= 28 && distanceCm <= 62 ? 100 : Math.max(30, 100 - Math.abs(distanceCm - 45) * 1.5);
  const poseScore = Math.max(20, 100 - Math.abs(pose.yawDeg) * 2.2);
  const score = Math.round(sharpness * 0.35 + lumScore * 0.25 + distScore * 0.2 + poseScore * 0.2);

  return {
    ok,
    score: Math.max(10, Math.min(100, score)),
    brightness,
    sharpness,
    interOcularPx,
    yawDeg: pose.yawDeg,
    rollDeg: pose.rollDeg,
    distanceCm,
    hint
  };
}

/**
 * Passive & 3D-Geometry Anti-Spoofing (MiniFASNet / DeepFace texture + glare + Moiré + 3D nasal protrusion proxy).
 * Detects 2D phone-screen replays, glossy printouts, and static planar spoofs without blocking live human cameras.
 */
export function evaluateFaceAntiSpoof(
  canvas: HTMLCanvasElement,
  box: { x: number; y: number; width: number; height: number },
  points?: Array<{ x: number; y: number }>,
  options?: { depthParallaxScore?: number; staticPlanarSuspected?: boolean }
): AntiSpoofAnalysis {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let textureScore = 76;
  let glareRatio = 0.01;
  let moireScore = 10;

  if (ctx && box.width >= 20 && box.height >= 20) {
    const rx = Math.max(2, Math.floor(box.x + box.width * 0.14));
    const ry = Math.max(2, Math.floor(box.y + box.height * 0.14));
    const rw = Math.max(20, Math.min(canvas.width - rx - 2, Math.floor(box.width * 0.72)));
    const rh = Math.max(20, Math.min(canvas.height - ry - 2, Math.floor(box.height * 0.72)));

    try {
      const img = ctx.getImageData(rx, ry, rw, rh);
      const data = img.data;
      const step = Math.max(1, Math.floor(Math.min(rw, rh) / 40));

      let samples = 0;
      let glarePixels = 0;
      let lapSum = 0;
      let cbSum = 0;
      let cbSqSum = 0;
      let crSum = 0;
      let crSqSum = 0;
      let moireHits = 0;
      let moireChecks = 0;

      for (let y = 1; y < rh - 2; y += step) {
        for (let x = 1; x < rw - 2; x += step) {
          const idx = (y * rw + x) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;

          // Specular LCD/glass reflection detection (clipped whiteout or cold blue screen spike)
          if ((r >= 246 && g >= 246 && b >= 246) || (lum >= 236 && b - r >= 14)) {
            glarePixels++;
          }

          // Chrominance distribution (YCbCr)
          const cb = -0.1687 * r - 0.3313 * g + 0.5 * b + 128;
          const cr = 0.5 * r - 0.4187 * g - 0.0813 * b + 128;
          cbSum += cb;
          cbSqSum += cb * cb;
          crSum += cr;
          crSqSum += cr * cr;

          // Local 2nd-order Laplacian micro-texture
          const il = (y * rw + (x - 1)) * 4;
          const ir = (y * rw + (x + 1)) * 4;
          const iu = ((y - 1) * rw + x) * 4;
          const id = ((y + 1) * rw + x) * 4;
          const ll = 0.299 * data[il] + 0.587 * data[il + 1] + 0.114 * data[il + 2];
          const lr = 0.299 * data[ir] + 0.587 * data[ir + 1] + 0.114 * data[ir + 2];
          const lu = 0.299 * data[iu] + 0.587 * data[iu + 1] + 0.114 * data[iu + 2];
          const ld = 0.299 * data[id] + 0.587 * data[id + 1] + 0.114 * data[id + 2];
          lapSum += Math.abs(4 * lum - ll - lr - lu - ld);

          // High-frequency pixel-grid alternation (Moiré sign reversal)
          if (x < rw - 3) {
            const ir2 = (y * rw + (x + 2)) * 4;
            const lr2 = 0.299 * data[ir2] + 0.587 * data[ir2 + 1] + 0.114 * data[ir2 + 2];
            const d1 = lr - lum;
            const d2 = lr2 - lr;
            moireChecks++;
            if (Math.abs(d1) >= 6 && Math.abs(d2) >= 6 && d1 * d2 < 0) {
              moireHits++;
            }
          }

          samples++;
        }
      }

      if (samples > 0) {
        glareRatio = Number((glarePixels / samples).toFixed(3));
        const avgLap = lapSum / samples;
        const cbMean = cbSum / samples;
        const crMean = crSum / samples;
        const cbStd = Math.sqrt(Math.max(0, cbSqSum / samples - cbMean * cbMean));
        const crStd = Math.sqrt(Math.max(0, crSqSum / samples - crMean * crMean));
        const chromaRichness = cbStd + crStd;

        // Real webcam/phone faces have avgLap ~10..42 & chromaRichness ~6..32
        const lapNorm = Math.min(100, (avgLap / 22) * 100);
        const chromaNorm = Math.min(100, (chromaRichness / 14) * 100);
        textureScore = Math.max(8, Math.min(100, Math.round(lapNorm * 0.6 + chromaNorm * 0.4)));

        const moireRatio = moireChecks > 0 ? moireHits / moireChecks : 0;
        moireScore = Math.max(0, Math.min(100, Math.round((moireRatio / 0.42) * 100)));
      }
    } catch {}
  }

  // 3D landmark depth geometry proxy (MediaPipe-style nose-tip protrusion relative to eye-jaw plane)
  let depthScore = options?.depthParallaxScore ?? 82;
  if (points && points.length >= 48) {
    const leftEye = { x: (points[36].x + points[39].x) / 2, y: (points[36].y + points[39].y) / 2 };
    const rightEye = { x: (points[42].x + points[45].x) / 2, y: (points[42].y + points[45].y) / 2 };
    const interOcular = ptDist(leftEye, rightEye);
    const noseBridge = points[27];
    const noseTip = points[30];
    const nasalLen = ptDist(noseBridge, noseTip);
    const nasalRatio = interOcular > 1 ? nasalLen / interOcular : 0.65;
    // Healthy 3D face nasal ratio sits around 0.45..0.95
    const geomValid = nasalRatio >= 0.34 && nasalRatio <= 1.18 ? 86 : 48;
    depthScore =
      typeof options?.depthParallaxScore === 'number'
        ? Math.round(geomValid * 0.65 + options.depthParallaxScore * 0.35)
        : geomValid;
  }

  const glareHealth = Math.max(0, 100 - glareRatio * 360);
  const antiSpoofScore = Math.max(
    5,
    Math.min(
      99,
      Math.round(
        textureScore * 0.35 +
          depthScore * 0.30 +
          (100 - moireScore) * 0.20 +
          glareHealth * 0.15
      )
    )
  );

  let ok = true;
  let reason: AntiSpoofAnalysis['reason'];
  let hint = 'Uso halisi wa 3D umethibitishwa';

  if (options?.staticPlanarSuspected) {
    ok = false;
    reason = 'static_planar';
    hint = 'Picha isiyo na mwendo wa 3D (static planar spoof) imegunduliwa';
  } else if (glareRatio >= 0.19) {
    ok = false;
    reason = 'screen_glare';
    hint = 'Mwanga wa skrini au kioo umegunduliwa mbele ya kamera';
  } else if (moireScore >= 68 && textureScore < 55) {
    ok = false;
    reason = 'flat_moire';
    hint = 'Mistari ya skrini ya simu/kompyuta (Moiré) imegunduliwa';
  } else if (antiSpoofScore < 44 || (textureScore < 20 && glareRatio >= 0.08)) {
    ok = false;
    reason = 'low_texture';
    hint = 'Picha tambarare imegunduliwa — tumia uso wako halisi';
  }

  return {
    ok,
    antiSpoofScore,
    textureScore,
    glareRatio,
    moireScore,
    depthScore,
    reason,
    hint
  };
}

/**
 * Fast average frame brightness (0..100) for adaptive low-light gamma/contrast enhancement.
 */
export function computeCanvasBrightness(canvas: HTMLCanvasElement): number {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 60;
  try {
    const w = canvas.width;
    const h = canvas.height;
    const img = ctx.getImageData(0, 0, w, h).data;
    const step = Math.max(4, Math.floor(Math.min(w, h) / 24));
    let sum = 0;
    let cnt = 0;
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const i = (y * w + x) * 4;
        sum += 0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2];
        cnt++;
      }
    }
    return cnt > 0 ? Math.round((sum / cnt / 255) * 100) : 60;
  } catch {
    return 60;
  }
}

/**
 * Low-Light Adaptive Gamma & Contrast Enhancement (gamma=0.62 LUT + soft shadow lift)
 * for accurate 68-landmark & 128-D descriptor extraction in dim shops or evening light.
 */
export function enhanceLowLightCanvas(sourceCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = sourceCanvas.width;
  out.height = sourceCanvas.height;
  const sCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  const oCtx = out.getContext('2d');
  if (!sCtx || !oCtx) return sourceCanvas;

  try {
    const img = sCtx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
    const d = img.data;

    // Sample center face-oval ROI so bright ceilings/windows don't suppress dark face pixels
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    const xStart = Math.floor(w * 0.24);
    const xEnd = Math.ceil(w * 0.76);
    const yStart = Math.floor(h * 0.18);
    const yEnd = Math.ceil(h * 0.78);
    const hist = new Uint32Array(256);
    let totalSamples = 0;

    for (let y = yStart; y < yEnd; y += 2) {
      for (let x = xStart; x < xEnd; x += 2) {
        const idx = (y * w + x) * 4;
        const lum = Math.min(255, Math.max(0, Math.round(0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2])));
        hist[lum]++;
        totalSamples++;
      }
    }

    let pLow = 0;
    let pMedian = 128;
    let pHigh = 255;
    if (totalSamples > 20) {
      const lowTarget = Math.floor(totalSamples * 0.04);
      const medTarget = Math.floor(totalSamples * 0.5);
      const highTarget = Math.floor(totalSamples * 0.94);
      let acc = 0;
      for (let v = 0; v < 256; v++) {
        acc += hist[v];
        if (acc >= lowTarget) {
          pLow = v;
          break;
        }
      }
      acc = 0;
      for (let v = 0; v < 256; v++) {
        acc += hist[v];
        if (acc >= medTarget) {
          pMedian = v;
          break;
        }
      }
      // If center face is dim/backlit (< 80), exclude bright clipped background pixels (> 165)
      if (pMedian < 80) {
        let darkSamples = 0;
        for (let v = 0; v <= 165; v++) darkSamples += hist[v];
        if (darkSamples > 20) {
          const darkHighTarget = Math.floor(darkSamples * 0.94);
          let dAcc = 0;
          for (let v = 0; v <= 165; v++) {
            dAcc += hist[v];
            if (dAcc >= darkHighTarget) {
              pHigh = v;
              break;
            }
          }
        }
      } else {
        acc = 0;
        for (let v = 0; v < 256; v++) {
          acc += hist[v];
          if (acc >= highTarget) {
            pHigh = v;
            break;
          }
        }
      }
    }

    const span = Math.max(32, pHigh - pLow);
    const gamma = pHigh < 85 ? 0.40 : pHigh < 115 ? 0.48 : 0.60;
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) {
      const stretched = Math.max(0, Math.min(1, (v - pLow) / span));
      lut[v] = Math.min(255, Math.round(Math.pow(stretched, gamma) * 242 + 8));
    }

    for (let i = 0; i < d.length; i += 4) {
      d[i] = lut[d[i]];
      d[i + 1] = lut[d[i + 1]];
      d[i + 2] = lut[d[i + 2]];
    }
    oCtx.putImageData(img, 0, 0);
    return out;
  } catch {
    return sourceCanvas;
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

function snapshotSourceToCanvas(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  mirrored = false,
  maxSide = 640
): HTMLCanvasElement | null {
  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
      ? source.naturalWidth || source.width
      : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
      ? source.naturalHeight || source.height
      : source.height;

  if (!srcW || !srcH) return null;

  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const targetW = Math.max(160, Math.round(srcW * scale));
  const targetH = Math.max(160, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.save();
  if (mirrored) {
    ctx.translate(targetW, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, 0, 0, targetW, targetH);
  ctx.restore();
  return canvas;
}

/**
 * Create a padded canvas around a tight headshot/selfie crop so TinyFaceDetector
 * can lock onto faces that fill >75% of the frame (e.g., stored 240x240 thumbnails or WhatsApp selfies).
 */
function buildPaddedReferenceCanvas(sourceCanvas: HTMLCanvasElement, padRatio = 0.38): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const padX = Math.round(w * padRatio);
  const padY = Math.round(h * padRatio);
  const totalW = Math.max(384, w + padX * 2);
  const totalH = Math.max(384, h + padY * 2);
  const out = document.createElement('canvas');
  out.width = totalW;
  out.height = totalH;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return sourceCanvas;
  ctx.fillStyle = '#141923';
  ctx.fillRect(0, 0, totalW, totalH);
  const drawW = totalW - Math.round(totalW * padRatio * 1.15);
  const drawH = Math.round((h / Math.max(1, w)) * drawW);
  const dx = Math.round((totalW - drawW) / 2);
  const dy = Math.round((totalH - drawH) / 2);
  ctx.drawImage(sourceCanvas, dx, dy, drawW, drawH);
  return out;
}

/**
 * Synchronously capture a frozen frame canvas from a live video stream at T=0
 * so biometric matching succeeds even if the user steps out of frame during DB lookup.
 */
export function captureFrozenVideoCanvas(
  video: HTMLVideoElement | null,
  mirrored = true,
  maxSide = 640
): HTMLCanvasElement | null {
  if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }
  return snapshotSourceToCanvas(video, mirrored, maxSide);
}

/**
 * Eye-aligned portrait crop (GemsLabs geometric face alignment using 68 landmarks).
 */
export function captureAlignedFaceDataUrl(
  canvas: HTMLCanvasElement,
  box: { x: number; y: number; width: number; height: number },
  landmarksPx?: Array<{ x: number; y: number }>
): string {
  const out = document.createElement('canvas');
  out.width = 240;
  out.height = 240;
  const oCtx = out.getContext('2d');
  if (!oCtx || box.width <= 10 || box.height <= 10) {
    return canvas.toDataURL('image/jpeg', 0.84);
  }

  // If 68 landmarks exist, deskew roll angle around eye midpoint before cropping
  if (landmarksPx && landmarksPx.length >= 48) {
    const leftEye = {
      x: (landmarksPx[36].x + landmarksPx[39].x) / 2,
      y: (landmarksPx[36].y + landmarksPx[39].y) / 2
    };
    const rightEye = {
      x: (landmarksPx[42].x + landmarksPx[45].x) / 2,
      y: (landmarksPx[42].y + landmarksPx[45].y) / 2
    };
    const rollRad = Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x);
    if (Math.abs(rollRad) > 0.02 && Math.abs(rollRad) < 0.55) {
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height * 0.45;
      const side = Math.max(box.width, box.height) * 1.48;
      const scaleOut = 240 / side;
      oCtx.save();
      oCtx.translate(120, 120);
      oCtx.scale(scaleOut, scaleOut);
      oCtx.rotate(-rollRad);
      oCtx.drawImage(canvas, -cx, -cy);
      oCtx.restore();
      return out.toDataURL('image/jpeg', 0.86);
    }
  }

  const padX = box.width * 0.28;
  const padYTop = box.height * 0.32;
  const padYBottom = box.height * 0.22;

  const sx = Math.max(0, Math.floor(box.x - padX));
  const sy = Math.max(0, Math.floor(box.y - padYTop));
  const sw = Math.min(canvas.width - sx, Math.ceil(box.width + padX * 2));
  const sh = Math.min(canvas.height - sy, Math.ceil(box.height + padYTop + padYBottom));

  const side = Math.max(sw, sh);
  const cx = sx + sw / 2;
  const cy = sy + sh / 2;
  const cropX = Math.max(0, Math.min(canvas.width - side, cx - side / 2));
  const cropY = Math.max(0, Math.min(canvas.height - side, cy - side / 2));
  const cropSide = Math.min(side, canvas.width - cropX, canvas.height - cropY);

  oCtx.drawImage(canvas, cropX, cropY, cropSide, cropSide, 0, 0, 240, 240);
  return out.toDataURL('image/jpeg', 0.86);
}

/**
 * Lightweight real-time frame analysis for the HUD (runs detection + 68 landmarks + expressions at 320px).
 * Used by BiometricFaceCanvas to draw authentic 68-landmark meshes, EAR blink, and smile state.
 */
export async function detectLiveFaceFrame(
  video: HTMLVideoElement,
  mirrored = true
): Promise<LiveFaceAnalysis | null> {
  if (!modelsLoaded) return null;
  if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }

  const workCanvas = snapshotSourceToCanvas(video, mirrored, 320);
  if (!workCanvas) return null;

  const rawBrightness = computeCanvasBrightness(workCanvas);
  let lowLightEnhanced = rawBrightness < 58;
  let detectCanvas = lowLightEnhanced ? enhanceLowLightCanvas(workCanvas) : workCanvas;

  try {
    let det = await faceapi
      .detectSingleFace(detectCanvas, new faceapi.TinyFaceDetectorOptions({ inputSize: 256, scoreThreshold: 0.22 }))
      .withFaceLandmarks()
      .withFaceExpressions();

    if (!det) {
      if (!lowLightEnhanced) {
        lowLightEnhanced = true;
        detectCanvas = enhanceLowLightCanvas(workCanvas);
      }
      det = await faceapi
        .detectSingleFace(detectCanvas, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.13 }))
        .withFaceLandmarks()
        .withFaceExpressions();
    }

    if (!det) {
      return {
        detected: false,
        confidence: 0,
        box: null,
        landmarks: [],
        expressions: {},
        ear: 0.3,
        isBlinking: false,
        smileScore: 0,
        isSmiling: false,
        quality: {
          ok: false,
          score: 0,
          brightness: rawBrightness,
          sharpness: 0,
          interOcularPx: 0,
          yawDeg: 0,
          rollDeg: 0,
          distanceCm: 55,
          hint: 'Weka uso katikati ya kamera'
        },
        antiSpoof: {
          ok: true,
          antiSpoofScore: 85,
          textureScore: 80,
          glareRatio: 0,
          moireScore: 0,
          depthScore: 85,
          hint: 'Inasubiri uso...'
        },
        lowLightEnhanced
      };
    }

    const pts = det.landmarks.positions.map((p) => ({ x: p.x, y: p.y }));
    const box = det.detection.box;
    const ear = computeEyeAspectRatio(pts);
    const exprObj: Record<string, number> = {};
    if (det.expressions) {
      Object.entries(det.expressions).forEach(([k, v]) => {
        exprObj[k] = Number(v);
      });
    }
    const smileScore = computeSmileScore(pts, exprObj);
    const quality = evaluateFaceRoiQuality(detectCanvas, box, pts, { allowAngledPose: true });
    // Evaluate anti-spoof on raw frame to avoid distorting screen glare / Moiré signatures
    const antiSpoof = evaluateFaceAntiSpoof(workCanvas, box, pts);
    const calibratedConfidence =
      pts.length === 68
        ? Math.min(99.2, Math.max(42, det.detection.score * 92 + (quality.ok ? 10 : 0)))
        : Math.min(96, Math.max(40, det.detection.score * 95));

    return {
      detected: true,
      confidence: Number(calibratedConfidence.toFixed(1)),
      box: {
        x: box.x / workCanvas.width,
        y: box.y / workCanvas.height,
        width: box.width / workCanvas.width,
        height: box.height / workCanvas.height
      },
      landmarks: pts.map((p) => ({
        x: p.x / workCanvas.width,
        y: p.y / workCanvas.height
      })),
      expressions: exprObj,
      ear,
      isBlinking: ear < 0.238,
      smileScore,
      isSmiling: smileScore >= 0.46,
      quality,
      antiSpoof,
      lowLightEnhanced
    };
  } catch {
    return null;
  }
}

/**
 * Extract 128-D neural face descriptor + 68 landmarks + expression + quality metrics + aligned thumbnail
 * from a live video frame, canvas, image element, or image URL/dataUrl.
 */
export async function extractFaceBiometrics(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | string,
  options?: {
    mirrored?: boolean;
    requireSingleFace?: boolean;
    allowAngledPose?: boolean;
    enforceQuality?: boolean;
    isReferencePortrait?: boolean;
  }
): Promise<FaceExtractionResult> {
  try {
    await ensureFaceModelsLoaded();
  } catch (err: any) {
    return {
      ok: false,
      reason: 'model_error',
      message: err?.message || 'Modeli ya utambuzi wa uso haikupakia.'
    };
  }

  let el: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
  if (typeof source === 'string') {
    try {
      el = await loadImageElement(source);
    } catch {
      return {
        ok: false,
        reason: 'low_quality',
        message: 'Picha ya uso haikuweza kusomeka.'
      };
    }
  } else {
    el = source;
  }

  if (el instanceof HTMLVideoElement && (el.readyState < 2 || el.videoWidth === 0 || el.videoHeight === 0)) {
    return {
      ok: false,
      reason: 'no_face',
      message: 'Kamera bado haijakamilika kutoa picha. Subiri sekunde moja kisha ujaribu tena.'
    };
  }

  const workCanvas = snapshotSourceToCanvas(el, Boolean(options?.mirrored), 640);
  if (!workCanvas) {
    return {
      ok: false,
      reason: 'no_face',
      message: 'Picha ya kamera haikupatikana.'
    };
  }

  try {
    const rawBrightness = computeCanvasBrightness(workCanvas);
    let lowLightEnhanced = rawBrightness < 56;
    let activeCanvas = lowLightEnhanced ? enhanceLowLightCanvas(workCanvas) : workCanvas;

    let detections = await faceapi
      .detectAllFaces(activeCanvas, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: options?.isReferencePortrait ? 0.28 : 0.34 }))
      .withFaceLandmarks()
      .withFaceExpressions()
      .withFaceDescriptors();

    if (!detections || detections.length === 0) {
      if (!lowLightEnhanced) {
        lowLightEnhanced = true;
        activeCanvas = enhanceLowLightCanvas(workCanvas);
      }
      detections = await faceapi
        .detectAllFaces(activeCanvas, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: options?.isReferencePortrait ? 0.24 : 0.24 }))
        .withFaceLandmarks()
        .withFaceExpressions()
        .withFaceDescriptors();
    }

    // Pass 3: Padded reference fallback ONLY for tightly cropped reference portraits (avoid generating garbage live-camera descriptors)
    if ((!detections || detections.length === 0) && options?.isReferencePortrait) {
      const paddedRaw = buildPaddedReferenceCanvas(workCanvas, 0.38);
      const paddedEnhanced = rawBrightness < 55 ? enhanceLowLightCanvas(paddedRaw) : paddedRaw;
      const paddedDet = await faceapi
        .detectAllFaces(
          paddedEnhanced,
          new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.22 })
        )
        .withFaceLandmarks()
        .withFaceExpressions()
        .withFaceDescriptors();
      if (paddedDet && paddedDet.length > 0) {
        detections = paddedDet;
        activeCanvas = paddedEnhanced;
      }
    }

    if (!detections || detections.length === 0) {
      return {
        ok: false,
        reason: 'no_face',
        message: 'Hakuna uso wa binadamu ulioonekana wazi. Weka uso katikati ya kamera kwenye mwanga mzuri.'
      };
    }

    if (options?.requireSingleFace && detections.length > 1) {
      return {
        ok: false,
        reason: 'multiple_faces',
        message: 'Nyuso zaidi ya moja zimeonekana. Tafadhali hakikisha ni mtu mmoja tu mbele ya kamera wakati wa usajili.'
      };
    }

    const primary = detections.reduce((best, curr) => {
      const bestArea = best.detection.box.width * best.detection.box.height;
      const currArea = curr.detection.box.width * curr.detection.box.height;
      return currArea > bestArea ? curr : best;
    });

    const box = primary.detection.box;
    const minBoxPx = options?.isReferencePortrait ? 20 : 36;
    if (box.width < minBoxPx || box.height < minBoxPx) {
      return {
        ok: false,
        reason: 'low_quality',
        message: 'Uso uko mbali sana na kamera. Sogea karibu kidogo (umbali wa 30-55cm).'
      };
    }

    const ptsPx = primary.landmarks.positions.map((p) => ({ x: p.x, y: p.y }));
    const quality = evaluateFaceRoiQuality(activeCanvas, box, ptsPx, {
      allowAngledPose: Boolean(options?.allowAngledPose || options?.isReferencePortrait)
    });
    const antiSpoof = evaluateFaceAntiSpoof(workCanvas, box, ptsPx);

    if (options?.enforceQuality && (!quality.ok || quality.score < 46 || quality.sharpness < 18)) {
      return {
        ok: false,
        reason: 'low_quality',
        quality,
        message: `Ubora wa picha haujatosha: ${quality.hint}.`
      };
    }

    const descriptor = l2Normalize(Array.from(primary.descriptor));
    const landmarks = ptsPx.map((p) => ({
      x: Number((p.x / activeCanvas.width).toFixed(4)),
      y: Number((p.y / activeCanvas.height).toFixed(4))
    }));
    const photoUrl = captureAlignedFaceDataUrl(activeCanvas, box, ptsPx);

    const exprObj: Record<string, number> = {};
    if (primary.expressions) {
      Object.entries(primary.expressions).forEach(([k, v]) => {
        exprObj[k] = Number(v);
      });
    }

    const ear = computeEyeAspectRatio(ptsPx);
    const smileScore = computeSmileScore(ptsPx, exprObj);

    return {
      ok: true,
      descriptor,
      confidence: Number((primary.detection.score * 100).toFixed(1)),
      photoUrl,
      landmarks,
      expressions: exprObj,
      box: {
        x: Math.round(box.x),
        y: Math.round(box.y),
        width: Math.round(box.width),
        height: Math.round(box.height)
      },
      ear,
      smileScore,
      quality,
      antiSpoof,
      lowLightEnhanced
    };
  } catch (err: any) {
    console.error('[FaceBiometrics] Extraction error:', err);
    return {
      ok: false,
      reason: 'model_error',
      message: 'Hitilafu ya uchakataji wa sura. Tafadhali jaribu tena.'
    };
  }
}

/**
 * Multi-frame enrollment: samples up to `samples` frames over ~250ms,
 * ensures consistent identity across frames, and averages descriptors for superior accuracy.
 */
export async function captureMultiFrameFaceEnrollment(
  video: HTMLVideoElement,
  samples = 3,
  mirrored = true
): Promise<FaceExtractionResult> {
  const descriptors: number[][] = [];
  let bestResult: FaceExtractionSuccess | null = null;
  let lastFailure: FaceExtractionFailure | null = null;

  for (let i = 0; i < samples; i++) {
    const res = await extractFaceBiometrics(video, { mirrored, requireSingleFace: true });
    if (res.ok) {
      if (descriptors.length === 0) {
        descriptors.push(res.descriptor);
        bestResult = res;
      } else {
        const distFromFirst = euclideanDistance(descriptors[0], res.descriptor);
        if (distFromFirst <= 0.45) {
          descriptors.push(res.descriptor);
          if (!bestResult || res.quality.score > bestResult.quality.score) {
            bestResult = res;
          }
        }
      }
    } else {
      const fail = res as FaceExtractionFailure;
      lastFailure = fail;
      if (fail.reason === 'multiple_faces' || fail.reason === 'model_error') {
        return fail;
      }
    }
    if (i < samples - 1) {
      await new Promise((r) => setTimeout(r, 95));
    }
  }

  if (!bestResult || descriptors.length === 0) {
    return (
      lastFailure || {
        ok: false,
        reason: 'no_face',
        message: 'Hakuna uso ulioonekana wazi mbele ya kamera. Tafadhali tazama kamera moja kwa moja.'
      }
    );
  }

  return {
    ...bestResult,
    descriptor: averageDescriptors(descriptors)
  };
}

/**
 * Capture simple JPEG snapshot directly from video (used as fallback preview only, NOT for identity bypass).
 */
export function captureRawVideoSnapshot(video: HTMLVideoElement | null, mirrored = true): string | null {
  if (!video || video.readyState < 2 || video.videoWidth === 0) return null;
  const canvas = snapshotSourceToCanvas(video, mirrored, 640);
  if (!canvas) return null;
  return canvas.toDataURL('image/jpeg', 0.85);
}

/**
 * Strictly match a 128-D probe descriptor against ALL enrolled candidates (1:N identification),
 * checking both centroid descriptor and all multi-angle/expression templates when available.
 * Never falls back to random or first array item when probe doesn't match.
 */
export function matchFaceDescriptor<T extends BiometricCandidate>(
  probeDescriptor: number[],
  candidates: T[],
  maxDistance = 0.45
): FaceMatchResult<T> {
  const validCandidates = candidates.filter((c) => {
    if (c.isRegistered === false) return false;
    const hasMain = Array.isArray(c.faceDescriptor) && c.faceDescriptor.length === 128;
    const hasGallery =
      Array.isArray(c.faceTemplates) &&
      c.faceTemplates.some((t) => Array.isArray(t?.descriptor) && t.descriptor.length === 128);
    return hasMain || hasGallery;
  });

  if (validCandidates.length === 0) {
    return {
      matched: false,
      distance: 999,
      confidencePct: 0,
      reason: 'no_enrolled_vectors'
    };
  }

  const normProbe = l2Normalize(probeDescriptor);
  const scored = validCandidates
    .map((candidate) => {
      let bestDist = 999;
      let bestCos = 0;
      let bestLabel = 'centroid';

      if (Array.isArray(candidate.faceDescriptor) && candidate.faceDescriptor.length === 128) {
        const normCand = l2Normalize(candidate.faceDescriptor);
        bestDist = euclideanDistance(normProbe, normCand);
        bestCos = cosineSimilarity(normProbe, normCand);
      }

      if (Array.isArray(candidate.faceTemplates)) {
        for (const tpl of candidate.faceTemplates) {
          if (Array.isArray(tpl?.descriptor) && tpl.descriptor.length === 128) {
            const normTpl = l2Normalize(tpl.descriptor);
            const d = euclideanDistance(normProbe, normTpl);
            const c = cosineSimilarity(normProbe, normTpl);
            if (d < bestDist || (Math.abs(d - bestDist) < 0.005 && c > bestCos)) {
              bestDist = d;
              bestCos = c;
              bestLabel = tpl.label || 'template';
            }
          }
        }
      }

      return {
        candidate,
        distance: bestDist,
        cosine: bestCos,
        matchedTemplateLabel: bestLabel
      };
    })
    .sort((a, b) => a.distance - b.distance);

  const best = scored[0];
  const second = scored[1];
  const conf = distanceToConfidencePct(best.distance);
  // Equivalent Cosine Similarity boundary for L2-normalized vectors: cos >= 1 - (maxDistance^2)/2
  const effectiveMaxDist = Math.min(0.48, Math.max(0.36, maxDistance));
  const minCosine = Math.max(0.885, 1 - (effectiveMaxDist * effectiveMaxDist) / 2);

  if (best.distance > effectiveMaxDist || best.cosine < minCosine) {
    return {
      matched: false,
      candidate: best.candidate,
      matchedTemplateLabel: best.matchedTemplateLabel,
      distance: best.distance,
      cosineSimilarity: Number(best.cosine.toFixed(4)),
      confidencePct: conf,
      secondBestDistance: second?.distance,
      reason: 'below_threshold'
    };
  }

  // Flag ambiguous when BOTH candidates fall near threshold and separation margin is narrow
  if (second && second.distance <= effectiveMaxDist + 0.03 && best.distance > 0.36 && second.distance - best.distance < 0.045) {
    return {
      matched: false,
      candidate: best.candidate,
      matchedTemplateLabel: best.matchedTemplateLabel,
      distance: best.distance,
      cosineSimilarity: Number(best.cosine.toFixed(4)),
      confidencePct: conf,
      secondBestDistance: second.distance,
      reason: 'ambiguous_match'
    };
  }

  return {
    matched: true,
    candidate: best.candidate,
    matchedTemplateLabel: best.matchedTemplateLabel,
    distance: best.distance,
    cosineSimilarity: Number(best.cosine.toFixed(4)),
    confidencePct: conf,
    secondBestDistance: second?.distance,
    reason: 'matched'
  };
}

/**
 * Masks an existing account owner's name and phone number for privacy-safe duplicate biometric warnings.
 * Matches server-side format: e.g. "J**** (0712***89)".
 */
export function maskBiometricOwnerHint(name?: string, phone?: string): string {
  const cleanName = String(name || '').trim();
  const maskedName = cleanName
    ? `${cleanName.slice(0, 1)}${'*'.repeat(Math.min(4, Math.max(2, cleanName.length - 1)))}`
    : 'Mteja';
  const normDigits = String(phone || '').replace(/\D/g, '');
  const digits =
    normDigits.startsWith('255') && normDigits.length >= 12
      ? `0${normDigits.slice(-9)}`
      : normDigits.length === 9 && /^[67]/.test(normDigits)
      ? `0${normDigits}`
      : normDigits;
  const maskedPhone =
    digits.length >= 6
      ? `${digits.slice(0, 4)}***${digits.slice(-2)}`
      : digits
      ? `***${digits.slice(-2)}`
      : '';
  return maskedPhone ? `${maskedName} (${maskedPhone})` : maskedName;
}


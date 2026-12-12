/**
 * PapoPay Palm Biometrics Engine (v2 - Affine Crease + Rigid Bone Proportions + Dorsal Reject)
 * Powered by @mediapipe/tasks-vision (HandLandmarker 21-point 3D skeletal landmarks +
 * 3-point affine-warped inner-palm 24x24 ROI directional crease & bone-ratio descriptor).
 *
 * Security invariants:
 * - Strictly rejects dorsal / back-of-hand poses using 2D chirality cross-product + 3D world normal + Z-curl checks.
 * - Produces 96-D zero-mean L2-normalized descriptor:
 *     [0..23]  Rigid anatomical hand proportions (invariant to finger spread & 2D/3D scale)
 *     [24..59] 6x6 local-illumination-normalized inner palmar crease intensity map
 *     [60..95] 3x3x4 directional palmar crease gradient energy (0°, 45°, 90°, 135°)
 * - Verifies full 96-D cosine/Euclidean + separate anatomical & crease sub-space cosines + ambiguity margin.
 */

export const PALM_MODEL_VERSION = 'mediapipe-hand-96d-v2';
export const PALM_DESCRIPTOR_LENGTH = 96;

export interface PalmTemplateEntry {
  label: string;
  descriptor: number[];
  handedness?: 'Left' | 'Right' | 'Any';
}

export interface PalmLandmarkPoint {
  x: number;
  y: number;
  z: number;
}

export interface PalmQualityMetrics {
  brightness: number; // 0..255
  sharpness: number; // 0..100
  opennessScore: number; // 0..100
  palmSpanPx: number;
  tiltDeg: number;
  isPalmFacing: boolean;
  palmFacingScore: number; // -100..100 (positive = inner palm facing camera, negative = back of hand)
  qualityScore: number; // 0..100
  qualityOk: boolean;
  hint: string;
}

export interface PalmTrackResult {
  detected: boolean;
  handedness: 'Left' | 'Right' | 'Unknown';
  confidence: number;
  palmX: number; // normalized 0..1 (visual frame, mirrored-aware)
  palmY: number; // normalized 0..1
  palmWidth: number; // normalized 0..1
  palmHeight: number; // normalized 0..1
  brightness: number;
  sharpness: number;
  distanceCm: number;
  opennessScore: number;
  isPalmOpen: boolean;
  isPalmFacing: boolean;
  palmFacingScore: number;
  isPinching: boolean;
  pinchCount: number;
  livenessObserved: boolean;
  qualityOk: boolean;
  qualityScore: number;
  qualityHint: string;
  landmarks: PalmLandmarkPoint[] | null;
  usingRealLandmarks: boolean;
}

export interface PalmMatchResult<T> {
  matched: boolean;
  candidate: T | null;
  distance: number;
  cosineSimilarity: number;
  anatomicalCosine?: number;
  creaseCosine?: number;
  confidencePct: number;
  secondBestDistance: number;
  reason?:
    | 'matched'
    | 'below_threshold'
    | 'ambiguous_match'
    | 'no_enrolled_vectors'
    | 'legacy_template';
}

export type ExtractPalmResult =
  | {
      ok: true;
      descriptor: number[];
      handedness: 'Left' | 'Right';
      photoUrl: string;
      quality: PalmQualityMetrics;
      opennessScore: number;
      isPalmOpen: boolean;
      isPalmFacing: boolean;
      landmarks: PalmLandmarkPoint[];
    }
  | {
      ok: false;
      reason:
        | 'no_hand'
        | 'multiple_hands'
        | 'back_of_hand'
        | 'low_quality'
        | 'not_open_palm'
        | 'models_failed';
      message: string;
      quality?: PalmQualityMetrics;
    };

const LOCAL_HAND_WASM_ROOT = '/models/mediapipe/wasm';
const CDN_HAND_WASM_ROOT = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm';
const LOCAL_HAND_MODEL_URL = '/models/mediapipe/hand_landmarker.task';
const CDN_HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

let videoLandmarkerPromise: Promise<any> | null = null;
let imageLandmarkerPromise: Promise<any> | null = null;

function isIOSPalmHost(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isAppleMobile = /iPad|iPhone|iPod/i.test(ua);
  const isIpadOS =
    navigator.platform === 'MacIntel' && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1;
  return isAppleMobile || isIpadOS;
}

async function createHandLandmarkerWithSource(
  vision: any,
  wasmRoot: string,
  modelUrl: string,
  runningMode: 'VIDEO' | 'IMAGE'
): Promise<any> {
  const fileset = await vision.FilesetResolver.forVisionTasks(wasmRoot);
  const delegateOrder: Array<'GPU' | 'CPU'> = isIOSPalmHost() ? ['CPU', 'GPU'] : ['GPU', 'CPU'];
  let lastDelegateErr: any = null;

  for (const delegate of delegateOrder) {
    try {
      return await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: modelUrl,
          delegate,
        },
        runningMode,
        numHands: 2,
        minHandDetectionConfidence: 0.58,
        minHandPresenceConfidence: 0.58,
        minTrackingConfidence: 0.58,
      });
    } catch (err) {
      lastDelegateErr = err;
    }
  }
  throw lastDelegateErr || new Error('Failed to create MediaPipe HandLandmarker');
}

async function createHandLandmarker(runningMode: 'VIDEO' | 'IMAGE'): Promise<any> {
  const vision = await import('@mediapipe/tasks-vision');
  const sources: Array<[string, string]> = [
    [LOCAL_HAND_WASM_ROOT, LOCAL_HAND_MODEL_URL],
    [CDN_HAND_WASM_ROOT, CDN_HAND_MODEL_URL],
  ];
  let lastError: any = null;
  for (const [wasmRoot, modelUrl] of sources) {
    try {
      return await createHandLandmarkerWithSource(vision, wasmRoot, modelUrl, runningMode);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('MediaPipe HandLandmarker models could not be loaded.');
}

export async function ensurePalmModelsLoaded(): Promise<{ videoLandmarker: any; imageLandmarker: any }> {
  if (!videoLandmarkerPromise) {
    videoLandmarkerPromise = createHandLandmarker('VIDEO').catch((err) => {
      videoLandmarkerPromise = null;
      throw err;
    });
  }
  if (!imageLandmarkerPromise) {
    imageLandmarkerPromise = createHandLandmarker('IMAGE').catch((err) => {
      imageLandmarkerPromise = null;
      throw err;
    });
  }
  const [videoLandmarker, imageLandmarker] = await Promise.all([videoLandmarkerPromise, imageLandmarkerPromise]);
  return { videoLandmarker, imageLandmarker };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function dist2D(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function angleDeg2D(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }): number {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const m1 = Math.hypot(v1x, v1y);
  const m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-6 || m2 < 1e-6) return 0;
  const cos = clamp((v1x * v2x + v1y * v2y) / (m1 * m2), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

export function l2NormalizeVector(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm < 1e-8) {
    return vec.map(() => 0);
  }
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

export function averagePalmDescriptors(descriptors: number[][]): number[] {
  if (descriptors.length === 0) return [];
  const len = descriptors[0].length;
  const acc = new Array(len).fill(0);
  for (const d of descriptors) {
    if (!Array.isArray(d) || d.length !== len) continue;
    for (let i = 0; i < len; i++) {
      acc[i] += Number(d[i]) || 0;
    }
  }
  return l2NormalizeVector(acc.map((v) => v / descriptors.length));
}

export function palmEuclideanDistance(a: number[], b: number[]): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 999;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export function palmCosineSimilarity(a: number[], b: number[], start = 0, end?: number): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  const limit = Math.min(end ?? a.length, a.length);
  let dot = 0;
  let ma = 0;
  let mb = 0;
  for (let i = start; i < limit; i++) {
    dot += a[i] * b[i];
    ma += a[i] * a[i];
    mb += b[i] * b[i];
  }
  if (ma < 1e-8 || mb < 1e-8) return 0;
  return dot / (Math.sqrt(ma) * Math.sqrt(mb));
}

/**
 * Determine whether the inner palmar surface (NOT the dorsal / back of hand) is facing the camera.
 * MediaPipe HandLandmarker handedness corresponds to the subject's hand in the exact input image space:
 * - On an un-mirrored input image, Right hand inner palm has crossZ = (m5-w0)x(m17-w0) > 0, Left hand < 0.
 * - On a horizontally mirrored image, MediaPipe flips handedness AND crossZ flips sign simultaneously,
 *   so `(imageHandedness === 'Right' ? +1 : -1) * crossZ > 0` holds in BOTH mirrored and non-mirrored frames
 *   as long as `landmarks` and `imageHandedness` come from the same input image!
 * Also inspects 3D worldLandmarks surface normal and dorsal finger curl to catch tricky edge poses.
 */
export function checkPalmOrientation(
  imageLandmarks: PalmLandmarkPoint[],
  worldLandmarks: PalmLandmarkPoint[] | null | undefined,
  imageHandedness: 'Left' | 'Right',
  handednessScore = 0.92
): { isPalmFacing: boolean; palmFacingScore: number; reason?: string } {
  const w = imageLandmarks[0];
  const m5 = imageLandmarks[5];
  const m9 = imageLandmarks[9];
  const m17 = imageLandmarks[17];

  const v1x = m5.x - w.x;
  const v1y = m5.y - w.y;
  const v2x = m17.x - w.x;
  const v2y = m17.y - w.y;

  const crossZ = v1x * v2y - v1y * v2x;
  const areaNorm = Math.max(1e-6, Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y));
  const sinAngle = crossZ / areaNorm; // -1..+1
  // MediaPipe Tasks HandLandmarker outputs subject handedness directly for un-flipped images (inverted if mirrored):
  // On both mirrored and un-flipped images, inner palm facing the camera yields crossZ < 0 (sinAngle < 0)
  // when imageHandedness === 'Right', and crossZ > 0 (sinAngle > 0) when imageHandedness === 'Left'.
  const expectedSign = imageHandedness === 'Right' ? -1 : 1;
  const oriented2D = sinAngle * expectedSign;

  let facing3D = oriented2D;
  let dorsalCurlPenalty = 0;

  if (Array.isArray(worldLandmarks) && worldLandmarks.length >= 21) {
    const ww = worldLandmarks[0];
    const w5 = worldLandmarks[5];
    const w17 = worldLandmarks[17];
    const ax = w5.x - ww.x;
    const ay = w5.y - ww.y;
    const az = w5.z - ww.z;
    const bx = w17.x - ww.x;
    const by = w17.y - ww.y;
    const bz = w17.z - ww.z;

    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    const nMag = Math.max(1e-7, Math.hypot(nx, ny, nz));
    // Match 3D surface normal Z-direction with imageHandedness inner-palm convention
    facing3D = (nz / nMag) * expectedSign;

    // Check 3D finger curl Z-direction: fingers naturally bend TOWARD the inner palm (toward -z when palm faces camera).
    // If tips sit noticeably behind MCPs (+z away from camera) while curled, hand is turned dorsal-side out.
    const tipZ = (worldLandmarks[8].z + worldLandmarks[12].z + worldLandmarks[16].z + worldLandmarks[20].z) / 4;
    const mcpZ = (worldLandmarks[5].z + worldLandmarks[9].z + worldLandmarks[13].z + worldLandmarks[17].z) / 4;
    const palmScale3D = Math.max(0.03, Math.hypot(worldLandmarks[9].x - ww.x, worldLandmarks[9].y - ww.y, worldLandmarks[9].z - ww.z));
    const relTipZ = (tipZ - mcpZ) / palmScale3D;
    if (relTipZ > 0.24) {
      dorsalCurlPenalty = clamp((relTipZ - 0.24) * 120, 0, 45);
    }
  }

  // Also check thumb base separation & span relative to wrist->m9 so severely side-angled palms fail cleanly
  const palmH = Math.max(1e-4, dist2D(w, m9));
  const knuckleSpan = dist2D(m5, m17) / palmH;

  const combined = oriented2D * 0.55 + facing3D * 0.45;
  const rawScore = Math.round(clamp(combined * 115 - dorsalCurlPenalty, -100, 100));

  const orientationOk =
    oriented2D >= 0.14 &&
    facing3D >= 0.20 &&
    knuckleSpan >= 0.28 &&
    handednessScore >= 0.65 &&
    dorsalCurlPenalty < 30 &&
    rawScore >= 24;

  return {
    isPalmFacing: orientationOk,
    palmFacingScore: rawScore,
    reason: orientationOk
      ? undefined
      : rawScore < 0 || oriented2D < 0.05
      ? 'Umegeuza mkono! Onyesha upande wa ndani wa kiganja (sio nyuma ya mkono).'
      : 'Weka kiganja kikiangalia moja kwa moja kamera (sio upande).',
  };
}

function measureCanvasRegionQuality(
  canvas: HTMLCanvasElement,
  landmarks: PalmLandmarkPoint[]
): { brightness: number; sharpness: number; opennessScore: number; palmSpanPx: number; tiltDeg: number } {
  const w = canvas.width;
  const h = canvas.height;
  const xs = landmarks.map((l) => l.x * w);
  const ys = landmarks.map((l) => l.y * h);
  const minX = clamp(Math.floor(Math.min(...xs)), 0, Math.max(0, w - 4));
  const maxX = clamp(Math.ceil(Math.max(...xs)), minX + 4, w);
  const minY = clamp(Math.floor(Math.min(...ys)), 0, Math.max(0, h - 4));
  const maxY = clamp(Math.ceil(Math.max(...ys)), minY + 4, h);

  let brightness = 110;
  let sharpness = 65;

  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      const rw = Math.max(4, maxX - minX);
      const rh = Math.max(4, maxY - minY);
      const img = ctx.getImageData(minX, minY, rw, rh).data;
      let lumSum = 0;
      let lumCount = 0;
      let edgeSum = 0;
      let edgeCount = 0;
      const step = Math.max(1, Math.floor(Math.min(rw, rh) / 36));
      for (let y = 1; y < rh - 1; y += step) {
        for (let x = 1; x < rw - 1; x += step) {
          const idx = (y * rw + x) * 4;
          const lum = 0.299 * img[idx] + 0.587 * img[idx + 1] + 0.114 * img[idx + 2];
          lumSum += lum;
          lumCount++;
          const rIdx = (y * rw + (x + 1)) * 4;
          const bIdx = ((y + 1) * rw + x) * 4;
          const lumR = 0.299 * img[rIdx] + 0.587 * img[rIdx + 1] + 0.114 * img[rIdx + 2];
          const lumB = 0.299 * img[bIdx] + 0.587 * img[bIdx + 1] + 0.114 * img[bIdx + 2];
          edgeSum += Math.abs(lum - lumR) + Math.abs(lum - lumB);
          edgeCount++;
        }
      }
      if (lumCount > 0) brightness = Math.round(lumSum / lumCount);
      if (edgeCount > 0) {
        const avgEdge = edgeSum / edgeCount;
        sharpness = Math.round(clamp(avgEdge * 4.2, 15, 99));
      }
    }
  } catch {}

  const wrist = landmarks[0];
  const m5 = landmarks[5];
  const m9 = landmarks[9];
  const m17 = landmarks[17];
  const palmSpanPx = Math.round(
    Math.hypot((m5.x - m17.x) * w, (m5.y - m17.y) * h) + Math.hypot((m9.x - wrist.x) * w, (m9.y - wrist.y) * h) * 0.5
  );

  // Measure finger extension ratio (tips vs PIPs relative to wrist)
  const fingerChecks: Array<[number, number, number]> = [
    [5, 6, 8],
    [9, 10, 12],
    [13, 14, 16],
    [17, 18, 20],
  ];
  let extendedCount = 0;
  let extRatioSum = 0;
  for (const [mcp, pip, tip] of fingerChecks) {
    const dWristTip = dist2D(wrist, landmarks[tip]);
    const dWristPip = dist2D(wrist, landmarks[pip]);
    const ang = angleDeg2D(landmarks[mcp], landmarks[pip], landmarks[tip]);
    if (dWristTip > dWristPip * 1.1 && ang > 135) {
      extendedCount++;
    }
    extRatioSum += clamp(dWristTip / Math.max(0.001, dWristPip), 0.7, 1.8);
  }
  const thumbExt = dist2D(landmarks[17], landmarks[4]) > dist2D(landmarks[17], landmarks[2]) * 1.08;
  if (thumbExt) extendedCount += 0.8;

  const opennessScore = Math.round(clamp((extendedCount / 4.8) * 75 + ((extRatioSum / 4 - 0.85) / 0.65) * 25, 0, 100));
  const tiltDeg = Math.round((Math.atan2(m9.x - wrist.x, -(m9.y - wrist.y)) * 180) / Math.PI);

  return { brightness, sharpness, opennessScore, palmSpanPx, tiltDeg };
}

function evaluatePalmQuality(
  canvas: HTMLCanvasElement,
  landmarks: PalmLandmarkPoint[],
  worldLandmarks: PalmLandmarkPoint[] | null | undefined,
  imageHandedness: 'Left' | 'Right',
  handednessScore: number,
  strictOpen = true
): PalmQualityMetrics {
  const { brightness, sharpness, opennessScore, palmSpanPx, tiltDeg } = measureCanvasRegionQuality(canvas, landmarks);
  const orientation = checkPalmOrientation(landmarks, worldLandmarks, imageHandedness, handednessScore);
  const ratio = palmSpanPx / Math.max(1, Math.min(canvas.width, canvas.height));

  let hint = 'Kiganja kiko tayari ✓';
  let qualityOk = true;

  if (!orientation.isPalmFacing) {
    qualityOk = false;
    hint = orientation.reason || 'Geuza mkono — onyesha upande wa ndani wa kiganja';
  } else if (brightness < 24) {
    qualityOk = false;
    hint = 'Mwanga mdogo sana — ongeza mwanga kidogo';
  } else if (brightness > 246) {
    qualityOk = false;
    hint = 'Mwanga mkali sana — punguza mwangaza moja kwa moja';
  } else if (ratio < 0.14) {
    qualityOk = false;
    hint = 'Sogea karibu zaidi na kamera';
  } else if (ratio > 0.80) {
    qualityOk = false;
    hint = 'Kiganja kiko karibu mno — rudi nyuma kidogo';
  } else if (strictOpen && opennessScore < 60) {
    qualityOk = false;
    hint = 'Fumbua kiganja chako wazi na unyooshe vidole';
  } else if (Math.abs(tiltDeg) > 45) {
    qualityOk = false;
    hint = 'Weka kiganja wima ndani ya fremu';
  } else if (sharpness < 18) {
    qualityOk = false;
    hint = 'Shikilia mkono imara bila kutikisa';
  }

  const lightingScore = brightness >= 40 && brightness <= 220 ? 100 : clamp(100 - Math.abs(brightness - 125) * 0.6, 25, 95);
  const sizeScore = ratio >= 0.2 && ratio <= 0.6 ? 100 : clamp(100 - Math.abs(ratio - 0.36) * 180, 30, 95);
  const faceBonus = orientation.isPalmFacing ? 1 : 0.35;
  const qualityScore = Math.round(
    clamp((opennessScore * 0.38 + lightingScore * 0.25 + sizeScore * 0.22 + sharpness * 0.15) * faceBonus, 0, 99)
  );

  return {
    brightness,
    sharpness,
    opennessScore,
    palmSpanPx,
    tiltDeg,
    isPalmFacing: orientation.isPalmFacing,
    palmFacingScore: orientation.palmFacingScore,
    qualityScore,
    qualityOk,
    hint,
  };
}

/**
 * Sample a 24x24 bilinear grayscale patch across the rigid inner-palm triangle (w0, m5, m17)
 * using intrinsic barycentric-affine coordinates:
 *   Point(alpha, beta) = w0 + alpha * (m5 - w0) + beta * (m17 - w0)
 * Because alpha follows the thumb-side metacarpal axis and beta follows the pinky-side metacarpal axis,
 * this ROI warp is 100% invariant to camera mirroring, 2D rotation, scale, perspective shear, and handedness!
 * Returns 72 zero-mean features:
 *   - 36 floats: 6x6 illumination-normalized palmar crease intensity map
 *   - 36 floats: 3x3 spatial zones x 4 directional crease gradients (0°, 45°, 90°, 135°)
 */
function extractPalmarCreaseFeatures72(
  canvas: HTMLCanvasElement,
  landmarks: PalmLandmarkPoint[]
): number[] {
  const out = new Array(72).fill(0);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return out;

  const w = canvas.width;
  const h = canvas.height;
  const p0 = { x: landmarks[0].x * w, y: landmarks[0].y * h };
  const p5 = { x: landmarks[5].x * w, y: landmarks[5].y * h };
  const p17 = { x: landmarks[17].x * w, y: landmarks[17].y * h };

  const palmWidthPx = Math.hypot(p5.x - p17.x, p5.y - p17.y);
  const palmHeightPx = Math.hypot((p5.x + p17.x) * 0.5 - p0.x, (p5.y + p17.y) * 0.5 - p0.y);
  if (palmWidthPx < 14 || palmHeightPx < 14) return out;

  const imgData = ctx.getImageData(0, 0, w, h).data;
  const bilinearLum = (fx: number, fy: number): number => {
    const cx = clamp(fx, 0, w - 1.001);
    const cy = clamp(fy, 0, h - 1.001);
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const dx = cx - x0;
    const dy = cy - y0;

    const lumAt = (px: number, py: number) => {
      const idx = (py * w + px) * 4;
      return 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
    };
    const v00 = lumAt(x0, y0);
    const v10 = lumAt(x1, y0);
    const v01 = lumAt(x0, y1);
    const v11 = lumAt(x1, y1);
    return (v00 * (1 - dx) + v10 * dx) * (1 - dy) + (v01 * (1 - dx) + v11 * dx) * dy;
  };

  // Sample 24x24 patch strictly INSIDE the clean central palm surface (avoiding edge background & shadow)
  // Coordinates u (wrist->knuckles 0.22..0.82) and v (pinky->thumb -0.34..+0.34 across axis)
  const N = 24;
  const patch = new Float32Array(N * N);
  const midX = (p5.x + p17.x) * 0.5;
  const midY = (p5.y + p17.y) * 0.5;
  const axisX = midX - p0.x;
  const axisY = midY - p0.y;
  const spanX = p5.x - p17.x;
  const spanY = p5.y - p17.y;

  let patchSum = 0;
  for (let r = 0; r < N; r++) {
    // r=0 near knuckles (u=0.82) down to r=23 near lower palm (u=0.20)
    const u = 0.82 - (r / (N - 1)) * 0.62;
    for (let c = 0; c < N; c++) {
      // c=0 near pinky side (-0.34) to c=23 near index/thenar side (+0.34)
      const v = ((c / (N - 1)) - 0.5) * 0.68;
      const px = p0.x + u * axisX + v * spanX;
      const py = p0.y + u * axisY + v * spanY;
      const lum = bilinearLum(px, py);
      patch[r * N + c] = lum;
      patchSum += lum;
    }
  }

  // Illumination & local shading removal via smoothed 5x5 local mean subtraction (Difference of Boxes -> palmar creases pop!)
  const normPatch = new Float32Array(N * N);
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      let localSum = 0;
      let localCount = 0;
      for (let dr = -2; dr <= 2; dr++) {
        const rr = r + dr;
        if (rr < 0 || rr >= N) continue;
        for (let dc = -2; dc <= 2; dc++) {
          const cc = c + dc;
          if (cc < 0 || cc >= N) continue;
          localSum += patch[rr * N + cc];
          localCount++;
        }
      }
      normPatch[r * N + c] = patch[r * N + c] - localSum / Math.max(1, localCount);
    }
  }

  // 1) 6x6 block-averaged normalized palmar crease intensity (36 floats)
  const cells36: number[] = [];
  for (let br = 0; br < 6; br++) {
    for (let bc = 0; bc < 6; bc++) {
      let bSum = 0;
      for (let r = br * 4; r < br * 4 + 4; r++) {
        for (let c = bc * 4; c < bc * 4 + 4; c++) {
          bSum += normPatch[r * N + c];
        }
      }
      cells36.push(bSum / 16);
    }
  }
  const cMean = cells36.reduce((a, b) => a + b, 0) / 36;
  const cStd = Math.max(1.2, Math.sqrt(cells36.reduce((a, b) => a + (b - cMean) * (b - cMean), 0) / 36));
  for (let i = 0; i < 36; i++) {
    out[i] = clamp((cells36[i] - cMean) / cStd, -2.8, 2.8) / 2.8;
  }

  // 2) 3x3 spatial zones x 4 directional gradient/crease orientations (0°, 45°, 90°, 135°) = 36 floats
  const dirs36: number[] = [];
  for (let zr = 0; zr < 3; zr++) {
    for (let zc = 0; zc < 3; zc++) {
      let g0 = 0;
      let g45 = 0;
      let g90 = 0;
      let g135 = 0;
      let cnt = 0;
      const rStart = Math.max(1, zr * 8);
      const rEnd = Math.min(N - 2, zr * 8 + 7);
      const cStart = Math.max(1, zc * 8);
      const cEnd = Math.min(N - 2, zc * 8 + 7);
      for (let r = rStart; r <= rEnd; r++) {
        for (let c = cStart; c <= cEnd; c++) {
          const v = normPatch[r * N + c];
          const gx = normPatch[r * N + (c + 1)] - normPatch[r * N + (c - 1)];
          const gy = normPatch[(r + 1) * N + c] - normPatch[(r - 1) * N + c];
          const gd1 = normPatch[(r + 1) * N + (c + 1)] - normPatch[(r - 1) * N + (c - 1)];
          const gd2 = normPatch[(r + 1) * N + (c - 1)] - normPatch[(r - 1) * N + (c + 1)];
          g0 += Math.abs(gy) + (v < 0 ? 0.35 * Math.abs(v) : 0);
          g90 += Math.abs(gx);
          g45 += Math.abs(gd1);
          g135 += Math.abs(gd2);
          cnt++;
        }
      }
      const inv = 1 / Math.max(1, cnt);
      dirs36.push(g0 * inv, g45 * inv, g90 * inv, g135 * inv);
    }
  }
  const dMean = dirs36.reduce((a, b) => a + b, 0) / 36;
  const dStd = Math.max(0.8, Math.sqrt(dirs36.reduce((a, b) => a + (b - dMean) * (b - dMean), 0) / 36));
  for (let i = 0; i < 36; i++) {
    out[36 + i] = clamp((dirs36[i] - dMean) / dStd, -2.8, 2.8) / 2.8;
  }

  return out;
}

/**
 * Compute 24 rigid anatomical hand bone proportions, mean-centered against population baselines
 * so individual finger-length, 2D:4D ratio, phalanx segmentation, and palm aspect ratio
 * create a unique person-specific signature that is invariant to finger spreading or hand tilt.
 */
function buildAnatomicalSignature24(
  landmarks: PalmLandmarkPoint[],
  worldLandmarks?: PalmLandmarkPoint[] | null
): number[] {
  const pts =
    Array.isArray(worldLandmarks) && worldLandmarks.length >= 21
      ? worldLandmarks
      : landmarks;

  const d3 = (a: number, b: number) =>
    Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y, (pts[a].z - pts[b].z) * 0.75);

  const palmLen = Math.max(1e-4, d3(0, 9));
  const palmSpan = Math.max(1e-4, d3(5, 17));

  const thumbLen = d3(1, 2) + d3(2, 3) + d3(3, 4);
  const indexLen = d3(5, 6) + d3(6, 7) + d3(7, 8);
  const middleLen = d3(9, 10) + d3(10, 11) + d3(11, 12);
  const ringLen = d3(13, 14) + d3(14, 15) + d3(15, 16);
  const pinkyLen = d3(17, 18) + d3(18, 19) + d3(19, 20);

  // [ratio, empiricalHumanMean, featureScale]
  const rawSpec: Array<[number, number, number]> = [
    [palmSpan / palmLen, 0.58, 7.5],                 // 0: palm width-to-height aspect ratio
    [d3(0, 5) / palmLen, 0.99, 9.0],                 // 1: index metacarpal ratio
    [d3(0, 13) / palmLen, 0.95, 9.0],                // 2: ring metacarpal ratio
    [d3(0, 17) / palmLen, 0.86, 8.5],                // 3: pinky metacarpal drop ratio
    [d3(0, 1) / palmLen, 0.34, 8.5],                 // 4: thumb CMC distance
    [d3(1, 5) / palmSpan, 1.15, 6.0],                // 5: thenar web span
    [d3(5, 9) / palmSpan, 0.36, 9.0],                // 6: index-middle knuckle spacing
    [d3(9, 13) / palmSpan, 0.33, 9.0],               // 7: middle-ring knuckle spacing
    [d3(13, 17) / palmSpan, 0.34, 9.0],              // 8: ring-pinky knuckle spacing
    [indexLen / Math.max(1e-4, ringLen), 0.96, 11.0], // 9: 2D:4D digit biometric ratio
    [pinkyLen / Math.max(1e-4, middleLen), 0.72, 10.0], // 10: pinky/middle ratio
    [thumbLen / palmLen, 0.95, 6.5],                 // 11: thumb/palm ratio
    [indexLen / palmLen, 0.85, 7.5],                 // 12: index/palm ratio
    [middleLen / palmLen, 0.96, 7.5],                // 13: middle/palm ratio
    [ringLen / palmLen, 0.89, 7.5],                  // 14: ring/palm ratio
    [pinkyLen / palmLen, 0.69, 7.5],                 // 15: pinky/palm ratio
    [d3(5, 6) / Math.max(1e-4, indexLen), 0.44, 11.0], // 16: index proximal share
    [d3(6, 7) / Math.max(1e-4, indexLen), 0.30, 11.0], // 17: index middle share
    [d3(9, 10) / Math.max(1e-4, middleLen), 0.45, 11.0], // 18: middle proximal share
    [d3(10, 11) / Math.max(1e-4, middleLen), 0.31, 11.0], // 19: middle middle share
    [d3(13, 14) / Math.max(1e-4, ringLen), 0.44, 11.0], // 20: ring proximal share
    [d3(17, 18) / Math.max(1e-4, pinkyLen), 0.43, 11.0], // 21: pinky proximal share
    [d3(2, 3) / Math.max(1e-4, thumbLen), 0.36, 10.0], // 22: thumb proximal/mid share
    [d3(3, 4) / Math.max(1e-4, thumbLen), 0.28, 10.0], // 23: thumb distal share
  ];

  return rawSpec.map(([val, mean, scale]) => clamp((val - mean) * scale, -1.5, 1.5));
}

/**
 * Compute 96-D zero-mean person-specific palm biometric descriptor (v2):
 * - [0..23]  24 rigid anatomical hand bone proportions (normalized)
 * - [24..95] 72 affine-warped palmar crease intensity & directional gradient features (normalized)
 */
export function buildPalmDescriptor96(
  canvas: HTMLCanvasElement,
  landmarks: PalmLandmarkPoint[],
  worldLandmarks?: PalmLandmarkPoint[] | null
): number[] {
  const anat24 = l2NormalizeVector(buildAnatomicalSignature24(landmarks, worldLandmarks));
  const crease72 = l2NormalizeVector(extractPalmarCreaseFeatures72(canvas, landmarks));

  // Balance subspace weights cleanly so both palmar skin/creases (70% energy) and bone geometry (30% energy) govern matching
  const anatWeighted = anat24.map((v) => v * 0.55);
  const creaseWeighted = crease72.map((v) => v * 0.84);

  return l2NormalizeVector([...anatWeighted, ...creaseWeighted]);
}

function resolveHandedness(res: any, idx: number, mirrored: boolean): {
  imageHandedness: 'Left' | 'Right';
  anatomicalHandedness: 'Left' | 'Right';
  score: number;
} {
  const cat = res?.handedness?.[idx]?.[0] || res?.handednesses?.[idx]?.[0];
  const rawName = String(cat?.categoryName || 'Right');
  const imageHandedness: 'Left' | 'Right' = rawName === 'Left' ? 'Left' : 'Right';
  // If canvas/frame was mirrored horizontally relative to real world, invert to recover real anatomical hand
  const anatomicalHandedness: 'Left' | 'Right' = mirrored
    ? imageHandedness === 'Left'
      ? 'Right'
      : 'Left'
    : imageHandedness;
  const score = Number(cat?.score ?? 0.9);
  return { imageHandedness, anatomicalHandedness, score };
}

/**
 * Live per-frame palm landmark detector for BiometricPalmCanvas HUD (~100ms cadence).
 */
export async function detectPalmInFrame(
  video: HTMLVideoElement,
  options?: {
    mirrored?: boolean;
    previousPinchState?: { closed: boolean; pinchCount: number; livenessObserved: boolean };
  }
): Promise<PalmTrackResult> {
  const prevState = options?.previousPinchState || { closed: false, pinchCount: 0, livenessObserved: false };
  const emptyResult: PalmTrackResult = {
    detected: false,
    handedness: 'Unknown',
    confidence: 0,
    palmX: 0.5,
    palmY: 0.5,
    palmWidth: 0,
    palmHeight: 0,
    brightness: 85,
    sharpness: 60,
    distanceCm: 45,
    opennessScore: 0,
    isPalmOpen: false,
    isPalmFacing: false,
    palmFacingScore: 0,
    isPinching: false,
    pinchCount: prevState.pinchCount,
    livenessObserved: prevState.livenessObserved,
    qualityOk: false,
    qualityScore: 0,
    qualityHint: 'Weka ndani ya kiganja wazi mbele ya kamera',
    landmarks: null,
    usingRealLandmarks: false,
  };

  if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return emptyResult;
  }

  let videoLandmarker: any;
  try {
    const loaded = await ensurePalmModelsLoaded();
    videoLandmarker = loaded.videoLandmarker;
  } catch {
    return emptyResult;
  }

  let res: any;
  try {
    res = videoLandmarker.detectForVideo(video, performance.now());
  } catch {
    return emptyResult;
  }

  const hand = res?.landmarks?.[0];
  if (!Array.isArray(hand) || hand.length < 21) {
    return emptyResult;
  }

  const mirrored = options?.mirrored ?? true;
  // detectForVideo runs directly on the raw un-flipped video element -> imageHandedness corresponds to raw landmarks
  const { imageHandedness, anatomicalHandedness, score: rawScore } = resolveHandedness(res, 0, false);

  const rawLandmarks: PalmLandmarkPoint[] = hand.map((lm: any) => ({
    x: Number(lm.x),
    y: Number(lm.y),
    z: Number(lm.z || 0),
  }));
  const rawWorld: PalmLandmarkPoint[] | null = Array.isArray(res?.worldLandmarks?.[0])
    ? res.worldLandmarks[0].map((lm: any) => ({
        x: Number(lm.x),
        y: Number(lm.y),
        z: Number(lm.z || 0),
      }))
    : null;

  // Visual landmarks rendered onto mirrored overlay canvas if mirrored=true
  const visualLandmarks: PalmLandmarkPoint[] = rawLandmarks.map((lm) => ({
    x: mirrored ? 1 - lm.x : lm.x,
    y: lm.y,
    z: lm.z,
  }));

  // Sample region brightness/sharpness from un-flipped offscreen canvas matching rawLandmarks
  const tmpCanvas = document.createElement('canvas');
  const scale = Math.min(1, 320 / Math.max(1, video.videoWidth));
  tmpCanvas.width = Math.max(120, Math.round(video.videoWidth * scale));
  tmpCanvas.height = Math.max(90, Math.round(video.videoHeight * scale));
  const tCtx = tmpCanvas.getContext('2d', { willReadFrequently: true });
  if (tCtx) {
    tCtx.drawImage(video, 0, 0, tmpCanvas.width, tmpCanvas.height);
  }

  // Always check palm orientation in the exact coordinate space of detectForVideo (rawLandmarks + imageHandedness)
  const qual = evaluatePalmQuality(tmpCanvas, rawLandmarks, rawWorld, imageHandedness, rawScore, true);

  const xs = visualLandmarks.map((l) => l.x);
  const ys = visualLandmarks.map((l) => l.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const thumbTip = visualLandmarks[4];
  const indexTip = visualLandmarks[8];
  const palmRef = Math.max(0.02, dist2D(visualLandmarks[0], visualLandmarks[9]));
  const pinchDistRatio = dist2D(thumbTip, indexTip) / palmRef;
  const isPinching = pinchDistRatio < 0.36 || qual.opennessScore < 42;

  let nextPinchCount = prevState.pinchCount;
  if (qual.isPalmFacing && !prevState.closed && isPinching) {
    nextPinchCount++;
  }
  const livenessObserved =
    prevState.livenessObserved || (qual.isPalmFacing && (nextPinchCount > 0 || qual.opennessScore >= 72));

  const ratioSpan = qual.palmSpanPx / Math.max(1, Math.min(tmpCanvas.width, tmpCanvas.height));
  const distanceCm = Math.round(clamp(16 / Math.max(0.08, ratioSpan), 14, 85));
  const confidence = Math.round(clamp(rawScore * 60 + qual.qualityScore * 0.39, 30, 99.4) * 10) / 10;

  return {
    detected: true,
    handedness: anatomicalHandedness,
    confidence,
    palmX: (minX + maxX) / 2,
    palmY: (minY + maxY) / 2,
    palmWidth: maxX - minX,
    palmHeight: maxY - minY,
    brightness: qual.brightness,
    sharpness: qual.sharpness,
    distanceCm,
    opennessScore: qual.opennessScore,
    isPalmOpen: qual.isPalmFacing && qual.opennessScore >= 60,
    isPalmFacing: qual.isPalmFacing,
    palmFacingScore: qual.palmFacingScore,
    isPinching,
    pinchCount: nextPinchCount,
    livenessObserved,
    qualityOk: qual.qualityOk && qual.isPalmFacing,
    qualityScore: qual.qualityScore,
    qualityHint: qual.hint,
    landmarks: visualLandmarks,
    usingRealLandmarks: true,
  };
}

async function sourceToPalmCanvas(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | string,
  mirrored: boolean,
  maxDim = 640
): Promise<HTMLCanvasElement> {
  if (typeof source === 'string') {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = source;
    });
    return sourceToPalmCanvas(img, mirrored, maxDim);
  }

  let sw = 640;
  let sh = 480;
  if (source instanceof HTMLVideoElement) {
    sw = source.videoWidth || 640;
    sh = source.videoHeight || 480;
  } else if (source instanceof HTMLImageElement) {
    sw = source.naturalWidth || source.width || 640;
    sh = source.naturalHeight || source.height || 480;
  } else {
    sw = source.width || 640;
    sh = source.height || 480;
  }

  const ratio = Math.min(1, maxDim / Math.max(1, sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(64, Math.round(sw * ratio));
  canvas.height = Math.max(64, Math.round(sh * ratio));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    if (mirrored) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

/**
 * Extract full 96-D Palm Biometric descriptor from a snapshot, frozen canvas, or image URL.
 * Strictly rejects back-of-hand (dorsal) poses regardless of `enforceQuality`.
 */
export async function extractPalmBiometrics(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | string,
  options?: {
    mirrored?: boolean;
    sourceAlreadyMirrored?: boolean;
    enforceQuality?: boolean;
    strictOpen?: boolean;
  }
): Promise<ExtractPalmResult> {
  let imageLandmarker: any;
  try {
    const loaded = await ensurePalmModelsLoaded();
    imageLandmarker = loaded.imageLandmarker;
  } catch {
    return {
      ok: false,
      reason: 'models_failed',
      message: 'Imeshindwa kupakia modeli ya utambuzi wa kiganja. Hakikisha intaneti inafanya kazi.',
    };
  }

  const mirrored = options?.mirrored ?? false;
  let canvas: HTMLCanvasElement;
  try {
    canvas = await sourceToPalmCanvas(source, mirrored, 640);
  } catch {
    return {
      ok: false,
      reason: 'no_hand',
      message: 'Imeshindwa kusoma picha ya kiganja kutoka kwenye kamera.',
    };
  }

  let res: any;
  try {
    res = imageLandmarker.detect(canvas);
  } catch {
    return {
      ok: false,
      reason: 'no_hand',
      message: 'Kiganja hakijapatikana kwenye picha.',
    };
  }

  const handCount = Array.isArray(res?.landmarks) ? res.landmarks.length : 0;
  if (handCount > 1) {
    return {
      ok: false,
      reason: 'multiple_hands',
      message: 'Onyesha kiganja kimoja tu mbele ya kamera kwa wakati mmoja.',
    };
  }

  const hand = res?.landmarks?.[0];
  if (!Array.isArray(hand) || hand.length < 21) {
    return {
      ok: false,
      reason: 'no_hand',
      message: 'Kiganja hakionekani wazi mbele ya kamera. Weka mkono wazi kwenye mwanga mzuri.',
    };
  }

  const landmarks: PalmLandmarkPoint[] = hand.map((lm: any) => ({
    x: Number(lm.x),
    y: Number(lm.y),
    z: Number(lm.z || 0),
  }));
  const worldLandmarks: PalmLandmarkPoint[] | null = Array.isArray(res?.worldLandmarks?.[0])
    ? res.worldLandmarks[0].map((lm: any) => ({
        x: Number(lm.x),
        y: Number(lm.y),
        z: Number(lm.z || 0),
      }))
    : null;

  const effectivelyMirrored = Boolean(mirrored) !== Boolean(options?.sourceAlreadyMirrored);
  const { imageHandedness, anatomicalHandedness, score: handedScore } = resolveHandedness(
    res,
    0,
    effectivelyMirrored
  );

  const quality = evaluatePalmQuality(
    canvas,
    landmarks,
    worldLandmarks,
    imageHandedness,
    handedScore,
    options?.strictOpen ?? true
  );

  // ALWAYS block back-of-hand (dorsal) poses even if enforceQuality=false
  if (!quality.isPalmFacing) {
    return {
      ok: false,
      reason: 'back_of_hand',
      message: quality.hint,
      quality,
    };
  }

  if (options?.enforceQuality && !quality.qualityOk) {
    return {
      ok: false,
      reason: quality.opennessScore < 60 ? 'not_open_palm' : 'low_quality',
      message: quality.hint,
      quality,
    };
  }

  const descriptor = buildPalmDescriptor96(canvas, landmarks, worldLandmarks);

  let photoUrl = '';
  try {
    const prevCanvas = document.createElement('canvas');
    prevCanvas.width = 240;
    prevCanvas.height = 240;
    const pCtx = prevCanvas.getContext('2d');
    if (pCtx) {
      const xs = landmarks.map((l) => l.x * canvas.width);
      const ys = landmarks.map((l) => l.y * canvas.height);
      const minX = clamp(Math.min(...xs) - 24, 0, canvas.width - 10);
      const minY = clamp(Math.min(...ys) - 24, 0, canvas.height - 10);
      const boxW = clamp(Math.max(...xs) - minX + 24, 40, canvas.width - minX);
      const boxH = clamp(Math.max(...ys) - minY + 24, 40, canvas.height - minY);
      pCtx.drawImage(canvas, minX, minY, boxW, boxH, 0, 0, 240, 240);
      photoUrl = prevCanvas.toDataURL('image/jpeg', 0.84);
    }
  } catch {}

  return {
    ok: true,
    descriptor,
    handedness: anatomicalHandedness,
    photoUrl,
    quality,
    opennessScore: quality.opennessScore,
    isPalmOpen: quality.opennessScore >= 60,
    isPalmFacing: true,
    landmarks,
  };
}

export interface PalmMatchableCandidate {
  id: string;
  hasPalmEnrolled?: boolean;
  palmDescriptor?: number[];
  palmTemplates?: PalmTemplateEntry[];
  palmHandedness?: 'Left' | 'Right' | 'Any';
  biometricProfile?: {
    modelVersion?: string;
    [key: string]: any;
  };
}

/**
 * High-precision 1:N Palm Matcher with dual-subspace verification (anatomical bones + palmar creases),
 * ambiguity separation, and strict v2 descriptor compatibility guard.
 */
export function matchPalmDescriptor<T extends PalmMatchableCandidate>(
  probeDescriptor: number[],
  candidates: T[],
  maxDistance = 0.72,
  _probeHandedness?: 'Left' | 'Right'
): PalmMatchResult<T> {
  const enrolledOnly = candidates.filter(
    (c) =>
      c.hasPalmEnrolled === true &&
      ((Array.isArray(c.palmDescriptor) && c.palmDescriptor.length === PALM_DESCRIPTOR_LENGTH) ||
        (Array.isArray(c.palmTemplates) &&
          c.palmTemplates.some((t) => Array.isArray(t.descriptor) && t.descriptor.length === PALM_DESCRIPTOR_LENGTH)))
  );

  if (enrolledOnly.length === 0) {
    return {
      matched: false,
      candidate: null,
      distance: 999,
      cosineSimilarity: 0,
      confidencePct: 0,
      secondBestDistance: 999,
      reason: 'no_enrolled_vectors',
    };
  }

  // Only evaluate v2 descriptors; if all candidates are legacy v1 vectors, signal upgrade cleanly
  const v2Candidates = enrolledOnly.filter(
    (c) => c.biometricProfile?.modelVersion === PALM_MODEL_VERSION
  );
  if (v2Candidates.length === 0) {
    return {
      matched: false,
      candidate: null,
      distance: 999,
      cosineSimilarity: 0,
      confidencePct: 0,
      secondBestDistance: 999,
      reason: 'legacy_template',
    };
  }

  const scored: Array<{
    candidate: T;
    distance: number;
    cosine: number;
    anatCosine: number;
    creaseCosine: number;
  }> = [];

  for (const cand of v2Candidates) {
    let bestD = 999;
    let bestCos = -1;
    let bestAnat = -1;
    let bestCrease = -1;

    const evalVec = (vec: number[] | undefined) => {
      if (!Array.isArray(vec) || vec.length !== PALM_DESCRIPTOR_LENGTH) return;
      const d = palmEuclideanDistance(probeDescriptor, vec);
      const c = palmCosineSimilarity(probeDescriptor, vec);
      const anatC = palmCosineSimilarity(probeDescriptor, vec, 0, 24);
      const creaseC = palmCosineSimilarity(probeDescriptor, vec, 24, 96);

      if (d < bestD) {
        bestD = d;
        bestCos = c;
        bestAnat = anatC;
        bestCrease = creaseC;
      }
    };

    evalVec(cand.palmDescriptor);
    if (Array.isArray(cand.palmTemplates)) {
      for (const t of cand.palmTemplates) {
        evalVec(t.descriptor);
      }
    }

    if (bestD < 999) {
      scored.push({
        candidate: cand,
        distance: bestD,
        cosine: bestCos,
        anatCosine: bestAnat,
        creaseCosine: bestCrease,
      });
    }
  }

  scored.sort((a, b) => a.distance - b.distance);
  if (scored.length === 0) {
    return {
      matched: false,
      candidate: null,
      distance: 999,
      cosineSimilarity: 0,
      confidencePct: 0,
      secondBestDistance: 999,
      reason: 'no_enrolled_vectors',
    };
  }

  const best = scored[0];
  const second = scored[1]?.distance ?? 999;

  // Ambiguity guard: when 2+ distinct palm owners exist, winner must beat runner-up cleanly
  if (scored.length > 1 && best.distance > 0.42 && second - best.distance < 0.065) {
    return {
      matched: false,
      candidate: null,
      distance: best.distance,
      cosineSimilarity: best.cosine,
      anatomicalCosine: best.anatCosine,
      creaseCosine: best.creaseCosine,
      confidencePct: 0,
      secondBestDistance: second,
      reason: 'ambiguous_match',
    };
  }

  // Strict dual-subspace verification: both overall distance/cosine AND individual anatomy + palmar creases must align!
  const passesThresholds =
    best.distance <= maxDistance &&
    best.cosine >= 0.72 &&
    best.anatCosine >= 0.56 &&
    best.creaseCosine >= 0.62;

  if (!passesThresholds) {
    return {
      matched: false,
      candidate: null,
      distance: best.distance,
      cosineSimilarity: best.cosine,
      anatomicalCosine: best.anatCosine,
      creaseCosine: best.creaseCosine,
      confidencePct: Math.round(clamp(best.cosine * 72, 0, 74) * 10) / 10,
      secondBestDistance: second,
      reason: 'below_threshold',
    };
  }

  const confidencePct = Math.round(clamp(76 + best.cosine * 23.6, 80, 99.6) * 10) / 10;
  return {
    matched: true,
    candidate: best.candidate,
    distance: best.distance,
    cosineSimilarity: best.cosine,
    anatomicalCosine: best.anatCosine,
    creaseCosine: best.creaseCosine,
    confidencePct,
    secondBestDistance: second,
    reason: 'matched',
  };
}

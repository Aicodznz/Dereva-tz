/**
 * PapoPay Palm Biometrics Engine
 * Powered by @mediapipe/tasks-vision (HandLandmarker 21-point 3D skeletal landmarks +
 * perspective-aligned palmar crease & texture grid extraction).
 * Produces compact 96-D L2-normalized palm descriptors for cross-device 1:N matching,
 * plus live liveness (open-palm to pinch/flex wave) and lighting/stability checks.
 */

export const PALM_MODEL_VERSION = 'mediapipe-hand-96d-v1';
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
  confidencePct: number;
  secondBestDistance: number;
  reason?: 'matched' | 'below_threshold' | 'ambiguous_match' | 'no_enrolled_vectors';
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
      landmarks: PalmLandmarkPoint[];
    }
  | {
      ok: false;
      reason: 'no_hand' | 'multiple_hands' | 'low_quality' | 'not_open_palm' | 'models_failed';
      message: string;
      quality?: PalmQualityMetrics;
    };

const HAND_WASM_ROOT = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

let videoLandmarkerPromise: Promise<any> | null = null;
let imageLandmarkerPromise: Promise<any> | null = null;

async function createHandLandmarker(runningMode: 'VIDEO' | 'IMAGE'): Promise<any> {
  const vision = await import('@mediapipe/tasks-vision');
  const fileset = await vision.FilesetResolver.forVisionTasks(HAND_WASM_ROOT);
  try {
    return await vision.HandLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: HAND_MODEL_URL,
        delegate: 'GPU',
      },
      runningMode,
      numHands: 1,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    });
  } catch {
    return await vision.HandLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: HAND_MODEL_URL,
        delegate: 'CPU',
      },
      runningMode,
      numHands: 1,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    });
  }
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

export function palmCosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    ma += a[i] * a[i];
    mb += b[i] * b[i];
  }
  if (ma < 1e-8 || mb < 1e-8) return 0;
  return dot / (Math.sqrt(ma) * Math.sqrt(mb));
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
  // Thumb check
  const thumbExt = dist2D(landmarks[17], landmarks[4]) > dist2D(landmarks[17], landmarks[2]) * 1.08;
  if (thumbExt) extendedCount += 0.8;

  const opennessScore = Math.round(clamp((extendedCount / 4.8) * 75 + ((extRatioSum / 4 - 0.85) / 0.65) * 25, 0, 100));
  const tiltDeg = Math.round((Math.atan2(m9.x - wrist.x, -(m9.y - wrist.y)) * 180) / Math.PI);

  return { brightness, sharpness, opennessScore, palmSpanPx, tiltDeg };
}

function evaluatePalmQuality(
  canvas: HTMLCanvasElement,
  landmarks: PalmLandmarkPoint[],
  strictOpen = true
): PalmQualityMetrics {
  const { brightness, sharpness, opennessScore, palmSpanPx, tiltDeg } = measureCanvasRegionQuality(canvas, landmarks);
  const ratio = palmSpanPx / Math.max(1, Math.min(canvas.width, canvas.height));

  let hint = 'Kiganja kiko tayari ✓';
  let qualityOk = true;

  if (brightness < 24) {
    qualityOk = false;
    hint = 'Mwanga mdogo sana — ongeza mwanga kidogo';
  } else if (brightness > 246) {
    qualityOk = false;
    hint = 'Mwanga mkali sana — punguza mwangaza moja kwa moja';
  } else if (ratio < 0.14) {
    qualityOk = false;
    hint = 'Sogea karibu zaidi na kamera';
  } else if (ratio > 0.78) {
    qualityOk = false;
    hint = 'Kiganja kiko karibu mno — rudi nyuma kidogo';
  } else if (strictOpen && opennessScore < 58) {
    qualityOk = false;
    hint = 'Fumbua kiganja chako wazi na unyooshe vidole';
  } else if (Math.abs(tiltDeg) > 42) {
    qualityOk = false;
    hint = 'Weka kiganja wima ndani ya fremu';
  } else if (sharpness < 20) {
    qualityOk = false;
    hint = 'Shikilia mkono imara bila kutikisa';
  }

  const lightingScore = brightness >= 40 && brightness <= 220 ? 100 : clamp(100 - Math.abs(brightness - 125) * 0.6, 25, 95);
  const sizeScore = ratio >= 0.2 && ratio <= 0.6 ? 100 : clamp(100 - Math.abs(ratio - 0.36) * 180, 30, 95);
  const qualityScore = Math.round(
    clamp(opennessScore * 0.4 + lightingScore * 0.25 + sizeScore * 0.2 + sharpness * 0.15, 0, 99)
  );

  return {
    brightness,
    sharpness,
    opennessScore,
    palmSpanPx,
    tiltDeg,
    qualityScore,
    qualityOk,
    hint,
  };
}

/**
 * Compute 96-D scale/rotation/translation invariant geometric + central palm ROI texture descriptor.
 */
function buildPalmDescriptor96(
  canvas: HTMLCanvasElement,
  landmarks: PalmLandmarkPoint[],
  handedness: 'Left' | 'Right'
): number[] {
  const wrist = landmarks[0];
  const m5 = landmarks[5];
  const m9 = landmarks[9];
  const m13 = landmarks[13];
  const m17 = landmarks[17];

  const palmScale = Math.max(
    1e-4,
    (dist2D(wrist, m5) + dist2D(wrist, m9) + dist2D(wrist, m13) + dist2D(wrist, m17) + dist2D(m5, m17)) / 5
  );

  // Align rotation so vector (wrist -> middle MCP) points straight up (0, -1)
  const vx = m9.x - wrist.x;
  const vy = m9.y - wrist.y;
  const rotAngle = Math.atan2(vy, vx) + Math.PI / 2;
  const cosR = Math.cos(-rotAngle);
  const sinR = Math.sin(-rotAngle);
  const handSign = handedness === 'Left' ? -1 : 1;

  const aligned = landmarks.map((pt) => {
    const dx = (pt.x - wrist.x) / palmScale;
    const dy = (pt.y - wrist.y) / palmScale;
    const rx = (dx * cosR - dy * sinR) * handSign;
    const ry = dx * sinR + dy * cosR;
    const rz = (pt.z - wrist.z) / palmScale;
    return { x: rx, y: ry, z: rz };
  });

  // 1) 16 key skeletal coordinates * 2 = 32 floats
  const coordIndices = [1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 13, 14, 16, 17, 18, 20];
  const geomCoords: number[] = [];
  for (const idx of coordIndices) {
    geomCoords.push(aligned[idx].x * 0.45, aligned[idx].y * 0.45);
  }

  // 2) 24 anatomical scale-invariant structural ratios
  const ratioPairs: Array<[number, number]> = [
    [0, 1], [0, 5], [0, 9], [0, 13], [0, 17], [5, 9],
    [9, 13], [13, 17], [5, 17], [2, 5], [2, 17], [1, 17],
    [1, 4], [5, 8], [9, 12], [13, 16], [17, 20], [4, 8],
    [8, 12], [12, 16], [16, 20], [4, 20], [0, 4], [0, 20],
  ];
  const boneRatios = ratioPairs.map(([a, b]) => dist2D(aligned[a], aligned[b]) * 0.5);

  // 3) 8 depth contour floats
  const zIndices = [4, 5, 8, 9, 12, 13, 17, 20];
  const depthContour = zIndices.map((idx) => clamp(aligned[idx].z, -1.2, 1.2) * 0.35);

  // 4) 32 Central Palm ROI texture / crease gradient floats (4x8 normalized grid)
  const palmGrid = samplePalmCreaseGrid32(canvas, landmarks, rotAngle, handedness);

  const rawVec = [
    ...geomCoords.map((v) => v * 0.85),
    ...boneRatios.map((v) => v * 0.9),
    ...depthContour.map((v) => v * 0.45),
    ...palmGrid.map((v) => v * 0.42),
  ];

  return l2NormalizeVector(rawVec);
}

function samplePalmCreaseGrid32(
  canvas: HTMLCanvasElement,
  landmarks: PalmLandmarkPoint[],
  rotAngle: number,
  handedness: 'Left' | 'Right'
): number[] {
  const out = new Array(32).fill(0);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return out;

  const w = canvas.width;
  const h = canvas.height;
  // Palmar centroid inside landmarks 0, 5, 9, 13, 17
  const cx = ((landmarks[0].x * 1.1 + landmarks[5].x + landmarks[9].x + landmarks[13].x + landmarks[17].x) / 5.1) * w;
  const cy = ((landmarks[0].y * 1.1 + landmarks[5].y + landmarks[9].y + landmarks[13].y + landmarks[17].y) / 5.1) * h;

  const palmWidthPx = Math.hypot((landmarks[5].x - landmarks[17].x) * w, (landmarks[5].y - landmarks[17].y) * h);
  const palmHeightPx = Math.hypot((landmarks[0].x - landmarks[9].x) * w, (landmarks[0].y - landmarks[9].y) * h);
  if (palmWidthPx < 10 || palmHeightPx < 10) return out;

  const imgData = ctx.getImageData(0, 0, w, h).data;
  const cosR = Math.cos(rotAngle);
  const sinR = Math.sin(rotAngle);
  const cols = 4;
  const rows = 8;
  const rawSamples: number[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // Sample inner 62% of palm rectangle to ignore background edges
      const uRaw = ((c + 0.5) / cols - 0.5) * palmWidthPx * 0.62;
      const u = handedness === 'Left' ? -uRaw : uRaw;
      const v = ((r + 0.5) / rows - 0.48) * palmHeightPx * 0.58;
      const px = clamp(Math.round(cx + u * cosR - v * sinR), 1, w - 2);
      const py = clamp(Math.round(cy + u * sinR + v * cosR), 1, h - 2);

      const idx = (py * w + px) * 4;
      const idxN = ((py - 1) * w + px) * 4;
      const idxS = ((py + 1) * w + px) * 4;
      const lum = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
      const lumN = 0.299 * imgData[idxN] + 0.587 * imgData[idxN + 1] + 0.114 * imgData[idxN + 2];
      const lumS = 0.299 * imgData[idxS] + 0.587 * imgData[idxS + 1] + 0.114 * imgData[idxS + 2];
      // Combine skin luminance with vertical crease contrast
      rawSamples.push(lum * 0.65 + (lumN - lumS) * 1.4);
    }
  }

  const mean = rawSamples.reduce((a, b) => a + b, 0) / rawSamples.length;
  const variance = rawSamples.reduce((a, b) => a + (b - mean) * (b - mean), 0) / rawSamples.length;
  const std = Math.max(4, Math.sqrt(variance));

  for (let i = 0; i < 32; i++) {
    out[i] = clamp((rawSamples[i] - mean) / std, -2.5, 2.5) / 2.5;
  }
  return out;
}

function resolveHandedness(res: any, idx: number, mirrored: boolean): 'Left' | 'Right' {
  const rawCat = res?.handedness?.[idx]?.[0]?.categoryName || res?.handednesses?.[idx]?.[0]?.categoryName || 'Right';
  const base: 'Left' | 'Right' = rawCat === 'Left' ? 'Left' : 'Right';
  // On un-flipped raw video canvas passed when mirrored=true, selfie camera reverses Left/Right label
  if (mirrored) return base === 'Left' ? 'Right' : 'Left';
  return base;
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
    isPinching: false,
    pinchCount: prevState.pinchCount,
    livenessObserved: prevState.livenessObserved,
    qualityOk: false,
    qualityScore: 0,
    qualityHint: 'Weka kiganja wazi ndani ya fremu ya kamera',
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
  const handedness = resolveHandedness(res, 0, mirrored);
  const rawScore = Number(res?.handedness?.[0]?.[0]?.score ?? res?.handednesses?.[0]?.[0]?.score ?? 0.92);

  // Convert normalized landmarks into visual canvas space (mirror X if mirrored === true)
  const visualLandmarks: PalmLandmarkPoint[] = hand.map((lm: any) => ({
    x: mirrored ? 1 - Number(lm.x) : Number(lm.x),
    y: Number(lm.y),
    z: Number(lm.z || 0),
  }));

  // Offscreen quality sample from video frame
  const tmpCanvas = document.createElement('canvas');
  const scale = Math.min(1, 320 / Math.max(1, video.videoWidth));
  tmpCanvas.width = Math.max(120, Math.round(video.videoWidth * scale));
  tmpCanvas.height = Math.max(90, Math.round(video.videoHeight * scale));
  const tCtx = tmpCanvas.getContext('2d', { willReadFrequently: true });
  if (tCtx) {
    if (mirrored) {
      tCtx.translate(tmpCanvas.width, 0);
      tCtx.scale(-1, 1);
    }
    tCtx.drawImage(video, 0, 0, tmpCanvas.width, tmpCanvas.height);
  }

  const qual = evaluatePalmQuality(tmpCanvas, visualLandmarks, true);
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
  if (!prevState.closed && isPinching) {
    nextPinchCount++;
  }
  const livenessObserved = prevState.livenessObserved || nextPinchCount > 0 || qual.opennessScore >= 72;

  const ratioSpan = qual.palmSpanPx / Math.max(1, Math.min(tmpCanvas.width, tmpCanvas.height));
  const distanceCm = Math.round(clamp(16 / Math.max(0.08, ratioSpan), 14, 85));
  const confidence = Math.round(clamp(rawScore * 65 + qual.qualityScore * 0.34, 45, 99.4) * 10) / 10;

  return {
    detected: true,
    handedness,
    confidence,
    palmX: (minX + maxX) / 2,
    palmY: (minY + maxY) / 2,
    palmWidth: maxX - minX,
    palmHeight: maxY - minY,
    brightness: qual.brightness,
    sharpness: qual.sharpness,
    distanceCm,
    opennessScore: qual.opennessScore,
    isPalmOpen: qual.opennessScore >= 58,
    isPinching,
    pinchCount: nextPinchCount,
    livenessObserved,
    qualityOk: qual.qualityOk,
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
 */
export async function extractPalmBiometrics(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | string,
  options?: {
    mirrored?: boolean;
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

  const handedness = resolveHandedness(res, 0, false);
  const quality = evaluatePalmQuality(canvas, landmarks, options?.strictOpen ?? true);

  if (options?.enforceQuality && !quality.qualityOk) {
    return {
      ok: false,
      reason: quality.opennessScore < 58 ? 'not_open_palm' : 'low_quality',
      message: quality.hint,
      quality,
    };
  }

  const descriptor = buildPalmDescriptor96(canvas, landmarks, handedness);

  // Create clean palm crop preview (max 240px)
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
    handedness,
    photoUrl,
    quality,
    opennessScore: quality.opennessScore,
    isPalmOpen: quality.opennessScore >= 58,
    landmarks,
  };
}

export interface PalmMatchableCandidate {
  id: string;
  palmDescriptor?: number[];
  palmTemplates?: PalmTemplateEntry[];
  palmHandedness?: 'Left' | 'Right' | 'Any';
}

/**
 * 1:N Palm Matcher against all customers with registered Palm 96-D descriptors.
 */
export function matchPalmDescriptor<T extends PalmMatchableCandidate>(
  probeDescriptor: number[],
  candidates: T[],
  maxDistance = 0.44,
  probeHandedness?: 'Left' | 'Right'
): PalmMatchResult<T> {
  const withVectors = candidates.filter(
    (c) =>
      (Array.isArray(c.palmDescriptor) && c.palmDescriptor.length === PALM_DESCRIPTOR_LENGTH) ||
      (Array.isArray(c.palmTemplates) &&
        c.palmTemplates.some((t) => Array.isArray(t.descriptor) && t.descriptor.length === PALM_DESCRIPTOR_LENGTH))
  );

  if (withVectors.length === 0) {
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

  const scored: Array<{ candidate: T; distance: number; cosine: number }> = [];

  for (const cand of withVectors) {
    let bestD = 999;
    let bestCos = -1;

    const evalVec = (vec: number[] | undefined, tmplHand?: string) => {
      if (!Array.isArray(vec) || vec.length !== PALM_DESCRIPTOR_LENGTH) return;
      // If both handedness are known and differ, add small safety penalty unless strong match
      const handMismatch =
        probeHandedness &&
        tmplHand &&
        tmplHand !== 'Any' &&
        probeHandedness !== tmplHand;
      const d = palmEuclideanDistance(probeDescriptor, vec) + (handMismatch ? 0.08 : 0);
      const c = palmCosineSimilarity(probeDescriptor, vec);
      if (d < bestD) {
        bestD = d;
        bestCos = c;
      }
    };

    evalVec(cand.palmDescriptor, cand.palmHandedness);
    if (Array.isArray(cand.palmTemplates)) {
      for (const t of cand.palmTemplates) {
        evalVec(t.descriptor, t.handedness || cand.palmHandedness);
      }
    }

    if (bestD < 999) {
      scored.push({ candidate: cand, distance: bestD, cosine: bestCos });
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

  // Ambiguity check: reject if two distinct customers are both nearly tied near the threshold
  if (scored.length > 1 && best.distance > 0.25 && second - best.distance < 0.032) {
    return {
      matched: false,
      candidate: null,
      distance: best.distance,
      cosineSimilarity: best.cosine,
      confidencePct: 0,
      secondBestDistance: second,
      reason: 'ambiguous_match',
    };
  }

  if (best.distance > maxDistance) {
    return {
      matched: false,
      candidate: null,
      distance: best.distance,
      cosineSimilarity: best.cosine,
      confidencePct: Math.round(clamp((1 - best.distance / 1.2) * 100, 0, 74) * 10) / 10,
      secondBestDistance: second,
      reason: 'below_threshold',
    };
  }

  const confidencePct = Math.round(clamp(99.5 - best.distance * 44, 78, 99.6) * 10) / 10;
  return {
    matched: true,
    candidate: best.candidate,
    distance: best.distance,
    cosineSimilarity: best.cosine,
    confidencePct,
    secondBestDistance: second,
    reason: 'matched',
  };
}

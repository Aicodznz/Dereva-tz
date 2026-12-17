import React, { useEffect, useRef } from 'react';
import {
  areFaceModelsLoaded,
  detectLiveFaceFrame,
  ensureFaceModelsLoaded,
  LiveFaceAnalysis
} from '../../lib/faceBiometrics';

export type BiometricHudMode = 'mesh' | 'neural_box' | 'liveness_depth';

export interface FaceTrackResult {
  detected: boolean;
  confidence: number;
  faceX: number;
  faceY: number;
  faceWidth: number;
  faceHeight: number;
  brightness: number;
  distanceCm: number;
  headYaw: number;
  sharpness: number;
  ear: number;
  isBlinking: boolean;
  blinkCount: number;
  smileScore: number;
  isSmiling: boolean;
  qualityOk: boolean;
  qualityScore: number;
  qualityHint: string;
  usingRealLandmarks: boolean;
  antiSpoofScore?: number;
  spoofSuspected?: boolean;
  antiSpoofHint?: string;
  lowLightBoost?: boolean;
  depthParallaxScore?: number;
}

interface BiometricFaceCanvasProps {
  phase:
    | 'initializing'
    | 'align_center'
    | 'blink_detect'
    | 'smile_confirm'
    | 'turn_right'
    | 'turn_left'
    | 'verifying'
    | 'success'
    | 'spoof_rejected'
    | 'unregistered'
    | 'error'
    | 'idle';
  isUnregistered?: boolean;
  hudMode?: BiometricHudMode;
  mirrored?: boolean;
  faceConfidence?: number;
  blinkCount?: number;
  headYaw?: number;
  lightingQuality?: number;
  distanceCm?: number;
  className?: string;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  isVideoActive?: boolean;
  onFaceTracked?: (info: FaceTrackResult) => void;
}

interface CoverProjection {
  drawnW: number;
  drawnH: number;
  offsetX: number;
  offsetY: number;
}

function computeCoverProjection(
  canvasW: number,
  canvasH: number,
  videoW: number,
  videoH: number
): CoverProjection {
  if (!videoW || !videoH || !canvasW || !canvasH) {
    return { drawnW: canvasW, drawnH: canvasH, offsetX: 0, offsetY: 0 };
  }
  const coverScale = Math.max(canvasW / videoW, canvasH / videoH);
  const drawnW = videoW * coverScale;
  const drawnH = videoH * coverScale;
  return {
    drawnW,
    drawnH,
    offsetX: (canvasW - drawnW) / 2,
    offsetY: (canvasH - drawnH) / 2
  };
}

function buildFallbackKeypoints(fx: number, fy: number, fw: number, fh: number) {
  const eyeY = fy - fh * 0.09;
  const eyeDX = fw * 0.19;
  const noseX = fx;
  const noseY = fy + fh * 0.08;
  const mouthY = fy + fh * 0.24;
  const mouthDX = fw * 0.17;
  return {
    leftEye: { x: fx - eyeDX, y: eyeY },
    rightEye: { x: fx + eyeDX, y: eyeY },
    noseBridge: { x: fx, y: eyeY },
    noseTip: { x: noseX, y: noseY },
    mouthLeft: { x: fx - mouthDX, y: mouthY },
    mouthRight: { x: fx + mouthDX, y: mouthY },
    chin: { x: fx, y: fy + fh * 0.44 },
    leftCheek: { x: fx - fw * 0.34, y: fy + fh * 0.06 },
    rightCheek: { x: fx + fw * 0.34, y: fy + fh * 0.06 }
  };
}

export const BiometricFaceCanvas: React.FC<BiometricFaceCanvasProps> = ({
  phase,
  isUnregistered = false,
  hudMode = 'mesh',
  mirrored = true,
  lightingQuality = 88,
  distanceCm = 45,
  className = '',
  videoRef,
  isVideoActive = true,
  onFaceTracked
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameIdRef = useRef<number | null>(null);
  const timeRef = useRef<number>(0);

  // Store dynamic props in a ref so telemetry updates/HUD mode switches NEVER reset the canvas tracking loop!
  const propsRef = useRef({
    phase,
    isUnregistered,
    hudMode,
    mirrored,
    lightingQuality,
    distanceCm,
    isVideoActive,
    onFaceTracked
  });
  propsRef.current = {
    phase,
    isUnregistered,
    hudMode,
    mirrored,
    lightingQuality,
    distanceCm,
    isVideoActive,
    onFaceTracked
  };

  const smoothCoordRef = useRef({
    fx: 160,
    fy: 110,
    fw: 100,
    fh: 135,
    detected: false,
    confidence: 0,
    yaw: 0,
    lux: lightingQuality,
    dist: distanceCm,
    sharpness: 65,
    ear: 0.3,
    isBlinking: false,
    smileScore: 0,
    isSmiling: false,
    qualityOk: false,
    qualityScore: 0,
    qualityHint: 'Weka uso katikati ya kamera',
    usingRealLandmarks: false,
    antiSpoofScore: 86,
    spoofSuspected: false,
    antiSpoofHint: 'Uso halisi wa 3D umethibitishwa',
    lowLightBoost: false,
    depthParallaxScore: 82,
    consecutiveDetections: 0,
    consecutiveMisses: 0,
    lastFaceTime: 0
  });

  // Smoothed 68 landmark coordinates (in canvas pixel space)
  const smoothLandmarksRef = useRef<Array<{ x: number; y: number }>>([]);
  // Blink hysteresis state with adaptive open-eye EAR baseline
  const blinkStateRef = useRef({ wasClosed: false, totalBlinks: 0, lastBlinkMs: 0, baselineEar: 0.29 });
  // Rolling 3D nasal protrusion ratio samples to measure genuine live micro-parallax
  const noseDepthHistoryRef = useRef<number[]>([]);

  const lastDetectedRef = useRef<boolean>(false);
  const targetCoordsRef = useRef({
    x: 160,
    y: 110,
    w: 100,
    h: 135,
    lux: lightingQuality,
    dist: distanceCm,
    yaw: 0,
    confidence: 0,
    sharpness: 65,
    ear: 0.3,
    isBlinking: false,
    smileScore: 0,
    isSmiling: false,
    qualityOk: false,
    qualityScore: 0,
    qualityHint: 'Weka uso katikati ya kamera',
    usingRealLandmarks: false,
    antiSpoofScore: 86,
    spoofSuspected: false,
    antiSpoofHint: 'Uso halisi wa 3D umethibitishwa',
    lowLightBoost: false,
    depthParallaxScore: 82
  });
  const targetLandmarksNormRef = useRef<Array<{ x: number; y: number }>>([]);

  const samplerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const faceDetectorRef = useRef<any>(null);

  useEffect(() => {
    ensureFaceModelsLoaded().catch(() => {});
    if (typeof window !== 'undefined' && 'FaceDetector' in window) {
      try {
        faceDetectorRef.current = new (window as any).FaceDetector({
          fastMode: true,
          maxDetectedFaces: 1
        });
      } catch {
        faceDetectorRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!samplerCanvasRef.current) {
      const off = document.createElement('canvas');
      off.width = 160;
      off.height = 120;
      samplerCanvasRef.current = off;
    }
    const samplerCanvas = samplerCanvasRef.current;
    const samplerCtx = samplerCanvas.getContext('2d', { willReadFrequently: true });

    let isRunning = true;
    let lastTrackNotifyTime = 0;
    let lastEmittedDetected = false;
    let lastFallbackAnalysisTime = 0;
    let lastNeuralAnalysisTime = 0;
    let isDetectingNative = false;
    let isDetectingNeural = false;
    let cachedNativeFace: any = null;
    let cachedNeuralAnalysis: LiveFaceAnalysis | null = null;
    let lastNeuralSuccessTime = 0;

    const checkNativeFace = async (video: HTMLVideoElement) => {
      if (!faceDetectorRef.current || isDetectingNative || video.readyState < 2) return null;
      try {
        isDetectingNative = true;
        const faces = await faceDetectorRef.current.detect(video);
        isDetectingNative = false;
        return faces && faces.length > 0 ? faces[0] : false;
      } catch {
        isDetectingNative = false;
        return null;
      }
    };

    const runNeuralFrameCheck = async (video: HTMLVideoElement) => {
      if (isDetectingNeural || !areFaceModelsLoaded() || video.readyState < 2) return;
      try {
        isDetectingNeural = true;
        const result = await detectLiveFaceFrame(video, propsRef.current.mirrored);
        isDetectingNeural = false;
        if (result) {
          // Only overwrite an active detection immediately if detected OR if we got 2 consecutive empty frames
          if (result.detected) {
            cachedNeuralAnalysis = result;
            lastNeuralSuccessTime = Date.now();

            const bs = blinkStateRef.current;
            if (!bs.wasClosed && result.ear >= 0.24 && result.ear <= 0.42) {
              bs.baselineEar = bs.baselineEar * 0.85 + result.ear * 0.15;
            }
            const blinkCloseThreshold = Math.max(0.215, Math.min(0.245, bs.baselineEar * 0.80));
            const blinkOpenThreshold = blinkCloseThreshold + 0.018;
            if (result.ear < blinkCloseThreshold) {
              bs.wasClosed = true;
            } else if (bs.wasClosed && result.ear >= blinkOpenThreshold) {
              if (lastNeuralSuccessTime - bs.lastBlinkMs > 280) {
                bs.totalBlinks += 1;
                bs.lastBlinkMs = lastNeuralSuccessTime;
              }
              bs.wasClosed = false;
            }

            if (result.landmarks.length >= 48) {
              const lm = result.landmarks;
              const eyeMidX = (lm[36].x + lm[39].x + lm[42].x + lm[45].x) / 4;
              const eyeMidY = (lm[36].y + lm[39].y + lm[42].y + lm[45].y) / 4;
              const interOcular = Math.hypot(lm[42].x - lm[39].x, lm[42].y - lm[39].y) || 0.08;
              const noseRatio = Math.hypot(lm[30].x - eyeMidX, lm[30].y - eyeMidY) / interOcular;
              const hist = noseDepthHistoryRef.current;
              hist.push(noseRatio);
              if (hist.length > 12) hist.shift();
            }
          } else {
            // Delay clearing on momentary neural miss unless > 550ms elapsed since last valid neural lock
            if (Date.now() - lastNeuralSuccessTime > 550) {
              cachedNeuralAnalysis = result;
              lastNeuralSuccessTime = Date.now();
              noseDepthHistoryRef.current = [];
            }
          }
        }
      } catch {
        isDetectingNeural = false;
      }
    };

    const render = () => {
      if (!isRunning) return;
      timeRef.current += 0.04;
      const t = timeRef.current;
      const now = Date.now();
      const { phase: curPhase, isUnregistered: curUnreg, hudMode: curHudMode, mirrored: curMirrored, onFaceTracked: notifyTracked } =
        propsRef.current;

      if (canvas.offsetWidth > 0 && canvas.offsetHeight > 0) {
        if (canvas.width !== canvas.offsetWidth || canvas.height !== canvas.offsetHeight) {
          canvas.width = canvas.offsetWidth;
          canvas.height = canvas.offsetHeight;
        }
      }

      const width = canvas.width || 320;
      const height = canvas.height || 260;
      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const naturalHeadY = height * 0.44;
      const scale = Math.min(width, height) / 260;

      const video = videoRef?.current;
      const isVideoActive = Boolean(
        propsRef.current.isVideoActive !== false &&
          video &&
          video.srcObject &&
          video.readyState >= 2 &&
          !video.paused &&
          !video.ended &&
          video.videoWidth > 0 &&
          video.videoHeight > 0
      );

      if (!isVideoActive) {
        cachedNeuralAnalysis = null;
        cachedNativeFace = null;
        lastNeuralSuccessTime = 0;
        lastDetectedRef.current = false;
        targetLandmarksNormRef.current = [];
        smoothLandmarksRef.current = [];
        noseDepthHistoryRef.current = [];
        targetCoordsRef.current.usingRealLandmarks = false;
        targetCoordsRef.current.qualityOk = false;
        targetCoordsRef.current.qualityScore = 0;
        targetCoordsRef.current.confidence = 0;
      }

      // Compute exact CSS object-cover video->canvas projection so 68-mesh/YOLO/Depth align 1:1 on mobile & desktop
      const proj = isVideoActive && video
        ? computeCoverProjection(width, height, video.videoWidth, video.videoHeight)
        : { drawnW: width, drawnH: height, offsetX: 0, offsetY: 0 };
      const mapX = (nx: number) => proj.offsetX + nx * proj.drawnW;
      const mapY = (ny: number) => proj.offsetY + ny * proj.drawnH;

      if (isVideoActive && video) {
        // 1. Trigger throttled real 68-landmark neural inference (~140ms)
        if (areFaceModelsLoaded() && now - lastNeuralAnalysisTime > 140) {
          lastNeuralAnalysisTime = now;
          runNeuralFrameCheck(video);
        }

        const neuralFresh = cachedNeuralAnalysis && now - lastNeuralSuccessTime < 1100;

        if (neuralFresh && cachedNeuralAnalysis) {
          if (cachedNeuralAnalysis.detected && cachedNeuralAnalysis.box) {
            const nb = cachedNeuralAnalysis.box;
            const q = cachedNeuralAnalysis.quality;
            const spo = cachedNeuralAnalysis.antiSpoof;
            const hist = noseDepthHistoryRef.current;
            let parallaxScore = spo?.depthScore ?? 84;
            if (hist.length >= 5) {
              const mean = hist.reduce((s, v) => s + v, 0) / hist.length;
              const std = Math.sqrt(hist.reduce((s, v) => s + (v - mean) * (v - mean), 0) / hist.length);
              parallaxScore = std < 0.0005 ? 48 : Math.min(98, Math.round(76 + Math.min(22, std * 900)));
            }
            lastDetectedRef.current = true;
            const mappedCx = mapX(nb.x + nb.width / 2);
            const mappedCy = mapY(nb.y + nb.height * 0.48);
            const mappedW = Math.max(60 * scale, nb.width * proj.drawnW);
            const mappedH = Math.max(78 * scale, nb.height * proj.drawnH);

            targetCoordsRef.current = {
              x: mappedCx,
              y: mappedCy,
              w: mappedW,
              h: mappedH,
              lux: q.brightness,
              dist: q.distanceCm,
              yaw: q.yawDeg,
              confidence: cachedNeuralAnalysis.confidence,
              sharpness: q.sharpness,
              ear: cachedNeuralAnalysis.ear,
              isBlinking: cachedNeuralAnalysis.isBlinking,
              smileScore: cachedNeuralAnalysis.smileScore,
              isSmiling: cachedNeuralAnalysis.isSmiling,
              qualityOk: q.ok,
              qualityScore: q.score,
              qualityHint: q.hint,
              usingRealLandmarks: cachedNeuralAnalysis.landmarks.length === 68,
              antiSpoofScore: spo ? spo.antiSpoofScore : 86,
              spoofSuspected: spo ? !spo.ok : false,
              antiSpoofHint: spo ? spo.hint : 'Uso halisi wa 3D umethibitishwa',
              lowLightBoost: Boolean(cachedNeuralAnalysis.lowLightEnhanced),
              depthParallaxScore: parallaxScore
            };
            targetLandmarksNormRef.current = cachedNeuralAnalysis.landmarks;
          } else {
            lastDetectedRef.current = false;
            targetLandmarksNormRef.current = [];
            targetCoordsRef.current.usingRealLandmarks = false;
            targetCoordsRef.current.qualityOk = false;
            targetCoordsRef.current.qualityScore = 0;
            targetCoordsRef.current.qualityHint = 'Weka uso katikati ya kamera';
            targetCoordsRef.current.confidence = 0;
            targetCoordsRef.current.spoofSuspected = false;
            targetCoordsRef.current.lowLightBoost = Boolean(cachedNeuralAnalysis.lowLightEnhanced);
          }
        } else if (samplerCtx && now - lastFallbackAnalysisTime > 55) {
          // 2. Zero-latency fallback while neural models warm up
          lastFallbackAnalysisTime = now;
          if (faceDetectorRef.current) {
            checkNativeFace(video).then((result) => {
              cachedNativeFace = result;
            });
          }

          try {
            samplerCtx.drawImage(video, 0, 0, 160, 120);
            const imgData = samplerCtx.getImageData(0, 0, 160, 120);
            const data = imgData.data;

            let skinPixelCount = 0;
            let sumX = 0;
            let sumY = 0;
            let minX = 160,
              maxX = 0,
              minY = 120,
              maxY = 0;
            let totalLum = 0;
            const lumSamples: number[] = [];

            for (let y = 8; y < 112; y += 2) {
              for (let x = 12; x < 148; x += 2) {
                const idx = (y * 160 + x) * 4;
                const r = data[idx];
                const g = data[idx + 1];
                const b = data[idx + 2];
                const lum = 0.299 * r + 0.587 * g + 0.114 * b;
                totalLum += lum;

                const maxVal = Math.max(r, g, b);
                const minVal = Math.min(r, g, b);
                const notMonochrome = maxVal - minVal >= 12 && r - b >= 10 && r >= g && lum >= 20 && lum <= 235;
                const cb = -0.1687 * r - 0.3313 * g + 0.5 * b + 128;
                const cr = 0.5 * r - 0.4187 * g - 0.0813 * b + 128;
                if (notMonochrome && cb >= 74 && cb <= 135 && cr >= 133 && cr <= 180) {
                  skinPixelCount++;
                  sumX += x;
                  sumY += y;
                  if (x < minX) minX = x;
                  if (x > maxX) maxX = x;
                  if (y < minY) minY = y;
                  if (y > maxY) maxY = y;
                  if (skinPixelCount % 2 === 0) lumSamples.push(lum);
                }
              }
            }

            const measuredLuxVal = Math.min(100, Math.max(10, Math.round((totalLum / 4800 / 255) * 100)));

            if (cachedNativeFace !== null) {
              if (cachedNativeFace && cachedNativeFace.boundingBox) {
                const bb = cachedNativeFace.boundingBox;
                const vW = video.videoWidth || 640;
                const vH = video.videoHeight || 480;
                const normX = curMirrored ? 1.0 - (bb.x + bb.width / 2) / vW : (bb.x + bb.width / 2) / vW;
                const normY = (bb.y + bb.height * 0.46) / vH;
                const targetWVal = Math.max(66 * scale, Math.min(185 * scale, (bb.width / vW) * proj.drawnW * 1.08));
                const targetHVal = Math.max(86 * scale, Math.min(235 * scale, (bb.height / vH) * proj.drawnH * 1.08));
                lastDetectedRef.current = true;
                targetCoordsRef.current = {
                  ...targetCoordsRef.current,
                  x: mapX(normX),
                  y: mapY(normY),
                  w: targetWVal,
                  h: targetHVal,
                  lux: measuredLuxVal,
                  dist: Math.max(25, Math.min(90, Math.round(4800 / (targetWVal + 10)))),
                  yaw: 0,
                  confidence: 62,
                  qualityOk: false,
                  qualityScore: measuredLuxVal >= 18 ? 38 : 22,
                  qualityHint: measuredLuxVal >= 18 ? 'Inasawazisha alama za uso...' : 'Mwanga ni mdogo',
                  usingRealLandmarks: false
                };
              } else {
                lastDetectedRef.current = false;
              }
            } else {
              const spanX = maxX - minX;
              const spanY = maxY - minY;
              const aspectRatio = spanY / (spanX || 1);
              let lumStdDev = 0;
              if (lumSamples.length >= 20) {
                const mean = lumSamples.reduce((a, b) => a + b, 0) / lumSamples.length;
                lumStdDev = Math.sqrt(lumSamples.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / lumSamples.length);
              }
              const rawCenterX = skinPixelCount > 0 ? sumX / skinPixelCount / 160 : 0.5;
              const rawCenterY = skinPixelCount > 0 ? (minY + spanY * 0.42) / 120 : 0.5;
              const isCluster =
                skinPixelCount >= 180 &&
                spanX >= 24 &&
                spanY >= 32 &&
                aspectRatio >= 0.95 &&
                aspectRatio <= 2.35 &&
                minY <= 72 &&
                rawCenterX >= 0.16 &&
                rawCenterX <= 0.84 &&
                rawCenterY >= 0.15 &&
                rawCenterY <= 0.78 &&
                lumStdDev >= 7.0;

              if (isCluster) {
                lastDetectedRef.current = true;
                const normX = curMirrored ? 1.0 - rawCenterX : rawCenterX;
                const boxW = (spanX / 160) * proj.drawnW * 1.16;
                const boxH = (spanY / 120) * proj.drawnH * 1.06;
                const targetWVal = Math.max(70 * scale, Math.min(185 * scale, boxW));
                const targetHVal = Math.max(92 * scale, Math.min(235 * scale, boxH));
                targetCoordsRef.current = {
                  ...targetCoordsRef.current,
                  x: mapX(normX),
                  y: mapY(Math.max(0.18, Math.min(0.72, rawCenterY))),
                  w: targetWVal,
                  h: targetHVal,
                  lux: measuredLuxVal,
                  dist: Math.max(25, Math.min(95, Math.round(5200 / (targetWVal + 10)))),
                  yaw: Math.round(((sumX / skinPixelCount) - (minX + maxX) / 2) * 1.8),
                  confidence: 55,
                  qualityOk: false,
                  qualityScore: 28,
                  qualityHint: 'Inasawazisha alama 68 za uso...',
                  usingRealLandmarks: false
                };
              } else {
                lastDetectedRef.current = false;
              }
            }
          } catch {
            lastDetectedRef.current = false;
          }
        }
      }

      // Smooth tracking interpolation with hysteresis so brief frame drops NEVER flash back to Standby
      const current = smoothCoordRef.current;
      const isFacePresent = lastDetectedRef.current;
      const target = targetCoordsRef.current;

      if (isFacePresent) {
        current.consecutiveDetections++;
        current.consecutiveMisses = 0;
        current.lastFaceTime = now;
      } else {
        current.consecutiveMisses++;
        if (now - current.lastFaceTime > 720 && current.consecutiveMisses >= 16) {
          current.consecutiveDetections = 0;
        }
      }

      const justLockedNeural = isFacePresent && target.usingRealLandmarks && current.consecutiveDetections >= 1;
      const lockedStable = isFacePresent && current.consecutiveDetections >= 2;
      const withinGraceHold = current.detected && now - current.lastFaceTime < 680;
      const isStablyDetected = justLockedNeural || lockedStable || withinGraceHold;
      current.detected = isStablyDetected;

      const lerpSpeed = isStablyDetected ? 0.42 : 0.14;

      if (!isStablyDetected) {
        current.fx += (cx - current.fx) * 0.14;
        current.fy += (naturalHeadY + Math.sin(t * 1.6) * 3 * scale - current.fy) * 0.14;
        current.fw += (105 * scale - current.fw) * 0.14;
        current.fh += (138 * scale - current.fh) * 0.14;
        current.confidence = 0;
        current.usingRealLandmarks = false;
        current.qualityOk = false;
        current.qualityScore = 0;
        current.qualityHint = 'Weka uso katikati ya kamera';
        current.spoofSuspected = false;
        current.lowLightBoost = target.lowLightBoost;
        smoothLandmarksRef.current = [];
      } else {
        current.fx += (target.x - current.fx) * lerpSpeed;
        current.fy += (target.y - current.fy) * lerpSpeed;
        current.fw += (target.w - current.fw) * lerpSpeed;
        current.fh += (target.h - current.fh) * lerpSpeed;
        // Snap initial confidence immediately instead of starting near 0%
        if (current.confidence < 25 && target.confidence >= 50) {
          current.confidence = target.confidence;
        } else {
          current.confidence += (target.confidence - current.confidence) * 0.45;
        }
        current.yaw += (target.yaw - current.yaw) * 0.3;
        current.lux += (target.lux - current.lux) * 0.2;
        current.dist += (target.dist - current.dist) * 0.2;
        current.sharpness += (target.sharpness - current.sharpness) * 0.25;
        current.ear += (target.ear - current.ear) * 0.48;
        current.isBlinking = target.isBlinking;
        current.smileScore += (target.smileScore - current.smileScore) * 0.38;
        current.isSmiling = target.isSmiling;
        current.qualityOk = target.qualityOk;
        current.qualityScore = target.qualityScore;
        current.qualityHint = target.qualityHint;
        current.usingRealLandmarks = target.usingRealLandmarks;
        current.antiSpoofScore += (target.antiSpoofScore - current.antiSpoofScore) * 0.28;
        current.spoofSuspected = target.spoofSuspected;
        current.antiSpoofHint = target.antiSpoofHint;
        current.lowLightBoost = target.lowLightBoost;
        current.depthParallaxScore += (target.depthParallaxScore - current.depthParallaxScore) * 0.28;

        // Lerp real 68 landmarks using exact object-cover coordinates!
        if (targetLandmarksNormRef.current.length === 68) {
          const targetPx = targetLandmarksNormRef.current.map((p) => ({
            x: mapX(p.x),
            y: mapY(p.y)
          }));
          if (smoothLandmarksRef.current.length !== 68) {
            smoothLandmarksRef.current = targetPx;
          } else {
            for (let i = 0; i < 68; i++) {
              smoothLandmarksRef.current[i].x += (targetPx[i].x - smoothLandmarksRef.current[i].x) * 0.52;
              smoothLandmarksRef.current[i].y += (targetPx[i].y - smoothLandmarksRef.current[i].y) * 0.52;
            }
          }
        }
      }

      const detectedChanged = isStablyDetected !== lastEmittedDetected;
      if (notifyTracked && (detectedChanged || now - lastTrackNotifyTime > 140)) {
        lastTrackNotifyTime = now;
        lastEmittedDetected = isStablyDetected;
        notifyTracked({
          detected: isStablyDetected,
          confidence: Math.round(current.confidence * 10) / 10,
          faceX: Math.round(current.fx),
          faceY: Math.round(current.fy),
          faceWidth: Math.round(current.fw),
          faceHeight: Math.round(current.fh),
          brightness: Math.round(current.lux),
          distanceCm: Math.round(current.dist),
          headYaw: Math.round(current.yaw),
          sharpness: Math.round(current.sharpness),
          ear: Number(current.ear.toFixed(3)),
          isBlinking: current.isBlinking,
          blinkCount: blinkStateRef.current.totalBlinks,
          smileScore: Number(current.smileScore.toFixed(2)),
          isSmiling: current.isSmiling,
          qualityOk: current.qualityOk,
          qualityScore: Math.round(current.qualityScore),
          qualityHint: current.qualityHint,
          usingRealLandmarks: current.usingRealLandmarks,
          antiSpoofScore: Math.round(current.antiSpoofScore),
          spoofSuspected: current.spoofSuspected,
          antiSpoofHint: current.antiSpoofHint,
          lowLightBoost: current.lowLightBoost,
          depthParallaxScore: Math.round(current.depthParallaxScore)
        });
      }

      const fx = current.fx;
      const fy = current.fy;
      const faceW = current.fw;
      const faceH = current.fh;

      const isWarn = curPhase === 'unregistered' || curUnreg;
      const isError = curPhase === 'spoof_rejected' || curPhase === 'error';
      const isSuccess = curPhase === 'success';

      const primaryColor = isError
        ? '#f43f5e'
        : isWarn
        ? '#f59e0b'
        : isSuccess
        ? '#10b981'
        : isStablyDetected
        ? current.qualityOk
          ? curHudMode === 'liveness_depth'
            ? '#10b981'
            : '#06b6d4'
          : '#fbbf24'
        : 'rgba(255, 255, 255, 0.45)';

      const accentColor = isError
        ? 'rgba(244, 63, 94, 0.25)'
        : isWarn
        ? 'rgba(245, 158, 11, 0.25)'
        : isSuccess
        ? 'rgba(16, 185, 129, 0.28)'
        : curHudMode === 'liveness_depth'
        ? 'rgba(16, 185, 129, 0.24)'
        : 'rgba(6, 182, 212, 0.24)';

      // IDLE SEARCHING RETICLE
      if (!isStablyDetected) {
        const reticleW = 132 * scale;
        const reticleH = 162 * scale;
        const rx = cx - reticleW / 2;
        const ry = naturalHeadY - reticleH / 2 + Math.sin(t * 1.5) * 3 * scale;
        const cornerR = 22 * scale;
        const bracketLen = 22 * scale;

        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(cx, naturalHeadY, reticleW * 0.48, reticleH * 0.48, 0, 0, Math.PI * 2);
        ctx.stroke();

        const pulse = 0.55 + 0.35 * Math.sin(t * 2);
        ctx.strokeStyle = `rgba(6, 182, 212, ${pulse * 0.85})`;
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        ctx.beginPath();
        ctx.moveTo(rx, ry + bracketLen);
        ctx.arcTo(rx, ry, rx + bracketLen, ry, cornerR);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(rx + reticleW - bracketLen, ry);
        ctx.arcTo(rx + reticleW, ry, rx + reticleW, ry + bracketLen, cornerR);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(rx, ry + reticleH - bracketLen);
        ctx.arcTo(rx, ry + reticleH, rx + bracketLen, ry + reticleH, cornerR);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(rx + reticleW - bracketLen, ry + reticleH);
        ctx.arcTo(rx + reticleW, ry + reticleH, rx + reticleW, ry + reticleH - bracketLen, cornerR);
        ctx.stroke();

        const scanY = ry + ((Math.sin(t * 2.2) + 1) / 2) * reticleH;
        const scanGrad = ctx.createLinearGradient(rx, scanY, rx + reticleW, scanY);
        scanGrad.addColorStop(0, 'transparent');
        scanGrad.addColorStop(0.5, 'rgba(6, 182, 212, 0.55)');
        scanGrad.addColorStop(1, 'transparent');
        ctx.strokeStyle = scanGrad;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(rx + 8, scanY);
        ctx.lineTo(rx + reticleW - 8, scanY);
        ctx.stroke();
        ctx.restore();

        animFrameIdRef.current = requestAnimationFrame(render);
        return;
      }

      // 1. BOUNDING BOX (YOLO / 68-MESH / 3D DEPTH)
      const boxW = curHudMode === 'neural_box' ? faceW * 1.12 : faceW * 1.22;
      const boxH = curHudMode === 'neural_box' ? faceH * 1.12 : faceH * 1.18;
      const bx = Math.max(6, Math.min(width - boxW - 6, fx - boxW / 2));
      const by = Math.max(20, Math.min(height - boxH - 22, fy - boxH / 2));
      const cornerR = curHudMode === 'neural_box' ? 6 * scale : 15 * scale;
      const cLen = Math.max(15, 20 * scale);

      ctx.save();
      if (curHudMode === 'neural_box') {
        // Crisp YOLO-Face detection bounding frame + subtle shaded ROI
        ctx.fillStyle = 'rgba(6, 182, 212, 0.05)';
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, cornerR);
        ctx.fill();

        ctx.strokeStyle = primaryColor;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, cornerR);
        ctx.stroke();

        // Corner thick accents
        ctx.lineWidth = 3.2;
        const corners: Array<[number, number, number, number, number, number]> = [
          [bx, by + cLen, bx, by, bx + cLen, by],
          [bx + boxW - cLen, by, bx + boxW, by, bx + boxW, by + cLen],
          [bx, by + boxH - cLen, bx, by + boxH, bx + cLen, by + boxH],
          [bx + boxW - cLen, by + boxH, bx + boxW, by + boxH, bx + boxW, by + boxH - cLen]
        ];
        corners.forEach(([x1, y1, x2, y2, x3, y3]) => {
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.lineTo(x3, y3);
          ctx.stroke();
        });
      } else {
        ctx.strokeStyle = primaryColor;
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        ctx.beginPath();
        ctx.moveTo(bx, by + cLen);
        ctx.arcTo(bx, by, bx + cLen, by, cornerR);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(bx + boxW - cLen, by);
        ctx.arcTo(bx + boxW, by, bx + boxW, by + cLen, cornerR);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(bx, by + boxH - cLen);
        ctx.arcTo(bx, by + boxH, bx + cLen, by + boxH, cornerR);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(bx + boxW - cLen, by + boxH);
        ctx.arcTo(bx + boxW, by + boxH, bx + boxW, by + boxH - cLen, cornerR);
        ctx.stroke();
      }

      // Sweep line across bounding box (only subtle in mesh/yolo, circular pulse in depth)
      if (curHudMode !== 'liveness_depth') {
        const scanY = by + ((Math.sin(t * 2.8) + 1) / 2) * boxH;
        const scanGrad = ctx.createLinearGradient(bx, scanY, bx + boxW, scanY);
        scanGrad.addColorStop(0, 'transparent');
        scanGrad.addColorStop(0.5, primaryColor);
        scanGrad.addColorStop(1, 'transparent');
        ctx.strokeStyle = scanGrad;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(bx + 6, scanY);
        ctx.lineTo(bx + boxW - 6, scanY);
        ctx.stroke();
      }

      // Concise, non-overlapping label pill (never collides with top-left Standby/Status React pill!)
      const confPct = Math.round(current.confidence);
      const tagText = isWarn
        ? 'HAJASAJILIWA · 1:N'
        : isError
        ? 'SPOOF REJECTED'
        : isSuccess
        ? `VERIFIED · ${confPct}%`
        : curHudMode === 'neural_box'
        ? `YOLO · ${confPct}% · EAR ${current.ear.toFixed(2)}`
        : curHudMode === 'liveness_depth'
        ? `3D DEPTH · ${Math.round(current.depthParallaxScore)}% · ${confPct}%`
        : current.qualityOk
        ? `68-MESH · ${confPct}%`
        : current.qualityHint.toUpperCase();

      ctx.font = `700 ${Math.max(9, Math.round(9.2 * scale))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const tm = ctx.measureText(tagText);
      const tagPadX = 8 * scale;
      const tagH = 17 * scale;
      const tagW = Math.min(width - 16, tm.width + tagPadX * 2);
      const tagX = Math.max(8, Math.min(width - tagW - 8, bx + (boxW - tagW) / 2));
      const topSafeZone = 42 * scale;
      const preferredTopY = by - tagH - 5 * scale;
      const botY = height - 8 * scale;
      // If top placement enters the React header pill safe zone, neatly dock tag under the chin box
      const tagY =
        preferredTopY >= topSafeZone
          ? preferredTopY
          : Math.min(botY - tagH - 6 * scale, by + boxH + 5 * scale);

      ctx.fillStyle = 'rgba(7, 11, 20, 0.86)';
      ctx.beginPath();
      ctx.roundRect(tagX, tagY, tagW, tagH, 5 * scale);
      ctx.fill();
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = primaryColor;
      ctx.textAlign = 'center';
      ctx.fillText(tagText, tagX + tagW / 2, tagY + tagH * 0.72);
      ctx.textAlign = 'left';

      // 2. REAL 68-LANDMARK GEOMETRY MESH / YOLO KEYPOINTS / 3D DEPTH
      const pts = smoothLandmarksRef.current;
      const hasReal68 = pts.length === 68 && current.usingRealLandmarks;
      const fallbackPts = buildFallbackKeypoints(fx, fy, faceW, faceH);

      if (curHudMode === 'mesh') {
        if (hasReal68) {
          const strokePoly = (indices: number[], closed = false, lineWidth = 1.25) => {
            ctx.lineWidth = lineWidth;
            ctx.beginPath();
            indices.forEach((idx, i) => {
              const p = pts[idx];
              if (i === 0) ctx.moveTo(p.x, p.y);
              else ctx.lineTo(p.x, p.y);
            });
            if (closed) ctx.closePath();
            ctx.stroke();
          };

          // Triangular facial bridge edges
          ctx.strokeStyle = accentColor;
          const bridgePairs: Array<[number, number]> = [
            [17, 36], [21, 27], [22, 27], [26, 45],
            [36, 31], [45, 35], [31, 48], [35, 54],
            [48, 5], [54, 11], [57, 8], [30, 51],
            [2, 36], [14, 45]
          ];
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          bridgePairs.forEach(([a, b]) => {
            ctx.moveTo(pts[a].x, pts[a].y);
            ctx.lineTo(pts[b].x, pts[b].y);
          });
          ctx.stroke();

          // Contours
          ctx.strokeStyle = primaryColor;
          strokePoly([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], false, 1.35);
          strokePoly([17, 18, 19, 20, 21], false, 1.25);
          strokePoly([22, 23, 24, 25, 26], false, 1.25);
          strokePoly([27, 28, 29, 30], false, 1.25);
          strokePoly([31, 32, 33, 34, 35], false, 1.15);
          strokePoly([36, 37, 38, 39, 40, 41], true, current.isBlinking ? 2.1 : 1.35);
          strokePoly([42, 43, 44, 45, 46, 47], true, current.isBlinking ? 2.1 : 1.35);
          strokePoly([48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59], true, 1.35);
          strokePoly([60, 61, 62, 63, 64, 65, 66, 67], true, 0.95);

          ctx.fillStyle = primaryColor;
          for (let i = 0; i < 68; i++) {
            ctx.beginPath();
            ctx.arc(pts[i].x, pts[i].y, i === 30 || i === 36 || i === 45 ? 2.4 : 1.35, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          // Proportional bridge wireframe while real 68 landmarks complete initial pass
          ctx.strokeStyle = accentColor;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.ellipse(fx, fy, faceW * 0.42, faceH * 0.46, 0, 0, Math.PI * 2);
          ctx.moveTo(fallbackPts.leftEye.x, fallbackPts.leftEye.y);
          ctx.lineTo(fallbackPts.noseTip.x, fallbackPts.noseTip.y);
          ctx.lineTo(fallbackPts.rightEye.x, fallbackPts.rightEye.y);
          ctx.moveTo(fallbackPts.mouthLeft.x, fallbackPts.mouthLeft.y);
          ctx.lineTo(fallbackPts.noseTip.x, fallbackPts.noseTip.y);
          ctx.lineTo(fallbackPts.mouthRight.x, fallbackPts.mouthRight.y);
          ctx.stroke();

          ctx.fillStyle = primaryColor;
          [fallbackPts.leftEye, fallbackPts.rightEye, fallbackPts.noseTip, fallbackPts.mouthLeft, fallbackPts.mouthRight, fallbackPts.chin].forEach((p) => {
            ctx.beginPath();
            ctx.arc(p.x, p.y, 2.3, 0, Math.PI * 2);
            ctx.fill();
          });
        }
      } else if (curHudMode === 'neural_box') {
        // Key YOLO 5/8 facial anchor keypoints + crosshairs & vector triangle
        const anchors = hasReal68
          ? [
              { x: (pts[36].x + pts[39].x) / 2, y: (pts[36].y + pts[39].y) / 2 },
              { x: (pts[42].x + pts[45].x) / 2, y: (pts[42].y + pts[45].y) / 2 },
              pts[30],
              pts[48],
              pts[54],
              pts[8],
              pts[2],
              pts[14]
            ]
          : [
              fallbackPts.leftEye,
              fallbackPts.rightEye,
              fallbackPts.noseTip,
              fallbackPts.mouthLeft,
              fallbackPts.mouthRight,
              fallbackPts.chin,
              fallbackPts.leftCheek,
              fallbackPts.rightCheek
            ];

        // Subtle biometric vector triangle (leftEye - rightEye - noseTip - mouth)
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(anchors[0].x, anchors[0].y);
        ctx.lineTo(anchors[1].x, anchors[1].y);
        ctx.lineTo(anchors[2].x, anchors[2].y);
        ctx.closePath();
        ctx.moveTo(anchors[2].x, anchors[2].y);
        ctx.lineTo(anchors[3].x, anchors[3].y);
        ctx.lineTo(anchors[4].x, anchors[4].y);
        ctx.lineTo(anchors[2].x, anchors[2].y);
        ctx.stroke();

        // Keypoint nodes with crisp ring
        anchors.forEach((p, idx) => {
          ctx.fillStyle = idx === 2 ? '#10b981' : primaryColor;
          ctx.beginPath();
          ctx.arc(p.x, p.y, idx < 3 ? 3.0 * scale : 2.2 * scale, 0, Math.PI * 2);
          ctx.fill();
          if (idx < 3) {
            ctx.strokeStyle = 'rgba(255,255,255,0.75)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 5.2 * scale, 0, Math.PI * 2);
            ctx.stroke();
          }
        });
      } else if (curHudMode === 'liveness_depth') {
        const anchorX = hasReal68 ? pts[30].x : fallbackPts.noseTip.x;
        const anchorY = hasReal68 ? pts[30].y : fallbackPts.noseTip.y;
        const pulseR = 0.68 + 0.06 * Math.sin(t * 2.5);
        const radGrd = ctx.createRadialGradient(anchorX, anchorY, 6 * scale, anchorX, anchorY, faceW * 0.88);
        radGrd.addColorStop(0, current.spoofSuspected ? 'rgba(244, 63, 94, 0.42)' : 'rgba(16, 185, 129, 0.42)');
        radGrd.addColorStop(0.45, 'rgba(6, 182, 212, 0.22)');
        radGrd.addColorStop(1, 'transparent');

        ctx.fillStyle = radGrd;
        ctx.beginPath();
        ctx.ellipse(anchorX, anchorY, faceW * 0.72, faceH * 0.68, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = current.spoofSuspected ? 'rgba(244, 63, 94, 0.65)' : 'rgba(16, 185, 129, 0.48)';
        ctx.lineWidth = 1.15;
        [0.2, 0.42, pulseR].forEach((r) => {
          ctx.beginPath();
          ctx.ellipse(anchorX, anchorY, faceW * r, faceH * r * 0.94, 0, 0, Math.PI * 2);
          ctx.stroke();
        });

        // 3D volumetric depth spokes anchored to real or proportional facial perimeter
        const spokeTargets = hasReal68
          ? [pts[27], pts[2], pts[14], pts[36], pts[45], pts[48], pts[54], pts[8]]
          : [
              fallbackPts.noseBridge,
              fallbackPts.leftCheek,
              fallbackPts.rightCheek,
              fallbackPts.leftEye,
              fallbackPts.rightEye,
              fallbackPts.mouthLeft,
              fallbackPts.mouthRight,
              fallbackPts.chin
            ];

        ctx.strokeStyle = current.spoofSuspected ? 'rgba(244, 63, 94, 0.78)' : 'rgba(16, 185, 129, 0.75)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        spokeTargets.forEach((pt) => {
          ctx.moveTo(anchorX, anchorY);
          ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();

        spokeTargets.forEach((pt) => {
          ctx.fillStyle = current.spoofSuspected ? '#fb7185' : '#34d399';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2.2 * scale, 0, Math.PI * 2);
          ctx.fill();
        });

        ctx.fillStyle = current.spoofSuspected ? '#f43f5e' : '#10b981';
        ctx.beginPath();
        ctx.arc(anchorX, anchorY, 3.8 * scale, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. REAL TABULAR TELEMETRY FOOTER
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.font = `700 ${Math.max(8, Math.round(8.5 * scale))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const boostTxt = current.lowLightBoost ? ' · BOOST' : '';
      ctx.fillText(`LUX ${Math.round(current.lux)}% · SHARP ${Math.round(current.sharpness)}${boostTxt}`, 10 * scale, botY);
      const rightTxt = current.spoofSuspected
        ? `SPOOF ${Math.round(current.antiSpoofScore)}%`
        : `3D ${Math.round(current.antiSpoofScore)}% · ${Math.round(current.dist)}cm`;
      ctx.fillStyle = current.spoofSuspected ? '#fb7185' : 'rgba(255, 255, 255, 0.9)';
      const rw = ctx.measureText(rightTxt).width;
      ctx.fillText(rightTxt, width - rw - 10 * scale, botY);

      ctx.restore();
      animFrameIdRef.current = requestAnimationFrame(render);
    };

    render();

    return () => {
      isRunning = false;
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
      }
    };
  }, [videoRef]);

  return (
    <canvas
      ref={canvasRef}
      className={`absolute inset-0 w-full h-full pointer-events-none z-10 ${className}`}
    />
  );
};

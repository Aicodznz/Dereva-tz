import React, { useEffect, useRef } from 'react';
import { detectPalmInFrame, PalmTrackResult } from '../../lib/palmBiometrics';
import type { BiometricHudMode } from './BiometricFaceCanvas';

export type { PalmTrackResult };

interface BiometricPalmCanvasProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  isVideoActive?: boolean;
  onPalmTracked?: (result: PalmTrackResult) => void;
  phase?: 'align_center' | 'smile_blink' | 'turn_head' | 'verifying' | 'success' | 'unregistered';
  isUnregistered?: boolean;
  mirrored?: boolean;
  hudMode?: BiometricHudMode;
  palmConfidence?: number;
  lightingQuality?: number;
  distanceCm?: number;
  showCornerStats?: boolean;
}

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const PALMAR_MESH: Array<[number, number]> = [
  [0, 9], [0, 13], [1, 5], [5, 13], [9, 17], [1, 17], [2, 9],
];

export const BiometricPalmCanvas: React.FC<BiometricPalmCanvasProps> = ({
  videoRef,
  isVideoActive = true,
  onPalmTracked,
  phase = 'align_center',
  isUnregistered = false,
  mirrored = true,
  hudMode = 'mesh',
  palmConfidence = 94,
  lightingQuality = 85,
  distanceCm = 35,
  showCornerStats = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastTrackRef = useRef<PalmTrackResult | null>(null);
  const pinchStateRef = useRef<{ closed: boolean; pinchCount: number; livenessObserved: boolean }>({
    closed: false,
    pinchCount: 0,
    livenessObserved: false,
  });
  const onPalmTrackedRef = useRef(onPalmTracked);
  onPalmTrackedRef.current = onPalmTracked;
  const isVideoActiveRef = useRef(isVideoActive);
  isVideoActiveRef.current = isVideoActive;

  // Reset pinch state if camera orientation changes
  useEffect(() => {
    pinchStateRef.current = { closed: false, pinchCount: 0, livenessObserved: false };
  }, [mirrored]);

  useEffect(() => {
    if (!isVideoActive) {
      lastTrackRef.current = null;
    }
  }, [isVideoActive]);

  // Periodic MediaPipe hand landmark detection (~10Hz)
  useEffect(() => {
    let mounted = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const runDetect = async () => {
      if (!mounted) return;
      const vid = videoRef.current;
      if (isVideoActiveRef.current && vid && vid.srcObject && vid.readyState >= 2 && vid.videoWidth > 0) {
        const res = await detectPalmInFrame(vid, {
          mirrored,
          previousPinchState: pinchStateRef.current,
        });
        if (!mounted) return;
        if (res.detected && res.isPalmFacing) {
          pinchStateRef.current = {
            closed: res.isPinching,
            pinchCount: res.pinchCount,
            livenessObserved: res.livenessObserved,
          };
        }
        lastTrackRef.current = res;
        onPalmTrackedRef.current?.(res);
      } else {
        lastTrackRef.current = null;
      }
      if (mounted) {
        timer = setTimeout(runDetect, 105);
      }
    };

    timer = setTimeout(runDetect, 120);
    return () => {
      mounted = false;
      if (timer) clearTimeout(timer);
    };
  }, [videoRef, mirrored]);

  // Smooth HUD rendering loop
  useEffect(() => {
    let rafId = 0;
    const startTs = performance.now();

    const renderFrame = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const cw = Math.max(240, Math.round(rect.width || canvas.clientWidth || 480));
        const ch = Math.max(180, Math.round(rect.height || canvas.clientHeight || 360));
        if (canvas.width !== cw || canvas.height !== ch) {
          canvas.width = cw;
          canvas.height = ch;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, cw, ch);
          const track = lastTrackRef.current;
          const elapsed = (now - startTs) / 1000;
          const isBackOfHand = Boolean(track?.detected && !track.isPalmFacing);

          const primaryColor = isBackOfHand
            ? '#ef4444'
            : isUnregistered || phase === 'unregistered'
            ? '#f59e0b'
            : phase === 'success'
            ? '#10b981'
            : track?.detected && track.qualityOk && track.isPalmFacing
            ? '#2dd4bf'
            : '#22d3ee';

          // Center Palm Placement Guide Box
          const guideSize = Math.min(cw, ch) * 0.56;
          const gx = cw / 2;
          const gy = ch / 2;
          ctx.save();
          ctx.strokeStyle = isBackOfHand
            ? 'rgba(239, 68, 68, 0.92)'
            : track?.detected
            ? `${primaryColor}88`
            : 'rgba(45, 212, 191, 0.42)';
          ctx.lineWidth = isBackOfHand ? 2.6 : 2;
          ctx.setLineDash([8, 6]);
          ctx.beginPath();
          ctx.roundRect(gx - guideSize * 0.48, gy - guideSize * 0.54, guideSize * 0.96, guideSize * 1.08, 28);
          ctx.stroke();
          ctx.restore();

          // Sweeping laser beam
          const sweepY = gy - guideSize * 0.5 + ((Math.sin(elapsed * 2.4) + 1) / 2) * (guideSize * 1.0);
          const grad = ctx.createLinearGradient(gx - guideSize * 0.45, sweepY, gx + guideSize * 0.45, sweepY);
          grad.addColorStop(0, 'transparent');
          grad.addColorStop(0.5, `${primaryColor}cc`);
          grad.addColorStop(1, 'transparent');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(gx - guideSize * 0.45, sweepY);
          ctx.lineTo(gx + guideSize * 0.45, sweepY);
          ctx.stroke();

          if (track?.detected && track.landmarks && track.landmarks.length >= 21) {
            const pts = track.landmarks.map((lm) => ({
              x: lm.x * cw,
              y: lm.y * ch,
            }));

            ctx.save();
            ctx.strokeStyle = `${primaryColor}dd`;
            ctx.lineWidth = hudMode === 'liveness_depth' ? 3 : 2.2;
            ctx.shadowColor = primaryColor;
            ctx.shadowBlur = 10;

            for (const [a, b] of HAND_CONNECTIONS) {
              ctx.beginPath();
              ctx.moveTo(pts[a].x, pts[a].y);
              ctx.lineTo(pts[b].x, pts[b].y);
              ctx.stroke();
            }

            // Only draw inner palmar crease ring when inner palm is facing camera
            if (track.isPalmFacing) {
              ctx.strokeStyle = `${primaryColor}66`;
              ctx.lineWidth = 1.2;
              for (const [a, b] of PALMAR_MESH) {
                ctx.beginPath();
                ctx.moveTo(pts[a].x, pts[a].y);
                ctx.lineTo(pts[b].x, pts[b].y);
                ctx.stroke();
              }

              const pcx = (pts[0].x + pts[5].x + pts[9].x + pts[13].x + pts[17].x) / 5;
              const pcy = (pts[0].y + pts[5].y + pts[9].y + pts[13].y + pts[17].y) / 5;
              const pRad = Math.max(18, Math.hypot(pts[5].x - pts[17].x, pts[5].y - pts[17].y) * 0.46);

              ctx.strokeStyle = primaryColor;
              ctx.lineWidth = 1.6;
              ctx.setLineDash([4, 4]);
              ctx.beginPath();
              ctx.arc(pcx, pcy, pRad, elapsed * 1.4, elapsed * 1.4 + Math.PI * 2);
              ctx.stroke();
              ctx.setLineDash([]);

              ctx.fillStyle = `${primaryColor}22`;
              ctx.beginPath();
              ctx.arc(pcx, pcy, pRad * 0.72, 0, Math.PI * 2);
              ctx.fill();
            }

            // Draw 21 joints
            for (let i = 0; i < pts.length; i++) {
              const isTipOrWrist = i === 0 || i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
              ctx.fillStyle = isBackOfHand ? '#fca5a5' : isTipOrWrist ? '#ffffff' : primaryColor;
              ctx.beginPath();
              ctx.arc(pts[i].x, pts[i].y, isTipOrWrist ? 4.2 : 2.8, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();

            // Prominent warning banner on canvas when back of hand is detected
            if (isBackOfHand) {
              ctx.save();
              ctx.fillStyle = 'rgba(127, 29, 29, 0.9)';
              ctx.strokeStyle = 'rgba(248, 113, 113, 0.9)';
              ctx.lineWidth = 1.5;
              const bw = Math.min(cw - 24, 296);
              const bx = (cw - bw) / 2;
              const by = Math.max(44, gy - guideSize * 0.56);
              ctx.beginPath();
              ctx.roundRect(bx, by, bw, 28, 14);
              ctx.fill();
              ctx.stroke();
              ctx.font = '700 11px ui-sans-serif, system-ui, sans-serif';
              ctx.fillStyle = '#fecaca';
              ctx.textAlign = 'center';
              ctx.fillText('GEUZA MKONO · ONYESHA NDANI YA KIGANJA', cw / 2, by + 18);
              ctx.restore();
            }
          }

          if (showCornerStats) {
            const conf = track?.detected ? track.confidence : palmConfidence;
            const lux = track?.detected ? track.brightness : lightingQuality;
            const dist = track?.detected ? track.distanceCm : distanceCm;
            const labelHand = isBackOfHand
              ? 'Nyuma ya Mkono (Geuza)'
              : track?.detected && track.handedness !== 'Unknown'
              ? track.handedness === 'Left'
                ? 'Mkono Kushoto'
                : 'Mkono Kulia'
              : 'Palm Scanner';

            ctx.save();
            ctx.fillStyle = isBackOfHand ? 'rgba(127, 29, 29, 0.85)' : 'rgba(0, 0, 0, 0.58)';
            ctx.beginPath();
            ctx.roundRect(10, ch - 34, Math.min(cw - 20, 305), 24, 8);
            ctx.fill();
            ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.fillStyle = isBackOfHand ? '#fecaca' : '#5eead4';
            ctx.fillText(
              `${labelHand} · ${Math.round(conf)}% · ${dist}cm · Lux ${lux}`,
              18,
              ch - 18
            );
            ctx.restore();
          }
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [phase, isUnregistered, hudMode, palmConfidence, lightingQuality, distanceCm, showCornerStats]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-none z-10"
    />
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Camera,
  Check,
  Copy,
  Delete,
  Download,
  Hand,
  Keyboard,
  Loader2,
  PlugZap,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

export type AirKeyboardMode = 'pin' | 'amount' | 'qwerty';

interface AirVirtualKeyboardProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  mode?: AirKeyboardMode;
  allowModeSwitch?: boolean;
  value: string;
  onChange: (nextValue: string) => void;
  onSubmit?: (finalValue: string) => void;
  maxLength?: number;
  masked?: boolean;
  /** Optional shared camera video stream from Wakala POS / Kiosk */
  externalVideoRef?: React.RefObject<HTMLVideoElement | null>;
}

const PIN_KEYS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['DEL', '0', 'OK'],
];

const AMOUNT_KEYS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['000', '0', 'OK'],
];

const QWERTY_KEYS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'DEL'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M', 'SPACE', 'CLEAR', 'OK'],
];

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const PYTHON_SNIPPET = `pip install opencv-python mediapipe websockets pynput
python python_kiosk_agent/air_keyboard_agent.py`;

function playAirKeyBeep(isConfirm = false) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isConfirm ? 'triangle' : 'sine';
    osc.frequency.value = isConfirm ? 880 : 620;
    gain.gain.value = 0.05;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
    osc.stop(ctx.currentTime + 0.1);
  } catch {
    // Ignore audio context blocks
  }
}

export const AirVirtualKeyboard: React.FC<AirVirtualKeyboardProps> = ({
  isOpen,
  onClose,
  title = 'Air-Keyboard ya PapoPay',
  subtitle = 'Bana kidole cha shahada na dole gumba (Pinch) au shikilia hewani kuandika bila kugusa',
  mode: initialMode = 'pin',
  allowModeSwitch = true,
  value,
  onChange,
  onSubmit,
  maxLength = 24,
  masked = false,
  externalVideoRef,
}) => {
  const [activeMode, setActiveMode] = useState<AirKeyboardMode>(initialMode);
  const [handEngineState, setHandEngineState] = useState<'loading' | 'ready' | 'fallback'>('loading');
  const [handDetected, setHandDetected] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [lastPressedKey, setLastPressedKey] = useState<string | null>(null);
  const [dwellProgress, setDwellProgress] = useState(0);

  // Optional local Python WebSocket agent state
  const [pythonWsState, setPythonWsState] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const [showPythonGuide, setShowPythonGuide] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const keypadRootRef = useRef<HTMLDivElement | null>(null);
  const keyButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const handLandmarkerRef = useRef<any>(null);
  const rafRef = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;
  const maxLengthRef = useRef(maxLength);
  maxLengthRef.current = maxLength;

  // Cooldown & pinch state refs
  const lastPressTimeRef = useRef(0);
  const wasPinchingRef = useRef(false);
  const hoverKeyRef = useRef<string | null>(null);
  const hoverStartRef = useRef<number>(0);

  useEffect(() => {
    setActiveMode(initialMode);
  }, [initialMode, isOpen]);

  const triggerVirtualKey = useCallback((rawKey: string) => {
    const key = rawKey.toUpperCase();
    const cur = valueRef.current || '';

    setLastPressedKey(key);
    setTimeout(() => setLastPressedKey((prev) => (prev === key ? null : prev)), 220);

    if (key === 'CLEAR') {
      playAirKeyBeep(false);
      onChangeRef.current('');
      return;
    }

    if (key === 'DEL' || key === 'BACKSPACE') {
      playAirKeyBeep(false);
      onChangeRef.current(cur.slice(0, -1));
      return;
    }

    if (key === 'OK' || key === 'ENTER') {
      playAirKeyBeep(true);
      if (onSubmitRef.current) {
        onSubmitRef.current(cur);
      } else {
        onClose();
      }
      return;
    }

    const char = key === 'SPACE' ? ' ' : rawKey;
    if (cur.length + char.length <= maxLengthRef.current) {
      playAirKeyBeep(false);
      onChangeRef.current(cur + char);
    } else if (activeMode === 'pin' && cur.length >= maxLengthRef.current) {
      toast.info(`PIN imeshafika tarakimu ${maxLengthRef.current}. Bonyeza OK kuthibitisha.`);
    }
  }, [activeMode, onClose]);

  const triggerVirtualKeyRef = useRef(triggerVirtualKey);
  triggerVirtualKeyRef.current = triggerVirtualKey;

  // Connect/Disconnect local Python Kiosk Agent (ws://127.0.0.1:8765)
  const togglePythonAgent = () => {
    if (pythonWsState === 'connected' || pythonWsState === 'connecting') {
      wsRef.current?.close();
      wsRef.current = null;
      setPythonWsState('disconnected');
      return;
    }

    try {
      setPythonWsState('connecting');
      const ws = new WebSocket('ws://127.0.0.1:8765');
      wsRef.current = ws;

      ws.onopen = () => {
        setPythonWsState('connected');
        toast.success('Python Air-Keyboard Agent imeunganishwa (ws://127.0.0.1:8765)');
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg?.type === 'key' && msg.key) {
            triggerVirtualKeyRef.current(String(msg.key));
          }
        } catch {
          // Ignore malformed message
        }
      };

      ws.onerror = () => {
        setPythonWsState('disconnected');
        toast.error('Hakuna Python Agent inayokimbia kwenye port 8765. Washa script au tumia Air-Keyboard ya kamera ya hapa.');
      };

      ws.onclose = () => {
        setPythonWsState('disconnected');
      };
    } catch {
      setPythonWsState('disconnected');
    }
  };

  useEffect(() => {
    return () => {
      wsRef.current?.close();
    };
  }, []);

  // Initialize webcam + MediaPipe HandLandmarker when modal opens
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const attachVideoAndEngine = async () => {
      setHandEngineState('loading');

      // Prefer external camera stream if active, else open local webcam
      const extVideo = externalVideoRef?.current;
      let targetVideo: HTMLVideoElement | null = localVideoRef.current;

      try {
        if (extVideo && extVideo.srcObject instanceof MediaStream && targetVideo) {
          targetVideo.srcObject = extVideo.srcObject;
          await targetVideo.play().catch(() => {});
        } else if (targetVideo && navigator.mediaDevices?.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false,
          });
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          localStreamRef.current = stream;
          targetVideo.srcObject = stream;
          await targetVideo.play().catch(() => {});
        }
      } catch {
        if (!cancelled) setHandEngineState('fallback');
      }

      // Load MediaPipe HandLandmarker dynamically
      try {
        const vision = await import('@mediapipe/tasks-vision');
        const fileset = await vision.FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm'
        );
        const landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });

        if (cancelled) {
          landmarker.close();
          return;
        }
        handLandmarkerRef.current = landmarker;
        setHandEngineState('ready');
      } catch (err) {
        console.warn('MediaPipe HandLandmarker fallback to touch/Python mode:', err);
        if (!cancelled) setHandEngineState('fallback');
      }
    };

    attachVideoAndEngine();

    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (handLandmarkerRef.current) {
        try {
          handLandmarkerRef.current.close();
        } catch {}
        handLandmarkerRef.current = null;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
    };
  }, [isOpen, externalVideoRef]);

  // Real-time hand tracking loop
  useEffect(() => {
    if (!isOpen || handEngineState !== 'ready') return;

    let lastVideoTime = -1;

    const tick = () => {
      const video = localVideoRef.current;
      const canvas = overlayCanvasRef.current;
      const landmarker = handLandmarkerRef.current;
      const rootEl = keypadRootRef.current;

      if (video && canvas && landmarker && rootEl && video.readyState >= 2) {
        const rect = rootEl.getBoundingClientRect();
        if (canvas.width !== Math.round(rect.width) || canvas.height !== Math.round(rect.height)) {
          canvas.width = Math.max(1, Math.round(rect.width));
          canvas.height = Math.max(1, Math.round(rect.height));
        }

        const ctx = canvas.getContext('2d');
        if (ctx && video.currentTime !== lastVideoTime) {
          lastVideoTime = video.currentTime;
          ctx.clearRect(0, 0, canvas.width, canvas.height);

          try {
            const result = landmarker.detectForVideo(video, performance.now());
            const landmarks = result?.landmarks?.[0];

            if (landmarks && landmarks.length >= 21) {
              setHandDetected(true);

              // Mirrored horizontally for natural selfie interaction
              const mapPt = (lm: { x: number; y: number }) => ({
                x: (1 - lm.x) * canvas.width,
                y: lm.y * canvas.height,
              });

              // Draw skeleton
              ctx.strokeStyle = 'rgba(34, 211, 238, 0.72)';
              ctx.lineWidth = 2;
              for (const [a, b] of HAND_CONNECTIONS) {
                const pa = mapPt(landmarks[a]);
                const pb = mapPt(landmarks[b]);
                ctx.beginPath();
                ctx.moveTo(pa.x, pa.y);
                ctx.lineTo(pb.x, pb.y);
                ctx.stroke();
              }

              const indexTip = mapPt(landmarks[8]);
              const thumbTip = mapPt(landmarks[4]);
              const wrist = mapPt(landmarks[0]);
              const middleMcp = mapPt(landmarks[9]);

              const handScale = Math.max(
                40,
                Math.hypot(middleMcp.x - wrist.x, middleMcp.y - wrist.y)
              );
              const pinchDist = Math.hypot(indexTip.x - thumbTip.x, indexTip.y - thumbTip.y);
              const isPinching = pinchDist < handScale * 0.36;

              // Draw index + thumb feedback
              ctx.beginPath();
              ctx.moveTo(indexTip.x, indexTip.y);
              ctx.lineTo(thumbTip.x, thumbTip.y);
              ctx.strokeStyle = isPinching ? '#10b981' : '#f59e0b';
              ctx.lineWidth = 2.5;
              ctx.stroke();

              ctx.beginPath();
              ctx.arc(indexTip.x, indexTip.y, isPinching ? 11 : 8, 0, Math.PI * 2);
              ctx.fillStyle = isPinching ? '#10b981' : '#22d3ee';
              ctx.fill();
              ctx.lineWidth = 2;
              ctx.strokeStyle = '#ffffff';
              ctx.stroke();

              // Hit test fingertip against rendered keys
              const clientX = rect.left + indexTip.x;
              const clientY = rect.top + indexTip.y;
              let hitKey: string | null = null;

              for (const [k, btn] of Object.entries(keyButtonRefs.current)) {
                if (!btn) continue;
                const bRect = btn.getBoundingClientRect();
                if (
                  clientX >= bRect.left &&
                  clientX <= bRect.right &&
                  clientY >= bRect.top &&
                  clientY <= bRect.bottom
                ) {
                  hitKey = k;
                  break;
                }
              }

              const now = performance.now();
              setHoveredKey(hitKey);

              if (hitKey) {
                if (hoverKeyRef.current !== hitKey) {
                  hoverKeyRef.current = hitKey;
                  hoverStartRef.current = now;
                  setDwellProgress(0);
                } else {
                  const elapsed = now - hoverStartRef.current;
                  const pct = Math.min(100, Math.round((elapsed / 700) * 100));
                  setDwellProgress(pct);

                  const cooldownOk = now - lastPressTimeRef.current > 460;
                  const pinchTriggered = isPinching && !wasPinchingRef.current && cooldownOk;
                  const dwellTriggered = elapsed >= 720 && cooldownOk;

                  if (pinchTriggered || dwellTriggered) {
                    lastPressTimeRef.current = now;
                    hoverStartRef.current = now + 260;
                    setDwellProgress(0);
                    triggerVirtualKeyRef.current(hitKey);
                  }
                }
              } else {
                hoverKeyRef.current = null;
                setDwellProgress(0);
              }

              wasPinchingRef.current = isPinching;
            } else {
              setHandDetected(false);
              setHoveredKey(null);
              hoverKeyRef.current = null;
              setDwellProgress(0);
              wasPinchingRef.current = false;
            }
          } catch {
            // Skip occasional frame error
          }
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isOpen, handEngineState]);

  const rows = useMemo(() => {
    if (activeMode === 'pin') return PIN_KEYS;
    if (activeMode === 'amount') return AMOUNT_KEYS;
    return QWERTY_KEYS;
  }, [activeMode]);

  const displayValue = useMemo(() => {
    if (!value) return '';
    if (masked || activeMode === 'pin') {
      return '•'.repeat(value.length);
    }
    if (activeMode === 'amount') {
      const numeric = Number(value.replace(/\D/g, ''));
      return Number.isFinite(numeric) ? `TZS ${numeric.toLocaleString()}` : value;
    }
    return value;
  }, [value, masked, activeMode]);

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[3000] flex items-center justify-center p-2.5 sm:p-4 bg-black/85 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 14 }}
          transition={{ duration: 0.18 }}
          className="w-full max-w-2xl bg-[#0b1220] border border-cyan-500/30 rounded-3xl shadow-2xl overflow-hidden text-white flex flex-col max-h-[94vh]"
        >
          {/* Header */}
          <div className="px-4 py-3.5 sm:px-5 border-b border-white/10 flex items-center justify-between gap-3 bg-[#090f1b]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 flex items-center justify-center shrink-0">
                <Keyboard className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-white truncate">{title}</h3>
                <p className="text-[11px] text-neutral-400 truncate">{subtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={togglePythonAgent}
                className={`min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  pythonWsState === 'connected'
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                    : 'bg-white/5 border-white/10 text-neutral-300 hover:bg-white/10'
                }`}
                title="Unganisha Python OpenCV/MediaPipe Kiosk Agent (ws://127.0.0.1:8765)"
              >
                <PlugZap className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {pythonWsState === 'connected' ? 'Python Imeunganishwa' : 'Python Agent'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowPythonGuide((prev) => !prev)}
                className="min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 flex items-center gap-1.5 cursor-pointer"
                title="Maelekezo ya kuwasha Python Agent"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Skripti</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-neutral-300 cursor-pointer"
                aria-label="Funga Air-Keyboard"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Optional Python Agent Setup Drawer */}
          {showPythonGuide && (
            <div className="px-4 py-3 bg-[#0f172a] border-b border-cyan-500/20 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-cyan-300">
                  Python Kiosk Agent (OpenCV + MediaPipe + WebSocket)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(PYTHON_SNIPPET);
                      toast.success('Amri za Python zimenakiliwa');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Nakili Amri</span>
                  </button>
                  <a
                    href="/python_kiosk_agent/air_keyboard_agent.py"
                    download="air_keyboard_agent.py"
                    onClick={(e) => {
                      e.preventDefault();
                      const blob = new Blob(
                        [
                          '# Pakua faili kamili kutoka folda la python_kiosk_agent/air_keyboard_agent.py kwenye mradi huu.\n',
                          '# Kisha endesha:\n',
                          PYTHON_SNIPPET,
                        ],
                        { type: 'text/plain' }
                      );
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = 'run_papopay_python_agent.txt';
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-neutral-200 font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Maelekezo</span>
                  </a>
                </div>
              </div>
              <pre className="p-2.5 rounded-xl bg-black/60 border border-white/10 font-mono text-[11px] text-emerald-300 overflow-x-auto">
                {PYTHON_SNIPPET}
              </pre>
            </div>
          )}

          {/* Body */}
          <div className="p-3.5 sm:p-5 space-y-3 overflow-y-auto">
            {/* Value Readout & Mode Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 bg-black/45 border border-white/10 rounded-2xl p-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[11px] text-neutral-400">
                  <span>{activeMode === 'pin' ? 'PIN ya Siri' : activeMode === 'amount' ? 'Kiasi (TZS)' : 'Maandishi'}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {pythonWsState === 'connected'
                      ? 'Python CV Live'
                      : handEngineState === 'loading'
                      ? 'Inapakia kamera ya mikono...'
                      : handDetected
                      ? 'Mkono umetambuliwa'
                      : handEngineState === 'ready'
                      ? 'Onyesha mkono mbele ya kamera'
                      : 'Gusa vibonye moja kwa moja'}
                  </span>
                </div>
                <div className="mt-1 font-mono text-xl sm:text-2xl font-bold tracking-widest text-cyan-300 tabular-nums min-h-[32px] truncate">
                  {displayValue || (activeMode === 'pin' ? '••••' : '0')}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {allowModeSwitch && (
                  <div className="flex items-center gap-1 bg-white/5 p-1 rounded-xl border border-white/10 text-xs">
                    {(['pin', 'amount', 'qwerty'] as AirKeyboardMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setActiveMode(m)}
                        className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          activeMode === m
                            ? 'bg-cyan-500 text-neutral-950'
                            : 'text-neutral-300 hover:text-white'
                        }`}
                      >
                        {m === 'pin' ? 'PIN' : m === 'amount' ? 'Namba' : 'QWERTY'}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => triggerVirtualKey('CLEAR')}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold cursor-pointer"
                >
                  Futa Yote
                </button>
              </div>
            </div>

            {/* Camera + Floating Virtual Keypad Canvas Surface */}
            <div
              ref={keypadRootRef}
              className="relative w-full rounded-2xl overflow-hidden border border-cyan-500/30 bg-[#050811] min-h-[290px] sm:min-h-[340px] flex flex-col justify-center p-2.5 sm:p-4"
            >
              {/* Mirrored Camera Video Background */}
              <video
                ref={localVideoRef}
                playsInline
                muted
                autoPlay
                className="absolute inset-0 w-full h-full object-cover scale-x-[-1] opacity-40 pointer-events-none"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/40 to-black/70 pointer-events-none" />

              {/* Hand Landmarks & Fingertip Pointer Canvas */}
              <canvas
                ref={overlayCanvasRef}
                className="absolute inset-0 w-full h-full pointer-events-none z-20"
              />

              {/* Hand Engine Status Corner */}
              <div className="relative z-10 flex items-center justify-between text-[11px] text-neutral-300 mb-2.5 px-1">
                <div className="flex items-center gap-1.5">
                  {handEngineState === 'loading' ? (
                    <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
                  ) : handDetected ? (
                    <Hand className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Camera className="w-3.5 h-3.5 text-cyan-400" />
                  )}
                  <span>
                    {handDetected
                      ? hoveredKey
                        ? `Unalenga: ${hoveredKey} (${dwellProgress}%)`
                        : 'Sogeza kidole juu ya kibonye na ubanane (Pinch)'
                      : 'Pinch kidole hewani au gusa vibonye moja kwa moja'}
                  </span>
                </div>
                <span className="font-mono text-cyan-300 tabular-nums">
                  {value.length}/{maxLength}
                </span>
              </div>

              {/* Interactive Keys Grid */}
              <div className="relative z-10 flex flex-col gap-2 w-full">
                {rows.map((row, rIdx) => (
                  <div
                    key={`air-row-${rIdx}`}
                    className={`grid gap-1.5 sm:gap-2 ${
                      activeMode === 'qwerty' ? 'grid-cols-10' : 'grid-cols-3 max-w-sm mx-auto w-full'
                    }`}
                  >
                    {row.map((keyLabel) => {
                      const isHovered = hoveredKey === keyLabel;
                      const isFlashing = lastPressedKey === keyLabel;
                      const isConfirm = keyLabel === 'OK';
                      const isDelete = keyLabel === 'DEL' || keyLabel === 'CLEAR';

                      return (
                        <button
                          key={keyLabel}
                          ref={(el) => {
                            keyButtonRefs.current[keyLabel] = el;
                          }}
                          type="button"
                          onClick={() => triggerVirtualKey(keyLabel)}
                          className={`relative min-h-[46px] sm:min-h-[54px] rounded-xl border font-bold transition-transform active:scale-95 flex items-center justify-center select-none cursor-pointer overflow-hidden ${
                            activeMode === 'qwerty' ? 'text-xs sm:text-sm px-1' : 'text-lg sm:text-xl'
                          } ${
                            isFlashing
                              ? 'bg-emerald-500 text-neutral-950 border-emerald-300 scale-95 shadow-lg'
                              : isHovered
                              ? 'bg-cyan-500/45 text-white border-cyan-300 ring-2 ring-cyan-400/60'
                              : isConfirm
                              ? 'bg-emerald-600/80 hover:bg-emerald-500 text-white border-emerald-400/60'
                              : isDelete
                              ? 'bg-rose-600/45 hover:bg-rose-600/65 text-rose-100 border-rose-400/40'
                              : 'bg-slate-900/75 hover:bg-slate-800/90 text-white border-white/15 backdrop-blur-sm'
                          }`}
                        >
                          {isHovered && dwellProgress > 0 && (
                            <span
                              className="absolute bottom-0 left-0 h-1 bg-cyan-300 transition-all"
                              style={{ width: `${dwellProgress}%` }}
                            />
                          )}
                          {keyLabel === 'DEL' ? (
                            <Delete className="w-4 h-4 sm:w-5 sm:h-5" />
                          ) : keyLabel === 'OK' ? (
                            <span className="flex items-center gap-1 text-xs sm:text-sm font-bold">
                              <Check className="w-4 h-4" />
                              <span>OK</span>
                            </span>
                          ) : keyLabel === 'SPACE' ? (
                            <span className="text-[10px]">NAFASI</span>
                          ) : keyLabel === 'CLEAR' ? (
                            <span className="text-[10px]">FUTA</span>
                          ) : (
                            <span className="font-mono tabular-nums">{keyLabel}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            {/* Footer Confirm Row */}
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2 text-xs text-neutral-400">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Inafanya kazi kwa kamera ya browser au Python Agent</span>
              </div>

              <button
                type="button"
                onClick={() => triggerVirtualKey('OK')}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-neutral-950 font-bold text-xs sm:text-sm flex items-center gap-2 cursor-pointer shrink-0"
              >
                <Check className="w-4 h-4" />
                <span>Thibitisha</span>
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  Flashlight,
  QrCode,
  RefreshCw,
  SwitchCamera,
  X,
  AlertCircle,
  Check,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  attachStreamToVideo,
  formatCameraPermissionErrorSw,
  openMobileCameraStream,
  setVideoTorchEnabled,
  stopMediaStream,
} from '../../lib/mobileCamera';

export interface ParsedPapoQrData {
  raw: string;
  walletId?: string;
  stationCode?: string;
  merchantName?: string;
  amount?: number;
  reference?: string;
  phone?: string;
}

export function parsePapoQrPayload(rawText: string): ParsedPapoQrData {
  const raw = String(rawText || '').trim();
  const result: ParsedPapoQrData = { raw };
  if (!raw) return result;

  // 1. JSON payload
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const obj = JSON.parse(raw);
      if (obj.walletId || obj.wallet) result.walletId = String(obj.walletId || obj.wallet).trim();
      if (obj.stationCode || obj.station) result.stationCode = String(obj.stationCode || obj.station).trim().toUpperCase();
      if (obj.merchantName || obj.businessName || obj.name) {
        result.merchantName = String(obj.merchantName || obj.businessName || obj.name).trim();
      }
      if (obj.amount !== undefined && Number(obj.amount) > 0) result.amount = Math.round(Number(obj.amount));
      if (obj.reference || obj.note || obj.table) {
        result.reference = String(obj.reference || obj.note || obj.table).trim();
      }
      if (obj.phone) result.phone = String(obj.phone).trim();
      return result;
    } catch {
      // Fall through to URL/string checks
    }
  }

  // 2. URL / papopay:// deep link
  if (raw.includes('://') || raw.includes('?')) {
    try {
      const normalizedUrl = raw.startsWith('http') ? raw : `https://papopay.local/${raw.replace(/^papopay:\/\//i, '')}`;
      const u = new URL(normalizedUrl);
      const wallet = u.searchParams.get('wallet') || u.searchParams.get('walletId') || u.searchParams.get('id');
      const station = u.searchParams.get('station') || u.searchParams.get('stationCode') || u.searchParams.get('code');
      const name = u.searchParams.get('name') || u.searchParams.get('merchant') || u.searchParams.get('businessName');
      const amt = u.searchParams.get('amount');
      const ref = u.searchParams.get('ref') || u.searchParams.get('reference') || u.searchParams.get('note');
      const phone = u.searchParams.get('phone');

      if (wallet) result.walletId = wallet.trim();
      if (station) result.stationCode = station.trim().toUpperCase();
      if (name) result.merchantName = name.trim();
      if (amt && Number(amt) > 0) result.amount = Math.round(Number(amt));
      if (ref) result.reference = ref.trim();
      if (phone) result.phone = phone.trim();
      if (result.walletId || result.stationCode || result.phone) {
        return result;
      }
    } catch {
      // Fall through
    }
  }

  // 3. Plain station code (TZ-WAKALA-..., TZ-WKL-..., TZ-POS-...)
  const stationMatch = raw.match(/TZ-(?:WAKALA|WKL|POS|MERCHANT|AGENT)[A-Z0-9_-]*/i);
  if (stationMatch) {
    result.stationCode = stationMatch[0].toUpperCase();
  }

  // 4. Plain PapoWallet ID (PP...)
  const walletMatch = raw.match(/\bPP[A-Z0-9]{4,}\b/i);
  if (walletMatch) {
    result.walletId = walletMatch[0].toUpperCase();
  }

  // 5. Plain phone number
  const digits = raw.replace(/\D/g, '');
  if (!result.walletId && !result.stationCode && digits.length >= 9 && digits.length <= 13) {
    result.phone = raw;
  }

  return result;
}

interface QrCameraScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScan: (data: ParsedPapoQrData) => void;
  title?: string;
  subtitle?: string;
  manualPlaceholder?: string;
}

export const QrCameraScannerModal: React.FC<QrCameraScannerModalProps> = ({
  isOpen,
  onClose,
  onScan,
  title = 'Skani Msimbo wa QR',
  subtitle = 'Elekeza kamera ya nyuma kwenye QR ya PapoWallet, Kituo cha Wakala au Duka.',
  manualPlaceholder = 'Au bandika/andika kodi (mf. PP1234567 au TZ-POS-...)',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanCheckRef = useRef<number>(0);
  const scanningActiveRef = useRef<boolean>(false);

  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');

  const stopScanner = () => {
    scanningActiveRef.current = false;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setTorchEnabled(false);
    setTorchSupported(false);
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
  };

  const scanFrameLoop = (timestamp: number) => {
    if (!scanningActiveRef.current) return;

    if (timestamp - lastScanCheckRef.current >= 110) {
      lastScanCheckRef.current = timestamp;
      const video = videoRef.current;
      if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        if (!canvasRef.current) {
          canvasRef.current = document.createElement('canvas');
        }
        const canvas = canvasRef.current;
        const maxDim = 720;
        const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
        const w = Math.max(1, Math.round(video.videoWidth * scale));
        const h = Math.max(1, Math.round(video.videoHeight * scale));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h);
          const imageData = ctx.getImageData(0, 0, w, h);
          const code = jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' });
          if (code && code.data && scanningActiveRef.current) {
            const parsed = parsePapoQrPayload(code.data);
            if (parsed.raw) {
              scanningActiveRef.current = false;
              try {
                navigator.vibrate?.([70, 40, 70]);
              } catch {}
              stopScanner();
              onScan(parsed);
              onClose();
              return;
            }
          }
        }
      }
    }

    rafRef.current = requestAnimationFrame(scanFrameLoop);
  };

  const startScanner = async (facingOverride?: 'environment' | 'user') => {
    stopScanner();
    setCameraError(null);
    setIsStarting(true);
    try {
      const mode = facingOverride || cameraFacing;
      const { stream, torchSupported: hasTorch } = await openMobileCameraStream({
        facingMode: mode,
        idealWidth: 1280,
        idealHeight: 720,
      });
      streamRef.current = stream;
      setTorchSupported(hasTorch);
      await attachStreamToVideo(videoRef.current, stream);
      scanningActiveRef.current = true;
      lastScanCheckRef.current = 0;
      rafRef.current = requestAnimationFrame(scanFrameLoop);
    } catch (err) {
      setCameraError(formatCameraPermissionErrorSw(err));
    } finally {
      setIsStarting(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setManualInput('');
      startScanner(cameraFacing);
    } else {
      stopScanner();
    }
    return () => stopScanner();
  }, [isOpen, cameraFacing]);

  const handleToggleTorch = async () => {
    const next = !torchEnabled;
    const ok = await setVideoTorchEnabled(streamRef.current, next);
    if (ok) {
      setTorchEnabled(next);
    } else {
      toast.error('Tochi ya kamera haipatikani kwenye kamera hii.');
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualInput.trim();
    if (!cleaned) return;
    const parsed = parsePapoQrPayload(cleaned);
    stopScanner();
    onScan(parsed);
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[360] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.97 }}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#0b1120] border border-white/15 text-white p-4 sm:p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 flex items-center justify-center shrink-0">
                  <QrCode className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-white">{title}</h3>
                  <p className="text-[11px] text-neutral-400 leading-snug">{subtitle}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopScanner();
                  onClose();
                }}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-neutral-300 cursor-pointer shrink-0"
                aria-label="Funga"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Live Camera Feed */}
            <div className="relative w-full aspect-[4/3] rounded-2xl overflow-hidden bg-black border-2 border-cyan-500/40 flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`absolute inset-0 w-full h-full object-cover ${
                  cameraFacing === 'user' ? 'scale-x-[-1]' : ''
                }`}
              />

              {/* Scan Frame Guide */}
              {!cameraError && (
                <div className="relative z-10 w-44 h-44 sm:w-48 sm:h-48 rounded-2xl border-2 border-cyan-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] pointer-events-none flex items-center justify-center">
                  <div className="w-full h-0.5 bg-cyan-400/80 shadow-[0_0_12px_#22d3ee] animate-pulse" />
                </div>
              )}

              {/* Top Controls */}
              <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5">
                {torchSupported && cameraFacing === 'environment' && (
                  <button
                    type="button"
                    onClick={handleToggleTorch}
                    className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                      torchEnabled
                        ? 'bg-amber-400 text-neutral-950 border-amber-300'
                        : 'bg-black/75 border-white/15 text-amber-300'
                    }`}
                  >
                    <Flashlight className="w-3.5 h-3.5" />
                    <span>{torchEnabled ? 'ON' : 'Tochi'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCameraFacing((prev) => (prev === 'environment' ? 'user' : 'environment'))}
                  className="px-2.5 py-1.5 rounded-xl bg-black/75 border border-white/15 text-cyan-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <SwitchCamera className="w-3.5 h-3.5" />
                  <span>{cameraFacing === 'environment' ? 'Nyuma' : 'Mbele'}</span>
                </button>
              </div>

              {isStarting && (
                <div className="absolute inset-0 z-20 bg-black/70 flex flex-col items-center justify-center gap-2 text-xs text-cyan-300 font-bold">
                  <RefreshCw className="w-5 h-5 animate-spin" />
                  <span>Inawasha kamera...</span>
                </div>
              )}

              {cameraError && (
                <div className="absolute inset-0 z-20 bg-[#0b1120]/95 p-5 flex flex-col items-center justify-center text-center space-y-3">
                  <AlertCircle className="w-7 h-7 text-amber-400" />
                  <p className="text-xs text-amber-100 leading-relaxed">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => startScanner(cameraFacing)}
                    className="px-4 py-2 rounded-xl bg-cyan-500 text-neutral-950 font-black text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Jaribu Tena</span>
                  </button>
                </div>
              )}
            </div>

            {/* Manual Fallback Input */}
            <form onSubmit={handleManualSubmit} className="flex gap-2">
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder={manualPlaceholder}
                className="flex-1 min-w-0 bg-white/5 border border-white/15 rounded-xl px-3 py-2.5 text-xs font-mono text-white placeholder:text-neutral-500 focus:outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                disabled={!manualInput.trim()}
                className="px-3.5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-neutral-950 font-black text-xs flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Tumia</span>
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

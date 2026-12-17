export interface OpenCameraOptions {
  facingMode?: 'user' | 'environment';
  idealWidth?: number;
  idealHeight?: number;
}

export interface OpenedCameraResult {
  stream: MediaStream;
  torchSupported: boolean;
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isAppleMobile = /iPad|iPhone|iPod/i.test(ua);
  const isIpadOS =
    navigator.platform === 'MacIntel' && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1;
  return isAppleMobile || isIpadOS;
}

export function isSafariBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|Android/i.test(ua);
}

export function formatCameraPermissionErrorSw(err: unknown): string {
  const errorName = String((err as any)?.name || '');
  const ios = isIOSDevice();

  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Kamera inahitaji muunganisho salama (HTTPS). Fungua app kupitia anwani ya HTTPS.';
  }

  if (errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError' || errorName === 'SecurityError') {
    return ios
      ? 'Ruhusa ya kamera imezuiwa kwenye iPhone/iPad. Gusa "aA" au alama ya mipangilio kwenye Safari > Website Settings > Camera > Allow, kisha jaribu tena.'
      : 'Ruhusa ya kamera imezuiwa. Gusa alama ya kufuli/mipangilio karibu na anwani ya tovuti (URL) > Ruhusu Kamera (Allow), kisha ujaribu tena.';
  }

  if (errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError' || errorName === 'OverconstrainedError') {
    return 'Kamera iliyochaguliwa haikupatikana kwenye kifaa hiki. Jaribu kubadili kamera ya Mbele/Nyuma.';
  }

  if (errorName === 'NotReadableError' || errorName === 'TrackStartError') {
    return 'Kamera inatumiwa na app nyingine kwa sasa. Funga app nyingine zinazotumia kamera kisha ujaribu tena.';
  }

  return ios
    ? 'Imeshindikana kufungua kamera kwenye Safari. Hakikisha Kamera imeruhusiwa na unatumia HTTPS.'
    : 'Kamera haikuweza kufunguka. Hakikisha ruhusa ya kamera imewashwa kwenye kivinjari chako.';
}

export function checkVideoTorchSupport(stream: MediaStream | null): boolean {
  if (!stream) return false;
  try {
    const track = stream.getVideoTracks()[0];
    if (!track || typeof track.getCapabilities !== 'function') return false;
    const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
    return Boolean(caps && caps.torch);
  } catch {
    return false;
  }
}

export async function setVideoTorchEnabled(stream: MediaStream | null, enabled: boolean): Promise<boolean> {
  if (!stream) return false;
  try {
    const track = stream.getVideoTracks()[0];
    if (!track || typeof track.applyConstraints !== 'function') return false;
    await track.applyConstraints({
      advanced: [{ torch: enabled } as MediaTrackConstraintSet & { torch: boolean }],
    });
    return true;
  } catch {
    return false;
  }
}

export async function openMobileCameraStream(options: OpenCameraOptions = {}): Promise<OpenedCameraResult> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Kivinjari hiki hakitumii kamera ya moja kwa moja (getUserMedia).');
  }

  const facingMode = options.facingMode || 'user';
  const idealWidth = options.idealWidth || 640;
  const idealHeight = options.idealHeight || 640;

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: facingMode },
        width: { ideal: idealWidth },
        height: { ideal: idealHeight },
      },
      audio: false,
    });
  } catch {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode },
        audio: false,
      });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
    }
  }

  return {
    stream,
    torchSupported: checkVideoTorchSupport(stream),
  };
}

export async function attachStreamToVideo(videoEl: HTMLVideoElement | null, stream: MediaStream): Promise<void> {
  if (!videoEl) return;
  try {
    videoEl.setAttribute('autoplay', '');
    videoEl.setAttribute('playsinline', 'true');
    videoEl.setAttribute('webkit-playsinline', 'true');
    videoEl.autoplay = true;
    videoEl.muted = true;
    videoEl.playsInline = true;
    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }
    if (videoEl.readyState < 1) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          videoEl.removeEventListener('loadedmetadata', done);
          videoEl.removeEventListener('canplay', done);
          resolve();
        };
        videoEl.addEventListener('loadedmetadata', done, { once: true });
        videoEl.addEventListener('canplay', done, { once: true });
        setTimeout(done, 1500);
      });
    }
    await videoEl.play().catch(() => {});
  } catch {
    // Ignore autoplay timing issues
  }
}

export function stopMediaStream(stream: MediaStream | null, videoEl?: HTMLVideoElement | null): void {
  if (stream) {
    try {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
    } catch {}
  }
  if (videoEl) {
    try {
      const existing = videoEl.srcObject as MediaStream | null;
      if (existing && typeof existing.getTracks === 'function') {
        existing.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
      }
      videoEl.srcObject = null;
    } catch {}
  }
}

export type HeroSoundKind = 'tap' | 'success' | 'error' | 'wake' | 'alert' | 'celebrate';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function scheduleTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  delaySec: number,
  durationSec: number,
  volume = 0.08,
  type: OscillatorType = 'sine'
) {
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playHeroSound(kind: HeroSoundKind, muted = false) {
  if (muted || typeof window === 'undefined') return;
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    const ctx = getAudioContext();
    if (!ctx) return;

    switch (kind) {
      case 'tap':
        scheduleTone(ctx, 560, 840, 0, 0.075, 0.06, 'sine');
        break;
      case 'wake':
        scheduleTone(ctx, 440, 660, 0, 0.11, 0.06, 'triangle');
        scheduleTone(ctx, 660, 880, 0.08, 0.12, 0.055, 'sine');
        break;
      case 'alert':
        scheduleTone(ctx, 740, 740, 0, 0.1, 0.07, 'sine');
        scheduleTone(ctx, 988, 988, 0.11, 0.16, 0.075, 'sine');
        break;
      case 'success':
        scheduleTone(ctx, 523.25, 523.25, 0, 0.11, 0.075, 'triangle');
        scheduleTone(ctx, 659.25, 659.25, 0.09, 0.12, 0.075, 'triangle');
        scheduleTone(ctx, 783.99, 783.99, 0.18, 0.22, 0.085, 'sine');
        break;
      case 'celebrate':
        scheduleTone(ctx, 523.25, 523.25, 0, 0.09, 0.07, 'triangle');
        scheduleTone(ctx, 659.25, 659.25, 0.08, 0.09, 0.07, 'triangle');
        scheduleTone(ctx, 783.99, 783.99, 0.16, 0.1, 0.08, 'triangle');
        scheduleTone(ctx, 1046.5, 1046.5, 0.25, 0.26, 0.09, 'sine');
        break;
      case 'error':
        scheduleTone(ctx, 340, 290, 0, 0.14, 0.075, 'triangle');
        scheduleTone(ctx, 260, 200, 0.14, 0.2, 0.07, 'triangle');
        break;
    }
  } catch {
    // Ignore autoplay / AudioContext restrictions gracefully
  }
}

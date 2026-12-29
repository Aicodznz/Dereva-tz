import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getAuthHeaders } from '../../lib/authHeaders';
import { playHeroSound } from '../../utils/heroSoundEffects';
import { detectSpeechLang } from '../../lib/voiceRoleActions';
import type { AIRole } from './mayaHelpers';
import { normalizeSwahiliTranscript } from './heroSmartActions';

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event?: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

export function sanitizeSpeechText(text: string): string {
  return text
    .replace(/[*_#`~]/g, '')
    .replace(
      /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio'));
    reader.readAsDataURL(blob);
  });
}

interface UseMayaVoiceOptions {
  activeRole: AIRole;
  userId?: string;
  autoVoiceEnabledRef: React.MutableRefObject<boolean>;
  onTranscriptChange: (text: string) => void;
  onFinalTranscript: (text: string) => void;
  onVoiceError?: (message: string) => void;
}

export function useMayaVoice({
  activeRole,
  userId,
  autoVoiceEnabledRef,
  onTranscriptChange,
  onFinalTranscript,
  onVoiceError,
}: UseMayaVoiceOptions) {
  const [currentlySpeakingId, setCurrentlySpeakingId] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState('');

  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsAudioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const speakFinishedCbRef = useRef<(() => void) | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const vadRafRef = useRef<number | null>(null);
  const maxRecordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const cancelRecordingRef = useRef(false);
  const isListeningRef = useRef(false);
  const latestTranscriptRef = useRef('');
  const preferredLangRef = useRef<'sw-TZ' | 'sw-KE'>('sw-TZ');
  const currentlySpeakingIdRef = useRef<string | null>(null);
  const activeRoleRef = useRef(activeRole);
  const userIdRef = useRef(userId);
  const onTranscriptChangeRef = useRef(onTranscriptChange);
  const onFinalTranscriptRef = useRef(onFinalTranscript);
  const onVoiceErrorRef = useRef(onVoiceError);

  currentlySpeakingIdRef.current = currentlySpeakingId;
  activeRoleRef.current = activeRole;
  userIdRef.current = userId;
  isListeningRef.current = isListening;
  onTranscriptChangeRef.current = onTranscriptChange;
  onFinalTranscriptRef.current = onFinalTranscript;
  onVoiceErrorRef.current = onVoiceError;

  const cleanupRecorderResources = useCallback(() => {
    if (vadRafRef.current !== null) {
      cancelAnimationFrame(vadRafRef.current);
      vadRafRef.current = null;
    }
    if (maxRecordTimerRef.current) {
      clearTimeout(maxRecordTimerRef.current);
      maxRecordTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {
        // Ignore AudioContext close errors
      }
      audioCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const stopListening = useCallback(
    (cancel = false) => {
      cancelRecordingRef.current = cancel;
      if (recognitionRef.current) {
        try {
          if (cancel && recognitionRef.current.abort) {
            recognitionRef.current.abort();
          } else {
            recognitionRef.current.stop();
          }
        } catch {
          // Ignore recognition stop errors
        }
        if (cancel) {
          recognitionRef.current = null;
          latestTranscriptRef.current = '';
        }
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore recorder stop errors
        }
      } else if (cancel) {
        cleanupRecorderResources();
      }
      if (cancel && transcribeAbortRef.current) {
        transcribeAbortRef.current.abort();
        transcribeAbortRef.current = null;
        setIsTranscribing(false);
      }
      setIsListening(false);
      if (cancel) {
        setMicLevel(0);
        setLiveTranscript('');
      }
    },
    [cleanupRecorderResources]
  );

  const stopAllSpeech = useCallback(
    (fireCallback = false) => {
      const cb = fireCallback ? speakFinishedCbRef.current : null;
      speakFinishedCbRef.current = null;

      if (ttsAbortRef.current) {
        ttsAbortRef.current.abort();
        ttsAbortRef.current = null;
      }
      if (ttsAudioRef.current) {
        try {
          ttsAudioRef.current.onended = null;
          ttsAudioRef.current.onerror = null;
          ttsAudioRef.current.pause();
          ttsAudioRef.current.src = '';
        } catch {
          // Ignore media teardown errors
        }
        ttsAudioRef.current = null;
      }
      if (ttsAudioUrlRef.current) {
        try {
          URL.revokeObjectURL(ttsAudioUrlRef.current);
        } catch {
          // Ignore URL revoke errors
        }
        ttsAudioUrlRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setCurrentlySpeakingId(null);
      if (cb) {
        setTimeout(cb, 60);
      }
    },
    []
  );

  const speakWithBrowserFallback = useCallback(
    (cleanText: string, msgId: string, onFinished?: () => void) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setCurrentlySpeakingId(null);
        speakFinishedCbRef.current = null;
        if (onFinished) onFinished();
        return;
      }

      const utterance = new SpeechSynthesisUtterance(cleanText);
      const targetLang = detectSpeechLang(cleanText);
      utterance.pitch = activeRoleRef.current === 'dereva' ? 0.95 : 1.05;
      utterance.rate = 0.98;

      const voices = window.speechSynthesis.getVoices() || [];
      const matchedVoice =
        targetLang === 'en-US'
          ? voices.find((v) => v.lang.toLowerCase().startsWith('en-tz')) ||
            voices.find((v) => v.lang.toLowerCase().startsWith('en-ke')) ||
            voices.find((v) => v.lang.toLowerCase().startsWith('en-gb') || v.lang.toLowerCase().startsWith('en'))
          : voices.find((v) => v.lang.toLowerCase() === 'sw-tz') ||
            voices.find((v) => v.lang.toLowerCase().startsWith('sw-tz')) ||
            voices.find((v) => v.lang.toLowerCase().startsWith('sw-ke')) ||
            voices.find((v) => v.lang.toLowerCase().startsWith('sw'));
      const chosenVoice =
        matchedVoice ||
        voices.find((v) => {
          const name = v.name.toLowerCase();
          const lang = v.lang.toLowerCase();
          return (
            (lang.includes('sw') || lang.includes('en')) &&
            (name.includes('female') ||
              name.includes('zira') ||
              name.includes('samantha') ||
              name.includes('natural'))
          );
        }) ||
        voices[0];

      if (chosenVoice) {
        utterance.voice = chosenVoice;
        utterance.lang = chosenVoice.lang || targetLang;
      } else {
        utterance.lang = targetLang;
      }

      const finish = () => {
        setCurrentlySpeakingId(null);
        const cb = speakFinishedCbRef.current;
        speakFinishedCbRef.current = null;
        if (cb) setTimeout(cb, 80);
      };

      utterance.onstart = () => setCurrentlySpeakingId(msgId);
      utterance.onend = finish;
      utterance.onerror = finish;

      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        finish();
      }
    },
    []
  );

  const speakText = useCallback(
    async (text: string, msgId: string, onFinished?: () => void) => {
      const wasSpeakingSame = currentlySpeakingIdRef.current === msgId && !onFinished;
      stopAllSpeech(false);
      if (wasSpeakingSame) return;

      const cleanText = sanitizeSpeechText(text);
      if (!cleanText) {
        if (onFinished) onFinished();
        return;
      }

      speakFinishedCbRef.current = onFinished || null;

      if (navigator.onLine && userIdRef.current && cleanText.length <= 420) {
        const abortCtrl = new AbortController();
        ttsAbortRef.current = abortCtrl;
        setCurrentlySpeakingId(msgId);
        // Fast timeout so slow cloud TTS falls back immediately to crisp browser speech instead of hanging.
        const ttsTimeout = setTimeout(() => {
          try {
            abortCtrl.abort();
          } catch {
            // Ignore abort error
          }
        }, 3200);

        try {
          const res = await fetch('/api/maya/tts', {
            method: 'POST',
            headers: await getAuthHeaders(),
            body: JSON.stringify({
              text: cleanText,
              role: activeRoleRef.current,
              lang: detectSpeechLang(cleanText),
            }),
            signal: abortCtrl.signal,
          });
          clearTimeout(ttsTimeout);

          if (abortCtrl.signal.aborted) {
            if (ttsAbortRef.current === abortCtrl) {
              speakWithBrowserFallback(cleanText, msgId, speakFinishedCbRef.current || undefined);
            }
            return;
          }

          if (res.ok) {
            const data = await res.json();
            if (data?.audioBase64) {
              const binary = atob(data.audioBase64);
              const bytes = new Uint8Array(binary.length);
              for (let i = 0; i < binary.length; i++) {
                bytes[i] = binary.charCodeAt(i);
              }
              const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
              const url = URL.createObjectURL(blob);
              ttsAudioUrlRef.current = url;
              const audio = new Audio(url);
              ttsAudioRef.current = audio;

              audio.onended = () => {
                if (ttsAudioRef.current === audio) stopAllSpeech(true);
              };
              audio.onerror = () => {
                if (ttsAudioRef.current === audio) {
                  const cb = speakFinishedCbRef.current;
                  stopAllSpeech(false);
                  speakFinishedCbRef.current = cb;
                  speakWithBrowserFallback(cleanText, msgId, cb || undefined);
                }
              };

              await audio.play();
              return;
            }
          }
        } catch (err: unknown) {
          clearTimeout(ttsTimeout);
          if (err instanceof Error && err.name === 'AbortError' && ttsAbortRef.current !== abortCtrl) {
            return;
          }
        }
      }

      const cb = speakFinishedCbRef.current;
      speakWithBrowserFallback(cleanText, msgId, cb || undefined);
    },
    [stopAllSpeech, speakWithBrowserFallback]
  );

  const transcribeRecordedBlob = useCallback(async (blob: Blob) => {
    if (blob.size < 400) {
      setIsTranscribing(false);
      return;
    }
    if (!navigator.onLine) {
      const msg = 'Hauna mtandao wa kutafsiri sauti kwa sasa.';
      toast.error(msg);
      onVoiceErrorRef.current?.(msg);
      return;
    }
    if (!userIdRef.current) {
      const msg = 'Tafadhali ingia kwenye akaunti yako kwanza ili kutumia sauti.';
      toast.error(msg);
      onVoiceErrorRef.current?.(msg);
      return;
    }

    const ctrl = new AbortController();
    transcribeAbortRef.current = ctrl;
    setIsTranscribing(true);

    try {
      const audioBase64 = await blobToBase64(blob);
      const res = await fetch('/api/maya/transcribe', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          audioBase64,
          mimeType: blob.type || 'audio/webm',
        }),
        signal: ctrl.signal,
      });

      if (ctrl.signal.aborted) return;
      const data = await res.json().catch(() => ({}));
      setIsTranscribing(false);

      if (!res.ok) {
        const msg = data?.error || 'Imeshindikana kutambua sauti yako.';
        toast.error(msg);
        onVoiceErrorRef.current?.(msg);
        return;
      }

      const transcript = normalizeSwahiliTranscript(String(data?.transcript || ''));
      if (!transcript) {
        const msg = 'Sikusikia vizuri — gusa mic na sema tena.';
        onVoiceErrorRef.current?.(msg);
        return;
      }

      setLiveTranscript(transcript);
      onTranscriptChangeRef.current(transcript);
      onFinalTranscriptRef.current(transcript);
    } catch (err: unknown) {
      setIsTranscribing(false);
      if (err instanceof Error && err.name === 'AbortError') return;
      const msg = 'Hitilafu ya mtandao wakati wa kusoma sauti.';
      toast.error(msg);
      onVoiceErrorRef.current?.(msg);
    }
  }, []);

  const startMediaRecorderListening = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      const msg = 'Kifaa hiki hakiungi mkono maikrofoni.';
      toast.error(msg);
      onVoiceErrorRef.current?.(msg);
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;
      recordedChunksRef.current = [];
      cancelRecordingRef.current = false;

      const mimeType = pickSupportedAudioMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const wasCancelled = cancelRecordingRef.current;
        const chunks = recordedChunksRef.current;
        const chosenType = recorder.mimeType || mimeType || 'audio/webm';
        recordedChunksRef.current = [];
        mediaRecorderRef.current = null;
        cleanupRecorderResources();
        setIsListening(false);
        toast.dismiss('maya-mic');

        if (!wasCancelled && chunks.length > 0) {
          const audioBlob = new Blob(chunks, { type: chosenType });
          void transcribeRecordedBlob(audioBlob);
        }
      };

      recorder.start(250);
      setIsListening(true);
      setLiveTranscript('');
      playHeroSound('wake', !autoVoiceEnabledRef.current);
      toast.info('🎙️ Anasikiliza sauti yako...', { id: 'maya-mic' });

      // Live audio level meter + hands-free silence detection (VAD)
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);

        const data = new Uint8Array(analyser.frequencyBinCount);
        const startTime = performance.now();
        let hasSpoken = false;
        let lastSpeechAt = startTime;

        const tick = () => {
          if (!mediaRecorderRef.current || mediaRecorderRef.current.state !== 'recording') return;
          analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i++) {
            const norm = (data[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / data.length);
          const scaled = Math.min(1, rms * 5.2);
          setMicLevel(scaled);

          const now = performance.now();
          if (rms > 0.032) {
            hasSpoken = true;
            lastSpeechAt = now;
          }
          // Stop quickly ~0.72s after speech ends, or 5s of pure silence for snappy replies
          if ((hasSpoken && now - lastSpeechAt > 720) || (!hasSpoken && now - startTime > 5000)) {
            if (mediaRecorderRef.current.state === 'recording') {
              mediaRecorderRef.current.stop();
              return;
            }
          }
          vadRafRef.current = requestAnimationFrame(tick);
        };
        vadRafRef.current = requestAnimationFrame(tick);
      }

      // Hard safety cap of 12 seconds per turn
      maxRecordTimerRef.current = setTimeout(() => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 12000);

      return true;
    } catch (err: unknown) {
      cleanupRecorderResources();
      setIsListening(false);
      const isDenied =
        err instanceof Error &&
        (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
      const msg = isDenied
        ? 'Ruhusu maikrofoni kwenye kivinjari ili uongee na Papo Hero.'
        : 'Imeshindikana kufungua maikrofoni.';
      toast.error(msg);
      onVoiceErrorRef.current?.(msg);
      return false;
    }
  }, [autoVoiceEnabledRef, cleanupRecorderResources, transcribeRecordedBlob]);

  const startListening = useCallback(
    (preferCloudTranscribe = false) => {
      // Interrupt any active playback so user can speak naturally
      stopAllSpeech(false);
      if (isListeningRef.current) return;

      // Prefer instant zero-upload streaming SpeechRecognition FIRST when available on mobile Chrome/Safari,
      // and automatically fall back to MediaRecorder + Gemini 3.5 Transcribe only when forced or unsupported.
      if (
        preferCloudTranscribe &&
        typeof navigator !== 'undefined' &&
        Boolean(navigator.mediaDevices?.getUserMedia) &&
        typeof MediaRecorder !== 'undefined'
      ) {
        void startMediaRecorderListening();
        return;
      }

      const win = window as unknown as {
        SpeechRecognition?: SpeechRecognitionConstructor;
        webkitSpeechRecognition?: SpeechRecognitionConstructor;
      };
      const SpeechRecognition = win.SpeechRecognition || win.webkitSpeechRecognition;

      if (!SpeechRecognition) {
        void startMediaRecorderListening();
        return;
      }

      try {
        const recognition = new SpeechRecognition();
        recognitionRef.current = recognition;
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang = preferredLangRef.current;
        latestTranscriptRef.current = '';
        cancelRecordingRef.current = false;

        recognition.onstart = () => {
          setIsListening(true);
          setLiveTranscript('');
          playHeroSound('wake', !autoVoiceEnabledRef.current);
          toast.info('🎙️ Papo Hero anasikiliza kwa Kiswahili...', { id: 'maya-mic' });
        };

        recognition.onresult = (event: SpeechRecognitionEventLike) => {
          const transcriptText = Array.from(event.results)
            .map((result) => result[0]?.transcript || '')
            .join('');
          const normalized = normalizeSwahiliTranscript(transcriptText);
          latestTranscriptRef.current = normalized;
          setLiveTranscript(normalized);
          onTranscriptChangeRef.current(normalized);
        };

        recognition.onerror = (ev) => {
          setIsListening(false);
          toast.dismiss('maya-mic');
          recognitionRef.current = null;
          const code = ev?.error || '';
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            const msg = 'Ruhusu maikrofoni kwenye kivinjari ili uongee na Papo Hero.';
            toast.error(msg);
            onVoiceErrorRef.current?.(msg);
          } else if (code === 'audio-capture') {
            const msg = 'Hakuna maikrofoni iliyopatikana kwenye kifaa hiki.';
            toast.error(msg);
            onVoiceErrorRef.current?.(msg);
          } else if (code === 'no-speech') {
            const msg = 'Sikusikia sauti — jaribu kusema karibu na mic.';
            onVoiceErrorRef.current?.(msg);
          } else if (code === 'language-not-supported') {
            if (preferredLangRef.current === 'sw-TZ') {
              preferredLangRef.current = 'sw-KE';
              latestTranscriptRef.current = '';
              setTimeout(() => startListening(false), 60);
              return;
            }
            void startMediaRecorderListening();
          } else if (code === 'network') {
            if (navigator.onLine) {
              void startMediaRecorderListening();
            } else {
              const msg = 'Uko nje ya mtandao — andika amri fupi kama "Ita boda" au "Salio".';
              onVoiceErrorRef.current?.(msg);
            }
          }
          latestTranscriptRef.current = '';
        };

        recognition.onend = () => {
          setIsListening(false);
          toast.dismiss('maya-mic');
          recognitionRef.current = null;
          if (cancelRecordingRef.current) {
            latestTranscriptRef.current = '';
            return;
          }
          const finalTranscript = normalizeSwahiliTranscript(latestTranscriptRef.current);
          latestTranscriptRef.current = '';
          if (finalTranscript) {
            setTimeout(() => onFinalTranscriptRef.current(finalTranscript), 80);
          }
        };

        recognition.start();
      } catch {
        setIsListening(false);
        void startMediaRecorderListening();
      }
    },
    [autoVoiceEnabledRef, startMediaRecorderListening, stopAllSpeech]
  );

  const bargeInAndListen = useCallback(() => {
    stopAllSpeech(false);
    setTimeout(() => {
      startListening(false);
    }, 60);
  }, [startListening, stopAllSpeech]);

  const toggleListening = useCallback(() => {
    if (currentlySpeakingId) {
      bargeInAndListen();
      return;
    }
    if (isListeningRef.current) {
      stopListening(false);
    } else {
      startListening(false);
    }
  }, [bargeInAndListen, currentlySpeakingId, startListening, stopListening]);

  useEffect(() => {
    return () => {
      stopAllSpeech(false);
      stopListening(true);
    };
  }, [stopAllSpeech, stopListening]);

  return {
    currentlySpeakingId,
    isListening,
    isTranscribing,
    micLevel,
    liveTranscript,
    setLiveTranscript,
    stopAllSpeech,
    startListening,
    stopListening,
    speakText,
    bargeInAndListen,
    toggleListening,
  };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getAuthHeaders } from '../../lib/authHeaders';
import { playHeroSound } from '../../utils/heroSoundEffects';
import type { AIRole } from './mayaHelpers';

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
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

interface UseMayaVoiceOptions {
  activeRole: AIRole;
  userId?: string;
  autoVoiceEnabledRef: React.MutableRefObject<boolean>;
  onTranscriptChange: (text: string) => void;
  onFinalTranscript: (text: string) => void;
}

export function useMayaVoice({
  activeRole,
  userId,
  autoVoiceEnabledRef,
  onTranscriptChange,
  onFinalTranscript,
}: UseMayaVoiceOptions) {
  const [currentlySpeakingId, setCurrentlySpeakingId] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);

  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsAudioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const latestTranscriptRef = useRef('');
  const currentlySpeakingIdRef = useRef<string | null>(null);
  const activeRoleRef = useRef(activeRole);
  const userIdRef = useRef(userId);
  const onTranscriptChangeRef = useRef(onTranscriptChange);
  const onFinalTranscriptRef = useRef(onFinalTranscript);

  currentlySpeakingIdRef.current = currentlySpeakingId;
  activeRoleRef.current = activeRole;
  userIdRef.current = userId;
  onTranscriptChangeRef.current = onTranscriptChange;
  onFinalTranscriptRef.current = onFinalTranscript;

  const stopAllSpeech = useCallback(() => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (ttsAudioRef.current) {
      try {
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
  }, []);

  const speakWithBrowserFallback = useCallback((cleanText: string, msgId: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setCurrentlySpeakingId(null);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.pitch = activeRoleRef.current === 'dereva' ? 0.95 : 1.05;
    utterance.rate = 0.96;

    const voices = window.speechSynthesis.getVoices();
    const swVoice = voices.find(
      (v) => v.lang.startsWith('sw') || v.lang.includes('sw-TZ') || v.lang.includes('sw-KE')
    );
    const chosenVoice =
      swVoice ||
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
      utterance.lang = chosenVoice.lang || 'sw-TZ';
    } else {
      utterance.lang = 'sw-TZ';
    }

    utterance.onstart = () => setCurrentlySpeakingId(msgId);
    utterance.onend = () => setCurrentlySpeakingId(null);
    utterance.onerror = () => setCurrentlySpeakingId(null);

    window.speechSynthesis.speak(utterance);
  }, []);

  const speakText = useCallback(
    async (text: string, msgId: string) => {
      const wasSpeakingSame = currentlySpeakingIdRef.current === msgId;
      stopAllSpeech();
      if (wasSpeakingSame) return;

      const cleanText = sanitizeSpeechText(text);
      if (!cleanText) return;

      if (navigator.onLine && userIdRef.current && cleanText.length <= 800) {
        const abortCtrl = new AbortController();
        ttsAbortRef.current = abortCtrl;
        setCurrentlySpeakingId(msgId);

        try {
          const res = await fetch('/api/maya/tts', {
            method: 'POST',
            headers: await getAuthHeaders(),
            body: JSON.stringify({ text: cleanText, role: activeRoleRef.current }),
            signal: abortCtrl.signal,
          });

          if (abortCtrl.signal.aborted) return;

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
                if (ttsAudioRef.current === audio) stopAllSpeech();
              };
              audio.onerror = () => {
                if (ttsAudioRef.current === audio) {
                  stopAllSpeech();
                  speakWithBrowserFallback(cleanText, msgId);
                }
              };

              await audio.play();
              return;
            }
          }
        } catch (err: unknown) {
          if (err instanceof Error && err.name === 'AbortError') return;
        }
      }

      speakWithBrowserFallback(cleanText, msgId);
    },
    [stopAllSpeech, speakWithBrowserFallback]
  );

  const toggleListening = useCallback(() => {
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const SpeechRecognition = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      toast.error('Kivinjari chako hakiungi mkono utambuzi wa sauti.');
      return;
    }

    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = 'sw-TZ';
      latestTranscriptRef.current = '';

      recognition.onstart = () => {
        setIsListening(true);
        playHeroSound('wake', !autoVoiceEnabledRef.current);
        toast.info('🎙️ AI anasikiliza sauti yako kwa Kiswahili...', { id: 'maya-mic' });
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        const transcriptText = Array.from(event.results)
          .map((result) => result[0]?.transcript || '')
          .join('');
        latestTranscriptRef.current = transcriptText;
        onTranscriptChangeRef.current(transcriptText);
      };

      recognition.onerror = () => {
        setIsListening(false);
        latestTranscriptRef.current = '';
        toast.dismiss('maya-mic');
      };

      recognition.onend = () => {
        setIsListening(false);
        toast.dismiss('maya-mic');
        const finalTranscript = latestTranscriptRef.current.trim();
        latestTranscriptRef.current = '';
        if (finalTranscript) {
          setTimeout(() => onFinalTranscriptRef.current(finalTranscript), 80);
        }
      };

      recognition.start();
    } catch (err) {
      console.error('Mic error:', err);
      setIsListening(false);
    }
  }, [isListening, autoVoiceEnabledRef]);

  useEffect(() => {
    return () => {
      stopAllSpeech();
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore teardown errors
      }
    };
  }, [stopAllSpeech]);

  return {
    currentlySpeakingId,
    isListening,
    stopAllSpeech,
    speakText,
    toggleListening,
  };
}

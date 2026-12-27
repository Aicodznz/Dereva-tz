import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import PapoHeroMascot from '../PapoHeroMascot';
import type { HeroMood } from '../../lib/heroMascotEvents';
import type { AIRole } from './mayaHelpers';

export interface VoicePendingConfirmation {
  msgId: string;
  type: 'payment' | 'booking' | 'food';
  title: string;
  details: Record<string, unknown>;
}

interface PapoVoiceOverlayProps {
  isOpen: boolean;
  role: AIRole | 'wakala';
  mood: HeroMood;
  isListening: boolean;
  isTranscribing: boolean;
  isThinking: boolean;
  isSpeaking: boolean;
  micLevel: number;
  autoListen: boolean;
  onToggleAutoListen: () => void;
  userTranscript: string;
  assistantReply: string;
  actionLabel: string | null;
  errorMessage: string | null;
  pendingConfirmation: VoicePendingConfirmation | null;
  onConfirmPending: (confirmed: boolean) => void;
  onMicPress: () => void;
  onQuickPrompt: (prompt: string) => void;
  onSwitchToChat: () => void;
  onClose: () => void;
  isNightMode: boolean;
}

const VOICE_QUICK_HINTS = [
  'Ita boda kwenda Kariakoo',
  'Angalia salio langu',
  'Fungua PapoFood',
  'Fungua oda zangu',
];

export const PapoVoiceOverlay: React.FC<PapoVoiceOverlayProps> = ({
  isOpen,
  role,
  mood,
  isListening,
  isTranscribing,
  isThinking,
  isSpeaking,
  micLevel,
  autoListen,
  onToggleAutoListen,
  userTranscript,
  assistantReply,
  actionLabel,
  errorMessage,
  pendingConfirmation,
  onConfirmPending,
  onMicPress,
  onQuickPrompt,
  onSwitchToChat,
  onClose,
  isNightMode,
}) => {
  const statusText = isListening
    ? 'Anasikiliza...'
    : isTranscribing
    ? 'Anaelewa sauti yako...'
    : isThinking
    ? 'Anafikiria...'
    : isSpeaking
    ? 'Anakujibu...'
    : 'Tayari — gusa mic kuongea';

  const statusColor = isListening
    ? 'text-emerald-300 border-emerald-400/40 bg-emerald-500/15'
    : isTranscribing || isThinking
    ? 'text-amber-300 border-amber-400/40 bg-amber-500/15'
    : isSpeaking
    ? 'text-cyan-300 border-cyan-400/40 bg-cyan-500/15'
    : 'text-white/80 border-white/15 bg-white/10';

  const ringColor = isListening
    ? 'border-emerald-400/45'
    : isSpeaking
    ? 'border-cyan-400/50'
    : isThinking || isTranscribing
    ? 'border-amber-400/45'
    : 'border-white/15';

  const activeScale = isListening ? 1 + micLevel * 0.34 : isSpeaking ? 1.08 : 1;

  const effectiveVoiceMood: HeroMood = isSpeaking
    ? 'talking'
    : isThinking || isTranscribing
    ? 'thinking'
    : mood;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="papo-voice-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[1000010] flex flex-col justify-between bg-[#070B16]/94 backdrop-blur-xl text-white px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.75rem,env(safe-area-inset-bottom))]"
          role="dialog"
          aria-modal="true"
          aria-label="Maongezi ya Sauti na Papo Hero"
        >
          {/* Top Bar */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onToggleAutoListen}
              className={`min-h-[40px] px-3 py-1.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                autoListen
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/15 bg-white/5 text-white/70'
              }`}
              aria-pressed={autoListen}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${autoListen ? 'text-emerald-300' : 'text-white/50'}`} />
              <span>{autoListen ? 'Endelea Kusikiliza: Imewashwa' : 'Gusa Kila Zamu'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Funga sauti"
            >
              <X className="w-5 h-5 text-white/90" />
            </button>
          </div>

          {/* Center Mascot Stage */}
          <div className="flex flex-col items-center justify-center gap-4 my-auto py-2">
            {/* Live Status Label */}
            <div
              className={`px-3.5 py-1.5 rounded-full border text-xs font-bold tracking-wide flex items-center gap-2 ${statusColor}`}
            >
              {isTranscribing || isThinking ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isSpeaking ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : isListening ? (
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              )}
              <span>{statusText}</span>
            </div>

            {/* Reactive Halo Rings + 3D Papo Hero */}
            <div className="relative flex items-center justify-center w-[210px] h-[210px]">
              <motion.div
                animate={{
                  scale: activeScale * 1.12,
                  opacity: isListening || isSpeaking ? 0.45 : 0.16,
                }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                className={`absolute inset-0 rounded-full border-2 ${ringColor}`}
              />
              <motion.div
                animate={{
                  scale: activeScale,
                  opacity: isListening || isSpeaking ? 0.72 : 0.28,
                }}
                transition={{ duration: 0.12, ease: 'easeOut' }}
                className={`absolute inset-4 rounded-full border-2 ${ringColor} bg-gradient-to-b from-cyan-500/10 to-orange-500/10`}
              />
              <div className="relative z-10 flex items-center justify-center">
                <PapoHeroMascot
                  role={role}
                  mood={effectiveVoiceMood}
                  size={122}
                  animate
                  isSpeaking={isSpeaking}
                  heroPose={
                    isListening
                      ? 'wave'
                      : isThinking || isTranscribing
                      ? 'think'
                      : isSpeaking
                      ? null
                      : 'sit_ledge'
                  }
                  isNightMode={isNightMode}
                />
              </div>
            </div>

            {/* Action Execution Badge */}
            {actionLabel && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="px-3.5 py-2 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-100 text-xs font-semibold flex items-center gap-2 max-w-xs text-center"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>{actionLabel}</span>
              </motion.div>
            )}

            {/* Live Transcript & Reply */}
            <div className="w-full max-w-sm space-y-2.5 text-center min-h-[76px] px-2">
              {userTranscript && (
                <p className="text-sm font-medium text-white/75 line-clamp-2">
                  “{userTranscript}”
                </p>
              )}
              {assistantReply ? (
                <p className="text-base font-semibold leading-snug text-white line-clamp-4">
                  {assistantReply.replace(/[*_#`~]/g, '')}
                </p>
              ) : errorMessage ? (
                <p className="text-sm font-medium text-amber-300">{errorMessage}</p>
              ) : (
                <p className="text-sm text-white/60">
                  Sema unachotaka — mfano: “Ita boda”, “Angalia salio”, au “Fungua PapoFood”.
                </p>
              )}
            </div>

            {/* Inline Confirmation for Payments / Emergency Dispatch */}
            {pendingConfirmation && (
              <div className="w-full max-w-xs rounded-2xl bg-[#131C31] border border-amber-400/45 p-3.5 space-y-2.5 shadow-xl">
                <p className="text-xs font-bold text-amber-300 text-center">
                  {pendingConfirmation.title}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onConfirmPending(false)}
                    className="flex-1 min-h-[42px] rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                  >
                    Ghairi
                  </button>
                  <button
                    type="button"
                    onClick={() => onConfirmPending(true)}
                    className="flex-1 min-h-[42px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#042419] text-xs font-bold cursor-pointer"
                  >
                    Thibitisha
                  </button>
                </div>
              </div>
            )}

            {/* Starter Voice Chips when Idle */}
            {!userTranscript && !assistantReply && !pendingConfirmation && (
              <div className="flex flex-wrap items-center justify-center gap-2 max-w-sm pt-1">
                {VOICE_QUICK_HINTS.map((hint) => (
                  <button
                    key={hint}
                    type="button"
                    onClick={() => onQuickPrompt(hint)}
                    className="min-h-[36px] px-3 py-1.5 rounded-full bg-white/8 hover:bg-white/16 border border-white/15 text-xs font-medium text-white/85 transition-colors cursor-pointer"
                  >
                    {hint}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Bottom Voice Controls */}
          <div className="flex items-center justify-center gap-6 pt-2">
            <button
              type="button"
              onClick={onSwitchToChat}
              className="w-14 h-14 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer"
              aria-label="Fungua maandishi"
              title="Andika ujumbe"
            >
              <MessageSquare className="w-5 h-5 text-white/90" />
            </button>

            <button
              type="button"
              onClick={onMicPress}
              aria-label={isListening ? 'Acha kusikiliza' : 'Anza kuongea'}
              className={`relative w-20 h-20 rounded-full flex items-center justify-center shadow-2xl transition-transform active:scale-95 cursor-pointer ${
                isListening
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-[#052418] shadow-emerald-500/40'
                  : isSpeaking
                  ? 'bg-cyan-500 hover:bg-cyan-400 text-[#042029] shadow-cyan-500/40'
                  : 'bg-gradient-to-br from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-white shadow-orange-500/40'
              }`}
            >
              {isListening && (
                <motion.span
                  animate={{ scale: 1.05 + micLevel * 0.45, opacity: 0.45 }}
                  transition={{ duration: 0.1 }}
                  className="absolute inset-0 rounded-full bg-emerald-400 -z-10"
                />
              )}
              {isListening ? (
                <MicOff className="w-8 h-8" />
              ) : isTranscribing || isThinking ? (
                <Loader2 className="w-8 h-8 animate-spin" />
              ) : (
                <Mic className="w-8 h-8" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-14 h-14 rounded-full bg-rose-500/85 hover:bg-rose-500 border border-rose-400/40 flex items-center justify-center shadow-lg shadow-rose-500/25 transition-colors cursor-pointer"
              aria-label="Kata mazungumzo"
              title="Maliza maongezi"
            >
              <PhoneOff className="w-5 h-5 text-white" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

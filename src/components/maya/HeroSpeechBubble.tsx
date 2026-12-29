import React from 'react';
import { motion } from 'motion/react';
import { X } from 'lucide-react';
import type { HeroMood } from '../../lib/heroMascotEvents';
import TypewriterBubbleText from './TypewriterBubbleText';

interface HeroSpeechBubbleProps {
  bubbleKey: string;
  text: string;
  effectiveMood: HeroMood;
  fabPosX: number;
  isDockedNavActive: boolean;
  isSittingActive: boolean;
  badgeBelow: boolean;
  prefersReducedMotion: boolean;
  isFabDragging: boolean;
  isFabHeld: boolean;
  isSpeaking: boolean;
  isLoading: boolean;
  onOpenChat: () => void;
  onDismiss: () => void;
}

export default function HeroSpeechBubble({
  bubbleKey,
  text,
  effectiveMood,
  fabPosX,
  isDockedNavActive,
  isSittingActive,
  badgeBelow,
  prefersReducedMotion,
  isFabDragging,
  isFabHeld,
  isSpeaking,
  isLoading,
  onOpenChat,
  onDismiss,
}: HeroSpeechBubbleProps) {
  const bubbleBorderClass =
    effectiveMood === 'payment_failed'
      ? 'from-rose-500 via-red-400 to-orange-400'
      : effectiveMood === 'payment_success' || effectiveMood === 'celebration'
      ? 'from-emerald-400 via-teal-300 to-amber-300'
      : isSpeaking || isLoading
      ? 'from-cyan-400 via-sky-300 to-orange-400'
      : 'from-orange-400 via-amber-300 to-cyan-400';

  const tailColorClass =
    effectiveMood === 'payment_failed'
      ? 'border-rose-400/80'
      : effectiveMood === 'payment_success' || effectiveMood === 'celebration'
      ? 'border-emerald-400/80'
      : 'border-amber-300/75';

  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 390;
  const centerX = fabPosX + (isDockedNavActive ? 26 : 36);
  const bubbleEdge: 'left' | 'right' | 'center' =
    centerX < 92 ? 'left' : centerX > viewportW - 92 ? 'right' : 'center';

  const alignPosClass =
    bubbleEdge === 'left'
      ? 'left-0'
      : bubbleEdge === 'right'
      ? 'right-0'
      : 'left-1/2 -translate-x-1/2';
  const tailPosClass =
    bubbleEdge === 'left'
      ? 'left-5'
      : bubbleEdge === 'right'
      ? 'right-5'
      : 'left-1/2 -translate-x-1/2';
  const verticalPosClass = badgeBelow
    ? 'top-full mt-1'
    : isDockedNavActive
    ? isSittingActive
      ? 'bottom-full -mb-2'
      : 'bottom-full -mb-0.5'
    : 'bottom-full mb-0.5';

  return (
    <motion.div
      key={bubbleKey}
      initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.65, y: badgeBelow ? -6 : 8 }}
      animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
      exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.72, y: badgeBelow ? -4 : 6 }}
      transition={prefersReducedMotion ? { duration: 0.15 } : { type: 'spring', stiffness: 430, damping: 26 }}
      style={{ transformOrigin: badgeBelow ? 'top center' : 'bottom center' }}
      className={`absolute ${verticalPosClass} ${alignPosClass} z-30 pointer-events-auto max-w-[calc(100vw-24px)]`}
    >
      <motion.div
        animate={
          !prefersReducedMotion ? { y: [0, -2, 0] } : undefined
        }
        transition={
          !prefersReducedMotion
            ? { duration: 3, repeat: Infinity, ease: 'easeInOut' }
            : undefined
        }
        className={`relative rounded-[14px] p-[1.25px] bg-gradient-to-br ${bubbleBorderClass} shadow-[0_8px_18px_rgba(15,23,42,0.42)]`}
      >
        <div className="relative overflow-hidden rounded-[13px] bg-[#11182C]/95 backdrop-blur-md px-2.5 py-1.5 w-max min-w-[76px] max-w-[156px] sm:max-w-[190px]">
          {!prefersReducedMotion && (
            <motion.span
              aria-hidden="true"
              initial={{ x: '-140%' }}
              animate={{ x: '220%' }}
              transition={{ duration: 1.1, repeat: Infinity, repeatDelay: 4.5, ease: 'easeInOut' }}
              className="pointer-events-none absolute inset-y-0 w-10 bg-gradient-to-r from-transparent via-white/18 to-transparent -skew-x-12"
            />
          )}
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onOpenChat();
            }}
            className="relative flex items-center gap-1.5 text-left cursor-pointer group/bubble"
          >
            {isSpeaking && !prefersReducedMotion && (
              <span className="inline-flex items-end gap-[2px] h-2.5 shrink-0" aria-hidden="true">
                {[0, 0.14, 0.28].map((delay, idx) => (
                  <motion.span
                    key={idx}
                    animate={{ scaleY: [0.35, 1, 0.4] }}
                    transition={{ duration: 0.55, repeat: Infinity, delay }}
                    className="w-[2px] h-full rounded-full bg-amber-300 origin-bottom"
                  />
                ))}
              </span>
            )}
            {isLoading && !isSpeaking && !prefersReducedMotion && (
              <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
                {[0, 0.15, 0.3].map((delay, idx) => (
                  <motion.span
                    key={idx}
                    animate={{ opacity: [0.3, 1, 0.3], y: [0, -1.5, 0] }}
                    transition={{ duration: 0.7, repeat: Infinity, delay }}
                    className="w-1 h-1 rounded-full bg-cyan-300"
                  />
                ))}
              </span>
            )}
            <TypewriterBubbleText
              text={text}
              instant={Boolean(prefersReducedMotion || isFabDragging || isFabHeld || isSpeaking)}
            />
          </button>
        </div>

        {!isFabDragging && !isFabHeld && !isSpeaking && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDismiss();
            }}
            aria-label="Funga ujumbe"
            className="absolute -top-1.5 -right-1.5 z-10 w-5 h-5 rounded-full bg-[#1E293B] hover:bg-rose-500 text-white/85 hover:text-white border border-white/25 shadow flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-2.5 h-2.5" />
          </button>
        )}

        <span
          aria-hidden="true"
          className={`pointer-events-none absolute w-2.5 h-2.5 rotate-45 bg-[#11182C] ${tailPosClass} ${
            badgeBelow
              ? `-top-1 border-t border-l ${tailColorClass}`
              : `-bottom-1 border-b border-r ${tailColorClass}`
          }`}
        />
      </motion.div>
    </motion.div>
  );
}

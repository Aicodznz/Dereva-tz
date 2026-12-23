import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import splashPortraitImg from '../assets/images/papo_splash_portrait_1798056651787.jpg';
import splashLandscapeImg from '../assets/images/papo_splash_landscape_1798056652361.jpg';

const SPLASH_SESSION_KEY = 'papo_splash_seen_v1';
const WORDMARK_LINE_1 = 'Papo';
const WORDMARK_LINE_2 = 'Hapo';

interface SplashScreenProps {
  /** Whether Firebase auth or initial app state is still resolving. */
  isAppLoading?: boolean;
  /** Minimum display duration in ms so the signature animation completes smoothly. */
  minDurationMs?: number;
  /** Optional force flag (e.g., if replaying splash). */
  forceShow?: boolean;
  /** Callback invoked after the splash exit animation completes. */
  onComplete?: () => void;
}

/**
 * Compact Papo Hapo brand loader for route suspense and auth guard transitions.
 */
export function PapoMiniLoader({ label = 'Inafungua...' }: { label?: string }) {
  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center bg-background text-foreground px-6">
      <div className="relative flex flex-col items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-[#073f4b] shadow-lg flex items-center justify-center overflow-hidden">
          <img
            src="/brand/app-icon.png"
            alt="Papo Hapo"
            referrerPolicy="no-referrer"
            className="w-10 h-10 object-contain"
          />
        </div>
        <div className="flex items-center gap-2" aria-hidden="true">
          {[0, 1, 2].map((dot) => (
            <motion.span
              key={dot}
              className="w-2 h-2 rounded-full bg-primary"
              animate={{ opacity: [0.35, 1, 0.35], scale: [0.85, 1.15, 0.85] }}
              transition={{
                duration: 0.9,
                repeat: Infinity,
                delay: dot * 0.16,
                ease: 'easeInOut',
              }}
            />
          ))}
        </div>
        <p className="text-xs font-semibold text-muted-foreground tracking-wide">{label}</p>
      </div>
    </div>
  );
}

export default function SplashScreen({
  isAppLoading = false,
  minDurationMs = 2500,
  forceShow = false,
  onComplete,
}: SplashScreenProps) {
  const prefersReducedMotion = useReducedMotion();

  const shouldStartVisible = useMemo(() => {
    if (forceShow) return true;
    try {
      return window.sessionStorage.getItem(SPLASH_SESSION_KEY) !== '1';
    } catch {
      return true;
    }
  }, [forceShow]);

  const [visible, setVisible] = useState(shouldStartVisible);
  const [minElapsed, setMinElapsed] = useState(false);
  const [activeDot, setActiveDot] = useState(0);
  const [portraitFailed, setPortraitFailed] = useState(false);
  const [landscapeFailed, setLandscapeFailed] = useState(false);

  const dismiss = React.useCallback(() => {
    try {
      window.sessionStorage.setItem(SPLASH_SESSION_KEY, '1');
    } catch {
      // Ignore storage errors in restricted iframes
    }
    setVisible(false);
  }, []);

  // Advance bottom progress dots during intro sequence
  useEffect(() => {
    if (!visible) return;
    if (prefersReducedMotion) {
      setActiveDot(1);
      return;
    }
    const step1 = window.setTimeout(() => setActiveDot(1), Math.round(minDurationMs * 0.32));
    const step2 = window.setTimeout(() => setActiveDot(2), Math.round(minDurationMs * 0.68));
    return () => {
      window.clearTimeout(step1);
      window.clearTimeout(step2);
    };
  }, [visible, minDurationMs, prefersReducedMotion]);

  // Enforce minimum showcase duration (much shorter when reduced motion is preferred)
  useEffect(() => {
    if (!visible) return;
    const waitMs = prefersReducedMotion ? 700 : minDurationMs;
    const timer = window.setTimeout(() => setMinElapsed(true), waitMs);
    return () => window.clearTimeout(timer);
  }, [visible, minDurationMs, prefersReducedMotion]);

  // Auto-dismiss once minimum time passed and initial app state is ready
  useEffect(() => {
    if (!visible || !minElapsed) return;
    if (!isAppLoading) {
      dismiss();
      return;
    }
    // Safety ceiling so slow networks never trap the user on the splash screen
    const fallback = window.setTimeout(dismiss, 2200);
    return () => window.clearTimeout(fallback);
  }, [visible, minElapsed, isAppLoading, dismiss]);

  if (!shouldStartVisible && !visible) {
    return null;
  }

  const line1Chars = WORDMARK_LINE_1.split('');
  const line2Chars = WORDMARK_LINE_2.split('');

  return (
    <AnimatePresence onExitComplete={onComplete}>
      {visible && (
        <motion.div
          key="papo-hapo-splash"
          role="dialog"
          aria-modal="true"
          aria-label="Papo Hapo Super App"
          initial={{ opacity: 1 }}
          exit={{
            opacity: 0,
            scale: prefersReducedMotion ? 1 : 1.03,
            transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] },
          }}
          className="fixed inset-0 z-[9999] overflow-hidden select-none bg-[#063b47]"
        >
          {/* Fallback gradient backdrop matching the coastal teal-to-amber world */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[radial-gradient(circle_at_70%_78%,rgba(245,158,11,0.38)_0%,rgba(13,111,122,0.2)_38%,transparent_72%),linear-gradient(180deg,#05323d_0%,#0a5f6b_48%,#0e7a82_72%,#1e3a3d_100%)]"
          />

          {/* Mobile portrait 3D mascot scene */}
          {!portraitFailed && (
            <motion.img
              src={splashPortraitImg}
              alt="Papo Hapo delivery mascot riding a yellow scooter along a sunlit coast"
              referrerPolicy="no-referrer"
              onError={() => setPortraitFailed(true)}
              initial={prefersReducedMotion ? { scale: 1 } : { scale: 1.09, x: -12 }}
              animate={prefersReducedMotion ? { scale: 1 } : { scale: 1.0, x: 0 }}
              transition={{ duration: 2.6, ease: [0.16, 1, 0.3, 1] }}
              className="md:hidden absolute inset-0 w-full h-full object-cover object-bottom will-change-transform"
            />
          )}

          {/* Tablet & Desktop landscape 3D mascot scene */}
          {!landscapeFailed && (
            <motion.img
              src={splashLandscapeImg}
              alt="Papo Hapo delivery mascot riding a yellow scooter along a sunlit coastal promenade"
              referrerPolicy="no-referrer"
              onError={() => setLandscapeFailed(true)}
              initial={prefersReducedMotion ? { scale: 1 } : { scale: 1.07, x: -18 }}
              animate={prefersReducedMotion ? { scale: 1 } : { scale: 1.0, x: 0 }}
              transition={{ duration: 2.8, ease: [0.16, 1, 0.3, 1] }}
              className="hidden md:block absolute inset-0 w-full h-full object-cover object-center will-change-transform"
            />
          )}

          {/* Measured contrast scrims for crisp WCAG AA readability */}
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[52%] md:h-full md:w-[62%] md:inset-x-auto md:left-0 bg-gradient-to-b from-[#042832]/72 via-[#074451]/35 to-transparent md:bg-gradient-to-r md:from-[#042832]/78 md:via-[#063c48]/42 md:to-transparent pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#041d24]/70 via-[#041d24]/25 to-transparent pointer-events-none"
          />

          {/* Skip control (accessible, >= 44px touch target) */}
          <motion.button
            type="button"
            onClick={dismiss}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.45, duration: 0.3 }}
            className="absolute top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] z-20 min-h-[44px] min-w-[44px] px-4 py-2 rounded-full bg-black/25 hover:bg-black/40 backdrop-blur-md text-white/95 hover:text-white text-xs sm:text-sm font-semibold tracking-wide transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 whitespace-nowrap"
          >
            Ruka
          </motion.button>

          {/* Animated Wordmark Stage */}
          <div className="relative z-10 h-full w-full flex flex-col justify-between px-6 sm:px-10 md:px-16 lg:px-24 pt-[max(4.5rem,11vh)] md:pt-0 pb-[max(2rem,env(safe-area-inset-bottom))]">
            <div className="md:my-auto flex flex-col items-center md:items-start text-center md:text-left max-w-xl">
              {/* Two-segment animated display wordmark with leaf accent */}
              <div className="relative inline-flex items-baseline flex-wrap justify-center md:justify-start gap-x-3 sm:gap-x-4 leading-none">
                {/* Subtle left sparkle */}
                <motion.svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="hidden sm:block absolute -left-8 top-2 w-5 h-5 text-amber-300"
                  initial={{ opacity: 0, scale: 0, rotate: -25 }}
                  animate={{ opacity: [0, 1, 0.85], scale: [0, 1.15, 1], rotate: 0 }}
                  transition={{ delay: 1.05, duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                >
                  <path
                    fill="currentColor"
                    d="M12 1l2.4 8.6L23 12l-8.6 2.4L12 23l-2.4-8.6L1 12l8.6-2.4z"
                  />
                </motion.svg>

                {/* Word 1: Papo */}
                <span className="inline-flex items-baseline">
                  {line1Chars.map((ch, idx) => (
                    <motion.span
                      key={`p1-${idx}`}
                      initial={
                        prefersReducedMotion
                          ? { opacity: 1 }
                          : { opacity: 0, y: 28, scale: 0.72, rotate: idx % 2 === 0 ? -8 : 7 }
                      }
                      animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
                      transition={{
                        delay: 0.14 + idx * 0.08,
                        type: 'spring',
                        stiffness: 420,
                        damping: 20,
                      }}
                      className="inline-block font-extrabold italic tracking-tight text-[#fff9ec] text-[clamp(3.3rem,11vw,5.4rem)] leading-[0.95] drop-shadow-[0_6px_18px_rgba(4,34,42,0.45)]"
                      style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}
                    >
                      {ch}
                    </motion.span>
                  ))}
                </span>

                {/* Word 2: Hapo + playful twin leaf accent above 'o' */}
                <span className="relative inline-flex items-baseline">
                  {line2Chars.map((ch, idx) => (
                    <motion.span
                      key={`p2-${idx}`}
                      initial={
                        prefersReducedMotion
                          ? { opacity: 1 }
                          : { opacity: 0, y: 28, scale: 0.72, rotate: idx % 2 === 0 ? 6 : -7 }
                      }
                      animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
                      transition={{
                        delay: 0.48 + idx * 0.08,
                        type: 'spring',
                        stiffness: 420,
                        damping: 20,
                      }}
                      className="inline-block font-extrabold italic tracking-tight text-[#fff9ec] text-[clamp(3.3rem,11vw,5.4rem)] leading-[0.95] drop-shadow-[0_6px_18px_rgba(4,34,42,0.45)]"
                      style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}
                    >
                      {ch}
                    </motion.span>
                  ))}

                  {/* Twin tropical leaf accent echoing the mascot's sprouting leaf */}
                  <motion.svg
                    aria-hidden="true"
                    viewBox="0 0 46 30"
                    className="absolute -top-4 sm:-top-5 -right-2 sm:-right-3 w-9 sm:w-11 h-6 sm:h-7 pointer-events-none"
                    initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0, rotate: -18 }}
                    animate={{ opacity: 1, scale: 1, rotate: 0 }}
                    transition={{ delay: 0.88, type: 'spring', stiffness: 360, damping: 18 }}
                  >
                    <path
                      d="M17 24C8 23 3 16 4 8c8-1 15 4 16 14 0 1-1 2-3 2z"
                      fill="#a3e635"
                    />
                    <path
                      d="M23 23c1-11 9-19 20-20 1 11-7 20-18 22-1 0-2-1-2-2z"
                      fill="#facc15"
                    />
                  </motion.svg>

                  {/* Subtle right sparkle */}
                  <motion.svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="absolute -right-6 bottom-2 sm:bottom-3 w-4 h-4 text-[#fff9ec]"
                    initial={{ opacity: 0, scale: 0 }}
                    animate={{ opacity: [0, 1, 0.9], scale: [0, 1.2, 1] }}
                    transition={{ delay: 1.15, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <path
                      fill="currentColor"
                      d="M12 1l2.4 8.6L23 12l-8.6 2.4L12 23l-2.4-8.6L1 12l8.6-2.4z"
                    />
                  </motion.svg>
                </span>
              </div>

              {/* Animated golden brush swoosh underline */}
              <svg
                aria-hidden="true"
                viewBox="0 0 320 26"
                fill="none"
                className="w-[240px] sm:w-[310px] md:w-[360px] h-5 sm:h-6 mt-1 md:mt-2 overflow-visible"
              >
                <motion.path
                  d="M8 18C88 5 210 3 312 11"
                  stroke="#fbbf24"
                  strokeWidth="8"
                  strokeLinecap="round"
                  initial={prefersReducedMotion ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ delay: 0.78, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                />
              </svg>

              {/* Clean unboxed tagline */}
              <motion.p
                initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 1.0, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                className="mt-2 sm:mt-3 text-[11px] sm:text-xs md:text-sm font-semibold tracking-[0.22em] text-[#fff9ec]/95 uppercase drop-shadow-[0_2px_10px_rgba(4,34,42,0.5)]"
              >
                Chakula · Usafiri · PapoPay
              </motion.p>
            </div>

            {/* Bottom 3-dot progress sequence matching reference */}
            <div className="flex items-center justify-center md:justify-start gap-3 pb-1">
              {[0, 1, 2].map((idx) => {
                const isActive = activeDot === idx;
                return (
                  <motion.span
                    key={idx}
                    aria-hidden="true"
                    animate={{
                      scale: isActive ? 1.25 : 1,
                      backgroundColor: isActive ? '#fbbf24' : 'rgba(255, 249, 236, 0.85)',
                    }}
                    transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                    className="w-2.5 h-2.5 rounded-full shadow-[0_2px_8px_rgba(0,0,0,0.35)]"
                  />
                );
              })}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

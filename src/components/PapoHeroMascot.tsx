import React from 'react';
import { motion, useReducedMotion } from 'motion/react';

export type HeroMascotRole = 'mteja' | 'dereva' | 'vendor';

interface PapoHeroMascotProps {
  role?: HeroMascotRole;
  size?: number;
  animate?: boolean;
  isSpeaking?: boolean;
  isDragging?: boolean;
  isHeld?: boolean;
  variant?: 'full' | 'peek';
  className?: string;
}

const ROLE_PALETTES: Record<
  HeroMascotRole,
  {
    primary: string;
    primaryDark: string;
    primaryLight: string;
    suit: string;
    suitDark: string;
    glow: string;
  }
> = {
  mteja: {
    primary: '#FF6B00',
    primaryDark: '#D94E00',
    primaryLight: '#FFA23A',
    suit: '#152142',
    suitDark: '#0D142B',
    glow: '#00D4FF',
  },
  dereva: {
    primary: '#10B981',
    primaryDark: '#047857',
    primaryLight: '#34D399',
    suit: '#12263A',
    suitDark: '#0A1726',
    glow: '#38BDF8',
  },
  vendor: {
    primary: '#F97316',
    primaryDark: '#C2410C',
    primaryLight: '#FB923C',
    suit: '#2E1A47',
    suitDark: '#1B0E2E',
    glow: '#A855F7',
  },
};

export default function PapoHeroMascot({
  role = 'mteja',
  size = 76,
  animate = true,
  isSpeaking = false,
  isDragging = false,
  isHeld = false,
  variant = 'full',
  className = '',
}: PapoHeroMascotProps) {
  const prefersReducedMotion = useReducedMotion();
  const shouldAnimate = animate && !prefersReducedMotion;
  const palette = ROLE_PALETTES[role];
  const uid = React.useId().replace(/:/g, '');

  if (variant === 'peek') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 80 80"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`peek-helmet-${uid}`} x1="18" y1="18" x2="62" y2="66" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={palette.primaryLight} />
            <stop offset="55%" stopColor={palette.primary} />
            <stop offset="100%" stopColor={palette.primaryDark} />
          </linearGradient>
        </defs>

        {/* Star Antenna */}
        <path d="M40 24 C41 16, 40 12, 40 10" stroke="#151B30" strokeWidth="4" strokeLinecap="round" />
        <path d="M40 24 C41 16, 40 12, 40 10" stroke={palette.glow} strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="40" cy="10" r="7.5" fill="#151B30" stroke={palette.glow} strokeWidth="1.2" />
        <path
          d="M40 4.5 L41.5 8 L45.3 8.4 L42.4 10.9 L43.3 14.6 L40 12.6 L36.7 14.6 L37.6 10.9 L34.7 8.4 L38.5 8 Z"
          fill="#FFD60A"
          stroke="#FFF3B0"
          strokeWidth="0.6"
        />

        {/* Ear-pods */}
        <rect x="11" y="37" width="8" height="17" rx="4" fill={palette.suit} stroke="#151B30" strokeWidth="2.5" />
        <circle cx="14.5" cy="45.5" r="2.2" fill={palette.glow} />
        <rect x="61" y="37" width="8" height="17" rx="4" fill={palette.suit} stroke="#151B30" strokeWidth="2.5" />
        <circle cx="65.5" cy="45.5" r="2.2" fill={palette.glow} />

        {/* Orange Superhero Helmet Head */}
        <ellipse cx="40" cy="46" rx="23" ry="22" fill={`url(#peek-helmet-${uid})`} stroke="#151B30" strokeWidth="3" />
        <path d="M31 25 Q40 22 49 25 L47 29 Q40 27 33 29 Z" fill={palette.suit} stroke="#151B30" strokeWidth="1.5" />
        <ellipse cx="28" cy="33" rx="4" ry="2.2" transform="rotate(-24 28 33)" fill="#FFFFFF" fillOpacity="0.45" />

        {/* Friendly Face Window */}
        <path
          d="M21 47 C21 35, 31 31, 40 31 C49 31, 59 35, 59 47 C59 58, 50 64, 40 64 C30 64, 21 58, 21 47 Z"
          fill="#F8FAFC"
          stroke="#151B30"
          strokeWidth="2.4"
        />

        {/* Big Cartoon Eyes */}
        <circle cx="32" cy="46" r="5.5" fill="#151B30" />
        <circle cx="32" cy="46" r="4.1" fill="#0284C7" />
        <circle cx="32" cy="46" r="2.6" fill="#0F172A" />
        <circle cx="30.6" cy="44.2" r="1.4" fill="#FFFFFF" />
        <circle cx="33.6" cy="47.6" r="0.7" fill="#FFFFFF" />

        <circle cx="48" cy="46" r="5.5" fill="#151B30" />
        <circle cx="48" cy="46" r="4.1" fill="#0284C7" />
        <circle cx="48" cy="46" r="2.6" fill="#0F172A" />
        <circle cx="46.6" cy="44.2" r="1.4" fill="#FFFFFF" />
        <circle cx="49.6" cy="47.6" r="0.7" fill="#FFFFFF" />

        {/* Blush & Smile */}
        <ellipse cx="26" cy="52.5" rx="3" ry="1.6" fill="#FB7185" fillOpacity="0.55" />
        <ellipse cx="54" cy="52.5" rx="3" ry="1.6" fill="#FB7185" fillOpacity="0.55" />
        <path d="M35 53.5 Q40 58 45 53.5" stroke="#151B30" strokeWidth="2.4" strokeLinecap="round" fill="none" />
      </svg>
    );
  }

  const height = Math.round(size * 1.24);

  return (
    <motion.div
      className={`relative inline-flex items-center justify-center select-none ${className}`}
      style={{ width: size, height }}
      animate={
        isDragging
          ? { y: -4, rotate: 8, scale: 1.06 }
          : isHeld
          ? { y: -3, scale: 1.09 }
          : shouldAnimate
          ? { y: [0, -5, 0], rotate: 0, scale: 1 }
          : { y: 0, rotate: 0, scale: 1 }
      }
      transition={
        isDragging || isHeld
          ? { type: 'spring', stiffness: 360, damping: 20 }
          : shouldAnimate
          ? {
              duration: 2.6,
              repeat: Infinity,
              ease: 'easeInOut',
            }
          : { duration: 0.2 }
      }
    >
      <svg
        width={size}
        height={height}
        viewBox="0 0 120 148"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full overflow-visible drop-shadow-[0_10px_14px_rgba(15,23,42,0.34)]"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`helmet-${uid}`} x1="30" y1="24" x2="90" y2="74" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={palette.primaryLight} />
            <stop offset="55%" stopColor={palette.primary} />
            <stop offset="100%" stopColor={palette.primaryDark} />
          </linearGradient>
          <linearGradient id={`suit-${uid}`} x1="40" y1="74" x2="80" y2="112" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={palette.suit} />
            <stop offset="100%" stopColor={palette.suitDark} />
          </linearGradient>
          <linearGradient id={`boot-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={palette.primaryLight} />
            <stop offset="100%" stopColor={palette.primaryDark} />
          </linearGradient>
          <clipPath id={`cape-clip-${uid}`}>
            <path d="M40 76 C24 84, 11 102, 7 121 C18 124, 30 120, 42 114 L82 114 C91 120, 102 121, 109 116 C104 98, 92 84, 80 76 Z" />
          </clipPath>
        </defs>

        {/* Ground / Hover Shadow */}
        <motion.ellipse
          cx="60"
          cy="143"
          rx="23"
          ry="4"
          fill="#0F172A"
          fillOpacity="0.22"
          animate={shouldAnimate ? { scaleX: [1, 0.84, 1], opacity: [0.22, 0.13, 0.22] } : undefined}
          transition={shouldAnimate ? { duration: 2.6, repeat: Infinity, ease: 'easeInOut' } : undefined}
          style={{ transformBox: 'view-box', transformOrigin: '50% 96.62%' }}
        />

        {/* FLOWING TANZANIA SUPERHERO CAPE */}
        <motion.g
          animate={
            isDragging
              ? { rotate: [-7, 8, -7], skewX: [-5, 5, -5] }
              : isHeld
              ? { rotate: [-4, 4, -4] }
              : shouldAnimate
              ? { rotate: [-2.5, 2.5, -2.5], skewX: [-1.5, 1.5, -1.5] }
              : undefined
          }
          transition={
            isDragging
              ? { duration: 0.45, repeat: Infinity, ease: 'easeInOut' }
              : isHeld
              ? { duration: 0.8, repeat: Infinity, ease: 'easeInOut' }
              : shouldAnimate
              ? { duration: 2.2, repeat: Infinity, ease: 'easeInOut' }
              : undefined
          }
          style={{ transformBox: 'view-box', transformOrigin: '50% 51.35%' }}
        >
          <g clipPath={`url(#cape-clip-${uid})`}>
            <rect x="4" y="74" width="110" height="54" fill="#1EB53A" />
            <polygon points="4,126 112,72 114,128" fill="#00A3DD" />
            <polygon points="4,116 112,62 114,88 4,132" fill="#FCD116" />
            <polygon points="4,120 112,66 114,82 4,128" fill="#111827" />
          </g>
          <path
            d="M40 76 C24 84, 11 102, 7 121 C18 124, 30 120, 42 114 L82 114 C91 120, 102 121, 109 116 C104 98, 92 84, 80 76 Z"
            fill="none"
            stroke="#151B30"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
        </motion.g>

        {/* SUPERHERO LEGS & CHUNKY BOOTS */}
        {/* Left Leg */}
        <motion.g
          animate={
            isDragging
              ? { rotate: [12, 18, 12] }
              : isHeld
              ? { rotate: [-6, 6, -6] }
              : shouldAnimate
              ? { rotate: [-4, 4, -4] }
              : undefined
          }
          transition={
            isDragging
              ? { duration: 0.42, repeat: Infinity, ease: 'easeInOut' }
              : isHeld
              ? { duration: 0.7, repeat: Infinity, ease: 'easeInOut' }
              : shouldAnimate
              ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }
              : undefined
          }
          style={{ transformBox: 'view-box', transformOrigin: '40% 70.27%' }}
        >
          <rect x="39" y="102" width="17" height="22" rx="7" fill={`url(#suit-${uid})`} stroke="#151B30" strokeWidth="2.8" />
          <path d="M47 105 L47 122" stroke={palette.glow} strokeWidth="2.4" strokeLinecap="round" />
          <rect x="41" y="109" width="13" height="6" rx="3" fill={palette.primary} stroke="#151B30" strokeWidth="1.8" />
          <path
            d="M34 126 C34 121, 39 118, 47 118 C54 118, 57 121, 57 127 L57 134 C57 137, 54 139, 50 139 L36 139 C32 139, 30 135, 31 131 Z"
            fill={`url(#boot-${uid})`}
            stroke="#151B30"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <path d="M32 134 L56 134 L56 137 C56 138.5, 54 139, 51 139 L35 139 C33 139, 31.5 137, 32 134 Z" fill="#FFFFFF" stroke="#151B30" strokeWidth="1.6" />
          <line x1="34" y1="138.2" x2="54" y2="138.2" stroke={palette.glow} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M37 128 Q43 125 49 128" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
          {isDragging && (
            <motion.g
              animate={{ scaleY: [0.85, 1.3, 0.85], opacity: [0.85, 1, 0.85] }}
              transition={{ duration: 0.24, repeat: Infinity }}
              style={{ transformBox: 'view-box', transformOrigin: '36.67% 94.59%' }}
            >
              <path d="M38 140 L44 152 L50 140 Z" fill="#00D4FF" />
              <path d="M40.5 140 L44 148 L47.5 140 Z" fill="#FFD60A" />
            </motion.g>
          )}
        </motion.g>

        {/* Right Leg */}
        <motion.g
          animate={
            isDragging
              ? { rotate: [16, 22, 16] }
              : isHeld
              ? { rotate: [6, -6, 6] }
              : shouldAnimate
              ? { rotate: [4, -4, 4] }
              : undefined
          }
          transition={
            isDragging
              ? { duration: 0.42, repeat: Infinity, ease: 'easeInOut' }
              : isHeld
              ? { duration: 0.7, repeat: Infinity, ease: 'easeInOut' }
              : shouldAnimate
              ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }
              : undefined
          }
          style={{ transformBox: 'view-box', transformOrigin: '60% 70.27%' }}
        >
          <rect x="64" y="102" width="17" height="22" rx="7" fill={`url(#suit-${uid})`} stroke="#151B30" strokeWidth="2.8" />
          <path d="M73 105 L73 122" stroke={palette.glow} strokeWidth="2.4" strokeLinecap="round" />
          <rect x="66" y="109" width="13" height="6" rx="3" fill={palette.primary} stroke="#151B30" strokeWidth="1.8" />
          <path
            d="M63 127 C63 121, 66 118, 73 118 C81 118, 86 121, 86 126 L89 131 C90 135, 88 139, 84 139 L70 139 C66 139, 63 137, 63 134 Z"
            fill={`url(#boot-${uid})`}
            stroke="#151B30"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <path d="M64 134 L88 134 C88.5 137, 87 139, 85 139 L69 139 C66 139, 64 138.5, 64 137 Z" fill="#FFFFFF" stroke="#151B30" strokeWidth="1.6" />
          <line x1="66" y1="138.2" x2="86" y2="138.2" stroke={palette.glow} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M71 128 Q77 125 83 128" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
          {isDragging && (
            <motion.g
              animate={{ scaleY: [0.9, 1.35, 0.9], opacity: [0.85, 1, 0.85] }}
              transition={{ duration: 0.24, repeat: Infinity }}
              style={{ transformBox: 'view-box', transformOrigin: '63.33% 94.59%' }}
            >
              <path d="M70 140 L76 152 L82 140 Z" fill="#00D4FF" />
              <path d="M72.5 140 L76 148 L79.5 140 Z" fill="#FFD60A" />
            </motion.g>
          )}
        </motion.g>

        {/* HERO LEFT ARM (Interactive Wave / Cheer / Superman Flight + Hand Power Sparks) */}
        <motion.g
          animate={
            isDragging
              ? { rotate: [24, 34, 24] }
              : isHeld
              ? { rotate: [16, 30, 16] }
              : isSpeaking
              ? { rotate: [-8, 18, -4, 14, -8] }
              : shouldAnimate
              ? { rotate: [-10, 14, -10] }
              : undefined
          }
          transition={
            isDragging
              ? { duration: 0.4, repeat: Infinity, ease: 'easeInOut' }
              : isHeld
              ? { duration: 0.55, repeat: Infinity, ease: 'easeInOut' }
              : isSpeaking
              ? { duration: 0.9, repeat: Infinity, ease: 'easeInOut' }
              : shouldAnimate
              ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }
              : undefined
          }
          style={{ transformBox: 'view-box', transformOrigin: '32.5% 53.38%' }}
        >
          <path d="M40 79 C30 79, 24 83, 21 72" stroke="#151B30" strokeWidth="12" strokeLinecap="round" />
          <path d="M40 79 C30 79, 24 83, 21 72" stroke={palette.suit} strokeWidth="7.5" strokeLinecap="round" />
          <path d="M35 79 C29 79, 25 81, 22 76" stroke={palette.glow} strokeWidth="1.6" strokeLinecap="round" fill="none" />
          <rect x="14" y="68" width="13" height="6" rx="3" transform="rotate(-14 20 71)" fill={palette.primary} stroke="#151B30" strokeWidth="2" />
          <path
            d="M14 68 C12 64, 14 58, 17 56 C19 55, 21 57, 20 61 L24 61 C27 61, 28 64, 27 67 C26 70, 23 71, 18 71 C16 71, 15 70, 14 68 Z"
            fill="#FFFFFF"
            stroke="#151B30"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          {/* Left Hand Power Emitter & Sparks */}
          {shouldAnimate && (
            <motion.g
              animate={{
                opacity: isHeld || isDragging || isSpeaking ? [0.65, 1, 0.65] : [0.25, 0.85, 0.25],
                scale: isHeld || isDragging || isSpeaking ? [0.9, 1.28, 0.9] : [0.8, 1.08, 0.8],
              }}
              transition={{ duration: isHeld || isDragging ? 0.55 : 1.4, repeat: Infinity, ease: 'easeInOut' }}
              style={{ transformBox: 'view-box', transformOrigin: '14% 39%' }}
            >
              <circle cx="17" cy="57" r={isHeld || isDragging || isSpeaking ? 4.4 : 2.8} fill={palette.glow} fillOpacity="0.45" />
              <circle cx="17" cy="57" r={isHeld || isDragging || isSpeaking ? 2.2 : 1.4} fill="#FFD60A" />
              <path d="M12 50 L8 44 M17 48 L16 40 M23 51 L28 46" stroke={palette.glow} strokeWidth="1.8" strokeLinecap="round" />
              {(isHeld || isDragging || isSpeaking) && (
                <>
                  <path d="M9 56 L2 54 M24 57 L30 55" stroke="#FFD60A" strokeWidth="1.7" strokeLinecap="round" />
                  <circle cx="7" cy="43" r="1.4" fill="#FFD60A" />
                  <circle cx="16" cy="39" r="1.3" fill="#FFFFFF" />
                </>
              )}
            </motion.g>
          )}
        </motion.g>

        {/* HERO RIGHT ARM (Expressive Counter-Wave / Cheer / Flight Sweep + Hand Power Sparks) */}
        <motion.g
          animate={
            isDragging
              ? { rotate: [-18, -28, -18] }
              : isHeld
              ? { rotate: [-52, -70, -52] }
              : isSpeaking
              ? { rotate: [10, -22, 8, -18, 10] }
              : shouldAnimate
              ? { rotate: [8, -14, 8] }
              : undefined
          }
          transition={
            isDragging
              ? { duration: 0.4, repeat: Infinity, ease: 'easeInOut' }
              : isHeld
              ? { duration: 0.55, repeat: Infinity, ease: 'easeInOut' }
              : isSpeaking
              ? { duration: 0.9, repeat: Infinity, ease: 'easeInOut' }
              : shouldAnimate
              ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }
              : undefined
          }
          style={{ transformBox: 'view-box', transformOrigin: '67.5% 53.38%' }}
        >
          <path d="M80 79 C90 80, 96 86, 98 76" stroke="#151B30" strokeWidth="12" strokeLinecap="round" />
          <path d="M80 79 C90 80, 96 86, 98 76" stroke={palette.suit} strokeWidth="7.5" strokeLinecap="round" />
          <path d="M85 79 C91 80, 95 83, 97 79" stroke={palette.glow} strokeWidth="1.6" strokeLinecap="round" fill="none" />
          <rect x="92" y="72" width="13" height="6" rx="3" transform="rotate(14 98 75)" fill={palette.primary} stroke="#151B30" strokeWidth="2" />
          <path
            d="M105 72 C107 68, 105 62, 102 60 C100 59, 98 61, 99 65 L95 65 C92 65, 91 68, 92 71 C93 74, 96 75, 101 75 C103 75, 104 74, 105 72 Z"
            fill="#FFFFFF"
            stroke="#151B30"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          {/* Right Hand Power Emitter & Sparks */}
          {shouldAnimate && (
            <motion.g
              animate={{
                opacity: isHeld || isDragging || isSpeaking ? [0.65, 1, 0.65] : [0.25, 0.85, 0.25],
                scale: isHeld || isDragging || isSpeaking ? [0.9, 1.28, 0.9] : [0.8, 1.08, 0.8],
              }}
              transition={{ duration: isHeld || isDragging ? 0.55 : 1.4, delay: 0.25, repeat: Infinity, ease: 'easeInOut' }}
              style={{ transformBox: 'view-box', transformOrigin: '86% 39%' }}
            >
              <circle cx="103" cy="57" r={isHeld || isDragging || isSpeaking ? 4.4 : 2.8} fill={palette.glow} fillOpacity="0.45" />
              <circle cx="103" cy="57" r={isHeld || isDragging || isSpeaking ? 2.2 : 1.4} fill="#FFD60A" />
              <path d="M108 50 L112 44 M103 48 L104 40 M97 51 L92 46" stroke={palette.glow} strokeWidth="1.8" strokeLinecap="round" />
              {(isHeld || isDragging || isSpeaking) && (
                <>
                  <path d="M111 56 L118 54 M96 57 L90 55" stroke="#FFD60A" strokeWidth="1.7" strokeLinecap="round" />
                  <circle cx="113" cy="43" r="1.4" fill="#FFD60A" />
                  <circle cx="104" cy="39" r="1.3" fill="#FFFFFF" />
                </>
              )}
            </motion.g>
          )}
        </motion.g>

        {/* SUPERHERO SUIT TORSO */}
        <path
          d="M38 76 C38 72, 46 70, 60 70 C74 70, 82 72, 82 76 L80 103 C80 107, 74 109, 60 109 C46 109, 40 107, 40 103 Z"
          fill={`url(#suit-${uid})`}
          stroke="#151B30"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path
          d="M39 76 C45 81, 53 82, 60 82 C67 82, 75 81, 81 76 C77 71, 69 70, 60 70 C51 70, 43 71, 39 76 Z"
          fill={palette.primary}
          stroke="#151B30"
          strokeWidth="2.4"
        />
        <path d="M43 78 Q60 84 77 78" stroke={palette.glow} strokeWidth="2" strokeLinecap="round" fill="none" />
        <path d="M43 85 L45 99" stroke={palette.glow} strokeWidth="1.8" strokeLinecap="round" />
        <path d="M77 85 L75 99" stroke={palette.glow} strokeWidth="1.8" strokeLinecap="round" />

        {/* PAPO HAPO CHEST "P" EMBLEM */}
        <g transform="translate(50, 83)">
          <line x1="-2" y1="4" x2="3" y2="4" stroke={palette.primaryLight} strokeWidth="2" strokeLinecap="round" />
          <line x1="-3.5" y1="7.5" x2="2" y2="7.5" stroke={palette.primaryLight} strokeWidth="2" strokeLinecap="round" />
          <line x1="-2" y1="11" x2="2.5" y2="11" stroke={palette.primaryLight} strokeWidth="2" strokeLinecap="round" />
          <path
            d="M5 13 L7.5 2 L14.5 2 C17.5 2, 19 3.8, 18.4 6.4 C17.8 9, 15.6 10.4, 12.6 10.4 L9 10.4 L8.4 13 Z M10.1 4.4 L9.5 7.9 L12.5 7.9 C14 7.9, 14.9 7.2, 15.2 6.1 C15.4 5, 14.7 4.4, 13.2 4.4 Z"
            fill="#FFA726"
            stroke="#FFF3E0"
            strokeWidth="0.6"
          />
        </g>

        {/* Superhero Utility Belt */}
        <rect x="40.5" y="100.5" width="39" height="5.5" rx="2.75" fill={palette.primary} stroke="#151B30" strokeWidth="2.2" />
        <rect x="55" y="99.5" width="10" height="7.5" rx="2.5" fill="#151B30" stroke={palette.glow} strokeWidth="1.3" />
        <circle cx="60" cy="103.2" r="1.8" fill="#FFD60A" />

        {/* CUTE STAR ANTENNA ON TOP */}
        <path d="M60 28 C62 20, 61 15, 60 12" stroke="#151B30" strokeWidth="4.2" strokeLinecap="round" />
        <path d="M60 28 C62 20, 61 15, 60 12" stroke={palette.glow} strokeWidth="1.8" strokeLinecap="round" />
        <motion.g
          animate={shouldAnimate ? { scale: [1, 1.12, 1] } : undefined}
          transition={shouldAnimate ? { duration: 2.2, repeat: Infinity, ease: 'easeInOut' } : undefined}
          style={{ transformBox: 'view-box', transformOrigin: '50% 6.76%' }}
        >
          <circle cx="60" cy="10" r="9.5" fill="#181C30" stroke={palette.glow} strokeWidth="1.4" />
          <path
            d="M60 3.2 L61.9 7.5 L66.6 8 L63.1 11.1 L64.1 15.7 L60 13.3 L55.9 15.7 L56.9 11.1 L53.4 8 L58.1 7.5 Z"
            fill="#FFD60A"
            stroke="#FFF5B8"
            strokeWidth="0.7"
            strokeLinejoin="round"
          />
        </motion.g>

        {/* HEADPHONE / HERO EAR PODS */}
        <rect x="23" y="42" width="10" height="20" rx="5" fill={palette.suit} stroke="#151B30" strokeWidth="2.8" />
        <circle cx="27.2" cy="52" r="3" fill="none" stroke={palette.glow} strokeWidth="1.8" />
        <rect x="87" y="42" width="10" height="20" rx="5" fill={palette.suit} stroke="#151B30" strokeWidth="2.8" />
        <circle cx="92.8" cy="52" r="3" fill="none" stroke={palette.glow} strokeWidth="1.8" />

        {/* ROUND CUTE HERO HELMET HEAD */}
        <ellipse cx="60" cy="51" rx="30" ry="26" fill={`url(#helmet-${uid})`} stroke="#151B30" strokeWidth="3.2" />
        <path d="M47 26.5 Q60 22.5 73 26.5 L70 31.5 Q60 29 50 31.5 Z" fill={palette.suit} stroke="#151B30" strokeWidth="1.8" />
        <ellipse cx="42" cy="36" rx="5.5" ry="2.8" transform="rotate(-24 42 36)" fill="#FFFFFF" fillOpacity="0.48" />

        {/* BRIGHT FRIENDLY FACE */}
        <path
          d="M34 52 C34 38, 46 33, 60 33 C74 33, 86 38, 86 52 C86 66, 75 73, 60 73 C45 73, 34 66, 34 52 Z"
          fill="#FFFFFF"
          stroke="#151B30"
          strokeWidth="2.6"
        />

        {/* Cute Eyebrows */}
        <path d="M42 44 Q48 41 53 44" stroke="#151B30" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        <path d="M67 44 Q72 41 78 44" stroke="#151B30" strokeWidth="2.2" strokeLinecap="round" fill="none" />

        {/* Big Cartoon Eyes with Gentle Blink or Joyful Hold Squint */}
        {isHeld ? (
          <g>
            <path d="M42 53 Q48.5 46 55 53" stroke="#151B30" strokeWidth="3.2" strokeLinecap="round" fill="none" />
            <path d="M65 53 Q71.5 46 78 53" stroke="#151B30" strokeWidth="3.2" strokeLinecap="round" fill="none" />
          </g>
        ) : (
          <motion.g
            animate={
              shouldAnimate
                ? {
                    scaleY: [1, 1, 1, 0.08, 1, 1],
                  }
                : undefined
            }
            transition={
              shouldAnimate
                ? {
                    duration: 4.4,
                    repeat: Infinity,
                    times: [0, 0.86, 0.9, 0.93, 0.96, 1],
                  }
                : undefined
            }
            style={{ transformBox: 'view-box', transformOrigin: '50% 35.14%' }}
          >
            <circle cx="48.5" cy="52" r="7.2" fill="#151B30" />
            <circle cx="48.5" cy="52" r="5.5" fill="#0284C7" />
            <circle cx="48.5" cy="52" r="3.6" fill="#0F172A" />
            <circle cx="46.6" cy="49.7" r="1.9" fill="#FFFFFF" />
            <circle cx="50.8" cy="54.2" r="0.95" fill="#FFFFFF" />

            <circle cx="71.5" cy="52" r="7.2" fill="#151B30" />
            <circle cx="71.5" cy="52" r="5.5" fill="#0284C7" />
            <circle cx="71.5" cy="52" r="3.6" fill="#0F172A" />
            <circle cx="69.6" cy="49.7" r="1.9" fill="#FFFFFF" />
            <circle cx="73.8" cy="54.2" r="0.95" fill="#FFFFFF" />
          </motion.g>
        )}

        {/* Cute Rosy Cheeks */}
        <ellipse cx="40.5" cy="60" rx="4.2" ry="2.2" fill="#FB7185" fillOpacity={isHeld ? '0.8' : '0.55'} />
        <ellipse cx="79.5" cy="60" rx="4.2" ry="2.2" fill="#FB7185" fillOpacity={isHeld ? '0.8' : '0.55'} />

        {/* Happy Smile */}
        {isSpeaking || isHeld || isDragging ? (
          <>
            <path d="M52 60 Q60 69 68 60 Z" fill="#991B1B" stroke="#151B30" strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M55 64 Q60 67 65 64" fill="#FB7185" />
          </>
        ) : (
          <path d="M53.5 61 Q60 67 66.5 61" stroke="#151B30" strokeWidth="2.8" strokeLinecap="round" fill="none" />
        )}
      </svg>
    </motion.div>
  );
}

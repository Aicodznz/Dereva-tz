import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { HeroMood } from '../lib/heroMascotEvents';

export type HeroMascotRole = 'mteja' | 'dereva' | 'vendor';

interface PapoHeroMascotProps {
  role?: HeroMascotRole;
  mood?: HeroMood;
  size?: number;
  animate?: boolean;
  isSpeaking?: boolean;
  isDragging?: boolean;
  isHeld?: boolean;
  isWalking?: boolean;
  isSitting?: boolean;
  isNightMode?: boolean;
  justLanded?: boolean;
  isJumping?: boolean;
  eyeOffset?: { x: number; y: number };
  facing?: 'left' | 'right';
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
  mood = 'idle',
  size = 76,
  animate = true,
  isSpeaking = false,
  isDragging = false,
  isHeld = false,
  isWalking = false,
  isSitting = false,
  isNightMode = false,
  justLanded = false,
  isJumping = false,
  eyeOffset,
  facing = 'right',
  variant = 'full',
  className = '',
}: PapoHeroMascotProps) {
  const prefersReducedMotion = useReducedMotion();
  const shouldAnimate = animate && !prefersReducedMotion;
  const palette = ROLE_PALETTES[role];
  const uid = React.useId().replace(/:/g, '');

  const activeMood: HeroMood = isSpeaking ? 'talking' : mood;
  const sittingActive = isSitting && !isDragging && !isHeld && !isWalking && !isJumping;
  const walkingActive =
    shouldAnimate &&
    isWalking &&
    !sittingActive &&
    !isDragging &&
    !isHeld &&
    !isJumping &&
    !isSpeaking &&
    activeMood !== 'sleeping';
  const clampedEyeX = eyeOffset
    ? Math.max(-2.1, Math.min(2.1, facing === 'left' ? -eyeOffset.x : eyeOffset.x))
    : 0;
  const clampedEyeY = eyeOffset ? Math.max(-1.5, Math.min(1.5, eyeOffset.y)) : 0;
  const isPowerHands =
    isHeld ||
    isDragging ||
    isSpeaking ||
    activeMood === 'welcome' ||
    activeMood === 'payment_success' ||
    activeMood === 'celebration' ||
    activeMood === 'goodbye' ||
    activeMood === 'papo_pay' ||
    activeMood === 'papo_ticket';

  const isTransitMood =
    activeMood === 'papo_ride' ||
    activeMood === 'papo_daladala' ||
    activeMood === 'papo_bus';

  const hasCustomHat =
    activeMood === 'papo_food' ||
    activeMood === 'papo_fix' ||
    activeMood === 'papo_med' ||
    activeMood === 'papo_stay';

  const showNightCap = isNightMode && activeMood === 'sleeping' && !hasCustomHat;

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

  // Body container animation per mood
  const getContainerAnimation = () => {
    if (isDragging) return { y: -4, rotate: 8, scale: 1.06 };
    if (isHeld) return { y: -3, scale: 1.09, rotate: 0 };
    if (!shouldAnimate) return { y: 0, rotate: 0, scale: 1, scaleX: 1, scaleY: 1 };
    if (isJumping) {
      return {
        y: [0, -24, 4, -8, 0],
        scaleX: [1, 0.9, 1.15, 0.96, 1],
        scaleY: [1, 1.14, 0.84, 1.05, 1],
        rotate: [0, -10, 6, -2, 0],
      };
    }
    if (justLanded) {
      return {
        y: [0, 5, -5, 0],
        scaleX: [1, 1.2, 0.94, 1],
        scaleY: [1, 0.78, 1.08, 1],
        rotate: [0, 3, -2, 0],
      };
    }
    if (walkingActive) return { y: [0, -3.5, 0], rotate: [-3, 3, -3], scale: 1 };
    if (sittingActive) {
      if (activeMood === 'sleeping') return { y: [0, 1, 0], rotate: [-2.5, 2.5, -2.5], scale: 1 };
      if (activeMood === 'payment_success' || activeMood === 'celebration') {
        return { y: [0, -3.5, 0], rotate: [-3, 3, -3], scale: [1, 1.04, 1] };
      }
      return { y: [0, -1.6, 0], rotate: [-1.1, 1.1, -1.1], scale: 1 };
    }

    switch (activeMood) {
      case 'welcome':
        return { y: [0, -6, 0, -4, 0], rotate: [-2, 3, -2], scale: 1.03 };
      case 'payment_success':
        return { y: [0, -11, 0, -9, 0], rotate: [-3, 3, -3], scale: [1, 1.06, 1] };
      case 'payment_failed':
        return { y: [0, 2.5, 0], rotate: [-2, 2, -2], scale: 0.98 };
      case 'papo_ride':
        return { y: [0, -5, 0, -5, 0], rotate: 9, x: -6 };
      case 'papo_send':
        return { y: [0, -4, 0, -4, 0], rotate: 6, x: [0, 2, 0] };
      case 'papo_daladala':
      case 'papo_bus':
        return { y: [0, -3.5, 0], rotate: [-2, 2, -2], x: -5 };
      case 'papo_food':
      case 'papo_mart':
      case 'papo_mall':
        return { y: [0, -4.5, 0], rotate: [-2, 2, -2] };
      case 'papo_pay':
      case 'papo_ticket':
      case 'papo_3d':
      case 'papo_map':
        return { y: [0, -5, 0], rotate: [-2, 3, -2], scale: [1, 1.03, 1] };
      case 'papo_med':
      case 'papo_style':
      case 'papo_fix':
      case 'papo_stay':
      case 'papo_print':
      case 'papo_rent':
        return { y: [0, -4, 0], rotate: [-1.5, 2, -1.5] };
      case 'celebration':
        return { y: [0, -7, 0, -6, 0], rotate: [-7, 7, -7], scale: [1, 1.05, 1] };
      case 'sleeping':
        return { y: [0, 1.5, 0], rotate: [-3.5, 2.5, -3.5], scaleY: [1, 1.03, 1] };
      case 'thinking':
        return { y: [0, -2, 0], rotate: -4 };
      case 'talking':
        return { y: [0, -3, 0], rotate: [-1.5, 1.5, -1.5] };
      case 'goodbye':
        return { y: [0, -5, 0], rotate: [-2, 4, -2] };
      case 'idle':
      default:
        return { y: [0, -4.5, 0], scaleY: [1, 1.025, 1], rotate: 0 };
    }
  };

  const getContainerTransition = () => {
    if (isDragging || isHeld) return { type: 'spring' as const, stiffness: 360, damping: 20 };
    if (!shouldAnimate) return { duration: 0.2 };
    if (isJumping) return { duration: 0.62, times: [0, 0.35, 0.62, 0.82, 1], ease: 'easeOut' as const };
    if (justLanded) return { duration: 0.38, times: [0, 0.32, 0.68, 1], ease: 'easeOut' as const };
    if (walkingActive) return { duration: 0.42, repeat: Infinity, ease: 'easeInOut' as const };
    if (sittingActive) {
      if (activeMood === 'sleeping') return { duration: 3.4, repeat: Infinity, ease: 'easeInOut' as const };
      if (activeMood === 'payment_success' || activeMood === 'celebration') {
        return { duration: 0.72, repeat: Infinity, ease: 'easeInOut' as const };
      }
      return { duration: 2.6, repeat: Infinity, ease: 'easeInOut' as const };
    }

    switch (activeMood) {
      case 'payment_success':
        return { duration: 0.85, repeat: Infinity, ease: 'easeInOut' as const };
      case 'celebration':
        return { duration: 0.72, repeat: Infinity, ease: 'easeInOut' as const };
      case 'papo_ride':
      case 'papo_send':
        return { duration: 0.44, repeat: Infinity, ease: 'easeInOut' as const };
      case 'papo_daladala':
      case 'papo_bus':
        return { duration: 0.9, repeat: Infinity, ease: 'easeInOut' as const };
      case 'sleeping':
        return { duration: 3.2, repeat: Infinity, ease: 'easeInOut' as const };
      case 'welcome':
      case 'goodbye':
        return { duration: 1.4, repeat: Infinity, ease: 'easeInOut' as const };
      case 'talking':
        return { duration: 0.9, repeat: Infinity, ease: 'easeInOut' as const };
      default:
        return { duration: 2.3, repeat: Infinity, ease: 'easeInOut' as const };
    }
  };

  // Leg animations per mood
  const getLeftLegAnimate = () => {
    if (isDragging) return { rotate: [12, 18, 12] };
    if (isHeld) return { rotate: [-6, 6, -6] };
    if (!shouldAnimate) return undefined;
    if (walkingActive) return { rotate: [-24, 24, -24] };
    if (sittingActive) {
      if (activeMood === 'sleeping') return { rotate: [0, 2, 0] };
      if (activeMood === 'celebration' || activeMood === 'payment_success') return { rotate: [-18, 20, -18] };
      return { rotate: [-10, 14, -10] };
    }
    switch (activeMood) {
      case 'papo_ride':
        return { rotate: [-32, 28, -32] };
      case 'papo_send':
        return { rotate: [-22, 20, -22] };
      case 'payment_success':
      case 'papo_mall':
      case 'papo_ticket':
        return { rotate: [-14, 10, -14] };
      case 'celebration':
        return { rotate: [-16, 14, -16] };
      case 'sleeping':
        return { rotate: 0 };
      default:
        return { rotate: [-4, 4, -4] };
    }
  };

  const getRightLegAnimate = () => {
    if (isDragging) return { rotate: [16, 22, 16] };
    if (isHeld) return { rotate: [6, -6, 6] };
    if (!shouldAnimate) return undefined;
    if (walkingActive) return { rotate: [24, -24, 24] };
    if (sittingActive) {
      if (activeMood === 'sleeping') return { rotate: [0, -2, 0] };
      if (activeMood === 'celebration' || activeMood === 'payment_success') return { rotate: [20, -18, 20] };
      return { rotate: [14, -10, 14] };
    }
    switch (activeMood) {
      case 'papo_ride':
        return { rotate: [28, -32, 28] };
      case 'papo_send':
        return { rotate: [20, -22, 20] };
      case 'payment_success':
      case 'papo_mall':
      case 'papo_ticket':
        return { rotate: [14, -10, 14] };
      case 'celebration':
        return { rotate: [16, -14, 16] };
      case 'sleeping':
        return { rotate: 0 };
      default:
        return { rotate: [4, -4, 4] };
    }
  };

  // Arm animations per mood
  const getLeftArmAnimate = () => {
    if (isDragging) return { rotate: [24, 34, 24] };
    if (isHeld) return { rotate: [16, 30, 16] };
    if (!shouldAnimate) return undefined;
    if (walkingActive) return { rotate: [20, -20, 20] };
    if (sittingActive && activeMood === 'idle') return { rotate: [-18, -12, -18] };
    switch (activeMood) {
      case 'welcome':
      case 'goodbye':
      case 'papo_daladala':
      case 'papo_bus':
        return { rotate: [-18, 28, -12, 28, -18] };
      case 'payment_success':
        return { rotate: [14, 44, 14] };
      case 'payment_failed':
        return { rotate: [-18, -12, -18] };
      case 'papo_ride':
        return { rotate: [-30, 28, -30] };
      case 'papo_send':
        return { rotate: [12, 22, 12] };
      case 'papo_mall':
      case 'papo_mart':
        return { rotate: [-10, 10, -10] };
      case 'papo_food':
        return { rotate: [-6, 8, -6] };
      case 'celebration':
        return { rotate: [-20, 32, -20] };
      case 'sleeping':
        return { rotate: [-18, -15, -18] };
      case 'thinking':
        return { rotate: [-14, -10, -14] };
      case 'talking':
        return { rotate: [-8, 20, -4, 16, -8] };
      default:
        return { rotate: [-10, 14, -10] };
    }
  };

  const getRightArmAnimate = () => {
    if (isDragging) return { rotate: [-18, -28, -18] };
    if (isHeld) return { rotate: [-52, -70, -52] };
    if (!shouldAnimate) return undefined;
    if (walkingActive) return { rotate: [-20, 20, -20] };
    if (sittingActive && activeMood === 'idle') return { rotate: [18, 12, 18] };
    switch (activeMood) {
      case 'welcome':
      case 'goodbye':
        return { rotate: [10, -18, 10] };
      case 'payment_success':
        return { rotate: [-14, -44, -14] };
      case 'payment_failed':
        return { rotate: [18, 12, 18] };
      case 'papo_ride':
        return { rotate: [28, -30, 28] };
      case 'papo_send':
        return { rotate: [-12, -22, -12] };
      case 'papo_food':
      case 'papo_mart':
      case 'papo_pay':
      case 'papo_stay':
        return { rotate: [-12, -4, -12] };
      case 'papo_fix':
      case 'papo_style':
      case 'papo_ticket':
      case 'papo_rent':
        return { rotate: [-24, -42, -24] };
      case 'celebration':
        return { rotate: [20, -34, 20] };
      case 'sleeping':
        return { rotate: [18, 15, 18] };
      case 'thinking':
        return { rotate: [-44, -48, -44] };
      case 'talking':
        return { rotate: [12, -22, 8, -18, 12] };
      default:
        return { rotate: [8, -14, 8] };
    }
  };

  const armDuration =
    walkingActive
      ? 0.42
      : isDragging || activeMood === 'papo_ride' || activeMood === 'payment_success' || activeMood === 'celebration'
      ? 0.38
      : isHeld ||
        activeMood === 'welcome' ||
        activeMood === 'goodbye' ||
        activeMood === 'papo_fix' ||
        activeMood === 'papo_style' ||
        activeMood === 'papo_ticket'
      ? 0.65
      : activeMood === 'talking'
      ? 0.85
      : activeMood === 'sleeping'
      ? 3.0
      : 1.8;

  const legDuration =
    walkingActive
      ? 0.42
      : sittingActive
      ? activeMood === 'celebration' || activeMood === 'payment_success'
        ? 0.55
        : activeMood === 'sleeping'
        ? 3.2
        : 1.35
      : activeMood === 'papo_ride'
      ? 0.28
      : activeMood === 'papo_send'
      ? 0.36
      : activeMood === 'celebration' || activeMood === 'payment_success'
      ? 0.45
      : 1.8;

  return (
    <motion.div
      className={`relative inline-flex items-center justify-center select-none ${className}`}
      style={{ width: size, height }}
      animate={getContainerAnimation()}
      transition={getContainerTransition()}
    >
      <svg
        width={size}
        height={height}
        viewBox="0 0 120 148"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`w-full h-full overflow-visible drop-shadow-[0_10px_14px_rgba(15,23,42,0.34)] transition-transform duration-200 ${
          facing === 'left' ? '-scale-x-100' : 'scale-x-100'
        }`}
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

        {/* Ground / Hover Shadow (or Animated Asphalt Road Strip for Transit Services) */}
        {isTransitMood ? (
          <g>
            <rect x="-12" y="139" width="154" height="8" rx="4" fill="#1E293B" stroke="#0F172A" strokeWidth="1.5" />
            <motion.g
              animate={shouldAnimate ? { x: [0, -24] } : undefined}
              transition={shouldAnimate ? { duration: 0.45, repeat: Infinity, ease: 'linear' } : undefined}
            >
              <rect x="0" y="142" width="12" height="2.2" rx="1" fill="#F8FAFC" fillOpacity="0.85" />
              <rect x="24" y="142" width="12" height="2.2" rx="1" fill="#F8FAFC" fillOpacity="0.85" />
              <rect x="48" y="142" width="12" height="2.2" rx="1" fill="#F8FAFC" fillOpacity="0.85" />
              <rect x="72" y="142" width="12" height="2.2" rx="1" fill="#F8FAFC" fillOpacity="0.85" />
              <rect x="96" y="142" width="12" height="2.2" rx="1" fill="#F8FAFC" fillOpacity="0.85" />
              <rect x="120" y="142" width="12" height="2.2" rx="1" fill="#F8FAFC" fillOpacity="0.85" />
              <rect x="144" y="142" width="12" height="2.2" rx="1" fill="#F8FAFC" fillOpacity="0.85" />
            </motion.g>
          </g>
        ) : sittingActive ? (
          <motion.ellipse
            cx="60"
            cy="128"
            rx="27"
            ry="4.2"
            fill="#0F172A"
            fillOpacity="0.3"
            animate={shouldAnimate ? { scaleX: [1, 0.94, 1], opacity: [0.3, 0.22, 0.3] } : undefined}
            transition={shouldAnimate ? { duration: 2.6, repeat: Infinity, ease: 'easeInOut' } : undefined}
            style={{ transformBox: 'view-box', transformOrigin: '50% 86.5%' }}
          />
        ) : (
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
        )}

        {/* Running Dust Puffs for PapoRide Sprint & Walking Patrol */}
        {(activeMood === 'papo_ride' || walkingActive) && shouldAnimate && (
          <motion.g
            animate={{ x: [0, -12], opacity: [0.85, 0], scale: [0.65, 1.3] }}
            transition={{ duration: walkingActive ? 0.5 : 0.45, repeat: Infinity, ease: 'easeOut' }}
            style={{ transformBox: 'view-box', transformOrigin: '18% 90%' }}
          >
            <circle cx="24" cy="134" r={walkingActive ? 3.2 : 4.2} fill="#E2E8F0" fillOpacity="0.82" />
            <circle cx="15" cy="137" r={walkingActive ? 2.4 : 3.2} fill="#CBD5E1" fillOpacity="0.72" />
            <circle cx="10" cy="132" r={walkingActive ? 1.8 : 2.3} fill="#00D4FF" fillOpacity="0.55" />
          </motion.g>
        )}

        {/* Dragging Speed Sparkle Trail */}
        {isDragging && shouldAnimate && (
          <motion.g
            animate={{ opacity: [0.25, 1, 0.25], y: [0, 6, 12] }}
            transition={{ duration: 0.48, repeat: Infinity, ease: 'easeOut' }}
          >
            <circle cx="20" cy="126" r="2.2" fill="#FFD60A" />
            <circle cx="100" cy="120" r="2" fill="#00D4FF" />
            <circle cx="58" cy="148" r="2.4" fill="#FFFFFF" />
            <circle cx="88" cy="142" r="1.8" fill="#FF6B00" />
          </motion.g>
        )}

        {/* Subtle Nighttime Starlight Halo */}
        {isNightMode && (
          <motion.circle
            cx="60"
            cy={sittingActive ? '62' : '48'}
            r="48"
            fill="#6366F1"
            fillOpacity="0.12"
            animate={shouldAnimate ? { scale: [0.95, 1.07, 0.95], opacity: [0.1, 0.2, 0.1] } : undefined}
            transition={shouldAnimate ? { duration: 3.4, repeat: Infinity, ease: 'easeInOut' } : undefined}
            style={{ transformBox: 'view-box', transformOrigin: '50% 36%' }}
          />
        )}

        {/* HERO CHARACTER GROUP (Shifted left during transit, lowered onto ledge when sitting) */}
        <g transform={sittingActive ? 'translate(0, 15)' : isTransitMood ? 'translate(-12, 0)' : undefined}>
          {/* FLOWING TANZANIA SUPERHERO CAPE */}
          <motion.g
            animate={
              isDragging || activeMood === 'papo_ride' || activeMood === 'papo_send'
                ? { rotate: [4, 16, 4], skewX: [-8, -2, -8] }
                : activeMood === 'celebration' || activeMood === 'payment_success'
                ? { rotate: [-6, 6, -6] }
                : isHeld
                ? { rotate: [-4, 4, -4] }
                : shouldAnimate
                ? { rotate: [-2.5, 2.5, -2.5], skewX: [-1.5, 1.5, -1.5] }
                : undefined
            }
            transition={
              isDragging || activeMood === 'papo_ride' || activeMood === 'papo_send'
                ? { duration: 0.36, repeat: Infinity, ease: 'easeInOut' }
                : activeMood === 'celebration' || activeMood === 'payment_success'
                ? { duration: 0.55, repeat: Infinity, ease: 'easeInOut' }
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

          {/* SUPERHERO LEGS & CHUNKY BOOTS (Bent & Dangling over ledge when sitting) */}
          {sittingActive ? (
            <>
              {/* Left Seated Thigh + Dangling Boot */}
              <g>
                <rect x="33" y="101" width="23" height="14" rx="7" fill={`url(#suit-${uid})`} stroke="#151B30" strokeWidth="2.6" />
                <circle cx="38" cy="108" r="3" fill={palette.primary} stroke="#151B30" strokeWidth="1.5" />
                <motion.g
                  animate={getLeftLegAnimate()}
                  transition={shouldAnimate ? { duration: legDuration, repeat: Infinity, ease: 'easeInOut' } : undefined}
                  style={{ transformBox: 'view-box', transformOrigin: '34% 74.3%' }}
                >
                  <rect x="34" y="108" width="15" height="16" rx="6" fill={`url(#suit-${uid})`} stroke="#151B30" strokeWidth="2.6" />
                  <path d="M41.5 111 L41.5 122" stroke={palette.glow} strokeWidth="2" strokeLinecap="round" />
                  <path
                    d="M27 125 C27 120, 32 118, 40 118 C47 118, 50 121, 50 126 L50 132 C50 135, 47 137, 43 137 L30 137 C26 137, 24 133, 25 129 Z"
                    fill={`url(#boot-${uid})`}
                    stroke="#151B30"
                    strokeWidth="2.6"
                    strokeLinejoin="round"
                  />
                  <path d="M26 132 L49 132 L49 135 C49 136.5, 47 137, 44 137 L29 137 C27 137, 25.5 135, 26 132 Z" fill="#FFFFFF" stroke="#151B30" strokeWidth="1.5" />
                  <line x1="28" y1="136.2" x2="47" y2="136.2" stroke={palette.glow} strokeWidth="1.8" strokeLinecap="round" />
                </motion.g>
              </g>

              {/* Right Seated Thigh + Dangling Boot */}
              <g>
                <rect x="64" y="101" width="23" height="14" rx="7" fill={`url(#suit-${uid})`} stroke="#151B30" strokeWidth="2.6" />
                <circle cx="82" cy="108" r="3" fill={palette.primary} stroke="#151B30" strokeWidth="1.5" />
                <motion.g
                  animate={getRightLegAnimate()}
                  transition={shouldAnimate ? { duration: legDuration, repeat: Infinity, ease: 'easeInOut' } : undefined}
                  style={{ transformBox: 'view-box', transformOrigin: '66% 74.3%' }}
                >
                  <rect x="71" y="108" width="15" height="16" rx="6" fill={`url(#suit-${uid})`} stroke="#151B30" strokeWidth="2.6" />
                  <path d="M78.5 111 L78.5 122" stroke={palette.glow} strokeWidth="2" strokeLinecap="round" />
                  <path
                    d="M70 126 C70 121, 73 118, 80 118 C88 118, 93 120, 93 125 L95 129 C96 133, 94 137, 90 137 L77 137 C73 137, 70 135, 70 132 Z"
                    fill={`url(#boot-${uid})`}
                    stroke="#151B30"
                    strokeWidth="2.6"
                    strokeLinejoin="round"
                  />
                  <path d="M71 132 L94 132 C94.5 135, 93 137, 91 137 L76 137 C73 137, 71 136.5, 71 135 Z" fill="#FFFFFF" stroke="#151B30" strokeWidth="1.5" />
                  <line x1="73" y1="136.2" x2="92" y2="136.2" stroke={palette.glow} strokeWidth="1.8" strokeLinecap="round" />
                </motion.g>
              </g>
            </>
          ) : (
            <>
              {/* Left Leg */}
              <motion.g
                animate={getLeftLegAnimate()}
                transition={shouldAnimate ? { duration: legDuration, repeat: Infinity, ease: 'easeInOut' } : undefined}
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
                animate={getRightLegAnimate()}
                transition={shouldAnimate ? { duration: legDuration, repeat: Infinity, ease: 'easeInOut' } : undefined}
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
            </>
          )}

          {/* HERO LEFT ARM */}
          <motion.g
            animate={getLeftArmAnimate()}
            transition={shouldAnimate ? { duration: armDuration, repeat: Infinity, ease: 'easeInOut' } : undefined}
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

            {/* PapoMall Left Shopping Bag */}
            {activeMood === 'papo_mall' && (
              <g transform="translate(2, 69)">
                <path d="M6 4 C6 0, 14 0, 14 4" stroke="#FFD60A" strokeWidth="2" fill="none" />
                <rect x="2" y="4" width="16" height="17" rx="3" fill="#9333EA" stroke="#151B30" strokeWidth="2" />
                <circle cx="10" cy="12" r="2.2" fill="#FFD60A" />
              </g>
            )}

            {/* PapoMart Fresh Produce Basket in Left Hand */}
            {activeMood === 'papo_mart' && (
              <g transform="translate(0, 62)">
                <path d="M3 10 L21 10 L18 22 L6 22 Z" fill="#10B981" stroke="#151B30" strokeWidth="2" strokeLinejoin="round" />
                <circle cx="8.5" cy="8" r="3.4" fill="#EF4444" stroke="#151B30" strokeWidth="1.5" />
                <circle cx="15" cy="8" r="3" fill="#22C55E" stroke="#151B30" strokeWidth="1.5" />
                <rect x="10.5" y="4.5" width="3.5" height="5" rx="1" fill="#F97316" stroke="#151B30" strokeWidth="1.2" />
              </g>
            )}

            {shouldAnimate && activeMood !== 'sleeping' && activeMood !== 'papo_mall' && activeMood !== 'papo_mart' && (
              <motion.g
                animate={{
                  opacity: isPowerHands ? [0.65, 1, 0.65] : [0.22, 0.78, 0.22],
                  scale: isPowerHands ? [0.9, 1.28, 0.9] : [0.8, 1.08, 0.8],
                }}
                transition={{ duration: isPowerHands ? 0.55 : 1.4, repeat: Infinity, ease: 'easeInOut' }}
                style={{ transformBox: 'view-box', transformOrigin: '14% 39%' }}
              >
                <circle cx="17" cy="57" r={isPowerHands ? 4.4 : 2.6} fill={palette.glow} fillOpacity="0.45" />
                <circle cx="17" cy="57" r={isPowerHands ? 2.2 : 1.3} fill="#FFD60A" />
                <path d="M12 50 L8 44 M17 48 L16 40 M23 51 L28 46" stroke={palette.glow} strokeWidth="1.8" strokeLinecap="round" />
                {isPowerHands && (
                  <>
                    <path d="M9 56 L2 54 M24 57 L30 55" stroke="#FFD60A" strokeWidth="1.7" strokeLinecap="round" />
                    <circle cx="7" cy="43" r="1.4" fill="#FFD60A" />
                    <circle cx="16" cy="39" r="1.3" fill="#FFFFFF" />
                  </>
                )}
              </motion.g>
            )}
          </motion.g>

          {/* HERO RIGHT ARM (With Service Props & Tools) */}
          <motion.g
            animate={getRightArmAnimate()}
            transition={shouldAnimate ? { duration: armDuration, repeat: Infinity, ease: 'easeInOut' } : undefined}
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

            {/* PapoFood Steaming Meal Plate */}
            {activeMood === 'papo_food' && (
              <g transform="translate(88, 42)">
                <ellipse cx="15" cy="21" rx="14" ry="4.5" fill="#F8FAFC" stroke="#151B30" strokeWidth="2.2" />
                <path d="M5 19 C5 12, 25 12, 25 19 Z" fill="#FF6B00" stroke="#151B30" strokeWidth="1.8" />
                <circle cx="12" cy="16" r="2.2" fill="#22C55E" />
                <circle cx="18" cy="16.5" r="2" fill="#FFD60A" />
                <motion.path
                  d="M11 9 Q9 5 11 2 M16 8 Q14 4 16 1 M20 9 Q18 5 20 2"
                  stroke="#00D4FF"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  fill="none"
                  animate={shouldAnimate ? { y: [0, -3, 0], opacity: [0.4, 1, 0.4] } : undefined}
                  transition={shouldAnimate ? { duration: 1.2, repeat: Infinity } : undefined}
                />
              </g>
            )}

            {/* PapoPay Tap Card & NFC Waves */}
            {activeMood === 'papo_pay' && (
              <g transform="translate(92, 46)">
                <rect x="0" y="6" width="22" height="14" rx="3" fill="#10B981" stroke="#151B30" strokeWidth="2" />
                <rect x="3" y="9.5" width="5.5" height="4" rx="1" fill="#FFD60A" />
                <path d="M24 9 Q28 13 24 17 M27 6 Q33 13 27 20" stroke="#00D4FF" strokeWidth="2" strokeLinecap="round" fill="none" />
              </g>
            )}

            {/* PapoSend Express Parcel Box */}
            {activeMood === 'papo_send' && (
              <g transform="translate(88, 44)">
                <rect x="0" y="6" width="21" height="18" rx="3" fill="#F59E0B" stroke="#151B30" strokeWidth="2.2" />
                <line x1="0" y1="12" x2="21" y2="12" stroke="#151B30" strokeWidth="1.8" />
                <rect x="7" y="6" width="7" height="18" fill="#FEF3C7" fillOpacity="0.8" />
                <path d="M-8 10 L-2 10 M-10 15 L-2 15" stroke="#00D4FF" strokeWidth="2" strokeLinecap="round" />
              </g>
            )}

            {/* PapoStyle Snipping Scissors */}
            {activeMood === 'papo_style' && (
              <g transform="translate(92, 40)">
                <circle cx="5" cy="20" r="3.5" fill="none" stroke="#EC4899" strokeWidth="2.4" />
                <circle cx="14" cy="20" r="3.5" fill="none" stroke="#EC4899" strokeWidth="2.4" />
                <line x1="6" y1="17" x2="15" y2="3" stroke="#E2E8F0" strokeWidth="2.6" strokeLinecap="round" />
                <line x1="13" y1="17" x2="4" y2="3" stroke="#94A3B8" strokeWidth="2.6" strokeLinecap="round" />
              </g>
            )}

            {/* PapoFix Silver Wrench */}
            {activeMood === 'papo_fix' && (
              <g transform="translate(94, 38)">
                <path
                  d="M6 22 L6 9 C3 7, 3 2, 7 1 L7 5 L11 5 L11 1 C15 2, 15 7, 12 9 L12 22 Z"
                  fill="#E2E8F0"
                  stroke="#151B30"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <circle cx="9" cy="19" r="1.4" fill="#FF6B00" />
              </g>
            )}

            {/* PapoStay / PapoRent Golden Key */}
            {(activeMood === 'papo_stay' || activeMood === 'papo_rent') && (
              <g transform="translate(95, 42)">
                <circle cx="8" cy="8" r="5.5" fill="#FFD60A" stroke="#151B30" strokeWidth="2" />
                <circle cx="8" cy="8" r="2" fill="#151B30" />
                <path d="M12.5 11.5 L22 21 M17.5 16.5 L20.5 14 M19.5 18.5 L22.5 16" stroke="#FFD60A" strokeWidth="2.6" strokeLinecap="round" />
                {activeMood === 'papo_rent' && (
                  <path d="M15 3 Q19 0 22 4" stroke="#00D4FF" strokeWidth="2" strokeLinecap="round" fill="none" />
                )}
              </g>
            )}

            {/* PapoTicket VIP Ticket */}
            {activeMood === 'papo_ticket' && (
              <g transform="translate(91, 41) rotate(-14)">
                <rect x="0" y="0" width="23" height="14" rx="2.5" fill="#FFD60A" stroke="#151B30" strokeWidth="2" />
                <line x1="7" y1="0" x2="7" y2="14" stroke="#151B30" strokeWidth="1.5" strokeDasharray="2 2" />
                <path d="M15 4 L16 6.5 L18.5 6.8 L16.5 8.5 L17 11 L15 9.6 L13 11 L13.5 8.5 L11.5 6.8 L14 6.5 Z" fill="#FF6B00" />
              </g>
            )}

            {/* PapoMall Right Shopping Bag */}
            {activeMood === 'papo_mall' && (
              <g transform="translate(98, 68)">
                <path d="M6 4 C6 0, 14 0, 14 4" stroke="#00D4FF" strokeWidth="2" fill="none" />
                <rect x="2" y="4" width="16" height="17" rx="3" fill="#EC4899" stroke="#151B30" strokeWidth="2" />
                <circle cx="10" cy="12" r="2.2" fill="#FFFFFF" />
              </g>
            )}

            {shouldAnimate &&
              activeMood !== 'sleeping' &&
              activeMood !== 'papo_food' &&
              activeMood !== 'thinking' &&
              activeMood !== 'papo_mall' && (
                <motion.g
                  animate={{
                    opacity: isPowerHands ? [0.65, 1, 0.65] : [0.22, 0.78, 0.22],
                    scale: isPowerHands ? [0.9, 1.28, 0.9] : [0.8, 1.08, 0.8],
                  }}
                  transition={{ duration: isPowerHands ? 0.55 : 1.4, delay: 0.25, repeat: Infinity, ease: 'easeInOut' }}
                  style={{ transformBox: 'view-box', transformOrigin: '86% 39%' }}
                >
                  <circle cx="103" cy="57" r={isPowerHands ? 4.4 : 2.6} fill={palette.glow} fillOpacity="0.45" />
                  <circle cx="103" cy="57" r={isPowerHands ? 2.2 : 1.3} fill="#FFD60A" />
                  <path d="M108 50 L112 44 M103 48 L104 40 M97 51 L92 46" stroke={palette.glow} strokeWidth="1.8" strokeLinecap="round" />
                  {isPowerHands && (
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

          {/* CUTE STAR ANTENNA ON TOP (Replaced cleanly by Service Hats or Nightcap when worn) */}
          {!hasCustomHat && !showNightCap && (
            <>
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
              {activeMood === 'papo_daladala' && shouldAnimate && (
                <motion.g
                  animate={{ opacity: [0.2, 1, 0.2], scale: [0.9, 1.25, 0.9] }}
                  transition={{ duration: 1.1, repeat: Infinity }}
                  style={{ transformBox: 'view-box', transformOrigin: '50% 6.76%' }}
                >
                  <circle cx="60" cy="10" r="14" stroke="#10B981" strokeWidth="1.5" strokeDasharray="3 3" fill="none" />
                </motion.g>
              )}
            </>
          )}

          {/* HEADPHONE / HERO EAR PODS */}
          <rect x="23" y="42" width="10" height="20" rx="5" fill={palette.suit} stroke="#151B30" strokeWidth="2.8" />
          <circle cx="27.2" cy="52" r="3" fill="none" stroke={palette.glow} strokeWidth="1.8" />
          <rect x="87" y="42" width="10" height="20" rx="5" fill={palette.suit} stroke="#151B30" strokeWidth="2.8" />
          <circle cx="92.8" cy="52" r="3" fill="none" stroke={palette.glow} strokeWidth="1.8" />

          {/* ROUND CUTE HERO HELMET HEAD */}
          <ellipse cx="60" cy="51" rx="30" ry="26" fill={`url(#helmet-${uid})`} stroke="#151B30" strokeWidth="3.2" />
          <path d="M47 26.5 Q60 22.5 73 26.5 L70 31.5 Q60 29 50 31.5 Z" fill={palette.suit} stroke="#151B30" strokeWidth="1.8" />
          <ellipse cx="42" cy="36" rx="5.5" ry="2.8" transform="rotate(-24 42 36)" fill="#FFFFFF" fillOpacity="0.48" />

          {/* SERVICE HEADWEAR PROPS */}
          {/* PapoFood Puffy Chef Hat */}
          {activeMood === 'papo_food' && (
            <g transform="translate(0, -2)">
              <path
                d="M40 28 C33 22, 35 12, 44 12 C46 5, 55 3, 60 6 C65 3, 74 5, 76 12 C85 12, 87 22, 80 28 Z"
                fill="#FFFFFF"
                stroke="#151B30"
                strokeWidth="2.6"
                strokeLinejoin="round"
              />
              <rect x="42" y="24" width="36" height="6" rx="2.5" fill="#F1F5F9" stroke="#151B30" strokeWidth="2.2" />
              <line x1="52" y1="14" x2="52" y2="23" stroke="#CBD5E1" strokeWidth="1.6" strokeLinecap="round" />
              <line x1="60" y1="12" x2="60" y2="23" stroke="#CBD5E1" strokeWidth="1.6" strokeLinecap="round" />
              <line x1="68" y1="14" x2="68" y2="23" stroke="#CBD5E1" strokeWidth="1.6" strokeLinecap="round" />
            </g>
          )}

          {/* PapoFix Safety Hard-Hat */}
          {activeMood === 'papo_fix' && (
            <g transform="translate(0, -2)">
              <path
                d="M36 28 C37 14, 47 9, 60 9 C73 9, 83 14, 84 28 Z"
                fill="#FACC15"
                stroke="#151B30"
                strokeWidth="2.6"
              />
              <path d="M55 9 L65 9 L63 26 L57 26 Z" fill="#EAB308" stroke="#151B30" strokeWidth="1.6" />
              <rect x="33" y="25" width="54" height="5" rx="2.5" fill="#FDE047" stroke="#151B30" strokeWidth="2.2" />
            </g>
          )}

          {/* PapoMed Paramedic Cap with Medical Cross */}
          {activeMood === 'papo_med' && (
            <g transform="translate(0, -1)">
              <path d="M40 28 L43 13 C45 10, 75 10, 77 13 L80 28 Z" fill="#FFFFFF" stroke="#151B30" strokeWidth="2.4" strokeLinejoin="round" />
              <rect x="57.5" y="14" width="5" height="11" rx="1" fill="#EF4444" />
              <rect x="54.5" y="17" width="11" height="5" rx="1" fill="#EF4444" />
            </g>
          )}

          {/* PapoStay VIP Concierge Bellhop Cap */}
          {activeMood === 'papo_stay' && (
            <g transform="translate(0, -1)">
              <path d="M44 27 L46 14 L74 14 L76 27 Z" fill="#4F46E5" stroke="#151B30" strokeWidth="2.4" strokeLinejoin="round" />
              <rect x="44" y="23" width="32" height="4.5" rx="1.5" fill="#FFD60A" stroke="#151B30" strokeWidth="1.8" />
              <circle cx="60" cy="18.5" r="2.2" fill="#FFD60A" />
            </g>
          )}

          {/* Cozy Star-Trimmed Nightcap (Nighttime Sleeping Mode) */}
          {showNightCap && (
            <g transform="translate(0, -2)">
              <path
                d="M34 33 C40 12, 62 4, 82 14 C92 19, 95 27, 94 31 C86 24, 78 26, 70 29 C58 26, 46 27, 34 33 Z"
                fill="#312E81"
                stroke="#151B30"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
              <rect x="33" y="27" width="49" height="7" rx="3.5" fill="#F8FAFC" stroke="#151B30" strokeWidth="2.1" />
              <path d="M56 17 L57.2 19.6 L60 19.9 L57.9 21.8 L58.5 24.5 L56 23.1 L53.5 24.5 L54.1 21.8 L52 19.9 L54.8 19.6 Z" fill="#FFD60A" />
              <circle cx="95" cy="31" r="4.5" fill="#FDE68A" stroke="#151B30" strokeWidth="1.8" />
            </g>
          )}

          {/* BRIGHT FRIENDLY FACE */}
          <path
            d="M34 52 C34 38, 46 33, 60 33 C74 33, 86 38, 86 52 C86 66, 75 73, 60 73 C45 73, 34 66, 34 52 Z"
            fill="#FFFFFF"
            stroke="#151B30"
            strokeWidth="2.6"
          />

          {/* Eyebrows */}
          {activeMood === 'payment_failed' ? (
            <>
              <path d="M42 45 Q48 42 54 41" stroke="#151B30" strokeWidth="2.3" strokeLinecap="round" fill="none" />
              <path d="M66 41 Q72 42 78 45" stroke="#151B30" strokeWidth="2.3" strokeLinecap="round" fill="none" />
            </>
          ) : activeMood === 'thinking' ? (
            <>
              <path d="M42 44 Q48 41 53 43" stroke="#151B30" strokeWidth="2.2" strokeLinecap="round" fill="none" />
              <path d="M67 42 Q73 38 78 42" stroke="#151B30" strokeWidth="2.2" strokeLinecap="round" fill="none" />
            </>
          ) : (
            <>
              <path d="M42 44 Q48 41 53 44" stroke="#151B30" strokeWidth="2.2" strokeLinecap="round" fill="none" />
              <path d="M67 44 Q72 41 78 44" stroke="#151B30" strokeWidth="2.2" strokeLinecap="round" fill="none" />
            </>
          )}

          {/* Eyes (or Papo3D Futuristic VR Visor) */}
          {activeMood === 'papo_3d' ? (
            <g>
              <rect x="37" y="43" width="46" height="16" rx="7" fill="#0F172A" stroke="#00D4FF" strokeWidth="2.2" />
              <path d="M42 47 L56 47 L52 55 L42 55 Z" fill="#00D4FF" fillOpacity="0.65" />
              <path d="M63 47 L78 47 L78 55 L67 55 Z" fill="#E879F9" fillOpacity="0.65" />
              <line x1="40" y1="51" x2="80" y2="51" stroke="#FFFFFF" strokeOpacity="0.4" strokeWidth="1" />
            </g>
          ) : isHeld || activeMood === 'payment_success' || activeMood === 'celebration' || activeMood === 'papo_ticket' ? (
            <g>
              <path d="M42 53 Q48.5 46 55 53" stroke="#151B30" strokeWidth="3.2" strokeLinecap="round" fill="none" />
              <path d="M65 53 Q71.5 46 78 53" stroke="#151B30" strokeWidth="3.2" strokeLinecap="round" fill="none" />
            </g>
          ) : activeMood === 'sleeping' ? (
            <g>
              <path d="M42 52 Q48.5 57 55 52" stroke="#151B30" strokeWidth="3" strokeLinecap="round" fill="none" />
              <path d="M65 52 Q71.5 57 78 52" stroke="#151B30" strokeWidth="3" strokeLinecap="round" fill="none" />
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
              <circle
                cx={(activeMood === 'thinking' ? 50 : 48.5) + clampedEyeX}
                cy={(activeMood === 'thinking' ? 50.5 : 52) + clampedEyeY}
                r="3.6"
                fill="#0F172A"
              />
              <circle cx={46.6 + clampedEyeX * 0.5} cy={49.7 + clampedEyeY * 0.5} r="1.9" fill="#FFFFFF" />
              <circle cx={50.8 + clampedEyeX * 0.5} cy={54.2 + clampedEyeY * 0.5} r="0.95" fill="#FFFFFF" />

              <circle cx="71.5" cy="52" r="7.2" fill="#151B30" />
              <circle cx="71.5" cy="52" r="5.5" fill="#0284C7" />
              <circle
                cx={(activeMood === 'thinking' ? 73 : 71.5) + clampedEyeX}
                cy={(activeMood === 'thinking' ? 50.5 : 52) + clampedEyeY}
                r="3.6"
                fill="#0F172A"
              />
              <circle cx={69.6 + clampedEyeX * 0.5} cy={49.7 + clampedEyeY * 0.5} r="1.9" fill="#FFFFFF" />
              <circle cx={73.8 + clampedEyeX * 0.5} cy={54.2 + clampedEyeY * 0.5} r="0.95" fill="#FFFFFF" />
            </motion.g>
          )}

          {/* Cute Rosy Cheeks */}
          <ellipse cx="40.5" cy="60" rx="4.2" ry="2.2" fill="#FB7185" fillOpacity={isHeld || activeMood === 'celebration' ? '0.8' : '0.55'} />
          <ellipse cx="79.5" cy="60" rx="4.2" ry="2.2" fill="#FB7185" fillOpacity={isHeld || activeMood === 'celebration' ? '0.8' : '0.55'} />

          {/* Expressive Mouth */}
          {activeMood === 'talking' ? (
            <motion.g
              animate={
                shouldAnimate
                  ? {
                      scaleY: [0.45, 1.18, 0.65, 1.25, 0.5],
                      scaleX: [1.05, 0.85, 1.1, 0.9, 1.05],
                    }
                  : undefined
              }
              transition={shouldAnimate ? { duration: 0.42, repeat: Infinity, ease: 'easeInOut' } : undefined}
              style={{ transformBox: 'view-box', transformOrigin: '50% 42%' }}
            >
              <ellipse cx="60" cy="63" rx="6.5" ry="5" fill="#991B1B" stroke="#151B30" strokeWidth="2.2" />
              <ellipse cx="60" cy="65.2" rx="3.8" ry="1.8" fill="#FB7185" />
            </motion.g>
          ) : activeMood === 'payment_failed' ? (
            <path d="M53 65 Q60 59 67 65" stroke="#151B30" strokeWidth="2.8" strokeLinecap="round" fill="none" />
          ) : activeMood === 'sleeping' ? (
            <circle cx="60" cy="63" r="2.6" fill="#991B1B" stroke="#151B30" strokeWidth="2" />
          ) : activeMood === 'thinking' ? (
            <path d="M55 62.5 Q60 61.5 65 62.5" stroke="#151B30" strokeWidth="2.6" strokeLinecap="round" fill="none" />
          ) : isHeld ||
            isDragging ||
            activeMood === 'welcome' ||
            activeMood === 'payment_success' ||
            activeMood === 'celebration' ||
            activeMood === 'goodbye' ||
            activeMood === 'papo_ride' ||
            activeMood === 'papo_ticket' ||
            activeMood === 'papo_mall' ? (
            <>
              <path d="M52 60 Q60 69 68 60 Z" fill="#991B1B" stroke="#151B30" strokeWidth="2.2" strokeLinejoin="round" />
              <path d="M55 64 Q60 67 65 64" fill="#FB7185" />
            </>
          ) : (
            <path d="M53.5 61 Q60 67 66.5 61" stroke="#151B30" strokeWidth="2.8" strokeLinecap="round" fill="none" />
          )}
        </g>

        {/* EXTRA MOOD & SERVICE STORYTELLING PROPS */}

        {/* Payment Success Checkmark Badge */}
        {activeMood === 'payment_success' && (
          <motion.g
            initial={{ scale: 0.6, opacity: 0 }}
            animate={shouldAnimate ? { scale: [0.95, 1.12, 0.95], y: [0, -3, 0], opacity: 1 } : { opacity: 1 }}
            transition={shouldAnimate ? { duration: 0.9, repeat: Infinity } : undefined}
            style={{ transformBox: 'view-box', transformOrigin: '86% 18%' }}
          >
            <circle cx="103" cy="24" r="11" fill="#10B981" stroke="#151B30" strokeWidth="2.4" />
            <path d="M97.5 24.5 L101.5 28.5 L108.5 20.5" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </motion.g>
        )}

        {/* Payment Failed Alert Badge */}
        {activeMood === 'payment_failed' && (
          <motion.g
            animate={shouldAnimate ? { rotate: [-6, 6, -6] } : undefined}
            transition={shouldAnimate ? { duration: 0.7, repeat: Infinity } : undefined}
            style={{ transformBox: 'view-box', transformOrigin: '86% 18%' }}
          >
            <circle cx="103" cy="24" r="10.5" fill="#EF4444" stroke="#151B30" strokeWidth="2.4" />
            <line x1="103" y1="18.5" x2="103" y2="25" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" />
            <circle cx="103" cy="28.8" r="1.5" fill="#FFFFFF" />
          </motion.g>
        )}

        {/* Thinking Glowing Lightbulb */}
        {activeMood === 'thinking' && (
          <motion.g
            animate={shouldAnimate ? { y: [0, -3, 0], scale: [0.96, 1.08, 0.96] } : undefined}
            transition={shouldAnimate ? { duration: 1.3, repeat: Infinity, ease: 'easeInOut' } : undefined}
            style={{ transformBox: 'view-box', transformOrigin: '87% 14%' }}
          >
            <line x1="104" y1="2" x2="104" y2="6" stroke="#FFD60A" strokeWidth="2" strokeLinecap="round" />
            <line x1="92" y1="9" x2="95" y2="11" stroke="#FFD60A" strokeWidth="2" strokeLinecap="round" />
            <line x1="116" y1="9" x2="113" y2="11" stroke="#FFD60A" strokeWidth="2" strokeLinecap="round" />
            <path
              d="M97 16 C97 11, 111 11, 111 16 C111 19, 108 21, 108 24 L100 24 C100 21, 97 19, 97 16 Z"
              fill="#FFD60A"
              stroke="#151B30"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <rect x="100.5" y="24" width="7" height="3.5" rx="1.5" fill="#94A3B8" stroke="#151B30" strokeWidth="1.6" />
          </motion.g>
        )}

        {/* Sleeping Floating Zzz Bubbles */}
        {activeMood === 'sleeping' && (
          <motion.g
            animate={shouldAnimate ? { y: [0, -7, 0], opacity: [0.4, 1, 0.4] } : undefined}
            transition={shouldAnimate ? { duration: 2.2, repeat: Infinity, ease: 'easeInOut' } : undefined}
          >
            <text x="90" y="26" fill="#00D4FF" stroke="#151B30" strokeWidth="0.6" fontSize="11" fontWeight="900">Z</text>
            <text x="99" y="18" fill="#FFD60A" stroke="#151B30" strokeWidth="0.6" fontSize="13" fontWeight="900">z</text>
            <text x="108" y="10" fill="#FFFFFF" stroke="#151B30" strokeWidth="0.6" fontSize="10" fontWeight="900">z</text>
          </motion.g>
        )}

        {/* Celebration Tanzanian Dance Music Notes & Live Confetti Burst */}
        {(activeMood === 'celebration' || activeMood === 'payment_success') && (
          <g>
            {activeMood === 'celebration' && (
              <motion.g
                animate={shouldAnimate ? { y: [0, -5, 0], rotate: [-4, 4, -4] } : undefined}
                transition={shouldAnimate ? { duration: 0.75, repeat: Infinity } : undefined}
              >
                <text x="8" y="34" fill="#FFD60A" stroke="#151B30" strokeWidth="0.6" fontSize="14" fontWeight="900">♪</text>
                <text x="100" y="30" fill="#1EB53A" stroke="#151B30" strokeWidth="0.6" fontSize="15" fontWeight="900">♫</text>
              </motion.g>
            )}
            {shouldAnimate &&
              [
                { cx: 18, cy: 20, dx: -14, dy: -18, fill: '#00D4FF', r: 2.5, delay: 0 },
                { cx: 34, cy: 14, dx: -10, dy: -22, fill: '#FFD60A', r: 2.2, delay: 0.1 },
                { cx: 92, cy: 16, dx: 12, dy: -20, fill: '#FF6B00', r: 2.6, delay: 0.05 },
                { cx: 106, cy: 36, dx: 14, dy: -14, fill: '#10B981', r: 2.3, delay: 0.18 },
                { cx: 14, cy: 52, dx: -14, dy: -12, fill: '#FB7185', r: 2.1, delay: 0.24 },
                { cx: 102, cy: 58, dx: 12, dy: -16, fill: '#FFD60A', r: 2.2, delay: 0.3 },
              ].map((piece, idx) => (
                <motion.circle
                  key={idx}
                  cx={piece.cx}
                  cy={piece.cy}
                  r={piece.r}
                  fill={piece.fill}
                  animate={{
                    x: [0, piece.dx, piece.dx * 1.15],
                    y: [0, piece.dy, piece.dy + 22],
                    opacity: [0, 1, 0],
                    scale: [0.6, 1.15, 0.5],
                  }}
                  transition={{
                    duration: 1.25,
                    repeat: Infinity,
                    delay: piece.delay,
                    ease: 'easeOut',
                  }}
                />
              ))}
          </g>
        )}

        {/* UPGRADED PapoRide: Sleek Taxi Cab ahead of sprinting Hero with Headlight Beam & Spinning Wheels */}
        {activeMood === 'papo_ride' && (
          <motion.g
            transform="translate(76, 108)"
            animate={shouldAnimate ? { x: [0, 6, 0], y: [0, -1.8, 0] } : undefined}
            transition={shouldAnimate ? { duration: 0.44, repeat: Infinity, ease: 'easeInOut' } : undefined}
          >
            {/* Headlight Beam */}
            <polygon points="48,20 66,14 66,27" fill="#FEF08A" fillOpacity="0.45" />
            {/* Wind / Speed Streaks */}
            <line x1="-10" y1="15" x2="-1" y2="15" stroke="#00D4FF" strokeWidth="2.2" strokeLinecap="round" />
            <line x1="-14" y1="21" x2="-2" y2="21" stroke="#FFD60A" strokeWidth="2" strokeLinecap="round" />
            {/* TAXI Roof Sign */}
            <rect x="17" y="4" width="12" height="5" rx="2" fill="#151B30" stroke="#FFD60A" strokeWidth="1.3" />
            <line x1="20" y1="6.5" x2="26" y2="6.5" stroke="#FFD60A" strokeWidth="1.5" strokeLinecap="round" />
            {/* Aerodynamic Cab Body */}
            <path
              d="M2 20 C2 16, 6 15, 9 14 L15 8 C17 7, 29 7, 32 9 L39 15 L47 17 C50 18, 51 20, 50 24 L47 26 L4 26 C2 26, 2 23, 2 20 Z"
              fill="#FFB703"
              stroke="#151B30"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            {/* Orange Racing Stripe */}
            <path d="M5 20 L48 20" stroke="#FF6B00" strokeWidth="2.6" strokeLinecap="round" />
            {/* Cyan Windows */}
            <path d="M13 14 L17 9.5 L29 9.5 L35 14 Z" fill="#BAE6FD" stroke="#151B30" strokeWidth="1.5" strokeLinejoin="round" />
            <line x1="23" y1="9.5" x2="23" y2="14" stroke="#151B30" strokeWidth="1.4" />
            {/* Spinning Wheels */}
            <motion.g
              animate={shouldAnimate ? { rotate: [0, 360] } : undefined}
              transition={shouldAnimate ? { duration: 0.45, repeat: Infinity, ease: 'linear' } : undefined}
              style={{ transformBox: 'view-box', transformOrigin: '13px 27px' }}
            >
              <circle cx="13" cy="27" r="5.2" fill="#151B30" stroke="#FFFFFF" strokeWidth="1.5" />
              <line x1="10" y1="27" x2="16" y2="27" stroke="#00D4FF" strokeWidth="1.4" />
              <line x1="13" y1="24" x2="13" y2="30" stroke="#00D4FF" strokeWidth="1.4" />
            </motion.g>
            <motion.g
              animate={shouldAnimate ? { rotate: [0, 360] } : undefined}
              transition={shouldAnimate ? { duration: 0.45, repeat: Infinity, ease: 'linear' } : undefined}
              style={{ transformBox: 'view-box', transformOrigin: '38px 27px' }}
            >
              <circle cx="38" cy="27" r="5.2" fill="#151B30" stroke="#FFFFFF" strokeWidth="1.5" />
              <line x1="35" y1="27" x2="41" y2="27" stroke="#00D4FF" strokeWidth="1.4" />
              <line x1="38" y1="24" x2="38" y2="30" stroke="#00D4FF" strokeWidth="1.4" />
            </motion.g>
          </motion.g>
        )}

        {/* PapoDaladala: Iconic Blue/White Minibus with GPS Ping */}
        {activeMood === 'papo_daladala' && (
          <motion.g
            transform="translate(74, 102)"
            animate={shouldAnimate ? { y: [0, -1.8, 0], x: [0, 3, 0] } : undefined}
            transition={shouldAnimate ? { duration: 0.65, repeat: Infinity, ease: 'easeInOut' } : undefined}
          >
            <rect x="2" y="6" width="46" height="24" rx="5" fill="#F8FAFC" stroke="#151B30" strokeWidth="2.2" />
            <rect x="2" y="18" width="46" height="6" fill="#2563EB" />
            <rect x="6" y="9" width="10" height="7" rx="1.5" fill="#BAE6FD" stroke="#151B30" strokeWidth="1.3" />
            <rect x="19" y="9" width="10" height="7" rx="1.5" fill="#BAE6FD" stroke="#151B30" strokeWidth="1.3" />
            <rect x="32" y="9" width="12" height="8" rx="1.5" fill="#BAE6FD" stroke="#151B30" strokeWidth="1.3" />
            <circle cx="13" cy="31" r="5" fill="#151B30" stroke="#FFFFFF" strokeWidth="1.4" />
            <circle cx="37" cy="31" r="5" fill="#151B30" stroke="#FFFFFF" strokeWidth="1.4" />
            <circle cx="13" cy="31" r="1.8" fill="#38BDF8" />
            <circle cx="37" cy="31" r="1.8" fill="#38BDF8" />
          </motion.g>
        )}

        {/* PapoBus: Express Intercity Coach */}
        {activeMood === 'papo_bus' && (
          <motion.g
            transform="translate(72, 98)"
            animate={shouldAnimate ? { y: [0, -1.5, 0], x: [0, 4, 0] } : undefined}
            transition={shouldAnimate ? { duration: 0.6, repeat: Infinity, ease: 'easeInOut' } : undefined}
          >
            <rect x="2" y="6" width="52" height="28" rx="6" fill="#EA580C" stroke="#151B30" strokeWidth="2.2" />
            <rect x="4" y="23" width="48" height="4" fill="#FFD60A" />
            <rect x="7" y="10" width="11" height="10" rx="1.8" fill="#E0F2FE" stroke="#151B30" strokeWidth="1.4" />
            <rect x="21" y="10" width="11" height="10" rx="1.8" fill="#E0F2FE" stroke="#151B30" strokeWidth="1.4" />
            <rect x="35" y="10" width="15" height="11" rx="2" fill="#E0F2FE" stroke="#151B30" strokeWidth="1.4" />
            <circle cx="14" cy="35" r="5.2" fill="#151B30" stroke="#FFFFFF" strokeWidth="1.5" />
            <circle cx="42" cy="35" r="5.2" fill="#151B30" stroke="#FFFFFF" strokeWidth="1.5" />
          </motion.g>
        )}

        {/* PapoRent: Sleek Teal SUV Silhouette */}
        {activeMood === 'papo_rent' && (
          <motion.g
            transform="translate(78, 114)"
            animate={shouldAnimate ? { y: [0, -1.5, 0] } : undefined}
            transition={shouldAnimate ? { duration: 1.4, repeat: Infinity } : undefined}
          >
            <path d="M2 16 L6 8 L26 8 L33 14 L42 15 L42 22 L2 22 Z" fill="#0D9488" stroke="#151B30" strokeWidth="2" strokeLinejoin="round" />
            <path d="M9 10 L24 10 L29 14 L9 14 Z" fill="#CCFBF1" stroke="#151B30" strokeWidth="1.2" />
            <circle cx="11" cy="23" r="4.2" fill="#151B30" stroke="#FFFFFF" strokeWidth="1.3" />
            <circle cx="33" cy="23" r="4.2" fill="#151B30" stroke="#FFFFFF" strokeWidth="1.3" />
          </motion.g>
        )}

        {/* PapoPay: Floating Golden TZS Coin */}
        {activeMood === 'papo_pay' && (
          <motion.g
            animate={shouldAnimate ? { y: [0, -5, 0] } : undefined}
            transition={shouldAnimate ? { duration: 1.3, repeat: Infinity } : undefined}
          >
            <circle cx="104" cy="24" r="10.5" fill="#FFD60A" stroke="#151B30" strokeWidth="2.2" />
            <text x="97" y="27.5" fill="#151B30" fontSize="8" fontWeight="900">TZS</text>
          </motion.g>
        )}

        {/* PapoMed: Pulsing Health Heart */}
        {activeMood === 'papo_med' && (
          <motion.g
            animate={shouldAnimate ? { scale: [0.92, 1.15, 0.92] } : undefined}
            transition={shouldAnimate ? { duration: 0.9, repeat: Infinity } : undefined}
            style={{ transformBox: 'view-box', transformOrigin: '86% 20%' }}
          >
            <path
              d="M103 33 C103 33, 93 26, 93 19.5 C93 16, 96 14, 99 14 C101 14, 102.5 15.5, 103 17 C103.5 15.5, 105 14, 107 14 C110 14, 113 16, 113 19.5 C113 26, 103 33, 103 33 Z"
              fill="#EF4444"
              stroke="#151B30"
              strokeWidth="2"
            />
          </motion.g>
        )}

        {/* PapoPrint: Smart Mini Printer with Ejecting Pages */}
        {activeMood === 'papo_print' && (
          <g transform="translate(86, 106)">
            <motion.rect
              x="7"
              y="0"
              width="18"
              height="14"
              rx="1.5"
              fill="#FFFFFF"
              stroke="#151B30"
              strokeWidth="1.6"
              animate={shouldAnimate ? { y: [2, -4, 2] } : undefined}
              transition={shouldAnimate ? { duration: 1.5, repeat: Infinity } : undefined}
            />
            <rect x="2" y="10" width="28" height="16" rx="4" fill="#3B82F6" stroke="#151B30" strokeWidth="2.2" />
            <rect x="6" y="19" width="20" height="10" rx="1.5" fill="#F8FAFC" stroke="#151B30" strokeWidth="1.6" />
            <line x1="9" y1="23" x2="21" y2="23" stroke="#3B82F6" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="24" cy="14" r="1.8" fill="#4ADE80" />
          </g>
        )}

        {/* PapoTicket: Concert Spotlight Rays */}
        {activeMood === 'papo_ticket' && (
          <motion.g
            animate={shouldAnimate ? { opacity: [0.35, 0.85, 0.35] } : undefined}
            transition={shouldAnimate ? { duration: 1.2, repeat: Infinity } : undefined}
          >
            <polygon points="10,2 30,2 45,38 25,38" fill="#00D4FF" fillOpacity="0.22" />
            <polygon points="90,2 110,2 95,38 75,38" fill="#FFD60A" fillOpacity="0.22" />
          </motion.g>
        )}

        {/* PapoStay: Hospitality 3-Star Badge */}
        {activeMood === 'papo_stay' && (
          <motion.g
            animate={shouldAnimate ? { y: [0, -3, 0], opacity: [0.7, 1, 0.7] } : undefined}
            transition={shouldAnimate ? { duration: 1.6, repeat: Infinity } : undefined}
          >
            <text x="90" y="24" fill="#FFD60A" stroke="#151B30" strokeWidth="0.5" fontSize="11" fontWeight="900">★</text>
            <text x="100" y="18" fill="#FFD60A" stroke="#151B30" strokeWidth="0.5" fontSize="13" fontWeight="900">★</text>
            <text x="111" y="24" fill="#FFD60A" stroke="#151B30" strokeWidth="0.5" fontSize="11" fontWeight="900">★</text>
          </motion.g>
        )}

        {/* Papo3D: Floating Rotating Wireframe Cube */}
        {activeMood === 'papo_3d' && (
          <motion.g
            animate={shouldAnimate ? { y: [0, -5, 0], rotate: [-8, 8, -8] } : undefined}
            transition={shouldAnimate ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' } : undefined}
            style={{ transformBox: 'view-box', transformOrigin: '88% 18%' }}
          >
            <polygon points="104,10 116,17 104,24 92,17" fill="#E879F9" fillOpacity="0.55" stroke="#151B30" strokeWidth="1.8" />
            <polygon points="92,17 104,24 104,36 92,29" fill="#00D4FF" fillOpacity="0.55" stroke="#151B30" strokeWidth="1.8" />
            <polygon points="116,17 104,24 104,36 116,29" fill="#6366F1" fillOpacity="0.65" stroke="#151B30" strokeWidth="1.8" />
          </motion.g>
        )}

        {/* PapoMap: Bouncing GPS Pin & Radar Pulse */}
        {activeMood === 'papo_map' && (
          <motion.g
            animate={shouldAnimate ? { y: [0, -5, 0] } : undefined}
            transition={shouldAnimate ? { duration: 1.1, repeat: Infinity, ease: 'easeInOut' } : undefined}
          >
            <ellipse cx="104" cy="34" rx="10" ry="3.5" fill="none" stroke="#00D4FF" strokeWidth="1.8" />
            <path
              d="M104 33 C104 33, 94 23, 94 17 C94 11.5, 98.5 7, 104 7 C109.5 7, 114 11.5, 114 17 C114 23, 104 33, 104 33 Z"
              fill="#EF4444"
              stroke="#151B30"
              strokeWidth="2.2"
            />
            <circle cx="104" cy="17" r="4" fill="#FFFFFF" />
          </motion.g>
        )}

        {/* Talking Sound Waves */}
        {activeMood === 'talking' && (
          <motion.g
            animate={shouldAnimate ? { opacity: [0.35, 1, 0.35], scale: [0.95, 1.08, 0.95] } : undefined}
            transition={shouldAnimate ? { duration: 0.65, repeat: Infinity } : undefined}
            style={{ transformBox: 'view-box', transformOrigin: '90% 42%' }}
          >
            <path d="M101 44 Q106 52 101 60" stroke={palette.glow} strokeWidth="2.2" strokeLinecap="round" fill="none" />
            <path d="M106 40 Q113 52 106 64" stroke="#FFD60A" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          </motion.g>
        )}
      </svg>
    </motion.div>
  );
}

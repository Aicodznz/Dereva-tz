import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { 
  Sparkles, Send, X, Bot, User as UserIcon, ShieldCheck, 
  Car, Utensils, CreditCard, Package, RefreshCw, 
  MapPin, CheckCircle, AlertTriangle, ChevronRight, PhoneCall,
  Flame, Ambulance, Wallet, HelpCircle, CornerDownLeft, Volume2, VolumeX, Pause,
  Mic, MicOff, WifiOff, Radio, Trash2, Sun, Moon, RotateCcw,
  EyeOff, Eye, ShoppingBag, Store, TrendingUp, Navigation, BarChart3, Layers,
  ImagePlus, Home, Briefcase, Armchair, Footprints, MoonStar, ArrowUp, Brain
} from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { collection, query, where, limit, onSnapshot } from 'firebase/firestore';
import { toast } from 'sonner';
import { db } from '../firebase';
import { useAuth } from '../AuthContext';
import { useCart } from '../CartContext';
import { getAuthHeaders } from '../lib/authHeaders';
import PapoHeroMascot from './PapoHeroMascot';
import type { HeroPoseMode } from './robot3d/buildPapoRobot';
import { emitHeroMood, getServiceMoodFromPath, type HeroMood, type HeroMoodEventDetail } from '../lib/heroMascotEvents';
import { playHeroSound } from '../utils/heroSoundEffects';
import TypewriterBubbleText from './maya/TypewriterBubbleText';
import { useMayaVoice } from './maya/useMayaVoice';
import { compressImageForMaya, matchDirectNavCommand, resolveServiceRoute } from './maya/mayaCommands';
import {
  cancelLatestActiveRide,
  compareLiveProducts,
  estimateRideFareTsh,
  fetchDailySummary,
  fetchUserOrdersAndRides,
  findMatchingCartItem,
  formatVehicleLabelSw,
  isSpokenAffirmative,
  isSpokenNegative,
  mapVehicleTypeToTaxiOption,
  resolveSavedPlaceAddress,
  searchLiveProducts,
  summarizeCartSw,
  type VoiceProductMatch,
} from '../lib/voiceCommerce';
import {
  clearAllHeroMemory,
  findSavedRecipient,
  formatMemoryForPrompt,
  loadHeroMemory,
  rememberHeroPreference,
  removeHeroMemoryEntry,
  syncHeroMemoryFromCloud,
  type HeroPersonalMemory,
} from '../lib/heroMemory';
import {
  executeDriverVoiceAction,
  executeVendorVoiceAction,
  executeWakalaVoiceAction,
} from '../lib/voiceRoleActions';
import HeroMemoryPanel from './maya/HeroMemoryPanel';

interface VoicePendingConfirmation {
  msgId: string;
  type: 'payment' | 'booking' | 'food' | 'clear_cart' | 'cancel_ride' | 'bill' | 'close_store';
  title: string;
  details: Record<string, unknown>;
}
import {
  DOUBLE_TAP_OFFERS,
  HERO_CALLOUTS,
  HERO_MOOD_OPTIONS,
  buildWelcomeMessage,
  getHistoryStorageKey,
  getMoodSpeechTextForState,
  getPlacesStorageKey,
  getQuickPromptsForContext,
  getRoleFabStyle as getRoleFabStyleHelper,
  getRoleSubtitle as getRoleSubtitleHelper,
  getRoleTitle as getRoleTitleHelper,
  getTabTipForX as getTabTipForXHelper,
  isNightTimeNow,
  loadMessagesFromStorage,
  loadSavedPlacesFromStorage,
  parseOfflineVoiceCommandText,
  resolveAIRole,
  saveMessagesToStorage,
  type AIRole,
  type HeroPosture,
  type Message,
  type SavedPlaces,
} from './maya/mayaHelpers';

export type { AIRole };

const SHOWCASE_POSES: HeroPoseMode[] = [
  'sit_ledge',
  'hug_heart',
  'thumbs_up',
  'tablet',
  'think',
  'wave',
  'peace_sit',
  'crossed',
];

export default function MayaAIChat() {
  const { user, profile } = useAuth();
  const { cartItems, cartCount, addItem, removeItem, clearCart, totalAmount: cartTotalAmount } = useCart();
  const cartCountRef = useRef(cartCount);
  cartCountRef.current = cartCount;
  const voiceOrderNotesRef = useRef<string[]>([]);
  const lastFoundProductRef = useRef<VoiceProductMatch | null>(null);
  const voicePendingConfirmRef = useRef<VoicePendingConfirmation | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [autoVoiceEnabled, setAutoVoiceEnabled] = useState(true);
  const autoVoiceEnabledRef = useRef(true);
  autoVoiceEnabledRef.current = autoVoiceEnabled;
  const [userLocation, setUserLocation] = useState<string>('Dar es Salaam');
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [hasGreeted, setHasGreeted] = useState<boolean>(false);
  const [themeMode, setThemeMode] = useState<'dark' | 'light'>('dark');
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [pendingImage, setPendingImage] = useState<{ previewUrl: string; base64: string; mimeType: string } | null>(null);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlaces>(() => loadSavedPlacesFromStorage(user?.uid));
  const [heroMemory, setHeroMemory] = useState<HeroPersonalMemory>(() => loadHeroMemory(user?.uid));
  const [showMemoryPanel, setShowMemoryPanel] = useState(false);
  const heroMemoryRef = useRef<HeroPersonalMemory>(heroMemory);
  heroMemoryRef.current = heroMemory;
  const [storyPoseOverride, setStoryPoseOverride] = useState<HeroPoseMode | null>(null);
  const storyPoseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    setHeroMemory(loadHeroMemory(user?.uid));
    if (user?.uid) {
      void syncHeroMemoryFromCloud(user.uid).then((synced) => {
        if (!cancelled) {
          heroMemoryRef.current = synced;
          setHeroMemory(synced);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  useEffect(() => {
    return () => {
      if (storyPoseTimerRef.current) clearTimeout(storyPoseTimerRef.current);
    };
  }, []);

  // FAB Drag & Hide State Persistence (Defaults to false so the Superhero AI Mascot is visible)
  const [isFabHidden, setIsFabHidden] = useState<boolean>(() => {
    const saved = localStorage.getItem('papo_hero_mascot_hidden');
    if (saved !== null) return saved === 'true';
    return false;
  });

  // Active AI Role state (Customer / Driver / Vendor) automatically set with strict auth guard
  const [activeRole, setActiveRole] = useState<AIRole>(() =>
    resolveAIRole(typeof window !== 'undefined' ? window.location.pathname : '/', user, profile)
  );

  const isDraggingFabRef = useRef(false);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);
  const lastTapTimeRef = useRef(0);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fabContainerRef = useRef<HTMLDivElement>(null);
  const pointerCleanupsRef = useRef<(() => void) | null>(null);
  const handleSendMessageRef = useRef<(textToSend?: string) => void>(() => {});
  const imageInputRef = useRef<HTMLInputElement>(null);
  const liveStatusMapRef = useRef<Record<string, string>>({});
  const [isVoiceModeOpen, setIsVoiceModeOpen] = useState(false);
  const voiceModeOpenRef = useRef(false);
  voiceModeOpenRef.current = isVoiceModeOpen;
  const [autoListen, setAutoListen] = useState(true);
  const autoListenRef = useRef(true);
  autoListenRef.current = autoListen;
  const [voiceReplyText, setVoiceReplyText] = useState('');
  const [voiceActionLabel, setVoiceActionLabel] = useState<string | null>(null);
  const [voiceErrorMessage, setVoiceErrorMessage] = useState<string | null>(null);
  const [voicePendingConfirm, setVoicePendingConfirm] = useState<VoicePendingConfirmation | null>(null);
  voicePendingConfirmRef.current = voicePendingConfirm;
  const voiceNavTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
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
  } = useMayaVoice({
    activeRole,
    userId: user?.uid,
    autoVoiceEnabledRef,
    onTranscriptChange: (text) => {
      setInputMessage(text);
      setVoiceErrorMessage(null);
    },
    onFinalTranscript: (transcript) => {
      setVoiceErrorMessage(null);
      handleSendMessageRef.current(transcript);
    },
    onVoiceError: (msg) => setVoiceErrorMessage(msg),
  });

  const scheduleAutoListen = () => {
    if (voiceModeOpenRef.current && autoListenRef.current && !voiceNavTimerRef.current) {
      setTimeout(() => {
        if (voiceModeOpenRef.current && autoListenRef.current && !voiceNavTimerRef.current) {
          startListening(false);
        }
      }, 220);
    }
  };

  const openVoiceMode = () => {
    setIsHeroQuickMenuOpen(false);
    setIsOpen(false);
    setVoiceErrorMessage(null);
    setVoiceActionLabel(null);
    setVoiceReplyText('');
    setVoicePendingConfirm(null);
    setLiveTranscript('');
    setAutoVoiceEnabled(true);
    autoVoiceEnabledRef.current = true;
    voiceModeOpenRef.current = true;
    setIsVoiceModeOpen(true);
    // Start mic synchronously inside the user click gesture (instant SpeechRecognition first, Gemini Transcribe fallback).
    startListening(false);
  };

  const closeVoiceMode = () => {
    if (voiceNavTimerRef.current) {
      clearTimeout(voiceNavTimerRef.current);
      voiceNavTimerRef.current = null;
    }
    voiceModeOpenRef.current = false;
    setIsVoiceModeOpen(false);
    setVoicePendingConfirm(null);
    setVoiceActionLabel(null);
    setVoiceErrorMessage(null);
    stopListening(true);
    stopAllSpeech(false);
  };

  const openVoiceModeRef = useRef(openVoiceMode);
  openVoiceModeRef.current = openVoiceMode;

  useEffect(() => {
    const onStartVoice = () => {
      openVoiceModeRef.current();
    };
    window.addEventListener('papo_start_voice', onStartVoice);
    return () => window.removeEventListener('papo_start_voice', onStartVoice);
  }, []);

  useEffect(() => {
    return () => {
      if (voiceNavTimerRef.current) {
        clearTimeout(voiceNavTimerRef.current);
        voiceNavTimerRef.current = null;
      }
    };
  }, []);
  const [isFabDragging, setIsFabDragging] = useState(false);
  const [isFabHeld, setIsFabHeld] = useState(false);
  const [isHeroQuickMenuOpen, setIsHeroQuickMenuOpen] = useState(false);
  const [showMoodShowcase, setShowMoodShowcase] = useState(false);
  const [showFloatingCallout, setShowFloatingCallout] = useState(true);
  const [calloutIndex, setCalloutIndex] = useState(0);
  const [overrideMood, setOverrideMood] = useState<{ mood: HeroMood; message?: string } | null>({
    mood: 'welcome',
    message: 'Karibu Papo Hapo! 👋',
  });
  const [isAsleep, setIsAsleep] = useState(false);
  const moodTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sleepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevIsOpenRef = useRef(false);
  const prevRouteMoodRef = useRef<HeroMood | null>(null);

  const getClampedFabPos = (x: number, y: number) => {
    if (typeof window === 'undefined') return { x, y };
    const el = fabContainerRef.current;
    const w = el ? el.offsetWidth : 74;
    const h = el ? el.offsetHeight : 108;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(8, window.innerHeight - h - 8);
    return {
      x: Math.min(Math.max(8, x), maxX),
      y: Math.min(Math.max(8, y), maxY),
    };
  };

  const [fabPos, setFabPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 12, y: 500 };
    try {
      const saved = localStorage.getItem('papo_hero_fab_pos');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          const maxX = Math.max(8, window.innerWidth - 82);
          const maxY = Math.max(8, window.innerHeight - 116);
          return {
            x: Math.min(Math.max(8, parsed.x), maxX),
            y: Math.min(Math.max(8, parsed.y), maxY),
          };
        }
      }
    } catch {}
    return {
      x: window.innerWidth < 768 ? Math.round((window.innerWidth - 62) / 2) : 16,
      y: Math.max(8, window.innerHeight - 144),
    };
  });

  const fabPosRef = useRef(fabPos);
  fabPosRef.current = fabPos;
  const hasUserMovedDockedRef = useRef(false);

  // Mobile Bottom Nav Docking & Walking Patrol
  const [isDockedOnNav, setIsDockedOnNav] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const savedDock = localStorage.getItem('papo_hero_docked_nav');
      if (savedDock !== null) return savedDock === 'true';
    } catch {}
    return window.innerWidth < 768;
  });
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [isBottomNavVisible, setIsBottomNavVisible] = useState<boolean>(true);
  const [hasBottomNavEl, setHasBottomNavEl] = useState<boolean>(false);
  const [navBounds, setNavBounds] = useState<{ left: number; right: number; top: number; width: number } | null>(null);
  const [heroPosture, setHeroPosture] = useState<HeroPosture>(() => {
    if (typeof window === 'undefined') return 'sit';
    try {
      const saved = localStorage.getItem('papo_hero_posture');
      if (saved === 'walk' || saved === 'sit' || saved === 'stand' || saved === 'sleep') return saved;
    } catch {}
    return 'sit';
  });
  const [showcasePoseIndex, setShowcasePoseIndex] = useState<number>(0);
  const [isActivelyWalking, setIsActivelyWalking] = useState<boolean>(false);
  const [walkFacing, setWalkFacing] = useState<'left' | 'right'>('right');
  const [isNearNavSnap, setIsNearNavSnap] = useState<boolean>(false);
  const [justLanded, setJustLanded] = useState<boolean>(false);
  const [isJumping, setIsJumping] = useState<boolean>(false);
  const [activeNavTabTip, setActiveNavTabTip] = useState<string | null>(null);
  const [eyeOffset, setEyeOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isNightMode, setIsNightMode] = useState<boolean>(isNightTimeNow);
  const dockDirRef = useRef<'left' | 'right'>('right');
  const landTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const triggerLandingBounce = () => {
    if (landTimerRef.current) clearTimeout(landTimerRef.current);
    setJustLanded(true);
    landTimerRef.current = setTimeout(() => {
      setJustLanded(false);
    }, 430);
  };

  const triggerHeroJump = () => {
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    setIsJumping(true);
    jumpTimerRef.current = setTimeout(() => {
      setIsJumping(false);
    }, 660);
  };

  const getTabTipForX = (centerX: number, bounds: { left: number; width: number }) =>
    getTabTipForXHelper(centerX, bounds, cartCountRef.current);

  const isWalkingPaused = heroPosture !== 'walk';
  const isDockedNavActive = isMobileViewport && isDockedOnNav && hasBottomNavEl && navBounds !== null;
  const isSittingActive = (heroPosture === 'sit' || heroPosture === 'sleep') && !isFabDragging && !isFabHeld && !isActivelyWalking && !isJumping;

  const updateHeroPosture = (next: HeroPosture, showMood = true) => {
    setHeroPosture(next);
    if (next !== 'sleep') {
      setIsAsleep(false);
    }
    try {
      localStorage.setItem('papo_hero_posture', next);
    } catch {}
    if (next === 'walk' && isMobileViewport && hasBottomNavEl && !isDockedOnNav) {
      setIsDockedOnNav(true);
      try {
        localStorage.setItem('papo_hero_docked_nav', 'true');
      } catch {}
    }
    if (showMood) {
      if (next === 'sit') {
        setActiveNavTabTip(null);
        triggerLandingBounce();
        triggerHeroMood('idle', 'Nimekaa hapa! 😊', 2600);
      } else if (next === 'sleep') {
        setActiveNavTabTip(null);
        setOverrideMood(null);
        setIsAsleep(true);
        setShowFloatingCallout(true);
      } else if (next === 'walk') {
        triggerHeroMood('celebration', 'Natembea! 🚶', 2200);
      } else {
        setActiveNavTabTip(null);
        triggerHeroMood('idle', 'Nimesimama hapa!', 2200);
      }
    }
  };

  const measureBottomNav = () => {
    if (typeof window === 'undefined') return null;
    const isMob = window.innerWidth < 768;
    setIsMobileViewport(isMob);
    if (!isMob) {
      setHasBottomNavEl(false);
      setNavBounds(null);
      return null;
    }
    const navEl = document.querySelector('[data-mobile-bottom-nav="true"]') as HTMLElement | null;
    if (!navEl) {
      setHasBottomNavEl(false);
      setNavBounds(null);
      return null;
    }
    const rect = navEl.getBoundingClientRect();
    const bounds = { left: rect.left, right: rect.right, top: rect.top, width: rect.width };
    setHasBottomNavEl(true);
    setNavBounds(bounds);
    return bounds;
  };

  useEffect(() => {
    const onNavVis = (e: Event) => {
      const detail = (e as CustomEvent<{ visible?: boolean }>).detail;
      const visible = detail?.visible !== false;
      setIsBottomNavVisible((prev) => {
        if (!prev && visible) {
          triggerLandingBounce();
        }
        return visible;
      });
      if (visible) {
        requestAnimationFrame(() => measureBottomNav());
      }
    };
    window.addEventListener('papo-bottom-nav-visibility', onNavVis);
    return () => window.removeEventListener('papo-bottom-nav-visibility', onNavVis);
  }, []);

  // Day/Night clock check (refreshed every 5 min) + cleanup timers
  useEffect(() => {
    const refreshNight = () => {
      const h = new Date().getHours();
      setIsNightMode(h >= 19 || h < 6);
    };
    refreshNight();
    const interval = setInterval(refreshNight, 5 * 60 * 1000);
    return () => {
      clearInterval(interval);
      if (landTimerRef.current) clearTimeout(landTimerRef.current);
      if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    };
  }, []);

  // Live happy hop when customer adds an item to cart
  useEffect(() => {
    const onCartAdded = (e: Event) => {
      const detail = (e as CustomEvent<{ name?: string }>).detail;
      triggerHeroJump();
      triggerHeroMood(
        'celebration',
        detail?.name ? `Imeongezwa: ${String(detail.name).slice(0, 18)} 🛒` : 'Imeongezwa kikapuni! 🛒',
        3400
      );
    };
    window.addEventListener('cart-item-added', onCartAdded);
    return () => window.removeEventListener('cart-item-added', onCartAdded);
  }, []);

  // Smooth Eye Tracking following mouse or finger near Papo Hero
  useEffect(() => {
    if (prefersReducedMotion || isOpen || isFabHidden || isFabDragging || isAsleep || heroPosture === 'sleep') {
      setEyeOffset({ x: 0, y: 0 });
      return;
    }
    let rafId = 0;
    let lastX = 0;
    let lastY = 0;

    const handleMove = (e: PointerEvent) => {
      if (rafId) return;
      const px = e.clientX;
      const py = e.clientY;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const headX = fabPosRef.current.x + (isDockedNavActive ? 26 : 36);
        const headY = fabPosRef.current.y + (isDockedNavActive ? 24 : 30);
        const dx = px - headX;
        const dy = py - headY;
        const dist = Math.hypot(dx, dy) || 1;
        const nx = Math.max(-2.1, Math.min(2.1, (dx / Math.max(dist, 48)) * 2.1));
        const ny = Math.max(-1.5, Math.min(1.5, (dy / Math.max(dist, 48)) * 1.5));
        if (Math.abs(nx - lastX) > 0.14 || Math.abs(ny - lastY) > 0.14) {
          lastX = nx;
          lastY = ny;
          setEyeOffset({ x: nx, y: ny });
        }
      });
    };

    const handleLeave = () => {
      setEyeOffset({ x: 0, y: 0 });
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    document.addEventListener('mouseleave', handleLeave);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handleMove);
      document.removeEventListener('mouseleave', handleLeave);
    };
  }, [prefersReducedMotion, isOpen, isFabHidden, isFabDragging, isAsleep, heroPosture, isDockedNavActive]);

  const computePlacement = (x: number, y: number, w = 74) => {
    if (typeof window === 'undefined') {
      return { openDown: false, alignRight: false, badgeBelow: false };
    }
    return {
      openDown: y < 240,
      alignRight: x + w / 2 > window.innerWidth / 2,
      badgeBelow: y < 68,
    };
  };

  const [fabPlacement, setFabPlacement] = useState<{ openDown: boolean; alignRight: boolean; badgeBelow: boolean }>(() =>
    computePlacement(fabPos.x, fabPos.y)
  );

  const updateFabPlacementAt = (x: number, y: number) => {
    const w = fabContainerRef.current?.offsetWidth || 74;
    const next = computePlacement(x, y, w);
    setFabPlacement((prev) =>
      prev.openDown === next.openDown &&
      prev.alignRight === next.alignRight &&
      prev.badgeBelow === next.badgeBelow
        ? prev
        : next
    );
  };

  useEffect(() => {
    const handleResize = () => {
      measureBottomNav();
      setFabPos((prev) => {
        const clamped = getClampedFabPos(prev.x, prev.y);
        updateFabPlacementAt(clamped.x, clamped.y);
        return clamped;
      });
    };
    const timer = setTimeout(() => {
      measureBottomNav();
    }, 80);
    window.addEventListener('resize', handleResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
      pointerCleanupsRef.current?.();
    };
  }, []);

  // Keep mascot positioned right on top of the mobile bottom nav bar & patrol left/right
  useEffect(() => {
    if (
      !isDockedNavActive ||
      !navBounds ||
      isOpen ||
      isFabHidden ||
      isFabDragging ||
      isFabHeld ||
      isHeroQuickMenuOpen ||
      !isBottomNavVisible
    ) {
      setIsActivelyWalking(false);
      return;
    }

    // Exact match to PapoHeroMascot(size=62, variant='full'):
    // outer box is 62x81 and world y=0 (glow ring & feet/legs bottom) sits at y=79px inside it.
    const mascotW = 62;
    const mascotH = 81;
    const minX = Math.round(navBounds.left + 4);
    const maxX = Math.round(Math.max(minX, navBounds.right - mascotW - 4));
    const ledgeY = Math.round(navBounds.top - mascotH + 3);
    const centerNavX = Math.round(navBounds.left + (navBounds.width - mascotW) / 2);

    // Seat robot squarely ON TOP of the bottom menu bar (centered by default unless user dragged it).
    setFabPos((prev) => {
      const nextX =
        !hasUserMovedDockedRef.current && navBounds.width > mascotW + 12
          ? centerNavX
          : Math.min(Math.max(minX, prev.x), maxX);
      if (Math.abs(prev.y - ledgeY) <= 1 && Math.abs(prev.x - nextX) <= 1) return prev;
      updateFabPlacementAt(nextX, ledgeY);
      return { x: nextX, y: ledgeY };
    });

    // Keep Papo Hero calmly seated/perched on top of the menu bar without running back and forth.
    setIsActivelyWalking(false);
    setWalkFacing('right');
    return;
  }, [
    isDockedNavActive,
    navBounds?.left,
    navBounds?.right,
    navBounds?.top,
    isOpen,
    isFabHidden,
    isFabDragging,
    isFabHeld,
    isHeroQuickMenuOpen,
    isBottomNavVisible,
    isWalkingPaused,
    heroPosture,
    isAsleep,
  ]);

  useEffect(() => {
    if (isOpen || isFabHidden) return;
    const timer = setInterval(() => {
      setCalloutIndex((prev) => (prev + 1) % HERO_CALLOUTS.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [isOpen, isFabHidden]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();

  const [isModalBlocked, setIsModalBlocked] = useState(false);
  useEffect(() => {
    const handler = (e: any) => {
      setIsModalBlocked(!!e.detail?.open);
    };
    window.addEventListener('whatsapp_modal_state', handler);
    return () => window.removeEventListener('whatsapp_modal_state', handler);
  }, []);

  const triggerHeroMood = (mood: HeroMood, message?: string, durationMs = 4500) => {
    if (moodTimerRef.current) {
      clearTimeout(moodTimerRef.current);
      moodTimerRef.current = null;
    }
    setIsAsleep(false);
    setShowFloatingCallout(true);
    if (mood === 'idle') {
      setOverrideMood(null);
      return;
    }
    setOverrideMood({ mood, message });
    if (durationMs > 0) {
      moodTimerRef.current = setTimeout(() => {
        setOverrideMood(null);
      }, durationMs);
    }
  };

  useEffect(() => {
    // Initial Welcome animation ("Karibu Papo Hapo!") for 4.5s
    moodTimerRef.current = setTimeout(() => {
      setOverrideMood(null);
    }, 4500);

    const handleMoodEvent = (e: Event) => {
      const detail = (e as CustomEvent<HeroMoodEventDetail>).detail;
      if (!detail?.mood) return;
      triggerHeroMood(detail.mood, detail.message, detail.durationMs ?? 5000);
      if (detail.mood === 'payment_success') {
        playHeroSound('success', !autoVoiceEnabledRef.current);
      } else if (detail.mood === 'celebration') {
        playHeroSound('celebrate', !autoVoiceEnabledRef.current);
      } else if (detail.mood === 'payment_failed') {
        playHeroSound('error', !autoVoiceEnabledRef.current);
      } else if (detail.mood === 'welcome') {
        playHeroSound('wake', !autoVoiceEnabledRef.current);
      }
    };
    window.addEventListener('papo_hero_state', handleMoodEvent);
    return () => {
      window.removeEventListener('papo_hero_state', handleMoodEvent);
      if (moodTimerRef.current) clearTimeout(moodTimerRef.current);
      if (sleepTimerRef.current) clearTimeout(sleepTimerRef.current);
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      stopAllSpeech();
    };
  }, []);

  // Firestore Live Order & Ride Status Alerts above Papo Hero AI
  useEffect(() => {
    if (!user?.uid) {
      liveStatusMapRef.current = {};
      return;
    }

    let initializedOrders = false;
    let initializedRidesPassenger = false;
    let initializedRidesCustomer = false;

    const announceLiveAlert = (text: string, mood: HeroMood, isCelebrate = false) => {
      triggerHeroMood(mood, text, 6500);
      playHeroSound(isCelebrate ? 'celebrate' : 'alert', !autoVoiceEnabledRef.current);
      if (autoVoiceEnabledRef.current || voiceModeOpenRef.current) {
        speakText(text, `proactive-${Date.now()}`);
      }
    };

    const unsubOrders = onSnapshot(
      query(collection(db, 'orders'), where('customerId', '==', user.uid), limit(5)),
      (snap) => {
        snap.docs.forEach((docSnap) => {
          const status = String(docSnap.data()?.status || '').toLowerCase();
          const key = `order_${docSnap.id}`;
          const prevStatus = liveStatusMapRef.current[key];
          liveStatusMapRef.current[key] = status;

          if (initializedOrders && prevStatus && status && prevStatus !== status) {
            if (status === 'accepted' || status === 'confirmed') {
              triggerHeroMood('papo_food', 'Oda yako imepokelewa! ✅', 6500);
              playHeroSound('alert', !autoVoiceEnabledRef.current);
            } else if (status === 'preparing' || status === 'cooking') {
              triggerHeroMood('papo_food', 'Mpishi anaandaa oda yako! 👨‍🍳', 6500);
              playHeroSound('alert', !autoVoiceEnabledRef.current);
            } else if (status === 'ready') {
              announceLiveAlert('Chakula chako kiko tayari kuchukuliwa.', 'papo_food');
            } else if (status === 'picked_up' || status === 'on_the_way' || status === 'delivering') {
              announceLiveAlert('Mjumbe yuko njiani na oda yako.', 'papo_send');
            } else if (status === 'delivered' || status === 'completed') {
              announceLiveAlert('Oda yako imefika! Furahia.', 'celebration', true);
            }
          }
        });
        initializedOrders = true;
      },
      () => {}
    );

    const handleRideDocChanges = (docs: Array<{ id: string; data: () => Record<string, unknown> }>, isInitialized: boolean) => {
      docs.forEach((docSnap) => {
        const status = String(docSnap.data()?.status || '').toLowerCase();
        const key = `ride_${docSnap.id}`;
        const prevStatus = liveStatusMapRef.current[key];
        liveStatusMapRef.current[key] = status;

        if (isInitialized && prevStatus && status && prevStatus !== status) {
          if (status === 'accepted' || status === 'driver_assigned') {
            announceLiveAlert('Dereva amekubali safari yako na anakuja.', 'papo_ride');
          } else if (status === 'driver_arriving' || status === 'arriving') {
            announceLiveAlert('Dereva wako yuko karibu kufika.', 'papo_ride');
          } else if (status === 'driver_arrived' || status === 'arrived') {
            announceLiveAlert('Dereva amefika eneo lako.', 'papo_ride');
          } else if (status === 'on_trip' || status === 'in_progress' || status === 'started') {
            triggerHeroMood('papo_ride', 'Safari imeanza! PapoRide 🚕', 6500);
          } else if (status === 'completed') {
            announceLiveAlert('Umefika salama! Hongera.', 'celebration', true);
          }
        }
      });
    };

    const unsubRidesPassenger = onSnapshot(
      query(collection(db, 'rides'), where('passengerId', '==', user.uid), limit(5)),
      (snap) => {
        handleRideDocChanges(snap.docs as any, initializedRidesPassenger);
        initializedRidesPassenger = true;
      },
      () => {}
    );

    const unsubRidesCustomer = onSnapshot(
      query(collection(db, 'rides'), where('customerId', '==', user.uid), limit(5)),
      (snap) => {
        handleRideDocChanges(snap.docs as any, initializedRidesCustomer);
        initializedRidesCustomer = true;
      },
      () => {}
    );

    return () => {
      unsubOrders();
      unsubRidesPassenger();
      unsubRidesCustomer();
    };
  }, [user?.uid]);

  useEffect(() => {
    // Sleeping Animation after 22s of inactivity when not busy
    const resetSleepTimer = () => {
      setIsAsleep(false);
      if (sleepTimerRef.current) clearTimeout(sleepTimerRef.current);
      if (!isOpen && !isLoading && !currentlySpeakingId && !overrideMood) {
        sleepTimerRef.current = setTimeout(() => {
          setIsAsleep(true);
        }, 22000);
      }
    };

    resetSleepTimer();
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, resetSleepTimer, { passive: true }));
    return () => {
      if (sleepTimerRef.current) clearTimeout(sleepTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, resetSleepTimer));
    };
  }, [isOpen, isLoading, currentlySpeakingId, overrideMood]);

  useEffect(() => {
    if (prevIsOpenRef.current && !isOpen) {
      triggerHeroMood('goodbye', 'Tutaonana tena! 👋', 3400);
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen]);

  const routeMood = getServiceMoodFromPath(location.pathname);

  useEffect(() => {
    if (routeMood && routeMood !== prevRouteMoodRef.current) {
      setIsAsleep(false);
      setShowFloatingCallout(true);
      if (moodTimerRef.current) {
        clearTimeout(moodTimerRef.current);
        moodTimerRef.current = null;
      }
      setOverrideMood(null);
    }
    prevRouteMoodRef.current = routeMood;
  }, [routeMood]);

  useEffect(() => {
    if (!isHeroQuickMenuOpen) {
      setShowMoodShowcase(false);
      return;
    }
    const handleOutside = (e: PointerEvent) => {
      if (fabContainerRef.current && !fabContainerRef.current.contains(e.target as Node)) {
        setIsHeroQuickMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [isHeroQuickMenuOpen]);

  useEffect(() => {
    const t = setTimeout(() => measureBottomNav(), 120);
    return () => clearTimeout(t);
  }, [location.pathname]);

  // Automatic AI Role Detection (Strict auth check + route-aware customer storefront guard)
  useEffect(() => {
    const detectedRole = resolveAIRole(location.pathname, user, profile);

    setActiveRole(prevRole => {
      if (prevRole !== detectedRole) {
        stopAllSpeech();
        setHasGreeted(false);
        const firstName =
          profile?.displayName?.split(' ')[0] ||
          profile?.fullName?.split(' ')[0] ||
          user?.displayName?.split(' ')[0] ||
          'Mpendwa';
        setMessages(prev => {
          if (prev.length <= 1 && prev[0]?.id?.startsWith('welcome-')) {
            return [{
              id: 'welcome-1',
              sender: 'maya',
              text: buildWelcomeMessage(detectedRole, firstName, userLocation),
              timestamp: new Date()
            }];
          }
          return prev;
        });
        return detectedRole;
      }
      return prevRole;
    });
  }, [location.pathname, user?.uid, profile?.role]);

  const toggleFabHidden = (hidden: boolean) => {
    if (hidden) {
      emitHeroMood('goodbye', 'Tutaonana tena! 👋', 2400);
    } else {
      emitHeroMood('welcome', 'Karibu Papo Hapo! 👋', 3600);
      setTimeout(() => triggerLandingBounce(), 140);
    }
    setIsFabHidden(hidden);
    localStorage.setItem('papo_hero_mascot_hidden', hidden ? 'true' : 'false');
    if (hidden) {
      toast.info('Papo Hero AI amefichwa pembeni. Mbofye pembeni kumrudisha.', { id: 'fab-hide-toast' });
    } else {
      toast.success('Papo Hero AI amerudi! Unaweza kumkokota popote.', { id: 'fab-hide-toast' });
    }
  };

  const switchRole = (newRole: AIRole) => {
    if (newRole === activeRole) return;
    setActiveRole(newRole);
    localStorage.setItem('papo_ai_role', newRole);
    setHasGreeted(false);

    stopAllSpeech();

    const userName = getUserFirstName();
    let welcomeText = '';
    if (newRole === 'dereva') {
      welcomeText = `Habari Dereva ${userName}! 🚖 Mimi ni **Papo Hero Dereva AI**.\n\nNinawezaje kukusaidia leo barabarani? Nina maelezo ya maeneo yenye maombi mengi ya abiria (hotspots: Kariakoo, Posta, Airport, Mwenge, Mbezi Magufuli), ushauri wa kuokoa mafuta, na mahesabu ya mapato.`;
    } else if (newRole === 'vendor') {
      welcomeText = `Habari Mfanyabiashara ${userName}! 🏪 Mimi ni **Papo Hero Vendor AI**.\n\nNinawezaje kukusaidia na mgahawa au duka lako leo? Ninaweza kusaidia kuchanganua mauzo ya siku, kutoa ushauri wa vyakula vinavyopendwa na wateja, kuweka ofa za promo discounts, na kusimamia inventory.`;
    } else {
      welcomeText = `Habari ${userName}! 🛍️ Mimi ni **Papo Hero AI**.\n\nNinawezaje kukusaidia leo hapa **${userLocation}**? Ninaweza kuitisha Usafiri (Boda, Bajaji, Taxi, Ambulansi, Zimamoto), kuagiza Chakula, au kufanya Malipo salama.`;
    }

    setMessages([
      {
        id: `welcome-role-${Date.now()}`,
        sender: 'maya',
        text: welcomeText,
        timestamp: new Date()
      }
    ]);

    toast.success(`Umebadili kuwa AI ya ${newRole === 'dereva' ? 'Dereva 🚖' : newRole === 'vendor' ? 'Muuzaji 🏪' : 'Mteja 🛍️'}`);
  };

  const handleDeleteMessage = (msgId: string) => {
    if (currentlySpeakingId === msgId) {
      stopAllSpeech();
    }
    setMessages(prev => prev.filter(m => m.id !== msgId));
    toast.success('Meseji imefutwa');
  };

  const handleClearAllMessages = () => {
    stopAllSpeech();
    try {
      localStorage.removeItem(getHistoryStorageKey(user?.uid));
    } catch {}
    const userName = getUserFirstName();
    const currentLoc = userLocation;

    let text = `Habari ${userName}! 👋 Meseji zote zimefutwa kikamilifu.\n\n`;
    if (activeRole === 'dereva') {
      text += `Papo Hero Dereva AI ipo tayari kukusaidia barabarani hapa **${currentLoc}**!`;
    } else if (activeRole === 'vendor') {
      text += `Papo Hero Vendor AI ipo tayari kukusaidia na biashara yako!`;
    } else {
      text += `Papo Hero AI ipo tayari kukusaidia kuitisha usafiri au kuagiza chakula hapa **${currentLoc}**!`;
    }

    setMessages([
      {
        id: `welcome-${Date.now()}`,
        sender: 'maya',
        text: text,
        timestamp: new Date()
      }
    ]);
    setShowClearConfirm(false);
    toast.success('Meseji zote zimefutwa kikamilifu!');
  };

  const getUserFirstName = () => {
    if (profile?.displayName) return profile.displayName.split(' ')[0];
    if (profile?.fullName) return profile.fullName.split(' ')[0];
    if (user?.displayName) return user.displayName.split(' ')[0];
    if (user?.email) {
      const emailName = user.email.split('@')[0].replace(/[._-]/g, ' ');
      return emailName.charAt(0).toUpperCase() + emailName.slice(1);
    }
    return 'Mpendwa';
  };

  const [messages, setMessages] = useState<Message[]>(() => {
    const saved = loadMessagesFromStorage(user?.uid);
    if (saved) return saved;
    return [
      {
        id: 'welcome-1',
        sender: 'maya',
        text: 'Habari! Mimi ni **Papo Hero AI** — Msaidizi wako mwerevu wa Papo Hapo Super App 🇹🇿.\n\nNinaweza kukusaidia kuitisha Usafiri (Boda, Bajaji, Gari, Ambulansi, au Zimamoto), kuagiza Chakula kutoka migahawa yetu iliyosajiliwa, au kufanya Malipo salama.',
        timestamp: new Date()
      }
    ];
  });

  useEffect(() => {
    const storedPlaces = loadSavedPlacesFromStorage(user?.uid);
    setSavedPlaces(storedPlaces);
    const storedHistory = loadMessagesFromStorage(user?.uid);
    if (storedHistory && storedHistory.length > 0) {
      setMessages(storedHistory);
      setHasGreeted(true);
    }
  }, [user?.uid]);

  useEffect(() => {
    saveMessagesToStorage(user?.uid, messages);
  }, [messages, user?.uid]);

  const updateSavedPlace = (kind: 'home' | 'work', placeValue?: string) => {
    const clean = (placeValue ?? userLocation).trim();
    const next: SavedPlaces = {
      ...savedPlaces,
      [kind]: clean || undefined,
    };
    setSavedPlaces(next);
    try {
      localStorage.setItem(getPlacesStorageKey(user?.uid), JSON.stringify(next));
    } catch {}
    if (clean) {
      playHeroSound('tap', !autoVoiceEnabledRef.current);
      toast.success(kind === 'home' ? `Nyumbani imehifadhiwa: ${clean}` : `Kazini imehifadhiwa: ${clean}`);
    }
  };

  const fetchCurrentLocation = () => {
    const savedLoc = localStorage.getItem('omniserve_user_location');
    if (savedLoc) {
      try {
        const parsed = JSON.parse(savedLoc);
        if (typeof parsed === 'string') setUserLocation(parsed);
        else if (parsed?.name) setUserLocation(parsed.name);
      } catch (e) {
        if (typeof savedLoc === 'string') setUserLocation(savedLoc);
      }
    }

    if ('geolocation' in navigator) {
      setIsLocating(true);
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const lat = position.coords.latitude;
          const lon = position.coords.longitude;
          try {
            const res = await fetch(`/api/geo/reverse?lat=${lat}&lon=${lon}`);
            if (res.ok) {
              const data = await res.json();
              if (data && data.address) {
                const addr = data.address;
                const area = addr.suburb || addr.neighbourhood || addr.quarter || addr.residential || addr.road || addr.village || addr.town || addr.city_district || addr.subdivision;
                const city = addr.city || addr.town || addr.municipality || addr.region || addr.county || 'Dar es Salaam';
                const fullLocName = area ? `${area}, ${city}` : city;
                setUserLocation(fullLocName);
                localStorage.setItem('omniserve_user_location', JSON.stringify({ name: fullLocName, lat, lon }));
              } else if (data.display_name) {
                const parts = data.display_name.split(',');
                const shortName = parts.slice(0, 2).join(',').trim();
                setUserLocation(shortName);
                localStorage.setItem('omniserve_user_location', JSON.stringify({ name: shortName, lat, lon }));
              }
            }
          } catch (err) {
            console.warn('Reverse geocoding error:', err);
          } finally {
            setIsLocating(false);
          }
        },
        (err) => {
          console.warn('Geolocation position error:', err);
          setIsLocating(false);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
      );
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      fetchCurrentLocation();
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && !hasGreeted) {
      const userName = getUserFirstName();
      const currentLoc = userLocation;
      const greetingText = buildWelcomeMessage(activeRole, userName, currentLoc);

      setMessages(prev => {
        if (prev.length === 1 && prev[0].id.startsWith('welcome-')) {
          return [{
            id: 'welcome-1',
            sender: 'maya',
            text: greetingText,
            timestamp: new Date()
          }];
        }
        return prev;
      });

      setHasGreeted(true);

      if (autoVoiceEnabled) {
        setTimeout(() => {
          speakText(greetingText.replace(/\*/g, ''), 'welcome-1');
        }, 500);
      }
    }
  }, [isOpen, user, profile, userLocation, hasGreeted, activeRole]);

  // Offline Intelligence Engine based on Role
  const parseOfflineVoiceCommand = (text: string) =>
    parseOfflineVoiceCommandText(text, activeRole, getUserFirstName(), userLocation);

  // Hands-free direct voice/text navigation commands
  const tryExecuteDirectVoiceCommand = (rawText: string): boolean => {
    const clean = rawText.trim().toLowerCase();
    if (/(hifadhi|weka|save)\b/.test(clean) && (clean.includes('nyumbani') || clean.includes('kazini'))) {
      const targetKey = clean.includes('kazini') ? 'work' : 'home';
      updateSavedPlace(targetKey, userLocation);
      const replyId = `save-place-${Date.now()}`;
      const replyText =
        targetKey === 'home'
          ? `Nimehifadhi **${userLocation}** kama Nyumbani kwako! 🏠`
          : `Nimehifadhi **${userLocation}** kama Kazini kwako! 💼`;
      setMessages((prev) => [
        ...prev,
        { id: `msg-${Date.now()}`, sender: 'user', text: rawText, timestamp: new Date() },
        { id: replyId, sender: 'maya', text: replyText, timestamp: new Date() },
      ]);
      setInputMessage('');
      if (voiceModeOpenRef.current) {
        setVoiceReplyText(replyText);
        setVoiceActionLabel(targetKey === 'home' ? 'Nyumbani Imehifadhiwa 🏠' : 'Kazini Imehifadhiwa 💼');
      }
      if (autoVoiceEnabledRef.current || voiceModeOpenRef.current) {
        speakText(replyText, replyId, scheduleAutoListen);
      }
      return true;
    }

    const target = matchDirectNavCommand(rawText);
    if (!target) return false;

    const replyId = `nav-${Date.now()}`;
    const replyText = `Sawa kabisa! Ninafungua ${target.label} sasa hivi.`;
    setMessages((prev) => [
      ...prev,
      { id: `msg-${Date.now()}`, sender: 'user', text: rawText, timestamp: new Date() },
      { id: replyId, sender: 'maya', text: replyText, timestamp: new Date() },
    ]);
    setInputMessage('');
    playHeroSound('tap', !autoVoiceEnabledRef.current);
    triggerHeroMood(target.mood, `Tunafungua ${target.label}! 🚀`, 4000);
    if (voiceModeOpenRef.current) {
      setVoiceReplyText(replyText);
      setVoiceActionLabel(`Inafungua ${target.label}...`);
    }
    if (autoVoiceEnabledRef.current || voiceModeOpenRef.current) {
      speakText(replyText, replyId);
    }

    if (voiceNavTimerRef.current) clearTimeout(voiceNavTimerRef.current);
    voiceNavTimerRef.current = setTimeout(() => {
      voiceNavTimerRef.current = null;
      setIsOpen(false);
      setIsVoiceModeOpen(false);
      voiceModeOpenRef.current = false;
      stopListening(true);
      if (target.route && location.pathname !== target.route) {
        navigate(target.route);
      }
      if (target.event) {
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent(target.event!));
        }, target.route ? 180 : 40);
      }
    }, voiceModeOpenRef.current ? 1100 : 350);
    return true;
  };

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const compressed = await compressImageForMaya(file);
      setPendingImage(compressed);
      playHeroSound('tap', !autoVoiceEnabledRef.current);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Imeshindikana kusoma picha hii.');
    }
  };

  const handleSendMessage = async (textToSend?: string) => {
    const activeImage = pendingImage;
    const rawText = (textToSend ?? inputMessage).trim();
    const text = rawText || (activeImage ? 'Tafadhali chambua picha hii kwa Kiswahili.' : '');
    if (!text || isLoading) return;

    // Hands-free spoken yes/no confirmation when a ride or payment confirmation card is waiting
    if (!activeImage && voicePendingConfirmRef.current) {
      const pending = voicePendingConfirmRef.current;
      if (isSpokenAffirmative(text)) {
        setVoicePendingConfirm(null);
        voicePendingConfirmRef.current = null;
        void handleConfirmAction(pending.msgId, pending.details, true);
        return;
      }
      if (isSpokenNegative(text)) {
        setVoicePendingConfirm(null);
        voicePendingConfirmRef.current = null;
        void handleConfirmAction(pending.msgId, pending.details, false);
        setVoiceReplyText('Sawa, nimeghairi ombi hilo.');
        speakText('Sawa, nimeghairi ombi hilo.', `cancel-${Date.now()}`, scheduleAutoListen);
        return;
      }
    }

    if (!activeImage && tryExecuteDirectVoiceCommand(text)) {
      return;
    }

    stopAllSpeech(false);
    setVoiceActionLabel(null);
    setVoicePendingConfirm(null);
    voicePendingConfirmRef.current = null;
    setVoiceErrorMessage(null);

    const userMsg: Message = {
      id: `msg-${Date.now()}`,
      sender: 'user',
      text: text,
      imagePreview: activeImage?.previewUrl,
      timestamp: new Date()
    };

    setMessages(prev => [...prev, userMsg]);
    setInputMessage('');
    setPendingImage(null);
    setIsLoading(true);
    if (voiceModeOpenRef.current) {
      setLiveTranscript(text);
    }

    const navigateForAction = (route: string | undefined, eventName: string | undefined, mood: HeroMood, label: string) => {
      triggerHeroMood(mood, `Tunafungua ${label}! 🚀`, 4000);
      setVoiceActionLabel(`Inafungua ${label}...`);
      if (voiceNavTimerRef.current) clearTimeout(voiceNavTimerRef.current);
      voiceNavTimerRef.current = setTimeout(() => {
        voiceNavTimerRef.current = null;
        setIsOpen(false);
        setIsVoiceModeOpen(false);
        voiceModeOpenRef.current = false;
        stopListening(true);
        if (route && location.pathname !== route) {
          navigate(route);
        }
        if (eventName) {
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent(eventName));
          }, route ? 180 : 40);
        }
      }, voiceModeOpenRef.current ? 1800 : 850);
    };

    const fetchLiveWalletBalanceSummary = async (): Promise<string | null> => {
      try {
        const phone = encodeURIComponent(profile?.phoneNumber || user?.phoneNumber || '');
        const uid = encodeURIComponent(user?.uid || '');
        const balRes = await fetch(`/api/payments/papopay-wallet-balance?phone=${phone}&uid=${uid}`, {
          headers: await getAuthHeaders(),
        });
        if (!balRes.ok) return null;
        const balData = await balRes.json();
        const bal = Number(balData?.walletBalance ?? 0);
        const pts = Number(balData?.points ?? 0);
        return `Salio lako la PapoPay ni TSH ${bal.toLocaleString('en-US')} na una pointi ${pts}.`;
      } catch {
        return null;
      }
    };

    try {
      if (!navigator.onLine) {
        const offlineRes = parseOfflineVoiceCommand(text);
        setIsLoading(false);
        const newOfflineId = `maya-offline-${Date.now()}`;
        
        const offlineMsg: Message = {
          id: newOfflineId,
          sender: 'maya',
          text: `📡 [Offline Mode / Nje ya Mtandao]\n\n${offlineRes.reply}`,
          timestamp: new Date(),
          functionCalls: offlineRes.functionCalls
        };

        setMessages(prev => [...prev, offlineMsg]);
        if (voiceModeOpenRef.current) setVoiceReplyText(offlineRes.reply);
        if (autoVoiceEnabledRef.current || voiceModeOpenRef.current) {
          speakText(offlineRes.reply, newOfflineId, scheduleAutoListen);
        }
        return;
      }

      const historyPayload = messages.slice(-8).map(m => ({
        role: m.sender === 'user' ? 'user' : 'model',
        parts: [{ text: m.text }]
      }));

      const res = await fetch('/api/maya/chat', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          message: text,
          voiceMode: voiceModeOpenRef.current,
          imageBase64: activeImage?.base64,
          imageMimeType: activeImage?.mimeType,
          history: historyPayload,
          userRole: activeRole,
          userContext: {
            userName: heroMemoryRef.current.nickname || getUserFirstName(),
            userRole: activeRole,
            city: userLocation.includes(',') ? userLocation.split(',')[1].trim() : 'Dar es Salaam',
            location: userLocation,
            savedPlaces,
            memorySummary: formatMemoryForPrompt(heroMemoryRef.current),
            currentService: routeMood || 'home',
            phone: profile?.phoneNumber || user?.phoneNumber || '+255700000000'
          }
        })
      });

      const data = await res.json();
      setIsLoading(false);

      if (!res.ok) {
        throw new Error(data.error || data.reply || 'Hitilafu kwenye mfumo');
      }

      // Map story-mode conversational mood tag to a playful 3D pose
      if (typeof data.mood === 'string' && data.mood) {
        const moodPoseMap: Record<string, HeroPoseMode> = {
          wave: 'wave',
          laugh: 'peace_sit',
          think: 'think',
          love: 'hug_heart',
          thumbs_up: 'thumbs_up',
        };
        const mappedPose = moodPoseMap[data.mood.toLowerCase()];
        if (mappedPose) {
          setStoryPoseOverride(mappedPose);
          if (storyPoseTimerRef.current) clearTimeout(storyPoseTimerRef.current);
          storyPoseTimerRef.current = setTimeout(() => setStoryPoseOverride(null), 5500);
        }
      }

      let pendingConf: any = null;
      let mayaResponseText = data.reply || 'Tumepata ombi lako kikamilifu.';
      let didScheduleNav = false;

      if (Array.isArray(data.functionCalls) && data.functionCalls.length > 0) {
        let runningTotal = cartTotalAmount;
        const addedSummaries: string[] = [];
        const missingQueries: string[] = [];

        for (const fc of data.functionCalls) {
          if (fc.name === 'searchProducts') {
            const q = String(fc.args?.query || text).trim();
            const matches = await searchLiveProducts(q);
            if (matches.length > 0) {
              lastFoundProductRef.current = matches[0];
              const top = matches[0];
              const second = matches[1];
              mayaResponseText = second
                ? `Nimepata ${top.name} kwa TSH ${top.price.toLocaleString('en-US')}, na ${second.name} kwa TSH ${second.price.toLocaleString('en-US')}. Niseme niweke ${top.name} kikapuni?`
                : `Nimepata ${top.name} kwa TSH ${top.price.toLocaleString('en-US')}. Niweke kikapuni?`;
              setVoiceActionLabel(`${top.name} • TSH ${top.price.toLocaleString('en-US')}`);
              triggerHeroMood('papo_mart', `${top.name} • TSH ${top.price.toLocaleString('en-US')}`, 5000);
            } else {
              mayaResponseText = `Samahani, sijapata "${q}" kwenye maduka yetu kwa sasa. Ungependa nifungue PapoMart utafute kingine?`;
            }
          } else if (fc.name === 'compareProducts') {
            const q = String(fc.args?.query || text).trim();
            const options = await compareLiveProducts(q);
            if (options.length > 0) {
              lastFoundProductRef.current = options[0];
              const listText = options
                .map((opt) => {
                  const vendor = opt.vendorName ? ` (${opt.vendorName})` : '';
                  return `${opt.name}${vendor} TSH ${opt.price.toLocaleString('en-US')}`;
                })
                .join(', ');
              mayaResponseText =
                options.length === 1
                  ? `Kwa sasa nimepata ${listText}. Niweke kikapuni?`
                  : `Bei bora nilizopata: ${listText}. Upi niweke kikapuni?`;
              setVoiceActionLabel(`Ofa bora: ${options[0].name} • TSH ${options[0].price.toLocaleString('en-US')}`);
              triggerHeroMood('papo_mart', `Nafuu zaidi: TSH ${options[0].price.toLocaleString('en-US')}`, 5500);
            } else {
              mayaResponseText = `Samahani, sijapata "${q}" za kulinganisha kwa sasa.`;
            }
          } else if (fc.name === 'rememberPreference') {
            const kind = String(fc.args?.kind || 'note') as
              | 'nickname'
              | 'favorite_food'
              | 'favorite_place'
              | 'payment_method'
              | 'recipient'
              | 'note';
            const value = String(fc.args?.value || '').trim();
            const label = fc.args?.label ? String(fc.args.label).trim() : undefined;
            if (value) {
              setHeroMemory((prev) => {
                const updated = rememberHeroPreference(user?.uid, prev, { kind, label, value });
                heroMemoryRef.current = updated;
                return updated;
              });
              setStoryPoseOverride('hug_heart');
              if (storyPoseTimerRef.current) clearTimeout(storyPoseTimerRef.current);
              storyPoseTimerRef.current = setTimeout(() => setStoryPoseOverride(null), 4500);
              if (kind === 'nickname') {
                mayaResponseText = `Sawa, kuanzia sasa nitakuita ${value}!`;
              } else if (kind === 'favorite_place') {
                mayaResponseText = `Nimehifadhi ${label || 'mahali hapo'} kuwa ${value}.`;
              } else {
                mayaResponseText = `Sawa, nimekumbuka hiyo: ${value}.`;
              }
              setVoiceActionLabel(`Nimekumbuka: ${value}`);
            }
          } else if (fc.name === 'prepareBillOrTransfer') {
            const billType = String(fc.args?.bill_type || 'transfer').toLowerCase();
            const rawRecipient = String(fc.args?.recipient_or_account || '').trim();
            const matchedContact = rawRecipient ? findSavedRecipient(heroMemoryRef.current, rawRecipient) : null;
            const finalRecipient = matchedContact?.phoneOrAccount || rawRecipient;
            const amountNum = Math.max(0, Math.round(Number(fc.args?.amount || 0)));
            const billLabel =
              billType === 'luku'
                ? 'LUKU'
                : billType === 'dawasa'
                ? 'Maji DAWASA'
                : billType === 'tv'
                ? "King'amuzi TV"
                : billType === 'vocha'
                ? 'Vocha'
                : `Kumtumia ${matchedContact?.name || rawRecipient || 'mtu'}`;
            const displayTarget = finalRecipient ? ` (${finalRecipient})` : '';
            pendingConf = {
              type: 'bill',
              title: `${billLabel}${displayTarget}: TSH ${amountNum.toLocaleString('en-US')}`,
              details: {
                bill_type: billType,
                recipient: finalRecipient,
                recipient_label: matchedContact?.name || rawRecipient,
                amount: amountNum,
                note: fc.args?.note ? String(fc.args.note) : '',
              },
            };
            mayaResponseText = `Nimeandaa ${billLabel}${displayTarget} ya TSH ${amountNum.toLocaleString('en-US')}. Sema ndiyo kufungua skrini ya PIN au Uso.`;
          } else if (fc.name === 'addToCart') {
            const q = String(fc.args?.query || '').trim();
            const qty = Math.max(1, Math.min(20, Math.round(Number(fc.args?.quantity || 1))));
            const note = String(fc.args?.special_note || '').trim();
            let chosen = q ? (await searchLiveProducts(q))[0] : lastFoundProductRef.current;
            if (!chosen && lastFoundProductRef.current && !q) {
              chosen = lastFoundProductRef.current;
            }
            if (chosen) {
              addItem({
                id: chosen.id,
                name: chosen.name,
                price: chosen.price,
                vendorId: chosen.vendorId,
                vendorName: chosen.vendorName,
                imageUrl: chosen.imageUrl || '',
                category: chosen.category || chosen.vendorCategory || 'general',
                vendorCategory: chosen.vendorCategory || 'restaurant',
                description: chosen.description || '',
                stock: chosen.stock ?? 99,
                quantity: qty,
                ...(note ? { variation: note } : {}),
              } as any);
              if (note && !voiceOrderNotesRef.current.includes(`${chosen.name}: ${note}`)) {
                voiceOrderNotesRef.current = [...voiceOrderNotesRef.current.slice(-4), `${chosen.name}: ${note}`];
              }
              setHeroMemory((prev) => {
                const updated = rememberHeroPreference(user?.uid, prev, {
                  kind: 'favorite_food',
                  value: chosen.name,
                });
                heroMemoryRef.current = updated;
                return updated;
              });
              lastFoundProductRef.current = chosen;
              runningTotal += chosen.price * qty;
              addedSummaries.push(`${qty} ${chosen.name}${note ? ` (${note})` : ''}`);
              setVoiceActionLabel(`Imewekwa: ${addedSummaries.join(', ')} 🛒`);
              triggerHeroMood('papo_mart', `Imeongezwa: ${chosen.name} 🛒`, 5000);
            } else {
              missingQueries.push(q || 'bidhaa hiyo');
            }
          } else if (fc.name === 'viewCart') {
            mayaResponseText = summarizeCartSw(cartItems, cartTotalAmount);
            setVoiceActionLabel(
              cartItems.length > 0
                ? `Kikapu: vitu ${cartCount} • TSH ${cartTotalAmount.toLocaleString('en-US')}`
                : 'Kikapu kiko wazi'
            );
            triggerHeroMood('papo_mart', mayaResponseText, 5000);
          } else if (fc.name === 'removeFromCart') {
            const q = String(fc.args?.query || '').trim();
            const match = findMatchingCartItem(cartItems, q);
            if (match && match.id) {
              for (let i = 0; i < match.quantity; i += 1) {
                removeItem(match.id, match.variation, match.addons);
              }
              const nextTotal = Math.max(0, runningTotal - match.price * match.quantity);
              runningTotal = nextTotal;
              mayaResponseText = `Nimetoa ${match.name} kikapuni. Jumla mpya ni TSH ${nextTotal.toLocaleString('en-US')}.`;
              setVoiceActionLabel(`Imetolewa: ${match.name}`);
              triggerHeroMood('papo_mart', `Imetolewa: ${match.name}`, 4500);
            } else {
              mayaResponseText = cartItems.length === 0
                ? 'Kikapu chako kiko wazi tayari.'
                : `Sijapata "${q}" kwenye kikapu chako. Ungependa nisome vitu vilivyomo?`;
            }
          } else if (fc.name === 'updateCartQuantity') {
            const q = String(fc.args?.query || '').trim();
            const targetQty = Math.max(0, Math.min(20, Math.round(Number(fc.args?.quantity ?? 1))));
            const match = findMatchingCartItem(cartItems, q);
            if (match && match.id) {
              if (targetQty <= 0) {
                for (let i = 0; i < match.quantity; i += 1) {
                  removeItem(match.id, match.variation, match.addons);
                }
                runningTotal = Math.max(0, runningTotal - match.price * match.quantity);
                mayaResponseText = `Nimetoa ${match.name} kikapuni. Jumla mpya ni TSH ${runningTotal.toLocaleString('en-US')}.`;
              } else if (targetQty > match.quantity) {
                const diff = targetQty - match.quantity;
                addItem({
                  ...(match as any),
                  quantity: diff,
                });
                runningTotal += match.price * diff;
                mayaResponseText = `Nimebadili ${match.name} kuwa ${targetQty}. Jumla mpya ni TSH ${runningTotal.toLocaleString('en-US')}.`;
              } else if (targetQty < match.quantity) {
                const diff = match.quantity - targetQty;
                for (let i = 0; i < diff; i += 1) {
                  removeItem(match.id, match.variation, match.addons);
                }
                runningTotal = Math.max(0, runningTotal - match.price * diff);
                mayaResponseText = `Nimepunguza ${match.name} hadi ${targetQty}. Jumla mpya ni TSH ${runningTotal.toLocaleString('en-US')}.`;
              } else {
                mayaResponseText = `${match.name} tayari ina idadi ya ${targetQty} kikapuni.`;
              }
              setVoiceActionLabel(`${match.name} × ${targetQty}`);
            } else {
              mayaResponseText = `Sijapata "${q}" kwenye kikapu chako kwa sasa.`;
            }
          } else if (fc.name === 'clearCart') {
            if (cartItems.length === 0) {
              mayaResponseText = 'Kikapu chako tayari kiko wazi.';
            } else {
              pendingConf = {
                type: 'clear_cart',
                title: `Futa vitu vyote (${cartCount}) kikapuni?`,
                details: { action: 'clear_cart' },
              };
              mayaResponseText = `Una uhakika unataka kufuta vitu vyote ${cartCount} kwenye kikapu? Sema ndiyo nithibitishe.`;
            }
          } else if (fc.name === 'cancelRide') {
            if (!user?.uid) {
              mayaResponseText = 'Tafadhali ingia kwenye akaunti yako kwanza ili nighairi safari.';
            } else {
              pendingConf = {
                type: 'cancel_ride',
                title: 'Ghairi safari yako inayoendelea?',
                details: { action: 'cancel_ride' },
              };
              mayaResponseText = 'Una uhakika unataka kughairi safari yako ya PapoRide inayoendelea? Sema ndiyo nithibitishe.';
            }
          } else if (fc.name === 'reorderLastOrder') {
            if (!user?.uid) {
              mayaResponseText = 'Tafadhali ingia kwenye akaunti yako kwanza ili nirudie oda yako.';
            } else {
              const { latestOrder } = await fetchUserOrdersAndRides(user.uid);
              if (latestOrder && latestOrder.items.length > 0) {
                let addedCount = 0;
                for (const item of latestOrder.items.slice(0, 8)) {
                  addItem({
                    id: item.id || `reorder-${Date.now()}-${addedCount}`,
                    name: item.name,
                    price: item.price,
                    vendorId: item.vendorId || '',
                    imageUrl: item.imageUrl || '',
                    category: 'general',
                    vendorCategory: 'restaurant',
                    description: '',
                    stock: 99,
                    quantity: item.quantity,
                  } as any);
                  addedCount += 1;
                }
                mayaResponseText = `Nimerudia oda yako ya mwisho na kuweka vitu ${addedCount} kikapuni. Ungependa nifungue malipo?`;
                setVoiceActionLabel(`Oda imerudiwa (${addedCount} bidhaa) 🛒`);
                triggerHeroMood('celebration', 'Oda imerudiwa kikapuni! 🛒', 5000);
              } else {
                mayaResponseText = 'Bado huna oda ya zamani ya kurudia. Ungependa kuagiza chakula sasa?';
              }
            }
          } else if (fc.name === 'confirmPayment') {
            const amt = Number(fc.args?.amount || runningTotal || 0);
            const rawMethod = String(fc.args?.method || 'papo_wallet').toLowerCase();
            const methodLabel =
              rawMethod === 'mpesa'
                ? 'M-Pesa'
                : rawMethod === 'mixx'
                ? 'Mixx by Yas'
                : rawMethod === 'airtel_money'
                ? 'Airtel Money'
                : rawMethod === 'cash'
                ? 'Taslimu (Cash)'
                : 'PapoPay Wallet';
            const recipientLabel = fc.args?.recipient ? ` kwa ${String(fc.args.recipient)}` : '';
            const combinedNote = [
              typeof fc.args?.delivery_note === 'string' ? fc.args.delivery_note.trim() : '',
              ...voiceOrderNotesRef.current,
            ]
              .filter(Boolean)
              .join('; ');
            const isCheckout = cartCountRef.current > 0 || addedSummaries.length > 0;
              setHeroMemory((prev) => {
                const updated = rememberHeroPreference(user?.uid, prev, {
                  kind: 'payment_method',
                  value: rawMethod,
                });
                heroMemoryRef.current = updated;
                return updated;
              });
            pendingConf = {
              type: 'payment',
              title: `Malipo: TSH ${amt.toLocaleString('en-US')} (${methodLabel}${recipientLabel})`,
              details: {
                ...fc.args,
                amount: amt,
                method: rawMethod,
                delivery_note: combinedNote,
                address: resolveSavedPlaceAddress(
                  typeof fc.args?.recipient === 'string' && isCheckout ? fc.args.recipient : undefined,
                  savedPlaces,
                  userLocation,
                  heroMemoryRef.current.favoritePlaces
                ),
                phone: profile?.phoneNumber || user?.phoneNumber || '',
                targetRoute: isCheckout ? '/checkout' : '/papopay',
              },
            };
            mayaResponseText = isCheckout && rawMethod === 'cash'
              ? `Tayari kuagiza kwa TSH ${amt.toLocaleString('en-US')} taslimu. Sema ndiyo au bonyeza Thibitisha kukamilisha oda.`
              : `Tayari kulipa TSH ${amt.toLocaleString('en-US')}${recipientLabel} kwa ${methodLabel}. Sema ndiyo au bonyeza Thibitisha kufungua PIN au Uso.`;
          } else if (fc.name === 'bookTaxi') {
            const pickupResolved = resolveSavedPlaceAddress(
              fc.args?.pickup_location,
              savedPlaces,
              userLocation,
              heroMemoryRef.current.favoritePlaces
            );
            const destResolved = resolveSavedPlaceAddress(
              fc.args?.destination,
              savedPlaces,
              '',
              heroMemoryRef.current.favoritePlaces
            );
            const vType = String(fc.args?.vehicle_type || 'boda');
            const vLabel = formatVehicleLabelSw(vType);
            if (vType === 'ambulance' || vType === 'fire') {
              pendingConf = {
                type: 'booking',
                title: vType === 'ambulance' ? 'Thibitisha Wito wa Ambulansi (Emergency)' : 'Thibitisha Wito wa Zimamoto (Fire)',
                details: { ...fc.args, pickup_location: pickupResolved, destination: destResolved || 'Hospitali ya Rufaa' },
              };
            } else if (!destResolved) {
              mayaResponseText = `Sawa, ungependa ${vLabel} ikupeleke wapi?`;
            } else {
              const est = estimateRideFareTsh(vType, destResolved);
              pendingConf = {
                type: 'booking',
                title: `${vLabel}: ${destResolved} (~TSH ${est.min.toLocaleString('en-US')}–${est.max.toLocaleString('en-US')})`,
                details: {
                  ...fc.args,
                  pickup_location: pickupResolved,
                  destination: destResolved,
                  vehicle_type: vType,
                },
              };
              mayaResponseText = `Nimeandaa ${vLabel} kutoka ${pickupResolved.split(',')[0]} kwenda ${destResolved}, makadirio TSH ${est.min.toLocaleString('en-US')} hadi ${est.max.toLocaleString('en-US')}. Sema ndiyo nithibitishe?`;
            }
          } else if (fc.name === 'openService' && fc.args?.service) {
            const target = resolveServiceRoute(String(fc.args.service));
            if (target) {
              navigateForAction(target.route, target.event, target.mood, target.label);
              didScheduleNav = true;
            }
          } else if (fc.name === 'orderFood') {
            const itemQ = String(fc.args?.item_query || '').trim();
            if (itemQ) {
              const matches = await searchLiveProducts(itemQ);
              if (matches.length > 0) {
                lastFoundProductRef.current = matches[0];
                const top = matches[0];
                mayaResponseText = `Nimepata ${top.name} kwa TSH ${top.price.toLocaleString('en-US')}. Sema weka kikapuni nikuongezee!`;
                setVoiceActionLabel(`${top.name} • TSH ${top.price.toLocaleString('en-US')}`);
                triggerHeroMood('papo_food', `${top.name} • TSH ${top.price.toLocaleString('en-US')}`, 5000);
                continue;
              }
            }
            navigateForAction('/service/chakula', undefined, 'papo_food', 'PapoFood');
            didScheduleNav = true;
          } else if (fc.name === 'sendParcel') {
            navigateForAction('/service/vifurushi', undefined, 'papo_send', 'PapoSend');
            didScheduleNav = true;
          } else if (fc.name === 'trackOrder') {
            if (!user?.uid) {
              navigateForAction('/my-orders', undefined, 'papo_food', 'Oda Zangu');
              didScheduleNav = true;
            } else {
              const { latestOrder, latestRide } = await fetchUserOrdersAndRides(user.uid);
              const useRide =
                latestRide && (!latestOrder || latestRide.createdAtMs > latestOrder.createdAtMs);
              if (useRide && latestRide) {
                mayaResponseText = `Safari yako kwenda ${latestRide.destination} ${latestRide.statusLabelSw}.`;
                setVoiceActionLabel(`Safari: ${latestRide.statusLabelSw}`);
                triggerHeroMood('papo_ride', mayaResponseText, 5500);
              } else if (latestOrder) {
                mayaResponseText = `Oda yako ya TSH ${latestOrder.totalAmount.toLocaleString('en-US')} ${latestOrder.statusLabelSw}.`;
                setVoiceActionLabel(`Oda: ${latestOrder.statusLabelSw}`);
                triggerHeroMood('papo_food', mayaResponseText, 5500);
              } else {
                mayaResponseText = 'Kwa sasa huna oda au safari inayoendelea.';
                setVoiceActionLabel('Hakuna oda inayoendelea');
              }
            }
          } else if (fc.name === 'checkBalance') {
            const liveBalText = await fetchLiveWalletBalanceSummary();
            if (liveBalText) {
              mayaResponseText = liveBalText;
              setVoiceActionLabel(liveBalText);
              triggerHeroMood('papo_pay', liveBalText, 5000);
            } else {
              navigateForAction('/papopay', undefined, 'papo_pay', 'PapoPay');
              didScheduleNav = true;
            }
          } else if (fc.name === 'getDailySummary') {
            if (!user?.uid) {
              mayaResponseText = 'Tafadhali ingia kwenye akaunti yako kwanza ili nikusomee muhtasari wa leo.';
            } else {
              const summary = await fetchDailySummary(user.uid);
              mayaResponseText = summary.summarySw;
              setVoiceActionLabel(`Leo: TSH ${summary.grandTotal.toLocaleString('en-US')}`);
              triggerHeroMood('papo_pay', mayaResponseText, 5500);
            }
          } else if (fc.name === 'roleAction') {
            const act = String(fc.args?.action || '');
            const isWakalaPage = location.pathname.toLowerCase().includes('/wakala');
            if (activeRole === 'dereva') {
              const roleRes = await executeDriverVoiceAction(
                user?.uid || '',
                act as 'mark_arrived' | 'today_earnings' | 'open_dashboard' | 'accept_ride'
              );
              mayaResponseText = roleRes.reply;
              setVoiceActionLabel(roleRes.reply);
              if (roleRes.route) {
                navigateForAction(roleRes.route, undefined, 'papo_ride', 'Dereva');
                didScheduleNav = true;
              }
            } else if (activeRole === 'vendor') {
              if (act === 'close_store') {
                pendingConf = {
                  type: 'close_store',
                  title: 'Funga duka lako kwa muda?',
                  details: { action: 'close_store' },
                };
                mayaResponseText = 'Una uhakika unataka kufunga duka lako kwa muda? Sema ndiyo nithibitishe.';
              } else {
                const roleRes = await executeVendorVoiceAction(
                  user?.uid || '',
                  act as 'mark_order_ready' | 'today_sales' | 'open_store' | 'open_dashboard'
                );
                mayaResponseText = roleRes.reply;
                setVoiceActionLabel(roleRes.reply);
                if (roleRes.route) {
                  navigateForAction(roleRes.route, undefined, 'papo_food', 'Duka Lako');
                  didScheduleNav = true;
                }
              }
            } else if (isWakalaPage || act === 'today_summary' || act === 'open_portal') {
              const roleRes = executeWakalaVoiceAction(act === 'today_summary' ? 'today_summary' : 'open_portal');
              mayaResponseText = roleRes.reply;
              if (roleRes.route) {
                navigateForAction(roleRes.route, undefined, 'papo_pay', 'Wakala');
                didScheduleNav = true;
              }
            } else {
              mayaResponseText = 'Amri hii ni ya akaunti ya Dereva, Muuzaji au Wakala.';
            }
          }
        }

        if (addedSummaries.length > 0 && !pendingConf) {
          const missPart = missingQueries.length > 0
            ? ` Lakini sijapata ${missingQueries.join(', ')}.`
            : '';
          mayaResponseText = `Nimeweka ${addedSummaries.join(' na ')} kikapuni. Jumla ni TSH ${runningTotal.toLocaleString('en-US')}.${missPart} Unataka kulipa sasa?`;
        } else if (addedSummaries.length === 0 && missingQueries.length > 0) {
          mayaResponseText = `Sijapata ${missingQueries.join(', ')} kwenye stoki kwa sasa. Ninakufungulia PapoMart uchague.`;
          navigateForAction('/service/sokoni', undefined, 'papo_mart', 'PapoMart');
          didScheduleNav = true;
        }
      }

      const newMayaId = `maya-${Date.now()}`;

      const mayaMsg: Message = {
        id: newMayaId,
        sender: 'maya',
        text: mayaResponseText,
        timestamp: new Date(),
        functionCalls: data.functionCalls,
        pendingConfirmation: pendingConf
      };

      setMessages(prev => [...prev, mayaMsg]);
      if (voiceModeOpenRef.current) {
        setVoiceReplyText(mayaResponseText);
        if (pendingConf) {
          setVoicePendingConfirm({
            msgId: newMayaId,
            type: pendingConf.type,
            title: pendingConf.title,
            details: pendingConf.details || {},
          });
        }
      }

      if (autoVoiceEnabledRef.current || voiceModeOpenRef.current) {
        speakText(mayaResponseText, newMayaId, !didScheduleNav ? scheduleAutoListen : undefined);
      }

    } catch (err: any) {
      setIsLoading(false);
      const offlineRes = parseOfflineVoiceCommand(text);
      let offlineReply = offlineRes.reply;
      let offlinePending: any = undefined;
      let offlineNav = false;

      if (Array.isArray(offlineRes.functionCalls) && offlineRes.functionCalls.length > 0) {
        const fc = offlineRes.functionCalls[0];
        if (fc.name === 'viewCart') {
          offlineReply = summarizeCartSw(cartItems, cartTotalAmount);
        } else if (fc.name === 'clearCart') {
          if (cartItems.length === 0) {
            offlineReply = 'Kikapu chako tayari kiko wazi.';
          } else {
            offlinePending = {
              type: 'clear_cart',
              title: `Futa vitu vyote (${cartCount}) kikapuni?`,
              details: { action: 'clear_cart' },
            };
          }
        } else if (fc.name === 'openService' && fc.args?.service) {
          const target = resolveServiceRoute(String(fc.args.service));
          if (target) {
            navigateForAction(target.route, target.event, target.mood, target.label);
            offlineNav = true;
          }
        } else if (fc.name === 'checkBalance') {
          navigateForAction('/papopay', undefined, 'papo_pay', 'PapoPay');
          offlineNav = true;
        } else if (fc.name === 'bookTaxi' && (fc.args?.vehicle_type === 'ambulance' || fc.args?.vehicle_type === 'fire')) {
          offlinePending = {
            type: 'booking',
            title: fc.args.vehicle_type === 'ambulance' ? 'Thibitisha Wito wa Ambulansi' : 'Thibitisha Wito wa Zimamoto',
            details: fc.args,
          };
        } else if (fc.name === 'getDailySummary' && user?.uid) {
          const summary = await fetchDailySummary(user.uid);
          offlineReply = summary.summarySw;
        } else if (fc.name === 'roleAction' && fc.args?.action) {
          const act = String(fc.args.action);
          if (activeRole === 'dereva') {
            const roleRes = await executeDriverVoiceAction(user?.uid || '', act as any);
            offlineReply = roleRes.reply;
            if (roleRes.route) {
              navigateForAction(roleRes.route, undefined, 'papo_ride', 'Dereva');
              offlineNav = true;
            }
          } else if (activeRole === 'vendor') {
            if (act === 'close_store') {
              offlinePending = { type: 'close_store', title: 'Funga duka lako kwa muda?', details: { action: 'close_store' } };
            } else {
              const roleRes = await executeVendorVoiceAction(user?.uid || '', act as any);
              offlineReply = roleRes.reply;
              if (roleRes.route) {
                navigateForAction(roleRes.route, undefined, 'papo_food', 'Duka Lako');
                offlineNav = true;
              }
            }
          } else if (location.pathname.toLowerCase().includes('/wakala') || act === 'today_summary' || act === 'open_portal') {
            const roleRes = executeWakalaVoiceAction(act === 'today_summary' ? 'today_summary' : 'open_portal');
            offlineReply = roleRes.reply;
            if (roleRes.route) {
              navigateForAction(roleRes.route, undefined, 'papo_pay', 'Wakala');
              offlineNav = true;
            }
          }
        }
      }

      const newOfflineId = `maya-fallback-${Date.now()}`;
      const fallbackMsg: Message = {
        id: newOfflineId,
        sender: 'maya',
        text: offlineReply,
        timestamp: new Date(),
        functionCalls: offlineRes.functionCalls,
        pendingConfirmation: offlinePending,
      };

      setMessages(prev => [...prev, fallbackMsg]);
      if (voiceModeOpenRef.current) {
        setVoiceReplyText(offlineReply);
        if (offlinePending) {
          setVoicePendingConfirm({
            msgId: newOfflineId,
            type: offlinePending.type,
            title: offlinePending.title,
            details: offlinePending.details || {},
          });
        }
      }
      if (autoVoiceEnabledRef.current || voiceModeOpenRef.current) {
        speakText(offlineReply, newOfflineId, !offlineNav ? scheduleAutoListen : undefined);
      }
    }
  };
  handleSendMessageRef.current = handleSendMessage;

  const handleConfirmAction = async (msgId: string, details: any, confirmed: boolean) => {
    if (!confirmed) {
      toast.info('Muamala/Ombi limeghairiwa.');
      setMessages(prev => prev.map(m => m.id === msgId ? { ...m, pendingConfirmation: undefined, text: m.text + '\n\n❌ (Ombi limeghairiwa na mtumiaji)' } : m));
      return;
    }

    toast.loading('Inathibitisha na kutekeleza na AI...', { id: 'maya-exec' });
    
    setTimeout(() => {
      toast.success('Imethibitishwa kikamilifu! Mfumo umeanza kufanya kazi.', { id: 'maya-exec' });
      setMessages(prev => prev.map(m => m.id === msgId ? { 
        ...m, 
        pendingConfirmation: undefined, 
        actionSuccess: true,
        text: m.text + '\n\n✅ *Muamala/Wito umethibitishwa kikamilifu!*'
      } : m));

      if (details.action === 'clear_cart') {
        clearCart();
        voiceOrderNotesRef.current = [];
        emitHeroMood('idle', 'Kikapu kimefutwa 🧹', 4000);
        if (voiceModeOpenRef.current) {
          setVoiceActionLabel('Kikapu kimefutwa');
          speakText('Sawa, nimefuta vitu vyote kwenye kikapu.', `confirm-clear-${Date.now()}`, scheduleAutoListen);
        }
      } else if (details.action === 'close_store') {
        void (async () => {
          const res = await executeVendorVoiceAction(user?.uid || '', 'close_store');
          setVoiceActionLabel(res.reply);
          if (voiceModeOpenRef.current) {
            speakText(res.reply, `confirm-close-store-${Date.now()}`, scheduleAutoListen);
          }
        })();
      } else if (details.action === 'cancel_ride') {
        void (async () => {
          const res = await cancelLatestActiveRide(user?.uid || '');
          const reply = res.ok
            ? `Safari yako kwenda ${res.destination || 'unakoenda'} imeghairiwa.`
            : 'Sikupata safari inayoweza kughairiwa kwa sasa. Ninafungua PapoRide ukague.';
          setVoiceActionLabel(res.ok ? 'Safari imeghairiwa' : 'Kagua PapoRide');
          emitHeroMood('papo_ride', reply, 5000);
          if (voiceModeOpenRef.current) {
            speakText(reply, `confirm-cancel-ride-${Date.now()}`, res.ok ? scheduleAutoListen : undefined);
          }
          if (!res.ok) {
            navigate('/taxi?voiceCancel=1');
          }
        })();
      } else if (details.pickup_location || details.destination) {
        const params = new URLSearchParams();
        if (details.pickup_location) params.set('voicePickup', String(details.pickup_location));
        if (details.destination) params.set('voiceDest', String(details.destination));
        if (details.vehicle_type) params.set('voiceVehicle', mapVehicleTypeToTaxiOption(String(details.vehicle_type)));
        params.set('voiceAutoFind', '1');
        emitHeroMood('papo_ride', 'Tunafungua PapoRide na maelezo yako! 🛵', 5000);
        if (voiceModeOpenRef.current) {
          setVoiceActionLabel('Inafungua PapoRide...');
          speakText('Sawa, ninafungua PapoRide tayari kwa kuthibitisha.', `confirm-ride-${Date.now()}`);
          closeVoiceMode();
        }
        setIsOpen(false);
        navigate(`/taxi?${params.toString()}`);
      } else if (details.bill_type) {
        const params = new URLSearchParams();
        params.set('voiceBillType', String(details.bill_type));
        if (details.recipient) params.set('voiceRecipient', String(details.recipient));
        if (details.amount) params.set('voiceAmount', String(details.amount));
        if (details.note) params.set('voiceNote', String(details.note));
        if (details.bill_type === 'transfer' && details.recipient && details.recipient_label) {
          setHeroMemory((prev) => {
            const updated = rememberHeroPreference(user?.uid, prev, {
              kind: 'recipient',
              label: String(details.recipient_label),
              value: String(details.recipient),
            });
            heroMemoryRef.current = updated;
            return updated;
          });
        }
        emitHeroMood('papo_pay', 'Weka PIN kuthibitisha malipo 🔒', 5500);
        if (voiceModeOpenRef.current) {
          speakText('Ninafungua PapoPay tayari kwa PIN yako.', `confirm-bill-${Date.now()}`);
          closeVoiceMode();
        }
        setIsOpen(false);
        navigate(`/papopay?${params.toString()}`);
      } else if (details.amount || details.recipient) {
        const baseRoute = typeof details.targetRoute === 'string'
          ? details.targetRoute
          : cartCountRef.current > 0
          ? '/checkout'
          : '/papopay';
        let finalRoute = baseRoute;
        if (baseRoute === '/checkout') {
          const params = new URLSearchParams();
          if (details.address) params.set('voiceAddress', String(details.address));
          if (details.method) params.set('voiceMethod', String(details.method));
          if (details.delivery_note) params.set('voiceNote', String(details.delivery_note));
          if (details.phone) params.set('voicePhone', String(details.phone));
          const qs = params.toString();
          finalRoute = qs ? `/checkout?${qs}` : '/checkout';
          voiceOrderNotesRef.current = [];
        }
        emitHeroMood('papo_pay', 'Weka PIN au Uso kuthibitisha malipo 🔒', 5500);
        if (voiceModeOpenRef.current) {
          speakText(
            details.method === 'cash' && baseRoute === '/checkout'
              ? 'Ninafungua ukurasa wa mwisho kukamilisha oda yako.'
              : 'Ninafungua skrini salama ya PIN au Uso kukamilisha malipo.',
            `confirm-pay-${Date.now()}`
          );
          closeVoiceMode();
        }
        setIsOpen(false);
        navigate(finalRoute);
      } else {
        emitHeroMood('celebration', 'Hongera! Tumefanikiwa! 💃🇹🇿', 5000);
      }
    }, 1200);
  };

  // CONTEXT-AWARE & ROLE-AWARE QUICK PROMPT CHIPS
  const getQuickPrompts = () =>
    getQuickPromptsForContext({
      activeRole,
      pathname: location.pathname,
      routeMood,
      userLocation,
      savedPlaces,
    });

  // ROLE VISUAL STYLES
  const getRoleFabStyle = () => getRoleFabStyleHelper(activeRole);
  const getRoleTitle = () => getRoleTitleHelper(activeRole);
  const getRoleSubtitle = () => getRoleSubtitleHelper(activeRole);

  // Check if body class or modal block event is active
  const isBodyBlocked = typeof document !== 'undefined' && document.body.classList.contains('whatsapp-ai-modal-open');
  const isHiddenByRouteOrModal =
    isModalBlocked ||
    isBodyBlocked ||
    location.pathname === '/profile' ||
    location.pathname.startsWith('/profile/');

  // Live automatic cycle through all 4 signature poses while perched/idle
  // (Must run unconditionally before any early return to satisfy Rules of Hooks)
  useEffect(() => {
    if (
      isHiddenByRouteOrModal ||
      prefersReducedMotion ||
      isOpen ||
      isFabHidden ||
      isFabDragging ||
      isFabHeld ||
      isAsleep ||
      heroPosture === 'sleep'
    ) {
      return;
    }
    const timer = setInterval(() => {
      setShowcasePoseIndex((prev) => (prev + 1) % SHOWCASE_POSES.length);
    }, 3600);
    return () => clearInterval(timer);
  }, [isHiddenByRouteOrModal, prefersReducedMotion, isOpen, isFabHidden, isFabDragging, isFabHeld, isAsleep, heroPosture]);

  // Hide floating Maya AI FAB when WhatsApp AI modal is open or on profile routes
  if (isHiddenByRouteOrModal) {
    return null;
  }

  const effectiveMood: HeroMood = currentlySpeakingId
    ? 'talking'
    : isLoading
    ? 'thinking'
    : overrideMood?.mood
    ? overrideMood.mood
    : heroPosture === 'sleep' || isAsleep
    ? 'sleeping'
    : routeMood || 'idle';

  const isWakalaRoute = location.pathname.toLowerCase().includes('/wakala');
  const mascotRole = isWakalaRoute ? 'wakala' : activeRole;

  const getMoodSpeechText = (): string =>
    getMoodSpeechTextForState({
      isFabDragging,
      isFabHeld,
      currentlySpeakingId,
      spokenMessageText: currentlySpeakingId
        ? messages.find((m) => m.id === currentlySpeakingId)?.text
        : undefined,
      isLoading,
      overrideMessage: overrideMood?.message,
      isDockedNavActive,
      heroPosture,
      activeNavTabTip,
      effectiveMood,
      isNightMode,
      isWakalaRoute,
      calloutIndex,
    });

  const activeShowcasePose: HeroPoseMode | null =
    heroPosture === 'sleep' ||
    isAsleep ||
    isFabDragging ||
    (effectiveMood !== 'idle' && !isVoiceModeOpen && !storyPoseOverride)
      ? null
      : storyPoseOverride
      ? storyPoseOverride
      : Boolean(currentlySpeakingId)
      ? null
      : isVoiceModeOpen
      ? isListening
        ? 'wave'
        : isTranscribing || isLoading
        ? 'think'
        : 'sit_ledge'
      : isFabHeld
      ? 'wave'
      : SHOWCASE_POSES[showcasePoseIndex];

  const fabZClass =
    effectiveMood === 'papo_3d' || effectiveMood === 'papo_map'
      ? 'z-[1000001]'
      : isVoiceModeOpen
      ? 'z-[190]'
      : 'z-[165]';

  return (
    <>
      {/* FLOATING / NAV-DOCKED PAPO HERO AI MASCOT WITH PLAYFUL DEPARTURE & RETURN ANIMATIONS */}
      <AnimatePresence mode="wait">
      {!isFabHidden ? (
        <motion.div
          key="papo-hero-fab"
          ref={fabContainerRef}
          data-maya-fab="true"
          initial={{ scale: 0.4, opacity: 0, y: 36, rotate: -14 }}
          animate={
            isDockedNavActive && !isBottomNavVisible && !isFabDragging && !isOpen
              ? { scale: 0.45, opacity: 0, y: 56, rotate: -18 }
              : { scale: 1, opacity: 1, y: 0, rotate: 0 }
          }
          exit={{ scale: 0.4, opacity: 0, x: 72, y: -24, rotate: 24 }}
          transition={
            isDockedNavActive && !isBottomNavVisible
              ? { duration: 0.28, ease: 'easeInOut' }
              : { type: 'spring', stiffness: 320, damping: 22 }
          }
          style={{ left: `${fabPos.x}px`, top: `${fabPos.y}px` }}
          className={`maya-ai-fab-container fixed ${fabZClass} touch-none select-none group ${
            isDockedNavActive && !isBottomNavVisible && !isFabDragging ? 'pointer-events-none' : ''
          } ${
            isFabDragging
              ? ''
              : isDockedNavActive && isActivelyWalking
              ? 'transition-[left,top] duration-[3000ms] ease-in-out'
              : 'transition-[left,top] duration-300 ease-out'
          }`}
        >
          {isNearNavSnap && isFabDragging && (
            <div className="pointer-events-none absolute -bottom-2 left-1/2 -translate-x-1/2 w-14 h-3 rounded-full bg-orange-500/60 blur-sm animate-pulse" />
          )}
          <div className="relative flex flex-col items-center">
            {/* INLINE LIVE VOICE BUBBLE (right above the mini 3D robot — no full-screen overlay!) */}
            <AnimatePresence>
              {isVoiceModeOpen && !isOpen && !isHeroQuickMenuOpen && (() => {
                const statusLabel = isListening
                  ? 'Anasikiliza...'
                  : isTranscribing
                  ? 'Anaelewa...'
                  : isLoading
                  ? 'Anafikiria...'
                  : currentlySpeakingId
                  ? 'Anakujibu...'
                  : 'Gusa mic';
                const statusAccent = isListening
                  ? 'from-emerald-400 via-teal-300 to-cyan-400'
                  : isTranscribing || isLoading
                  ? 'from-amber-400 via-orange-300 to-cyan-400'
                  : currentlySpeakingId
                  ? 'from-cyan-400 via-sky-300 to-emerald-400'
                  : 'from-orange-400 via-amber-300 to-cyan-400';
                const bubbleText = voicePendingConfirm
                  ? voicePendingConfirm.title
                  : voiceActionLabel
                  ? voiceActionLabel
                  : voiceErrorMessage
                  ? voiceErrorMessage
                  : currentlySpeakingId || voiceReplyText
                  ? (voiceReplyText || '').replace(/[*_#`~]/g, '')
                  : liveTranscript
                  ? `“${liveTranscript}”`
                  : isListening
                  ? 'Sema sasa hivi...'
                  : 'Tayari kusikiliza.';
                const viewportW = typeof window !== 'undefined' ? window.innerWidth : 390;
                const centerX = fabPos.x + (isDockedNavActive ? 31 : 36);
                const edge: 'left' | 'right' | 'center' =
                  centerX < 115 ? 'left' : centerX > viewportW - 115 ? 'right' : 'center';
                const alignCls =
                  edge === 'left'
                    ? 'left-0'
                    : edge === 'right'
                    ? 'right-0'
                    : 'left-1/2 -translate-x-1/2';

                return (
                  <motion.div
                    key="inline-voice-bubble"
                    initial={{ opacity: 0, scale: 0.78, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.82, y: 8 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 26 }}
                    onPointerDown={(e) => e.stopPropagation()}
                    className={`absolute ${
                      fabPlacement.badgeBelow ? 'top-full mt-2' : 'bottom-full mb-1'
                    } ${alignCls} z-40 pointer-events-auto w-[238px] max-w-[calc(100vw-24px)]`}
                  >
                    <div className={`rounded-2xl p-[1.5px] bg-gradient-to-br ${statusAccent} shadow-[0_12px_28px_rgba(0,0,0,0.55)]`}>
                      <div className="rounded-[14.5px] bg-[#0B1224]/95 backdrop-blur-xl px-3 py-2.5 text-white space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                isListening
                                  ? 'bg-emerald-400 animate-pulse'
                                  : isTranscribing || isLoading
                                  ? 'bg-amber-400 animate-ping'
                                  : currentlySpeakingId
                                  ? 'bg-cyan-400 animate-pulse'
                                  : 'bg-white/50'
                              }`}
                            />
                            <span className="text-[11px] font-bold tracking-wide truncate">
                              {statusLabel}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setAutoListen((p) => !p)}
                              title={autoListen ? 'Endelea kusikiliza imewashwa' : 'Gusa kila zamu'}
                              aria-label="Badili hali ya kusikiliza"
                              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                                autoListen
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                                  : 'bg-white/10 text-white/55'
                              }`}
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (currentlySpeakingId) {
                                  setVoiceErrorMessage(null);
                                  bargeInAndListen();
                                } else if (isListening) {
                                  stopListening(false);
                                } else {
                                  setVoiceErrorMessage(null);
                                  startListening(false);
                                }
                              }}
                              title={currentlySpeakingId ? 'Mkatishe na uongee' : isListening ? 'Acha kusikiliza' : 'Ongea tena'}
                              aria-label={currentlySpeakingId ? 'Mkatishe na uongee' : isListening ? 'Acha kusikiliza' : 'Ongea tena'}
                              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                                isListening
                                  ? 'bg-emerald-500 text-[#052418]'
                                  : currentlySpeakingId
                                  ? 'bg-cyan-400 text-[#06202b] animate-pulse'
                                  : 'bg-amber-500 text-[#231400]'
                              }`}
                            >
                              {isListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={closeVoiceMode}
                              aria-label="Maliza maongezi ya sauti"
                              className="w-7 h-7 rounded-full bg-white/10 hover:bg-rose-500 text-white/85 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <p
                          onClick={() => {
                            if (currentlySpeakingId) bargeInAndListen();
                          }}
                          className={`text-xs font-medium leading-snug text-white/92 line-clamp-3 ${
                            currentlySpeakingId ? 'cursor-pointer' : ''
                          }`}
                        >
                          {bubbleText}
                        </p>

                        {voicePendingConfirm && (
                          <div className="flex gap-1.5 pt-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                const pending = voicePendingConfirm;
                                setVoicePendingConfirm(null);
                                void handleConfirmAction(pending.msgId, pending.details, false);
                                setVoiceReplyText('Sawa, nimeghairi.');
                                scheduleAutoListen();
                              }}
                              className="flex-1 min-h-[34px] rounded-xl bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Ghairi
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const pending = voicePendingConfirm;
                                setVoicePendingConfirm(null);
                                void handleConfirmAction(pending.msgId, pending.details, true);
                                setVoiceActionLabel('Imethibitishwa! ✅');
                                setTimeout(() => closeVoiceMode(), 950);
                              }}
                              className="flex-1 min-h-[34px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052418] text-[11px] font-bold cursor-pointer"
                            >
                              Thibitisha
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                );
              })()}
            </AnimatePresence>

            {/* Compact, Close-Anchored & Animated Comic Speech Banner */}
            <AnimatePresence mode="wait">
              {!isVoiceModeOpen &&
                (isFabDragging ||
                  (isFabHeld && !isHeroQuickMenuOpen) ||
                  (!isHeroQuickMenuOpen && !isOpen && (currentlySpeakingId || overrideMood || isLoading || isAsleep || showFloatingCallout))) && (() => {
                const bubbleBorderClass =
                  effectiveMood === 'payment_failed'
                    ? 'from-rose-500 via-red-400 to-orange-400'
                    : effectiveMood === 'payment_success' || effectiveMood === 'celebration'
                    ? 'from-emerald-400 via-teal-300 to-amber-300'
                    : currentlySpeakingId || isLoading
                    ? 'from-cyan-400 via-sky-300 to-orange-400'
                    : 'from-orange-400 via-amber-300 to-cyan-400';
                const tailColorClass =
                  effectiveMood === 'payment_failed'
                    ? 'border-rose-400/80'
                    : effectiveMood === 'payment_success' || effectiveMood === 'celebration'
                    ? 'border-emerald-400/80'
                    : 'border-amber-300/75';
                const viewportW = typeof window !== 'undefined' ? window.innerWidth : 390;
                const centerX = fabPos.x + (isDockedNavActive ? 26 : 36);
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
                const verticalPosClass = fabPlacement.badgeBelow
                  ? 'top-full mt-1'
                  : isDockedNavActive
                  ? isSittingActive
                    ? 'bottom-full -mb-2'
                    : 'bottom-full -mb-0.5'
                  : 'bottom-full mb-0.5';

                return (
                  <motion.div
                    key={
                      isFabDragging
                        ? 'drag'
                        : isFabHeld
                        ? 'held'
                        : currentlySpeakingId
                        ? `speak-${currentlySpeakingId}`
                        : overrideMood
                        ? `mood-${overrideMood.mood}`
                        : isAsleep
                        ? 'sleep'
                        : `tip-${effectiveMood}-${calloutIndex}`
                    }
                    initial={{ opacity: 0, scale: 0.4, y: fabPlacement.badgeBelow ? -8 : 10, rotate: -5 }}
                    animate={{ opacity: 1, scale: 1, y: 0, rotate: 0 }}
                    exit={{ opacity: 0, scale: 0.45, y: fabPlacement.badgeBelow ? -6 : 8, rotate: 4 }}
                    transition={{ type: 'spring', stiffness: 430, damping: 24 }}
                    style={{ transformOrigin: fabPlacement.badgeBelow ? 'top center' : 'bottom center' }}
                    className={`absolute ${verticalPosClass} ${alignPosClass} z-30 pointer-events-auto`}
                  >
                    <motion.div
                      animate={
                        !prefersReducedMotion
                          ? { y: [0, -2.5, 0], rotate: [-0.9, 0.9, -0.9] }
                          : undefined
                      }
                      transition={
                        !prefersReducedMotion
                          ? { duration: 2.8, repeat: Infinity, ease: 'easeInOut' }
                          : undefined
                      }
                      className={`relative rounded-[14px] p-[1.25px] bg-gradient-to-br ${bubbleBorderClass} shadow-[0_8px_18px_rgba(15,23,42,0.42)]`}
                    >
                      <div className="relative overflow-hidden rounded-[13px] bg-[#11182C]/95 backdrop-blur-md px-2.5 py-1.5 w-max min-w-[76px] max-w-[156px] sm:max-w-[180px]">
                        {/* Subtle diagonal sheen sweep */}
                        {!prefersReducedMotion && (
                          <motion.span
                            aria-hidden="true"
                            initial={{ x: '-140%' }}
                            animate={{ x: '220%' }}
                            transition={{ duration: 1.15, repeat: Infinity, repeatDelay: 3.4, ease: 'easeInOut' }}
                            className="pointer-events-none absolute inset-y-0 w-10 bg-gradient-to-r from-transparent via-white/20 to-transparent skew-x-[-20deg]"
                          />
                        )}
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsOpen(true);
                          }}
                          className="relative flex items-center gap-1.5 text-left cursor-pointer group/bubble"
                        >
                          {currentlySpeakingId && !prefersReducedMotion && (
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
                          {isLoading && !currentlySpeakingId && !prefersReducedMotion && (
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
                            text={getMoodSpeechText()}
                            instant={Boolean(prefersReducedMotion || isFabDragging || isFabHeld || currentlySpeakingId)}
                          />
                        </button>
                      </div>

                      {/* Tiny comic corner close dot (keeps banner super compact) */}
                      {!isFabDragging && !isFabHeld && !currentlySpeakingId && (
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOverrideMood(null);
                            setShowFloatingCallout(false);
                          }}
                          aria-label="Funga ujumbe"
                          className="absolute -top-1.5 -right-1.5 z-10 w-4 h-4 rounded-full bg-[#1E293B] hover:bg-rose-500 text-white/80 hover:text-white border border-white/25 shadow flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      )}

                      {/* Speech pointer tail pointing directly at Papo Hero's star antenna */}
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute w-2.5 h-2.5 rotate-45 bg-[#11182C] ${tailPosClass} ${
                          fabPlacement.badgeBelow
                            ? `-top-1 border-t border-l ${tailColorClass}`
                            : `-bottom-1 border-b border-r ${tailColorClass}`
                        }`}
                      />
                    </motion.div>
                  </motion.div>
                );
              })()}
            </AnimatePresence>

            {/* Long-Press Quick Hero Action Menu */}
            <AnimatePresence>
              {isHeroQuickMenuOpen && !isFabDragging && (
                <motion.div
                  initial={{ opacity: 0, y: fabPlacement.openDown ? -10 : 10, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: fabPlacement.openDown ? -8 : 8, scale: 0.9 }}
                  transition={{ duration: 0.16 }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`absolute ${fabPlacement.openDown ? 'top-full mt-2' : 'bottom-full mb-2'} ${
                    fabPlacement.alignRight ? 'right-0' : 'left-0'
                  } z-30 ${showMoodShowcase ? 'w-60' : 'w-44'} p-1.5 rounded-2xl bg-[#151B30]/95 text-white border border-cyan-400/40 shadow-2xl backdrop-blur-md space-y-1`}
                >
                  <div className="px-2 py-1 text-[10px] font-bold text-amber-300 border-b border-white/10 flex items-center justify-between">
                    <span>{showMoodShowcase ? 'Miondoko ya Hero' : 'Vitendo vya Haraka'}</span>
                    <button
                      type="button"
                      onClick={() => setIsHeroQuickMenuOpen(false)}
                      aria-label="Funga menyu ya haraka"
                      className="text-white/60 hover:text-white p-0.5 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                  {showMoodShowcase ? (
                    <div className="space-y-1">
                      <div className="grid grid-cols-2 gap-1 max-h-56 overflow-y-auto pr-0.5">
                        {HERO_MOOD_OPTIONS.map((item) => (
                          <button
                            key={item.mood}
                            type="button"
                            onClick={() => {
                              setIsHeroQuickMenuOpen(false);
                              triggerHeroMood(item.mood, item.msg, 6500);
                              if (item.mood === 'sleeping') {
                                setOverrideMood(null);
                                setIsAsleep(true);
                                setShowFloatingCallout(true);
                              }
                            }}
                            className={`px-2 py-1.5 rounded-xl text-[11px] font-semibold text-left cursor-pointer transition-colors ${
                              effectiveMood === item.mood
                                ? 'bg-orange-500 text-white'
                                : 'bg-white/5 hover:bg-white/15 text-white/90'
                            }`}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowMoodShowcase(false)}
                        className="w-full py-1 text-[10px] font-bold text-cyan-300 hover:text-cyan-200 cursor-pointer"
                      >
                        ← Rudi kwenye Menyu
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={openVoiceMode}
                        className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl hover:bg-white/10 flex items-center gap-2 text-xs font-semibold text-left cursor-pointer"
                      >
                        <Mic className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>Ongea kwa Sauti</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsHeroQuickMenuOpen(false);
                          navigate('/taxi');
                        }}
                        className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl hover:bg-white/10 flex items-center gap-2 text-xs font-semibold text-left cursor-pointer"
                      >
                        <Car className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>Ita Boda / Taxi</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsHeroQuickMenuOpen(false);
                          navigate('/service/chakula');
                        }}
                        className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl hover:bg-white/10 flex items-center gap-2 text-xs font-semibold text-left cursor-pointer"
                      >
                        <Utensils className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                        <span>Agiza Chakula</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsHeroQuickMenuOpen(false);
                          navigate('/papopay');
                        }}
                        className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl hover:bg-white/10 flex items-center gap-2 text-xs font-semibold text-left cursor-pointer"
                      >
                        <Wallet className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span>Fungua PapoPay</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowMoodShowcase(true)}
                        className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl hover:bg-white/10 flex items-center gap-2 text-xs font-semibold text-left text-amber-300 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        <span>Miondoko ya Hero</span>
                      </button>
                      {/* Posture Controls: Tembea / Kaa / Simama / Lala + Ruka! */}
                      <div className="px-1.5 pt-1 pb-0.5 space-y-1 border-t border-white/10">
                        <div className="flex items-center justify-between px-0.5">
                          <span className="text-[10px] font-semibold text-white/60">Mkao wa Hero</span>
                          <button
                            type="button"
                            onClick={() => {
                              setIsHeroQuickMenuOpen(false);
                              triggerHeroJump();
                              triggerHeroMood('celebration', 'Wohoo! 🤸✨', 2000);
                              playHeroSound('celebrate', !autoVoiceEnabledRef.current);
                            }}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-orange-500/20 hover:bg-orange-500/35 text-amber-300 text-[10px] font-bold cursor-pointer transition-colors"
                          >
                            <ArrowUp className="w-2.5 h-2.5" />
                            <span>Ruka</span>
                          </button>
                        </div>
                        <div className={`grid gap-1 ${isMobileViewport && hasBottomNavEl ? 'grid-cols-4' : 'grid-cols-3'}`}>
                          {isMobileViewport && hasBottomNavEl && (
                            <button
                              type="button"
                              onClick={() => {
                                setIsHeroQuickMenuOpen(false);
                                updateHeroPosture('walk');
                              }}
                              className={`min-h-[34px] px-1 py-1 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[9.5px] font-bold cursor-pointer transition-colors ${
                                heroPosture === 'walk' && isDockedOnNav
                                  ? 'bg-orange-500 text-white'
                                  : 'bg-white/5 hover:bg-white/15 text-white/85'
                              }`}
                            >
                              <Footprints className="w-3.5 h-3.5" />
                              <span>Tembea</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setIsHeroQuickMenuOpen(false);
                              updateHeroPosture('sit');
                            }}
                            className={`min-h-[34px] px-1 py-1 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[9.5px] font-bold cursor-pointer transition-colors ${
                              heroPosture === 'sit'
                                ? 'bg-orange-500 text-white'
                                : 'bg-white/5 hover:bg-white/15 text-white/85'
                            }`}
                          >
                            <Armchair className="w-3.5 h-3.5" />
                            <span>Kaa</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsHeroQuickMenuOpen(false);
                              updateHeroPosture('stand');
                            }}
                            className={`min-h-[34px] px-1 py-1 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[9.5px] font-bold cursor-pointer transition-colors ${
                              heroPosture === 'stand'
                                ? 'bg-orange-500 text-white'
                                : 'bg-white/5 hover:bg-white/15 text-white/85'
                            }`}
                          >
                            <UserIcon className="w-3.5 h-3.5" />
                            <span>Simama</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsHeroQuickMenuOpen(false);
                              updateHeroPosture('sleep');
                            }}
                            className={`min-h-[34px] px-1 py-1 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[9.5px] font-bold cursor-pointer transition-colors ${
                              heroPosture === 'sleep'
                                ? 'bg-indigo-500 text-white'
                                : 'bg-white/5 hover:bg-white/15 text-white/85'
                            }`}
                          >
                            <MoonStar className="w-3.5 h-3.5" />
                            <span>Lala</span>
                          </button>
                        </div>
                        {isMobileViewport && hasBottomNavEl && !isDockedOnNav && (
                          <button
                            type="button"
                            onClick={() => {
                              setIsHeroQuickMenuOpen(false);
                              setIsDockedOnNav(true);
                              triggerLandingBounce();
                              try { localStorage.setItem('papo_hero_docked_nav', 'true'); } catch {}
                              triggerHeroMood('welcome', heroPosture === 'sit' || heroPosture === 'sleep' ? 'Nimekaa juu ya menyu! 😊' : 'Nimerudi juu ya menyu! 🚶', 2800);
                            }}
                            className="w-full min-h-[34px] px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-emerald-300 text-[11px] font-bold cursor-pointer"
                          >
                            Rudisha kwenye Menyu
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsHeroQuickMenuOpen(false);
                          toggleFabHidden(true);
                        }}
                        className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl hover:bg-white/10 flex items-center gap-2 text-xs font-semibold text-left text-white/80 cursor-pointer"
                      >
                        <EyeOff className="w-3.5 h-3.5 text-neutral-300 shrink-0" />
                        <span>Ficha Pembeni</span>
                      </button>
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Discreet Hide / Tuck button */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsHeroQuickMenuOpen(false);
                toggleFabHidden(true);
              }}
              aria-label="Ficha msaidizi wa AI pembeni"
              title="Ficha pembeni"
              className={`absolute z-20 ${
                isDockedNavActive ? 'top-2 -right-2 w-5 h-5' : '-top-1 -right-1 w-6 h-6'
              } rounded-full bg-[#151B30]/90 hover:bg-[#151B30] text-white/85 hover:text-white border border-white/20 shadow-md flex items-center justify-center opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer`}
            >
              <EyeOff className={isDockedNavActive ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
            </button>

            {/* Interactive Superhero Mascot Trigger (Tap = Chat, Hold = Quick Menu, Drag = Fly) */}
            <button
              type="button"
              onPointerDown={(e) => {
                if (e.button !== 0 && e.pointerType === 'mouse') return;
                pointerCleanupsRef.current?.();
                longPressTriggeredRef.current = false;
                isDraggingFabRef.current = false;

                const activePointerId = e.pointerId;
                const startX = e.clientX;
                const startY = e.clientY;
                const originX = fabPosRef.current.x;
                const originY = fabPosRef.current.y;
                let moved = false;
                let latestPos = { x: originX, y: originY };

                updateFabPlacementAt(originX, originY);
                setIsFabHeld(true);

                if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
                holdTimerRef.current = setTimeout(() => {
                  if (!moved) {
                    longPressTriggeredRef.current = true;
                    updateFabPlacementAt(latestPos.x, latestPos.y);
                    setIsHeroQuickMenuOpen(true);
                    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                      navigator.vibrate(18);
                    }
                  }
                }, 420);

                const handlePointerMove = (moveEvent: PointerEvent) => {
                  if (moveEvent.pointerId !== activePointerId) return;
                  const dx = moveEvent.clientX - startX;
                  const dy = moveEvent.clientY - startY;
                  if (!moved && Math.hypot(dx, dy) > 6) {
                    moved = true;
                    isDraggingFabRef.current = true;
                    longPressTriggeredRef.current = false;
                    if (holdTimerRef.current) {
                      clearTimeout(holdTimerRef.current);
                      holdTimerRef.current = null;
                    }
                    setIsFabHeld(false);
                    setIsHeroQuickMenuOpen(false);
                    setIsFabDragging(true);
                  }
                  if (moved) {
                    const clamped = getClampedFabPos(originX + dx, originY + dy);
                    latestPos = clamped;
                    if (fabContainerRef.current) {
                      fabContainerRef.current.style.left = `${clamped.x}px`;
                      fabContainerRef.current.style.top = `${clamped.y}px`;
                    }
                    const currentNav = measureBottomNav();
                    if (currentNav) {
                      const nearBottom =
                        clamped.y + 74 >= currentNav.top - 76 &&
                        clamped.y <= currentNav.top + 40 &&
                        clamped.x + 58 >= currentNav.left - 32 &&
                        clamped.x <= currentNav.right + 32;
                      setIsNearNavSnap(nearBottom);
                    } else {
                      setIsNearNavSnap(false);
                    }
                    updateFabPlacementAt(clamped.x, clamped.y);
                  }
                };

                const finishPointer = (endEvent?: PointerEvent | FocusEvent) => {
                  if (endEvent && 'pointerId' in endEvent && endEvent.pointerId !== activePointerId) return;
                  if (holdTimerRef.current) {
                    clearTimeout(holdTimerRef.current);
                    holdTimerRef.current = null;
                  }
                  setIsFabHeld(false);
                  setIsFabDragging(false);
                  setIsNearNavSnap(false);
                  if (moved) {
                    let snappedPos = { ...latestPos };
                    const currentNav = measureBottomNav();
                    const nearNav =
                      Boolean(currentNav) &&
                      latestPos.y + 74 >= (currentNav?.top || 0) - 76 &&
                      latestPos.y <= (currentNav?.top || 0) + 40 &&
                      latestPos.x + 58 >= (currentNav?.left || 0) - 32 &&
                      latestPos.x <= (currentNav?.right || 0) + 32;

                    if (nearNav && currentNav) {
                      hasUserMovedDockedRef.current = true;
                      const minX = Math.round(currentNav.left + 4);
                      const maxX = Math.round(Math.max(minX, currentNav.right - 66));
                      snappedPos = {
                        x: Math.min(Math.max(minX, latestPos.x), maxX),
                        y: Math.round(currentNav.top - 78),
                      };
                      setIsDockedOnNav(true);
                      triggerLandingBounce();
                      const droppedTip = getTabTipForX(snappedPos.x + 26, currentNav);
                      if (droppedTip) setActiveNavTabTip(droppedTip);
                      try {
                        localStorage.setItem('papo_hero_docked_nav', 'true');
                      } catch {}
                      triggerHeroMood(
                        heroPosture === 'sit' ? 'idle' : 'celebration',
                        heroPosture === 'sit' || heroPosture === 'sleep' ? 'Nimekaa hapa juu ya menyu! 😊' : 'Nimekaa hapa juu ya menyu! 🚶',
                        2800
                      );
                    } else {
                      setIsDockedOnNav(false);
                      try {
                        localStorage.setItem('papo_hero_docked_nav', 'false');
                      } catch {}
                      // Magnetic edge snap within 44px of left or right viewport borders
                      if (typeof window !== 'undefined') {
                        const elW = fabContainerRef.current?.offsetWidth || 74;
                        const maxX = Math.max(8, window.innerWidth - elW - 8);
                        if (snappedPos.x <= 44) {
                          snappedPos.x = 10;
                        } else if (snappedPos.x >= maxX - 36) {
                          snappedPos.x = maxX;
                        }
                      }
                      try {
                        localStorage.setItem('papo_hero_fab_pos', JSON.stringify(snappedPos));
                      } catch {}
                    }
                    setFabPos(snappedPos);
                    updateFabPlacementAt(snappedPos.x, snappedPos.y);
                    setTimeout(() => {
                      isDraggingFabRef.current = false;
                    }, 90);
                  }
                  cleanup();
                };

                const cleanup = () => {
                  window.removeEventListener('pointermove', handlePointerMove);
                  window.removeEventListener('pointerup', finishPointer);
                  window.removeEventListener('pointercancel', finishPointer);
                  window.removeEventListener('blur', finishPointer);
                  pointerCleanupsRef.current = null;
                };

                pointerCleanupsRef.current = cleanup;
                window.addEventListener('pointermove', handlePointerMove, { passive: true });
                window.addEventListener('pointerup', finishPointer);
                window.addEventListener('pointercancel', finishPointer);
                window.addEventListener('blur', finishPointer);
              }}
              onContextMenu={(e) => e.preventDefault()}
              onClick={() => {
                if (isDraggingFabRef.current) return;
                if (longPressTriggeredRef.current) {
                  longPressTriggeredRef.current = false;
                  return;
                }
                const now = Date.now();
                if (now - lastTapTimeRef.current < 240) {
                  if (singleTapTimerRef.current) {
                    clearTimeout(singleTapTimerRef.current);
                    singleTapTimerRef.current = null;
                  }
                  lastTapTimeRef.current = 0;
                  triggerHeroJump();
                  const offerMsg = DOUBLE_TAP_OFFERS[Math.floor(Math.random() * DOUBLE_TAP_OFFERS.length)];
                  triggerHeroMood('celebration', offerMsg, 5500);
                  playHeroSound('celebrate', !autoVoiceEnabledRef.current);
                  return;
                }
                lastTapTimeRef.current = now;
                if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
                singleTapTimerRef.current = setTimeout(() => {
                  singleTapTimerRef.current = null;
                  if (heroPosture === 'sleep') {
                    updateHeroPosture('sit', false);
                  }
                  triggerHeroJump();
                  setIsHeroQuickMenuOpen(false);
                  if (voiceModeOpenRef.current) {
                    if (isListening) {
                      stopListening(false);
                    } else {
                      setVoiceErrorMessage(null);
                      startListening(false);
                    }
                    return;
                  }
                  setIsOpen((prev) => !prev);
                }, 220);
              }}
              aria-label="Fungua Papo Hero AI (Gusa mara 2 kwa ofa • Shikilia kwa vitendo vya haraka)"
              title="Bofya kuongea • Gusa mara 2 kwa ofa • Shikilia kwa menyu • Kokota popote"
              className={`relative flex flex-col items-center justify-center touch-none cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-2xl ${
                isDockedNavActive ? 'p-0 min-w-[52px] min-h-[60px]' : 'p-1 min-w-[64px] min-h-[78px]'
              }`}
            >
              {isVoiceModeOpen && !prefersReducedMotion && (
                <motion.span
                  aria-hidden="true"
                  animate={{
                    scale: isListening ? 1 + micLevel * 0.42 : currentlySpeakingId ? [1, 1.18, 1] : 1.04,
                    opacity: isListening ? 0.55 : currentlySpeakingId ? [0.25, 0.5, 0.25] : 0.22,
                  }}
                  transition={
                    isListening
                      ? { duration: 0.1 }
                      : { duration: 1.1, repeat: Infinity, ease: 'easeInOut' }
                  }
                  className={`pointer-events-none absolute inset-1 rounded-full -z-10 blur-md ${
                    isListening
                      ? 'bg-emerald-400/55'
                      : isTranscribing || isLoading
                      ? 'bg-amber-400/50'
                      : 'bg-cyan-400/55'
                  }`}
                />
              )}
              <PapoHeroMascot
                role={mascotRole}
                mood={effectiveMood}
                size={isMobileViewport ? (isDockedNavActive ? 62 : 70) : 88}
                animate={!isOpen}
                isSpeaking={Boolean(currentlySpeakingId)}
                isDragging={isFabDragging}
                isHeld={isFabHeld}
                isWaving={isFabHeld || activeShowcasePose === 'wave'}
                isWalking={false}
                isSitting={
                  activeShowcasePose === 'peace_sit' ||
                  activeShowcasePose === 'sit_ledge' ||
                  isSittingActive
                }
                heroPose={activeShowcasePose}
                isNightMode={isNightMode}
                justLanded={justLanded}
                isJumping={isJumping}
                eyeOffset={eyeOffset}
                facing="right"
              />

              {!isDockedNavActive && currentlySpeakingId && (
                <span className="-mt-1.5 inline-flex items-center justify-center p-1 rounded-full bg-[#151B30] text-amber-300 border border-cyan-400/50 shadow-md">
                  <Volume2 className="w-3 h-3" />
                </span>
              )}
            </button>
          </div>
        </motion.div>
      ) : (
        /* DOCKED PEEKING SUPERHERO TAB WHEN HIDDEN */
        <motion.button
          key="papo-hero-peek-tab"
          type="button"
          initial={{ x: -56, opacity: 0, rotate: -10 }}
          animate={{ x: 0, opacity: 1, rotate: 0 }}
          exit={{ x: -56, opacity: 0, rotate: -12 }}
          transition={{ type: 'spring', stiffness: 320, damping: 22 }}
          whileHover={{ scale: 1.06, x: 3 }}
          whileTap={{ scale: 0.95 }}
          onClick={() => toggleFabHidden(false)}
          aria-label="Onyesha Papo Hero AI"
          title="Onyesha Papo Hero AI"
          className="fixed bottom-20 left-0 z-[160] flex items-center justify-center pl-1 pr-2 py-1 rounded-r-2xl bg-[#151B30]/95 hover:bg-[#151B30] text-white border-y border-r border-cyan-400/40 shadow-xl backdrop-blur-md cursor-pointer min-h-[44px]"
        >
          <PapoHeroMascot role={mascotRole} variant="peek" size={34} animate={false} />
        </motion.button>
      )}
      </AnimatePresence>

      {/* DRAWER / MODAL CHAT UI */}
      <AnimatePresence>
        {isOpen && (
          <div className="fixed inset-0 z-[250] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-md">
            <motion.div
              initial={{ y: '100%', opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: '100%', opacity: 0 }}
              transition={{ type: 'spring', damping: 28, stiffness: 220 }}
              className={`w-full sm:max-w-lg h-[90vh] sm:h-[670px] rounded-t-[2.5rem] sm:rounded-[2.5rem] shadow-2xl border flex flex-col overflow-hidden relative transition-colors duration-300 ${
                themeMode === 'dark' 
                  ? 'bg-[#121218] text-white border-white/10' 
                  : 'bg-slate-50 text-slate-900 border-slate-200/80'
              }`}
            >
              {/* CLEAR CONFIRMATION OVERLAY MODAL */}
              <AnimatePresence>
                {showClearConfirm && (
                  <div className="absolute inset-0 z-[300] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <motion.div
                      initial={{ scale: 0.9, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.9, opacity: 0 }}
                      className={`p-6 rounded-3xl max-w-xs w-full shadow-2xl border text-center space-y-4 ${
                        themeMode === 'dark' ? 'bg-[#1c1c28] border-neutral-700 text-white' : 'bg-white border-slate-200 text-slate-900'
                      }`}
                    >
                      <div className="w-12 h-12 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-500 flex items-center justify-center mx-auto">
                        <Trash2 className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="font-black text-base uppercase tracking-tight">Futa Meseji Zote?</h4>
                        <p className={`text-xs mt-1 ${themeMode === 'dark' ? 'text-neutral-400' : 'text-slate-500'}`}>
                          Je, una uhakika unataka kufuta mazungumzo yote na AI Assistant?
                        </p>
                      </div>
                      <div className="flex gap-2 pt-2">
                        <button
                          onClick={handleClearAllMessages}
                          className="flex-1 bg-red-600 hover:bg-red-500 text-white font-black py-2.5 rounded-xl text-xs uppercase tracking-wider transition-all active:scale-95 shadow-md shadow-red-600/30"
                        >
                          Futa Zote 🗑️
                        </button>
                        <button
                          onClick={() => setShowClearConfirm(false)}
                          className={`flex-1 font-bold py-2.5 rounded-xl text-xs uppercase transition-all ${
                            themeMode === 'dark' ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300' : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                          }`}
                        >
                          Ghairi
                        </button>
                      </div>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>

              {/* HEADER */}
              <div className={`px-4 py-3 border-b flex items-center justify-between shrink-0 transition-colors duration-300 ${
                themeMode === 'dark'
                  ? 'bg-[#181824] border-white/10'
                  : 'bg-white border-slate-200/90 shadow-xs'
              }`}>
                {/* LEFT: AVATAR & INFO */}
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 bg-[#0B1220] border border-cyan-400/35 shadow-inner overflow-hidden" title="Zungusha 360° kwa kidole">
                    <PapoHeroMascot
                      role={mascotRole}
                      mood={effectiveMood === 'sleeping' ? 'idle' : effectiveMood}
                      variant="peek"
                      size={40}
                      animate={isOpen}
                      isSpeaking={Boolean(currentlySpeakingId)}
                      interactiveSpin
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className={`font-black text-sm tracking-tight uppercase truncate ${themeMode === 'dark' ? 'text-white' : 'text-slate-900'}`}>
                        {getRoleTitle()}
                      </h3>
                      <span className="bg-orange-500/20 text-orange-500 border border-orange-500/30 px-1.5 py-0.2 rounded-full text-[8px] font-black uppercase tracking-wider shrink-0">
                        🇹🇿 PAPO
                      </span>
                    </div>
                    <button 
                      onClick={fetchCurrentLocation}
                      className={`flex items-center gap-1 font-semibold text-[10px] transition-colors truncate max-w-[130px] ${
                        themeMode === 'dark' ? 'text-amber-300/90 hover:text-amber-300' : 'text-amber-700 hover:text-amber-900'
                      }`}
                      title="Bonyeza kuhuisha eneo yako halisi (GPS)"
                    >
                      <MapPin className={`w-3 h-3 text-amber-500 shrink-0 ${isLocating ? 'animate-spin' : ''}`} />
                      <span className="truncate">{userLocation}</span>
                    </button>
                  </div>
                </div>

                {/* RIGHT: CONTROLS & CLOSE BUTTON */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className={`flex items-center p-1 rounded-full border ${
                    themeMode === 'dark' ? 'bg-[#111118] border-white/10' : 'bg-slate-100 border-slate-200'
                  }`}>
                    {/* SHOW / HIDE FAB TOGGLE IN CHAT HEADER */}
                    <button
                      onClick={() => toggleFabHidden(!isFabHidden)}
                      className={`p-1.5 rounded-full transition-all ${
                        isFabHidden 
                          ? 'text-amber-400 bg-amber-500/10' 
                          : (themeMode === 'dark' ? 'text-neutral-400 hover:bg-white/10' : 'text-slate-500 hover:bg-slate-200')
                      }`}
                      title={isFabHidden ? 'Onyesha icon ya AI kwenye screen' : 'Ficha icon ya AI kwenye screen'}
                    >
                      {isFabHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>

                    {/* LIGHT / NIGHT MODE TOGGLE */}
                    <button
                      onClick={() => {
                        const nextMode = themeMode === 'dark' ? 'light' : 'dark';
                        setThemeMode(nextMode);
                        toast.info(nextMode === 'light' ? '💡 Light Mode' : '🌙 Night Mode');
                      }}
                      className={`p-1.5 rounded-full transition-all ${
                        themeMode === 'dark' 
                          ? 'text-amber-300 hover:bg-white/10' 
                          : 'text-amber-600 hover:bg-slate-200'
                      }`}
                      title={themeMode === 'dark' ? 'Light Mode 💡' : 'Night Mode 🌙'}
                    >
                      {themeMode === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                    </button>

                    {/* LIVE VOICE CONVERSATION MODE */}
                    <button
                      type="button"
                      onClick={openVoiceMode}
                      className={`p-1.5 rounded-full transition-all cursor-pointer ${
                        themeMode === 'dark'
                          ? 'text-emerald-300 hover:bg-emerald-500/15'
                          : 'text-emerald-600 hover:bg-emerald-100'
                      }`}
                      title="Ongea kwa Sauti (Live)"
                      aria-label="Ongea kwa sauti"
                    >
                      <Mic className="w-3.5 h-3.5" />
                    </button>

                    {/* AUTO VOICE TOGGLE */}
                    <button
                      onClick={() => {
                        const nextState = !autoVoiceEnabled;
                        setAutoVoiceEnabled(nextState);
                        if (!nextState) {
                          stopAllSpeech();
                        }
                        toast.info(nextState ? 'Sauti: Wazi' : 'Sauti: Imefungwa');
                      }}
                      className={`p-1.5 rounded-full transition-all ${
                        autoVoiceEnabled 
                          ? 'text-amber-500' 
                          : (themeMode === 'dark' ? 'text-neutral-500 hover:bg-white/10' : 'text-slate-400 hover:bg-slate-200')
                      }`}
                      title={autoVoiceEnabled ? 'Sauti Wazi' : 'Sauti Imefungwa'}
                    >
                      {autoVoiceEnabled ? <Volume2 className="w-3.5 h-3.5 animate-pulse" /> : <VolumeX className="w-3.5 h-3.5" />}
                    </button>

                    {/* MEMORY MANAGER BUTTON */}
                    <button
                      onClick={() => setShowMemoryPanel((p) => !p)}
                      className={`p-1.5 rounded-full transition-all ${
                        showMemoryPanel
                          ? 'text-cyan-300 bg-cyan-500/20'
                          : themeMode === 'dark'
                          ? 'text-cyan-300/80 hover:bg-white/10'
                          : 'text-cyan-700 hover:bg-slate-200'
                      }`}
                      title="Ninachokumbuka"
                      aria-label="Fungua kumbukumbu ya Papo Hero"
                    >
                      <Brain className="w-3.5 h-3.5" />
                    </button>

                    {/* CLEAR MESSAGES BUTTON */}
                    <button
                      onClick={() => setShowClearConfirm(true)}
                      className={`p-1.5 rounded-full transition-all ${
                        themeMode === 'dark'
                          ? 'text-red-400 hover:bg-red-950/50'
                          : 'text-red-500 hover:bg-red-50'
                      }`}
                      title="Futa Meseji Zote"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* CLOSE BUTTON */}
                  <button
                    onClick={() => {
                      stopAllSpeech();
                      setIsOpen(false);
                    }}
                    className="w-8 h-8 rounded-full bg-red-600/90 hover:bg-red-600 text-white font-bold flex items-center justify-center transition-transform active:scale-90 shadow-md shadow-red-600/20 shrink-0 border border-red-400/30"
                    title="Funga (Close)"
                  >
                    <X className="w-4 h-4 stroke-[2.5]" />
                  </button>
                </div>
              </div>

              {showMemoryPanel && (
                <HeroMemoryPanel
                  memory={heroMemory}
                  onRemoveItem={(kind, keyOrValue) => {
                    setHeroMemory((prev) => {
                      const updated = removeHeroMemoryEntry(user?.uid, prev, kind, keyOrValue);
                      heroMemoryRef.current = updated;
                      return updated;
                    });
                  }}
                  onClearAll={() => {
                    const cleared = clearAllHeroMemory(user?.uid);
                    heroMemoryRef.current = cleared;
                    setHeroMemory(cleared);
                    toast.success('Kumbukumbu zote zimefutwa.');
                  }}
                  onClose={() => setShowMemoryPanel(false)}
                />
              )}

              {/* AUTOMATIC AI ROLE INDICATOR */}
              <div className={`px-4 py-2 border-b flex items-center justify-between gap-2 overflow-x-auto no-scrollbar ${
                themeMode === 'dark' ? 'bg-[#12121c] border-white/10' : 'bg-slate-100/90 border-slate-200'
              }`}>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                  <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 shrink-0">
                    AI Assistant Yako:
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-black uppercase tracking-wide flex items-center gap-1.5 shrink-0 shadow-xs ${
                    activeRole === 'dereva'
                      ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                      : activeRole === 'vendor'
                        ? 'bg-purple-500/20 text-purple-400 border border-purple-500/40'
                        : 'bg-orange-500/20 text-orange-400 border border-orange-500/40'
                  }`}>
                    {activeRole === 'dereva' && <Car className="w-3.5 h-3.5 text-emerald-400" />}
                    {activeRole === 'vendor' && <Store className="w-3.5 h-3.5 text-purple-400" />}
                    {activeRole === 'mteja' && <ShoppingBag className="w-3.5 h-3.5 text-orange-400" />}
                    <span>{activeRole === 'dereva' ? 'Dereva AI 🚖' : activeRole === 'vendor' ? 'Vendor AI 🏪' : 'Mteja AI 🛍️'}</span>
                  </span>
                </div>

                <span className="text-[9px] font-bold text-emerald-400 uppercase tracking-wider bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                  Tayari 🟢
                </span>
              </div>

              {/* MESSAGES BODY */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 no-scrollbar">
                <AnimatePresence initial={false}>
                  {messages.map((msg) => (
                    <motion.div
                      key={msg.id}
                      initial={{ opacity: 0, y: 10, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.8, x: -20 }}
                      className={`flex gap-3 ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      {msg.sender === 'maya' && (
                        <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-1 bg-[#151B30]/10 dark:bg-white/5 border border-orange-500/20">
                          <PapoHeroMascot role={activeRole} variant="peek" size={28} animate={false} />
                        </div>
                      )}

                      <div className={`max-w-[85%] rounded-2xl p-4 text-sm leading-relaxed relative group transition-all ${
                        msg.sender === 'user'
                          ? 'bg-gradient-to-r from-orange-600 via-amber-600 to-orange-500 text-white rounded-tr-none font-medium shadow-md shadow-orange-600/20 pr-8'
                          : themeMode === 'dark'
                            ? 'bg-[#1c1c28] border border-white/10 text-neutral-200 rounded-tl-none shadow-sm'
                            : 'bg-white border border-slate-200/90 text-slate-800 rounded-tl-none shadow-sm'
                      }`}>
                        {msg.sender === 'user' && (
                          <button
                            onClick={() => handleDeleteMessage(msg.id)}
                            className="absolute top-2.5 right-2 text-white/70 hover:text-white transition-opacity p-1 rounded-md hover:bg-black/20"
                            title="Futa meseji hii"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {msg.sender === 'maya' && (
                          <div className={`flex justify-between items-center mb-2 pb-1.5 border-b ${
                            themeMode === 'dark' ? 'border-white/10' : 'border-slate-100'
                          }`}>
                            <span className="text-[10px] text-amber-500 font-bold uppercase tracking-wider flex items-center gap-1">
                              {getRoleTitle()}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => speakText(msg.text, msg.id)}
                                className={`px-2 py-0.5 rounded-md text-xs flex items-center gap-1 transition-colors ${
                                  currentlySpeakingId === msg.id 
                                    ? 'bg-amber-500 text-black font-bold animate-pulse' 
                                    : themeMode === 'dark' ? 'text-neutral-400 hover:text-white hover:bg-white/10' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                                }`}
                                title="Sikiliza sauti ya jibu hili"
                              >
                                {currentlySpeakingId === msg.id ? (
                                  <>
                                    <Pause className="w-3.5 h-3.5" />
                                    <span className="text-[9px]">Inasoma...</span>
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="w-3.5 h-3.5 text-amber-500" />
                                    <span className="text-[9px]">Sikiliza</span>
                                  </>
                                )}
                              </button>

                              <button
                                onClick={() => handleDeleteMessage(msg.id)}
                                className={`p-1 rounded-md text-xs flex items-center gap-1 transition-colors ${
                                  themeMode === 'dark' ? 'text-neutral-400 hover:text-red-400 hover:bg-white/10' : 'text-slate-400 hover:text-red-600 hover:bg-slate-100'
                                }`}
                                title="Futa meseji hii"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}

                        {msg.imagePreview && (
                          <img
                            src={msg.imagePreview}
                            alt="Picha iliyotumwa"
                            className="mb-2.5 rounded-xl max-h-48 w-auto object-cover border border-white/20 shadow-sm"
                          />
                        )}
                        <div className="whitespace-pre-wrap">{msg.text}</div>

                        {msg.pendingConfirmation && (
                          <motion.div
                            initial={{ scale: 0.95, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            className={`mt-4 p-4 rounded-xl border space-y-3 ${
                              themeMode === 'dark' 
                                ? 'bg-[#12121c] border-amber-500/40' 
                                : 'bg-amber-50/90 border-amber-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 text-amber-600 font-black text-xs uppercase tracking-wider">
                              <ShieldCheck className="w-4 h-4" />
                              <span>{msg.pendingConfirmation.title}</span>
                            </div>

                            <div className={`p-3 rounded-lg text-xs space-y-1 font-mono ${
                              themeMode === 'dark' ? 'bg-black/40 text-neutral-300' : 'bg-white text-slate-800 border border-amber-200'
                            }`}>
                              {msg.pendingConfirmation.details.amount && (
                                <div className="flex justify-between">
                                  <span>Kiasi:</span>
                                  <span className="text-amber-600 font-bold">TSH {msg.pendingConfirmation.details.amount.toLocaleString()}</span>
                                </div>
                              )}
                              {msg.pendingConfirmation.details.method && (
                                <div className="flex justify-between">
                                  <span>Njia:</span>
                                  <span className="uppercase text-orange-600 font-bold">{msg.pendingConfirmation.details.method}</span>
                                </div>
                              )}
                              {msg.pendingConfirmation.details.vehicle_type && (
                                <div className="flex justify-between">
                                  <span>Usafiri:</span>
                                  <span className="uppercase text-amber-600 font-bold">{msg.pendingConfirmation.details.vehicle_type}</span>
                                </div>
                              )}
                              {msg.pendingConfirmation.details.pickup_location && (
                                <div className="flex justify-between">
                                  <span>Kuanzia:</span>
                                  <span className="font-sans font-medium">{msg.pendingConfirmation.details.pickup_location}</span>
                                </div>
                              )}
                              {msg.pendingConfirmation.details.destination && (
                                <div className="flex justify-between">
                                  <span>Kufika:</span>
                                  <span className="font-sans font-medium">{msg.pendingConfirmation.details.destination}</span>
                                </div>
                              )}
                            </div>

                            <div className="flex gap-2 pt-1">
                              <button
                                onClick={() => handleConfirmAction(msg.id, msg.pendingConfirmation?.details, true)}
                                className="flex-1 bg-amber-500 hover:bg-amber-600 text-black font-black py-2.5 px-3 rounded-lg text-xs uppercase tracking-wider transition-all shadow-sm"
                              >
                                Thibitisha Sasa
                              </button>
                              <button
                                onClick={() => handleConfirmAction(msg.id, msg.pendingConfirmation?.details, false)}
                                className={`font-bold py-2.5 px-3 rounded-lg text-xs uppercase transition-all ${
                                  themeMode === 'dark' ? 'bg-white/10 hover:bg-white/20 text-white' : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                                }`}
                              >
                                Ghairi
                              </button>
                            </div>
                          </motion.div>
                        )}
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>

                {isLoading && (
                  <div className="flex gap-3 justify-start items-center">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${getRoleFabStyle()}`}>
                      <Sparkles className="w-4 h-4 text-white animate-spin" />
                    </div>
                    <div className={`border px-4 py-3 rounded-2xl text-xs font-mono flex items-center gap-2 ${
                      themeMode === 'dark' 
                        ? 'bg-[#1c1c28] border-white/10 text-neutral-400' 
                        : 'bg-white border-slate-200 text-slate-600 shadow-xs'
                    }`}>
                      <div className="w-2 h-2 bg-amber-500 rounded-full animate-ping" />
                      {getRoleTitle()} inafikiria na kuandaa maelezo...
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* SAVED PLACES + CONTEXT-AWARE QUICK PROMPT CHIPS */}
              <div className={`px-4 py-2 border-t flex items-center gap-2 overflow-x-auto no-scrollbar ${
                themeMode === 'dark' ? 'bg-[#0f0f16] border-white/5' : 'bg-slate-100/80 border-slate-200/80'
              }`}>
                <button
                  type="button"
                  onClick={() => {
                    if (savedPlaces.home) {
                      handleSendMessage(`Ita usafiri au chakula kwenda Nyumbani (${savedPlaces.home})`);
                    } else {
                      updateSavedPlace('home', userLocation);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    updateSavedPlace('home', userLocation);
                  }}
                  title={savedPlaces.home ? `Nyumbani: ${savedPlaces.home} (Right-click kuhifadhi eneo jipya)` : 'Bofya kuhifadhi eneo la sasa kama Nyumbani'}
                  className={`shrink-0 text-[11px] font-bold px-2.5 py-1.5 rounded-full border flex items-center gap-1 transition-all active:scale-95 ${
                    savedPlaces.home
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25'
                      : themeMode === 'dark'
                        ? 'bg-[#1c1c28] text-amber-300 border-amber-500/30 hover:bg-[#28283a]'
                        : 'bg-amber-50 text-amber-700 border-amber-300'
                  }`}
                >
                  <Home className="w-3 h-3" />
                  <span>{savedPlaces.home ? 'Nyumbani' : '+ Nyumbani'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (savedPlaces.work) {
                      handleSendMessage(`Ita usafiri au chakula kwenda Kazini (${savedPlaces.work})`);
                    } else {
                      updateSavedPlace('work', userLocation);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    updateSavedPlace('work', userLocation);
                  }}
                  title={savedPlaces.work ? `Kazini: ${savedPlaces.work} (Right-click kuhifadhi eneo jipya)` : 'Bofya kuhifadhi eneo la sasa kama Kazini'}
                  className={`shrink-0 text-[11px] font-bold px-2.5 py-1.5 rounded-full border flex items-center gap-1 transition-all active:scale-95 ${
                    savedPlaces.work
                      ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30 hover:bg-cyan-500/25'
                      : themeMode === 'dark'
                        ? 'bg-[#1c1c28] text-cyan-300 border-cyan-500/30 hover:bg-[#28283a]'
                        : 'bg-cyan-50 text-cyan-700 border-cyan-300'
                  }`}
                >
                  <Briefcase className="w-3 h-3" />
                  <span>{savedPlaces.work ? 'Kazini' : '+ Kazini'}</span>
                </button>

                {getQuickPrompts().map((qp, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendMessage(qp.prompt)}
                    className={`shrink-0 text-[11px] font-medium px-3 py-1.5 rounded-full border transition-all active:scale-95 ${
                      themeMode === 'dark'
                        ? 'bg-[#1c1c28] hover:bg-[#28283a] text-neutral-300 border-white/10'
                        : 'bg-white hover:bg-slate-200/60 text-slate-700 border-slate-200 shadow-xs'
                    }`}
                  >
                    {qp.label}
                  </button>
                ))}
              </div>

              {/* PENDING IMAGE PREVIEW BAR */}
              {pendingImage && (
                <div className={`px-4 py-2 border-t flex items-center justify-between gap-3 ${
                  themeMode === 'dark' ? 'bg-[#151520] border-white/10' : 'bg-amber-50/70 border-slate-200'
                }`}>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={pendingImage.previewUrl}
                      alt="Picha iliyochaguliwa"
                      className="w-10 h-10 rounded-lg object-cover border border-amber-500/40 shrink-0"
                    />
                    <span className={`text-xs font-semibold truncate ${themeMode === 'dark' ? 'text-amber-300' : 'text-amber-800'}`}>
                      Picha ipo tayari kuchambuliwa 📷
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingImage(null)}
                    aria-label="Ondoa picha"
                    className="p-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-400 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* INPUT FORM WITH SWAHILI VOICE RECOGNITION & IMAGE SCAN */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendMessage();
                }}
                className={`p-3 sm:p-4 border-t flex items-center gap-2 shrink-0 relative ${
                  themeMode === 'dark' ? 'bg-[#0a0a0f] border-white/10' : 'bg-white border-slate-200 shadow-md'
                }`}
              >
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImageSelect}
                  className="hidden"
                />

                {isListening && (
                  <div className="absolute -top-10 left-4 right-4 bg-amber-600 text-white text-xs font-bold py-1.5 px-3 rounded-lg shadow-lg flex items-center justify-between animate-pulse">
                    <span className="flex items-center gap-2">
                      <Radio className="w-4 h-4 text-amber-200 animate-spin" />
                      AI anasikiliza sauti yako kwa Kiswahili...
                    </span>
                    <span className="text-[10px] bg-black/30 px-2 py-0.5 rounded uppercase">Sema sasa</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={toggleListening}
                  className={`w-11 h-11 rounded-xl flex items-center justify-center transition-all shrink-0 ${
                    isListening
                      ? 'bg-red-600 text-white animate-bounce shadow-lg shadow-red-600/50 border border-white'
                      : themeMode === 'dark'
                        ? 'bg-neutral-800 hover:bg-neutral-700 text-amber-400 border border-amber-500/30'
                        : 'bg-amber-50 hover:bg-amber-100 text-amber-600 border border-amber-300'
                  }`}
                  title={isListening ? 'Acha kusikiliza' : 'Ongea kwa sauti ya Kiswahili'}
                >
                  {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                </button>

                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={isLoading}
                  className={`w-11 h-11 rounded-xl flex items-center justify-center transition-all shrink-0 ${
                    pendingImage
                      ? 'bg-amber-500 text-black border border-amber-300'
                      : themeMode === 'dark'
                        ? 'bg-neutral-800 hover:bg-neutral-700 text-cyan-400 border border-cyan-500/30'
                        : 'bg-cyan-50 hover:bg-cyan-100 text-cyan-700 border border-cyan-300'
                  }`}
                  title="Tuma Picha (Risiti, Chakula au Bidhaa)"
                >
                  <ImagePlus className="w-5 h-5" />
                </button>

                <input
                  type="text"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  placeholder={isListening ? "Anasikiliza sauti..." : pendingImage ? "Uliza chochote kuhusu picha hii..." : `Sema au andika ombi kwa ${getRoleTitle()}...`}
                  className={`flex-1 text-xs sm:text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-amber-500 transition-colors border ${
                    themeMode === 'dark'
                      ? 'bg-[#161622] border-white/10 text-white placeholder-neutral-500'
                      : 'bg-slate-100 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white'
                  }`}
                  disabled={isLoading}
                />

                <button
                  type="submit"
                  disabled={(!inputMessage.trim() && !pendingImage) || isLoading}
                  className={`w-11 h-11 disabled:opacity-40 text-white rounded-xl flex items-center justify-center transition-all shadow-lg shrink-0 ${getRoleFabStyle()}`}
                >
                  <Send className="w-5 h-5" />
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}

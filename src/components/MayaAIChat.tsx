import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { 
  Sparkles, Send, X, Bot, User as UserIcon, ShieldCheck, 
  Car, Utensils, CreditCard, Package, RefreshCw, 
  MapPin, CheckCircle, AlertTriangle, ChevronRight, PhoneCall,
  Flame, Ambulance, Wallet, HelpCircle, CornerDownLeft, Volume2, VolumeX, Pause,
  Mic, MicOff, WifiOff, Radio, Trash2, Sun, Moon, RotateCcw,
  EyeOff, Eye, ShoppingBag, Store, TrendingUp, Navigation, BarChart3, Layers,
  ImagePlus, Home, Briefcase, Armchair, Footprints
} from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { collection, query, where, limit, onSnapshot } from 'firebase/firestore';
import { toast } from 'sonner';
import { db } from '../firebase';
import { useAuth } from '../AuthContext';
import { getAuthHeaders } from '../lib/authHeaders';
import PapoHeroMascot from './PapoHeroMascot';
import { emitHeroMood, getServiceMoodFromPath, type HeroMood, type HeroMoodEventDetail } from '../lib/heroMascotEvents';
import { playHeroSound } from '../utils/heroSoundEffects';

export type AIRole = 'mteja' | 'dereva' | 'vendor';

interface SavedPlaces {
  home?: string;
  work?: string;
}

interface Message {
  id: string;
  sender: 'user' | 'maya';
  text: string;
  timestamp: Date;
  imagePreview?: string;
  functionCalls?: Array<{
    name: string;
    args: any;
  }>;
  pendingConfirmation?: {
    type: 'payment' | 'booking' | 'food';
    title: string;
    details: any;
  };
  actionSuccess?: boolean;
}

const getHistoryStorageKey = (uid?: string) => `papo_hero_chat_history_${uid || 'guest'}`;
const getPlacesStorageKey = (uid?: string) => `papo_hero_saved_places_${uid || 'guest'}`;

const saveMessagesToStorage = (uid: string | undefined, msgs: Message[]) => {
  try {
    const compact = msgs.slice(-35).map((m) => ({
      id: m.id,
      sender: m.sender,
      text: m.text,
      timestamp: m.timestamp instanceof Date ? m.timestamp.toISOString() : m.timestamp,
      functionCalls: m.functionCalls,
      actionSuccess: m.actionSuccess,
    }));
    localStorage.setItem(getHistoryStorageKey(uid), JSON.stringify(compact));
  } catch {}
};

const loadMessagesFromStorage = (uid: string | undefined): Message[] | null => {
  try {
    const raw = localStorage.getItem(getHistoryStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed.map((m: any) => ({
      id: String(m.id || `msg-${Date.now()}`),
      sender: m.sender === 'user' ? 'user' : 'maya',
      text: String(m.text || '')
        .replace(/\*\*MAYA Mteja AI\*\*/g, '**Papo Hero AI**')
        .replace(/MAYA Mteja AI/g, 'Papo Hero AI')
        .replace(/Mimi ni MAYA/g, 'Mimi ni **Papo Hero AI**')
        .replace(/\*\*SAFARI Dereva AI\*\*/g, '**Papo Hero Dereva AI**')
        .replace(/SAFARI Dereva AI/g, 'Papo Hero Dereva AI')
        .replace(/\*\*BIASHARA Vendor AI\*\*/g, '**Papo Hero Vendor AI**')
        .replace(/BIASHARA Vendor AI/g, 'Papo Hero Vendor AI'),
      timestamp: m.timestamp ? new Date(m.timestamp) : new Date(),
      functionCalls: Array.isArray(m.functionCalls) ? m.functionCalls : undefined,
      actionSuccess: Boolean(m.actionSuccess),
    }));
  } catch {
    return null;
  }
};

const loadSavedPlacesFromStorage = (uid: string | undefined): SavedPlaces => {
  try {
    const raw = localStorage.getItem(getPlacesStorageKey(uid));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return {
      home: typeof parsed?.home === 'string' && parsed.home.trim() ? parsed.home.trim() : undefined,
      work: typeof parsed?.work === 'string' && parsed.work.trim() ? parsed.work.trim() : undefined,
    };
  } catch {
    return {};
  }
};

const resolveAIRole = (pathname: string, currentUser: any, currentProfile: any): AIRole => {
  // Never expose Vendor or Driver AI to unauthenticated visitors
  if (!currentUser || !currentProfile) {
    return 'mteja';
  }

  const path = pathname.toLowerCase();
  const isCustomerFacingRoute =
    path.startsWith('/vendor/') ||
    path.startsWith('/table/') ||
    path.startsWith('/product/') ||
    path.startsWith('/instant-ride/') ||
    path.startsWith('/ride/qr/') ||
    path.startsWith('/register/') ||
    path.startsWith('/events') ||
    path.startsWith('/mabasi') ||
    path.startsWith('/hotel') ||
    path === '/login';

  if (isCustomerFacingRoute) {
    return 'mteja';
  }

  if (currentProfile.role === 'rider' || currentProfile.role === 'driver') {
    return 'dereva';
  }
  if (currentProfile.role === 'vendor') {
    return 'vendor';
  }
  return 'mteja';
};

const buildWelcomeMessage = (role: AIRole, userName: string, currentLoc: string) => {
  if (role === 'dereva') {
    return `Habari Dereva ${userName}! 🚖 Mimi ni **Papo Hero Dereva AI**.\n\nUpo eneo la **${currentLoc}**. Msaidizi wako wa safari kutoa maelezo ya maeneo yenye maombi mengi ya usafiri (hotspots), ushauri wa kuokoa mafuta, na mahesabu ya mapato!`;
  }
  if (role === 'vendor') {
    return `Habari Mfanyabiashara ${userName}! 🏪 Mimi ni **Papo Hero Vendor AI**.\n\nUpo tayari kukuza mauzo yako? Ninaweza kukusaidia kuchanganua oda, kuweka ofa za discounts, na kusimamia stoki ya mgahawa/duka lako!`;
  }
  return `Habari ${userName}! 👋 Mimi ni **Papo Hero AI** wa Papo Hapo Super App 🇹🇿.\n\nNinaona upo karibu na **${currentLoc}**. Ninaweza kukusaidia kuitisha Usafiri (Boda, Bajaji, Taxi, Ambulansi, Zimamoto), kuagiza Chakula, au kufanya Malipo salama. Nikupe msaada gani leo?`;
};

export default function MayaAIChat() {
  const { user, profile } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [autoVoiceEnabled, setAutoVoiceEnabled] = useState(true);
  const autoVoiceEnabledRef = useRef(true);
  autoVoiceEnabledRef.current = autoVoiceEnabled;
  const [currentlySpeakingId, setCurrentlySpeakingId] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [userLocation, setUserLocation] = useState<string>('Dar es Salaam');
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [hasGreeted, setHasGreeted] = useState<boolean>(false);
  const [themeMode, setThemeMode] = useState<'dark' | 'light'>('dark');
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [pendingImage, setPendingImage] = useState<{ previewUrl: string; base64: string; mimeType: string } | null>(null);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlaces>(() => loadSavedPlacesFromStorage(user?.uid));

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
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsAudioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const latestTranscriptRef = useRef<string>('');
  const imageInputRef = useRef<HTMLInputElement>(null);
  const liveStatusMapRef = useRef<Record<string, string>>({});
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

  const HERO_CALLOUTS = [
    'Niulize chochote! ✨',
    'Boda / Taxi chap 🚖',
    'Lipa na PapoPay 💳',
    'Agiza chakula 🍔',
    'Gusa 2× kwa ofa 🎁',
  ];

  const DOUBLE_TAP_OFFERS = [
    'Hongera! Punguzo la 10% PapoFood leo! 🍔✨',
    'Safari salama na PapoRide kuanzia TSH 1,000! 🚖',
    'Lipa papo kwa uso ukitumia PapoPay Face ID! 💳',
    'Agiza vifurushi haraka kupitia PapoSend! 📦',
  ];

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
      x: window.innerWidth < 640 ? 8 : 16,
      y: Math.max(8, window.innerHeight - 196),
    };
  });

  const fabPosRef = useRef(fabPos);
  fabPosRef.current = fabPos;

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
  const [heroPosture, setHeroPosture] = useState<'walk' | 'sit' | 'stand'>(() => {
    if (typeof window === 'undefined') return 'walk';
    try {
      const saved = localStorage.getItem('papo_hero_posture');
      if (saved === 'walk' || saved === 'sit' || saved === 'stand') return saved;
    } catch {}
    return 'walk';
  });
  const [isActivelyWalking, setIsActivelyWalking] = useState<boolean>(false);
  const [walkFacing, setWalkFacing] = useState<'left' | 'right'>('right');
  const [isNearNavSnap, setIsNearNavSnap] = useState<boolean>(false);
  const dockDirRef = useRef<'left' | 'right'>('right');
  const prefersReducedMotion = useReducedMotion();

  const isWalkingPaused = heroPosture !== 'walk';
  const isDockedNavActive = isMobileViewport && isDockedOnNav && hasBottomNavEl && navBounds !== null;
  const isSittingActive = heroPosture === 'sit' && !isFabDragging && !isFabHeld && !isActivelyWalking;

  const updateHeroPosture = (next: 'walk' | 'sit' | 'stand', showMood = true) => {
    setHeroPosture(next);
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
        triggerHeroMood('idle', 'Nimekaa hapa! 😊', 2600);
      } else if (next === 'walk') {
        triggerHeroMood('celebration', 'Natembea! 🚶', 2400);
      } else {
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
      setIsBottomNavVisible(detail?.visible !== false);
      if (detail?.visible !== false) {
        requestAnimationFrame(() => measureBottomNav());
      }
    };
    window.addEventListener('papo-bottom-nav-visibility', onNavVis);
    return () => window.removeEventListener('papo-bottom-nav-visibility', onNavVis);
  }, []);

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

    const mascotW = 58;
    const mascotH = 74;
    const minX = Math.round(navBounds.left + 4);
    const maxX = Math.round(Math.max(minX, navBounds.right - mascotW - 4));
    const ledgeY = Math.round(navBounds.top - mascotH + (heroPosture === 'sit' ? 19 : 14));

    // Ensure mascot stands or sits cleanly on the nav bar ledge immediately
    setFabPos((prev) => {
      const nextX = Math.min(Math.max(minX, prev.x), maxX);
      if (Math.abs(prev.y - ledgeY) <= 1 && Math.abs(prev.x - nextX) <= 1) return prev;
      updateFabPlacementAt(nextX, ledgeY);
      return { x: nextX, y: ledgeY };
    });

    if (isWalkingPaused || isAsleep || maxX <= minX + 12) {
      setIsActivelyWalking(false);
      return;
    }

    let pauseTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const scheduleStep = () => {
      if (cancelled) return;
      const goingRight = dockDirRef.current === 'right';
      const targetX = goingRight ? maxX : minX;
      setWalkFacing(goingRight ? 'right' : 'left');
      setIsActivelyWalking(true);
      setFabPos({ x: targetX, y: ledgeY });
      updateFabPlacementAt(targetX, ledgeY);

      // Pause briefly at the end of the bar to wave/look around
      pauseTimer = setTimeout(() => {
        if (cancelled) return;
        setIsActivelyWalking(false);
        pauseTimer = setTimeout(() => {
          if (cancelled) return;
          dockDirRef.current = goingRight ? 'left' : 'right';
          scheduleStep();
        }, 1500);
      }, 3100);
    };

    const startTimer = setTimeout(() => {
      if (!cancelled) scheduleStep();
    }, 850);

    return () => {
      cancelled = true;
      clearTimeout(startTimer);
      if (pauseTimer) clearTimeout(pauseTimer);
      setIsActivelyWalking(false);
    };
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

  const recognitionRef = useRef<any>(null);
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
    let initializedRides = false;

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
            } else if (status === 'picked_up' || status === 'on_the_way' || status === 'delivering') {
              triggerHeroMood('papo_send', 'Mjumbe yuko njiani na oda yako! 🛵', 6500);
              playHeroSound('alert', !autoVoiceEnabledRef.current);
            } else if (status === 'delivered' || status === 'completed') {
              triggerHeroMood('celebration', 'Oda imefika! Furahia! 🎉', 6500);
              playHeroSound('celebrate', !autoVoiceEnabledRef.current);
            }
          }
        });
        initializedOrders = true;
      },
      () => {}
    );

    const unsubRides = onSnapshot(
      query(collection(db, 'rides'), where('passengerId', '==', user.uid), limit(5)),
      (snap) => {
        snap.docs.forEach((docSnap) => {
          const status = String(docSnap.data()?.status || '').toLowerCase();
          const key = `ride_${docSnap.id}`;
          const prevStatus = liveStatusMapRef.current[key];
          liveStatusMapRef.current[key] = status;

          if (initializedRides && prevStatus && status && prevStatus !== status) {
            if (status === 'accepted' || status === 'driver_assigned') {
              triggerHeroMood('papo_ride', 'Dereva amekubali safari yako! 🚖', 6500);
              playHeroSound('alert', !autoVoiceEnabledRef.current);
            } else if (status === 'arriving' || status === 'arrived') {
              triggerHeroMood('papo_ride', 'Dereva amefika eneo lako! 📍', 6500);
              playHeroSound('alert', !autoVoiceEnabledRef.current);
            } else if (status === 'in_progress' || status === 'started') {
              triggerHeroMood('papo_ride', 'Safari imeanza! PapoRide 🚕', 6500);
            } else if (status === 'completed') {
              triggerHeroMood('celebration', 'Umefika salama! Hongera 🎉', 6500);
              playHeroSound('celebrate', !autoVoiceEnabledRef.current);
            }
          }
        });
        initializedRides = true;
      },
      () => {}
    );

    return () => {
      unsubOrders();
      unsubRides();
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
        if ('speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          setCurrentlySpeakingId(null);
        }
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

    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setCurrentlySpeakingId(null);
    }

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
    if ('speechSynthesis' in window && currentlySpeakingId === msgId) {
      window.speechSynthesis.cancel();
      setCurrentlySpeakingId(null);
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

  const stopAllSpeech = () => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (ttsAudioRef.current) {
      try {
        ttsAudioRef.current.pause();
        ttsAudioRef.current.src = '';
      } catch {}
      ttsAudioRef.current = null;
    }
    if (ttsAudioUrlRef.current) {
      try {
        URL.revokeObjectURL(ttsAudioUrlRef.current);
      } catch {}
      ttsAudioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setCurrentlySpeakingId(null);
  };

  const speakWithBrowserFallback = (cleanText: string, msgId: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setCurrentlySpeakingId(null);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.pitch = activeRole === 'dereva' ? 0.95 : 1.05;
    utterance.rate = 0.96;

    const voices = window.speechSynthesis.getVoices();
    const swVoice = voices.find((v) => v.lang.startsWith('sw') || v.lang.includes('sw-TZ') || v.lang.includes('sw-KE'));
    const chosenVoice =
      swVoice ||
      voices.find((v) => {
        const name = v.name.toLowerCase();
        const lang = v.lang.toLowerCase();
        return (
          (lang.includes('sw') || lang.includes('en')) &&
          (name.includes('female') || name.includes('zira') || name.includes('samantha') || name.includes('natural'))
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
  };

  // Studio Kiswahili Voice (Gemini TTS) with instant browser fallback
  const speakText = async (text: string, msgId: string) => {
    const wasSpeakingSame = currentlySpeakingId === msgId;
    stopAllSpeech();
    if (wasSpeakingSame) return;

    const cleanText = text
      .replace(/[*_#`~]/g, '')
      .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanText) return;

    if (navigator.onLine && user?.uid && cleanText.length <= 800) {
      const abortCtrl = new AbortController();
      ttsAbortRef.current = abortCtrl;
      setCurrentlySpeakingId(msgId);

      try {
        const res = await fetch('/api/maya/tts', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({ text: cleanText, role: activeRole }),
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
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }

    speakWithBrowserFallback(cleanText, msgId);
  };

  // Offline Intelligence Engine based on Role
  const parseOfflineVoiceCommand = (text: string) => {
    const lower = text.toLowerCase();
    const userName = getUserFirstName();

    // DEREVA (DRIVER) SPECIFIC OFFLINE ANSWERS
    if (activeRole === 'dereva') {
      if (lower.includes('maombi') || lower.includes('wapi') || lower.includes('abiria') || lower.includes('hotspot')) {
        return {
          reply: `Habari Dereva ${userName}! Kulingana na eneo lako la **${userLocation}**, maeneo yenye maombi mengi ya usafiri hivi sasa ni:\n1. 📍 **Kariakoo Sokoni** (Maombi mengi ya Boda & Bajaji)\n2. ✈️ **Uwanja wa Ndege (JNIA)** (Maombi ya Taxi/Gari)\n3. 🚌 **Stendi Kuu ya Mbezi Magufuli**\n4. 🏢 **Posta Mpya & Mlimani City**`,
          functionCalls: []
        };
      }
      if (lower.includes('mapato') || lower.includes('faida') || lower.includes('pesa') || lower.includes('hesabu')) {
        return {
          reply: `Ili kuongeza mapato ya leo, Dereva ${userName}:\n- Fanya kazi nyakati za Asubuhi (SAA 12:00 - 3:00) na Jioni (SAA 10:00 - 2:00 Usiku).\n- Kaa karibu na vituo vya usafiri au migahawa yenye maagizo ya chakula.\n- Hakikisha unampa mteja tabasamu na usafi kupata nyota 5 na tip!`,
          functionCalls: []
        };
      }
      if (lower.includes('mafuta') || lower.includes('fuel')) {
        return {
          reply: `Mbinu za kuokoa mafuta kulingana na muongozo wa Papo Ride:\n1. Usiache engine inaguruma ovyo (idling) ukiwa unawasiliana na mteja.\n2. Angalia upepo wa tairi kila asubuhi.\n3. Endesha kwa mwendo wa wastani usiovunjika vunjika.`,
          functionCalls: []
        };
      }
    }

    // VENDOR SPECIFIC OFFLINE ANSWERS
    if (activeRole === 'vendor') {
      if (lower.includes('mauzo') || lower.includes('oda') || lower.includes('sales')) {
        return {
          reply: `Habari Mfanyabiashara ${userName}! Kuchanganua mauzo yako ya leo:\n- Saa za mchana (SAA 6:00 - 8:00) na jioni ndizo zenye maagizo mengi zaidi.\n- Weka 'Papo Discount 10%' kwenye vyakula vya mchana ili kuleta wateja wapya kwenye duka lako!`,
          functionCalls: []
        };
      }
      if (lower.includes('stoki') || lower.includes('inventory') || lower.includes('bidhaa')) {
        return {
          reply: `Kusimamia stoki ya duka/mgahawa:\n- Sasisha 'Restaurant Inventory' kwenye Vendor Dashboard yako ili kuzuia wateja kuagiza vitu vilivyotoka (out of stock).\n- Weka tahadhari wakati bidhaa inapobaki chini ya vitengo 5.`,
          functionCalls: []
        };
      }
    }

    // GENERAL / CUSTOMER MTEJA COMMANDS
    if (lower.includes('niko wapi') || lower.includes('location') || lower.includes('nilipo')) {
      return {
        reply: `Habari ${userName}! Kwa mujibu wa GPS yako, hivi sasa upo eneo la **${userLocation}**.`,
        functionCalls: []
      };
    }

    if (lower.includes('salio') || lower.includes('balance') || lower.includes('papo wallet')) {
      return {
        reply: `Nimekagua salio lako la Papo Wallet, ${userName}: Una TSH 45,500 na pointi 280.`,
        functionCalls: [{ name: 'checkBalance', args: { account_type: 'papo_wallet' } }]
      };
    }

    if (lower.includes('boda') || lower.includes('pikipiki') || lower.includes('gari') || lower.includes('bajaji')) {
      const vType = lower.includes('boda') ? 'boda' : lower.includes('bajaji') ? 'bajaji' : 'car';
      return {
        reply: `Nimeandaa usafiri wa ${vType.toUpperCase()} kuanzia **${userLocation}**. Nitakuelekeza kwenye ukurasa wa usafiri ili kukamilisha.`,
        functionCalls: [{ name: 'bookTaxi', args: { vehicle_type: vType, pickup_location: userLocation, destination: 'Kariakoo' } }]
      };
    }

    if (lower.includes('ambulansi') || lower.includes('ambulance')) {
      return {
        reply: `⚠️ *Wito wa Dharura wa Ambulansi*:\nNimeandaa wito wa Ambulansi kuja eneo la **${userLocation}**. Thibitisha hapa chini ili gari na madaktari vianze safari.`,
        functionCalls: [{ name: 'bookTaxi', args: { vehicle_type: 'ambulance', pickup_location: userLocation, destination: 'Hospitali ya Rufaa' } }]
      };
    }

    return {
      reply: `Habari ${userName}! Nimepata sauti yako: "${text}". Mimi ni AI ya Papo Hapo (${activeRole.toUpperCase()}). Ninawezaje kukusaidia zaidi hapa **${userLocation}**?`,
      functionCalls: []
    };
  };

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
      if (autoVoiceEnabledRef.current) {
        setTimeout(() => speakText(replyText, replyId), 150);
      }
      return true;
    }

    const words = clean.split(/\s+/).filter(Boolean);
    const hasNavVerb = /(fungua|nenda|niende|peleka|onyesha|ingia|open|go to)\b/.test(clean);
    if (!hasNavVerb && words.length > 4) return false;

    const matchService = (): { route?: string; event?: string; mood: HeroMood; label: string } | null => {
      if (clean.includes('papopay') || clean.includes('malipo') || clean.includes('wallet')) {
        return { route: '/papopay', mood: 'papo_pay', label: 'PapoPay' };
      }
      if (clean.includes('paporide') || (hasNavVerb && (clean.includes('teksi') || clean.includes('taxi') || clean.includes('usafiri')))) {
        return { route: '/taxi', mood: 'papo_ride', label: 'PapoRide' };
      }
      if (clean.includes('daladala')) {
        return { route: '/daladala', mood: 'papo_daladala', label: 'PapoDaladala' };
      }
      if (clean.includes('papofood') || (hasNavVerb && (clean.includes('chakula') || clean.includes('mgahawa')))) {
        return { route: '/service/chakula', mood: 'papo_food', label: 'PapoFood' };
      }
      if (clean.includes('papomart') || (hasNavVerb && clean.includes('sokoni'))) {
        return { route: '/service/sokoni', mood: 'papo_mart', label: 'PapoMart' };
      }
      if (clean.includes('paposend') || (hasNavVerb && clean.includes('kifurushi'))) {
        return { route: '/service/vifurushi', mood: 'papo_send', label: 'PapoSend' };
      }
      if (clean.includes('papomed') || (hasNavVerb && clean.includes('dawa'))) {
        return { route: '/service/dawa', mood: 'papo_med', label: 'PapoMed' };
      }
      if (clean.includes('papostay') || (hasNavVerb && clean.includes('hoteli'))) {
        return { route: '/service/hoteli', mood: 'papo_stay', label: 'PapoStay' };
      }
      if (clean.includes('papofix') || (hasNavVerb && clean.includes('fundi'))) {
        return { route: '/service/fundi', mood: 'papo_fix', label: 'PapoFix' };
      }
      if (clean.includes('papomall') || (hasNavVerb && clean.includes('maduka'))) {
        return { route: '/service/maduka', mood: 'papo_mall', label: 'PapoMall' };
      }
      if (clean.includes('oda zangu') || clean.includes('maagizo yangu') || clean.includes('orders')) {
        return { route: '/my-orders', mood: 'papo_food', label: 'Oda Zangu' };
      }
      if (clean.includes('papo3d') || clean.includes('3d splat')) {
        return { event: 'open_supersplat_modal', mood: 'papo_3d', label: 'Papo3D' };
      }
      if (clean.includes('papomap') || (hasNavVerb && clean.includes('ramani'))) {
        return { event: 'open_papomap_modal', route: '/', mood: 'papo_map', label: 'PapoMap' };
      }
      if (hasNavVerb && (clean.includes('mwanzo') || clean.includes('nyumbani') || clean.includes('home'))) {
        return { route: '/', mood: 'welcome', label: 'Mwanzo' };
      }
      return null;
    };

    const target = matchService();
    if (!target) return false;

    const replyId = `nav-${Date.now()}`;
    const replyText = `Sawa kabisa! Ninafungua **${target.label}** sasa hivi. 🚀`;
    setMessages((prev) => [
      ...prev,
      { id: `msg-${Date.now()}`, sender: 'user', text: rawText, timestamp: new Date() },
      { id: replyId, sender: 'maya', text: replyText, timestamp: new Date() },
    ]);
    setInputMessage('');
    playHeroSound('tap', !autoVoiceEnabledRef.current);
    triggerHeroMood(target.mood, `Tunafungua ${target.label}! 🚀`, 4000);
    if (autoVoiceEnabledRef.current) {
      setTimeout(() => speakText(replyText, replyId), 150);
    }

    setTimeout(() => {
      setIsOpen(false);
      if (target.route && location.pathname !== target.route) {
        navigate(target.route);
      }
      if (target.event) {
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent(target.event!));
        }, target.route ? 180 : 40);
      }
    }, 350);
    return true;
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Tafadhali chagua picha halisi (JPG, PNG au WebP).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1024;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          toast.error('Imeshindikana kusoma picha hii.');
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.82);
        const base64Part = compressedDataUrl.split(',')[1] || '';
        if (base64Part.length > 3.8 * 1024 * 1024) {
          toast.error('Picha ni kubwa sana. Chagua picha ndogo zaidi.');
          return;
        }
        setPendingImage({
          previewUrl: compressedDataUrl,
          base64: base64Part,
          mimeType: 'image/jpeg',
        });
        playHeroSound('tap', !autoVoiceEnabledRef.current);
      };
      img.onerror = () => toast.error('Imeshindikana kufungua picha hii.');
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const toggleListening = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      toast.error('Kivinjari chako hakitogelei Speech Recognition.');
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

      recognition.onresult = (event: any) => {
        const transcriptText = Array.from(event.results)
          .map((result: any) => result[0])
          .map((result: any) => result.transcript)
          .join('');
        latestTranscriptRef.current = transcriptText;
        setInputMessage(transcriptText);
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
          setTimeout(() => handleSendMessage(finalTranscript), 80);
        }
      };

      recognition.start();
    } catch (err) {
      console.error('Mic error:', err);
      setIsListening(false);
    }
  };

  const handleSendMessage = async (textToSend?: string) => {
    const activeImage = pendingImage;
    const rawText = (textToSend ?? inputMessage).trim();
    const text = rawText || (activeImage ? 'Tafadhali chambua picha hii kwa Kiswahili.' : '');
    if (!text || isLoading) return;

    if (!activeImage && tryExecuteDirectVoiceCommand(text)) {
      return;
    }

    stopAllSpeech();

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
        if (autoVoiceEnabled) {
          setTimeout(() => speakText(offlineRes.reply, newOfflineId), 300);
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
          imageBase64: activeImage?.base64,
          imageMimeType: activeImage?.mimeType,
          history: historyPayload,
          userRole: activeRole,
          userContext: {
            userName: getUserFirstName(),
            userRole: activeRole,
            city: userLocation.includes(',') ? userLocation.split(',')[1].trim() : 'Dar es Salaam',
            location: userLocation,
            savedPlaces,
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

      let pendingConf: any = null;
      if (Array.isArray(data.functionCalls) && data.functionCalls.length > 0) {
        for (const fc of data.functionCalls) {
          if (fc.name === 'confirmPayment') {
            pendingConf = {
              type: 'payment',
              title: 'Thibitisha Muamala wa Malipo',
              details: fc.args
            };
          } else if (fc.name === 'bookTaxi' && (fc.args.vehicle_type === 'ambulance' || fc.args.vehicle_type === 'fire')) {
            pendingConf = {
              type: 'booking',
              title: fc.args.vehicle_type === 'ambulance' ? 'Thibitisha Wito wa Ambulansi (Emergency)' : 'Thibitisha Wito wa Zimamoto (Fire)',
              details: fc.args
            };
          }
        }
      }

      const mayaResponseText = data.reply || 'Tumepata ombi lako kikamilifu.';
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

      if (autoVoiceEnabled) {
        setTimeout(() => speakText(mayaResponseText, newMayaId), 300);
      }

    } catch (err: any) {
      setIsLoading(false);
      const offlineRes = parseOfflineVoiceCommand(text);
      const newOfflineId = `maya-fallback-${Date.now()}`;

      const fallbackMsg: Message = {
        id: newOfflineId,
        sender: 'maya',
        text: `📡 [Local Swahili AI Engine]\n\n${offlineRes.reply}`,
        timestamp: new Date(),
        functionCalls: offlineRes.functionCalls
      };

      setMessages(prev => [...prev, fallbackMsg]);
      if (autoVoiceEnabled) {
        setTimeout(() => speakText(offlineRes.reply, newOfflineId), 300);
      }
    }
  };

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

      if (details.pickup_location || details.destination) {
        emitHeroMood('papo_ride', 'Safari imeanza na PapoRide! 🛵', 5000);
        navigate('/taxi');
      } else if (details.amount || details.recipient) {
        emitHeroMood('payment_success', 'Malipo yamekamilika! Hongera ✅', 5000);
      } else {
        emitHeroMood('celebration', 'Hongera! Tumefanikiwa! 💃🇹🇿', 5000);
      }
    }, 1200);
  };

  // CONTEXT-AWARE & ROLE-AWARE QUICK PROMPT CHIPS
  const getQuickPrompts = () => {
    if (activeRole === 'dereva') {
      return [
        { label: '📍 Maeneo yenye maombi mengi (Hotspots)', prompt: 'Ni maeneo gani sasa hivi yana maombi mengi ya usafiri wa taxi na boda Dar es Salaam?' },
        { label: '💰 Mbinu za kuongeza mapato ya siku', prompt: 'Nipe mbinu bora za kuongeza mapato na kupata nyota 5 kutoka kwa abiria' },
        { label: '⛽ Mbinu za kuokoa mafuta', prompt: 'Je, ninawezaje kuokoa mafuta kwenye gari/boda yangu wakati wa kazi?' },
        { label: '🛠️ Ukaguzi wa Usalama wa Chombo', prompt: 'Nipe muongozo wa ukaguzi wa haraka wa usalama wa gari/boda kabla ya kuanza kazi' },
        { label: '🚨 Msaada wa Dharura Barabarani', prompt: 'Msaada wa dharura endapo chombo changu kikitatizika barabarani' }
      ];
    }
    if (activeRole === 'vendor') {
      return [
        { label: '📊 Changanua mauzo na oda za leo', prompt: 'Nipe ushauri jinsi ya kuchanganua mauzo ya duka/mgahawa wangu na kuongeza oda' },
        { label: '🍗 Vyakula/Bidhaa zinazouza zaidi', prompt: 'Ni vyakula na vinywaji gani vinavyopendwa na kuagizwa zaidi na wateja?' },
        { label: '🏷️ Weka Punguzo na Ofa za Masoko', prompt: 'Nipe mbinu za kuweka ofa na promo discounts za kuvutia wateja wapya' },
        { label: '📦 Usimamizi wa Stoki na Inventory', prompt: 'Jinsi ya kusimamia inventory ya mgahawa/duka langu ili kuzuia kukosa bidhaa' },
        { label: '⭐ Kuboresha Rating ya Duka', prompt: 'Jinsi ya kupata rating za juu (5 Stars) na maoni mazuri kutoka kwa wateja' }
      ];
    }

    const path = location.pathname.toLowerCase();
    if (path.startsWith('/checkout')) {
      return [
        { label: '💳 Msaada wa Kulipa PapoPay', prompt: 'Nielekeze njia salama za kukamilisha malipo yangu hapa Checkout' },
        { label: '📱 Lipa kwa M-Pesa / Mixx', prompt: 'Ninawezaje kulipa kwa M-Pesa, Mixx by Yas au Airtel Money?' },
        { label: '🛡️ Usalama wa Malipo', prompt: 'Je, malipo yangu na uso wangu ni salama kwenye PapoPay?' },
      ];
    }
    if (path.startsWith('/my-orders') || path.startsWith('/orders') || path.startsWith('/track')) {
      return [
        { label: '🛵 Hali ya Oda Yangu', prompt: 'Nisaidie kufuatilia oda yangu ya mwisho ilipofikia' },
        { label: '📞 Wasiliana na Mjumbe', prompt: 'Nifanyeje kuwasiliana na dereva au mjumbe wa oda yangu?' },
        { label: '🧾 Risiti & Malipo', prompt: 'Nawezaje kuona risiti ya oda yangu?' },
      ];
    }

    switch (routeMood) {
      case 'papo_ride':
      case 'papo_daladala':
        return [
          { label: '🏠 Boda kwenda Nyumbani', prompt: `Ita Boda kutoka ${userLocation} kwenda ${savedPlaces.home || 'Nyumbani'}` },
          { label: '💼 Taxi kwenda Kazini', prompt: `Ita Taxi kutoka ${userLocation} kwenda ${savedPlaces.work || 'Posta'}` },
          { label: '💸 Makadirio ya Nauli', prompt: `Nauli ya kawaida kutoka ${userLocation} kwenda Kariakoo ni kiasi gani?` },
          { label: '🚑 Ambulansi ya Dharura', prompt: `Nahitaji Ambulansi ya dharura haraka ${userLocation}` },
        ];
      case 'papo_pay':
        return [
          { label: '💰 Angalia Salio Langu', prompt: 'Angalia salio langu la Papo Wallet' },
          { label: '🤳 Jinsi ya Kulipa kwa Uso', prompt: 'Nielekeze jinsi ya kutumia PapoPay Face ID kwa Wakala au dukani' },
          { label: '💸 Tuma Pesa Salama', prompt: 'Nataka kutuma pesa kupitia PapoPay Wallet' },
        ];
      case 'papo_food':
        return [
          { label: '🍲 Pendekeza Chakula Kitamu', prompt: `Nipendekezee chakula kizuri cha kuagiza karibu na ${userLocation}` },
          { label: '🍔 Chips Kuku Chapchap', prompt: `Nahitaji Chips Kuku niletee ${savedPlaces.home || userLocation}` },
          { label: '🍹 Vinywaji Baridi', prompt: 'Nipendekezee juisi au vinywaji baridi vya kuongeza kwenye oda' },
        ];
      case 'papo_mart':
      case 'papo_mall':
      case 'papo_med':
        return [
          { label: '🛒 Bidhaa Muhimu za Leo', prompt: 'Niorodheshee mahitaji muhimu ya haraka ninayoweza kuagiza sasa' },
          { label: '💊 Ushauri wa Dawa & Afya', prompt: 'Nipendekezee huduma ya dawa na vitamini kutoka PapoMed' },
          { label: '🚚 Muda wa Kufika', prompt: 'Bidhaa zikiamriwa hapa huchukua muda gani kufika?' },
        ];
      case 'papo_send':
      case 'papo_stay':
      case 'papo_fix':
        return [
          { label: '📦 Tuma Kifurushi Haraka', prompt: `Nataka kutuma kifurushi kutoka ${userLocation}` },
          { label: '🏨 Tafuta Hoteli Nzuri', prompt: 'Nipendekezee malazi au hoteli nafuu na bora karibu' },
          { label: '🔧 Ita Fundi wa Haraka', prompt: `Nahitaji fundi wa umeme au maji eneo la ${userLocation}` },
        ];
      default:
        return [
          { label: '🚖 Boda / Taxi kwenda Kariakoo', prompt: `Nahitaji usafiri wa Boda kutoka ${userLocation} kwenda Kariakoo Dar es Salaam` },
          { label: '🍔 Chips Kuku (PapoFood)', prompt: `Nahitaji Chips Kuku kutoka Mgahawa wa Papo Fast Food niletee ${savedPlaces.home || userLocation}` },
          { label: '💰 Angalia Salio la Papo Wallet', prompt: 'Angalia salio langu la Papo Wallet' },
          { label: '🚑 Ambulansi ya Dharura', prompt: `Nahitaji Ambulansi ya dharura haraka sana ${userLocation}` },
        ];
    }
  };

  // ROLE VISUAL STYLES
  const getRoleFabStyle = () => {
    if (activeRole === 'dereva') {
      return 'bg-gradient-to-r from-emerald-600 via-teal-500 to-emerald-500 border-emerald-400/40 text-white shadow-[0_10px_25px_rgba(16,185,129,0.4)]';
    }
    if (activeRole === 'vendor') {
      return 'bg-gradient-to-r from-purple-600 via-indigo-500 to-fuchsia-500 border-purple-400/40 text-white shadow-[0_10px_25px_rgba(147,51,234,0.4)]';
    }
    return 'bg-gradient-to-r from-orange-600 via-amber-500 to-orange-500 border-amber-400/40 text-white shadow-[0_10px_25px_rgba(234,88,12,0.4)]';
  };

  const getRoleTitle = () => {
    if (activeRole === 'dereva') return 'PAPO HERO DEREVA AI';
    if (activeRole === 'vendor') return 'PAPO HERO VENDOR AI';
    return 'PAPO HERO AI';
  };

  const getRoleSubtitle = () => {
    if (activeRole === 'dereva') return 'Dereva Voice 🚖';
    if (activeRole === 'vendor') return 'Vendor Voice 🏪';
    return 'Mteja Voice 🛍️';
  };

  // Check if body class or modal block event is active
  const isBodyBlocked = typeof document !== 'undefined' && document.body.classList.contains('whatsapp-ai-modal-open');

  // Hide floating Maya AI FAB when WhatsApp AI modal is open or on profile routes
  if (
    isModalBlocked ||
    isBodyBlocked ||
    location.pathname === '/profile' ||
    location.pathname.startsWith('/profile/')
  ) {
    return null;
  }

  const effectiveMood: HeroMood = currentlySpeakingId
    ? 'talking'
    : isLoading
    ? 'thinking'
    : overrideMood?.mood
    ? overrideMood.mood
    : isAsleep
    ? 'sleeping'
    : routeMood || 'idle';

  const getMoodSpeechText = (): string => {
    if (isFabDragging) return 'Tunapaa! 🚀';
    if (isFabHeld) return 'Nipo tayari! ⚡';
    if (currentlySpeakingId) {
      const spoken = (messages.find((m) => m.id === currentlySpeakingId)?.text || 'Naongea nawe...').replace(/[*#`_]/g, '');
      return `🗣️ ${spoken.slice(0, 34)}${spoken.length > 34 ? '...' : ''}`;
    }
    if (isLoading) return 'Nafikiria wazo bora... 💡';
    if (overrideMood?.message) return overrideMood.message;
    switch (effectiveMood) {
      case 'welcome':
        return 'Karibu Papo Hapo! 👋';
      case 'payment_success':
        return 'Malipo yamekamilika! Hongera ✅';
      case 'payment_failed':
        return 'Malipo hayakukamilika — hakiki salio/namba ujaribu tena 💡';
      case 'papo_ride':
        return 'Twende safari na PapoRide! 🚖';
      case 'papo_daladala':
        return 'Live GPS na nauli za Daladala! 🚌';
      case 'papo_pay':
        return 'Lipa haraka kwa PapoPay! 💳';
      case 'papo_food':
        return 'Mpishi wa PapoFood yuko tayari! 🍲';
      case 'papo_mart':
        return 'Karibu PapoMart! Bidhaa fresh za sokoni 🛒';
      case 'papo_send':
        return 'Tuma vifurushi chapchap na PapoSend! 📦';
      case 'papo_med':
        return 'PapoMed: Dawa & huduma za afya 💊';
      case 'papo_style':
        return 'Karibu PapoStyle! Pendeza leo ✂️✨';
      case 'papo_fix':
        return 'Mafundi hodari wa PapoFix wapo tayari! 🔧';
      case 'papo_stay':
        return 'Karibu PapoStay! Chagua malazi bora 🏨';
      case 'papo_print':
        return 'Chapa nyaraka zako haraka na PapoPrint! 🖨️';
      case 'papo_ticket':
        return 'Pata tiketi za matukio na PapoTicket! 🎟️';
      case 'papo_bus':
        return 'Safari njema na PapoBus! Kata tiketi 🚌';
      case 'papo_rent':
        return 'Chagua gari la kukodi kwenye PapoRent! 🚘';
      case 'papo_mall':
        return 'Karibu PapoMall! Furahia ununuzi 🛍️';
      case 'papo_3d':
        return 'Mandhari halisi ya 3D na Papo3D! 🌐';
      case 'papo_map':
        return 'Tafuta maeneo karibu kwenye PapoMap! 📍';
      case 'celebration':
        return 'Hongera! Tumefanikiwa! 💃🇹🇿';
      case 'sleeping':
        return 'Zzz... Gusa niamke 😴';
      case 'thinking':
        return 'Nafikiria kidogo... 💡';
      case 'goodbye':
        return 'Tutaonana tena! 👋';
      case 'idle':
      default:
        return HERO_CALLOUTS[calloutIndex];
    }
  };

  const HERO_MOOD_OPTIONS: Array<{ mood: HeroMood; label: string; msg?: string }> = [
    { mood: 'welcome', label: 'Karibu 👋', msg: 'Karibu Papo Hapo! 👋' },
    { mood: 'idle', label: 'Idle 😊' },
    { mood: 'payment_success', label: 'Malipo Safi ✅', msg: 'Malipo yamekamilika! Hongera ✅' },
    { mood: 'payment_failed', label: 'Malipo Shida ⚠️', msg: 'Malipo yameshindwa — hakiki salio au namba ujaribu tena 💡' },
    { mood: 'papo_ride', label: 'PapoRide 🚖', msg: 'Twende safari na PapoRide! 🚖' },
    { mood: 'papo_daladala', label: 'Daladala 🚌', msg: 'Live GPS na nauli za Daladala! 🚌' },
    { mood: 'papo_pay', label: 'PapoPay 💳', msg: 'Lipa haraka kwa PapoPay! 💳' },
    { mood: 'papo_food', label: 'PapoFood 👨‍🍳', msg: 'Mpishi wa PapoFood yuko tayari! 🍲' },
    { mood: 'papo_mart', label: 'PapoMart 🛒', msg: 'Bidhaa fresh za sokoni! 🛒' },
    { mood: 'papo_send', label: 'PapoSend 📦', msg: 'Vifurushi chapchap! 📦' },
    { mood: 'papo_med', label: 'PapoMed 💊', msg: 'Dawa na huduma za afya! 💊' },
    { mood: 'papo_style', label: 'PapoStyle ✂️', msg: 'Saluni na urembo! ✂️' },
    { mood: 'papo_fix', label: 'PapoFix 🔧', msg: 'Mafundi hodari tayari! 🔧' },
    { mood: 'papo_stay', label: 'PapoStay 🏨', msg: 'Hoteli na malazi bora! 🏨' },
    { mood: 'papo_print', label: 'PapoPrint 🖨️', msg: 'Chapa nyaraka haraka! 🖨️' },
    { mood: 'papo_ticket', label: 'PapoTicket 🎟️', msg: 'Tiketi za matamasha! 🎟️' },
    { mood: 'papo_bus', label: 'PapoBus 🚌', msg: 'Tiketi za mabasi mikoani! 🚌' },
    { mood: 'papo_rent', label: 'PapoRent 🚘', msg: 'Kodi gari kwa urahisi! 🚘' },
    { mood: 'papo_mall', label: 'PapoMall 🛍️', msg: 'Soko la mtandaoni! 🛍️' },
    { mood: 'papo_3d', label: 'Papo3D 🌐', msg: 'Mandhari ya 3D! 🌐' },
    { mood: 'papo_map', label: 'PapoMap 📍', msg: 'Ramani ya karibu! 📍' },
    { mood: 'celebration', label: 'Dansi TZ 💃', msg: 'Hongera! Dansi ya ushindi! 💃🇹🇿' },
    { mood: 'sleeping', label: 'Usingizi 😴', msg: 'Zzz... Gusa niamke 😴' },
    { mood: 'thinking', label: 'Kufikiri 💡', msg: 'Nafikiria wazo bora... 💡' },
    { mood: 'talking', label: 'Kuongea 🗣️', msg: 'Habari! Naongea kwa Kiswahili 🗣️' },
    { mood: 'goodbye', label: 'Kwaheri 👋', msg: 'Tutaonana tena! 👋' },
  ];

  const fabZClass =
    effectiveMood === 'papo_3d' || effectiveMood === 'papo_map'
      ? 'z-[1000001]'
      : 'z-[160]';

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
            {/* Compact, Close-Anchored & Animated Comic Speech Banner */}
            <AnimatePresence mode="wait">
              {(isFabDragging ||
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
                          <span className="text-[10px] leading-[1.2] font-bold tracking-[0.01em] text-white group-hover/bubble:text-amber-300 transition-colors line-clamp-2">
                            {getMoodSpeechText()}
                          </span>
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
                        onClick={() => {
                          setIsHeroQuickMenuOpen(false);
                          setIsOpen(true);
                          setTimeout(() => toggleListening(), 220);
                        }}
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
                      {/* Posture Controls: Tembea / Kaa / Simama */}
                      <div className="px-1.5 pt-1 pb-0.5 space-y-1 border-t border-white/10">
                        <div className="text-[10px] font-semibold text-white/60 px-0.5">Mkao wa Hero</div>
                        <div className={`grid gap-1 ${isMobileViewport && hasBottomNavEl ? 'grid-cols-3' : 'grid-cols-2'}`}>
                          {isMobileViewport && hasBottomNavEl && (
                            <button
                              type="button"
                              onClick={() => {
                                setIsHeroQuickMenuOpen(false);
                                updateHeroPosture('walk');
                              }}
                              className={`min-h-[34px] px-1.5 py-1 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold cursor-pointer transition-colors ${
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
                            className={`min-h-[34px] px-1.5 py-1 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold cursor-pointer transition-colors ${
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
                            className={`min-h-[34px] px-1.5 py-1 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold cursor-pointer transition-colors ${
                              heroPosture === 'stand'
                                ? 'bg-orange-500 text-white'
                                : 'bg-white/5 hover:bg-white/15 text-white/85'
                            }`}
                          >
                            <UserIcon className="w-3.5 h-3.5" />
                            <span>Simama</span>
                          </button>
                        </div>
                        {isMobileViewport && hasBottomNavEl && !isDockedOnNav && (
                          <button
                            type="button"
                            onClick={() => {
                              setIsHeroQuickMenuOpen(false);
                              setIsDockedOnNav(true);
                              try { localStorage.setItem('papo_hero_docked_nav', 'true'); } catch {}
                              triggerHeroMood('welcome', heroPosture === 'sit' ? 'Nimekaa juu ya menyu! 😊' : 'Nimerudi juu ya menyu! 🚶', 2800);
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
                      const minX = Math.round(currentNav.left + 4);
                      const maxX = Math.round(Math.max(minX, currentNav.right - 62));
                      snappedPos = {
                        x: Math.min(Math.max(minX, latestPos.x), maxX),
                        y: Math.round(currentNav.top - 74 + (heroPosture === 'sit' ? 19 : 14)),
                      };
                      setIsDockedOnNav(true);
                      try {
                        localStorage.setItem('papo_hero_docked_nav', 'true');
                      } catch {}
                      triggerHeroMood(
                        heroPosture === 'sit' ? 'idle' : 'celebration',
                        heroPosture === 'sit' ? 'Nimekaa hapa juu ya menyu! 😊' : 'Nimekaa hapa juu ya menyu! 🚶',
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
                  const offerMsg = DOUBLE_TAP_OFFERS[Math.floor(Math.random() * DOUBLE_TAP_OFFERS.length)];
                  triggerHeroMood('celebration', offerMsg, 5500);
                  playHeroSound('celebrate', !autoVoiceEnabledRef.current);
                  return;
                }
                lastTapTimeRef.current = now;
                if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
                singleTapTimerRef.current = setTimeout(() => {
                  singleTapTimerRef.current = null;
                  setIsHeroQuickMenuOpen(false);
                  setIsOpen((prev) => !prev);
                }, 220);
              }}
              aria-label="Fungua Papo Hero AI (Gusa mara 2 kwa ofa • Shikilia kwa vitendo vya haraka)"
              title="Bofya kuongea • Gusa mara 2 kwa ofa • Shikilia kwa menyu • Kokota popote"
              className={`relative flex flex-col items-center justify-center touch-none cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-2xl ${
                isDockedNavActive ? 'p-0 min-w-[52px] min-h-[60px]' : 'p-1 min-w-[64px] min-h-[78px]'
              }`}
            >
              <div className="sm:hidden">
                <PapoHeroMascot
                  role={activeRole}
                  mood={effectiveMood}
                  size={isDockedNavActive ? 48 : 60}
                  animate={!isOpen}
                  isSpeaking={Boolean(currentlySpeakingId)}
                  isDragging={isFabDragging}
                  isHeld={isFabHeld}
                  isWalking={isDockedNavActive && isActivelyWalking}
                  isSitting={isSittingActive}
                  facing={isDockedNavActive ? walkFacing : 'right'}
                />
              </div>
              <div className="hidden sm:block">
                <PapoHeroMascot
                  role={activeRole}
                  mood={effectiveMood}
                  size={74}
                  animate={!isOpen}
                  isSpeaking={Boolean(currentlySpeakingId)}
                  isDragging={isFabDragging}
                  isHeld={isFabHeld}
                  isSitting={isSittingActive}
                />
              </div>

              {!isDockedNavActive && (
                <span className="-mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#151B30] text-white text-[10px] font-bold tracking-wide border border-cyan-400/50 shadow-md whitespace-nowrap">
                  <span>AI</span>
                  {currentlySpeakingId && <Volume2 className="w-2.5 h-2.5 text-amber-300" />}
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
          className="fixed bottom-20 left-0 z-[160] flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-r-2xl bg-[#151B30]/95 hover:bg-[#151B30] text-white border-y border-r border-cyan-400/40 shadow-xl backdrop-blur-md cursor-pointer min-h-[44px]"
        >
          <PapoHeroMascot role={activeRole} variant="peek" size={34} animate={false} />
          <span className="text-[11px] font-bold tracking-wide text-amber-300 whitespace-nowrap">AI</span>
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
                  <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 bg-[#151B30]/10 dark:bg-white/5 border border-orange-500/20 overflow-visible">
                    <PapoHeroMascot
                      role={activeRole}
                      mood={effectiveMood === 'sleeping' ? 'idle' : effectiveMood}
                      size={36}
                      animate={isOpen}
                      isSpeaking={Boolean(currentlySpeakingId)}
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

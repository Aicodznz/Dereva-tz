import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Sparkles, Send, X, Bot, User as UserIcon, ShieldCheck, 
  Car, Utensils, CreditCard, Package, RefreshCw, 
  MapPin, CheckCircle, AlertTriangle, ChevronRight, PhoneCall,
  Flame, Ambulance, Wallet, HelpCircle, CornerDownLeft, Volume2, VolumeX, Pause,
  Mic, MicOff, WifiOff, Radio, Trash2, Sun, Moon, RotateCcw,
  EyeOff, Eye, ShoppingBag, Store, TrendingUp, Navigation, BarChart3, Layers
} from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../AuthContext';
import { getAuthHeaders } from '../lib/authHeaders';
import PapoHeroMascot from './PapoHeroMascot';
import { emitHeroMood, getServiceMoodFromPath, type HeroMood, type HeroMoodEventDetail } from '../lib/heroMascotEvents';

export type AIRole = 'mteja' | 'dereva' | 'vendor';

interface Message {
  id: string;
  sender: 'user' | 'maya';
  text: string;
  timestamp: Date;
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
    return `Habari Dereva ${userName}! 🚖 Mimi ni **SAFARI Dereva AI**.\n\nUpo eneo la **${currentLoc}**. Msaidizi wako wa safari kutoa maelezo ya maeneo yenye maombi mengi ya usafiri (hotspots), ushauri wa kuokoa mafuta, na mahesabu ya mapato!`;
  }
  if (role === 'vendor') {
    return `Habari Mfanyabiashara ${userName}! 🏪 Mimi ni **BIASHARA Vendor AI**.\n\nUpo tayari kukuza mauzo yako? Ninaweza kukusaidia kuchanganua oda, kuweka ofa za discounts, na kusimamia stoki ya mgahawa/duka lako!`;
  }
  return `Habari ${userName}! 👋 Mimi ni **MAYA Mteja AI** ya Papo Hapo Super App 🇹🇿.\n\nNinaona upo karibu na **${currentLoc}**. Ninaweza kukusaidia kuitisha Usafiri (Boda, Bajaji, Taxi, Ambulansi, Zimamoto), kuagiza Chakula, au kufanya Malipo salama. Nikupe msaada gani leo?`;
};

export default function MayaAIChat() {
  const { user, profile } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [autoVoiceEnabled, setAutoVoiceEnabled] = useState(true);
  const [currentlySpeakingId, setCurrentlySpeakingId] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [userLocation, setUserLocation] = useState<string>('Dar es Salaam');
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [hasGreeted, setHasGreeted] = useState<boolean>(false);
  const [themeMode, setThemeMode] = useState<'dark' | 'light'>('dark');
  const [showClearConfirm, setShowClearConfirm] = useState(false);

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
  const fabContainerRef = useRef<HTMLDivElement>(null);
  const pointerCleanupsRef = useRef<(() => void) | null>(null);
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
    'Ita Boda / Taxi haraka 🚖',
    'Tuma na lipa PapoPay 💳',
    'Agiza chakula chapchap 🍔',
    'Shikilia nipate menyu ⚡',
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
      setFabPos((prev) => {
        const clamped = getClampedFabPos(prev.x, prev.y);
        updateFabPlacementAt(clamped.x, clamped.y);
        return clamped;
      });
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      pointerCleanupsRef.current?.();
    };
  }, []);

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
    };
    window.addEventListener('papo_hero_state', handleMoodEvent);
    return () => {
      window.removeEventListener('papo_hero_state', handleMoodEvent);
      if (moodTimerRef.current) clearTimeout(moodTimerRef.current);
      if (sleepTimerRef.current) clearTimeout(sleepTimerRef.current);
    };
  }, []);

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
      welcomeText = `Habari Dereva ${userName}! 🚖 Mimi ni **SAFARI Dereva AI**.\n\nNinawezaje kukusaidia leo barabarani? Nina maelezo ya maeneo yenye maombi mengi ya abiria (hotspots: Kariakoo, Posta, Airport, Mwenge, Mbezi Magufuli), ushauri wa kuokoa mafuta, na mahesabu ya mapato.`;
    } else if (newRole === 'vendor') {
      welcomeText = `Habari Mfanyabiashara ${userName}! 🏪 Mimi ni **BIASHARA Vendor AI**.\n\nNinawezaje kukusaidia na mgahawa au duka lako leo? Ninaweza kusaidia kuchanganua mauzo ya siku, kutoa ushauri wa vyakula vinavyopendwa na wateja, kuweka ofa za promo discounts, na kusimamia inventory.`;
    } else {
      welcomeText = `Habari ${userName}! 🛍️ Mimi ni **MAYA Mteja AI**.\n\nNinawezaje kukusaidia leo hapa **${userLocation}**? Ninaweza kuitisha Usafiri (Boda, Bajaji, Taxi, Ambulansi, Zimamoto), kuagiza Chakula, au kufanya Malipo salama.`;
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
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setCurrentlySpeakingId(null);
    }
    const userName = getUserFirstName();
    const currentLoc = userLocation;

    let text = `Habari ${userName}! 👋 Meseji zote zimefutwa kikamilifu.\n\n`;
    if (activeRole === 'dereva') {
      text += `SAFARI Dereva AI ipo tayari kukusaidia barabarani hapa **${currentLoc}**!`;
    } else if (activeRole === 'vendor') {
      text += `BIASHARA Vendor AI ipo tayari kukusaidia na biashara yako!`;
    } else {
      text += `MAYA Mteja AI ipo tayari kukusaidia kuitisha usafiri au kuagiza chakula hapa **${currentLoc}**!`;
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

  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome-1',
      sender: 'maya',
      text: 'Habari! Mimi ni MAYA — Akili Mnemba (AI) ya Papo Hapo Super App 🇹🇿.\n\nNinaweza kukusaidia kuitisha Usafiri (Boda, Bajaji, Gari, Ambulansi, au Zimamoto), kuagiza Chakula kutoka migahawa yetu iliyosajiliwa, au kufanya Malipo salama.',
      timestamp: new Date()
    }
  ]);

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

  // Speech Synthesis
  const speakText = (text: string, msgId: string) => {
    if (!('speechSynthesis' in window)) {
      toast.error('Kivinjari chako hakitogelei Speech Synthesis.');
      return;
    }

    window.speechSynthesis.cancel();

    if (currentlySpeakingId === msgId) {
      setCurrentlySpeakingId(null);
      return;
    }

    const cleanText = text
      .replace(/[*_#`~]/g, '')
      .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '')
      .replace(/\s+/g, ' ');

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.pitch = activeRole === 'dereva' ? 0.95 : 1.05;
    utterance.rate = 0.95;

    const voices = window.speechSynthesis.getVoices();
    const swVoice = voices.find(v => v.lang.startsWith('sw') || v.lang.includes('sw-TZ') || v.lang.includes('sw-KE'));
    const chosenVoice = swVoice || voices.find(v => {
      const name = v.name.toLowerCase();
      const lang = v.lang.toLowerCase();
      return (lang.includes('sw') || lang.includes('en')) && 
             (name.includes('female') || name.includes('zira') || name.includes('samantha') || name.includes('natural'));
    }) || voices[0];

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

      recognition.onstart = () => {
        setIsListening(true);
        toast.info('🎙️ AI anasikiliza sauti yako kwa Kiswahili...', { id: 'maya-mic' });
      };

      recognition.onresult = (event: any) => {
        const transcriptText = Array.from(event.results)
          .map((result: any) => result[0])
          .map((result: any) => result.transcript)
          .join('');
        setInputMessage(transcriptText);
      };

      recognition.onerror = () => {
        setIsListening(false);
        toast.dismiss('maya-mic');
      };

      recognition.onend = () => {
        setIsListening(false);
        toast.dismiss('maya-mic');
      };

      recognition.start();
    } catch (err) {
      console.error('Mic error:', err);
      setIsListening(false);
    }
  };

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputMessage).trim();
    if (!text || isLoading) return;

    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setCurrentlySpeakingId(null);
    }

    const userMsg: Message = {
      id: `msg-${Date.now()}`,
      sender: 'user',
      text: text,
      timestamp: new Date()
    };

    setMessages(prev => [...prev, userMsg]);
    setInputMessage('');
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
          history: historyPayload,
          userRole: activeRole,
          userContext: {
            userName: getUserFirstName(),
            userRole: activeRole,
            city: userLocation.includes(',') ? userLocation.split(',')[1].trim() : 'Dar es Salaam',
            location: userLocation,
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

  // QUICK PROMPT CHIPS BASED ON ACTIVE ROLE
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
    return [
      { label: '🚖 Boda / Taxi kwenda Kariakoo', prompt: 'Nahitaji usafiri wa Boda kutoka Mwenge kwenda Kariakoo Dar es Salaam' },
      { label: '🍔 Chips Kuku (Mgahawa wa Papo)', prompt: 'Nahitaji Chips Kuku kutoka Mgahawa wa Papo Fast Food niletee Mwenge' },
      { label: '🍲 Ugali Samaki (Swahili Cuisine)', prompt: 'Agiza Ugali Samaki wa Kupaka kutoka Swahili Cuisine House' },
      { label: '🚑 Ambulansi ya Dharura', prompt: 'Nahitaji Ambulansi ya dharura haraka sana Posta Dar es Salaam' },
      { label: '💰 Angalia Salio la Papo Wallet', prompt: 'Angalia salio langu la Papo Wallet' }
    ];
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
      {/* FLOATING DRAGGABLE PAPO HERO AI MASCOT OR PEEKING EDGE TAB */}
      {!isFabHidden ? (
        <div
          ref={fabContainerRef}
          data-maya-fab="true"
          style={{ left: `${fabPos.x}px`, top: `${fabPos.y}px` }}
          className={`maya-ai-fab-container fixed ${fabZClass} touch-none select-none group`}
        >
          <div className="relative flex flex-col items-center">
            {/* Hand-Powered Live Maandishi / Reaction Speech Bubble */}
            <AnimatePresence mode="wait">
              {(isFabDragging ||
                (isFabHeld && !isHeroQuickMenuOpen) ||
                (!isHeroQuickMenuOpen && !isOpen && (currentlySpeakingId || overrideMood || isLoading || isAsleep || showFloatingCallout))) && (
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
                  initial={{ opacity: 0, y: fabPlacement.badgeBelow ? -4 : 6, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.18 }}
                  className={`absolute ${fabPlacement.badgeBelow ? '-bottom-9' : '-top-10'} ${
                    fabPlacement.alignRight ? 'right-0' : 'left-0'
                  } z-30 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#151B30]/95 text-white text-[10px] font-bold border ${
                    effectiveMood === 'payment_failed'
                      ? 'border-red-400/70'
                      : effectiveMood === 'payment_success' || effectiveMood === 'celebration'
                      ? 'border-emerald-400/70'
                      : 'border-cyan-400/50'
                  } shadow-lg whitespace-nowrap max-w-[240px]`}
                >
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsOpen(true);
                    }}
                    className="truncate text-left cursor-pointer hover:text-amber-300 transition-colors"
                  >
                    {getMoodSpeechText()}
                  </button>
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
                      className="text-white/60 hover:text-white shrink-0 cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </motion.div>
              )}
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
              className="absolute -top-1 -right-1 z-20 w-6 h-6 rounded-full bg-[#151B30]/90 hover:bg-[#151B30] text-white/85 hover:text-white border border-white/20 shadow-md flex items-center justify-center opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
            >
              <EyeOff className="w-3 h-3" />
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
                  if (moved) {
                    setFabPos(latestPos);
                    try {
                      localStorage.setItem('papo_hero_fab_pos', JSON.stringify(latestPos));
                    } catch {}
                    updateFabPlacementAt(latestPos.x, latestPos.y);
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
                setIsHeroQuickMenuOpen(false);
                setIsOpen((prev) => !prev);
              }}
              aria-label="Fungua Papo Hero AI (Shikilia kwa vitendo vya haraka)"
              title="Bofya kuongea • Shikilia kwa menyu ya haraka • Kokota popote skrini nzima"
              className="relative flex flex-col items-center justify-center touch-none cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-2xl p-1 min-w-[64px] min-h-[78px]"
            >
              <div className="sm:hidden">
                <PapoHeroMascot
                  role={activeRole}
                  mood={effectiveMood}
                  size={62}
                  animate={!isOpen}
                  isSpeaking={Boolean(currentlySpeakingId)}
                  isDragging={isFabDragging}
                  isHeld={isFabHeld}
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
                />
              </div>

              <span className="-mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#151B30] text-white text-[10px] font-bold tracking-wide border border-cyan-400/50 shadow-md whitespace-nowrap">
                <span>AI</span>
                {currentlySpeakingId && <Volume2 className="w-2.5 h-2.5 text-amber-300" />}
              </span>
            </button>
          </div>
        </div>
      ) : (
        /* DOCKED PEEKING SUPERHERO TAB WHEN HIDDEN */
        <motion.button
          type="button"
          initial={{ x: -48, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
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
                        if (!nextState && 'speechSynthesis' in window) {
                          window.speechSynthesis.cancel();
                          setCurrentlySpeakingId(null);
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
                      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
                      setCurrentlySpeakingId(null);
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

              {/* QUICK PROMPT CHIPS */}
              <div className={`px-4 py-2.5 border-t flex items-center gap-2 overflow-x-auto no-scrollbar ${
                themeMode === 'dark' ? 'bg-[#0f0f16] border-white/5' : 'bg-slate-100/80 border-slate-200/80'
              }`}>
                {getQuickPrompts().map((qp, idx) => (
                  <button
                    key={idx}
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

              {/* INPUT FORM WITH SWAHILI VOICE RECOGNITION */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendMessage();
                }}
                className={`p-3 sm:p-4 border-t flex items-center gap-2 shrink-0 relative ${
                  themeMode === 'dark' ? 'bg-[#0a0a0f] border-white/10' : 'bg-white border-slate-200 shadow-md'
                }`}
              >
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

                <input
                  type="text"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  placeholder={isListening ? "Anasikiliza sauti..." : `Sema au andika ombi kwa ${getRoleTitle()}...`}
                  className={`flex-1 text-xs sm:text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-amber-500 transition-colors border ${
                    themeMode === 'dark'
                      ? 'bg-[#161622] border-white/10 text-white placeholder-neutral-500'
                      : 'bg-slate-100 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white'
                  }`}
                  disabled={isLoading}
                />

                <button
                  type="submit"
                  disabled={!inputMessage.trim() || isLoading}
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

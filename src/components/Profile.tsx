import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../AuthContext';
import { getAuthHeaders } from '../lib/authHeaders';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { motion, AnimatePresence } from 'motion/react';
import { 
  User, 
  Mail, 
  Phone, 
  LogOut, 
  Camera, 
  Trash2,
  ShoppingBag,
  MessageCircle,
  MapPin,
  Lock,
  Globe,
  ChevronRight,
  ChevronLeft,
  Check,
  Bell,
  Star,
  Sun,
  Moon,
  Bike,
  Car,
  ShieldCheck,
  RotateCcw,
  CreditCard,
  Package,
  Truck,
  MessageSquare,
  Clock,
  Heart,
  Ticket,
  Store,
  Coins,
  Gift,
  Sparkles,
  UtensilsCrossed,
  Pill,
  Scissors,
  HelpCircle,
  Headphones,
  Settings,
  Share2,
  Copy,
  Zap,
  Flame,
  Award,
  Wallet,
  X,
  Loader2,
  Printer,
  Compass,
  Plus,
  GraduationCap,
  ScanFace
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useLanguage } from '../LanguageContext';
import { useTheme } from '../ThemeContext';
import MyOrders from './MyOrders';
import Chat from './Chat';
import { FaceRegistrationModal } from './papopay/FaceRegistrationModal';
import {
  BIOMETRIC_UPDATED_EVENT,
  getMyBiometricStatus,
  hasProfileFaceEnrolled,
  normalizeTzPhone,
} from '../lib/faceRegistry';
import { storageService } from '../services/storageService';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';

type ProfileView = 'menu' | 'edit' | 'orders' | 'chat' | 'password' | 'language';

interface ActiveModal {
  type: 'coupons' | 'daily_coins' | 'game_prize' | 'game_trivia' | 'wallet' | 'bonus' | 'wishlist' | 'settings' | 'help' | null;
}

export default function Profile() {
  const { profile, user, logout, updateProfileData, updateRole, changePassword } = useAuth();
  const navigate = useNavigate();
  const { t, language, setLanguage } = useLanguage();
  const { theme, setTheme } = useTheme();
  
  const [view, setView] = useState<ProfileView>('menu');
  const [loading, setLoading] = useState(false);
  const [claimingCoins, setClaimingCoins] = useState(false);
  const [activeModal, setActiveModal] = useState<ActiveModal>({ type: null });
  const [copiedCoupon, setCopiedCoupon] = useState<string | null>(null);
  const [selectedWalletProvider, setSelectedWalletProvider] = useState<'mpesa' | 'tigo' | 'airtel'>('mpesa');

  // Biometric Face ID Status & Enrollment (checks profile, owner-scoped local cache, and server status)
  const [isFaceModalOpen, setIsFaceModalOpen] = useState(false);
  const [localFaceEnrolled, setLocalFaceEnrolled] = useState<boolean>(false);
  const [serverFaceEnrolled, setServerFaceEnrolled] = useState<boolean | null>(null);
  const profileFaceEnrolled = hasProfileFaceEnrolled(profile);
  const userNormPhone = normalizeTzPhone(profile?.normalizedPhone || profile?.phoneNumber || profile?.phone || '');

  useEffect(() => {
    if (!user?.uid) {
      setLocalFaceEnrolled(false);
      setServerFaceEnrolled(null);
      return;
    }

    const readLocal = () => {
      try {
        const stored = localStorage.getItem('papopay_registered_face');
        if (stored) {
          const parsed = JSON.parse(stored);
          const storedNormPhone = normalizeTzPhone(parsed?.normalizedPhone || parsed?.phone || '');
          const sameOwner =
            (parsed?.uid && parsed.uid === user.uid) ||
            (userNormPhone && storedNormPhone && storedNormPhone === userNormPhone) ||
            (!parsed?.uid && !storedNormPhone);
          const enrolledFlag = Boolean(
            (parsed?.isEnrolled || parsed?.hasFaceEnrolled || parsed?.isRegistered) &&
              !parsed?.biometricDeleted
          );
          if (sameOwner && enrolledFlag) {
            setLocalFaceEnrolled(true);
            return;
          }
        }
      } catch {}
      setLocalFaceEnrolled(false);
    };
    readLocal();

    let cancelled = false;
    const syncFromServer = async () => {
      const res = await getMyBiometricStatus();
      if (!cancelled && res.ok) {
        setServerFaceEnrolled(Boolean(res.hasFaceEnrolled));
      }
    };
    void syncFromServer();

    const handleBioUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.hasFaceEnrolled && (!detail?.uid || detail.uid === user.uid)) {
        setLocalFaceEnrolled(true);
        setServerFaceEnrolled(true);
      } else {
        readLocal();
        void syncFromServer();
      }
    };
    window.addEventListener(BIOMETRIC_UPDATED_EVENT, handleBioUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(BIOMETRIC_UPDATED_EVENT, handleBioUpdated);
    };
  }, [user?.uid, userNormPhone]);

  const hasFaceEnrolled = Boolean(profileFaceEnrolled || localFaceEnrolled || serverFaceEnrolled === true);

  // Status breakdown for orders
  const [orderStats, setOrderStats] = useState({
    toPay: 0,
    preparing: 0,
    onTheWay: 0,
    toReview: 0,
    returns: 0,
    total: 0
  });

  const [unreadNotifications, setUnreadNotifications] = useState(3);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Trivia Game state
  const [selectedTriviaAnswer, setSelectedTriviaAnswer] = useState<number | null>(null);
  const [triviaWon, setTriviaWon] = useState(false);

  // Real-time order stats listener
  useEffect(() => {
    if (!user?.uid) return;

    let unsubOrders = () => {};
    let unsubRides = () => {};
    let unsubNotifs = () => {};

    let currentOrders = {
      toPay: 0,
      preparing: 0,
      onTheWay: 0,
      toReview: 0,
      returns: 0,
      total: 0
    };
    let currentActiveRides = 0;
    let currentRidesTotal = 0;

    const computeAndSetStats = () => {
      setOrderStats({
        toPay: currentOrders.toPay,
        preparing: currentOrders.preparing,
        onTheWay: currentOrders.onTheWay + currentActiveRides,
        toReview: currentOrders.toReview,
        returns: currentOrders.returns,
        total: currentOrders.total + currentRidesTotal
      });
    };

    const ordersQuery = query(
      collection(db, 'orders'),
      where('customerId', '==', user.uid)
    );

    unsubOrders = onSnapshot(ordersQuery, (snapshot) => {
      let toPay = 0;
      let preparing = 0;
      let onTheWay = 0;
      let toReview = 0;
      let returns = 0;

      snapshot.docs.forEach((doc) => {
        const data = doc.data();
        const status = data.status;
        const paymentStatus = data.paymentStatus;

        if (paymentStatus === 'pending' || status === 'pending') {
          toPay++;
        }
        if (status === 'accepted' || status === 'preparing' || status === 'prepared') {
          preparing++;
        }
        if (status === 'out_for_delivery') {
          onTheWay++;
        }
        if (status === 'delivered' || status === 'completed') {
          toReview++;
        }
        if (status === 'cancelled') {
          returns++;
        }
      });

      currentOrders = {
        toPay,
        preparing,
        onTheWay,
        toReview,
        returns,
        total: snapshot.size
      };
      computeAndSetStats();
    }, (error) => {
      console.error("Error fetching order stats:", error);
    });

    const ridesQuery = query(
      collection(db, 'rides'),
      where('customerId', '==', user.uid)
    );

    unsubRides = onSnapshot(ridesQuery, (snapshot) => {
      let activeRides = 0;
      snapshot.docs.forEach(doc => {
        const r = doc.data();
        if (r.status === 'requested' || r.status === 'accepted' || r.status === 'arrived' || r.status === 'ongoing') {
          activeRides++;
        }
      });
      currentActiveRides = activeRides;
      currentRidesTotal = snapshot.size;
      computeAndSetStats();
    }, (error) => {
      console.error("Error fetching rides count:", error);
    });

    // Unread notifications listener
    const notifsQuery = query(
      collection(db, 'notifications'),
      where('userId', '==', user.uid)
    );
    unsubNotifs = onSnapshot(notifsQuery, (snapshot) => {
      const unread = snapshot.docs.filter(d => !d.data().read).length;
      setUnreadNotifications(prev => (prev !== unread ? unread : prev));
    }, () => {});

    return () => {
      unsubOrders();
      unsubRides();
      unsubNotifs();
    };
  }, [user?.uid]);

  const [formData, setFormData] = useState({
    displayName: profile?.displayName || '',
    email: profile?.email || '',
    phoneNumber: profile?.phoneNumber || '',
    photoURL: profile?.photoURL || '',
    gender: (profile?.gender as string) || ''
  });

  const [passwordData, setPasswordData] = useState({
    newPassword: '',
    confirmPassword: ''
  });

  if (!profile) return null;

  // Handle Profile Update
  const handleSave = async () => {
    setLoading(true);
    try {
      await updateProfileData(formData);
      toast.success(language === 'sw' ? "Wasifu umesasishwa kikamilifu!" : "Profile updated successfully!");
      setView('menu');
    } catch (error) {
      toast.error(language === 'sw' ? "Imeshindwa kusasisha wasifu" : "Failed to update profile");
    } finally {
      setLoading(false);
    }
  };

  // Handle Password Change
  const handleChangePassword = async () => {
    if (!user) return;
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      toast.error(language === 'sw' ? "Nenosiri halilingani!" : "Passwords do not match!");
      return;
    }
    if (passwordData.newPassword.length < 6) {
      toast.error(language === 'sw' ? "Nenosiri liwe na herufi 6 au zaidi" : "Password must be at least 6 characters");
      return;
    }

    setLoading(true);
    try {
      await changePassword(passwordData.newPassword);
      toast.success(language === 'sw' ? "Nenosiri limebadilishwa!" : "Password updated successfully!");
      setView('menu');
      setPasswordData({ newPassword: '', confirmPassword: '' });
    } catch (error: any) {
      toast.error(error.message || "Failed to update password");
    } finally {
      setLoading(false);
    }
  };

  // Handle Photo Upload
  const handleImageClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && user) {
      setLoading(true);
      try {
        const path = storageService.getProfilePath(user.uid, file.name);
        const publicUrl = await storageService.uploadFile('profiles', path, file);
        setFormData({ ...formData, photoURL: publicUrl });
        await updateProfileData({ ...formData, photoURL: publicUrl });
        toast.success(language === 'sw' ? "Picha ya wasifu imesasishwa!" : "Profile photo updated!");
      } catch (error: any) {
        toast.error(error.message || "Failed to upload photo");
      } finally {
        setLoading(false);
      }
    }
  };

  const handleRemovePhoto = () => {
    setFormData({ ...formData, photoURL: '' });
    toast.info(language === 'sw' ? "Picha imeondolewa. Bonyeza Hifadhi." : "Photo removed. Remember to save.");
  };

  // Daily coins claim handler via authoritative server endpoint
  const handleClaimDailyCoins = async () => {
    if (claimingCoins) return;
    setClaimingCoins(true);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch('/api/wallet/coins-claim', {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        toast.error(json?.error || 'Tayari umepokea sarafu za leo au imeshindikana.');
        return;
      }
      const awarded = Number(json.coinsAwarded || 25);
      toast.success(
        language === 'sw'
          ? `🎉 Hongera! Umepata sarafu +${awarded} za Papo Hapo bure leo!`
          : `🎉 Congrats! You earned +${awarded} free Papo Hapo Coins today!`
      );
      setActiveModal({ type: null });
    } catch {
      toast.error("Imeshindwa kukusanya sarafu, jaribu tena.");
    } finally {
      setClaimingCoins(false);
    }
  };

  const copyCouponCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCoupon(code);
    toast.success(language === 'sw' ? `Kuponi ${code} imenakiliwa!` : `Coupon ${code} copied!`);
    setTimeout(() => setCopiedCoupon(null), 2500);
  };

  // Close active modal on Escape & lock background scroll while any sheet/subview is open
  useEffect(() => {
    const isOverlayOpen = activeModal.type !== null || view === 'edit' || view === 'password';
    if (!isOverlayOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeModal.type !== null) setActiveModal({ type: null });
        else if (view === 'edit' || view === 'password') setView('menu');
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeModal.type, view]);

  // Subview routing
  if (view === 'orders') return <MyOrders onBack={() => setView('menu')} />;
  if (view === 'chat') return <Chat onBack={() => setView('menu')} />;

  // Display name fallback
  const userDisplayName = profile.displayName || profile.fullName || user?.email?.split('@')[0] || 'Mteja';
  const initialLetter = userDisplayName.charAt(0).toUpperCase();

  return (
    <div className="max-w-2xl mx-auto pb-2 sm:pb-6 space-y-2.5 sm:space-y-3.5 text-neutral-900 dark:text-neutral-100 font-sans select-none">
      
      {/* 1. TOP USER HEADER */}
      <div className="bg-white dark:bg-neutral-900 rounded-2xl px-3.5 py-3 border border-neutral-200/70 dark:border-neutral-800 shadow-sm">
        <div className="flex items-center justify-between gap-2.5">
          
          {/* User Avatar + Display Name */}
          <div 
            onClick={() => setView('edit')}
            className="flex items-center gap-3 cursor-pointer group flex-1 min-w-0"
          >
            <div className="relative shrink-0">
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full overflow-hidden bg-gradient-to-tr from-orange-600 via-amber-500 to-red-600 p-[2px] shadow-sm group-hover:scale-105 transition-transform">
                <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-neutral-800 flex items-center justify-center">
                  {profile.photoURL ? (
                    <img 
                      src={profile.photoURL} 
                      alt="Avatar" 
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-orange-600 to-red-600 flex items-center justify-center text-white font-black text-lg sm:text-xl">
                      {initialLetter}
                    </div>
                  )}
                </div>
              </div>
              <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 bg-emerald-500 border-2 border-white dark:border-neutral-900 rounded-full" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <h1 className="text-[15px] sm:text-lg font-black tracking-tight truncate text-neutral-900 dark:text-white capitalize">
                  {userDisplayName}
                </h1>
                <span className="text-[9px] sm:text-[10px] font-bold text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/40 px-1.5 py-0.5 rounded-full shrink-0 border border-orange-200/60 dark:border-orange-900/40 whitespace-nowrap">
                  {profile.role === 'rider' ? 'Dereva' : 'VIP'}
                </span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5 tabular-nums">
                {profile.phoneNumber || profile.email || 'Papo Hapo Super App'}
              </p>
            </div>
          </div>

          {/* Quick Header Controls (Theme & Bell already live in mobile top Header) */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              title={theme === 'dark' ? 'Washa Hali ya Mchana' : 'Washa Hali ya Usiku'}
              className="hidden sm:flex w-9 h-9 rounded-full items-center justify-center text-neutral-700 dark:text-neutral-300 bg-neutral-100/80 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-600" />}
            </button>

            <button
              onClick={() => setActiveModal({ type: 'settings' })}
              title="Tanzania / Swahili"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full overflow-hidden border border-neutral-200 dark:border-neutral-700 flex items-center justify-center bg-neutral-50 dark:bg-neutral-800 hover:scale-105 active:scale-95 transition-transform"
            >
              <img 
                src="https://flagcdn.com/w40/tz.png" 
                alt="Tanzania Flag" 
                className="w-full h-full object-cover"
              />
            </button>

            <button
              onClick={() => setActiveModal({ type: 'settings' })}
              title="Mipangilio / Settings"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-300 bg-neutral-100/80 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
            >
              <Settings className="w-4 h-4" />
            </button>

            <Link
              to="/notifications"
              title="Taarifa / Notifications"
              className="hidden sm:flex w-9 h-9 rounded-full items-center justify-center relative text-neutral-700 dark:text-neutral-300 bg-neutral-100/80 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-600 text-white font-black text-[9px] px-1.5 py-0.2 rounded-full min-w-[16px] text-center shadow-sm">
                  {unreadNotifications > 99 ? '99+' : unreadNotifications}
                </span>
              )}
            </Link>
          </div>

        </div>
      </div>

      {/* 2. PROMOTIONAL TICKER / BANNER */}
      <button
        type="button"
        onClick={() => setActiveModal({ type: 'coupons' })}
        className="w-full bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200/70 dark:border-neutral-800 px-3 py-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-orange-50/60 dark:hover:bg-neutral-800/60 transition-colors shadow-sm text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-black text-[10px] tracking-wider text-red-600 dark:text-red-400 bg-red-500/10 dark:bg-red-500/20 px-2 py-0.5 rounded-md uppercase shrink-0">
            {language === 'sw' ? 'OFA' : 'SALE'}
          </span>
          <span className="text-xs text-neutral-700 dark:text-neutral-300 truncate font-medium">
            {language === 'sw' ? 'Punguzo hadi 20% kwa Usafiri & Chakula' : 'Up to 20% off rides & food'}
          </span>
        </div>
        <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
      </button>

      <div className="space-y-2.5 sm:space-y-3.5">
        
        {/* 3. PAPO HAPO FINTECH WALLET & COINS CARD */}
        <div className="rounded-2xl overflow-hidden bg-gradient-to-br from-neutral-950 via-neutral-900 to-neutral-950 text-white shadow-md border border-neutral-800/80 p-3.5 sm:p-4 relative">
          {/* Subtle Ambient Light Gradients */}
          <div className="absolute top-0 right-0 w-44 h-44 bg-gradient-to-bl from-orange-500/20 via-amber-500/10 to-transparent rounded-full blur-2xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 w-36 h-36 bg-gradient-to-tr from-purple-500/15 via-pink-500/10 to-transparent rounded-full blur-xl pointer-events-none" />

          <div className="relative z-10 space-y-3">
            {/* Header: Title & Badges */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-amber-400/20 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
                  <Wallet className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-300 truncate">
                    {language === 'sw' ? 'Pochi & Sarafu' : 'Wallet & Coins'}
                  </h3>
                  <p className="text-[11px] text-amber-300/90 font-medium truncate">
                    Papo Hapo Digital Account
                  </p>
                </div>
              </div>

              <button
                onClick={() => setActiveModal({ type: 'coupons' })}
                className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/15 text-white text-[11px] font-bold transition-colors shrink-0 whitespace-nowrap"
              >
                <Ticket className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                <span>{language === 'sw' ? 'Vocha 4' : '4 Coupons'}</span>
              </button>
            </div>

            {/* Balances Display: Dual Column (Wallet Cash + Coins) */}
            <div className="grid grid-cols-2 gap-2 pt-2.5 border-t border-white/10">
              <div 
                onClick={() => setActiveModal({ type: 'wallet' })}
                className="cursor-pointer hover:bg-white/10 transition-colors p-2.5 rounded-xl bg-white/5 border border-white/5 min-w-0"
              >
                <span className="text-[10px] text-neutral-400 font-bold uppercase tracking-wider block truncate">
                  {language === 'sw' ? 'Salio la Pochi' : 'Wallet Balance'}
                </span>
                <p className="text-base sm:text-xl font-black text-white tabular-nums tracking-tight mt-0.5 whitespace-nowrap truncate">
                  TZS {(profile.walletBalance || 0).toLocaleString()}
                </p>
                <span className="text-[10px] text-emerald-400 font-medium flex items-center gap-1 mt-0.5 truncate">
                  <ShieldCheck className="w-3 h-3 shrink-0" />
                  <span className="truncate">{language === 'sw' ? 'Tayari kulipa' : 'Ready to pay'}</span>
                </span>
              </div>

              <div 
                onClick={() => setActiveModal({ type: 'daily_coins' })}
                className="cursor-pointer hover:bg-white/10 transition-colors p-2.5 rounded-xl bg-white/5 border border-white/5 min-w-0"
              >
                <span className="text-[10px] text-amber-300/80 font-bold uppercase tracking-wider block truncate">
                  {language === 'sw' ? 'Sarafu za Papo' : 'Papo Coins'}
                </span>
                <p className="text-base sm:text-xl font-black text-amber-300 tabular-nums tracking-tight mt-0.5 flex items-center gap-1 whitespace-nowrap">
                  <span>{profile.points || 0}</span>
                  <Coins className="w-4 h-4 text-amber-400 shrink-0" />
                </p>
                <span className="text-[10px] text-amber-200/70 font-medium mt-0.5 block truncate tabular-nums">
                  ≈ TZS {((profile.points || 0) * 10).toLocaleString()} {language === 'sw' ? 'punguzo' : 'value'}
                </span>
              </div>
            </div>

            {/* Action Buttons Row */}
            <div className="grid grid-cols-3 gap-1.5">
              <Button
                size="sm"
                onClick={() => navigate('/papopay?tab=transit')}
                className="h-9 min-w-0 px-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] rounded-xl shadow-sm border-none flex items-center justify-center gap-1 overflow-hidden"
              >
                <Wallet className="w-3.5 h-3.5 text-white shrink-0" />
                <span className="truncate">PapoPay</span>
              </Button>

              <Button
                size="sm"
                onClick={() => navigate('/papopay?tab=student_card')}
                className="h-9 min-w-0 px-1.5 bg-white/10 hover:bg-white/20 text-white font-bold text-[11px] rounded-xl border border-white/10 shadow-none flex items-center justify-center gap-1 overflow-hidden"
              >
                <GraduationCap className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                <span className="truncate">{language === 'sw' ? 'Mwanafunzi' : 'Student'}</span>
              </Button>

              <Button
                size="sm"
                onClick={handleClaimDailyCoins}
                disabled={claimingCoins}
                className="h-9 min-w-0 px-1.5 bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-neutral-950 font-black text-[11px] rounded-xl shadow-sm border-none flex items-center justify-center gap-1 overflow-hidden"
              >
                {claimingCoins ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-neutral-950 shrink-0" />
                    <span className="truncate">+15 Sarafu</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>

        {/* 4. "MY ORDERS" SECTION */}
        <Card className="border border-neutral-200/70 dark:border-neutral-800 shadow-sm rounded-2xl bg-white dark:bg-neutral-900 overflow-hidden">
          <CardContent className="p-3.5 sm:p-4 space-y-3">
            
            {/* Header: Title & View All */}
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-[15px] font-black text-neutral-900 dark:text-white tracking-tight truncate">
                  {language === 'sw' ? 'Oda na Safari Zangu' : 'My Orders & Rides'}
                </h2>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                  {language === 'sw' ? 'Fuatilia safari, chakula na vifurushi' : 'Track your rides, food & packages'}
                </p>
              </div>
              <button 
                onClick={() => setView('orders')}
                className="text-xs font-bold text-orange-600 hover:text-orange-700 flex items-center gap-0.5 transition-colors shrink-0 whitespace-nowrap"
              >
                <span>{language === 'sw' ? 'Zote' : 'View all'}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* 5 Status Steps: To Pay, In Prep, On The Way, To Review, Returns */}
            <div className="grid grid-cols-5 gap-1 pt-1 text-center">
              
              {/* To pay */}
              <button 
                onClick={() => setView('orders')}
                className="flex flex-col items-center gap-1.5 py-1 px-0.5 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-transform active:scale-95 group"
              >
                <div className="relative">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center group-hover:bg-orange-50 dark:group-hover:bg-orange-950/40 transition-colors">
                    <CreditCard className="w-5 h-5 text-neutral-700 dark:text-neutral-300 group-hover:text-orange-600 transition-colors stroke-[1.75]" />
                  </div>
                  {orderStats.toPay > 0 && (
                    <span className="absolute -top-1 -right-1 bg-red-600 text-white font-bold text-[9px] w-4 h-4 rounded-full flex items-center justify-center ring-2 ring-white dark:ring-neutral-900">
                      {orderStats.toPay}
                    </span>
                  )}
                </div>
                <span className="text-[10px] sm:text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 leading-tight">
                  {language === 'sw' ? 'Kulipa' : 'To pay'}
                </span>
              </button>

              {/* In Prep (To ship) */}
              <button 
                onClick={() => setView('orders')}
                className="flex flex-col items-center gap-1.5 py-1 px-0.5 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-transform active:scale-95 group"
              >
                <div className="relative">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center group-hover:bg-orange-50 dark:group-hover:bg-orange-950/40 transition-colors">
                    <Package className="w-5 h-5 text-neutral-700 dark:text-neutral-300 group-hover:text-orange-600 transition-colors stroke-[1.75]" />
                  </div>
                  {orderStats.preparing > 0 && (
                    <span className="absolute -top-1 -right-1 bg-orange-600 text-white font-bold text-[9px] w-4 h-4 rounded-full flex items-center justify-center ring-2 ring-white dark:ring-neutral-900">
                      {orderStats.preparing}
                    </span>
                  )}
                </div>
                <span className="text-[10px] sm:text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 leading-tight">
                  {language === 'sw' ? 'Inaandaliwa' : 'To ship'}
                </span>
              </button>

              {/* Shipped (On the way) */}
              <button 
                onClick={() => setView('orders')}
                className="flex flex-col items-center gap-1.5 py-1 px-0.5 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-transform active:scale-95 group"
              >
                <div className="relative">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center group-hover:bg-emerald-50 dark:group-hover:bg-emerald-950/40 transition-colors">
                    <Truck className="w-5 h-5 text-neutral-700 dark:text-neutral-300 group-hover:text-emerald-600 transition-colors stroke-[1.75]" />
                  </div>
                  {orderStats.onTheWay > 0 && (
                    <span className="absolute -top-1 -right-1 bg-emerald-600 text-white font-bold text-[9px] w-4 h-4 rounded-full flex items-center justify-center ring-2 ring-white dark:ring-neutral-900 animate-pulse">
                      {orderStats.onTheWay}
                    </span>
                  )}
                </div>
                <span className="text-[10px] sm:text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 leading-tight">
                  {language === 'sw' ? 'Safarini' : 'Shipped'}
                </span>
              </button>

              {/* To review */}
              <button 
                onClick={() => setView('orders')}
                className="flex flex-col items-center gap-1.5 py-1 px-0.5 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-transform active:scale-95 group"
              >
                <div className="relative">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center group-hover:bg-blue-50 dark:group-hover:bg-blue-950/40 transition-colors">
                    <MessageSquare className="w-5 h-5 text-neutral-700 dark:text-neutral-300 group-hover:text-blue-600 transition-colors stroke-[1.75]" />
                  </div>
                  {orderStats.toReview > 0 && (
                    <span className="absolute -top-1 -right-1 bg-blue-600 text-white font-bold text-[9px] w-4 h-4 rounded-full flex items-center justify-center ring-2 ring-white dark:ring-neutral-900">
                      {orderStats.toReview}
                    </span>
                  )}
                </div>
                <span className="text-[10px] sm:text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 leading-tight">
                  {language === 'sw' ? 'Tathmini' : 'Review'}
                </span>
              </button>

              {/* Returns / Msaada */}
              <button 
                onClick={() => setView('chat')}
                className="flex flex-col items-center gap-1.5 py-1 px-0.5 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-transform active:scale-95 group"
              >
                <div className="relative">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center group-hover:bg-neutral-200 dark:group-hover:bg-neutral-700 transition-colors">
                    <RotateCcw className="w-5 h-5 text-neutral-700 dark:text-neutral-300 group-hover:text-orange-600 transition-colors stroke-[1.75]" />
                  </div>
                  {orderStats.returns > 0 && (
                    <span className="absolute -top-1 -right-1 bg-neutral-600 text-white font-bold text-[9px] w-4 h-4 rounded-full flex items-center justify-center ring-2 ring-white dark:ring-neutral-900">
                      {orderStats.returns}
                    </span>
                  )}
                </div>
                <span className="text-[10px] sm:text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 leading-tight">
                  {language === 'sw' ? 'Msaada' : 'Help'}
                </span>
              </button>

            </div>

            {/* Secondary Row: History, Wishlist, Coupons, Followed Stores */}
            <div className="grid grid-cols-4 gap-1.5 pt-2.5 border-t border-neutral-100 dark:border-neutral-800 text-center">
              
              <button 
                onClick={() => setView('orders')}
                className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 py-2 px-1 rounded-xl bg-neutral-50/90 dark:bg-neutral-800/50 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-all active:scale-95 min-w-0"
              >
                <Clock className="w-4 h-4 text-neutral-600 dark:text-neutral-400 stroke-[1.8] shrink-0" />
                <span className="text-[10.5px] sm:text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 truncate w-full sm:w-auto">
                  {language === 'sw' ? 'Historia' : 'History'}
                </span>
              </button>

              <button 
                onClick={() => setActiveModal({ type: 'wishlist' })}
                className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 py-2 px-1 rounded-xl bg-neutral-50/90 dark:bg-neutral-800/50 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-all active:scale-95 min-w-0"
              >
                <Heart className="w-4 h-4 text-pink-500 stroke-[1.8] shrink-0" />
                <span className="text-[10.5px] sm:text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 truncate w-full sm:w-auto">
                  {language === 'sw' ? 'Vipendwa' : 'Wishlist'}
                </span>
              </button>

              <button 
                onClick={() => setActiveModal({ type: 'coupons' })}
                className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 py-2 px-1 rounded-xl bg-neutral-50/90 dark:bg-neutral-800/50 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-all active:scale-95 min-w-0"
              >
                <Ticket className="w-4 h-4 text-orange-500 stroke-[1.8] shrink-0" />
                <span className="text-[10.5px] sm:text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 truncate w-full sm:w-auto">
                  {language === 'sw' ? 'Kuponi' : 'Coupons'}
                </span>
              </button>

              <button 
                onClick={() => navigate('/services')}
                className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 py-2 px-1 rounded-xl bg-neutral-50/90 dark:bg-neutral-800/50 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-all active:scale-95 min-w-0"
              >
                <Store className="w-4 h-4 text-purple-500 stroke-[1.8] shrink-0" />
                <span className="text-[10.5px] sm:text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 truncate w-full sm:w-auto">
                  {language === 'sw' ? 'Maduka' : 'Stores'}
                </span>
              </button>

            </div>

          </CardContent>
        </Card>

        {/* 5. 2-COLUMN SPLIT CARDS (Bundle Deals & Daily Coins) */}
        <div className="grid grid-cols-2 gap-2.5">
          
          {/* Bundle Deals */}
          <div 
            onClick={() => navigate('/services')}
            className="h-full bg-gradient-to-br from-amber-50 to-orange-50/60 dark:from-neutral-900 dark:to-neutral-900 border border-amber-200/60 dark:border-neutral-800 rounded-2xl p-3 flex flex-col justify-between cursor-pointer hover:shadow-md transition-all group shadow-sm"
          >
            <div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold text-red-600 dark:text-red-400 bg-red-100 dark:bg-red-950/40 px-2 py-0.5 rounded-full uppercase whitespace-nowrap">
                  {language === 'sw' ? 'Ofa Moto' : 'Hot Sale'}
                </span>
                <div className="w-7 h-7 rounded-lg bg-orange-500/10 flex items-center justify-center text-orange-600 shrink-0 group-hover:scale-110 transition-transform">
                  <ShoppingBag className="w-4 h-4" />
                </div>
              </div>
              <h4 className="font-black text-sm text-neutral-900 dark:text-white mt-2 truncate">
                {language === 'sw' ? 'Ofa za Vifurushi' : 'Bundle Deals'}
              </h4>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-1">
                {language === 'sw' ? 'Punguzo la jumla' : 'Wholesale discounts'}
              </p>
            </div>

            <div className="pt-2.5">
              <span className="inline-flex items-center gap-0.5 text-xs font-black text-orange-600 group-hover:underline">
                <span>{language === 'sw' ? 'Nunua sasa' : 'Shop now'}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </div>

          {/* Daily Coins Task */}
          <div 
            onClick={() => setActiveModal({ type: 'daily_coins' })}
            className="h-full bg-gradient-to-br from-amber-50 to-yellow-50/60 dark:from-neutral-900 dark:to-neutral-900 border border-amber-200/60 dark:border-neutral-800 rounded-2xl p-3 flex flex-col justify-between cursor-pointer hover:shadow-md transition-all group shadow-sm"
          >
            <div>
              <div className="flex items-center justify-between gap-1">
                <span className="bg-amber-400 text-neutral-950 font-black text-[10px] px-2 py-0.5 rounded-full whitespace-nowrap">
                  +15 COINS
                </span>
                <div className="w-7 h-7 rounded-lg bg-amber-500/10 flex items-center justify-center text-amber-500 shrink-0 group-hover:scale-110 transition-transform">
                  <Sparkles className="w-4 h-4" />
                </div>
              </div>
              <h4 className="font-black text-sm text-neutral-900 dark:text-white mt-2 truncate">
                {language === 'sw' ? 'Sarafu za Leo' : 'Daily Coins'}
              </h4>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-1">
                {language === 'sw' ? 'Kusanya bure' : 'Collect free daily'}
              </p>
            </div>

            <div className="pt-2.5">
              <span className="inline-flex items-center gap-0.5 text-xs font-black text-amber-600 dark:text-amber-400 group-hover:underline">
                <span>{language === 'sw' ? 'Kusanya' : 'Collect now'}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </div>

        </div>

        {/* 6. GAMIFIED PERKS ROW (Prize Land, Play & Earn, Merge Boss, GoGo Match) */}
        <div className="bg-white dark:bg-neutral-900 rounded-2xl p-3 sm:p-3.5 border border-neutral-200/70 dark:border-neutral-800 shadow-sm">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-neutral-100 dark:border-neutral-800 gap-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-neutral-500 dark:text-neutral-400 truncate">
              {language === 'sw' ? 'Zawadi na Burudani' : 'Rewards & Perks'}
            </h3>
            <span className="text-[10px] font-bold text-orange-600 bg-orange-50 dark:bg-orange-950/40 px-2 py-0.5 rounded-full shrink-0 whitespace-nowrap">
              Papo Hapo Play
            </span>
          </div>

          <div className="grid grid-cols-4 gap-2 text-center">
            
            {/* Prize Land */}
            <button 
              onClick={() => setActiveModal({ type: 'game_prize' })}
              className="flex flex-col items-center gap-1.5 p-1 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-transform active:scale-95 group"
            >
              <div className="w-11 h-11 rounded-2xl bg-red-50 dark:bg-red-950/30 flex items-center justify-center text-red-500 shadow-sm group-hover:scale-105 transition-transform">
                <Gift className="w-5 h-5" />
              </div>
              <span className="text-[10px] sm:text-[11px] font-bold text-neutral-800 dark:text-neutral-200 truncate w-full">
                {language === 'sw' ? 'Zawadi' : 'Prize Land'}
              </span>
            </button>

            {/* Play & Earn */}
            <button 
              onClick={() => setActiveModal({ type: 'game_trivia' })}
              className="flex flex-col items-center gap-1.5 p-1 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-transform active:scale-95 group"
            >
              <div className="w-11 h-11 rounded-2xl bg-amber-50 dark:bg-amber-950/30 flex items-center justify-center text-amber-600 shadow-sm group-hover:scale-105 transition-transform">
                <Zap className="w-5 h-5" />
              </div>
              <span className="text-[10px] sm:text-[11px] font-bold text-neutral-800 dark:text-neutral-200 truncate w-full">
                {language === 'sw' ? 'Jibu & Pata' : 'Trivia Quiz'}
              </span>
            </button>

            {/* Ride Perks */}
            <button 
              onClick={() => navigate('/taxi')}
              className="flex flex-col items-center gap-1.5 p-1 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-transform active:scale-95 group"
            >
              <div className="w-11 h-11 rounded-2xl bg-purple-50 dark:bg-purple-950/30 flex items-center justify-center text-purple-600 shadow-sm group-hover:scale-105 transition-transform">
                <Award className="w-5 h-5" />
              </div>
              <span className="text-[10px] sm:text-[11px] font-bold text-neutral-800 dark:text-neutral-200 truncate w-full">
                {language === 'sw' ? 'Bonasi' : 'Ride Perks'}
              </span>
            </button>

            {/* GoGo Match */}
            <button 
              onClick={() => setActiveModal({ type: 'coupons' })}
              className="flex flex-col items-center gap-1.5 p-1 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-transform active:scale-95 group"
            >
              <div className="w-11 h-11 rounded-2xl bg-pink-50 dark:bg-pink-950/30 flex items-center justify-center text-pink-600 shadow-sm group-hover:scale-105 transition-transform">
                <Flame className="w-5 h-5" />
              </div>
              <span className="text-[10px] sm:text-[11px] font-bold text-neutral-800 dark:text-neutral-200 truncate w-full">
                {language === 'sw' ? 'Bahati' : 'Lucky Land'}
              </span>
            </button>

          </div>
        </div>

        {/* 8. DRIVER ACCOUNT / UPGRADE BANNER */}
        {(profile.role === 'rider' || (profile.role as string) === 'driver' || profile.driverType || profile.licensePlate) ? (
          <div className="p-3.5 rounded-2xl bg-neutral-900 text-white shadow-sm space-y-2.5 border border-neutral-800">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-orange-500/20 flex items-center justify-center text-orange-400 shrink-0">
                  <Bike className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="font-black text-xs uppercase tracking-wider text-orange-400 block truncate">
                    {language === 'sw' ? 'Akaunti ya Dereva' : 'Driver Account'}
                  </span>
                  <span className="text-[11px] text-neutral-400 truncate block">Papo Hapo Driver Partner</span>
                </div>
              </div>
              <Badge className="bg-emerald-500/20 text-emerald-400 font-bold text-[10px] uppercase border-none px-2 py-0.5 shrink-0">
                {profile.approvalStatus || 'Approved'}
              </Badge>
            </div>

            <div className="text-xs space-y-1 opacity-90 font-mono bg-white/5 p-2.5 rounded-xl border border-white/5">
              <p><strong className="text-neutral-400">Chombo:</strong> {profile.vehicleType || 'Bodaboda / Taxi'} {profile.vehicleBrand || ''}</p>
              {profile.licensePlate && <p><strong className="text-neutral-400">Bamba:</strong> {profile.licensePlate}</p>}
            </div>

            <Button 
              onClick={async () => {
                if (profile.role !== 'rider') {
                  await updateRole('rider');
                }
                navigate('/');
              }}
              className="w-full h-9 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-black text-xs uppercase tracking-wider"
            >
              {language === 'sw' ? 'Ingia Dashboard ya Dereva' : 'Go to Driver Mode'}
            </Button>
          </div>
        ) : (
          <div className="p-3.5 rounded-2xl bg-gradient-to-r from-orange-500/10 via-amber-500/10 to-orange-600/10 border border-orange-200/80 dark:border-orange-900/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 shadow-sm">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5 text-orange-700 dark:text-orange-400 font-black text-xs uppercase tracking-wider">
                <Car className="w-4 h-4 shrink-0" />
                <span>{language === 'sw' ? 'Unataka Kazi ya Udereva?' : 'Drive with Papo Hapo'}</span>
              </div>
              <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                {language === 'sw' ? 'Sajili pikipiki, bajaji au teksi upate kipato kila siku.' : 'Earn money driving passengers and delivering goods.'}
              </p>
            </div>
            <Link to="/register/driver" className="w-full sm:w-auto shrink-0">
              <Button size="sm" className="w-full sm:w-auto h-9 bg-orange-600 hover:bg-orange-700 text-white font-black text-xs rounded-xl shadow-sm px-4">
                {language === 'sw' ? 'Sajili Dereva Sasa' : 'Register as Driver'}
              </Button>
            </Link>
          </div>
        )}

        {/* 8.5 PAPOPAY BIOMETRIC FACE STATUS */}
        <div className={`p-3.5 rounded-2xl border transition-all shadow-sm space-y-2.5 ${
          hasFaceEnrolled 
            ? 'bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-emerald-600/10 border-emerald-500/30 dark:border-emerald-500/40' 
            : 'bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-amber-600/15 border-amber-500/40 dark:border-amber-500/50'
        }`}>
          <div className="flex items-start gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              hasFaceEnrolled 
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-600 dark:text-emerald-400' 
                : 'bg-amber-500/20 border-amber-400 text-amber-600 dark:text-amber-400'
            }`}>
              <ScanFace className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-[13px] font-black text-neutral-900 dark:text-white truncate">
                  {hasFaceEnrolled 
                    ? (language === 'sw' ? 'Face ID Imewashwa' : 'Face ID Active')
                    : (language === 'sw' ? 'Hujaweka Face ID' : 'Face ID Not Set')}
                </h4>
                <span className={`text-[9.5px] font-bold px-2 py-0.5 rounded-full uppercase shrink-0 whitespace-nowrap ${
                  hasFaceEnrolled
                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                    : 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                }`}>
                  {hasFaceEnrolled ? 'Imewezeshwa' : 'Haijawekwa'}
                </span>
              </div>
              <p className="text-[11.5px] leading-relaxed text-neutral-600 dark:text-neutral-300">
                {hasFaceEnrolled
                  ? 'Uso wako uko tayari kwa Wakala, kuweka pesa taslimu, na malipo ya haraka bila kadi.'
                  : 'Sajili uso wako ili uweze kuweka pesa kwa Wakala na kulipa haraka kwa usalama.'}
              </p>
            </div>
          </div>

          <Button
            onClick={() => setIsFaceModalOpen(true)}
            className={`w-full h-9 text-xs font-black rounded-xl shadow-sm px-4 cursor-pointer ${
              hasFaceEnrolled
                ? 'bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-700 dark:hover:bg-neutral-600'
                : 'bg-orange-600 hover:bg-orange-700 text-white'
            }`}
          >
            {hasFaceEnrolled ? 'Sasisha / Badili Uso' : 'Weka Uso Wako Sasa'}
          </Button>
        </div>

        {/* 9. ACCOUNT SETTINGS & PREFERENCES LIST */}
        <Card className="border border-neutral-200/70 dark:border-neutral-800 shadow-sm rounded-2xl bg-white dark:bg-neutral-900 overflow-hidden">
          <CardContent className="p-0">
            <div className="px-3.5 pt-3 pb-2 border-b border-neutral-100 dark:border-neutral-800">
              <h3 className="text-[11px] font-black uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                {language === 'sw' ? 'Akaunti & Mipangilio' : 'Account & Preferences'}
              </h3>
            </div>

            <div className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
              {/* Wallet & Payment */}
              <button
                onClick={() => setActiveModal({ type: 'wallet' })}
                className="w-full py-2.5 px-3.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/60 flex items-center justify-between gap-3 transition-colors group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 flex items-center justify-center shrink-0">
                    <Wallet className="w-4 h-4" />
                  </div>
                  <div className="text-left min-w-0">
                    <span className="text-[13px] font-bold text-neutral-900 dark:text-white block truncate">
                      {language === 'sw' ? 'Pochi & Malipo' : 'Wallet & Payment'}
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate block tabular-nums">
                      TZS {(profile.walletBalance || 0).toLocaleString()} • M-Pesa, Tigo Pesa
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-neutral-600 transition-colors shrink-0" />
              </button>

              {/* Coupons & Vouchers */}
              <button
                onClick={() => setActiveModal({ type: 'coupons' })}
                className="w-full py-2.5 px-3.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/60 flex items-center justify-between gap-3 transition-colors group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-orange-50 dark:bg-orange-950/40 text-orange-600 flex items-center justify-center shrink-0">
                    <Ticket className="w-4 h-4" />
                  </div>
                  <div className="text-left min-w-0">
                    <span className="text-[13px] font-bold text-neutral-900 dark:text-white block truncate">
                      {language === 'sw' ? 'Vocha na Kuponi Zangu' : 'My Coupons & Vouchers'}
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate block">
                      {language === 'sw' ? 'Punguzo la safari na vyakula' : 'Discounts on rides & orders'}
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-neutral-600 transition-colors shrink-0" />
              </button>

              {/* Referral / Bonus */}
              <button
                onClick={() => setActiveModal({ type: 'bonus' })}
                className="w-full py-2.5 px-3.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/60 flex items-center justify-between gap-3 transition-colors group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center shrink-0">
                    <Gift className="w-4 h-4" />
                  </div>
                  <div className="text-left min-w-0">
                    <span className="text-[13px] font-bold text-neutral-900 dark:text-white block truncate">
                      {language === 'sw' ? 'Mwalike Rafiki & Pata TZS 2,500' : 'Invite Friends & Earn'}
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate block">
                      {language === 'sw' ? 'Msimbo wako wa mwaliko' : 'Your referral code'}
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-neutral-600 transition-colors shrink-0" />
              </button>

              {/* Edit Profile Info */}
              <button
                onClick={() => setView('edit')}
                className="w-full py-2.5 px-3.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/60 flex items-center justify-between gap-3 transition-colors group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                  <div className="text-left min-w-0">
                    <span className="text-[13px] font-bold text-neutral-900 dark:text-white block truncate">
                      {language === 'sw' ? 'Badili Wasifu & Maelezo' : 'Edit Profile Info'}
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate block">
                      {language === 'sw' ? 'Jina, picha na simu' : 'Name, photo & phone number'}
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-neutral-600 transition-colors shrink-0" />
              </button>

              {/* Change Password */}
              <button
                onClick={() => setView('password')}
                className="w-full py-2.5 px-3.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/60 flex items-center justify-between gap-3 transition-colors group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 flex items-center justify-center shrink-0">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div className="text-left min-w-0">
                    <span className="text-[13px] font-bold text-neutral-900 dark:text-white block truncate">
                      {language === 'sw' ? 'Usalama & Nenosiri' : 'Security & Password'}
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate block">
                      {language === 'sw' ? 'Badili nenosiri la akaunti' : 'Update your password'}
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-neutral-600 transition-colors shrink-0" />
              </button>

              {/* Customer Help & Support */}
              <button
                onClick={() => setActiveModal({ type: 'help' })}
                className="w-full py-2.5 px-3.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/60 flex items-center justify-between gap-3 transition-colors group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/40 text-teal-600 flex items-center justify-center shrink-0">
                    <Headphones className="w-4 h-4" />
                  </div>
                  <div className="text-left min-w-0">
                    <span className="text-[13px] font-bold text-neutral-900 dark:text-white block truncate">
                      {language === 'sw' ? 'Msaada kwa Wateja (24/7)' : 'Customer Help & Support'}
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate block">
                      Live Chat, WhatsApp & Simu
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-neutral-600 transition-colors shrink-0" />
              </button>

              {/* Logout Button */}
              <button
                onClick={logout}
                className="w-full py-2.5 px-3.5 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-between gap-3 transition-colors text-red-600 group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 flex items-center justify-center shrink-0">
                    <LogOut className="w-4 h-4" />
                  </div>
                  <div className="text-left min-w-0">
                    <span className="text-[13px] font-bold block truncate">
                      {language === 'sw' ? 'Ondoka kwenye Akaunti' : 'Sign Out'}
                    </span>
                    <span className="text-[11px] text-red-500/80 truncate block">
                      {language === 'sw' ? 'Funga kikao cha sasa' : 'End current session'}
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-red-400 group-hover:text-red-600 transition-colors shrink-0" />
              </button>
            </div>

          </CardContent>
        </Card>

      </div>

      {/* Hidden file input for profile photo */}
      <input 
        type="file" 
        ref={fileInputRef} 
        className="hidden" 
        accept="image/*" 
        onChange={handleFileChange} 
      />

      {/* ========================================================================= */}
      {/* MODALS, BOTTOM SHEETS & SUBVIEWS (portaled above Header & Mobile Nav)     */}
      {/* ========================================================================= */}
      {typeof document !== 'undefined' && createPortal(
        <>
          {/* 1. SETTINGS / EDIT PROFILE MODAL */}
          <AnimatePresence>
            {activeModal.type === 'settings' && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={(e) => { if (e.target === e.currentTarget) setActiveModal({ type: null }); }}
                className="fixed inset-0 z-[300] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
              >
                <motion.div 
                  initial={{ opacity: 0, y: 64 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 64 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="w-full max-w-lg bg-white dark:bg-neutral-900 rounded-t-3xl sm:rounded-3xl max-h-[85vh] overflow-y-auto no-scrollbar px-4 sm:px-5 pt-2.5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:py-5 space-y-4 shadow-2xl border-t sm:border border-neutral-200/70 dark:border-neutral-800"
                >
                  <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-auto sm:hidden" />

                  <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-orange-50 dark:bg-orange-950/40 text-orange-600 flex items-center justify-center shrink-0">
                        <Settings className="w-4 h-4" />
                      </div>
                      <h3 className="font-black text-[15px] text-neutral-900 dark:text-white">
                        {language === 'sw' ? 'Mipangilio ya Akaunti' : 'Account Settings'}
                      </h3>
                    </div>
                    <button 
                      onClick={() => setActiveModal({ type: null })}
                      aria-label="Funga"
                      className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-500 flex items-center justify-center transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Photo & Basic Details */}
                  <div className="flex items-center gap-3.5 py-1">
                    <div className="relative shrink-0">
                      <div className="w-15 h-15 rounded-full overflow-hidden border-2 border-orange-500 bg-neutral-100 dark:bg-neutral-800">
                        <img 
                          src={formData.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.uid}`} 
                          alt="Avatar" 
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <button 
                        onClick={handleImageClick}
                        className="absolute -bottom-0.5 -right-0.5 w-6 h-6 bg-orange-600 text-white rounded-full flex items-center justify-center shadow ring-2 ring-white dark:ring-neutral-900"
                      >
                        <Camera className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="font-black text-sm text-neutral-900 dark:text-white truncate">{userDisplayName}</p>
                      <p className="text-xs text-neutral-500 truncate">{profile.email}</p>
                      <button 
                        onClick={handleImageClick}
                        className="text-xs text-orange-600 font-bold hover:underline"
                      >
                        {language === 'sw' ? 'Badili Picha' : 'Change Photo'}
                      </button>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="space-y-2">
                    <button
                      onClick={() => {
                        setActiveModal({ type: null });
                        setView('edit');
                      }}
                      className="w-full p-3 rounded-xl bg-neutral-50 dark:bg-neutral-800/70 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-between transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <User className="w-4 h-4 text-blue-600" />
                        <span className="font-bold text-xs text-neutral-900 dark:text-white">{language === 'sw' ? 'Badili Wasifu & Maelezo' : 'Edit Profile Info'}</span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-neutral-400" />
                    </button>

                    <button
                      onClick={() => {
                        setActiveModal({ type: null });
                        setView('password');
                      }}
                      className="w-full p-3 rounded-xl bg-neutral-50 dark:bg-neutral-800/70 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-between transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <Lock className="w-4 h-4 text-amber-600" />
                        <span className="font-bold text-xs text-neutral-900 dark:text-white">{language === 'sw' ? 'Badili Nenosiri' : 'Change Password'}</span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-neutral-400" />
                    </button>

                    <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-800/70 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        {theme === 'dark' ? <Moon className="w-4 h-4 text-indigo-400" /> : <Sun className="w-4 h-4 text-amber-500" />}
                        <span className="font-bold text-xs text-neutral-900 dark:text-white">{language === 'sw' ? 'Muonekano (Theme)' : 'Theme Mode'}</span>
                      </div>
                      <button 
                        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                        className="text-[11px] font-black uppercase text-orange-600 bg-orange-50 dark:bg-orange-950/40 px-3 py-1.5 rounded-lg border border-orange-200/60 dark:border-orange-900/40"
                      >
                        {theme === 'dark' ? 'Dark' : 'Light'}
                      </button>
                    </div>

                    <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-800/70 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <Globe className="w-4 h-4 text-teal-600" />
                        <span className="font-bold text-xs text-neutral-900 dark:text-white">{language === 'sw' ? 'Lugha (Language)' : 'Language'}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button 
                          onClick={() => {
                            setLanguage('sw');
                            toast.success("Lugha imewekwa Kiswahili");
                          }}
                          className={`text-[11px] font-black px-2.5 py-1.5 rounded-lg transition-colors ${language === 'sw' ? 'bg-orange-600 text-white' : 'bg-neutral-200 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-200'}`}
                        >
                          Swahili
                        </button>
                        <button 
                          onClick={() => {
                            setLanguage('en');
                            toast.success("Language set to English");
                          }}
                          className={`text-[11px] font-black px-2.5 py-1.5 rounded-lg transition-colors ${language === 'en' ? 'bg-orange-600 text-white' : 'bg-neutral-200 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-200'}`}
                        >
                          English
                        </button>
                      </div>
                    </div>

                    <Button 
                      variant="ghost" 
                      onClick={logout}
                      className="w-full h-11 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 hover:text-red-700 font-bold text-xs rounded-xl justify-center gap-2 mt-1"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>{language === 'sw' ? 'Ondoka (Sign Out)' : 'Sign Out'}</span>
                    </Button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 2. COUPONS / VOUCHERS BOTTOM SHEET */}
          <AnimatePresence>
            {activeModal.type === 'coupons' && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={(e) => { if (e.target === e.currentTarget) setActiveModal({ type: null }); }}
                className="fixed inset-0 z-[300] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
              >
                <motion.div 
                  initial={{ opacity: 0, y: 64 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 64 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="w-full max-w-md bg-white dark:bg-neutral-900 rounded-t-3xl sm:rounded-3xl max-h-[85vh] overflow-y-auto no-scrollbar px-4 sm:px-5 pt-2.5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:py-5 space-y-3.5 shadow-2xl border-t sm:border border-neutral-200/70 dark:border-neutral-800"
                >
                  <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-auto sm:hidden" />

                  <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-orange-50 dark:bg-orange-950/40 text-orange-600 flex items-center justify-center shrink-0">
                        <Ticket className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-black text-[15px] text-neutral-900 dark:text-white truncate">
                          {language === 'sw' ? 'Vocha na Kuponi' : 'Papo Hapo Vouchers'}
                        </h3>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          {language === 'sw' ? 'Vocha 4 tayari kutumika' : '4 vouchers ready to use'}
                        </p>
                      </div>
                    </div>
                    <button 
                      onClick={() => setActiveModal({ type: null })}
                      aria-label="Funga"
                      className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-500 flex items-center justify-center transition-colors shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {[
                      { code: 'PAPO20', discount: '20% OFF', desc: 'Punguzo la 20% kwenye Safari ya Teksi au Boda', tag: 'Usafiri', accent: 'bg-orange-500', soft: 'bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300' },
                      { code: 'CHAKULA5K', discount: 'TZS 5,000', desc: 'Punguzo la chakula kuanzia TZS 20,000', tag: 'Chakula', accent: 'bg-amber-500', soft: 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300' },
                      { code: 'BODABODA', discount: 'BURE', desc: 'Delivery ya bure kwa agizo la kwanza la vifurushi', tag: 'Vifurushi', accent: 'bg-blue-500', soft: 'bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300' },
                      { code: 'SUPERDISCOUNT', discount: '15% OFF', desc: 'Punguzo la 15% kwenye Supermarket na Dawa', tag: 'Manunuzi', accent: 'bg-emerald-500', soft: 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300' }
                    ].map(coupon => {
                      const isCopied = copiedCoupon === coupon.code;
                      return (
                        <div 
                          key={coupon.code}
                          className="relative overflow-hidden rounded-2xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-800/40 flex items-stretch shadow-xs"
                        >
                          <div className={`w-1.5 shrink-0 ${coupon.accent}`} />
                          <div className="flex-1 p-3 flex items-center justify-between gap-2.5 min-w-0">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-black text-[13px] text-neutral-900 dark:text-white tracking-wide">
                                  {coupon.discount}
                                </span>
                                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${coupon.soft}`}>
                                  {coupon.tag}
                                </span>
                              </div>
                              <p className="text-[11.5px] leading-snug text-neutral-600 dark:text-neutral-300">
                                {coupon.desc}
                              </p>
                              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-dashed border-orange-300 dark:border-orange-700/70 bg-white dark:bg-neutral-900">
                                <span className="font-mono font-bold text-[10.5px] text-orange-600 dark:text-orange-400 tracking-wider">
                                  {coupon.code}
                                </span>
                              </div>
                            </div>

                            <Button
                              size="sm"
                              onClick={() => copyCouponCode(coupon.code)}
                              className={`h-9 px-3 rounded-xl font-bold text-[11px] shrink-0 transition-all flex items-center gap-1 ${
                                isCopied
                                  ? 'bg-emerald-600 hover:bg-emerald-600 text-white'
                                  : 'bg-orange-600 hover:bg-orange-700 text-white'
                              }`}
                            >
                              {isCopied ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>{language === 'sw' ? 'Sawa' : 'Done'}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>{language === 'sw' ? 'Nakili' : 'Copy'}</span>
                                </>
                              )}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 3. DAILY COINS / REWARDS MODAL */}
          <AnimatePresence>
            {activeModal.type === 'daily_coins' && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={(e) => { if (e.target === e.currentTarget) setActiveModal({ type: null }); }}
                className="fixed inset-0 z-[300] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
              >
                <motion.div 
                  initial={{ scale: 0.92, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.92, opacity: 0 }}
                  className="w-full max-w-sm bg-white dark:bg-neutral-900 rounded-3xl p-5 sm:p-6 text-center space-y-4 shadow-2xl border border-neutral-200/70 dark:border-neutral-800"
                >
                  <div className="w-18 h-18 rounded-full bg-gradient-to-tr from-amber-500 to-yellow-300 mx-auto flex items-center justify-center shadow-lg text-amber-950">
                    <Coins className="w-9 h-9" />
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-lg font-black text-neutral-900 dark:text-white tracking-tight">
                      {language === 'sw' ? 'Kusanya Sarafu za Bure!' : 'Daily Free Coins!'}
                    </h3>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                      {language === 'sw' 
                        ? 'Kila siku unapofungua Papo Hapo unapata sarafu za kubadilisha na punguzo.' 
                        : 'Claim coins every day to convert into discount vouchers on rides and food.'}
                    </p>
                  </div>

                  <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-900/40 text-amber-800 dark:text-amber-200 font-bold text-xs tabular-nums">
                    {language === 'sw' ? 'Salio lako sasa:' : 'Current balance:'} <strong>{profile.points || 0} Coins</strong>
                  </div>

                  <div className="flex gap-2 pt-1">
                    <Button 
                      variant="outline"
                      onClick={() => setActiveModal({ type: null })}
                      className="flex-1 h-11 rounded-xl font-bold text-xs"
                    >
                      {language === 'sw' ? 'Funga' : 'Close'}
                    </Button>
                    <Button 
                      onClick={handleClaimDailyCoins}
                      disabled={claimingCoins}
                      className="flex-1 h-11 bg-orange-600 hover:bg-orange-700 text-white font-black rounded-xl text-xs"
                    >
                      {claimingCoins ? <Loader2 className="w-4 h-4 animate-spin" /> : '+15 Coins'}
                    </Button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 4. GAME TRIVIA MODAL (Play & Earn) */}
          <AnimatePresence>
            {activeModal.type === 'game_trivia' && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={(e) => { if (e.target === e.currentTarget) setActiveModal({ type: null }); }}
                className="fixed inset-0 z-[300] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
              >
                <motion.div 
                  initial={{ scale: 0.92, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.92, opacity: 0 }}
                  className="w-full max-w-sm bg-white dark:bg-neutral-900 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl text-center border border-neutral-200/70 dark:border-neutral-800"
                >
                  <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center mx-auto">
                    <Zap className="w-7 h-7" />
                  </div>

                  <div className="space-y-1">
                    <h3 className="font-black text-base text-neutral-900 dark:text-white">
                      {language === 'sw' ? 'Swali la Papo Hapo' : 'Papo Hapo Quick Trivia'}
                    </h3>
                    <p className="text-xs text-neutral-600 dark:text-neutral-300">
                      {language === 'sw' 
                        ? 'Jibu kwa usahihi ujishindie kuponi ya TZS 2,000!' 
                        : 'Answer correctly to win an instant TZS 2,000 coupon!'}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-neutral-50 dark:bg-neutral-800 text-left font-bold text-xs">
                    {language === 'sw' 
                      ? 'Swali: Papo Hapo Super App inakuruhusu kuagiza huduma gani?' 
                      : 'Question: Which services can you request on Papo Hapo?'}
                  </div>

                  <div className="space-y-2">
                    {[
                      { id: 1, label: language === 'sw' ? 'Teksi na Bodaboda pekee' : 'Taxi only', correct: false },
                      { id: 2, label: language === 'sw' ? 'Teksi, Chakula, Supermarket, Vifurushi & Dawa' : 'Taxi, Food, Groceries, Courier & Pharmacy', correct: true },
                      { id: 3, label: language === 'sw' ? 'Hakuna huduma' : 'None of the above', correct: false }
                    ].map(opt => (
                      <button
                        key={opt.id}
                        onClick={() => {
                          setSelectedTriviaAnswer(opt.id);
                          if (opt.correct) {
                            setTriviaWon(true);
                            toast.success("Hongera! Jibu lako ni sahihi! Tumekupa kuponi: PAPOWIN");
                          } else {
                            toast.error("Jaribu tena!");
                          }
                        }}
                        className={`w-full p-3 rounded-xl border text-xs font-bold text-left transition-all ${
                          selectedTriviaAnswer === opt.id 
                            ? (opt.correct ? 'bg-emerald-50 border-emerald-500 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-red-50 border-red-500 text-red-700')
                            : 'border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <Button 
                    onClick={() => {
                      setActiveModal({ type: null });
                      setSelectedTriviaAnswer(null);
                      setTriviaWon(false);
                    }}
                    className="w-full h-10 bg-neutral-900 text-white dark:bg-neutral-800 rounded-xl font-bold text-xs"
                  >
                    {language === 'sw' ? 'Funga' : 'Close'}
                  </Button>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 5. PRIZE LAND (Mystery Gift Box) */}
          <AnimatePresence>
            {activeModal.type === 'game_prize' && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={(e) => { if (e.target === e.currentTarget) setActiveModal({ type: null }); }}
                className="fixed inset-0 z-[300] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
              >
                <motion.div 
                  initial={{ scale: 0.92, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.92, opacity: 0 }}
                  className="w-full max-w-sm bg-white dark:bg-neutral-900 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl text-center border border-neutral-200/70 dark:border-neutral-800"
                >
                  <div className="w-15 h-15 rounded-2xl bg-red-500/10 text-red-500 flex items-center justify-center mx-auto">
                    <Gift className="w-8 h-8" />
                  </div>

                  <div className="space-y-1">
                    <h3 className="font-black text-base text-neutral-900 dark:text-white">
                      {language === 'sw' ? 'Sanduku la Zawadi' : 'Mystery Prize Box'}
                    </h3>
                    <p className="text-xs text-neutral-500">
                      {language === 'sw' 
                        ? 'Fungua sanduku la zawadi leo kupata punguzo la safari au chakula.' 
                        : 'Open your daily lucky box for instant discounts.'}
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-gradient-to-tr from-amber-500 to-orange-500 text-white shadow-md space-y-1">
                    <span className="text-[10px] uppercase font-bold tracking-widest text-amber-100">Zawadi Yako</span>
                    <p className="text-xl font-black">TZS 3,000 Vocha</p>
                    <p className="text-[11px] font-mono font-bold text-white/90">Kuponi: PRIZE3K</p>
                  </div>

                  <Button 
                    onClick={() => {
                      copyCouponCode('PRIZE3K');
                      setActiveModal({ type: null });
                    }}
                    className="w-full h-11 bg-orange-600 hover:bg-orange-700 text-white font-black rounded-xl text-xs"
                  >
                    {language === 'sw' ? 'Nakili Kuponi & Tumia' : 'Copy Coupon & Use'}
                  </Button>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 6. WALLET / SALIO BOTTOM SHEET */}
          <AnimatePresence>
            {activeModal.type === 'wallet' && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={(e) => { if (e.target === e.currentTarget) setActiveModal({ type: null }); }}
                className="fixed inset-0 z-[300] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
              >
                <motion.div 
                  initial={{ opacity: 0, y: 64 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 64 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="w-full max-w-md bg-white dark:bg-neutral-900 rounded-t-3xl sm:rounded-3xl max-h-[85vh] overflow-y-auto no-scrollbar px-4 sm:px-5 pt-2.5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:py-5 space-y-4 shadow-2xl border-t sm:border border-neutral-200/70 dark:border-neutral-800"
                >
                  <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-auto sm:hidden" />

                  <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-orange-50 dark:bg-orange-950/40 text-orange-600 flex items-center justify-center shrink-0">
                        <Wallet className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="font-black text-[15px] text-neutral-900 dark:text-white leading-tight">
                          {language === 'sw' ? 'Pochi ya Papo Hapo' : 'Papo Hapo Wallet'}
                        </h3>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          {language === 'sw' ? 'Malipo ya haraka na salama' : 'Fast & secure balance'}
                        </p>
                      </div>
                    </div>
                    <button 
                      onClick={() => setActiveModal({ type: null })}
                      aria-label="Funga"
                      className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-500 flex items-center justify-center transition-colors shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Virtual Fintech Card */}
                  <div className="relative overflow-hidden p-4 rounded-2xl bg-gradient-to-br from-neutral-950 via-neutral-900 to-neutral-800 text-white shadow-lg border border-white/10 space-y-4">
                    <div className="absolute -top-10 -right-10 w-36 h-36 rounded-full bg-orange-500/25 blur-2xl pointer-events-none" />
                    <div className="absolute -bottom-8 -left-8 w-28 h-28 rounded-full bg-amber-400/15 blur-2xl pointer-events-none" />

                    <div className="relative z-10 flex justify-between items-center">
                      <span className="text-xs font-bold tracking-wide text-white/90">Papo Hapo Card</span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-400/20 px-2 py-0.5 rounded-full">
                        <ShieldCheck className="w-3 h-3" />
                        <span>{language === 'sw' ? 'Salama' : 'Secured'}</span>
                      </span>
                    </div>

                    <div className="relative z-10">
                      <span className="text-[10px] uppercase font-bold tracking-widest text-neutral-400 block">
                        {language === 'sw' ? 'Salio Lako' : 'Available Balance'}
                      </span>
                      <p className="text-[26px] font-black tracking-tight text-amber-400 tabular-nums mt-0.5">
                        TZS {(profile.walletBalance || 0).toLocaleString()}
                      </p>
                    </div>

                    <div className="relative z-10 flex justify-between items-center text-xs pt-2.5 border-t border-white/10">
                      <span className="text-white/80 font-medium capitalize truncate pr-2">{userDisplayName}</span>
                      <span className="text-amber-300 font-bold tabular-nums inline-flex items-center gap-1 shrink-0">
                        <Coins className="w-3.5 h-3.5" />
                        {profile.points || 0} Points
                      </span>
                    </div>
                  </div>

                  {/* Top Up Channels */}
                  <div className="space-y-2">
                    <p className="text-[11px] font-black text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
                      {language === 'sw' ? 'Chagua Njia ya Kuweka Salio' : 'Select Top Up Method'}
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {([
                        { id: 'mpesa', label: 'M-Pesa', dot: 'bg-red-500' },
                        { id: 'tigo', label: 'Tigo Pesa', dot: 'bg-blue-500' },
                        { id: 'airtel', label: 'Airtel Money', dot: 'bg-rose-600' },
                      ] as const).map((provider) => {
                        const active = selectedWalletProvider === provider.id;
                        return (
                          <button
                            key={provider.id}
                            type="button"
                            onClick={() => setSelectedWalletProvider(provider.id)}
                            className={`py-2.5 px-2 rounded-xl border text-[11px] font-bold flex flex-col items-center gap-1.5 transition-all active:scale-95 ${
                              active
                                ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300 ring-1 ring-orange-500/30'
                                : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-800/40 text-neutral-700 dark:text-neutral-300 hover:border-neutral-300'
                            }`}
                          >
                            <span className={`w-2.5 h-2.5 rounded-full ${provider.dot}`} />
                            <span className="truncate w-full text-center">{provider.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <Button 
                    onClick={() => {
                      const label = selectedWalletProvider === 'mpesa' ? 'M-Pesa' : selectedWalletProvider === 'tigo' ? 'Tigo Pesa' : 'Airtel Money';
                      toast.success(language === 'sw' ? `Lango la ${label} linafunguka...` : `Opening ${label} top up...`);
                      setActiveModal({ type: null });
                      navigate('/papopay');
                    }}
                    className="w-full h-11 bg-orange-600 hover:bg-orange-700 text-white font-black rounded-xl text-xs shadow-sm"
                  >
                    {language === 'sw' ? 'Weka Salio Kwenye Pochi' : 'Top Up Wallet'}
                  </Button>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 7. HELP / CUSTOMER CARE BOTTOM SHEET */}
          <AnimatePresence>
            {activeModal.type === 'help' && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={(e) => { if (e.target === e.currentTarget) setActiveModal({ type: null }); }}
                className="fixed inset-0 z-[300] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
              >
                <motion.div 
                  initial={{ opacity: 0, y: 64 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 64 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="w-full max-w-md bg-white dark:bg-neutral-900 rounded-t-3xl sm:rounded-3xl max-h-[85vh] overflow-y-auto no-scrollbar px-4 sm:px-5 pt-2.5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:py-5 space-y-3.5 shadow-2xl border-t sm:border border-neutral-200/70 dark:border-neutral-800"
                >
                  <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-auto sm:hidden" />

                  <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-orange-50 dark:bg-orange-950/40 text-orange-600 flex items-center justify-center shrink-0">
                        <Headphones className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="font-black text-[15px] text-neutral-900 dark:text-white leading-tight">
                          {language === 'sw' ? 'Kituo cha Msaada' : 'Customer Help Center'}
                        </h3>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          {language === 'sw' ? 'Tunapatikana masaa 24/7' : 'Available 24 hours a day'}
                        </p>
                      </div>
                    </div>
                    <button 
                      onClick={() => setActiveModal({ type: null })}
                      aria-label="Funga"
                      className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-500 flex items-center justify-center transition-colors shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    <button
                      onClick={() => {
                        setActiveModal({ type: null });
                        setView('chat');
                      }}
                      className="w-full p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/50 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 flex items-center justify-between gap-3 text-left transition-colors active:scale-[0.99]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                          <MessageCircle className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="font-bold text-[13px] text-neutral-900 dark:text-white truncate">Chat ya Moja kwa Moja</p>
                            <span className="inline-flex items-center gap-1 text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/50 px-1.5 py-0.5 rounded-full shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                              24/7
                            </span>
                          </div>
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">Mhudumu anajibu ndani ya dakika chache</p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-emerald-600 shrink-0" />
                    </button>

                    <a
                      href="https://wa.me/255712345678"
                      target="_blank"
                      rel="noreferrer"
                      className="w-full p-3 rounded-2xl bg-green-50/70 dark:bg-green-950/25 border border-green-200/80 dark:border-green-800/50 hover:bg-green-50 dark:hover:bg-green-950/40 flex items-center justify-between gap-3 text-left transition-colors active:scale-[0.99]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-green-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                          <MessageSquare className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-[13px] text-neutral-900 dark:text-white truncate">Msaada wa WhatsApp</p>
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">Tuma ujumbe kwa msaada wa haraka</p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-green-600 shrink-0" />
                    </a>

                    <a
                      href="tel:+255712345678"
                      className="w-full p-3 rounded-2xl bg-blue-50/70 dark:bg-blue-950/25 border border-blue-200/80 dark:border-blue-800/50 hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center justify-between gap-3 text-left transition-colors active:scale-[0.99]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                          <Phone className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-[13px] text-neutral-900 dark:text-white truncate">Piga Simu Moja kwa Moja</p>
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate tabular-nums">0712 345 678 (Bure / Toll Free)</p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-blue-600 shrink-0" />
                    </a>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 8. WISHLIST MODAL */}
          <AnimatePresence>
            {activeModal.type === 'wishlist' && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={(e) => { if (e.target === e.currentTarget) setActiveModal({ type: null }); }}
                className="fixed inset-0 z-[300] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
              >
                <motion.div 
                  initial={{ scale: 0.92, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.92, opacity: 0 }}
                  className="w-full max-w-sm bg-white dark:bg-neutral-900 rounded-3xl p-5 sm:p-6 text-center space-y-4 shadow-2xl border border-neutral-200/70 dark:border-neutral-800"
                >
                  <div className="w-14 h-14 rounded-2xl bg-pink-500/10 text-pink-600 flex items-center justify-center mx-auto">
                    <Heart className="w-7 h-7" />
                  </div>

                  <div className="space-y-1">
                    <h3 className="font-black text-base text-neutral-900 dark:text-white">
                      {language === 'sw' ? 'Vipendwa Vyako' : 'Your Wishlist'}
                    </h3>
                    <p className="text-xs text-neutral-500">
                      {language === 'sw' 
                        ? 'Migahawa na vyakula ulivyohifadhi viko salama hapa kwa kuagiza haraka.' 
                        : 'Your saved favorite meals, drivers, and stores.'}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-800 text-xs font-bold text-neutral-600 dark:text-neutral-300">
                    Migahawa 3 &amp; Madereva 2 wamehifadhiwa
                  </div>

                  <Button 
                    onClick={() => {
                      setActiveModal({ type: null });
                      navigate('/');
                    }}
                    className="w-full h-10 bg-orange-600 hover:bg-orange-700 text-white font-black rounded-xl text-xs"
                  >
                    {language === 'sw' ? 'Agiza Sasa' : 'Browse & Order'}
                  </Button>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 9. BONUS & CASHBACK MODAL */}
          <AnimatePresence>
            {activeModal.type === 'bonus' && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={(e) => { if (e.target === e.currentTarget) setActiveModal({ type: null }); }}
                className="fixed inset-0 z-[300] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
              >
                <motion.div 
                  initial={{ scale: 0.92, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.92, opacity: 0 }}
                  className="w-full max-w-sm bg-white dark:bg-neutral-900 rounded-3xl p-5 sm:p-6 text-center space-y-4 shadow-2xl border border-neutral-200/70 dark:border-neutral-800"
                >
                  <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto">
                    <Coins className="w-7 h-7" />
                  </div>

                  <div className="space-y-1">
                    <h3 className="font-black text-base text-neutral-900 dark:text-white">
                      {language === 'sw' ? 'Bonasi & Mwaliko' : 'Bonus & Referral'}
                    </h3>
                    <p className="text-xs text-neutral-500">
                      {language === 'sw' 
                        ? 'Mwalike rafiki yako ajiunge na Papo Hapo na ujishindie TZS 2,500 kwa kila mmoja!' 
                        : 'Invite friends to Papo Hapo and earn TZS 2,500 on their first trip or order!'}
                    </p>
                  </div>

                  <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-dashed border-amber-300 dark:border-amber-800 font-mono text-sm font-black text-amber-700 dark:text-amber-300">
                    PAPO-{user?.uid?.slice(0, 6)?.toUpperCase()}
                  </div>

                  <Button 
                    onClick={() => {
                      navigator.clipboard.writeText(`Jiunge na Papo Hapo Super App kwa msimbo: PAPO-${user?.uid?.slice(0, 6)?.toUpperCase()}`);
                      toast.success("Msimbo wa mwaliko umenakiliwa!");
                      setActiveModal({ type: null });
                    }}
                    className="w-full h-11 bg-orange-600 hover:bg-orange-700 text-white font-black rounded-xl text-xs"
                  >
                    {language === 'sw' ? 'Nakili & Sambaza' : 'Copy & Share Code'}
                  </Button>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* EDIT PROFILE SUBVIEW */}
          {view === 'edit' && (
            <div className="fixed inset-0 z-[300] bg-white dark:bg-neutral-950 overflow-y-auto p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
              <div className="max-w-xl mx-auto space-y-5">
                <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-3">
                  <button 
                    onClick={() => setView('menu')}
                    className="flex items-center gap-1 text-xs font-black uppercase text-neutral-600 dark:text-neutral-300 hover:text-orange-600"
                  >
                    <ChevronLeft className="w-5 h-5" />
                    <span>Rudi</span>
                  </button>
                  <h2 className="font-black text-base text-neutral-900 dark:text-white">{language === 'sw' ? 'Badili Wasifu' : 'Edit Profile'}</h2>
                  <div className="w-6" />
                </div>

                <div className="text-center space-y-3">
                  <div className="relative inline-block">
                    <div 
                      onClick={handleImageClick}
                      className="w-24 h-24 rounded-full overflow-hidden border-4 border-orange-500 mx-auto cursor-pointer shadow-md group relative"
                    >
                      <img 
                        src={formData.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.uid}`} 
                        alt="Avatar" 
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                        <Camera className="w-6 h-6 text-white" />
                      </div>
                    </div>
                    {formData.photoURL && (
                      <button
                        onClick={handleRemovePhoto}
                        className="absolute bottom-0 right-0 w-8 h-8 bg-red-600 text-white rounded-full flex items-center justify-center border-2 border-white shadow"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-neutral-500">{language === 'sw' ? 'Bonyeza picha kubadilisha' : 'Tap photo to change'}</p>
                </div>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-500 uppercase tracking-wider">{language === 'sw' ? 'Jina Kamili' : 'Full Name'}</label>
                    <Input 
                      value={formData.displayName} 
                      onChange={e => setFormData({...formData, displayName: e.target.value})}
                      className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-500 uppercase tracking-wider">{language === 'sw' ? 'Barua Pepe' : 'Email'}</label>
                    <Input 
                      value={formData.email} 
                      disabled
                      className="h-11 rounded-xl bg-neutral-100 dark:bg-neutral-900/50 border-neutral-200 dark:border-neutral-800 text-neutral-500 cursor-not-allowed"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-500 uppercase tracking-wider">{language === 'sw' ? 'Namba ya Simu' : 'Phone Number'}</label>
                    <Input 
                      value={formData.phoneNumber} 
                      onChange={e => setFormData({...formData, phoneNumber: e.target.value})}
                      placeholder="0712 345 678"
                      className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-500 uppercase tracking-wider">{language === 'sw' ? 'Jinsia' : 'Gender'}</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, gender: 'male' })}
                        className={`h-11 rounded-xl border flex items-center justify-center gap-2 font-bold text-xs transition-all ${
                          formData.gender === 'male'
                            ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-700 dark:text-blue-300 ring-1 ring-blue-500'
                            : 'bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800'
                        }`}
                      >
                        <span>Mwanaume (Male)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, gender: 'female' })}
                        className={`h-11 rounded-xl border flex items-center justify-center gap-2 font-bold text-xs transition-all ${
                          formData.gender === 'female'
                            ? 'bg-pink-50 dark:bg-pink-950/40 border-pink-500 text-pink-700 dark:text-pink-300 ring-1 ring-pink-500'
                            : 'bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800'
                        }`}
                      >
                        <span>Mwanamke (Female)</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex gap-3 pt-3">
                  <Button 
                    variant="outline" 
                    className="flex-1 h-11 rounded-xl"
                    onClick={() => setView('menu')}
                  >
                    Ghairi
                  </Button>
                  <Button 
                    className="flex-1 h-11 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold"
                    onClick={handleSave}
                    disabled={loading}
                  >
                    {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Hifadhi Wasifu'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* PASSWORD CHANGE SUBVIEW */}
          {view === 'password' && (
            <div className="fixed inset-0 z-[300] bg-white dark:bg-neutral-950 overflow-y-auto p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
              <div className="max-w-xl mx-auto space-y-5">
                <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-3">
                  <button 
                    onClick={() => setView('menu')}
                    className="flex items-center gap-1 text-xs font-black uppercase text-neutral-600 dark:text-neutral-300 hover:text-orange-600"
                  >
                    <ChevronLeft className="w-5 h-5" />
                    <span>Rudi</span>
                  </button>
                  <h2 className="font-black text-base text-neutral-900 dark:text-white">{language === 'sw' ? 'Badili Nenosiri' : 'Change Password'}</h2>
                  <div className="w-6" />
                </div>

                <div className="space-y-4 pt-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-500 uppercase tracking-wider">{language === 'sw' ? 'Nenosiri Jipya' : 'New Password'}</label>
                    <Input 
                      type="password"
                      value={passwordData.newPassword} 
                      onChange={e => setPasswordData({...passwordData, newPassword: e.target.value})}
                      className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-500 uppercase tracking-wider">{language === 'sw' ? 'Thibitisha Nenosiri' : 'Confirm Password'}</label>
                    <Input 
                      type="password"
                      value={passwordData.confirmPassword} 
                      onChange={e => setPasswordData({...passwordData, confirmPassword: e.target.value})}
                      className="h-11 rounded-xl bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800"
                    />
                  </div>
                </div>

                <div className="flex gap-3 pt-4">
                  <Button 
                    variant="outline" 
                    className="flex-1 h-11 rounded-xl"
                    onClick={() => setView('menu')}
                  >
                    Ghairi
                  </Button>
                  <Button 
                    className="flex-1 h-11 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold"
                    onClick={handleChangePassword}
                    disabled={loading}
                  >
                    {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Hifadhi Nenosiri'}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </>,
        document.body
      )}


      {/* PapoPay Biometric Face Registration Modal */}
      <FaceRegistrationModal
        isOpen={isFaceModalOpen}
        onClose={() => setIsFaceModalOpen(false)}
        uid={user?.uid}
        initialName={profile?.displayName || profile?.fullName || user?.displayName || 'Mteja'}
        initialPhone={profile?.phoneNumber || profile?.phone || ''}
        onSuccess={() => {
          setLocalFaceEnrolled(true);
          setServerFaceEnrolled(true);
          toast.success("Hongera! Uso wako umesajiliwa kikamilifu kwenye akaunti yako.", { icon: '🎉' });
        }}
      />

    </div>
  );
}

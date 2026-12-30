import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  AtSign,
  Eye,
  EyeOff,
  ArrowRight,
  Loader2,
  AlertTriangle,
  Copy,
  Check,
  UserRoundCheck,
  Store,
  ScanFace,
  ShoppingBag,
  Banknote,
  Truck,
  ChevronRight,
  KeyRound,
  ShieldCheck,
  Wallet,
  Compass,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  FacebookAuthProvider,
  OAuthProvider,
  sendPasswordResetEmail,
  signInWithPopup,
} from 'firebase/auth';
import { useAuth } from '../../AuthContext';
import { useLanguage } from '../../LanguageContext';
import { useBusinessConfig } from '../../BusinessConfigContext';
import { isVendorSignupAllowed } from '../../lib/vendorMode';
import { auth } from '../../firebase';
import { toast } from 'sonner';
import firebaseConfig from '../../../firebase-applet-config.json';

type AuthTab = 'login' | 'signup';

export default function Login() {
  const { t, language, setLanguage } = useLanguage();
  const { config: businessConfig } = useBusinessConfig();
  const allowVendorSignup = isVendorSignupAllowed(businessConfig);
  const { signIn, login, signInGuest, user, profile, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTarget = ((location.state as { from?: string } | null)?.from) || '/';

  const [activeTab, setActiveTab] = useState<AuthTab>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<'google' | 'apple' | 'facebook' | 'guest' | null>(null);
  const [isCredentialError, setIsCredentialError] = useState(false);
  const [unauthorizedDomain, setUnauthorizedDomain] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);

  // Forgot password inline panel state
  const [showResetPanel, setShowResetPanel] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSending, setResetSending] = useState(false);

  // Interactive Swipe-to-Login slider state
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const movedDistanceRef = useRef(0);
  const maxTravelRef = useRef(0);
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [swipeCompleted, setSwipeCompleted] = useState(false);

  useEffect(() => {
    if (!authLoading && user && profile) {
      const role = String(profile.role || '').toLowerCase();
      const emailLower = String(profile.email || user.email || '').toLowerCase();
      if (redirectTarget === '/') {
        if (role === 'wakala' || role === 'agent' || emailLower.endsWith('@wakala.papo.tz')) {
          navigate('/wakala/dashboard', { replace: true });
          return;
        }
        if (role === 'merchant_pos' || role === 'merchant' || emailLower.endsWith('@merchant.papo.tz')) {
          navigate('/merchant/dashboard', { replace: true });
          return;
        }
      }
      navigate(redirectTarget, { replace: true });
    }
  }, [user, profile, authLoading, navigate, redirectTarget]);

  const performLogin = useCallback(async () => {
    if (loading) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setSwipeCompleted(false);
      setDragOffset(0);
      toast.error(
        language === 'en'
          ? 'Please enter both your email address and password.'
          : 'Tafadhali weka barua pepe na nenosiri lako kwanza.'
      );
      return;
    }

    setLoading(true);
    setIsCredentialError(false);
    try {
      await login(trimmedEmail, password);
      toast.success(t('welcome_back'));
      const lowerEmail = trimmedEmail.toLowerCase();
      const resolvedDest =
        redirectTarget === '/' && lowerEmail.endsWith('@wakala.papo.tz')
          ? '/wakala/dashboard'
          : redirectTarget === '/' && lowerEmail.endsWith('@merchant.papo.tz')
          ? '/merchant/dashboard'
          : redirectTarget;
      navigate(resolvedDest, { replace: true });
    } catch (error: unknown) {
      setSwipeCompleted(false);
      setDragOffset(0);
      const err = error as { code?: string; message?: string };
      const errorMessage = err?.message || '';
      const errorCode = err?.code || '';

      if (
        errorCode === 'auth/invalid-credential' ||
        errorMessage.includes('invalid-credential') ||
        errorMessage.includes('Invalid login credentials') ||
        errorCode === 'auth/wrong-password' ||
        errorCode === 'auth/user-not-found'
      ) {
        setIsCredentialError(true);
        toast.error(t('invalid_email_or_password'));
      } else {
        toast.error(errorMessage || t('login_failed'));
      }
    } finally {
      setLoading(false);
    }
  }, [email, password, loading, login, navigate, redirectTarget, t, language]);

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performLogin();
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = (resetEmail || email).trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      toast.error(
        language === 'en'
          ? 'Enter a valid email address to reset your password.'
          : 'Weka barua pepe sahihi ili tutume kiungo cha kubadili nenosiri.'
      );
      return;
    }
    setResetSending(true);
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      toast.success(
        language === 'en'
          ? `Password reset link sent to ${targetEmail}.`
          : `Kiungo cha kubadili nenosiri kimetumwa kwenda ${targetEmail}.`
      );
      setShowResetPanel(false);
    } catch (error: unknown) {
      const err = error as { code?: string; message?: string };
      if (err?.code === 'auth/user-not-found') {
        toast.error(
          language === 'en'
            ? 'No account found with this email.'
            : 'Hakuna akaunti iliyosajiliwa kwa barua pepe hii.'
        );
      } else {
        toast.error(err?.message || 'Imeshindwa kutuma barua pepe ya kubadili nenosiri.');
      }
    } finally {
      setResetSending(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setUnauthorizedDomain(null);
    setOauthLoading('google');
    try {
      await signIn();
    } catch (error: unknown) {
      const err = error as { code?: string; message?: string };
      const code = err?.code || '';
      const msg = err?.message || '';
      if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setUnauthorizedDomain(host);
        toast.error(
          'Kikoa hiki bado hakijaidhinishwa kwa Google Sign-In. Tumia Barua Pepe au idhinisha kikoa kwenye Firebase Console.'
        );
      } else if (code === 'auth/popup-blocked') {
        toast.error('Dirisha la Google limezuiwa na kivinjari. Ruhusu popups au ingia kwa Barua Pepe.');
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        toast.info('Umeghairi kuingia kwa Google.');
      } else {
        toast.error(msg || 'Imeshindikana kuingia kwa Google.');
      }
    } finally {
      setOauthLoading(null);
    }
  };

  const handleThirdPartyOAuth = async (providerKey: 'apple' | 'facebook') => {
    setUnauthorizedDomain(null);
    setOauthLoading(providerKey);
    try {
      const provider =
        providerKey === 'apple'
          ? new OAuthProvider('apple.com')
          : new FacebookAuthProvider();
      await signInWithPopup(auth, provider);
      toast.success(t('welcome_back'));
    } catch (error: unknown) {
      const err = error as { code?: string; message?: string };
      const code = err?.code || '';
      const label = providerKey === 'apple' ? 'Apple' : 'Facebook';
      if (code === 'auth/operation-not-allowed') {
        toast.info(
          language === 'en'
            ? `${label} sign-in is not enabled on this project yet. Please use Google or Email.`
            : `Kuingia kwa ${label} bado hakujawashwa kwenye mfumo. Tumia Google au Barua Pepe.`
        );
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setUnauthorizedDomain(host);
        toast.error(`Kikoa hiki hakijaidhinishwa kwa ${label}. Tumia Barua Pepe au Nenosiri.`);
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        toast.info(`Umeghairi kuingia kwa ${label}.`);
      } else {
        toast.info(`Tafadhali tumia Google au Barua Pepe kuingia.`);
      }
    } finally {
      setOauthLoading(null);
    }
  };

  const handleGuestAccess = async () => {
    setOauthLoading('guest');
    try {
      await signInGuest();
      toast.success(language === 'en' ? 'Signed in as Guest' : 'Umeingia kama Mgeni');
      navigate(redirectTarget, { replace: true });
    } catch {
      toast.error('Imeshindikana kuingia kama Mgeni.');
    } finally {
      setOauthLoading(null);
    }
  };

  const handleCopyDomain = async () => {
    if (!unauthorizedDomain) return;
    try {
      await navigator.clipboard.writeText(unauthorizedDomain);
      setCopiedDomain(true);
      toast.success('Domain imenakiliwa!');
      setTimeout(() => setCopiedDomain(false), 2500);
    } catch {
      toast.info(`Nakili domain hii: ${unauthorizedDomain}`);
    }
  };

  // Pointer drag / swipe + click support on the orange pill
  const computeMaxTravel = () => {
    const trackW = trackRef.current?.clientWidth || 320;
    const thumbW = thumbRef.current?.clientWidth || 44;
    return Math.max(0, trackW - thumbW - 12);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (loading || swipeCompleted) return;
    draggingRef.current = true;
    startXRef.current = e.clientX;
    movedDistanceRef.current = 0;
    maxTravelRef.current = computeMaxTravel();
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const delta = e.clientX - startXRef.current;
    movedDistanceRef.current = Math.max(movedDistanceRef.current, Math.abs(delta));
    const clamped = Math.max(0, Math.min(delta, maxTravelRef.current));
    setDragOffset(clamped);
  };

  const handlePointerEnd = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);

    const threshold = maxTravelRef.current * 0.62;
    const wasTap = movedDistanceRef.current < 8;

    if (dragOffset >= threshold || wasTap) {
      const targetTravel = computeMaxTravel();
      setDragOffset(targetTravel);
      setSwipeCompleted(true);
      if (formRef.current && !formRef.current.checkValidity()) {
        formRef.current.reportValidity();
        setTimeout(() => {
          setSwipeCompleted(false);
          setDragOffset(0);
        }, 250);
        return;
      }
      void performLogin();
    } else {
      setDragOffset(0);
    }
  };

  const registrationRoles = [
    {
      title: language === 'en' ? 'Customer Account' : 'Mteja wa Papo Hapo',
      subtitle: 'PapoPay, Chakula, Usafiri & Maduka',
      icon: ShoppingBag,
      path: '/register/customer',
      accent: 'text-orange-400 bg-orange-500/15 border-orange-500/30',
      featured: true,
    },
    {
      title: 'Wakala wa PapoPay',
      subtitle: 'Huduma za Kuweka & Kutoa Pesa (Cash-In/Out)',
      icon: Banknote,
      path: '/register/wakala',
      accent: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
      featured: false,
    },
    {
      title: 'Merchant POS',
      subtitle: 'Kaunta ya Duka, Mgahawa & Hoteli',
      icon: ScanFace,
      path: '/register/merchant',
      accent: 'text-cyan-400 bg-cyan-500/15 border-cyan-500/30',
      featured: false,
    },
    {
      title: language === 'en' ? 'Driver (Taxi & Safari)' : 'Dereva (PapoRide & Safari)',
      subtitle: 'Pata abiria na mizigo karibu nawe',
      icon: Truck,
      path: '/register/driver',
      accent: 'text-amber-300 bg-amber-400/15 border-amber-400/30',
      featured: false,
    },
    ...(allowVendorSignup
      ? [
          {
            title: language === 'en' ? 'Online Vendor' : 'Muuzaji Mtandaoni',
            subtitle: 'Fungua duka lako ndani ya PapoMall',
            icon: Store,
            path: '/register/vendor',
            accent: 'text-violet-400 bg-violet-500/15 border-violet-500/30',
            featured: false,
          },
        ]
      : []),
  ];

  const swipeLabel = loading
    ? language === 'en'
      ? 'Signing In...'
      : 'Inaingia...'
    : language === 'en'
    ? 'Swipe to Log In'
    : 'Telezesha Kuingia';

  return (
    <div
      className="h-[100dvh] w-full bg-[#111216] text-zinc-100 flex flex-col relative overflow-y-auto overflow-x-clip overscroll-none pt-safe pb-safe"
      style={{
        backgroundImage:
          'radial-gradient(640px circle at 50% 8%, rgba(253, 224, 71, 0.07), transparent 65%), radial-gradient(760px circle at 85% 90%, rgba(255, 90, 0, 0.06), transparent 60%)',
      }}
    >
      {/* Top Minimal Language Switcher */}
      <header className="w-full max-w-6xl mx-auto px-3 sm:px-8 pt-2 sm:pt-5 flex items-center justify-end z-20 shrink-0">
        <div className="flex items-center gap-1 bg-white/[0.04] border border-white/[0.08] rounded-xl p-0.5 sm:p-1 shrink-0">
          <button
            type="button"
            onClick={() => setLanguage('sw')}
            className={`min-h-[28px] sm:min-h-[34px] px-2.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
              language === 'sw'
                ? 'bg-[#ff5a00] text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            SW
          </button>
          <button
            type="button"
            onClick={() => setLanguage('en')}
            className={`min-h-[28px] sm:min-h-[34px] px-2.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
              language === 'en'
                ? 'bg-[#ff5a00] text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            EN
          </button>
        </div>
      </header>

      {/* Main Responsive Content Grid (Mobile single-column zero-scroll hero; Desktop 2-column studio layout) */}
      <main className="w-full max-w-6xl mx-auto px-3 sm:px-8 py-1.5 sm:py-6 flex-1 flex items-center justify-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-12 items-center">
          {/* Desktop Editorial Showcase Column */}
          <section className="hidden lg:flex lg:col-span-6 flex-col justify-center space-y-8 pr-6">
            <div className="inline-flex items-center gap-3 self-start bg-white px-4 py-2.5 rounded-2xl shadow-lg shadow-black/30">
              <img
                src="/brand/logo-full.png"
                alt="Papo Hapo Super App"
                className="h-11 w-auto object-contain"
              />
            </div>

            <div className="space-y-4">
              <h2 className="text-4xl xl:text-5xl font-extrabold tracking-tight text-white leading-[1.1]">
                {language === 'en' ? (
                  <>
                    One wallet, rides, and commerce —{' '}
                    <span className="text-[#fde047]">all in one flow.</span>
                  </>
                ) : (
                  <>
                    Mkoba mmoja, usafiri na biashara —{' '}
                    <span className="text-[#fde047]">papo hapo.</span>
                  </>
                )}
              </h2>
              <p className="text-base text-zinc-400 max-w-lg leading-relaxed">
                {language === 'en'
                  ? 'Access PapoPay biometric payments, book PapoRide trips, pay utility bills, or manage your Wakala and Merchant POS terminal securely.'
                  : 'Fikia malipo ya haraka ya PapoPay, agiza usafiri wa PapoRide, lipa bili za LUKU na maji, au dhibiti kituo chako cha Wakala na Merchant POS kwa usalama.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 max-w-xl">
              <div className="p-4 rounded-2xl bg-[#1b1c22] border border-white/[0.07] space-y-2">
                <div className="w-9 h-9 rounded-xl bg-amber-400/15 text-[#fde047] flex items-center justify-center">
                  <Wallet className="w-4 h-4" />
                </div>
                <p className="text-sm font-bold text-white">PapoPay Mkoba</p>
                <p className="text-xs text-zinc-400 leading-snug">
                  Tuma pesa, lipa bili na tumia uso au kiganja.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#1b1c22] border border-white/[0.07] space-y-2">
                <div className="w-9 h-9 rounded-xl bg-orange-500/15 text-orange-400 flex items-center justify-center">
                  <Compass className="w-4 h-4" />
                </div>
                <p className="text-sm font-bold text-white">Usafiri & Soko</p>
                <p className="text-xs text-zinc-400 leading-snug">
                  PapoRide, Daladala, chakula na maduka ya karibu.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#1b1c22] border border-white/[0.07] space-y-2">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <p className="text-sm font-bold text-white">Wakala & POS</p>
                <p className="text-xs text-zinc-400 leading-snug">
                  Hudumia wateja moja kwa moja kupitia kaunta.
                </p>
              </div>
            </div>
          </section>

          {/* Primary Auth Column (Faithful Dark Amber + Folder-Tab Card) */}
          <section className="lg:col-span-6 flex flex-col items-center w-full">
            <div className="w-full max-w-[420px] flex flex-col items-center">
              {/* Mobile Logo Pill */}
              <div className="lg:hidden mb-2.5 sm:mb-4 bg-white px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-2xl shadow-lg shadow-black/40">
                <img
                  src="/brand/logo-full.png"
                  alt="Papo Hapo Super App"
                  className="h-8 sm:h-10 w-auto object-contain"
                />
              </div>

              {/* Bold Header */}
              <div className="text-center space-y-0.5 sm:space-y-1.5 mb-2.5 sm:mb-5">
                <h1 className="text-[22px] sm:text-[34px] leading-tight font-extrabold tracking-tight text-white text-balance">
                  {activeTab === 'login' ? t('welcome_back') : t('sign_up')}
                </h1>
                <p className="text-xs sm:text-sm text-zinc-400 font-medium text-pretty">
                  {activeTab === 'login'
                    ? t('sign_in_subtitle')
                    : language === 'en'
                    ? 'Choose your Papo Hapo account type'
                    : 'Chagua aina ya akaunti ya kujisajili'}
                </p>
              </div>

              {/* 4 Warm Amber Circular Quick-Access Buttons */}
              <div
                className="flex items-center justify-center gap-3.5 sm:gap-5 mb-3.5 sm:mb-6"
                role="group"
                aria-label="Quick sign-in options"
              >
                {/* Google */}
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={oauthLoading !== null}
                  title={t('continue_with_google')}
                  aria-label={t('continue_with_google')}
                  className="w-11 h-11 sm:w-14 sm:h-14 rounded-full bg-[#fde047] hover:bg-[#fef08a] active:scale-95 text-[#141418] flex items-center justify-center shadow-[0_8px_20px_rgba(253,224,71,0.22)] transition-transform duration-150 disabled:opacity-60 cursor-pointer"
                >
                  {oauthLoading === 'google' ? (
                    <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin text-[#141418]" />
                  ) : (
                    <svg viewBox="0 0 24 24" className="w-4 h-4 sm:w-5 sm:h-5 fill-current" aria-hidden="true">
                      <path d="M21.8 10.23h-9.6v3.95h5.52c-.24 1.4-1.02 2.58-2.18 3.37v2.8h3.52c2.06-1.9 3.24-4.7 3.24-8.02 0-.7-.06-1.42-.18-2.1h-.32ZM12.2 22c2.95 0 5.42-.98 7.22-2.65l-3.52-2.8c-.98.66-2.23 1.05-3.7 1.05-2.84 0-5.25-1.92-6.11-4.5H2.45v2.88C4.24 19.54 7.93 22 12.2 22ZM6.09 13.1a6.06 6.06 0 0 1 0-3.88V6.34H2.45a10.01 10.01 0 0 0 0 9.64l3.64-2.88ZM12.2 6.08c1.6 0 3.04.55 4.17 1.63l3.13-3.13C17.61 2.82 15.14 2 12.2 2 7.93 2 4.24 4.46 2.45 8.02l3.64 2.88c.86-2.58 3.27-4.82 6.11-4.82Z" />
                    </svg>
                  )}
                </button>

                {/* Apple */}
                <button
                  type="button"
                  onClick={() => handleThirdPartyOAuth('apple')}
                  disabled={oauthLoading !== null}
                  title="Continue with Apple"
                  aria-label="Continue with Apple"
                  className="w-11 h-11 sm:w-14 sm:h-14 rounded-full bg-[#fde047] hover:bg-[#fef08a] active:scale-95 text-[#141418] flex items-center justify-center shadow-[0_8px_20px_rgba(253,224,71,0.22)] transition-transform duration-150 disabled:opacity-60 cursor-pointer"
                >
                  {oauthLoading === 'apple' ? (
                    <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin text-[#141418]" />
                  ) : (
                    <svg viewBox="0 0 24 24" className="w-4 h-4 sm:w-5 sm:h-5 fill-current" aria-hidden="true">
                      <path d="M16.37 12.64c-.02-2.24 1.83-3.32 1.91-3.37-1.05-1.53-2.67-1.74-3.24-1.76-1.36-.14-2.68.81-3.38.81-.7 0-1.77-.79-2.92-.77-1.49.02-2.88.87-3.64 2.21-1.57 2.71-.4 6.72 1.11 8.91.75 1.08 1.63 2.29 2.78 2.25 1.12-.05 1.55-.72 2.9-.72 1.35 0 1.74.72 2.91.69 1.21-.02 1.97-1.09 2.71-2.18.87-1.26 1.22-2.49 1.24-2.55-.03-.01-2.36-.91-2.38-3.52ZM14.15 6.08c.61-.74 1.02-1.76.91-2.79-.88.04-1.97.59-2.6 1.32-.55.64-1.05 1.69-.92 2.68.98.08 1.99-.49 2.61-1.21Z" />
                    </svg>
                  )}
                </button>

                {/* Facebook */}
                <button
                  type="button"
                  onClick={() => handleThirdPartyOAuth('facebook')}
                  disabled={oauthLoading !== null}
                  title="Continue with Facebook"
                  aria-label="Continue with Facebook"
                  className="w-11 h-11 sm:w-14 sm:h-14 rounded-full bg-[#fde047] hover:bg-[#fef08a] active:scale-95 text-[#141418] flex items-center justify-center shadow-[0_8px_20px_rgba(253,224,71,0.22)] transition-transform duration-150 disabled:opacity-60 cursor-pointer"
                >
                  {oauthLoading === 'facebook' ? (
                    <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin text-[#141418]" />
                  ) : (
                    <svg viewBox="0 0 24 24" className="w-4 h-4 sm:w-5 sm:h-5 fill-current" aria-hidden="true">
                      <path d="M13.5 21.5v-8.3h2.8l.42-3.25H13.5V7.88c0-.94.26-1.58 1.61-1.58h1.72V3.4c-.3-.04-1.32-.13-2.51-.13-2.48 0-4.18 1.51-4.18 4.29v2.39H7.33v3.25h2.81v8.3h3.36Z" />
                    </svg>
                  )}
                </button>

                {/* Guest Access */}
                <button
                  type="button"
                  onClick={handleGuestAccess}
                  disabled={oauthLoading !== null}
                  title={language === 'en' ? 'Continue as Guest' : 'Ingia kama Mgeni'}
                  aria-label={language === 'en' ? 'Continue as Guest' : 'Ingia kama Mgeni'}
                  className="w-11 h-11 sm:w-14 sm:h-14 rounded-full bg-[#fde047] hover:bg-[#fef08a] active:scale-95 text-[#141418] flex items-center justify-center shadow-[0_8px_20px_rgba(253,224,71,0.22)] transition-transform duration-150 disabled:opacity-60 cursor-pointer"
                >
                  {oauthLoading === 'guest' ? (
                    <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin text-[#141418]" />
                  ) : (
                    <UserRoundCheck className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.3]" />
                  )}
                </button>
              </div>

              {/* Signature Folder-Tab Auth Card */}
              <div className="w-full relative">
                {/* Folder Tabs Header */}
                <div className="grid grid-cols-2 h-[40px] sm:h-[50px] relative z-10 select-none">
                  {/* Left Tab: Ingia */}
                  <button
                    type="button"
                    onClick={() => setActiveTab('login')}
                    className={`relative flex items-center justify-center text-sm font-bold tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === 'login'
                        ? 'bg-[#26272e] text-white rounded-tl-[22px] rounded-tr-[20px] sm:rounded-tl-[26px] sm:rounded-tr-[24px]'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    <span>{t('sign_in')}</span>
                    {activeTab === 'login' && (
                      <svg
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        className="w-6 h-6 text-[#26272e] fill-current absolute left-full bottom-0 pointer-events-none"
                      >
                        <path d="M0 0 C0 13.255 10.745 24 24 24 L0 24 Z" />
                      </svg>
                    )}
                  </button>

                  {/* Right Tab: Jisajili */}
                  <button
                    type="button"
                    onClick={() => setActiveTab('signup')}
                    className={`relative flex items-center justify-center text-sm font-bold tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === 'signup'
                        ? 'bg-[#26272e] text-white rounded-tr-[22px] rounded-tl-[20px] sm:rounded-tr-[26px] sm:rounded-tl-[24px]'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    {activeTab === 'signup' && (
                      <svg
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        className="w-6 h-6 text-[#26272e] fill-current absolute right-full bottom-0 pointer-events-none"
                      >
                        <path d="M24 0 C24 13.255 13.255 24 0 24 L24 24 Z" />
                      </svg>
                    )}
                    <span>{t('sign_up')}</span>
                  </button>
                </div>

                {/* Folder Card Body */}
                <div
                  className={`bg-[#26272e] px-4 sm:px-7 pt-3.5 sm:pt-7 pb-3.5 sm:pb-7 shadow-[0_24px_60px_rgba(0,0,0,0.55)] transition-[border-radius] duration-200 ${
                    activeTab === 'login'
                      ? 'rounded-b-[22px] sm:rounded-b-[28px] rounded-tr-[22px] sm:rounded-tr-[28px] rounded-tl-none'
                      : 'rounded-b-[22px] sm:rounded-b-[28px] rounded-tl-[22px] sm:rounded-tl-[28px] rounded-tr-none'
                  }`}
                >
                  {activeTab === 'login' ? (
                    <form ref={formRef} onSubmit={handleFormSubmit} className="space-y-3 sm:space-y-5">
                      {/* Email Field */}
                      <div className="space-y-0.5 sm:space-y-1.5">
                        <label
                          htmlFor="login-email"
                          className="block text-[11px] sm:text-xs font-semibold text-zinc-400 tracking-wide"
                        >
                          {t('email')}
                        </label>
                        <div className="flex items-center gap-2.5 sm:gap-3 pb-1.5 sm:pb-2.5 border-b border-white/15 focus-within:border-orange-500 transition-colors">
                          <input
                            id="login-email"
                            type="email"
                            required
                            autoComplete="email"
                            placeholder="jina@papohapo.co.tz"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className="flex-1 min-w-0 bg-transparent text-white placeholder:text-zinc-500 text-base font-medium outline-none leading-tight"
                          />
                          <div
                            aria-hidden="true"
                            className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#732f14]/80 border border-orange-500/30 text-orange-400 flex items-center justify-center shrink-0"
                          >
                            <AtSign className="w-4 h-4 stroke-[2.4]" />
                          </div>
                        </div>
                      </div>

                      {/* Password Field */}
                      <div className="space-y-0.5 sm:space-y-1.5">
                        <label
                          htmlFor="login-password"
                          className="block text-[11px] sm:text-xs font-semibold text-zinc-400 tracking-wide"
                        >
                          {t('password')}
                        </label>
                        <div className="flex items-center gap-2.5 sm:gap-3 pb-1.5 sm:pb-2.5 border-b border-white/15 focus-within:border-orange-500 transition-colors">
                          <input
                            id="login-password"
                            type={showPassword ? 'text' : 'password'}
                            required
                            autoComplete="current-password"
                            placeholder="••••••••"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className="flex-1 min-w-0 bg-transparent text-white placeholder:text-zinc-500 text-base font-medium outline-none tracking-wide leading-tight"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={
                              showPassword
                                ? language === 'en'
                                  ? 'Hide password'
                                  : 'Ficha nenosiri'
                                : language === 'en'
                                ? 'Show password'
                                : 'Onyesha nenosiri'
                            }
                            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center shrink-0 cursor-pointer group"
                          >
                            <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#732f14]/80 group-hover:bg-[#8f3b19] border border-orange-500/30 text-orange-400 flex items-center justify-center transition-colors">
                              {showPassword ? (
                                <Eye className="w-4 h-4 stroke-[2.2]" />
                              ) : (
                                <EyeOff className="w-4 h-4 stroke-[2.2]" />
                              )}
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Forgot Password Trigger */}
                      <div className="flex justify-end -mt-1.5 sm:-mt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setResetEmail(email);
                            setShowResetPanel((prev) => !prev);
                          }}
                          className="min-h-[26px] sm:min-h-[34px] text-xs font-bold text-[#f97316] hover:text-orange-400 transition-colors cursor-pointer"
                        >
                          {t('forgot_password')}
                        </button>
                      </div>

                      {/* Inline Password Reset Panel */}
                      {showResetPanel && (
                        <div className="p-4 rounded-2xl bg-[#1c1d23] border border-orange-500/25 space-y-3">
                          <div className="flex items-center gap-2 text-xs font-bold text-orange-300">
                            <KeyRound className="w-4 h-4 shrink-0" />
                            <span>
                              {language === 'en'
                                ? 'Reset your password via email'
                                : 'Weka barua pepe kupokea kiungo kipya'}
                            </span>
                          </div>
                          <input
                            type="email"
                            value={resetEmail}
                            onChange={(e) => setResetEmail(e.target.value)}
                            placeholder="barua.pepe@mfano.com"
                            className="w-full h-11 px-3.5 rounded-xl bg-[#121317] border border-white/10 text-white placeholder:text-zinc-500 text-sm outline-none focus:border-orange-500"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setShowResetPanel(false)}
                              className="min-h-[40px] px-3 text-xs font-semibold text-zinc-400 hover:text-white cursor-pointer"
                            >
                              {t('cancel')}
                            </button>
                            <button
                              type="button"
                              disabled={resetSending}
                              onClick={handlePasswordReset}
                              className="min-h-[40px] px-4 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              {resetSending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              <span>
                                {language === 'en' ? 'Send Reset Link' : 'Tuma Kiungo'}
                              </span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Helpful Credential Error Hint */}
                      {isCredentialError && (
                        <div className="p-3.5 rounded-2xl bg-orange-950/50 border border-orange-500/30 space-y-1.5 text-xs text-orange-100">
                          <p className="font-bold text-orange-300">
                            Msaada wa Kuingia
                          </p>
                          <p className="leading-relaxed text-zinc-300">
                            Tumia <strong>barua pepe (Email)</strong> na nenosiri ulilojisajili nalo (si namba ya simu). Ikiwa umesahau nenosiri, gusa{' '}
                            <button
                              type="button"
                              onClick={() => {
                                setResetEmail(email);
                                setShowResetPanel(true);
                              }}
                              className="font-bold text-orange-400 underline cursor-pointer"
                            >
                              Umesahau Nenosiri?
                            </button>{' '}
                            au kama usajili wa awali haukukamilika, gusa{' '}
                            <button
                              type="button"
                              onClick={() => setActiveTab('signup')}
                              className="font-bold text-orange-400 underline cursor-pointer"
                            >
                              Jisajili
                            </button>{' '}
                            kukamilisha akaunti.
                          </p>
                        </div>
                      )}

                      {/* Authorized Domain Helper */}
                      {unauthorizedDomain && (
                        <div className="p-3.5 rounded-2xl bg-amber-950/50 border border-amber-500/35 space-y-2.5 text-xs text-amber-100">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                            <div className="space-y-1">
                              <p className="font-bold text-amber-200">
                                Google Sign-In Inahitaji Kuidhinisha Kikoa
                              </p>
                              <p className="leading-relaxed text-amber-100/80">
                                Mradi wa Firebase (<strong>{firebaseConfig.projectId}</strong>) bado haujaongeza kikoa hiki:
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 bg-[#14151a] border border-amber-500/25 rounded-xl p-2">
                            <code className="text-[11px] font-mono text-zinc-200 truncate flex-1">
                              {unauthorizedDomain}
                            </code>
                            <button
                              type="button"
                              onClick={handleCopyDomain}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#141418] font-bold text-[10px] uppercase flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              {copiedDomain ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedDomain ? 'Imenakiliwa' : 'Nakili'}</span>
                            </button>
                          </div>
                          <a
                            href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-block text-[11px] font-bold text-amber-300 hover:underline"
                          >
                            Fungua Firebase Console →
                          </a>
                        </div>
                      )}

                      {/* Hidden native submit button to guarantee Enter key submission */}
                      <button type="submit" className="hidden" aria-hidden="true" />

                      {/* Signature Swipe-or-Tap Orange Pill CTA */}
                      <div className="pt-0.5 sm:pt-1">
                        <div
                          ref={trackRef}
                          role="button"
                          tabIndex={0}
                          aria-label={swipeLabel}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              if (formRef.current && !formRef.current.checkValidity()) {
                                formRef.current.reportValidity();
                                return;
                              }
                              void performLogin();
                            }
                          }}
                          onPointerDown={handlePointerDown}
                          onPointerMove={handlePointerMove}
                          onPointerUp={handlePointerEnd}
                          onPointerCancel={handlePointerEnd}
                          className="relative w-full h-12 sm:h-14 rounded-full bg-gradient-to-r from-[#ff5100] via-[#ff5e0a] to-[#ff721c] shadow-[0_12px_30px_rgba(255,90,0,0.38)] select-none touch-none flex items-center justify-center overflow-hidden cursor-pointer active:brightness-105"
                        >
                          {/* Draggable Circular Thumb */}
                          <div
                            ref={thumbRef}
                            style={{
                              transform: `translate3d(${dragOffset}px, 0, 0)`,
                              transition: isDragging
                                ? 'none'
                                : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                            }}
                            className="absolute left-1.5 top-1.5 w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-[#fff5eb] text-[#ff5500] shadow-md flex items-center justify-center z-10 pointer-events-none"
                          >
                            {loading ? (
                              <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin" />
                            ) : (
                              <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.5]" />
                            )}
                          </div>

                          <span
                            style={{
                              opacity: isDragging
                                ? Math.max(0.2, 1 - dragOffset / 150)
                                : 1,
                            }}
                            className="text-white font-bold text-sm sm:text-base tracking-wide pl-7 sm:pl-8 pointer-events-none whitespace-nowrap"
                          >
                            {swipeLabel}
                          </span>
                        </div>
                      </div>
                    </form>
                  ) : (
                    /* Jisajili Tab: Account Type Portal Picker */
                    <div className="space-y-2 sm:space-y-3">
                      <div className="divide-y divide-white/[0.08]">
                        {registrationRoles.map((role) => (
                          <Link
                            key={role.path}
                            to={role.path}
                            className={`flex items-center gap-2.5 sm:gap-3 py-2 sm:py-2.5 px-2 -mx-2 rounded-xl transition-colors group ${
                              role.featured
                                ? 'bg-[#ff5a00]/10 hover:bg-[#ff5a00]/16'
                                : 'hover:bg-white/[0.04]'
                            }`}
                          >
                            <div
                              className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl border flex items-center justify-center shrink-0 ${role.accent}`}
                            >
                              <role.icon className="w-4 h-4 sm:w-5 sm:h-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-[13px] sm:text-sm font-bold text-white truncate">{role.title}</p>
                              <p className="text-[11px] sm:text-xs text-zinc-400 truncate mt-0.5">{role.subtitle}</p>
                            </div>
                            <ChevronRight className="w-4 h-4 text-zinc-500 group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0" />
                          </Link>
                        ))}
                      </div>

                      <p className="text-center text-xs text-zinc-400 pt-2 sm:pt-2.5 border-t border-white/[0.08]">
                        {language === 'en' ? 'Already registered?' : 'Tayari una akaunti?'}{' '}
                        <button
                          type="button"
                          onClick={() => setActiveTab('login')}
                          className="text-orange-400 font-bold hover:underline cursor-pointer"
                        >
                          {t('sign_in')}
                        </button>
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Dedicated Wakala & Merchant POS Portals below card */}
              <div className="w-full grid grid-cols-2 gap-2 sm:gap-2.5 mt-2.5 sm:mt-4">
                <Link
                  to="/wakala/login"
                  className="min-h-[40px] sm:min-h-[46px] px-2.5 sm:px-3 py-2 rounded-xl bg-[#1b2421] hover:bg-[#212e2a] border border-emerald-500/30 text-emerald-300 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <Banknote className="w-4 h-4 shrink-0" />
                  <span>Wakala Login</span>
                </Link>
                <Link
                  to="/merchant/login"
                  className="min-h-[40px] sm:min-h-[46px] px-2.5 sm:px-3 py-2 rounded-xl bg-[#192329] hover:bg-[#1f2d36] border border-cyan-500/30 text-cyan-300 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <ScanFace className="w-4 h-4 shrink-0" />
                  <span>Merchant POS</span>
                </Link>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

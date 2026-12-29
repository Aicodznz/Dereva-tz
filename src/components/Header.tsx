import React, { useState, useEffect, useRef, useMemo } from 'react';
import { MapPin, Search, ChevronDown, Sun, Moon, ShoppingCart, MessageSquare, Receipt, LogOut, Bike, Car, Bot, Bell, Globe, Edit3, MessageCircle, Box, CreditCard } from 'lucide-react';
import { useLanguage } from '../LanguageContext';
import { useTheme } from '../ThemeContext';
import { motion, AnimatePresence } from 'motion/react';
import { useHeader } from '../HeaderContext';
import { useCart } from '../CartContext';
import { useAuth } from '../AuthContext';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { db } from '../firebase';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import LocationPicker from './LocationPicker';
import WhatsAppAIAssistantModal from './common/WhatsAppAIAssistantModal';
import SuperSplatViewerModal, { ScenePreset } from './common/SuperSplatViewerModal';
import PapoCreditModal from './credit/PapoCreditModal';
import { PWAInstallButton } from './common/PWAInstallButton';
import { emitHeroMood } from '../lib/heroMascotEvents';

export default function Header() {
  const { language, setLanguage, t, isRTL } = useLanguage();
  const { theme, setTheme } = useTheme();
  const { searchQuery, setSearchQuery, location: currentAddress, setLocation: setHeaderLocation, onLocationClick } = useHeader();
  const { cartCount, setIsCartOpen } = useCart();
  const { profile, logout, updateRole, user } = useAuth();
  const routerLocation = useLocation();
  const navigate = useNavigate();
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [isChangingLanguage, setIsChangingLanguage] = useState(false);
  const [targetLangName, setTargetLangName] = useState('');
  const [unreadNotifsCount, setUnreadNotifsCount] = useState(0);
  const [isHeaderLocationPickerOpen, setIsHeaderLocationPickerOpen] = useState(false);
  const [isWhatsAppAiOpen, setIsWhatsAppAiOpen] = useState(false);
  const [isSuperSplatOpen, setIsSuperSplatOpen] = useState(false);
  const [superSplatScene, setSuperSplatScene] = useState<ScenePreset>('hotel');
  const [isPapoCreditOpen, setIsPapoCreditOpen] = useState(false);

  useEffect(() => {
    const handleOpenSuperSplat = (e: any) => {
      if (e?.detail?.scene) {
        setSuperSplatScene(e.detail.scene);
      }
      setIsSuperSplatOpen(true);
      emitHeroMood('papo_3d', 'Mandhari halisi ya 3D na Papo3D! 🌐', 0);
    };
    const handleOpenPapoCredit = () => setIsPapoCreditOpen(true);

    window.addEventListener('open_supersplat_modal', handleOpenSuperSplat);
    window.addEventListener('open_papocredit_modal', handleOpenPapoCredit);
    return () => {
      window.removeEventListener('open_supersplat_modal', handleOpenSuperSplat);
      window.removeEventListener('open_papocredit_modal', handleOpenPapoCredit);
    };
  }, []);

  useEffect(() => {
    if (!user?.uid) {
      setUnreadNotifsCount(0);
      return;
    }
    const q = query(
      collection(db, 'notifications'),
      where('userId', '==', user.uid),
      where('isRead', '==', false)
    );
    const unsub = onSnapshot(q, (snap) => {
      setUnreadNotifsCount(snap.size);
    }, (err) => {
      console.warn("Header unread notifications listener error", err);
    });
    return () => unsub();
  }, [user?.uid]);

  useEffect(() => {
    const handleLocUpdate = (e: any) => {
      if (e?.detail?.address) {
        setHeaderLocation(e.detail.address);
      }
    };
    window.addEventListener('omniserve_location_updated', handleLocUpdate);
    return () => window.removeEventListener('omniserve_location_updated', handleLocUpdate);
  }, [setHeaderLocation]);

  const getTimeGreeting = () => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return { text: t('good_morning'), emoji: '☀️' };
    if (hour >= 12 && hour < 18) return { text: t('good_afternoon'), emoji: '🌤️' };
    if (hour >= 18 && hour < 22) return { text: t('good_evening'), emoji: '🌙' };
    return { text: t('good_night'), emoji: '🌌' };
  };

  const greeting = getTimeGreeting();

  const isTaxiRoute = routerLocation.pathname === '/taxi';
  const isDashboardRoute = routerLocation.pathname === '/dashboard' || routerLocation.pathname === '/';
  const isRiderDashboard = profile?.role === 'rider' && isDashboardRoute;
  const isPartnerRoute = routerLocation.pathname === '/parcel-partner' || (isDashboardRoute && profile?.role === 'rider' && profile?.driverType === 'delivery');
  const isFullscreen = isTaxiRoute || isPartnerRoute || isRiderDashboard;

  const languages = [
    { code: 'en', label: 'English', short: 'En' },
    { code: 'sw', label: 'Kiswahili', short: 'Sw' },
    { code: 'ar', label: 'العربية', short: 'Ar' }
  ];

  const currentLang = languages.find(l => l.code === language);
  const isDashboard = routerLocation.pathname === '/' || routerLocation.pathname === '/dashboard';

  const displayAddress = useMemo(() => {
    if (currentAddress && currentAddress !== 'Papo Hapo' && currentAddress.trim().length > 0) {
      return currentAddress;
    }
    try {
      const saved = localStorage.getItem('omniserve_user_location');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.address || parsed.name) {
          return parsed.address || parsed.name;
        }
      }
    } catch {}
    return 'Chagua Eneo Lako';
  }, [currentAddress]);

  const { primaryLocation, secondaryLocation } = useMemo(() => {
    const clean = displayAddress.replace(/^Karibu na\s+/i, '').trim();
    const parts = clean.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      return {
        primaryLocation: parts[0],
        secondaryLocation: parts.slice(1, 3).join(', '),
      };
    }
    return { primaryLocation: clean, secondaryLocation: '' };
  }, [displayAddress]);

  const handleOpenLocationEdit = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsHeaderLocationPickerOpen(true);
  };

  const handleHeaderLocationSelect = (newLoc: { address: string; lat: number; lng: number }) => {
    try {
      localStorage.setItem('omniserve_user_location', JSON.stringify(newLoc));
      localStorage.setItem('omniserve_location_verified', 'true');
      setHeaderLocation(newLoc.address);
      window.dispatchEvent(new CustomEvent('omniserve_location_updated', { detail: newLoc }));
    } catch (e) {
      console.error(e);
    }
    setIsHeaderLocationPickerOpen(false);
  };

  return (
    <>
      <nav
        className="sticky top-0 z-[150] bg-[#f6f7f9]/95 dark:bg-[#0a0a0f]/95 backdrop-blur-md border-b border-neutral-200/70 dark:border-white/5"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        {/* MOBILE: Clean single-row brand logo + location + actions header */}
        <div className="sm:hidden flex items-center justify-between gap-2 h-14 px-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Link
              to="/"
              className="w-9 h-9 flex items-center justify-center shrink-0 active:scale-95 transition-transform"
              aria-label="Papo Hapo"
              title="Papo Hapo"
            >
              <img
                src="/brand/app-icon.png?v=2"
                alt="Papo Hapo"
                className="w-full h-full object-contain drop-shadow-[0_1px_2px_rgba(0,0,0,0.12)]"
              />
            </Link>

            <div className="w-px h-6 bg-neutral-200 dark:bg-white/10 shrink-0" />

            <button
              type="button"
              onClick={handleOpenLocationEdit}
              className="flex flex-col items-start min-w-0 flex-1 text-left active:opacity-75 transition-opacity touch-manipulation cursor-pointer"
              title={displayAddress}
            >
              <div className="flex items-center gap-1 min-w-0 max-w-full">
                <MapPin className="w-3.5 h-3.5 text-orange-600 shrink-0" strokeWidth={2.4} />
                <span className="text-[14px] font-bold text-neutral-900 dark:text-white truncate leading-tight">
                  {primaryLocation}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
              </div>
              {secondaryLocation && (
                <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 truncate max-w-full pl-[18px] leading-tight mt-0.5">
                  {secondaryLocation}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-neutral-200/60 dark:hover:bg-white/10 text-neutral-700 dark:text-neutral-300 transition-colors cursor-pointer"
              aria-label="Badili Mandhari"
            >
              {theme === 'dark' ? <Moon className="w-[18px] h-[18px]" /> : <Sun className="w-[18px] h-[18px]" />}
            </button>

            <Link
              to="/notifications"
              className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-neutral-200/60 dark:hover:bg-white/10 text-neutral-700 dark:text-neutral-300 transition-colors relative"
              aria-label="Arifa"
            >
              <Bell className="w-[18px] h-[18px]" />
              {unreadNotifsCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-orange-600 text-white text-[9px] font-bold tabular-nums flex items-center justify-center rounded-full border-2 border-[#f6f7f9] dark:border-[#0a0a0f]">
                  {unreadNotifsCount > 9 ? '9+' : unreadNotifsCount}
                </span>
              )}
            </Link>

            {routerLocation.pathname.startsWith('/vendor/') && (
              <button
                type="button"
                onClick={() => setIsCartOpen(true)}
                className="w-9 h-9 flex items-center justify-center rounded-full bg-orange-600 text-white relative shrink-0"
                aria-label="Kikapu"
              >
                <ShoppingCart className="w-[17px] h-[17px]" />
                {cartCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-neutral-900 text-white text-[9px] font-bold rounded-full flex items-center justify-center">
                    {cartCount}
                  </span>
                )}
              </button>
            )}

            {user ? (
              <Link
                to="/profile"
                className="w-9 h-9 rounded-full overflow-hidden border border-neutral-200 dark:border-white/15 bg-orange-600 shrink-0 flex items-center justify-center"
                aria-label="Wasifu"
              >
                <img
                  key={profile?.photoURL || user?.uid}
                  src={profile?.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.uid}`}
                  alt="Avatar"
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.uid}`;
                  }}
                />
              </Link>
            ) : (
              <Link
                to="/login"
                className="h-9 px-3.5 rounded-full bg-orange-600 hover:bg-orange-700 text-white font-semibold text-xs flex items-center justify-center whitespace-nowrap shrink-0"
              >
                Ingia
              </Link>
            )}
          </div>
        </div>

        {/* DESKTOP / TABLET: Clean balanced brand + location + actions */}
        <div className={`${isFullscreen ? 'w-full px-4 md:px-6' : 'max-w-[2400px] mx-auto px-4 md:px-6'} hidden sm:flex h-16 items-center justify-between gap-3 w-full`}>
          {/* Left: Brand & Location */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <Link to="/" className="flex items-center gap-2.5 shrink-0 group" title="Papo Hapo">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                <img
                  src="/brand/app-icon.png?v=2"
                  alt="Papo Hapo"
                  className="w-full h-full object-contain"
                />
              </div>
              <span className="font-bold text-lg tracking-tight text-neutral-900 dark:text-white whitespace-nowrap group-hover:text-orange-600 transition-colors">
                Papo Hapo
              </span>
            </Link>

            <div className="w-px h-6 bg-neutral-200 dark:bg-white/10 shrink-0" />

            <button
              type="button"
              onClick={handleOpenLocationEdit}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl hover:bg-neutral-200/60 dark:hover:bg-white/10 transition-colors text-left cursor-pointer max-w-[280px] md:max-w-[340px]"
              title={displayAddress}
            >
              <MapPin className="w-4 h-4 text-orange-600 shrink-0" />
              <span className="text-sm font-medium text-neutral-800 dark:text-neutral-200 truncate">
                {primaryLocation}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
            </button>
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
            <div className="relative shrink-0">
              <button
                onClick={() => setShowLangMenu(!showLangMenu)}
                className="flex items-center gap-1 h-9 px-2.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-white/10 hover:border-orange-500/60 transition-colors font-semibold text-xs text-neutral-800 dark:text-neutral-200 whitespace-nowrap shrink-0 cursor-pointer"
                title="Chagua Lugha"
              >
                <Globe className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                <span>{currentLang?.short}</span>
                <ChevronDown className={`w-3 h-3 text-neutral-400 transition-transform shrink-0 ${showLangMenu ? 'rotate-180' : ''}`} />
              </button>

              <AnimatePresence>
                {showLangMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    className={`absolute ${isRTL ? 'left-0' : 'right-0'} mt-2 w-44 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-xl overflow-hidden p-1.5 z-[200]`}
                  >
                    {languages.map((lang) => (
                      <button
                        key={lang.code}
                        onClick={() => {
                          setTargetLangName(lang.label);
                          setIsChangingLanguage(true);
                          setLanguage(lang.code as any);
                          setShowLangMenu(false);
                          setTimeout(() => setIsChangingLanguage(false), 600);
                        }}
                        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm transition-colors cursor-pointer ${
                          language === lang.code
                            ? 'bg-orange-600 text-white font-semibold'
                            : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                        }`}
                      >
                        <span>{lang.label}</span>
                        {language === lang.code && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <PWAInstallButton variant="light" compact />

            <button
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-neutral-200/60 dark:hover:bg-white/10 text-neutral-700 dark:text-neutral-300 transition-colors shrink-0 cursor-pointer"
              title="Badili Mandhari"
            >
              {theme === 'dark' ? <Moon className="w-4 h-4 text-blue-400" /> : <Sun className="w-4 h-4 text-orange-500" />}
            </button>

            <Link
              to="/notifications"
              className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-neutral-200/60 dark:hover:bg-white/10 text-neutral-700 dark:text-neutral-300 transition-colors relative shrink-0"
              title="Arifa"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifsCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-orange-600 text-white text-[9px] font-bold tabular-nums flex items-center justify-center rounded-full border-2 border-[#f6f7f9] dark:border-[#0a0a0f]">
                  {unreadNotifsCount > 9 ? '9+' : unreadNotifsCount}
                </span>
              )}
            </Link>

            <button
              onClick={() => setIsCartOpen(true)}
              className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-neutral-200/60 dark:hover:bg-white/10 text-neutral-700 dark:text-neutral-300 transition-colors relative shrink-0 cursor-pointer"
              title="Kikapu"
            >
              <ShoppingCart className="w-4 h-4" />
              {cartCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-orange-600 text-white text-[9px] font-bold tabular-nums flex items-center justify-center rounded-full border-2 border-[#f6f7f9] dark:border-[#0a0a0f]">
                  {cartCount}
                </span>
              )}
            </button>

            <button
              onClick={() => {
                setSuperSplatScene('hotel');
                setIsSuperSplatOpen(true);
              }}
              className="hidden lg:flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-white/10 hover:border-purple-500/40 text-neutral-800 dark:text-neutral-200 font-semibold text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              title="Papo3D Virtual Tour"
            >
              <Box className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
              <span>3D Tour</span>
            </button>

            <button
              onClick={() => setIsWhatsAppAiOpen(true)}
              className="hidden lg:flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-white/10 hover:border-emerald-500/40 text-neutral-800 dark:text-neutral-200 font-semibold text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              title="WhatsApp AI"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#00A884]" />
              <span>WhatsApp</span>
            </button>

            <Link
              to="/my-orders"
              className="hidden md:flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-white/10 hover:border-orange-500/40 text-neutral-800 dark:text-neutral-200 font-semibold text-xs whitespace-nowrap shrink-0 transition-colors"
              title="Oda Zangu"
            >
              <Receipt className="w-3.5 h-3.5 text-orange-600" />
              <span>Oda Zangu</span>
            </Link>

            <button
              onClick={() => setIsPapoCreditOpen(true)}
              className="hidden xl:flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-white/10 hover:border-emerald-500/40 text-neutral-800 dark:text-neutral-200 font-semibold text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              title="PapoCredit"
            >
              <CreditCard className="w-3.5 h-3.5 text-emerald-600" />
              <span>PapoCredit</span>
            </button>

            {user ? (
              <div className="flex items-center gap-2 shrink-0 pl-1">
                {(profile?.role === 'rider' || (profile?.role as string) === 'driver' || profile?.driverType || profile?.licensePlate) && (
                  <button
                    onClick={async () => {
                      if (profile?.role !== 'rider' && profile?.role !== 'driver') {
                        await updateRole('rider');
                      }
                      navigate('/');
                    }}
                    className="flex items-center gap-1.5 h-9 px-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    title={t('driver_mode')}
                  >
                    <Bike className="w-3.5 h-3.5" />
                    <span className="hidden lg:inline">{t('driver_mode')}</span>
                  </button>
                )}

                <Link to="/profile" className="w-9 h-9 rounded-full overflow-hidden border border-neutral-200 dark:border-white/15 hover:border-orange-500 transition-colors shrink-0">
                  <img
                    key={profile?.photoURL || user?.uid}
                    src={profile?.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.uid}`}
                    alt="Avatar"
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.uid}`;
                    }}
                  />
                </Link>

                <button
                  onClick={logout}
                  className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-red-50 dark:hover:bg-red-950/30 text-neutral-400 hover:text-red-500 transition-colors shrink-0 cursor-pointer"
                  title="Logout"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <Link
                to="/login"
                className="h-9 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold text-xs flex items-center justify-center whitespace-nowrap shrink-0 transition-colors"
              >
                Ingia
              </Link>
            )}
          </div>
        </div>

      {/* Dynamic Screen Language Change Overlay */}
      <AnimatePresence>
        {isChangingLanguage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[99999] bg-[#0A0C14]/90 backdrop-blur-xl flex flex-col items-center justify-center text-center pointer-events-auto"
          >
            <motion.div
              initial={{ scale: 0.8, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.8, y: 20 }}
              className="space-y-4"
            >
              <div className="w-16 h-16 bg-orange-600/10 border border-orange-500/20 rounded-full flex items-center justify-center mx-auto text-3xl animate-bounce">
                🌐
              </div>
              <div>
                <h4 className="text-xl font-black text-white uppercase tracking-tight italic">
                  {targetLangName === 'English' ? 'Switching Language...' : 'Inabadilisha Lugha...'}
                </h4>
                <p className="text-sm text-orange-600 font-bold uppercase tracking-widest mt-1">
                  {targetLangName === 'English' ? 'Setting to English En' : 'Inaweka Kiswahili Sw'}
                </p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Location Picker Modal from Header */}
      {isHeaderLocationPickerOpen && (
        <LocationPicker
          isOpen={isHeaderLocationPickerOpen}
          onClose={() => setIsHeaderLocationPickerOpen(false)}
          onSelect={handleHeaderLocationSelect}
          zIndex="z-[99999]"
        />
      )}
      </nav>

      {/* WhatsApp AI Assistant Modal - Top Level Outside Nav Context */}
      <WhatsAppAIAssistantModal
        isOpen={isWhatsAppAiOpen}
        onClose={() => setIsWhatsAppAiOpen(false)}
      />

      {/* SuperSplat 3D Gaussian Splatting & Virtual Tour Modal */}
      <SuperSplatViewerModal
        isOpen={isSuperSplatOpen}
        onClose={() => {
          setIsSuperSplatOpen(false);
          emitHeroMood('idle');
        }}
        initialScene={superSplatScene}
      />

      {/* PapoCredit Ecosystem Modal - One Credit. All Services */}
      <PapoCreditModal
        isOpen={isPapoCreditOpen}
        onClose={() => setIsPapoCreditOpen(false)}
      />
    </>
  );
}

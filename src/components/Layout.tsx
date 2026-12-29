import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useAuth } from '../AuthContext';
import { useCart } from '../CartContext';
import { Button } from '@/components/ui/button';
import { 
  LogOut, User, LayoutDashboard, ShoppingBag, Truck, 
  ShieldCheck, Tag, Receipt, Home, ShoppingCart, 
  MessageSquare, X, Minus, Trash2, Plus, ChevronRight
} from 'lucide-react';
import { Link, useLocation, useNavigate, Outlet } from 'react-router-dom';
import { toast } from 'sonner';
import { motion, AnimatePresence } from 'motion/react';
import Header from './Header';
import { useLanguage } from '../LanguageContext';
import { useTheme } from '../ThemeContext';
import { useBusinessConfig } from '../BusinessConfigContext';
import { resolveVendorModeState } from '../lib/vendorMode';
import { lazyWithRetry } from '../lib/lazyWithRetry';
import ErrorBoundary from './ErrorBoundary';

const MayaAIChat = lazyWithRetry(() => import('./MayaAIChat'));

export default function Layout({ children }: { children?: React.ReactNode }) {
  const { profile, logout, signIn, user } = useAuth();
  const { cartCount, cartItems, totalAmount, removeItem, addItem, clearCart, isCartOpen, setIsCartOpen } = useCart();
  const { config: businessConfig } = useBusinessConfig();
  const vendorModeState = resolveVendorModeState(businessConfig);
  const { resolvedTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const { isRTL, t } = useLanguage();

  const [badgeAnimateKey, setBadgeAnimateKey] = useState(0);

  useEffect(() => {
    const handleCartAdded = () => {
      setBadgeAnimateKey(prev => prev + 1);
    };
    window.addEventListener('cart-item-added', handleCartAdded);
    return () => window.removeEventListener('cart-item-added', handleCartAdded);
  }, []);

  const isTaxiRoute = location.pathname === '/taxi';
  const isCarRentalRoute = location.pathname === '/car-rental';
  const isDashboardRoute = location.pathname === '/dashboard' || location.pathname === '/';
  const isDriverUser = profile?.role === 'rider' || profile?.role === 'driver' || !!profile?.driverType || !!profile?.licensePlate;
  const isRiderDashboard = isDriverUser && isDashboardRoute;
  const isPartnerRoute = location.pathname === '/parcel-partner' || (isDashboardRoute && isDriverUser && profile?.driverType === 'delivery');
  const isAdminShellRoute = location.pathname.startsWith('/admin') || (profile?.role === 'admin' && isDashboardRoute);
  const isFullscreen = isTaxiRoute || isPartnerRoute || isRiderDashboard;
  const isLockedShell = isFullscreen || isAdminShellRoute;
  const isVendorOrAdmin = profile?.role === 'vendor' || profile?.role === 'admin';
  const isDaladalaRoute = location.pathname === '/daladala' || location.pathname.startsWith('/daladala') || location.pathname === '/service/daladala';
  const isProductDetailRoute = location.pathname.startsWith('/product/') || location.pathname.startsWith('/product');
  const isPapoPayRoute = location.pathname === '/papopay' || location.pathname.startsWith('/papopay') || location.pathname === '/pay';
  const hideBottomNav = isLockedShell || isCarRentalRoute || isDaladalaRoute || isProductDetailRoute || isDriverUser || isVendorOrAdmin || isPapoPayRoute;
  const isFullWidthPage = location.pathname.startsWith('/vendor/') || location.pathname.startsWith('/service/') || isLockedShell || isCarRentalRoute || isDaladalaRoute || isPapoPayRoute;
  const isDarkBackgroundRoute = (isFullscreen || isCarRentalRoute) && resolvedTheme !== 'light';

  // Lock body scroll whenever driver dashboard or fullscreen map is active
  useEffect(() => {
    if (isFullscreen) {
      document.body.classList.add('driver-active');
      document.documentElement.classList.add('driver-active');
    } else {
      document.body.classList.remove('driver-active');
      document.documentElement.classList.remove('driver-active');
    }
    return () => {
      document.body.classList.remove('driver-active');
      document.documentElement.classList.remove('driver-active');
    };
  }, [isFullscreen]);

  // Keep bottom navigation grounded on mobile so mascot stays docked flush with zero floating gap
  const isNavVisible = true;

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('papo-bottom-nav-visibility', {
        detail: { visible: !hideBottomNav && isNavVisible },
      })
    );
  }, [hideBottomNav, isNavVisible, location.pathname]);

  return (
    <div className={`${isLockedShell ? 'h-screen h-[100dvh] w-full overflow-hidden fixed inset-0 overscroll-none' : 'min-h-screen overflow-x-clip'} ${isDarkBackgroundRoute ? 'bg-[#0a0a0f] text-white animate-fade-in' : 'bg-[#f6f7f9] dark:bg-[#0a0a0f] text-neutral-900 dark:text-[#f0eeff]'} flex flex-col font-sans selection:bg-orange-100 dark:selection:bg-orange-900/30 selection:text-orange-900 ${isRTL ? 'font-arabic' : ''}`}>
      {!isVendorOrAdmin && !isDriverUser && !isLockedShell && !isCarRentalRoute && !isDaladalaRoute && <Header />}

      <main className={`flex-1 min-h-0 ${isLockedShell ? 'h-full w-full overflow-hidden overscroll-none p-0' : `max-w-[2400px] mx-auto w-full ${isFullWidthPage ? 'px-0 pt-0' : 'px-2 sm:px-4 md:px-6 pt-1.5 md:pt-4 pb-[calc(62px+0.75rem+env(safe-area-inset-bottom,0px))] md:pb-16'} relative z-10`}`}>
        <ErrorBoundary
          variant="inline"
          resetKey={location.pathname}
          sectionLabel="ukurasa huu"
          onNavigateHome={() => navigate('/')}
        >
          {children || <Outlet />}
        </ErrorBoundary>
      </main>

      {/* Anchored Full-Width Mobile Bottom Navigation */}
      {!hideBottomNav && (
        <nav
          data-mobile-bottom-nav="true"
          className="md:hidden fixed bottom-0 left-0 right-0 z-[160] bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md border-t border-neutral-200/80 dark:border-white/10 shadow-[0_-4px_20px_rgba(0,0,0,0.04)] touch-manipulation"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <div className="grid grid-cols-5 h-[62px] px-1">
            <Link
              to="/"
              className={`relative flex flex-col items-center justify-center gap-1 transition-colors active:scale-95 ${location.pathname === '/' || location.pathname === '/dashboard' ? 'text-orange-600 dark:text-orange-500' : 'text-neutral-500 dark:text-neutral-400'}`}
            >
              {(location.pathname === '/' || location.pathname === '/dashboard') && (
                <motion.div layoutId="nav-active" className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2.5px] bg-orange-600 rounded-b-full" />
              )}
              <Home className="w-[21px] h-[21px]" strokeWidth={location.pathname === '/' || location.pathname === '/dashboard' ? 2.4 : 1.9} />
              <span className="text-[10px] font-semibold leading-none whitespace-nowrap">Mwanzo</span>
            </Link>

            <Link
              to="/my-orders"
              className={`relative flex flex-col items-center justify-center gap-1 transition-colors active:scale-95 ${location.pathname === '/my-orders' ? 'text-orange-600 dark:text-orange-500' : 'text-neutral-500 dark:text-neutral-400'}`}
            >
              {location.pathname === '/my-orders' && (
                <motion.div layoutId="nav-active" className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2.5px] bg-orange-600 rounded-b-full" />
              )}
              <Receipt className="w-[21px] h-[21px]" strokeWidth={location.pathname === '/my-orders' ? 2.4 : 1.9} />
              <span className="text-[10px] font-semibold leading-none whitespace-nowrap">Oda</span>
            </Link>

            <button
              type="button"
              onClick={() => setIsCartOpen(true)}
              className={`relative flex flex-col items-center justify-center gap-1 transition-colors active:scale-95 cursor-pointer ${isCartOpen ? 'text-orange-600 dark:text-orange-500' : 'text-neutral-500 dark:text-neutral-400'}`}
            >
              <div className="relative">
                <ShoppingCart className="w-[21px] h-[21px]" strokeWidth={isCartOpen ? 2.4 : 1.9} />
                {cartCount > 0 && (
                  <motion.span
                    key={`nav-badge-${badgeAnimateKey}`}
                    initial={{ scale: 0.6 }}
                    animate={{ scale: 1 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                    className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 bg-orange-600 text-white text-[9px] font-bold tabular-nums flex items-center justify-center rounded-full border-2 border-white dark:border-neutral-950"
                  >
                    {cartCount > 9 ? '9+' : cartCount}
                  </motion.span>
                )}
              </div>
              <span className="text-[10px] font-semibold leading-none whitespace-nowrap">Kikapu</span>
            </button>

            <Link
              to="/chat"
              className={`relative flex flex-col items-center justify-center gap-1 transition-colors active:scale-95 ${location.pathname === '/chat' ? 'text-orange-600 dark:text-orange-500' : 'text-neutral-500 dark:text-neutral-400'}`}
            >
              {location.pathname === '/chat' && (
                <motion.div layoutId="nav-active" className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2.5px] bg-orange-600 rounded-b-full" />
              )}
              <MessageSquare className="w-[21px] h-[21px]" strokeWidth={location.pathname === '/chat' ? 2.4 : 1.9} />
              <span className="text-[10px] font-semibold leading-none whitespace-nowrap">Chat</span>
            </Link>

            <Link
              to="/profile"
              className={`relative flex flex-col items-center justify-center gap-1 transition-colors active:scale-95 ${location.pathname === '/profile' ? 'text-orange-600 dark:text-orange-500' : 'text-neutral-500 dark:text-neutral-400'}`}
            >
              {location.pathname === '/profile' && (
                <motion.div layoutId="nav-active" className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2.5px] bg-orange-600 rounded-b-full" />
              )}
              <User className="w-[21px] h-[21px]" strokeWidth={location.pathname === '/profile' ? 2.4 : 1.9} />
              <span className="text-[10px] font-semibold leading-none whitespace-nowrap">Wasifu</span>
            </Link>
          </div>
        </nav>
      )}

      {/* Floating Cart Button (Desktop only - mobile uses bottom nav cart tab) */}
      <AnimatePresence>
        {cartCount > 0 && !isCartOpen && (
          <motion.button
            initial={{ scale: 0, y: 100 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0, y: 100 }}
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.94 }}
            onClick={() => setIsCartOpen(true)}
            className="hidden md:flex fixed bottom-8 right-6 z-[160] w-14 h-14 bg-neutral-900 dark:bg-orange-600 text-white rounded-2xl items-center justify-center shadow-xl border border-white/15 group cursor-pointer"
          >
            <motion.div
              key={`float-badge-${badgeAnimateKey}`}
              animate={{ scale: [1, 1.25, 1] }}
              transition={{ duration: 0.3 }}
              className="relative"
            >
              <ShoppingCart className="w-6 h-6" />
              <span className="absolute -top-2.5 -right-2.5 min-w-[20px] h-5 px-1 bg-orange-600 dark:bg-white dark:text-orange-600 text-white text-[10px] font-bold tabular-nums flex items-center justify-center rounded-full border-2 border-neutral-900 dark:border-orange-600">
                {cartCount}
              </span>
            </motion.div>
          </motion.button>
        )}
      </AnimatePresence>


      {/* Cart Drawer / Side Panel */}
      <AnimatePresence>
        {isCartOpen && (
          <>
            {/* Backdrop */}
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsCartOpen(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[200]"
            />
            {/* Drawer */}
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed top-0 right-0 h-full w-full max-w-md bg-white dark:bg-neutral-900 z-[201] shadow-2xl flex flex-col border-l border-neutral-100 dark:border-neutral-800 transition-colors"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <div>
                  <h2 className="text-2xl font-black text-neutral-900 dark:text-white flex items-center gap-2">
                    Kikapu <span className="bg-orange-100 text-orange-600 px-3 py-1 rounded-full text-sm">{cartCount}</span>
                  </h2>
                  <Link 
                    to="/checkout" 
                    onClick={() => setIsCartOpen(false)}
                    className="text-xs text-neutral-400 font-bold uppercase tracking-widest mt-1 hover:text-orange-600 transition-colors flex items-center gap-1 group"
                  >
                    Hakikisha oda yako kabla ya kuagiza
                    <ChevronRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                  </Link>
                </div>
                  <button 
                    onClick={() => setIsCartOpen(false)}
                    className="w-12 h-12 bg-neutral-100 dark:bg-neutral-800 rounded-full flex items-center justify-center text-neutral-900 dark:text-white hover:bg-orange-600 hover:text-white transition-all transform active:scale-90"
                  >
                  <X className="w-6 h-6" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-6 no-scrollbar">
                {cartItems.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center">
                    <div className="w-32 h-32 bg-neutral-50 dark:bg-neutral-800 rounded-full flex items-center justify-center mb-6">
                      <ShoppingBag className="w-16 h-16 text-neutral-200" />
                    </div>
                    <h3 className="text-xl font-black text-neutral-900 dark:text-white">Kikapu chako ni tupu</h3>
                    <p className="text-neutral-400 text-sm mt-2 max-w-[200px]">Ongeza bidhaa unazopenda sasa ili ufurahie huduma zetu.</p>
                    <Button 
                      onClick={() => setIsCartOpen(false)} 
                      className="mt-8 bg-orange-600 hover:bg-orange-700 text-white rounded-2xl h-14 px-8 font-black uppercase tracking-widest shadow-xl shadow-orange-600/30"
                    >
                      Anza Ununuzi
                    </Button>
                  </div>
                ) : (() => {
                  const uniqueVendorIds = Array.from(
                    new Set(cartItems.map((it) => String(it.vendorId || 'unknown')))
                  );
                  const showStoreGrouping = !vendorModeState.isSingleVendor;
                  const grouped = showStoreGrouping
                    ? uniqueVendorIds.map((vid) => {
                        const items = cartItems.filter((it) => String(it.vendorId || 'unknown') === vid);
                        const first = items[0];
                        const isFlagship =
                          Boolean(vendorModeState.activePrimaryVendorId) &&
                          vid === vendorModeState.activePrimaryVendorId;
                        const label =
                          first?.vendorName ||
                          (isFlagship ? vendorModeState.hybrid.officialBadgeText : 'Duka la Mshirika');
                        return { vid, items, isFlagship, label };
                      })
                    : [{ vid: 'single', items: cartItems, isFlagship: true, label: '' }];

                  return (
                    <div className="space-y-6">
                      {showStoreGrouping && uniqueVendorIds.length > 1 && (
                        <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200 text-[11px] font-semibold leading-snug">
                          Umechagua bidhaa kutoka maduka <strong>{uniqueVendorIds.length}</strong> tofauti. Ada na muda wa usafirishaji vitategemea kila duka.
                        </div>
                      )}
                      {grouped.map((group) => (
                        <div key={group.vid} className="space-y-4">
                          {showStoreGrouping && (
                            <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-1.5">
                              <span className="text-[11px] font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-200 truncate">
                                {group.label}
                              </span>
                              {vendorModeState.isHybrid && (
                                <span
                                  className={`text-[9px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${
                                    group.isFlagship
                                      ? 'bg-indigo-600 text-white'
                                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-300'
                                  }`}
                                >
                                  {group.isFlagship ? vendorModeState.hybrid.officialBadgeText : 'Mshirika'}
                                </span>
                              )}
                            </div>
                          )}
                          {group.items.map((item, idx) => (
                            <div key={`${item.id}-${idx}`} className="flex gap-4 group">
                              <div className="w-24 h-24 bg-neutral-100 dark:bg-neutral-800 rounded-2xl overflow-hidden shadow-sm relative shrink-0">
                                <img 
                                  src={item.imageUrl || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=400&q=80'} 
                                  alt={item.name} 
                                  className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                                  referrerPolicy="no-referrer"
                                />
                              </div>
                              <div className="flex-1 flex flex-col justify-between py-1">
                                <div>
                                  <div className="flex justify-between items-start">
                                    <h4 className="font-black text-neutral-900 dark:text-white text-sm uppercase leading-tight line-clamp-1">{item.name}</h4>
                                    <button 
                                      onClick={() => removeItem(item.id!, (item as any).variation, (item as any).addons)}
                                      className="text-neutral-300 hover:text-red-500 transition-colors p-1"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                  {(item as any).variation && (
                                    <p className="text-[10px] text-neutral-400 font-bold uppercase mt-0.5">Size: {(item as any).variation}</p>
                                  )}
                                  {(item as any).addons && (item as any).addons.length > 0 && (
                                    <p className="text-[10px] text-neutral-400 font-bold uppercase line-clamp-1">Addons: {(item as any).addons.join(', ')}</p>
                                  )}
                                  <p className="text-xs text-orange-600 font-black mt-1">TZS {item.price.toLocaleString()}</p>
                                </div>
                                <div className="flex items-center justify-between mt-2">
                                  <div className="flex items-center bg-neutral-100 dark:bg-neutral-800 rounded-xl p-1 gap-3 transition-colors">
                                    <button 
                                      onClick={() => removeItem(item.id!, (item as any).variation, (item as any).addons)}
                                      className="w-8 h-8 bg-white dark:bg-neutral-700 rounded-lg flex items-center justify-center text-neutral-900 dark:text-white hover:bg-orange-600 hover:text-white transition-all shadow-sm"
                                    >
                                      <Minus className="w-4 h-4" />
                                    </button>
                                    <span className="font-black text-sm w-4 text-center text-neutral-900 dark:text-white">{item.quantity}</span>
                                    <button 
                                      onClick={() => addItem(item)}
                                      className="w-8 h-8 bg-white dark:bg-neutral-700 rounded-lg flex items-center justify-center text-neutral-900 dark:text-white hover:bg-orange-600 hover:text-white transition-all shadow-sm"
                                    >
                                      <Plus className="w-4 h-4" />
                                    </button>
                                  </div>
                                  <p className="font-black text-sm text-neutral-900 dark:text-white">
                                     TZS {(item.price * item.quantity).toLocaleString()}
                                  </p>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {cartItems.length > 0 && (
                <div className="p-6 border-t border-neutral-100 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/50 transition-colors">
                  <div className="space-y-3 mb-6">
                    <div className="flex justify-between text-neutral-500 text-sm font-bold uppercase tracking-wider">
                      <span>Jumla Ndogo</span>
                      <span>TZS {totalAmount.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between text-neutral-500 text-sm font-bold uppercase tracking-wider">
                      <span>Ada ya Huduma</span>
                      <span>TZS 0</span>
                    </div>
                    <div className="flex justify-between items-end pt-2">
                      <span className="text-lg font-black text-neutral-900 dark:text-white">JUMLA KUU</span>
                      <span className="text-2xl font-black text-orange-600 tracking-tighter">TZS {totalAmount.toLocaleString()}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3">
                    <Button 
                      className="w-full h-16 bg-orange-600 hover:bg-orange-700 text-white rounded-[2rem] font-black text-lg uppercase tracking-widest shadow-[0_15px_30px_rgba(234,88,12,0.3)] transition-all transform active:scale-95"
                      onClick={() => {
                        setIsCartOpen(false);
                        navigate('/checkout');
                      }}
                    >
                      Lipia Sasa
                    </Button>
                    <button 
                      onClick={() => clearCart()}
                      className="text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-white text-xs font-bold uppercase tracking-widest transition-colors py-2"
                    >
                      Futa Kikapu
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* MAYA AI Floating Assistant (bulkhead-isolated so mascot errors never crash browsing or checkout) */}
      <ErrorBoundary fallback={null} resetKey={location.pathname} sectionLabel="Maya AI">
        <Suspense fallback={null}>
          <MayaAIChat />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

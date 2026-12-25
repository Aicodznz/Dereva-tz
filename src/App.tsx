import React, { Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './AuthContext';
import { LanguageProvider } from './LanguageContext';
import { CartProvider } from './CartContext';
import { ThemeProvider } from './ThemeContext';
import { HeaderProvider } from './HeaderContext';
import { BusinessConfigProvider, useBusinessConfig } from './BusinessConfigContext';
import Layout from './components/Layout';
import Dashboard from './components/Dashboard';
import ScrollToTop from './components/ScrollToTop';
import { Toaster } from '@/components/ui/sonner';
import { ConfirmDialogHost } from './components/ui/ConfirmDialogHost';
import { OfflineIndicatorBanner } from './components/map/OfflineIndicatorBanner';
import { PresenceAndActivityMonitor } from './components/PresenceAndActivityMonitor';
import { lazyWithRetry } from './lib/lazyWithRetry';
import { prefetchAllBiometricModels, scheduleIdleBiometricPrefetch } from './lib/biometricPreload';
import SplashScreen, { PapoMiniLoader } from './components/SplashScreen';
import ErrorBoundary from './components/ErrorBoundary';

const RoleSelection = lazyWithRetry(() => import('./components/RoleSelection'));
const Profile = lazyWithRetry(() => import('./components/Profile'));
const ProductDetail = lazyWithRetry(() => import('./components/ProductDetail'));
const AdminDashboard = lazyWithRetry(() => import('./components/AdminDashboard'));
const MyOrders = lazyWithRetry(() => import('./components/MyOrders'));
const Chat = lazyWithRetry(() => import('./components/Chat'));
const Notifications = lazyWithRetry(() => import('./components/Notifications'));
const VendorStore = lazyWithRetry(() => import('./components/VendorStore'));
const ServiceDetail = lazyWithRetry(() => import('./components/ServiceDetail'));
const TableSession = lazyWithRetry(() => import('./components/TableSession'));
const Checkout = lazyWithRetry(() => import('./components/Checkout'));
const PublicStatusDisplay = lazyWithRetry(() => import('./components/PublicStatusDisplay'));
const PublicReceiptVerification = lazyWithRetry(() => import('./components/PublicReceiptVerification'));
const InstantQrRide = lazyWithRetry(() => import('./components/public/InstantQrRide'));

const Login = lazyWithRetry(() => import('./components/auth/Login'));
const StaffLogin = lazyWithRetry(() => import('./components/auth/StaffLogin'));
const RegisterChoice = lazyWithRetry(() => import('./components/auth/RegisterChoice'));
const RegisterCustomer = lazyWithRetry(() => import('./components/auth/RegisterCustomer'));
const RegisterDriver = lazyWithRetry(() => import('./components/auth/RegisterDriver'));
const RegisterVendor = lazyWithRetry(() => import('./components/auth/RegisterVendor'));
const RegisterWakala = lazyWithRetry(() => import('./components/auth/RegisterWakala'));
const RegisterMerchantPOS = lazyWithRetry(() => import('./components/auth/RegisterMerchantPOS'));
const WakalaLogin = lazyWithRetry(() => import('./components/auth/WakalaLogin'));
const MerchantLogin = lazyWithRetry(() => import('./components/auth/MerchantLogin'));
const WakalaDashboard = lazyWithRetry(() => import('./components/wakala/WakalaDashboard'));
const MerchantPOSDashboard = lazyWithRetry(() => import('./components/merchant/MerchantPOSDashboard'));

const TaxiBooking = lazyWithRetry(() => import('./components/TaxiBooking'));
const CarRental = lazyWithRetry(() => import('./components/CarRental'));
const PrintService = lazyWithRetry(() => import('./components/PrintService'));
const EventsBooking = lazyWithRetry(() => import('./components/EventsBooking'));
const ParcelPartnerController = lazyWithRetry(() => import('./components/parcel/partner/ParcelPartnerController'));
const ParcelRequestFlow = lazyWithRetry(() => import('./components/parcel/ParcelRequestFlow'));
const ParcelHome = lazyWithRetry(() => import('./components/parcel/ParcelHome'));
const ParcelHistory = lazyWithRetry(() => import('./components/parcel/ParcelHistory'));
const TaxiHistory = lazyWithRetry(() => import('./components/tegex/TaxiHistory'));

const DeliveryRobotManager = lazyWithRetry(() => import('./components/DeliveryRobotManager'));
const SuperServicesHub = lazyWithRetry(() => import('./components/services/SuperServicesHub'));
const PublicLiveTripTracker = lazyWithRetry(() => import('./components/tegex/PublicLiveTripTracker'));
const DaladalaHome = lazyWithRetry(() => import('./components/daladala/DaladalaHome'));
const PapoPayHome = lazyWithRetry(() => import('./components/papopay/PapoPayHome'));

function RouteLoadingFallback() {
  return <PapoMiniLoader label="Inafungua..." />;
}

function PrivateRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PapoMiniLoader label="Inathibitisha akaunti..." />;
  return user ? (
    <>{children}</>
  ) : (
    <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
  );
}

function PapoPayRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PapoMiniLoader label="Inafungua PapoPay..." />;
  const params = new URLSearchParams(location.search);
  const payRef = (params.get('ref') || '').trim();
  const waToken = (params.get('wt') || '').trim();
  const hasPayDeepLink =
    (location.pathname === '/pay' && payRef.length > 0) ||
    waToken.length >= 16;
  if (!user && !hasPayDeepLink) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return <>{children}</>;
}

function WakalaRoute({ children }: { children: React.ReactNode }) {
  const { user, profile, loading } = useAuth();
  const location = useLocation();
  if (loading || (user && !profile)) {
    return <PapoMiniLoader label="Inafungua Wakala..." />;
  }
  if (!user) {
    return <Navigate to="/wakala/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  const role = String(profile?.role || '').toLowerCase();
  const hasWakalaIdentity =
    role === 'wakala' ||
    role === 'agent' ||
    role === 'admin' ||
    Boolean(
      (profile as any)?.wakalaId ||
        (profile as any)?.wakalaStationId ||
        (profile as any)?.wakalaCode ||
        (profile as any)?.agentName
    ) ||
    typeof (profile as any)?.wakalaFloatBalance === 'number' ||
    typeof (profile as any)?.wakalaCommissionBalance === 'number' ||
    String(user.email || '').toLowerCase().endsWith('@wakala.papo.tz');
  if (profile && !hasWakalaIdentity) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

function MerchantRoute({ children }: { children: React.ReactNode }) {
  const { user, profile, loading } = useAuth();
  const location = useLocation();
  if (loading || (user && !profile)) {
    return <PapoMiniLoader label="Inafungua POS..." />;
  }
  if (!user) {
    return <Navigate to="/merchant/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  const role = String(profile?.role || '').toLowerCase();
  const hasMerchantIdentity =
    role === 'merchant_pos' ||
    role === 'merchant' ||
    role === 'vendor' ||
    role === 'admin' ||
    Boolean((profile as any)?.posTerminalId || (profile as any)?.merchantStationId || (profile as any)?.merchantStoreName) ||
    typeof (profile as any)?.merchantUnsettledBalance === 'number' ||
    typeof (profile as any)?.merchantSalesTotal === 'number' ||
    String(user.email || '').toLowerCase().endsWith('@merchant.papo.tz');
  if (profile && !hasMerchantIdentity) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const { user, profile, loading } = useAuth();
  if (loading) return <PapoMiniLoader label="Inafungua Admin..." />;
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (profile?.role !== 'admin') {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

function AppContent() {
  const { user, profile, loading } = useAuth();
  const { config, loading: configLoading } = useBusinessConfig();
  const location = useLocation();
  const navigate = useNavigate();

  React.useEffect(() => {
    const isDarkMode = document.documentElement.classList.contains('dark');
    const activeColor = isDarkMode ? '#0a0a0f' : '#ffffff';

    const metaTags = document.querySelectorAll('meta[name="theme-color"]');
    if (metaTags.length > 0) {
      metaTags.forEach(tag => {
        tag.setAttribute('content', activeColor);
      });
    } else {
      const meta = document.createElement('meta');
      meta.name = 'theme-color';
      meta.content = activeColor;
      document.head.appendChild(meta);
    }
  }, []);

  React.useEffect(() => {
    scheduleIdleBiometricPrefetch({ includePalm: false });
  }, []);

  React.useEffect(() => {
    const p = location.pathname.toLowerCase();
    if (
      p.startsWith('/register/customer') ||
      p.startsWith('/papopay') ||
      p.startsWith('/service/papopay') ||
      p.startsWith('/pay') ||
      p.startsWith('/wakala') ||
      p.startsWith('/merchant') ||
      p.startsWith('/pos')
    ) {
      void prefetchAllBiometricModels({ includePalm: true, force: true });
    }
  }, [location.pathname]);

  const pathnameLower = location.pathname.toLowerCase();
  const bypassSplash =
    pathnameLower.startsWith('/track/') ||
    pathnameLower.startsWith('/safari/track') ||
    pathnameLower.startsWith('/verify-receipt/') ||
    pathnameLower.startsWith('/status/');

  return (
    <>
      {!bypassSplash && <SplashScreen isAppLoading={loading || configLoading} />}
      <PresenceAndActivityMonitor />
      <ScrollToTop />
      <ErrorBoundary
        variant="fullscreen"
        resetKey={location.pathname}
        onNavigateHome={() => navigate('/')}
      >
      <Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
        {/* Auth & Tokenized Standalone Routes (No Layout) */}
        <Route path="/login" element={<Login />} />
        <Route path="/staff/login" element={<StaffLogin />} />
        <Route path="/status/:vendorId" element={<PrivateRoute><PublicStatusDisplay /></PrivateRoute>} />
        <Route path="/verify-receipt/:id" element={<PrivateRoute><PublicReceiptVerification /></PrivateRoute>} />
        <Route path="/track/:rideId" element={<PublicLiveTripTracker />} />
        <Route path="/track" element={<PrivateRoute><PublicLiveTripTracker /></PrivateRoute>} />
        <Route path="/safari/track" element={<PublicLiveTripTracker />} />
        <Route path="/instant-ride/:driverId" element={<PrivateRoute><InstantQrRide /></PrivateRoute>} />
        <Route path="/instant-ride" element={<PrivateRoute><InstantQrRide /></PrivateRoute>} />
        <Route path="/ride/qr/:driverId" element={<PrivateRoute><InstantQrRide /></PrivateRoute>} />
        <Route path="/ride/qr" element={<PrivateRoute><InstantQrRide /></PrivateRoute>} />
        <Route path="/instant-ride/trip/:rideId" element={<PrivateRoute><InstantQrRide /></PrivateRoute>} />
        <Route path="/register" element={<RegisterChoice />} />
        <Route path="/register/customer" element={<RegisterCustomer />} />
        <Route path="/register/driver" element={<RegisterDriver />} />
        <Route path="/register/vendor" element={<RegisterVendor />} />
        <Route path="/register/wakala" element={<RegisterWakala />} />
        <Route path="/register/merchant" element={<RegisterMerchantPOS />} />

        {/* Dedicated Wakala & Merchant POS Auth Routes */}
        <Route path="/wakala/login" element={<WakalaLogin />} />
        <Route path="/merchant/login" element={<MerchantLogin />} />
        <Route path="/pos/login" element={<MerchantLogin />} />

        {/* Dedicated Wakala & Merchant POS Standalone Portals */}
        <Route path="/wakala" element={<WakalaRoute><WakalaDashboard /></WakalaRoute>} />
        <Route path="/wakala/dashboard" element={<WakalaRoute><WakalaDashboard /></WakalaRoute>} />
        <Route path="/merchant" element={<MerchantRoute><MerchantPOSDashboard /></MerchantRoute>} />
        <Route path="/merchant/dashboard" element={<MerchantRoute><MerchantPOSDashboard /></MerchantRoute>} />
        <Route path="/merchant-pos" element={<MerchantRoute><MerchantPOSDashboard /></MerchantRoute>} />
        <Route path="/pos" element={<MerchantRoute><MerchantPOSDashboard /></MerchantRoute>} />

        {/* App Routes (With Layout) */}
        <Route element={<Layout />}>
          <Route path="/" element={<PrivateRoute><Dashboard /></PrivateRoute>} />
          <Route path="/dashboard" element={<PrivateRoute><Dashboard /></PrivateRoute>} />
          <Route path="/taxi/track" element={<PrivateRoute><PublicLiveTripTracker /></PrivateRoute>} />
          <Route path="/table/:vendorId/:tableId" element={<PrivateRoute><TableSession /></PrivateRoute>} />
          <Route path="/services" element={<PrivateRoute><SuperServicesHub /></PrivateRoute>} />
          <Route path="/services-hub" element={<PrivateRoute><SuperServicesHub /></PrivateRoute>} />
          <Route path="/services/:serviceId" element={<PrivateRoute><SuperServicesHub /></PrivateRoute>} />
          <Route path="/service/:id" element={<PrivateRoute><ServiceDetail /></PrivateRoute>} />
          <Route path="/product/:id" element={<PrivateRoute><ProductDetail /></PrivateRoute>} />
          <Route path="/vendor/:id" element={<PrivateRoute><VendorStore /></PrivateRoute>} />
          <Route path="/taxi" element={<PrivateRoute><TaxiBooking /></PrivateRoute>} />
          <Route path="/daladala" element={<PrivateRoute><DaladalaHome /></PrivateRoute>} />
          <Route path="/service/daladala" element={<PrivateRoute><DaladalaHome /></PrivateRoute>} />
          <Route path="/papopay" element={<PapoPayRoute><PapoPayHome /></PapoPayRoute>} />
          <Route path="/service/papopay" element={<PapoPayRoute><PapoPayHome /></PapoPayRoute>} />
          <Route path="/pay" element={<PapoPayRoute><PapoPayHome /></PapoPayRoute>} />
          <Route path="/car-rental" element={<PrivateRoute><CarRental /></PrivateRoute>} />
          <Route path="/print" element={<PrivateRoute><PrintService /></PrivateRoute>} />
          <Route path="/service/print" element={<PrivateRoute><PrintService /></PrivateRoute>} />
          <Route path="/events" element={<PrivateRoute><EventsBooking /></PrivateRoute>} />
          <Route path="/service/matukio" element={<PrivateRoute><EventsBooking /></PrivateRoute>} />
          <Route path="/taxi/history" element={<PrivateRoute><TaxiHistory /></PrivateRoute>} />
          <Route path="/service/vifurushi" element={<PrivateRoute><ParcelHome /></PrivateRoute>} />
          <Route path="/parcel/history" element={<PrivateRoute><ParcelHistory /></PrivateRoute>} />
          <Route path="/parcel-partner" element={<PrivateRoute><ParcelPartnerController /></PrivateRoute>} />
          <Route path="/parcel-request/:category" element={<PrivateRoute><ParcelRequestFlow /></PrivateRoute>} />
          <Route path="/checkout" element={<PrivateRoute><Checkout /></PrivateRoute>} />
          <Route path="/profile" element={<PrivateRoute><Profile /></PrivateRoute>} />
          <Route path="/my-orders" element={<PrivateRoute><MyOrders /></PrivateRoute>} />
          <Route path="/orders" element={<PrivateRoute><MyOrders /></PrivateRoute>} />
          <Route path="/track-orders" element={<PrivateRoute><MyOrders /></PrivateRoute>} />
          <Route path="/chat" element={<PrivateRoute><Chat /></PrivateRoute>} />
          <Route path="/notifications" element={<PrivateRoute><Notifications /></PrivateRoute>} />
          <Route path="/role-selection" element={<PrivateRoute><RoleSelection /></PrivateRoute>} />
          <Route path="/delivery-robot" element={<PrivateRoute><DeliveryRobotManager /></PrivateRoute>} />
          <Route path="/admin" element={<AdminRoute><AdminDashboard /></AdminRoute>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      </Suspense>
      </ErrorBoundary>
      <OfflineIndicatorBanner />
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
      <AuthProvider>
        <LanguageProvider>
          <BusinessConfigProvider>
            <HeaderProvider>
              <CartProvider>
                <Router>
                  <AppContent />
                  <Toaster />
                  <ConfirmDialogHost />
                </Router>
              </CartProvider>
            </HeaderProvider>
          </BusinessConfigProvider>
        </LanguageProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

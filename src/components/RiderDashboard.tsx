import React, { Suspense, useEffect, useState } from 'react';
import { useAuth } from '../AuthContext';
import { 
  Home, BarChart2, Briefcase, Settings, 
  MapPin, Shield, CheckCircle, Bell
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router-dom';
import { lazyWithRetry } from '../lib/lazyWithRetry';

// Primary screen stays eager for instant mount; secondary screens load on demand
import RiderHome from './rider/RiderHome';
const RiderStats = lazyWithRetry(() => import('./rider/RiderStats'));
const RiderRides = lazyWithRetry(() => import('./rider/RiderRides'));
const RiderSettings = lazyWithRetry(() => import('./rider/RiderSettings'));
const RiderWallet = lazyWithRetry(() => import('./rider/RiderWallet'));
const RiderRegistrationDetails = lazyWithRetry(() => import('./rider/RiderRegistrationDetails'));
const RiderAppSettings = lazyWithRetry(() => import('./rider/RiderAppSettings'));
const RiderProfileDetails = lazyWithRetry(() => import('./rider/RiderProfileDetails'));
const RiderSubscription = lazyWithRetry(() => import('./rider/RiderSubscription'));
const RiderIncentive = lazyWithRetry(() => import('./rider/RiderIncentive'));
const RiderReferral = lazyWithRetry(() => import('./rider/RiderReferral'));
const RiderSupportTicket = lazyWithRetry(() => import('./rider/RiderSupportTicket'));
const RiderChatStaff = lazyWithRetry(() => import('./rider/RiderChatStaff'));
const RiderPrivacyPolicy = lazyWithRetry(() => import('./rider/RiderPrivacyPolicy'));
const RiderLanguage = lazyWithRetry(() => import('./rider/RiderLanguage'));

type NavTab = 'home' | 'performance' | 'rides' | 'settings' | 'wallet' | 'docs' | 'vehicle' | 'bank' | 'app-settings' | 'profile' | 'subscription' | 'sacco' | 'aicredit' | 'incentive' | 'referral' | 'ticket' | 'chat' | 'privacy' | 'lang';

export default function RiderDashboard() {
  const { user, profile } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [prevTab, setPrevTab] = useState<NavTab>('home');
  const [notificationsCount, setNotificationsCount] = useState(3);
  const [isNavVisible, setIsNavVisible] = useState(true);

  const navigateTo = (tab: NavTab) => {
    setPrevTab(activeTab);
    setActiveTab(tab);
  };

  // Handle nested navigation
  const handleSettingsNavigate = (view: string) => {
    navigateTo(view as NavTab);
  };

  const renderContent = () => {
    switch (activeTab) {
      case 'home':
        return (
          <RiderHome 
            onNavVisibilityChange={setIsNavVisible} 
            onProfileClick={() => navigateTo('settings')}
            onNavigateTab={(tab) => navigateTo(tab as NavTab)}
          />
        );
      case 'performance':
        return <RiderStats />;
      case 'rides':
        return <RiderRides />;
      case 'settings':
        return <RiderSettings onNavigate={handleSettingsNavigate} onBack={() => setActiveTab('home')} />;
      case 'wallet':
        return <RiderWallet onBack={() => setActiveTab(prevTab || 'home')} initialTab="wallet" />;
      case 'subscription':
        return <RiderWallet onBack={() => setActiveTab(prevTab || 'home')} initialTab="subscription" />;
      case 'sacco':
        return <RiderWallet onBack={() => setActiveTab(prevTab || 'home')} initialTab="sacco" />;
      case 'aicredit':
        return <RiderWallet onBack={() => setActiveTab(prevTab || 'home')} initialTab="aicredit" />;
      case 'docs':
        return <RiderRegistrationDetails initialTab="docs" onBack={() => setActiveTab(prevTab || 'settings')} />;
      case 'vehicle':
        return <RiderRegistrationDetails initialTab="vehicle" onBack={() => setActiveTab(prevTab || 'settings')} />;
      case 'bank':
        return <RiderRegistrationDetails initialTab="bank" onBack={() => setActiveTab(prevTab || 'settings')} />;
      case 'app-settings':
        return <RiderAppSettings onBack={() => setActiveTab(prevTab || 'settings')} />;
      case 'profile':
        return <RiderProfileDetails onBack={() => setActiveTab(prevTab || 'settings')} />;
      case 'incentive':
        return <RiderIncentive onBack={() => setActiveTab(prevTab || 'home')} />;
      case 'referral':
        return <RiderReferral onBack={() => setActiveTab(prevTab || 'settings')} />;
      case 'ticket':
        return <RiderSupportTicket onBack={() => setActiveTab(prevTab || 'settings')} />;
      case 'chat':
        return <RiderChatStaff onBack={() => setActiveTab(prevTab || 'settings')} />;
      case 'privacy':
        return <RiderPrivacyPolicy onBack={() => setActiveTab(prevTab || 'settings')} />;
      case 'lang':
        return <RiderLanguage onBack={() => setActiveTab(prevTab || 'settings')} />;
      default:
        return (
          <RiderHome 
            onProfileClick={() => navigateTo('settings')} 
            onNavigateTab={(tab) => navigateTo(tab as NavTab)} 
          />
        );
    }
  };

  const navItems = [
    { id: 'performance', icon: BarChart2, label: 'Stats' },
    { id: 'rides', icon: Briefcase, label: 'Rides' },
    { id: 'home', icon: Home, label: 'Home', isMain: true },
    { id: 'wallet', icon: Bell, label: 'Alerts', badge: notificationsCount },
    { id: 'settings', icon: Settings, label: 'Profile' }
  ];

  return (
    <div className="h-screen h-[100dvh] w-full bg-neutral-50 dark:bg-neutral-950 relative flex flex-col overflow-hidden fixed inset-0 overscroll-none touch-none">
      {/* Content Area */}
      <div className="flex-1 relative overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.02 }}
            transition={{ duration: 0.2 }}
            className="h-full w-full"
          >
            <Suspense
              fallback={
                <div className="h-full w-full flex flex-col items-center justify-center gap-2.5 bg-neutral-50 dark:bg-neutral-950">
                  <div className="w-7 h-7 rounded-full border-4 border-primary border-t-transparent animate-spin" />
                  <span className="text-xs font-medium text-muted-foreground">Inafungua...</span>
                </div>
              }
            >
              {renderContent()}
            </Suspense>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { db } from './firebase';
import { doc, onSnapshot } from 'firebase/firestore';
import { useAuth } from './AuthContext';
import {
  DEFAULT_HYBRID_SETTINGS,
  DEFAULT_MULTI_VENDOR_SETTINGS,
  DEFAULT_SINGLE_VENDOR_SETTINGS,
  HybridSettings,
  MultiVendorSettings,
  SingleVendorSettings,
  VendorPlatformMode,
  normalizeHybridSettings,
  normalizeMultiVendorSettings,
  normalizeSingleVendorSettings,
  normalizeVendorMode,
} from './lib/vendorMode';

interface BusinessConfig {
  name: string;
  email: string;
  phone: string;
  maintenanceMode: boolean;
  enableAR: boolean;
  vendorMode: VendorPlatformMode;
  singleVendorSettings: SingleVendorSettings;
  multiVendorSettings: MultiVendorSettings;
  hybridSettings: HybridSettings;
  [key: string]: any;
}

interface BusinessConfigContextType {
  config: BusinessConfig;
  loading: boolean;
}

const defaultConfig: BusinessConfig = {
  name: 'M-Duka Platform',
  email: 'admin@mduka.com',
  phone: '+255 700 000 000',
  maintenanceMode: false,
  enableAR: true,
  vendorMode: 'multi_vendor',
  singleVendorSettings: DEFAULT_SINGLE_VENDOR_SETTINGS,
  multiVendorSettings: DEFAULT_MULTI_VENDOR_SETTINGS,
  hybridSettings: DEFAULT_HYBRID_SETTINGS,
  appLogo: '/brand/app-icon.png',
  splashText: 'Usafiri wa Haraka, Salama na Uhakika',
  splashColor: '#0c0c0e',
  splashSlides: [
    {
      id: "slide_1",
      title: "Karibu Papo Hapo!",
      description: "App bora zaidi ya huduma za usafiri wa haraka na uwasilishaji mizigo/chakula papo hapo.",
      imageUrl: "https://images.unsplash.com/photo-1549576490-b0b4831ef60a?auto=format&fit=crop&w=600&q=80",
      color: "#0c0c0e",
      titleColor: "#ffffff",
      descColor: "#9ca3af"
    },
    {
      id: "slide_2",
      title: "Usafiri na Ubebaji Mizigo",
      description: "Chagua Gari, Bajaji au Pikipiki kulingana na mahitaji yako na ujionee safari isiyo na kelele.",
      imageUrl: "https://images.unsplash.com/photo-1516594798947-e65505dbb29d?auto=format&fit=crop&w=600&q=80",
      color: "#0a1a0f",
      titleColor: "#ffffff",
      descColor: "#9ca3af"
    },
    {
      id: "slide_3",
      title: "Ulinzi na Usalama",
      description: "Madereva wetu wote wamehakikiwa vizuri na kupitishwa na mfumo ili kukuhakikishia usalama 100%.",
      imageUrl: "https://images.unsplash.com/photo-1494959764136-6be9eb3c261e?auto=format&fit=crop&w=600&q=80",
      color: "#0b161e",
      titleColor: "#ffffff",
      descColor: "#9ca3af"
    }
  ],
  enableAppDownload: true,
  apkDownloadUrl: '',
  playStoreUrl: 'https://play.google.com',
  appStoreUrl: 'https://apps.apple.com',
  vehicles: {
    mini: {
      id: "mini",
      name: "Gari",
      price: 2800,
      sub: "Max 4 Siti",
      image: "🚗",
      imageType: "emoji",
      imageUrl: "",
      mapMarkerUrl: "",
      available: true
    },
    bajaj: {
      id: "bajaj",
      name: "Bajaji",
      price: 1500,
      sub: "3 Siti",
      image: "🛺",
      imageType: "emoji",
      imageUrl: "",
      mapMarkerUrl: "",
      available: true
    },
    bike: {
      id: "bike",
      name: "Pikipiki",
      price: 800,
      sub: "Usafiri Salama",
      image: "🏍️",
      imageType: "emoji",
      imageUrl: "",
      mapMarkerUrl: "",
      available: true
    },
    rental: {
      id: "rental",
      name: "Kukodi Gari",
      price: 45000,
      sub: "Kukodi Gari / Siku",
      image: "🔑🚗",
      imageType: "emoji",
      imageUrl: "",
      mapMarkerUrl: "",
      available: true
    }
  },
  services: {
    teksi: { enabled: true },
    daladala: { enabled: true },
    chakula: { enabled: true },
    sokoni: { enabled: true },
    vifurushi: { enabled: true },
    dawa: { enabled: true },
    saluni: { enabled: true },
    fundi: { enabled: true },
    hoteli: { enabled: true },
    print: { enabled: true },
    matukio: { enabled: true },
    bus_ticket: { enabled: true },
    car_rental: { enabled: true },
    maduka: { enabled: true },
  }
};

const BusinessConfigContext = createContext<BusinessConfigContextType>({
  config: defaultConfig,
  loading: true,
});

export const useBusinessConfig = () => useContext(BusinessConfigContext);

export const BusinessConfigProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading: authLoading } = useAuth();
  const [config, setConfig] = useState<BusinessConfig>(defaultConfig);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setConfig(defaultConfig);
      setLoading(false);
      return;
    }

    const unsub = onSnapshot(doc(db, 'config', 'business'), (snap) => {
      if (snap.exists()) {
        const raw = snap.data() as BusinessConfig;
        if (raw && raw.vehicles) {
          // If a vehicle has the legacy tilted removebg preview URL, reset to clean native vector
          Object.keys(raw.vehicles).forEach((k) => {
            const v = raw.vehicles[k];
            if (v && v.mapMarkerUrl && (v.mapMarkerUrl.includes('image-removebg-preview') || v.mapMarkerLayout === 'top_down')) {
              v.mapMarkerUrl = '';
              v.mapMarkerLayout = 'top_down';
            }
          });
        }
        setConfig(prev => ({
          ...prev,
          ...raw,
          vendorMode: normalizeVendorMode(raw.vendorMode),
          singleVendorSettings: normalizeSingleVendorSettings({
            ...prev.singleVendorSettings,
            ...(raw.singleVendorSettings || {}),
          }),
          multiVendorSettings: normalizeMultiVendorSettings({
            ...prev.multiVendorSettings,
            ...(raw.multiVendorSettings || {}),
          }),
          hybridSettings: normalizeHybridSettings({
            ...prev.hybridSettings,
            ...(raw.hybridSettings || {}),
          }),
        }));
      }
      setLoading(false);
    }, (error) => {
      // Gracefully handle permission errors (e.g. if rules aren't public yet)
      console.warn("Business config fetch restricted or failed, using defaults:", error.message);
      setLoading(false);
    });

    return () => unsub();
  }, [user, authLoading]);

  const value = useMemo(() => ({ config, loading }), [config, loading]);

  return (
    <BusinessConfigContext.Provider value={value}>
      {children}
    </BusinessConfigContext.Provider>
  );
};

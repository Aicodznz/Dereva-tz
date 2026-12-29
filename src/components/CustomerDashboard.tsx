import React, { useEffect, useState, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { collection, query, where, onSnapshot, getDocs, limit, orderBy, addDoc, serverTimestamp } from 'firebase/firestore';
import { VendorProfile, Product } from '../types';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from './ui/Skeleton';
import { 
  Utensils, ShoppingCart, Pill, Package, Car, Scissors, Hotel, Star, 
  Search, Bell, MapPin, ChevronRight, ChevronLeft, Megaphone, ShoppingBag, Tag, Plus, ShoppingBasket,
  FileText, Smartphone, Box, Dog, Bus, BusFront, Sparkles, Wrench, Key, Camera, Home, Printer, Ticket, Wallet,
  ScanFace, Mic, X, LayoutGrid
} from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../AuthContext';
import { useBusinessConfig } from '../BusinessConfigContext';
import LocationPicker from './LocationPicker';
import { PapoMapExplorerModal } from './map/PapoMapExplorerModal';
import { FaceRegistrationModal } from './papopay/FaceRegistrationModal';
import {
  BIOMETRIC_UPDATED_EVENT,
  getMyBiometricStatus,
  hasProfileFaceEnrolled,
  normalizeTzPhone,
} from '../lib/faceRegistry';

import { useLanguage } from '../LanguageContext';
import { useCart } from '../CartContext';
import { useHeader } from '../HeaderContext';
import { emitHeroMood } from '../lib/heroMascotEvents';
import {
  isServiceVisibleInMode,
  resolveVendorModeState,
  shouldShowProductInDiscovery,
  shouldShowVendorInDiscovery,
  sortProductsForMode,
  sortVendorsForMode,
} from '../lib/vendorMode';
import PersonalShopperModal from './PersonalShopperModal';
import {
  formatCategoryLabel,
  formatDistanceLabel,
  formatVendorTitle,
  getCategoryVisualStyle,
  getVendorInitials,
} from '../lib/dashboardFormat';

export default function CustomerDashboard() {
  const navigate = useNavigate();
  const { profile, user } = useAuth();
  const { t, isRTL, language } = useLanguage();
  const { addItem } = useCart();
  const { config: businessConfig } = useBusinessConfig();
  const [searchParams] = useSearchParams();
  const [vendors, setVendors] = useState<VendorProfile[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [banners, setBanners] = useState<{id: string, title: string, sub: string, img: string, category?: string}[]>([]);
  const [activeBannerIdx, setActiveBannerIdx] = useState(0);
  const [isBannerAutoPlay, setIsBannerAutoPlay] = useState(true);
  const [isBannerHovered, setIsBannerHovered] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [adminAnnouncements, setAdminAnnouncements] = useState<any[]>([]);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [isLocationPickerOpen, setIsLocationPickerOpen] = useState(false);
  const [isPapoMapOpen, setIsPapoMapOpen] = useState(false);
  const [isPersonalShopperOpen, setIsPersonalShopperOpen] = useState(false);
  const [isAllServicesOpen, setIsAllServicesOpen] = useState(false);
  const [failedBannerIds, setFailedBannerIds] = useState<Record<string, boolean>>({});
  const [failedVendorCovers, setFailedVendorCovers] = useState<Record<string, boolean>>({});
  const [failedVendorLogos, setFailedVendorLogos] = useState<Record<string, boolean>>({});
  const [failedProductImages, setFailedProductImages] = useState<Record<string, boolean>>({});

  React.useEffect(() => {
    const handleOpenPapoMap = () => {
      setIsPapoMapOpen(true);
      emitHeroMood('papo_map', 'Tafuta maeneo karibu kwenye PapoMap! 📍', 0);
    };
    window.addEventListener('open_papomap_modal', handleOpenPapoMap);
    return () => window.removeEventListener('open_papomap_modal', handleOpenPapoMap);
  }, []);

  React.useEffect(() => {
    if (!isAllServicesOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsAllServicesOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isAllServicesOpen]);
  const [isMapViewOnly, setIsMapViewOnly] = useState(false);
  const [selectedVendorId, setSelectedVendorId] = useState<string | undefined>(undefined);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [tableSession, setTableSession] = useState<any>(null);
  const [location, setLocation] = useState(() => {
    try {
      const saved = localStorage.getItem('omniserve_user_location');
      if (saved) {
        const parsed = JSON.parse(saved);
        const lat = Number(parsed.lat ?? parsed.latitude ?? -6.7924);
        const lng = Number(parsed.lng ?? parsed.lon ?? parsed.longitude ?? 39.2083);
        return {
          address: parsed.address || '',
          lat: isNaN(lat) ? -6.7924 : lat,
          lng: isNaN(lng) ? 39.2083 : lng
        };
      }
    } catch (e) {
      console.warn("Failed to parse saved location", e);
    }
    return {
      address: '',
      lat: -6.7924,
      lng: 39.2083
    };
  });

  const { setLocation: setHeaderLocation, setOnLocationClick, searchQuery: contextSearchQuery, setSearchQuery } = useHeader();
  
  const [isLoading, setIsLoading] = useState(true);
  const [isSeeding, setIsSeeding] = useState(false);

  // Biometric Face Registration state (checks profile, local cache, and authoritative server status)
  const [isFaceRegisterOpen, setIsFaceRegisterOpen] = useState(false);
  const [hasDismissedFaceBanner, setHasDismissedFaceBanner] = useState(false);
  const [localFaceEnrolled, setLocalFaceEnrolled] = useState<boolean>(false);
  const [serverFaceEnrolled, setServerFaceEnrolled] = useState<boolean | null>(null);
  const [faceStatusChecked, setFaceStatusChecked] = useState<boolean>(false);
  const profileFaceEnrolled = hasProfileFaceEnrolled(profile);
  const userNormPhone = normalizeTzPhone(profile?.normalizedPhone || profile?.phoneNumber || profile?.phone || '');

  useEffect(() => {
    if (!user?.uid) {
      setLocalFaceEnrolled(false);
      setServerFaceEnrolled(null);
      setFaceStatusChecked(false);
      return;
    }

    const readLocalFaceStatus = () => {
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

    readLocalFaceStatus();

    let cancelled = false;
    const syncFromServer = async () => {
      const res = await getMyBiometricStatus();
      if (cancelled) return;
      if (res.ok) {
        setServerFaceEnrolled(Boolean(res.hasFaceEnrolled));
      }
      setFaceStatusChecked(true);
    };
    void syncFromServer();

    const handleBioUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.hasFaceEnrolled && (!detail?.uid || detail.uid === user.uid)) {
        setLocalFaceEnrolled(true);
        setServerFaceEnrolled(true);
        setFaceStatusChecked(true);
      } else {
        readLocalFaceStatus();
        void syncFromServer();
      }
    };
    const handleStorage = () => readLocalFaceStatus();
    window.addEventListener(BIOMETRIC_UPDATED_EVENT, handleBioUpdated);
    window.addEventListener('storage', handleStorage);
    return () => {
      cancelled = true;
      window.removeEventListener(BIOMETRIC_UPDATED_EVENT, handleBioUpdated);
      window.removeEventListener('storage', handleStorage);
    };
  }, [user?.uid, userNormPhone]);

  const hasFaceEnrolled = Boolean(
    user?.uid && (profileFaceEnrolled || localFaceEnrolled || serverFaceEnrolled === true)
  );

  const seedDemoStoresAndProducts = async () => {
    setIsSeeding(true);
    try {
      const baseLat = location.lat || -6.7924;
      const baseLng = location.lng || 39.2083;

      const demoVendorsList = [
        {
          ownerUid: "admin",
          businessName: "Lulu Grocery & Store",
          category: "grocery" as const,
          description: "Fresh vegetables and daily essentials.",
          tin: "123-456-789",
          address: "Ubungo, Dar es Salaam",
          location: { lat: baseLat + 0.0012, lng: baseLng - 0.0008 },
          deliveryRadius: 10,
          status: "active" as const,
          rating: 4.9,
          ratingCount: 142,
          logoUrl: "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=200&q=80",
          bannerUrl: "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=800&q=80",
          operatingHours: "08:00 - 22:00",
          createdAt: serverTimestamp()
        },
        {
          ownerUid: "admin",
          businessName: "Papo Hapo Pizza",
          category: "restaurant" as const,
          description: "Best Italian pizza in town.",
          tin: "987-654-321",
          address: "Kibo Area, DSM",
          location: { lat: baseLat - 0.0025, lng: baseLng + 0.0018 },
          deliveryRadius: 8,
          status: "active" as const,
          rating: 4.7,
          ratingCount: 89,
          logoUrl: "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=200&q=80",
          bannerUrl: "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=800&q=80",
          operatingHours: "10:00 - 23:00",
          createdAt: serverTimestamp()
        },
        {
          ownerUid: "admin",
          businessName: "Kibo Medical Pharmacy",
          category: "pharmacy" as const,
          description: "Your health, our priority.",
          tin: "456-789-123",
          address: "Mikocheni, Dar es Salaam",
          location: { lat: baseLat + 0.0034, lng: baseLng + 0.0042 },
          deliveryRadius: 5,
          status: "active" as const,
          rating: 4.8,
          ratingCount: 65,
          logoUrl: "https://images.unsplash.com/photo-1584017911766-d451b3d0e843?auto=format&fit=crop&w=200&q=80",
          bannerUrl: "https://images.unsplash.com/photo-1584017911766-d451b3d0e843?auto=format&fit=crop&w=800&q=80",
          operatingHours: "24 Hours",
          createdAt: serverTimestamp()
        },
        {
          ownerUid: "admin",
          businessName: "Urembo Salon & Spa",
          category: "salon" as const,
          description: "Affordable luxury beauty treatments & hair style.",
          tin: "321-654-987",
          address: "Sinza, DSM",
          location: { lat: baseLat - 0.0008, lng: baseLng - 0.0032 },
          deliveryRadius: 6,
          status: "active" as const,
          rating: 4.6,
          ratingCount: 47,
          logoUrl: "https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=200&q=80",
          bannerUrl: "https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=800&q=80",
          operatingHours: "09:00 - 21:00",
          createdAt: serverTimestamp()
        }
      ];

      // Fetch existing vendors to prevent duplicate seeding
      const existingSnap = await getDocs(collection(db, 'vendors'));
      const existingNames = new Set(existingSnap.docs.map(doc => doc.data().businessName?.trim().toLowerCase()));

      let createdCount = 0;
      for (const v of demoVendorsList) {
        if (existingNames.has(v.businessName.trim().toLowerCase())) {
          console.log(`Duka "${v.businessName}" tayari lipo. Skipping duplicate seed.`);
          continue;
        }

        const vendorDocRef = await addDoc(collection(db, 'vendors'), v);
        const vId = vendorDocRef.id;
        createdCount++;

        // Add corresponding products
        let demoProducts: any[] = [];
        if (v.category === 'grocery') {
          demoProducts = [
            {
              vendorId: vId,
              name: "Nyanya Safi (Organic Tomatoes)",
              description: "Kilo 1 ya nyanya mbichi na safi zilizovunwa asubuhi ya leo kutoka shambani.",
              price: 3500,
              category: "mboga",
              stock: 50,
              status: "active",
              imageUrl: "https://images.unsplash.com/photo-1595855759920-86582396756a?w=600&auto=format&fit=crop",
              vendorCategory: "grocery"
            },
            {
              vendorId: vId,
              name: "Tofaha Nyekundu (Sweet Apples)",
              description: "Mfuko wa kilo 1 wa matofaha nyekundu matamu, yenye afya na crispy sana.",
              price: 5000,
              category: "matunda",
              stock: 35,
              status: "active",
              imageUrl: "https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6?w=600&auto=format&fit=crop",
              vendorCategory: "grocery"
            },
            {
              vendorId: vId,
              name: "Mchele Bora wa Basmati (Premium Rice)",
              description: "Kilo 1 ya mchele safi kabisa wa daraja la kwanza kutoka Kyela, wenye harufu na ladha nzuri.",
              price: 4500,
              category: "nafaka",
              stock: 120,
              status: "active",
              imageUrl: "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=600&auto=format&fit=crop",
              vendorCategory: "grocery"
            }
          ];
        } else if (v.category === 'restaurant') {
          demoProducts = [
            {
              vendorId: vId,
              name: "Pizza ya Kuku (BBQ Chicken Pizza)",
              description: "Pizza kubwa yenye vipande vya kuku mtamu wa choma, sosi ya BBQ na jibini ya ziada.",
              price: 15000,
              category: "pizza",
              stock: 100,
              status: "active",
              imageUrl: "https://images.unsplash.com/photo-1513104890138-7c749659a591?w=600&auto=format&fit=crop",
              vendorCategory: "restaurant"
            },
            {
              vendorId: vId,
              name: "Burger ya Ng'ombe (Double Beef Burger)",
              description: "Burger mbili tamu za nyama ya ng'ombe zenye jibini, saladi na sosi maalum ya Papo Hapo.",
              price: 10000,
              category: "burger",
              stock: 80,
              status: "active",
              imageUrl: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=600&auto=format&fit=crop",
              vendorCategory: "restaurant"
            },
            {
              vendorId: vId,
              name: "Viazi vya Kukaanga (Crispy French Fries)",
              description: "Viazi vitamu vya mbatata vilivyokaangwa kwa usahihi wa kipekee, crispy kwa nje na laini kwa ndani.",
              price: 3500,
              category: "vileo",
              stock: 200,
              status: "active",
              imageUrl: "https://images.unsplash.com/photo-1573080496219-bb080dd4f877?w=600&auto=format&fit=crop",
              vendorCategory: "restaurant"
            }
          ];
        } else if (v.category === 'pharmacy') {
          demoProducts = [
            {
              vendorId: vId,
              name: "Vidonge vya Vitamin C (Chewable Tablets)",
              description: "Vidonge 30 vya kutafuna vya Vitamin C vya nguvu ya 500mg, nzuri kwa kuongeza kinga ya mwili.",
              price: 8500,
              category: "vitamini",
              stock: 45,
              status: "active",
              imageUrl: "https://images.unsplash.com/photo-1584017911766-d451b3d0e843?w=600&auto=format&fit=crop",
              vendorCategory: "pharmacy"
            },
            {
              vendorId: vId,
              name: "Huduma ya Kwanza (First Aid Kit)",
              description: "Mfuko mzima wa dharura wenye bandeji, pamba, dawa ya kusafisha vidonda na mkasi.",
              price: 25000,
              category: "vifaa",
              stock: 15,
              status: "active",
              imageUrl: "https://images.unsplash.com/photo-1607619056574-7b8f304f3c6f?w=600&auto=format&fit=crop",
              vendorCategory: "pharmacy"
            }
          ];
        } else if (v.category === 'salon') {
          demoProducts = [
            {
              vendorId: vId,
              name: "Kukata Nywele & Scrub (Executive Haircut)",
              description: "Huduma ya kisasa ya kunyoa nywele, kusafisha uso kwa scrub maalum na kupaka mafuta laini.",
              price: 12000,
              category: "kunyoa",
              stock: 99,
              status: "active",
              imageUrl: "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=600&auto=format&fit=crop",
              vendorCategory: "salon"
            },
            {
              vendorId: vId,
              name: "Kusuka Nywele (Natural Braiding)",
              description: "Kusuka nywele katika mitindo mbalimbali kama rasta au weaving, kwa kutumia rasta safi.",
              price: 20000,
              category: "kusuka",
              stock: 99,
              status: "active",
              imageUrl: "https://images.unsplash.com/photo-1562322140-8baeececf3df?w=600&auto=format&fit=crop",
              vendorCategory: "salon"
            }
          ];
        }

        for (const p of demoProducts) {
          await addDoc(collection(db, 'products'), p);
        }
      }

      if (createdCount > 0) {
        toast.success(`🎉 ${createdCount} Maduka na bidhaa za mfano zimesakinishwa kikamilifu karibu nawe!`);
      } else {
        toast.info("Zote zilikuwa tayari zimeundwa! / All stores already exist.");
      }
    } catch (err) {
      console.error(err);
      toast.error("Imefeli kusakinisha maduka ya mfano.");
    } finally {
      setIsSeeding(false);
    }
  };

  const [maintenanceService, setMaintenanceService] = useState<{ id: string; name: string; message: string } | null>(null);

  const storeScrollRef = useRef<HTMLDivElement>(null);
  const bannerScrollRef = useRef<HTMLDivElement>(null);

  // QR Scan / AR Deep-linking
  useEffect(() => {
    const arVendorId = searchParams.get('ar_vendor_id') || searchParams.get('scan_qr');
    const arRouteId = searchParams.get('ar_route_id');
    if (arRouteId) {
      setSelectedRouteId(arRouteId);
    }
    if (arVendorId || arRouteId) {
      if (arVendorId) {
        setSelectedVendorId(arVendorId);
      }
      setIsMapViewOnly(true);
      setIsLocationPickerOpen(true);
    }
  }, [searchParams]);

  // Geolocation
  useEffect(() => {
    if ("geolocation" in navigator && !localStorage.getItem('omniserve_user_location')) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const newLoc = {
            address: t('current_location') || 'Eneo la sasa',
            lat: position.coords.latitude,
            lng: position.coords.longitude
          };
          setLocation(newLoc);
          localStorage.setItem('omniserve_user_location', JSON.stringify(newLoc));
          setHeaderLocation(newLoc.address);
        },
        (error) => {
          if (error.code !== 1) {
            console.warn("Geolocation warning/error:", error.message || "Unknown error", error.code);
          }
        }
      );
    }
  }, [t, setHeaderLocation]);

  // Auto-slide for Nearby Stores
  useEffect(() => {
    if (vendors.length === 0) return;

    const interval = setInterval(() => {
      if (document.hidden) return;
      if (storeScrollRef.current) {
        const container = storeScrollRef.current;
        const scrollWidth = container.scrollWidth;
        const clientWidth = container.clientWidth;
        const maxScroll = scrollWidth - clientWidth;
        
        if (container.scrollLeft >= maxScroll - 20) {
          container.scrollTo({ left: 0, behavior: 'smooth' });
        } else {
          const card = container.firstElementChild as HTMLElement;
          const style = window.getComputedStyle(container);
          const gap = parseInt(style.columnGap || style.gap || '0');
          const scrollAmount = card ? card.offsetWidth + gap : 300;
          container.scrollBy({ left: scrollAmount, behavior: 'smooth' });
        }
      }
    }, 4500);

    return () => clearInterval(interval);
  }, [vendors.length]);

  // Auto-prompt location for authenticated users who haven't set location yet
  useEffect(() => {
    if (!user?.uid) return;
    const isLocationSet = localStorage.getItem('omniserve_location_verified');
    if (!isLocationSet) {
      const timer = setTimeout(() => {
        setIsLocationPickerOpen(true);
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [user?.uid]);

  // Update localStorage when location changes
  const handleLocationSelect = (newLoc: any) => {
    setLocation(newLoc);
    try {
      localStorage.setItem('omniserve_user_location', JSON.stringify(newLoc));
      localStorage.setItem('omniserve_location_verified', 'true');
      setHeaderLocation(newLoc.address);
      window.dispatchEvent(new CustomEvent('omniserve_location_updated', { detail: newLoc }));
    } catch (e) {
      console.error(e);
    }
  };

  // Listen to location updates from header or other components
  useEffect(() => {
    const handleLocUpdate = (e: any) => {
      if (e?.detail) {
        setLocation((prev: any) => {
          if (prev.address === e.detail.address && prev.lat === e.detail.lat && prev.lng === e.detail.lng) {
            return prev;
          }
          return e.detail;
        });
      }
    };
    window.addEventListener('omniserve_location_updated', handleLocUpdate);
    return () => window.removeEventListener('omniserve_location_updated', handleLocUpdate);
  }, []);

  // Helper to calculate distance in km (Haversine formula)
  const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371; // Earth radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  // Sync with Header Context
  useEffect(() => {
    if (location.address) {
      setHeaderLocation(location.address);
    }
  }, [location.address, setHeaderLocation]);

  useEffect(() => {
    setOnLocationClick(() => setIsLocationPickerOpen(true));
  }, [setOnLocationClick]);

    const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const effectiveSearchQuery = contextSearchQuery;

  const vendorModeState = useMemo(
    () => resolveVendorModeState(businessConfig),
    [businessConfig]
  );

  const primarySingleVendor = useMemo(() => {
    if (!vendorModeState.activePrimaryVendorId) return null;
    return vendors.find((v) => v.id === vendorModeState.activePrimaryVendorId) || null;
  }, [vendorModeState.activePrimaryVendorId, vendors]);

  const showFlagshipBanner =
    Boolean(primarySingleVendor) &&
    ((vendorModeState.isSingleVendor && vendorModeState.singleVendor.highlightStoreBanner) ||
      (vendorModeState.isHybrid && vendorModeState.hybrid.highlightStoreBanner));

  const flagshipTitle = primarySingleVendor
    ? (vendorModeState.isHybrid
        ? vendorModeState.hybrid.storefrontTitle.trim()
        : vendorModeState.singleVendor.storefrontTitle.trim()) || primarySingleVendor.businessName
    : '';

  const flagshipSubtitle = vendorModeState.isHybrid
    ? vendorModeState.hybrid.storefrontSubtitle
    : vendorModeState.singleVendor.storefrontSubtitle;

  const filteredVendors = sortVendorsForMode(
    vendors.filter(v => {
      if (!shouldShowVendorInDiscovery(v, businessConfig)) {
        return false;
      }

    // Filter out vendors of hidden services
    if (v.category) {
      const categoryToServiceId: Record<string, string> = {
        hotel: 'hoteli',
        restaurant: 'chakula',
        grocery: 'sokoni',
        pharmacy: 'dawa',
        ecommerce: 'maduka',
        salon: 'saluni',
        bus_ticket: 'bus_ticket',
        car_rental: 'car_rental',
        car_sale: 'car_sale',
        taxi: 'teksi',
        parcel: 'vifurushi'
      };
      const serviceId = categoryToServiceId[v.category] || v.category;
      const sState = (businessConfig?.services || {})[serviceId];
      if (sState && sState.enabled === false) {
        return false;
      }
    }

    return v.businessName.toLowerCase().includes(effectiveSearchQuery.toLowerCase()) ||
      v.category?.toLowerCase().includes(effectiveSearchQuery.toLowerCase()) ||
      v.description?.toLowerCase().includes(effectiveSearchQuery.toLowerCase());
    }),
    businessConfig
  );

  const filteredProducts = sortProductsForMode(
    products.filter(p => {
      if (!shouldShowProductInDiscovery(p, businessConfig)) {
        return false;
      }

    const vendor = vendors.find(v => v.id === p.vendorId);
    if (vendor && vendor.hideProducts === true) {
      return false;
    }

    // Filter out products of hidden services
    const serviceCategory = vendor?.category || p.vendorCategory || p.category;
    if (serviceCategory) {
      const categoryToServiceId: Record<string, string> = {
        hotel: 'hoteli',
        restaurant: 'chakula',
        grocery: 'sokoni',
        pharmacy: 'dawa',
        ecommerce: 'maduka',
        salon: 'saluni',
        bus_ticket: 'bus_ticket',
        car_rental: 'car_rental',
        car_sale: 'car_sale',
        taxi: 'teksi',
        parcel: 'vifurushi'
      };
      const serviceId = categoryToServiceId[serviceCategory] || serviceCategory;
      const sState = (businessConfig?.services || {})[serviceId];
      if (sState) {
        if (sState.enabled === false) {
          return false;
        }
        if (sState.maintenance === true && sState.hideProductsDuringMaintenance === true) {
          return false;
        }
      }
    }

    return p.name.toLowerCase().includes(effectiveSearchQuery.toLowerCase()) ||
           p.description?.toLowerCase().includes(effectiveSearchQuery.toLowerCase()) ||
           p.category?.toLowerCase().includes(effectiveSearchQuery.toLowerCase());
    }),
    businessConfig
  );

  const locationRef = useRef(location);
  const isGeocodingRef = useRef(false);
  const lastGeocodedCoordsRef = useRef<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  // Automatic Location Prompt & Watch
  useEffect(() => {
    if (navigator.geolocation) {
      const watchId = navigator.geolocation.watchPosition(
        async (pos) => {
          const latitude = pos.coords?.latitude;
          const longitude = pos.coords?.longitude;
          if (latitude === undefined || longitude === undefined || isNaN(latitude) || isNaN(longitude)) {
            return;
          }
          const currentLoc = locationRef.current;
          
          // Only update reverse geocode if location changed significantly (> 200m)
          // or if address is not set yet
          const distMoved = calculateDistance(currentLoc.lat, currentLoc.lng, latitude, longitude);
          const needsGeocode = !currentLoc.address || distMoved > 0.2;

          if (needsGeocode && !isGeocodingRef.current) {
            const lastCoords = lastGeocodedCoordsRef.current;
            if (lastCoords) {
              const distFromLastAttempt = calculateDistance(lastCoords.lat, lastCoords.lng, latitude, longitude);
              if (distFromLastAttempt < 0.2 && !currentLoc.address) {
                // Avoid repeated geocoding attempts at the same location if it already failed
                return;
              }
            }

            isGeocodingRef.current = true;
            lastGeocodedCoordsRef.current = { lat: latitude, lng: longitude };

            try {
              const response = await fetch(`/api/geo/reverse?lat=${latitude}&lon=${longitude}&zoom=18`);
              const contentType = response.headers.get("content-type");
              if (!response.ok || !contentType || !contentType.includes("application/json")) {
                console.warn(`Reverse geocoding failed with status ${response.status}`);
                return;
              }
              const data = await response.json();
              if (data && data.display_name) {
                const newLoc = {
                  address: data.display_name,
                  lat: latitude,
                  lng: longitude
                };
                setLocation(newLoc);
                localStorage.setItem('omniserve_user_location', JSON.stringify(newLoc));
              }
            } catch (err) {
              console.error('Reverse geocoding failed:', err);
            } finally {
              isGeocodingRef.current = false;
            }
          } else if (distMoved > 0.05) {
            // Update coords for minor moves without re-geocoding address
            setLocation((prev: any) => ({ ...prev, lat: latitude, lng: longitude }));
          }
        },
        (err) => {
          if (err.code !== 1) console.log('Location access denied or unavailable:', err);
        },
        { timeout: 15000, enableHighAccuracy: false, maximumAge: 15000 }
      );
      return () => navigator.geolocation.clearWatch(watchId);
    }
  }, []);

  const services = [
    { id: 'chakula', label: 'Chakula', fullLabel: 'PapoFood', icon: Utensils, category: 'restaurant' },
    { id: 'sokoni', label: 'Sokoni', fullLabel: 'PapoMart', icon: ShoppingCart, category: 'grocery' },
    { id: 'teksi', label: 'Usafiri', fullLabel: 'PapoRide', icon: Car, category: 'taxi' },
    { id: 'papopay', label: 'PapoPay', fullLabel: 'PapoPay', icon: Wallet, category: 'papopay' },
    { id: 'dawa', label: 'Dawa', fullLabel: 'PapoMed', icon: Pill, category: 'pharmacy' },
    { id: 'vifurushi', label: 'Vifurushi', fullLabel: 'PapoSend', icon: Package, category: 'parcel' },
    { id: 'daladala', label: 'Daladala', fullLabel: 'PapoDaladala', icon: BusFront, category: 'daladala' },
    { id: 'bus_ticket', label: 'Mabasi', fullLabel: 'PapoBus', icon: Bus, category: 'bus_ticket' },
    { id: 'saluni', label: 'Saluni', fullLabel: 'PapoStyle', icon: Scissors, category: 'salon' },
    { id: 'fundi', label: 'Mafundi', fullLabel: 'PapoFix', icon: Wrench, category: 'handyman' },
    { id: 'hoteli', label: 'Hoteli', fullLabel: 'PapoStay', icon: Hotel, category: 'hotel' },
    { id: 'print', label: 'Print', fullLabel: 'PapoPrint', icon: Printer, category: 'stationery' },
    { id: 'matukio', label: 'Tiketi', fullLabel: 'PapoTicket', icon: Ticket, category: 'events' },
    { id: 'car_rental', label: 'Magari', fullLabel: 'PapoRent', icon: Key, category: 'taxi' },
    { id: 'maduka', label: 'Maduka', fullLabel: 'PapoMall', icon: ShoppingBag, category: 'ecommerce' },
    { id: 'supersplat', label: 'Papo3D', fullLabel: 'Papo3D Tour', icon: Box, category: 'supersplat' },
    { id: 'ramani', label: 'Ramani', fullLabel: 'PapoMap', icon: MapPin, category: 'map' },
  ];

  const getCategoryIcon = (category?: string) => {
    const key = (category || '').toLowerCase();
    if (key === 'restaurant' || key === 'food') return Utensils;
    if (key === 'grocery') return ShoppingCart;
    if (key === 'pharmacy') return Pill;
    if (key === 'hotel') return Hotel;
    if (key === 'bus_ticket' || key === 'daladala') return Bus;
    if (key === 'taxi' || key === 'car_rental') return Car;
    if (key === 'salon') return Scissors;
    if (key === 'parcel') return Package;
    if (key === 'handyman' || key === 'home_services') return Wrench;
    if (key === 'events') return Ticket;
    if (key === 'stationery' || key === 'print') return Printer;
    return ShoppingBag;
  };

  useEffect(() => {
    if (!user?.uid) {
      setProducts([]);
      setVendors([]);
      setBanners([]);
      setUnreadCount(0);
      setIsLoading(false);
      return;
    }

    const savedSession = localStorage.getItem('papo_hapo_table_session');
    if (savedSession) {
      setTableSession(JSON.parse(savedSession));
    }

    // Fetch Products & Banners
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const productsRef = collection(db, 'products');
        const pQuery = limit(10);
        const pSnap = await getDocs(query(productsRef, pQuery));
        const productsList = pSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Product));
        const servicesState = businessConfig?.services || {};
        const activeProducts = productsList.filter(p => {
          if (p.hidden === true) return false;
          // Map product category to service ID
          const categoryToServiceId: Record<string, string> = {
            hotel: 'hoteli',
            restaurant: 'chakula',
            grocery: 'sokoni',
            pharmacy: 'dawa',
            ecommerce: 'maduka',
            salon: 'saluni',
            handyman: 'fundi',
            home_services: 'fundi',
            bus_ticket: 'bus_ticket',
            car_rental: 'car_rental',
            car_sale: 'car_sale'
          };
          const serviceId = categoryToServiceId[p.vendorCategory || ''] || p.vendorCategory || '';
          const sState = servicesState[serviceId];
          if (sState?.maintenance === true && sState?.hideProductsDuringMaintenance === true) {
            return false;
          }
          return true;
        });
        setProducts(activeProducts);

        const bannersRef = collection(db, 'banners');
        const bSnap = await getDocs(query(bannersRef, where('active', '==', true)));
        const fetchedBanners = bSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
        
        // Use custom time-of-day dynamic banners for rich and personalized Swahili experiences
        const currentHour = new Date().getHours();
        let defaultTimeBanners = [];
        if (currentHour >= 5 && currentHour < 12) {
          // Asubuhi: Breakfast, fresh groceries, morning rides
          defaultTimeBanners = [
            { id: 'm1', title: 'Vitafunwa & Chai Moto 🍳', sub: 'Muda wa Chai! Agiza kifungua kinywa safi sasa hivi na ujaze nguvu.', img: 'https://images.unsplash.com/photo-1533089860892-a7c6f0a88666?q=80&w=2070&auto=format&fit=crop', category: 'restaurant' },
            { id: 'm2', title: 'Safari za Asubuhi Haraka 🚕', sub: 'Saa za kazi! Usichelewe, agiza taksi yako ya kuaminika sasa.', img: 'https://images.unsplash.com/photo-1494976388531-d1058494cdd8?q=80&w=2070&auto=format&fit=crop', category: 'taxi' },
            { id: 'm3', title: 'Sokoni Mapema Asubuhi 🛒', sub: 'Gundua mboga na matunda mapya kabisa yaliyofika asubuhi ya leo!', img: 'https://images.unsplash.com/photo-1488459718432-36af5016d6da?q=80&w=2070&auto=format&fit=crop', category: 'grocery' }
          ];
        } else if (currentHour >= 12 && currentHour < 17) {
          // Mchana: Lunch, parcel, hair salon/service
          defaultTimeBanners = [
            { id: 'a1', title: 'Chakula cha Mchana Moto 🍲', sub: 'Njaa ya mchana? Ofa ya chakula kitamu cha mchana na punguzo la 15%!', img: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?q=80&w=2070&auto=format&fit=crop', category: 'restaurant' },
            { id: 'a2', title: 'Umetulia? Letewe Sokoni 📦', sub: 'Vifurushi na mizigo ya mchana inatufikia kwa haraka sasa hivi.', img: 'https://images.unsplash.com/photo-1483985988355-763728e1935b?q=80&w=2070&auto=format&fit=crop', category: 'parcel' },
            { id: 'a3', title: 'Huduma Safi za Saluni 💇‍♀️', sub: 'Urembo na kunyoa mchana huu. Weka miadi yako na saluni maarufu.', img: 'https://images.unsplash.com/photo-1560066984-138dadb4c035?q=80&w=2074&auto=format&fit=crop', category: 'salon' }
          ];
        } else {
          // Jioni/Usiku: Dinner, safe late-night ride, urgent pharmacy
          defaultTimeBanners = [
            { id: 'e1', title: 'Chakula cha Jioni Kitamu 🍕', sub: 'Tulia baada ya kazi na uagize chakula cha jioni kizuri cha usiku!', img: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?q=80&w=2070&auto=format&fit=crop', category: 'restaurant' },
            { id: 'e2', title: 'Safari Salama ya Usiku 🚕', sub: 'Rudi nyumbani salama na madereva wetu wa usiku waliohakikiwa.', img: 'https://images.unsplash.com/photo-1517486808906-6ca8b3f04846?q=80&w=2049&auto=format&fit=crop', category: 'taxi' },
            { id: 'e3', title: 'Duka la Dawa la Dharura 💊', sub: 'Dawa zako hapa usiku kucha. Huduma ipo wazi saa 24 kwa ajili yako.', img: 'https://images.unsplash.com/photo-1587854692152-cbe660dbbb88?q=80&w=2069&auto=format&fit=crop', category: 'pharmacy' }
          ];
        }

        if (fetchedBanners.length === 0) {
          setBanners(defaultTimeBanners);
        } else {
          setBanners([...fetchedBanners, ...defaultTimeBanners]);
        }
      } catch (error) {
        console.error("Error fetching initial data:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchData();

    // Setup Realtime subscriptions
    const vendorsPath = 'vendors';
    const vendorsUnsub = onSnapshot(
      query(collection(db, vendorsPath), where('status', '==', 'active')), 
      (snapshot) => {
        const vendorsList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as VendorProfile));
        setVendors(vendorsList);
      },
      (error) => handleFirestoreError(error, OperationType.GET, vendorsPath)
    );

    const productsPath = 'products';
    const productsUnsub = onSnapshot(
      query(collection(db, productsPath), limit(10)), 
      (snapshot) => {
        const productsList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Product));
        setProducts(productsList);
      },
      (error) => handleFirestoreError(error, OperationType.GET, productsPath)
    );

    let notificationUnsub: (() => void) | undefined;
    if (user) {
      const notificationsPath = 'notifications';
      const notificationsRef = collection(db, notificationsPath);
      const q = query(
        notificationsRef, 
        where('userId', '==', user.uid), 
        where('isRead', '==', false)
      );
      
      notificationUnsub = onSnapshot(
        q, 
        (snapshot) => {
          setUnreadCount(snapshot.size);
        },
        (error) => handleFirestoreError(error, OperationType.GET, notificationsPath)
      );
    }

    return () => {
      vendorsUnsub();
      productsUnsub();
      if (notificationUnsub) notificationUnsub();
    };
  }, [user]);

  // Listen for Admin broadcast announcements / notifications (only when authenticated)
  useEffect(() => {
    if (!user?.uid) {
      setAdminAnnouncements([]);
      return;
    }
    const qBroadcast = query(
      collection(db, 'notifications'), 
      orderBy('createdAt', 'desc'), 
      limit(10)
    );
    const unsub = onSnapshot(qBroadcast, (snap) => {
      const list = snap.docs
        .map(doc => ({ id: doc.id, ...doc.data() }))
        .filter((n: any) => n.target === 'all' || n.userId === 'all' || n.category === 'Promotions' || n.category === 'System' || !n.userId);
      setAdminAnnouncements(list);
    }, (err) => {
      console.warn("Slide notifications error:", err);
    });
    return () => unsub();
  }, [user?.uid]);

  const getGreeting = () => {
    const hour = new Date().getHours();
    const name = profile?.displayName?.split(' ')[0] || 'Mteja';
    if (hour < 12) return `HABARI ZA ASUBUHI, ${name.toUpperCase()} ☀️`;
    if (hour < 16) return `HABARI ZA MCHANA, ${name.toUpperCase()} ☀️`;
    if (hour < 20) return `HABARI ZA JIONI, ${name.toUpperCase()} 🌅`;
    return `HABARI ZA USIKU, ${name.toUpperCase()} 🌙`;
  };

  // Combine greeting slide with active Admin slide announcements
  const allSlides = useMemo(() => [
    {
      type: 'greeting',
      tag: 'PAPO HAPO 🇹🇿',
      title: getGreeting(),
      subtitle: 'Karibu Papo Hapo App — Huduma Zote Papo Hapo!',
      iconType: 'avatar'
    },
    ...adminAnnouncements.map((a: any) => ({
      type: 'announcement',
      tag: a.category ? `📢 ${a.category.toUpperCase()}` : '📢 TANGAZO LA ADMIN',
      title: a.title || 'TANGAZO LA PAPO HAPO',
      subtitle: a.body || a.message || 'Angalia taarifa na maboresho mapya kutoka kwa admin.',
      iconType: 'megaphone',
      id: a.id
    }))
  ], [adminAnnouncements, profile?.displayName]);

  const currentSlide = allSlides[currentSlideIndex] || allSlides[0];

  // Dynamic marquee duration so short and long announcements finish reading completely before switching
  const slideDurationSec = useMemo(() => {
    const textLen = `${currentSlide?.title || ''} ${currentSlide?.subtitle || ''}`.trim().length;
    return Math.max(8, Math.min(24, Math.round(5 + textLen * 0.13)));
  }, [currentSlide?.title, currentSlide?.subtitle]);

  // Safety fallback timer (only triggers if reduced-motion disables CSS animations)
  useEffect(() => {
    if (allSlides.length <= 1) return;
    const fallbackTimer = setTimeout(() => {
      setCurrentSlideIndex((prev) => (prev + 1) % allSlides.length);
    }, (slideDurationSec + 3) * 1000);
    return () => clearTimeout(fallbackTimer);
  }, [allSlides.length, currentSlideIndex, slideDurationSec]);

  // Auto-slide timer for promotional banners (every 4.5 seconds with pause/resume support)
  useEffect(() => {
    if (banners.length <= 1 || !isBannerAutoPlay || isBannerHovered) return;
    const timer = setInterval(() => {
      setActiveBannerIdx((prev) => (prev + 1) % banners.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [banners.length, isBannerAutoPlay, isBannerHovered]);

  const visibleServices = useMemo(
    () => services.filter((s) => isServiceVisibleInMode(s.id, businessConfig)),
    [businessConfig]
  );

  const getServiceRoute = (serviceId: string) => {
    if (serviceId === 'super_services') return '/services';
    if (serviceId === 'papopay') return '/papopay';
    if (serviceId === 'teksi') return '/taxi';
    if (serviceId === 'daladala') return '/daladala';
    if (serviceId === 'car_rental') return '/car-rental';
    if (serviceId === 'print') return '/print';
    if (serviceId === 'matukio') return '/events';
    if (serviceId === 'vifurushi') return '/service/vifurushi';
    return `/service/${serviceId}`;
  };

  const renderServiceTile = (service: (typeof services)[number], idx: number, compact = false) => {
    const sState = (businessConfig?.services || {})[service.id];
    const isUnderMaintenance = sState?.maintenance === true;
    const maintenanceMsg = sState?.message || `Huduma ya ${service.label} ipo kwenye matengenezo kwa sasa.`;
    const visual = getCategoryVisualStyle(service.category);

    const handleServiceClick = (e: React.MouseEvent) => {
      if (isUnderMaintenance) {
        e.preventDefault();
        setMaintenanceService({
          id: service.id,
          name: service.label,
          message: maintenanceMsg,
        });
      } else {
        setIsAllServicesOpen(false);
      }
    };

    const innerContent = (
      <>
        <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl ${visual.softBg} flex items-center justify-center relative transition-transform duration-200 group-hover:scale-105 group-active:scale-95`}>
          <service.icon className={`w-6 h-6 ${visual.accentText}`} strokeWidth={2} />
          {isUnderMaintenance && (
            <div className="absolute inset-0 bg-neutral-900/65 rounded-2xl flex items-center justify-center">
              <Wrench className="w-4 h-4 text-amber-400" />
            </div>
          )}
        </div>
        <span className={`font-semibold ${compact ? 'text-[12px]' : 'text-[12.5px] sm:text-[13px]'} text-neutral-800 dark:text-neutral-200 leading-tight whitespace-nowrap truncate max-w-full`}>
          {service.label}
        </span>
      </>
    );

    const tileClass =
      'flex flex-col items-center justify-center text-center gap-2 py-3.5 px-2 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200/70 dark:border-white/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.03)] hover:shadow-[0_6px_18px_rgba(0,0,0,0.07)] hover:border-orange-500/25 active:scale-[0.97] transition-all group cursor-pointer w-full min-h-[92px]';

    if (service.id === 'supersplat') {
      return (
        <button
          key={service.id || idx}
          type="button"
          onClick={(e) => {
            if (isUnderMaintenance) {
              handleServiceClick(e);
            } else {
              setIsAllServicesOpen(false);
              window.dispatchEvent(new CustomEvent('open_supersplat_modal', { detail: { scene: 'hotel' } }));
            }
          }}
          className={tileClass}
        >
          {innerContent}
        </button>
      );
    }

    if (service.id === 'ramani') {
      return (
        <button
          key={service.id || idx}
          type="button"
          onClick={(e) => {
            if (isUnderMaintenance) {
              handleServiceClick(e);
            } else {
              setIsAllServicesOpen(false);
              setIsPapoMapOpen(true);
              emitHeroMood('papo_map', 'Tafuta maeneo karibu kwenye PapoMap! 📍', 0);
            }
          }}
          className={tileClass}
        >
          {innerContent}
        </button>
      );
    }

    return (
      <Link
        key={service.id || idx}
        to={isUnderMaintenance ? '#' : getServiceRoute(service.id)}
        onClick={handleServiceClick}
        className={tileClass}
      >
        {innerContent}
      </Link>
    );
  };

  return (
    <div className={`pb-1 sm:pb-6 space-y-2.5 sm:space-y-5 ${isRTL ? 'text-right' : 'text-left'}`}>

      {isLocationPickerOpen && (
        <LocationPicker 
          isOpen={isLocationPickerOpen}
          onClose={() => {
            setIsLocationPickerOpen(false);
            setIsMapViewOnly(false);
            setSelectedVendorId(undefined);
            setSelectedRouteId(null);
          }}
          onSelect={handleLocationSelect}
          initialLocation={location}
          vendors={vendors}
          preSelectedVendorId={selectedVendorId}
          isMapViewOnly={isMapViewOnly}
          arRouteId={selectedRouteId}
        />
      )}

      {isPapoMapOpen && (
        <PapoMapExplorerModal
          isOpen={isPapoMapOpen}
          onClose={() => {
            setIsPapoMapOpen(false);
            emitHeroMood('idle');
          }}
          initialLocation={location}
          vendors={vendors}
          onSelectLocation={handleLocationSelect}
        />
      )}

      {tableSession && (
        <div className="p-3.5 bg-neutral-900 rounded-2xl text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 bg-orange-600 rounded-xl flex items-center justify-center shrink-0">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-orange-400">Active Session</p>
              <h4 className="text-sm font-bold truncate">{tableSession.businessName} · Section {tableSession.tableId}</h4>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              localStorage.removeItem('papo_hapo_table_session');
              setTableSession(null);
            }}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Funga"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. CLEAN PROMOTIONAL HERO BANNER CAROUSEL */}
      {isLoading ? (
        <Skeleton className="w-full h-[176px] sm:h-[240px] md:h-[280px] rounded-2xl" />
      ) : banners.length > 0 && (
        <section
          className="relative w-full h-[176px] sm:h-[240px] md:h-[280px] rounded-2xl overflow-hidden bg-neutral-900 shadow-sm select-none"
          onMouseEnter={() => setIsBannerHovered(true)}
          onMouseLeave={() => setIsBannerHovered(false)}
          onTouchStart={() => setIsBannerHovered(true)}
          onTouchEnd={() => setIsBannerHovered(false)}
        >
          <AnimatePresence mode="wait">
            {(() => {
              const banner = banners[activeBannerIdx % banners.length];
              if (!banner) return null;
              const bannerKey = banner.id || String(activeBannerIdx);
              const visual = getCategoryVisualStyle(banner.category);
              const showFallback = !banner.img || failedBannerIds[bannerKey];
              return (
                <motion.div
                  key={bannerKey}
                  initial={{ opacity: 0.35 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0.35 }}
                  transition={{ duration: 0.28 }}
                  drag="x"
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.25}
                  onDragEnd={(_, info) => {
                    if (info.offset.x < -45) {
                      setActiveBannerIdx((prev) => (prev + 1) % banners.length);
                    } else if (info.offset.x > 45) {
                      setActiveBannerIdx((prev) => (prev - 1 + banners.length) % banners.length);
                    }
                  }}
                  onClick={() => {
                    if (banner.category) {
                      setSelectedCategory(banner.category);
                      setTimeout(() => {
                        storeScrollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }, 100);
                    }
                  }}
                  className="absolute inset-0 cursor-pointer"
                >
                  {showFallback ? (
                    <div className={`w-full h-full bg-gradient-to-br ${visual.coverGradient}`} />
                  ) : (
                    <img
                      src={banner.img}
                      alt={banner.title}
                      className="w-full h-full object-cover pointer-events-none"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        setFailedBannerIds((prev) => ({ ...prev, [bannerKey]: true }));
                      }}
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/10" />
                  <div className="absolute inset-0 flex flex-col justify-end p-4 sm:p-6 md:p-8 text-white pb-8 sm:pb-9">
                    <h2 className="text-lg sm:text-2xl md:text-3xl font-bold tracking-tight leading-snug line-clamp-2 max-w-[85%]">
                      {banner.title}
                    </h2>
                    <p className="text-xs sm:text-sm text-white/85 mt-1 line-clamp-2 max-w-[280px] sm:max-w-md leading-relaxed">
                      {banner.sub}
                    </p>
                  </div>
                </motion.div>
              );
            })()}
          </AnimatePresence>

          {banners.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveBannerIdx((prev) => (prev - 1 + banners.length) % banners.length);
                }}
                className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/40 hover:bg-black/65 text-white items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
                aria-label="Previous slide"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveBannerIdx((prev) => (prev + 1) % banners.length);
                }}
                className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/40 hover:bg-black/65 text-white items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
                aria-label="Next slide"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5">
                {banners.map((_, i) => (
                  <button
                    key={`dot-${i}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveBannerIdx(i);
                    }}
                    className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                      i === activeBannerIdx % banners.length ? 'w-5 bg-white' : 'w-1.5 bg-white/50 hover:bg-white/75'
                    }`}
                    aria-label={`Slide ${i + 1}`}
                  />
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* 2. CLEAN SEARCH BAR + VOICE MIC */}
      <div className="relative flex items-center bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200/80 dark:border-white/[0.08] shadow-[0_2px_10px_rgba(0,0,0,0.03)] h-12 px-3.5 gap-2.5 focus-within:border-orange-500/60 transition-colors">
        <Search className="w-[18px] h-[18px] text-orange-600 shrink-0" strokeWidth={2.2} />
        <input
          type="text"
          value={contextSearchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t('search_home_placeholder')}
          className="flex-1 min-w-0 bg-transparent text-[14px] text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-none"
        />
        {contextSearchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="w-7 h-7 rounded-full hover:bg-neutral-100 dark:hover:bg-white/10 flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-white shrink-0 cursor-pointer"
            aria-label="Futa"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <div className="w-px h-5 bg-neutral-200 dark:bg-white/10 shrink-0" />
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('papo_start_voice'))}
          className="w-8 h-8 rounded-xl hover:bg-orange-50 dark:hover:bg-orange-500/15 flex items-center justify-center text-orange-600 transition-colors shrink-0 cursor-pointer"
          aria-label="Ongea na Papo Hero"
          title="Ongea na Papo Hero"
        >
          <Mic className="w-[18px] h-[18px]" strokeWidth={2.2} />
        </button>
      </div>

      {/* 3. CLEAN SYMMETRIC SERVICE GRID (3x3 on Mobile + Full Grid on Desktop) */}
      <section>
        {/* Mobile 3x3 Grid: Top 8 + "Zote" */}
        <div className="grid grid-cols-3 gap-2 sm:hidden">
          {visibleServices.slice(0, 8).map((service, idx) => renderServiceTile(service, idx))}
          <button
            type="button"
            onClick={() => setIsAllServicesOpen(true)}
            className="flex flex-col items-center justify-center text-center gap-2 py-3.5 px-2 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200/70 dark:border-white/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.03)] hover:border-orange-500/25 active:scale-[0.97] transition-all cursor-pointer w-full min-h-[92px]"
          >
            <div className="w-11 h-11 rounded-2xl bg-neutral-100 dark:bg-white/10 flex items-center justify-center">
              <LayoutGrid className="w-6 h-6 text-neutral-700 dark:text-neutral-200" strokeWidth={2} />
            </div>
            <span className="font-semibold text-[12.5px] text-neutral-800 dark:text-neutral-200 leading-tight whitespace-nowrap">
              {t('see_all')}
            </span>
          </button>
        </div>

        {/* Tablet & Desktop Full Grid */}
        <div className="hidden sm:block space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-lg md:text-xl font-bold text-neutral-900 dark:text-white tracking-tight">
              {t('explore_services')}
            </h3>
            <button
              type="button"
              onClick={() => setIsPersonalShopperOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <ShoppingBasket className="w-3.5 h-3.5" />
              <span>Ninunulie Sokoni</span>
            </button>
          </div>
          <div className="grid sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-9 gap-3">
            {visibleServices.map((service, idx) => renderServiceTile(service, idx))}
          </div>
        </div>
      </section>

      {/* Compact Face ID Notice (Single clean strip when not enrolled) */}
      {user && faceStatusChecked && !hasFaceEnrolled && !hasDismissedFaceBanner && (
        <div className="px-3.5 py-3 rounded-2xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/40 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <ScanFace className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-neutral-900 dark:text-amber-100 truncate">
                Weka PapoPay Face ID
              </p>
              <p className="text-[11px] text-neutral-600 dark:text-amber-200/80 truncate">
                Lipa madukani na kwa Wakala kwa haraka.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsFaceRegisterOpen(true)}
              className="h-8 px-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
            >
              Weka
            </button>
            <button
              type="button"
              onClick={() => setHasDismissedFaceBanner(true)}
              className="w-7 h-7 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-neutral-400 flex items-center justify-center cursor-pointer"
              aria-label="Funga"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 4. Nearby Stores (Clean horizontal scroll with styled category fallbacks) */}
      {(vendorModeState.isMultiVendor
        ? vendorModeState.multiVendor.showAllVendorsSection
        : vendorModeState.isHybrid
        ? vendorModeState.hybrid.showAllVendorsSection || Boolean(primarySingleVendor)
        : !(vendorModeState.singleVendor.restrictCatalogToPrimary && primarySingleVendor)) && (
      <section className="space-y-1.5 sm:space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[17px] sm:text-xl font-bold text-neutral-900 dark:text-white tracking-tight">
            {vendorModeState.isHybrid
              ? `${vendorModeState.hybrid.officialBadgeText} & Washirika`
              : t('nearby_stores')}
          </h3>
          {selectedCategory && (
            <button
              type="button"
              onClick={() => setSelectedCategory(null)}
              className="text-xs font-semibold text-orange-600 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t('see_all')}
            </button>
          )}
        </div>

        {/* Clean Category Filter Chips */}
        <div className="flex gap-1.5 sm:gap-2 overflow-x-auto pb-0.5 no-scrollbar -mx-2 px-2 sm:mx-0 sm:px-0">
          <button
            type="button"
            onClick={() => setSelectedCategory(null)}
            className={`h-8 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              selectedCategory === null
                ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border border-neutral-200/80 dark:border-white/10 hover:border-neutral-300'
            }`}
          >
            Zote
          </button>
          {visibleServices
            .filter((s) => s.id !== 'ramani' && s.id !== 'papopay' && s.id !== 'supersplat')
            .map((s) => (
              <button
                key={`filter-${s.id}`}
                type="button"
                onClick={() => setSelectedCategory(s.category === selectedCategory ? null : s.category)}
                className={`h-8 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 cursor-pointer ${
                  selectedCategory === s.category
                    ? 'bg-orange-600 text-white'
                    : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border border-neutral-200/80 dark:border-white/10 hover:border-neutral-300'
                }`}
              >
                <s.icon className="w-3.5 h-3.5" />
                <span>{s.label}</span>
              </button>
            ))}
        </div>

        <div
          ref={storeScrollRef}
          className="flex flex-nowrap overflow-x-auto gap-2 sm:gap-3 pb-0.5 no-scrollbar -mx-2 px-2 sm:mx-0 sm:px-0 snap-x snap-mandatory"
        >
          {isLoading ? (
            Array(3).fill(0).map((_, i) => (
              <div key={`store-skele-${i}`} className="w-[210px] sm:w-[250px] shrink-0 space-y-2">
                <Skeleton className="h-[112px] rounded-2xl" />
                <Skeleton className="h-4 w-3/4 rounded-md" />
                <Skeleton className="h-3 w-1/2 rounded-md" />
              </div>
            ))
          ) : (() => {
            const visibleStores = vendors
              .filter(
                (v) =>
                  v.status === 'active' &&
                  shouldShowVendorInDiscovery(v, businessConfig) &&
                  (!selectedCategory || v.category === selectedCategory) &&
                  (!effectiveSearchQuery.trim() ||
                    v.businessName?.toLowerCase().includes(effectiveSearchQuery.toLowerCase()) ||
                    v.category?.toLowerCase().includes(effectiveSearchQuery.toLowerCase()))
              )
              .map((vendor) => {
                const distance = vendor.location
                  ? calculateDistance(location.lat, location.lng, vendor.location.lat, vendor.location.lng)
                  : 9999;
                return { ...vendor, distance };
              })
              .sort((a, b) => {
                if (vendorModeState.isHybrid && vendorModeState.hybrid.pinFlagshipFirst && vendorModeState.hybrid.primaryVendorId) {
                  const aPin = a.id === vendorModeState.hybrid.primaryVendorId ? 0 : 1;
                  const bPin = b.id === vendorModeState.hybrid.primaryVendorId ? 0 : 1;
                  if (aPin !== bPin) return aPin - bPin;
                }
                return a.distance - b.distance;
              });

            if (visibleStores.length === 0) {
              return (
                <div className="w-full py-8 px-5 text-center bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200/70 dark:border-white/[0.06] flex flex-col items-center justify-center gap-3">
                  <p className="text-neutral-500 dark:text-neutral-400 text-sm">
                    {selectedCategory || effectiveSearchQuery
                      ? 'Hakuna duka linalolingana na chaguo hili.'
                      : 'Hakuna maduka yaliyosajiliwa karibu nawe.'}
                  </p>
                  {!selectedCategory && !effectiveSearchQuery && (
                    <button
                      onClick={seedDemoStoresAndProducts}
                      disabled={isSeeding}
                      className="bg-orange-600 hover:bg-orange-700 text-white font-semibold text-xs px-4 py-2.5 rounded-xl flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{isSeeding ? 'Inasakinisha...' : 'Sakinisha Maduka ya Mfano'}</span>
                    </button>
                  )}
                </div>
              );
            }

            return visibleStores.map((vendor, idx) => {
              const visual = getCategoryVisualStyle(vendor.category);
              const FallbackIcon = getCategoryIcon(vendor.category);
              const coverSrc = vendor.arImageUrl || vendor.bannerUrl || '';
              const coverKey = vendor.id || String(idx);
              const showCoverFallback = !coverSrc || failedVendorCovers[coverKey];
              const showLogoFallback = !vendor.logoUrl || failedVendorLogos[coverKey];
              const ratingCount = Number(vendor.ratingCount || 0);
              const ratingVal = ratingCount > 0 ? Number(vendor.rating || 0).toFixed(1) : '';
              const distLabel = formatDistanceLabel(vendor.distance, Boolean(vendor.location), t('very_close'));
              const catLabel = formatCategoryLabel(vendor.category, language);

              return (
                <div
                  key={`nearby-vendor-${coverKey}`}
                  onClick={() => navigate(`/vendor/${vendor.id}`)}
                  className="w-[215px] sm:w-[255px] shrink-0 snap-start bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200/70 dark:border-white/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.03)] hover:shadow-[0_8px_24px_rgba(0,0,0,0.07)] transition-all overflow-hidden cursor-pointer group active:scale-[0.98]"
                >
                  <div className="h-[104px] sm:h-[120px] relative overflow-hidden">
                    {showCoverFallback ? (
                      <div className={`w-full h-full bg-gradient-to-br ${visual.coverGradient} flex items-center justify-center`}>
                        <FallbackIcon className="w-10 h-10 text-white/40" strokeWidth={1.6} />
                      </div>
                    ) : (
                      <img
                        src={coverSrc}
                        alt={vendor.businessName}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        referrerPolicy="no-referrer"
                        onError={() => setFailedVendorCovers((prev) => ({ ...prev, [coverKey]: true }))}
                      />
                    )}
                    {vendorModeState.isHybrid && vendor.id === vendorModeState.hybrid.primaryVendorId && (
                      <span className="absolute top-2.5 left-2.5 bg-indigo-600 text-white font-semibold px-2 py-0.5 rounded-md text-[10px]">
                        {vendorModeState.hybrid.officialBadgeText}
                      </span>
                    )}
                  </div>

                  <div className="px-3 pb-3 pt-0">
                    <div className="flex items-end justify-between -mt-6 mb-2 relative z-10">
                      <div className="w-11 h-11 rounded-xl bg-white dark:bg-neutral-800 border-2 border-white dark:border-neutral-900 shadow-sm overflow-hidden flex items-center justify-center shrink-0">
                        {showLogoFallback ? (
                          <div className={`w-full h-full ${visual.softBg} ${visual.accentText} font-bold text-xs flex items-center justify-center`}>
                            {getVendorInitials(vendor.businessName)}
                          </div>
                        ) : (
                          <img
                            src={vendor.logoUrl}
                            alt={vendor.businessName}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                            onError={() => setFailedVendorLogos((prev) => ({ ...prev, [coverKey]: true }))}
                          />
                        )}
                      </div>
                      {distLabel && (
                        <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 tabular-nums whitespace-nowrap pb-0.5">
                          {distLabel}
                        </span>
                      )}
                    </div>

                    <h4 className="font-bold text-[14.5px] text-neutral-900 dark:text-white leading-snug truncate group-hover:text-orange-600 transition-colors">
                      {formatVendorTitle(vendor.businessName)}
                    </h4>
                    <div className="flex items-center gap-1.5 mt-0.5 text-xs text-neutral-500 dark:text-neutral-400 min-w-0">
                      {catLabel && <span className="truncate">{catLabel}</span>}
                      {ratingVal && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-0.5 text-neutral-700 dark:text-neutral-200 font-semibold tabular-nums shrink-0">
                            <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                            {ratingVal}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            });
          })()}
        </div>
      </section>
      )}

      {/* Flagship Storefront Banner (Single Vendor or Hybrid Official Store) */}
      {showFlagshipBanner && primarySingleVendor && (
        <section className="px-2 mt-2 md:mt-4">
          <Link to={`/vendor/${primarySingleVendor.id}`} className="block group">
            <Card
              className={`overflow-hidden rounded-3xl text-white shadow-lg border ${
                vendorModeState.isHybrid
                  ? 'border-indigo-500/35 bg-neutral-900'
                  : 'border-orange-500/20 bg-neutral-900'
              }`}
            >
              <CardContent className="p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <img
                    src={
                      primarySingleVendor.logoUrl ||
                      `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(primarySingleVendor.businessName || 'Papo Hapo')}`
                    }
                    alt={primarySingleVendor.businessName}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover shrink-0 bg-neutral-800"
                  />
                  <div className="min-w-0">
                    {vendorModeState.isHybrid && (
                      <p className="text-[11px] font-semibold text-indigo-300 mb-0.5 tracking-wide uppercase">
                        {vendorModeState.hybrid.officialBadgeText}
                      </p>
                    )}
                    <h3 className="text-lg sm:text-xl font-bold truncate">
                      {flagshipTitle}
                    </h3>
                    <p className="text-xs sm:text-sm text-neutral-300 line-clamp-2 mt-0.5">
                      {flagshipSubtitle}
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center justify-center gap-1.5 min-h-[42px] px-5 rounded-xl text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    vendorModeState.isHybrid
                      ? 'bg-indigo-600 group-hover:bg-indigo-500'
                      : 'bg-orange-600 group-hover:bg-orange-500'
                  }`}
                >
                  Ingia Dukani
                  <ChevronRight className="w-4 h-4" />
                </span>
              </CardContent>
            </Card>
          </Link>
        </section>
      )}

      {/* 5. Popular Products (Clean balanced cards, zero giant AR overlay, no awkward white voids) */}
      <section className="space-y-1.5 sm:space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[17px] sm:text-xl font-bold text-neutral-900 dark:text-white tracking-tight">
            {vendorModeState.isSingleVendor && primarySingleVendor
              ? vendorModeState.singleVendor.storefrontTitle.trim() || primarySingleVendor.businessName
              : t('popular_products')}
          </h3>
        </div>
        <div className={
          filteredProducts.length === 1
            ? 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4'
            : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4'
        }>
          {isLoading ? (
            Array(4).fill(0).map((_, i) => (
              <div key={`prod-skele-${i}`} className="space-y-2">
                <Skeleton className="aspect-[4/3] rounded-2xl" />
                <Skeleton className="h-4 w-3/4 rounded-md" />
                <Skeleton className="h-3.5 w-1/2 rounded-md" />
              </div>
            ))
          ) : (
            filteredProducts.map((product, idx) => {
              const isBusTicket =
                product.vendorCategory === 'bus_ticket' ||
                product.category === 'bus_ticket' ||
                product.name.toLowerCase().includes('bus ticket') ||
                product.name.toLowerCase().includes('mwanza tu');

              const rawOrigin = (product as any).origin || 'Dar';
              const rawDestination = (product as any).destination || 'Mwanza';
              const prodKey = product.id || String(idx);
              const prodVendor = vendors.find((v) => v.id === product.vendorId);
              const visual = getCategoryVisualStyle(prodVendor?.category || product.vendorCategory || product.category);
              const FallbackIcon = getCategoryIcon(prodVendor?.category || product.vendorCategory || product.category);
              const showImgFallback = !product.imageUrl || failedProductImages[prodKey];
              const isSingleProductRow = filteredProducts.length === 1;

              const getStationCode = (city: string) => {
                if (!city) return '---';
                const c = city.trim().toUpperCase();
                if (c.includes('DAR')) return 'DAR';
                if (c.includes('MWANZA')) return 'MWZ';
                if (c.includes('ARUSHA')) return 'ARU';
                if (c.includes('DODOMA')) return 'DOM';
                if (c.includes('MOSHI')) return 'MSH';
                if (c.includes('MBEYA')) return 'MBY';
                if (c.includes('MOROGORO')) return 'MRG';
                if (c.includes('KIGOMA')) return 'KIG';
                if (c.includes('MTWARA')) return 'MTW';
                if (c.includes('TANGA')) return 'TGA';
                if (c.includes('IRINGA')) return 'IRG';
                return c.substring(0, 3);
              };

              if (isBusTicket) {
                return (
                  <Link
                    key={`product-${prodKey}`}
                    to={`/product/${product.id}?booking=true`}
                    className="block group bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200/70 dark:border-white/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.03)] overflow-hidden active:scale-[0.98] transition-all"
                  >
                    <div className="h-28 bg-gradient-to-br from-indigo-700 to-blue-900 p-3.5 flex flex-col justify-between text-white">
                      <div className="flex items-center justify-between text-[11px] text-indigo-200 font-medium">
                        <span>Tiketi ya Basi</span>
                        <Bus className="w-4 h-4 text-white/80" />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold">{getStationCode(rawOrigin)}</span>
                        <div className="flex-1 border-t border-dashed border-white/40" />
                        <span className="text-sm font-bold">{getStationCode(rawDestination)}</span>
                      </div>
                      <span className="text-[11px] text-indigo-100 truncate">
                        {rawOrigin} → {rawDestination}
                      </span>
                    </div>
                    <div className="p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="font-bold text-sm text-neutral-900 dark:text-white truncate">{product.name}</h4>
                        <p className="text-xs font-bold text-orange-600 tabular-nums mt-0.5">
                          TZS {product.price.toLocaleString()}
                        </p>
                      </div>
                      <span className="h-8 px-3 rounded-xl bg-indigo-600 text-white text-xs font-semibold flex items-center shrink-0">
                        Kata
                      </span>
                    </div>
                  </Link>
                );
              }

              return (
                <Link
                  key={`product-${prodKey}`}
                  to={`/product/${product.id}`}
                  className={`group bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200/70 dark:border-white/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.03)] hover:shadow-[0_8px_24px_rgba(0,0,0,0.07)] transition-all overflow-hidden active:scale-[0.98] ${
                    isSingleProductRow ? 'flex sm:flex-col items-center sm:items-stretch' : 'flex flex-col'
                  }`}
                >
                  <div className={`relative overflow-hidden shrink-0 ${isSingleProductRow ? 'w-28 h-28 sm:w-full sm:h-36' : 'aspect-[4/3] w-full'}`}>
                    {showImgFallback ? (
                      <div className={`w-full h-full bg-gradient-to-br ${visual.coverGradient} flex items-center justify-center`}>
                        <FallbackIcon className="w-8 h-8 text-white/45" strokeWidth={1.6} />
                      </div>
                    ) : (
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        referrerPolicy="no-referrer"
                        onError={() => setFailedProductImages((prev) => ({ ...prev, [prodKey]: true }))}
                      />
                    )}
                    {product?.model3dUrl && (
                      <span
                        className="absolute top-2 left-2 w-7 h-7 rounded-full bg-black/55 backdrop-blur-sm text-white flex items-center justify-center"
                        title="Ina mwonekano wa 3D"
                      >
                        <Box className="w-3.5 h-3.5" />
                      </span>
                    )}
                    {!isSingleProductRow && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const isFlagship =
                            Boolean(vendorModeState.activePrimaryVendorId) &&
                            product.vendorId === vendorModeState.activePrimaryVendorId;
                          addItem({
                            ...product,
                            vendorName: prodVendor?.businessName || (product as any).vendorName || '',
                            isFlagshipOrder: isFlagship,
                          });
                        }}
                        className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-white dark:bg-neutral-800 text-orange-600 shadow-md flex items-center justify-center hover:bg-orange-600 hover:text-white transition-colors cursor-pointer"
                        aria-label={`Ongeza ${product.name}`}
                      >
                        <Plus className="w-5 h-5" strokeWidth={2.4} />
                      </button>
                    )}
                  </div>

                  <div className={`p-3 flex-1 min-w-0 flex flex-col justify-between gap-2 ${isSingleProductRow ? 'sm:flex-col' : ''}`}>
                    <div className="min-w-0">
                      <h4 className="font-bold text-[14px] text-neutral-900 dark:text-white truncate group-hover:text-orange-600 transition-colors">
                        {formatVendorTitle(product.name)}
                      </h4>
                      {prodVendor?.businessName && (
                        <p className="text-[11.5px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                          {formatVendorTitle(prodVendor.businessName)}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[13.5px] font-bold text-orange-600 tabular-nums whitespace-nowrap">
                        TZS {product.price.toLocaleString()}
                      </p>
                      {isSingleProductRow && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const isFlagship =
                              Boolean(vendorModeState.activePrimaryVendorId) &&
                              product.vendorId === vendorModeState.activePrimaryVendorId;
                            addItem({
                              ...product,
                              vendorName: prodVendor?.businessName || (product as any).vendorName || '',
                              isFlagshipOrder: isFlagship,
                            });
                          }}
                          className="h-9 px-3.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Ongeza</span>
                        </button>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })
          )}
          {!isLoading && filteredProducts.length === 0 && (
            <div className="col-span-full py-8 px-4 text-center bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200/70 dark:border-white/[0.06]">
              <p className="text-neutral-500 dark:text-neutral-400 text-sm">{t('no_products_found')}</p>
            </div>
          )}
        </div>
      </section>

      {/* 6. Popular Services (Clean compact horizontal rows, zero colliding badges) */}
      {(vendorModeState.isMultiVendor
        ? vendorModeState.multiVendor.showAllVendorsSection
        : vendorModeState.isHybrid
        ? vendorModeState.hybrid.showAllVendorsSection || Boolean(primarySingleVendor)
        : !(vendorModeState.singleVendor.restrictCatalogToPrimary && primarySingleVendor)) && (
      <section className="space-y-1.5 sm:space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[17px] sm:text-xl font-bold text-neutral-900 dark:text-white tracking-tight">
            {vendorModeState.isHybrid
              ? `${vendorModeState.hybrid.officialBadgeText} & Washirika`
              : t('popular_services')}
          </h3>
          <Link
            to="/services"
            className="text-xs font-semibold text-orange-600 hover:text-orange-700 flex items-center gap-0.5 whitespace-nowrap shrink-0"
          >
            <span>{t('view_all')}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-3">
          {isLoading ? (
            Array(3).fill(0).map((_, i) => (
              <Skeleton key={`pop-skele-${i}`} className="h-[88px] rounded-2xl" />
            ))
          ) : (
            filteredVendors
              .map((vendor) => {
                const distance = vendor.location
                  ? calculateDistance(location.lat, location.lng, vendor.location.lat, vendor.location.lng)
                  : 9999;
                return { ...vendor, distance };
              })
              .sort((a, b) => {
                if (vendorModeState.isHybrid && vendorModeState.hybrid.pinFlagshipFirst && vendorModeState.hybrid.primaryVendorId) {
                  const aPin = a.id === vendorModeState.hybrid.primaryVendorId ? 0 : 1;
                  const bPin = b.id === vendorModeState.hybrid.primaryVendorId ? 0 : 1;
                  if (aPin !== bPin) return aPin - bPin;
                }
                return a.distance - b.distance;
              })
              .map((vendor, idx) => {
                const vKey = vendor.id || String(idx);
                const visual = getCategoryVisualStyle(vendor.category);
                const showLogoFallback = !vendor.logoUrl || failedVendorLogos[vKey];
                const distLabel = formatDistanceLabel(vendor.distance, Boolean(vendor.location), t('very_close'));
                const catLabel = formatCategoryLabel(vendor.category, language);
                const ratingVal = Number(vendor.rating || 0).toFixed(1);

                return (
                  <Link
                    key={`popular-service-${vKey}`}
                    to={`/vendor/${vendor.id}`}
                    className="flex items-center gap-3.5 p-3 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200/70 dark:border-white/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.03)] hover:shadow-[0_6px_18px_rgba(0,0,0,0.06)] hover:border-orange-500/25 active:scale-[0.99] transition-all group"
                  >
                    <div className={`w-14 h-14 rounded-2xl overflow-hidden shrink-0 flex items-center justify-center ${showLogoFallback ? visual.softBg : 'bg-neutral-100 dark:bg-neutral-800'}`}>
                      {showLogoFallback ? (
                        <span className={`font-bold text-base ${visual.accentText}`}>
                          {getVendorInitials(vendor.businessName)}
                        </span>
                      ) : (
                        <img
                          src={vendor.logoUrl}
                          alt={vendor.businessName}
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                          onError={() => setFailedVendorLogos((prev) => ({ ...prev, [vKey]: true }))}
                        />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <h4 className="font-bold text-[14.5px] text-neutral-900 dark:text-white truncate group-hover:text-orange-600 transition-colors leading-snug">
                        {formatVendorTitle(vendor.businessName)}
                      </h4>
                      <p className="text-[12px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                        {catLabel || vendor.address || ''}
                      </p>
                      <div className="flex items-center gap-1.5 mt-1 text-[11.5px] text-neutral-600 dark:text-neutral-300">
                        <span className="inline-flex items-center gap-0.5 font-semibold tabular-nums whitespace-nowrap">
                          <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                          {ratingVal}
                        </span>
                        {distLabel && (
                          <>
                            <span className="text-neutral-300 dark:text-neutral-600">·</span>
                            <span className="text-orange-600 font-semibold whitespace-nowrap">{distLabel}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-white/10 group-hover:bg-orange-600 text-neutral-600 dark:text-neutral-300 group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </Link>
                );
              })
          )}
        </div>
      </section>
      )}

      {/* Maintenance alert modal */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {maintenanceService && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
            {/* Backdrop wrapper */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMaintenanceService(null)}
              className="absolute inset-0 bg-neutral-950/80 backdrop-blur-md"
            />

            {/* Modal Body card */}
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: "spring", duration: 0.5 }}
              className="w-full max-w-md bg-[#0F0F1A] border border-amber-500/30 rounded-[3rem] p-8 text-white relative overflow-hidden shadow-[0_0_50px_rgba(245,158,11,0.15)] z-10"
            >
              {/* Top ambient glow */}
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-24 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

              <div className="flex flex-col items-center text-center space-y-6 select-none">
                {/* Wrench Animated Warning Icon */}
                <div className="w-20 h-20 rounded-full bg-amber-500/15 border border-amber-500/20 flex items-center justify-center text-amber-400 relative">
                  <div className="absolute inset-0 rounded-full bg-amber-500/5 animate-ping" />
                  <Wrench className="w-10 h-10 animate-pulse relative z-10" />
                </div>

                <div className="space-y-2">
                  <span className="text-[10px] font-black tracking-widest text-amber-400 uppercase bg-amber-500/15 px-3 py-1 rounded-full border border-amber-500/20">
                    HAKUNA HUDUMA KWA SASA 🚨
                  </span>
                  <h3 className="text-2xl font-black uppercase tracking-tight italic font-display pt-2">
                    {maintenanceService.name}
                  </h3>
                  <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-widest leading-none pt-1">
                    Huduma ipo Kwenye Matengenezo
                  </p>
                </div>

                {/* Swahili Main Alert Message */}
                <div className="bg-white/5 border border-white/5 rounded-2xl p-5 text-sm font-semibold text-neutral-200 leading-relaxed text-center">
                  {maintenanceService.message}
                </div>

                <div className="text-[10px] text-neutral-500 font-bold leading-normal">
                  Tunafanya maboresho makubwa ili kuongeza ubora wa huduma hii kwa ajili yako. Tafadhali jaribu baadaye kidogo!
                </div>

                {/* Dismiss Button */}
                <button
                  type="button"
                  onClick={() => setMaintenanceService(null)}
                  className="w-full h-14 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-black uppercase tracking-widest rounded-2xl shadow-xl shadow-amber-900/10 hover:shadow-amber-500/20 transition-all text-xs cursor-pointer"
                >
                  SAWA / NIMEFAHAMU
                </button>
              </div>
            </motion.div>
          </div>
        )}
        </AnimatePresence>,
        document.body
      )}

      {/* PapoPay Biometric Face Registration Modal */}
      <FaceRegistrationModal
        isOpen={isFaceRegisterOpen}
        onClose={() => setIsFaceRegisterOpen(false)}
        uid={user?.uid}
        initialName={profile?.displayName || profile?.fullName || user?.displayName || 'Mteja'}
        initialPhone={profile?.phoneNumber || profile?.phone || ''}
        onSuccess={() => {
          setLocalFaceEnrolled(true);
          setServerFaceEnrolled(true);
          setFaceStatusChecked(true);
          toast.success("Hongera! Uso wako umesajiliwa kikamilifu.", { icon: '🎉' });
        }}
      />

      {/* All Services Bottom Sheet Modal (portaled above header, bottom nav & Papo Hero mascot) */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {isAllServicesOpen && (() => {
            const needsHubBalanceTile = visibleServices.length % 3 === 2;
            const totalDisplayed = visibleServices.length + (needsHubBalanceTile ? 1 : 0);
            return (
              <div
                className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center"
                role="dialog"
                aria-modal="true"
                aria-label={t('all_services')}
              >
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  onClick={() => setIsAllServicesOpen(false)}
                  className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
                />
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', damping: 30, stiffness: 320 }}
                  className="relative z-10 w-full sm:max-w-lg max-h-[86dvh] bg-[#f6f7f9] dark:bg-neutral-950 rounded-t-[28px] sm:rounded-3xl flex flex-col overflow-hidden shadow-2xl"
                >
                  {/* Grab handle + Crisp Header */}
                  <div className="shrink-0 bg-white dark:bg-neutral-900 border-b border-neutral-200/75 dark:border-white/10 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
                    <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
                      <span className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700" />
                    </div>
                    <div className="flex items-center justify-between px-4 sm:px-5 pt-2 sm:pt-4 pb-3.5">
                      <div>
                        <h3 className="text-[17px] font-bold text-neutral-900 dark:text-white leading-tight">
                          {t('all_services')}
                        </h3>
                        <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mt-0.5">
                          {totalDisplayed} huduma za haraka
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsAllServicesOpen(false)}
                        className="w-9 h-9 rounded-full bg-neutral-100 hover:bg-neutral-200 dark:bg-white/10 dark:hover:bg-white/20 flex items-center justify-center text-neutral-600 dark:text-neutral-200 active:scale-95 transition-all cursor-pointer"
                        aria-label="Funga"
                      >
                        <X className="w-4 h-4" strokeWidth={2.3} />
                      </button>
                    </div>
                  </div>

                  {/* Scrollable content (hidden scrollbar keeps 3-column grid symmetric) */}
                  <div
                    className="flex-1 overflow-y-auto overscroll-contain no-scrollbar p-4 space-y-3"
                    style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))' }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setIsAllServicesOpen(false);
                        setIsPersonalShopperOpen(true);
                      }}
                      className="w-full flex items-center justify-between px-4 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white shadow-sm transition-all cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                          <ShoppingBasket className="w-5 h-5" />
                        </div>
                        <div className="text-left min-w-0">
                          <p className="text-sm font-bold leading-tight truncate">Ninunulie Sokoni</p>
                          <p className="text-[11px] text-emerald-50/90 truncate">Tuandikie orodha tukununulie</p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 shrink-0" />
                    </button>

                    <div className="grid grid-cols-3 gap-2.5">
                      {visibleServices.map((service, idx) => renderServiceTile(service, idx, true))}
                      {needsHubBalanceTile && (
                        <Link
                          to="/services"
                          onClick={() => setIsAllServicesOpen(false)}
                          className="flex flex-col items-center justify-center text-center gap-2 py-3.5 px-2 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200/70 dark:border-white/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.03)] hover:shadow-[0_6px_18px_rgba(0,0,0,0.07)] hover:border-orange-500/25 active:scale-[0.97] transition-all group cursor-pointer w-full min-h-[92px]"
                        >
                          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-orange-50 dark:bg-orange-500/15 flex items-center justify-center relative transition-transform duration-200 group-hover:scale-105 group-active:scale-95">
                            <Sparkles className="w-6 h-6 text-orange-600 dark:text-orange-400" strokeWidth={2} />
                          </div>
                          <span className="font-semibold text-[12px] text-neutral-800 dark:text-neutral-200 leading-tight whitespace-nowrap truncate max-w-full">
                            Zaidi
                          </span>
                        </Link>
                      )}
                    </div>
                  </div>
                </motion.div>
              </div>
            );
          })()}
        </AnimatePresence>,
        document.body
      )}

      {/* App/Web Ninunulie Sokoni (Personal Shopper) Modal */}
      <PersonalShopperModal
        isOpen={isPersonalShopperOpen}
        onClose={() => setIsPersonalShopperOpen(false)}
        defaultAddress={location?.address || ''}
      />
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { collection, query, where, onSnapshot, getDocs, limit, addDoc } from 'firebase/firestore';
import { VendorProfile, Product, VendorCategory } from '../types';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { 
  ChevronLeft, Star, Search, Filter, MapPin, ChevronRight,
  Utensils, ShoppingCart, Pill, Package, Car, Scissors, Hotel, ShoppingBag, Bus, Plus,
  Sparkles, Flower, Droplet, User, Smile, Home, Key, Wrench, Zap, Hammer, Paintbrush,
  Wind, Tv, HardHat, Clock, Calendar, CheckCircle2, ShieldCheck, AlertCircle, X,
  Flame, Stethoscope, Shirt, Fuel, CalendarCheck
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useLanguage } from '../LanguageContext';
import { useCart } from '../CartContext';
import { useBusinessConfig } from '../BusinessConfigContext';
import { useAuth } from '../AuthContext';
import { toast } from 'sonner';
import BusBooking from './BusBooking';
import { getAuthHeaders } from '../lib/authHeaders';
import {
  resolveVendorModeState,
  shouldShowProductInDiscovery,
  shouldShowVendorInDiscovery,
  sortProductsForMode,
  sortVendorsForMode,
} from '../lib/vendorMode';

const serviceMapping: Record<string, { category: VendorCategory, labelKey: string, icon: any, color: string }> = {
  'chakula': { category: 'restaurant', labelKey: 'PapoFood', icon: Utensils, color: 'bg-red-500' },
  'sokoni': { category: 'grocery', labelKey: 'PapoMart', icon: ShoppingCart, color: 'bg-green-500' },
  'dawa': { category: 'pharmacy', labelKey: 'PapoMed', icon: Pill, color: 'bg-blue-500' },
  'maduka': { category: 'ecommerce', labelKey: 'PapoMall', icon: ShoppingBag, color: 'bg-purple-500' },
  'teksi': { category: 'taxi', labelKey: 'PapoRide', icon: Car, color: 'bg-yellow-500' },
  'saluni': { category: 'salon', labelKey: 'PapoStyle', icon: Scissors, color: 'bg-pink-500' },
  'hoteli': { category: 'hotel', labelKey: 'PapoStay', icon: Hotel, color: 'bg-indigo-500' },
  'vifurushi': { category: 'parcel', labelKey: 'PapoSend', icon: Package, color: 'bg-orange-500' },
  'bus_ticket': { category: 'bus_ticket', labelKey: 'PapoBus', icon: Bus, color: 'bg-orange-600' },
  'car_rental': { category: 'taxi', labelKey: 'PapoRent', icon: Key, color: 'bg-teal-600' },
  'fundi': { category: 'handyman', labelKey: 'PapoFix', icon: Wrench, color: 'bg-amber-600' },
  'all-stores': { category: 'all' as any, labelKey: 'all_stores', icon: ShoppingBag, color: 'bg-orange-600' },
};

const SALON_SUB_CATEGORIES = [
  { id: 'hair', label: 'Saluni ya Nywele', subLabel: 'Hair salons', icon: Scissors, color: 'text-pink-600', border: 'border-pink-200 hover:border-pink-500 bg-pink-50/20 dark:bg-pink-950/10 dark:border-pink-900/30', iconBg: 'bg-pink-100 dark:bg-pink-900/30' },
  { id: 'nails', label: 'Matunzo ya Kucha', subLabel: 'Nail salons', icon: Sparkles, color: 'text-amber-600', border: 'border-amber-200 hover:border-amber-500 bg-amber-50/20 dark:bg-amber-950/10 dark:border-amber-900/30', iconBg: 'bg-amber-100 dark:bg-amber-900/30' },
  { id: 'makeup', label: 'Urembo na Makeup', subLabel: 'Makeup', icon: Smile, color: 'text-rose-600', border: 'border-rose-200 hover:border-rose-500 bg-rose-50/20 dark:bg-rose-950/10 dark:border-rose-900/30', iconBg: 'bg-rose-100 dark:bg-rose-900/30' },
  { id: 'skin', label: 'Matunzo ya Ngozi', subLabel: 'Skin care', icon: Droplet, color: 'text-emerald-500', border: 'border-emerald-200 hover:border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/10 dark:border-emerald-900/30', iconBg: 'bg-emerald-100 dark:bg-emerald-900/30' },
  { id: 'spa', label: 'Spa na Massage', subLabel: 'Spa', icon: Flower, color: 'text-teal-600', border: 'border-teal-200 hover:border-teal-500 bg-teal-50/20 dark:bg-teal-950/10 dark:border-teal-900/30', iconBg: 'bg-teal-100 dark:bg-teal-900/30' },
  { id: 'body', label: 'Urembo wa Mwili', subLabel: 'Body beauty', icon: User, color: 'text-indigo-600', border: 'border-indigo-200 hover:border-indigo-500 bg-indigo-50/20 dark:bg-indigo-950/10 dark:border-indigo-900/30', iconBg: 'bg-indigo-100 dark:bg-indigo-900/30' }
];

const HANDYMAN_SUB_CATEGORIES = [
  { id: 'electrician', label: 'Fundi Umeme', subLabel: 'Electrician & Wiring', icon: Zap, color: 'text-amber-500', border: 'border-amber-200 hover:border-amber-500 bg-amber-50/20 dark:bg-amber-950/10 dark:border-amber-900/30', iconBg: 'bg-amber-100 dark:bg-amber-900/30' },
  { id: 'plumbing', label: 'Fundi Bomba', subLabel: 'Plumbing & Pipes', icon: Droplet, color: 'text-blue-500', border: 'border-blue-200 hover:border-blue-500 bg-blue-50/20 dark:bg-blue-950/10 dark:border-blue-900/30', iconBg: 'bg-blue-100 dark:bg-blue-900/30' },
  { id: 'carpentry', label: 'Fundi Mbao & Samani', subLabel: 'Carpentry & Locks', icon: Hammer, color: 'text-orange-600', border: 'border-orange-200 hover:border-orange-500 bg-orange-50/20 dark:bg-orange-950/10 dark:border-orange-900/30', iconBg: 'bg-orange-100 dark:bg-orange-900/30' },
  { id: 'painting', label: 'Fundi Rangi', subLabel: 'Painting & Touchup', icon: Paintbrush, color: 'text-purple-600', border: 'border-purple-200 hover:border-purple-500 bg-purple-50/20 dark:bg-purple-950/10 dark:border-purple-900/30', iconBg: 'bg-purple-100 dark:bg-purple-900/30' },
  { id: 'appliances', label: 'AC & Refrigerator', subLabel: 'AC & Friji Repair', icon: Wind, color: 'text-teal-600', border: 'border-teal-200 hover:border-teal-500 bg-teal-50/20 dark:bg-teal-950/10 dark:border-teal-900/30', iconBg: 'bg-teal-100 dark:bg-teal-900/30' },
  { id: 'cleaning', label: 'Usafi & Pest Control', subLabel: 'Deep Cleaning & Fumigation', icon: Sparkles, color: 'text-emerald-600', border: 'border-emerald-200 hover:border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/10 dark:border-emerald-900/30', iconBg: 'bg-emerald-100 dark:bg-emerald-900/30' },
  { id: 'laundry', label: 'Dobi & Kufua Nguo', subLabel: 'Laundry, Dryclean & Ironing', icon: Shirt, color: 'text-sky-600', border: 'border-sky-200 hover:border-sky-500 bg-sky-50/20 dark:bg-sky-950/10 dark:border-sky-900/30', iconBg: 'bg-sky-100 dark:bg-sky-900/30' },
  { id: 'auto_breakdown', label: 'Breakdown & Mafuta', subLabel: 'Mafuta Dharura, Betri & Panja', icon: Fuel, color: 'text-rose-600', border: 'border-rose-200 hover:border-rose-500 bg-rose-50/20 dark:bg-rose-950/10 dark:border-rose-900/30', iconBg: 'bg-rose-100 dark:bg-rose-900/30' },
  { id: 'electronics', label: 'Electronics & TV', subLabel: 'TV & Solar Repair', icon: Tv, color: 'text-red-500', border: 'border-red-200 hover:border-red-500 bg-red-50/20 dark:bg-red-950/10 dark:border-red-900/30', iconBg: 'bg-red-100 dark:bg-red-900/30' },
  { id: 'masonry', label: 'Ujenzi & Paipui', subLabel: 'Masonry & Tiles', icon: HardHat, color: 'text-stone-600', border: 'border-stone-200 hover:border-stone-500 bg-stone-50/20 dark:bg-stone-950/10 dark:border-stone-900/30', iconBg: 'bg-stone-100 dark:bg-stone-900/30' }
];

const EXPRESS_GAS_AND_WATER = [
  {
    id: 'papomart-gas-6kg-refill',
    name: 'Gesi ya Oryx / Taifa Gas 6KG (Kubadili)',
    description: 'Mtungi mdogo wa kupikia (Refill). Tunafuata mtungi wako mtupu na kukuletea uliojaa mlangoni.',
    price: 23000,
    vendorId: 'papomart-gas-express',
    vendorCategory: 'grocery' as VendorCategory,
    category: 'Gesi & Maji',
    imageUrl: 'https://images.unsplash.com/photo-1585771724684-38269d6639fd?auto=format&fit=crop&w=600&q=80',
    inStock: true
  },
  {
    id: 'papomart-gas-15kg-refill',
    name: 'Gesi ya Oryx / Taifa Gas 15KG (Kubadili)',
    description: 'Mtungi mkubwa wa familia (Refill). Uwasilishaji wa haraka ndani ya dakika 30.',
    price: 56000,
    vendorId: 'papomart-gas-express',
    vendorCategory: 'grocery' as VendorCategory,
    category: 'Gesi & Maji',
    imageUrl: 'https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=600&q=80',
    inStock: true
  },
  {
    id: 'papomart-gas-6kg-new',
    name: 'Mtungi Mpya Kamili 6KG + Gesi + Regulator',
    description: 'Kwa wateja wapya: Mtungi mpya wa kilo 6 ukiwa umejaa gesi pamoja na kichwa na mpira.',
    price: 58000,
    vendorId: 'papomart-gas-express',
    vendorCategory: 'grocery' as VendorCategory,
    category: 'Gesi & Maji',
    imageUrl: 'https://images.unsplash.com/photo-1558618666-fcd25c85cd64?auto=format&fit=crop&w=600&q=80',
    inStock: true
  },
  {
    id: 'papomart-water-20l-pack',
    name: 'Maji Safi ya Kunywa (Dumu 20L x 2)',
    description: 'Madumu mawili makubwa ya lita 20 (Jumla Lita 40) yaliyofungwa kwa muhuri salama.',
    price: 7500,
    vendorId: 'papomart-gas-express',
    vendorCategory: 'grocery' as VendorCategory,
    category: 'Gesi & Maji',
    imageUrl: 'https://images.unsplash.com/photo-1548839140-29a749e1cf4d?auto=format&fit=crop&w=600&q=80',
    inStock: true
  }
];

const subCategoryKeywords: Record<string, string[]> = {
  hair: ['hair', 'nywele', 'kinyozi', 'shave', 'cut', 'style', 'kusuka', 'weaving', 'braids', 'piko', 'wig', 'dreadlocks'],
  nails: ['nail', 'kucha', 'manicure', 'pedicure', 'polish', 'gel', 'acrylic', 'tips'],
  makeup: ['makeup', 'urembo', 'eyebrow', 'eyelash', 'foundation', 'wanja', 'poda', 'makeup', 'lipstick', 'mascara'],
  skin: ['skin', 'ngozi', 'facial', 'scrub', 'mask', 'acne', 'cleansing', 'lotion', 'face wash'],
  spa: ['spa', 'massage', 'relax', 'arotherapy', 'body massage', 'therapist', 'steam'],
  body: ['body', 'mwili', 'wax', 'waxing', 'tattoo', 'piercing', 'henna', 'body scrub'],
  electrician: ['electrician', 'umeme', 'wiring', 'switch', 'socket', 'breaker', 'taa', 'fusi', 'solar'],
  plumbing: ['plumbing', 'bomba', 'pipe', 'leak', 'sink', 'toilet', 'shower', 'mita', 'tangi'],
  carpentry: ['carpentry', 'mbao', 'kabati', 'door', 'lock', 'kioo', 'kitanda', 'meza', 'samani'],
  painting: ['painting', 'rangi', 'wall', 'paka', 'nyumba', 'waterproof'],
  appliances: ['ac', 'friji', 'fridge', 'refrigerator', 'aircon', 'washing machine', 'hob', 'oven'],
  cleaning: ['cleaning', 'usafi', 'sofa', 'fumigation', 'pests', 'wadudu', 'carpet', 'kazi za nyumbani'],
  laundry: ['laundry', 'dobi', 'fua', 'kufua', 'pasi', 'ironing', 'dryclean', 'shuka', 'suit', 'carpet'],
  auto_breakdown: ['breakdown', 'mafuta', 'petroli', 'dizeli', 'panja', 'betri', 'tairi', 'gari', 'towing', 'jumpstart'],
  electronics: ['tv', 'television', 'radio', 'solar', 'dishi', 'decoder', 'camera', 'cctv'],
  masonry: ['ujenzi', 'tiles', 'roofing', 'paipui', 'ramani', 'plaster', 'simenti', 'ukuta']
};

export default function ServiceDetail() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { addItem } = useCart();
  const { config: businessConfig } = useBusinessConfig();
  const vendorModeState = resolveVendorModeState(businessConfig);
  const [vendors, setVendors] = useState<VendorProfile[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [viewMode, setViewMode] = useState<'products' | 'vendors'>(id === 'all-stores' ? 'vendors' : 'products');
  const [selectedSubCategory, setSelectedSubCategory] = useState<string | null>(null);
  const [showAllSalonOnce, setShowAllSalonOnce] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [location] = useState(() => {
    const saved = localStorage.getItem('omniserve_user_location');
    return saved ? JSON.parse(saved) : {
      address: '',
      lat: -6.7924,
      lng: 39.2083
    };
  });
  const { user, profile } = useAuth();
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [selectedHandymanSub, setSelectedHandymanSub] = useState<string>('electrician');
  const [bookingVendor, setBookingVendor] = useState<VendorProfile | null>(null);
  const [bookingDesc, setBookingDesc] = useState('');
  const [bookingDateSlot, setBookingDateSlot] = useState('Dharura (~30min)');
  const [bookingAddress, setBookingAddress] = useState(location?.address || 'Kinondoni, Dar es Salaam');
  const [bookingPhone, setBookingPhone] = useState(profile?.phoneNumber || profile?.phone || '');
  const [bookingUrgency, setBookingUrgency] = useState<'emergency' | 'normal' | 'scheduled'>('normal');
  const [bookingPaymentMethod, setBookingPaymentMethod] = useState<'PapoWallet' | 'M-Pesa' | 'Cash'>('PapoWallet');
  const [isSubmittingBooking, setIsSubmittingBooking] = useState(false);
  const [confirmedBookingRef, setConfirmedBookingRef] = useState<string | null>(null);

  // Unified PapoCare (Doctor, Clinic & Home Lab Appointment) inside PapoMed (/service/dawa)
  const [isClinicModalOpen, setIsClinicModalOpen] = useState(false);
  const [clinicVisitMode, setClinicVisitMode] = useState<'hospital' | 'home_lab'>('hospital');
  const [clinicSpecialty, setClinicSpecialty] = useState('Daktari wa Jumla (General Practitioner)');
  const [clinicHospital, setClinicHospital] = useState('Aga Khan / Kairuki Hospital');
  const [clinicSlot, setClinicSlot] = useState('Leo, Saa 10:00 Jioni');
  const [clinicNotes, setClinicNotes] = useState('');
  const [clinicPhone, setClinicPhone] = useState(profile?.phoneNumber || profile?.phone || '');
  const [clinicAddress, setClinicAddress] = useState(location?.address || 'Kinondoni, Dar es Salaam');
  const [clinicPayMethod, setClinicPayMethod] = useState<'PapoWallet' | 'M-Pesa' | 'Cash'>('PapoWallet');
  const [isSubmittingClinic, setIsSubmittingClinic] = useState(false);
  const [confirmedClinicBooking, setConfirmedClinicBooking] = useState<{ ref: string; queueNumber: string; fee: number } | null>(null);

  const [highlightGasShelf, setHighlightGasShelf] = useState(false);

  useEffect(() => {
    const catParam = searchParams.get('cat');
    const tabParam = searchParams.get('tab');
    const filterParam = searchParams.get('filter');

    if (id === 'fundi' && catParam && HANDYMAN_SUB_CATEGORIES.some(c => c.id === catParam)) {
      setSelectedHandymanSub(catParam);
      setIsBookingModalOpen(true);
    }
    if (id === 'dawa' && tabParam === 'clinic') {
      setIsClinicModalOpen(true);
    }
    if (id === 'sokoni' && filterParam === 'gesi') {
      setHighlightGasShelf(true);
    } else {
      setHighlightGasShelf(false);
    }
  }, [id, searchParams]);

  const getHandymanSubFee = (subId: string) => {
    if (subId === 'auto_breakdown' || subId === 'appliances' || subId === 'cleaning') return 15000;
    if (subId === 'laundry') return 12000;
    return 10000;
  };

  const handleCreateHandymanBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingDesc.trim()) {
      toast.error('Tafadhali eleza kazi au tatizo linalohitaji kurekebishwa.');
      return;
    }
    setIsSubmittingBooking(true);
    try {
      const refCode = 'PFX-' + Math.floor(100000 + Math.random() * 900000);
      const subInfo = HANDYMAN_SUB_CATEGORIES.find(s => s.id === selectedHandymanSub);
      const subFee = getHandymanSubFee(selectedHandymanSub);
      const bookingData = {
        orderType: 'booking',
        service: 'PapoFix',
        vendorCategory: 'handyman',
        subCategory: subInfo?.label || selectedHandymanSub,
        description: bookingDesc,
        preferredSlot: bookingDateSlot,
        urgency: bookingUrgency,
        deliveryAddress: bookingAddress || 'Eneo la Mteja',
        customerPhone: bookingPhone || user?.phoneNumber || '0700000000',
        customerName: profile?.fullName || profile?.displayName || user?.email || 'Mteja',
        customerId: user?.uid || 'guest',
        vendorId: bookingVendor?.id || 'papo-fix-express-team',
        vendorName: bookingVendor?.businessName || 'PapoFix Verified Master Fundi',
        status: 'pending',
        createdAt: new Date().toISOString(),
        paymentMethod: bookingPaymentMethod,
        inspectionFee: subFee,
        total: subFee,
        bookingRef: refCode
      };

      const bookingRefDoc = await addDoc(collection(db, 'orders'), bookingData);
      fetch('/api/meta/vendor-order-notify', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          orderId: bookingRefDoc.id,
          orderData: { ...bookingData, id: bookingRefDoc.id, bookingCode: refCode, totalAmount: bookingData.total }
        })
      }).catch(() => {});
      setConfirmedBookingRef(refCode);
      toast.success(`Booking ya ${subInfo?.label || 'Fundi'} imethibitishwa! Ref: ${refCode}`);
    } catch (err: any) {
      console.error('Error creating handyman booking:', err);
      toast.error('Haikufanikiwa kutuma booking. Jaribu tena.');
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  const handleCreateClinicBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinicPhone.trim()) {
      toast.error('Tafadhali weka namba ya simu ili tukutumie namba ya foleni.');
      return;
    }
    setIsSubmittingClinic(true);
    try {
      const refCode = 'PMD-' + Math.floor(100000 + Math.random() * 900000);
      const queueNumber = 'Q-' + Math.floor(100 + Math.random() * 900);
      const fee = clinicVisitMode === 'home_lab' ? 25000 : 20000;
      const bookingData = {
        orderType: 'medical_appointment',
        service: 'PapoMed Care',
        vendorCategory: 'pharmacy',
        subCategory: clinicVisitMode === 'home_lab' ? 'Vipimo vya Maabara Nyumbani' : 'Miadi ya Daktari & Kliniki',
        specialty: clinicSpecialty,
        hospitalOrLab: clinicVisitMode === 'home_lab' ? 'Maabara Inayotembea (Home Visit)' : clinicHospital,
        preferredSlot: clinicSlot,
        queueNumber,
        description: clinicNotes.trim() || `${clinicSpecialty} (${clinicVisitMode === 'home_lab' ? 'Nyumbani' : clinicHospital})`,
        deliveryAddress: clinicVisitMode === 'home_lab' ? (clinicAddress || 'Nyumbani kwa Mteja') : clinicHospital,
        customerPhone: clinicPhone.trim(),
        customerName: profile?.fullName || profile?.displayName || user?.email || 'Mteja wa Afya',
        customerId: user?.uid || 'guest',
        vendorId: 'papomed-care-network',
        vendorName: clinicVisitMode === 'home_lab' ? 'PapoMed Home Lab Team' : clinicHospital,
        status: 'pending',
        createdAt: new Date().toISOString(),
        paymentMethod: clinicPayMethod,
        total: fee,
        bookingRef: refCode
      };

      const docRef = await addDoc(collection(db, 'orders'), bookingData);
      fetch('/api/meta/vendor-order-notify', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          orderId: docRef.id,
          orderData: { ...bookingData, id: docRef.id, bookingCode: refCode, totalAmount: fee }
        })
      }).catch(() => {});
      setConfirmedClinicBooking({ ref: refCode, queueNumber, fee });
      toast.success(`Miadi imethibitishwa! Foleni: ${queueNumber}`);
    } catch (err: any) {
      console.error('Error creating medical appointment:', err);
      toast.error('Imeshindwa kuhifadhi miadi. Jaribu tena.');
    } finally {
      setIsSubmittingClinic(false);
    }
  };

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

  const config = id ? serviceMapping[id] : null;

  useEffect(() => {
    if (!config) {
      setLoading(false);
      return;
    }

    const fetchData = async () => {
      setLoading(true);
      
      try {
        const vendorsRef = collection(db, 'vendors');
        const vQuery = (config.category as any) === 'all' 
          ? query(vendorsRef, where('status', '==', 'active'))
          : query(
              vendorsRef, 
              where('category', '==', config.category),
              where('status', '==', 'active')
            );
        const vendorsSnap = await getDocs(vQuery);
        setVendors(vendorsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as VendorProfile)));

        const productsRef = collection(db, 'products');
        const productsSnap = await getDocs(productsRef);
        setProducts(productsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Product)));
      } catch (error) {
        console.error("Error fetching data:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
    
    const catStr = config.category as string;
    const vQuery = catStr === 'all'
      ? query(collection(db, 'vendors'), where('status', '==', 'active'))
      : query(collection(db, 'vendors'), where('category', '==', config.category), where('status', '==', 'active'));

    const vUnsub = onSnapshot(vQuery, (snapshot) => {
      setVendors(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as VendorProfile)));
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'vendors');
    });

    const pUnsub = onSnapshot(collection(db, 'products'), (snapshot) => {
      setProducts(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Product)));
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'products');
    });

    return () => {
      vUnsub();
      pUnsub();
    };
  }, [id, config]);

  if (!config) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <h2 className="text-xl font-bold">Service not found</h2>
        <Button onClick={() => navigate('/')} className="mt-4">Back to Home</Button>
      </div>
    );
  }

  const matchedProducts = products.filter(p => {
    if (p.hidden === true) {
      return false;
    }
    const currentServiceId = id || '';
    const sState = businessConfig?.services?.[currentServiceId];
    if (sState && sState.enabled === false) {
      return false;
    }
    if (sState?.maintenance === true && sState?.hideProductsDuringMaintenance === true) {
      return false;
    }

    const vendor = vendors.find(v => v.id === p.vendorId);
    if (vendor && vendor.hideProducts === true) {
      return false;
    }
    const isSalon = p.vendorCategory === 'salon' || p.category === 'salon' || vendors.some(v => v.id === p.vendorId);
    if (config.category === 'salon') {
      if (!isSalon) return false;
      if (selectedSubCategory) {
        const keywords = subCategoryKeywords[selectedSubCategory] || [];
        const matchesKeyword = keywords.some(kw => 
          p.name.toLowerCase().includes(kw) || 
          p.description.toLowerCase().includes(kw) || 
          (p.category || '').toLowerCase().includes(kw)
        );
        return matchesKeyword;
      }
      return true;
    }
    return (
      (config.category as any) === 'all' ||
      p.vendorCategory === config.category || 
      vendors.some(v => v.id === p.vendorId)
    );
  });

  const filteredProducts = sortProductsForMode(
    matchedProducts.filter(
      (p) =>
        shouldShowProductInDiscovery(p, businessConfig) &&
        (p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          p.description.toLowerCase().includes(searchQuery.toLowerCase()))
    ),
    businessConfig
  );

  const filteredVendors = sortVendorsForMode(
    vendors.filter((v) => {
      if (!shouldShowVendorInDiscovery(v, businessConfig)) return false;
      const matchesSearch = v.businessName.toLowerCase().includes(searchQuery.toLowerCase());
      if (!matchesSearch) return false;
      
      if (config.category === 'salon' && selectedSubCategory) {
        const keywords = subCategoryKeywords[selectedSubCategory] || [];
        const hasMatchingProduct = products.some(p => 
          p.vendorId === v.id && 
          keywords.some(kw => 
            p.name.toLowerCase().includes(kw) || 
            (p.category || '').toLowerCase().includes(kw)
          )
        );
        const matchesVendorText = keywords.some(kw => 
          v.businessName.toLowerCase().includes(kw) || 
          v.description.toLowerCase().includes(kw)
        );
        return hasMatchingProduct || matchesVendorText;
      }
      return true;
    }),
    businessConfig
  );

  return (
    <div className="pb-20 space-y-4 px-1 sm:px-4">
      {/* Header */}
      {id !== 'saluni' && (
        <div className="sticky top-0 z-10 bg-white/80 backdrop-blur-md pt-4 pb-2 -mx-1 px-2 mb-4 border-b border-neutral-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => {
                if (id === 'saluni' && (selectedSubCategory || showAllSalonOnce)) {
                  setSelectedSubCategory(null);
                  setShowAllSalonOnce(false);
                } else {
                  navigate(-1);
                }
              }}
              className="p-2 hover:bg-neutral-100 rounded-full transition-colors"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <div>
              <h1 className="text-xl font-black italic uppercase tracking-tighter">
                {t(config.labelKey) || config.labelKey}
              </h1>
              {id === 'saluni' ? (
                (selectedSubCategory || showAllSalonOnce) ? (
                  <p className="text-[10px] uppercase font-bold text-pink-600 tracking-widest animate-fade-in">
                    {selectedSubCategory 
                      ? `${SALON_SUB_CATEGORIES.find(s => s.id === selectedSubCategory)?.label || ''}: ${filteredVendors.length} Saluni` 
                      : `Saluni Zote: ${filteredVendors.length} Saluni`
                    }
                  </p>
                ) : null
              ) : (
                <p className="text-[10px] uppercase font-bold text-neutral-400 tracking-widest">
                  {id === 'all-stores' 
                    ? `Explore our complete collection of ${vendors.length} Stores`
                    : `${vendors.length} Businesses • ${matchedProducts.length} Items`
                  }
                </p>
              )}
            </div>
          </div>
          {config.category === 'bus_ticket' ? (
            <button 
              id="btn-tiketi-zangu"
              onClick={() => navigate('/my-orders')}
              className={`p-2.5 px-3.5 rounded-2xl text-white shadow-lg ${config.color} hover:brightness-110 active:scale-95 transition-all flex items-center gap-2 cursor-pointer border border-white/20`}
              title="Angalia Tiketi Zangu / View My Tickets"
            >
              <div className="flex flex-col items-end text-right leading-none">
                <span className="text-[8px] font-black uppercase tracking-widest text-orange-200 opacity-90">Tiketi</span>
                <span className="text-[11px] font-black uppercase italic tracking-tight text-white">Zangu</span>
              </div>
              <config.icon className="w-5 h-5" />
            </button>
          ) : (
            <div className={`p-3 rounded-2xl text-white shadow-lg ${config.color}`}>
              <config.icon className="w-6 h-6" />
            </div>
          )}
        </div>
      )}

      {config.category === 'bus_ticket' ? (
        <BusBooking vendors={vendors} products={matchedProducts} />
      ) : id === 'saluni' && !selectedSubCategory && !showAllSalonOnce ? (
        <div className="flex flex-col items-center justify-center py-6 px-3 text-center space-y-6 animate-fade-in font-sans">
          {/* Top Custom Back to Dashboard button */}
          <div className="w-full flex justify-start mb-2 px-1">
            <button
              onClick={() => navigate(-1)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-900 dark:hover:bg-neutral-805 text-neutral-800 dark:text-neutral-200 font-black text-xs uppercase tracking-widest transition-all active:scale-95 duration-200 shadow-sm"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Rudi Nyumbani</span>
            </button>
          </div>

          <div className="space-y-2 mt-4 animate-in fade-in slide-in-from-top-4 duration-500">
            <span className="text-pink-600 font-extrabold text-xs uppercase tracking-widest block font-display">Welcome</span>
            <h2 className="text-2xl min-[400px]:text-3xl font-black text-neutral-900 dark:text-white tracking-tight uppercase italic leading-none">
              What are you looking for?
            </h2>
            <p className="text-[10px] min-[400px]:text-xs text-neutral-500 max-w-sm mx-auto font-bold uppercase tracking-wide">
              Chagua huduma unayotaka ili kupata wataalamu wa saluni karibu nawe
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 max-w-xl w-full">
            {SALON_SUB_CATEGORIES.map((sub, i) => {
              const IconComponent = sub.icon;
              return (
                <motion.button
                  key={sub.id}
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.05 * i }}
                  whileHover={{ y: -4, scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    setSelectedSubCategory(sub.id);
                    setViewMode('vendors'); // Default to salons for the subcategory
                  }}
                  className={`p-4 min-[420px]:p-5 rounded-[2rem] border-2 bg-white dark:bg-neutral-900 transition-all flex flex-col items-center justify-center text-center space-y-3 shadow-sm min-h-[140px] h-full ${sub.border} group`}
                >
                  <div className={`p-3 rounded-2xl ${sub.iconBg} transition-transform group-hover:scale-110 duration-300`}>
                    <IconComponent className={`w-6 h-6 ${sub.color}`} />
                  </div>
                  <div className="space-y-0.5">
                    <h4 className="font-black text-xs min-[400px]:text-sm text-neutral-950 dark:text-white tracking-tight uppercase italic leading-none truncate w-full">
                      {sub.label}
                    </h4>
                    <span className="text-[9px] font-bold text-neutral-400 uppercase tracking-wider block">
                      {sub.subLabel}
                    </span>
                  </div>
                </motion.button>
              );
            })}
          </div>

          <div className="pt-2 animate-in fade-in duration-700">
            <Button 
              variant="outline" 
              onClick={() => {
                setShowAllSalonOnce(true);
                setViewMode('vendors');
              }}
              className="text-pink-600 border-pink-200 hover:bg-pink-50 hover:text-pink-700 font-extrabold text-xs uppercase tracking-widest gap-2 rounded-[20px] dark:border-pink-900/30 dark:hover:bg-pink-950/20"
            >
              Angalia Saluni Zote / View All Salons <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      ) : (id === 'fundi' || config?.category === 'handyman') && !selectedSubCategory && !showAllSalonOnce ? (
        <div className="flex flex-col items-center justify-center py-6 px-3 text-center space-y-6 animate-fade-in font-sans">
          <div className="w-full flex justify-start mb-2 px-1">
            <button
              onClick={() => navigate(-1)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 font-black text-xs uppercase tracking-widest transition-all active:scale-95 duration-200 shadow-sm"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Rudi Nyumbani</span>
            </button>
          </div>

          <div className="w-full max-w-xl bg-gradient-to-br from-amber-500/10 via-orange-500/10 to-amber-600/10 dark:from-amber-500/20 dark:to-orange-600/20 p-5 rounded-[2.5rem] border border-amber-500/20 text-left relative overflow-hidden shadow-lg">
            <div className="flex items-center gap-3 mb-2">
              <div className="p-3 bg-amber-500 text-white rounded-2xl shadow-md">
                <Wrench className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400 block">PapoFix Masters</span>
                <h3 className="text-xl font-black uppercase italic tracking-tight text-neutral-900 dark:text-white leading-tight">
                  Home Services & Handyman
                </h3>
              </div>
            </div>
            <p className="text-xs text-neutral-600 dark:text-neutral-300 font-medium mb-4">
              Pata Mafundi walioidhinishwa kwa kurekebisha Umeme, Bomba, AC, Friji, Ujenzi na Usafi kwa bei nafuu na uhakika.
            </p>
            <button
              onClick={() => {
                setSelectedHandymanSub('electrician');
                setIsBookingModalOpen(true);
              }}
              className="w-full py-3.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-md active:scale-98 transition-all flex items-center justify-center gap-2"
            >
              <Wrench className="w-4 h-4" />
              <span>Weka Miadi ya Fundi Sasa</span>
            </button>
          </div>

          <div className="space-y-1 mt-2">
            <h2 className="text-xl font-black text-neutral-900 dark:text-white tracking-tight uppercase italic">
              Unahitaji Fundi wa Aina Gani?
            </h2>
            <p className="text-[10px] text-neutral-500 font-bold uppercase tracking-wide">
              Chagua huduma kupata wataalamu waliokaguliwa
            </p>
          </div>

          <div className="grid grid-cols-2 min-[480px]:grid-cols-4 gap-3 max-w-2xl w-full">
            {HANDYMAN_SUB_CATEGORIES.map((sub, i) => {
              const IconComponent = sub.icon;
              return (
                <motion.button
                  key={sub.id}
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.04 * i }}
                  whileHover={{ y: -4, scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    setSelectedHandymanSub(sub.id);
                    setIsBookingModalOpen(true);
                  }}
                  className={`p-3 min-[420px]:p-4 rounded-[1.8rem] border-2 bg-white dark:bg-neutral-900 transition-all flex flex-col items-center justify-center text-center space-y-2 shadow-sm min-h-[120px] h-full ${sub.border} group`}
                >
                  <div className={`p-2.5 rounded-2xl ${sub.iconBg} transition-transform group-hover:scale-110 duration-300`}>
                    <IconComponent className={`w-5 h-5 ${sub.color}`} />
                  </div>
                  <div className="space-y-0.5">
                    <h4 className="font-black text-[11px] text-neutral-950 dark:text-white tracking-tight uppercase italic leading-none truncate w-full">
                      {sub.label}
                    </h4>
                    <span className="text-[8px] font-bold text-neutral-400 uppercase tracking-wider block truncate">
                      {sub.subLabel}
                    </span>
                  </div>
                </motion.button>
              );
            })}
          </div>

          <div className="pt-1">
            <Button 
              variant="outline" 
              onClick={() => {
                setShowAllSalonOnce(true);
                setViewMode('vendors');
              }}
              className="text-amber-600 border-amber-200 hover:bg-amber-50 hover:text-amber-700 font-extrabold text-xs uppercase tracking-widest gap-2 rounded-[20px] dark:border-amber-900/30 dark:hover:bg-amber-950/20"
            >
              Angalia Mafundi Wote / View All Handymen <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Handyman Horizontal Sub-category Switcher */}
          {(id === 'fundi' || config?.category === 'handyman') && (selectedSubCategory || showAllSalonOnce) && (
            <div className="flex gap-2 items-center overflow-x-auto pb-4 pt-1 -mx-1 px-1 scrollbar-none sticky top-0 z-20 bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md">
              <button
                onClick={() => {
                  setSelectedSubCategory(null);
                  setShowAllSalonOnce(false);
                }}
                className="px-4 py-2.5 rounded-full text-xs font-black uppercase tracking-wider transition-all duration-300 flex items-center gap-1.5 whitespace-nowrap border bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-900 border-neutral-200 dark:border-white/5 text-neutral-800 dark:text-neutral-200 active:scale-95 duration-200"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Rudi nyuma</span>
              </button>
              <button
                onClick={() => {
                  setIsBookingModalOpen(true);
                }}
                className="px-4 py-2.5 rounded-full text-xs font-black uppercase tracking-wider transition-all duration-300 whitespace-nowrap bg-amber-500 text-white shadow-md hover:bg-amber-600 flex items-center gap-1.5"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Weka Miadi (Book)</span>
              </button>
              {HANDYMAN_SUB_CATEGORIES.map((sub) => {
                const IconComponent = sub.icon;
                const isSelected = selectedSubCategory === sub.id;
                return (
                  <button
                    key={`switcher-${sub.id}`}
                    onClick={() => {
                      setSelectedSubCategory(sub.id);
                      setSelectedHandymanSub(sub.id);
                    }}
                    className={`px-3.5 py-2 rounded-full text-xs font-bold uppercase tracking-wider transition-all duration-300 flex items-center gap-2 whitespace-nowrap border ${
                      isSelected
                        ? 'bg-amber-500 border-amber-500 text-white shadow-lg shadow-amber-500/20 font-black'
                        : 'bg-neutral-50 border-neutral-200 dark:bg-neutral-900 dark:border-white/5 text-neutral-600 dark:text-neutral-400 hover:border-amber-500/50'
                    }`}
                  >
                    <IconComponent className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : sub.color}`} />
                    <span>{sub.label}</span>
                  </button>
                );
              })}
            </div>
          )}
          {/* Salon Horizontal Sub-category Switcher */}
          {id === 'saluni' && (selectedSubCategory || showAllSalonOnce) && (
            <div className="flex gap-2 items-center overflow-x-auto pb-4 pt-1 -mx-1 px-1 scrollbar-none sticky top-0 z-20 bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md">
              <button
                onClick={() => {
                  setSelectedSubCategory(null);
                  setShowAllSalonOnce(false);
                }}
                className="px-4 py-2.5 rounded-full text-xs font-black uppercase tracking-wider transition-all duration-300 flex items-center gap-1.5 whitespace-nowrap border bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-900 border-neutral-200 dark:border-white/5 text-neutral-800 dark:text-neutral-200 active:scale-95 duration-200"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Rudi nyuma</span>
              </button>
              <button
                onClick={() => {
                  setSelectedSubCategory(null);
                  setShowAllSalonOnce(true);
                }}
                className={`px-4 py-2.5 rounded-full text-xs font-black uppercase tracking-wider transition-all duration-300 whitespace-nowrap border ${
                  !selectedSubCategory
                    ? 'bg-pink-600 border-pink-600 text-white shadow-lg shadow-pink-600/20 font-black'
                    : 'bg-neutral-50 border-neutral-200 dark:bg-neutral-900 dark:border-white/5 text-neutral-600 dark:text-neutral-400 hover:border-pink-500/50'
                }`}
              >
                Zote (All Salons)
              </button>
              {SALON_SUB_CATEGORIES.map((sub) => {
                const IconComponent = sub.icon;
                const isSelected = selectedSubCategory === sub.id;
                return (
                  <button
                    key={`switcher-${sub.id}`}
                    onClick={() => {
                      setSelectedSubCategory(sub.id);
                      setShowAllSalonOnce(false);
                    }}
                    className={`px-4 py-2.5 rounded-full text-xs font-black uppercase tracking-wider transition-all duration-300 flex items-center gap-2 whitespace-nowrap border ${
                      isSelected
                        ? 'bg-pink-600 border-pink-600 text-white shadow-lg shadow-pink-600/20 font-black'
                        : 'bg-neutral-50 border-neutral-200 dark:bg-neutral-900 dark:border-white/5 text-neutral-600 dark:text-neutral-400 hover:border-pink-500/50'
                    }`}
                  >
                    <IconComponent className="w-3.5 h-3.5" />
                    <span>{sub.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Unified PapoCare Banner inside PapoMed (/service/dawa) */}
          {id === 'dawa' && (
            <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-sky-600 rounded-3xl p-4 sm:p-5 text-white shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-2xl bg-white/20 backdrop-blur-md shrink-0">
                  <Stethoscope className="w-6 h-6" />
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-sky-100 block">
                    PapoCare + PapoMed • Afya Kamili
                  </span>
                  <h3 className="text-sm sm:text-base font-black uppercase italic leading-tight">
                    Weka Miadi ya Daktari, Kliniki au Vipimo Nyumbani
                  </h3>
                  <p className="text-[11px] text-blue-100 mt-0.5">
                    Pata namba ya foleni ya hospitali mapema au agiza mhudumu wa maabara afike kuchukua sampuli nyumbani.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setConfirmedClinicBooking(null);
                  setIsClinicModalOpen(true);
                }}
                className="px-4 py-2.5 rounded-2xl bg-white text-blue-700 hover:bg-blue-50 font-black text-xs uppercase tracking-wider shadow-md shrink-0 flex items-center justify-center gap-1.5 active:scale-95 transition-all"
              >
                <CalendarCheck className="w-4 h-4" />
                <span>Weka Miadi / Vipimo</span>
              </button>
            </div>
          )}

          {/* Unified Express Cooking Gas & 20L Water Shelf inside PapoMart (/service/sokoni) */}
          {id === 'sokoni' && (
            <div className={`rounded-3xl border p-4 space-y-3 transition-all ${
              highlightGasShelf
                ? 'border-orange-500 bg-orange-50/80 dark:bg-orange-950/30 shadow-lg ring-2 ring-orange-400/50'
                : 'border-emerald-200 dark:border-emerald-900/40 bg-emerald-50/40 dark:bg-emerald-950/15'
            }`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-orange-500 text-white shadow-sm">
                    <Flame className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs sm:text-sm font-black uppercase italic tracking-tight text-neutral-900 dark:text-white">
                      Gesi ya Kupikia (6kg / 15kg) & Maji ya Madumu 20L
                    </h3>
                    <p className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400">
                      Express 30-min Delivery • Oryx, Taifa Gas & Maji Safi
                    </p>
                  </div>
                </div>
                <Badge className="bg-orange-500 text-white border-none text-[9px] font-black uppercase">
                  Express
                </Badge>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                {EXPRESS_GAS_AND_WATER.map((item) => (
                  <div
                    key={item.id}
                    className="bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800 rounded-2xl p-3 flex flex-col justify-between gap-2 shadow-xs"
                  >
                    <div>
                      <p className="text-[11px] font-black text-neutral-900 dark:text-white leading-snug line-clamp-2">
                        {item.name}
                      </p>
                      <p className="text-[10px] text-neutral-500 line-clamp-2 mt-0.5">{item.description}</p>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-neutral-100 dark:border-neutral-800">
                      <span className="text-xs font-black text-orange-600">
                        TZS {item.price.toLocaleString()}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          addItem(item as unknown as Product);
                          toast.success(`${item.name} imeongezwa kwenye kikapu!`);
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1 active:scale-95 transition-all"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Agiza</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Search & Filter */}
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
              <input 
                type="text"
                placeholder={
                  vendorModeState.isSingleVendor
                    ? 'Tafuta bidhaa dukani...'
                    : t('search_placeholder') || 'Tafuta bidhaa au maduka...'
                }
                className="w-full h-11 pl-10 pr-4 bg-neutral-100 dark:bg-neutral-900 border-none rounded-xl text-sm focus:ring-2 focus:ring-orange-500"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          {id !== 'all-stores' && !vendorModeState.isSingleVendor && (
            <div className="flex p-1 bg-neutral-105 dark:bg-neutral-900 border border-neutral-100 dark:border-white/5 rounded-2xl relative">
              <button
                onClick={() => setViewMode('products')}
                className={`flex-1 py-3 text-[10px] min-[360px]:text-xs font-black uppercase tracking-widest rounded-xl transition-all relative z-10 ${
                  viewMode === 'products' ? 'text-pink-600 font-extrabold' : 'text-neutral-500'
                }`}
              >
                {id === 'saluni' ? 'Huduma (Services)' : (t('products') || 'Products')}
              </button>
              <button
                onClick={() => setViewMode('vendors')}
                className={`flex-1 py-3 text-[10px] min-[360px]:text-xs font-black uppercase tracking-widest rounded-xl transition-all relative z-10 ${
                  viewMode === 'vendors' ? 'text-pink-600 font-extrabold' : 'text-neutral-500'
                }`}
              >
                {id === 'saluni' ? 'Saluni (Salons)' : (t('businesses') || 'Businesses')}
              </button>
              <motion.div
                animate={{ x: viewMode === 'products' ? '0%' : '100%' }}
                transition={{ type: "spring", stiffness: 300, damping: 30 }}
                className="absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] bg-white dark:bg-neutral-800 rounded-xl shadow-sm border border-neutral-200 dark:border-white/5"
              />
            </div>
          )}

          {/* Content */}
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 space-y-4">
              <div className="w-10 h-10 border-4 border-orange-500 border-t-transparent rounded-full animate-spin"></div>
              <p className="text-sm text-neutral-500">Loading catalog...</p>
            </div>
          ) : (
            <div className="space-y-6">
              <AnimatePresence mode="wait">
                {viewMode === 'products' ? (
                  <motion.div
                    key="prod-list"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4"
                  >
                    {filteredProducts.map((product, idx) => (
                      <Link 
                        key={`svc-prod-${product.id}-${idx}`} 
                        to={product.vendorCategory === 'bus_ticket' || product.category === 'bus_ticket' || product.name.toLowerCase().includes('bus ticket') ? '/service/bus_ticket' : `/product/${product.id}`}
                        className="block group"
                      >
                        <Card className="overflow-hidden rounded-3xl border-neutral-100 shadow-sm hover:shadow-lg transition-all h-full relative group/card">
                          <div className="h-40 relative overflow-hidden">
                            <img 
                              src={product.imageUrl || 'https://picsum.photos/seed/food/400'} 
                              alt={product.name} 
                              className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" 
                              referrerPolicy="no-referrer"
                            />
                            <button
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                const prodVendor = vendors.find((v) => v.id === product.vendorId);
                                const isFlagship =
                                  Boolean(vendorModeState.activePrimaryVendorId) &&
                                  product.vendorId === vendorModeState.activePrimaryVendorId;
                                addItem({
                                  ...product,
                                  vendorName: prodVendor?.businessName || (product as any).vendorName || '',
                                  isFlagshipOrder: isFlagship,
                                });
                              }}
                              className="absolute bottom-2 right-2 w-10 h-10 bg-white dark:bg-neutral-800 rounded-xl shadow-xl flex items-center justify-center text-orange-600 hover:bg-orange-600 hover:text-white transition-all transform z-10"
                            >
                              <Plus className="w-5 h-5" />
                            </button>
                          </div>
                          <CardContent className="p-4">
                            <h4 className="font-bold text-sm text-neutral-900 truncate group-hover:text-orange-600 transition-colors uppercase italic">{product.name}</h4>
                            <div className="flex items-center justify-between mt-1">
                              <p className="text-xs text-orange-600 font-black">
                                 TZS {product.price.toLocaleString()}
                              </p>
                              {!vendorModeState.isSingleVendor && (() => {
                                const isFlagship =
                                  vendorModeState.isHybrid &&
                                  Boolean(vendorModeState.hybrid.primaryVendorId) &&
                                  product.vendorId === vendorModeState.hybrid.primaryVendorId;
                                return (
                                  <p
                                    className={`text-[8px] font-bold uppercase truncate max-w-[50%] ${
                                      isFlagship ? 'text-indigo-600 dark:text-indigo-400' : 'text-neutral-400'
                                    }`}
                                  >
                                    {isFlagship
                                      ? vendorModeState.hybrid.officialBadgeText
                                      : vendors.find((v) => v.id === product.vendorId)?.businessName || 'Mshirika'}
                                  </p>
                                );
                              })()}
                            </div>
                          </CardContent>
                        </Card>
                      </Link>
                    ))}
                    {filteredProducts.length === 0 && (
                      <div className="col-span-full py-20 text-center space-y-3">
                        <p className="text-neutral-400 italic text-sm">No products found for this service.</p>
                      </div>
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="vend-list"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="grid grid-cols-3 sm:grid-cols-2 lg:grid-cols-3 gap-1 sm:gap-6 md:gap-8"
                  >
                    {filteredVendors
                      .map(vendor => {
                        const distance = vendor.location 
                          ? calculateDistance(location.lat, location.lng, vendor.location.lat, vendor.location.lng)
                          : 9999;
                        return { ...vendor, distance };
                      })
                      .sort((a, b) => a.distance - b.distance)
                      .map((vendor, idx) => (
                      <motion.div
                        key={`svc-vend-${vendor.id}-${idx}`}
                        initial={{ opacity: 0, y: 20 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true }}
                        transition={{ delay: 0.05 * idx }}
                        whileHover={{ y: -5 }}
                      >
                        <Link to={`/vendor/${vendor.id}`} className="group block h-full">
                          <div className="relative h-full bg-white dark:bg-neutral-900 rounded-xl sm:rounded-[2.5rem] border border-neutral-100 dark:border-white/5 shadow-sm sm:shadow-[0_20px_50px_rgba(0,0,0,0.06)] group-hover:shadow-[0_20px_40px_rgba(234,88,12,0.1)] transition-all duration-500 overflow-hidden group/card border-b-2 sm:border-b-4 border-b-neutral-100 active:scale-[0.98]">
                            <div className="h-20 sm:h-40 md:h-48 relative overflow-hidden">
                              <img 
                                src={vendor.bannerUrl || 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=600&q=80'} 
                                alt={vendor.businessName} 
                                className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-1000 ease-out"
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=600&q=80';
                                }}
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent" />
                              
                              {/* Category Badge - Hidden on mobile */}
                              <div className="absolute top-2 right-2 sm:top-5 sm:right-5 hidden sm:block">
                                 <Badge className="bg-orange-600 text-white font-black px-4 py-1.5 rounded-full text-[9px] uppercase border-none shadow-xl shadow-orange-600/30 tracking-widest">
                                    {vendor.category}
                                 </Badge>
                              </div>
                            </div>

                            {/* Logo Overlap - Moved out of overflow-hidden div with better positioning */}
                            <div className="absolute top-[3.5rem] sm:top-[7.5rem] left-1.5 sm:left-6 z-10">
                              <div className="w-8 h-8 sm:w-20 sm:h-20 rounded-lg sm:rounded-3xl bg-white dark:bg-neutral-800 p-1 sm:p-1.5 shadow-md border border-white dark:border-neutral-800">
                                <img 
                                  key={vendor.logoUrl || `dicebear-${vendor.businessName}`}
                                  src={vendor.logoUrl || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(vendor.businessName || 'vendor')}`} 
                                  alt="Logo" 
                                  className="w-full h-full object-contain rounded-md sm:rounded-2xl"
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(vendor.businessName || 'vendor')}`;
                                  }}
                                  referrerPolicy="no-referrer"
                                />
                              </div>
                            </div>

                            <div className="pt-6 sm:pt-14 p-1.5 sm:pt-10 sm:p-8 space-y-1 sm:space-y-4">
                              <div>
                                <h4 className="font-black text-[10px] min-[400px]:text-[12px] sm:text-2xl text-neutral-900 dark:text-white group-hover:text-orange-600 transition-colors uppercase italic tracking-tighter leading-none truncate mb-1 sm:mb-2">{vendor.businessName}</h4>
                                <div className="flex items-center gap-1 sm:gap-3">
                                  <div className="flex items-center gap-0.5 sm:gap-1.5 bg-orange-50 dark:bg-orange-950/30 px-1 sm:px-2 py-0.5 rounded-sm">
                                    <Star className="w-2 sm:w-3.5 h-2 sm:h-3.5 text-orange-600 fill-current" />
                                    <span className="text-[8px] sm:text-[11px] font-black text-orange-600">{Number(vendor.rating || 0).toFixed(1)}</span>
                                    <span className="text-[6px] sm:text-[9px] text-orange-400 font-bold ml-0.5">({Number(vendor.ratingCount || 0)})</span>
                                  </div>
                                  <button 
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (vendor.location) {
                                        const originStr = location ? `&origin=${location.lat},${location.lng}` : '';
                                        window.open(`https://www.google.com/maps/dir/?api=1${originStr}&destination=${vendor.location.lat},${vendor.location.lng}`, '_blank');
                                      }
                                    }}
                                    className="flex items-center gap-0.5 sm:gap-1.5 bg-green-50 dark:bg-green-950/30 px-1 sm:px-2 py-0.5 rounded-sm hover:bg-green-100 transition-colors"
                                    title="Get directions"
                                  >
                                    <MapPin className="w-2 sm:w-3.5 h-2 sm:h-3.5 text-green-600" />
                                    <span className="text-[8px] sm:text-[11px] font-black text-green-600 uppercase tracking-tighter">
                                      {vendor.distance < 0.5 
                                        ? `${(vendor.distance * 1000).toFixed(0)}m` 
                                        : `${vendor.distance.toFixed(1)}km`}
                                    </span>
                                  </button>
                                </div>
                              </div>
                              
                              <div className="pt-1.5 border-t border-neutral-100 dark:border-white/5 flex items-center justify-between">
                                <p className="text-[8px] sm:text-[10px] text-neutral-400 font-bold uppercase tracking-widest hidden md:block">{t('open_now') || 'Open Now'}</p>
                                <div className="flex items-center gap-1 sm:gap-2 text-orange-600 group-hover:translate-x-1 transition-transform ml-auto">
                                  <span className="text-[8px] sm:text-[10px] font-black uppercase tracking-widest leading-none">{t('visit') || 'Visit'}</span>
                                  <ChevronRight className="w-2 sm:w-4 h-2 sm:h-4 text-orange-600" />
                                </div>
                              </div>
                            </div>
                          </div>
                        </Link>
                      </motion.div>
                    ))}
                    {filteredVendors.length === 0 && (
                      <div className="col-span-full py-20 text-center">
                        <p className="text-neutral-400 italic text-sm">No businesses found for this service.</p>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </>
      )}

      {/* Handyman Booking Modal */}
      <AnimatePresence>
        {isBookingModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60 backdrop-blur-sm animate-fade-in">
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl overflow-y-auto max-h-[90vh] font-sans text-neutral-900 dark:text-white"
            >
              <div className="flex items-center justify-between pb-3 border-b border-neutral-100 dark:border-neutral-800">
                <div className="flex items-center gap-2.5">
                  <div className="p-2.5 bg-amber-500 text-white rounded-2xl shadow-sm">
                    <Wrench className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-black text-base uppercase tracking-tight italic">
                      {confirmedBookingRef ? 'Booking Imethibitishwa' : 'Weka Miadi ya Fundi'}
                    </h3>
                    <p className="text-[10px] text-amber-600 dark:text-amber-400 font-bold uppercase tracking-wider">
                      PapoFix Home Services
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setIsBookingModalOpen(false);
                    setConfirmedBookingRef(null);
                  }}
                  className="p-2 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-500 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {confirmedBookingRef ? (
                <div className="py-6 text-center space-y-4">
                  <div className="w-16 h-16 bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
                    <CheckCircle2 className="w-10 h-10" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="font-black text-lg text-neutral-900 dark:text-white uppercase italic">
                      Miadi Imewekwa Kwa Mafanikio!
                    </h4>
                    <p className="text-xs text-neutral-500 font-medium max-w-xs mx-auto">
                      Fundi wetu aliyethibitishwa atawasiliana nawe hivi punde kupitia namba uliyotoa.
                    </p>
                  </div>

                  <div className="p-4 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/30 rounded-2xl text-left space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-amber-900 dark:text-amber-200">
                      <span>Namba ya Kumbukumbu:</span>
                      <span className="font-black font-mono text-sm bg-white dark:bg-neutral-900 px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-800">
                        {confirmedBookingRef}
                      </span>
                    </div>
                    <p className="text-[10px] text-neutral-500">
                      Ada ya Ukaguzi wa Mwanzo (Dispatch/Inspection Fee): <strong className="text-neutral-800 dark:text-neutral-200">TZS {getHandymanSubFee(selectedHandymanSub).toLocaleString()}</strong> (Itakatwa au kuambatana na gharama ya huduma).
                    </p>
                  </div>

                  <Button
                    onClick={() => {
                      setIsBookingModalOpen(false);
                      setConfirmedBookingRef(null);
                      navigate('/my-orders');
                    }}
                    className="w-full bg-amber-500 hover:bg-amber-600 text-white font-black text-xs uppercase tracking-widest py-3 rounded-2xl shadow-md"
                  >
                    Fuatilia Hali ya Miadi (My Orders)
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleCreateHandymanBooking} className="mt-4 space-y-4">
                  {/* Sub category selector chips */}
                  <div>
                    <label className="text-[11px] font-black uppercase tracking-wider text-neutral-500 block mb-2">
                      Aina ya Huduma Unayohitaji
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {HANDYMAN_SUB_CATEGORIES.map(sub => (
                        <button
                          key={`modal-sub-${sub.id}`}
                          type="button"
                          onClick={() => setSelectedHandymanSub(sub.id)}
                          className={`p-2 rounded-xl text-[10px] font-bold uppercase tracking-tight text-left border transition-all flex items-center gap-1.5 ${
                            selectedHandymanSub === sub.id
                              ? 'bg-amber-500 text-white border-amber-500 font-black shadow-sm'
                              : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                          }`}
                        >
                          <sub.icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{sub.label.split(' ')[1] || sub.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Description input */}
                  <div>
                    <label className="text-[11px] font-black uppercase tracking-wider text-neutral-500 block mb-1">
                      Maelezo ya Kazi au Tatizo *
                    </label>
                    <textarea
                      required
                      value={bookingDesc}
                      onChange={e => setBookingDesc(e.target.value)}
                      placeholder="Mfano: Switch za umeme sebuleni hazina moto / Bomba la maji safi linavuja jikoni / Kufanya deep cleaning ya sofa..."
                      rows={3}
                      className="w-full p-3 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:outline-none focus:border-amber-500 text-neutral-900 dark:text-white placeholder:text-neutral-400"
                    />
                  </div>

                  {/* Date / Slot picker */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-black uppercase tracking-wider text-neutral-500 block mb-1">
                        Muda wa Kuwasili
                      </label>
                      <select
                        value={bookingDateSlot}
                        onChange={e => setBookingDateSlot(e.target.value)}
                        className="w-full p-2.5 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl font-bold text-neutral-800 dark:text-neutral-200"
                      >
                        <option value="Dharura (~30min)">Dharura (~30min)</option>
                        <option value="Leo (Saa 2 zijazo)">Leo (Saa 2 zijazo)</option>
                        <option value="Kesho Asubuhi">Kesho Asubuhi (8:00 AM)</option>
                        <option value="Kesho Jioni">Kesho Jioni (4:00 PM)</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] font-black uppercase tracking-wider text-neutral-500 block mb-1">
                        Namba ya Simu *
                      </label>
                      <input
                        type="tel"
                        required
                        value={bookingPhone}
                        onChange={e => setBookingPhone(e.target.value)}
                        placeholder="07XXXXXXXX"
                        className="w-full p-2.5 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl font-bold text-neutral-900 dark:text-white"
                      />
                    </div>
                  </div>

                  {/* Location Address */}
                  <div>
                    <label className="text-[11px] font-black uppercase tracking-wider text-neutral-500 block mb-1">
                      Anwani / Mtaa (Eneo la Kazi)
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={bookingAddress}
                        onChange={e => setBookingAddress(e.target.value)}
                        placeholder="Mf: Kinondoni Studio, Mtaa wa Biafra..."
                        className="w-full p-2.5 pl-8 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl font-bold text-neutral-900 dark:text-white"
                      />
                      <MapPin className="w-4 h-4 text-amber-500 absolute left-2.5 top-3" />
                    </div>
                  </div>

                  {/* Payment Method */}
                  <div>
                    <label className="text-[11px] font-black uppercase tracking-wider text-neutral-500 block mb-1.5">
                      Njia ya Kuweka Akiba / Malipo
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { id: 'PapoWallet', label: 'PapoWallet' },
                        { id: 'M-Pesa', label: 'M-Pesa / Tigo' },
                        { id: 'Cash', label: 'Cash kwa Fundi' }
                      ].map(pay => (
                        <button
                          key={pay.id}
                          type="button"
                          onClick={() => setBookingPaymentMethod(pay.id as any)}
                          className={`p-2.5 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all ${
                            bookingPaymentMethod === pay.id
                              ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                              : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                          }`}
                        >
                          {pay.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-3 bg-amber-50/50 dark:bg-amber-950/20 rounded-2xl border border-amber-200/50 dark:border-amber-900/30 flex items-center justify-between text-xs">
                    <span className="font-bold text-neutral-600 dark:text-neutral-400">Ada ya Mwanzo (Dispatch Fee):</span>
                    <span className="font-black text-amber-600 dark:text-amber-400 text-sm">
                      TZS {getHandymanSubFee(selectedHandymanSub).toLocaleString()}
                    </span>
                  </div>

                  <Button
                    type="submit"
                    disabled={isSubmittingBooking}
                    className="w-full py-3.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-lg active:scale-98 transition-all flex items-center justify-center gap-2"
                  >
                    {isSubmittingBooking ? (
                      <span>Inatuma miadi...</span>
                    ) : (
                      <>
                        <Wrench className="w-4 h-4" />
                        <span>Thibitisha Miadi ya Fundi</span>
                      </>
                    )}
                  </Button>
                </form>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* PapoCare Clinic & Home Lab Appointment Modal (Consolidated inside PapoMed) */}
      <AnimatePresence>
        {isClinicModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60 backdrop-blur-sm animate-fade-in">
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl overflow-y-auto max-h-[90vh] font-sans text-neutral-900 dark:text-white"
            >
              <div className="flex items-center justify-between pb-3 border-b border-neutral-100 dark:border-neutral-800">
                <div className="flex items-center gap-2.5">
                  <div className="p-2.5 bg-blue-600 text-white rounded-2xl shadow-sm">
                    <Stethoscope className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-black text-base uppercase tracking-tight italic">
                      {confirmedClinicBooking ? 'Miadi Imethibitishwa' : 'PapoMed — Miadi ya Daktari & Vipimo'}
                    </h3>
                    <p className="text-[10px] text-blue-600 dark:text-blue-400 font-bold uppercase tracking-wider">
                      Kliniki & Maabara Nyumbani
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setIsClinicModalOpen(false);
                    setConfirmedClinicBooking(null);
                  }}
                  className="p-2 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-500 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {confirmedClinicBooking ? (
                <div className="py-6 text-center space-y-4">
                  <div className="w-16 h-16 bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
                    <CheckCircle2 className="w-10 h-10" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="font-black text-lg uppercase italic">Namba Yako ya Foleni Ipo Tayari!</h4>
                    <p className="text-xs text-neutral-500 max-w-xs mx-auto">
                      Taarifa zako zimesajiliwa. Utaarifiwa pindi zamu yako inapokaribia.
                    </p>
                  </div>
                  <div className="p-4 bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/40 rounded-2xl text-left space-y-2 text-xs">
                    <div className="flex justify-between items-center font-bold">
                      <span>Namba ya Foleni (Queue):</span>
                      <span className="font-black font-mono text-base text-blue-600">{confirmedClinicBooking.queueNumber}</span>
                    </div>
                    <div className="flex justify-between items-center font-bold">
                      <span>Rejea (Booking Ref):</span>
                      <span className="font-mono font-black">{confirmedClinicBooking.ref}</span>
                    </div>
                    <div className="flex justify-between items-center font-bold">
                      <span>Ada ya Miadi / Maabara:</span>
                      <span className="font-black text-emerald-600">TZS {confirmedClinicBooking.fee.toLocaleString()}</span>
                    </div>
                  </div>
                  <Button
                    onClick={() => {
                      setIsClinicModalOpen(false);
                      setConfirmedClinicBooking(null);
                      navigate('/my-orders');
                    }}
                    className="w-full bg-blue-600 hover:bg-blue-700 text-white font-black text-xs uppercase tracking-widest py-3 rounded-2xl shadow-md"
                  >
                    Fuatilia Miadi Yangu (My Orders)
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleCreateClinicBooking} className="mt-4 space-y-4">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setClinicVisitMode('hospital')}
                      className={`p-3 rounded-2xl border text-left transition-all ${
                        clinicVisitMode === 'hospital'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                      }`}
                    >
                      <span className="text-xs font-black block">🏥 Kwenda Kliniki</span>
                      <span className="text-[10px] opacity-80 block mt-0.5">Pata namba ya foleni mapema</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setClinicVisitMode('home_lab')}
                      className={`p-3 rounded-2xl border text-left transition-all ${
                        clinicVisitMode === 'home_lab'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                      }`}
                    >
                      <span className="text-xs font-black block">🧪 Vipimo Nyumbani</span>
                      <span className="text-[10px] opacity-80 block mt-0.5">Mhudumu afike kuchukua sampuli</span>
                    </button>
                  </div>

                  <div>
                    <label className="text-[11px] font-black uppercase tracking-wider text-neutral-500 block mb-1">
                      {clinicVisitMode === 'home_lab' ? 'Aina ya Kipimo cha Maabara' : 'Chagua Ubingwa wa Daktari'}
                    </label>
                    <select
                      value={clinicSpecialty}
                      onChange={(e) => setClinicSpecialty(e.target.value)}
                      className="w-full p-2.5 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl font-bold"
                    >
                      {clinicVisitMode === 'home_lab' ? (
                        <>
                          <option value="Full Blood Picture + Malaria + Typhoid">Full Blood Picture + Malaria + Typhoid</option>
                          <option value="Kipimo cha Sukari, Presha & Figo">Kipimo cha Sukari, Presha & Figo</option>
                          <option value="Kipimo cha Mjamzito & Homoni">Kipimo cha Mjamzito & Homoni</option>
                          <option value="Uchunguzi Kamili wa Afya (Full Checkup)">Uchunguzi Kamili wa Afya (Full Checkup)</option>
                        </>
                      ) : (
                        <>
                          <option value="Daktari wa Jumla (General Practitioner)">Daktari wa Jumla (General Practitioner)</option>
                          <option value="Daktari wa Watoto (Pediatrician)">Daktari wa Watoto (Pediatrician)</option>
                          <option value="Daktari wa Meno (Dentist)">Daktari wa Meno (Dentist)</option>
                          <option value="Daktari wa Macho (Optician)">Daktari wa Macho (Optician)</option>
                          <option value="Daktari wa Wanawake (Gynecologist)">Daktari wa Wanawake (Gynecologist)</option>
                        </>
                      )}
                    </select>
                  </div>

                  {clinicVisitMode === 'hospital' ? (
                    <div>
                      <label className="text-[11px] font-black uppercase tracking-wider text-neutral-500 block mb-1">
                        Kituo cha Afya / Hospitali
                      </label>
                      <select
                        value={clinicHospital}
                        onChange={(e) => setClinicHospital(e.target.value)}
                        className="w-full p-2.5 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl font-bold"
                      >
                        <option value="Aga Khan / Kairuki Hospital">Aga Khan / Kairuki Hospital</option>
                        <option value="TMJ Mikocheni Hospital">TMJ Mikocheni Hospital</option>
                        <option value="Muhimbili National Clinic">Muhimbili National Clinic</option>
                        <option value="Regency Medical Centre">Regency Medical Centre</option>
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="text-[11px] font-black uppercase tracking-wider text-neutral-500 block mb-1">
                        Anwani ya Nyumbani / Ofisini *
                      </label>
                      <input
                        type="text"
                        required
                        value={clinicAddress}
                        onChange={(e) => setClinicAddress(e.target.value)}
                        placeholder="Mfano: Mikocheni B, Mtaa wa Mwai Kibaki"
                        className="w-full p-2.5 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl font-bold"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-black uppercase tracking-wider text-neutral-500 block mb-1">
                        Muda wa Miadi
                      </label>
                      <select
                        value={clinicSlot}
                        onChange={(e) => setClinicSlot(e.target.value)}
                        className="w-full p-2.5 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl font-bold"
                      >
                        <option value="Leo, Saa 10:00 Jioni">Leo, Saa 10:00 Jioni</option>
                        <option value="Sasa Hivi (Haraka)">Sasa Hivi (Haraka)</option>
                        <option value="Kesho Asubuhi (8:30 AM)">Kesho Asubuhi (8:30 AM)</option>
                        <option value="Kesho Mchana (2:00 PM)">Kesho Mchana (2:00 PM)</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-black uppercase tracking-wider text-neutral-500 block mb-1">
                        Namba ya Simu *
                      </label>
                      <input
                        type="tel"
                        required
                        value={clinicPhone}
                        onChange={(e) => setClinicPhone(e.target.value)}
                        placeholder="07XXXXXXXX"
                        className="w-full p-2.5 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl font-bold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-black uppercase tracking-wider text-neutral-500 block mb-1">
                      Dalili au Maelezo Mafupi (Si lazima)
                    </label>
                    <input
                      type="text"
                      value={clinicNotes}
                      onChange={(e) => setClinicNotes(e.target.value)}
                      placeholder="Mfano: Homa ya siku 2, kuhitaji vipimo..."
                      className="w-full p-2.5 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl font-bold"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {(['PapoWallet', 'M-Pesa', 'Cash'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setClinicPayMethod(m)}
                        className={`p-2.5 rounded-xl text-[10px] font-black uppercase border transition-all ${
                          clinicPayMethod === m
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>

                  <div className="p-3 bg-blue-50/70 dark:bg-blue-950/20 rounded-2xl border border-blue-200/60 dark:border-blue-900/40 flex items-center justify-between text-xs">
                    <span className="font-bold text-neutral-600 dark:text-neutral-400">Ada ya Miadi / Maabara:</span>
                    <span className="font-black text-blue-600 dark:text-blue-400 text-sm">
                      TZS {(clinicVisitMode === 'home_lab' ? 25000 : 20000).toLocaleString()}
                    </span>
                  </div>

                  <Button
                    type="submit"
                    disabled={isSubmittingClinic}
                    className="w-full py-3.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-lg"
                  >
                    {isSubmittingClinic ? 'Inasajili Miadi...' : 'Thibitisha Miadi & Pata Foleni'}
                  </Button>
                </form>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Stethoscope,
  ShoppingBag,
  Plane,
  Fuel,
  Flame,
  Sparkles,
  ParkingSquare,
  Coins,
  Receipt,
  Wallet,
  Banknote,
  Briefcase,
  Calendar,
  Ticket,
  Film,
  Search,
  ChevronRight,
  ArrowLeft,
  Clock,
  Bell,
  BellOff,
  CheckCircle2,
  X,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';

export type ServiceHubCategory =
  | 'all'
  | 'health'
  | 'home_services'
  | 'mobility_transport'
  | 'marketplace_jobs'
  | 'fintech_loans'
  | 'entertainment_tickets';

type ServiceStatus = 'live' | 'coming_soon';

interface ServiceHubItem {
  id: string;
  category: Exclude<ServiceHubCategory, 'all'>;
  status: ServiceStatus;
  title: string;
  swTitle: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  badge: string;
  color: string;
  route?: string;
  features: string[];
}

const WAITLIST_STORAGE_KEY = 'papo_services_waitlist_v1';

function readWaitlistIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(WAITLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function saveWaitlistIds(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WAITLIST_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

const SERVICES_LIST: ServiceHubItem[] = [
  // === HUDUMA ZILIZO TAYARI (LIVE) ===
  {
    id: 'papopay',
    category: 'fintech_loans',
    status: 'live',
    title: 'PapoPay Cashless Fintech',
    swTitle: 'PapoPay - Malipo & QR',
    desc: 'Lipa nauli ya Daladala na BRT kwa NFC/QR, kadi ya mwanafunzi, na Lipa Namba bila makato.',
    icon: Wallet,
    badge: 'TAYARI',
    color: 'from-emerald-500 via-teal-600 to-emerald-800',
    route: '/papopay',
    features: [
      'Lipa Nauli ya Daladala & BRT (Tap & Go)',
      'Kadi ya Mwanafunzi & Arifa za Wazazi',
      'Lipa Namba ya Wafanyabiashara 0% Makato',
    ],
  },
  {
    id: 'recharge_bills',
    category: 'fintech_loans',
    status: 'live',
    title: 'Recharge & Bill Payment',
    swTitle: 'Vocha, LUKU & Bili Zote',
    desc: 'Nunua vocha za simu, tokeni ya LUKU, bili za maji DAWASCO, DSTV, Azam na intaneti.',
    icon: Receipt,
    badge: 'TAYARI',
    color: 'from-rose-500 to-red-600',
    route: '/papopay?tab=bills',
    features: ['Tokeni ya LUKU papo hapo', 'Bili za maji DAWASCO & TV', 'Vocha za mitandao yote'],
  },
  {
    id: 'doctor_appointment',
    category: 'health',
    status: 'live',
    title: 'Doctor Appointment',
    swTitle: 'Miadi ya Daktari & Kliniki',
    desc: 'Tafuta daktari bingwa, chagua hospitali au vipimo vya maabara nyumbani na upange muda.',
    icon: Stethoscope,
    badge: 'TAYARI',
    color: 'from-blue-500 to-indigo-600',
    route: '/service/dawa?tab=clinic',
    features: [
      'Uchaguzi wa madaktari bingwa & kliniki',
      'Vipimo vya maabara nyumbani (Home Lab)',
      'Uthibitisho wa miadi papo hapo',
    ],
  },
  {
    id: 'service_booking',
    category: 'home_services',
    status: 'live',
    title: 'Service Booking',
    swTitle: 'Huduma za Nyumbani & Mafundi',
    desc: 'Agiza wataalamu wa nyumbani: Usafi, Dobi, Ufundi Bomba/Umeme, Fumigation na Service ya Magari.',
    icon: Sparkles,
    badge: 'TAYARI',
    color: 'from-teal-500 to-emerald-700',
    features: [
      'Dobi & Usafi wa nguo',
      'Usafi wa nyumba & Fumigation',
      'Ufundi Umeme, Bomba, AC & Gari',
    ],
  },
  {
    id: 'fuel_delivery',
    category: 'mobility_transport',
    status: 'live',
    title: 'Fuel Delivery & Breakdown',
    swTitle: 'Mafuta ya Dharura & Breakdown',
    desc: 'Leta mafuta (Petroli, Dizeli) kwenye gari lililokwama, msaada wa betri, tairi na towing.',
    icon: Fuel,
    badge: 'TAYARI',
    color: 'from-amber-500 to-orange-600',
    route: '/service/fundi?cat=auto_breakdown',
    features: ['Petroli na Dizeli ya dharura', 'Msaada wa betri na panja', 'Huduma ya towing'],
  },
  {
    id: 'ev_charging_gas',
    category: 'mobility_transport',
    status: 'live',
    title: 'Gas Delivery & Energy',
    swTitle: 'Agiza Gesi ya Kupikia',
    desc: 'Agiza au badilisha mtungi wa gesi (Oryx, Taifa Gas, 6kg / 15kg) uletewe mlangoni. EV & Oili zinakuja.',
    icon: Flame,
    badge: 'TAYARI',
    color: 'from-cyan-500 to-blue-600',
    route: '/service/sokoni?filter=gesi',
    features: ['Mtungi wa gesi 6kg / 15kg mlangoni', 'EV Charging & Engine Oil (Inakuja)'],
  },

  // === HUDUMA ZINAZOKUJA (COMING SOON) ===
  {
    id: 'flight_booking',
    category: 'mobility_transport',
    status: 'coming_soon',
    title: 'Flight Booking',
    swTitle: 'Tiketi za Ndege (Flights)',
    desc: 'Tafuta ndege za ndani na za kimataifa, chagua viti na pakua tiketi ya kielektroniki.',
    icon: Plane,
    badge: 'INAKUJA',
    color: 'from-sky-500 to-blue-700',
    features: ['Dar, Zanzibar, Kilimanjaro, Mwanza, Dubai', 'Uchaguzi wa siti', 'Tiketi ya kielektroniki'],
  },
  {
    id: 'parking_reservation',
    category: 'mobility_transport',
    status: 'coming_soon',
    title: 'Parking Reservation',
    swTitle: 'Kuhifadhi Nafasi ya Maegesho',
    desc: 'Tafuta na uweke nafasi ya maegesho ya gari mjini, viwanja vya ndege au maduka makubwa kwa QR.',
    icon: ParkingSquare,
    badge: 'INAKUJA',
    color: 'from-violet-500 to-purple-700',
    features: ['Mlimani City, Kariakoo, JNIA Airport', 'Malipo ya simu', 'QR Barrier Entry'],
  },
  {
    id: 'loan_marketplace',
    category: 'fintech_loans',
    status: 'coming_soon',
    title: 'Loan Marketplace & BNPL',
    swTitle: 'Mikopo & Lipa Kidogo (BNPL)',
    desc: 'Mkopo wa mtaji kwa wafanyabiashara (Merchant Advance) na nunua sasa lipa baadaye.',
    icon: Banknote,
    badge: 'INAKUJA',
    color: 'from-indigo-500 to-blue-700',
    features: ['BNPL - Lipa kwa awamu', 'Mtaji wa haraka kwa maduka', 'Uhakiki wa papo hapo'],
  },
  {
    id: 'classified_marketplace',
    category: 'marketplace_jobs',
    status: 'coming_soon',
    title: 'Classified Marketplace',
    swTitle: 'Soko Huria (P2P Buy & Sell)',
    desc: 'Uza au nunua vitu vilivyotumika na vipya moja kwa moja: Magari, Simu, Samani na Nyumba.',
    icon: ShoppingBag,
    badge: 'INAKUJA',
    color: 'from-orange-500 to-amber-600',
    features: ['Matangazo ya bure', 'Meseji ndani ya app', 'Uchujaji wa eneo la karibu'],
  },
  {
    id: 'job_portal',
    category: 'marketplace_jobs',
    status: 'coming_soon',
    title: 'Job Portal',
    swTitle: 'Nafasi za Kazi & Ajira',
    desc: 'Bodi ya nafasi za kazi kwa maduka, madereva, migahawa na mafundi; tuma CV yako.',
    icon: Briefcase,
    badge: 'INAKUJA',
    color: 'from-blue-600 to-sky-700',
    features: ['Kazi za madereva & bodaboda', 'Wafanyakazi wa hoteli & ofisi', 'Tuma maombi haraka'],
  },
  {
    id: 'appointment_booking',
    category: 'marketplace_jobs',
    status: 'coming_soon',
    title: 'Appointment Booking',
    swTitle: 'Miadi ya Ushauri & Wataalamu',
    desc: 'Panga miadi ya mawakili, wahasibu, washauri wa kodi na biashara kwa video au ofisini.',
    icon: Calendar,
    badge: 'INAKUJA',
    color: 'from-purple-600 to-indigo-700',
    features: ['Uteuzi wa siku na saa', 'Mikutano ya mtandaoni au ofisini', 'Vikumbusho vya SMS'],
  },
  {
    id: 'event_booking',
    category: 'entertainment_tickets',
    status: 'coming_soon',
    title: 'Event Booking',
    swTitle: 'Tiketi za Matamasha & Mechi',
    desc: 'Tiketi za mechi za mpira (Simba & Yanga), mikutano mikubwa na matamasha yenye QR.',
    icon: Ticket,
    badge: 'INAKUJA',
    color: 'from-pink-500 to-rose-600',
    features: ['Tiketi za VIP & Regular', 'Uthibitisho wa QR', 'Kuingia bila foleni'],
  },
  {
    id: 'ticket_booking',
    category: 'entertainment_tickets',
    status: 'coming_soon',
    title: 'Attraction & Cinema Tickets',
    swTitle: 'Sinema & Viwanja vya Michezo',
    desc: 'Kata tiketi za sinema (Century Cinemax), makumbusho, mbuga za wanyama na waterparks.',
    icon: Film,
    badge: 'INAKUJA',
    color: 'from-red-600 to-amber-700',
    features: ['Sinema mpya zilizotoka', 'Water parks & makumbusho', 'Punguzo la familia'],
  },
  {
    id: 'nft_marketplace',
    category: 'entertainment_tickets',
    status: 'coming_soon',
    title: 'Digital Collectibles & Rewards',
    swTitle: 'Soko la Kidijitali & Web3',
    desc: 'Mkusanyiko wa kazi za sanaa za kidijitali za Wasanii wa Kitanzania na zawadi za wateja.',
    icon: Coins,
    badge: 'INAKUJA',
    color: 'from-violet-600 to-purple-800',
    features: ['Sanaa za kidijitali', 'Pointi na tokeni za uaminifu', 'Pochi ya kidijitali'],
  },
];

const CATEGORIES: Array<{ id: ServiceHubCategory; label: string }> = [
  { id: 'all', label: 'Zote' },
  { id: 'fintech_loans', label: 'Bili & Fedha' },
  { id: 'health', label: 'Afya' },
  { id: 'home_services', label: 'Nyumbani' },
  { id: 'mobility_transport', label: 'Usafiri & Nishati' },
  { id: 'marketplace_jobs', label: 'Soko, Kazi & Miadi' },
  { id: 'entertainment_tickets', label: 'Matukio & Burudani' },
];

const HOME_SUB_SERVICES = [
  { id: 'laundry', label: 'Laundry & Dobi', desc: 'Kufua, pasi na Express', cat: 'laundry' },
  { id: 'cleaning', label: 'Usafi wa Nyumba', desc: 'Deep cleaning & sofa', cat: 'cleaning' },
  { id: 'maintenance', label: 'Ufundi & AC', desc: 'Umeme, bomba na AC', cat: 'electrician' },
  { id: 'pest_control', label: 'Pest Control', desc: 'Fumigation & kinga', cat: 'cleaning' },
  { id: 'vehicle', label: 'Service ya Gari', desc: 'Oili, breki & ukaguzi', cat: 'auto_breakdown' },
];

export default function SuperServicesHub() {
  const navigate = useNavigate();
  const { serviceId } = useParams<{ serviceId?: string }>();
  const prefersReducedMotion = useReducedMotion();

  const [selectedCategory, setSelectedCategory] = useState<ServiceHubCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeModalService, setActiveModalService] = useState<ServiceHubItem | null>(() => {
    if (!serviceId) return null;
    return SERVICES_LIST.find((s) => s.id === serviceId) || null;
  });
  const [waitlistIds, setWaitlistIds] = useState<string[]>(readWaitlistIds);

  useEffect(() => {
    if (!serviceId) return;
    const match = SERVICES_LIST.find((s) => s.id === serviceId);
    if (!match) return;
    if (match.status === 'live' && match.route) {
      navigate(match.route, { replace: true });
      return;
    }
    setActiveModalService(match);
  }, [serviceId, navigate]);

  // Close modal with Escape and lock page scroll while open
  useEffect(() => {
    if (!activeModalService) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveModalService(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeModalService]);

  const toggleWaitlist = (item: ServiceHubItem) => {
    setWaitlistIds((prev) => {
      const exists = prev.includes(item.id);
      const next = exists ? prev.filter((id) => id !== item.id) : [...prev, item.id];
      saveWaitlistIds(next);
      if (exists) {
        toast.info(`Umeondoa ${item.swTitle} kwenye orodha ya kusubiri.`);
      } else {
        toast.success(`Tutakujulisha ${item.swTitle} ikifunguliwa!`);
      }
      return next;
    });
  };

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return SERVICES_LIST.filter((s) => {
      const matchCat = selectedCategory === 'all' || s.category === selectedCategory;
      const matchSearch =
        !q ||
        s.title.toLowerCase().includes(q) ||
        s.swTitle.toLowerCase().includes(q) ||
        s.desc.toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [selectedCategory, searchQuery]);

  const liveServices = useMemo(
    () => filteredServices.filter((s) => s.status === 'live'),
    [filteredServices]
  );
  const comingSoonServices = useMemo(
    () => filteredServices.filter((s) => s.status === 'coming_soon'),
    [filteredServices]
  );

  const handleCardClick = (service: ServiceHubItem) => {
    if (service.status === 'live' && service.route) {
      navigate(service.route);
      return;
    }
    setActiveModalService(service);
  };

  const renderCard = (service: ServiceHubItem, idx: number) => {
    const Icon = service.icon;
    const isComingSoon = service.status === 'coming_soon';
    const isWaitlisted = waitlistIds.includes(service.id);

    return (
      <motion.button
        key={service.id}
        type="button"
        initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22, delay: Math.min(idx * 0.03, 0.2) }}
        onClick={() => handleCardClick(service)}
        className={`group text-left rounded-3xl p-5 border transition-all cursor-pointer flex flex-col justify-between relative overflow-hidden ${
          isComingSoon
            ? 'bg-neutral-50/90 dark:bg-neutral-900/55 border-dashed border-neutral-300 dark:border-neutral-700/80 hover:border-amber-400/70'
            : 'bg-white dark:bg-neutral-900 border-neutral-200/80 dark:border-neutral-800 shadow-sm hover:shadow-lg hover:border-orange-500/50'
        }`}
      >
        <div>
          <div className="flex items-start justify-between gap-3 mb-3">
            <div
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br ${service.color} flex items-center justify-center text-white shadow-md shrink-0 transition-transform ${
                isComingSoon ? 'opacity-65 grayscale-[35%]' : 'group-hover:scale-105'
              }`}
            >
              <Icon className="w-6 h-6 sm:w-7 sm:h-7" />
            </div>
            <span
              className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-md border shrink-0 flex items-center gap-1 ${
                isComingSoon
                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
              }`}
            >
              {isComingSoon ? <Clock className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
              {service.badge}
            </span>
          </div>

          <h3
            className={`text-base font-black leading-snug transition-colors ${
              isComingSoon
                ? 'text-neutral-700 dark:text-neutral-200'
                : 'text-neutral-900 dark:text-white group-hover:text-orange-600 dark:group-hover:text-orange-400'
            }`}
          >
            {service.swTitle}
          </h3>
          <span className="text-[11px] font-semibold text-neutral-400 block mb-2">{service.title}</span>
          <p className="text-xs text-neutral-600 dark:text-neutral-400 line-clamp-2 leading-relaxed">
            {service.desc}
          </p>
        </div>

        <div
          className={`mt-4 pt-3 border-t flex items-center justify-between text-xs font-bold ${
            isComingSoon
              ? 'border-neutral-200/80 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400'
              : 'border-neutral-100 dark:border-neutral-800 text-orange-600 dark:text-orange-400'
          }`}
        >
          <span>
            {isComingSoon
              ? isWaitlisted
                ? 'Utaarifiwa ikifunguliwa'
                : 'Inakuja hivi karibuni'
              : 'Fungua Huduma'}
          </span>
          {isComingSoon ? (
            isWaitlisted ? (
              <Bell className="w-3.5 h-3.5 text-amber-500" />
            ) : (
              <ChevronRight className="w-4 h-4 opacity-60" />
            )
          ) : (
            <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
          )}
        </div>
      </motion.button>
    );
  };

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 pb-24">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-orange-600 via-amber-600 to-orange-700 text-white pt-6 pb-10 px-4 sm:px-6 shadow-xl">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-between gap-4 mb-4">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex items-center gap-2 bg-white/20 hover:bg-white/30 backdrop-blur-md px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Nyumbani
            </button>
            <span className="text-[11px] bg-black/25 backdrop-blur-md px-3 py-1.5 rounded-lg font-black tracking-wider uppercase">
              Papo SuperApp Hub
            </span>
          </div>

          <h1 className="text-2xl sm:text-4xl font-black tracking-tight uppercase italic font-display">
            Huduma Zote za Papo Hapo
          </h1>
          <p className="text-xs sm:text-sm text-orange-100 mt-1 max-w-xl font-medium">
            Huduma zilizo tayari kutumia sasa hivi na zile mpya zinazoandaliwa kuongezwa hivi karibuni.
          </p>

          {/* Search */}
          <div className="mt-5 relative max-w-2xl">
            <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tafuta huduma mfano: Daktari, LUKU, Gesi, Mafuta, Dobi..."
              className="w-full bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white pl-12 pr-14 py-3.5 rounded-2xl shadow-lg border-2 border-transparent focus:border-amber-400 focus:outline-none text-sm font-semibold"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
              >
                Futa
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Category Filter Bar */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 -mt-5">
        <div className="flex gap-2 overflow-x-auto lg:flex-wrap lg:overflow-visible no-scrollbar bg-white dark:bg-neutral-900 p-2 rounded-2xl shadow-md border border-neutral-200/80 dark:border-neutral-800">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wide whitespace-nowrap transition-colors cursor-pointer ${
                selectedCategory === cat.id
                  ? 'bg-orange-600 text-white shadow-sm'
                  : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-7 space-y-9">
        {filteredServices.length === 0 ? (
          <div className="text-center py-16 bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800">
            <p className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
              Hakuna huduma iliyopatikana kwa &ldquo;{searchQuery}&rdquo;.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
              }}
              className="mt-3 px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold cursor-pointer hover:bg-orange-500 transition-colors"
            >
              Onyesha huduma zote
            </button>
          </div>
        ) : (
          <>
            {/* Live Services */}
            {liveServices.length > 0 && (
              <section>
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                    <h2 className="text-base sm:text-lg font-black uppercase tracking-tight text-neutral-900 dark:text-white">
                      Tayari Kutumia ({liveServices.length})
                    </h2>
                  </div>
                  <span className="text-xs text-neutral-500 font-semibold">Gusa kufungua</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                  {liveServices.map((service, idx) => renderCard(service, idx))}
                </div>
              </section>
            )}

            {/* Coming Soon Services */}
            {comingSoonServices.length > 0 && (
              <section>
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                    <h2 className="text-base sm:text-lg font-black uppercase tracking-tight text-neutral-700 dark:text-neutral-300">
                      Inakuja Hivi Karibuni ({comingSoonServices.length})
                    </h2>
                  </div>
                  <span className="text-xs text-neutral-500 font-semibold">Bado inaandaliwa</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                  {comingSoonServices.map((service, idx) => renderCard(service, idx))}
                </div>
              </section>
            )}
          </>
        )}
      </div>

      {/* Portaled Modal (Service Picker for Home Services OR Honest "Inakuja" Preview) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {activeModalService && (
              <ServiceHubModal
                service={activeModalService}
                isWaitlisted={waitlistIds.includes(activeModalService.id)}
                onToggleWaitlist={() => toggleWaitlist(activeModalService)}
                onClose={() => setActiveModalService(null)}
                onSelectHomeSub={(cat) => {
                  setActiveModalService(null);
                  navigate(`/service/fundi?cat=${cat}`);
                }}
              />
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}

interface ServiceHubModalProps {
  service: ServiceHubItem;
  isWaitlisted: boolean;
  onToggleWaitlist: () => void;
  onClose: () => void;
  onSelectHomeSub: (cat: string) => void;
}

function ServiceHubModal({
  service,
  isWaitlisted,
  onToggleWaitlist,
  onClose,
  onSelectHomeSub,
}: ServiceHubModalProps) {
  const Icon = service.icon;
  const isHomeBooking = service.id === 'service_booking';
  const [selectedSub, setSelectedSub] = useState(HOME_SUB_SERVICES[0].id);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="service-hub-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-[300] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 24, scale: 0.98 }}
        transition={{ duration: 0.2 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-neutral-900 w-full max-w-md rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800 pb-[env(safe-area-inset-bottom)]"
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2.5 bg-gradient-to-r from-orange-600 to-amber-600">
          <span className="w-10 h-1 rounded-full bg-white/40" />
        </div>

        {/* Header */}
        <div
          className={`px-5 py-4 flex items-center justify-between gap-3 text-white bg-gradient-to-r ${
            isHomeBooking ? 'from-teal-600 to-emerald-700' : 'from-neutral-800 to-neutral-900 dark:from-neutral-800 dark:to-neutral-950'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${service.color} flex items-center justify-center shrink-0`}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h3 id="service-hub-modal-title" className="text-base font-black leading-tight truncate">
                {service.swTitle}
              </h3>
              <span className="text-[11px] font-bold text-white/80 uppercase tracking-wider">
                {isHomeBooking ? 'Chagua huduma ya fundi' : 'Inakuja hivi karibuni'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Funga dirisha"
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {isHomeBooking ? (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                {HOME_SUB_SERVICES.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setSelectedSub(sub.id)}
                    className={`p-3 rounded-2xl text-left border transition-colors cursor-pointer ${
                      selectedSub === sub.id
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30'
                        : 'border-neutral-200 dark:border-neutral-700 hover:border-neutral-400'
                    }`}
                  >
                    <span className="font-bold text-xs text-neutral-900 dark:text-white block">
                      {sub.label}
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 block mt-0.5">
                      {sub.desc}
                    </span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  const chosen = HOME_SUB_SERVICES.find((s) => s.id === selectedSub);
                  onSelectHomeSub(chosen?.cat || 'laundry');
                }}
                className="w-full min-h-[44px] bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider rounded-2xl shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Endelea na Mafundi</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed font-medium">
                  Huduma hii bado inaandaliwa na haijaanza kupokea maombi bado. Itakapoanza utaiona kwenye orodha ya <strong>Tayari Kutumia</strong>.
                </p>
              </div>

              <div>
                <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed mb-3">
                  {service.desc}
                </p>
                <div className="space-y-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-neutral-400">
                    Vitakavyopatikana
                  </span>
                  <ul className="space-y-1.5">
                    {service.features.map((feat) => (
                      <li
                        key={feat}
                        className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 font-medium"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={onToggleWaitlist}
                  className={`flex-1 min-h-[44px] rounded-2xl font-black text-xs uppercase tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    isWaitlisted
                      ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700'
                      : 'bg-orange-600 hover:bg-orange-500 text-white shadow-md'
                  }`}
                >
                  {isWaitlisted ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                  <span>{isWaitlisted ? 'Ondoa Arifa' : 'Nijulishe Ikifunguliwa'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 min-h-[44px] rounded-2xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 font-bold text-xs cursor-pointer transition-colors"
                >
                  Funga
                </button>
              </div>
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
}

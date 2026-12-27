import { showConfirm } from '../lib/confirmDialog';
import React, { useState, useEffect, useRef, useMemo } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  useMap,
  useMapEvents,
  Circle,
  Polygon,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import "leaflet-rotate";
import { getAuthHeaders } from "../lib/authHeaders";
import {
  ArrowLeft,
  Home,
  MapPin,
  Search,
  Navigation2,
  Clock,
  Calendar,
  Star,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  X as CloseX,
  Phone,
  MessageSquare,
  Car,
  AlertCircle,
  Activity,
  ShieldCheck,
  User,
  Users,
  UserPlus,
  Check,
  CheckCircle2,
  DollarSign,
  Zap,
  Layers,
  Trophy,
  ArrowRight,
  CreditCard,
  Wallet,
  Banknote,
  Smartphone,
  Radio,
  ChevronDown,
  RefreshCw,
  RotateCw,
  RotateCcw,
  Sun,
  Moon,
  Siren,
  Flame,
  Ambulance,
  Trash2,
  Loader2,
  Calculator,
  Map,
  Compass,
  Menu,
  MessageCircle,
  Languages,
  Globe,
  Copy,
  Gift,
  Share2,
  X,
  Sparkles,
  Heart,
  Bookmark,
  Briefcase,
  Download,
  WifiOff,
} from "lucide-react";
import {
  buildOfflineRoadAwareRoute,
  cacheRouteOffline,
  findCachedRouteOffline,
  isEffectivelyOffline,
  reverseGeocodeOfflineFirst,
  searchPlacesOfflineFirst,
  useOfflineMapStatus,
} from "../lib/offlineMapEngine";
import { SavedAddressesModal } from "./tegex/SavedAddressesModal";
import { FavoriteDriversModal } from "./tegex/FavoriteDriversModal";
import { 
  SavedAddress, 
  FavoriteDriver, 
  getLocalSavedAddresses, 
  getLocalFavoriteDrivers,
  fetchSavedAddresses,
  fetchFavoriteDrivers
} from "../utils/customerPreferences";
import { AISmartHeatMap, HeatZone } from "./map/AISmartHeatMap";
import { useTheme } from "../ThemeContext";
import { calculateDetourBudget, calculateDistanceBasedPapoShareFare } from "../services/papoShareEngine";
import { calculateBearing } from "../utils/mapHelpers";
import { normalizeLatLngList, isPointInPolygon } from "../lib/geoLibreEngine";
import Chat from "./Chat";
import ActiveRideChatPopup from "./ActiveRideChatPopup";
import { db, auth, handleFirestoreError, OperationType } from "../firebase";
import {
  doc,
  updateDoc,
  addDoc,
  collection,
  serverTimestamp,
  query,
  where,
  onSnapshot,
  limit,
  getDoc,
  deleteField,
  increment,
} from "firebase/firestore";
import { useAuth } from "../AuthContext";
import { useLanguage } from "../LanguageContext";
import { useBusinessConfig } from "../BusinessConfigContext";
import { Badge } from "@/components/ui/badge";
import { useNavigate, useSearchParams } from "react-router-dom"; // test transition
import { toast } from "sonner";

import { useRouting, generateSimulatedRoads } from "../hooks/useRouting";
import { useCreateRide } from "../hooks/useCreateRide";
import { useTripFlow } from "../hooks/useTripFlow";
import { useMatchmaking } from "../hooks/useMatchmaking";
import { useNearbyDrivers } from "../hooks/useNearbyDrivers";
import { getDriverSvg } from "../utils/driverMarker";

// --- SCREENS ---
import { SearchingScreen } from "./tegex/SearchingScreen";
import { DriverFoundScreen } from "./tegex/DriverFoundScreen";
import { DriverArrivedScreen } from "./tegex/DriverArrivedScreen";
import { LiveTripScreen } from "./tegex/LiveTripScreen";
import { TripCompleteScreen } from "./tegex/TripCompleteScreen";
import { RatingScreen } from "./tegex/RatingScreen";
import { checkNfcSupport } from "../utils/nfcPayment";
import { CallOptionsModal } from "./tegex/CallOptionsModal";
import { IncomingCallBanner } from "./tegex/IncomingCallBanner";
import { CallType, webrtcService } from "../utils/webrtcService";
import { callNotificationService } from "../utils/callNotificationService";
import { pushNotificationService } from "../utils/pushNotificationService";
import PapoShareStendiLiveTracker from "./rider/PapoShareStendiLiveTracker";
import { lazyWithRetry } from "../lib/lazyWithRetry";

const NfcTapPaymentModal = lazyWithRetry(() =>
  import("./tegex/NfcTapPaymentModal").then((m) => ({ default: m.NfcTapPaymentModal }))
);
const WebRtcCallModal = lazyWithRetry(() =>
  import("./tegex/WebRtcCallModal").then((m) => ({ default: m.WebRtcCallModal }))
);
const PapoShareStendiRiderView = lazyWithRetry(() => import("./rider/PapoShareStendiRiderView"));
const PapoShareSplitFareModal = lazyWithRetry(() =>
  import("./rider/PapoShareSplitFareModal").then((m) => ({ default: m.PapoShareSplitFareModal }))
);
import { 
  listenActiveStandRoutes, 
  listenRiderActiveStandRoute, 
  cancelStandPassengerSeat, 
  dismissActiveStandTrip,
  StandPoolingRoute, 
  StandPassenger 
} from "../services/standPoolingService";
import { AnimatedRoute } from "./map/AnimatedRoute";
import { SmoothDriverMarker } from "./map/SmoothDriverMarker";
import { RadarSweepMarker } from "./map/RadarSweepMarker";
import AppDownloadButton from "./AppDownloadButton";

// --- UTILITIES ---

interface NominatimAddress {
  shop?: string;
  amenity?: string;
  building?: string;
  office?: string;
  tourism?: string;
  point_of_interest?: string;
  road?: string;
  suburb?: string;
  neighbourhood?: string;
  city?: string;
  town?: string;
  village?: string;
  county?: string;
  region?: string;
}

const getNormalizedCoords = (coords: any): [number, number][] => {
  if (!coords || !Array.isArray(coords)) return [];
  return coords.map((c: any) => {
    if (Array.isArray(c)) {
      return [Number(c[0]), Number(c[1])] as [number, number];
    }
    if (c && typeof c === "object") {
      const lat = c.lat !== undefined ? c.lat : c.latitude;
      const lng = c.lng !== undefined ? c.lng : c.longitude;
      if (lat !== undefined && lng !== undefined) {
        return [Number(lat), Number(lng)] as [number, number];
      }
    }
    return null;
  }).filter((c): c is [number, number] => c !== null);
};

function formatAddress(result: any): string {
  if (!result) return "Eneo Halijapatikana";

  if (result.display_name) {
    const parts = result.display_name.split(",").map((p: string) => p.trim()).filter(Boolean);
    const seen = new Set<string>();
    const uniqueParts: string[] = [];
    for (const p of parts) {
      const lower = p.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        uniqueParts.push(p);
      }
    }
    if (uniqueParts.length > 0) {
      return uniqueParts.join(", ");
    }
  }

  const addr = result.address;
  if (!addr) return "Eneo Halijapatikana";

  const partsList: string[] = [];

  // Level A: Specific Point of Interest / Building / Number
  const a = addr.shop || addr.amenity || addr.building || addr.office || addr.tourism || addr.point_of_interest || addr.house_number || addr.healthcare || addr.leisure;
  if (a) partsList.push(a);

  // Level B: Road / Street
  const b = addr.road || addr.street || addr.square;
  if (b) partsList.push(b);

  // Level C: Neighborhood / Quarter / Suburb / Locality / Subdistrict / Residential
  const c = addr.neighbourhood || addr.quarter || addr.suburb || addr.residential || addr.locality || addr.subdistrict;
  if (c) partsList.push(c);

  // Level D: City District / District / Municipality
  const d = addr.city_district || addr.district || addr.municipality;
  if (d) partsList.push(d);

  // Level E: City / Town / Municipality / Village
  const e = addr.city || addr.town || addr.village;
  if (e) partsList.push(e);

  // Level F: Region / County / State / Zone
  const f = addr.state_district || addr.region || addr.county || addr.state;
  if (f) partsList.push(f);

  // Level G: Postcode
  const g = addr.postcode;
  if (g) partsList.push(g);

  // Level H: Country
  const h = addr.country || "Tanzania";
  if (h) partsList.push(h);

  const seenParts = new Set<string>();
  const finalParts: string[] = [];

  for (const part of partsList) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    
    if (!seenParts.has(lower)) {
      seenParts.add(lower);
      finalParts.push(trimmed);
    }
  }

  return finalParts.length > 0 ? finalParts.join(", ") : "Eneo Lisilojulikana";
}

const BajajSVG = ({ className }: { className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M3 11l2-4h14l2 4" />
    <path d="M3 11h18v7H3z" />
    <path d="M5 18v2M19 18v2" />
    <path d="M12 7v4" />
    <circle cx="8" cy="18" r="1.5" />
    <circle cx="16" cy="18" r="1.5" />
  </svg>
);

const BikeSVG = ({ className }: { className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="5" cy="18" r="3" />
    <circle cx="19" cy="18" r="3" />
    <path d="M12 18V9c0-2 2-2 2-2" />
    <path d="M8 18l3-9h4l3 9" />
    <path d="M12 13h4" />
    <path d="M7 6l2-3h5l1 3" />
  </svg>
);

const LocateReticleIcon = ({ className = "w-6 h-6" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="2" />
    <line x1="12" y1="1.5" x2="12" y2="4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    <line x1="12" y1="19.5" x2="12" y2="22.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    <line x1="1.5" y1="12" x2="4.5" y2="12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    <line x1="19.5" y1="12" x2="22.5" y2="12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    <circle cx="12" cy="12" r="3.2" fill="#10a349" />
  </svg>
);

const MapEvents = ({
  onMapClick,
  onInteraction,
}: {
  onMapClick: (e: L.LeafletMouseEvent) => void;
  onInteraction?: () => void;
}) => {
  useMapEvents({
    click(e) {
      onMapClick(e);
    },
    dragstart() {
      if (onInteraction) onInteraction();
    },
    zoomstart() {
      if (onInteraction) onInteraction();
    },
    drag() {
      if (onInteraction) onInteraction();
    },
    zoom() {
      if (onInteraction) onInteraction();
    },
  });
  return null;
};

const isValidCoord = (pos: any): pos is [number, number] => {
  return Array.isArray(pos) && pos.length >= 2 && typeof pos[0] === 'number' && typeof pos[1] === 'number' && !isNaN(pos[0]) && !isNaN(pos[1]);
};

const StandTripMapFollower = ({
  activeStandTrip,
  liveDriverPos,
  trigger,
}: {
  activeStandTrip: { route: StandPoolingRoute; passenger: StandPassenger } | null;
  liveDriverPos?: { lat: number; lng: number; heading?: number } | null;
  trigger?: number;
}) => {
  const map = useMap();
  const lastStateRef = useRef<string>("");

  useEffect(() => {
    if (!activeStandTrip) return;
    const r = activeStandTrip.route;
    const p = activeStandTrip.passenger;
    const driverLat = liveDriverPos?.lat ?? r.driverLocation?.lat ?? r.standLocation.lat;
    const driverLng = liveDriverPos?.lng ?? r.driverLocation?.lng ?? r.standLocation.lng;
    const dropLat = p?.dropoffLat ?? r.destination.lat;
    const dropLng = p?.dropoffLng ?? r.destination.lng;

    const stateKey = `${r.status}_${r.id}_${trigger || 0}`;
    if (lastStateRef.current !== stateKey) {
      lastStateRef.current = stateKey;
      try {
        const bounds = L.latLngBounds([
          [driverLat, driverLng],
          [dropLat, dropLng],
        ]);
        map.fitBounds(bounds, {
          padding: [80, 80],
          maxZoom: 16,
          animate: true,
          duration: 1.2,
        });
      } catch (e) {}
    } else if (r.status === "started") {
      try {
        map.panTo([driverLat, driverLng], { animate: true, duration: 0.8 });
      } catch (e) {}
    }
  }, [
    activeStandTrip?.route?.status,
    activeStandTrip?.route?.id,
    liveDriverPos?.lat,
    liveDriverPos?.lng,
    activeStandTrip?.route?.driverLocation?.lat,
    activeStandTrip?.route?.driverLocation?.lng,
    trigger,
    map,
  ]);

  return null;
};

const MapControl = ({
  position,
  step,
  targetPos,
  autoFollow,
  routeCoords,
  isMapFullscreen,
  mapRefitTrigger,
}: {
  position: [number, number];
  step: string;
  targetPos?: [number, number];
  autoFollow: boolean;
  routeCoords?: [number, number][];
  isMapFullscreen?: boolean;
  mapRefitTrigger?: number;
}) => {
  const map = useMap();
  const lastCenterRef = useRef<[number, number] | null>(null);
  const lastRouteHash = useRef<string>("");

  // Handle manual map refitting when mapRefitTrigger changes (re-centers/fits bounds)
  useEffect(() => {
    if (mapRefitTrigger && mapRefitTrigger > 0 && isValidCoord(position)) {
      try {
        map.invalidateSize({ animate: false });
        if (isValidCoord(targetPos)) {
          const bounds = L.latLngBounds([position, targetPos]);
          map.fitBounds(bounds, {
            padding: [80, 80],
            maxZoom: 17,
            animate: true,
            duration: 1.2,
          });
        } else {
          map.setView(position, 16, { animate: true, duration: 1.0 });
        }
      } catch (e) {
        console.warn("Failed to refit map bounds on trigger:", e);
      }
    }
  }, [mapRefitTrigger, map, position, targetPos]);

  // Invalidate map size sequentially on step change or fullscreen change to guarantee correct size calculations on mobile/tablet viewports
  useEffect(() => {
    const delays = [50, 200, 450, 900, 1500];
    const timers = delays.map(delay => 
      setTimeout(() => {
        try {
          map.invalidateSize();
        } catch (e) {
          // ignore
        }
      }, delay)
    );
    return () => timers.forEach(clearTimeout);
  }, [map, step, isMapFullscreen]);

  const [containerResizedCount, setContainerResizedCount] = useState(0);

  // Handle auto resizing of the map container element dynamically via ResizeObserver to fix viewport and sizing shifts on mobile and tablet resizes
  useEffect(() => {
    if (!map) return;
    const container = map.getContainer();
    if (!container) return;

    const observer = new ResizeObserver((entries) => {
      for (let entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 50 && height > 50) {
          try {
            map.invalidateSize({ animate: false });
            setContainerResizedCount((prev) => prev + 1);
          } catch (e) {
            // ignore
          }
        }
      }
    });

    observer.observe(container);
    return () => observer.disconnect();
  }, [map]);

  const lastFittedStepRef = useRef<string>("");

  const lastSinglePosRef = useRef<string>("");

  // Adjust camera to fit the full route or selected position on step 'map' or 'searching'
  useEffect(() => {
    if (step === "map" || step === "searching") {
      const validCoords = (routeCoords || []).filter(isValidCoord);
      if (validCoords.length > 1) {
        const hash = validCoords.map((c) => `${c[0]},${c[1]}`).join("|").slice(0, 500) + `_${containerResizedCount}`;
        if (lastRouteHash.current !== hash) {
          lastRouteHash.current = hash;
          try {
            map.invalidateSize({ animate: false });
            const bounds = L.latLngBounds(validCoords);
            map.fitBounds(bounds, {
              padding: [60, 60],
              maxZoom: 16,
              animate: true,
              duration: 1.2,
            });
            setTimeout(() => {
              try {
                map.invalidateSize({ animate: false });
              } catch (e) {}
            }, 350);
          } catch (e) {
            console.error("Failed to fit bounds of routeCoords", e);
          }
        }
      } else if (isValidCoord(position)) {
        const posKey = `${position[0]},${position[1]}_${containerResizedCount}`;
        if (lastSinglePosRef.current !== posKey) {
          lastSinglePosRef.current = posKey;
          if (autoFollow) {
            map.setView(position, map.getZoom() || 15, { animate: true, duration: 0.8 });
          }
        }
      }
    }
  }, [step, routeCoords, position, map, containerResizedCount, autoFollow]);

  useEffect(() => {
    if (!isValidCoord(position) || !autoFollow) return;

    // Separate full route fits from dynamic follow center
    if (step === "map" || step === "searching") return;

    const currentPos = L.latLng(position[0], position[1]);
    const lastPos = (lastCenterRef.current && isValidCoord(lastCenterRef.current))
      ? L.latLng(lastCenterRef.current[0], lastCenterRef.current[1])
      : null;

    // Transition tracking key - only re-fit on step change or target change, NOT on every container resize!
    const isFallback = isValidCoord(targetPos) && position[0] === targetPos[0] && position[1] === targetPos[1];
    const trackingKey = `${step}_${isFallback ? "fallback" : "active"}_${targetPos?.[0] || 0}_${targetPos?.[1] || 0}`;

    // Fit bounds only once when we first enter this booking step
    if (
      ["arriving", "on_trip", "found"].includes(step) &&
      isValidCoord(targetPos) &&
      lastFittedStepRef.current !== trackingKey
    ) {
      lastFittedStepRef.current = trackingKey;
      try {
        map.invalidateSize({ animate: false });
        const bounds = L.latLngBounds([position, targetPos]);
        map.fitBounds(bounds, {
          padding: [80, 80],
          maxZoom: 17,
          animate: true,
          duration: 1.2,
        });
        setTimeout(() => {
          try {
            map.invalidateSize({ animate: false });
          } catch (e) {}
        }, 350);
      } catch (e) {
        console.warn("Failed to set initial step bounds:", e);
      }
      lastCenterRef.current = position;
      return;
    }

    // Smooth camera tracking when driver or customer is on the move
    const isLiveStep = ["arriving", "on_trip", "found", "driver_arrived", "driver_arriving"].includes(step);
    // 12m threshold so the map does not constantly trigger panTo animations every 500ms, which blocks user pinch-zoom & scroll gestures
    const threshold = isLiveStep ? 12.0 : 20.0;

    if (!lastPos || currentPos.distanceTo(lastPos) > threshold) {
      // Forward-look navigation lead: Position vehicle slightly below screen center so upcoming route is clearly visible
      let panCenter: [number, number] = [position[0], position[1]];
      if (isLiveStep && targetPos && isValidCoord(targetPos)) {
        const bear = calculateBearing(position[0], position[1], targetPos[0], targetPos[1]);
        const rad = (bear * Math.PI) / 180;
        const leadDistance = 0.0008; // ~90 meters forward
        panCenter = [
          position[0] + leadDistance * Math.cos(rad),
          position[1] + leadDistance * Math.sin(rad)
        ];
      }
      map.panTo(panCenter, { animate: true, duration: isLiveStep ? 0.6 : 0.8, easeLinearity: 0.25 });
      lastCenterRef.current = position;
    }
  }, [
    position?.[0],
    position?.[1],
    step,
    targetPos?.[0],
    targetPos?.[1],
    map,
    autoFollow,
    containerResizedCount,
  ]);
  return null;
};

const MapRotationController = ({ 
  rotation = 0,
  heading = 0,
  isHeadingUp = true,
  is3DMode = false,
  onRotate
}: { 
  rotation?: number; 
  heading?: number;
  isHeadingUp?: boolean;
  is3DMode?: boolean;
  onRotate?: (newRotation: number) => void; 
}) => {
  const map = useMap();
  const accumulatedRotRef = useRef<number>(0);

  useEffect(() => {
    if (!map) return;
    const container = map.getContainer();
    if (!container) return;

    if (isHeadingUp && typeof heading === 'number' && !isNaN(heading)) {
      // Calculate shortest angular delta to prevent 360° spin jumps
      const currentNormalized = ((accumulatedRotRef.current % 360) + 360) % 360;
      const targetNormalized = ((heading % 360) + 360) % 360;
      let diff = targetNormalized - currentNormalized;
      if (diff > 180) diff -= 360;
      if (diff < -180) diff += 360;
      accumulatedRotRef.current = accumulatedRotRef.current + diff;

      const tilt = is3DMode ? 'perspective(1000px) rotateX(28deg) ' : '';
      // Negative rotation: map rotates counter to heading so forward driving direction is always UP
      container.style.transform = `${tilt}rotateZ(${-accumulatedRotRef.current}deg) scale(1.42)`;
      container.style.transformOrigin = 'center center';
      container.style.transition = 'transform 0.45s cubic-bezier(0.2, 0.9, 0.3, 1)';
      onRotate?.(accumulatedRotRef.current);
    } else {
      accumulatedRotRef.current = 0;
      const perspectiveTilt = is3DMode ? 'perspective(1000px) rotateX(28deg)' : 'none';
      container.style.transform = perspectiveTilt;
      container.style.transformOrigin = 'center center';
      container.style.transition = 'transform 0.45s cubic-bezier(0.2, 0.9, 0.3, 1)';
      onRotate?.(0);
    }
  }, [map, heading, isHeadingUp, is3DMode, onRotate]);

  return null;
};

// --- TYPES ---

type BookingStep =
  | "home"
  | "map"
  | "searching"
  | "found"
  | "arriving"
  | "on_trip"
  | "completed"
  | "rating"
  | "timeout";

interface RideOption {
  id: string;
  name: string;
  icon: any;
  sub: string;
  price: number;
  eta: string;
  image: string;
  vehicleType: string;
  discount?: string;
  imageUrl?: string;
  capacity?: number;
  maintenance?: boolean;
  available?: boolean;
  unavailabilityReason?: string;
}

// --- MAIN COMPONENT ---

const taxiPinIconCacheMap: Record<string, L.DivIcon> = {};

export default function TaxiBooking() {
  const { user, profile, signInGuest, loading } = useAuth();
  const { language, setLanguage, t } = useLanguage();
  const { config } = useBusinessConfig();
  const navigate = useNavigate();
  const { setTheme: setNextTheme, resolvedTheme } = useTheme();
  const [searchParams, setSearchParams] = useSearchParams();

  const [step, setStep] = useState<BookingStep>("map");
  const [isMinimized, setIsMinimized] = useState(true);
  const [isMapFullscreen, setIsMapFullscreen] = useState(false);
  const [showPickupDropdown, setShowPickupDropdown] = useState(false);
  const [showDestinationDropdown, setShowDestinationDropdown] = useState(false);
  const [autoFollow, setAutoFollow] = useState(true);
  const [mapRefitTrigger, setMapRefitTrigger] = useState(0);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [settingMode, setSettingMode] = useState<"pickup" | "destination" | "stop">(
    "destination",
  );
  const [selectedRide, setSelectedRide] = useState<RideOption | null>(null);
  const [showBreakdownModal, setShowBreakdownModal] = useState(false);
  const [selectedCity, setSelectedCity] = useState("Dar es Salaam");
  const [isNightSurcharge, setIsNightSurcharge] = useState(false);
  const [surgeLevel, setSurgeLevel] = useState("normal"); // "normal", "rush", "rain"
  const [waitingTime, setWaitingTime] = useState(0); // minutes
  const [secondsOffset, setSecondsOffset] = useState<number>(0);
  const [mapType, setMapType] = useState<'standard' | 'satellite'>('standard');
  const offlineStatus = useOfflineMapStatus();
  const [showHeatMap, setShowHeatMap] = useState<boolean>(false);
  const [heatMapCategory, setHeatMapCategory] = useState<'all' | 'taxi' | 'food' | 'parcel' | 'mart'>('all');
  const [selectedHeatZone, setSelectedHeatZone] = useState<HeatZone | null>(null);
  const [manualRotation, setManualRotation] = useState(0);
  const [isHeadingUp, setIsHeadingUp] = useState<boolean>(false); // Default to North-Up so place names and icons are always upright and readable
  const [phoneHeading, setPhoneHeading] = useState<number | null>(null);
  const [compassPermissionGranted, setCompassPermissionGranted] = useState<boolean>(false);
  const hasAbsoluteSensorRef = useRef<boolean>(false);
  const [is3DMode, setIs3DMode] = useState(false);
  const justSelectedRef = useRef(false);
  const vehicleScrollRef = useRef<HTMLDivElement>(null);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'mobile_money' | 'wallet' | 'card' | 'nfc'>('cash');
  const [showNfcPaymentModal, setShowNfcPaymentModal] = useState<boolean>(false);
  const [hasNfcSupport, setHasNfcSupport] = useState<boolean>(() => checkNfcSupport());
  const [selectedMobileOperator, setSelectedMobileOperator] = useState<'mpesa' | 'tigopesa' | 'airtel' | 'halopesa'>('mpesa');

  useEffect(() => {
    setHasNfcSupport(checkNfcSupport());
  }, []);
  const [pickupNote, setPickupNote] = useState<string>('');
  const [showShareModal, setShowShareModal] = useState<boolean>(false);

  // PapoShare Pooling State
  const [shareMode, setShareMode] = useState<'solo' | 'share'>('solo');
  const [papoShareSubOption, setPapoShareSubOption] = useState<'auto' | 'stendi'>('auto');
  const [showPapoSplitModal, setShowPapoSplitModal] = useState<boolean>(false);

  // WebRTC In-App VoIP Audio & Video Calling State
  const [isWebRtcCallOpen, setIsWebRtcCallOpen] = useState<boolean>(false);
  const [isCallOptionsOpen, setIsCallOptionsOpen] = useState<boolean>(false);
  const [activeCallType, setActiveCallType] = useState<CallType>('audio');
  const [incomingCallData, setIncomingCallData] = useState<any>(null);
  const [showIncomingBanner, setShowIncomingBanner] = useState<boolean>(false);
  const [autoAnswerCall, setAutoAnswerCall] = useState<boolean>(false);

  const [allowSharingConsent, setAllowSharingConsent] = useState<boolean>(true);
  const [womenOnlySharing, setWomenOnlySharing] = useState<boolean>(false);
  const [verifiedOnlySharing, setVerifiedOnlySharing] = useState<boolean>(false);
  const [allowBodaParcelAddon, setAllowBodaParcelAddon] = useState<boolean>(true);
  const [activeStandRoutes, setActiveStandRoutes] = useState<StandPoolingRoute[]>([]);
  const [selectedMapStandRoute, setSelectedMapStandRoute] = useState<StandPoolingRoute | null>(null);

  useEffect(() => {
    const unsub = listenActiveStandRoutes((routes) => {
      setActiveStandRoutes(
        routes.filter(
          (r) =>
            r.isActive &&
            r.status === 'boarding' &&
            Number(r.availableSeats) > 0 &&
            r.standLocation?.lat &&
            r.standLocation?.lng
        )
      );
    });
    return () => unsub();
  }, []);

  const [activeStandTrip, setActiveStandTrip] = useState<{
    route: StandPoolingRoute;
    passenger: StandPassenger;
  } | null>(null);
  const [standDriverLivePos, setStandDriverLivePos] = useState<{
    lat: number;
    lng: number;
    heading?: number;
  } | null>(null);
  const [standTripRouteCoords, setStandTripRouteCoords] = useState<[number, number][]>([]);
  const [recenterStandTrigger, setRecenterStandTrigger] = useState<number>(0);

  // Real-time listener for passenger's active stendi trip
  useEffect(() => {
    const unsub = listenRiderActiveStandRoute(user?.uid, (route, passenger) => {
      if (route && passenger) {
        setActiveStandTrip({ route, passenger });
      } else {
        setActiveStandTrip(null);
      }
    });
    return () => unsub();
  }, [user?.uid]);

  // Real-time direct GPS sync for active stand driver from drivers collection
  useEffect(() => {
    const driverId = activeStandTrip?.route?.driverId;
    if (!driverId || activeStandTrip?.route?.status === 'completed' || activeStandTrip?.passenger?.status === 'dropped_off') {
      setStandDriverLivePos(null);
      return;
    }

    const unsub = onSnapshot(
      doc(db, "drivers", driverId),
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          const pos = data.location || data.currentPosition;
          if (pos && typeof pos.lat === 'number' && typeof pos.lng === 'number') {
            setStandDriverLivePos({
              lat: pos.lat,
              lng: pos.lng,
              heading: pos.heading ?? 0
            });
          }
        }
      },
      (err) => {
        console.warn("Stand driver live pos listener error:", err);
      }
    );

    return () => unsub();
  }, [activeStandTrip?.route?.driverId, activeStandTrip?.route?.status, activeStandTrip?.passenger?.status]);

  // Instantly reflect updated Firestore routeCoords for active stand trip
  useEffect(() => {
    if (activeStandTrip?.route?.routeCoords && Array.isArray(activeStandTrip.route.routeCoords) && activeStandTrip.route.routeCoords.length > 2) {
      const normalized = getNormalizedCoords(activeStandTrip.route.routeCoords);
      if (normalized.length > 0) {
        setStandTripRouteCoords(normalized);
      }
    }
  }, [activeStandTrip?.route?.id, activeStandTrip?.route?.routeCoords ? JSON.stringify(activeStandTrip.route.routeCoords) : '']);

  // Road geometry calculation for active stendi trip
  useEffect(() => {
    if (!activeStandTrip) {
      setStandTripRouteCoords([]);
      return;
    }
    const r = activeStandTrip.route;
    const p = activeStandTrip.passenger;

    // Prefer pre-existing routeCoords if sent from driver
    if (r.routeCoords && Array.isArray(r.routeCoords) && r.routeCoords.length > 2) {
      const normalized = getNormalizedCoords(r.routeCoords);
      if (normalized.length > 0) {
        setStandTripRouteCoords(normalized);
        return;
      }
    }

    const startLat = r.standLocation.lat;
    const startLng = r.standLocation.lng;
    const destLat = p?.dropoffLat ?? r.destination.lat;
    const destLng = p?.dropoffLng ?? r.destination.lng;

    let isMounted = true;
    const fetchStendiRoads = async () => {
      try {
        const startStr = `${startLng},${startLat}`;
        const destStr = `${destLng},${destLat}`;
        const res = await fetch(
          `https://router.project-osrm.org/route/v1/driving/${startStr};${destStr}?overview=full&geometries=geojson`
        );
        if (res.ok) {
          const data = await res.json();
          if (data.routes && data.routes[0]?.geometry?.coordinates && isMounted) {
            const coords: [number, number][] = data.routes[0].geometry.coordinates.map(
              (c: [number, number]) => [c[1], c[0]]
            );
            setStandTripRouteCoords(coords);
            return;
          }
        }
      } catch (e) {
        // Fallback
      }
      if (isMounted) {
        setStandTripRouteCoords(generateSimulatedRoads([startLat, startLng], [destLat, destLng]));
      }
    };

    fetchStendiRoads();
    return () => {
      isMounted = false;
    };
  }, [
    activeStandTrip?.route?.id,
    activeStandTrip?.route?.status,
    activeStandTrip?.passenger?.dropoffLat,
    activeStandTrip?.passenger?.dropoffLng,
    activeStandTrip?.route?.destination?.lat,
    activeStandTrip?.route?.destination?.lng,
  ]);

  // Dynamic automatic detour / reroute recalculation if stand driver takes a different road
  const lastStandRerouteTimeRef = useRef<number>(0);
  useEffect(() => {
    if (!activeStandTrip || activeStandTrip.route.status !== 'started' || !standDriverLivePos) {
      return;
    }
    if (!standTripRouteCoords || standTripRouteCoords.length < 2) {
      return;
    }

    const now = Date.now();
    // Debounce recalculations to at most once every 10 seconds
    if (now - lastStandRerouteTimeRef.current < 10000) {
      return;
    }

    const dLat = standDriverLivePos.lat;
    const dLng = standDriverLivePos.lng;
    const p = activeStandTrip.passenger;
    const destLat = p?.dropoffLat ?? activeStandTrip.route.destination.lat;
    const destLng = p?.dropoffLng ?? activeStandTrip.route.destination.lng;

    // Check minimum distance to current route polyline
    let minDistanceMeters = Infinity;
    for (let i = 0; i < standTripRouteCoords.length; i++) {
      const c = standTripRouteCoords[i];
      const d = Math.hypot((dLat - c[0]) * 111000, (dLng - c[1]) * 111000);
      if (d < minDistanceMeters) {
        minDistanceMeters = d;
      }
    }

    // If driver has deviated more than 180m from the planned route, recalculate from driver's current position to dropoff!
    if (minDistanceMeters > 180) {
      lastStandRerouteTimeRef.current = now;

      const fetchReroutedPath = async () => {
        try {
          const startStr = `${dLng},${dLat}`;
          const destStr = `${destLng},${destLat}`;
          const res = await fetch(
            `https://router.project-osrm.org/route/v1/driving/${startStr};${destStr}?overview=full&geometries=geojson`
          );
          if (res.ok) {
            const data = await res.json();
            if (data.routes && data.routes[0]?.geometry?.coordinates) {
              const coords: [number, number][] = data.routes[0].geometry.coordinates.map(
                (c: [number, number]) => [c[1], c[0]]
              );
              if (coords.length > 1) {
                setStandTripRouteCoords(coords);
                toast.info("🔄 PapoShare: Njia imerekebishwa kufuatia mabadiliko ya barabara ya dereva!");
              }
            }
          }
        } catch (e) {
          console.warn("Stand route reroute fetch failed:", e);
        }
      };

      fetchReroutedPath();
    }
  }, [
    activeStandTrip?.route?.id,
    activeStandTrip?.route?.status,
    standDriverLivePos?.lat,
    standDriverLivePos?.lng,
    standTripRouteCoords?.length
  ]);

  const scrollVehicles = (direction: 'left' | 'right') => {
    if (vehicleScrollRef.current) {
      const scrollAmount = 180;
      vehicleScrollRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      });
    }
  };
  const [userLivePos, setUserLivePos] = useState<[number, number] | null>(null);

  const [taxiBanners, setTaxiBanners] = useState<{ id?: string; title: string; sub: string; img: string; active?: boolean }[]>([]);

  // Saved Addresses and Favorite Drivers state
  const [showSavedAddressesModal, setShowSavedAddressesModal] = useState(false);
  const [showFavoriteDriversModal, setShowFavoriteDriversModal] = useState(false);
  const [savedAddressesList, setSavedAddressesList] = useState<SavedAddress[]>(() => getLocalSavedAddresses());
  const [favoriteDriversList, setFavoriteDriversList] = useState<FavoriteDriver[]>(() => getLocalFavoriteDrivers());
  const [preferredDriver, setPreferredDriver] = useState<FavoriteDriver | null>(null);

  // Sync saved addresses and favorite drivers
  useEffect(() => {
    const listAddr = getLocalSavedAddresses();
    setSavedAddressesList(listAddr);
    const listDrv = getLocalFavoriteDrivers();
    setFavoriteDriversList(listDrv);

    if (user?.uid) {
      fetchSavedAddresses(user.uid).then(res => {
        if (res && res.length > 0) setSavedAddressesList(res);
      });
      fetchFavoriteDrivers(user.uid).then(res => {
        if (res && res.length > 0) setFavoriteDriversList(res);
      });
    }

    const handleAddrUpdate = (e: any) => {
      if (e.detail) setSavedAddressesList(e.detail);
    };
    const handleDrvUpdate = (e: any) => {
      if (e.detail) setFavoriteDriversList(e.detail);
    };

    window.addEventListener('paporide_addresses_updated', handleAddrUpdate);
    window.addEventListener('paporide_drivers_updated', handleDrvUpdate);
    return () => {
      window.removeEventListener('paporide_addresses_updated', handleAddrUpdate);
      window.removeEventListener('paporide_drivers_updated', handleDrvUpdate);
    };
  }, [user?.uid]);

  const handleSelectSavedAddress = async (
    address: string,
    coords?: { lat: number; lng: number },
    mode: 'destination' | 'pickup' = 'destination'
  ) => {
    if (mode === 'destination') {
      setDestination(address);
      setIsDestinationConfirmed(true);
      setSuggestions([]);
      if (coords) {
        setDestPos([coords.lat, coords.lng]);
      } else {
        try {
          const res = await fetch(`/api/geo/search?q=${encodeURIComponent(address)}&limit=1&countrycodes=tz`);
          if (res.ok) {
            const data = await res.json();
            if (data && data.length > 0) {
              setDestPos([parseFloat(data[0].lat), parseFloat(data[0].lon)]);
            }
          }
        } catch (e) {}
      }
      setStep('map');
      setIsMinimized(false);
      setSettingMode('destination');
    } else {
      setPickup(address);
      if (coords) {
        setPickupPos([coords.lat, coords.lng]);
      }
    }
  };

  const handleSelectDriverForBooking = (driver: FavoriteDriver) => {
    setPreferredDriver(driver);
    if (driver.vehicleType) {
      const match = rideOptions.find(opt => opt.id === driver.vehicleType);
      if (match) {
        setSelectedRide(match);
      }
    }
    setStep('map');
    setIsMinimized(false);
    setSettingMode('destination');
  };

  useEffect(() => {
    const bannersRef = collection(db, "banners");
    const unsubscribe = onSnapshot(query(bannersRef), (snap) => {
      const list = snap.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      })) as any[];
      setTaxiBanners(list.filter((b) => b.active !== false && b.img));
    }, (error) => {
      console.error("Error fetching banners in TaxiBooking:", error);
    });
    return unsubscribe;
  }, []);

  const [rideId, setRideIdState] = useState<string | null>(() => {
    return localStorage.getItem('active_ride_id') || null;
  });

  const setRideId = React.useCallback((id: string | null) => {
    if (id) {
      localStorage.setItem('active_ride_id', id);
    } else {
      localStorage.removeItem('active_ride_id');
    }
    setRideIdState(id);
  }, []);

  const { ride: activeRide, cancelRide, deleteRide } = useTripFlow(rideId);

  // Auto-reset autoFollow to true whenever the booking step or the ride status changes
  useEffect(() => {
    setAutoFollow(true);
  }, [step, activeRide?.status]);

  // Listen for real-time incoming WebRTC calls from driver
  useEffect(() => {
    if (!activeRide?.id || !user?.uid) return;
    const q = query(
      collection(db, 'calls'),
      where('rideId', '==', activeRide.id),
      where('status', '==', 'ringing'),
      limit(1)
    );
    const unsub = onSnapshot(q, (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const data = change.doc.data();
          if (data && data.caller?.role === 'driver' && data.status === 'ringing') {
            const callObj = { ...data, id: change.doc.id };
            setIncomingCallData(callObj);
            setActiveCallType(data.callType || 'audio');
            setShowIncomingBanner(true);

            // Display native system push notification with Answer and Decline actions
            callNotificationService.showIncomingCallNotification({
              callId: change.doc.id,
              callerName: data.caller?.name || activeRide.driverInfo?.name || 'Dereva Wako',
              callerPhoto: data.caller?.photo || activeRide.driverInfo?.photo,
              callerRole: 'driver',
              callType: data.callType || 'audio',
              rideId: activeRide.id,
              onAnswer: () => {
                callNotificationService.closeNotification();
                setAutoAnswerCall(true);
                setIsWebRtcCallOpen(true);
                setShowIncomingBanner(false);
              },
              onDecline: () => {
                callNotificationService.closeNotification();
                webrtcService.declineCall(change.doc.id);
                setIncomingCallData(null);
                setShowIncomingBanner(false);
              },
              onOpen: () => {
                setIsWebRtcCallOpen(true);
                setShowIncomingBanner(false);
              },
            });
          }
        } else if (change.type === 'modified') {
          const data = change.doc.data();
          if (data && (data.status === 'ended' || data.status === 'declined')) {
            callNotificationService.closeNotification();
            setShowIncomingBanner(false);
            setIncomingCallData(null);
          }
        }
      });
    });

    // Listen for interactive click actions coming from system push notification / service worker
    const unsubAction = callNotificationService.onAction((action, cId) => {
      if (action === 'answer') {
        setAutoAnswerCall(true);
        setIsWebRtcCallOpen(true);
        setShowIncomingBanner(false);
      } else if (action === 'decline') {
        if (cId) webrtcService.declineCall(cId);
        setIncomingCallData(null);
        setShowIncomingBanner(false);
      } else if (action === 'open') {
        setIsWebRtcCallOpen(true);
        setShowIncomingBanner(false);
      }
    });

    return () => {
      unsub();
      unsubAction();
      callNotificationService.closeNotification();
    };
  }, [activeRide?.id, user?.uid]);

  const isSpectator = useMemo(() => {
    const paramRideId = searchParams.get("rideId");
    if (!paramRideId) return false;
    if (!user) return true;
    if (user.isAnonymous) return true;
    if (!activeRide) return true; // Keep true as default while loading to avoid flicking or early redirects
    if (user.uid !== activeRide.customerId && user.uid !== activeRide.driverId) {
       return true;
    }
    return false;
  }, [searchParams, user, activeRide]);

  // Anonymous guest sign-in for spectators
  useEffect(() => {
    if (isSpectator && !user && !loading) {
      console.log("[TaxiBooking] Spectator detected but not authorized. Signing in anonymously...");
      signInGuest().catch((err) => {
        console.error("[TaxiBooking] Spectator anonymous signin failed:", err);
      });
    }
  }, [isSpectator, user, loading, signInGuest]);

  // Spectator session registry and active ping
  useEffect(() => {
    if (!isSpectator || !rideId) return;

    let viewerId = sessionStorage.getItem(`ride_viewer_${rideId}`);
    if (!viewerId) {
      viewerId = `viewer_${Math.random().toString(36).substring(2, 9)}`;
      sessionStorage.setItem(`ride_viewer_${rideId}`, viewerId);
    }

    let viewerName = sessionStorage.getItem(`ride_viewer_name_${rideId}`);
    if (!viewerName) {
      if (user && !user.isAnonymous) {
        viewerName = user.displayName || user.email?.split('@')[0] || "Mshiriki";
      } else {
        const swahiliTitles = [
          "Rafiki", "Ndugu", "Mlinzi", "Msindikizaji", "Mshiriki", 
          "Mzee", "Mdau", "Karibu", "Mfuatiliaji", "Mshauri"
        ];
        const swahiliAdjectives = [
          "Machachari", "Mpole", "Makini", "Hodari", "Mwema", 
          "Mwaminifu", "Mkuu", "Shupavu", "Mcheshi", "Mkimya"
        ];
        const randomTitle = swahiliTitles[Math.floor(Math.random() * swahiliTitles.length)];
        const randomAdj = swahiliAdjectives[Math.floor(Math.random() * swahiliAdjectives.length)];
        viewerName = `${randomTitle} ${randomAdj}`;
      }
      sessionStorage.setItem(`ride_viewer_name_${rideId}`, viewerName);
    }

    const docRef = doc(db, "rides", rideId);

    const ping = async () => {
      try {
        await updateDoc(docRef, {
          [`viewers.${viewerId}`]: {
            lastActive: Date.now(),
            name: viewerName
          }
        });
      } catch (e) {
        console.error("Spectator ping failed:", e);
      }
    };

    ping();
    const timer = setInterval(ping, 15000);

    return () => {
      clearInterval(timer);
      const cleanUp = async () => {
        try {
          await updateDoc(docRef, {
            [`viewers.${viewerId}`]: deleteField()
          });
        } catch (e) {
          // ignore
        }
      };
      cleanUp();
    };
  }, [isSpectator, rideId, user]);

  // Keep step in sync with the active ride of the shared link
  useEffect(() => {
    const paramRideId = searchParams.get("rideId");
    if (paramRideId && activeRide) {
      if (activeRide.status === "completed") {
        setStep("completed");
      } else if (activeRide.status === "cancelled") {
        setStep("timeout");
      } else if (activeRide.status === "pending") {
        setStep("searching");
      } else if (activeRide.status === "accepted") {
        setStep("found");
      } else if (activeRide.status === "driver_arriving" || activeRide.status === "driver_arrived") {
        setStep("arriving");
      } else if (activeRide.status === "on_trip") {
        setStep("on_trip");
      } else {
        setStep("on_trip"); 
      }
    }
  }, [activeRide?.status, searchParams]);

  // Live timer tick for MM:SS countdown and arriving increments
  useEffect(() => {
    const interval = setInterval(() => {
      setSecondsOffset((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const [pickupPos, setPickupPos] = useState<[number, number]>([
    -6.7721, 39.2326,
  ]);
  const [destPos, setDestPos] = useState<[number, number]>([-6.8235, 39.2695]);
  const [pickup, setPickup] = useState("Mwenge, Dar es Salaam");
  const [destination, setDestination] = useState("");
  const [isDestinationConfirmed, setIsDestinationConfirmed] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [isAutoLocated, setIsAutoLocated] = useState(true);
  
  // Passenger selection states
  const [showPassengerModal, setShowPassengerModal] = useState(false);
  const [passengerType, setPassengerType] = useState<'you' | 'someone_else'>('you');
  const [passengerName, setPassengerName] = useState("");
  const [passengerPhone, setPassengerPhone] = useState("");
  const [passengerStep, setPassengerStep] = useState<'who' | 'details'>('who');

  // Automatic pricing conditions & city detection based on location and time
  useEffect(() => {
    if (!pickupPos || pickupPos.length < 2) return;
    const rules = getPricingRules();
    const cityKeys = Object.keys(rules).filter(k => rules[k]?.active !== false);
    if (cityKeys.length === 0) return;

    let detectedCity = "Dar es Salaam";
    const addressLower = (pickup || "").toLowerCase();

    // 1. Try finding a direct name match in the address string
    const textMatched = cityKeys.find(key => addressLower.includes(key.toLowerCase()));
    if (textMatched) {
      detectedCity = textMatched;
    } else {
      // 2. Fallback to coordinate-based distance detection
      let minDistance = Infinity;
      cityKeys.forEach(key => {
        const cityData = rules[key];
        const cityLat = cityData?.lat || CITY_FALLBACK_COORDINATES[key]?.lat || -6.7924;
        const cityLng = cityData?.lng || CITY_FALLBACK_COORDINATES[key]?.lng || 39.2083;

        // Haversine distance
        const R = 6371; // km
        const dLat = (pickupPos[0] - cityLat) * Math.PI / 180;
        const dLng = (pickupPos[1] - cityLng) * Math.PI / 180;
        const a = 
          Math.sin(dLat/2) * Math.sin(dLat/2) +
          Math.cos(cityLat * Math.PI / 180) * Math.cos(pickupPos[0] * Math.PI / 180) * 
          Math.sin(dLng/2) * Math.sin(dLng/2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
        const distance = R * c;

        if (distance < minDistance) {
          minDistance = distance;
          detectedCity = key;
        }
      });
    }

    if (detectedCity !== selectedCity) {
      setSelectedCity(detectedCity);
      console.log(`[TaxiBooking] Automatically switched city to ${detectedCity} based on pickup location.`);
    }

    // 3. Automatic time-based features (Night surcharge & Rush hour surge)
    const now = new Date();
    const hour = now.getHours();

    // Night surcharge hours (typically 10 PM to 6 / 5:30 AM based on city rule, default 22:00 - 06:00)
    const cityRule = rules[detectedCity] || rules["Dar es Salaam"];
    let nightStartHour = 22;
    let nightEndHour = 6;
    if (cityRule?.nightStart) {
      const match = cityRule.nightStart.match(/(\d+):(\d+)\s*(AM|PM)/i);
      if (match) {
        let hr = parseInt(match[1]);
        const isPM = match[3].toUpperCase() === "PM";
        if (isPM && hr < 12) hr += 12;
        if (!isPM && hr === 12) hr = 0;
        nightStartHour = hr;
      }
    }
    if (cityRule?.nightEnd) {
      const match = cityRule.nightEnd.match(/(\d+):(\d+)\s*(AM|PM)/i);
      if (match) {
        let hr = parseInt(match[1]);
        const isPM = match[3].toUpperCase() === "PM";
        if (isPM && hr < 12) hr += 12;
        if (!isPM && hr === 12) hr = 0;
        nightEndHour = hr;
      }
    }

    const isNight = hour >= nightStartHour || hour < nightEndHour;
    if (isNightSurcharge !== isNight) {
      setIsNightSurcharge(isNight);
    }

    // Auto-detect Rush hour (7:00 - 10:00 AM & 4:00 - 8:00 PM)
    const isMorningRush = (hour >= 7 && hour < 10);
    const isEveningRush = (hour >= 16 && hour < 20);
    const isRush = isMorningRush || isEveningRush;
    const expectedSurge = isRush ? "rush" : "normal";
    if (surgeLevel !== expectedSurge) {
      setSurgeLevel(expectedSurge);
    }
  }, [pickupPos, pickup, config]);

  const isInTanzania = (lat: number, lng: number) => {
    // Kuruhusu coordinates zote zilizo sahihi (sio 0 au NaN) ili GPS isome popote pale
    if (!lat || !lng || isNaN(lat) || isNaN(lng)) return false;
    if (Math.abs(lat) < 0.01 && Math.abs(lng) < 0.01) return false;
    return true;
  };

  const theme = resolvedTheme === "light" ? "light" : "dark";

  const mapTileUrl = "https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}";

  const getNearestPopularPlace = (lat: number, lng: number): string => {
    let nearestName = "Police Quarters, Mikocheni, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14111, Tanzania";
    let minDistance = Infinity;
    
    const places = [
      { display_name: "Police Quarters, Mikocheni, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14111, Tanzania", lat: -6.7645, lon: 39.2492 },
      { display_name: "New City Road off Bagamoyo Road, Police Quarters, Mikocheni, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14107, Tanzania", lat: -6.7650, lon: 39.2485 },
      { display_name: "Vikawe Bondeni, Kibaha Town, Mkoa wa Pwani, Coastal Zone, Tanzania", lat: -6.7580, lon: 38.9320 },
      { display_name: "Kariakoo, Ilala Municipal, Dar es Salaam, Coastal Zone, 11101, Tanzania", lat: -6.82, lon: 39.278 },
      { display_name: "Posta, Kivukoni, Ilala Municipal, Dar es Salaam, Coastal Zone, 11105, Tanzania", lat: -6.8164, lon: 39.2902 },
      { display_name: "Mwenge, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14110, Tanzania", lat: -6.7681, lon: 39.2274 },
      { display_name: "Sinza, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14113, Tanzania", lat: -6.7812, lon: 39.2223 },
      { display_name: "Masaki, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14112, Tanzania", lat: -6.7441, lon: 39.2812 },
      { display_name: "Mikocheni, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14111, Tanzania", lat: -6.7645, lon: 39.2492 },
      { display_name: "Ubungo Bus Terminal, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14114, Tanzania", lat: -6.7961, lon: 39.2155 },
      { display_name: "Mbezi Luis, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14115, Tanzania", lat: -6.7831, lon: 39.1952 },
      { display_name: "Kinondoni, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14110, Tanzania", lat: -6.7952, lon: 39.2631 },
      { display_name: "Temeke, Temeke Municipal, Dar es Salaam, Coastal Zone, 15101, Tanzania", lat: -6.855, lon: 39.265 },
      { display_name: "Kigamboni, Kigamboni Municipal, Dar es Salaam, Coastal Zone, 17101, Tanzania", lat: -6.825, lon: 39.31 },
      { display_name: "Ilala, Ilala Municipal, Dar es Salaam, Coastal Zone, 12101, Tanzania", lat: -6.827, lon: 39.262 },
      { display_name: "Gerezani, Ilala Municipal, Dar es Salaam, Coastal Zone, 11102, Tanzania", lat: -6.8239, lon: 39.2797 },
      { display_name: "Oysterbay, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14112, Tanzania", lat: -6.7725, lon: 39.2789 },
      { display_name: "Msasani, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14111, Tanzania", lat: -6.7561, lon: 39.2741 },
      { display_name: "Tabata, Ilala Municipal, Dar es Salaam, Coastal Zone, 12105, Tanzania", lat: -6.819, lon: 39.215 },
      { display_name: "Segerea, Ilala Municipal, Dar es Salaam, Coastal Zone, 12108, Tanzania", lat: -6.84, lon: 39.19 },
      { display_name: "Kawe, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14109, Tanzania", lat: -6.7389, lon: 39.2558 },
      { display_name: "Tegeta, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14108, Tanzania", lat: -6.685, lon: 39.214 },
      { display_name: "Kunduchi, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14107, Tanzania", lat: -6.669, lon: 39.219 },
      { display_name: "Kibamba, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14116, Tanzania", lat: -6.79, lon: 39.11 },
      { display_name: "Kimara, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14113, Tanzania", lat: -6.792, lon: 39.167 },
      { display_name: "Kisutu, Ilala Municipal, Dar es Salaam, Coastal Zone, 11104, Tanzania", lat: -6.814, lon: 39.287 },
      { display_name: "Upanga, Ilala Municipal, Dar es Salaam, Coastal Zone, 11102, Tanzania", lat: -6.804, lon: 39.28 },
      { display_name: "Mbagala, Temeke Municipal, Dar es Salaam, Coastal Zone, 15102, Tanzania", lat: -6.891, lon: 39.269 },
      { display_name: "Chanika, Ilala Municipal, Dar es Salaam, Coastal Zone, 12111, Tanzania", lat: -6.91, lon: 39.08 },
      { display_name: "Kivukoni Ferry, Ilala Municipal, Dar es Salaam, Coastal Zone, 11105, Tanzania", lat: -6.821, lon: 39.299 },
      { display_name: "Boko, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14107, Tanzania", lat: -6.649, lon: 39.191 },
      { display_name: "Bunju, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14106, Tanzania", lat: -6.611, lon: 39.166 },
      { display_name: "Julius Nyerere Airport (JNIA), Kipawa, Ukonga, Ilala Municipal, Dar es Salaam, Coastal Zone, 12109, Tanzania", lat: -6.8781, lon: 39.2026 },
      { display_name: "Tazara, Temeke Municipal, Dar es Salaam, Coastal Zone, 15101, Tanzania", lat: -6.843, lon: 39.241 },
      { display_name: "Morocco, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14110, Tanzania", lat: -6.7885, lon: 39.2604 },
      { display_name: "Tandika, Temeke Municipal, Dar es Salaam, Coastal Zone, 15103, Tanzania", lat: -6.858, lon: 39.259 },
      { display_name: "Buguruni, Ilala Municipal, Dar es Salaam, Coastal Zone, 12102, Tanzania", lat: -6.828, lon: 39.245 },
      { display_name: "Vingunguti, Ilala Municipal, Dar es Salaam, Coastal Zone, 12103, Tanzania", lat: -6.842, lon: 39.218 },
      { display_name: "Kijitonyama, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14110, Tanzania", lat: -6.778, lon: 39.245 },
      { display_name: "Makumbusho, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14110, Tanzania", lat: -6.776, lon: 39.241 },
      { display_name: "Coco Beach, Oysterbay, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14112, Tanzania", lat: -6.765, lon: 39.294 },
      { display_name: "The Slipway, Oysterbay, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14112, Tanzania", lat: -6.749, lon: 39.284 },
      { display_name: "Mlimani City Mall, Sam Nujoma Road, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14113, Tanzania", lat: -6.7722, lon: 39.2241 },
      { display_name: "Karume, Ilala Municipal, Dar es Salaam, Coastal Zone, 12101, Tanzania", lat: -6.8202, lon: 39.2612 },
      { display_name: "Machinga Complex, Ilala Municipal, Dar es Salaam, Coastal Zone, 12101, Tanzania", lat: -6.8218, lon: 39.2598 },
      { display_name: "Kigogo, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14110, Tanzania", lat: -6.807, lon: 39.231 },
      { display_name: "Mabibo, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14113, Tanzania", lat: -6.801, lon: 39.211 },
      { display_name: "Manzese, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14113, Tanzania", lat: -6.793, lon: 39.217 },
      { display_name: "Keko, Temeke Municipal, Dar es Salaam, Coastal Zone, 15101, Tanzania", lat: -6.837, lon: 39.282 },
      { display_name: "Chang’ombe, Temeke Municipal, Dar es Salaam, Coastal Zone, 15101, Tanzania", lat: -6.841, lon: 39.268 },
      { display_name: "Kurasini, Temeke Municipal, Dar es Salaam, Coastal Zone, 15101, Tanzania", lat: -6.848, lon: 39.289 },
      { display_name: "Dodoma Town Central, Dodoma City, Mkoa wa Dodoma, Central Zone, Tanzania", lat: -6.1722, lon: 35.7481 },
      { display_name: "Arusha Clock Tower, Arusha Urban, Mkoa wa Arusha, Northern Zone, Tanzania", lat: -3.3731, lon: 36.6857 },
      { display_name: "Mwanza City Centre, Nyamagana, Mkoa wa Mwanza, Lake Zone, Tanzania", lat: -2.5164, lon: 32.9018 },
      { display_name: "Zanzibar Stone Town, Mjini Magharibi, Zanzibar, Tanzania", lat: -6.1659, lon: 39.199 },
    ];

    for (const p of places) {
      const d = Math.pow(p.lat - lat, 2) + Math.pow(p.lon - lng, 2);
      if (d < minDistance) {
        minDistance = d;
        nearestName = p.display_name;
      }
    }
    return nearestName;
  };

  const reverseGeocode = async (lat: number, lng: number) => {
    try {
      const data = await reverseGeocodeOfflineFirst(lat, lng, 18);
      if (data) {
        const addr = formatAddress(data) || data.display_name;
        if (addr && addr !== "Unknown Area" && addr !== "Eneo Halijapatikana" && addr !== "Unknown Location") {
          return addr;
        }
      }
      return getNearestPopularPlace(lat, lng);
    } catch {
      return getNearestPopularPlace(lat, lng);
    }
  };

  const handleCurrentLocation = async (isInitial = false) => {
    setIsAutoLocated(true);
    let fallbackCalled = false;
    let gpsResolved = false;
    const inIframe = window.self !== window.top;
    
    const triggerIpFallback = async () => {
      if (gpsResolved || fallbackCalled) return;
      fallbackCalled = true;
      console.log("[TaxiBooking] Attempting IP-based geolocation fallback...");
      
      // Try freeipapi.com
      try {
        const ipRes = await fetch("https://freeipapi.com/api/json");
        if (ipRes.ok) {
          const ipData = await ipRes.json();
          if (ipData && typeof ipData.latitude === 'number' && typeof ipData.longitude === 'number' && ipData.latitude !== 0) {
            const lat = ipData.latitude;
            const lng = ipData.longitude;
            
            if (isInTanzania(lat, lng)) {
              setPickupPos([lat, lng]);
              setSettingMode("pickup");
              const addr = await reverseGeocode(lat, lng);
              if (addr && addr !== "Unknown Area" && addr !== "Eneo Halijapatikana" && addr !== "Unknown Location") {
                setPickup(addr);
              } else {
                setPickup(getNearestPopularPlace(lat, lng));
              }
              if (!isInitial) {
                toast.success(`Eneo lako limetambuliwa (${ipData.cityName || 'Kabla nawe'}) 📍`);
              }
              return;
            } else {
              console.warn("[TaxiBooking] freeipapi returned coordinates outside Tanzania:", lat, lng);
            }
          }
        }
      } catch (err) {
        console.warn("[TaxiBooking] freeipapi fallback failed:", err);
      }

      // Try ipwho.is
      try {
        const ipRes = await fetch("https://ipwho.is/");
        if (ipRes.ok) {
          const ipData = await ipRes.json();
          if (ipData && ipData.success && typeof ipData.latitude === 'number' && typeof ipData.longitude === 'number') {
            const lat = ipData.latitude;
            const lng = ipData.longitude;
            
            if (isInTanzania(lat, lng)) {
              setPickupPos([lat, lng]);
              setSettingMode("pickup");
              const addr = await reverseGeocode(lat, lng);
              if (addr && addr !== "Unknown Area" && addr !== "Eneo Halijapatikana" && addr !== "Unknown Location") {
                setPickup(addr);
              } else {
                setPickup(getNearestPopularPlace(lat, lng));
              }
              if (!isInitial) {
                toast.success(`Eneo lako limetambuliwa Swahili (${ipData.city || 'Karibu nawe'}) 📍`);
              }
              return;
            } else {
              console.warn("[TaxiBooking] ipwho.is returned coordinates outside Tanzania:", lat, lng);
            }
          }
        }
      } catch (err) {
        console.warn("[TaxiBooking] ipwho.is fallback failed:", err);
      }

      // Try ipapi.co
      try {
        const ipRes = await fetch("https://ipapi.co/json/");
        if (ipRes.ok) {
          const ipData = await ipRes.json();
          if (ipData && typeof ipData.latitude === 'number' && typeof ipData.longitude === 'number') {
            const lat = ipData.latitude;
            const lng = ipData.longitude;
            
            if (isInTanzania(lat, lng)) {
              setPickupPos([lat, lng]);
              setSettingMode("pickup");
              const addr = await reverseGeocode(lat, lng);
              if (addr && addr !== "Unknown Area" && addr !== "Eneo Halijapatikana" && addr !== "Unknown Location") {
                setPickup(addr);
              } else {
                setPickup(getNearestPopularPlace(lat, lng));
              }
              if (!isInitial) {
                toast.success(`Eneo lako limetambuliwa (${ipData.city || 'Karibu nawe'}) 📍`);
              }
              return;
            } else {
              console.warn("[TaxiBooking] ipapi.co returned coordinates outside Tanzania:", lat, lng);
            }
          }
        }
      } catch (err) {
        console.warn("[TaxiBooking] ipapi.co fallback failed:", err);
      }

      // If all fallbacks fail or return locations outside of TZ, set default coordinates (Mwenge, Dar es Salaam)
      console.log("[TaxiBooking] Geolocation failed or coordinates are outside Tanzania. Using default Dar es Salaam.");
      const defLat = -6.7681;
      const defLng = 39.2274;
      setPickupPos([defLat, defLng]);
      setSettingMode("pickup");
      try {
        const startAddr = await reverseGeocode(defLat, defLng);
        if (startAddr && startAddr !== "Eneo Halijapatikana" && startAddr !== "Unknown Area" && startAddr !== "Unknown Location") {
          setPickup(startAddr);
        } else {
          setPickup("Mwenge, Dar es Salaam");
        }
      } catch (e) {
        setPickup("Mwenge, Dar es Salaam");
      }
      
      if (!isInitial) {
        if (inIframe) {
          toast.error("Imeshindwa kupata GPS sahihi kwenye Preview. Bofya alama ya 'Fungua katika Tab Mpya' juu kulia kupata GPS kamili! 📍", { duration: 8000 });
        } else {
          toast.error("Imeshindwa kukupata ki-GPS (Nje ya nchi au umezima location). Tumekuweka Mwenge, Dar es Salaam! 📍", { duration: 6000 });
        }
      }
    };

    if ("geolocation" in navigator) {
      let timer: any = null;
      if (isInitial) {
        // Non-blocking timer to guarantee rapid interface initialization on slow mobile connections
        timer = setTimeout(() => {
          triggerIpFallback();
        }, 3500);
      } else {
        toast.loading("Inatafuta mahali ulipo sahihi kwa GPS... 📡", { id: "gps-loading" });
      }

      navigator.geolocation.getCurrentPosition(
        async (position) => {
          gpsResolved = true;
          if (timer) clearTimeout(timer);
          if (!isInitial) toast.dismiss("gps-loading");
          
          const lat = position.coords.latitude;
          const lng = position.coords.longitude;
          
          if (lat && lng && isInTanzania(lat, lng)) {
            setPickupPos([lat, lng]);
            setSettingMode("pickup");
            const addr = await reverseGeocode(lat, lng);
            if (addr && addr !== "Unknown Area" && addr !== "Eneo Halijapatikana" && addr !== "Unknown Location") {
              setPickup(addr);
            } else {
              setPickup(getNearestPopularPlace(lat, lng));
            }
            if (!isInitial) {
              toast.success("Eneo lako la sasa limepatikana kupitia GPS! 📍");
            }
          } else {
            console.warn("[TaxiBooking] GPS returned coordinates outside Tanzania or empty:", lat, lng);
            await triggerIpFallback();
          }
        },
        async (error) => {
          console.warn("High accuracy GPS timed out, attempting fast cellular triangulation...", error);
          
          // Fall back gracefully to low-accuracy cellular/WiFi position (extremely fast indoors)
          navigator.geolocation.getCurrentPosition(
            async (positionLow) => {
              gpsResolved = true;
              if (timer) clearTimeout(timer);
              if (!isInitial) toast.dismiss("gps-loading");
              
              const lat = positionLow.coords.latitude;
              const lng = positionLow.coords.longitude;
              
              if (lat && lng && isInTanzania(lat, lng)) {
                setPickupPos([lat, lng]);
                setSettingMode("pickup");
                const addr = await reverseGeocode(lat, lng);
                if (addr && addr !== "Unknown Area" && addr !== "Eneo Halijapatikana" && addr !== "Unknown Location") {
                  setPickup(addr);
                } else {
                  setPickup(getNearestPopularPlace(lat, lng));
                }
                if (!isInitial) {
                  toast.success("Eneo lako limegunduliwa! 📍");
                }
              } else {
                console.warn("[TaxiBooking] Low-accuracy GPS returned coordinates outside Tanzania or empty:", lat, lng);
                await triggerIpFallback();
              }
            },
            async (errorLow) => {
              if (timer) clearTimeout(timer);
              if (!isInitial) toast.dismiss("gps-loading");
              console.warn("[TaxiBooking] Triangulation fallback to IP position:", errorLow);
              await triggerIpFallback();
            },
            { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 }
          );
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
      );
    } else {
      triggerIpFallback();
    }
  };

  // Load initial readable names & detect current location
  useEffect(() => {
    handleCurrentLocation(true);
  }, []);

  // Real-time Phone Compass Orientation Listener
  // When customer/user points or turns their phone in any direction, track device heading
  useEffect(() => {
    let lastCompassTime = 0;

    const handleOrientation = (e: DeviceOrientationEvent) => {
      const now = Date.now();
      if (now - lastCompassTime < 50) return; // ~20fps for fluid response

      let compassVal: number | null = null;

      // 1. iOS Safari (webkitCompassHeading: 0=North, 90=East, 180=South, 270=West)
      if (typeof (e as any).webkitCompassHeading === 'number' && !isNaN((e as any).webkitCompassHeading)) {
        compassVal = (e as any).webkitCompassHeading;
      }
      // 2. Android deviceorientationabsolute or absolute: true
      else if ((e as any).absolute === true && typeof e.alpha === 'number' && !isNaN(e.alpha)) {
        hasAbsoluteSensorRef.current = true;
        compassVal = (360 - e.alpha) % 360;
      }
      else if (e.type === 'deviceorientationabsolute' && typeof e.alpha === 'number' && !isNaN(e.alpha)) {
        hasAbsoluteSensorRef.current = true;
        compassVal = (360 - e.alpha) % 360;
      }
      // 3. Fallback standard deviceorientation alpha if absolute not available
      else if (typeof e.alpha === 'number' && !isNaN(e.alpha) && !hasAbsoluteSensorRef.current) {
        compassVal = (360 - e.alpha) % 360;
      }

      if (compassVal !== null && !isNaN(compassVal)) {
        lastCompassTime = now;
        const normalized = Math.round((compassVal + 360) % 360);
        setPhoneHeading(normalized);
      }
    };

    if (typeof DeviceOrientationEvent !== 'undefined' && typeof (DeviceOrientationEvent as any).requestPermission === 'function') {
      (DeviceOrientationEvent as any).requestPermission()
        .then((state: string) => {
          if (state === 'granted') {
            setCompassPermissionGranted(true);
            window.addEventListener('deviceorientation', handleOrientation, true);
          }
        })
        .catch(() => {});
    } else {
      setCompassPermissionGranted(true);
      window.addEventListener('deviceorientationabsolute', handleOrientation, true);
      window.addEventListener('deviceorientation', handleOrientation, true);
    }

    return () => {
      window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
      window.removeEventListener('deviceorientation', handleOrientation, true);
    };
  }, []);

  // Watch customer's actual GPS location in real-time
  useEffect(() => {
    if ("geolocation" in navigator) {
      const watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          if (lat && lng) {
            setUserLivePos([lat, lng]);
          }
          if (typeof pos.coords.heading === 'number' && !isNaN(pos.coords.heading) && pos.coords.heading >= 0) {
            if (phoneHeading === null) {
              setPhoneHeading(Math.round(pos.coords.heading));
            }
          }
        },
        (err) => {
          console.warn("[TaxiBooking] watchPosition error:", err);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 }
      );
      return () => navigator.geolocation.clearWatch(watchId);
    }
  }, [phoneHeading]);

  const [extraStops, setExtraStops] = useState<Array<{ id: string; address: string; lat?: number; lng?: number }>>([]);
  const effectiveStops = useMemo(() => {
    if (activeRide?.stops && Array.isArray(activeRide.stops) && activeRide.stops.length > 0) {
      return activeRide.stops;
    }
    return extraStops;
  }, [activeRide?.stops, extraStops]);

  const { routeCoords, totalDistance, totalDuration } = useRouting(
    pickupPos,
    isDestinationConfirmed && destination ? destPos : [NaN, NaN],
    false,
    effectiveStops
  );

  const { createRide, isLoading: isCreatingRide } = useCreateRide();

  const [timeTicker, setTimeTicker] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setTimeTicker((prev) => prev + 1);
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  // Reset secondsOffset when ride status or ID changes
  useEffect(() => {
    setSecondsOffset(0);
  }, [rideId, activeRide?.status]);
  const [driverLivePos, setDriverLivePos] = useState<{
    lat: number;
    lng: number;
    heading?: number;
  } | null>(null);
  const [liveDistance, setLiveDistance] = useState<number | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const lastFetchedPosRef = useRef<any>(null);
  const driverBearingsRef = useRef<Record<string, { lat: number; lng: number; bearing: number }>>({});

  const driverApproachRouteRef = useRef<[number, number][]>([]);
  const [approachRoute, setApproachRoute] = useState<[number, number][]>([]);
  const [realTripRoute, setRealTripRoute] = useState<[number, number][]>([]);
  const lastActiveRideIdStatusRef = useRef<string>("");

  useEffect(() => {
    if (!activeRide) {
      setRealTripRoute([]);
      return;
    }

    const { pickup, destination } = activeRide;
    if (!pickup || !destination) return;

    const fetchTripRoute = async () => {
      const pickupStr = `${pickup.lng},${pickup.lat}`;
      const destStr = `${destination.lng},${destination.lat}`;
      const url = `/api/geo/route?coords=${encodeURIComponent(pickupStr + ";" + destStr)}`;
      const pPt = { lat: Number(pickup.lat), lng: Number(pickup.lng) };
      const dPt = { lat: Number(destination.lat), lng: Number(destination.lng) };

      if (!isEffectivelyOffline()) {
        try {
          const response = await fetch(url);
          if (response.ok) {
            let json = await response.json();
            if (json.isFallback) {
              const directUrls = [
                `https://router.project-osrm.org/route/v1/driving/${pickupStr};${destStr}?overview=full&geometries=geojson&steps=true`,
                `https://routing.openstreetmap.de/routed-car/route/v1/driving/${pickupStr};${destStr}?overview=full&geometries=geojson&steps=true`,
              ];
              for (const directUrl of directUrls) {
                try {
                  const clientRes = await fetch(directUrl);
                  if (clientRes.ok) {
                    const clientJson = await clientRes.json();
                    if (clientJson && clientJson.code === "Ok" && clientJson.routes && clientJson.routes.length > 0) {
                      json = clientJson;
                      break;
                    }
                  }
                } catch {}
              }
            }

            if (json.code === "Ok" && json.routes && json.routes.length > 0) {
              const route = json.routes[0];
              const coords: [number, number][] = route.geometry.coordinates.map(
                (c: number[]) => [c[1], c[0]] as [number, number]
              );
              if (coords.length > 0) {
                void cacheRouteOffline({
                  origin: pPt,
                  destination: dPt,
                  mode: 'driving-traffic',
                  routes: [
                    {
                      id: 'taxi-trip-0',
                      summary: 'Njia ya Safari',
                      distanceMeters: Number(route.distance || 0),
                      durationSeconds: Number(route.duration || 0),
                      trafficStatus: 'clear',
                      trafficLabel: 'Kawaida',
                      geometry: route.geometry,
                      congestionGeoJson: { type: 'FeatureCollection', features: [] },
                      steps: [],
                      source: 'osrm',
                    },
                  ],
                });
                setRealTripRoute(coords);
                return;
              }
            }
          }
        } catch (e) {
          console.warn("[TaxiBooking] Online trip route failed, using offline cache/corridor:", e);
        }
      }

      const cached = await findCachedRouteOffline({ origin: pPt, destination: dPt, mode: 'driving-traffic' });
      const fallbackRoute = cached?.[0] || buildOfflineRoadAwareRoute({ origin: pPt, destination: dPt, mode: 'driving-traffic' });
      if (fallbackRoute?.geometry?.coordinates?.length >= 2) {
        setRealTripRoute(
          fallbackRoute.geometry.coordinates.map((c: number[]) => [c[1], c[0]] as [number, number])
        );
      }
    };

    fetchTripRoute();
  }, [activeRide?.id, activeRide?.pickup?.lat, activeRide?.destination?.lat]);

  const lastReroutePosRef = useRef<{lat: number, lng: number} | null>(null);

  useEffect(() => {
    if (!activeRide || activeRide.status !== "on_trip" || !driverLivePos || realTripRoute.length === 0) {
      lastReroutePosRef.current = null;
      return;
    }

    const getDistMetersLocal = (p1: {lat: number, lng: number}, p2: {lat: number, lng: number}) => {
      const R = 6371000;
      const dLat = (p2.lat - p1.lat) * Math.PI / 180;
      const dLon = (p2.lng - p1.lng) * Math.PI / 180;
      const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
                Math.cos(p1.lat * Math.PI / 180) * Math.cos(p2.lat * Math.PI / 180) *
                Math.sin(dLon/2) * Math.sin(dLon/2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
      return R * c;
    };

    // Calculate minimum distance from driver's live position to any point on our active trip route line
    let minDistance = Infinity;
    for (let i = 0; i < realTripRoute.length; i++) {
      const d = getDistMetersLocal(driverLivePos, { lat: realTripRoute[i][0], lng: realTripRoute[i][1] });
      if (d < minDistance) {
        minDistance = d;
      }
    }

    // If driver is more than 80 meters away from the active route, we treat this as a road deviation ("anti way")
    // and fetch a new route instantly from their current position to destination
    if (minDistance > 80) {
      // Throttle: only reroute if they have moved at least 50 meters from our last reroute position
      if (lastReroutePosRef.current) {
        const movedSinceLastReroute = getDistMetersLocal(driverLivePos, lastReroutePosRef.current);
        if (movedSinceLastReroute < 50) {
          return;
        }
      }

      console.log(`[TaxiBooking] Road deviation ("anti way") detected! Distance to route: ${minDistance.toFixed(1)}m. Recalculating trip route...`);

      const triggerRerouteFetch = async () => {
        const driverStr = `${driverLivePos.lng},${driverLivePos.lat}`;
        const destStr = `${activeRide.destination.lng},${activeRide.destination.lat}`;
        const url = `/api/geo/route?coords=${encodeURIComponent(driverStr + ";" + destStr)}`;

        try {
          const response = await fetch(url);
          if (response.ok) {
            let json = await response.json();
            if (json.isFallback) {
              const directUrls = [
                `https://router.project-osrm.org/route/v1/driving/${driverStr};${destStr}?overview=full&geometries=geojson&steps=true`,
                `https://routing.openstreetmap.de/routed-car/route/v1/driving/${driverStr};${destStr}?overview=full&geometries=geojson&steps=true`
              ];
              for (const directUrl of directUrls) {
                try {
                  const clientRes = await fetch(directUrl);
                  if (clientRes.ok) {
                    const clientJson = await clientRes.json();
                    if (clientJson && clientJson.code === "Ok" && clientJson.routes && clientJson.routes.length > 0) {
                      json = clientJson;
                      break;
                    }
                  }
                } catch (e) {}
              }
            }

            if (json.code === "Ok" && json.routes && json.routes.length > 0) {
              const route = json.routes[0];
              const coords: [number, number][] = route.geometry.coordinates.map(
                (c: number[]) => [c[1], c[0]] as [number, number]
              );
              if (coords.length > 0) {
                console.log("[TaxiBooking] Successfully rerouted trip line following driver's road deviation!");
                setRealTripRoute(coords);
                lastReroutePosRef.current = driverLivePos;

                // Sync new coordinates back to Firestore so driver simulation and shared viewers are fully aligned
                try {
                  await updateDoc(doc(db, "rides", activeRide.id), {
                    routeCoords: coords.map(c => ({ lat: c[0], lng: c[1] })),
                    navigationMessage: "Njia mpya imepatikana! Antway inaendelea kukuongoza.",
                    isRerouting: false,
                    updatedAt: serverTimestamp()
                  });
                  toast.info("🔄 Antway: Njia imerekebishwa kufuatana na mabadiliko ya barabara!", {
                    duration: 5000
                  });
                } catch (err) {
                  console.error("Failed to update reroute in Firestore:", err);
                }
              }
            }
          }
        } catch (err) {
          console.error("Failed to fetch dynamic reroute:", err);
        }
      };

      triggerRerouteFetch();
    }
  }, [driverLivePos, activeRide?.id, activeRide?.status, realTripRoute.length]);

  // Automated effect that listens specifically to the isRerouting flag in Firestore
  // to instantly recalculate and sync the detour route when triggered automatically or manually
  useEffect(() => {
    if (!activeRide || !activeRide.isRerouting || !driverLivePos || !activeRide.destination) return;

    console.log("[TaxiBooking] Firestore isRerouting flag is true! Automatically recalculating route...");

    const recalculateDueToFlag = async () => {
      const driverStr = `${driverLivePos.lng},${driverLivePos.lat}`;
      const destStr = `${activeRide.destination.lng},${activeRide.destination.lat}`;
      const url = `/api/geo/route?coords=${encodeURIComponent(driverStr + ";" + destStr)}`;

      try {
        const response = await fetch(url);
        if (response.ok) {
          let json = await response.json();
          if (json.isFallback) {
            const directUrls = [
              `https://router.project-osrm.org/route/v1/driving/${driverStr};${destStr}?overview=full&geometries=geojson&steps=true`,
              `https://routing.openstreetmap.de/routed-car/route/v1/driving/${driverStr};${destStr}?overview=full&geometries=geojson&steps=true`
            ];
            for (const directUrl of directUrls) {
              try {
                const clientRes = await fetch(directUrl);
                if (clientRes.ok) {
                  const clientJson = await clientRes.json();
                  if (clientJson && clientJson.code === "Ok" && clientJson.routes && clientJson.routes.length > 0) {
                    json = clientJson;
                    break;
                  }
                }
              } catch (e) {}
            }
          }

          if (json.code === "Ok" && json.routes && json.routes.length > 0) {
            const route = json.routes[0];
            const coords: [number, number][] = route.geometry.coordinates.map(
              (c: number[]) => [c[1], c[0]] as [number, number]
            );
            if (coords.length > 0) {
              console.log("[TaxiBooking] Successfully auto-recalculated detour route from isRerouting flag!");
              setRealTripRoute(coords);
              lastReroutePosRef.current = driverLivePos;

              try {
                await updateDoc(doc(db, "rides", activeRide.id), {
                  routeCoords: coords.map(c => ({ lat: c[0], lng: c[1] })),
                  navigationMessage: "Njia mpya imepatikana! Antway inaendelea kukuongoza.",
                  isRerouting: false,
                  updatedAt: serverTimestamp()
                });
                toast.info("🔄 Antway: Njia imerekebishwa kufuatana na mabadiliko ya barabara!", {
                  duration: 5000
                });
              } catch (err) {
                console.error("Failed to update reroute from flag in Firestore:", err);
              }
            }
          }
        }
      } catch (err) {
        console.error("Failed to fetch dynamic reroute from flag:", err);
      }
    };

    recalculateDueToFlag();
  }, [activeRide?.id, activeRide?.isRerouting, driverLivePos?.lat, driverLivePos?.lng]);

  // Instantly reflect updated Firestore routeCoords in local map state
  useEffect(() => {
    if (activeRide?.routeCoords && activeRide.routeCoords.length > 2) {
      const normalized = getNormalizedCoords(activeRide.routeCoords);
      if (normalized.length > 0) {
        setRealTripRoute(normalized);
      }
    }
  }, [activeRide?.id, activeRide?.routeCoords ? JSON.stringify(activeRide.routeCoords) : '']);

  useEffect(() => {
    if (!activeRide) {
      driverApproachRouteRef.current = [];
      setApproachRoute([]);
      lastActiveRideIdStatusRef.current = "";
      return;
    }

    const currentKey = `${activeRide.id}_${activeRide.status}`;
    if (lastActiveRideIdStatusRef.current !== currentKey) {
      lastActiveRideIdStatusRef.current = currentKey;

      if (["accepted", "driver_arriving"].includes(activeRide.status) && activeRide.driverLocation) {
        const startLoc = activeRide.driverLocation;
        const pickupLoc = activeRide.pickup;

        // Immediately populate a quick simulated fallback so there is zero rendering delay
        const initialSim = generateSimulatedRoads(
          [startLoc.lat, startLoc.lng],
          [pickupLoc.lat, pickupLoc.lng]
        );
        driverApproachRouteRef.current = initialSim;
        setApproachRoute(initialSim);

        // Fetch precise real-world street routing
        const fetchRealApproach = async () => {
          try {
            const pickupStr = `${pickupLoc.lng},${pickupLoc.lat}`;
            const startStr = `${startLoc.lng},${startLoc.lat}`;
            const url = `/api/geo/route?coords=${encodeURIComponent(startStr + ";" + pickupStr)}`;
            const response = await fetch(url);
            if (!response.ok) throw new Error("API server response failed");
            let json = await response.json();

            if (json.isFallback) {
              const directUrls = [
                `https://router.project-osrm.org/route/v1/driving/${startStr};${pickupStr}?overview=full&geometries=geojson&steps=true`,
                `https://routing.openstreetmap.de/routed-car/route/v1/driving/${startStr};${pickupStr}?overview=full&geometries=geojson&steps=true`,
                `http://router.project-osrm.org/route/v1/driving/${startStr};${pickupStr}?overview=full&geometries=geojson&steps=true`,
                `http://routing.openstreetmap.de/routed-car/route/v1/driving/${startStr};${pickupStr}?overview=full&geometries=geojson&steps=true`
              ];
              for (const directUrl of directUrls) {
                try {
                  const clientRes = await fetch(directUrl);
                  if (clientRes.ok) {
                    const clientJson = await clientRes.json();
                    if (clientJson && clientJson.code === "Ok" && clientJson.routes && clientJson.routes.length > 0) {
                      json = clientJson;
                      break;
                    }
                  }
                } catch (errDirect) {
                  console.warn("Direct approach fetch failed:", errDirect);
                }
              }
            }

            if (json.code === "Ok" && json.routes && json.routes.length > 0) {
              const route = json.routes[0];
              const coords: [number, number][] = route.geometry.coordinates.map(
                (c: number[]) => [c[1], c[0]] as [number, number]
              );
              if (coords.length > 0) {
                driverApproachRouteRef.current = coords;
                setApproachRoute(coords);
                console.log("[Customer View] Driver approach route fetched from real roads API successfully!");
              }
            }
          } catch (err) {
            console.error("Failed to fetch real driver approach route:", err);
          }
        };

        fetchRealApproach();
      } else {
        driverApproachRouteRef.current = [];
        setApproachRoute([]);
      }
    }
  }, [activeRide?.id, activeRide?.status, activeRide?.driverLocation?.lat, activeRide?.driverLocation?.lng]);

  const sliceRouteFromCurrentPos = (
    fullRoute: [number, number][],
    currentPos: { lat: number; lng: number } | null
  ): [number, number][] => {
    if (!fullRoute || fullRoute.length === 0) return [];
    if (!currentPos) return fullRoute;

    let minDistance = Infinity;
    let closestIndex = 0;

    for (let i = 0; i < fullRoute.length; i++) {
      const lat = fullRoute[i][0];
      const lng = fullRoute[i][1];
      const diffLat = lat - currentPos.lat;
      const diffLng = lng - currentPos.lng;
      const dist = diffLat * diffLat + diffLng * diffLng;

      if (dist < minDistance) {
        minDistance = dist;
        closestIndex = i;
      }
    }

    const sliced = [...fullRoute.slice(closestIndex)];
    // Always connect the active trip line seamlessly to the driver's exact position to avoid any visual gap
    if (sliced.length > 0) {
      sliced[0] = [currentPos.lat, currentPos.lng];
    }
    return sliced;
  };

   // Persistence/Sharing: Look for active rides or shared rides on mount
  useEffect(() => {
    const paramRideId = searchParams.get("rideId");
    if (paramRideId) {
      // If unauthenticated or guest spectator, redirect smoothly to the dedicated public tracker
      if (!user || user.isAnonymous) {
        navigate(`/track?rideId=${paramRideId}`, { replace: true });
        return;
      }
      console.log("[TaxiBooking] Loading shared ride from url param:", paramRideId);
      setRideId(paramRideId);
      setIsRestoring(false);
      return;
    }

    if (loading) return;

    if (!user) {
      setIsRestoring(false);
      navigate("/login");
      return;
    }

    console.log("[TaxiBooking] Checking for active rides for user:", user.uid);
    const ridesRef = collection(db, "rides");
    const q = query(
      ridesRef,
      where("customerId", "==", user.uid),
      where("status", "in", [
        "pending",
        "accepted",
        "driver_arriving",
        "driver_arrived",
        "on_trip",
      ]),
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        if (!snapshot.empty) {
          const ride = {
            id: snapshot.docs[0].id,
            ...snapshot.docs[0].data(),
          } as any;
          console.log(
            "[TaxiBooking] Found persisting active ride:",
            ride.id,
            "status:",
            ride.status,
          );
          setRideId(ride.id);

          // Immediate step transition logic if possible
          if (ride.status === "on_trip") setStep("on_trip");
          else if (ride.status === "driver_arrived") setStep("arriving");
          else if (
            ride.status === "accepted" ||
            ride.status === "driver_arriving"
          )
            setStep("found");
          else if (ride.status === "pending") setStep("searching");
          else if (ride.status === "completed") setStep("rating");
        }
        setIsRestoring(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, "rides");
        setIsRestoring(false);
      }
    );

    return () => unsubscribe();
  }, [user, loading, searchParams]);

  // Live Tracking: Synchronize specialized states from the active ride
  useEffect(() => {
    if (activeRide) {
      if (activeRide.pickup) {
        const pLat = Number(activeRide.pickup.lat ?? (activeRide.pickup as any).latitude);
        const pLng = Number(activeRide.pickup.lng ?? (activeRide.pickup as any).lon ?? (activeRide.pickup as any).longitude);
        if (!isNaN(pLat) && !isNaN(pLng)) {
          setPickupPos([pLat, pLng]);
        }
        setPickup(activeRide.pickup.address || pickup);
      }
      if (activeRide.destination) {
        const dLat = Number(activeRide.destination.lat ?? (activeRide.destination as any).latitude);
        const dLng = Number(activeRide.destination.lng ?? (activeRide.destination as any).lon ?? (activeRide.destination as any).longitude);
        if (!isNaN(dLat) && !isNaN(dLng)) {
          setDestPos([dLat, dLng]);
        }
        setDestination(activeRide.destination.address || destination);
        if (activeRide.destination.address) {
          setIsDestinationConfirmed(true);
        }
      }

      if (
        activeRide.driverLocation &&
        ["accepted", "driver_arriving", "driver_arrived", "on_trip"].includes(
          activeRide.status,
        )
      ) {
        console.log(
          "[TaxiBooking] Syncing driver location from ride doc:",
          activeRide.driverLocation,
        );
        const loc = activeRide.driverLocation;
        const drvLat = Number(loc.lat ?? (loc as any).latitude);
        const drvLng = Number(loc.lng ?? (loc as any).lon ?? (loc as any).longitude);
        if (!isNaN(drvLat) && !isNaN(drvLng)) {
          let headingVal = Number((loc as any).heading);
          if ((isNaN(headingVal) || headingVal === 0) && lastFetchedPosRef.current) {
            const prevLat = lastFetchedPosRef.current.lat;
            const prevLng = lastFetchedPosRef.current.lng;
            if (Math.abs(drvLat - prevLat) > 0.00001 || Math.abs(drvLng - prevLng) > 0.00001) {
              headingVal = calculateBearing(prevLat, prevLng, drvLat, drvLng);
            }
          }
          lastFetchedPosRef.current = { lat: drvLat, lng: drvLng };
          setDriverLivePos({ ...loc, lat: drvLat, lng: drvLng, heading: isNaN(headingVal) ? undefined : headingVal });
        }

        const target =
          activeRide.status === "on_trip"
            ? activeRide.destination
            : activeRide.pickup;
        const tgtLat = Number(target?.lat ?? (target as any)?.latitude);
        const tgtLng = Number(target?.lng ?? (target as any)?.lon ?? (target as any)?.longitude);
        if (!isNaN(drvLat) && !isNaN(drvLng) && !isNaN(tgtLat) && !isNaN(tgtLng)) {
          const dist = L.latLng(drvLat, drvLng).distanceTo(L.latLng(tgtLat, tgtLng));
          setLiveDistance(dist / 1000); // km
        }
      }
    }
  }, [
    activeRide?.driverLocation?.lat,
    activeRide?.driverLocation?.lng,
    (activeRide?.driverLocation as any)?.heading,
    activeRide?.status,
    activeRide?.pickup?.lat,
    activeRide?.destination?.lat,
  ]);

  // Optional: Also listen to the independent driver doc for even more frequent or "idle" updates
  useEffect(() => {
    if (
      activeRide?.driverId &&
      ["accepted", "driver_arriving", "driver_arrived", "on_trip"].includes(
        activeRide.status,
      )
    ) {
      const unsub = onSnapshot(
        doc(db, "drivers", activeRide.driverId),
        (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data();
            const pos = data.location || data.currentPosition;
            if (pos) {
              setDriverLivePos(pos);
            }
          }
        },
        (error) => {
          handleFirestoreError(
            error,
            OperationType.GET,
            `drivers/${activeRide.driverId}`,
          );
        },
      );
      return () => unsub();
    }
  }, [activeRide?.driverId, activeRide?.status]);
  useMatchmaking(activeRide as any);

  const [driverRouteCoords, setDriverRouteCoords] = useState<
    [number, number][]
  >([]);

  // Driver Route: Fetch route from driver to target with smart caching and slicing
  useEffect(() => {
    const fetchDriverRoute = async () => {
      if (!driverLivePos || !activeRide) return;
      const target =
        activeRide.status === "on_trip"
          ? activeRide.destination
          : activeRide.pickup;

      // Helper to calculate distance in meters
      const getDistMetersLocal = (p1: {lat: number, lng: number}, p2: {lat: number, lng: number}) => {
        const R = 6371000; // meters
        const dLat = (p2.lat - p1.lat) * Math.PI / 180;
        const dLon = (p2.lng - p1.lng) * Math.PI / 180;
        const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
                  Math.cos(p1.lat * Math.PI / 180) * Math.cos(p2.lat * Math.PI / 180) *
                  Math.sin(dLon/2) * Math.sin(dLon/2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
        return R * c;
      };

      if (lastFetchedPosRef.current && driverRouteCoords.length > 0) {
        const dist = getDistMetersLocal(driverLivePos, lastFetchedPosRef.current);
        if (dist < 150) {
          // Find closest index on current route
          let minDistance = Infinity;
          let closestIndex = 0;
          for (let i = 0; i < driverRouteCoords.length; i++) {
            const coord = driverRouteCoords[i];
            const d = getDistMetersLocal(driverLivePos, { lat: coord[0], lng: coord[1] });
            if (d < minDistance) {
              minDistance = d;
              closestIndex = i;
            }
          }
          if (minDistance < 80) {
            setDriverRouteCoords(driverRouteCoords.slice(closestIndex));
            lastFetchedPosRef.current = driverLivePos;
            return;
          }
        }
      }

      try {
        const coords = `${driverLivePos.lng},${driverLivePos.lat};${target.lng},${target.lat}`;
        const response = await fetch(`/api/geo/route?coords=${encodeURIComponent(coords)}`);
        if (!response.ok)
          throw new Error(
            `Driver routing failed with status ${response.status}`,
          );
        let data = await response.json();

        // Direct browser address request if server falls back to simulated coordinates
        if (data.isFallback) {
          console.log("[TaxiBooking] Driver route server proxy returned fallback. Attempting DIRECT browser fetch...");
          const directUrls = [
            `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true`,
            `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true`,
            `http://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true`,
            `http://routing.openstreetmap.de/routed-car/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true`,
            `https://routing.openstreetmap.de/routed-bike/route/v1/bicycle/${coords}?overview=full&geometries=geojson&steps=true`,
            `http://routing.openstreetmap.de/routed-bike/route/v1/bicycle/${coords}?overview=full&geometries=geojson&steps=true`,
            `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coords}?overview=full&geometries=geojson&steps=true`,
            `http://routing.openstreetmap.de/routed-foot/route/v1/foot/${coords}?overview=full&geometries=geojson&steps=true`
          ];
          for (const directUrl of directUrls) {
            try {
              const clientRes = await fetch(directUrl);
              if (clientRes.ok) {
                const clientJson = await clientRes.json();
                if (clientJson && clientJson.code === "Ok" && clientJson.routes?.[0]) {
                  console.log(`[TaxiBooking] Driver route DIRECT fetch succeeded via ${directUrl}`);
                  data = clientJson;
                  break;
                }
              }
            } catch (errDirect) {
              console.warn(`[TaxiBooking] Driver direct fetch failed for ${directUrl}`, errDirect);
            }
          }
        }

        if (data.routes?.[0]) {
          const fetched: [number, number][] = data.routes[0].geometry.coordinates.map((c: any) => [c[1], c[0]]);
          if (fetched.length > 0) {
            const startPoint: [number, number] = [driverLivePos.lat, driverLivePos.lng];
            const endPoint: [number, number] = [target.lat, target.lng];
            
            const distStart = getDistMetersLocal(driverLivePos, { lat: fetched[0][0], lng: fetched[0][1] });
            if (distStart > 1 && distStart < 500) {
              fetched.unshift(startPoint);
            }
            const distEnd = getDistMetersLocal(
              { lat: endPoint[0], lng: endPoint[1] },
              { lat: fetched[fetched.length - 1][0], lng: fetched[fetched.length - 1][1] }
            );
            if (distEnd > 1 && distEnd < 500) {
              fetched.push(endPoint);
            }
          }
          setDriverRouteCoords(fetched);
          lastFetchedPosRef.current = driverLivePos;
        }
      } catch (e) {
        console.error("Driver routing failed", e);
      }
    };

    if (
      driverLivePos &&
      ["accepted", "driver_arriving", "driver_arrived", "on_trip"].includes(
        activeRide?.status || "",
      )
    ) {
      fetchDriverRoute();
    } else {
      setDriverRouteCoords([]);
      lastFetchedPosRef.current = null;
    }
  }, [driverLivePos, activeRide?.status]);

  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [searchTimer, setSearchTimer] = useState<any>(null);

  // Advanced Trip Options (Boresha Features)
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledDate, setScheduledDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
  });
  const [scheduledTime, setScheduledTime] = useState<string>("08:00");

  // Popup Modals (Aina ya Malipo na Safari ya Badae)
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);

  // Siku, Mwezi, Mwaka, Saa na Dakika temp states kwa ajili ya Custom Date/Time Picker
  const [pickerDay, setPickerDay] = useState<number>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.getDate();
  });
  const [pickerMonth, setPickerMonth] = useState<number>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.getMonth() + 1;
  });
  const [pickerYear, setPickerYear] = useState<number>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.getFullYear();
  });
  const [pickerHour, setPickerHour] = useState<number>(8);
  const [pickerMinute, setPickerMinute] = useState<number>(0);

  const openSchedulePicker = () => {
    try {
      const parts = scheduledDate.split('-');
      if (parts.length === 3) {
        setPickerYear(parseInt(parts[0], 10) || 2026);
        setPickerMonth(parseInt(parts[1], 10) || 9);
        setPickerDay(parseInt(parts[2], 10) || 8);
      }
      const timeParts = scheduledTime.split(':');
      if (timeParts.length === 2) {
        setPickerHour(parseInt(timeParts[0], 10) || 8);
        setPickerMinute(parseInt(timeParts[1], 10) || 0);
      }
    } catch {
      // ignore
    }
    setShowScheduleModal(true);
  };

  const applySchedulePicker = () => {
    const yyyy = String(pickerYear);
    const mm = String(pickerMonth).padStart(2, '0');
    const dd = String(pickerDay).padStart(2, '0');
    const hh = String(pickerHour).padStart(2, '0');
    const min = String(pickerMinute).padStart(2, '0');
    setScheduledDate(`${yyyy}-${mm}-${dd}`);
    setScheduledTime(`${hh}:${min}`);
    setIsScheduled(true);
    setShowScheduleModal(false);
  };

  const clearScheduleBooking = () => {
    setIsScheduled(false);
    setShowScheduleModal(false);
  };

  const handleQuickSchedule = (minutesFromNow: number) => {
    const d = new Date(Date.now() + minutesFromNow * 60 * 1000);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    setScheduledDate(`${yyyy}-${mm}-${dd}`);
    setScheduledTime(`${hours}:${mins}`);
    setIsScheduled(true);
  };

  const handleTomorrowSchedule = (timeStr: string = "08:00") => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    setScheduledDate(`${yyyy}-${mm}-${dd}`);
    setScheduledTime(timeStr);
    setIsScheduled(true);
  };
  
  const [newStopInput, setNewStopInput] = useState("");
  const [showAddStopInput, setShowAddStopInput] = useState(false);

  const [usePoints, setUsePoints] = useState(false);
  const userPointsBalance = 1200; // 1200 Points = TZS 1,200 discount

  const { drivers } = useNearbyDrivers(pickupPos);

  const getDriverBearing = (driverId: string, lat: number, lng: number): number => {
    const prev = driverBearingsRef.current[driverId];
    if (!prev) {
      const hash = driverId.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
      const initialBearing = hash % 360;
      driverBearingsRef.current[driverId] = { lat, lng, bearing: initialBearing };
      return initialBearing;
    }
    
    const dLat = Math.abs(lat - prev.lat);
    const dLng = Math.abs(lng - prev.lng);
    if (dLat > 0.00001 || dLng > 0.00001) {
      const radians = Math.PI / 180;
      const dLngRad = (lng - prev.lng) * radians;
      const lat1Rad = prev.lat * radians;
      const lat2Rad = lat * radians;
      
      const y = Math.sin(dLngRad) * Math.cos(lat2Rad);
      const x = Math.cos(lat1Rad) * Math.sin(lat2Rad) -
                Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(dLngRad);
      let brng = Math.atan2(y, x) * 180 / Math.PI;
      const targetBearing = (brng + 360) % 360;
      
      // Calculate shortest path continuous angle delta (no 360° flip glitch)
      const currentNorm = ((prev.bearing % 360) + 360) % 360;
      let diff = targetBearing - currentNorm;
      if (diff > 180) diff -= 360;
      if (diff < -180) diff += 360;
      const continuousBearing = prev.bearing + diff;
      
      driverBearingsRef.current[driverId] = { lat, lng, bearing: continuousBearing };
      return continuousBearing;
    }
    
    return prev.bearing;
  };

  const getDriverIcon = (type: string, driverId: string, lat: number, lng: number, dbHeading?: number) => {
    const rotation = typeof dbHeading === "number" ? dbHeading : getDriverBearing(driverId, lat, lng);
    const customVehicle = config?.vehicles?.[type];

    // Check if it is a custom image (which are usually side-profile pictures, e.g. of a motorcycle/car)
    // We only use the custom image when mapMarkerLayout is explicitly set to 'custom'
    const mapMarkerLayout = customVehicle?.mapMarkerLayout || 'top_down';

    const isCustomImageActive = customVehicle?.mapMarkerUrl && 
      !customVehicle.mapMarkerUrl.includes('image-removebg-preview') && 
      (mapMarkerLayout === 'custom' || mapMarkerLayout === 'custom_side' || mapMarkerLayout === 'custom_top_down');

    if (isCustomImageActive) {
      if (mapMarkerLayout === 'custom_top_down' || (mapMarkerLayout === 'custom' && type === 'bike')) {
        // Compute final orientation offset
        let finalRotation = rotation;
        const orientation = customVehicle.mapMarkerOrientation || 'left';
        if (orientation === 'left') {
          finalRotation += 90;
        } else if (orientation === 'right') {
          finalRotation -= 90;
        } else if (orientation === 'bottom') {
          finalRotation += 180;
        }

        return L.divIcon({
          className: "driver-marker-icon-clean-custom-topdown driver-marker-smooth",
          html: `
            <div class="relative flex items-center justify-center pointer-events-none" style="width: 36px; height: 36px;">
              <div class="relative transition-transform duration-500 ease-out flex items-center justify-center" style="transform: rotate(${finalRotation}deg); width: 28px; height: 28px;">
                <img 
                  src="${customVehicle.mapMarkerUrl}" 
                  class="w-6 h-6 object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.25)]" 
                  referrerPolicy="no-referrer" 
                />
              </div>
            </div>
          `,
          iconSize: [36, 36],
          iconAnchor: [18, 18],
        });
      } else {
        const isMovingEast = rotation > 0 && rotation < 180;
        const flipTransform = isMovingEast ? "scaleX(-1)" : "scaleX(1)";

        return L.divIcon({
          className: "driver-marker-icon-clean-custom driver-marker-smooth",
          html: `
            <div class="relative flex items-center justify-center transition-all duration-300" style="width: 32px; height: 32px;">
              <div class="absolute bottom-0.5 w-6 h-1.5 rounded-full bg-black/25 blur-[1px] pointer-events-none"></div>
              <img 
                src="${customVehicle.mapMarkerUrl}" 
                class="w-6 h-6 object-contain drop-shadow-[0_2px_3px_rgba(0,0,0,0.25)] transition-transform duration-300 ease-out" 
                style="transform: ${flipTransform};"
                referrerPolicy="no-referrer" 
              />
            </div>
          `,
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });
      }
    }

    // Default ultra-clean top-down vector vehicle (Uber/Google Maps grade) - Compact phone-friendly sizing
    return L.divIcon({
      className: "driver-marker-icon-clean-wrapper driver-marker-smooth",
      html: `
        <div class="relative flex items-center justify-center w-[36px] h-[36px] pointer-events-none">
          <div class="relative transition-transform duration-300 ease-out select-none pointer-events-none flex items-center justify-center" style="transform: rotate(${rotation}deg); width: 24px; height: 36px;">
            <!-- Premium vehicle SVG -->
            <div class="w-full h-full flex items-center justify-center relative z-10 filter drop-shadow-[0_2px_4px_rgba(0,0,0,0.18)]">
              ${getDriverSvg(type, theme === "dark")}
            </div>
          </div>
        </div>
      `,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });
  };

  const getStartPin = (etaText: string) => {
    const isDark = theme === "dark";
    const cleanAddr = (addr: string) => {
      if (!addr) return "Tafuta eneo la pickup...";
      const parts = addr.split(",");
      if (parts.length > 2) {
        return `${parts[0].trim()}, ${parts[1].trim()}`;
      }
      return addr.length > 24 ? addr.substring(0, 22) + "..." : addr;
    };

    const displayAddr = cleanAddr(pickup);
    const userPhoto = profile?.photoURL || user?.photoURL || null;
    const userName = profile?.displayName || user?.displayName || "Mteja";
    const key = `taxi-start-scaled-${isDark}-${displayAddr}-${etaText || ''}-${userPhoto || ''}`;
    if (taxiPinIconCacheMap[key]) {
      return taxiPinIconCacheMap[key];
    }

    const icon = L.divIcon({
      className: "custom-div-icon",
      html: `
        <div class="relative flex flex-col items-center select-none transform scale-[0.7] origin-bottom" style="width: 175px;">
          <!-- DiDi / Uber Style Callout Card Container -->
          <div class="relative flex flex-col items-start w-full transition-transform duration-200 transform hover:scale-105 filter drop-shadow-[0_6px_12px_rgba(0,0,0,0.25)]">
            
            <!-- Top Slanted Badge Tab -->
            <div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-gradient-to-r from-emerald-600 to-emerald-500 text-white rounded-t-lg rounded-tr-xl text-[7.5px] font-black uppercase tracking-wider leading-none shadow-md ml-2 z-10 border-t border-x border-emerald-400/40">
              <span class="w-1.5 h-1.5 rounded-full bg-white shrink-0"></span>
              <span class="font-black whitespace-nowrap">PICKUP</span>
            </div>
          </div>

          <!-- Main White Address Card -->
          <div class="w-full ${isDark ? 'bg-neutral-900 border-neutral-700 text-white' : 'bg-white border-neutral-200 text-neutral-900'} border rounded-xl rounded-tl-none p-1.5 px-2 shadow-lg flex items-center justify-between gap-1.5 z-20">
            <div class="flex flex-col min-w-0 flex-1">
              <span class="text-[6.5px] font-extrabold text-emerald-500 uppercase tracking-wider leading-none mb-0.5">MAHALI PA KUCHUKULIWA</span>
              <span class="text-[9.5px] font-black truncate leading-tight">${displayAddr}</span>
              ${etaText ? `<span class="text-[7.5px] font-mono font-bold text-emerald-500 mt-0.5 leading-none bg-emerald-500/10 px-1 py-0.2 rounded w-max">${etaText}</span>` : ''}
            </div>
            
            <!-- User Profile Picture Avatar -->
            <div class="w-6.5 h-6.5 rounded-full border-2 border-emerald-500 overflow-hidden bg-neutral-100 dark:bg-neutral-800 shrink-0 shadow-sm flex items-center justify-center">
              ${userPhoto 
                ? `<img src="${userPhoto}" class="w-full h-full object-cover" alt="${userName}" />`
                : `<span class="text-[9px] font-black text-emerald-600">${userName.charAt(0)}</span>`
              }
            </div>
          </div>
        </div>

        <!-- Vertical Connecting Stem Line -->
        <div class="w-0.5 h-2.5 bg-emerald-500 shadow-sm z-10 -mt-0.5"></div>

        <!-- Ground Pin Dot Base -->
        <div class="relative flex items-center justify-center -mt-0.5 z-20">
          <div class="w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white shadow-md flex items-center justify-center">
            <div class="w-1.5 h-1.5 rounded-full bg-white"></div>
          </div>
        </div>
      </div>
    `,
    iconSize: [175, 68],
    iconAnchor: [87, 68],
  });
  taxiPinIconCacheMap[key] = icon;
  return icon;
};

const getEndPin = (etaText: string) => {
  const isDark = theme === "dark";
  const cleanAddr = (addr: string) => {
    if (!addr) return "Tafuta eneo la dropoff...";
    const parts = addr.split(",");
    if (parts.length > 2) {
      return `${parts[0].trim()}, ${parts[1].trim()}`;
    }
    return addr.length > 24 ? addr.substring(0, 22) + "..." : addr;
  };

  const displayAddr = cleanAddr(destination);
  const key = `taxi-end-scaled-${isDark}-${displayAddr}-${etaText || ''}`;
  if (taxiPinIconCacheMap[key]) {
    return taxiPinIconCacheMap[key];
  }

  const icon = L.divIcon({
    className: "custom-div-icon",
    html: `
      <div class="relative flex flex-col items-center select-none transform scale-[0.7] origin-bottom" style="width: 175px;">
        <!-- DiDi / Uber Style Callout Card Container -->
        <div class="relative flex flex-col items-start w-full transition-transform duration-200 transform hover:scale-105 filter drop-shadow-[0_6px_12px_rgba(0,0,0,0.25)]">
          
          <!-- Top Slanted Badge Tab -->
          <div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-gradient-to-r from-amber-600 to-orange-500 text-white rounded-t-lg rounded-tr-xl text-[7.5px] font-black uppercase tracking-wider leading-none shadow-md ml-2 z-10 border-t border-x border-amber-400/40">
            <span class="w-1.5 h-1.5 rounded-full bg-white shrink-0"></span>
            <span class="font-black whitespace-nowrap">DROP-OFF</span>
          </div>

            <!-- Main White Address Card -->
            <div class="w-full ${isDark ? 'bg-neutral-900 border-neutral-700 text-white' : 'bg-white border-neutral-200 text-neutral-900'} border rounded-xl rounded-tl-none p-1.5 px-2 shadow-lg flex items-center justify-between gap-1.5 z-20">
              <div class="flex flex-col min-w-0 flex-1">
                <span class="text-[6.5px] font-extrabold text-amber-500 uppercase tracking-wider leading-none mb-0.5">HATIMA YAKO</span>
                <span class="text-[9.5px] font-black truncate leading-tight">${displayAddr}</span>
                ${etaText ? `<span class="text-[7.5px] font-mono font-bold text-amber-500 mt-0.5 leading-none bg-amber-500/10 px-1.5 py-0.5 rounded w-max">${etaText}</span>` : ''}
              </div>
              <div class="w-4 h-4 rounded-full ${isDark ? 'bg-neutral-800 text-neutral-300' : 'bg-neutral-100 text-neutral-600'} flex items-center justify-center shrink-0">
                <svg class="w-2.5 h-2.5 stroke-current stroke-[3]" fill="none" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>
              </div>
            </div>
          </div>

          <!-- Vertical Connecting Stem Line -->
          <div class="w-0.5 h-2.5 bg-amber-500 shadow-sm z-10 -mt-0.5"></div>

          <!-- Ground Pin Dot Base -->
          <div class="relative flex items-center justify-center -mt-0.5 z-20">
            <div class="w-3.5 h-3.5 rounded-full bg-amber-500 border-2 border-white shadow-md flex items-center justify-center">
              <div class="w-1.5 h-1.5 rounded-full bg-white"></div>
            </div>
          </div>
        </div>
      `,
      iconSize: [175, 68],
      iconAnchor: [87, 68],
    });
    taxiPinIconCacheMap[key] = icon;
    return icon;
  };

  const getNavEndPin = (_destName?: string) => {
    const key = "nav-end-pin-clean-minimal";
    if (taxiPinIconCacheMap[key]) return taxiPinIconCacheMap[key];

    const icon = L.divIcon({
      className: "custom-nav-dest-marker",
      html: `
        <div class="relative flex flex-col items-center pointer-events-none select-none" style="transform-origin: bottom center;">
          <div class="w-7 h-7 rounded-full bg-gradient-to-tr from-red-600 to-rose-500 border-2 border-white shadow-xl flex items-center justify-center text-white text-xs">
            🏁
          </div>
          <div class="w-2 h-2 bg-red-600 rotate-45 -mt-1 shadow-md"></div>
          <div class="w-3 h-1 bg-black/30 rounded-full blur-[1px] mt-0.5"></div>
        </div>
      `,
      iconSize: [28, 36],
      iconAnchor: [14, 36],
    });
    taxiPinIconCacheMap[key] = icon;
    return icon;
  };

  const getStandRouteMarkerPin = (route: StandPoolingRoute) => {
    const isDark = theme === "dark";
    const vehicleEmoji = route.vehicleType === 'boda' ? '🏍️' : route.vehicleType === 'bajaj' ? '🛺' : '🚗';
    const seats = Number(route.availableSeats) || 1;
    const fare = route.pricingModel === 'custom_fixed'
      ? (route.fixedPricePerSeat || 0)
      : (route.systemFarePerSeat || 2500);
    const shortFare = fare >= 1000
      ? `${(fare / 1000).toFixed(fare % 1000 === 0 ? 0 : 1)}k`
      : `${fare}`;

    return L.divIcon({
      className: "custom-stand-marker-pin",
      html: `
        <div class="relative flex flex-col items-center select-none cursor-pointer group transform hover:scale-110 active:scale-95 transition-transform" style="width: 56px; height: 26px;">
          <!-- Compact Sleek Pill -->
          <div class="flex items-center justify-between gap-1 px-1.5 py-0.5 w-full rounded-full ${
            isDark
              ? 'bg-[#12121a]/95 text-white border-emerald-500/80 shadow-[0_2px_8px_rgba(0,0,0,0.6)]'
              : 'bg-white text-slate-900 border-emerald-600 shadow-md'
          } border-[1.5px] whitespace-nowrap">
            <span class="text-[11px] leading-none">${vehicleEmoji}</span>
            <span class="text-[9px] font-black text-emerald-600 dark:text-emerald-400 tracking-tight leading-none">${shortFare}</span>
            <span class="inline-flex items-center justify-center min-w-[13px] h-[13px] px-0.5 rounded-full bg-emerald-500 text-[7px] font-black text-white leading-none">
              ${seats}
            </span>
          </div>
          <!-- Pointer tip -->
          <div class="w-1.5 h-1.5 ${
            isDark ? 'bg-[#12121a] border-r-[1.5px] border-b-[1.5px] border-emerald-500/80' : 'bg-white border-r-[1.5px] border-b-[1.5px] border-emerald-600'
          } rotate-45 -mt-0.5 shadow-xs"></div>
        </div>
      `,
      iconSize: [56, 26],
      iconAnchor: [28, 26],
      popupAnchor: [0, -28]
    });
  };

  const geocodeAddress = (query: string) => {
    if (searchTimer) clearTimeout(searchTimer);

    const trimmed = (query || "").trim().toLowerCase();
    // Do not fire search or show predictions on a single character while user is still typing
    if (trimmed.length < 2) {
      setSuggestions([]);
      return;
    }

    const TZ_POPULAR_PLACES = [
      { display_name: "Police Quarters, Mikocheni, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14111, Tanzania", lat: -6.7645, lon: 39.2492 },
      { display_name: "New City Road off Bagamoyo Road, Police Quarters, Mikocheni, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14107, Tanzania", lat: -6.7650, lon: 39.2485 },
      { display_name: "Vikawe Bondeni, Kibaha Town, Mkoa wa Pwani, Coastal Zone, Tanzania", lat: -6.7580, lon: 38.9320 },
      { display_name: "Kariakoo, Ilala Municipal, Dar es Salaam, Coastal Zone, 11101, Tanzania", lat: -6.82, lon: 39.278 },
      { display_name: "Posta, Kivukoni, Ilala Municipal, Dar es Salaam, Coastal Zone, 11105, Tanzania", lat: -6.8164, lon: 39.2902 },
      { display_name: "Mwenge, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14110, Tanzania", lat: -6.7681, lon: 39.2274 },
      { display_name: "Sinza, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14113, Tanzania", lat: -6.7812, lon: 39.2223 },
      { display_name: "Masaki, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14112, Tanzania", lat: -6.7441, lon: 39.2812 },
      { display_name: "Mikocheni, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14111, Tanzania", lat: -6.7645, lon: 39.2492 },
      { display_name: "Ubungo Bus Terminal, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14114, Tanzania", lat: -6.7961, lon: 39.2155 },
      { display_name: "Mbezi Luis, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14115, Tanzania", lat: -6.7831, lon: 39.1952 },
      { display_name: "Kinondoni, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14110, Tanzania", lat: -6.7952, lon: 39.2631 },
      { display_name: "Temeke, Temeke Municipal, Dar es Salaam, Coastal Zone, 15101, Tanzania", lat: -6.855, lon: 39.265 },
      { display_name: "Kigamboni, Kigamboni Municipal, Dar es Salaam, Coastal Zone, 17101, Tanzania", lat: -6.825, lon: 39.31 },
      { display_name: "Ilala, Ilala Municipal, Dar es Salaam, Coastal Zone, 12101, Tanzania", lat: -6.827, lon: 39.262 },
      { display_name: "Gerezani, Ilala Municipal, Dar es Salaam, Coastal Zone, 11102, Tanzania", lat: -6.8239, lon: 39.2797 },
      { display_name: "Oysterbay, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14112, Tanzania", lat: -6.7725, lon: 39.2789 },
      { display_name: "Msasani, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14111, Tanzania", lat: -6.7561, lon: 39.2741 },
      { display_name: "Tabata, Ilala Municipal, Dar es Salaam, Coastal Zone, 12105, Tanzania", lat: -6.819, lon: 39.215 },
      { display_name: "Segerea, Ilala Municipal, Dar es Salaam, Coastal Zone, 12108, Tanzania", lat: -6.84, lon: 39.19 },
      { display_name: "Kawe, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14109, Tanzania", lat: -6.7389, lon: 39.2558 },
      { display_name: "Tegeta, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14108, Tanzania", lat: -6.685, lon: 39.214 },
      { display_name: "Kunduchi, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14107, Tanzania", lat: -6.669, lon: 39.219 },
      { display_name: "Kibamba, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14116, Tanzania", lat: -6.79, lon: 39.11 },
      { display_name: "Kimara, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14113, Tanzania", lat: -6.792, lon: 39.167 },
      { display_name: "Kisutu, Ilala Municipal, Dar es Salaam, Coastal Zone, 11104, Tanzania", lat: -6.814, lon: 39.287 },
      { display_name: "Upanga, Ilala Municipal, Dar es Salaam, Coastal Zone, 11102, Tanzania", lat: -6.804, lon: 39.28 },
      { display_name: "Mbagala, Temeke Municipal, Dar es Salaam, Coastal Zone, 15102, Tanzania", lat: -6.891, lon: 39.269 },
      { display_name: "Chanika, Ilala Municipal, Dar es Salaam, Coastal Zone, 12111, Tanzania", lat: -6.91, lon: 39.08 },
      { display_name: "Kivukoni Ferry, Ilala Municipal, Dar es Salaam, Coastal Zone, 11105, Tanzania", lat: -6.821, lon: 39.299 },
      { display_name: "Boko, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14107, Tanzania", lat: -6.649, lon: 39.191 },
      { display_name: "Bunju, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14106, Tanzania", lat: -6.611, lon: 39.166 },
      { display_name: "Julius Nyerere Airport (JNIA), Kipawa, Ukonga, Ilala Municipal, Dar es Salaam, Coastal Zone, 12109, Tanzania", lat: -6.8781, lon: 39.2026 },
      { display_name: "Tazara, Temeke Municipal, Dar es Salaam, Coastal Zone, 15101, Tanzania", lat: -6.843, lon: 39.241 },
      { display_name: "Morocco, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14110, Tanzania", lat: -6.7885, lon: 39.2604 },
      { display_name: "Tandika, Temeke Municipal, Dar es Salaam, Coastal Zone, 15103, Tanzania", lat: -6.858, lon: 39.259 },
      { display_name: "Buguruni, Ilala Municipal, Dar es Salaam, Coastal Zone, 12102, Tanzania", lat: -6.828, lon: 39.245 },
      { display_name: "Vingunguti, Ilala Municipal, Dar es Salaam, Coastal Zone, 12103, Tanzania", lat: -6.842, lon: 39.218 },
      { display_name: "Kijitonyama, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14110, Tanzania", lat: -6.778, lon: 39.245 },
      { display_name: "Makumbusho, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14110, Tanzania", lat: -6.776, lon: 39.241 },
      { display_name: "Coco Beach, Oysterbay, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14112, Tanzania", lat: -6.765, lon: 39.294 },
      { display_name: "The Slipway, Oysterbay, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14112, Tanzania", lat: -6.749, lon: 39.284 },
      { display_name: "Mlimani City Mall, Sam Nujoma Road, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14113, Tanzania", lat: -6.7722, lon: 39.2241 },
      { display_name: "Karume, Ilala Municipal, Dar es Salaam, Coastal Zone, 12101, Tanzania", lat: -6.8202, lon: 39.2612 },
      { display_name: "Machinga Complex, Ilala Municipal, Dar es Salaam, Coastal Zone, 12101, Tanzania", lat: -6.8218, lon: 39.2598 },
      { display_name: "Kigogo, Kinondoni Municipal, Dar es Salaam, Coastal Zone, 14110, Tanzania", lat: -6.807, lon: 39.231 },
      { display_name: "Mabibo, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14113, Tanzania", lat: -6.801, lon: 39.211 },
      { display_name: "Manzese, Ubungo Municipal, Dar es Salaam, Coastal Zone, 14113, Tanzania", lat: -6.793, lon: 39.217 },
      { display_name: "Keko, Temeke Municipal, Dar es Salaam, Coastal Zone, 15101, Tanzania", lat: -6.837, lon: 39.282 },
      { display_name: "Chang’ombe, Temeke Municipal, Dar es Salaam, Coastal Zone, 15101, Tanzania", lat: -6.841, lon: 39.268 },
      { display_name: "Kurasini, Temeke Municipal, Dar es Salaam, Coastal Zone, 15101, Tanzania", lat: -6.848, lon: 39.289 },
      { display_name: "Dodoma Town Central, Dodoma City, Mkoa wa Dodoma, Central Zone, Tanzania", lat: -6.1722, lon: 35.7481 },
      { display_name: "Arusha Clock Tower, Arusha Urban, Mkoa wa Arusha, Northern Zone, Tanzania", lat: -3.3731, lon: 36.6857 },
      { display_name: "Mwanza City Centre, Nyamagana, Mkoa wa Mwanza, Lake Zone, Tanzania", lat: -2.5164, lon: 32.9018 },
      { display_name: "Zanzibar Stone Town, Mjini Magharibi, Zanzibar, Tanzania", lat: -6.1659, lon: 39.199 },
    ];

    const localFiltered = TZ_POPULAR_PLACES.filter((place) =>
      place.display_name.toLowerCase().includes(trimmed),
    ).slice(0, 10);

    setSuggestions(localFiltered);

    if (trimmed.length >= 3) {
      const timer = setTimeout(async () => {
        try {
          const data = await searchPlacesOfflineFirst(query, {
            limit: 8,
            addressdetails: true,
          });
          if (Array.isArray(data)) {
            const fetched = data.map((item: any) => ({
              display_name: formatAddress(item) || item.display_name,
              lat: parseFloat(item.lat),
              lon: parseFloat(item.lon ?? item.lng),
            }));
            setSuggestions((prev) => {
              const existingNames = new Set(
                prev.map((p) => p.display_name.toLowerCase()),
              );
              const filteredFetched = fetched.filter(
                (f: any) => !existingNames.has(f.display_name.toLowerCase()),
              );
              return [...prev, ...filteredFetched].slice(0, 20);
            });
          }
        } catch (error) {
          console.warn("Offline-first geocoding search fallback notice:", error);
        }
      }, 550);
      setSearchTimer(timer);
    }
  };

  const selectSuggestion = (suggestion: any) => {
    const sLat = parseFloat(suggestion.lat ?? suggestion.latitude);
    const sLng = parseFloat(suggestion.lon ?? suggestion.lng ?? suggestion.longitude);
    if (isNaN(sLat) || isNaN(sLng)) {
      console.warn("Invalid suggestion coordinates:", suggestion);
      return;
    }
    const pos: [number, number] = [sLat, sLng];
    if (settingMode === "pickup") {
      setPickupPos(pos);
      setPickup(suggestion.display_name);
      setIsAutoLocated(false);
    } else {
      setDestPos(pos);
      setDestination(suggestion.display_name);
      setIsDestinationConfirmed(true);
    }
    
    // Set a flag that we just selected a suggestion to block any ghost-clicks for 400ms
    justSelectedRef.current = true;
    setTimeout(() => {
      justSelectedRef.current = false;
    }, 450);

    setSuggestions([]);
    
    // Automatically bring the bottom sheet up so they see the details and booking options
    setIsMapFullscreen(false);
    setIsMinimized(false);
  };

  const autoFollowTimeoutRef = useRef<any>(null);

  const handleMapInteraction = () => {
    // When the customer touches, drags, or zooms the map, release camera lock
    setAutoFollow(false);
    if (autoFollowTimeoutRef.current) clearTimeout(autoFollowTimeoutRef.current);
    // Give user complete freedom to zoom and pan. Only resume gentle auto-follow if idle for 25s without forcing zoom reset
    if (["arriving", "on_trip", "found", "driver_arriving", "driver_arrived"].includes(step)) {
      autoFollowTimeoutRef.current = setTimeout(() => {
        setAutoFollow(true);
      }, 25000);
    }
  };

  useEffect(() => {
    return () => {
      if (autoFollowTimeoutRef.current) clearTimeout(autoFollowTimeoutRef.current);
    };
  }, []);

  const handleMapClick = async (e: L.LeafletMouseEvent) => {
    // Strictly disable selecting locations if any ride activity is happening
    if (
      rideId ||
      activeRide ||
      ["searching", "found", "arriving", "on_trip"].includes(step)
    ) {
      console.log("Map interaction blocked: Active ride in progress");
      return;
    }
    const { lat, lng } = e.latlng;

    if (settingMode === "stop") {
      toast.loading("Inatafuta jina la kituo...", { id: "geocoding-stop" });
      const addr = await reverseGeocode(lat, lng);
      toast.dismiss("geocoding-stop");
      const stopName = addr || `Kituo #${extraStops.length + 1} (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
      setExtraStops(prev => [...prev, { id: Date.now().toString(), address: stopName, lat, lng }]);
      toast.success(`Kituo #${extraStops.length + 1} kimeongezwa: ${stopName}`, { duration: 3500 });
      setSettingMode("pickup");
      setIsMapFullscreen(false);
      setIsMinimized(false);
      return;
    }

    if (settingMode === "pickup") {
      setPickupPos([lat, lng]);
      setPickup("Inatafuta eneo... 📍");
      setIsAutoLocated(false);
      
      const addr = await reverseGeocode(lat, lng);
      setPickup(addr || "Eneo Halijapatikana");
    } else {
      setDestPos([lat, lng]);
      setDestination("Inatafuta eneo... 📍");
      setIsDestinationConfirmed(true);
      
      const addr = await reverseGeocode(lat, lng);
      setDestination(addr || "Eneo Halijapatikana");
    }

    // Automatically bring the bottom sheet up so they see the details and booking options
    setIsMapFullscreen(false);
    setIsMinimized(false);
  };

  const confirmBooking = async () => {
    console.log("Confirming booking for ride option:", selectedRide?.id);
    if (!selectedRide || !isDestinationConfirmed || !destination) {
      toast.error("Tafadhali chagua unapoenda");
      return;
    }

    if (selectedRide.available === false) {
      toast.error(`Usafiri wa ${selectedRide.name} haukupatikana kwa sasa. Tafadhali chagua usafiri mwingine unaopatikana.`);
      return;
    }

    if (selectedRide.maintenance) {
      toast.error(`Usafiri wa ${selectedRide.name} uko kwenye matengenezo kwa sasa. Tafadhali chagua usafiri mwingine.`);
      return;
    }

    // Check geofence restrictions before launching search
    const rules = getPricingRules();
    const cityData = rules[selectedCity] || rules["Dar es Salaam"];
    if (cityData && cityData.geofenceActive === true) {
      const pLat = pickupPos[0];
      const pLng = pickupPos[1];
      const gfType = cityData.geofenceType || 'circle';

      if (gfType === 'circle') {
        const gfCenterObj = cityData.geofenceCenter || { lat: cityData.lat, lng: cityData.lng };
        const fallbacks = CITY_FALLBACK_COORDINATES[selectedCity] || CITY_FALLBACK_COORDINATES["Dar es Salaam"];
        const gfCenterLat = gfCenterObj.lat || cityData.lat || fallbacks.lat;
        const gfCenterLng = gfCenterObj.lng || cityData.lng || fallbacks.lng;
        const radius = cityData.geofenceRadius || 15000;

        // Haversine distance in meters
        const R = 6371000;
        const dLat = (pLat - gfCenterLat) * Math.PI / 180;
        const dLng = (pLng - gfCenterLng) * Math.PI / 180;
        const a = 
          Math.sin(dLat/2) * Math.sin(dLat/2) +
          Math.cos(gfCenterLat * Math.PI / 180) * Math.cos(pLat * Math.PI / 180) * 
          Math.sin(dLng/2) * Math.sin(dLng/2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
        const distance = R * c;

        if (distance > radius) {
          toast.error(`Kituo chako cha kuanzia kiko nje ya eneo la huduma la ${selectedCity}! Mipaka ya sasa ya Geofence ni kilomita ${Math.round(radius/1000)}.`);
          return;
        }
      } else if (gfType === 'polygon') {
        const pts = normalizeLatLngList(cityData.geofencePolygon);
        if (pts.length >= 3 && !isPointInPolygon(pLat, pLng, pts)) {
          toast.error(`Kituo chako cha kuanzia kiko nje ya mipaka ya kipekee ya huduma (Polygon) ya mji wa ${selectedCity}.`);
          return;
        }
      }
    }

    try {
      setStep("searching");
      console.log("Starting ride creation flow...");

      if (routeCoords.length === 0) {
        console.warn(
          "No route coordinates found. Attempting to proceed anyway but performance might be degraded.",
        );
      }

      const formattedCoords = routeCoords.map((c) => ({
        lat: c[0],
        lng: c[1],
      }));

      // Ensure user is signed in for the demo
      let activeUser = auth.currentUser;
      if (!activeUser) {
        console.log("No user found, signing in as guest for demo...");
        try {
          await signInGuest();
          // We must get the fresh user from auth since the state variable won't update until next render
          activeUser = auth.currentUser;
        } catch (e) {
          console.error("Guest sign in failed", e);
        }
      }

      if (!activeUser) {
        toast.error("Hujajisajili. Tafadhali jaribu tena.");
        setStep("map");
        return;
      }

      console.log("Current authorized user ID:", activeUser.uid);

      let customerName = "Mteja";
      let customerPhone = profile?.phoneNumber || "";

      if (passengerName.trim()) {
        customerName = passengerName.trim();
      } else {
        if (profile?.displayName) {
          customerName = profile.displayName;
        } else if (activeUser.displayName) {
          customerName = activeUser.displayName;
        } else if (activeUser.email) {
          const part = activeUser.email.split("@")[0];
          customerName = part.charAt(0).toUpperCase() + part.slice(1);
        }
      }

      if (passengerPhone.trim()) {
        let rawPhone = passengerPhone.trim();
        if (rawPhone.startsWith("0")) {
          customerPhone = "+255" + rawPhone.slice(1);
        } else if (rawPhone.startsWith("+")) {
          customerPhone = rawPhone;
        } else if (rawPhone.startsWith("255")) {
          customerPhone = "+" + rawPhone;
        } else {
          customerPhone = "+255" + rawPhone;
        }
      }

      const customerInfo = {
        name: customerName,
        rating: 5.0,
        avatar: passengerType === "someone_else" ? null : (profile?.photoURL || activeUser.photoURL || null),
        photo: passengerType === "someone_else" ? undefined : (profile?.photoURL || activeUser.photoURL || undefined),
        phone: customerPhone,
      };

      const calculatedDistanceKm = (totalDistance && totalDistance > 0)
        ? (totalDistance / 1000)
        : ((pickupPos && destPos) ? (getDistanceLocal(pickupPos, destPos) / 1000) : 3.0);

      const calculatedDurationMins = (totalDuration && totalDuration > 0)
        ? Math.ceil(totalDuration / 60)
        : Math.ceil((calculatedDistanceKm * 1000 / 9.5) / 60);

      const rawBasePrice = rideOptions.find((r) => r.id === selectedRide.id)?.price || selectedRide.price;
      const stopsExtra = extraStops.length * 1500;
      const discount = usePoints ? Math.min(userPointsBalance, rawBasePrice + stopsExtra - 1000) : 0;

      // PapoShare Pooling Fare Calculation
      const isEligibleForPooling = (selectedRide.id === 'bajaj' || selectedRide.id === 'mini') && shareMode === 'share';
      const detourBudgetMin = calculateDetourBudget(calculatedDurationMins);
      const sharedKm = Math.max(1, Math.round(calculatedDistanceKm * 0.75 * 10) / 10);
      
      let finalPrice = Math.max(1000, rawBasePrice + stopsExtra - discount);
      let sharedSavings = 0;

      if (isEligibleForPooling) {
        const poolCalculation = calculateDistanceBasedPapoShareFare({
          baseSoloFare: rawBasePrice,
          totalDistanceKm: calculatedDistanceKm,
          sharedDistanceKm: sharedKm,
          vehicleType: selectedRide.id,
        });
        finalPrice = Math.max(1000, poolCalculation.finalFare + stopsExtra - discount);
        sharedSavings = poolCalculation.savings;
      }

      const id = await createRide(
        activeUser.uid,
        customerInfo,
        { lat: pickupPos[0], lng: pickupPos[1], address: pickup },
        { lat: destPos[0], lng: destPos[1], address: destination },
        selectedRide.id as any,
        finalPrice,
        calculatedDistanceKm,
        calculatedDurationMins,
        formattedCoords,
        {
          scheduledAt: isScheduled ? `${scheduledDate} ${scheduledTime}` : null,
          stops: extraStops.map(s => ({ address: s.address, lat: s.lat, lng: s.lng })),
          pointsUsed: usePoints ? discount : 0,
          discountAmount: discount,
          paymentMethod: paymentMethod,
          paymentDetails: paymentMethod === 'mobile_money' ? { operator: selectedMobileOperator } : null,
          pickupNote: pickupNote.trim(),
          shareMode: selectedRide.id === 'bike' ? (allowBodaParcelAddon ? 'parcel_addon' : 'solo') : (isEligibleForPooling ? 'share' : 'solo'),
          allowSharingConsent: isEligibleForPooling ? allowSharingConsent : false,
          womenOnlySharing: isEligibleForPooling ? womenOnlySharing : false,
          verifiedOnlySharing: isEligibleForPooling ? verifiedOnlySharing : false,
          maxDetourBudgetMinutes: detourBudgetMin,
          sharedSavings: isEligibleForPooling ? sharedSavings : 0,
          originalSoloFare: rawBasePrice + stopsExtra - discount,
          poolStatus: isEligibleForPooling ? 'matching' : 'solo_fallback',
          preferredDriverId: preferredDriver ? (preferredDriver.driverId || preferredDriver.id) : null,
          preferredDriverName: preferredDriver ? preferredDriver.name : null,
          preferredDriverPhone: preferredDriver ? preferredDriver.phone : null,
          preferredDriverPlate: preferredDriver ? preferredDriver.vehiclePlate : null,
        }
      );

      if (id) {
        console.log("Ride created successfully. ID:", id);
        setRideId(id);
      } else {
        console.error("Ride creation failed - createRide returned null");
        setStep("map");
        toast.error(
          "Imeshindwa kuunda safari. Angalia usalama wa akaunti yako au salio.",
        );
      }
    } catch (error: any) {
      console.error("Critical error in confirmBooking:", error);
      setStep("map");
      toast.error(
        `Itilafu: ${error.message || "Tatizo la kiufundi limejitokeza"}`,
      );
    }
  };

  useEffect(() => {
    if (!activeRide) return;

    const currentStatus = activeRide.status;
    console.log(
      `[TaxiBooking] Status Sync: ${currentStatus} | Current Step: ${step} | RideID: ${activeRide.id}`,
    );

    // Auto-transition based on ride status - check for multiple positive statuses
    const isFound =
      currentStatus === "accepted" ||
      currentStatus === "driver_arriving" ||
      currentStatus === "driver_arrived" ||
      currentStatus === "on_trip";

    if (isFound) {
      if (step === "searching" || step === "map" || step === "home") {
        console.log(
          `[TaxiBooking] --> Transitioning to appropriate active screen based on status: ${currentStatus}`,
        );

        if (
          currentStatus === "accepted" ||
          currentStatus === "driver_arriving"
        ) {
          setStep("found");
        } else if (currentStatus === "driver_arrived") {
          setStep("arriving");
        } else if (currentStatus === "on_trip") {
          setStep("on_trip");
        }
      }
    }

    if (currentStatus === "driver_arrived") {
      if (step !== "arriving" && step !== "on_trip" && step !== "completed") {
        setStep("arriving");
      }
    } else if (currentStatus === "on_trip") {
      if (step !== "on_trip" && step !== "completed") {
        setStep("on_trip");
      }
    } else if (currentStatus === "completed" || currentStatus === "rated") {
      // If payment is already confirmed by driver, skip the payment screen and go to rating
      if (activeRide.paymentStatus === "paid" && step !== "rating") {
        setStep("rating");
      } else if (step !== "rating" && step !== "completed") {
        console.log("[TaxiBooking] --> Transitioning to COMPLETED screen");
        setStep("completed");
      }
    } else if (currentStatus === "cancelled") {
      if (step !== "map") {
        toast.info("Safari imeghairiwa");
        setStep("map");
        setRideId(null);
      }
    }
  }, [activeRide?.status, activeRide?.id, step, rideId]);

  // PapoRide Native Push Notifications for Trip Status Transitions
  const lastNotifiedRideStatusRef = useRef<string | null>(null);

  useEffect(() => {
    if (!activeRide || !activeRide.status) return;
    const currentStatus = activeRide.status;
    if (lastNotifiedRideStatusRef.current === currentStatus) return;
    lastNotifiedRideStatusRef.current = currentStatus;

    const driverName = activeRide.driverInfo?.name || "Dereva wako";
    const carModel = activeRide.driverInfo?.vehicle?.model || (activeRide.driverInfo as any)?.vehicleModel || "Gari";
    const plate = activeRide.driverInfo?.vehicle?.plate || (activeRide.driverInfo as any)?.plate || (activeRide.driverInfo as any)?.plateNumber || "";

    if (currentStatus === "accepted" || currentStatus === "driver_arriving") {
      const initialBar = pushNotificationService.generateProgressBar(45, 8); // [████▒▒▒▒]
      pushNotificationService.sendNotification({
        title: `⏳ PapoRide: Dereva Anakuja [${initialBar}] dk 6 zimebaki`,
        body: `${driverName} (${carModel} ${plate}) yupo njiani. Tafadhali jitokeze barabarani. [45%]`,
        tag: 'paporide_live_trip_progress',
        renotify: true,
        vibrate: [300, 100, 300],
        requireInteraction: false,
        data: { url: '/taxi', type: 'trip_progress' }
      }).catch(() => {});
    } else if (currentStatus === "driver_arrived") {
      // 1. Lock Screen (inaonekana simu ikiwa imefungwa)
      pushNotificationService.showLockScreenNotification({
        title: "🔔 PapoRide: Dereva Amewasili!",
        body: `${driverName} yupo nje ya lango lako (${plate}). Toka nje kupanda gari sasa.`
      }).catch(() => {});

      // 2. Action Notification (ina vitufe vya Jibu / Naja Sasa / Piga Simu bila kufungua app)
      pushNotificationService.showActionNotification({
        title: "⚡ PapoRide: Dereva Anakusubiri",
        body: `${driverName} yupo nje. Bofya kitufe haraka kumjibu dereva:`,
        actions: [
          { action: 'naja', title: '🏃 Naja Sasa' },
          { action: 'piga', title: '📞 Piga Simu' }
        ]
      });
    } else if (currentStatus === "on_trip") {
      // Progress & Trip Live notification
      pushNotificationService.sendNotification({
        title: "⏳ PapoRide: Safari Yako Inaendelea",
        body: `Uko safarini kuelekea ${activeRide.destination?.address || 'unapokwenda'}. Safari inalindwa 100%.`,
        tag: 'paporide_live_trip',
        silent: true
      }).catch(() => {});
    } else if (currentStatus === "completed") {
      const fare = activeRide.fare || (activeRide as any).estimatedFare || 0;
      const isPaid = activeRide.paymentStatus === "paid" || (activeRide as any).paymentStatus === "paid_cash";
      const rawMethod = activeRide.paymentMethod || paymentMethod || "cash";

      const methodLabel = (() => {
        if (rawMethod === 'cash') return 'Pesa Taslimu (Cash)';
        if (rawMethod === 'nfc' || rawMethod === 'nfc_tap') return 'NFC Tap';
        if (rawMethod === 'wallet') return 'Papo Mkoba';
        if (rawMethod === 'mpesa') return 'M-Pesa';
        if (rawMethod === 'tigopesa') return 'Tigo Pesa';
        if (rawMethod === 'airtel') return 'Airtel Money';
        if (rawMethod === 'card') return 'Kadi ya Benki';
        return 'PapoPay';
      })();

      const notifTitle = isPaid ? "✅ PapoRide: Safari na Malipo Yamekamilika" : "🏁 PapoRide: Safari Imekamilika!";
      
      let notifBody = "";
      if (isPaid) {
        notifBody = `Umelipa TZS ${Number(fare).toLocaleString()} kupitia ${methodLabel}. Risiti ya kidijitali inapatikana kwenye app.`;
      } else {
        if (rawMethod === 'cash') {
          notifBody = `Safari imefika mwisho. Nauli ni TZS ${Number(fare).toLocaleString()} (Lipa Pesa Taslimu kwa dereva). Risiti inapatikana kwenye app.`;
        } else {
          notifBody = `Safari imefika mwisho. Nauli ni TZS ${Number(fare).toLocaleString()} - bado haijalipwa. Fungua app kuthibitisha malipo.`;
        }
      }

      // Tuma arifa halisi bila picha feki ya gari
      pushNotificationService.sendNotification({
        title: notifTitle,
        body: notifBody,
        tag: 'paporide_trip_completed',
        data: { url: '/taxi', type: 'receipt', rideId: activeRide.id }
      }).catch(() => {});
    }
  }, [activeRide?.status, activeRide?.id, activeRide?.paymentStatus, activeRide?.paymentMethod]);

  // Live Driver Movement & ETA Progress Bar Notification [████▒▒▒▒] dk X zimebaki
  const lastProgressPushRef = useRef<{ time: number; text: string }>({ time: 0, text: "" });

  useEffect(() => {
    if (!activeRide) return;
    const status = activeRide.status;
    if (!["accepted", "driver_arriving", "on_trip"].includes(status)) return;

    const now = Date.now();
    // Throttle progress notifications to every 3.5 seconds
    if (now - lastProgressPushRef.current.time < 3500) return;

    const driverName = activeRide.driverInfo?.name || "Dereva";
    const carModel = activeRide.driverInfo?.vehicle?.model || (activeRide.driverInfo as any)?.vehicleModel || "Chombo";
    const plate = activeRide.driverInfo?.vehicle?.plate || (activeRide.driverInfo as any)?.plate || "";
    const carInfo = plate ? `${carModel} - ${plate}` : carModel;

    const matchedDriver = drivers?.find((d) => d.id === activeRide.driverId);
    const driverLoc: [number, number] | null = driverLivePos
      ? [driverLivePos.lat, driverLivePos.lng]
      : activeRide.driverLocation
      ? [activeRide.driverLocation.lat, activeRide.driverLocation.lng]
      : matchedDriver
      ? [matchedDriver.lat, matchedDriver.lng]
      : null;

    if (["accepted", "driver_arriving"].includes(status)) {
      const baseDist = Math.max(1500, totalDistance || 2500);
      let distMeters = 2000;
      if (driverLoc && pickupPos) {
        distMeters = getDistanceLocal(driverLoc, pickupPos);
      }
      const distKm = distMeters / 1000;
      const durSecs = distMeters / 6.5;
      const etaMins = Math.max(1, Math.ceil(durSecs / 60));
      
      const progressFraction = Math.max(0.12, Math.min(0.95, 1 - (distMeters / baseDist)));
      const percent = Math.round(progressFraction * 100);

      const signature = `approach_${etaMins}_${percent}`;
      if (lastProgressPushRef.current.text === signature) return;
      lastProgressPushRef.current = { time: now, text: signature };

      pushNotificationService.updateTripProgressNotification({
        stage: 'driver_approaching',
        driverName,
        carInfo,
        etaMinutes: etaMins,
        distanceKm: distKm,
        percentCompleted: percent
      }).catch(() => {});
    } else if (status === "on_trip") {
      const targetCoord = destPos;
      if (!driverLoc || !targetCoord) return;
      const remainingDist = getDistanceLocal(driverLoc, targetCoord);
      const remainingKm = remainingDist / 1000;
      const remainingDurSecs = remainingDist / 9.5;
      const etaMins = Math.max(1, Math.ceil(remainingDurSecs / 60));

      const totalTripMeters = Math.max(1000, totalDistance || (pickupPos && destPos ? getDistanceLocal(pickupPos, destPos) : 3000));
      const progressFraction = Math.max(0.05, Math.min(0.98, 1 - (remainingDist / totalTripMeters)));
      const percent = Math.round(progressFraction * 100);

      const signature = `trip_${etaMins}_${percent}`;
      if (lastProgressPushRef.current.text === signature) return;
      lastProgressPushRef.current = { time: now, text: signature };

      pushNotificationService.updateTripProgressNotification({
        stage: 'on_trip',
        driverName,
        carInfo,
        destinationName: destination || activeRide.destination?.address || "Hatima yako",
        etaMinutes: etaMins,
        distanceKm: remainingKm,
        percentCompleted: percent
      }).catch(() => {});
    }
  }, [
    activeRide?.status,
    activeRide?.id,
    driverLivePos?.lat,
    driverLivePos?.lng,
    secondsOffset,
    pickupPos,
    destPos,
    totalDistance,
    destination
  ]);

  const handleTimeout = () => {
    deleteRide();
    setStep("timeout");
  };

  const handleRetry = () => {
    setStep("map");
    setRideId(null);
  };

  const handlePayment = async (method: string) => {
    if (!rideId || !user || !activeRide) return;
    try {
      const isCash = method === 'cash';
      if (method === 'wallet' || method === 'papowallet') {
        const resp = await fetch('/api/wallet/driver-pay', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            rideId,
            collectionName: 'rides',
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (resp.status === 403 && String(data?.error || '').toLowerCase().includes('pin')) {
          toast.error('Weka Transaction PIN yako kwenye PapoPay kabla ya kulipia kwa Wallet, au chagua Cash/Mobile Money.');
          return;
        }
        if (!resp.ok || !data?.ok) {
          toast.error(data?.error || 'Imeshindikana kulipa safari kupitia PapoWallet.');
          return;
        }
        toast.success("Malipo ya PapoWallet yamethibitishwa kikamilifu! 🎉");
        setStep("rating");
        return;
      }

      await addDoc(collection(db, "payments"), {
        rideId,
        customerId: user.uid,
        driverId: activeRide.driverId,
        amount: activeRide.fare,
        method,
        status: isCash ? "cash_pending_driver" : "pending_confirmation",
        createdAt: serverTimestamp(),
      });

      await updateDoc(doc(db, "rides", rideId), {
        paymentStatus: isCash ? 'paid_cash' : 'pending_confirmation',
        paymentMethod: method,
        paidAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      toast.success(isCash ? "Umechagua kulipa Pesa Taslimu kwa dereva 💵" : "Ombi la malipo limetumwa! 🎉");
      setStep("rating");
    } catch (err) {
      console.error(err);
      toast.error("Malipo yameshindwa");
    }
  };

  const handleRating = async (ratingValue: number, feedback: string[], comment?: string, tipAmount?: number) => {
    if (!rideId) return;
    try {
      await updateDoc(doc(db, "rides", rideId), {
        rating: ratingValue,
        feedback,
        comment: comment || "",
        tip: tipAmount || 0,
        rated: true,
        updatedAt: serverTimestamp(),
      });

      let tipPaidOk = false;
      if (tipAmount && tipAmount > 0) {
        try {
          const tipResp = await fetch('/api/wallet/driver-pay', {
            method: 'POST',
            headers: await getAuthHeaders(),
            body: JSON.stringify({
              rideId,
              tipAmount,
              tipOnly: true,
              collectionName: 'rides',
            }),
          });
          const tipJson = await tipResp.json().catch(() => ({}));
          if (tipResp.ok && tipJson?.ok) {
            tipPaidOk = true;
          } else {
            toast.error(tipJson?.error || 'Bakshishi haikutumwa (kagua salio/PIN ya Wallet).');
          }
        } catch {
          toast.error('Hitilafu wakati wa kutuma bakshishi.');
        }
      }

      // Update public driver rating on drivers tracking collection (never mutate users/{driverId}.walletBalance)
      if (activeRide?.driverId) {
        const driverId = activeRide.driverId;
        try {
          const driverTrackingRef = doc(db, "drivers", driverId);
          const trackingSnap = await getDoc(driverTrackingRef);
          if (trackingSnap.exists()) {
            const trackingData = trackingSnap.data();
            const currentRating = trackingData.rating !== undefined ? Number(trackingData.rating) : 4.8;
            const currentCount = trackingData.ratingCount !== undefined ? Number(trackingData.ratingCount) : 0;

            const newCount = currentCount + 1;
            const newRating = ((currentRating * currentCount) + ratingValue) / newCount;

            await updateDoc(driverTrackingRef, {
              rating: parseFloat(newRating.toFixed(1)),
              ratingCount: newCount,
              updatedAt: serverTimestamp()
            });
          }
        } catch (e) {
          console.warn("Could not update driver presence rating:", e);
        }
      }

      if (tipPaidOk && tipAmount && tipAmount > 0) {
        toast.success(`Asante kwa tathmini na bakshishi ya TZS ${tipAmount.toLocaleString()} kwa dereva! 🎉`);
      } else {
        toast.success("Asante kwa tathmini na maoni yako!");
      }
      setTimeout(() => navigate("/"), 1500);
    } catch (err) {
      console.error(err);
      navigate("/");
    }
  };

  const CITY_FALLBACK_COORDINATES: Record<string, { lat: number, lng: number }> = {
    "Dar es Salaam": { lat: -6.7924, lng: 39.2083 },
    "Arusha": { lat: -3.3731, lng: 36.6857 },
    "Dodoma": { lat: -6.1722, lng: 35.7481 },
    "Mwanza": { lat: -2.5164, lng: 32.9018 }
  };

  // Get Pricing Rules dynamically from the Admin config with deep default fallbacks
  const getPricingRules = () => {
    const rawRules = config?.pricingRules;
    const defaultRules: Record<string, any> = {
      "Dar es Salaam": {
        name: "Dar es Salaam",
        active: true,
        serviceStart: "05:00 AM",
        serviceEnd: "11:59 PM",
        nightMultiplier: 1.15,
        nightStart: "10:00 PM",
        nightEnd: "05:00 AM",
        taxName: "VAT",
        taxRate: 15,
        taxActive: true,
        rates: {
          mini: { baseFare: 1100, pricePerKm: 1100, pricePerMin: 120, waitingRate: 120, surgeRush: 1.25, surgeRain: 1.5 },
          bajaj: { baseFare: 500, pricePerKm: 700, pricePerMin: 90, waitingRate: 90, surgeRush: 1.15, surgeRain: 1.3 },
          bike: { baseFare: 400, pricePerKm: 400, pricePerMin: 90, waitingRate: 90, surgeRush: 1.1, surgeRain: 1.2 },
          rental: { baseFare: 45000, pricePerKm: 1500, pricePerMin: 0, waitingRate: 0, surgeRush: 1.0, surgeRain: 1.1 }
        }
      },
      "Arusha": {
        name: "Arusha",
        active: true,
        serviceStart: "05:00 AM",
        serviceEnd: "11:00 PM",
        nightMultiplier: 1.20,
        nightStart: "10:00 PM",
        nightEnd: "06:00 AM",
        taxName: "Service Fee",
        taxRate: 5,
        taxActive: true,
        rates: {
          mini: { baseFare: 1200, pricePerKm: 880, pricePerMin: 110, waitingRate: 130, surgeRush: 1.3, surgeRain: 1.6 },
          bajaj: { baseFare: 600, pricePerKm: 550, pricePerMin: 0, waitingRate: 55, surgeRush: 1.2, surgeRain: 1.4 },
          bike: { baseFare: 400, pricePerKm: 385, pricePerMin: 0, waitingRate: 35, surgeRush: 1.15, surgeRain: 1.3 },
          rental: { baseFare: 50000, pricePerKm: 1600, pricePerMin: 0, waitingRate: 0, surgeRush: 1.0, surgeRain: 1.1 }
        }
      },
      "Dodoma": {
        name: "Dodoma",
        active: true,
        serviceStart: "06:00 AM",
        serviceEnd: "10:30 PM",
        nightMultiplier: 1.10,
        nightStart: "10:00 PM",
        nightEnd: "06:00 AM",
        taxName: "Municipal Levy",
        taxRate: 2,
        taxActive: false,
        rates: {
          mini: { baseFare: 900, pricePerKm: 720, pricePerMin: 90, waitingRate: 100, surgeRush: 1.2, surgeRain: 1.4 },
          bajaj: { baseFare: 450, pricePerKm: 450, pricePerMin: 0, waitingRate: 40, surgeRush: 1.1, surgeRain: 1.2 },
          bike: { baseFare: 270, pricePerKm: 315, pricePerMin: 0, waitingRate: 25, surgeRush: 1.05, surgeRain: 1.15 },
          rental: { baseFare: 40000, pricePerKm: 1400, pricePerMin: 0, waitingRate: 0, surgeRush: 1.0, surgeRain: 1.1 }
        }
      },
      "Mwanza": {
        name: "Mwanza",
        active: true,
        serviceStart: "05:00 AM",
        serviceEnd: "11:00 PM",
        nightMultiplier: 1.15,
        nightStart: "10:00 PM",
        nightEnd: "05:30 AM",
        taxName: "Lakefront Service Tax",
        taxRate: 3,
        taxActive: true,
        rates: {
          mini: { baseFare: 1000, pricePerKm: 760, pricePerMin: 95, waitingRate: 110, surgeRush: 1.25, surgeRain: 1.45 },
          bajaj: { baseFare: 500, pricePerKm: 475, pricePerMin: 0, waitingRate: 45, surgeRush: 1.15, surgeRain: 1.3 },
          bike: { baseFare: 300, pricePerKm: 332, pricePerMin: 0, waitingRate: 28, surgeRush: 1.1, surgeRain: 1.2 },
          rental: { baseFare: 45000, pricePerKm: 1500, pricePerMin: 0, waitingRate: 0, surgeRush: 1.0, surgeRain: 1.1 }
        }
      }
    };

    if (!rawRules) return defaultRules;
    const merged = { ...defaultRules };
    Object.keys(rawRules).forEach(key => {
      merged[key] = {
        ...defaultRules[key],
        ...rawRules[key],
        rates: {
          ...(defaultRules[key]?.rates || {}),
          ...(rawRules[key]?.rates || {})
        }
      };
    });
    return merged;
  };

  const getDynamicPrice = (vehicleId: string, vehicleConfig: any) => {
    // Standard fallbacks if no confirmed destination or route is loaded
    const isPreRoute = !isDestinationConfirmed || !destination || !totalDistance || totalDistance <= 0;
    
    // Simulate standard reference trip if showing initial prices on opening
    const distKm = isPreRoute ? 3.0 : totalDistance / 1000;
    const durMins = isPreRoute ? 10 : Math.ceil((totalDuration || 300) / 60) || 1;

    // Load dynamic pricing rules for the selected city
    const rules = getPricingRules();
    const cityData = rules[selectedCity] || rules["Dar es Salaam"];

    // Base rates matching city/vehicle configs or using custom vehicle fields
    const rId = vehicleId;
    const isCustom = rId !== 'mini' && rId !== 'bajaj' && rId !== 'bike';
    
    const cityRates = cityData?.rates?.[rId] || {
      baseFare: vehicleConfig?.baseFare !== undefined ? Number(vehicleConfig.baseFare) : (rId === 'mini' ? 1100 : rId === 'bajaj' ? 500 : 400),
      pricePerKm: vehicleConfig?.pricePerKm !== undefined ? Number(vehicleConfig.pricePerKm) : (rId === 'mini' ? 1100 : rId === 'bajaj' ? 700 : 400),
      pricePerMin: vehicleConfig?.pricePerMin !== undefined ? Number(vehicleConfig.pricePerMin) : (rId === 'mini' ? 120 : 90),
      waitingRate: rId === 'mini' ? 120 : rId === 'bajaj' ? 90 : 90,
      surgeRush: 1.25,
      surgeRain: 1.5
    };

    const baseFare = cityRates.baseFare;
    const pricePerKm = cityRates.pricePerKm;
    const pricePerMin = cityRates.pricePerMin;

    // Core trip distance & duration cost
    const distanceCost = distKm * pricePerKm;
    const durationCost = durMins * pricePerMin;

    // Waiting Time Settle
    const waitingRate = cityRates.waitingRate !== undefined ? cityRates.waitingRate : (rId === "mini" ? 120 : rId === "bajaj" ? 50 : 30);
    const waitingCost = waitingTime * waitingRate;

    let subTotal = baseFare + distanceCost + durationCost + waitingCost;

    // Night Surcharge if enabled (using city's specific night multiplier)
    if (isNightSurcharge) {
      const nm = cityData?.nightMultiplier !== undefined ? Number(cityData.nightMultiplier) : 1.15;
      subTotal = subTotal * nm;
    }

    // Dynamic Surcharges (Surge level)
    let surgeMultiplier = 1.0;
    if (surgeLevel === "rush") {
      surgeMultiplier = cityRates.surgeRush !== undefined ? cityRates.surgeRush : 1.25;
    } else if (surgeLevel === "rain") {
      surgeMultiplier = cityRates.surgeRain !== undefined ? cityRates.surgeRain : 1.5;
    }
    
    subTotal = subTotal * surgeMultiplier;

    // City Tax additions
    if (cityData?.taxActive !== false && cityData?.taxRate > 0) {
      const taxRateFactor = 1 + (Number(cityData.taxRate) / 100);
      subTotal = subTotal * taxRateFactor;
    }
    
    // Round to nearest 100 TZS for payment convenience
    const rounded = Math.ceil(subTotal / 100) * 100;

    // Ensure it's not below the base rate specified by admin or fallback minimum
    const minPrice = vehicleConfig?.price !== undefined ? Number(vehicleConfig.price) : (vehicleId === 'mini' ? 5000 : vehicleId === 'bajaj' ? 4000 : vehicleId === 'bike' ? 2000 : 45000);
    
    return Math.max(minPrice, rounded);
  };

  const rideOptions: RideOption[] = useMemo(() => {
    const defaultVehicles = {
      mini: { id: "mini", name: "Gari", price: 5000, sub: "Max 4 Siti", image: "🚗", imageType: "emoji", imageUrl: "", mapMarkerUrl: "" },
      bajaj: { id: "bajaj", name: "Bajaji", price: 4000, sub: "3 Siti", image: "🛺", imageType: "emoji", imageUrl: "", mapMarkerUrl: "" },
      bike: { id: "bike", name: "BODA", price: 2000, sub: "1 Siti", image: "🏍️", imageType: "emoji", imageUrl: "", mapMarkerUrl: "" },
      ambulance: { id: "ambulance", name: "Ambulansi (Dharura)", price: 25000, sub: "Hospital & Madaktari", image: "🚑", imageType: "emoji", imageUrl: "", mapMarkerUrl: "" },
      fire: { id: "fire", name: "Zimamoto (Faya)", price: 30000, sub: "Kuzima Moto / Dharura", image: "🚒", imageType: "emoji", imageUrl: "", mapMarkerUrl: "" }
    };

    const combinedVehicles = {
      ...defaultVehicles,
      ...(config?.vehicles || {})
    };

    return Object.entries(combinedVehicles)
      // Hide completely if enabled is explicitly set to false (kuzuiya user asionekabisa)
      .filter(([id, val]: [string, any]) => val?.enabled !== false)
      .map(([id, val]: [string, any]) => {
        let iconComponent: any = Car;
        if (id === 'bajaj') iconComponent = BajajSVG;
        else if (id === 'bike' || id.toLowerCase().includes('pikipiki') || id.toLowerCase().includes('bike') || id.toLowerCase().includes('boda')) {
          iconComponent = BikeSVG;
        } else if (id === 'ambulance' || id.toLowerCase().includes('ambulans')) {
          iconComponent = Ambulance;
        } else if (id === 'fire' || id.toLowerCase().includes('zimamoto') || id.toLowerCase().includes('faya')) {
          iconComponent = Flame;
        }

        const speedIndex = id === 'bike' ? 2 : id === 'mini' ? 3 : id === 'bajaj' ? 4 : 5;

        // Calculate dynamic ETA based on actual physical distance to the closest driver of this type
        let closestDriverDist = Infinity;
        let matchingDriversCount = 0;
        if (drivers && drivers.length > 0) {
          drivers.forEach((d) => {
            if (d.vehicleType === id) {
              matchingDriversCount++;
              const dist = getDistanceLocal([d.lat, d.lng], pickupPos);
              if (dist < closestDriverDist) {
                closestDriverDist = dist;
              }
            }
          });
        }

        let calculatedEta = speedIndex;
        if (closestDriverDist < 15000) { // closest driver within 15km
          // 30km/h is ~500 meters per minute
          calculatedEta = Math.max(1, Math.ceil(closestDriverDist / 500));
        } else {
          // Stable mock/fallback estimate based on pickup coordinate hash so index is steady
          const stableHash = Math.abs(Math.round((pickupPos[0] + pickupPos[1]) * 10000)) % 4;
          calculatedEta = speedIndex + stableHash;
        }

        const isMaintenance = val?.maintenance === true;
        const isExplicitlyUnavailable = val?.available === false || val?.isAvailable === false || val?.status === 'unavailable';
        const isDriverMissing = val?.requireOnlineDriver === true && matchingDriversCount === 0;

        const isAvailable = !isMaintenance && !isExplicitlyUnavailable && !isDriverMissing;

        return {
          id: id,
          name: val?.name || id,
          icon: iconComponent,
          sub: val?.sub || "",
          price: getDynamicPrice(id, val),
          eta: String(calculatedEta),
          vehicleType: id,
          image: val?.image || "🚗",
          imageUrl: val?.imageUrl || "",
          capacity: val?.capacity !== undefined ? val.capacity : (id === 'mini' ? 4 : id === 'bajaj' ? 3 : 1),
          maintenance: isMaintenance,
          available: isAvailable,
          unavailabilityReason: (isExplicitlyUnavailable || isDriverMissing) ? "Haikupatikana" : isMaintenance ? "Matengenezo" : undefined,
          discount: id === 'mini' ? "PUNGUZO 3K" : undefined
        };
      });
  }, [config?.vehicles, pickupPos, destPos, totalDistance, totalDuration, selectedCity, isNightSurcharge, surgeLevel, waitingTime, drivers]);

  const rideOptionsIds = (rideOptions || []).map(r => r.id).join(',');

  useEffect(() => {
    if (rideOptions.length > 0) {
      const searchParams = new URLSearchParams(window.location.search);
      const serviceParam = searchParams.get('service') || searchParams.get('type');
      const matched = serviceParam ? rideOptions.find(r => r.id === serviceParam) : null;
      
      if (matched && (!selectedRide || selectedRide.id !== matched.id)) {
        setSelectedRide(matched);
      } else if (!selectedRide || !rideOptions.some(r => r.id === selectedRide.id)) {
        const available = rideOptions.find(r => !r.maintenance && r.available !== false) || rideOptions[0];
        setSelectedRide(available);
      }
    }
  }, [rideOptionsIds, selectedRide?.id]);

  // Dynamic ETA & Travel Calculations
  function getDistanceLocal(p1: [number, number], p2: [number, number]) {
    const R = 6371000; // meters
    const dLat = (p2[0] - p1[0]) * Math.PI / 180;
    const dLon = (p2[1] - p1[1]) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(p1[0] * Math.PI / 180) * Math.cos(p2[0] * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  }

  function formatTimeLocal(date: Date) {
    let hours = date.getHours();
    const minutes = date.getMinutes();
    const amampm = hours >= 12 ? "pm" : "am";
    hours = hours % 12;
    hours = hours ? hours : 12;
    const minStr = minutes < 10 ? "0" + minutes : minutes;
    return `${hours}:${minStr} ${amampm}`;
  }

  // Prefill ride details when launched via Papo Hero voice confirmation
  const voicePrefillAppliedRef = useRef(false);
  useEffect(() => {
    const vCancel = searchParams.get("voiceCancel");
    if (vCancel === "1" && activeRide) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("voiceCancel");
      setSearchParams(nextParams, { replace: true });
      const cancellable = ["pending", "searching", "accepted", "driver_assigned", "driver_arriving"];
      if (cancellable.includes(String(activeRide.status || "").toLowerCase())) {
        void cancelRide();
        toast.info("Safari yako imeghairiwa kupitia Papo Hero.");
      }
      return;
    }

    if (voicePrefillAppliedRef.current) return;
    const vPickup = searchParams.get("voicePickup");
    const vDest = searchParams.get("voiceDest");
    const vVehicle = searchParams.get("voiceVehicle");
    const vAutoFind = searchParams.get("voiceAutoFind");
    if (!vPickup && !vDest && !vVehicle && !vAutoFind) return;

    voicePrefillAppliedRef.current = true;
    if (vPickup) {
      setPickup(vPickup);
      setIsAutoLocated(false);
    }
    if (vDest) {
      setDestination(vDest);
      setSettingMode("destination");
      setIsDestinationConfirmed(false);
    }
    if (vVehicle && rideOptions.length > 0) {
      const targetId = vVehicle === "bike" || vVehicle === "boda" ? "bike" : vVehicle === "bajaj" ? "bajaj" : "mini";
      const match = rideOptions.find((opt) => opt.id === targetId);
      if (match) setSelectedRide(match);
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("voicePickup");
    nextParams.delete("voiceDest");
    nextParams.delete("voiceVehicle");
    nextParams.delete("voiceAutoFind");
    setSearchParams(nextParams, { replace: true });
    toast.success(
      vAutoFind === "1"
        ? "Maelezo ya safari yamejazwa! Kagua ramani kisha bonyeza Tafuta Dereva. 🚖"
        : "Nimejaza maelezo ya safari yako kutoka kwa Papo Hero! 🚖"
    );
  }, [searchParams, rideOptions, setSearchParams, activeRide, cancelRide]);

  // Determine pickup ETA text ("dereva atakuja baada ya dakika X min" au kashafika)
  let etaPickupText = "";
  if (!activeRide) {
    // Before a ride is created, check if we have any online/active drivers nearby
    let closestDriverDist = Infinity;
    if (drivers && drivers.length > 0) {
      drivers.forEach((d) => {
        const dist = getDistanceLocal([d.lat, d.lng], pickupPos);
        if (dist < closestDriverDist) {
          closestDriverDist = dist;
        }
      });
    }

    // Only show ETA text if we have drivers nearby (within 10km)
    if (closestDriverDist < 10000) {
      const durSecs = closestDriverDist / 6.5; 
      const durMins = Math.max(1, Math.ceil(durSecs / 60));
      etaPickupText = `baada ya dakika ${durMins} min`;
    } else {
      etaPickupText = ""; // Empty means do not read/display under PICKUP MTEJA pin
    }
  } else {
    if (["accepted", "driver_arriving", "found"].includes(activeRide.status)) {
      const matchedDriver = drivers.find((d) => d.id === activeRide.driverId);
      const driverLoc: [number, number] | null = driverLivePos
        ? [driverLivePos.lat, driverLivePos.lng]
        : activeRide.driverLocation
        ? [activeRide.driverLocation.lat, activeRide.driverLocation.lng]
        : matchedDriver
        ? [matchedDriver.lat, matchedDriver.lng]
        : null;

      if (driverLoc) {
        const distToPickup = getDistanceLocal(driverLoc, pickupPos);
        if (activeRide.status === "driver_arrived" || distToPickup < 5) {
          etaPickupText = "DEREVA KASHAFIKA!";
        } else if (distToPickup < 40) {
          etaPickupText = "DEREVA ANASHAWASILI...";
        } else {
          const durSecs = distToPickup / 6.5; // average 23 km/h
          const realDurSecs = Math.max(0, durSecs - (secondsOffset % 30));
          const minsLeft = Math.floor(realDurSecs / 60);
          const secsLeft = Math.floor(realDurSecs % 60);
          etaPickupText = `atakuja baada ya dk ${minsLeft} sek ${secsLeft}`;
        }
      } else {
        etaPickupText = ""; // Keep empty when there is no nearby driver/location info
      }
    } else if (activeRide.status === "pending") {
      etaPickupText = ""; // Keep empty during search
    } else if (step === "arriving") {
      etaPickupText = "DEREVA KASHAFIKA!";
    } else {
      etaPickupText = "IMESHAKAMILIKA";
    }
  }

  // Determine destination ETA time ("EXPECTED ARRIVE BY 12:20 pm" nakila akisogea masaa yatajikaunti)
  let etaDestText = "";
  let tripDurSecs = totalDuration > 0 ? totalDuration : 300; // default duration based on OSRM or fallback
  if (tripDurSecs === 300 && pickupPos && destPos) {
    const dist = getDistanceLocal(pickupPos, destPos);
    tripDurSecs = dist / 9.5; // average 34 km/h in traffic
  }

  const activeTripKm = (totalDistance > 0 ? (totalDistance / 1000) : (pickupPos && destPos ? getDistanceLocal(pickupPos, destPos) / 1000 : 3.0)).toFixed(1);

  if (activeRide) {
    if (activeRide.status === "on_trip") {
      const driverLoc: [number, number] | null = driverLivePos
        ? [driverLivePos.lat, driverLivePos.lng]
        : activeRide.driverLocation
        ? [activeRide.driverLocation.lat, activeRide.driverLocation.lng]
        : null;

      if (driverLoc) {
        const remainingDist = getDistanceLocal(driverLoc, destPos);
        const remainingKm = (remainingDist / 1000).toFixed(1);
        const remainingDurSecs = remainingDist / 9.5; // account for density and road twists
        const realRemainingSecs = Math.max(0, remainingDurSecs - (secondsOffset % 30));
        const minsLeft = Math.floor(realRemainingSecs / 60);
        const etaTime = new Date(Date.now() + realRemainingSecs * 1000);
        etaDestText = `${remainingKm} km • Kufika: ${formatTimeLocal(etaTime)} (dk ${minsLeft})`;
      } else {
        const realRemainingSecs = Math.max(0, tripDurSecs - secondsOffset);
        const minsLeft = Math.floor(realRemainingSecs / 60);
        const etaTime = new Date(Date.now() + realRemainingSecs * 1000);
        etaDestText = `${activeTripKm} km • Kufika: ${formatTimeLocal(etaTime)} (dk ${minsLeft})`;
      }
    } else if (["accepted", "driver_arriving", "driver_arrived", "found"].includes(activeRide.status)) {
      // Driver is heading to pickup. Estimated total duration = (time to pickup) + (ride duration)
      const matchedDriver = drivers?.find((d) => d.id === activeRide.driverId);
      const driverLoc: [number, number] | null = driverLivePos
        ? [driverLivePos.lat, driverLivePos.lng]
        : activeRide.driverLocation
        ? [activeRide.driverLocation.lat, activeRide.driverLocation.lng]
        : matchedDriver
        ? [matchedDriver.lat, matchedDriver.lng]
        : null;

      let durToPickupSecs = 0;
      if (driverLoc) {
        const distToPickup = getDistanceLocal(driverLoc, pickupPos);
        durToPickupSecs = distToPickup / 6.5; // average speed for pickup approach
      } else {
        durToPickupSecs = 300; // default 5 minutes to pickup
      }

      const totalRemainingSecs = durToPickupSecs + tripDurSecs;
      const realRemainingSecs = Math.max(0, totalRemainingSecs - secondsOffset);
      const minsLeft = Math.floor(realRemainingSecs / 60);
      const etaTime = new Date(Date.now() + realRemainingSecs * 1000);
      etaDestText = `${activeTripKm} km • Kufika: ${formatTimeLocal(etaTime)} (dk ${minsLeft})`;
    } else {
      const realRemainingSecs = Math.max(0, tripDurSecs - secondsOffset);
      const minsLeft = Math.floor(realRemainingSecs / 60);
      const etaTime = new Date(Date.now() + realRemainingSecs * 1000);
      etaDestText = `${activeTripKm} km • Kufika: ${formatTimeLocal(etaTime)} (dk ${minsLeft})`;
    }
  } else {
    // Before trip starts (during booking setup / search)
    const realRemainingSecs = Math.max(0, tripDurSecs - secondsOffset);
    const minsLeft = Math.floor(realRemainingSecs / 60);
    const etaTime = new Date(Date.now() + realRemainingSecs * 1000);
    etaDestText = `${activeTripKm} km • Kufika: ${formatTimeLocal(etaTime)} (dk ${minsLeft})`;
  }

  return (
    <div className={`w-full ${theme === "dark" ? "bg-[#0a0a0f] text-[#f0eeff]" : "bg-neutral-50 text-neutral-800"} flex flex-col relative overflow-hidden font-sans h-[100dvh]`}>
      <div className={`absolute inset-0 ${theme === "dark" ? "bg-[#0a0a0f]" : "bg-[#f8f9fa]"}`} />

      {/* DEBUG FLAG */}
      <div className="hidden">DEBUG_RENDER_ACTIVE_{step}</div>

      <div className="absolute inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute top-[-10%] right-[-10%] w-[300px] h-[300px] bg-indigo-500/5 blur-[80px] rounded-full" />
      </div>

      <div className="flex-1 flex flex-col relative z-10 h-full overflow-hidden">
        {/* Foundation Map Layer - Visible during the whole journey */}
        <AnimatePresence mode="popLayout">
          {["map", "searching", "found", "arriving", "on_trip"].includes(
            step,
          ) &&
            !isRestoring && (
              <motion.div
                key="foundation-map"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 z-0 h-full w-full pointer-events-auto"
              >
                {activeStandTrip && activeStandTrip.route.status !== 'completed' && activeStandTrip.passenger?.status !== 'completed' && activeStandTrip.passenger?.status !== 'dropped_off' && (
                  <div className="absolute top-4 left-4 right-4 sm:top-6 sm:left-6 sm:right-6 z-[9999] flex items-center justify-between pointer-events-auto">
                    <div className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl backdrop-blur-xl shadow-lg border ${
                      theme === 'dark' ? 'bg-[#111118]/90 border-neutral-800 text-white' : 'bg-white/95 border-neutral-200/90 text-neutral-800'
                    }`}>
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping shrink-0" />
                      <div className="flex flex-col min-w-0">
                        <span className="text-[11px] font-black uppercase tracking-tight text-emerald-600 dark:text-emerald-400 truncate">
                          {activeStandTrip.route.status === 'started' ? '🚀 Safari ya Stendi Imeanza' : '🚕 PapoShare Stendi'}
                        </span>
                        <span className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 truncate">
                          {activeStandTrip.route.driverName} ➔ {activeStandTrip.route.destination.name.split(',')[0]}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => setRecenterStandTrigger((prev) => prev + 1)}
                      className="px-3.5 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-lg flex items-center gap-1 transition-all active:scale-95 cursor-pointer shrink-0"
                      title="Lenga ramani"
                    >
                      <span>🎯 Lenga</span>
                    </button>
                  </div>
                )}

                {!activeRide && (!activeStandTrip || activeStandTrip.route.status === 'completed' || activeStandTrip.passenger?.status === 'completed' || activeStandTrip.passenger?.status === 'dropped_off') && !["searching", "found", "arriving", "on_trip", "driver_arrived", "driver_arriving", "completed", "rating", "timeout"].includes(step) && (
                  <div className="absolute top-4 left-4 right-4 sm:top-6 sm:left-6 sm:right-6 z-[9999] flex items-center gap-2 sm:gap-3 pointer-events-none">
                    {/* Left Menu Button */}
                    <div className="relative pointer-events-auto">
                    <button
                      onClick={() => setShowMenu(!showMenu)}
                      className={`w-10 h-10 sm:w-12 sm:h-12 backdrop-blur-xl rounded-xl sm:rounded-2xl flex items-center justify-center shadow-md active:scale-90 transition-all border ${theme === 'dark' ? 'bg-[#111118]/95 border-neutral-800 text-neutral-200 hover:text-indigo-400 hover:border-indigo-900' : 'bg-white/95 border-neutral-200/80 text-neutral-800 hover:text-indigo-600 hover:border-indigo-300'}`}
                      title="Fungua Menu"
                    >
                      <Menu className="w-5 h-5 sm:w-6 sm:h-6" />
                    </button>
                    {/* Animated Dropdown Menu */}
                    <AnimatePresence>
                      {showMenu && (
                        <>
                          {/* Backdrop to close the menu on click outside */}
                          <div 
                            className="fixed inset-0 z-40 bg-black/5" 
                            onClick={() => setShowMenu(false)}
                          />
                          <motion.div
                            initial={{ opacity: 0, y: -10, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -10, scale: 0.95 }}
                            transition={{ duration: 0.15 }}
                            className={`absolute left-0 mt-2 w-52 backdrop-blur-2xl rounded-xl sm:rounded-2xl shadow-xl py-2 z-50 flex flex-col overflow-hidden border ${theme === 'dark' ? 'bg-[#111118]/95 border-neutral-800' : 'bg-white/95 border-neutral-200/80'}`}
                          >
                            <button
                              onClick={() => {
                                setShowMenu(false);
                                navigate("/");
                              }}
                              className={`w-full text-left px-4 py-3 text-xs sm:text-sm flex items-center gap-3 transition-colors font-bold ${theme === 'dark' ? 'text-neutral-300 hover:text-indigo-400 hover:bg-neutral-900/60' : 'text-neutral-700 hover:text-indigo-600 hover:bg-neutral-50'}`}
                            >
                              <Home className="w-4 h-4 text-indigo-500" />
                              <span>{t('back_to_home')}</span>
                            </button>
                            
                            <div className={`w-full border-b ${theme === 'dark' ? 'border-neutral-800/60' : 'border-neutral-100'}`} />

                            <button
                              onClick={() => {
                                setShowMenu(false);
                                navigate("/taxi/history");
                              }}
                              className={`w-full text-left px-4 py-3 text-xs sm:text-sm flex items-center gap-3 transition-colors font-bold ${theme === 'dark' ? 'text-neutral-300 hover:text-indigo-400 hover:bg-neutral-900/60' : 'text-neutral-700 hover:text-indigo-600 hover:bg-neutral-50'}`}
                            >
                              <Clock className="w-4 h-4 text-emerald-500" />
                              <span>{t('trip_history')}</span>
                            </button>

                            <div className={`w-full border-b ${theme === 'dark' ? 'border-neutral-800/60' : 'border-neutral-100'}`} />

                            <button
                              onClick={() => {
                                setShowMenu(false);
                                setMapType(mapType === "standard" ? "satellite" : "standard");
                              }}
                              className={`w-full text-left px-4 py-3 text-xs sm:text-sm flex items-center gap-3 transition-colors font-bold ${theme === 'dark' ? 'text-neutral-300 hover:text-indigo-400 hover:bg-neutral-900/60' : 'text-neutral-700 hover:text-indigo-600 hover:bg-neutral-50'}`}
                            >
                              {mapType === "satellite" ? (
                                <>
                                  <Layers className="w-4 h-4 text-sky-500" />
                                  <span>{t('standard_map')}</span>
                                </>
                              ) : (
                                <>
                                  <Map className="w-4 h-4 text-rose-500" />
                                  <span>{t('satellite_map')}</span>
                                </>
                              )}
                            </button>

                            <div className={`w-full border-b ${theme === 'dark' ? 'border-neutral-800/60' : 'border-neutral-100'}`} />

                            <button
                              onClick={() => {
                                setShowMenu(false);
                                if (typeof window !== 'undefined') {
                                  window.dispatchEvent(new CustomEvent('open-offline-map-manager'));
                                }
                              }}
                              className={`w-full text-left px-4 py-3 text-xs sm:text-sm flex items-center gap-3 transition-colors font-bold ${theme === 'dark' ? 'text-neutral-300 hover:text-emerald-400 hover:bg-neutral-900/60' : 'text-neutral-700 hover:text-emerald-600 hover:bg-neutral-50'}`}
                            >
                              {offlineStatus.isOffline ? (
                                <WifiOff className="w-4 h-4 text-amber-500" />
                              ) : (
                                <Download className="w-4 h-4 text-emerald-500" />
                              )}
                              <span>Ramani za Offline (2D & 3D)</span>
                            </button>

                            <div className={`w-full border-b ${theme === 'dark' ? 'border-neutral-800/60' : 'border-neutral-100'}`} />

                            <button
                              onClick={() => {
                                setShowMenu(false);
                                setNextTheme(theme === "dark" ? "light" : "dark");
                              }}
                              className={`w-full text-left px-4 py-3 text-xs sm:text-sm flex items-center gap-3 transition-colors font-bold ${theme === 'dark' ? 'text-neutral-300 hover:text-indigo-400 hover:bg-neutral-900/60' : 'text-neutral-700 hover:text-indigo-600 hover:bg-neutral-50'}`}
                            >
                              {theme === "dark" ? (
                                <>
                                  <Sun className="w-4 h-4 text-amber-500" />
                                  <span>{t('light_mode')}</span>
                                </>
                              ) : (
                                <>
                                  <Moon className="w-4 h-4 text-blue-500" />
                                  <span>{t('dark_mode')}</span>
                                </>
                              )}
                            </button>

                            <div className={`w-full border-b ${theme === 'dark' ? 'border-neutral-800/60' : 'border-neutral-100'}`} />

                            <button
                              onClick={() => {
                                setShowMenu(false);
                                const nextLang = language === "sw" ? "en" : language === "en" ? "ar" : "sw";
                                setLanguage(nextLang);
                              }}
                              className={`w-full text-left px-4 py-3 text-xs sm:text-sm flex items-center justify-between transition-colors font-bold ${theme === 'dark' ? 'text-neutral-300 hover:text-emerald-400 hover:bg-neutral-900/60' : 'text-neutral-700 hover:text-emerald-600 hover:bg-neutral-50'}`}
                            >
                              <div className="flex items-center gap-3">
                                <Languages className="w-4 h-4 text-emerald-500" />
                                <span>{language === "sw" ? "English" : language === "en" ? "العربية" : "Kiswahili"}</span>
                              </div>
                               <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                {language.toUpperCase()}
                              </span>
                            </button>

                            <div className={`w-full border-b ${theme === 'dark' ? 'border-neutral-800/60' : 'border-neutral-100'}`} />

                            {/* App download section inside dropdown */}
                            <div className={`px-1.5 py-1.5 ${theme === 'dark' ? 'bg-[#0d0d12]' : 'bg-neutral-50'}`}>
                              <AppDownloadButton 
                                variant="compact" 
                                className="w-full h-10 bg-gradient-to-r from-amber-500/10 to-orange-500/10 hover:from-amber-500/20 hover:to-orange-500/20 border border-orange-500/20 text-orange-600 rounded-lg text-xs font-black flex items-center justify-center gap-2 active:scale-95 transition-all"
                              />
                            </div>
                          </motion.div>
                        </>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Center Search / Active Route Bar */}
                  {isDestinationConfirmed && destination ? (
                    <div className={`flex-1 flex items-center h-10 sm:h-12 backdrop-blur-xl rounded-xl sm:rounded-2xl shadow-md px-2.5 sm:px-3 gap-2 pointer-events-auto border ${theme === 'dark' ? 'bg-[#111118]/95 border-neutral-800 text-neutral-200' : 'bg-white/95 border-neutral-200/80 text-neutral-800'}`}>
                      <button
                        type="button"
                        onClick={() => {
                          setIsDestinationConfirmed(false);
                          setSuggestions([]);
                          setSettingMode("destination");
                        }}
                        className="p-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-90 transition-all text-neutral-600 dark:text-neutral-300"
                        title="Badili Eneo la Hatima"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <div className="flex-1 flex items-center gap-1.5 min-w-0 font-bold text-xs">
                        <span className="truncate max-w-[42%] text-neutral-700 dark:text-neutral-300">
                          {pickup ? pickup.split(',')[0] : 'Pickup'}
                        </span>
                        <span className="text-emerald-500 font-black shrink-0">→</span>
                        <span className="truncate max-w-[45%] text-emerald-600 dark:text-emerald-400 font-extrabold">
                          {destination.split(',')[0]}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddStopInput(true);
                          toast.info("Weka kituo cha ziada njiani (Add Stop) ➕");
                        }}
                        className="w-7 h-7 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-neutral-600 dark:text-neutral-300 hover:text-emerald-600 flex items-center justify-center font-bold text-sm shrink-0 active:scale-90 transition-all border border-neutral-200/60 dark:border-neutral-700/60"
                        title="Ongeza Kituo (Add stop)"
                      >
                        +
                      </button>
                    </div>
                  ) : (
                    <div className={`flex-1 flex items-center h-10 sm:h-12 backdrop-blur-xl rounded-xl sm:rounded-2xl shadow-lg px-2.5 sm:px-3.5 gap-2 pointer-events-auto relative border transition-all ${
                      theme === 'dark' 
                        ? 'bg-[#111118]/95 border-orange-500/30 ring-1 ring-orange-500/15 text-neutral-200' 
                        : 'bg-white/95 border-orange-400/40 ring-1 ring-orange-400/20 text-neutral-800'
                    }`}>
                      <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                        <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-orange-600 dark:text-orange-400" />
                      </div>
                      
                      <div className="flex-1 flex flex-col justify-center min-w-0">
                        <span className="text-[7.5px] sm:text-[8px] font-black uppercase tracking-[0.16em] text-orange-600 dark:text-orange-400 leading-none mb-0.5">
                          UNAKWENDA WAPI?
                        </span>
                        <input
                          type="text"
                          value={destination}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDestination(val);
                            setIsDestinationConfirmed(false);
                            setSettingMode("destination");
                            geocodeAddress(val);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && suggestions.length > 0) {
                              e.preventDefault();
                              selectSuggestion(suggestions[0]);
                              setIsMinimized(false);
                            }
                          }}
                          onFocus={() => {
                            setSettingMode("destination");
                          }}
                          placeholder="Andika hapa unapokwenda..."
                          className={`w-full bg-transparent text-[11px] sm:text-xs font-bold border-none outline-none p-0 font-sans leading-tight ${
                            theme === 'dark' ? 'text-neutral-100 placeholder:text-neutral-500' : 'text-neutral-900 placeholder:text-neutral-400'
                          }`}
                        />
                      </div>

                      {destination && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDestination("");
                            setIsDestinationConfirmed(false);
                            setSuggestions([]);
                            setSettingMode("destination");
                          }}
                          className="w-6 h-6 rounded-full hover:bg-neutral-200 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 shrink-0 active:scale-90 transition-all"
                          title="Futa unapoenda"
                        >
                          <CloseX className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {/* Select on Map Button */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSettingMode("destination");
                          setIsMapFullscreen(true);
                          toast.info("Gusa eneo lolote kwenye ramani kuchagua unakokwenda 📍", { duration: 3500 });
                        }}
                        className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg bg-orange-500/10 hover:bg-orange-500/20 text-orange-600 dark:text-orange-400 border border-orange-500/25 flex items-center gap-1 text-[9.5px] sm:text-[10px] font-black shrink-0 active:scale-95 transition-all"
                        title="Chagua kwenye ramani"
                      >
                        <Map className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                        <span className="hidden xs:inline">Ramani</span>
                      </button>

                      {/* Autocomplete predictions for Destination top search bar */}
                      {settingMode === "destination" && suggestions.length > 0 && (
                        <div className={`absolute left-0 right-0 top-full mt-2 z-[99999] border shadow-2xl rounded-2xl overflow-hidden max-h-[280px] overflow-y-auto ${theme === 'dark' ? 'bg-[#111118] border-neutral-800 text-neutral-200' : 'bg-white border-neutral-200'}`}>
                          <div className={`px-4 py-2 border-b text-[9px] font-black uppercase tracking-wider flex items-center justify-between ${theme === 'dark' ? 'bg-[#161622] border-neutral-850 text-neutral-400' : 'bg-neutral-50 border-neutral-100 text-neutral-500'}`}>
                            <span>Chagua Unakokwenda</span>
                            <span className="text-[8px] text-orange-500 font-bold">PapoRide</span>
                          </div>
                          {suggestions.map((s, i) => {
                            const displayName = s.display_name || "";
                            const parts = displayName.split(",");
                            const mainName = parts[0] || "Eneo Lisilojulikana";
                            const subName = parts.slice(1).join(",").trim() || "Chagua eneo hili";
                            
                            return (
                              <button
                                key={`top-dest-suggest-${displayName}-${i}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                  selectSuggestion(s);
                                  setIsMinimized(false);
                                }}
                                onMouseDown={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                }}
                                className={`w-full text-left p-3 flex items-center gap-3 border-b last:border-0 group transition-all ${theme === 'dark' ? 'hover:bg-neutral-800/40 border-neutral-800' : 'hover:bg-orange-50/50 active:bg-orange-50 border-neutral-100'}`}
                              >
                                <div className={`w-7 h-7 rounded-lg flex items-center justify-center transition-all ${theme === 'dark' ? 'bg-orange-950/40 text-orange-400 group-hover:bg-orange-900/50' : 'bg-orange-100 text-orange-600 group-hover:bg-orange-200'} group-hover:scale-105 shrink-0`}>
                                  <MapPin className="w-3.5 h-3.5" />
                                </div>
                                <div className="flex-1 overflow-hidden">
                                  <p className={`text-xs font-bold truncate group-hover:text-orange-500 transition-colors ${theme === 'dark' ? 'text-neutral-200' : 'text-neutral-800'}`}>
                                    {mainName}
                                  </p>
                                  <p className={`text-[10px] truncate mt-0.5 ${theme === 'dark' ? 'text-neutral-400' : 'text-neutral-500'}`}>
                                    {subName}
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

                {/* Floating Cards removed as requested */}

                <style>{`
                  .leaflet-container { 
                    height: 100% !important; 
                    width: 100% !important; 
                    background: ${theme === 'dark' ? '#111118' : '#ffffff'} !important; 
                  } 
                  .custom-div-icon { 
                    background: none; 
                    border: none; 
                  } 
                  .animate-spin-slow { 
                    animation: spin 3s linear infinite; 
                  } 
                  @keyframes spin { 
                    from { transform: rotate(0deg); } 
                    to { transform: rotate(360deg); } 
                  }
                  /* Position Zoom control safely below the Top-Left Home Button */
                  .leaflet-left .leaflet-control-zoom {
                    margin-top: 70px !important;
                    border: 1px solid ${theme === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'} !important;
                    box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.3) !important;
                    border-radius: 12px !important;
                    overflow: hidden;
                    pointer-events: auto !important;
                    z-index: 9999 !important;
                  }
                  .leaflet-control-zoom-in, .leaflet-control-zoom-out {
                    background-color: ${theme === 'dark' ? '#111118' : '#ffffff'} !important;
                    color: ${theme === 'dark' ? '#f0eeff' : '#0f0f18'} !important;
                    border-bottom: 1px solid ${theme === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'} !important;
                    transition: all 0.2s ease !important;
                    width: 36px !important;
                    height: 36px !important;
                    line-height: 36px !important;
                    font-size: 18px !important;
                    cursor: pointer !important;
                    pointer-events: auto !important;
                    display: flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                  }
                  .leaflet-control-zoom-in:hover, .leaflet-control-zoom-out:hover {
                    background-color: #7F77DD !important;
                    color: white !important;
                  }
                  .leaflet-control-attribution,
                  .leaflet-control-rotate,
                  .leaflet-control-compass,
                  .leaflet-control-bearing,
                  .leaflet-rotate-control {
                    display: none !important;
                    visibility: hidden !important;
                    opacity: 0 !important;
                  }
                `}</style>
                <div
                  style={{
                    borderRadius: "16px",
                    overflow: "hidden",
                    height: "100%",
                    width: "100%",
                  }}
                  className="h-full w-full touch-auto"
                >
                  <MapContainer
                    center={pickupPos}
                    zoom={15}
                    maxZoom={22}
                    preferCanvas={false}
                    className="h-full w-full"
                    zoomControl={true}
                    attributionControl={false}
                    touchZoom={true}
                    doubleClickZoom={true}
                    scrollWheelZoom={true}
                    dragging={true}
                    {...({ tap: false } as any)}
                  >
                     <TileLayer
                      key={`${theme}-${mapType}`}
                      url={mapType === 'satellite' ? "https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}" : mapTileUrl}
                      subdomains={['mt0', 'mt1', 'mt2', 'mt3']}
                      attribution="&copy; Google Maps"
                      maxZoom={22}
                      maxNativeZoom={19}
                      detectRetina={true}
                    />
                    <MapEvents
                      onMapClick={handleMapClick}
                      onInteraction={handleMapInteraction}
                    />
                    <MapControl
                      position={
                        ["arriving", "on_trip", "found"].includes(step) &&
                        driverLivePos
                           ? [driverLivePos.lat, driverLivePos.lng]
                          : settingMode === "pickup"
                            ? pickupPos
                            : destPos
                      }
                      step={step}
                      autoFollow={autoFollow}
                      targetPos={
                        ["arriving", "found"].includes(step)
                          ? pickupPos
                          : step === "on_trip"
                            ? destPos
                            : undefined
                      }
                      routeCoords={routeCoords}
                      isMapFullscreen={isMapFullscreen}
                      mapRefitTrigger={mapRefitTrigger}
                    />
                    <StandTripMapFollower
                      activeStandTrip={activeStandTrip}
                      liveDriverPos={standDriverLivePos}
                      trigger={recenterStandTrigger}
                    />
                    {(() => {
                      const activeDriverHeading = (driverLivePos as any)?.heading ?? (activeRide?.driverLocation as any)?.heading ?? 0;
                      const isTripActive = ["arriving", "on_trip", "driver_arrived", "found", "driver_arriving"].includes(step);
                      // In trip mode, prioritize phoneHeading if user is holding phone, otherwise activeDriverHeading.
                      // In map/home mode, use phoneHeading if available.
                      const targetHeading = phoneHeading !== null ? phoneHeading : activeDriverHeading;
                      // Only rotate the map if the user explicitly enabled isHeadingUp and is on an active trip
                      const shouldRotate = isHeadingUp && isTripActive;

                      return (
                        <MapRotationController 
                          rotation={manualRotation} 
                          heading={targetHeading} 
                          isHeadingUp={shouldRotate} 
                          onRotate={setManualRotation} 
                          is3DMode={is3DMode} 
                        />
                      );
                    })()}
                    {!activeStandTrip && activeRide?.status !== "on_trip" && step !== "searching" && (
                      <Marker position={pickupPos} icon={getStartPin(etaPickupText)} />
                    )}
                    {!activeStandTrip && isDestinationConfirmed && destination && (
                      <Marker 
                        position={destPos} 
                        icon={getEndPin(etaDestText)} 
                      />
                    )}

                    {/* Intermediate Extra Stops Pins */}
                    {effectiveStops.map((stop: any, idx: number) => {
                      if (typeof stop.lat !== 'number' || typeof stop.lng !== 'number') return null;
                      const stopLabel = stop.address ? (stop.address.length > 20 ? `${stop.address.substring(0, 20)}...` : stop.address) : `Kituo #${idx + 1}`;
                      return (
                        <Marker
                          key={`extra-stop-pin-${stop.id || idx}`}
                          position={[stop.lat, stop.lng]}
                          icon={L.divIcon({
                            className: "custom-extra-stop-marker",
                            html: `
                              <div class="relative flex flex-col items-center pointer-events-none">
                                <div class="bg-amber-500 text-slate-950 font-black text-[10px] px-2.5 py-1 rounded-full shadow-xl border-2 border-white flex items-center gap-1.5 whitespace-nowrap">
                                  <span>📍 Kituo #${idx + 1}: ${stopLabel}</span>
                                </div>
                                <div class="w-2.5 h-2.5 bg-amber-500 rotate-45 -mt-1 border-r-2 border-b-2 border-white shadow-md"></div>
                              </div>
                            `,
                            iconSize: [120, 36],
                            iconAnchor: [60, 36],
                          })}
                        />
                      );
                    })}

                    {/* User's Current Live GPS Location (Blue Dot with Directional Field-of-View Cone) */}
                    {userLivePos && (
                      <Marker
                        position={userLivePos}
                        icon={L.divIcon({
                          className: "user-gps-marker",
                          html: `
                            <div class="relative flex items-center justify-center w-16 h-16 pointer-events-none -ml-5 -mt-5">
                              ${phoneHeading !== null ? `
                                <!-- Directional Flashlight Vision Cone pointing where phone faces -->
                                <div style="transform: rotate(${phoneHeading}deg); transform-origin: center center;" class="absolute inset-0 flex items-center justify-center transition-transform duration-200">
                                  <div style="width: 0; height: 0; border-left: 20px solid transparent; border-right: 20px solid transparent; border-top: 36px solid rgba(59, 130, 246, 0.4); filter: drop-shadow(0 0 6px rgba(59, 130, 246, 0.5)); transform: translateY(-16px);"></div>
                                </div>
                              ` : ''}
                              <div class="absolute w-5 h-5 rounded-full bg-blue-500/30 animate-ping"></div>
                              <div class="w-3.5 h-3.5 rounded-full bg-blue-600 border-2 border-white shadow-lg relative z-10"></div>
                            </div>
                          `,
                          iconSize: [24, 24],
                          iconAnchor: [12, 12],
                        })}
                      />
                    )}

                    {/* Live Continuous 360-Degree Radar Scanning Sweep (Canvas requestAnimationFrame 60fps) */}
                    {step === "searching" && pickupPos && isValidCoord(pickupPos) && (
                      <>
                        <RadarSweepMarker center={pickupPos} />

                        {/* Connecting Radar Detection Rays to real nearby drivers within scanning range */}
                        {drivers.map((d) => (
                          <Polyline
                            key={`radar-ray-${d.id}`}
                            positions={[pickupPos, [d.lat, d.lng]]}
                            pathOptions={{
                              color: '#f59e0b',
                              weight: 1.5,
                              dashArray: '4, 6',
                              opacity: 0.6,
                            }}
                          />
                        ))}
                      </>
                    )}

                    {/* Assigned Driver Marker (Ultra-Smooth 60fps Interpolation & 360° Continuous Heading) */}
                    {(driverLivePos || activeRide?.driverLocation) && (() => {
                      const lat = driverLivePos?.lat || activeRide?.driverLocation?.lat || 0;
                      const lng = driverLivePos?.lng || activeRide?.driverLocation?.lng || 0;
                      const heading = (driverLivePos as any)?.heading ?? (activeRide?.driverLocation as any)?.heading;
                      return (
                        <SmoothDriverMarker
                          key={`active-driver-${activeRide?.driverId || "presence"}`}
                          position={[lat, lng]}
                          heading={heading}
                          vehicleType={activeRide?.vehicleType || "mini"}
                          driverId={activeRide?.driverId || "active-driver"}
                          customVehicle={config?.vehicles?.[activeRide?.vehicleType || "mini"]}
                          theme={theme === "dark" ? "dark" : "light"}
                          isAssignedDriver={true}
                          driverPhoto={activeRide?.driverInfo?.photo}
                          driverName={activeRide?.driverInfo?.name}
                          driverRating={activeRide?.driverInfo?.rating}
                        />
                      );
                    })()}

                    {/* Nearby Drivers - Show in home, map or searching step, showing all vehicle types without selecting */}
                    {(step === "home" || step === "map" || step === "searching") &&
                      drivers
                        .filter((d) => d.id !== activeRide?.driverId && (!activeStandTrip || d.id !== activeStandTrip.route.driverId))
                        .map((driver) => (
                          <SmoothDriverMarker
                            key={`nearby-${driver.id}`}
                            position={[driver.lat, driver.lng]}
                            heading={driver.heading}
                            vehicleType={driver.vehicleType}
                            driverId={driver.id}
                            customVehicle={config?.vehicles?.[driver.vehicleType]}
                            theme={theme === "dark" ? "dark" : "light"}
                            isAssignedDriver={false}
                            driverPhoto={driver.photoURL}
                            driverName={driver.name}
                            driverRating={driver.rating}
                            driverEtaMinutes={driver.etaMinutes}
                            isSearchingMode={step === "searching"}
                          />
                        ))}

                    {/* Live PapoShare Stendi Vehicle & Stand Markers on Map */}
                    {(step === "home" || step === "map") && (() => {
                      const standCoordCounts: Record<string, number> = {};
                      return activeStandRoutes
                        .filter((stRoute) => !activeStandTrip || stRoute.id !== activeStandTrip.route.id)
                        .map((stRoute) => {
                          if (!stRoute.standLocation?.lat || !stRoute.standLocation?.lng) return null;
                          const baseLat = stRoute.standLocation.lat;
                          const baseLng = stRoute.standLocation.lng;
                          const keyCoord = `${baseLat.toFixed(4)},${baseLng.toFixed(4)}`;
                          const countAtLoc = standCoordCounts[keyCoord] || 0;
                          standCoordCounts[keyCoord] = countAtLoc + 1;

                          // Micro dispersion offset so multiple drivers at the same station don't overlap
                          let posLat = baseLat;
                          let posLng = baseLng;
                          if (countAtLoc > 0) {
                            const angle = (countAtLoc * 1.1) * Math.PI;
                            const radius = 0.0002; // ~20 meters
                            posLat += Math.cos(angle) * radius;
                            posLng += Math.sin(angle) * radius;
                          }

                          return (
                            <Marker
                              key={`stand-route-${stRoute.id || stRoute.driverId}`}
                              position={[posLat, posLng]}
                              icon={getStandRouteMarkerPin(stRoute)}
                              eventHandlers={{
                                click: () => {
                                  setSelectedMapStandRoute(stRoute);
                                }
                              }}
                            >
                              <Popup className="custom-stendi-popup" closeButton={true}>
                                <div className="p-2 min-w-[210px] text-slate-900 space-y-1.5 font-sans">
                                  <div className="flex items-center justify-between border-b border-neutral-200 pb-1">
                                    <span className="text-[10px] font-black text-emerald-600 uppercase flex items-center gap-1">
                                      <span>{stRoute.vehicleType === 'boda' ? '🏍️ Pikipiki' : stRoute.vehicleType === 'bajaj' ? '🛺 Bajaji' : '🚗 Mini'}</span>
                                      <span>• {stRoute.vehiclePlate || 'T 240 ABC'}</span>
                                    </span>
                                    <span className="text-[9px] font-bold bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-full">
                                      {stRoute.availableSeats} viti vimebaki
                                    </span>
                                  </div>
                                  <div className="text-[11px] font-black leading-tight text-neutral-900">
                                    {stRoute.standLocation.name} ➔ {stRoute.destination.name}
                                  </div>
                                  <div className="flex items-center justify-between text-[10px]">
                                    <span className="text-neutral-500">Dereva: <b>{stRoute.driverName}</b></span>
                                    <span className="text-emerald-700 font-black">
                                      TZS {(stRoute.pricingModel === 'custom_fixed' ? stRoute.fixedPricePerSeat : (stRoute.systemFarePerSeat || 2500))?.toLocaleString()} / kiti
                                    </span>
                                  </div>
                                  <div className="text-[9.5px] text-amber-800 font-bold bg-amber-50 border border-amber-200 p-1.5 rounded-lg flex items-center gap-1">
                                    <span>⏰</span>
                                    <span>{stRoute.departureTimeText || '⚡ Huondoka likijaa tu'}</span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPickup(stRoute.standLocation.name);
                                      setPickupPos([stRoute.standLocation.lat, stRoute.standLocation.lng]);
                                      setDestination(stRoute.destination.name);
                                      setDestPos([stRoute.destination.lat, stRoute.destination.lng]);
                                      setIsDestinationConfirmed(true);
                                      setShareMode('share');
                                      setPapoShareSubOption('stendi');
                                      setSelectedMapStandRoute(null);
                                      setStep('map');
                                      toast.success(`Umechagua kujiunga na gari la ${stRoute.driverName} kuelekea ${stRoute.destination.name}`);
                                    }}
                                    className="w-full mt-1.5 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-[10.5px] font-black uppercase tracking-wider text-center shadow-md cursor-pointer transition-all active:scale-95"
                                  >
                                    CHAGUA SAFARI HII ➔
                                  </button>
                                </div>
                              </Popup>
                            </Marker>
                          );
                        });
                    })()}

                    {/* Active PapoShare Stendi Trip Route & Live Driver / Stop Markers */}
                    {activeStandTrip && activeStandTrip.route.status !== 'completed' && activeStandTrip.passenger?.status !== 'completed' && activeStandTrip.passenger?.status !== 'dropped_off' && (() => {
                      const r = activeStandTrip.route;
                      const p = activeStandTrip.passenger;
                      const driverLat = standDriverLivePos?.lat ?? r.driverLocation?.lat ?? r.standLocation.lat;
                      const driverLng = standDriverLivePos?.lng ?? r.driverLocation?.lng ?? r.standLocation.lng;
                      const heading = standDriverLivePos?.heading ?? r.driverLocation?.heading ?? 0;

                      const driverPosObj = (standDriverLivePos && typeof standDriverLivePos.lat === 'number')
                        ? { lat: standDriverLivePos.lat, lng: standDriverLivePos.lng }
                        : (r.driverLocation ? { lat: r.driverLocation.lat, lng: r.driverLocation.lng } : null);

                      const isTripStarted = r.status === 'started';
                      const slicedStandRoute = (isTripStarted && driverPosObj && standTripRouteCoords && standTripRouteCoords.length > 1)
                        ? sliceRouteFromCurrentPos(standTripRouteCoords, driverPosObj)
                        : standTripRouteCoords;

                      return (
                        <React.Fragment key={`active-stendi-tracking-${r.id}`}>
                          {/* Planned trip underlay (subtle road line showing original route path) */}
                          {isTripStarted && standTripRouteCoords && standTripRouteCoords.length > 1 && (
                            <Polyline
                              positions={standTripRouteCoords}
                              pathOptions={{
                                color: theme === 'dark' ? '#334155' : '#94a3b8',
                                weight: 5,
                                opacity: 0.35,
                                lineCap: 'round',
                                lineJoin: 'round'
                              }}
                            />
                          )}

                          {/* Dynamic Active Animated Route (Starts from Driver and stretches forward to Dropoff) */}
                          {slicedStandRoute && slicedStandRoute.length > 1 && (
                            <AnimatedRoute
                              positions={slicedStandRoute}
                              color="#10B981"
                            />
                          )}

                          {/* Driver Vehicle Marker (Smooth 60fps single vehicle on map) */}
                          <SmoothDriverMarker
                            position={[driverLat, driverLng]}
                            heading={heading}
                            vehicleType={r.vehicleType}
                            driverId={`stendi-${r.driverId}`}
                            customVehicle={config?.vehicles?.[r.vehicleType]}
                            theme={theme === "dark" ? "dark" : "light"}
                            isAssignedDriver={true}
                          />

                          {/* Pickup Location Marker (Clean, compact pin) */}
                          {p && p.pickupLat && p.pickupLng && (
                            <Marker
                              position={[p.pickupLat, p.pickupLng]}
                              icon={L.divIcon({
                                className: 'active-stand-pickup-pin',
                                html: `
                                  <div style="transform: translate(-50%, -100%); display: flex; flex-direction: column; align-items: center; pointer-events: none;">
                                    <div style="background: #059669; color: white; padding: 2.5px 8px; border-radius: 9999px; font-size: 10px; font-weight: 900; box-shadow: 0 2px 8px rgba(0,0,0,0.3); border: 1.5px solid white; white-space: nowrap;">
                                      📍 Kupandia
                                    </div>
                                    <div style="width: 8px; height: 8px; background: #059669; border: 1.5px solid white; border-radius: 50%; margin-top: 2px;"></div>
                                  </div>
                                `,
                                iconSize: [0, 0]
                              })}
                            />
                          )}

                          {/* Dropoff Location Marker (Clean, compact pin with Sequence order) */}
                          {p && p.dropoffLat && p.dropoffLng && (
                            <Marker
                              position={[p.dropoffLat, p.dropoffLng]}
                              icon={L.divIcon({
                                className: 'active-stand-dropoff-pin',
                                html: `
                                  <div style="transform: translate(-50%, -100%); display: flex; flex-direction: column; align-items: center; pointer-events: none;">
                                    <div style="background: #dc2626; color: white; padding: 2.5px 8px; border-radius: 9999px; font-size: 10px; font-weight: 900; box-shadow: 0 2px 8px rgba(0,0,0,0.3); border: 1.5px solid white; white-space: nowrap; display: flex; align-items: center; gap: 3px;">
                                      <span>🏁 Kituo Chako</span>
                                      <span style="background: rgba(255,255,255,0.25); padding: 0 4px; border-radius: 4px; font-size: 9px;">Kushukia</span>
                                    </div>
                                    <div style="width: 8px; height: 8px; background: #dc2626; border: 1.5px solid white; border-radius: 50%; margin-top: 2px;"></div>
                                  </div>
                                `,
                                iconSize: [0, 0]
                              })}
                            />
                          )}

                          {/* Other passengers' dropoffs on the route if multiple passengers exist */}
                          {r.passengers && r.passengers.length > 1 && r.passengers
                            .filter((otherP: any) => otherP.passengerId !== p?.passengerId && (otherP.status === 'booked' || otherP.status === 'boarded') && otherP.dropoffLat && otherP.dropoffLng)
                            .map((otherP: any) => (
                              <Marker
                                key={`stand-other-dropoff-${otherP.passengerId}`}
                                position={[otherP.dropoffLat, otherP.dropoffLng]}
                                icon={L.divIcon({
                                  className: 'active-stand-other-dropoff-pin',
                                  html: `
                                    <div style="transform: translate(-50%, -100%); display: flex; flex-direction: column; align-items: center; pointer-events: none;">
                                      <div style="background: #475569; color: white; padding: 2px 6px; border-radius: 9999px; font-size: 9px; font-weight: 800; box-shadow: 0 2px 6px rgba(0,0,0,0.25); border: 1px solid white; white-space: nowrap; display: flex; align-items: center; gap: 2px;">
                                        <span>📍 Kituo cha Abiria</span>
                                      </div>
                                      <div style="width: 6px; height: 6px; background: #475569; border: 1px solid white; border-radius: 50%; margin-top: 1px;"></div>
                                    </div>
                                  `,
                                  iconSize: [0, 0]
                                })}
                              />
                            ))
                          }
                        </React.Fragment>
                      );
                    })()}

                    {activeRide ? (
                      (() => {
                        const hasRealTripRoute = realTripRoute && realTripRoute.length > 0;
                        const hasFullRoute = activeRide.routeCoords && activeRide.routeCoords.length > 2;
                        const fullTripRoute = hasRealTripRoute
                          ? realTripRoute
                          : (hasFullRoute 
                              ? getNormalizedCoords(activeRide.routeCoords)
                              : generateSimulatedRoads(pickupPos, destPos));

                        const driverPosObj = driverLivePos || (activeRide.driverLocation ? { lat: activeRide.driverLocation.lat, lng: activeRide.driverLocation.lng } : null);

                        if (activeRide.status === "on_trip") {
                          const slicedTripRoute = sliceRouteFromCurrentPos(fullTripRoute, driverPosObj);
                          return (
                            <>
                              {/* Planned trip underlay */}
                              <Polyline
                                positions={fullTripRoute}
                                pathOptions={{
                                  color: theme === 'dark' ? '#334155' : '#94a3b8',
                                  weight: 6,
                                  opacity: 0.5,
                                  lineCap: 'round',
                                  lineJoin: 'round'
                                }}
                              />
                              {/* Remaining trip path */}
                              {slicedTripRoute.length > 1 && (
                                <AnimatedRoute
                                  positions={slicedTripRoute}
                                  color="#00E5FF"
                                />
                              )}
                            </>
                          );
                        }

                        if (["accepted", "driver_arriving"].includes(activeRide.status)) {
                          if (driverApproachRouteRef.current.length === 0 && driverPosObj) {
                            const roads = generateSimulatedRoads(
                              [driverPosObj.lat, driverPosObj.lng],
                              [activeRide.pickup.lat, activeRide.pickup.lng]
                            );
                            driverApproachRouteRef.current = roads;
                            if (approachRoute.length === 0) {
                              setApproachRoute(roads);
                            }
                          }
                          const slicedApproachRoute = sliceRouteFromCurrentPos(
                            approachRoute.length > 0 ? approachRoute : driverApproachRouteRef.current,
                            driverPosObj
                          );

                          // Prefer actual fetched street-following coordinates from driverRouteCoords if loaded
                          const activeApproachPath = (driverRouteCoords && driverRouteCoords.length > 1)
                            ? driverRouteCoords
                            : slicedApproachRoute;

                          return (
                            <>
                              {/* Planned trip path is shown underlay since we haven't started yet */}
                              <Polyline
                                positions={fullTripRoute}
                                pathOptions={{
                                  color: theme === 'dark' ? '#334155' : '#cbd5e1',
                                  weight: 5,
                                  opacity: 0.4,
                                  dashArray: '8, 8',
                                  lineCap: 'round',
                                  lineJoin: 'round'
                                }}
                              />
                              {/* Active driver approach route */}
                              {activeApproachPath.length > 1 && (
                                <AnimatedRoute
                                  positions={activeApproachPath}
                                  color="#00E5A0"
                                />
                              )}
                            </>
                          );
                        }

                        // For driver_arrived or other active steps, show the full upcoming trip route animated
                        return (
                          <AnimatedRoute
                            positions={fullTripRoute}
                            color="#00E5FF"
                          />
                        );
                      })()
                    ) : (
                      !activeStandTrip && isDestinationConfirmed && destination && (
                        routeCoords && routeCoords.length > 1 ? (
                          <AnimatedRoute positions={routeCoords} color="#00E5A0" />
                        ) : (
                          pickupPos && destPos && (
                            <AnimatedRoute positions={generateSimulatedRoads(pickupPos, destPos)} color="#00E5A0" />
                          )
                        )
                      )
                    )}

                    {/* Render Geofence Boundary Layer for Selected City */}
                    {(() => {
                      const rules = getPricingRules();
                      const cityData = rules[selectedCity] || rules["Dar es Salaam"];
                      if (!cityData || cityData.geofenceActive !== true) return null;

                      const type = cityData.geofenceType || 'circle';

                      if (type === 'circle') {
                        const gfCenterObj = cityData.geofenceCenter || { lat: cityData.lat, lng: cityData.lng };
                        const fallbacks = CITY_FALLBACK_COORDINATES[selectedCity] || CITY_FALLBACK_COORDINATES["Dar es Salaam"];
                        const gfCenterLat = gfCenterObj.lat || cityData.lat || fallbacks.lat;
                        const gfCenterLng = gfCenterObj.lng || cityData.lng || fallbacks.lng;
                        const gfCenter: [number, number] = [gfCenterLat, gfCenterLng];
                        const gfRadius = cityData.geofenceRadius || 15000;
                        if (isNaN(gfCenterLat) || isNaN(gfCenterLng)) return null;
                        return (
                          <Circle
                            center={gfCenter}
                            radius={gfRadius}
                            pathOptions={{
                              color: '#F97316',
                              fillColor: '#F97316',
                              fillOpacity: 0.1,
                              weight: 1.5,
                              dashArray: '4, 4'
                            }}
                          />
                        );
                      } else if (type === 'polygon') {
                        const polyPts = normalizeLatLngList(cityData.geofencePolygon);
                        if (polyPts.length >= 3) {
                          return (
                            <Polygon
                              positions={polyPts}
                              pathOptions={{
                                color: '#F97316',
                                fillColor: '#F97316',
                                fillOpacity: 0.1,
                                weight: 2
                              }}
                            />
                          );
                        }
                      }
                      return null;
                    })()}

                  </MapContainer>

                  {/* Floating Guide Banner for Picking Stop on Map */}
                  <AnimatePresence>
                    {settingMode === "stop" && (
                      <motion.div
                        initial={{ opacity: 0, y: -20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -20 }}
                        className="absolute top-20 left-4 right-16 z-[9999] bg-indigo-600/95 text-white p-3 rounded-2xl shadow-2xl border border-indigo-400/40 backdrop-blur-md flex items-center justify-between pointer-events-auto"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 pr-2">
                          <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                            <MapPin className="w-4 h-4 text-amber-300 animate-bounce" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-black uppercase tracking-tight truncate">Chagua Kituo Kwenye Ramani</p>
                            <p className="text-[10px] text-indigo-100 font-medium truncate">Gusa eneo kwenye ramani kuweka Kituo #{extraStops.length + 1}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSettingMode("pickup");
                            setIsMapFullscreen(false);
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-white text-[10px] font-black uppercase shrink-0"
                        >
                          Ghairi
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Floating Auto-Follow Re-Center Button when user pans away from moving driver */}
                  <AnimatePresence>
                    {!autoFollow && ["arriving", "on_trip", "driver_arrived", "found", "driver_arriving"].includes(step) && (
                      <motion.button
                        key="recenter-driver-floating-btn"
                        initial={{ scale: 0.8, opacity: 0, y: 20 }}
                        animate={{ scale: 1, opacity: 1, y: 0 }}
                        exit={{ scale: 0.8, opacity: 0, y: 20 }}
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.92 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setAutoFollow(true);
                          setMapRefitTrigger(Date.now());
                          toast.info("Unamfuatilia dereva sasa (Auto-Follow Imewashwa)", { duration: 2000 });
                        }}
                        className="absolute bottom-80 sm:bottom-96 right-4 sm:right-6 z-[45] flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs shadow-2xl border border-emerald-400/40 cursor-pointer backdrop-blur-md transition-all active:shadow-inner"
                      >
                        <div className="relative flex items-center justify-center w-5 h-5">
                          <span className="absolute w-full h-full rounded-full bg-white/40 animate-ping pointer-events-none" />
                          <Navigation2 className="w-4 h-4 text-white rotate-45" />
                        </div>
                        <span className="tracking-tight uppercase font-black text-[11px]">Fuatilia Dereva</span>
                      </motion.button>
                    )}
                  </AnimatePresence>

                  {/* Floating Map Controls Stack: Compass Button & GPS Recenter Button */}
                  {["map", "home", "searching", "found", "arriving", "on_trip", "driver_arriving", "driver_arrived"].includes(step) && !isSpectator && (
                    <div
                      className={`fixed sm:absolute z-[99999] flex flex-col gap-3 items-center pointer-events-auto transition-all duration-300 right-4 sm:right-6 ${
                        ["arriving", "on_trip", "found", "driver_arriving", "driver_arrived"].includes(step)
                          ? 'bottom-[310px] sm:bottom-[330px]'
                          : (isMinimized || isMapFullscreen)
                            ? (!(isDestinationConfirmed && destination) ? 'bottom-[195px] sm:bottom-[205px]' : 'bottom-[110px] sm:bottom-[120px]')
                            : (isDestinationConfirmed && destination ? 'bottom-[440px] sm:bottom-[460px]' : 'bottom-[450px] sm:bottom-[470px]')
                      }`}
                    >
                      {/* 1. Dynamic Compass Needle Button (True North Indicator + Heading-Up Toggle) */}
                      <motion.button
                        key="floating-compass-heading-btn"
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        whileHover={{ scale: 1.08 }}
                        whileTap={{ scale: 0.92 }}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (typeof DeviceOrientationEvent !== 'undefined' && typeof (DeviceOrientationEvent as any).requestPermission === 'function') {
                            (DeviceOrientationEvent as any).requestPermission().then((res: string) => {
                              if (res === 'granted') setCompassPermissionGranted(true);
                            }).catch(() => {});
                          }
                          const next = !isHeadingUp;
                          setIsHeadingUp(next);
                          if (next) {
                            toast.success("🧭 Mwelekeo wa Simu (Compass / Heading-Up) Umewashwa!", { duration: 2500 });
                          } else {
                            toast.info("🧭 Ramani imelenga Kaskazini (North-Up)", { duration: 2000 });
                          }
                        }}
                        className={`w-12 h-12 rounded-full flex items-center justify-center shadow-2xl border cursor-pointer transition-all duration-300 group ${
                          isHeadingUp
                            ? 'bg-emerald-600/95 text-white border-emerald-400 shadow-emerald-950/40 ring-2 ring-emerald-400/40'
                            : (theme === 'dark' 
                                ? 'bg-[#161622]/95 border-neutral-700 text-white hover:bg-neutral-800 shadow-black/60' 
                                : 'bg-white/95 border-neutral-200/90 text-neutral-800 hover:bg-neutral-50 shadow-neutral-900/20')
                        }`}
                        title={isHeadingUp ? "Mwelekeo wa Simu / Safari (Heading-Up) - Gusa kubadili Kaskazini (North-Up)" : "Lenga Kaskazini (North-Up) - Gusa kufuata Mwelekeo wa Simu"}
                      >
                        <div 
                          style={{ transform: `rotate(${isHeadingUp ? manualRotation : (phoneHeading !== null ? -phoneHeading : 0)}deg)` }}
                          className="relative w-7 h-7 flex items-center justify-center transition-transform duration-200 ease-out pointer-events-none"
                        >
                          {/* Red needle pointing North */}
                          <div className="absolute top-0 w-0 h-0 border-l-[3.5px] border-l-transparent border-r-[3.5px] border-r-transparent border-b-[10px] border-b-rose-500 filter drop-shadow-[0_1px_1px_rgba(0,0,0,0.4)]" />
                          {/* Center pivot dot */}
                          <div className="w-1.5 h-1.5 rounded-full bg-neutral-900 border border-white z-10" />
                          {/* White / Gray needle pointing South */}
                          <div className="absolute bottom-0 w-0 h-0 border-l-[3.5px] border-l-transparent border-r-[3.5px] border-r-transparent border-t-[10px] border-t-neutral-300 filter drop-shadow-[0_1px_1px_rgba(0,0,0,0.3)]" />
                        </div>
                      </motion.button>

                      {/* 2. Floating GPS Reticle Locate-Me / Recenter Button */}
                      <motion.button
                        key="floating-gps-reticle-btn"
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        whileHover={{ scale: 1.08 }}
                        whileTap={{ scale: 0.92 }}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsAutoLocated(true);
                          setAutoFollow(true);
                          setMapRefitTrigger(Date.now());
                          if (["arriving", "on_trip", "found", "driver_arriving", "driver_arrived"].includes(step)) {
                            toast.success("Ramani imelenga usafiri wako! 🚗", { duration: 2000 });
                          } else {
                            handleCurrentLocation(false);
                            toast.success("Eneo lako limerejeshwa (GPS Recenter) 📍", { duration: 2000 });
                          }
                        }}
                        className={`w-12 h-12 rounded-full flex items-center justify-center shadow-2xl border cursor-pointer transition-all duration-300 group ${
                          theme === 'dark' 
                            ? 'bg-[#161622]/95 border-neutral-700 text-white hover:bg-neutral-800 shadow-black/60' 
                            : 'bg-white/95 border-neutral-200/90 text-neutral-800 hover:bg-neutral-50 shadow-neutral-900/20'
                        }`}
                        title="Weka ramani mahali nilipo / Lenga usafiri"
                      >
                        <div className="relative flex items-center justify-center">
                          <span className="absolute w-7 h-7 rounded-full bg-emerald-500/25 animate-ping group-active:scale-150 transition-transform pointer-events-none" />
                          <LocateReticleIcon className="w-6 h-6 text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform" />
                        </div>
                      </motion.button>
                    </div>
                  )}
                </div>
              </motion.div>
            )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {step === "home" && !isRestoring && (
            <motion.div
              key="home"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="flex-1 flex flex-col px-6 pt-12 pb-24 space-y-8 overflow-y-auto no-scrollbar w-full max-w-md mx-auto"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => navigate("/")}
                    className={`w-12 h-12 rounded-2xl border flex items-center justify-center shadow-md active:scale-95 transition-all text-[#ff6b35] hover:text-[#ff8552] ${theme === 'dark' ? 'bg-[#111118] border-neutral-800' : 'bg-white border-neutral-200/80 hover:border-neutral-300'}`}
                    title="Rudi Nyumbani (Home)"
                  >
                    <Home className="w-5 h-5" />
                  </button>
                  <div>
                    <h1 className={`text-2xl font-black italic tracking-tighter leading-tight ${theme === 'dark' ? 'text-white' : 'text-neutral-900'}`}>
                      TEKSI-PAPA 🚕
                    </h1>
                    <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-widest leading-none mt-0.5">
                      Usafiri wa haraka na uhakika
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowSavedAddressesModal(true)}
                    className={`h-11 px-3 rounded-2xl border flex items-center gap-1.5 shadow-md active:scale-95 transition-all text-xs font-black ${
                      theme === 'dark' 
                        ? 'bg-[#111118] border-neutral-800 text-neutral-200 hover:border-indigo-500/50' 
                        : 'bg-white border-neutral-200/80 text-neutral-800 hover:border-indigo-400'
                    }`}
                    title="Maeneo Yangu Yaliyohifadhiwa"
                  >
                    <MapPin className="w-4 h-4 text-indigo-500" />
                    <span className="hidden sm:inline">Maeneo</span>
                    {savedAddressesList.length > 0 && (
                      <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[10px] font-black flex items-center justify-center">
                        {savedAddressesList.length}
                      </span>
                    )}
                  </button>

                  <button
                    onClick={() => setShowFavoriteDriversModal(true)}
                    className={`h-11 px-3 rounded-2xl border flex items-center gap-1.5 shadow-md active:scale-95 transition-all text-xs font-black ${
                      theme === 'dark' 
                        ? 'bg-[#111118] border-neutral-800 text-neutral-200 hover:border-rose-500/50' 
                        : 'bg-white border-neutral-200/80 text-neutral-800 hover:border-rose-400'
                    }`}
                    title="Madereva Ninaowapenda"
                  >
                    <Heart className="w-4 h-4 fill-rose-500 text-rose-500" />
                    <span className="hidden sm:inline">Madereva</span>
                    {favoriteDriversList.length > 0 && (
                      <span className="w-5 h-5 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center">
                        {favoriteDriversList.length}
                      </span>
                    )}
                  </button>

                  <button
                    onClick={() => navigate("/taxi/history")}
                    className={`w-11 h-11 rounded-2xl border flex items-center justify-center shadow-md active:scale-95 transition-all ${theme === 'dark' ? 'bg-[#111118] border-neutral-800 text-neutral-300 hover:bg-neutral-900/60' : 'bg-white border-neutral-200/80 text-neutral-800 hover:bg-neutral-50'}`}
                    title="Historia ya Safari"
                  >
                    <Clock size={18} />
                  </button>
                </div>
              </div>

              <div className={`border rounded-[32px] p-6 shadow-xl space-y-5 ${theme === 'dark' ? 'bg-[#111118] border-neutral-800' : 'bg-white border-neutral-200/80'}`}>
                <div className="space-y-4">
                  <div
                    className={`rounded-2xl border p-4 flex items-center gap-3.5 cursor-pointer active:scale-[0.98] transition-transform ${theme === 'dark' ? 'bg-neutral-900/40 hover:bg-neutral-900 border-neutral-800/80' : 'bg-neutral-50/80 hover:bg-neutral-100/40 border-neutral-200/60'}`}
                    onClick={() => {
                      console.log("Manual pickup click");
                      setSettingMode("pickup");
                      setStep("map");
                    }}
                  >
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-600">
                      <MapPin className="w-5 h-5" />
                    </div>
                    <div className="flex-1 overflow-hidden">
                      <p className="text-[9px] font-black text-neutral-400 uppercase tracking-wider mb-0.5">
                        {t('from_label')}
                      </p>
                      <p className={`text-sm font-bold truncate ${theme === 'dark' ? 'text-neutral-200' : 'text-neutral-800'}`}>
                        {pickup}
                      </p>
                    </div>
                  </div>
                  <div
                    className={`rounded-2xl border p-4 flex items-center gap-3.5 cursor-pointer active:scale-[0.98] transition-transform ${theme === 'dark' ? 'bg-neutral-900/40 hover:bg-neutral-900 border-neutral-800/80' : 'bg-neutral-50/80 hover:bg-neutral-100/40 border-neutral-200/60'}`}
                    onClick={() => {
                      console.log("Manual dest click");
                      setSettingMode("destination");
                      setStep("map");
                    }}
                  >
                    <div className="w-9 h-9 rounded-xl bg-indigo-500/10 flex items-center justify-center text-indigo-600">
                      <Search className="w-5 h-5" />
                    </div>
                    <div className="flex-1 overflow-hidden">
                      <p className="text-[9px] font-black text-neutral-400 uppercase tracking-wider mb-0.5">
                        {t('where_to_go')}
                      </p>
                      <p
                        className={`text-sm font-bold truncate ${isDestinationConfirmed && destination ? (theme === 'dark' ? 'text-neutral-200' : 'text-neutral-800') : (theme === 'dark' ? 'text-neutral-600' : 'text-neutral-400')}`}
                      >
                        {(isDestinationConfirmed && destination) || t('type_destination_placeholder')}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Quick Saved Addresses Bar */}
                <div className="space-y-2 pt-1 border-t border-neutral-150 dark:border-neutral-800/80">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 flex items-center gap-1">
                      <Bookmark className="w-3 h-3 text-indigo-500" />
                      Maeneo Yangu ya Haraka
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowSavedAddressesModal(true)}
                      className="text-[10.5px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      {savedAddressesList.length === 0 ? '+ Hifadhi Eneo' : 'Tazama Yote'}
                    </button>
                  </div>
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                    {savedAddressesList.slice(0, 4).map((addr) => (
                      <button
                        key={addr.id}
                        type="button"
                        onClick={() => handleSelectSavedAddress(addr.address, addr.lat && addr.lng ? { lat: addr.lat, lng: addr.lng } : undefined, 'destination')}
                        className={`px-3 py-2 rounded-xl border flex items-center gap-1.5 text-xs font-bold shrink-0 active:scale-95 transition-all ${
                          theme === 'dark' 
                            ? 'bg-neutral-900/80 border-neutral-800 text-neutral-200 hover:border-indigo-500' 
                            : 'bg-neutral-50 border-neutral-200 text-neutral-800 hover:border-indigo-400 shadow-2xs'
                        }`}
                      >
                        <span>{addr.category === 'home' ? '🏠' : addr.category === 'work' ? '🏢' : '📍'}</span>
                        <span className="truncate max-w-[120px]">{addr.label}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setShowSavedAddressesModal(true)}
                      className="px-3 py-2 rounded-xl border-2 border-dashed border-indigo-500/30 text-indigo-600 dark:text-indigo-400 text-xs font-bold shrink-0 hover:border-indigo-500 flex items-center gap-1 transition-colors"
                    >
                      + Ongeza Eneo
                    </button>
                  </div>
                </div>

                <button
                  onClick={() => {
                    console.log("Order now click");
                    setSettingMode("destination");
                    setStep("map");
                  }}
                  className="w-full h-14 bg-indigo-600 hover:bg-indigo-700 text-white rounded-[50px] font-black tracking-[0.2em] text-xs shadow-lg active:scale-95 transition-all"
                >
                  {t('book_ride').toUpperCase()}
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/service/fundi?cat=auto_breakdown')}
                  className={`w-full py-2.5 px-3 rounded-2xl border flex items-center justify-between text-left transition-all active:scale-[0.98] ${
                    theme === 'dark'
                      ? 'bg-rose-950/20 border-rose-900/40 text-rose-300 hover:bg-rose-950/40'
                      : 'bg-rose-50/70 border-rose-200/80 text-rose-700 hover:bg-rose-100/70'
                  }`}
                >
                  <span className="text-[11px] font-bold">
                    ⛽ Gari limekwama njiani? Omba Mafuta au Fundi (PapoFix)
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </button>
              </div>

              {/* Favorite Driver Feature Card */}
              {favoriteDriversList.length > 0 ? (
                <div className={`p-4 rounded-3xl border shadow-md space-y-2.5 ${
                  theme === 'dark' ? 'bg-[#141420] border-neutral-800' : 'bg-gradient-to-r from-rose-50/70 to-neutral-50 border-rose-100'
                }`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400 text-xs font-black uppercase tracking-wider">
                      <Heart className="w-3.5 h-3.5 fill-rose-500" />
                      Dereva Wangu Ninayempenda
                    </div>
                    <button
                      onClick={() => setShowFavoriteDriversModal(true)}
                      className="text-[10px] font-bold text-neutral-400 hover:text-neutral-200"
                    >
                      Tazama Wote ({favoriteDriversList.length})
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-2xl bg-rose-500/10 text-rose-600 flex items-center justify-center font-black border border-rose-500/20 shrink-0">
                        {favoriteDriversList[0].vehicleType === 'bike' ? '🏍️' : favoriteDriversList[0].vehicleType === 'bajaj' ? '🛺' : '🚗'}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="text-xs font-black truncate">{favoriteDriversList[0].name}</h4>
                        <p className="text-[11px] text-neutral-500 font-mono truncate">{favoriteDriversList[0].vehiclePlate} • ⭐ {favoriteDriversList[0].rating?.toFixed(1) || '5.0'}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => handleSelectDriverForBooking(favoriteDriversList[0])}
                      className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black uppercase tracking-wider active:scale-95 transition-all shrink-0 shadow-xs"
                    >
                      Agiza Naye
                    </button>
                  </div>
                </div>
              ) : (
                <div 
                  onClick={() => setShowFavoriteDriversModal(true)}
                  className={`p-4 rounded-3xl border border-dashed cursor-pointer hover:shadow-md transition-all flex items-center justify-between gap-3 ${
                    theme === 'dark' ? 'bg-neutral-900/40 border-neutral-800 hover:border-rose-500/40' : 'bg-rose-50/40 border-rose-200/80 hover:border-rose-400'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center border border-rose-500/20">
                      <Heart className="w-5 h-5 fill-rose-500" />
                    </div>
                    <div>
                      <h4 className="text-xs font-black">Madereva Ninaowapenda</h4>
                      <p className="text-[10.5px] text-neutral-400">Hifadhi madereva unaowaamini kwa safari za kipaumbele</p>
                    </div>
                  </div>
                  <span className="text-xs font-black text-rose-500 underline shrink-0">+ Ongeza</span>
                </div>
              )}
            </motion.div>
          )}

          {/* Active PapoShare Stendi Live Tracker Screen */}
          {activeStandTrip && !isSpectator && (
            <div className="absolute bottom-6 left-4 right-4 z-[10000] pointer-events-none flex justify-center">
              <PapoShareStendiLiveTracker
                route={activeStandTrip.route}
                passenger={activeStandTrip.passenger}
                liveDriverPos={standDriverLivePos}
                onCenterMap={() => setRecenterStandTrigger((prev) => prev + 1)}
                onCancelBooking={() => {
                  try {
                    localStorage.removeItem('papo_active_stand_trip');
                  } catch {}
                  setActiveStandTrip(null);
                  toast.info("Booking ya stendi imeghairiwa.");
                }}
                onCloseOrFinish={() => {
                  dismissActiveStandTrip(activeStandTrip.route.id);
                  setActiveStandTrip(null);
                  toast.success("🏁 Umeshushwa salama na dereva! Safari ya PapoShare Stendi imekamilika. Karibu tena!");
                }}
                onViewHistory={() => {
                  dismissActiveStandTrip(activeStandTrip.route.id);
                  setActiveStandTrip(null);
                  navigate("/taxi/history");
                }}
                theme={theme === 'dark' ? 'dark' : 'light'}
              />
            </div>
          )}

          {step === "map" && !isSpectator && !activeStandTrip && (
            <motion.div
              key="map-ui"
              initial={{ y: "100%", opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ type: "spring", damping: 25, stiffness: 180 }}
              onClick={() => {
                if (isMinimized || isMapFullscreen) {
                  setIsMapFullscreen(false);
                  setIsMinimized(false);
                  setSettingMode("destination");
                }
              }}
              className={`absolute z-[9999] transition-all duration-300 ${
                isMinimized || isMapFullscreen
                  ? "bottom-6 left-3.5 right-3.5 mx-auto max-w-[390px] sm:max-w-[420px] pointer-events-auto flex flex-col gap-2.5"
                  : `bottom-0 left-0 right-0 rounded-t-[28px] border-t shadow-[0_-12px_48px_rgba(0,0,0,0.18)] max-h-[78dvh] overflow-y-auto no-scrollbar p-3.5 sm:p-4 pb-7 space-y-2.5 ${
                      theme === 'dark' ? 'bg-[#111118]/95 backdrop-blur-md border-neutral-800' : 'bg-white/95 backdrop-blur-md border-neutral-200/90'
                    }`
              }`}
            >
              {!isMinimized && !isMapFullscreen && (
                <div
                  className="w-full flex flex-col items-center justify-center cursor-pointer group relative -mt-1 mb-2"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMinimized(true);
                  }}
                >
                  <div
                    className={`w-10 h-1 rounded-full transition-all duration-300 shadow-sm ${
                      theme === 'dark' ? 'bg-neutral-800 group-hover:bg-neutral-700' : 'bg-neutral-200 group-hover:bg-neutral-300'
                    }`}
                  />
                </div>
              )}

              {!isMinimized && !isMapFullscreen && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <button
                      onClick={() => {
                        console.log("Back to home click");
                        setStep("home");
                      }}
                      className={`flex items-center gap-2 px-4 py-2 rounded-2xl border transition-all text-[11px] font-black tracking-wider uppercase ${theme === 'dark' ? 'bg-neutral-900 hover:bg-neutral-800 border-neutral-800 text-neutral-400 hover:text-neutral-200' : 'bg-neutral-100 hover:bg-neutral-200 border-neutral-200/40 text-neutral-600 hover:text-neutral-800'}`}
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      {t('back_to_home').toUpperCase()}
                    </button>
                    <span className="text-[9px] font-black text-neutral-400 uppercase tracking-[0.2em] italic">
                      {t('select_location')}
                    </span>
                  </div>

                  <div className={`border rounded-2xl p-3 sm:p-3.5 relative shadow-sm transition-all duration-300 ${theme === 'dark' ? 'bg-[#111118]/95 border-neutral-800' : 'bg-white border-neutral-200/80'}`}>
                    <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-emerald-500 via-indigo-500 to-[#7F77DD] rounded-t-2xl opacity-90" />
                    <div className="space-y-2">
                      {/* Destination Input (Top) */}
                      <div 
                        className={`flex items-center gap-2.5 bg-neutral-50/70 dark:bg-neutral-900/60 border p-2.5 rounded-xl cursor-pointer group transition-all duration-300 shadow-inner ${
                          settingMode === "destination" 
                            ? "border-orange-500/60 bg-white dark:bg-neutral-900 ring-1 ring-orange-500/20" 
                            : "border-neutral-100 dark:border-neutral-850"
                        }`}
                        onClick={() => setSettingMode("destination")}
                      >
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center transition-all duration-300 shrink-0 ${settingMode === "destination" ? "bg-orange-600 text-white shadow-md shadow-orange-500/20" : (theme === 'dark' ? "bg-neutral-800 text-neutral-400 group-hover:text-neutral-200" : "bg-neutral-200/60 text-neutral-500 group-hover:text-neutral-700")}`}
                        >
                          <Search className="w-3.5 h-3.5" />
                        </div>
                        <div className="flex-1 overflow-hidden">
                          <p className="text-[8.5px] font-black uppercase tracking-[0.15em] text-orange-600 dark:text-orange-400 mb-1">
                            UNAKWENDA WAPI? (HATIMA)
                          </p>
                          <input
                            type="text"
                            value={destination}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDestination(val);
                              setIsDestinationConfirmed(false);
                              setSettingMode("destination");
                              geocodeAddress(val);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && suggestions.length > 0) {
                                e.preventDefault();
                                selectSuggestion(suggestions[0]);
                              }
                            }}
                            onFocus={() => setSettingMode("destination")}
                            className={`w-full bg-transparent text-[13px] font-black border-none outline-none p-0 focus:ring-0 leading-tight ${theme === 'dark' ? 'text-neutral-100 placeholder:text-neutral-700' : 'text-neutral-850 placeholder:text-neutral-400'}`}
                            placeholder="Andika hapa unapokwenda..."
                          />
                        </div>
                        <div className="relative shrink-0 flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          {destination && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDestination("");
                                setIsDestinationConfirmed(false);
                                setSuggestions([]);
                                setSettingMode("destination");
                              }}
                              className="p-1.5 rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 transition-all"
                              title="Futa eneo la hatima"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSettingMode("destination");
                              setIsMapFullscreen(true);
                              toast.info("Gusa eneo lolote kwenye ramani kuchagua unakokwenda 📍");
                            }}
                            className={`px-2.5 py-1.5 flex items-center gap-1 rounded-xl border active:scale-90 transition-all shadow-sm ${theme === 'dark' ? 'bg-orange-950/50 border-orange-900/40 text-orange-400 hover:bg-orange-900/80 hover:text-orange-300' : 'bg-orange-50/80 border-orange-100 text-orange-600 hover:bg-orange-100/90 hover:text-orange-700'}`}
                            title="Chagua kwenye ramani"
                          >
                            <Map className="w-3.5 h-3.5" />
                            <span className="text-[10px] font-black">Ramani</span>
                          </button>
                        </div>
                      </div>

                      {/* Pickup Input (Bottom - Automatic GPS) - Inafichwa mteja akishachagua eneo anapokwenda (UNAKWENDA WAPI) */}
                      {!(isDestinationConfirmed && destination) && (
                        <div 
                          className={`flex items-center gap-3.5 bg-neutral-50/70 dark:bg-neutral-900/60 border p-3.5 rounded-2xl cursor-pointer group transition-all duration-300 shadow-inner ${
                            settingMode === "pickup" 
                              ? "border-emerald-500/60 bg-white dark:bg-neutral-900 ring-1 ring-emerald-500/20" 
                              : "border-neutral-100 dark:border-neutral-850"
                          }`}
                          onClick={() => setSettingMode("pickup")}
                        >
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-300 shrink-0 ${settingMode === "pickup" ? "bg-emerald-600 text-white shadow-lg shadow-emerald-500/20" : (theme === 'dark' ? "bg-neutral-850 text-emerald-400" : "bg-emerald-50 text-emerald-600")}`}
                          >
                            <MapPin className="w-4 h-4" />
                          </div>
                          <div className="flex-1 overflow-hidden">
                            <div className="flex items-center gap-1.5 mb-1">
                              <p className="text-[8.5px] font-black uppercase tracking-[0.15em] text-emerald-600 dark:text-emerald-400">
                                TAFUTA ENEO LAKO (KUCHUKULIWA)
                              </p>
                              {isAutoLocated && (
                                <span className="text-[7.5px] font-black uppercase px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                                  GPS Auto
                                </span>
                              )}
                            </div>
                            <input
                              type="text"
                              value={pickup}
                              onChange={(e) => {
                                setPickup(e.target.value);
                                setIsAutoLocated(false);
                                geocodeAddress(e.target.value);
                              }}
                              onFocus={() => setSettingMode("pickup")}
                              className={`w-full bg-transparent text-[13px] font-black border-none outline-none p-0 focus:ring-0 leading-tight ${theme === 'dark' ? 'text-neutral-100 placeholder:text-neutral-700' : 'text-neutral-850 placeholder:text-neutral-400'}`}
                              placeholder="Inatafuta eneo ulipo kiotomatiki... 📍"
                            />
                          </div>
                          <div className="relative shrink-0 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setIsAutoLocated(true);
                                setAutoFollow(true);
                                handleCurrentLocation(false);
                                toast.success("Eneo lako limetambuliwa kiotomatiki kwa GPS 📍");
                              }}
                              className={`w-10 h-10 flex items-center justify-center rounded-xl border active:scale-90 transition-all shadow-sm ${
                                isAutoLocated 
                                  ? "bg-emerald-500/20 text-emerald-500 border-emerald-500/30" 
                                  : (theme === 'dark' ? "bg-neutral-800 text-neutral-400 border-neutral-700" : "bg-neutral-100 text-neutral-600 border-neutral-200")
                              }`}
                              title="Tafuta upya eneo ulipo kwa GPS"
                            >
                              <Navigation2 className={`w-4 h-4 ${isAutoLocated ? "rotate-45" : ""}`} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {suggestions.length > 0 && (
                      <div className={`absolute left-0 right-0 top-full mt-2 z-[100] border shadow-2xl rounded-2xl overflow-hidden max-h-[300px] overflow-y-auto ${theme === 'dark' ? 'bg-[#111118] border-neutral-800 text-neutral-200' : 'bg-white border-neutral-200'}`}>
                        <div className={`px-4 py-2.5 border-b text-[9px] font-black uppercase tracking-wider ${theme === 'dark' ? 'bg-[#161622] border-neutral-850 text-neutral-400' : 'bg-neutral-50 border-neutral-100 text-neutral-500'}`}>
                          Maeneo Yaliyopatikana
                        </div>
                        {suggestions.map((s, i) => {
                          const displayName = s.display_name || "";
                          const parts = displayName.split(",");
                          const mainName = parts[0] || "Eneo Lisilojulikana";
                          const subName = parts.slice(1).join(",").trim() || "Chagua eneo hili";
                          
                          return (
                            <button
                              key={`suggest-${displayName}-${i}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                selectSuggestion(s);
                              }}
                              onMouseDown={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                              }}
                              className={`w-full text-left p-4 flex items-center gap-4 border-b last:border-0 group transition-all ${theme === 'dark' ? 'hover:bg-neutral-800/40 border-neutral-800' : 'hover:bg-neutral-50 active:bg-neutral-100 border-neutral-100'}`}
                            >
                              <div className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all ${theme === 'dark' ? 'bg-neutral-800 text-emerald-400 group-hover:bg-emerald-950/40' : 'bg-neutral-100 text-emerald-600 group-hover:bg-emerald-50'} group-hover:scale-105`}>
                                <MapPin className="w-4 h-4" />
                              </div>
                              <div className="flex-1 overflow-hidden">
                                <p className={`text-sm font-bold truncate group-hover:text-emerald-500 transition-colors ${theme === 'dark' ? 'text-neutral-200' : 'text-neutral-800'}`}>
                                  {mainName}
                                </p>
                                <p className={`text-[11px] truncate mt-0.5 ${theme === 'dark' ? 'text-neutral-400' : 'text-neutral-500'}`}>
                                  {subName}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Quick Bar: Saved Addresses & Favorite Drivers in Map view */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                    <button
                      type="button"
                      onClick={() => setShowSavedAddressesModal(true)}
                      className={`px-3 py-1.5 rounded-xl border flex items-center gap-1.5 text-[10.5px] font-black uppercase tracking-wider shrink-0 active:scale-95 transition-all ${
                        theme === 'dark' ? 'bg-indigo-950/40 border-indigo-800/60 text-indigo-300 hover:bg-indigo-900/50' : 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100'
                      }`}
                      title="Fungua Maeneo Yangu"
                    >
                      <MapPin className="w-3 h-3 text-indigo-500" />
                      <span>Maeneo Yangu ({savedAddressesList.length})</span>
                    </button>

                    {savedAddressesList.slice(0, 3).map((addr) => (
                      <button
                        key={addr.id}
                        type="button"
                        onClick={() => handleSelectSavedAddress(addr.address, addr.lat && addr.lng ? { lat: addr.lat, lng: addr.lng } : undefined, 'destination')}
                        className={`px-3 py-1.5 rounded-xl border flex items-center gap-1 text-[10.5px] font-bold shrink-0 active:scale-95 transition-all ${
                          destination === addr.address
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                            : (theme === 'dark' ? 'bg-neutral-900/80 border-neutral-800 text-neutral-300 hover:border-neutral-700' : 'bg-white border-neutral-200 text-neutral-700 hover:bg-neutral-50 shadow-2xs')
                        }`}
                      >
                        <span>{addr.category === 'home' ? '🏠' : addr.category === 'work' ? '🏢' : '📍'}</span>
                        <span className="truncate max-w-[100px]">{addr.label}</span>
                      </button>
                    ))}

                    <button
                      type="button"
                      onClick={() => setShowFavoriteDriversModal(true)}
                      className={`px-3 py-1.5 rounded-xl border flex items-center gap-1.5 text-[10.5px] font-black uppercase tracking-wider shrink-0 active:scale-95 transition-all ${
                        preferredDriver 
                          ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                          : (theme === 'dark' ? 'bg-rose-950/40 border-rose-800/60 text-rose-300 hover:bg-rose-900/50' : 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100')
                      }`}
                      title="Chagua Dereva Unayempenda"
                    >
                      <Heart className={`w-3 h-3 ${preferredDriver ? 'fill-white text-white' : 'fill-rose-500 text-rose-500'}`} />
                      <span>{preferredDriver ? `Dereva: ${preferredDriver.name}` : `Dereva Mpendwa (${favoriteDriversList.length})`}</span>
                    </button>
                  </div>

                  {/* Preferred Driver Active Banner if selected */}
                  {preferredDriver && (
                    <div className="w-full px-3.5 py-2 rounded-2xl bg-rose-500/10 dark:bg-rose-950/30 border border-rose-500/30 flex items-center justify-between text-rose-700 dark:text-rose-300 shadow-xs">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <Heart className="w-4 h-4 fill-rose-500 text-rose-500 shrink-0" />
                        <div className="text-xs truncate">
                          <span className="font-black">Safari na Dereva Mpendwa:</span> {preferredDriver.name} ({preferredDriver.vehiclePlate})
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPreferredDriver(null);
                          toast.info('Dereva mpendwa ameondolewa kwenye safari hii');
                        }}
                        className="text-[10.5px] font-black text-rose-600 dark:text-rose-400 hover:underline shrink-0 ml-2"
                      >
                        Ondoa
                      </button>
                    </div>
                  )}

                  {/* 36% OFF Promotion Applied Ribbon when destination is confirmed */}
                  {isDestinationConfirmed && destination && (
                    <div className="w-full px-3 py-1.5 rounded-xl bg-emerald-500/10 dark:bg-emerald-950/30 border border-emerald-500/25 flex items-center justify-between text-emerald-700 dark:text-emerald-300 shadow-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[8.5px] font-black bg-emerald-600 text-white px-1.5 py-0.5 rounded uppercase tracking-wider">
                          36% OFF
                        </span>
                        <span className="text-[11px] font-bold">
                          Promotion applied
                        </span>
                      </div>
                      <span className="text-[9.5px] font-extrabold text-emerald-600 dark:text-emerald-400">
                        Okoa hadi TZS 1,000
                      </span>
                    </div>
                  )}

                  {/* Promotional banners are hidden in the ride booking drawer to keep sheet compact and map visible */}
                  {null}

                  {isDestinationConfirmed && destination && (
                    <div className={`relative w-full py-0.5 transition-all duration-200 ${suggestions.length > 0 ? "pointer-events-none opacity-20 grayscale select-none" : ""}`}>
                      {/* Left Scroll Button */}
                      <button
                        type="button"
                        onClick={() => scrollVehicles('left')}
                        className="hidden sm:flex absolute left-0 top-1/2 -translate-y-1/2 -translate-x-3 z-30 w-6 h-6 rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 shadow-md items-center justify-center text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-all opacity-80 hover:opacity-100 hover:scale-110"
                        title="Scroll kushoto"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>

                      {/* Right Scroll Button */}
                      <button
                        type="button"
                        onClick={() => scrollVehicles('right')}
                        className="hidden sm:flex absolute right-0 top-1/2 -translate-y-1/2 translate-x-3 z-30 w-6 h-6 rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 shadow-md items-center justify-center text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-all opacity-80 hover:opacity-100 hover:scale-110"
                        title="Scroll kulia"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>

                      {/* Horizontal Single Row Scroll Container - Sleek & Compact */}
                      <div 
                        ref={vehicleScrollRef}
                        className="flex items-stretch gap-2 sm:gap-2.5 w-full overflow-x-auto pb-1 pt-0.5 px-0.5 scroll-smooth snap-x snap-mandatory scrollbar-none flex-nowrap"
                        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                      >
                        {rideOptions.map((ride) => {
                          const isSelected = selectedRide?.id === ride.id;
                          return (
                            <button
                              key={ride.id}
                              onClick={() => {
                                if (justSelectedRef.current) return;
                                if (ride.maintenance) {
                                  toast.error(`La hasha! Huduma ya ${ride.name} iko kwenye matengenezo kwa sasa. Tafadhali chagua usafiri mwingine.`);
                                  return;
                                }
                                if (ride.available === false) {
                                  toast.error(`Usafiri wa ${ride.name} haukupatikana kwa sasa. Tafadhali chagua usafiri mwingine unaopatikana.`);
                                  return;
                                }
                                setSelectedRide(ride);
                              }}
                              className={`w-[105px] sm:w-[115px] snap-start shrink-0 p-2 sm:p-2.5 rounded-2xl border-2 transition-all duration-200 flex flex-col items-center justify-between relative overflow-hidden group ${
                                ride.maintenance 
                                  ? (theme === 'dark' ? "opacity-50 grayscale pointer-events-auto cursor-not-allowed border-amber-900/40 bg-amber-950/20" : "opacity-50 grayscale pointer-events-auto cursor-not-allowed border-amber-500/25 bg-amber-50") :
                                ride.available === false
                                  ? (theme === 'dark' ? "opacity-75 grayscale-[35%] pointer-events-auto border-rose-900/50 bg-rose-950/20 hover:border-rose-700" : "opacity-85 grayscale-[20%] pointer-events-auto border-rose-400/40 bg-rose-50/60 hover:border-rose-400") :
                                isSelected
                                  ? (theme === 'dark' ? "bg-indigo-950/40 border-indigo-500 shadow-md ring-1 ring-indigo-500/50" : "bg-indigo-50/70 border-indigo-600 shadow-md ring-1 ring-indigo-600/30")
                                  : (theme === 'dark' ? "bg-neutral-900/80 border-neutral-800 hover:border-neutral-700 hover:bg-neutral-800/80" : "bg-white border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50")
                              }`}
                            >
                              {ride.maintenance ? (
                                <div className="absolute top-0 inset-x-0 bg-amber-500 text-black font-black uppercase text-[6px] text-center tracking-widest py-0.5 z-20 leading-none">
                                  Matengenezo
                                </div>
                              ) : ride.available === false ? (
                                <div className="absolute top-0 inset-x-0 bg-rose-600 text-white font-black uppercase text-[6.5px] text-center tracking-widest py-0.5 z-20 leading-none shadow-xs">
                                  Haikupatikana
                                </div>
                              ) : null}

                              {isSelected && (
                                <motion.div
                                  layoutId="active-bg"
                                  className="absolute inset-0 bg-indigo-600/5 pointer-events-none"
                                />
                              )}
                              
                              {/* Active state small indicator point */}
                              <div className={`absolute top-1.5 left-1.5 w-1.5 h-1.5 rounded-full transition-all duration-300 ${isSelected ? "bg-indigo-600 scale-100 shadow-[0_0_6px_indigo]" : "bg-transparent scale-0"}`} />

                              {/* Kitufe cha Ikoni cha Gharama ya Uwazi (Breakdown Icon) */}
                              <div
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (ride.available === false) {
                                    toast.error(`Usafiri wa ${ride.name} haukupatikana kwa sasa.`);
                                    return;
                                  }
                                  setSelectedRide(ride);
                                  setShowBreakdownModal(true);
                                }}
                                title="Tazama Mchanganuo wa Gharama za Usafiri Huu"
                                className={`absolute top-1 right-1 z-20 w-4.5 h-4.5 rounded-full flex items-center justify-center transition-all shadow-xs active:scale-90 ${
                                  isSelected
                                    ? "bg-indigo-600 text-white hover:bg-indigo-500"
                                    : (theme === 'dark'
                                      ? "bg-neutral-800/90 text-indigo-400 border border-neutral-700 hover:bg-neutral-700"
                                      : "bg-white/95 text-indigo-600 border border-neutral-200 hover:bg-indigo-50")
                                }`}
                              >
                                <Calculator className="w-2.5 h-2.5" />
                              </div>

                              {/* Compact Vehicle Container with Ground Shadow */}
                              <div className="relative w-full h-10 sm:h-11 flex items-center justify-center select-none my-0.5">
                                {/* Subtle ground shadow under the vehicle */}
                                <div className={`absolute bottom-0.5 left-1/2 -translate-x-1/2 w-9 h-1 rounded-full transition-all duration-300 blur-[1px] ${
                                  isSelected ? "bg-indigo-600/30 scale-105" : (theme === 'dark' ? "bg-black/40" : "bg-neutral-300/60")
                                }`} />
                                
                                {/* Floating Vehicle container */}
                                <div className={`relative z-10 transition-all duration-300 flex items-center justify-center ${
                                  isSelected ? "-translate-y-0.5 scale-105" : "group-hover:-translate-y-0.5"
                                }`}>
                                  {ride.imageUrl ? (
                                    <img 
                                      src={ride.imageUrl} 
                                      className="h-7 sm:h-8 w-auto max-w-[54px] object-contain filter drop-shadow-[0_1px_2px_rgba(0,0,0,0.15)]" 
                                      referrerPolicy="no-referrer" 
                                      alt={ride.name}
                                      onError={(e) => {
                                        (e.target as HTMLElement).style.display = 'none';
                                        const fb = (e.target as HTMLElement).nextElementSibling as HTMLElement;
                                        if (fb) fb.style.display = 'block';
                                      }}
                                    />
                                  ) : null}
                                  <span className={`text-2xl sm:text-[26px] vehicle-emoji-fallback ${ride.imageUrl ? 'hidden' : 'block'}`}>
                                    {ride.image || (ride.id === 'mini' ? '🚗' : ride.id === 'bajaj' ? '🛺' : ride.id === 'bike' ? '🏍️' : ride.id === 'ambulance' ? '🚑' : '🚒')}
                                  </span>
                                </div>
                              </div>
                              
                              {/* Name and Price */}
                              <div className="text-center w-full my-0.5">
                                <h4
                                  className={`text-[8.5px] sm:text-[9px] font-black uppercase tracking-wider truncate px-0.5 ${isSelected ? "text-indigo-600 dark:text-indigo-400" : (theme === 'dark' ? 'text-neutral-400' : "text-neutral-600")}`}
                                >
                                  {ride.name}
                                </h4>
                                {ride.available === false ? (
                                  <div className="flex flex-col items-center">
                                    <span className="text-[7.5px] line-through text-neutral-400/80 leading-none">TZS {ride.price.toLocaleString()}</span>
                                    <span className="text-[8px] font-black text-rose-500 dark:text-rose-400 uppercase tracking-tight leading-tight">Haikupatikana</span>
                                  </div>
                                ) : (
                                  <h3 className={`text-[11px] sm:text-[11.5px] font-black leading-tight transition-colors whitespace-nowrap ${
                                    isSelected 
                                      ? (isDestinationConfirmed && destination && totalDistance > 0) ? "text-emerald-600 dark:text-emerald-400" : (theme === 'dark' ? 'text-white' : 'text-neutral-900')
                                      : (isDestinationConfirmed && destination && totalDistance > 0) ? "text-emerald-600" : (theme === 'dark' ? 'text-neutral-200' : 'text-neutral-800')
                                  }`}>
                                    TZS {ride.price.toLocaleString()}
                                  </h3>
                                )}
                              </div>
                              
                              {/* Information of capacity and ETA */}
                              <div className={`w-full flex items-center justify-between px-0.5 pt-1 border-t text-[8px] sm:text-[8.5px] font-bold ${theme === 'dark' ? 'border-neutral-800 text-neutral-400' : 'border-neutral-100 text-neutral-600'}`}>
                                <div className="flex items-center gap-0.5 whitespace-nowrap">
                                  <Users className="w-2.5 h-2.5 text-indigo-500 shrink-0" />
                                  <span>Abiria {ride.capacity}</span>
                                </div>
                                {ride.available === false ? (
                                  <div className="flex items-center gap-0.5 text-rose-500 dark:text-rose-400 font-extrabold whitespace-nowrap">
                                    <AlertCircle className="w-2.5 h-2.5 shrink-0 text-rose-500" />
                                    <span>N/A</span>
                                  </div>
                                ) : (
                                  <div className={`flex items-center gap-0.5 whitespace-nowrap ${isSelected ? "text-emerald-500 font-extrabold" : ""}`}>
                                    <Clock className={`w-2.5 h-2.5 shrink-0 ${isSelected ? "text-emerald-500 animate-pulse" : "text-neutral-400"}`} />
                                    <span>{ride.eta} min</span>
                                  </div>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* PapoShare Settings / Boda Safety (Hufichwa ikiwa mteja alichagua Solo kwenye Landing ili asisogeze chini) */}
                  {isDestinationConfirmed && destination && selectedRide && (
                    ((selectedRide.id === 'mini' || selectedRide.id === 'bajaj') && shareMode === 'share') || selectedRide.id === 'bike'
                  ) && (
                    <div className={`p-3 rounded-2xl border transition-all duration-300 ${
                      theme === 'dark' ? 'bg-[#161622]/90 border-neutral-800' : 'bg-white border-neutral-200/90 shadow-sm'
                    } ${suggestions.length > 0 ? "pointer-events-none opacity-20 grayscale select-none" : ""}`}>
                      {(selectedRide.id === 'mini' || selectedRide.id === 'bajaj') ? (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs">👥</span>
                              <div>
                                <h4 className="text-[10px] font-black uppercase tracking-wider text-purple-900 dark:text-purple-200">
                                  PapoShare Pooling
                                </h4>
                                <p className="text-[8px] text-neutral-500 dark:text-neutral-400 font-medium">
                                  Punguzo la 35% limetumika kwenye nauli
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setShareMode('solo')}
                              className="text-[9px] font-black text-indigo-600 dark:text-indigo-400 hover:underline px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-neutral-900 border border-indigo-200 dark:border-indigo-800 cursor-pointer"
                            >
                              Badili kuwa Solo
                            </button>
                          </div>

                          {/* PapoShare Details & Sub-Options */}
                          <div className="space-y-2.5">
                              {/* Dedicated Split Fare / Carpool Calculator Trigger */}
                              <button
                                type="button"
                                onClick={() => setShowPapoSplitModal(true)}
                                className="w-full p-2.5 rounded-2xl bg-gradient-to-r from-purple-600 via-indigo-600 to-purple-750 text-white flex items-center justify-between shadow-md shadow-purple-900/20 active:scale-98 transition-all cursor-pointer"
                              >
                                <div className="flex items-center gap-2">
                                  <div className="w-7 h-7 rounded-xl bg-white/20 flex items-center justify-center text-sm">
                                    👥
                                  </div>
                                  <div className="text-left">
                                    <div className="text-[10.5px] font-black leading-tight flex items-center gap-1.5">
                                      <span>Gawana Nauli (Split Fare)</span>
                                      <span className="bg-amber-400 text-neutral-950 text-[7.5px] font-black uppercase px-1.5 py-0.2 rounded-full">
                                        Punguzo 35-45%
                                      </span>
                                    </div>
                                    <p className="text-[8.5px] text-purple-100 font-medium">
                                      Gawana nauli na marafiki 2-4 & tuma mwaliko WhatsApp
                                    </p>
                                  </div>
                                </div>
                                <span className="text-xs bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-xl font-black text-[9.5px]">
                                  Hesabu ➔
                                </span>
                              </button>

                              {/* 2-Option Switch: Automatic Match vs PapoShare Stendi */}
                              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-purple-500/10 border border-purple-500/20">
                                <button
                                  type="button"
                                  onClick={() => setPapoShareSubOption('auto')}
                                  className={`py-2 px-2.5 rounded-xl text-left transition-all ${
                                    papoShareSubOption === 'auto'
                                      ? 'bg-purple-600 text-white shadow-xs'
                                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-purple-500/10'
                                  }`}
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-black leading-tight">🔵 Automatic Match</span>
                                    {papoShareSubOption === 'auto' && <Check className="w-3 h-3 text-white" />}
                                  </div>
                                  <p className={`text-[8px] mt-0.5 leading-tight ${papoShareSubOption === 'auto' ? 'text-purple-100' : 'text-neutral-500 dark:text-neutral-400'}`}>
                                    Mfumo akutafutie partner
                                  </p>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setPapoShareSubOption('stendi')}
                                  className={`py-2 px-2.5 rounded-xl text-left transition-all ${
                                    papoShareSubOption === 'stendi'
                                      ? 'bg-emerald-600 text-white shadow-xs'
                                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-emerald-500/10'
                                  }`}
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-black leading-tight">🟢 PapoShare Stendi</span>
                                    {papoShareSubOption === 'stendi' && <Check className="w-3 h-3 text-white" />}
                                  </div>
                                  <p className={`text-[8px] mt-0.5 leading-tight ${papoShareSubOption === 'stendi' ? 'text-emerald-100' : 'text-neutral-500 dark:text-neutral-400'}`}>
                                    Chagua safari iliyo tayari
                                  </p>
                                </button>
                              </div>

                              {/* 1. AUTOMATIC MATCH (EXISTING LOGIC - UNCHANGED) */}
                              {papoShareSubOption === 'auto' && (
                                <div className="p-2.5 rounded-xl bg-purple-500/5 border border-purple-500/20 space-y-2 text-xs">
                                  {/* Detour Budget & Route Efficiency Banner */}
                                  <div className="flex items-center justify-between text-[9px] font-bold text-purple-700 dark:text-purple-300 bg-purple-500/10 px-2 py-1.5 rounded-lg border border-purple-500/15">
                                    <span>⏱️ Detour Budget: Max {calculateDetourBudget(Math.ceil((totalDuration || 900) / 60))} min</span>
                                    <span className="text-neutral-500 dark:text-neutral-400 font-normal">FIFO / Hakuna Kurudi Nyuma</span>
                                  </div>

                                  {/* Consent Checkbox (Ruhusu dereva kupakia msafiri njiani) */}
                                  <label className="flex items-start gap-2 cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      checked={allowSharingConsent}
                                      onChange={(e) => setAllowSharingConsent(e.target.checked)}
                                      className="w-4 h-4 mt-0.5 rounded text-purple-600 focus:ring-purple-500 accent-purple-600"
                                    />
                                    <span className="text-[9.5px] font-bold text-neutral-800 dark:text-neutral-200 leading-tight">
                                      Ruhusu dereva kuchukua abiria mwingine njiani anayeelekea njia yako
                                    </span>
                                  </label>

                                  {/* Women Only & Verified Only Sharing Preferences */}
                                  <div className="pt-1.5 border-t border-purple-500/15 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                                      <input
                                        type="checkbox"
                                        checked={womenOnlySharing}
                                        onChange={(e) => setWomenOnlySharing(e.target.checked)}
                                        className="w-3.5 h-3.5 rounded text-purple-600 focus:ring-purple-500 accent-purple-600"
                                      />
                                      <span className="text-[8.5px] font-bold text-neutral-700 dark:text-neutral-300">
                                        👩 Abiria Wanawake Tu
                                      </span>
                                    </label>

                                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                                      <input
                                        type="checkbox"
                                        checked={verifiedOnlySharing}
                                        onChange={(e) => setVerifiedOnlySharing(e.target.checked)}
                                        className="w-3.5 h-3.5 rounded text-purple-600 focus:ring-purple-500 accent-purple-600"
                                      />
                                      <span className="text-[8.5px] font-bold text-neutral-700 dark:text-neutral-300">
                                        ⭐ Waliothibitishwa Tu
                                      </span>
                                    </label>
                                  </div>
                                </div>
                              )}

                              {/* 2. PAPOSHARE STENDI (NEW FEATURE VIEW) */}
                              {papoShareSubOption === 'stendi' && (
                                <React.Suspense fallback={<div className="py-6 text-center text-xs text-muted-foreground">Inafungua stendi...</div>}>
                                  <PapoShareStendiRiderView
                                    pickupLocation={pickup && pickupPos ? { name: pickup, lat: pickupPos[0], lng: pickupPos[1] } : null}
                                    destinationLocation={destination && destPos ? { name: destination, lat: destPos[0], lng: destPos[1] } : null}
                                    riderUser={user}
                                    riderProfile={profile}
                                    onSelectAutomaticMatch={() => setPapoShareSubOption('auto')}
                                    onSelectSolo={() => setShareMode('solo')}
                                    onTripConfirmed={(route, passenger) => {
                                      setActiveStandTrip({ route, passenger });
                                      setRecenterStandTrigger((prev) => prev + 1);
                                      setStep('map');
                                      toast.success(`🎉 Booking ya stendi imethibitishwa kwa ${route.driverName}! Njia na dereva vinafuatiliwa sasa kwenye ramani.`);
                                    }}
                                  />
                                </React.Suspense>
                              )}
                          </div>
                        </div>
                      ) : selectedRide.id === 'bike' ? (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm">🏍️</span>
                              <h4 className="text-[10px] font-black uppercase tracking-wider text-neutral-800 dark:text-neutral-200">
                                Boda Boda • Abiria 1 Tu
                              </h4>
                            </div>
                            <span className="text-[8px] font-bold text-neutral-500 bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5 rounded-full">
                              Sheria za Usalama
                            </span>
                          </div>

                          {/* PapoSend Parcel Add-on along the way */}
                          <label className="flex items-center justify-between p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 cursor-pointer select-none">
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={allowBodaParcelAddon}
                                onChange={(e) => setAllowBodaParcelAddon(e.target.checked)}
                                className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 accent-amber-600"
                              />
                              <div>
                                <p className="text-[9.5px] font-black text-amber-800 dark:text-amber-300">
                                  📦 PapoSend Njiani (Kifurushi Kidogo)
                                </p>
                                <p className="text-[8px] text-neutral-500 dark:text-neutral-400 font-medium">
                                  Ruhusu dereva kubeba bahasha/kifurushi kidogo kuelekea njia moja
                                </p>
                              </div>
                            </div>
                            <span className="text-[8.5px] font-black text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                              PapoSend
                            </span>
                          </label>
                        </div>
                      ) : null}
                    </div>
                  )}

                  {/* Payment Method Selection Strip (Compact & Zero-Scroll with Popup Trigger) */}
                  {isDestinationConfirmed && destination && (
                    <div className={`p-2.5 rounded-2xl border transition-all duration-300 flex items-center justify-between ${
                      theme === 'dark' ? 'bg-[#161622]/90 border-neutral-800' : 'bg-white border-neutral-200/90 shadow-xs'
                    } ${suggestions.length > 0 ? "pointer-events-none opacity-20 grayscale select-none" : ""}`}>
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                          {paymentMethod === 'cash' && <Banknote className="w-4 h-4 stroke-[2.2]" />}
                          {paymentMethod === 'mobile_money' && <Smartphone className="w-4 h-4 stroke-[2.2]" />}
                          {paymentMethod === 'wallet' && <Wallet className="w-4 h-4 stroke-[2.2]" />}
                          {paymentMethod === 'card' && <CreditCard className="w-4 h-4 stroke-[2.2]" />}
                          {paymentMethod === 'nfc' && <Radio className="w-4 h-4 stroke-[2.2] text-teal-500 animate-pulse" />}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10.5px] font-black text-neutral-900 dark:text-white leading-tight truncate">
                            {paymentMethod === 'cash' 
                              ? '💵 Pesa Taslimu' 
                              : paymentMethod === 'mobile_money' 
                                ? `📱 ${selectedMobileOperator === 'mpesa' ? 'Vodacom M-Pesa' : selectedMobileOperator === 'tigopesa' ? 'Tigo Pesa' : selectedMobileOperator === 'airtel' ? 'Airtel Money' : 'HaloPesa'}` 
                                : paymentMethod === 'wallet' 
                                  ? '👛 Papo Mkoba' 
                                  : paymentMethod === 'card' 
                                    ? '💳 Kadi ya Benki' 
                                    : '📡 NFC Tap & Pay'}
                          </p>
                          <p className="text-[8px] text-neutral-500 dark:text-neutral-400 font-medium">
                            {paymentMethod === 'cash' ? 'Lipa dereva mkononi mwisho wa safari' : paymentMethod === 'mobile_money' ? 'Malipo ya simu papohapo' : paymentMethod === 'wallet' ? 'Salio la pochi kwenye app' : paymentMethod === 'card' ? 'Visa / Mastercard' : 'Gusa simu ya dereva au kadi (0% makato)'}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowPaymentModal(true)}
                        className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-800 text-[9.5px] font-black text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 flex items-center gap-1 shrink-0 active:scale-95 transition-all"
                      >
                        <span>Badili</span>
                        <ChevronDown className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  {/* Modernization Options (Scheduled Rides, Multi-Stops, Loyalty Rewards) */}
                  {isDestinationConfirmed && destination && (
                    <div className={`p-3.5 rounded-2xl border space-y-3 transition-all ${theme === 'dark' ? 'bg-[#161622]/60 border-neutral-800' : 'bg-neutral-50 border-neutral-200/80'}`}>
                      {/* Compact Scheduled Banner (Choice was already made on landing - zero scroll) */}
                      {isScheduled && (
                        <div className={`p-2.5 rounded-xl border flex items-center justify-between text-xs font-bold ${
                          theme === 'dark' ? 'bg-indigo-950/40 border-indigo-900/60 text-indigo-300' : 'bg-indigo-50 border-indigo-200 text-indigo-800'
                        }`}>
                          <div className="flex items-center gap-2">
                            <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                            <span>📅 Safari ya Miadi: {scheduledDate} saa {scheduledTime}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setIsScheduled(false)}
                            className="text-[10px] font-black text-rose-500 hover:underline shrink-0"
                          >
                            Badili kuwa Saiv
                          </button>
                        </div>
                      )}

                      {/* Multi-Stop Rides Section */}
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] font-black uppercase tracking-wider text-neutral-400">Vituo vya Safari (Stops)</span>
                          {extraStops.length < 3 && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setSettingMode("stop");
                                  setIsMapFullscreen(true);
                                  toast.info(`Gusa mahali kwenye ramani kuweka Kituo #${extraStops.length + 1}`, { duration: 3000 });
                                }}
                                className="text-[9px] font-black uppercase text-amber-500 hover:text-amber-400 tracking-wider flex items-center gap-1 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-lg active:scale-95 transition-all"
                              >
                                <MapPin className="w-3 h-3 text-amber-500" />
                                <span>Chagua kwa Ramani</span>
                              </button>
                              {!showAddStopInput && (
                                <button
                                  type="button"
                                  onClick={() => setShowAddStopInput(true)}
                                  className="text-[9px] font-black uppercase text-indigo-500 hover:text-indigo-400 tracking-wider flex items-center gap-0.5"
                                >
                                  + Ongeza Kituo
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {/* List of Extra Stops */}
                        {extraStops.map((stop, idx) => (
                          <div key={stop.id} className={`flex items-center justify-between p-2 rounded-xl border text-xs font-bold ${theme === 'dark' ? 'bg-neutral-900 border-neutral-800 text-neutral-200' : 'bg-white border-neutral-200 text-neutral-800'}`}>
                            <span className="truncate pr-2">📍 Kituo #{idx + 1}: {stop.address}</span>
                            <button
                              type="button"
                              onClick={() => setExtraStops(prev => prev.filter(s => s.id !== stop.id))}
                              className="text-red-500 font-bold text-xs px-1 hover:text-red-700"
                            >
                              ✕
                            </button>
                          </div>
                        ))}

                        {/* Add Stop Input Row */}
                        {showAddStopInput && (
                          <div className="flex items-center gap-1.5 pt-1">
                            <input
                              type="text"
                              value={newStopInput}
                              onChange={(e) => setNewStopInput(e.target.value)}
                              placeholder="Andika jina la kituo cha kati..."
                              className={`flex-1 p-2 rounded-xl text-xs font-bold border ${theme === 'dark' ? 'bg-[#111118] border-neutral-800 text-neutral-200' : 'bg-white border-neutral-300 text-neutral-800'}`}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (newStopInput.trim()) {
                                  setExtraStops(prev => [...prev, { id: Date.now().toString(), address: newStopInput.trim() }]);
                                  setNewStopInput("");
                                  setShowAddStopInput(false);
                                }
                              }}
                              className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-2 rounded-xl text-xs font-black uppercase shadow-md active:scale-95 transition-all shrink-0"
                            >
                              Weka
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSettingMode("stop");
                                setIsMapFullscreen(true);
                                setShowAddStopInput(false);
                                toast.info(`Gusa mahali kwenye ramani kuweka Kituo #${extraStops.length + 1}`, { duration: 3000 });
                              }}
                              className="bg-amber-500 hover:bg-amber-600 text-slate-950 px-2.5 py-2 rounded-xl text-xs font-black uppercase flex items-center gap-1 shadow-md active:scale-95 transition-all shrink-0"
                              title="Chagua kituo moja kwa moja kwenye ramani"
                            >
                              <MapPin className="w-3.5 h-3.5" />
                              <span className="text-[10px]">Ramani</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Pickup Note / Landmark Instructions for Driver */}
                      <div className="pt-0.5">
                        <label className="text-[9px] font-black text-neutral-400 uppercase tracking-wider block mb-1">
                          📍 Maelekezo kwa Dereva (Alama / Landmark)
                        </label>
                        <input
                          type="text"
                          value={pickupNote}
                          onChange={(e) => setPickupNote(e.target.value)}
                          placeholder="Mf. Nipo karibu na duka la dawa, gari nyeusi..."
                          className={`w-full p-2.5 rounded-xl text-xs font-semibold border transition-all ${
                            theme === 'dark'
                              ? 'bg-[#111118] border-neutral-800 text-neutral-200 placeholder-neutral-500 focus:border-indigo-500'
                              : 'bg-white border-neutral-300 text-neutral-800 placeholder-neutral-400 focus:border-indigo-600'
                          }`}
                        />
                      </div>

                      {/* Loyalty Cashback Points Redemption */}
                      <div className={`flex items-center justify-between p-2.5 rounded-xl border ${theme === 'dark' ? 'bg-emerald-950/20 border-emerald-900/40' : 'bg-emerald-50 border-emerald-200/60'}`}>
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            id="usePointsCheck"
                            checked={usePoints}
                            onChange={(e) => setUsePoints(e.target.checked)}
                            className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 accent-indigo-600"
                          />
                          <label htmlFor="usePointsCheck" className="text-xs font-bold cursor-pointer select-none">
                            🎁 Tumia Pointi za Zawadi ({userPointsBalance} Pts)
                          </label>
                        </div>
                        {usePoints && (
                          <span className="text-xs font-black font-mono text-emerald-500">
                            -TZS {Math.min(userPointsBalance, 1200).toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>
                  )}


                  
                  <button
                    onClick={() => {
                      if (justSelectedRef.current) return;
                      console.log("Confirm button click");
                      if (isDestinationConfirmed && destination && selectedRide) {
                        if (selectedRide.available === false) {
                          toast.error(`Usafiri wa ${selectedRide.name} haukupatikana kwa sasa. Tafadhali chagua usafiri mwingine unaopatikana.`);
                          return;
                        }
                        if (selectedRide.maintenance) {
                          toast.error(`Usafiri wa ${selectedRide.name} uko kwenye matengenezo kwa sasa. Tafadhali chagua usafiri mwingine.`);
                          return;
                        }
                        const defaultName = profile?.displayName || auth.currentUser?.displayName || "";
                        let defaultPhone = profile?.phoneNumber || "";
                        if (defaultPhone.startsWith("+255")) {
                          defaultPhone = defaultPhone.slice(4);
                        } else if (defaultPhone.startsWith("255")) {
                          defaultPhone = defaultPhone.slice(3);
                        }
                        
                        setPassengerType('you');
                        setPassengerStep('who');
                        setPassengerName(passengerName || defaultName);
                        setPassengerPhone(passengerPhone || defaultPhone);
                        setShowPassengerModal(true);
                      } else {
                        confirmBooking();
                      }
                    }}
                    disabled={isCreatingRide || !isDestinationConfirmed || !destination || suggestions.length > 0}
                    className={`w-full h-14 sm:h-16 rounded-2xl font-black italic uppercase text-xs sm:text-sm tracking-wider flex items-center justify-between px-6 sm:px-8 transition-all duration-300 active:scale-98 relative overflow-hidden group shadow-lg ${
                      (!isDestinationConfirmed || !destination || suggestions.length > 0)
                        ? "bg-neutral-200 dark:bg-neutral-850 text-neutral-400 dark:text-neutral-500 border border-neutral-300/20 dark:border-neutral-800 cursor-not-allowed opacity-80"
                        : selectedRide?.available === false
                        ? "bg-rose-600 hover:bg-rose-700 text-white shadow-[0_8px_25px_rgba(225,29,72,0.35)]"
                        : selectedRide?.maintenance
                        ? "bg-amber-600 hover:bg-amber-700 text-white shadow-[0_8px_25px_rgba(217,119,6,0.35)]"
                        : "bg-[#10a349] hover:bg-[#0d8a3e] text-white shadow-[0_8px_25px_rgba(16,163,73,0.3)] hover:shadow-[0_12px_32px_rgba(16,163,73,0.45)] hover:scale-[1.01]"
                    }`}
                  >
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/15 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-1000" />
                    <span className="relative z-10 flex items-center gap-2">
                      {isDestinationConfirmed && destination ? (
                        selectedRide ? (
                          selectedRide.available === false ? (
                            <div className="flex items-center gap-2 text-left text-white">
                              <AlertCircle className="w-5 h-5 text-white animate-pulse shrink-0" />
                              <span>USAFIRI WA {selectedRide.name.toUpperCase()} HAUKUPATIKANA</span>
                            </div>
                          ) : selectedRide.maintenance ? (
                            <div className="flex items-center gap-2 text-left text-white">
                              <AlertCircle className="w-5 h-5 text-white animate-pulse shrink-0" />
                              <span>{selectedRide.name.toUpperCase()} IKO KWENYE MATENGENEZO</span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 text-left">
                              <span>
                                THIBITISHA {selectedRide.name.toUpperCase()}
                                {(selectedRide.id === 'mini' || selectedRide.id === 'bajaj') && shareMode === 'share' ? ' (PAPOSHARE)' : ''}
                              </span>
                              <span className="text-[10px] normal-case tracking-normal px-2 py-0.5 rounded-full bg-white/20 font-bold hidden sm:inline-block">
                                {paymentMethod === 'cash' ? '💵 Cash' : paymentMethod === 'mobile_money' ? `📱 ${selectedMobileOperator === 'mpesa' ? 'M-Pesa' : selectedMobileOperator === 'tigopesa' ? 'TigoPesa' : selectedMobileOperator === 'airtel' ? 'Airtel' : 'HaloPesa'}` : paymentMethod === 'wallet' ? '👛 Mkoba' : paymentMethod === 'card' ? '💳 Kadi' : '📡 NFC Tap'}
                              </span>
                            </div>
                          )
                        ) : (
                          "CHAGUA USAFIRI"
                        )
                      ) : (
                        "WEKA UNAPOKWENDA"
                      )}
                    </span>
                    <ArrowRight className="w-5 h-5 relative z-10 group-hover:translate-x-1 transition-transform" />
                  </button>
                </motion.div>
              )}

              {(isMinimized || isMapFullscreen) && (
                <div className="w-full flex flex-col gap-2">
                  {/* Landing Choice Section (Kadi za Uchaguzi Wakati wa Kuingia): Solo vs PapoShare, Aina ya Malipo & Safari ya Badae */}
                  {!(isDestinationConfirmed && destination) && (
                    <div className="flex flex-col gap-2 w-full">
                      {/* Top Action Row: Kitufe cha Aina ya Malipo & Kitufe cha Safari ya Badae (Schedule) */}
                      <div className="flex items-center gap-2 w-full">
                        {/* 1. Kitufe cha Aina ya Malipo (Kikibonyezwa kinafungua Popup Modal ya Malipo) */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowPaymentModal(true);
                          }}
                          className={`flex-1 py-1.5 px-2.5 rounded-xl border flex items-center justify-between transition-all cursor-pointer shadow-xs active:scale-[0.98] ${
                            theme === 'dark' 
                              ? 'bg-[#15151e] border-neutral-800 hover:border-neutral-700 text-neutral-200' 
                              : 'bg-white border-neutral-200 hover:border-neutral-300 text-neutral-800'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <div className="w-5 h-5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                              {paymentMethod === 'cash' && <Banknote className="w-3 h-3 stroke-[2.2]" />}
                              {paymentMethod === 'mobile_money' && <Smartphone className="w-3 h-3 stroke-[2.2]" />}
                              {paymentMethod === 'wallet' && <Wallet className="w-3 h-3 stroke-[2.2]" />}
                              {paymentMethod === 'card' && <CreditCard className="w-3 h-3 stroke-[2.2]" />}
                              {paymentMethod === 'nfc' && <Radio className="w-3 h-3 stroke-[2.2] text-teal-500 animate-pulse" />}
                            </div>
                            <div className="text-left truncate">
                              <span className="text-[10px] font-black block truncate">
                                {paymentMethod === 'cash' 
                                  ? '💵 Pesa Taslimu' 
                                  : paymentMethod === 'mobile_money' 
                                    ? `📱 ${selectedMobileOperator === 'mpesa' ? 'M-Pesa' : selectedMobileOperator === 'tigopesa' ? 'Tigo Pesa' : selectedMobileOperator === 'airtel' ? 'Airtel' : 'HaloPesa'}` 
                                    : paymentMethod === 'wallet' 
                                      ? '👛 Papo Mkoba' 
                                      : paymentMethod === 'card'
                                        ? '💳 Kadi ya Benki'
                                        : '📡 NFC Tap & Pay'}
                              </span>
                            </div>
                          </div>
                          <ChevronDown className="w-3 h-3 text-neutral-400 shrink-0 ml-1" />
                        </button>

                        {/* 2. Kitufe cha Safari / Miadi (Kikibonyezwa kinafungua Popup Modal ya Siku, Mwezi, Mwaka na Muda) */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openSchedulePicker();
                          }}
                          className={`flex-1 py-1.5 px-2.5 rounded-xl border flex items-center justify-between transition-all cursor-pointer shadow-xs active:scale-[0.98] ${
                            isScheduled
                              ? 'bg-indigo-50/90 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
                              : (theme === 'dark' 
                                  ? 'bg-[#15151e] border-neutral-800 hover:border-neutral-700 text-neutral-200' 
                                  : 'bg-white border-neutral-200 hover:border-neutral-300 text-neutral-800')
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <div className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                              isScheduled ? 'bg-indigo-600 text-white' : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                            }`}>
                              <Calendar className="w-3 h-3 stroke-[2.2]" />
                            </div>
                            <div className="text-left truncate">
                              <span className="text-[10px] font-black block truncate">
                                {isScheduled ? `📅 ${scheduledDate.slice(5)} • ${scheduledTime}` : '📅 Panga Safari'}
                              </span>
                            </div>
                          </div>
                          <ChevronDown className="w-3 h-3 text-neutral-400 shrink-0 ml-1" />
                        </button>
                      </div>

                      {/* 2-Mode Selector Cards: Solo (Binafsi) vs PapoShare (Gawana) - Ndogo, safi na muonekano wa kuvutia */}
                      <div className="grid grid-cols-2 gap-2 w-full">
                        {/* Solo (Binafsi) Card */}
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.98 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setShareMode('solo');
                          }}
                          className={`py-2 px-2.5 rounded-xl text-left flex items-center justify-between transition-all cursor-pointer shadow-xs select-none relative overflow-hidden ${
                            shareMode === 'solo'
                              ? 'bg-[#f5f6ff] dark:bg-indigo-950/40 border-2 border-[#5046E5] dark:border-indigo-500 shadow-[0_2px_8px_rgba(80,70,229,0.12)]'
                              : (theme === 'dark'
                                  ? 'bg-[#15151e] border border-neutral-800 hover:border-neutral-700'
                                  : 'bg-white border border-neutral-200 hover:border-neutral-300')
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                              shareMode === 'solo'
                                ? 'bg-indigo-600 text-white'
                                : 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400'
                            }`}>
                              <Car className="w-3.5 h-3.5 stroke-[2.2]" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[11px] font-black text-neutral-900 dark:text-white leading-tight truncate">
                                Solo (Binafsi)
                              </p>
                              <p className="text-[8px] text-neutral-500 dark:text-neutral-400 font-medium truncate mt-0.5">
                                Moja kwa moja
                              </p>
                            </div>
                          </div>
                          {shareMode === 'solo' && (
                            <div className="w-4 h-4 rounded-full bg-[#5046E5] flex items-center justify-center shrink-0 ml-1">
                              <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                            </div>
                          )}
                        </motion.button>

                        {/* PapoShare (Gawana) Card */}
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.98 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setShareMode('share');
                            if (selectedRide && selectedRide.id !== 'bajaj' && selectedRide.id !== 'mini') {
                              const poolingOption = rideOptions.find(r => r.id === 'bajaj') || rideOptions.find(r => r.id === 'mini');
                              if (poolingOption) setSelectedRide(poolingOption);
                            }
                          }}
                          className={`py-2 px-2.5 rounded-xl text-left flex items-center justify-between transition-all cursor-pointer shadow-xs select-none relative overflow-hidden ${
                            shareMode === 'share'
                              ? 'bg-[#faf5ff] dark:bg-purple-950/40 border-2 border-purple-600 dark:border-purple-500 shadow-[0_2px_8px_rgba(147,51,234,0.12)]'
                              : (theme === 'dark'
                                  ? 'bg-[#15151e] border border-neutral-800 hover:border-neutral-700'
                                  : 'bg-white border border-neutral-200 hover:border-neutral-300')
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                              shareMode === 'share'
                                ? 'bg-purple-600 text-white'
                                : 'bg-purple-100 dark:bg-purple-950/70 text-purple-600 dark:text-purple-400'
                            }`}>
                              <Users className="w-3.5 h-3.5 stroke-[2.2]" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[11px] font-black text-purple-700 dark:text-purple-300 leading-tight truncate">
                                PapoShare
                              </p>
                              <p className="text-[8px] text-emerald-600 dark:text-emerald-400 font-bold truncate mt-0.5">
                                Okoa hadi 35%
                              </p>
                            </div>
                          </div>
                          {shareMode === 'share' && (
                            <div className="w-4 h-4 rounded-full bg-purple-600 flex items-center justify-center shrink-0 ml-1">
                              <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                            </div>
                          )}
                        </motion.button>
                      </div>

                      {/* If PapoShare is chosen on landing, display compact sub-options */}
                      {shareMode === 'share' && (
                        <motion.div
                          initial={{ opacity: 0, y: -2, height: 0 }}
                          animate={{ opacity: 1, y: 0, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-purple-500/10 dark:bg-purple-950/30 border border-purple-500/25"
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPapoShareSubOption('auto');
                            }}
                            className={`py-1 px-2 rounded-lg text-left transition-all cursor-pointer flex items-center justify-between ${
                              papoShareSubOption === 'auto'
                                ? 'bg-purple-600 text-white shadow-xs'
                                : 'text-neutral-700 dark:text-neutral-300 hover:bg-purple-500/10'
                            }`}
                          >
                            <span className="text-[9px] font-black leading-tight">🔵 Auto Match</span>
                            {papoShareSubOption === 'auto' && <Check className="w-2.5 h-2.5 text-white" />}
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPapoShareSubOption('stendi');
                            }}
                            className={`py-1 px-2 rounded-lg text-left transition-all cursor-pointer flex items-center justify-between ${
                              papoShareSubOption === 'stendi'
                                ? 'bg-emerald-600 text-white shadow-xs'
                                : 'text-neutral-700 dark:text-neutral-300 hover:bg-emerald-500/10'
                            }`}
                          >
                            <span className="text-[9px] font-black leading-tight">🟢 Stendi</span>
                            {papoShareSubOption === 'stendi' && <Check className="w-2.5 h-2.5 text-white" />}
                          </button>
                        </motion.div>
                      )}
                    </div>
                  )}

                  {/* Pickup / Eneo Lako Automatic Bar */}
                  <div 
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsMapFullscreen(false);
                      setIsMinimized(false);
                      setSettingMode("pickup");
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-3xl border shadow-[0_12px_40px_rgba(0,0,0,0.15)] flex items-center gap-3.5 select-none cursor-pointer active:scale-[0.98] hover:shadow-[0_16px_48px_rgba(0,0,0,0.22)] transition-all ${
                      theme === 'dark' 
                        ? 'bg-[#111118]/95 backdrop-blur-md border-emerald-500/30 ring-1 ring-emerald-500/15' 
                        : 'bg-white/95 backdrop-blur-md border-emerald-400/30 ring-1 ring-emerald-400/20'
                    }`}
                  >
                    <div className={`w-8.5 h-8.5 rounded-xl flex items-center justify-center shrink-0 ${
                      isAutoLocated
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : (theme === 'dark' ? 'bg-neutral-850 text-neutral-400' : 'bg-neutral-100/90 text-neutral-500')
                    }`}>
                      <MapPin className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <p className="text-[8px] font-extrabold uppercase tracking-[0.16em] text-emerald-600 dark:text-emerald-400">
                          TAFUTA ENEO LAKO (KUCHUKULIWA)
                        </p>
                        {isAutoLocated && (
                          <span className="text-[7.5px] font-black uppercase px-1.5 py-0.5 bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                            GPS Auto
                          </span>
                        )}
                      </div>
                      <p className={`text-[13px] font-black tracking-tight truncate ${
                        pickup
                          ? (theme === 'dark' ? 'text-neutral-100' : 'text-neutral-800')
                          : (theme === 'dark' ? 'text-neutral-400' : 'text-neutral-500')
                      }`}>
                        {pickup || "Inatafuta eneo ulipo kiotomatiki... 📍"}
                      </p>
                    </div>

                    {/* Quick GPS Locator Button */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsAutoLocated(true);
                        setAutoFollow(true);
                        handleCurrentLocation(false);
                        toast.success("Eneo lako limetambuliwa kiotomatiki kwa GPS 📍");
                      }}
                      className={`w-8.5 h-8.5 rounded-xl flex items-center justify-center shrink-0 active:scale-90 transition-all ${
                        isAutoLocated 
                          ? "bg-emerald-500/20 text-emerald-500 hover:bg-emerald-500/30 border border-emerald-500/30" 
                          : (theme === 'dark' ? "bg-neutral-850 text-neutral-400 hover:text-neutral-200" : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200")
                      }`}
                      title="Tafuta upya eneo ulipo kiotomatiki kwa GPS"
                    >
                      <Navigation2 className={`w-4 h-4 ${isAutoLocated ? "rotate-45" : ""}`} />
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {step === "searching" && (
            <motion.div
              key="searching"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-[70] bg-transparent pointer-events-none"
            >
              <SearchingScreen
                ride={activeRide as any}
                fallbackPickup={pickup}
                fallbackDestination={destination}
                fallbackFare={selectedRide?.price}
                fallbackVehicleType={selectedRide?.vehicleType || selectedRide?.id}
                fallbackShareMode={shareMode}
                nearbyDrivers={drivers}
                onCancel={() => {
                  if (isSpectator) return;
                  console.log("Cancel from searching");
                  cancelRide();
                  setStep("map");
                  setRideId(null);
                }}
                onTimeout={handleTimeout}
                isMinimized={false}
                isSpectator={isSpectator}
              />
            </motion.div>
          )}

          {step === "found" && (
            <motion.div
              key="found"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-[70] bg-transparent pointer-events-none"
            >
              <DriverFoundScreen
                onNext={() => setStep("arriving")}
                isMinimized={isMapFullscreen}
              />
            </motion.div>
          )}

          {step === "arriving" && activeRide && (
            <motion.div
              key="arriving"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-[70] bg-transparent pointer-events-none"
            >
              <DriverArrivedScreen
                ride={
                  {
                    ...activeRide,
                    driverLocation: driverLivePos || activeRide.driverLocation,
                  } as any
                }
                onCall={() => setIsCallOptionsOpen(true)}
                onMessage={() => {
                  if (activeRide.driverId) {
                    setSearchParams({ to: activeRide.driverId });
                    setIsChatOpen(true);
                  }
                }}
                onCancel={() => {
                  if (isSpectator) return;
                  cancelRide();
                }}
                onImComing={() => {
                  if (isSpectator) return;
                  updateDoc(doc(db, "rides", rideId!), {
                    status: "on_trip",
                    updatedAt: serverTimestamp(),
                  });
                }}
                isMinimized={isMapFullscreen}
                isSpectator={isSpectator}
              />
            </motion.div>
          )}

          {step === "on_trip" && activeRide && (
            <motion.div
              key="on_trip"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-[70] bg-transparent pointer-events-none"
            >
              <LiveTripScreen
                ride={
                  {
                    ...activeRide,
                    driverLocation: driverLivePos || activeRide.driverLocation,
                    distance: liveDistance || activeRide.distance,
                    viewers: activeRide.viewers,
                  } as any
                }
                user={user}
                profile={profile}
                onCall={() => setIsCallOptionsOpen(true)}
                onGoHome={() => {
                  setStep("map");
                  toast.info("Umerudi nyumbani. Safari yako inaendelea kufuatiliwa!");
                }}
                onMessage={isSpectator ? undefined : () => {
                  if (activeRide.driverId) {
                    setSearchParams({ to: activeRide.driverId });
                    setIsChatOpen(true);
                  }
                }}
                onCancel={async () => {
                  if (isSpectator) return;
                  if (await showConfirm({ title: "Katisha Safari", message: "Je, una uhakika unataka kukatisha safari hii ya sasa na kuanza upya?", confirmLabel: "Ndiyo, Katisha", cancelLabel: "Hapana", tone: "warning" })) {
                    await cancelRide();
                    setStep("map");
                    setRideId(null);
                    toast.success("Safari imefutwa. Sasa unaweza kupanga upya!");
                  }
                }}
                isMinimized={isMapFullscreen}
                isSpectator={isSpectator}
              />
            </motion.div>
          )}


          {step === "completed" && activeRide && (
            <motion.div
              key="completed"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-[80] bg-[#0a0a0f]"
            >
              <TripCompleteScreen
                ride={activeRide as any}
                onPay={handlePayment}
              />
            </motion.div>
          )}

          {step === "rating" && activeRide && (
            <motion.div
              key="rating"
              initial={{ opacity: 0, y: 50 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-[80] bg-[#0a0a0f]"
            >
              <RatingScreen
                ride={activeRide as any}
                onSubmit={handleRating}
                onSkip={() => navigate("/")}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {isSpectator && activeRide && ["completed", "cancelled"].includes(activeRide.status) && (
          <div className="absolute inset-0 z-[100] bg-black/90 backdrop-blur-md flex items-center justify-center p-6">
            <div className="bg-[#111118] border border-white/10 rounded-3xl p-8 max-w-sm w-full text-center space-y-6 shadow-2xl">
              <div className="mx-auto w-16 h-16 rounded-full flex items-center justify-center text-3xl bg-neutral-800 border border-neutral-700">
                {activeRide.status === "completed" ? "🎉" : "⚠️"}
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-black text-white uppercase tracking-wider">
                  {activeRide.status === "completed" ? "SAFARI IMEKAMILIKA" : "SAFARI IMEGHAIRIWA"}
                </h2>
                <p className="text-xs text-[#8A8FA8] leading-relaxed">
                  {activeRide.status === "completed" 
                    ? "Safari hii imekamilika salama. Asante kwa kumpasha na kumfuatilia safari yake kuanzia mwanzo hadi mwisho!"
                    : "Safari hii imeghairiwa na dereva au msafiri. Asante kwa kufuatilia."}
                </p>
              </div>
              <button
                onClick={() => navigate("/")}
                className="w-full bg-white/5 border border-white/10 hover:bg-white/10 text-white rounded-2xl py-3 text-xs font-black uppercase tracking-wider transition-all"
              >
                Nenda Mwanzo
              </button>
            </div>
          </div>
        )}

        {step === "timeout" && (
          <div className="absolute inset-0 z-[100] bg-[#0a0a0f] flex flex-col items-center justify-center p-8 text-center">
            <div className="w-20 h-20 bg-red-500/10 rounded-full flex items-center justify-center text-red-500 mb-8 border border-red-500/30">
              <AlertCircle className="w-10 h-10" />
            </div>
            <h2 className="text-2xl font-black text-[#f0eeff] mb-4">
              Usafiri Haukupatikana
            </h2>
            <p className="text-[#8A8FA8] text-sm font-semibold mb-12 max-w-md">
              Samahani, usafiri wa {selectedRide?.name || 'Gari'} haukupatikana katika eneo lako kwa sasa. Madereva wote wako mbali au wanahudumia wateja wengine. Tafadhali jaribu tena au chagua aina nyingine ya usafiri.
            </p>

            <div className="w-full max-w-xs space-y-4">
              <button
                onClick={handleRetry}
                className="w-full h-14 bg-white text-[#0a0a0f] rounded-[50px] font-black uppercase tracking-widest text-xs shadow-lg active:scale-95 transition-transform"
              >
                Jaribu Tena
              </button>
              <button
                onClick={() => {
                  setStep("map");
                  setRideId(null);
                }}
                className="w-full text-[10px] font-black text-[#6b6b8a] uppercase tracking-widest py-4 transition-colors hover:text-[#f0eeff]"
              >
                Chagua Usafiri Mwingine
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Spectator Loading Overlay for Guest Viewers */}
      <AnimatePresence>
        {isSpectator && !activeRide && (
          <motion.div
            key="spectator-loading"
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className="absolute bottom-6 left-6 right-6 z-[120] bg-[#0A0C14]/95 backdrop-blur-[20px] border border-white/10 rounded-3xl p-6 shadow-2xl flex flex-col items-center text-center font-sans pointer-events-auto"
          >
            <Loader2 className="w-8 h-8 text-[#00E5A0] animate-spin mb-3" />
            <h3 className="text-sm font-black text-white uppercase tracking-wider mb-1">
              INAPAKIA SAFARI...
            </h3>
            <p className="text-[10px] text-[#8a8fa8] font-bold uppercase tracking-widest leading-relaxed">
              Tunaunganisha kwenye safari ya mshiriki wako kwa njia ya setilaiti
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Chat Overlay */}
      <AnimatePresence>
        {isChatOpen && activeRide && (
          <motion.div
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            className="absolute inset-x-0 bottom-0 top-[72px] z-[200] bg-[#0a0a0f] p-4 pt-12"
          >
            <button
              onClick={() => setIsChatOpen(false)}
              className="absolute top-4 right-4 w-10 h-10 bg-[#111118] border border-[#1e1e2e] rounded-xl flex items-center justify-center z-[210] active:scale-95 transition-transform"
            >
              <CloseX className="w-6 h-6 text-[#f0eeff]" />
            </button>
            <Chat onBack={() => setIsChatOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Gharama ya Uwazi Breakdown Modal */}
      <AnimatePresence>
        {showBreakdownModal && (
          <div className="absolute inset-0 z-[250] flex items-end justify-center bg-black/80 backdrop-blur-sm p-4">
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              className="w-full max-w-sm bg-[#0E0E18] border border-white/10 rounded-[32px] p-6 text-white overflow-y-auto max-h-[85vh] shadow-[0_-10px_40px_rgba(0,0,0,0.8)] no-scrollbar space-y-5"
            >
              <div className="flex items-center justify-between border-b border-white/5 pb-4">
                <div className="flex items-center gap-2">
                  <Calculator className="w-5 h-5 text-[#7F77DD]" />
                  <h3 className="text-sm font-black uppercase tracking-wider text-white">Gharama ya Uwazi</h3>
                </div>
                <button
                  onClick={() => setShowBreakdownModal(false)}
                  className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center text-neutral-400 hover:text-white"
                >
                  <CloseX className="w-4 h-4" />
                </button>
              </div>

              {/* General Trip Info */}
              <div className="bg-[#141424] p-3.5 rounded-2xl flex justify-around text-center border border-white/5">
                <div>
                  <p className="text-[9px] text-[#8a8ab0] uppercase font-black tracking-wider">Mji & Vigezo</p>
                  <p className="text-xs font-black text-[#7F77DD] mt-1 uppercase">{selectedCity}</p>
                </div>
                <div className="w-[1px] bg-white/5" />
                <div>
                  <p className="text-[9px] text-[#8a8ab0] uppercase font-black tracking-wider">Muda wa Safari</p>
                  <p className="text-xs font-black text-white mt-1">
                    {isDestinationConfirmed && destination ? `${Math.ceil((totalDuration || 300) / 60)} DK` : "Simulasi (10 DK)"}
                  </p>
                </div>
                {waitingTime > 0 && (
                  <>
                    <div className="w-[1px] bg-white/5" />
                    <div>
                      <p className="text-[9px] text-amber-400 uppercase font-black tracking-wider">Subira</p>
                      <p className="text-xs font-black text-amber-400 mt-1">{waitingTime} DK</p>
                    </div>
                  </>
                )}
              </div>

              {/* Ride Options Breakdowns - KWA USAFIRI HUSIKA ULIOCHAGULIWA TU */}
              <div className="space-y-4">
                {rideOptions
                  .filter((ride) => ride.id === (selectedRide?.id || "mini"))
                  .map((ride) => {
                  const id = ride.id;
                  const vehicleConfig = config?.vehicles?.[id];
                  
                  // Same pricing computation as getDynamicPrice
                  const isPreRoute = !isDestinationConfirmed || !destination || !totalDistance || totalDistance <= 0;
                  const distKm = isPreRoute ? 3.0 : totalDistance / 1000;
                  const durMins = isPreRoute ? 10 : Math.ceil((totalDuration || 300) / 60) || 1;

                  // Load dynamic pricing rules for the selected city
                  const rules = getPricingRules();
                  const cityData = rules[selectedCity] || rules["Dar es Salaam"];

                  // Base rates matching city/vehicle configs or custom fields
                  const rId = id;
                  const cityRates = cityData?.rates?.[rId] || {
                    baseFare: vehicleConfig?.baseFare !== undefined ? Number(vehicleConfig.baseFare) : (rId === 'mini' ? 1000 : rId === 'bajaj' ? 500 : 300),
                    pricePerKm: vehicleConfig?.pricePerKm !== undefined ? Number(vehicleConfig.pricePerKm) : (rId === 'mini' ? 800 : rId === 'bajaj' ? 500 : 350),
                    pricePerMin: vehicleConfig?.pricePerMin !== undefined ? Number(vehicleConfig.pricePerMin) : (rId === 'mini' ? 100 : 0),
                    waitingRate: rId === 'mini' ? 120 : rId === 'bajaj' ? 50 : 30,
                    surgeRush: 1.25,
                    surgeRain: 1.5
                  };

                  const baseFare = cityRates.baseFare;
                  const pricePerKm = cityRates.pricePerKm;
                  const pricePerMin = cityRates.pricePerMin;

                  const kmCost = distKm * pricePerKm;
                  const minCost = durMins * pricePerMin;

                  const waitingRate = cityRates.waitingRate !== undefined ? cityRates.waitingRate : (rId === "mini" ? 120 : rId === "bajaj" ? 50 : 30);
                  const waitingCost = waitingTime * waitingRate;

                  // Surge factor
                  let surgeMultiplier = 1.0;
                  if (surgeLevel === "rush") {
                    surgeMultiplier = cityRates.surgeRush !== undefined ? cityRates.surgeRush : 1.25;
                  } else if (surgeLevel === "rain") {
                    surgeMultiplier = cityRates.surgeRain !== undefined ? cityRates.surgeRain : 1.5;
                  }

                  const nm = cityData?.nightMultiplier !== undefined ? Number(cityData.nightMultiplier) : 1.15;
                  const taxRate = cityData?.taxActive !== false && cityData?.taxRate > 0 ? Number(cityData.taxRate) : 0;

                  return (
                    <div 
                      key={ride.id} 
                      className="p-5 rounded-3xl bg-gradient-to-b from-[#141426] to-[#0D0D17] border border-indigo-500/30 shadow-[0_0_25px_rgba(127,119,221,0.2)] space-y-4"
                    >
                      {/* Hero card badge */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 bg-emerald-500/20 border border-emerald-500/40 px-3 py-1 rounded-full">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          <span className="text-[9px] font-black uppercase tracking-wider text-emerald-300">
                            Mchanganuo Halisi wa {ride.name}
                          </span>
                        </div>
                        <span className="text-[9px] font-bold text-neutral-400">0% Gharama Zilizojificha</span>
                      </div>

                      {/* Vehicle summary header */}
                      <div className="flex items-center justify-between py-2 border-b border-white/10">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center overflow-hidden shrink-0 shadow-inner">
                            {ride.imageUrl ? (
                              <img src={ride.imageUrl} className="w-10 h-10 object-contain drop-shadow" referrerPolicy="no-referrer" alt={ride.name} />
                            ) : (
                              <span className="text-xl">{ride.image || (id === 'mini' ? '🚗' : id === 'bajaj' ? '🛺' : '🏍️')}</span>
                            )}
                          </div>
                          <div>
                            <h4 className="text-sm font-black uppercase tracking-wide text-white">{ride.name}</h4>
                            <p className="text-[9px] text-indigo-300 font-bold uppercase">{ride.sub} • Abiria {ride.capacity}</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-[9px] text-neutral-400 uppercase font-black tracking-wider">Jumla ya Gharama</p>
                          <span className="text-base font-black text-emerald-400">
                            TZS {ride.price.toLocaleString()}
                          </span>
                        </div>
                      </div>

                      {/* Breakdown Rows */}
                      <div className="space-y-2 text-xs text-neutral-300 font-medium">
                        {/* Base Fare */}
                        <div className="flex justify-between items-center bg-white/[0.03] p-2.5 rounded-xl border border-white/5">
                          <span className="text-neutral-300 font-semibold">1. Kuanza Safari (Base Fare):</span>
                          <span className="font-bold text-white">TZS {Math.round(baseFare).toLocaleString()}</span>
                        </div>

                        {/* Distance Cost */}
                        <div className="flex justify-between items-center bg-white/[0.03] p-2.5 rounded-xl border border-white/5">
                          <span className="text-neutral-300 font-semibold">
                            2. Kilometa ({distKm.toFixed(1)} KM × {Math.round(pricePerKm)} TZS):
                          </span>
                          <span className="font-bold text-white">TZS {Math.round(kmCost).toLocaleString()}</span>
                        </div>

                        {/* Duration Cost */}
                        <div className="flex justify-between items-center bg-white/[0.03] p-2.5 rounded-xl border border-white/5">
                          <span className="text-neutral-300 font-semibold">
                            3. Muda njiani ({durMins} Dk × {pricePerMin} TZS):
                          </span>
                          {pricePerMin === 0 ? (
                            <span className="text-[9px] text-emerald-300 bg-emerald-500/20 border border-emerald-500/30 px-2.5 py-1 rounded-full font-black uppercase">
                              Trafiki Bure 🎉 (0 TZS)
                            </span>
                          ) : (
                            <span className="font-bold text-white">TZS {Math.round(minCost).toLocaleString()}</span>
                          )}
                        </div>

                        {/* Waiting Time Cost (Muda wa Subira) */}
                        {waitingTime > 0 && (
                          <div className="flex justify-between items-center bg-amber-500/10 border border-amber-500/20 p-2.5 rounded-xl text-amber-300">
                            <span className="font-semibold">4. Subira ({waitingTime} Dk × {waitingRate} TZS):</span>
                            <span className="font-bold">+ TZS {waitingCost.toLocaleString()}</span>
                          </div>
                        )}

                        {/* Code for City Taxes */}
                        {taxRate > 0 && (
                          <div className="flex justify-between items-center bg-emerald-500/10 border border-emerald-500/20 p-2.5 rounded-xl text-emerald-300">
                            <span className="font-semibold">Tozo/Kodi ({cityData.taxName || "Kodi"} - {taxRate}%):</span>
                            <span className="font-bold">Imejumuishwa</span>
                          </div>
                        )}

                        {/* Surcharges info row */}
                        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/5">
                          {isNightSurcharge && (
                            <span className="text-[9px] text-indigo-300 bg-indigo-500/20 border border-indigo-500/30 px-2.5 py-1 rounded-full font-black uppercase tracking-wider">
                              Usiku ({nm}x Nomino)
                            </span>
                          )}
                          {surgeLevel !== "normal" && (
                            <span className="text-[9px] text-amber-300 bg-amber-500/20 border border-amber-500/30 px-2.5 py-1 rounded-full font-black uppercase tracking-wider">
                              Uhitaji Surcharge ({surgeMultiplier}x)
                            </span>
                          )}
                          <span className="text-[9px] text-neutral-300 bg-white/10 px-2.5 py-1 rounded-full font-black uppercase tracking-wider">
                            Mji: {selectedCity}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Informative Swahili explanation of why it is different */}
              <div className="bg-[#141424] border border-[#7F77DD]/30 p-4 rounded-2.5xl space-y-1.5">
                <h4 className="text-[10px] font-black text-[#7F77DD] uppercase tracking-wide">💡 UWIANO WA HAKI ZA PAPO HAPO:</h4>
                <p className="text-[10px] text-neutral-200 leading-relaxed font-semibold">
                  Sisi ni waigizaji kulingana na miji mbalimbali nchini Tanzania. <strong>Dar es Salaam</strong> ina nauli ya kawaida, <strong>Arusha</strong> imeongezwa kutokana na milima, huku miji ya <strong>Dodoma</strong> na <strong>Mwanza</strong> ikileta unafuu zaidi! Pia kwa Pikipiki na Bajaji, <strong>hutozwi hela ya foleni</strong> hata kidogo!
                </p>
              </div>

              <button
                onClick={() => setShowBreakdownModal(false)}
                className="w-full py-4 bg-gradient-to-r from-[#7F77DD] to-[#6056d6] hover:from-[#6d64d1] hover:to-[#5349c2] text-white rounded-2.5xl text-xs font-black uppercase tracking-widest shadow-lg active:scale-95 transition-all"
              >
                FUNGA MCHANGANUO NA ENDELEA
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* PASSENGER SELECTION MODAL */}
      <AnimatePresence>
        {showPassengerModal && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowPassengerModal(false)}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />

            {/* Modal Box */}
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: "spring", damping: 25, stiffness: 350 }}
              className="relative w-full max-w-sm bg-white border border-neutral-200 shadow-2xl rounded-[28px] p-6 overflow-hidden z-10 flex flex-col gap-5"
            >
              {passengerStep === 'who' ? (
                <>
                  <div className="text-center relative">
                    <h3 className="text-[10px] font-black text-neutral-400 uppercase tracking-[0.15em] mb-0.5">
                      Nani Anasafiri?
                    </h3>
                    <h2 className="text-sm font-black text-neutral-800 uppercase tracking-wider">
                      Who will be seated?
                    </h2>
                    
                    <button
                      onClick={() => setShowPassengerModal(false)}
                      className="absolute right-0 top-0 p-1 text-neutral-400 hover:text-neutral-600 transition-colors"
                    >
                      <CloseX className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Options Grid */}
                  <div className="grid grid-cols-2 gap-3.5 my-1">
                    {/* Someone Else Option */}
                    <button
                      onClick={() => {
                        setPassengerType('someone_else');
                        const defaultName = profile?.displayName || auth.currentUser?.displayName || "";
                        let defaultPhone = profile?.phoneNumber || "";
                        if (defaultPhone.startsWith("+255")) {
                          defaultPhone = defaultPhone.slice(4);
                        } else if (defaultPhone.startsWith("255")) {
                          defaultPhone = defaultPhone.slice(3);
                        }
                        if (passengerName === defaultName) setPassengerName('');
                        if (passengerPhone === defaultPhone) setPassengerPhone('');
                        setPassengerStep('details');
                      }}
                      className={`p-4 rounded-2.5xl border-2 transition-all flex flex-col items-center gap-2.5 group relative cursor-pointer ${
                        passengerType === 'someone_else'
                          ? "bg-indigo-50/60 border-indigo-600 shadow-sm scale-[1.02]"
                          : "bg-white border-neutral-200 hover:border-neutral-300"
                      }`}
                    >
                      <div className={`w-14 h-14 rounded-full flex items-center justify-center transition-all ${
                        passengerType === 'someone_else'
                          ? "bg-indigo-600 text-white"
                          : "bg-neutral-100 text-neutral-500"
                      }`}>
                        <UserPlus className="w-6 h-6" />
                      </div>
                      
                      <div className="text-center">
                        <p className={`text-[10px] font-black uppercase tracking-wider ${
                          passengerType === 'someone_else' ? "text-indigo-600" : "text-neutral-500"
                        }`}>
                          Mtu Mwingine
                        </p>
                        <p className="text-[8.5px] text-neutral-400 font-bold mt-0.5">
                          Someone Else
                        </p>
                      </div>

                      {passengerType === 'someone_else' && (
                        <div className="absolute top-2 right-2 w-4 h-4 rounded-full bg-indigo-600 flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 text-white" />
                        </div>
                      )}
                    </button>

                    {/* You Option */}
                    <button
                      onClick={() => {
                        setPassengerType('you');
                        const defaultName = profile?.displayName || auth.currentUser?.displayName || "Mteja";
                        let defaultPhone = profile?.phoneNumber || "";
                        if (defaultPhone.startsWith("+255")) {
                          defaultPhone = defaultPhone.slice(4);
                        } else if (defaultPhone.startsWith("255")) {
                          defaultPhone = defaultPhone.slice(3);
                        }
                        
                        setPassengerName(passengerName || defaultName);
                        setPassengerPhone(passengerPhone || defaultPhone);
                        setShowPassengerModal(false);
                        confirmBooking();
                      }}
                      className={`p-4 rounded-2.5xl border-2 transition-all flex flex-col items-center gap-2.5 group relative cursor-pointer ${
                        passengerType === 'you'
                          ? "bg-emerald-50 border-emerald-500 shadow-sm scale-[1.02]"
                          : "bg-white border-neutral-200 hover:border-neutral-300"
                      }`}
                    >
                      <div className={`w-14 h-14 rounded-full flex items-center justify-center transition-all ${
                        passengerType === 'you'
                          ? "bg-emerald-500 text-white"
                          : "bg-neutral-100 text-neutral-500"
                      }`}>
                        <User className="w-6 h-6" />
                      </div>

                      <div className="text-center">
                        <p className={`text-[10px] font-black uppercase tracking-wider ${
                          passengerType === 'you' ? "text-emerald-600" : "text-neutral-500"
                        }`}>
                          Wewe
                        </p>
                        <p className="text-[8.5px] text-neutral-400 font-bold mt-0.5">
                          You
                        </p>
                      </div>

                      {passengerType === 'you' && (
                        <div className="absolute top-2 right-2 w-4 h-4 rounded-full bg-emerald-500 flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 text-white" />
                        </div>
                      )}
                    </button>
                  </div>

                  <p className="text-[9px] text-neutral-500 font-semibold text-center leading-normal px-2">
                    Confirm the customer & make sure the trip information / Thibitisha mteja na uhakikishe taarifa za safari
                  </p>

                  <button
                    onClick={() => {
                      if (passengerType === 'you') {
                        const defaultName = profile?.displayName || auth.currentUser?.displayName || "Mteja";
                        let defaultPhone = profile?.phoneNumber || "";
                        if (defaultPhone.startsWith("+255")) {
                          defaultPhone = defaultPhone.slice(4);
                        } else if (defaultPhone.startsWith("255")) {
                          defaultPhone = defaultPhone.slice(3);
                        }
                        
                        setPassengerName(passengerName || defaultName);
                        setPassengerPhone(passengerPhone || defaultPhone);
                        setShowPassengerModal(false);
                        confirmBooking();
                      } else {
                        const defaultName = profile?.displayName || auth.currentUser?.displayName || "";
                        let defaultPhone = profile?.phoneNumber || "";
                        if (defaultPhone.startsWith("+255")) {
                          defaultPhone = defaultPhone.slice(4);
                        } else if (defaultPhone.startsWith("255")) {
                          defaultPhone = defaultPhone.slice(3);
                        }

                        if (passengerName === defaultName) {
                          setPassengerName('');
                        }
                        if (passengerPhone === defaultPhone) {
                          setPassengerPhone('');
                        }
                        setPassengerStep('details');
                      }
                    }}
                    className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-black text-xs uppercase tracking-widest active:scale-95 transition-all shadow-md cursor-pointer"
                  >
                    Next / Endelea
                  </button>
                </>
              ) : (
                <>
                  <div className="text-center relative">
                    <h3 className="text-[10px] font-black text-neutral-400 uppercase tracking-[0.15em] mb-0.5">
                      {passengerType === 'you' ? "Taarifa Zako" : "Taarifa za Msafiri"}
                    </h3>
                    <h2 className="text-sm font-black text-neutral-800 uppercase tracking-wider">
                      {passengerType === 'you' ? "Verify Your Details" : "Ride Information"}
                    </h2>
                    
                    <button
                      onClick={() => setPassengerStep('who')}
                      className="absolute left-0 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-600 transition-colors"
                      title="Rudi Nyuma"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Input Fields */}
                  <div className="flex flex-col gap-3.5 my-1">
                    {/* Name Input */}
                    <div className="flex flex-col gap-1.5">
                      <label className="text-[8.5px] font-black uppercase text-neutral-500 tracking-wider pl-1">
                        {passengerType === 'you' ? "Jina Lako / Your Name" : "Jina la Msafiri / Passenger Name"}
                      </label>
                      <div className="bg-neutral-50 border border-neutral-200 rounded-2xl p-3 flex items-center gap-3 focus-within:border-indigo-500/50 transition-colors">
                        <User className="w-4 h-4 text-neutral-400" />
                        <input
                          type="text"
                          value={passengerName}
                          onChange={(e) => setPassengerName(e.target.value)}
                          placeholder="Andika Jina / Enter Name..."
                          className="bg-transparent text-xs font-black text-neutral-800 w-full outline-none placeholder:text-neutral-400"
                        />
                      </div>
                    </div>

                    {/* Contact Number Input */}
                    <div className="flex flex-col gap-1.5">
                      <label className="text-[8.5px] font-black uppercase text-neutral-500 tracking-wider pl-1">
                        {passengerType === 'you' ? "Namba Yako ya Simu / Your Number" : "Namba ya Simu / Contact Number"}
                      </label>
                      <div className="bg-neutral-50 border border-neutral-200 rounded-2xl p-3 flex items-center gap-3 focus-within:border-indigo-500/50 transition-colors">
                        <div className="flex items-center gap-1.5 shrink-0 pr-2 border-r border-neutral-200 select-none">
                          <span className="text-xs">🇹🇿</span>
                          <span className="text-xs font-black text-neutral-500">+255</span>
                        </div>
                        <input
                          type="tel"
                          value={passengerPhone}
                          onChange={(e) => setPassengerPhone(e.target.value)}
                          placeholder="Andika Namba / Enter Contact..."
                          className="bg-transparent text-xs font-black text-neutral-800 w-full outline-none placeholder:text-neutral-400"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Selected Ride & Payment Method Preview */}
                  {selectedRide && (
                    <div className="bg-neutral-100 dark:bg-neutral-800/80 p-3 rounded-2xl flex items-center justify-between text-xs border border-neutral-200/60 dark:border-neutral-700">
                      <div className="flex items-center gap-2.5">
                        <span className="text-xl">{selectedRide.image || '🚗'}</span>
                        <div>
                          <p className="font-black text-[11px] uppercase text-neutral-800 dark:text-neutral-200">{selectedRide.name}</p>
                          <p className="text-[9.5px] text-neutral-500 dark:text-neutral-400 font-semibold">
                            {paymentMethod === 'cash' ? '💵 Pesa Taslimu' : paymentMethod === 'mobile_money' ? `📱 ${selectedMobileOperator === 'mpesa' ? 'Vodacom M-Pesa' : selectedMobileOperator === 'tigopesa' ? 'Tigo Pesa' : selectedMobileOperator === 'airtel' ? 'Airtel Money' : 'HaloPesa'}` : paymentMethod === 'wallet' ? '👛 Papo Mkoba' : paymentMethod === 'card' ? '💳 Kadi ya Benki' : '📡 NFC Tap & Pay'}
                          </p>
                        </div>
                      </div>
                      <span className="font-black text-emerald-600 dark:text-emerald-400 font-mono text-xs">
                        TZS {selectedRide.price.toLocaleString()}
                      </span>
                    </div>
                  )}

                  <p className="text-[9px] text-neutral-500 font-semibold text-center leading-normal px-2">
                    {passengerType === 'you'
                      ? "Hakikisha jina na namba yako ya simu ni sahihi ili dereva akupigie simu pindi akifika."
                      : "Msafiri atapokea maelezo ya gari na dereva kwa njia ya ujumbe (SMS)."}
                  </p>

                  <button
                    onClick={() => {
                      if (!passengerName.trim()) {
                        toast.error(passengerType === 'you' ? "Tafadhali andika jina lako! 👤" : "Tafadhali andika jina la msafiri! 👤");
                        return;
                      }
                      if (!passengerPhone.trim()) {
                        toast.error(passengerType === 'you' ? "Tafadhali andika namba yako ya simu! 📞" : "Tafadhali andika namba ya simu ya msafiri! 📞");
                        return;
                      }
                      setShowPassengerModal(false);
                      confirmBooking();
                    }}
                    className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-black text-xs uppercase tracking-widest active:scale-95 transition-all shadow-md"
                  >
                    Done / Thibitisha
                  </button>
                </>
              )}
            </motion.div>
          </div>
        )}

        {/* Modern Share Papo Hapo / Earn TZS 1,000 Referral & Voucher Modal */}
        {showShareModal && (
          <div className="fixed inset-0 z-[999999] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, y: 100 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 100 }}
              className={`w-full max-w-md rounded-t-[32px] sm:rounded-[32px] p-6 shadow-2xl border max-h-[90dvh] overflow-y-auto space-y-5 ${
                theme === 'dark' ? 'bg-[#111118] border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900'
              }`}
            >
              {/* Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center text-xl font-bold border border-emerald-500/20">
                    🎁
                  </div>
                  <div>
                    <h3 className="text-base font-black tracking-tight flex items-center gap-2">
                      Share Papo Hapo • Zawadi
                      <span className="text-[9px] bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 rounded-full font-black uppercase">
                        TZS 1,000
                      </span>
                    </h3>
                    <p className="text-[11px] text-neutral-400 font-semibold">
                      Alika marafiki na ujipatie vocha ya punguzo
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowShareModal(false)}
                  className="w-9 h-9 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-500 flex items-center justify-center active:scale-95 transition-all"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Highlight Promo Card */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-600 via-teal-600 to-emerald-700 text-white shadow-lg space-y-2 relative overflow-hidden">
                <div className="absolute -right-2 -bottom-2 text-6xl opacity-15 pointer-events-none select-none">
                  🎁
                </div>
                <span className="text-[9px] font-black uppercase bg-amber-400 text-neutral-950 px-2.5 py-0.5 rounded-full tracking-wider">
                  Ofa ya Mwaliko
                </span>
                <h4 className="text-sm sm:text-base font-black leading-snug">
                  Jipatie Vocha ya TZS 1,000 kwa kila rafiki anayesafiri!
                </h4>
                <p className="text-xs text-emerald-100 leading-relaxed font-medium">
                  Rafiki yako anapata <strong className="text-white font-black">punguzo la TZS 1,000</strong> kwenye safari yake ya kwanza, na wewe unazawadiwa <strong className="text-white font-black">TZS 1,000</strong> kwenye pochi yako ya Papo Hapo mara moja!
                </p>
              </div>

              {/* Referral Code Box */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-neutral-400 uppercase tracking-wider block">
                  Kodi Yako ya Mwaliko (Referral Code)
                </label>
                <div className={`p-3 rounded-2xl border flex items-center justify-between ${
                  theme === 'dark' ? 'bg-neutral-900 border-neutral-800' : 'bg-neutral-50 border-neutral-200'
                }`}>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base font-black tracking-widest text-emerald-600 dark:text-emerald-400 animate-rubberBand">
                      PAPO-TZ1000
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText("PAPO-TZ1000");
                      toast.success("Kodi ya mwaliko 'PAPO-TZ1000' imenakiliwa! 📋");
                    }}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 active:scale-95 transition-all shadow-sm"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Nakili</span>
                  </button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const text = `Habari! Tumia huduma ya usafiri wa Papo Hapo (Bodaboda, Bajaj & Teksi) na upate punguzo la TZS 1,000 kwenye safari yako ya kwanza kwa kutumia kodi yangu: PAPO-TZ1000. Fungua hapa: ${window.location.origin}`;
                    const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
                    window.open(whatsappUrl, '_blank');
                    toast.success("Inafungua WhatsApp kushiriki mwaliko... 💬");
                  }}
                  className="w-full py-3.5 px-4 rounded-2xl bg-[#25D366] hover:bg-[#20bd5a] text-white font-black text-xs flex items-center justify-center gap-2 shadow-md active:scale-95 transition-all"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Shiriki WhatsApp</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const text = `Habari! Tumia huduma ya usafiri wa Papo Hapo (Bodaboda, Bajaj & Teksi) na upate punguzo la TZS 1,000 kwenye safari yako ya kwanza kwa kutumia kodi yangu: PAPO-TZ1000. Fungua hapa: ${window.location.origin}`;
                    if (navigator.share) {
                      navigator.share({
                        title: 'Papo Hapo - Usafiri Haraka & Nafuu',
                        text: text,
                        url: window.location.origin,
                      }).catch(() => {});
                    } else {
                      navigator.clipboard?.writeText(text);
                      toast.success("Ujumbe wa mwaliko umenakiliwa! Shiriki sasa hivi na marafiki 🎁");
                    }
                  }}
                  className="w-full py-3.5 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs flex items-center justify-center gap-2 shadow-md active:scale-95 transition-all"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Njia Nyingine (Share)</span>
                </button>
              </div>

              {/* Benefits breakdown */}
              <div className={`p-3.5 rounded-2xl border text-xs space-y-2 ${
                theme === 'dark' ? 'bg-neutral-900/50 border-neutral-800/80 text-neutral-300' : 'bg-neutral-50/80 border-neutral-200/60 text-neutral-700'
              }`}>
                <p className="font-bold text-[10.5px] uppercase tracking-wider text-neutral-400">Jinsi Inavyofanya Kazi:</p>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-emerald-500 font-black">1.</span>
                  <span>Tuma kodi au kiunganishi chako kwa marafiki na familia.</span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-emerald-500 font-black">2.</span>
                  <span>Rafiki akipanda safari yake ya kwanza, anapata punguzo la TZS 1,000.</span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-emerald-500 font-black">3.</span>
                  <span>Unapokea vocha ya TZS 1,000 ya papo hapo kutumia kwenye Bodaboda au Teksi!</span>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Saved Addresses Modal (Maeneo Yangu) */}
      <SavedAddressesModal
        isOpen={showSavedAddressesModal}
        onClose={() => setShowSavedAddressesModal(false)}
        onSelectAddress={handleSelectSavedAddress}
        userId={user?.uid}
        currentLocationName={pickup}
        currentLocationCoords={pickupPos}
      />

      {/* Favorite Drivers Modal (Madereva Ninaowapenda) */}
      <FavoriteDriversModal
        isOpen={showFavoriteDriversModal}
        onClose={() => setShowFavoriteDriversModal(false)}
        onSelectDriverForBooking={handleSelectDriverForBooking}
        userId={user?.uid}
      />

      {/* 1. Payment Method Popup Modal (Aina ya Malipo) */}
      <AnimatePresence>
        {showPaymentModal && (
          <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className={`w-full max-w-sm rounded-3xl p-5 border shadow-2xl space-y-4 overflow-hidden ${
                theme === 'dark' ? 'bg-[#151520] border-neutral-800 text-white' : 'bg-white border-neutral-200 text-neutral-900'
              }`}
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-3 border-b border-neutral-200/80 dark:border-neutral-800">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black leading-tight">Aina ya Malipo</h3>
                    <p className="text-[10px] text-neutral-500 dark:text-neutral-400 font-medium">Chagua jinsi ya kulipia safari yako</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center transition-all cursor-pointer"
                >
                  <CloseX className="w-4 h-4 text-neutral-500" />
                </button>
              </div>

              {/* Payment Methods Options */}
              <div className="space-y-2 max-h-[60vh] overflow-y-auto no-scrollbar">
                {/* 1. Pesa Taslimu (Cash) */}
                <div
                  onClick={() => setPaymentMethod('cash')}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                    paymentMethod === 'cash'
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-500 ring-2 ring-emerald-500/20 shadow-xs'
                      : (theme === 'dark' ? 'bg-neutral-900/60 border-neutral-800 hover:border-neutral-700' : 'bg-neutral-50 border-neutral-200 hover:border-neutral-300')
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
                      <Banknote className="w-5 h-5 stroke-[2.2]" />
                    </div>
                    <div>
                      <p className="text-xs font-black">Pesa Taslimu (Cash)</p>
                      <p className="text-[10px] text-neutral-500 dark:text-neutral-400 font-medium">Lipa dereva mkononi mwisho wa safari</p>
                    </div>
                  </div>
                  <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                    paymentMethod === 'cash' ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-neutral-300 dark:border-neutral-700'
                  }`}>
                    {paymentMethod === 'cash' && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                </div>

                {/* 2. Lipa kwa Simu (Mobile Money) */}
                <div
                  onClick={() => setPaymentMethod('mobile_money')}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer space-y-2.5 ${
                    paymentMethod === 'mobile_money'
                      ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-500 ring-2 ring-indigo-500/20 shadow-xs'
                      : (theme === 'dark' ? 'bg-neutral-900/60 border-neutral-800 hover:border-neutral-700' : 'bg-neutral-50 border-neutral-200 hover:border-neutral-300')
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-900/50 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                        <Smartphone className="w-5 h-5 stroke-[2.2]" />
                      </div>
                      <div>
                        <p className="text-xs font-black">Lipa kwa Simu (Mobile Money)</p>
                        <p className="text-[10px] text-neutral-500 dark:text-neutral-400 font-medium">M-Pesa, Tigo Pesa, Airtel, HaloPesa</p>
                      </div>
                    </div>
                    <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                      paymentMethod === 'mobile_money' ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-neutral-300 dark:border-neutral-700'
                    }`}>
                      {paymentMethod === 'mobile_money' && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>
                  </div>

                  {/* Network Operator pills */}
                  {paymentMethod === 'mobile_money' && (
                    <div className="pt-2 border-t border-indigo-200/60 dark:border-indigo-900/60 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      {[
                        { id: 'mpesa', name: 'M-Pesa', emoji: '🔴' },
                        { id: 'tigopesa', name: 'Tigo Pesa', emoji: '🔵' },
                        { id: 'airtel', name: 'Airtel', emoji: '🔴' },
                        { id: 'halopesa', name: 'HaloPesa', emoji: '🟠' },
                      ].map((op) => (
                        <button
                          key={op.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedMobileOperator(op.id as any);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[9.5px] font-black whitespace-nowrap transition-all border flex items-center gap-1 cursor-pointer ${
                            selectedMobileOperator === op.id
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-white dark:bg-neutral-850 text-neutral-600 dark:text-neutral-400 border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100'
                          }`}
                        >
                          <span>{op.emoji}</span>
                          <span>{op.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* 3. Papo Mkoba (Wallet) */}
                <div
                  onClick={() => setPaymentMethod('wallet')}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                    paymentMethod === 'wallet'
                      ? 'bg-amber-50/80 dark:bg-amber-950/40 border-amber-500 ring-2 ring-amber-500/20 shadow-xs'
                      : (theme === 'dark' ? 'bg-neutral-900/60 border-neutral-800 hover:border-neutral-700' : 'bg-neutral-50 border-neutral-200 hover:border-neutral-300')
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
                      <Wallet className="w-5 h-5 stroke-[2.2]" />
                    </div>
                    <div>
                      <p className="text-xs font-black">Papo Mkoba (Wallet App)</p>
                      <p className="text-[10px] text-neutral-500 dark:text-neutral-400 font-medium">Lipa haraka kwa salio la app</p>
                    </div>
                  </div>
                  <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                    paymentMethod === 'wallet' ? 'border-amber-500 bg-amber-500 text-white' : 'border-neutral-300 dark:border-neutral-700'
                  }`}>
                    {paymentMethod === 'wallet' && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                </div>

                {/* 4. Kadi ya Benki (Card) */}
                <div
                  onClick={() => setPaymentMethod('card')}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                    paymentMethod === 'card'
                      ? 'bg-blue-50/80 dark:bg-blue-950/40 border-blue-500 ring-2 ring-blue-500/20 shadow-xs'
                      : (theme === 'dark' ? 'bg-neutral-900/60 border-neutral-800 hover:border-neutral-700' : 'bg-neutral-50 border-neutral-200 hover:border-neutral-300')
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-300 flex items-center justify-center shrink-0">
                      <CreditCard className="w-5 h-5 stroke-[2.2]" />
                    </div>
                    <div>
                      <p className="text-xs font-black">Kadi ya Benki (Visa / Mastercard)</p>
                      <p className="text-[10px] text-neutral-500 dark:text-neutral-400 font-medium">Salama na rahisi kielektroniki</p>
                    </div>
                  </div>
                  <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                    paymentMethod === 'card' ? 'border-blue-600 bg-blue-600 text-white' : 'border-neutral-300 dark:border-neutral-700'
                  }`}>
                    {paymentMethod === 'card' && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                </div>

                {/* 5. NFC Tap & Pay (Gusa Simu / Kadi ya NFC) */}
                <div
                  onClick={() => setPaymentMethod('nfc')}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer space-y-2.5 ${
                    paymentMethod === 'nfc'
                      ? 'bg-teal-50/90 dark:bg-teal-950/40 border-teal-500 ring-2 ring-teal-500/20 shadow-xs'
                      : (theme === 'dark' ? 'bg-neutral-900/60 border-neutral-800 hover:border-neutral-700' : 'bg-neutral-50 border-neutral-200 hover:border-neutral-300')
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-teal-100 dark:bg-teal-900/50 text-teal-600 dark:text-teal-300 flex items-center justify-center shrink-0">
                        <Radio className="w-5 h-5 stroke-[2.2] animate-pulse" />
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-xs font-black">NFC Tap & Pay (Gusa Simu / Kadi)</p>
                          <span className={`px-1.5 py-0.5 rounded-full text-[8.5px] font-black ${
                            hasNfcSupport 
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30' 
                              : 'bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20'
                          }`}>
                            {hasNfcSupport ? 'NFC Chip Ipo ✅' : 'Contactless 📡'}
                          </span>
                        </div>
                        <p className="text-[10px] text-neutral-500 dark:text-neutral-400 font-medium">
                          {hasNfcSupport
                            ? 'Simu yako ina NFC! Gusa nyuma ya simu ya dereva kulipa bila intaneti'
                            : 'Gusa kadi ya NFC au simu ya dereva kwa mguso (0% makato)'}
                        </p>
                      </div>
                    </div>
                    <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                      paymentMethod === 'nfc' ? 'border-teal-600 bg-teal-600 text-white' : 'border-neutral-300 dark:border-neutral-700'
                    }`}>
                      {paymentMethod === 'nfc' && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>
                  </div>

                  {/* NFC Info & Live Sensor Test Strip */}
                  {paymentMethod === 'nfc' && (
                    <div className="pt-2 border-t border-teal-200/60 dark:border-teal-900/60 space-y-2">
                      <div className="flex items-center justify-between text-[9.5px]">
                        <span className="text-neutral-500 dark:text-neutral-400">Hali ya Simu Yako:</span>
                        <span className="font-black text-teal-600 dark:text-teal-400 flex items-center gap-1">
                          <span className={`w-1.5 h-1.5 rounded-full ${hasNfcSupport ? 'bg-emerald-500 animate-ping' : 'bg-teal-500'}`} />
                          {hasNfcSupport ? 'Web NFC Chip Inatumika (Ready)' : 'Contactless SoftPOS Inatumika'}
                        </span>
                      </div>
                      <p className="text-[9.5px] text-neutral-600 dark:text-neutral-400 leading-tight">
                        Hauhitaji kutoa pesa taslimu wala kuweka PIN ya mtandao. Mwisho wa safari utagusa simu yako nyuma ya simu ya dereva na malipo yatathibitika mara moja kwa sauti na mtetemo.
                      </p>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowNfcPaymentModal(true);
                        }}
                        className="w-full py-1.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[10px] font-black flex items-center justify-center gap-1.5 transition-all shadow-xs active:scale-95 cursor-pointer"
                      >
                        <Zap className="w-3.5 h-3.5 fill-white" />
                        <span>Jaribu Kugusa NFC Sasa (Test Tap)</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Confirm Button */}
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="w-full py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-md active:scale-98 transition-all cursor-pointer"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>Thibitisha Njia ya Malipo</span>
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 2. Interactive Schedule Date/Time Picker Modal (Safari ya Badae / Miadi) */}
      <AnimatePresence>
        {showScheduleModal && (
          <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className={`w-full max-w-sm rounded-3xl p-5 border shadow-2xl space-y-4 overflow-hidden ${
                theme === 'dark' ? 'bg-[#151520] border-neutral-800 text-white' : 'bg-white border-neutral-200 text-neutral-900'
              }`}
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-3 border-b border-neutral-200/80 dark:border-neutral-800">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                    <Calendar className="w-4 h-4 stroke-[2.2]" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black leading-tight">Panga Safari (Badae)</h3>
                    <p className="text-[10px] text-neutral-500 dark:text-neutral-400 font-medium">Weka tarehe, mwezi na muda wa safari</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowScheduleModal(false)}
                  className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center transition-all cursor-pointer"
                >
                  <CloseX className="w-4 h-4 text-neutral-500" />
                </button>
              </div>

              {/* Quick Preset Shortcuts */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Vibonyezo vya Haraka:</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      clearScheduleBooking();
                      toast.success("Umechagua kusafiri Sasa Hivi (Papohapo) ⚡");
                    }}
                    className="py-1.5 px-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[10px] font-black flex items-center justify-center gap-1 active:scale-95 transition-all cursor-pointer"
                  >
                    <Zap className="w-3 h-3 stroke-[2.5]" />
                    <span>Safiri Saiv (Papohapo)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleTomorrowSchedule("08:00");
                      setShowScheduleModal(false);
                      toast.success("Miadi imewekwa: Kesho saa 08:00 Asubuhi 📅");
                    }}
                    className="py-1.5 px-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-[10px] font-black flex items-center justify-center gap-1 active:scale-95 transition-all cursor-pointer"
                  >
                    <Clock className="w-3 h-3 stroke-[2.5]" />
                    <span>Kesho 08:00 Asubuhi</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleQuickSchedule(15);
                      setShowScheduleModal(false);
                      toast.success("Miadi imewekwa: Baada ya dakika 15 ⏱️");
                    }}
                    className="py-1.5 px-2 rounded-xl bg-neutral-100 dark:bg-neutral-850 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 text-[10px] font-black flex items-center justify-center gap-1 active:scale-95 transition-all cursor-pointer"
                  >
                    <span>+15 Dk (Muda mfupi)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleQuickSchedule(60);
                      setShowScheduleModal(false);
                      toast.success("Miadi imewekwa: Baada ya saa 1 ⏱️");
                    }}
                    className="py-1.5 px-2 rounded-xl bg-neutral-100 dark:bg-neutral-850 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 text-[10px] font-black flex items-center justify-center gap-1 active:scale-95 transition-all cursor-pointer"
                  >
                    <span>+1 Saa Kutoka Sasa</span>
                  </button>
                </div>
              </div>

              {/* Set Date: Siku, Mwezi, Mwaka */}
              <div className="space-y-1.5 pt-1 border-t border-neutral-200/60 dark:border-neutral-800">
                <label className="text-[10px] font-black uppercase tracking-wider text-neutral-400">1. Chagua Tarehe (Siku, Mwezi, Mwaka):</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {/* Siku */}
                  <div>
                    <span className="text-[9px] font-bold text-neutral-500 block mb-0.5">Siku:</span>
                    <select
                      value={pickerDay}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        setPickerDay(val);
                      }}
                      className={`w-full p-2 rounded-xl text-xs font-black border outline-none cursor-pointer ${
                        theme === 'dark' ? 'bg-neutral-900 border-neutral-800 text-white' : 'bg-neutral-50 border-neutral-300 text-neutral-900'
                      }`}
                    >
                      {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                        <option key={d} value={d}>
                          Siku {d}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Mwezi */}
                  <div>
                    <span className="text-[9px] font-bold text-neutral-500 block mb-0.5">Mwezi:</span>
                    <select
                      value={pickerMonth}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        setPickerMonth(val);
                      }}
                      className={`w-full p-2 rounded-xl text-xs font-black border outline-none cursor-pointer ${
                        theme === 'dark' ? 'bg-neutral-900 border-neutral-800 text-white' : 'bg-neutral-50 border-neutral-300 text-neutral-900'
                      }`}
                    >
                      {[
                        { num: 1, name: 'Januari' },
                        { num: 2, name: 'Februari' },
                        { num: 3, name: 'Machi' },
                        { num: 4, name: 'Aprili' },
                        { num: 5, name: 'Mei' },
                        { num: 6, name: 'Juni' },
                        { num: 7, name: 'Julai' },
                        { num: 8, name: 'Agosti' },
                        { num: 9, name: 'Septemba' },
                        { num: 10, name: 'Oktoba' },
                        { num: 11, name: 'Novemba' },
                        { num: 12, name: 'Desemba' },
                      ].map((m) => (
                        <option key={m.num} value={m.num}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Mwaka */}
                  <div>
                    <span className="text-[9px] font-bold text-neutral-500 block mb-0.5">Mwaka:</span>
                    <select
                      value={pickerYear}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        setPickerYear(val);
                      }}
                      className={`w-full p-2 rounded-xl text-xs font-black border outline-none cursor-pointer ${
                        theme === 'dark' ? 'bg-neutral-900 border-neutral-800 text-white' : 'bg-neutral-50 border-neutral-300 text-neutral-900'
                      }`}
                    >
                      <option value={2026}>2026</option>
                      <option value={2027}>2027</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Set Time: Saa na Dakika */}
              <div className="space-y-1.5 pt-1 border-t border-neutral-200/60 dark:border-neutral-800">
                <label className="text-[10px] font-black uppercase tracking-wider text-neutral-400">2. Chagua Muda (Saa na Dakika):</label>
                <div className="grid grid-cols-2 gap-2">
                  {/* Saa */}
                  <div>
                    <span className="text-[9px] font-bold text-neutral-500 block mb-0.5">Saa (Hour):</span>
                    <select
                      value={pickerHour}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        setPickerHour(val);
                      }}
                      className={`w-full p-2 rounded-xl text-xs font-black border outline-none cursor-pointer ${
                        theme === 'dark' ? 'bg-neutral-900 border-neutral-800 text-white' : 'bg-neutral-50 border-neutral-300 text-neutral-900'
                      }`}
                    >
                      {Array.from({ length: 24 }, (_, i) => i).map((h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, '0')}:00 {h >= 6 && h < 12 ? '(Asubuhi)' : h >= 12 && h < 17 ? '(Mchana)' : h >= 17 && h < 20 ? '(Jioni)' : '(Usiku)'}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Dakika */}
                  <div>
                    <span className="text-[9px] font-bold text-neutral-500 block mb-0.5">Dakika (Minute):</span>
                    <select
                      value={pickerMinute}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        setPickerMinute(val);
                      }}
                      className={`w-full p-2 rounded-xl text-xs font-black border outline-none cursor-pointer ${
                        theme === 'dark' ? 'bg-neutral-900 border-neutral-800 text-white' : 'bg-neutral-50 border-neutral-300 text-neutral-900'
                      }`}
                    >
                      {[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map((m) => (
                        <option key={m} value={m}>
                          :{String(m).padStart(2, '0')} dk
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Schedule Summary Banner */}
              <div className="p-2.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <div className="text-[11px] font-black text-indigo-900 dark:text-indigo-200 min-w-0 truncate">
                  Tarehe {pickerDay} • Mwezi {pickerMonth} • {pickerYear} saa {String(pickerHour).padStart(2, '0')}:{String(pickerMinute).padStart(2, '0')}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={clearScheduleBooking}
                  className="flex-1 py-2.5 rounded-2xl bg-neutral-100 dark:bg-neutral-850 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-xs font-black flex items-center justify-center gap-1 active:scale-98 transition-all cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5 text-amber-500" />
                  <span>Safiri Saiv</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    applySchedulePicker();
                    toast.success("Tarehe na muda wa miadi vimethibitishwa! 📅");
                  }}
                  className="flex-2 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-md active:scale-98 transition-all cursor-pointer"
                >
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  <span>Thibitisha Miadi</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* PapoShare Carpool & Split Fare Modal (Lazy Loaded) */}
      {showPapoSplitModal && (
        <React.Suspense fallback={null}>
          <PapoShareSplitFareModal
            isOpen={showPapoSplitModal}
            onClose={() => setShowPapoSplitModal(false)}
            baseFare={selectedRide?.price || 8000}
            pickupAddress={pickup || "Eneo lako la kuanzia"}
            destinationAddress={destination || "Unapokwenda"}
            rideId={activeRide?.id}
            theme={theme === 'dark' ? 'dark' : 'light'}
          />
        </React.Suspense>
      )}

      {/* Passenger NFC Tap to Pay Terminal Modal (Lazy Loaded) */}
      {showNfcPaymentModal && (
        <React.Suspense fallback={null}>
          <NfcTapPaymentModal
            isOpen={showNfcPaymentModal}
            amount={Number(activeRide?.fare) || selectedRide?.price || 3500}
            rideId={activeRide?.id || rideId || undefined}
            driverName={activeRide?.driverInfo?.name || (activeRide as any)?.driver?.name || "Dereva Papo Hapo"}
            passengerName={profile?.displayName || user?.displayName || "Mteja"}
            mode="passenger"
            onClose={() => setShowNfcPaymentModal(false)}
            onSuccess={(receipt) => {
              setShowNfcPaymentModal(false);
              toast.success(`✓ Malipo ya NFC TZS ${receipt.amount.toLocaleString()} yamethibitishwa!`);
              if (step === 'completed' || step === 'arriving' || step === 'on_trip') {
                handlePayment('nfc_tap');
              }
            }}
          />
        </React.Suspense>
      )}

      {/* In-App Call Options Modal (WebRTC Voice, HD Video, or Cellular GSM) */}
      {activeRide && (
        <>
          <CallOptionsModal
            isOpen={isCallOptionsOpen}
            onClose={() => setIsCallOptionsOpen(false)}
            targetUser={{
              id: activeRide.driverId || 'driver',
              name: activeRide.driverInfo?.name || (activeRide as any)?.driver?.name || 'Dereva Papo Hapo',
              photo: activeRide.driverInfo?.photo || (activeRide as any)?.driver?.photo || '',
              role: 'driver',
              phone: activeRide.driverInfo?.phone || (activeRide as any)?.driver?.phone || '',
            }}
            onStartInAppCall={(type) => {
              setIncomingCallData(null);
              setActiveCallType(type);
              setIsWebRtcCallOpen(true);
            }}
            onCallCellPhone={() => {
              const p = activeRide.driverInfo?.phone || (activeRide as any)?.driver?.phone;
              if (p) window.open(`tel:${p}`);
            }}
          />

          {/* Floating Heads-Up Call Notification Banner */}
          {incomingCallData && (
            <IncomingCallBanner
              isOpen={showIncomingBanner && !isWebRtcCallOpen}
              caller={{
                id: incomingCallData.caller?.id || activeRide.driverId || 'driver',
                name: incomingCallData.caller?.name || activeRide.driverInfo?.name || 'Dereva Wako',
                photo: incomingCallData.caller?.photo || activeRide.driverInfo?.photo || '',
                role: 'driver',
              }}
              callType={incomingCallData.callType || activeCallType}
              onAnswer={() => {
                callNotificationService.closeNotification();
                setAutoAnswerCall(true);
                setIsWebRtcCallOpen(true);
                setShowIncomingBanner(false);
              }}
              onDecline={() => {
                callNotificationService.closeNotification();
                if (incomingCallData.id) {
                  webrtcService.declineCall(incomingCallData.id);
                }
                setIncomingCallData(null);
                setShowIncomingBanner(false);
              }}
              onExpand={() => {
                setIsWebRtcCallOpen(true);
                setShowIncomingBanner(false);
              }}
            />
          )}

          {isWebRtcCallOpen && (
            <React.Suspense fallback={null}>
              <WebRtcCallModal
                isOpen={isWebRtcCallOpen}
                onClose={() => {
                  setIsWebRtcCallOpen(false);
                  setIncomingCallData(null);
                  setAutoAnswerCall(false);
                  setShowIncomingBanner(false);
                  callNotificationService.closeNotification();
                }}
                rideId={activeRide.id || rideId || 'ride'}
                currentUser={{
                  id: user?.uid || 'passenger',
                  name: profile?.displayName || (profile as any)?.name || user?.displayName || 'Mteja',
                  photo: profile?.photoURL || user?.photoURL || '',
                  role: 'passenger',
                  phone: profile?.phone || user?.phoneNumber || '',
                }}
                otherUser={{
                  id: activeRide.driverId || 'driver',
                  name: activeRide.driverInfo?.name || (activeRide as any)?.driver?.name || 'Dereva Papo Hapo',
                  photo: activeRide.driverInfo?.photo || (activeRide as any)?.driver?.photo || '',
                  role: 'driver',
                  phone: activeRide.driverInfo?.phone || (activeRide as any)?.driver?.phone || '',
                }}
                initialCallType={activeCallType}
                isIncoming={!!incomingCallData}
                incomingCallId={incomingCallData?.id}
                autoAnswer={autoAnswerCall}
              />
            </React.Suspense>
          )}
        </>
      )}

      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        .leaflet-container { font-family: inherit; }
        .custom-div-icon { background: none; border: none; }
      `}</style>
    </div>
  );
}

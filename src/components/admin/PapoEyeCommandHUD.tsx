import React from 'react';
import {
  AlertTriangle,
  Box,
  Compass,
  Crosshair,
  Eye,
  Flame,
  Layers,
  Maximize2,
  Minimize2,
  Navigation,
  Orbit,
  Route,
  Shield,
  Store,
  Bus,
  Users,
} from 'lucide-react';
import { GeoLibreBasemapId } from '../../lib/geoLibreEngine';
import { GeoLibreBasemapPillBar } from '../map/GeoLibreControls';

export type PapoEyeOpticsMode = 'standard' | 'night_ops' | 'thermal' | 'nvg';

export interface PapoEyeCameraReadout {
  lat: number;
  lng: number;
  zoom: number;
  pitch: number;
  bearing: number;
}

export interface PapoEyeSosItem {
  id: string;
  title: string;
  subtitle: string;
  lat: number | null;
  lng: number | null;
  severity?: string;
  uid?: string;
}

export interface TanzaniaFlyHub {
  id: string;
  label: string;
  lat: number;
  lng: number;
  zoom: number;
  pitch?: number;
  bearing?: number;
}

export const PAPOEYE_FLY_HUBS: TanzaniaFlyHub[] = [
  { id: 'posta', label: 'Posta CBD', lat: -6.8161, lng: 39.2896, zoom: 15.2, pitch: 58, bearing: -25 },
  { id: 'kariakoo', label: 'Kariakoo', lat: -6.8182, lng: 39.2748, zoom: 15.4, pitch: 60, bearing: 20 },
  { id: 'ubungo', label: 'Ubungo Kijazi', lat: -6.7949, lng: 39.2141, zoom: 14.8, pitch: 56, bearing: -15 },
  { id: 'mlimani', label: 'Mlimani / Mwenge', lat: -6.7712, lng: 39.2225, zoom: 14.6, pitch: 54, bearing: 10 },
  { id: 'jnia', label: 'JNIA Airport', lat: -6.8781, lng: 39.2026, zoom: 14.4, pitch: 52, bearing: -35 },
  { id: 'dodoma', label: 'Dodoma', lat: -6.1630, lng: 35.7516, zoom: 13.4, pitch: 52, bearing: 0 },
  { id: 'arusha', label: 'Arusha', lat: -3.3869, lng: 36.6830, zoom: 13.6, pitch: 52, bearing: 12 },
  { id: 'mwanza', label: 'Mwanza', lat: -2.5164, lng: 32.9175, zoom: 13.5, pitch: 52, bearing: -18 },
  { id: 'zanzibar', label: 'Zanzibar', lat: -6.1659, lng: 39.1995, zoom: 14.2, pitch: 55, bearing: -22 },
];

export const OPTICS_MODES: Array<{
  id: PapoEyeOpticsMode;
  label: string;
  canvasFilter: string;
  tintClass: string;
}> = [
  {
    id: 'standard',
    label: 'Kawaida',
    canvasFilter: 'none',
    tintClass: 'bg-transparent',
  },
  {
    id: 'night_ops',
    label: 'Night Ops',
    canvasFilter: 'contrast(1.14) brightness(0.92) saturate(1.12)',
    tintClass: 'bg-slate-950/15',
  },
  {
    id: 'thermal',
    label: 'Thermal',
    canvasFilter: 'contrast(1.3) saturate(1.75) hue-rotate(-24deg) brightness(0.96)',
    tintClass: 'bg-amber-500/[0.06]',
  },
  {
    id: 'nvg',
    label: 'Recon NVG',
    canvasFilter: 'grayscale(1) sepia(0.95) hue-rotate(85deg) saturate(1.75) contrast(1.22) brightness(0.9)',
    tintClass: 'bg-emerald-500/[0.08]',
  },
];

interface PapoEyeCommandHUDProps {
  basemap: GeoLibreBasemapId;
  onBasemapChange: (id: GeoLibreBasemapId) => void;
  opticsMode: PapoEyeOpticsMode;
  onOpticsModeChange: (mode: PapoEyeOpticsMode) => void;
  is3DView: boolean;
  onToggle3D: () => void;
  isOrbiting: boolean;
  onToggleOrbit: () => void;
  isExpanded: boolean;
  onToggleExpand: () => void;
  showOfflinePins: boolean;
  onToggleOfflinePins: () => void;
  showRidesLayer: boolean;
  onToggleRidesLayer: () => void;
  showGeofences: boolean;
  onToggleGeofences: () => void;
  showDemandHeat: boolean;
  onToggleDemandHeat: () => void;
  showVendorsLayer: boolean;
  onToggleVendorsLayer: () => void;
  showBrtLayer: boolean;
  onToggleBrtLayer: () => void;
  show3DBuildings: boolean;
  onToggle3DBuildings: () => void;
  onFitAllOnline: () => void;
  onFlyToHub: (hub: TanzaniaFlyHub) => void;
  camera: PapoEyeCameraReadout;
  sosAlerts: PapoEyeSosItem[];
  onFlyToSos: (sos: PapoEyeSosItem) => void;
  activeRidesCount: number;
  onlineUsersCount: number;
  vendorsCount: number;
}

export const PapoEyeCommandHUD: React.FC<PapoEyeCommandHUDProps> = ({
  basemap,
  onBasemapChange,
  opticsMode,
  onOpticsModeChange,
  is3DView,
  onToggle3D,
  isOrbiting,
  onToggleOrbit,
  isExpanded,
  onToggleExpand,
  showOfflinePins,
  onToggleOfflinePins,
  showRidesLayer,
  onToggleRidesLayer,
  showGeofences,
  onToggleGeofences,
  showDemandHeat,
  onToggleDemandHeat,
  showVendorsLayer,
  onToggleVendorsLayer,
  showBrtLayer,
  onToggleBrtLayer,
  show3DBuildings,
  onToggle3DBuildings,
  onFitAllOnline,
  onFlyToHub,
  camera,
  sosAlerts,
  onFlyToSos,
  activeRidesCount,
  onlineUsersCount,
  vendorsCount,
}) => {
  const activeOptics = OPTICS_MODES.find((m) => m.id === opticsMode) || OPTICS_MODES[0];

  return (
    <>
      {/* Subtle Optical Overlay Tint & Precision Center Reticle (pointer-events-none) */}
      <div
        className={`pointer-events-none absolute inset-0 z-[5] transition-colors duration-300 ${activeOptics.tintClass}`}
      />
      {opticsMode !== 'standard' && (
        <div className="pointer-events-none absolute inset-0 z-[6] flex items-center justify-center">
          <div className="relative w-12 h-12 opacity-40">
            <Crosshair className="w-12 h-12 text-white/80 stroke-[1]" />
          </div>
        </div>
      )}

      {/* Top HUD Command Bar */}
      <div className="absolute top-3 left-3 right-3 z-10 flex flex-col gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Left: PapoEye Identity + Basemap + Camera Perspective */}
          <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto">
            <div className="px-2.5 py-1.5 rounded-xl bg-neutral-950/90 text-white border border-white/15 shadow-lg flex items-center gap-2">
              <Eye className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <span className="text-[11px] font-black uppercase tracking-wider">PapoEye 3D</span>
            </div>

            <GeoLibreBasemapPillBar basemap={basemap} onChange={onBasemapChange} compact />

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-neutral-950/90 backdrop-blur-md border border-white/15 shadow-lg">
              <button
                type="button"
                onClick={onToggle3D}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  is3DView
                    ? 'bg-orange-600 text-white'
                    : 'text-neutral-300 hover:text-white hover:bg-white/10'
                }`}
                title="Badili muonekano wa 2D au 3D (Tilt 58°)"
              >
                <Box className="w-3.5 h-3.5" />
                <span>{is3DView ? '3D' : '2D'}</span>
              </button>
              <button
                type="button"
                onClick={onToggleOrbit}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  isOrbiting
                    ? 'bg-emerald-600 text-white'
                    : 'text-neutral-300 hover:text-white hover:bg-white/10'
                }`}
                title="Zungusha kamera 360° kiotomatiki"
              >
                <Orbit className="w-3.5 h-3.5" />
                <span>Orbit</span>
              </button>
              <button
                type="button"
                onClick={onFitAllOnline}
                className="px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 text-neutral-300 hover:text-white hover:bg-white/10 cursor-pointer transition-colors"
                title="Onyesha watumiaji wote walioko online"
              >
                <Compass className="w-3.5 h-3.5 text-orange-400" />
                <span className="hidden sm:inline">Wote ({onlineUsersCount})</span>
              </button>
              <button
                type="button"
                onClick={onToggleExpand}
                className="px-2 py-1 rounded-lg text-[11px] font-bold flex items-center text-neutral-300 hover:text-white hover:bg-white/10 cursor-pointer transition-colors"
                title={isExpanded ? 'Punguza ukubwa wa ramani' : 'Panua ramani (Theater View)'}
              >
                {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Right: Optical Lens Switcher + SOS Watch Badge */}
          <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-neutral-950/90 backdrop-blur-md border border-white/15 shadow-lg">
              {OPTICS_MODES.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onOpticsModeChange(opt.id)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition-colors ${
                    opticsMode === opt.id
                      ? 'bg-white text-neutral-950'
                      : 'text-neutral-300 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {sosAlerts.length > 0 ? (
              <button
                type="button"
                onClick={() => onFlyToSos(sosAlerts[0])}
                className="px-2.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white border border-red-400 text-[11px] font-black flex items-center gap-1.5 shadow-lg cursor-pointer"
                title={sosAlerts[0].title}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span className="tabular-nums">{sosAlerts.length} SOS</span>
              </button>
            ) : (
              <div className="px-2.5 py-1.5 rounded-xl bg-neutral-950/85 text-neutral-300 border border-white/15 text-[10px] font-bold flex items-center gap-1.5 shadow-md">
                <Shield className="w-3 h-3 text-emerald-400" />
                <span>0 SOS</span>
              </div>
            )}
          </div>
        </div>

        {/* Second Row: Spatial Data Layers + Quick Tanzania Fly-To Hubs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 pointer-events-auto">
            <span className="px-2 py-1 rounded-lg bg-neutral-950/80 text-neutral-400 border border-white/10 text-[10px] font-bold flex items-center gap-1">
              <Layers className="w-3 h-3" />
              Safu:
            </span>
            <button
              type="button"
              onClick={onToggleRidesLayer}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                showRidesLayer
                  ? 'bg-blue-600 text-white border-blue-400'
                  : 'bg-neutral-950/85 text-neutral-300 border-white/15 hover:text-white'
              }`}
            >
              <Route className="w-3 h-3" />
              <span>Safari ({activeRidesCount})</span>
            </button>
            <button
              type="button"
              onClick={onToggleDemandHeat}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                showDemandHeat
                  ? 'bg-amber-600 text-white border-amber-400'
                  : 'bg-neutral-950/85 text-neutral-300 border-white/15 hover:text-white'
              }`}
            >
              <Flame className="w-3 h-3" />
              <span>Mahitaji (Heat)</span>
            </button>
            <button
              type="button"
              onClick={onToggleVendorsLayer}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                showVendorsLayer
                  ? 'bg-violet-600 text-white border-violet-400'
                  : 'bg-neutral-950/85 text-neutral-300 border-white/15 hover:text-white'
              }`}
            >
              <Store className="w-3 h-3" />
              <span>Maduka ({vendorsCount})</span>
            </button>
            <button
              type="button"
              onClick={onToggleBrtLayer}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                showBrtLayer
                  ? 'bg-cyan-600 text-white border-cyan-400'
                  : 'bg-neutral-950/85 text-neutral-300 border-white/15 hover:text-white'
              }`}
            >
              <Bus className="w-3 h-3" />
              <span>BRT & Stendi</span>
            </button>
            <button
              type="button"
              onClick={onToggleGeofences}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                showGeofences
                  ? 'bg-orange-600 text-white border-orange-400'
                  : 'bg-neutral-950/85 text-neutral-300 border-white/15 hover:text-white'
              }`}
            >
              <span>Mipaka</span>
            </button>
            <button
              type="button"
              onClick={onToggle3DBuildings}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                show3DBuildings
                  ? 'bg-neutral-700 text-white border-white/30'
                  : 'bg-neutral-950/85 text-neutral-300 border-white/15 hover:text-white'
              }`}
            >
              <Box className="w-3 h-3" />
              <span>Majengo 3D</span>
            </button>
            <button
              type="button"
              onClick={onToggleOfflinePins}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                showOfflinePins
                  ? 'bg-slate-700 text-white border-white/30'
                  : 'bg-neutral-950/85 text-neutral-300 border-white/15 hover:text-white'
              }`}
            >
              <Users className="w-3 h-3" />
              <span>{showOfflinePins ? 'Offline: Wazi' : 'Offline: Ficha'}</span>
            </button>
          </div>
        </div>

        {/* Active SOS Dispatch Strip (only rendered when there is at least 1 real active SOS) */}
        {sosAlerts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto">
            {sosAlerts.slice(0, 3).map((sos) => (
              <button
                key={sos.id}
                type="button"
                onClick={() => onFlyToSos(sos)}
                className="px-2.5 py-1 rounded-lg bg-red-950/90 hover:bg-red-900 text-red-100 border border-red-500/60 text-[10px] font-bold flex items-center gap-1.5 shadow-md cursor-pointer"
              >
                <Navigation className="w-3 h-3 text-red-400 shrink-0" />
                <span className="truncate max-w-[190px]">{sos.title}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Left: Legend + Tanzania Quick Fly-To Strip */}
      <div className="absolute bottom-3 left-3 right-14 z-10 flex flex-col gap-1.5 pointer-events-none">
        {/* City / Hub Jump Strip */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pointer-events-auto">
          {PAPOEYE_FLY_HUBS.map((hub) => (
            <button
              key={hub.id}
              type="button"
              onClick={() => onFlyToHub(hub)}
              className="px-2 py-1 rounded-lg bg-neutral-950/85 hover:bg-orange-600 text-neutral-200 hover:text-white border border-white/15 text-[10px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors shadow"
            >
              {hub.label}
            </button>
          ))}
        </div>

        {/* Legend + Real Camera Coordinates Readout */}
        <div className="flex flex-wrap items-center justify-between gap-2 pointer-events-auto">
          <div className="px-2.5 py-1.5 rounded-xl bg-neutral-950/85 backdrop-blur-md border border-white/15 text-white flex flex-wrap items-center gap-2.5 text-[10px] font-bold">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500" /> Mteja
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-orange-500" /> Dereva
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-violet-500" /> Muuzaji
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-cyan-500" /> Wakala/POS
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-rose-600" /> Admin
            </span>
          </div>

          <div className="px-2.5 py-1.5 rounded-xl bg-neutral-950/85 backdrop-blur-md border border-white/15 text-neutral-200 font-mono tabular-nums text-[10px] flex items-center gap-2.5">
            <span>
              {camera.lat.toFixed(4)}, {camera.lng.toFixed(4)}
            </span>
            <span className="text-neutral-500">|</span>
            <span>Z {camera.zoom.toFixed(1)}</span>
            <span>P {Math.round(camera.pitch)}°</span>
            <span>B {Math.round(camera.bearing)}°</span>
          </div>
        </div>
      </div>
    </>
  );
};

import React from 'react';
import {
  Bike,
  Briefcase,
  Home,
  PackageCheck,
  Repeat,
  Sparkles,
  Store,
  TrendingUp,
  Truck,
  Utensils,
  Wallet,
} from 'lucide-react';
import type { SavedPlaces } from './mayaHelpers';
import type { SmartActionIcon, SmartQuickAction } from './heroSmartActions';

interface HeroQuickActionsBarProps {
  themeMode: 'dark' | 'light';
  savedPlaces: SavedPlaces;
  smartActions: SmartQuickAction[];
  quickPrompts: Array<{ label: string; prompt: string }>;
  onSelectSmartAction: (action: SmartQuickAction) => void;
  onSelectPrompt: (prompt: string) => void;
  onPlaceClick: (key: 'home' | 'work') => void;
  onPlaceSave: (key: 'home' | 'work') => void;
}

function renderActionIcon(icon: SmartActionIcon) {
  const cls = 'w-3 h-3 shrink-0';
  switch (icon) {
    case 'repeat':
      return <Repeat className={cls} />;
    case 'truck':
      return <Truck className={cls} />;
    case 'bike':
      return <Bike className={cls} />;
    case 'wallet':
      return <Wallet className={cls} />;
    case 'food':
      return <Utensils className={cls} />;
    case 'home':
      return <Home className={cls} />;
    case 'work':
      return <Briefcase className={cls} />;
    case 'trending':
      return <TrendingUp className={cls} />;
    case 'store':
      return <Store className={cls} />;
    case 'orders':
      return <PackageCheck className={cls} />;
    default:
      return <Sparkles className={cls} />;
  }
}

function getToneClasses(tone: SmartQuickAction['tone'], themeMode: 'dark' | 'light'): string {
  if (themeMode === 'light') {
    switch (tone) {
      case 'emerald':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100';
      case 'amber':
        return 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100';
      case 'cyan':
        return 'bg-cyan-50 text-cyan-800 border-cyan-200 hover:bg-cyan-100';
      case 'orange':
        return 'bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100';
      default:
        return 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100';
    }
  }
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30 hover:bg-emerald-500/25';
    case 'amber':
      return 'bg-amber-500/15 text-amber-300 border-amber-400/30 hover:bg-amber-500/25';
    case 'cyan':
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30 hover:bg-cyan-500/25';
    case 'orange':
      return 'bg-orange-500/15 text-orange-300 border-orange-400/30 hover:bg-orange-500/25';
    default:
      return 'bg-[#1c1c28] text-neutral-300 border-white/10 hover:bg-[#28283a]';
  }
}

export default function HeroQuickActionsBar({
  themeMode,
  savedPlaces,
  smartActions,
  quickPrompts,
  onSelectSmartAction,
  onSelectPrompt,
  onPlaceClick,
  onPlaceSave,
}: HeroQuickActionsBarProps) {
  return (
    <div
      className={`px-3 sm:px-4 py-2 border-t space-y-1.5 ${
        themeMode === 'dark'
          ? 'bg-[#0f0f16] border-white/5'
          : 'bg-slate-100/80 border-slate-200/80'
      }`}
    >
      {/* Row 1: 1-Tap Role-Aware Smart Actions */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {smartActions.map((action) => (
          <button
            key={action.id}
            type="button"
            onClick={() => onSelectSmartAction(action)}
            className={`shrink-0 min-h-[34px] text-[11px] font-bold px-2.5 py-1.5 rounded-xl border flex items-center gap-1.5 transition-transform active:scale-95 cursor-pointer ${getToneClasses(
              action.tone,
              themeMode
            )}`}
          >
            {renderActionIcon(action.icon)}
            <span className="whitespace-nowrap">{action.label}</span>
          </button>
        ))}
      </div>

      {/* Row 2: Saved Places + Context Prompts */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => onPlaceClick('home')}
          onContextMenu={(e) => {
            e.preventDefault();
            onPlaceSave('home');
          }}
          title={
            savedPlaces.home
              ? `Nyumbani: ${savedPlaces.home} (Right-click kuhifadhi eneo jipya)`
              : 'Bofya kuhifadhi eneo la sasa kama Nyumbani'
          }
          className={`shrink-0 min-h-[32px] text-[11px] font-semibold px-2.5 py-1 rounded-xl border flex items-center gap-1 transition-transform active:scale-95 cursor-pointer ${
            savedPlaces.home
              ? themeMode === 'dark'
                ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : themeMode === 'dark'
              ? 'bg-[#1c1c28] text-amber-300 border-amber-500/30 hover:bg-[#28283a]'
              : 'bg-amber-50 text-amber-700 border-amber-300'
          }`}
        >
          <Home className="w-3 h-3 shrink-0" />
          <span>{savedPlaces.home ? 'Nyumbani' : '+ Nyumbani'}</span>
        </button>

        <button
          type="button"
          onClick={() => onPlaceClick('work')}
          onContextMenu={(e) => {
            e.preventDefault();
            onPlaceSave('work');
          }}
          title={
            savedPlaces.work
              ? `Kazini: ${savedPlaces.work} (Right-click kuhifadhi eneo jipya)`
              : 'Bofya kuhifadhi eneo la sasa kama Kazini'
          }
          className={`shrink-0 min-h-[32px] text-[11px] font-semibold px-2.5 py-1 rounded-xl border flex items-center gap-1 transition-transform active:scale-95 cursor-pointer ${
            savedPlaces.work
              ? themeMode === 'dark'
                ? 'bg-cyan-500/12 text-cyan-300 border-cyan-500/25'
                : 'bg-cyan-50 text-cyan-700 border-cyan-200'
              : themeMode === 'dark'
              ? 'bg-[#1c1c28] text-cyan-300 border-cyan-500/30 hover:bg-[#28283a]'
              : 'bg-cyan-50 text-cyan-700 border-cyan-300'
          }`}
        >
          <Briefcase className="w-3 h-3 shrink-0" />
          <span>{savedPlaces.work ? 'Kazini' : '+ Kazini'}</span>
        </button>

        {quickPrompts.map((qp, idx) => (
          <button
            key={`${qp.label}-${idx}`}
            type="button"
            onClick={() => onSelectPrompt(qp.prompt)}
            className={`shrink-0 min-h-[32px] text-[11px] font-medium px-2.5 py-1 rounded-xl border transition-transform active:scale-95 cursor-pointer ${
              themeMode === 'dark'
                ? 'bg-[#1c1c28] hover:bg-[#28283a] text-neutral-300 border-white/10'
                : 'bg-white hover:bg-slate-200/60 text-slate-700 border-slate-200 shadow-xs'
            }`}
          >
            {qp.label}
          </button>
        ))}
      </div>
    </div>
  );
}

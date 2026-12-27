import React, { useState } from 'react';
import { Brain, MapPin, Trash2, Utensils, User, CreditCard, X, StickyNote } from 'lucide-react';
import type { HeroPersonalMemory } from '../../lib/heroMemory';

interface HeroMemoryPanelProps {
  memory: HeroPersonalMemory;
  onRemoveItem: (
    kind: 'nickname' | 'favorite_food' | 'favorite_place' | 'payment_method' | 'recipient' | 'note',
    keyOrValue: string
  ) => void;
  onClearAll: () => void;
  onClose: () => void;
}

export const HeroMemoryPanel: React.FC<HeroMemoryPanelProps> = ({
  memory,
  onRemoveItem,
  onClearAll,
  onClose,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const placeEntries = Object.entries(memory.favoritePlaces);
  const isEmpty =
    !memory.nickname &&
    !memory.preferredPayment &&
    memory.favoriteFoods.length === 0 &&
    placeEntries.length === 0 &&
    memory.recentRecipients.length === 0 &&
    memory.notes.length === 0;

  return (
    <div className="mx-3 mt-2 rounded-2xl border border-cyan-500/30 bg-[#0D162C]/95 p-3 text-white shadow-xl">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
        <div className="flex items-center gap-1.5 min-w-0">
          <Brain className="w-4 h-4 text-cyan-300 shrink-0" />
          <span className="text-xs font-extrabold tracking-wide truncate">
            Ninachokumbuka
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!isEmpty && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Futa zote
            </button>
          )}
          {confirmClear && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-2 py-1 rounded-lg bg-white/10 text-[10px] font-bold cursor-pointer"
              >
                Hapana
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClear(false);
                  onClearAll();
                }}
                className="px-2 py-1 rounded-lg bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
              >
                Ndio, futa
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Funga kumbukumbu"
            className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {isEmpty ? (
        <p className="py-4 text-center text-[11px] text-white/65">
          Bado sijakumbuka mapendeleo yako. Mwambie Papo Hero mfano: “niite Kaka J” au “kwa mama ni Sinza”.
        </p>
      ) : (
        <div className="mt-2.5 space-y-2 max-h-48 overflow-y-auto pr-0.5 text-[11px]">
          {memory.nickname && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-2.5 py-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <User className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span className="truncate">Jina: <strong>{memory.nickname}</strong></span>
              </div>
              <button
                type="button"
                onClick={() => onRemoveItem('nickname', memory.nickname!)}
                className="p-1 text-white/50 hover:text-rose-300 cursor-pointer"
                aria-label="Futa jina la utani"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {memory.preferredPayment && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-2.5 py-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <CreditCard className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                <span className="truncate">Malipo: <strong>{memory.preferredPayment}</strong></span>
              </div>
              <button
                type="button"
                onClick={() => onRemoveItem('payment_method', memory.preferredPayment!)}
                className="p-1 text-white/50 hover:text-rose-300 cursor-pointer"
                aria-label="Futa njia ya malipo"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {memory.favoriteFoods.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-[10px] font-bold text-white/55 uppercase">
                <Utensils className="w-3 h-3 text-orange-300" />
                Vyakula unavyopenda
              </div>
              <div className="flex flex-wrap gap-1">
                {memory.favoriteFoods.map((food) => (
                  <button
                    key={food}
                    type="button"
                    onClick={() => onRemoveItem('favorite_food', food)}
                    className="inline-flex items-center gap-1 rounded-lg bg-orange-500/15 border border-orange-400/25 px-2 py-0.5 text-[10px] text-orange-100 hover:bg-rose-500/25 cursor-pointer"
                    title="Gusa kufuta"
                  >
                    <span className="truncate max-w-[140px]">{food}</span>
                    <X className="w-2.5 h-2.5 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {placeEntries.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-[10px] font-bold text-white/55 uppercase">
                <MapPin className="w-3 h-3 text-cyan-300" />
                Maeneo yako
              </div>
              {placeEntries.map(([label, addr]) => (
                <div key={label} className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-2.5 py-1.5">
                  <span className="truncate"><strong>{label}:</strong> {addr}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveItem('favorite_place', label)}
                    className="p-1 text-white/50 hover:text-rose-300 cursor-pointer shrink-0"
                    aria-label={`Futa ${label}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {memory.recentRecipients.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-[10px] font-bold text-white/55 uppercase">
                <User className="w-3 h-3 text-emerald-300" />
                Majina ya malipo
              </div>
              {memory.recentRecipients.map((r) => (
                <div key={r.phoneOrAccount} className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-2.5 py-1.5">
                  <span className="truncate"><strong>{r.name}</strong> ({r.phoneOrAccount})</span>
                  <button
                    type="button"
                    onClick={() => onRemoveItem('recipient', r.phoneOrAccount)}
                    className="p-1 text-white/50 hover:text-rose-300 cursor-pointer shrink-0"
                    aria-label={`Futa ${r.name}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {memory.notes.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-[10px] font-bold text-white/55 uppercase">
                <StickyNote className="w-3 h-3 text-amber-300" />
                Maelezo
              </div>
              {memory.notes.map((n) => (
                <div key={n} className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-2.5 py-1.5">
                  <span className="truncate">{n}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveItem('note', n)}
                    className="p-1 text-white/50 hover:text-rose-300 cursor-pointer shrink-0"
                    aria-label="Futa maelezo"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default HeroMemoryPanel;

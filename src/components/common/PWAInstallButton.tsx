import React, { useState } from 'react';
import { Download, Share, PlusSquare, Smartphone, WifiOff, X, CheckCircle2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'dark' | 'light';
  compact?: boolean;
  className?: string;
  label?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'dark',
  compact = false,
  className = '',
  label = 'Weka App',
}) => {
  const { isOnline, canShowInstall, isIOS, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const handleInstallClick = async () => {
    const outcome = await promptInstall();
    if (outcome === 'accepted') {
      toast.success('Papo Hapo imesakinishwa kwenye simu yako!');
    } else if (outcome === 'ios_guide') {
      setShowIOSGuide(true);
    } else if (outcome === 'unavailable') {
      toast.info('Fungua menyu ya kivinjari chako kisha chagua "Add to Home Screen".');
    }
  };

  if (isOnline && !canShowInstall) {
    return null;
  }

  const installBtnClasses =
    variant === 'dark'
      ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300'
      : 'bg-emerald-600/10 hover:bg-emerald-600/20 border border-emerald-600/30 text-emerald-700 dark:text-emerald-300';

  const offlineClasses =
    variant === 'dark'
      ? 'bg-amber-500/15 border border-amber-500/40 text-amber-300'
      : 'bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300';

  return (
    <>
      <div className={`flex items-center gap-1.5 shrink-0 ${className}`}>
        {!isOnline && (
          <span
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider ${offlineClasses}`}
            title="Hakuna mtandao wa intaneti kwa sasa"
          >
            <WifiOff className="w-3 h-3 shrink-0" />
            <span className={compact ? 'hidden sm:inline' : ''}>Nje ya Mtandao</span>
          </span>
        )}

        {canShowInstall && (
          <button
            type="button"
            onClick={handleInstallClick}
            className={`inline-flex items-center justify-center gap-1.5 ${
              compact ? 'h-8 sm:h-9 px-2 sm:px-3' : 'min-h-[40px] px-3 py-1.5'
            } rounded-xl font-black text-[10px] sm:text-[11px] uppercase tracking-wider transition-all active:scale-95 cursor-pointer shrink-0 ${installBtnClasses}`}
            title={
              isIOS
                ? 'Ongeza Papo Hapo kwenye Home Screen ya iPhone/iPad'
                : 'Sakinisha App ya Papo Hapo moja kwa moja kwenye simu'
            }
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className={compact ? 'hidden md:inline' : ''}>{label}</span>
          </button>
        )}
      </div>

      <AnimatePresence>
        {showIOSGuide && (
          <div className="fixed inset-0 z-[400] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.96 }}
              className="w-full max-w-md rounded-3xl bg-[#0b1120] border border-white/15 text-white p-5 sm:p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-emerald-500 to-cyan-500 flex items-center justify-center shrink-0 shadow-lg shadow-emerald-500/20">
                    <Smartphone className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-white">Sakinisha Kwenye iPhone / iPad</h3>
                    <p className="text-xs text-neutral-400">
                      Itumike kama App kamili ya kamera na malipo ya haraka
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-neutral-300 cursor-pointer"
                  aria-label="Funga"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="p-3 rounded-2xl bg-white/5 border border-white/10 flex items-start gap-3">
                  <div className="w-7 h-7 rounded-xl bg-blue-500/20 text-blue-300 flex items-center justify-center shrink-0 font-black">
                    1
                  </div>
                  <div className="space-y-0.5">
                    <p className="font-bold text-white flex items-center gap-1.5">
                      Bonyeza alama ya Share <Share className="w-3.5 h-3.5 text-blue-400 inline" />
                    </p>
                    <p className="text-neutral-400 leading-relaxed">
                      Inapatikana chini katikati (au juu kulia) kwenye Safari.
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-white/5 border border-white/10 flex items-start gap-3">
                  <div className="w-7 h-7 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0 font-black">
                    2
                  </div>
                  <div className="space-y-0.5">
                    <p className="font-bold text-white flex items-center gap-1.5">
                      Chagua "Add to Home Screen" <PlusSquare className="w-3.5 h-3.5 text-emerald-400 inline" />
                    </p>
                    <p className="text-neutral-400 leading-relaxed">
                      Shuka chini kwenye menyu kisha gusa <strong className="text-white">Add to Home Screen</strong> halafu <strong className="text-white">Add</strong>.
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-2.5 text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Ukifungua kutoka Home Screen, kamera ya uso, kiganja na QR hufunguka kwa kasi zaidi.</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider cursor-pointer transition-colors"
              >
                Nimeelewa
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};

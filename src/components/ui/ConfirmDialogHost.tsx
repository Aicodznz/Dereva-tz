import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Trash2, X } from 'lucide-react';
import {
  resolveActiveConfirm,
  subscribeConfirmDialog,
  type PendingConfirmRequest,
} from '../../lib/confirmDialog';

export function ConfirmDialogHost() {
  const [request, setRequest] = useState<PendingConfirmRequest | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    return subscribeConfirmDialog(setRequest);
  }, []);

  useEffect(() => {
    if (!request) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      if (request.tone === 'danger') {
        cancelBtnRef.current?.focus();
      } else {
        confirmBtnRef.current?.focus();
      }
    }, 30);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        resolveActiveConfirm(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [request]);

  if (!request) return null;

  const isDanger = request.tone === 'danger';
  const isWarning = request.tone === 'warning';

  const iconContainerClass = isDanger
    ? 'bg-red-500/12 text-red-600 dark:bg-red-500/15 dark:text-red-400'
    : isWarning
      ? 'bg-amber-500/12 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400'
      : 'bg-emerald-500/12 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400';

  const confirmButtonClass = isDanger
    ? 'bg-red-600 hover:bg-red-700 text-white focus-visible:ring-red-500'
    : isWarning
      ? 'bg-amber-600 hover:bg-amber-700 text-white focus-visible:ring-amber-500'
      : 'bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 focus-visible:ring-slate-500';

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4 animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="papo-confirm-title"
      aria-describedby="papo-confirm-desc"
      onClick={() => resolveActiveConfirm(false)}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl px-5 pt-3 pb-5 sm:p-6 animate-in slide-in-from-bottom-6 sm:zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-4" aria-hidden="true" />

        <div className="flex items-start gap-3.5">
          <div className={`w-10 h-10 rounded-xl shrink-0 flex items-center justify-center ${iconContainerClass}`}>
            {isDanger ? (
              <Trash2 className="w-5 h-5" />
            ) : isWarning ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <CheckCircle2 className="w-5 h-5" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h3
              id="papo-confirm-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100 leading-snug"
            >
              {request.title}
            </h3>
            <p
              id="papo-confirm-desc"
              className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line"
            >
              {request.message}
            </p>
          </div>

          <button
            type="button"
            onClick={() => resolveActiveConfirm(false)}
            aria-label="Funga"
            className="min-h-[40px] min-w-[40px] -mt-1 -mr-2 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-2.5 sm:flex sm:justify-end">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={() => resolveActiveConfirm(false)}
            className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 cursor-pointer"
          >
            {request.cancelLabel}
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            onClick={() => resolveActiveConfirm(true)}
            className={`min-h-[44px] sm:min-h-[40px] px-5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 cursor-pointer ${confirmButtonClass}`}
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

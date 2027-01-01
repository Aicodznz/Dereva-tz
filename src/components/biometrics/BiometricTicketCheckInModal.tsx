import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Hand,
  Loader2,
  RefreshCw,
  ScanFace,
  SwitchCamera,
  TicketCheck,
  X,
} from 'lucide-react';
import { BiometricFaceCanvas, type FaceTrackResult } from '../papopay/BiometricFaceCanvas';
import { BiometricPalmCanvas, type PalmTrackResult } from '../papopay/BiometricPalmCanvas';
import {
  identifyCustomerByPalm,
  identifyCustomerFromCamera,
  type RegisteredFaceCustomer,
} from '../../lib/faceRegistry';
import { captureFrozenVideoCanvas } from '../../lib/faceBiometrics';
import {
  attachStreamToVideo,
  formatCameraPermissionErrorSw,
  openMobileCameraStream,
  stopMediaStream,
} from '../../lib/mobileCamera';
import { KIZINGITI_KIGANJA, KIZINGITI_USO } from '../../lib/registrationValidation';
import { getAuthHeaders } from '../../lib/authHeaders';

export interface VerifiedBiometricTicket {
  id: string;
  source: 'payment' | 'order';
  category?: 'transit' | 'event' | 'order' | 'service';
  title: string;
  amount: number;
  seats: string[];
  itemsSummary?: string;
  createdAtMs: number;
  createdAtIso: string;
  alreadyUsed: boolean;
  boardedAt?: string | null;
  boardedVehicle?: string | null;
  note?: string;
}

const CATEGORY_LABELS: Record<NonNullable<VerifiedBiometricTicket['category']>, string> = {
  transit: 'USAFIRI',
  event: 'TUKIO',
  order: 'ODA',
  service: 'HUDUMA',
};

interface BiometricTicketCheckInModalProps {
  isOpen: boolean;
  onClose: () => void;
  scope?: 'transit' | 'all';
  title?: string;
  subtitle?: string;
  redeemButtonLabel?: string;
  emptyMessage?: string;
  payButtonLabel?: string;
  vehicleLabel?: string;
  defaultModality?: 'face' | 'palm';
  onTicketRedeemed?: (info: {
    ticketId: string;
    title: string;
    passengerName: string;
    amount: number;
    mode: 'face' | 'palm';
  }) => void;
  onRequestPayFare?: (modality: 'face' | 'palm') => void;
}

type CheckInStage =
  | 'initializing'
  | 'scanning'
  | 'verifying'
  | 'results'
  | 'redeeming'
  | 'redeemed'
  | 'unregistered'
  | 'error';

export default function BiometricTicketCheckInModal({
  isOpen,
  onClose,
  scope = 'transit',
  title = 'Thibitisha Tiketi (Bila Simu)',
  subtitle = 'Skani Uso au Kiganja kupanda bila tiketi ya karatasi',
  redeemButtonLabel = 'Kubali & Pandisha Abiria',
  emptyMessage = 'Mteja huyu hana tiketi wala oda iliyolipiwa awali kwenye mfumo.',
  payButtonLabel,
  vehicleLabel = '',
  defaultModality = 'face',
  onTicketRedeemed,
  onRequestPayFare,
}: BiometricTicketCheckInModalProps) {
  const [modality, setModality] = useState<'face' | 'palm'>(defaultModality);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [stage, setStage] = useState<CheckInStage>('initializing');
  const [statusMessage, setStatusMessage] = useState('Inawasha kamera ya uhakiki...');
  const [errorMessage, setErrorMessage] = useState('');
  const [liveConfidence, setLiveConfidence] = useState(0);
  const [isVideoActive, setIsVideoActive] = useState(false);

  const [matchedCustomer, setMatchedCustomer] = useState<RegisteredFaceCustomer | null>(null);
  const [assertionToken, setAssertionToken] = useState('');
  const [confidencePct, setConfidencePct] = useState(0);
  const [tickets, setTickets] = useState<VerifiedBiometricTicket[]>([]);
  const [redeemedTicket, setRedeemedTicket] = useState<{ title: string; id: string } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const verifyInFlightRef = useRef(false);
  const livenessRef = useRef({ blinkCount: 0, smileObserved: false, pinchCount: 0, palmLive: false });

  const isMirrored = facingMode === 'user';

  const stopCamera = useCallback(() => {
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    setIsVideoActive(false);
  }, []);

  const startCamera = useCallback(
    async (nextFacing: 'user' | 'environment', nextModality: 'face' | 'palm') => {
      stopCamera();
      verifyInFlightRef.current = false;
      setStage('initializing');
      setErrorMessage('');
      setStatusMessage(
        nextModality === 'face'
          ? 'Inawasha kamera ya Uso...'
          : 'Inawasha kamera ya Kiganja...'
      );
      try {
        const opened = await openMobileCameraStream({
          facingMode: nextFacing,
          idealWidth: 640,
          idealHeight: 640,
        });
        streamRef.current = opened.stream;
        await attachStreamToVideo(videoRef.current, opened.stream);
        setIsVideoActive(true);
        setStage('scanning');
        setStatusMessage(
          nextModality === 'face'
            ? 'Abiria aweke uso mbele ya kamera — bila simu wala tiketi.'
            : 'Abiria afungue kiganja mbele ya kamera — bila simu wala tiketi.'
        );
      } catch (err) {
        setStage('error');
        setErrorMessage(formatCameraPermissionErrorSw(err));
      }
    },
    [stopCamera]
  );

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }
    setModality(defaultModality);
    setFacingMode('environment');
    setMatchedCustomer(null);
    setAssertionToken('');
    setConfidencePct(0);
    setTickets([]);
    setRedeemedTicket(null);
    setErrorMessage('');
    setLiveConfidence(0);
    livenessRef.current = { blinkCount: 0, smileObserved: false, pinchCount: 0, palmLive: false };
    void startCamera('environment', defaultModality);
    return () => {
      stopCamera();
    };
  }, [isOpen, defaultModality, startCamera, stopCamera]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleSwitchModality = useCallback(
    (next: 'face' | 'palm') => {
      if (next === modality) return;
      setModality(next);
      void startCamera(facingMode, next);
    },
    [facingMode, modality, startCamera]
  );

  const handleToggleFacing = useCallback(() => {
    const next: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(next);
    void startCamera(next, modality);
  }, [facingMode, modality, startCamera]);

  const runCheckInScan = useCallback(async () => {
    if (verifyInFlightRef.current || !videoRef.current || !isVideoActive) return;
    verifyInFlightRef.current = true;
    setStage('verifying');
    setErrorMessage('');
    setStatusMessage('Inahakiki abiria na kutafuta tiketi zilizolipiwa...');

    try {
      const frozenCanvas = captureFrozenVideoCanvas(videoRef.current, isMirrored, 640);
      if (!frozenCanvas) {
        setStage('scanning');
        setStatusMessage('Picha ya kamera haijatulia. Jaribu tena.');
        return;
      }

      const bioRes =
        modality === 'face'
          ? await identifyCustomerFromCamera(frozenCanvas, [], {
              mirrored: false,
              maxDistance: KIZINGITI_USO,
              enforceQuality: true,
              purpose: 'ticket_checkin',
              livenessSignals: {
                blinkCount: livenessRef.current.blinkCount,
                smileObserved: livenessRef.current.smileObserved,
              },
            })
          : await identifyCustomerByPalm(frozenCanvas, [], {
              mirrored: false,
              sourceAlreadyMirrored: true,
              maxDistance: KIZINGITI_KIGANJA,
              enforceQuality: false,
              purpose: 'ticket_checkin',
              livenessSignals: {
                pinchCount: livenessRef.current.pinchCount,
                livenessObserved: livenessRef.current.palmLive,
              },
            });

      if (bioRes.status !== 'matched' || !bioRes.customer || !bioRes.biometricAssertionToken) {
        if (bioRes.status === 'auth_error') {
          setStage('error');
          setErrorMessage(bioRes.message || 'Tafadhali ingia kwenye akaunti yako kwanza.');
          return;
        }
        if (
          bioRes.status === 'low_quality' ||
          bioRes.status === 'no_face' ||
          bioRes.status === 'no_hand' ||
          bioRes.status === 'spoof_suspected'
        ) {
          setStage('scanning');
          setStatusMessage(bioRes.message || 'Sogea karibu kwenye mwanga mzuri na jaribu tena.');
          return;
        }
        setStage('unregistered');
        setErrorMessage(bioRes.message || 'Abiria huyu hajasajiliwa kwenye PapoPay.');
        return;
      }

      const headers = await getAuthHeaders();
      const lookupResp = await fetch('/api/biometrics/verify-ticket', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'lookup',
          scope,
          customerId: bioRes.customer.id,
          biometricAssertionToken: bioRes.biometricAssertionToken,
          vehicleLabel,
        }),
      });
      const lookupJson = await lookupResp.json().catch(() => ({}));
      if (!lookupResp.ok || !lookupJson?.ok) {
        setStage('error');
        setErrorMessage(lookupJson?.error || 'Imeshindikana kutafuta tiketi za abiria.');
        return;
      }

      stopCamera();
      setMatchedCustomer(bioRes.customer);
      setAssertionToken(bioRes.biometricAssertionToken);
      setConfidencePct(Math.round(bioRes.match?.confidencePct || 95));
      setTickets(Array.isArray(lookupJson.tickets) ? lookupJson.tickets : []);
      setStage('results');
    } catch (err: any) {
      setStage('error');
      setErrorMessage(err?.message || 'Hitilafu ya mtandao. Jaribu tena.');
    } finally {
      verifyInFlightRef.current = false;
    }
  }, [isMirrored, isVideoActive, modality, stopCamera, vehicleLabel]);

  const handleRedeemTicket = async (ticket: VerifiedBiometricTicket) => {
    if (!matchedCustomer || !assertionToken || ticket.alreadyUsed) return;
    setStage('redeeming');
    setErrorMessage('');
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch('/api/biometrics/verify-ticket', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'redeem',
          customerId: matchedCustomer.id,
          biometricAssertionToken: assertionToken,
          ticketId: ticket.id,
          source: ticket.source,
          vehicleLabel,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        setStage('results');
        setErrorMessage(json?.error || 'Imeshindikana kuthibitisha tiketi.');
        return;
      }

      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticket.id
            ? { ...t, alreadyUsed: true, boardedAt: json.boardedAt || new Date().toISOString() }
            : t
        )
      );
      setRedeemedTicket({ title: ticket.title, id: ticket.id });
      setStage('redeemed');
      onTicketRedeemed?.({
        ticketId: ticket.id,
        title: ticket.title,
        passengerName: matchedCustomer.name || 'Abiria',
        amount: ticket.amount,
        mode: modality,
      });
    } catch (err: any) {
      setStage('results');
      setErrorMessage(err?.message || 'Hitilafu ya mtandao. Jaribu tena.');
    }
  };

  const handleFaceTracked = useCallback((info: FaceTrackResult) => {
    if (info.detected) {
      setLiveConfidence(Math.round(info.qualityScore || info.confidence || 0));
      if (info.blinkCount > livenessRef.current.blinkCount) livenessRef.current.blinkCount = info.blinkCount;
      if (info.isSmiling) livenessRef.current.smileObserved = true;
    } else {
      setLiveConfidence(0);
    }
  }, []);

  const handlePalmTracked = useCallback((info: PalmTrackResult) => {
    if (info.detected) {
      setLiveConfidence(Math.round(info.qualityScore || info.confidence || 0));
      if (info.livenessObserved) livenessRef.current.palmLive = true;
    } else {
      setLiveConfidence(0);
    }
  }, []);

  const handleRescan = () => {
    setMatchedCustomer(null);
    setAssertionToken('');
    setTickets([]);
    setRedeemedTicket(null);
    setErrorMessage('');
    void startCamera(facingMode, modality);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[700] bg-neutral-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto motion-reduce:transition-none"
      role="dialog"
      aria-modal="true"
      aria-label="Uhakiki wa Tiketi Bila Simu"
    >
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-100 dark:border-neutral-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-600 to-blue-500 text-white flex items-center justify-center shadow-sm shrink-0">
              <TicketCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-sm text-neutral-900 dark:text-white truncate">
                {title}
              </h3>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                {subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Funga"
            className="p-2 rounded-xl text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {(stage === 'initializing' || stage === 'scanning' || stage === 'verifying' || stage === 'unregistered' || stage === 'error') && (
          <div className="px-5 pt-4">
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-neutral-100 dark:bg-neutral-800">
              <button
                type="button"
                onClick={() => handleSwitchModality('face')}
                className={`py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  modality === 'face'
                    ? 'bg-white dark:bg-neutral-900 text-indigo-700 dark:text-indigo-400 shadow-xs'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                <ScanFace className="w-4 h-4" />
                <span>Uso (Face)</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchModality('palm')}
                className={`py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  modality === 'palm'
                    ? 'bg-white dark:bg-neutral-900 text-indigo-700 dark:text-indigo-400 shadow-xs'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                <Hand className="w-4 h-4" />
                <span>Kiganja (Palm)</span>
              </button>
            </div>
          </div>
        )}

        <div className="p-5 space-y-4">
          {stage === 'redeemed' ? (
            <div className="text-center space-y-3 py-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <h4 className="font-black text-lg text-neutral-900 dark:text-white">
                Tiketi Imekubaliwa — Pandisha Abiria!
              </h4>
              <p className="text-xs text-neutral-600 dark:text-neutral-300">
                <strong>{matchedCustomer?.name || 'Abiria'}</strong> amethibitishwa kwa{' '}
                {modality === 'palm' ? 'Kiganja' : 'Uso'} ({confidencePct}%). Tiketi{' '}
                <strong>{redeemedTicket?.title}</strong> sasa imetiwa alama ya <strong>IMETUMIKA</strong>.
              </p>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleRescan}
                  className="flex-1 py-3 rounded-2xl border border-neutral-200 dark:border-neutral-700 text-xs font-bold text-neutral-700 dark:text-neutral-300 cursor-pointer"
                >
                  Hakiki Mwingine
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs cursor-pointer"
                >
                  Maliza
                </button>
              </div>
            </div>
          ) : stage === 'results' || stage === 'redeeming' ? (
            <div className="space-y-3">
              <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-black text-indigo-900 dark:text-indigo-200 truncate">
                    {matchedCustomer?.name || 'Abiria wa PapoPay'}
                  </p>
                  <p className="text-[11px] text-indigo-700 dark:text-indigo-300">
                    Amethibitishwa kwa {modality === 'palm' ? 'Kiganja' : 'Uso'} ({confidencePct}%)
                  </p>
                </div>
                <span className="text-[10px] font-black px-2 py-1 rounded-full bg-indigo-600 text-white shrink-0">
                  {tickets.filter((t) => !t.alreadyUsed).length} Halali
                </span>
              </div>

              {errorMessage && (
                <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                  {errorMessage}
                </div>
              )}

              {tickets.length === 0 ? (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-center space-y-2.5">
                  <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                    {emptyMessage}
                  </p>
                  {onRequestPayFare && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRequestPayFare(modality);
                      }}
                      className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs cursor-pointer"
                    >
                      {payButtonLabel || `Lipisha Nauli Sasa kwa ${modality === 'palm' ? 'Kiganja' : 'Uso'}`}
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                  {tickets.map((t) => (
                    <div
                      key={`${t.source}-${t.id}`}
                      className={`p-3 rounded-2xl border space-y-2 ${
                        t.alreadyUsed
                          ? 'bg-neutral-50 dark:bg-neutral-800/40 border-neutral-200 dark:border-neutral-700 opacity-75'
                          : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            {t.category && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-[9px] font-black shrink-0">
                                {CATEGORY_LABELS[t.category]}
                              </span>
                            )}
                            <p className="text-xs font-black text-neutral-900 dark:text-white truncate">
                              {t.title}
                            </p>
                          </div>
                          {t.itemsSummary && (
                            <p className="text-[11px] text-neutral-600 dark:text-neutral-300 truncate mt-0.5">
                              {t.itemsSummary}
                            </p>
                          )}
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                            TSh {t.amount.toLocaleString()}
                            {t.seats.length > 0 ? ` · Kiti: ${t.seats.join(', ')}` : ''}
                            {t.createdAtIso ? ` · ${new Date(t.createdAtIso).toLocaleDateString('sw-TZ')}` : ''}
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                            t.alreadyUsed
                              ? 'bg-neutral-300 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-300'
                              : 'bg-emerald-600 text-white'
                          }`}
                        >
                          {t.alreadyUsed ? 'IMETUMIKA' : 'HALALI'}
                        </span>
                      </div>
                      {!t.alreadyUsed && (
                        <button
                          type="button"
                          disabled={stage === 'redeeming'}
                          onClick={() => void handleRedeemTicket(t)}
                          className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          {stage === 'redeeming' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>{redeemButtonLabel}</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={handleRescan}
                className="w-full py-2.5 rounded-2xl border border-neutral-200 dark:border-neutral-700 text-xs font-bold text-neutral-700 dark:text-neutral-300 cursor-pointer"
              >
                Skani Abiria Mwingine
              </button>
            </div>
          ) : (
            <>
              <div className="relative aspect-square w-full max-h-[300px] mx-auto rounded-3xl overflow-hidden bg-neutral-950 border border-neutral-800">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${isMirrored ? 'scale-x-[-1]' : ''}`}
                />
                {modality === 'face' ? (
                  <BiometricFaceCanvas
                    videoRef={videoRef}
                    isVideoActive={isVideoActive}
                    mirrored={isMirrored}
                    phase={
                      stage === 'verifying'
                        ? 'verifying'
                        : stage === 'unregistered'
                        ? 'unregistered'
                        : stage === 'error'
                        ? 'error'
                        : 'align_center'
                    }
                    isUnregistered={stage === 'unregistered'}
                    faceConfidence={liveConfidence}
                    onFaceTracked={handleFaceTracked}
                  />
                ) : (
                  <BiometricPalmCanvas
                    videoRef={videoRef}
                    isVideoActive={isVideoActive}
                    mirrored={isMirrored}
                    phase={
                      stage === 'verifying'
                        ? 'verifying'
                        : stage === 'unregistered'
                        ? 'unregistered'
                        : 'align_center'
                    }
                    isUnregistered={stage === 'unregistered'}
                    palmConfidence={liveConfidence}
                    onPalmTracked={handlePalmTracked}
                    showCornerStats={false}
                  />
                )}
                <button
                  type="button"
                  onClick={handleToggleFacing}
                  aria-label="Badili kamera"
                  className="absolute top-3 right-3 p-2 rounded-full bg-black/55 text-white hover:bg-black/75 transition-colors cursor-pointer"
                >
                  <SwitchCamera className="w-4 h-4" />
                </button>
                {(stage === 'initializing' || stage === 'verifying') && (
                  <div className="absolute inset-0 bg-black/45 flex flex-col items-center justify-center gap-2 text-white p-4 text-center">
                    <Loader2 className="w-8 h-8 animate-spin motion-reduce:animate-none text-indigo-400" />
                    <span className="text-xs font-bold">{statusMessage}</span>
                  </div>
                )}
              </div>

              {errorMessage ? (
                <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{errorMessage}</span>
                </div>
              ) : (
                <p className="text-xs text-center font-medium text-neutral-600 dark:text-neutral-300">
                  {statusMessage}
                </p>
              )}

              {stage === 'unregistered' || stage === 'error' ? (
                <button
                  type="button"
                  onClick={handleRescan}
                  className="w-full py-3 rounded-2xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Jaribu Kuskani Tena</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!isVideoActive || stage !== 'scanning'}
                  onClick={runCheckInScan}
                  className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-black text-sm flex items-center justify-center gap-2 shadow-md transition-colors cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>
                    {modality === 'face'
                      ? 'Skani Uso & Tafuta Tiketi'
                      : 'Skani Kiganja & Tafuta Tiketi'}
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

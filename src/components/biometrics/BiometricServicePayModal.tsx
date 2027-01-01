import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Hand,
  Loader2,
  Lock,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  SwitchCamera,
  X,
  AlertTriangle,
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

export type BiometricServiceType =
  | 'daladala_fare'
  | 'student_fare'
  | 'bus_ticket'
  | 'ride_fare'
  | 'parking'
  | 'ticket'
  | 'clinic'
  | 'order_checkout'
  | 'service_pay';

export interface BiometricPaySuccessResult {
  txId: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  mode: 'face' | 'palm';
  confidencePct: number;
  amount: number;
  serviceType: BiometricServiceType;
}

interface BiometricServicePayModalProps {
  isOpen: boolean;
  onClose: () => void;
  amount: number;
  serviceType: BiometricServiceType;
  serviceLabel: string;
  stationName?: string;
  targetMode: 'self' | 'operator';
  /** In 'self' mode, optionally supply current user's UID for strict 1:1 verification. */
  targetUid?: string;
  /** Optional merchant/vendor UID to credit in 'self' mode (verified server-side). */
  recipientUid?: string;
  extraNote?: string;
  defaultModality?: 'face' | 'palm';
  onSuccess: (result: BiometricPaySuccessResult) => void;
}

type ModalStage =
  | 'initializing'
  | 'scanning'
  | 'verifying'
  | 'pin_required'
  | 'submitting'
  | 'success'
  | 'unregistered'
  | 'error';

export default function BiometricServicePayModal({
  isOpen,
  onClose,
  amount,
  serviceType,
  serviceLabel,
  stationName,
  targetMode,
  targetUid,
  recipientUid,
  extraNote,
  defaultModality = 'face',
  onSuccess,
}: BiometricServicePayModalProps) {
  const [modality, setModality] = useState<'face' | 'palm'>(defaultModality);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>(
    targetMode === 'operator' ? 'environment' : 'user'
  );
  const [stage, setStage] = useState<ModalStage>('initializing');
  const [statusMessage, setStatusMessage] = useState('Inawasha kamera ya bayometriki...');
  const [errorMessage, setErrorMessage] = useState('');
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [matchedCustomer, setMatchedCustomer] = useState<RegisteredFaceCustomer | null>(null);
  const [assertionToken, setAssertionToken] = useState('');
  const [confidencePct, setConfidencePct] = useState(0);
  const [txIdResult, setTxIdResult] = useState('');
  const [liveConfidence, setLiveConfidence] = useState(0);
  const [isVideoActive, setIsVideoActive] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const verifyInFlightRef = useRef(false);
  const livenessRef = useRef({ blinkCount: 0, smileObserved: false, pinchCount: 0, palmLive: false });

  const cleanAmount = Math.max(0, Math.round(Number(amount || 0)));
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
        nextModality === 'face' ? 'Inawasha kamera ya Uso...' : 'Inawasha kamera ya Kiganja...'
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
            ? 'Weka uso wako katikati ya fremu kwenye mwanga mzuri.'
            : 'Fungua kiganja cha mkono mbele ya kamera.'
        );
      } catch (err) {
        setStage('error');
        setErrorMessage(formatCameraPermissionErrorSw(err));
      }
    },
    [stopCamera]
  );

  // Reset modal state on open and clean up camera on close or unmount
  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }
    const initialFacing: 'user' | 'environment' =
      targetMode === 'operator' ? 'environment' : 'user';
    setModality(defaultModality);
    setFacingMode(initialFacing);
    setPin('');
    setPinError('');
    setMatchedCustomer(null);
    setAssertionToken('');
    setConfidencePct(0);
    setTxIdResult('');
    setLiveConfidence(0);
    setErrorMessage('');
    livenessRef.current = { blinkCount: 0, smileObserved: false, pinchCount: 0, palmLive: false };
    void startCamera(initialFacing, defaultModality);

    return () => {
      stopCamera();
    };
  }, [isOpen, defaultModality, targetMode, startCamera, stopCamera]);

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
    (nextModality: 'face' | 'palm') => {
      if (nextModality === modality) return;
      setModality(nextModality);
      void startCamera(facingMode, nextModality);
    },
    [facingMode, modality, startCamera]
  );

  const handleToggleFacing = useCallback(() => {
    const nextFacing: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    void startCamera(nextFacing, modality);
  }, [facingMode, modality, startCamera]);

  const runVerification = useCallback(async () => {
    if (verifyInFlightRef.current || !videoRef.current || !isVideoActive) return;
    verifyInFlightRef.current = true;
    setStage('verifying');
    setErrorMessage('');
    setStatusMessage(
      modality === 'face'
        ? 'Inahakiki uso wako kwa seva salama...'
        : 'Inahakiki kiganja chako kwa seva salama...'
    );

    try {
      const frozenCanvas = captureFrozenVideoCanvas(videoRef.current, isMirrored, 640);
      if (!frozenCanvas) {
        setStage('scanning');
        setStatusMessage('Picha ya kamera haijatulia. Jaribu tena.');
        return;
      }

      if (modality === 'face') {
        const res = await identifyCustomerFromCamera(frozenCanvas, [], {
          mirrored: false, // already mirrored by captureFrozenVideoCanvas
          maxDistance: KIZINGITI_USO,
          enforceQuality: true,
          targetUid: targetMode === 'self' ? targetUid : undefined,
          purpose: 'service_pay',
          livenessSignals: {
            blinkCount: livenessRef.current.blinkCount,
            smileObserved: livenessRef.current.smileObserved,
          },
        });

        if (res.status === 'matched' && res.customer && res.biometricAssertionToken) {
          stopCamera();
          setMatchedCustomer(res.customer);
          setAssertionToken(res.biometricAssertionToken);
          setConfidencePct(Math.round(res.match?.confidencePct || 96));
          setPin('');
          setPinError('');
          setStage('pin_required');
          setStatusMessage('Uso umethibitishwa! Weka PIN ya tarakimu 4 kukamilisha malipo.');
          return;
        }

        if (res.status === 'auth_error') {
          setStage('error');
          setErrorMessage(res.message || 'Tafadhali ingia kwenye akaunti yako kwanza.');
          return;
        }

        if (res.status === 'low_quality' || res.status === 'no_face' || res.status === 'spoof_suspected') {
          setStage('scanning');
          setStatusMessage(res.message || 'Sogea karibu kwenye mwanga mzuri na jaribu tena.');
          return;
        }

        setStage('unregistered');
        setErrorMessage(
          res.message || 'Uso huu haujasajiliwa kwenye PapoPay au utambuzi haukuwa wazi.'
        );
      } else {
        const res = await identifyCustomerByPalm(frozenCanvas, [], {
          mirrored: false,
          sourceAlreadyMirrored: true,
          maxDistance: KIZINGITI_KIGANJA,
          enforceQuality: false,
          targetUid: targetMode === 'self' ? targetUid : undefined,
          purpose: 'service_pay',
          livenessSignals: {
            pinchCount: livenessRef.current.pinchCount,
            livenessObserved: livenessRef.current.palmLive,
          },
        });

        if (res.status === 'matched' && res.customer && res.biometricAssertionToken) {
          stopCamera();
          setMatchedCustomer(res.customer);
          setAssertionToken(res.biometricAssertionToken);
          setConfidencePct(Math.round(res.match?.confidencePct || 95));
          setPin('');
          setPinError('');
          setStage('pin_required');
          setStatusMessage('Kiganja kimethibitishwa! Weka PIN ya tarakimu 4 kukamilisha malipo.');
          return;
        }

        if (res.status === 'auth_error') {
          setStage('error');
          setErrorMessage(res.message || 'Tafadhali ingia kwenye akaunti yako kwanza.');
          return;
        }

        if (res.status === 'low_quality' || res.status === 'no_hand' || res.status === 'spoof_suspected') {
          setStage('scanning');
          setStatusMessage(res.message || 'Fungua kiganja vizuri mbele ya kamera na jaribu tena.');
          return;
        }

        setStage('unregistered');
        setErrorMessage(
          res.message || 'Kiganja hiki hakijasajiliwa kwenye PapoPay au utambuzi haukuwa wazi.'
        );
      }
    } catch (err: any) {
      setStage('error');
      setErrorMessage(err?.message || 'Hitilafu ya mtandao wakati wa kuhakiki. Jaribu tena.');
    } finally {
      verifyInFlightRef.current = false;
    }
  }, [isMirrored, isVideoActive, modality, stopCamera, targetMode, targetUid]);

  const handleFaceTracked = useCallback(
    (info: FaceTrackResult) => {
      if (info.detected) {
        setLiveConfidence(Math.round((info.qualityScore || info.confidence || 0)));
        if (info.blinkCount > livenessRef.current.blinkCount) {
          livenessRef.current.blinkCount = info.blinkCount;
        }
        if (info.isSmiling) {
          livenessRef.current.smileObserved = true;
        }
      } else {
        setLiveConfidence(0);
      }
    },
    []
  );

  const handlePalmTracked = useCallback((info: PalmTrackResult) => {
    if (info.detected) {
      setLiveConfidence(Math.round(info.qualityScore || info.confidence || 0));
      if (info.livenessObserved) {
        livenessRef.current.palmLive = true;
      }
    } else {
      setLiveConfidence(0);
    }
  }, []);

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchedCustomer || !assertionToken) return;
    if (!/^\d{4}$/.test(pin)) {
      setPinError('Weka PIN ya tarakimu 4.');
      return;
    }

    setPinError('');
    setStage('submitting');
    const txId = `BIO-${serviceType.toUpperCase().slice(0, 6)}-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

    try {
      const headers = await getAuthHeaders();
      const resp = await fetch('/api/biometrics/pay-service', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          txId,
          customerId: matchedCustomer.id,
          customerName: matchedCustomer.name,
          customerPhone: matchedCustomer.phone,
          amount: cleanAmount,
          customerPin: pin,
          biometricAssertionToken: assertionToken,
          serviceType,
          serviceLabel,
          stationName: stationName || serviceLabel,
          targetMode,
          recipientUid: targetMode === 'self' ? recipientUid : undefined,
          securityMethod: modality === 'palm' ? 'PalmBiometric' : 'FaceBiometric',
          faceConfidence: confidencePct,
          extraNote,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.ok) {
        setStage('pin_required');
        setPinError(json?.error || 'Imeshindikana kukamilisha malipo. Hakiki PIN au salio.');
        return;
      }

      setTxIdResult(json.txId || txId);
      setStage('success');
      onSuccess({
        txId: json.txId || txId,
        customerId: matchedCustomer.id,
        customerName: matchedCustomer.name || 'Mteja wa PapoPay',
        customerPhone: matchedCustomer.phone,
        mode: modality,
        confidencePct,
        amount: cleanAmount,
        serviceType,
      });
    } catch (err: any) {
      setStage('pin_required');
      setPinError(err?.message || 'Hitilafu ya mtandao. Jaribu tena.');
    }
  };

  const handleRetryScan = () => {
    setMatchedCustomer(null);
    setAssertionToken('');
    setPin('');
    setPinError('');
    setErrorMessage('');
    void startCamera(facingMode, modality);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[700] bg-neutral-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto motion-reduce:transition-none"
      role="dialog"
      aria-modal="true"
      aria-label="Malipo ya Uso au Kiganja"
    >
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl my-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-100 dark:border-neutral-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center shadow-sm shrink-0">
              {modality === 'face' ? <ScanFace className="w-5 h-5" /> : <Hand className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-sm text-neutral-900 dark:text-white truncate">
                {modality === 'face' ? 'Face Pay (Lipa kwa Uso)' : 'Palm Pay (Lipa kwa Kiganja)'}
              </h3>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                {serviceLabel} · <strong className="text-emerald-600 dark:text-emerald-400 font-mono">TSh {cleanAmount.toLocaleString()}</strong>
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

        {/* Modality Toggle */}
        {stage !== 'pin_required' && stage !== 'submitting' && stage !== 'success' && (
          <div className="px-5 pt-4">
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-neutral-100 dark:bg-neutral-800">
              <button
                type="button"
                onClick={() => handleSwitchModality('face')}
                className={`py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  modality === 'face'
                    ? 'bg-white dark:bg-neutral-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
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
                    ? 'bg-white dark:bg-neutral-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                <Hand className="w-4 h-4" />
                <span>Kiganja (Palm)</span>
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="p-5 space-y-4">
          {stage === 'success' ? (
            <div className="text-center space-y-3 py-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <h4 className="font-black text-lg text-neutral-900 dark:text-white">
                Malipo Yamekamilika!
              </h4>
              <p className="text-xs text-neutral-600 dark:text-neutral-300">
                <strong>{matchedCustomer?.name || 'Mteja'}</strong> amelipa{' '}
                <strong className="text-emerald-600 font-mono">TSh {cleanAmount.toLocaleString()}</strong> kwa{' '}
                {modality === 'face' ? 'Uso (Face Pay)' : 'Kiganja (Palm Pay)'}.
              </p>
              <div className="bg-neutral-50 dark:bg-neutral-800/70 rounded-2xl p-3 text-[11px] space-y-1 border border-neutral-200 dark:border-neutral-700">
                <div className="flex justify-between">
                  <span className="text-neutral-500">Rejea:</span>
                  <span className="font-mono font-bold text-neutral-900 dark:text-white">{txIdResult}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">Uhakika wa Bayometriki:</span>
                  <span className="font-bold text-emerald-600">{confidencePct}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">Faragha ya Salio:</span>
                  <span className="font-bold text-neutral-700 dark:text-neutral-300">Risiti imetumwa faragha</span>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm transition-colors cursor-pointer"
              >
                Maliza
              </button>
            </div>
          ) : stage === 'pin_required' || stage === 'submitting' ? (
            <form onSubmit={handleSubmitPayment} className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-black text-emerald-900 dark:text-emerald-200 truncate">
                    {matchedCustomer?.name || 'Mteja wa PapoPay'}
                  </p>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    {modality === 'face' ? 'Uso' : 'Kiganja'} kimethibitishwa ({confidencePct}%)
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Weka PIN ya PapoPay (tarakimu 4) kulipa TSh {cleanAmount.toLocaleString()}</span>
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  autoFocus
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                    setPinError('');
                  }}
                  placeholder="••••"
                  className="w-full py-3.5 px-4 text-center text-2xl font-mono tracking-[0.6em] rounded-2xl border-2 border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                />
                {pinError && (
                  <p className="text-xs font-semibold text-red-600 dark:text-red-400">{pinError}</p>
                )}
              </div>

              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 text-center">
                Salio lako halionyeshwi kwenye skrini hii; risiti ya siri itatumwa kwenye WhatsApp yako.
              </p>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={stage === 'submitting'}
                  onClick={handleRetryScan}
                  className="flex-1 py-3 rounded-2xl border border-neutral-200 dark:border-neutral-700 text-xs font-bold text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Skani Tena
                </button>
                <button
                  type="submit"
                  disabled={stage === 'submitting' || pin.length !== 4}
                  className="flex-1 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {stage === 'submitting' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                      <span>Inalipa...</span>
                    </>
                  ) : (
                    <span>Thibitisha Malipo</span>
                  )}
                </button>
              </div>
            </form>
          ) : (
            <>
              {/* Camera Viewport */}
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
                    <Loader2 className="w-8 h-8 animate-spin motion-reduce:animate-none text-emerald-400" />
                    <span className="text-xs font-bold">{statusMessage}</span>
                  </div>
                )}
              </div>

              {/* Status / Error Message */}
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

              {/* Action Buttons */}
              <div className="flex gap-2">
                {(stage === 'unregistered' || stage === 'error') ? (
                  <button
                    type="button"
                    onClick={handleRetryScan}
                    className="w-full py-3 rounded-2xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Jaribu Kuskani Tena</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!isVideoActive || stage !== 'scanning'}
                    onClick={runVerification}
                    className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-sm flex items-center justify-center gap-2 shadow-md transition-colors cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>
                      {modality === 'face'
                        ? `Thibitisha Uso & Lipa TSh ${cleanAmount.toLocaleString()}`
                        : `Thibitisha Kiganja & Lipa TSh ${cleanAmount.toLocaleString()}`}
                    </span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

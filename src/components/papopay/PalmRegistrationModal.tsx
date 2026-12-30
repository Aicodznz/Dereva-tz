import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Hand,
  CheckCircle2,
  AlertCircle,
  X,
  ShieldCheck,
  Camera,
  RefreshCw,
  Sparkles,
  Volume2,
  VolumeX,
  Phone,
  User,
  Check,
  Lock,
  SwitchCamera,
  Flashlight,
  CreditCard,
  MapPin,
} from 'lucide-react';
import { playPaymentChime, triggerHapticTap } from '../../utils/nfcPayment';
import { BiometricPalmCanvas, PalmTrackResult } from './BiometricPalmCanvas';
import { toast } from 'sonner';
import { normalizeTzPhone } from '../../lib/faceBiometrics';
import { safishaSimu, safishaNida, KIZINGITI_KIGANJA } from '../../lib/registrationValidation';
import {
  averagePalmDescriptors,
  extractPalmBiometrics,
  PALM_DESCRIPTOR_LENGTH,
  PALM_MODEL_VERSION,
  PalmTemplateEntry,
} from '../../lib/palmBiometrics';
import {
  isInvalidPlaceholderName,
  RegisteredFaceCustomer,
  saveEnrolledPalmCustomer,
} from '../../lib/faceRegistry';
import {
  attachStreamToVideo,
  formatCameraPermissionErrorSw,
  openMobileCameraStream,
  setVideoTorchEnabled,
  stopMediaStream,
} from '../../lib/mobileCamera';
import { prefetchPalmModels, triggerSwModelPrecache } from '../../lib/biometricPreload';

interface PalmRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (registeredData: {
    name: string;
    phone: string;
    palmEmbeddingId: string;
    palmPhotoUrl?: string;
    palmDescriptor?: number[];
    palmTemplates?: PalmTemplateEntry[];
    palmHandedness?: 'Left' | 'Right' | 'Any';
    pin?: string;
    customer?: RegisteredFaceCustomer;
  }) => void;
  initialName?: string;
  initialPhone?: string;
  initialNida?: string;
  hasPinSet?: boolean;
  skipPhoneIfSet?: boolean;
  nearbyWakalas?: Array<{ businessName?: string; stationCode?: string; location?: string }>;
  uid?: string;
  enrolledByWakalaUid?: string;
  enrolledByWakalaName?: string;
  enrolledAtStationId?: string;
  setAsCurrentDeviceProfile?: boolean;
}

type Step = 'info_form' | 'camera_capture' | 'analyzing_mesh' | 'completed';

interface CaptureStageDef {
  id: 'open_center' | 'liveness_flex' | 'angled_verify';
  title: string;
  instruction: string;
}

const PALM_CAPTURE_STAGES: CaptureStageDef[] = [
  {
    id: 'open_center',
    title: '1. Kiganja Wazi Katikati',
    instruction: 'Weka kiganja wazi ndani ya fremu kwenye mwanga mzuri',
  },
  {
    id: 'liveness_flex',
    title: '2. Kunja Vidole & Fumbua (Liveness)',
    instruction: 'Kunja vidole kidogo kisha fumbua tena kuonesha uhai',
  },
  {
    id: 'angled_verify',
    title: '3. Mkao wa Mwisho (Stability)',
    instruction: 'Shikilia kiganja wazi imara kwa alama imara za 1:N',
  },
];

export const PalmRegistrationModal: React.FC<PalmRegistrationModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialName = '',
  initialPhone = '',
  initialNida = '',
  hasPinSet = false,
  skipPhoneIfSet = true,
  nearbyWakalas = [],
  uid,
  enrolledByWakalaUid,
  enrolledByWakalaName,
  enrolledAtStationId,
  setAsCurrentDeviceProfile = true,
}) => {
  const [step, setStep] = useState<Step>('info_form');
  const [fullName, setFullName] = useState(isInvalidPlaceholderName(initialName) ? '' : initialName);
  const [phone, setPhone] = useState(initialPhone);
  const [nidaNumber, setNidaNumber] = useState(initialNida);
  const [editingPhone, setEditingPhone] = useState(false);
  const [pin, setPin] = useState('');
  const [dailyLimit, setDailyLimit] = useState<number>(250000);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [palmEmbeddingId, setPalmEmbeddingId] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);

  // Live tracker telemetry
  const [isPalmReady, setIsPalmReady] = useState(false);
  const [liveConfidence, setLiveConfidence] = useState(0);
  const [liveLux, setLiveLux] = useState(85);
  const [liveSharpness, setLiveSharpness] = useState(65);
  const [liveDistance, setLiveDistance] = useState(35);
  const [liveOpenness, setLiveOpenness] = useState(0);
  const [livePalmFacing, setLivePalmFacing] = useState(true);
  const [liveHandedness, setLiveHandedness] = useState<'Left' | 'Right' | 'Unknown'>('Unknown');
  const [livePinchCount, setLivePinchCount] = useState(0);
  const [liveQualityOk, setLiveQualityOk] = useState(false);
  const [liveQualityScore, setLiveQualityScore] = useState(0);
  const [liveQualityHint, setLiveQualityHint] = useState('Weka ndani ya kiganja wazi katikati ya kamera');

  // Guided 3-stage capture state
  const [stageIndex, setStageIndex] = useState(0);
  const [capturedTemplates, setCapturedTemplates] = useState<PalmTemplateEntry[]>([]);
  const [isStageBusy, setIsStageBusy] = useState(false);
  const [autoCaptureEnabled, setAutoCaptureEnabled] = useState(true);

  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const readyFramesRef = useRef<number>(0);
  const progressTimerRef = useRef<number | null>(null);
  const completionTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (progressTimerRef.current !== null) {
      window.clearTimeout(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    if (completionTimerRef.current !== null) {
      window.clearTimeout(completionTimerRef.current);
      completionTimerRef.current = null;
    }
  };

  const speak = (text: string) => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'sw-TZ';
        utterance.rate = 1.05;
        window.speechSynthesis.speak(utterance);
      }
    } catch {}
  };

  const prevOpenRef = useRef<boolean>(false);

  useEffect(() => {
    const justOpened = isOpen && !prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (justOpened) {
      if (initialName && !isInvalidPlaceholderName(initialName)) {
        setFullName(initialName);
      } else if (isInvalidPlaceholderName(fullName)) {
        setFullName('');
      }
      if (initialPhone) setPhone(initialPhone);
      if (initialNida) setNidaNumber(String(initialNida).replace(/\D/g, '').slice(0, 20));
      setEditingPhone(false);
      setPin('');
      void triggerSwModelPrecache(true);
      void prefetchPalmModels(true);
    }
  }, [isOpen, initialName, initialPhone, initialNida]);

  const stopCamera = () => {
    setTorchEnabled(false);
    setTorchSupported(false);
    stopMediaStream(mediaStreamRef.current, videoRef.current);
    mediaStreamRef.current = null;
  };

  const startCamera = async (facing: 'user' | 'environment' = cameraFacing) => {
    try {
      setCameraError(null);
      stopMediaStream(mediaStreamRef.current);
      mediaStreamRef.current = null;
      const { stream, torchSupported: hasTorch } = await openMobileCameraStream({
        facingMode: facing,
        idealWidth: 640,
        idealHeight: 480,
      });
      mediaStreamRef.current = stream;
      setTorchSupported(hasTorch);
      setTorchEnabled(false);
      await attachStreamToVideo(videoRef.current, stream);
    } catch (err) {
      setTorchSupported(false);
      setTorchEnabled(false);
      setCameraError(formatCameraPermissionErrorSw(err));
    }
  };

  const toggleTorch = async () => {
    const nextState = !torchEnabled;
    const ok = await setVideoTorchEnabled(mediaStreamRef.current, nextState);
    if (ok) {
      setTorchEnabled(nextState);
    } else {
      toast.error('Tochi ya kamera haipatikani.');
    }
  };

  useEffect(() => {
    if (isOpen && step === 'camera_capture') {
      startCamera(cameraFacing);
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [isOpen, step, cameraFacing]);

  useEffect(() => {
    if (!isOpen) {
      clearTimers();
      setStep('info_form');
      setCapturedPhoto(null);
      setAnalysisProgress(0);
      setPalmEmbeddingId('');
      setCaptureError(null);
      setStageIndex(0);
      setCapturedTemplates([]);
      setIsStageBusy(false);
      readyFramesRef.current = 0;
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, []);

  const activeStage = PALM_CAPTURE_STAGES[stageIndex] || PALM_CAPTURE_STAGES[0];

  const handlePalmTracked = (data: PalmTrackResult) => {
    setLiveConfidence(data.confidence);
    setLiveLux(data.brightness);
    setLiveSharpness(data.sharpness);
    setLiveDistance(data.distanceCm);
    setLiveOpenness(data.opennessScore);
    setLivePalmFacing(data.isPalmFacing);
    setLiveHandedness(data.handedness);
    setLivePinchCount(data.pinchCount);
    setLiveQualityOk(data.qualityOk);
    setLiveQualityScore(data.qualityScore);
    setLiveQualityHint(data.qualityHint);
    setIsPalmReady(data.detected);

    if (!autoCaptureEnabled || step !== 'camera_capture' || isStageBusy) return;

    if (!data.detected || !data.isPalmFacing || !data.qualityOk) {
      readyFramesRef.current = 0;
      return;
    }

    if (activeStage.id === 'open_center') {
      if (data.opennessScore >= 68 && data.qualityScore >= 60) {
        readyFramesRef.current += 1;
        if (readyFramesRef.current >= 4) {
          readyFramesRef.current = 0;
          captureCurrentStage(false);
        }
      } else {
        readyFramesRef.current = 0;
      }
    } else if (activeStage.id === 'liveness_flex') {
      // Wait for user to pinch/flex AND return to a flat open inner palm so template matches open verification frames
      if (data.pinchCount >= 1 && data.opennessScore >= 68 && data.qualityScore >= 58) {
        readyFramesRef.current += 1;
        if (readyFramesRef.current >= 3) {
          readyFramesRef.current = 0;
          captureCurrentStage(false);
        }
      } else {
        readyFramesRef.current = 0;
      }
    } else if (activeStage.id === 'angled_verify') {
      if (data.opennessScore >= 68 && data.qualityScore >= 60) {
        readyFramesRef.current += 1;
        if (readyFramesRef.current >= 4) {
          readyFramesRef.current = 0;
          captureCurrentStage(false);
        }
      } else {
        readyFramesRef.current = 0;
      }
    }
  };

  const hasSavedPhone = Boolean(skipPhoneIfSet && normalizeTzPhone(initialPhone).length >= 9);
  const hasSavedNida = Boolean(initialNida && String(initialNida).replace(/\D/g, '').length === 20);

  const handleProceedToCamera = async () => {
    if (!fullName.trim() || !phone.trim()) {
      toast.error('Tafadhali jaza Jina Kamili na Namba ya Simu kwanza.');
      return;
    }
    if (isInvalidPlaceholderName(fullName)) {
      toast.error('Tafadhali andika jina halisi la mteja (sio ujumbe wa mfumo).');
      return;
    }
    let canonicalPhone = '';
    try {
      canonicalPhone = safishaSimu(phone);
    } catch (err: any) {
      toast.error(err?.message || 'Namba ya simu si sahihi');
      return;
    }
    let cleanNida = '';
    if (!hasSavedNida) {
      try {
        cleanNida = safishaNida(nidaNumber);
      } catch (err: any) {
        toast.error(err?.message || 'Namba ya NIDA lazima iwe na tarakimu 20');
        return;
      }
    } else {
      cleanNida = String(nidaNumber || initialNida).replace(/\D/g, '');
    }
    if (!hasPinSet && !/^\d{4,6}$/.test(pin.trim())) {
      toast.error('Weka PIN ya siri yenye tarakimu 4 hadi 6.');
      return;
    }

    // Check phone & NIDA in DB BEFORE opening camera
    try {
      const checkRes = await fetch('/api/auth/check-registration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: canonicalPhone,
          nidaNumber: cleanNida.length === 20 ? cleanNida : undefined,
          ...(uid ? { excludeUid: uid } : {}),
        }),
      });
      const checkJson = await checkRes.json().catch(() => ({}));
      if (!checkRes.ok) {
        toast.error(String(checkJson?.message || checkJson?.error || 'Imeshindwa kukagua namba.'));
        return;
      }
      if (checkJson?.phoneExists || checkJson?.nidaExists) {
        toast.error(String(checkJson.message || 'Namba ya simu au NIDA imeshasajiliwa'), { duration: 7000 });
        return;
      }
    } catch {
      toast.error('Imeshindwa kukagua namba kwenye database. Hakikisha una mtandao kisha jaribu tena.');
      return;
    }

    triggerHapticTap();
    setStageIndex(0);
    setCapturedTemplates([]);
    setCaptureError(null);
    readyFramesRef.current = 0;
    setStep('camera_capture');
    speak('Weka upande wa ndani wa kiganja chako wazi mbele ya kamera kwenye mwanga mzuri.');
  };

  const finalizePalmEnrollment = async (templates: PalmTemplateEntry[], leadPhoto: string) => {
    const firstVector = templates[0]?.descriptor;
    if (!firstVector || firstVector.length !== PALM_DESCRIPTOR_LENGTH) {
      setCaptureError('Imeshindwa kutoa alama za kiganja. Tafadhali jaribu tena.');
      setStep('camera_capture');
      return;
    }

    const averagedDescriptor = averagePalmDescriptors(templates.map((t) => t.descriptor));
    const dominantHand = templates[0]?.handedness || (liveHandedness !== 'Unknown' ? liveHandedness : 'Right');
    const normPhone = normalizeTzPhone(phone);

    // Authoritative server-side duplicate palm check before saving (fail-closed)
    try {
      const srvDupRes = await fetch('/api/auth/check-biometric-duplicate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'palm',
          descriptor: averagedDescriptor,
          handedness: dominantHand,
          ...(uid ? { excludeUid: uid } : {}),
          ...(normPhone ? { excludePhone: normPhone } : {}),
        }),
      });
      const srvDupJson = await srvDupRes.json().catch(() => null);
      if (srvDupRes.ok && srvDupJson?.ok) {
        console.log('Kiganja kilicho karibu zaidi (modal server):', {
          umbali: srvDupJson.closestDistance ?? Infinity,
          kizingiti: srvDupJson.threshold ?? KIZINGITI_KIGANJA,
          checkedCount: srvDupJson.checkedCount ?? 0,
          biometricExists: Boolean(srvDupJson.biometricExists),
        });
      }
      if (!srvDupRes.ok || !srvDupJson?.ok) {
        setStep('camera_capture');
        setStageIndex(0);
        setCapturedTemplates([]);
        const msg = String(
          srvDupJson?.error || 'Imeshindwa kukagua usajili wa kiganja kwenye seva. Hakikisha una mtandao kisha jaribu tena.'
        );
        setCaptureError(msg);
        speak('Imeshindwa kukagua kiganja kwenye seva. Tafadhali jaribu tena.');
        toast.error(msg, { duration: 6000 });
        return;
      }
      if (srvDupJson.biometricExists) {
        setStep('camera_capture');
        setStageIndex(0);
        setCapturedTemplates([]);
        const hintSuffix = srvDupJson.maskedHint ? ` (${srvDupJson.maskedHint})` : '';
        const msg = `${String(
          srvDupJson.message || 'Kiganja hiki tayari kimesajiliwa kwenye akaunti nyingine ya PapoPay.'
        )}${hintSuffix}`;
        setCaptureError(msg);
        speak('Kiganja hiki tayari kimesajiliwa kwenye akaunti nyingine.');
        toast.error(msg, { duration: 6000 });
        return;
      }
    } catch {
      setStep('camera_capture');
      setStageIndex(0);
      setCapturedTemplates([]);
      const msg = 'Imeshindwa kukagua kiganja kwenye seva. Hakikisha una mtandao kisha jaribu tena.';
      setCaptureError(msg);
      speak('Hakuna muunganisho wa seva. Tafadhali jaribu tena.');
      toast.error(msg, { duration: 6000 });
      return;
    }

    const newPalmId = `PALM-TZ-${Math.floor(1000 + Math.random() * 9000)}-${fullName
      .trim()
      .slice(0, 3)
      .toUpperCase()}`;
    setPalmEmbeddingId(newPalmId);
    setStep('analyzing_mesh');
    setAnalysisProgress(25);
    speak('Tunahifadhi alama za kiganja chako kwa usalama wa PapoPay...');

    clearTimers();
    progressTimerRef.current = window.setTimeout(() => setAnalysisProgress(65), 350);

    try {
      const cleanNida = nidaNumber.replace(/\D/g, '');
      const savedCustomer = await saveEnrolledPalmCustomer({
        uid,
        name: fullName.trim(),
        phone: phone.trim(),
        palmEmbeddingId: newPalmId,
        palmPhotoUrl: leadPhoto,
        palmDescriptor: averagedDescriptor,
        palmTemplates: templates,
        palmHandedness: dominantHand,
        biometricProfile: {
          qualityScore: liveQualityScore || 88,
          livenessVerified: true,
          capturedStages: templates.map((t) => t.label),
          modelVersion: PALM_MODEL_VERSION,
        },
        dailyLimit,
        nidaNumber: cleanNida.length === 20 ? cleanNida : undefined,
        pin: !hasPinSet && /^\d{4,6}$/.test(pin.trim()) ? pin.trim() : undefined,
        enrolledByWakalaUid,
        enrolledByWakalaName,
        enrolledAtStationId,
        setAsCurrentDeviceProfile,
      });

      clearTimers();
      setAnalysisProgress(100);
      stopCamera();
      setStep('completed');
      playPaymentChime();
      triggerHapticTap();
      speak(`Hongera ${fullName.split(' ')[0]}! Kiganja chako kimesajiliwa kwenye PapoPay Palm Pay.`);

      completionTimerRef.current = window.setTimeout(() => {
        onSuccess({
          name: savedCustomer.name,
          phone: savedCustomer.phone,
          palmEmbeddingId: savedCustomer.palmEmbeddingId || newPalmId,
          palmPhotoUrl: savedCustomer.palmPhotoUrl || leadPhoto,
          palmDescriptor: savedCustomer.palmDescriptor || averagedDescriptor,
          palmTemplates: templates,
          palmHandedness: dominantHand,
          pin: pin.trim(),
          customer: savedCustomer,
        });
      }, 1150);
    } catch (err: any) {
      clearTimers();
      console.error('Palm enrollment error:', err);
      setStep('camera_capture');
      setCaptureError(err?.message || 'Imeshindwa kuhifadhi alama za kiganja. Jaribu tena.');
    }
  };

  const captureCurrentStage = async (manualTrigger: boolean) => {
    if (isStageBusy || !videoRef.current) return;
    if (videoRef.current.readyState < 2 || videoRef.current.videoWidth === 0) {
      if (manualTrigger) {
        setCaptureError('Kamera bado inawaka. Subiri sekunde moja.');
      }
      return;
    }

    setIsStageBusy(true);
    setCaptureError(null);

    try {
      const res = await extractPalmBiometrics(videoRef.current, {
        mirrored: cameraFacing === 'user',
        enforceQuality: manualTrigger ? false : true,
        strictOpen: true,
      });

      if (!res.ok) {
        const errMsg = 'message' in res ? res.message : 'Kiganja hakijasomeka wazi.';
        if (manualTrigger) {
          setCaptureError(errMsg);
          toast.warning(errMsg);
        }
        return;
      }

      const stage = PALM_CAPTURE_STAGES[stageIndex];
      const nextTemplate: PalmTemplateEntry = {
        label: stage.id,
        descriptor: res.descriptor,
        handedness: res.handedness,
      };
      const updated = [...capturedTemplates, nextTemplate];
      setCapturedTemplates(updated);
      if (stageIndex === 0 && res.photoUrl) {
        setCapturedPhoto(res.photoUrl);
      }

      triggerHapticTap();
      const nextIdx = stageIndex + 1;
      if (nextIdx < PALM_CAPTURE_STAGES.length) {
        setStageIndex(nextIdx);
        readyFramesRef.current = 0;
        const nextStage = PALM_CAPTURE_STAGES[nextIdx];
        speak(nextStage.instruction);
        toast.success(`Sampuli ${nextIdx}/3 Imepatikana ✓`, {
          description: nextStage.instruction,
        });
      } else {
        stopCamera();
        await finalizePalmEnrollment(updated, res.photoUrl || capturedPhoto || '');
      }
    } finally {
      setIsStageBusy(false);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 16 }}
          className="relative w-full max-w-md rounded-3xl overflow-hidden bg-[#0a0f18] border border-teal-500/30 shadow-2xl shadow-teal-950/60 flex flex-col max-h-[92vh]"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-[#0e1925] to-[#0a131c] border-b border-white/10">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-teal-500/20 flex items-center justify-center border border-teal-400/40 text-teal-300">
                <Hand className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-black text-white">Usajili wa Kiganja (Palm Pay)</h3>
                <p className="text-[10px] text-teal-400 font-mono uppercase tracking-wider">
                  21-Point Palm &amp; Crease 96-D Vector
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSoundEnabled(!soundEnabled)}
                className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer"
                title={soundEnabled ? 'Zima Sauti' : 'Washa Sauti'}
              >
                {soundEnabled ? <Volume2 className="w-4 h-4 text-teal-400" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-6 overflow-y-auto flex-1 space-y-5">
            {step === 'info_form' && (
              <div className="space-y-4">
                <div className="p-3.5 rounded-2xl bg-teal-950/40 border border-teal-500/20 flex items-start gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-teal-100/90 leading-relaxed">
                    <strong className="text-teal-300">PapoPay Palm Pay:</strong> LIPA kwa kuonyesha kiganja cha mkono wako kwenye Wakala, POS Kaunta, au Kiosk — hahitaji kadi wala kugusa skrini!
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-bold text-neutral-300 flex items-center gap-1.5 mb-1">
                      <User className="w-3.5 h-3.5 text-teal-400" /> Jina Kamili la Mteja
                    </label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Mf. Baraka Juma Mrema"
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-white/5 border border-white/10 text-white text-sm focus:outline-hidden focus:border-teal-400"
                    />
                  </div>

                  {hasSavedPhone && !editingPhone ? (
                    <div className="p-3 rounded-2xl bg-emerald-950/35 border border-emerald-500/25 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Phone className="w-4 h-4 text-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                            Namba ya Akaunti (Imethibitishwa)
                          </p>
                          <p className="text-xs font-mono font-bold text-white truncate">{phone}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingPhone(true)}
                        className="text-[11px] font-bold text-teal-300 hover:underline shrink-0 cursor-pointer"
                      >
                        Badilisha
                      </button>
                    </div>
                  ) : (
                    <div>
                      <label className="text-xs font-bold text-neutral-300 flex items-center gap-1.5 mb-1">
                        <Phone className="w-3.5 h-3.5 text-teal-400" /> Namba ya Simu (1 Namba = 1 Akaunti)
                      </label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="0712 345 678"
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-white/5 border border-white/10 text-white font-mono text-sm focus:outline-hidden focus:border-teal-400"
                      />
                    </div>
                  )}

                  {!hasSavedNida && (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-neutral-300 flex items-center gap-1.5">
                          <CreditCard className="w-3.5 h-3.5 text-teal-400" /> Namba ya NIDA (Tarakimu 20)
                        </label>
                        <span className={`text-[10px] font-mono font-bold ${nidaNumber.replace(/\D/g, '').length === 20 ? 'text-emerald-400' : 'text-amber-300'}`}>
                          {nidaNumber.replace(/\D/g, '').length}/20
                        </span>
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={24}
                        value={nidaNumber}
                        onChange={(e) => setNidaNumber(e.target.value.replace(/\D/g, '').slice(0, 20))}
                        placeholder="Mf. 19950512123450000123"
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-white/5 border border-white/10 text-white font-mono text-sm focus:outline-hidden focus:border-teal-400"
                      />
                    </div>
                  )}

                  {!hasPinSet && (
                    <div>
                      <label className="text-xs font-bold text-neutral-300 flex items-center gap-1.5 mb-1">
                        <Lock className="w-3.5 h-3.5 text-emerald-400" /> PIN ya Siri ya PapoPay (Tarakimu 4-6)
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={pin}
                        onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                        placeholder="Weka PIN ya siri (mf. 4829)"
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-white/5 border border-white/10 text-white font-mono text-sm tracking-widest focus:outline-hidden focus:border-teal-400"
                      />
                    </div>
                  )}

                  <div>
                    <label className="text-xs font-bold text-neutral-300 block mb-1">
                      Kikomo cha Malipo ya Kiganja kwa Siku:
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {[100000, 250000, 500000].map((lim) => (
                        <button
                          key={lim}
                          type="button"
                          onClick={() => setDailyLimit(lim)}
                          className={`py-2.5 px-2 rounded-xl text-xs font-mono font-bold border transition-all cursor-pointer tabular-nums ${
                            dailyLimit === lim
                              ? 'bg-teal-500/20 border-teal-400 text-white'
                              : 'bg-white/5 border-white/5 text-neutral-400'
                          }`}
                        >
                          TZS {lim >= 1000000 ? `${lim / 1000000}M` : `${lim / 1000}k`}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleProceedToCamera}
                  className="w-full min-h-[44px] py-3.5 rounded-2xl bg-gradient-to-r from-teal-400 to-emerald-500 hover:from-teal-300 hover:to-emerald-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-teal-500/25 flex items-center justify-center gap-2 active:scale-98 transition-all mt-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Endelea Kuskani Kiganja (Hatua 3)</span>
                </button>
              </div>
            )}

            {step === 'camera_capture' && (
              <div className="space-y-3.5 flex flex-col items-center">
                <div className="w-full grid grid-cols-3 gap-2">
                  {PALM_CAPTURE_STAGES.map((st, idx) => {
                    const done = idx < capturedTemplates.length;
                    const active = idx === stageIndex;
                    return (
                      <div
                        key={st.id}
                        className={`p-2 rounded-xl border text-left transition-all ${
                          done
                            ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                            : active
                            ? 'bg-teal-500/15 border-teal-400 text-white'
                            : 'bg-white/5 border-white/10 text-neutral-500'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono font-bold">
                          <span>HATUA {idx + 1}/3</span>
                          {done && <Check className="w-3 h-3 text-emerald-400" />}
                        </div>
                        <p className="text-[10px] font-bold truncate mt-0.5">
                          {st.id === 'open_center' ? 'Kiganja Wazi' : st.id === 'liveness_flex' ? 'Kunja Vidole' : 'Thibitisha'}
                        </p>
                      </div>
                    );
                  })}
                </div>

                <div
                  className={`relative w-full aspect-[4/3] rounded-3xl overflow-hidden border-4 ${
                    liveQualityOk && isPalmReady ? 'border-emerald-400/80' : 'border-teal-500/60'
                  } bg-black flex items-center justify-center shadow-2xl transition-colors`}
                >
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className={`absolute inset-0 w-full h-full object-cover ${cameraFacing === 'user' ? 'scale-x-[-1]' : ''}`}
                  />

                  <BiometricPalmCanvas
                    videoRef={videoRef}
                    onPalmTracked={handlePalmTracked}
                    mirrored={cameraFacing === 'user'}
                    phase="align_center"
                    hudMode="mesh"
                    palmConfidence={liveConfidence}
                    lightingQuality={liveLux}
                    distanceCm={liveDistance}
                    showCornerStats={false}
                  />

                  <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5">
                    {torchSupported && cameraFacing === 'environment' && (
                      <button
                        type="button"
                        onClick={toggleTorch}
                        className={`px-2.5 py-1 rounded-full border text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                          torchEnabled
                            ? 'bg-amber-400 text-neutral-950 border-amber-300'
                            : 'bg-black/75 border-white/15 text-amber-300'
                        }`}
                      >
                        <Flashlight className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setCameraFacing((prev) => (prev === 'user' ? 'environment' : 'user'))}
                      className="px-2.5 py-1 rounded-full bg-black/75 border border-white/15 text-[10px] font-bold text-teal-300 flex items-center gap-1 cursor-pointer"
                    >
                      <SwitchCamera className="w-3.5 h-3.5" />
                      <span>{cameraFacing === 'user' ? 'Mbele' : 'Nyuma'}</span>
                    </button>
                  </div>

                  <div className="absolute bottom-2.5 inset-x-3 z-20 pointer-events-none flex justify-center">
                    <span
                      className={`text-[10px] font-mono px-3 py-1 rounded-full border ${
                        isPalmReady && !livePalmFacing
                          ? 'bg-rose-950/95 text-rose-200 border-rose-500/60'
                          : isPalmReady && liveQualityOk
                          ? 'bg-emerald-950/90 text-emerald-300 border-emerald-400/40'
                          : 'bg-black/85 text-amber-300 border-amber-500/40'
                      }`}
                    >
                      {isPalmReady ? liveQualityHint : 'Weka ndani ya kiganja wazi ndani ya fremu'}
                    </span>
                  </div>
                </div>

                <div className="w-full grid grid-cols-4 gap-1.5 text-center font-mono text-[10px] tabular-nums">
                  <div className="p-1.5 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-neutral-400 block text-[9px]">MKONO</span>
                    <strong className="text-teal-300">
                      {liveHandedness === 'Left' ? 'Kushoto' : liveHandedness === 'Right' ? 'Kulia' : '---'}
                    </strong>
                  </div>
                  <div className="p-1.5 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-neutral-400 block text-[9px]">UWAZI</span>
                    <strong className={liveOpenness >= 58 ? 'text-emerald-400' : 'text-amber-400'}>{liveOpenness}%</strong>
                  </div>
                  <div className="p-1.5 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-neutral-400 block text-[9px]">MWANGA</span>
                    <strong className={liveLux >= 24 ? 'text-emerald-400' : 'text-amber-400'}>{liveLux}</strong>
                  </div>
                  <div className="p-1.5 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-neutral-400 block text-[9px]">UBORA</span>
                    <strong className={liveQualityOk ? 'text-emerald-400' : 'text-amber-400'}>{liveQualityScore}%</strong>
                  </div>
                </div>

                {(captureError || cameraError) && (
                  <div className="w-full p-3 rounded-2xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-100 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <span>{captureError || cameraError}</span>
                    </div>
                    <p className="text-[11px] text-amber-200">
                      Kama kamera ni hafifu kwenye simu hii, tumia simu yenye kamera nzuri au tembelea <strong>Wakala wa PapoPay aliye karibu nawe</strong> akusajili.
                    </p>
                    {nearbyWakalas.length > 0 && (
                      <div className="space-y-1">
                        {nearbyWakalas.slice(0, 3).map((w, i) => (
                          <div key={i} className="flex items-center justify-between text-[11px] bg-black/30 px-2 py-1 rounded-lg text-amber-100">
                            <span className="flex items-center gap-1 truncate">
                              <MapPin className="w-3 h-3 text-amber-400 shrink-0" />
                              {w.businessName || 'Wakala wa PapoPay'}
                            </span>
                            <span className="font-mono text-amber-300 shrink-0">{w.stationCode || ''}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="w-full p-3 rounded-2xl bg-teal-950/30 border border-teal-500/25 text-center space-y-1">
                  <div className="flex items-center justify-center gap-1.5 text-sm font-black text-white">
                    <Hand className="w-4 h-4 text-teal-400" />
                    <span>{activeStage.title}</span>
                  </div>
                  <p className="text-xs text-neutral-300">{activeStage.instruction}</p>
                  {activeStage.id === 'liveness_flex' && livePinchCount >= 1 && (
                    <p className="text-[11px] font-mono text-emerald-400 font-bold">✓ Mwendo wa uhai (Liveness) umethibitishwa!</p>
                  )}
                </div>

                <div className="flex flex-col w-full gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isStageBusy}
                    onClick={() => captureCurrentStage(true)}
                    className="w-full min-h-[44px] py-3 rounded-2xl bg-gradient-to-r from-teal-400 to-emerald-500 hover:from-teal-300 hover:to-emerald-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-teal-500/25 flex items-center justify-center gap-2 active:scale-98 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {isStageBusy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    <span>
                      {stageIndex + 1 < PALM_CAPTURE_STAGES.length
                        ? `Nasa Kiganja (${stageIndex + 1}/3)`
                        : 'Kamilisha & Hifadhi Palm Pay'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAutoCaptureEnabled(!autoCaptureEnabled)}
                    className={`w-full py-2 rounded-xl border text-[11px] font-bold cursor-pointer ${
                      autoCaptureEnabled
                        ? 'bg-teal-500/15 border-teal-500/30 text-teal-300'
                        : 'bg-white/5 border-white/10 text-neutral-400'
                    }`}
                  >
                    Auto-Capture: {autoCaptureEnabled ? 'IMEWASHWA' : 'IMEZIMWA'}
                  </button>
                </div>
              </div>
            )}

            {step === 'analyzing_mesh' && (
              <div className="py-8 flex flex-col items-center justify-center space-y-4 text-center">
                <div className="relative w-24 h-24 rounded-3xl bg-teal-500/10 border-2 border-teal-400 flex items-center justify-center shadow-lg shadow-teal-500/30 overflow-hidden">
                  {capturedPhoto ? (
                    <img src={capturedPhoto} alt="Captured Palm" className="w-full h-full object-cover opacity-75" />
                  ) : (
                    <RefreshCw className="w-10 h-10 text-teal-400 animate-spin" />
                  )}
                  <Sparkles className="w-5 h-5 text-amber-300 absolute top-2 right-2" />
                </div>

                <div className="space-y-1">
                  <h4 className="text-base font-black text-white">Inaunganisha Alama 96-D za Kiganja...</h4>
                  <p className="text-xs text-neutral-400 font-mono">Palm ID: {palmEmbeddingId}</p>
                </div>

                <div className="w-full max-w-xs bg-neutral-800 rounded-full h-2 overflow-hidden mt-2">
                  <motion.div
                    className="h-full bg-gradient-to-r from-teal-400 to-emerald-400"
                    style={{ width: `${analysisProgress}%` }}
                    transition={{ duration: 0.3 }}
                  />
                </div>
                <span className="text-xs font-mono text-teal-300 tabular-nums">{analysisProgress}% Complete</span>
              </div>
            )}

            {step === 'completed' && (
              <div className="py-6 flex flex-col items-center justify-center space-y-3 text-center">
                <div className="w-20 h-20 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-[0_0_35px_#10b981]">
                  <Check className="w-10 h-10 stroke-[3]" />
                </div>

                <div className="space-y-1">
                  <h4 className="text-lg font-black text-white">Hongera, Palm Pay Imewashwa!</h4>
                  <p className="text-xs text-emerald-300 font-bold">
                    {fullName} &bull; {phone}
                  </p>
                  <p className="text-xs text-neutral-400 max-w-xs mt-2">
                    Kiganja chako kimehifadhiwa kwenye mfumo. Sasa unaweza kulipa kwa kuonyesha kiganja kwa Wakala, POS Kaunta, au Kiosk!
                  </p>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

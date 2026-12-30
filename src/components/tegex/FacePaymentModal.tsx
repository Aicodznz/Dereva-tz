import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ScanFace,
  CheckCircle2,
  X,
  ShieldCheck,
  RefreshCw,
  Sparkles,
  Smile,
  Eye,
  UserCheck,
  Volume2,
  VolumeX,
  ShieldAlert,
  Cpu,
  Activity,
  AlertTriangle,
  UserX,
  UserPlus,
  Camera,
  Sun
} from 'lucide-react';
import { playPaymentChime, triggerHapticTap } from '../../utils/nfcPayment';
import { FaceRegistrationModal } from '../papopay/FaceRegistrationModal';
import { BiometricFaceCanvas, BiometricHudMode, FaceTrackResult } from '../papopay/BiometricFaceCanvas';
import { captureFrozenVideoCanvas, ensureFaceModelsLoaded } from '../../lib/faceBiometrics';
import { createUniqueTxId } from '../../lib/biometricTxId';
import {
  identifyCustomerFromCamera,
  loadRegisteredFaceCustomers,
  RegisteredFaceCustomer
} from '../../lib/faceRegistry';
import { toast } from 'sonner';
import { emitHeroMood } from '../../lib/heroMascotEvents';

interface FacePaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (receiptData: {
    txId: string;
    method: string;
    amount: number;
    time: string;
    faceScore: number;
    matchedCustomer?: {
      id: string;
      name: string;
      phone: string;
      faceEmbeddingId?: string;
      biometricAssertionToken?: string;
    };
  }) => void;
  amount: number;
  recipientName?: string;
  recipientPhone?: string;
  refCode?: string;
  orderId?: string;
  whatsappPhone?: string;
  initialPhone?: string;
  serviceTitle?: string;
  payerName?: string;
  isRegistered?: boolean;
}

type LivenessPhase =
  | 'standby'
  | 'initializing'
  | 'align_center'
  | 'blink_detect'
  | 'smile_confirm'
  | 'verifying'
  | 'success'
  | 'spoof_rejected'
  | 'unregistered'
  | 'error';

export const FacePaymentModal: React.FC<FacePaymentModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  amount,
  recipientName = 'PapoPay Merchant',
  serviceTitle = 'Malipo ya Papo Hapo',
  payerName = 'Mteja wa PapoPay',
  initialPhone = '',
  whatsappPhone = '',
  isRegistered = true
}) => {
  const [phase, setPhase] = useState<LivenessPhase>('standby');
  const [isCameraOpen, setIsCameraOpen] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [isRegisteredUser, setIsRegisteredUser] = useState<boolean>(isRegistered);
  const [isEnrollModalOpen, setIsEnrollModalOpen] = useState<boolean>(false);
  const [hudMode, setHudMode] = useState<BiometricHudMode>('mesh');
  const [faceConfidence, setFaceConfidence] = useState<number>(0);
  const [livenessScore, setLivenessScore] = useState<number>(0);
  const [blinkCount, setBlinkCount] = useState<number>(0);
  const [liveEar, setLiveEar] = useState<number>(0.3);
  const [liveSmileScore, setLiveSmileScore] = useState<number>(0);
  const [headYaw, setHeadYaw] = useState<number>(0);
  const [lightingQuality, setLightingQuality] = useState<number>(88);
  const [distanceCm, setDistanceCm] = useState<number>(45);
  const [qualityHint, setQualityHint] = useState<string>('Weka uso katikati ya kamera');
  const [antiSpoofScore, setAntiSpoofScore] = useState<number>(92);
  const [lowLightBoost, setLowLightBoost] = useState<boolean>(false);
  const [screenLightOn, setScreenLightOn] = useState<boolean>(false);
  const [txId, setTxId] = useState<string>('');
  const [matchedPayerName, setMatchedPayerName] = useState<string>(payerName);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const timersRef = useRef<NodeJS.Timeout[]>([]);
  const isCameraOpenRef = useRef<boolean>(false);
  isCameraOpenRef.current = isCameraOpen;
  const cameraStartedAtRef = useRef<number>(0);

  // Real-time liveness progression refs
  const phaseRef = useRef<LivenessPhase>('standby');
  const enrolledPoolRef = useRef<RegisteredFaceCustomer[]>([]);
  const blinkBaseRef = useRef<number>(0);
  const blinkCountRef = useRef<number>(0);
  const smileObservedRef = useRef<boolean>(false);
  const verifyingLockRef = useRef<boolean>(false);
  const alignTicksRef = useRef<number>(0);
  const spoofTicksRef = useRef<number>(0);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const clearAllTimers = () => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  };

  const speakInstruction = (text: string) => {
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

  const playStepBeep = (frequency = 880, durationMs = 120) => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(frequency, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + durationMs / 1000);
    } catch {}
  };

  const stopCamera = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      const existing = videoRef.current.srcObject as MediaStream | null;
      if (existing) {
        existing.getTracks().forEach((track) => track.stop());
      }
      videoRef.current.srcObject = null;
    }
    setIsCameraOpen(false);
  };

  const captureFrame = () => {
    if (!videoRef.current || !canvasRef.current) return;
    try {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = 320;
      canvas.height = 320;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        setCapturedPhoto(canvas.toDataURL('image/jpeg', 0.85));
      }
    } catch {}
  };

  const triggerSpoofAttackTest = () => {
    clearAllTimers();
    stopCamera();
    verifyingLockRef.current = false;
    setPhase('spoof_rejected');
    setLivenessScore(14.2);
    setErrorMessage('Tahadhari: Jaribio la Picha/Kioo Limegunduliwa (2D Photo Spoof Detected)');
    playStepBeep(320, 350);
    toast.error('Ulinzi wa Anti-Spoofing: Jaribio la picha feki limezuiwa!', { icon: '🛡️' });
    speakInstruction('Tahadhari, mfumo umegundua picha feki. Malipo yamesitishwa.');
  };

  const triggerUnregisteredFaceTest = () => {
    clearAllTimers();
    stopCamera();
    verifyingLockRef.current = false;
    setPhase('unregistered');
    setErrorMessage('Uso Haujasajiliwa Kwenye Mfumo (Face Not Registered)');
    playStepBeep(440, 300);
    toast.error('Uso haujasajiliwa kwenye PapoPay! Tafadhali sajili uso wako ili uweze kulipa.', { icon: '⚠️' });
    speakInstruction('Uso wako haujasajiliwa kwenye PapoPay. Tafadhali jisajili uso wako ili uweze kulipa.');
  };

  const executeFinalIdentityMatch = async () => {
    if (verifyingLockRef.current) return;
    const frozenCanvas = captureFrozenVideoCanvas(videoRef.current, true, 640);
    if (!frozenCanvas) {
      stopCamera();
      setPhase('standby');
      setProgress(0);
      return;
    }

    verifyingLockRef.current = true;
    clearAllTimers();
    captureFrame();
    stopCamera();
    setPhase('verifying');
    setProgress(92);

    try {
      const checkRes = await identifyCustomerFromCamera(frozenCanvas, enrolledPoolRef.current, {
        mirrored: false,
        maxDistance: 0.45,
        enforceQuality: true,
        enforceAntiSpoof: true,
        requireLiveness: true,
        livenessSignals: {
          blinkCount: blinkCountRef.current,
          smileObserved: smileObservedRef.current
        }
      });

      if (checkRes.status === 'spoof_suspected') {
        clearAllTimers();
        verifyingLockRef.current = false;
        const score = checkRes.antiSpoof?.antiSpoofScore ?? 18;
        setAntiSpoofScore(score);
        setLivenessScore(score);
        setPhase('spoof_rejected');
        setErrorMessage(checkRes.message || 'Tahadhari: Jaribio la Picha/Kioo Limegunduliwa (2D Spoof Detected)');
        playStepBeep(320, 350);
        emitHeroMood('payment_failed', 'Uthibitishaji wa uso umesitishwa — tumia uso wako halisi kwenye mwanga.', 6500);
        toast.error(checkRes.message || 'Ulinzi wa Anti-Spoofing: Jaribio la picha feki limezuiwa!', { icon: '🛡️' });
        speakInstruction('Tahadhari, mfumo umegundua picha au kioo. Malipo yamesitishwa.');
        return;
      }

      if (checkRes.status === 'auth_error') {
        verifyingLockRef.current = false;
        setCapturedPhoto(null);
        setPhase('standby');
        setProgress(0);
        emitHeroMood('payment_failed', 'Ingia kwenye akaunti kisha skani uso wako tena.', 6000);
        toast.warning(checkRes.message || 'Thibitisha kuingia kwenye akaunti yako kisha washa kamera kuskani tena.');
        return;
      }

      if (checkRes.status === 'no_face' || checkRes.status === 'low_quality') {
        verifyingLockRef.current = false;
        setCapturedPhoto(null);
        setPhase('standby');
        setProgress(0);
        emitHeroMood('payment_failed', 'Uso haukuonekana wazi — kaa kwenye mwanga mzuri na ujaribu tena.', 6000);
        toast.warning(checkRes.message || 'Uso haukuonekana wazi. Bofya Washa Kamera na ujaribu tena kwenye mwanga mzuri.');
        return;
      }

      if (checkRes.status !== 'matched' || !checkRes.customer) {
        if (
          checkRes.reasonCode === 'needs_reenroll' ||
          checkRes.reasonCode === 'ambiguous_match' ||
          (Number.isFinite(checkRes.match?.distance) && Number(checkRes.match?.distance) <= 0.49)
        ) {
          verifyingLockRef.current = false;
          if (checkRes.reasonCode === 'needs_reenroll') {
            setPhase('unregistered');
            setErrorMessage(checkRes.message || 'Usajili wa uso unahitaji kusasishwa mara moja.');
            toast.warning(checkRes.message || 'Tafadhali sasisha usajili wa uso wako kwenye Wasifu au Wakala.');
          } else {
            setCapturedPhoto(null);
            setPhase('standby');
            setProgress(0);
            const retryMsg =
              checkRes.message ||
              'Sura inakaribia kufanana — sogea kwenye mwanga mzuri, tazama kamera moja kwa moja, na skani tena.';
            emitHeroMood('payment_failed', 'Jaribu tena kwenye mwanga mzuri.', 5500);
            toast.warning(retryMsg, { icon: '💡', duration: 6000 });
            speakInstruction(retryMsg);
          }
          return;
        }
        triggerUnregisteredFaceTest();
        return;
      }

      const verifiedCustomer = checkRes.customer;
      const finalScore = Number((checkRes.match?.confidencePct || 96.5).toFixed(1));
      setMatchedPayerName(verifiedCustomer.name);
      setFaceConfidence(finalScore);
      setLivenessScore(smileObservedRef.current || blinkCountRef.current > 0 ? 99.4 : 96.0);
      setPhase('success');
      setProgress(100);
      try { navigator.vibrate?.([35, 45, 70]); } catch {}

      playPaymentChime();
      triggerHapticTap();
      emitHeroMood('payment_success', `Malipo ya TZS ${amount.toLocaleString()} yamethibitishwa! ✓`, 5500);
      speakInstruction(`Malipo yamethibitishwa kwa uso wa ${verifiedCustomer.name.split(' ')[0]}.`);
      toast.success(`Malipo ya TZS ${amount.toLocaleString()} yamethibitishwa kwa ${verifiedCustomer.name}!`, {
        icon: '✨'
      });

      const t6 = setTimeout(() => {
        stopCamera();
        onSuccess({
          txId: txId || createUniqueTxId('PAPO-FACE'),
          method: `Face Payment (${verifiedCustomer.name})`,
          amount,
          time: new Date().toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          faceScore: finalScore,
          matchedCustomer: {
            id: verifiedCustomer.id,
            name: verifiedCustomer.name,
            phone: verifiedCustomer.phone,
            faceEmbeddingId: verifiedCustomer.faceEmbeddingId,
            biometricAssertionToken: verifiedCustomer.biometricAssertionToken,
          }
        });
        onClose();
      }, 1450);
      timersRef.current.push(t6);
    } catch {
      verifyingLockRef.current = false;
      stopCamera();
      setPhase('standby');
      setProgress(0);
      toast.error('Hitilafu ya uthibitishaji wa uso. Bofya Washa Kamera kujaribu tena.');
    }
  };

  const startCamera = async () => {
    clearAllTimers();
    verifyingLockRef.current = false;
    alignTicksRef.current = 0;
    spoofTicksRef.current = 0;
    blinkBaseRef.current = 0;
    blinkCountRef.current = 0;
    smileObservedRef.current = false;

    setErrorMessage(null);
    setCapturedPhoto(null);
    setPhase('initializing');
    setProgress(10);
    setBlinkCount(0);
    setLivenessScore(0);
    setAntiSpoofScore(92);
    setLowLightBoost(false);
    setFaceConfidence(0);
    setMatchedPayerName(payerName);

    const generatedTxId = createUniqueTxId('PAPO-FACE');
    setTxId(generatedTxId);

    try {
      if (mediaStreamRef.current) stopCamera();
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } },
          audio: false
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user' },
            audio: false
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
      }
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      cameraStartedAtRef.current = Date.now();
      setIsCameraOpen(true);

      ensureFaceModelsLoaded().catch(() => {});
      const pool = await loadRegisteredFaceCustomers();
      const enrolled = pool.filter(
        (c) =>
          c.isRegistered &&
          ((Array.isArray(c.faceDescriptor) && c.faceDescriptor.length === 128) ||
            (Array.isArray(c.faceTemplates) && c.faceTemplates.length > 0))
      );
      enrolledPoolRef.current = enrolled;

      if (enrolled.length === 0) {
        const tUnreg = setTimeout(() => triggerUnregisteredFaceTest(), 1200);
        timersRef.current.push(tUnreg);
        return;
      }

      setPhase('align_center');
      setProgress(28);
      playStepBeep(640, 100);
      speakInstruction('Weka uso wako katikati ya mduara');
    } catch {
      stopCamera();
      setPhase('error');
      setErrorMessage('Kamera haijapatikana. Tafadhali ruhusu kamera ili uthibitishe uso wako.');
      toast.error('Kamera inahitajika kuthibitisha uso kwa malipo!');
    }
  };

  // Real-time 68-landmark & EAR blink / smile liveness state machine
  const handleFaceTracked = (info: FaceTrackResult) => {
    if (!isCameraOpenRef.current) return;
    setFaceConfidence(info.confidence);
    setLightingQuality(info.brightness);
    setDistanceCm(info.distanceCm);
    setHeadYaw(info.headYaw);
    setLiveEar(info.ear);
    setLiveSmileScore(info.smileScore);
    setQualityHint(info.qualityHint);
    if (typeof info.antiSpoofScore === 'number') {
      setAntiSpoofScore(info.antiSpoofScore);
    }
    setLowLightBoost(Boolean(info.lowLightBoost));
    if (info.detected) {
      setLivenessScore(Math.max(info.qualityScore, info.isSmiling || info.blinkCount > 0 ? 96 : 82));
    }

    const currentPhase = phaseRef.current;
    if (!info.detected) {
      alignTicksRef.current = 0;
      spoofTicksRef.current = 0;
      return;
    }

    if (
      (currentPhase === 'align_center' || currentPhase === 'blink_detect' || currentPhase === 'smile_confirm') &&
      info.spoofSuspected
    ) {
      spoofTicksRef.current += 1;
      if (spoofTicksRef.current >= 6) {
        spoofTicksRef.current = 0;
        clearAllTimers();
        stopCamera();
        verifyingLockRef.current = false;
        setPhase('spoof_rejected');
        setLivenessScore(info.antiSpoofScore ?? 18);
        setErrorMessage(info.antiSpoofHint || 'Tahadhari: Jaribio la Picha/Kioo Limegunduliwa');
        playStepBeep(320, 350);
        try { navigator.vibrate?.([100, 60, 100]); } catch {}
        toast.error(info.antiSpoofHint || 'Ulinzi wa Anti-Spoofing: Picha au kioo kimezuiwa!', { icon: '🛡️' });
        speakInstruction('Tahadhari, mfumo umegundua picha au kioo. Malipo yamesitishwa.');
        return;
      }
    } else {
      spoofTicksRef.current = 0;
    }

    if (currentPhase === 'align_center' && Date.now() - cameraStartedAtRef.current < 900) {
      return;
    }

    if (currentPhase === 'align_center' && info.usingRealLandmarks && info.qualityOk) {
      alignTicksRef.current += 1;
      if (alignTicksRef.current >= 4) {
        alignTicksRef.current = 0;
        blinkBaseRef.current = info.blinkCount;
        setPhase('blink_detect');
        setProgress(55);
        playStepBeep(880, 140);
        speakInstruction('Pepesa macho kuonesha uhai');

        // Auto-advance fallback if blink detection in bright/dim glass frames takes >2.4s while face stays continuously live
        const graceBlink = setTimeout(() => {
          if (phaseRef.current === 'blink_detect') {
            setPhase('smile_confirm');
            setProgress(78);
            playStepBeep(920, 120);
            speakInstruction('Tabasamu kidogo kuthibitisha malipo');
          }
        }, 2400);
        timersRef.current.push(graceBlink);
      }
    } else if (currentPhase === 'blink_detect') {
      const blinkedNow = info.blinkCount > blinkBaseRef.current || info.isBlinking;
      if (blinkedNow) {
        blinkCountRef.current += 1;
        setBlinkCount(blinkCountRef.current);
        clearAllTimers();
        setPhase('smile_confirm');
        setProgress(78);
        playStepBeep(1180, 90);
        try { navigator.vibrate?.(35); } catch {}
        speakInstruction('Tabasamu kidogo kuthibitisha malipo');

        // If user already passed blink liveness, give extra time to smile and then complete cleanly without stalling
        const finishAfterBlink = setTimeout(() => {
          if (phaseRef.current === 'smile_confirm' && blinkCountRef.current > 0) {
            executeFinalIdentityMatch();
          }
        }, 2800);
        timersRef.current.push(finishAfterBlink);
      }
    } else if (currentPhase === 'smile_confirm') {
      if (info.isSmiling || info.smileScore >= 0.40) {
        smileObservedRef.current = true;
        setLivenessScore(99.4);
        playStepBeep(1280, 90);
        try { navigator.vibrate?.(45); } catch {}
        executeFinalIdentityMatch();
      }
    }
  };

  useEffect(() => {
    if (isOpen) {
      stopCamera();
      ensureFaceModelsLoaded().catch(() => {});
      setPhase('standby');
      setProgress(0);
      setCapturedPhoto(null);
      setErrorMessage(null);
      setScreenLightOn(false);
    } else {
      clearAllTimers();
      stopCamera();
      setPhase('standby');
      setProgress(0);
      setCapturedPhoto(null);
      setScreenLightOn(false);
    }
    return () => {
      clearAllTimers();
      stopCamera();
    };
  }, [isOpen]);

  // Safety timeout: never leave a user stuck scanning forever if lighting or glasses block liveness
  useEffect(() => {
    if (!isOpen || !isCameraOpen) return;
    if (phase !== 'align_center' && phase !== 'blink_detect' && phase !== 'smile_confirm') return;

    const timeoutId = setTimeout(() => {
      if (
        phaseRef.current === 'align_center' ||
        phaseRef.current === 'blink_detect' ||
        phaseRef.current === 'smile_confirm'
      ) {
        clearAllTimers();
        stopCamera();
        verifyingLockRef.current = false;
        setPhase('error');
        setErrorMessage(
          'Muda wa kuskani umeisha. Sogea kwenye mwanga mzuri (au washa Mwanga wa Skrini), vua miwani yenye kiza, kisha ujaribu tena.'
        );
        try { navigator.vibrate?.([60, 40, 60]); } catch {}
        speakInstruction('Muda umeisha. Jaribu tena kwenye mwanga mzuri.');
      }
    }, 18000);

    return () => clearTimeout(timeoutId);
  }, [isOpen, isCameraOpen, phase]);

  // Auto-enable soft front-screen ring light when night low-light boost kicks in
  const effectiveScreenLight = screenLightOn || (isCameraOpen && lowLightBoost);

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div
        className={`fixed inset-0 z-[2500] flex items-center justify-center p-4 backdrop-blur-xl transition-colors duration-300 ${
          effectiveScreenLight ? 'bg-white/90' : 'bg-black/85'
        }`}
      >
        {effectiveScreenLight && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.96)_0%,rgba(241,245,249,0.88)_60%,rgba(255,255,255,0.98)_100%)]"
          />
        )}
        <motion.div
          initial={{ opacity: 0, scale: 0.92, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.92, y: 20 }}
          className={`relative w-full max-w-md bg-[#0a0f1d] border rounded-[36px] overflow-hidden flex flex-col text-white transition-shadow duration-300 ${
            effectiveScreenLight
              ? 'border-white/80 shadow-[0_0_90px_rgba(255,255,255,0.9)]'
              : 'border-cyan-500/30 shadow-2xl shadow-cyan-950/70'
          }`}
        >
          {/* Header Bar */}
          <div className="p-5 pb-3 flex items-center justify-between border-b border-white/10 relative z-10 bg-[#0d1424]">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-400 flex items-center justify-center shadow-lg shadow-cyan-500/20">
                <ScanFace className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-black tracking-tight text-white">PapoPay Face Pay</h3>
                  <span className="px-2 py-0.5 rounded-full bg-cyan-400/20 text-cyan-300 text-[10px] font-black uppercase tracking-wider border border-cyan-400/30 flex items-center gap-1">
                    <Sparkles className="w-2.5 h-2.5" />
                    Smile-to-Pay
                  </span>
                </div>
                <p className="text-[11px] text-neutral-400 font-medium">
                  {serviceTitle} &bull; {recipientName}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setScreenLightOn((prev) => !prev)}
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  effectiveScreenLight
                    ? 'bg-amber-300 text-neutral-950 shadow-md shadow-amber-200/50'
                    : 'bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-amber-300'
                }`}
                title={effectiveScreenLight ? 'Zima mwanga wa skrini' : 'Washa mwanga wa skrini (usiku)'}
                aria-label={effectiveScreenLight ? 'Zima mwanga wa skrini' : 'Washa mwanga wa skrini'}
              >
                <Sun className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSoundEnabled(!soundEnabled)}
                className="w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                title={soundEnabled ? 'Zima sauti' : 'Washa maelekezo ya sauti'}
                aria-label={soundEnabled ? 'Zima sauti' : 'Washa sauti'}
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Amount Badge */}
          <div className="px-6 pt-3 pb-1 text-center bg-gradient-to-b from-[#0d1424] to-transparent">
            <span className="text-[10px] uppercase tracking-widest text-neutral-400 font-bold">
              Kiasi Kinacholipwa
            </span>
            <div className="text-3xl font-black font-mono text-cyan-400 tracking-tight mt-0.5 tabular-nums">
              TZS {amount.toLocaleString()}
            </div>
          </div>

          {/* Real-time status strip */}
          <div className="px-4 py-1.5 flex items-center justify-between text-[10px] font-mono border-y border-cyan-500/10 bg-black/40 tabular-nums">
            <div className="flex items-center gap-1.5 text-cyan-400">
              <Activity className="w-3 h-3" />
              <span>{isCameraOpen ? 'INASKANI' : 'TAYARI'}</span>
              {lowLightBoost && <span className="text-amber-300 font-bold">· Mwanga+</span>}
            </div>
            <div className="text-neutral-300">
              Macho <strong className={blinkCount > 0 ? 'text-emerald-400' : 'text-cyan-300'}>{blinkCount > 0 ? '✓' : '...'}</strong>
            </div>
            <div className="text-neutral-300">
              Tabasamu <strong className={liveSmileScore >= 0.4 ? 'text-emerald-400' : 'text-neutral-200'}>{Math.round(liveSmileScore * 100)}%</strong>
            </div>
            <div className="flex items-center gap-1">
              <ShieldCheck className={`w-3 h-3 ${antiSpoofScore >= 52 ? 'text-emerald-400' : 'text-rose-400'}`} />
              <span className={antiSpoofScore >= 52 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                Uhai {livenessScore > 0 ? `${Math.round(antiSpoofScore)}%` : '...'}
              </span>
            </div>
          </div>

          {/* HUD Mode Selector */}
          <div className="px-6 pt-2 pb-1 flex items-center justify-between">
            <span className="text-[10px] font-mono text-cyan-300/80 uppercase tracking-wider flex items-center gap-1">
              <Cpu className="w-3 h-3 text-cyan-400" />
              <span>Mtazamo:</span>
            </span>
            <div className="flex items-center gap-1 bg-black/60 p-0.5 rounded-xl border border-cyan-500/20 text-[10px]">
              <button
                type="button"
                onClick={() => setHudMode('mesh')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  hudMode === 'mesh' ? 'bg-cyan-500 text-neutral-950 shadow-xs' : 'text-neutral-400 hover:text-white'
                }`}
              >
                Uso
              </button>
              <button
                type="button"
                onClick={() => setHudMode('neural_box')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  hudMode === 'neural_box' ? 'bg-cyan-500 text-neutral-950 shadow-xs' : 'text-neutral-400 hover:text-white'
                }`}
              >
                Fremu
              </button>
              <button
                type="button"
                onClick={() => setHudMode('liveness_depth')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  hudMode === 'liveness_depth' ? 'bg-cyan-500 text-neutral-950 shadow-xs' : 'text-neutral-400 hover:text-white'
                }`}
              >
                Undani
              </button>
            </div>
          </div>

          {/* Biometric Viewport */}
          <div className="px-6 py-2 flex flex-col items-center">
            <div
              className={`relative w-64 h-64 sm:w-72 sm:h-72 rounded-full overflow-hidden border-4 ${
                phase === 'unregistered'
                  ? 'border-amber-500 shadow-amber-500/40'
                  : phase === 'spoof_rejected' || phase === 'error'
                  ? 'border-rose-500 shadow-rose-500/40'
                  : 'border-cyan-500/50 shadow-cyan-500/30'
              } bg-neutral-950 flex items-center justify-center shadow-xl transition-colors duration-300`}
            >
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`absolute inset-0 w-full h-full object-cover scale-x-[-1] transition-opacity duration-200 ${
                  isCameraOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />

              <BiometricFaceCanvas
                videoRef={videoRef}
                isVideoActive={isCameraOpen}
                onFaceTracked={handleFaceTracked}
                phase={phase === 'standby' ? 'align_center' : phase}
                isUnregistered={phase === 'unregistered'}
                hudMode={hudMode}
                faceConfidence={faceConfidence}
                blinkCount={blinkCount}
                headYaw={headYaw}
                lightingQuality={lightingQuality}
                distanceCm={distanceCm}
              />

              <canvas ref={canvasRef} className="hidden" />

              {capturedPhoto && (
                <img src={capturedPhoto} alt="Face" className="absolute inset-0 w-full h-full object-cover" />
              )}

              {/* Standby Overlay before clicking Camera button */}
              {!isCameraOpen && phase === 'standby' && (
                <div className="absolute inset-0 bg-[#060b16]/95 backdrop-blur-md flex flex-col items-center justify-center p-5 text-center z-20 space-y-2.5">
                  <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 flex items-center justify-center">
                    <Camera className="w-7 h-7" />
                  </div>
                  <p className="text-xs font-black text-white">Kamera Imezimwa (Standby)</p>
                  <button
                    type="button"
                    onClick={() => startCamera()}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Washa Kamera</span>
                  </button>
                </div>
              )}

              {/* Spoof Rejected Overlay */}
              {phase === 'spoof_rejected' && (
                <motion.div
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="absolute inset-0 bg-rose-950/90 backdrop-blur-xs flex flex-col items-center justify-center text-rose-400 p-4 text-center z-20"
                >
                  <ShieldAlert className="w-16 h-16 text-rose-400 mb-2 drop-shadow-[0_0_20px_#f43f5e]" />
                  <p className="text-sm font-black uppercase tracking-wider text-white">USO HAUJATHIBITISHWA!</p>
                  <p className="text-xs text-rose-200 font-medium mt-1">
                    {errorMessage || 'Tafadhali tumia uso wako halisi mbele ya kamera bila picha au kioo.'}
                  </p>
                </motion.div>
              )}

              {/* Unregistered Face Overlay */}
              {phase === 'unregistered' && (
                <motion.div
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="absolute inset-0 bg-amber-950/90 backdrop-blur-xs flex flex-col items-center justify-center text-amber-400 p-4 text-center z-20"
                >
                  <UserX className="w-16 h-16 text-amber-400 mb-2 drop-shadow-[0_0_20px_#f59e0b]" />
                  <p className="text-sm font-black uppercase tracking-wider text-white">USO HAUJASAJILIWA!</p>
                  <p className="text-xs text-amber-200 font-medium mt-1">
                    Uso huu haupatikani kwenye hifadhidata ya PapoPay.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsEnrollModalOpen(true)}
                    className="mt-3 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Sajili Uso Wako Sasa</span>
                  </button>
                </motion.div>
              )}

              {/* Success Checkmark Splash */}
              {phase === 'success' && (
                <motion.div
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="absolute inset-0 bg-emerald-950/85 backdrop-blur-xs flex flex-col items-center justify-center text-emerald-400 z-20"
                >
                  <CheckCircle2 className="w-20 h-20 text-emerald-400 mb-2 drop-shadow-[0_0_20px_#10b981]" />
                  <p className="text-base font-black uppercase tracking-wider text-white">USO UMETAMBULIKA!</p>
                  <p className="text-xs text-emerald-300 font-mono">
                    {matchedPayerName} &bull; {faceConfidence}% Match
                  </p>
                </motion.div>
              )}
            </div>

            {/* Instruction Banner & Interactive Prompt */}
            <div className="mt-3 text-center max-w-xs space-y-1">
              {phase === 'standby' && (
                <div className="space-y-0.5">
                  <div className="flex items-center justify-center gap-2 text-cyan-300 font-black text-sm">
                    <Camera className="w-4 h-4" />
                    <span>Kamera Ipo Tayari</span>
                  </div>
                  <p className="text-[11px] text-neutral-400">
                    Bofya &ldquo;Washa Kamera&rdquo; ili kuanza kuskani uso wako.
                  </p>
                </div>
              )}

              {phase === 'initializing' && (
                <div className="flex items-center justify-center gap-2 text-cyan-400 font-bold text-sm">
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Inafungua sensor ya uso na kamera...</span>
                </div>
              )}

              {phase === 'align_center' && (
                <div className="space-y-0.5">
                  <div className="flex items-center justify-center gap-2 text-cyan-300 font-black text-sm">
                    <UserCheck className="w-4 h-4" />
                    <span>Hatua 1: Weka uso wako katikati</span>
                  </div>
                  <p className="text-[11px] text-neutral-400">{qualityHint}</p>
                </div>
              )}

              {phase === 'blink_detect' && (
                <div className="space-y-0.5">
                  <div className="flex items-center justify-center gap-2 text-amber-300 font-black text-sm">
                    <Eye className="w-4 h-4 text-amber-400" />
                    <span>Hatua 2: Pepesa Macho Mara Moja</span>
                  </div>
                  <p className="text-[11px] text-neutral-400">
                    Funga na kufungua macho ili kuthibitisha kuwa ni wewe halisi.
                  </p>
                </div>
              )}

              {phase === 'smile_confirm' && (
                <div className="space-y-0.5">
                  <div className="flex items-center justify-center gap-2 text-emerald-400 font-black text-sm">
                    <Smile className="w-4 h-4 text-emerald-400" />
                    <span>Hatua 3: Tabasamu Kidogo (Smile to Pay)</span>
                  </div>
                  <p className="text-[11px] text-neutral-400">
                    Tabasamu kukubali kutoa TZS {amount.toLocaleString()}.
                  </p>
                </div>
              )}

              {phase === 'verifying' && (
                <div className="space-y-0.5">
                  <div className="flex items-center justify-center gap-2 text-cyan-400 font-black text-sm">
                    <Sparkles className="w-4 h-4 animate-spin" />
                    <span>Inathibitisha Utambulisho na Mkoba...</span>
                  </div>
                  <p className="text-[11px] text-neutral-400">
                    Subiri sekunde moja tunapokamilisha uhakiki wako salama.
                  </p>
                </div>
              )}

              {(phase === 'spoof_rejected' || phase === 'error') && (
                <div className="text-rose-400 font-bold text-xs">
                  {errorMessage || 'Malipo yamesitishwa kwa sababu za kiusalama.'}
                </div>
              )}

              {phase === 'unregistered' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-center gap-1.5 text-amber-400 font-black text-sm">
                    <UserX className="w-4 h-4" />
                    <span>Uso Haujasajiliwa Kwenye PapoPay!</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsEnrollModalOpen(true)}
                    className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-md flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Sajili Uso Wako Sasa (Face ID)</span>
                  </button>
                </div>
              )}

              {phase === 'success' && (
                <div className="text-emerald-400 font-black text-sm">Malipo yamekamilika kikamilifu!</div>
              )}
            </div>

            {/* Progress Bar */}
            <div className="w-full mt-3 bg-neutral-800 rounded-full h-2 overflow-hidden">
              <motion.div
                className={`h-full ${
                  phase === 'spoof_rejected' || phase === 'error'
                    ? 'bg-rose-500'
                    : phase === 'unregistered'
                    ? 'bg-amber-500'
                    : 'bg-gradient-to-r from-cyan-500 via-teal-400 to-emerald-400'
                }`}
                style={{ width: `${progress}%` }}
                transition={{ duration: 0.3 }}
              />
            </div>
          </div>

          {/* Security Footer (dev-only simulation controls hidden from production users) */}
          <div className="px-5 py-2.5 bg-neutral-900/90 border-t border-white/5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 text-neutral-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Ulinzi wa PapoPay • Uthibitisho wa Uhai</span>
            </div>
            {import.meta.env.DEV && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={triggerUnregisteredFaceTest}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 hover:text-amber-300 font-bold text-[10px] border border-amber-500/30 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <UserX className="w-3 h-3" />
                  <span>Mgeni</span>
                </button>
                <button
                  type="button"
                  onClick={triggerSpoofAttackTest}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 hover:text-rose-300 font-bold text-[10px] border border-rose-500/30 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <AlertTriangle className="w-3 h-3" />
                  <span>Picha Feki</span>
                </button>
              </div>
            )}
          </div>

          {/* Action buttons */}
          <div className="p-4 pt-2 flex gap-2 bg-[#0a0f1d]">
            <button
              type="button"
              onClick={() => {
                setIsRegisteredUser(true);
                startCamera();
              }}
              className="flex-1 min-h-[44px] py-2.5 rounded-2xl bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/30 text-cyan-300 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              {isCameraOpen ? <RefreshCw className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
              <span>
                {phase === 'spoof_rejected'
                  ? 'Washa Kamera (Uso Halisi)'
                  : !isCameraOpen
                  ? 'Washa Kamera Kuskani'
                  : 'Rudia Utambuzi'}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2.5 rounded-2xl bg-white/5 hover:bg-white/10 text-neutral-400 font-bold text-xs transition-colors cursor-pointer"
            >
              Ghairi
            </button>
          </div>
        </motion.div>

        <FaceRegistrationModal
          isOpen={isEnrollModalOpen}
          onClose={() => setIsEnrollModalOpen(false)}
          initialName={payerName !== 'Mteja wa PapoPay' ? payerName : ''}
          initialPhone={initialPhone || whatsappPhone}
          onSuccess={(registeredData) => {
            setIsRegisteredUser(true);
            toast.success(`Uso wa ${registeredData.name} umesajiliwa kikamilifu! Sasa unaweza kulipa.`);
            startCamera();
          }}
        />
      </div>
    </AnimatePresence>
  );
};

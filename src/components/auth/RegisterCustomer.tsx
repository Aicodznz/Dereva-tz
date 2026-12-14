import React, { useState, useEffect, useRef } from 'react';
import AuthLayout from './AuthLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  User,
  Mail,
  Phone,
  Lock,
  Loader2,
  Camera,
  ScanFace,
  Hand,
  CheckCircle2,
  RefreshCw,
  X,
  AlertCircle,
  Upload,
  Eye,
  EyeOff,
  Wallet,
  ShieldCheck,
  CreditCard,
  MapPin,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../AuthContext';
import { useLanguage } from '../../LanguageContext';
import { toast } from 'sonner';
import { motion, AnimatePresence } from 'motion/react';

type BiometricEnrollMethod = 'face' | 'palm' | 'wakala_assist';

export default function RegisterCustomer() {
  const { t } = useLanguage();
  const { signUp, user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    nidaNumber: '',
    gender: 'male' as 'male' | 'female',
    password: '',
    confirmPassword: '',
  });

  // Biometric Enrollment Mode ('face' | 'palm' | 'wakala_assist') — NO skip-to-unlock bypass
  const [bioMethod, setBioMethod] = useState<BiometricEnrollMethod>('face');
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [capturedDescriptor, setCapturedDescriptor] = useState<number[] | null>(null);
  const [capturedHandedness, setCapturedHandedness] = useState<'Left' | 'Right' | 'Any'>('Any');
  const [capturedMode, setCapturedMode] = useState<'face' | 'palm' | null>(null);
  const [wakalaAssistAck, setWakalaAssistAck] = useState(false);

  const [facePin, setFacePin] = useState<string>('');
  const [isExtractingBio, setIsExtractingBio] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [phoneCollisionMsg, setPhoneCollisionMsg] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!authLoading && user) {
      navigate('/papopay');
    }
  }, [user, authLoading, navigate]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const startCamera = async (modeOverride?: BiometricEnrollMethod) => {
    const activeMode = modeOverride || bioMethod;
    setCameraError(null);
    try {
      if (activeMode === 'palm') {
        const { ensurePalmModelsLoaded } = await import('../../lib/palmBiometrics');
        ensurePalmModelsLoaded().catch(() => {});
      } else {
        const { ensureFaceModelsLoaded } = await import('../../lib/faceBiometrics');
        ensureFaceModelsLoaded().catch(() => {});
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: activeMode === 'palm' ? 'environment' : 'user',
          width: { ideal: 640 },
          height: { ideal: 640 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setIsCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err: any) {
      console.warn('Camera access error:', err);
      setCameraError(
        activeMode === 'face'
          ? 'Kamera ya uso haikuweza kufunguka au ni hafifu. Tumia Kiganja (Palm Pay), pakia picha wazi, au tembelea Wakala aliye karibu.'
          : 'Kamera ya kiganja haikuweza kufunguka. Tumia simu yenye kamera nzuri au tembelea Wakala aliye karibu.'
      );
      setIsCameraActive(false);
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setIsCameraActive(false);
  };

  const handleCaptureBiometric = async () => {
    if (!videoRef.current || videoRef.current.readyState < 2) {
      toast.error('Kamera bado haijaiva. Subiri kidogo au pakia picha.');
      return;
    }
    setIsExtractingBio(true);
    setCameraError(null);
    try {
      if (bioMethod === 'palm') {
        const { extractPalmBiometrics } = await import('../../lib/palmBiometrics');
        const res = await extractPalmBiometrics(videoRef.current, {
          mirrored: false,
          enforceQuality: false,
          strictOpen: true,
        });
        if (!res.ok) {
          const msg =
            'message' in res
              ? res.message
              : 'Kiganja hakikuonekana wazi. Ongeza mwanga au tumia Wakala aliye karibu.';
          setCameraError(msg);
          toast.error(msg, { icon: '⚠️' });
          return;
        }
        setCapturedPhoto(res.photoUrl);
        setCapturedDescriptor(res.descriptor);
        setCapturedHandedness(res.handedness === 'Left' || res.handedness === 'Right' ? res.handedness : 'Any');
        setCapturedMode('palm');
        stopCamera();
        toast.success('Kiganja kimenaswa kikamilifu!', { icon: '🖐️' });
      } else {
        const { captureMultiFrameFaceEnrollment } = await import('../../lib/faceBiometrics');
        const res = await captureMultiFrameFaceEnrollment(videoRef.current, 2, true);
        if (!res.ok) {
          setCameraError(res.message);
          toast.error(res.message, { icon: '⚠️' });
          return;
        }
        setCapturedPhoto(res.photoUrl);
        setCapturedDescriptor(res.descriptor);
        setCapturedMode('face');
        stopCamera();
        toast.success(`Uso umenaswa kikamilifu (${res.confidence}% uhakika)!`, { icon: '📸' });
      }
    } finally {
      setIsExtractingBio(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      const result = event.target?.result as string;
      if (!result) return;
      setIsExtractingBio(true);
      setCameraError(null);
      try {
        if (bioMethod === 'palm') {
          const { extractPalmBiometrics } = await import('../../lib/palmBiometrics');
          const res = await extractPalmBiometrics(result, {
            mirrored: false,
            enforceQuality: false,
            strictOpen: true,
          });
          if (!res.ok) {
            const msg = 'message' in res ? res.message : 'Kiganja hakijasomeka kwenye picha hii.';
            setCameraError(msg);
            toast.error(msg, { icon: '⚠️' });
            return;
          }
          setCapturedPhoto(res.photoUrl);
          setCapturedDescriptor(res.descriptor);
          setCapturedHandedness(res.handedness === 'Left' || res.handedness === 'Right' ? res.handedness : 'Any');
          setCapturedMode('palm');
          stopCamera();
          toast.success('Picha ya kiganja imehakikiwa kikamilifu!', { icon: '✅' });
        } else {
          const { extractFaceBiometrics } = await import('../../lib/faceBiometrics');
          const res = await extractFaceBiometrics(result, { mirrored: false, requireSingleFace: true });
          if (!res.ok) {
            setCameraError(res.message);
            toast.error(res.message, { icon: '⚠️' });
            return;
          }
          setCapturedPhoto(res.photoUrl);
          setCapturedDescriptor(res.descriptor);
          setCapturedMode('face');
          stopCamera();
          toast.success('Picha ya uso imehakikiwa na kunaswa kikamilifu!', { icon: '✅' });
        }
      } finally {
        setIsExtractingBio(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRetake = () => {
    setCapturedPhoto(null);
    setCapturedDescriptor(null);
    setCapturedMode(null);
    startCamera();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPhoneCollisionMsg(null);

    if (!formData.fullName.trim() || formData.fullName.trim().length < 2) {
      toast.error('Weka jina lako kamili.');
      return;
    }

    const cleanNida = formData.nidaNumber.replace(/\D/g, '');
    if (cleanNida.length !== 20) {
      toast.error('Namba ya NIDA ni lazima kwenye usajili wa kwanza (tarakimu 20 kamili).');
      return;
    }

    const { normalizeTzPhone } = await import('../../lib/faceBiometrics');
    const normPhone = normalizeTzPhone(formData.phone);
    if (!normPhone || normPhone.length < 9) {
      toast.error('Weka namba sahihi ya simu ya Tanzania (mf. 0754 123 456).');
      return;
    }

    if (!formData.email || !formData.email.includes('@') || formData.email.length < 5) {
      toast.error('Tafadhali weka barua pepe sahihi.');
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      toast.error(t('passwords_dont_match'));
      return;
    }

    if (!/^\d{4}$/.test(facePin)) {
      toast.error('Weka PIN ya siri ya tarakimu 4 kwa ajili ya miamala ya PapoPay.');
      return;
    }

    const hasCapturedBio = Boolean(capturedPhoto && capturedDescriptor && (capturedMode === 'face' || capturedMode === 'palm'));
    if (bioMethod !== 'wakala_assist' && !hasCapturedBio) {
      toast.error(
        bioMethod === 'face'
          ? 'Tafadhali sajili Uso wako kwanza. Kama kamera ni hafifu, chagua "Kiganja (Palm Pay)" au "Kwa Wakala".'
          : 'Tafadhali skani Kiganja chako kwanza au chagua kukamilisha "Kwa Wakala".'
      );
      return;
    }
    if (bioMethod === 'wakala_assist' && !wakalaAssistAck) {
      toast.error('Thibitisha kuwa utatembelea Wakala wa PapoPay kusajili Uso/Kiganja kabla huduma zifunguke.');
      return;
    }

    setLoading(true);
    try {
      // Pre-check 1 Phone = 1 Account & Unique NIDA (Duplicate full names like "Juma Hassan" are NEVER blocked)
      const checkRes = await fetch('/api/auth/check-registration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: formData.phone.trim(),
          nidaNumber: cleanNida,
        }),
      });
      const checkJson = await checkRes.json().catch(() => ({}));
      if (checkJson?.phoneExists) {
        const msg =
          'Namba hii tayari imesajiliwa kwenye PapoPay, tafadhali ingia (Login) au weka namba nyingine.';
        setPhoneCollisionMsg(msg);
        toast.error(msg, { duration: 7000 });
        setLoading(false);
        return;
      }
      if (checkJson?.nidaExists) {
        toast.error('Namba hii ya NIDA tayari imesajiliwa kwenye akaunti nyingine ya PapoPay.', { duration: 7000 });
        setLoading(false);
        return;
      }

      const { saveEnrolledFaceCustomer, saveEnrolledPalmCustomer } = await import('../../lib/faceRegistry');
      const hasFace = hasCapturedBio && capturedMode === 'face';
      const hasPalm = hasCapturedBio && capturedMode === 'palm';
      const embeddingId = hasFace ? `EMB-TZ-${Date.now()}` : '';
      const palmEmbeddingId = hasPalm ? `PALM-TZ-${Date.now()}` : '';

      const extraPayload: any = {
        fullName: formData.fullName.trim(),
        phoneNumber: formData.phone.trim(),
        phone: formData.phone.trim(),
        normalizedPhone: normPhone,
        nidaNumber: cleanNida,
        gender: formData.gender,
        hasFaceEnrolled: hasFace,
        facePhotoUrl: hasFace ? capturedPhoto : '',
        faceEmbeddingId: embeddingId,
        faceRegisteredAt: hasFace ? new Date().toISOString() : '',
        hasPalmEnrolled: hasPalm,
        palmPhotoUrl: hasPalm ? capturedPhoto : '',
        palmEmbeddingId,
        palmRegisteredAt: hasPalm ? new Date().toISOString() : '',
        walletActivated: false,
        activationDepositedTotalTzs: 0,
        walletBalance: 0,
      };

      const cred = await signUp(formData.email.trim(), formData.password, 'customer', extraPayload);
      const idToken = cred?.user ? await cred.user.getIdToken().catch(() => '') : '';

      // Persist hashed PIN + NIDA + canonical Wallet ID securely on server
      if (cred?.user?.uid && idToken) {
        await fetch('/api/wallet/profile', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            uid: cred.user.uid,
            phone: formData.phone.trim(),
            displayName: formData.fullName.trim(),
            nidaNumber: cleanNida,
            newPin: facePin,
          }),
        }).catch(() => {});
      }

      if (hasFace && capturedPhoto && capturedDescriptor) {
        await saveEnrolledFaceCustomer({
          uid: cred?.user?.uid,
          name: formData.fullName.trim(),
          phone: formData.phone.trim(),
          embeddingId,
          photoUrl: capturedPhoto,
          faceDescriptor: capturedDescriptor,
          dailyLimit: 500000,
          nidaNumber: cleanNida,
          pin: facePin,
          setAsCurrentDeviceProfile: true,
        });
      } else if (hasPalm && capturedPhoto && capturedDescriptor) {
        await saveEnrolledPalmCustomer({
          uid: cred?.user?.uid,
          name: formData.fullName.trim(),
          phone: formData.phone.trim(),
          palmEmbeddingId,
          palmPhotoUrl: capturedPhoto,
          palmDescriptor: capturedDescriptor,
          palmHandedness: capturedHandedness,
          dailyLimit: 500000,
          nidaNumber: cleanNida,
          pin: facePin,
          setAsCurrentDeviceProfile: true,
        });
      } else {
        try {
          localStorage.setItem(
            'papopay_registered_face',
            JSON.stringify({
              isEnrolled: false,
              hasFaceEnrolled: false,
              hasPalmEnrolled: false,
              name: formData.fullName.trim(),
              phone: formData.phone.trim(),
              normalizedPhone: normPhone,
              nidaNumber: cleanNida,
            })
          );
        } catch {}
      }

      toast.success(
        hasCapturedBio
          ? 'Akaunti na bayometriki zimesajiliwa! Hatua ya mwisho: Weka TZS 10,500+ kuwasha pochi.'
          : 'Akaunti imefunguliwa! Tembelea Wakala kusajili Uso/Kiganja na uweke TZS 10,500+.',
        { duration: 6000 }
      );

      navigate('/papopay?activate=1');
    } catch (error: any) {
      console.error('Registration error:', error);
      const errorCode = error.code || '';
      const errorMessage = error.message || '';

      if (errorCode === 'auth/operation-not-allowed') {
        toast.error(t('auth_disabled_instructions'), { duration: 8000 });
      } else if (errorCode === 'auth/email-already-in-use' || errorMessage.includes('email-already-in-use')) {
        toast.error(t('email_already_exists'));
      } else if (errorCode === 'auth/weak-password') {
        toast.error(t('weak_password_error'));
      } else if (errorCode === 'auth/invalid-email') {
        toast.error(t('invalid_email_error'));
      } else {
        toast.error(errorMessage || t('signup_failed'));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      wide
      accent="orange"
      title={t('sign_up') || 'Fungua Akaunti ya PapoPay'}
      subtitle="Namba 1 = Akaunti 1 • NIDA Lazima • Sajili Uso au Kiganja kisha weka TZS 10,500+ kufungua pochi."
      topLink={{ to: '/login', label: 'Ingia' }}
      highlights={[
        {
          icon: <CreditCard className="w-4 h-4 text-amber-400" />,
          title: 'NIDA & Usalama wa Akaunti',
          desc: 'Namba ya NIDA ni lazima mara ya kwanza, na namba 1 ya simu hutengeneza akaunti 1 pekee.',
          iconBg: 'bg-amber-500/15 border-amber-500/25',
        },
        {
          icon: <ScanFace className="w-4 h-4 text-cyan-400" />,
          title: 'Uso au Kiganja (Lazima)',
          desc: 'Chagua Uso (Face ID), Kiganja (Palm Pay) ikiwa kamera ya uso ni hafifu, au kamilisha kwa Wakala.',
          iconBg: 'bg-cyan-500/15 border-cyan-500/25',
        },
        {
          icon: <Wallet className="w-4 h-4 text-emerald-400" />,
          title: 'Kuwasha Pochi (TZS 10,500+)',
          desc: 'Baada ya kusajili, weka kuanzia TZS 10,500 kwa USSD Push, Wakala, au Lipa Namba 5656565 kufungua huduma zote.',
          iconBg: 'bg-emerald-500/15 border-emerald-500/25',
        },
      ]}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-300 block">
            Jina Kamili <span className="text-rose-400">*</span>
          </label>
          <div className="relative">
            <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <Input
              required
              placeholder="Mfano: Juma Hassan"
              className="pl-10 h-12 bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-2xl"
              value={formData.fullName}
              onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Barua Pepe <span className="text-rose-400">*</span>
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="email"
                required
                placeholder="jina@papohapo.co.tz"
                className="pl-10 h-12 bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-2xl"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Namba ya Simu (1 Namba = 1 Akaunti) <span className="text-rose-400">*</span>
            </label>
            <div className="relative">
              <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="tel"
                required
                placeholder="0754 000 000"
                className="pl-10 h-12 bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-2xl"
                value={formData.phone}
                onChange={(e) => {
                  setPhoneCollisionMsg(null);
                  setFormData({ ...formData, phone: e.target.value });
                }}
              />
            </div>
          </div>
        </div>

        {phoneCollisionMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{phoneCollisionMsg}</span>
            </div>
            <Link
              to="/login"
              className="px-3 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs shrink-0"
            >
              Ingia (Login)
            </Link>
          </div>
        )}

        {/* Mandatory NIDA Number */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-zinc-300 block">
              Namba ya NIDA (Tarakimu 20) <span className="text-rose-400">*</span>
            </label>
            <span
              className={`text-[11px] font-mono font-bold ${
                formData.nidaNumber.replace(/\D/g, '').length === 20 ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {formData.nidaNumber.replace(/\D/g, '').length}/20
            </span>
          </div>
          <div className="relative">
            <CreditCard className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <Input
              required
              inputMode="numeric"
              maxLength={24}
              placeholder="Mfano: 19950512123450000123"
              className="pl-10 h-12 bg-[#16171d] border border-white/10 text-white font-mono placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-2xl"
              value={formData.nidaNumber}
              onChange={(e) =>
                setFormData({ ...formData, nidaNumber: e.target.value.replace(/\D/g, '').slice(0, 20) })
              }
            />
          </div>
        </div>

        {/* Gender Selection */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-300 block">
            Jinsia <span className="text-rose-400">*</span>
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setFormData({ ...formData, gender: 'male' })}
              className={`min-h-[46px] rounded-2xl border flex items-center justify-center gap-2 font-semibold text-sm transition-all cursor-pointer ${
                formData.gender === 'male'
                  ? 'bg-orange-500/15 border-orange-500 text-orange-200'
                  : 'bg-[#16171d] border-white/10 text-zinc-400 hover:border-white/25 hover:text-zinc-200'
              }`}
            >
              <span>Mwanaume</span>
            </button>

            <button
              type="button"
              onClick={() => setFormData({ ...formData, gender: 'female' })}
              className={`min-h-[46px] rounded-2xl border flex items-center justify-center gap-2 font-semibold text-sm transition-all cursor-pointer ${
                formData.gender === 'female'
                  ? 'bg-orange-500/15 border-orange-500 text-orange-200'
                  : 'bg-[#16171d] border-white/10 text-zinc-400 hover:border-white/25 hover:text-zinc-200'
              }`}
            >
              <span>Mwanamke</span>
            </button>
          </div>
        </div>

        {/* Mandatory Biometric Enrollment Section (Face ID / Palm Pay / Wakala Assist) */}
        <div className="pt-1">
          <div className="p-4 rounded-2xl bg-[#181b22] border border-cyan-500/25 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 flex items-center justify-center shrink-0">
                {bioMethod === 'palm' ? (
                  <Hand className="w-4 h-4 text-teal-300" />
                ) : bioMethod === 'wakala_assist' ? (
                  <MapPin className="w-4 h-4 text-amber-400" />
                ) : (
                  <ScanFace className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-white">Sajili Uso au Kiganja (Lazima)</h4>
                  <span className="text-[11px] font-bold text-emerald-300 shrink-0">Lazima</span>
                </div>
                <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                  PapoPay inahitaji Uso au Kiganja ili huduma zifanye kazi. Kama kamera ya uso ni hafifu, chagua Kiganja au tembelea Wakala aliye karibu.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setBioMethod('face');
                  setCameraError(null);
                  if (capturedMode !== 'face') {
                    setCapturedPhoto(null);
                    setCapturedDescriptor(null);
                    setCapturedMode(null);
                  }
                }}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[60px] ${
                  bioMethod === 'face'
                    ? 'bg-cyan-500/15 border-cyan-500 text-cyan-200'
                    : 'bg-[#14161c] border-white/10 text-zinc-400 hover:border-white/25'
                }`}
              >
                <span className="text-xs font-bold flex items-center gap-1 text-white">
                  <ScanFace className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  Uso
                </span>
                <span className="text-[10px] text-zinc-400 mt-0.5">Face ID</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBioMethod('palm');
                  setCameraError(null);
                  stopCamera();
                  if (capturedMode !== 'palm') {
                    setCapturedPhoto(null);
                    setCapturedDescriptor(null);
                    setCapturedMode(null);
                  }
                }}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[60px] ${
                  bioMethod === 'palm'
                    ? 'bg-teal-500/15 border-teal-400 text-teal-200'
                    : 'bg-[#14161c] border-white/10 text-zinc-400 hover:border-white/25'
                }`}
              >
                <span className="text-xs font-bold flex items-center gap-1 text-white">
                  <Hand className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                  Kiganja
                </span>
                <span className="text-[10px] text-zinc-400 mt-0.5">Palm Pay</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBioMethod('wakala_assist');
                  setCameraError(null);
                  stopCamera();
                }}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[60px] ${
                  bioMethod === 'wakala_assist'
                    ? 'bg-amber-500/15 border-amber-500/70 text-amber-200'
                    : 'bg-[#14161c] border-white/10 text-zinc-400 hover:border-white/25'
                }`}
              >
                <span className="text-xs font-bold flex items-center gap-1 text-white">
                  <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  Kwa Wakala
                </span>
                <span className="text-[10px] text-zinc-400 mt-0.5">Kamera hafifu</span>
              </button>
            </div>

            <AnimatePresence mode="wait">
              {bioMethod !== 'wakala_assist' ? (
                <motion.div
                  key={bioMethod}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="space-y-3 pt-1"
                >
                  {capturedPhoto && capturedMode === bioMethod ? (
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative w-14 h-14 rounded-2xl overflow-hidden border-2 border-emerald-400 shrink-0">
                          <img src={capturedPhoto} alt="Captured Biometric" className="w-full h-full object-cover" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-emerald-200 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>
                              {bioMethod === 'palm' ? 'Kiganja Kimenaswa Kikamilifu' : 'Uso Umenaswa Kikamilifu'}
                            </span>
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                            Tayari kutumika kwa Wakala na malipo ya PapoPay
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleRetake}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#26272e] hover:bg-[#31333c] border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Piga Upya</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {isCameraActive ? (
                        <div className="relative rounded-2xl overflow-hidden bg-black border border-cyan-500/40">
                          <video
                            ref={videoRef}
                            playsInline
                            muted
                            autoPlay
                            className={`w-full h-48 sm:h-56 object-cover ${bioMethod === 'face' ? '-scale-x-100' : ''}`}
                          />

                          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                            <div
                              className={`${
                                bioMethod === 'palm' ? 'w-36 h-40 rounded-3xl border-teal-400/80' : 'w-32 h-44 rounded-[50%] border-cyan-400/80'
                              } border-2 border-dashed flex items-center justify-center`}
                            >
                              <span className="text-[10px] font-mono text-white bg-black/70 px-2 py-0.5 rounded">
                                {bioMethod === 'palm' ? 'Weka Kiganja Wazi' : 'Weka Uso Hapa'}
                              </span>
                            </div>
                          </div>

                          <div className="absolute top-2.5 right-2.5 z-10">
                            <button
                              type="button"
                              onClick={stopCamera}
                              aria-label="Funga kamera"
                              className="w-9 h-9 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="absolute bottom-2.5 inset-x-0 flex items-center justify-center px-3 z-10">
                            <button
                              type="button"
                              disabled={isExtractingBio}
                              onClick={handleCaptureBiometric}
                              className={`w-full min-h-[44px] py-2 px-4 rounded-xl ${
                                bioMethod === 'palm'
                                  ? 'bg-teal-400 hover:bg-teal-300'
                                  : 'bg-cyan-500 hover:bg-cyan-400'
                              } disabled:opacity-60 text-zinc-950 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer`}
                            >
                              {isExtractingBio ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Camera className="w-4 h-4" />
                              )}
                              <span>
                                {isExtractingBio
                                  ? 'Inachanganua...'
                                  : bioMethod === 'palm'
                                  ? 'Nasa Kiganja Sasa'
                                  : 'Piga Picha ya Uso Sasa'}
                              </span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            disabled={isExtractingBio}
                            onClick={() => startCamera(bioMethod)}
                            className={`min-h-[44px] py-2.5 px-3 rounded-xl ${
                              bioMethod === 'palm'
                                ? 'bg-teal-400 hover:bg-teal-300'
                                : 'bg-cyan-500 hover:bg-cyan-400'
                            } text-zinc-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer`}
                          >
                            <Camera className="w-4 h-4" />
                            <span>{bioMethod === 'palm' ? 'Kamera ya Kiganja' : 'Kamera ya Uso'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isExtractingBio}
                            onClick={() => fileInputRef.current?.click()}
                            className="min-h-[44px] py-2.5 px-3 rounded-xl bg-[#26272e] hover:bg-[#30323b] border border-white/10 text-zinc-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            {isExtractingBio ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Upload className="w-4 h-4" />
                            )}
                            <span>{isExtractingBio ? 'Inahakiki...' : 'Pakia Picha'}</span>
                          </button>
                        </div>
                      )}

                      {cameraError && (
                        <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200 space-y-2">
                          <p className="font-medium">{cameraError}</p>
                          <div className="flex flex-wrap gap-2">
                            {bioMethod === 'face' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setBioMethod('palm');
                                  setCameraError(null);
                                  stopCamera();
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-zinc-950 font-bold text-[11px] cursor-pointer"
                              >
                                Tumia Kiganja (Palm Pay)
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setBioMethod('wakala_assist');
                                stopCamera();
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 font-bold text-[11px] cursor-pointer"
                            >
                              Tembelea Wakala Aliye Karibu
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <input
                    type="file"
                    ref={fileInputRef}
                    accept="image/*"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                  <canvas ref={canvasRef} className="hidden" />
                </motion.div>
              ) : (
                <motion.div
                  key="wakala_assist"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-100 space-y-2.5"
                >
                  <div className="flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-amber-200">
                        Kamera ya simu yako ni hafifu? Usijali!
                      </p>
                      <p className="text-zinc-300 mt-0.5 leading-relaxed">
                        Unaweza kuunda akaunti sasa, kisha ukishajiunga utaona orodha ya <strong>Mawakala wa PapoPay walio karibu</strong>. Vitufe vya Tuma/Toa/Lipa vitabaki <strong>vimefungwa</strong> mpaka Wakala akusajili Uso/Kiganja na uweke kuanzia <strong>TZS 10,500+</strong>.
                      </p>
                    </div>
                  </div>
                  <label className="flex items-start gap-2 cursor-pointer text-[11px] text-zinc-200">
                    <input
                      type="checkbox"
                      checked={wakalaAssistAck}
                      onChange={(e) => setWakalaAssistAck(e.target.checked)}
                      className="mt-0.5 accent-amber-500"
                    />
                    <span>
                      Naelewa kuwa pochi yangu itabaki imefungwa mpaka nisajili Uso/Kiganja (mimi au kwa Wakala) na kuweka TZS 10,500+.
                    </span>
                  </label>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="space-y-1.5 pt-1">
              <label className="text-xs font-semibold text-zinc-300 block">
                PIN ya Siri ya PapoPay (Tarakimu 4) <span className="text-rose-400">*</span>
              </label>
              <Input
                type="password"
                required
                inputMode="numeric"
                maxLength={4}
                placeholder="Weka PIN ya siri (mfano: 4829)"
                value={facePin}
                onChange={(e) => setFacePin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="h-11 bg-[#14161c] border border-white/10 text-white placeholder:text-zinc-500 rounded-xl font-mono tracking-widest text-sm"
              />
            </div>
          </div>
        </div>

        {/* Password & Confirm Password */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Nenosiri <span className="text-rose-400">*</span>
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="Weka nenosiri"
                className="pl-10 pr-12 h-12 bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-2xl"
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Ficha nenosiri' : 'Onyesha nenosiri'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Thibitisha Nenosiri <span className="text-rose-400">*</span>
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type={showConfirmPassword ? 'text' : 'password'}
                required
                placeholder="Rudia nenosiri"
                className="pl-10 pr-12 h-12 bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-2xl"
                value={formData.confirmPassword}
                onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                aria-label={showConfirmPassword ? 'Ficha nenosiri' : 'Onyesha nenosiri'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
              >
                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        <Button
          type="submit"
          disabled={loading}
          className="w-full h-13 bg-gradient-to-r from-[#ff5a00] to-[#ff7b00] hover:from-[#ff6814] hover:to-[#ff8a1c] text-white rounded-2xl text-sm font-bold mt-2 shadow-lg shadow-orange-600/25 active:scale-[0.99] transition-all cursor-pointer"
        >
          {loading ? (
            <span className="flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Inakagua &amp; Inatengeneza Akaunti...</span>
            </span>
          ) : capturedPhoto && capturedMode ? (
            `Fungua Akaunti & Hifadhi ${capturedMode === 'palm' ? 'Kiganja' : 'Uso'}`
          ) : (
            'Fungua Akaunti & Endelea Kwenye Pochi'
          )}
        </Button>

        <p className="text-center text-xs text-zinc-400 pt-3 border-t border-white/[0.08]">
          Tayari una akaunti?{' '}
          <Link to="/login" className="text-orange-400 font-semibold hover:underline">
            Ingia hapa
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}

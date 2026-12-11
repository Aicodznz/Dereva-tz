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
  CheckCircle2,
  RefreshCw,
  X,
  AlertCircle,
  Sparkles,
  Upload,
  Eye,
  EyeOff,
  Wallet,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../AuthContext';
import { useLanguage } from '../../LanguageContext';
import { toast } from 'sonner';
import { motion, AnimatePresence } from 'motion/react';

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
    gender: 'male' as 'male' | 'female',
    password: '',
    confirmPassword: '',
  });

  // Face Registration Option ('now' or 'later')
  const [faceOption, setFaceOption] = useState<'later' | 'now'>('later');
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [capturedDescriptor, setCapturedDescriptor] = useState<number[] | null>(null);
  const [facePin, setFacePin] = useState<string>('1234');
  const [isExtractingFace, setIsExtractingFace] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!authLoading && user) {
      navigate('/');
    }
  }, [user, authLoading, navigate]);

  // Clean up camera stream on unmount
  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    try {
      const { ensureFaceModelsLoaded } = await import('../../lib/faceBiometrics');
      ensureFaceModelsLoaded().catch(() => {});
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } },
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
        'Kamera haikuweza kufunguka. Unaweza kupakia picha ya uso kutoka kwenye faili au kuchagua kuweka baadaye.'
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

  const handleCapturePhoto = async () => {
    if (!videoRef.current || videoRef.current.readyState < 2) {
      toast.error('Kamera bado haijaiva. Subiri kidogo au pakia picha.');
      return;
    }
    setIsExtractingFace(true);
    setCameraError(null);
    try {
      const { captureMultiFrameFaceEnrollment } = await import('../../lib/faceBiometrics');
      const res = await captureMultiFrameFaceEnrollment(videoRef.current, 2, true);
      if (!res.ok) {
        setCameraError(res.message);
        toast.error(res.message, { icon: '⚠️' });
        return;
      }
      setCapturedPhoto(res.photoUrl);
      setCapturedDescriptor(res.descriptor);
      stopCamera();
      toast.success(`Uso umenaswa kikamilifu (${res.confidence}% uhakika)!`, { icon: '📸' });
    } finally {
      setIsExtractingFace(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      const result = event.target?.result as string;
      if (!result) return;
      setIsExtractingFace(true);
      setCameraError(null);
      try {
        const { extractFaceBiometrics } = await import('../../lib/faceBiometrics');
        const res = await extractFaceBiometrics(result, { mirrored: false, requireSingleFace: true });
        if (!res.ok) {
          setCameraError(res.message);
          toast.error(res.message, { icon: '⚠️' });
          return;
        }
        setCapturedPhoto(res.photoUrl);
        setCapturedDescriptor(res.descriptor);
        stopCamera();
        toast.success('Picha ya uso imehakikiwa na kunaswa kikamilifu!', { icon: '✅' });
      } finally {
        setIsExtractingFace(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRetake = () => {
    setCapturedPhoto(null);
    setCapturedDescriptor(null);
    startCamera();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.password !== formData.confirmPassword) {
      toast.error(t('passwords_dont_match'));
      return;
    }

    if (!formData.email || !formData.email.includes('@') || formData.email.length < 5) {
      toast.error('Tafadhali weka barua pepe sahihi.');
      return;
    }

    const { normalizeTzPhone } = await import('../../lib/faceBiometrics');
    const { saveEnrolledFaceCustomer } = await import('../../lib/faceRegistry');
    const normPhone = normalizeTzPhone(formData.phone);
    const hasFace = faceOption === 'now' && Boolean(capturedPhoto) && Boolean(capturedDescriptor);
    const embeddingId = hasFace ? `EMB-TZ-${Date.now()}` : '';

    if (faceOption === 'now' && !hasFace) {
      toast.error('Tafadhali piga au pakia picha ya uso wako wazi kwanza, au chagua "Nitaweka Baadaye".');
      return;
    }

    setLoading(true);
    try {
      const cleanPin = /^\d{4}$/.test(facePin) ? facePin : '1234';
      const extraPayload: any = {
        fullName: formData.fullName,
        phoneNumber: formData.phone,
        phone: formData.phone,
        normalizedPhone: normPhone,
        gender: formData.gender,
        hasFaceEnrolled: hasFace,
        facePhotoUrl: hasFace ? capturedPhoto : '',
        faceEmbeddingId: embeddingId,
        faceDescriptor: hasFace ? capturedDescriptor : undefined,
        faceRegisteredAt: hasFace ? new Date().toISOString() : '',
        pin: cleanPin,
        walletBalance: 0,
      };

      const cred = await signUp(formData.email.trim(), formData.password, 'customer', extraPayload);

      if (hasFace && capturedPhoto && capturedDescriptor) {
        await saveEnrolledFaceCustomer({
          uid: cred?.user?.uid,
          name: formData.fullName,
          phone: formData.phone,
          embeddingId,
          photoUrl: capturedPhoto,
          faceDescriptor: capturedDescriptor,
          dailyLimit: 500000,
          pin: cleanPin,
          setAsCurrentDeviceProfile: true,
        });

        toast.success('Hongera! Akaunti na Uso vimesajiliwa kikamilifu!', {
          description: 'Sasa Wakala anaweza kukutambua kwa uso wako unapoweka au kutoa pesa.',
        });
      } else {
        try {
          localStorage.setItem(
            'papopay_registered_face',
            JSON.stringify({
              isEnrolled: false,
              name: formData.fullName,
              phone: formData.phone,
              normalizedPhone: normPhone,
            })
          );
        } catch {}

        toast.info('Akaunti imefanikiwa kutengenezwa!', {
          description: 'Hujaweka uso bado. Unaweza kuweka uso wako wakati wowote kwenye Wasifu wako.',
        });
      }

      navigate('/');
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
      title={t('sign_up') || 'Fungua Akaunti'}
      subtitle="Tengeneza akaunti ya mteja kwa PapoPay Mkoba, usafiri, bili na malipo ya uso."
      topLink={{ to: '/login', label: 'Ingia' }}
      highlights={[
        {
          icon: <Wallet className="w-4 h-4 text-amber-400" />,
          title: 'Mkoba wa PapoPay',
          desc: 'Tuma na pokea pesa, lipa LUKU, maji na manunuzi yote sehemu moja.',
          iconBg: 'bg-amber-500/15 border-amber-500/25',
        },
        {
          icon: <ScanFace className="w-4 h-4 text-cyan-400" />,
          title: 'Malipo ya Uso (Hiari)',
          desc: 'Unaweza kusajili uso sasa au baadaye kwa huduma za Wakala na POS.',
          iconBg: 'bg-cyan-500/15 border-cyan-500/25',
        },
        {
          icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
          title: 'Ulinzi wa Akaunti',
          desc: 'Taarifa zako zote zinalindwa kwa usalama wa hali ya juu.',
          iconBg: 'bg-emerald-500/15 border-emerald-500/25',
        },
      ]}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-300 block">Jina Kamili</label>
          <div className="relative">
            <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <Input
              required
              placeholder="Mfano: Juma Mwinyi"
              className="pl-10 h-12 bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-2xl"
              value={formData.fullName}
              onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">Barua Pepe</label>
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
            <label className="text-xs font-semibold text-zinc-300 block">Namba ya Simu</label>
            <div className="relative">
              <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="tel"
                required
                placeholder="0754 000 000"
                className="pl-10 h-12 bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-2xl"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              />
            </div>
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

        {/* Biometric Face Enrollment Section */}
        <div className="pt-1">
          <div className="p-4 rounded-2xl bg-[#181b22] border border-cyan-500/25 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 flex items-center justify-center shrink-0">
                <ScanFace className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-white">Sajili Uso wa PapoPay</h4>
                  <span className="text-[11px] font-medium text-cyan-300 shrink-0">Hiari</span>
                </div>
                <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                  Hukuwezesha kutambuliwa na Wakala au kulipa dukani bila simu wala kadi.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setFaceOption('now');
                  if (!capturedPhoto && !isCameraActive) {
                    startCamera();
                  }
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[60px] ${
                  faceOption === 'now'
                    ? 'bg-cyan-500/15 border-cyan-500 text-cyan-200'
                    : 'bg-[#14161c] border-white/10 text-zinc-400 hover:border-white/25'
                }`}
              >
                <span className="text-xs font-bold flex items-center gap-1.5 text-white">
                  <Camera className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  Weka Uso Sasa
                </span>
                <span className="text-[11px] text-zinc-400 mt-1">Kwa Wakala &amp; POS</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFaceOption('later');
                  stopCamera();
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[60px] ${
                  faceOption === 'later'
                    ? 'bg-amber-500/15 border-amber-500/70 text-amber-200'
                    : 'bg-[#14161c] border-white/10 text-zinc-400 hover:border-white/25'
                }`}
              >
                <span className="text-xs font-bold flex items-center gap-1.5 text-white">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  Nitaweka Baadaye
                </span>
                <span className="text-[11px] text-zinc-400 mt-1">Ruka kwa sasa</span>
              </button>
            </div>

            <AnimatePresence>
              {faceOption === 'now' && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="space-y-3 pt-1 overflow-hidden"
                >
                  {capturedPhoto ? (
                    <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative w-14 h-14 rounded-2xl overflow-hidden border-2 border-cyan-400 shrink-0">
                          <img
                            src={capturedPhoto}
                            alt="Captured Face"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-cyan-200 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>Uso Umenaswa Kikamilifu</span>
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                            Tayari kutumika kwa Wakala na madukani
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
                    <div className="space-y-2">
                      {isCameraActive ? (
                        <div className="relative rounded-2xl overflow-hidden bg-black border border-cyan-500/40">
                          <video
                            ref={videoRef}
                            playsInline
                            muted
                            autoPlay
                            className="w-full h-48 sm:h-56 object-cover -scale-x-100"
                          />

                          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                            <div className="w-32 h-44 rounded-[50%] border-2 border-dashed border-cyan-400/80 flex items-center justify-center">
                              <span className="text-[10px] font-mono text-cyan-200 bg-black/65 px-2 py-0.5 rounded">
                                Weka Uso Hapa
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
                              disabled={isExtractingFace}
                              onClick={handleCapturePhoto}
                              className="w-full min-h-[44px] py-2 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-zinc-950 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer"
                            >
                              {isExtractingFace ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Camera className="w-4 h-4" />
                              )}
                              <span>
                                {isExtractingFace ? 'Inachanganua Uso...' : 'Piga Picha ya Uso Sasa'}
                              </span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            disabled={isExtractingFace}
                            onClick={startCamera}
                            className="min-h-[44px] py-2.5 px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-zinc-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Camera className="w-4 h-4" />
                            <span>Fungua Kamera</span>
                          </button>

                          <button
                            type="button"
                            disabled={isExtractingFace}
                            onClick={() => fileInputRef.current?.click()}
                            className="min-h-[44px] py-2.5 px-3 rounded-xl bg-[#26272e] hover:bg-[#30323b] border border-white/10 text-zinc-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            {isExtractingFace ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Upload className="w-4 h-4" />
                            )}
                            <span>{isExtractingFace ? 'Inahakiki...' : 'Pakia Picha'}</span>
                          </button>
                        </div>
                      )}

                      {cameraError && (
                        <p className="text-xs text-rose-400 font-medium">{cameraError}</p>
                      )}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-zinc-300 block">
                      PIN ya Siri ya Wakala (Tarakimu 4 za Kutoa Pesa)
                    </label>
                    <Input
                      type="password"
                      maxLength={4}
                      placeholder="1234"
                      value={facePin}
                      onChange={(e) => setFacePin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      className="h-11 bg-[#14161c] border border-white/10 text-white placeholder:text-zinc-500 rounded-xl font-mono tracking-widest text-sm"
                    />
                  </div>

                  <input
                    type="file"
                    ref={fileInputRef}
                    accept="image/*"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                  <canvas ref={canvasRef} className="hidden" />
                </motion.div>
              )}
            </AnimatePresence>

            {faceOption === 'later' && (
              <div className="p-3 rounded-xl bg-[#14161c] border border-white/[0.06] text-xs text-zinc-400 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-zinc-200 block">Kumbuka</span>
                  <span>
                    Ukiruka sasa, utaweza kusajili uso wako wakati wowote kwenye Wasifu wako baada ya kuingia.
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Password & Confirm Password */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">Nenosiri</label>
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
            <label className="text-xs font-semibold text-zinc-300 block">Thibitisha Nenosiri</label>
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
              <span>Inatengeneza Akaunti...</span>
            </span>
          ) : faceOption === 'now' && capturedPhoto ? (
            'Tengeneza Akaunti & Hifadhi Uso'
          ) : (
            'Tengeneza Akaunti'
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

import React, { useState, useEffect } from 'react';
import AuthLayout from './AuthLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  User,
  Mail,
  Phone,
  Lock,
  CreditCard,
  Upload,
  ChevronRight,
  ChevronLeft,
  Loader2,
  Car,
  Package,
  Calendar,
  CheckCircle2,
  Wallet,
  ShieldCheck,
  Eye,
  EyeOff,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../../AuthContext';
import { useLanguage } from '../../LanguageContext';
import { toast } from 'sonner';

import { useBusinessConfig } from '../../BusinessConfigContext';
import { storageService } from '../../services/storageService';

type DriverType = 'taxi' | 'delivery' | null;

const darkInputClass =
  'h-12 bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-xl';

export default function RegisterDriver() {
  const { config } = useBusinessConfig();
  const { t } = useLanguage();
  const { signUp, user, profile, updateProfileData, updateRole } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [driverType, setDriverType] = useState<DriverType>(null);
  const [step, setStep] = useState(0);

  const [isUploading, setIsUploading] = useState({
    profilePhoto: false,
    licenseFront: false,
    licenseBack: false,
    nida: false,
    latra: false,
  });

  const [formData, setFormData] = useState({
    fullName: profile?.fullName || profile?.displayName || user?.displayName || '',
    email: profile?.email || user?.email || '',
    phone: profile?.phoneNumber || '',
    gender: (profile?.gender as 'male' | 'female') || 'male',
    password: '',
    city: '',
    // Vehicle
    vehicleType: '',
    vehicleBrand: '',
    vehicleModel: '',
    vehicleColor: '',
    licensePlate: '',
    vehicleYear: '',
    carryingCapacity: '',
    // Verification
    licenseNumber: '',
    licenseExpiry: '',
    latraNumber: '',
    latraExpiry: '',
    nidaNumber: '',
    // File Upload URLs
    photoURL: profile?.photoURL || '',
    licenseFrontUrl: '',
    licenseBackUrl: '',
    nidaUrl: '',
    latraUrl: '',
    // Work/Payment
    mobileMoneyNumber: '',
    bankAccount: '',
    preferredPayment: 'mpesa',
    preferredWorkArea: '',
    availability: 'full-time',
    commissionAccepted: false,
    parcelTypes: [] as string[],
    maxWeight: '',
    deliveryRegion: 'inside',
  });

  const handleFileUpload = async (
    type: 'profilePhoto' | 'licenseFront' | 'licenseBack' | 'nida' | 'latra',
    file: File
  ) => {
    setIsUploading((prev) => ({ ...prev, [type]: true }));
    try {
      let path = '';
      const uniqueName = `${Date.now()}_${file.name}`;
      if (type === 'profilePhoto') {
        path = storageService.getProfilePath(user?.uid || 'temp_driver', file.name);
      } else {
        path = `drivers/${user?.uid || 'temp_driver'}/${type}_${uniqueName}`;
      }

      const url = await storageService.uploadFile('profiles', path, file);

      setFormData((prev) => ({
        ...prev,
        [type === 'profilePhoto' ? 'photoURL' : type + 'Url']: url,
      }));

      toast.success(
        `${
          type === 'profilePhoto'
            ? 'Picha ya selfie'
            : type === 'licenseFront'
            ? 'Leseni ya mbele'
            : type === 'licenseBack'
            ? 'Leseni ya nyuma'
            : type === 'nida'
            ? 'Kitambulisho cha NIDA'
            : 'LATRA'
        } imepakiwa kikamilifu!`
      );
    } catch (err: any) {
      console.error(err);
      toast.error(`Imeshindwa kupakia picha: ${err.message}`);
    } finally {
      setIsUploading((prev) => ({ ...prev, [type]: false }));
    }
  };

  useEffect(() => {
    if (user && profile) {
      setFormData((prev) => ({
        ...prev,
        fullName: prev.fullName || profile.fullName || profile.displayName || user.displayName || '',
        email: prev.email || profile.email || user.email || '',
        phone: prev.phone || profile.phoneNumber || '',
        photoURL: prev.photoURL || profile.photoURL || '',
      }));
    }
  }, [user, profile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const isLastStep =
      (driverType === 'taxi' && step === 4) || (driverType === 'delivery' && step === 4);

    if (!isLastStep) {
      setStep((prev) => prev + 1);
      return;
    }

    const targetEmail = (formData.email || user?.email || '').trim();

    if (!targetEmail || !targetEmail.includes('@') || targetEmail.length < 5) {
      toast.error('Tafadhali weka barua pepe sahihi katika hatua ya kwanza.');
      setStep(1);
      return;
    }

    if (!formData.commissionAccepted) {
      toast.error('Tafadhali kubali masharti na kamisheni katika ukurasa wa mwisho.');
      return;
    }

    setLoading(true);
    try {
      if (user) {
        const driverData = {
          ...formData,
          phoneNumber: formData.phone || profile?.phoneNumber || '',
          driverType,
          role: 'rider',
          approvalStatus: 'approved',
          status: 'offline',
        };

        await updateProfileData(driverData as any);
        await updateRole('rider');

        toast.success('Akaunti yako imewezeshwa kuwa Dereva kikamilifu!');
        navigate('/');
      } else {
        await signUp(targetEmail, formData.password, 'rider', {
          ...formData,
          phoneNumber: formData.phone,
          driverType,
          approvalStatus: 'pending',
          status: 'offline',
        });
        toast.success(t('registration_submitted'));
        navigate('/');
      }
    } catch (error: any) {
      console.error('Registration error:', error);
      const errorCode = error.code || '';
      const errorMessage = error.message || '';

      if (errorCode === 'auth/operation-not-allowed') {
        toast.error(t('auth_disabled_instructions'), { duration: 8000 });
      } else if (
        errorCode === 'auth/email-already-in-use' ||
        errorMessage.includes('email-already-in-use')
      ) {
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

  const renderTypeSelection = () => (
    <motion.div
      key="selection"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      className="space-y-3"
    >
      <div className="pb-2 border-b border-white/[0.08]">
        <h3 className="text-base sm:text-lg font-bold text-white">Chagua Aina ya Kazi</h3>
        <p className="text-zinc-400 text-xs mt-0.5">
          Chagua kama utasafirisha abiria au vifurushi na chakula.
        </p>
      </div>

      <div className="divide-y divide-white/[0.08]">
        <button
          type="button"
          onClick={() => {
            setDriverType('taxi');
            setStep(1);
          }}
          className="w-full flex items-center gap-3 py-3.5 px-2 -mx-2 rounded-xl hover:bg-[#ff5a00]/10 transition-colors group text-left cursor-pointer"
        >
          <div className="w-11 h-11 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <Car className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="font-bold text-sm sm:text-base text-white">Dereva Taxi / Safari</h4>
            <p className="text-xs text-zinc-400 mt-0.5 leading-snug">
              Usafiri wa abiria kwa gari, bajaji au bodaboda.
            </p>
          </div>
          <ChevronRight className="w-5 h-5 text-zinc-500 group-hover:text-orange-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => {
            setDriverType('delivery');
            setStep(1);
          }}
          className="w-full flex items-center gap-3 py-3.5 px-2 -mx-2 rounded-xl hover:bg-cyan-500/10 transition-colors group text-left cursor-pointer"
        >
          <div className="w-11 h-11 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <Package className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="font-bold text-sm sm:text-base text-white">Delivery &amp; Vifurushi</h4>
            <p className="text-xs text-zinc-400 mt-0.5 leading-snug">
              Safirisha oda za chakula, maduka na vifurushi.
            </p>
          </div>
          <ChevronRight className="w-5 h-5 text-zinc-500 group-hover:text-cyan-400 shrink-0" />
        </button>
      </div>
    </motion.div>
  );

  const renderSteps = () => {
    switch (step) {
      case 1:
        return (
          <motion.div
            key="step1"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            className="space-y-4"
          >
            <h4 className="text-sm font-bold text-zinc-200 pb-2 border-b border-white/[0.08]">
              1. Taarifa Binafsi
            </h4>

            <div className="relative">
              <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                required
                placeholder="Jina Kamili"
                className={`pl-10 ${darkInputClass}`}
                value={formData.fullName}
                onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input
                  type="email"
                  required
                  placeholder="Barua Pepe"
                  className={`pl-10 ${darkInputClass}`}
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                />
              </div>
              <div className="relative">
                <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input
                  type="tel"
                  required
                  placeholder="Namba ya Simu"
                  className={`pl-10 ${darkInputClass} tabular-nums`}
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                />
              </div>
            </div>

            {/* Gender Selection */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 block">
                Jinsia ya Dereva <span className="text-rose-400">*</span>
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, gender: 'male' })}
                  className={`min-h-[46px] rounded-xl border flex items-center justify-center gap-2 font-semibold text-sm transition-all cursor-pointer ${
                    formData.gender === 'male'
                      ? 'bg-orange-500/15 border-orange-500 text-orange-200'
                      : 'bg-[#14151a] border-white/10 text-zinc-400 hover:border-white/25'
                  }`}
                >
                  <span>Mwanaume</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, gender: 'female' })}
                  className={`min-h-[46px] rounded-xl border flex items-center justify-center gap-2 font-semibold text-sm transition-all cursor-pointer ${
                    formData.gender === 'female'
                      ? 'bg-orange-500/15 border-orange-500 text-orange-200'
                      : 'bg-[#14151a] border-white/10 text-zinc-400 hover:border-white/25'
                  }`}
                >
                  <span>Mwanamke</span>
                </button>
              </div>
            </div>

            {!user && (
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="Nenosiri"
                  className={`pl-10 pr-12 ${darkInputClass}`}
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Ficha nenosiri' : 'Onyesha nenosiri'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            )}

            <div
              onClick={() => document.getElementById('profilePhoto-input')?.click()}
              className={`border-2 border-dashed rounded-2xl p-4 text-center transition-all cursor-pointer group ${
                formData.photoURL
                  ? 'border-emerald-500/40 bg-emerald-500/10'
                  : 'border-white/15 bg-[#16171d] hover:border-orange-500/50'
              }`}
            >
              <input
                id="profilePhoto-input"
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && handleFileUpload('profilePhoto', e.target.files[0])}
              />
              {isUploading.profilePhoto ? (
                <div className="py-2">
                  <Loader2 className="w-7 h-7 animate-spin mx-auto mb-2 text-orange-400" />
                  <p className="text-xs font-semibold text-orange-300">Inapakia picha...</p>
                </div>
              ) : formData.photoURL ? (
                <div>
                  <img
                    src={formData.photoURL}
                    alt="Profile selfie"
                    className="w-16 h-16 rounded-full object-cover mx-auto mb-2 border-2 border-emerald-400"
                  />
                  <p className="text-xs font-bold text-emerald-400">Selfie Imepakiwa</p>
                  <p className="text-[11px] text-zinc-400 mt-0.5">Bofya kubadilisha</p>
                </div>
              ) : (
                <>
                  <Upload className="w-7 h-7 text-zinc-400 mx-auto mb-2 group-hover:text-orange-400" />
                  <p className="text-xs font-semibold text-zinc-300">Pakia Picha ya Selfie</p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">Picha ya uso iliyo wazi</p>
                </>
              )}
            </div>
          </motion.div>
        );

      case 2:
        return (
          <motion.div
            key="step2"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            className="space-y-4"
          >
            <h4 className="text-sm font-bold text-zinc-200 pb-2 border-b border-white/[0.08]">
              2. Taarifa za Chombo cha Usafiri
            </h4>
            <div className="grid grid-cols-1 gap-3.5">
              <Select
                value={formData.vehicleType}
                onValueChange={(val: string | null) =>
                  val && setFormData({ ...formData, vehicleType: val })
                }
              >
                <SelectTrigger className={darkInputClass}>
                  <SelectValue placeholder="Chagua Aina ya Chombo" />
                </SelectTrigger>
                <SelectContent className="bg-[#1b1c24] border-white/10 text-white">
                  <SelectItem value="bike">Pikipiki (Boda)</SelectItem>
                  <SelectItem value="bajaj">Bajaji</SelectItem>
                  <SelectItem value="mini">Gari / Taxi</SelectItem>
                  {config?.vehicles &&
                    Object.entries(config.vehicles).map(([id, v]: [string, any]) => {
                      if (id === 'bike' || id === 'bajaj' || id === 'mini') return null;
                      if (v.enabled === false) return null;
                      return (
                        <SelectItem key={id} value={id}>
                          {v.name} {v.image ? `(${v.image})` : ''}
                        </SelectItem>
                      );
                    })}
                  {driverType === 'delivery' && <SelectItem value="baskeli">Baskeli</SelectItem>}
                </SelectContent>
              </Select>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  placeholder="Aina / Brand (mf. Toyota)"
                  className={darkInputClass}
                  value={formData.vehicleBrand}
                  onChange={(e) => setFormData({ ...formData, vehicleBrand: e.target.value })}
                />
                <Input
                  placeholder="Model (mf. IST)"
                  className={darkInputClass}
                  value={formData.vehicleModel}
                  onChange={(e) => setFormData({ ...formData, vehicleModel: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  placeholder="Rangi"
                  className={darkInputClass}
                  value={formData.vehicleColor}
                  onChange={(e) => setFormData({ ...formData, vehicleColor: e.target.value })}
                />
                <Input
                  placeholder="Namba ya Usajili (Plate)"
                  className={`${darkInputClass} tabular-nums`}
                  value={formData.licensePlate}
                  onChange={(e) => setFormData({ ...formData, licensePlate: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Input
                  type="number"
                  placeholder="Mwaka (Hiari)"
                  className={darkInputClass}
                  value={formData.vehicleYear}
                  onChange={(e) => setFormData({ ...formData, vehicleYear: e.target.value })}
                />
                {driverType === 'delivery' && (
                  <Select
                    value={formData.carryingCapacity}
                    onValueChange={(val: string | null) =>
                      val && setFormData({ ...formData, carryingCapacity: val })
                    }
                  >
                    <SelectTrigger className={darkInputClass}>
                      <SelectValue placeholder="Uwezo wa Mzigo" />
                    </SelectTrigger>
                    <SelectContent className="bg-[#1b1c24] border-white/10 text-white">
                      <SelectItem value="small">Ndogo (Chakula / Nyaraka)</SelectItem>
                      <SelectItem value="medium">Kati (Maboksi)</SelectItem>
                      <SelectItem value="large">Kubwa (Mizigo)</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>
          </motion.div>
        );

      case 3:
        return (
          <motion.div
            key="step3"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            className="space-y-4"
          >
            <h4 className="text-sm font-bold text-zinc-200 pb-2 border-b border-white/[0.08]">
              3. Nyaraka &amp; Uthibitisho
            </h4>
            <div className="space-y-3">
              <div className="relative">
                <CreditCard className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input
                  placeholder="Namba ya Leseni ya Udereva"
                  className={`pl-10 ${darkInputClass} tabular-nums`}
                  value={formData.licenseNumber}
                  onChange={(e) => setFormData({ ...formData, licenseNumber: e.target.value })}
                />
              </div>
              <div className="relative">
                <Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input
                  placeholder="Tarehe ya Mwisho wa Leseni"
                  className={`pl-10 ${darkInputClass} tabular-nums`}
                  value={formData.licenseExpiry}
                  onChange={(e) => setFormData({ ...formData, licenseExpiry: e.target.value })}
                />
              </div>

              {driverType === 'taxi' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    placeholder="Namba ya LATRA"
                    className={`${darkInputClass} tabular-nums`}
                    value={formData.latraNumber}
                    onChange={(e) => setFormData({ ...formData, latraNumber: e.target.value })}
                  />
                  <Input
                    placeholder="Mwisho wa LATRA"
                    className={`${darkInputClass} tabular-nums`}
                    value={formData.latraExpiry}
                    onChange={(e) => setFormData({ ...formData, latraExpiry: e.target.value })}
                  />
                </div>
              )}

              <Input
                placeholder="Namba ya NIDA"
                className={`${darkInputClass} tabular-nums`}
                value={formData.nidaNumber}
                onChange={(e) => setFormData({ ...formData, nidaNumber: e.target.value })}
              />

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div
                  onClick={() => document.getElementById('licenseFront-input')?.click()}
                  className={`border border-dashed rounded-xl p-3 text-center text-xs font-semibold cursor-pointer transition-all flex flex-col justify-center items-center h-24 ${
                    formData.licenseFrontUrl
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-white/15 bg-[#14151a] text-zinc-300 hover:border-orange-500/50'
                  }`}
                >
                  <input
                    id="licenseFront-input"
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) =>
                      e.target.files?.[0] && handleFileUpload('licenseFront', e.target.files[0])
                    }
                  />
                  {isUploading.licenseFront ? (
                    <Loader2 className="w-5 h-5 animate-spin text-orange-400" />
                  ) : formData.licenseFrontUrl ? (
                    <>
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 mb-1" />
                      <span>Leseni Mbele ✓</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4 mb-1.5 text-zinc-400" />
                      <span>Leseni Mbele</span>
                    </>
                  )}
                </div>

                <div
                  onClick={() => document.getElementById('licenseBack-input')?.click()}
                  className={`border border-dashed rounded-2xl p-3 text-center text-xs font-semibold cursor-pointer transition-all flex flex-col justify-center items-center h-24 ${
                    formData.licenseBackUrl
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-white/15 bg-[#16171d] text-zinc-300 hover:border-orange-500/50'
                  }`}
                >
                  <input
                    id="licenseBack-input"
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) =>
                      e.target.files?.[0] && handleFileUpload('licenseBack', e.target.files[0])
                    }
                  />
                  {isUploading.licenseBack ? (
                    <Loader2 className="w-5 h-5 animate-spin text-orange-400" />
                  ) : formData.licenseBackUrl ? (
                    <>
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 mb-1" />
                      <span>Leseni Nyuma ✓</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4 mb-1.5 text-zinc-400" />
                      <span>Leseni Nyuma</span>
                    </>
                  )}
                </div>

                <div
                  onClick={() => document.getElementById('nida-input')?.click()}
                  className={`border border-dashed rounded-2xl p-3 text-center text-xs font-semibold cursor-pointer transition-all flex flex-col justify-center items-center h-24 ${
                    formData.nidaUrl
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-white/15 bg-[#16171d] text-zinc-300 hover:border-orange-500/50'
                  }`}
                >
                  <input
                    id="nida-input"
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handleFileUpload('nida', e.target.files[0])}
                  />
                  {isUploading.nida ? (
                    <Loader2 className="w-5 h-5 animate-spin text-orange-400" />
                  ) : formData.nidaUrl ? (
                    <>
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 mb-1" />
                      <span>NIDA / Kitambulisho ✓</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4 mb-1.5 text-zinc-400" />
                      <span>Pakia NIDA</span>
                    </>
                  )}
                </div>

                {driverType === 'taxi' && (
                  <div
                    onClick={() => document.getElementById('latra-input')?.click()}
                    className={`border border-dashed rounded-2xl p-3 text-center text-xs font-semibold cursor-pointer transition-all flex flex-col justify-center items-center h-24 ${
                      formData.latraUrl
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                        : 'border-white/15 bg-[#16171d] text-zinc-300 hover:border-orange-500/50'
                    }`}
                  >
                    <input
                      id="latra-input"
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        e.target.files?.[0] && handleFileUpload('latra', e.target.files[0])
                      }
                    />
                    {isUploading.latra ? (
                      <Loader2 className="w-5 h-5 animate-spin text-orange-400" />
                    ) : formData.latraUrl ? (
                      <>
                        <CheckCircle2 className="w-5 h-5 text-emerald-400 mb-1" />
                        <span>LATRA ✓</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4 mb-1.5 text-zinc-400" />
                        <span>Pakia LATRA</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        );

      case 4:
        return (
          <motion.div
            key="step4"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            className="space-y-4"
          >
            <h4 className="text-sm font-bold text-zinc-200 pb-2 border-b border-white/[0.08]">
              4. Malipo &amp; Eneo la Kazi
            </h4>

            <div className="space-y-3">
              <Input
                placeholder="Mkoa / Mji"
                className={darkInputClass}
                value={formData.city}
                onChange={(e) => setFormData({ ...formData, city: e.target.value })}
              />
              <Input
                placeholder="Eneo unalopenda kufanya kazi"
                className={darkInputClass}
                value={formData.preferredWorkArea}
                onChange={(e) => setFormData({ ...formData, preferredWorkArea: e.target.value })}
              />

              <Select
                value={formData.availability}
                onValueChange={(val: string | null) =>
                  val && setFormData({ ...formData, availability: val })
                }
              >
                <SelectTrigger className={darkInputClass}>
                  <SelectValue placeholder="Upatikanaji" />
                </SelectTrigger>
                <SelectContent className="bg-[#1b1c24] border-white/10 text-white">
                  <SelectItem value="full-time">Muda Wote (Full-time)</SelectItem>
                  <SelectItem value="part-time">Muda wa Ziada (Part-time)</SelectItem>
                </SelectContent>
              </Select>

              <div className="relative">
                <Wallet className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input
                  placeholder="Namba ya Kupokea Malipo (Mobile Money)"
                  className={`pl-10 ${darkInputClass} tabular-nums`}
                  value={formData.mobileMoneyNumber}
                  onChange={(e) => setFormData({ ...formData, mobileMoneyNumber: e.target.value })}
                />
              </div>

              <label
                htmlFor="terms"
                className="flex items-start gap-3 py-3 border-t border-white/[0.08] cursor-pointer"
              >
                <input
                  type="checkbox"
                  id="terms"
                  className="w-5 h-5 mt-0.5 rounded border-white/20 bg-[#14151a] accent-[#ff5a00] cursor-pointer shrink-0"
                  checked={formData.commissionAccepted}
                  onChange={(e) =>
                    setFormData({ ...formData, commissionAccepted: e.target.checked })
                  }
                />
                <span className="text-xs font-medium text-zinc-200 leading-relaxed">
                  Nakubali kulipa kamisheni na kufuata masharti ya madereva wa Papo Hapo.
                </span>
              </label>
            </div>
          </motion.div>
        );

      default:
        return null;
    }
  };

  return (
    <AuthLayout
      wide
      accent="orange"
      title={
        step === 0
          ? 'Kuwa Dereva wa Papo Hapo'
          : driverType === 'taxi'
          ? 'Usajili wa Dereva Taxi'
          : 'Usajili wa Delivery'
      }
      subtitle={
        step === 0
          ? 'Fanya kazi kwa uhuru wako na upate kipato cha uhakika kila siku.'
          : `Hatua ya ${step} kati ya 4 kukamilisha usajili wako.`
      }
      topLink={{ to: '/login', label: 'Ingia' }}
      highlights={[
        {
          icon: <Car className="w-4 h-4 text-orange-400" />,
          title: 'Maombi ya Karibu Nawe',
          desc: 'Pokea safari na oda za vifurushi kutoka kwa wateja walio karibu.',
          iconBg: 'bg-orange-500/15 border-orange-500/25',
        },
        {
          icon: <Wallet className="w-4 h-4 text-amber-400" />,
          title: 'Malipo ya Haraka',
          desc: 'Mapato yako yanahesabiwa wazi na kutumwa kwenye namba yako.',
          iconBg: 'bg-amber-500/15 border-amber-500/25',
        },
        {
          icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
          title: 'Uthibitisho wa Usalama',
          desc: 'Nyaraka zako zinahakikiwa ili kujenga imani kwa abiria wote.',
          iconBg: 'bg-emerald-500/15 border-emerald-500/25',
        },
      ]}
    >
      <div>
        {step > 0 && (
          <div className="flex items-center justify-between mb-6 gap-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center flex-1 last:flex-none">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold transition-all shrink-0 ${
                    step >= i
                      ? 'bg-[#ff5a00] text-white shadow-md shadow-orange-600/30'
                      : 'bg-[#16171d] border border-white/10 text-zinc-500'
                  }`}
                >
                  {i}
                </div>
                {i < 4 && (
                  <div
                    className={`flex-1 h-1 mx-2 rounded-full ${
                      step > i ? 'bg-[#ff5a00]' : 'bg-white/10'
                    }`}
                  />
                )}
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <AnimatePresence mode="wait">
            {step === 0 ? renderTypeSelection() : renderSteps()}
          </AnimatePresence>

          {step > 0 && (
            <div className="flex gap-2.5 pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep((prev) => prev - 1)}
                className="flex-1 h-12 rounded-xl bg-[#14151a] border border-white/10 text-zinc-200 hover:bg-[#1e2029] hover:text-white font-semibold whitespace-nowrap cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4 mr-1 shrink-0" />
                <span>Rudi</span>
              </Button>
              <Button
                type="submit"
                disabled={loading}
                className="flex-[2] h-12 bg-gradient-to-r from-[#ff5a00] to-[#ff7b00] hover:from-[#ff6814] hover:to-[#ff8a1c] text-white rounded-xl text-sm font-bold shadow-lg shadow-orange-600/25 whitespace-nowrap cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (driverType === 'taxi' && step === 4) ||
                  (driverType === 'delivery' && step === 4) ? (
                  'Kamilisha Usajili'
                ) : (
                  'Endelea'
                )}
              </Button>
            </div>
          )}
        </form>

        <p className="text-center text-xs text-zinc-400 mt-6 pt-4 border-t border-white/[0.08]">
          Tayari una akaunti?{' '}
          <Link to="/login" className="text-orange-400 font-semibold hover:underline">
            Ingia hapa
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}

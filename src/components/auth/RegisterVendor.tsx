import React, { useState, useEffect } from 'react';
import AuthLayout from './AuthLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  User,
  Store,
  Mail,
  Phone,
  Lock,
  Loader2,
  MapPin,
  Info,
  FileText,
  CheckCircle2,
  ChevronLeft,
  Wifi,
  Car,
  Waves,
  Utensils,
  Beer,
  Dumbbell,
  Users,
  Plane,
  Wind,
  Shirt,
  Bell,
  Umbrella,
  Star,
  Upload,
  Eye,
  EyeOff,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { useAuth } from '../../AuthContext';
import { useLanguage } from '../../LanguageContext';
import { useBusinessConfig } from '../../BusinessConfigContext';
import { isVendorSignupAllowed, resolveVendorModeState } from '../../lib/vendorMode';
import { toast } from 'sonner';
import { motion } from 'motion/react';
import { storageService } from '../../services/storageService';

const AMENITIES_OPTIONS = [
  { id: 'wifi', label: 'Free WiFi', icon: Wifi },
  { id: 'parking', label: 'Parking', icon: Car },
  { id: 'pool', label: 'Swimming Pool', icon: Waves },
  { id: 'restaurant', label: 'Restaurant', icon: Utensils },
  { id: 'bar', label: 'Bar', icon: Beer },
  { id: 'gym', label: 'Gym', icon: Dumbbell },
  { id: 'conference', label: 'Conference Hall', icon: Users },
  { id: 'shuttle', label: 'Airport Pickup', icon: Plane },
  { id: 'ac', label: 'Air Conditioning', icon: Wind },
  { id: 'laundry', label: 'Laundry Service', icon: Shirt },
  { id: 'room_service', label: 'Room Service', icon: Bell },
  { id: 'security', label: 'Security 24/7', icon: Lock },
  { id: 'beach', label: 'Beach Access', icon: Umbrella },
];

const darkInputClass =
  'h-12 bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 rounded-xl';

export default function RegisterVendor() {
  const { t } = useLanguage();
  const { signUp, user, loading: authLoading } = useAuth();
  const { config } = useBusinessConfig();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [step, setStep] = useState(1);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [categoryMaintenanceError, setCategoryMaintenanceError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && user) {
      navigate('/');
    }
  }, [user, authLoading, navigate]);

  const [formData, setFormData] = useState({
    ownerName: '',
    gender: 'male' as 'male' | 'female',
    businessName: '',
    category: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
    agreed: false,

    // Hotel Specific Fields
    hotelCategory: 'Hotel',
    hotelDescription: '',
    hotelLogoUrl: '',
    bannerUrl: '',
    galleryPhotos: [] as string[],
    whatsAppNumber: '',
    website: '',
    country: 'Tanzania',
    city: '',
    fullAddress: '',
    location: { lat: -6.7924, lng: 39.2083 },
    amenities: [] as string[],
    openingHours: 'Open 24 Hours',
    numberOfRooms: 0,
    roomPricing: {
      single: 0,
      double: 0,
      vip: 0,
    },
    ownerFirstName: '',
    ownerLastName: '',
    ownerPhone: '',
    ownerWhatsApp: '',
    nationalId: '',
    tinNumber: '',
    licenseUrl: '',
    taxCertUrl: '',
    verificationDocs: [] as string[],
    confirmCorrect: false,
    agreeTerms: false,
    agreeVerification: false,
  });

  const [isUploading, setIsUploading] = useState({
    license: false,
    taxCert: false,
  });

  if (config?.maintenanceMode || config?.vendorSelfRegistration === false) {
    const isMaintenance = !!config?.maintenanceMode;
    return (
      <AuthLayout accent="orange" title="Sajili Biashara" subtitle="Kuwa Muuzaji kwenye Papo Hapo">
        <div className="text-center py-8 px-4 bg-[#18191e] border border-amber-500/25 rounded-2xl space-y-4">
          <div className="w-14 h-14 bg-amber-500/15 border border-amber-500/30 rounded-2xl flex items-center justify-center text-amber-400 mx-auto">
            <Info className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold text-white">
            {isMaintenance ? 'Mfumo upo kwenye Matengenezo' : 'Usajili Umefungwa'}
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            {isMaintenance
              ? 'Usajili wa wauzaji wapya umesitishwa kwa sasa kwa ajili ya maboresho ya mfumo wetu. Tafadhali jaribu tena baadaye.'
              : 'Usajili wa wauzaji wapya umefungwa na msimamizi kwa sasa. Tafadhali wasiliana na huduma kwa wateja.'}
          </p>
          <div className="pt-2">
            <Link to="/login" className="block">
              <Button className="w-full h-12 bg-[#ff5a00] hover:bg-[#ff6814] text-white rounded-2xl text-sm font-bold">
                Rudi Kwenye Login
              </Button>
            </Link>
          </div>
        </div>
      </AuthLayout>
    );
  }

  const handleFileUpload = async (type: 'license' | 'taxCert', file: File) => {
    setIsUploading((prev) => ({ ...prev, [type]: true }));
    try {
      const uniqueName = `${Date.now()}_${file.name}`;
      const path = `vendors/pending/${user?.uid || 'temp_vendor'}/${type}_${uniqueName}`;
      const url = await storageService.uploadFile('vendors', path, file);

      setFormData((prev) => ({
        ...prev,
        [type === 'license' ? 'licenseUrl' : 'taxCertUrl']: url,
      }));

      toast.success(
        `${type === 'license' ? 'Leseni ya Biashara' : 'Cheti cha Kodi'} imepakiwa kikamilifu!`
      );
    } catch (err: any) {
      console.error(err);
      toast.error(`Imeshindwa kupakia: ${err.message}`);
    } finally {
      setIsUploading((prev) => ({ ...prev, [type]: false }));
    }
  };

  const handleCategoryChange = (val: string) => {
    const categoryToServiceId: Record<string, string> = {
      hotel: 'hoteli',
      restaurant: 'chakula',
      grocery: 'sokoni',
      pharmacy: 'dawa',
      ecommerce: 'maduka',
      salon: 'saluni',
      bus_ticket: 'bus_ticket',
      car_rental: 'car_rental',
      car_sale: 'car_sale',
    };
    const serviceId = categoryToServiceId[val] || val;
    const sState = config?.services?.[serviceId];
    if (sState?.maintenance === true) {
      const msg =
        sState.message ||
        'Huduma hii ipo kwenye matengenezo kwa sasa. Huwezi kujisajili kama muuzaji wa kundi hili kwa sasa.';
      setCategoryMaintenanceError(msg);
      setSelectedCategory(val);
      setFormData((prev) => ({ ...prev, category: val }));
      toast.error(msg, { duration: 6000 });
    } else {
      setCategoryMaintenanceError(null);
      setSelectedCategory(val);
      setFormData((prev) => ({ ...prev, category: val }));
    }
  };

  const nextStep = () => setStep((s) => s + 1);
  const prevStep = () => setStep((s) => s - 1);

  const toggleAmenity = (id: string) => {
    setFormData((prev) => ({
      ...prev,
      amenities: prev.amenities.includes(id)
        ? prev.amenities.filter((a) => a !== id)
        : [...prev.amenities, id],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (categoryMaintenanceError) {
      toast.error(`Huwezi kujisajili: ${categoryMaintenanceError}`);
      return;
    }

    if (selectedCategory === 'hotel') {
      if (step < 6) {
        nextStep();
        return;
      }
    }

    if (!formData.agreed && selectedCategory !== 'hotel') {
      toast.error('Tafadhali kubali masharti na vigezo.');
      return;
    }

    if (selectedCategory === 'hotel' && (!formData.confirmCorrect || !formData.agreeTerms)) {
      toast.error('Tafadhali thibitisha taarifa zako na ukubali masharti.');
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      toast.error(t('passwords_dont_match'));
      return;
    }

    setLoading(true);
    try {
      const extraData: any = {
        fullName:
          selectedCategory === 'hotel'
            ? `${formData.ownerFirstName} ${formData.ownerLastName}`
            : formData.ownerName,
        businessName: formData.businessName,
        category: formData.category,
        phoneNumber:
          selectedCategory === 'hotel' && formData.ownerPhone
            ? formData.ownerPhone
            : formData.phone,
        whatsappNumber:
          selectedCategory === 'hotel' && (formData.whatsAppNumber || formData.ownerWhatsApp)
            ? formData.whatsAppNumber || formData.ownerWhatsApp
            : formData.whatsAppNumber || formData.phone,
        status: 'pending',
        tin: formData.tinNumber,
        address: formData.fullAddress,
        description: formData.hotelDescription,
      };

      if (selectedCategory === 'hotel') {
        extraData.hotelCategory = formData.hotelCategory;
        extraData.description = formData.hotelDescription;
        extraData.logoUrl = formData.hotelLogoUrl;
        extraData.bannerUrl = formData.bannerUrl;
        extraData.galleryPhotos = formData.galleryPhotos;
        extraData.socialLinks = {
          whatsapp: formData.whatsAppNumber,
          website: formData.website,
        };
        extraData.country = formData.country;
        extraData.city = formData.city;
        extraData.address = formData.fullAddress;
        extraData.location = formData.location;
        extraData.amenities = formData.amenities;
        extraData.operatingHours = formData.openingHours;
        extraData.numberOfRooms = formData.numberOfRooms;
        extraData.roomPricing = formData.roomPricing;
        extraData.ownerInfo = {
          firstName: formData.ownerFirstName,
          lastName: formData.ownerLastName,
          phone: formData.ownerPhone || formData.phone,
          whatsapp: formData.ownerWhatsApp,
          email: formData.email,
          nationalId: formData.nationalId,
        };
        extraData.businessDocs = {
          tinNumber: formData.tinNumber,
          licenseUrl: formData.licenseUrl,
          taxCertUrl: formData.taxCertUrl,
          verificationDocs: formData.verificationDocs,
        };
        extraData.hotelStatus = 'Available';
      }

      await signUp(formData.email.trim(), formData.password, 'vendor', extraData);

      toast.success(t('registration_submitted'));
      navigate('/');
    } catch (error: any) {
      console.error('Registration error:', error);
      toast.error(error.message || t('signup_failed'));
    } finally {
      setLoading(false);
    }
  };

  const renderHotelForm = () => {
    switch (step) {
      case 1:
        return (
          <motion.div initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
            <h3 className="text-sm font-bold text-orange-300 pb-2 border-b border-white/[0.08]">
              Sehemu 1: Taarifa za Hoteli
            </h3>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 block">Jina la Hoteli *</label>
              <Input
                required
                value={formData.businessName}
                onChange={(e) => setFormData({ ...formData, businessName: e.target.value })}
                placeholder="Jina la Hoteli"
                className={darkInputClass}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 block">Aina ya Malazi *</label>
              <Select
                value={formData.hotelCategory}
                onValueChange={(val: any) => setFormData({ ...formData, hotelCategory: val })}
              >
                <SelectTrigger className={darkInputClass}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-[#1b1c24] border-white/10 text-white">
                  {['Hotel', 'Lodge', 'Guest House', 'Resort', 'Apartment', 'Hostel', 'Villa'].map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 block">Maelezo *</label>
              <Textarea
                required
                value={formData.hotelDescription}
                onChange={(e) => setFormData({ ...formData, hotelDescription: e.target.value })}
                placeholder="Elezea hoteli na huduma zinazopatikana..."
                className="bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 rounded-xl min-h-[100px] focus-visible:border-orange-500 focus-visible:ring-orange-500/20"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300 block">Logo (URL)</label>
                <Input
                  value={formData.hotelLogoUrl}
                  onChange={(e) => setFormData({ ...formData, hotelLogoUrl: e.target.value })}
                  placeholder="Link ya Logo"
                  className={darkInputClass}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300 block">Banner (URL)</label>
                <Input
                  value={formData.bannerUrl}
                  onChange={(e) => setFormData({ ...formData, bannerUrl: e.target.value })}
                  placeholder="Link ya Banner"
                  className={darkInputClass}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300 block">Simu *</label>
                <Input
                  required
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="Namba ya simu"
                  className={`${darkInputClass} tabular-nums`}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300 block">WhatsApp</label>
                <Input
                  value={formData.whatsAppNumber}
                  onChange={(e) => setFormData({ ...formData, whatsAppNumber: e.target.value })}
                  placeholder="Namba ya WhatsApp"
                  className={`${darkInputClass} tabular-nums`}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 block">Mahali kwenye Ramani *</label>
              <div className="flex gap-2">
                <div className="relative flex-1 min-w-0">
                  <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                  <Input
                    readOnly
                    value={`${formData.location.lat.toFixed(4)}, ${formData.location.lng.toFixed(4)}`}
                    className={`pl-10 ${darkInputClass} w-full tabular-nums`}
                  />
                </div>
                <Button
                  type="button"
                  onClick={() => {
                    if (!navigator.geolocation) {
                      toast.error('Geolocation haipatikani.');
                      return;
                    }
                    navigator.geolocation.getCurrentPosition(
                      (pos) => {
                        setFormData((prev) => ({
                          ...prev,
                          location: { lat: pos.coords.latitude, lng: pos.coords.longitude },
                        }));
                        toast.success('Mahali pamepatikana!');
                      },
                      (err) => {
                        toast.error('Imeshindwa kupata mahali: ' + err.message);
                      }
                    );
                  }}
                  className="h-12 px-3.5 bg-[#ff5a00] hover:bg-[#ff6814] text-white rounded-xl font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MapPin className="w-4 h-4 mr-1 shrink-0" /> Weka Alama
                </Button>
              </div>
            </div>
          </motion.div>
        );

      case 2:
        return (
          <motion.div initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
            <h3 className="text-sm font-bold text-orange-300 pb-2 border-b border-white/[0.08] flex items-center gap-2">
              <Star className="w-4 h-4 shrink-0" /> Sehemu 2: Huduma &amp; Vyumba
            </h3>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-zinc-300 block">Huduma Zinazopatikana</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {AMENITIES_OPTIONS.map((amenity) => {
                  const selected = formData.amenities.includes(amenity.id);
                  return (
                    <button
                      key={amenity.id}
                      type="button"
                      onClick={() => toggleAmenity(amenity.id)}
                      className={`min-h-[42px] flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
                        selected
                          ? 'bg-orange-500/20 text-orange-200 border-orange-500'
                          : 'bg-[#14151a] text-zinc-400 border-white/10 hover:border-white/25'
                      }`}
                    >
                      <amenity.icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{amenity.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300 block">Idadi ya Vyumba</label>
                <Input
                  type="number"
                  value={formData.numberOfRooms || 0}
                  onChange={(e) =>
                    setFormData({ ...formData, numberOfRooms: parseInt(e.target.value) || 0 })
                  }
                  className={`${darkInputClass} tabular-nums`}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300 block">Saa za Kazi</label>
                <Input
                  value={formData.openingHours}
                  onChange={(e) => setFormData({ ...formData, openingHours: e.target.value })}
                  className={darkInputClass}
                />
              </div>
            </div>

            <div className="space-y-2.5 pt-3 border-t border-white/[0.08]">
              <label className="text-xs font-semibold text-zinc-300 block">Bei za Vyumba (TZS)</label>
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-zinc-400">Single</span>
                  <Input
                    type="number"
                    value={formData.roomPricing.single || 0}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        roomPricing: {
                          ...formData.roomPricing,
                          single: parseInt(e.target.value) || 0,
                        },
                      })
                    }
                    className="h-11 border border-white/10 bg-[#14151a] text-white rounded-xl tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-zinc-400">Double</span>
                  <Input
                    type="number"
                    value={formData.roomPricing.double || 0}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        roomPricing: {
                          ...formData.roomPricing,
                          double: parseInt(e.target.value) || 0,
                        },
                      })
                    }
                    className="h-11 border border-white/10 bg-[#14151a] text-white rounded-xl tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-zinc-400">VIP</span>
                  <Input
                    type="number"
                    value={formData.roomPricing.vip || 0}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        roomPricing: {
                          ...formData.roomPricing,
                          vip: parseInt(e.target.value) || 0,
                        },
                      })
                    }
                    className="h-11 border border-white/10 bg-[#14151a] text-white rounded-xl tabular-nums"
                  />
                </div>
              </div>
            </div>
          </motion.div>
        );

      case 3:
        return (
          <motion.div initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
            <h3 className="text-sm font-bold text-orange-300 pb-2 border-b border-white/[0.08] flex items-center gap-2">
              <User className="w-4 h-4 shrink-0" /> Sehemu 3: Taarifa za Mmiliki
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300 block">Jina la Kwanza *</label>
                <Input
                  required
                  value={formData.ownerFirstName}
                  onChange={(e) => setFormData({ ...formData, ownerFirstName: e.target.value })}
                  className={darkInputClass}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300 block">Jina la Mwisho *</label>
                <Input
                  required
                  value={formData.ownerLastName}
                  onChange={(e) => setFormData({ ...formData, ownerLastName: e.target.value })}
                  className={darkInputClass}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 block">Simu ya Mmiliki *</label>
              <div className="relative">
                <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input
                  required
                  type="tel"
                  value={formData.ownerPhone}
                  onChange={(e) => setFormData({ ...formData, ownerPhone: e.target.value })}
                  className={`pl-10 ${darkInputClass} tabular-nums`}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 block">WhatsApp ya Mmiliki</label>
              <div className="relative">
                <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input
                  value={formData.ownerWhatsApp}
                  onChange={(e) => setFormData({ ...formData, ownerWhatsApp: e.target.value })}
                  placeholder="WhatsApp"
                  className={`pl-10 ${darkInputClass} tabular-nums`}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 block">Namba ya NIDA</label>
              <Input
                value={formData.nationalId}
                onChange={(e) => setFormData({ ...formData, nationalId: e.target.value })}
                placeholder="Namba ya Kitambulisho"
                className={`${darkInputClass} tabular-nums`}
              />
            </div>
          </motion.div>
        );

      case 4:
        return (
          <motion.div initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
            <h3 className="text-sm font-bold text-orange-300 pb-2 border-b border-white/[0.08] flex items-center gap-2">
              <FileText className="w-4 h-4 shrink-0" /> Sehemu 4: Nyaraka za Biashara
            </h3>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 block">Namba ya TIN *</label>
              <Input
                required
                value={formData.tinNumber}
                onChange={(e) => setFormData({ ...formData, tinNumber: e.target.value })}
                className={`${darkInputClass} tabular-nums`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div className="space-y-2">
                <label className="text-xs font-semibold text-zinc-300 block">Leseni ya Biashara *</label>
                <div
                  onClick={() => document.getElementById('license-vendor-input')?.click()}
                  className={`border-2 border-dashed rounded-2xl p-4 text-center text-xs font-semibold cursor-pointer transition-all flex flex-col justify-center items-center h-28 ${
                    formData.licenseUrl
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-white/15 bg-[#16171d] text-zinc-300 hover:border-orange-500/50'
                  }`}
                >
                  <input
                    id="license-vendor-input"
                    type="file"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handleFileUpload('license', e.target.files[0])}
                  />
                  {isUploading.license ? (
                    <div className="flex flex-col items-center">
                      <Loader2 className="w-6 h-6 animate-spin text-orange-400 mb-1" />
                      <span className="text-[11px] text-orange-300">Inapakia...</span>
                    </div>
                  ) : formData.licenseUrl ? (
                    <div className="flex flex-col items-center">
                      <CheckCircle2 className="w-6 h-6 text-emerald-400 mb-1" />
                      <span className="text-emerald-300 text-xs font-bold">Leseni Imepakiwa ✓</span>
                      <span className="text-[11px] text-zinc-400 mt-1">Gusa kubadilisha</span>
                    </div>
                  ) : (
                    <>
                      <Upload className="w-6 h-6 text-zinc-400 mb-1.5" />
                      <span>Pakia Leseni ya Biashara</span>
                    </>
                  )}
                </div>
                {formData.licenseUrl && (
                  <Input
                    value={formData.licenseUrl}
                    onChange={(e) => setFormData({ ...formData, licenseUrl: e.target.value })}
                    placeholder="Au weka Link (URL)"
                    className="h-10 bg-[#16171d] border border-white/10 text-white rounded-xl text-xs"
                  />
                )}
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-zinc-300 block">
                  Cheti cha Kodi (Hiari)
                </label>
                <div
                  onClick={() => document.getElementById('taxCert-vendor-input')?.click()}
                  className={`border-2 border-dashed rounded-2xl p-4 text-center text-xs font-semibold cursor-pointer transition-all flex flex-col justify-center items-center h-28 ${
                    formData.taxCertUrl
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-white/15 bg-[#16171d] text-zinc-300 hover:border-orange-500/50'
                  }`}
                >
                  <input
                    id="taxCert-vendor-input"
                    type="file"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handleFileUpload('taxCert', e.target.files[0])}
                  />
                  {isUploading.taxCert ? (
                    <div className="flex flex-col items-center">
                      <Loader2 className="w-6 h-6 animate-spin text-orange-400 mb-1" />
                      <span className="text-[11px] text-orange-300">Inapakia...</span>
                    </div>
                  ) : formData.taxCertUrl ? (
                    <div className="flex flex-col items-center">
                      <CheckCircle2 className="w-6 h-6 text-emerald-400 mb-1" />
                      <span className="text-emerald-300 text-xs font-bold">Cheti Kimepakiwa ✓</span>
                      <span className="text-[11px] text-zinc-400 mt-1">Gusa kubadilisha</span>
                    </div>
                  ) : (
                    <>
                      <Upload className="w-6 h-6 text-zinc-400 mb-1.5" />
                      <span>Pakia Cheti cha Tax (TIN)</span>
                    </>
                  )}
                </div>
                {formData.taxCertUrl && (
                  <Input
                    value={formData.taxCertUrl}
                    onChange={(e) => setFormData({ ...formData, taxCertUrl: e.target.value })}
                    placeholder="Au weka Link (URL)"
                    className="h-10 bg-[#16171d] border border-white/10 text-white rounded-xl text-xs"
                  />
                )}
              </div>
            </div>
          </motion.div>
        );

      case 5:
        return (
          <motion.div initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
            <h3 className="text-sm font-bold text-orange-300 pb-2 border-b border-white/[0.08] flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" /> Sehemu 5: Usalama wa Akaunti
            </h3>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="email"
                required
                placeholder="Barua Pepe ya Akaunti"
                className={`pl-10 ${darkInputClass}`}
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              />
            </div>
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
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="Thibitisha Nenosiri"
                className={`pl-10 ${darkInputClass}`}
                value={formData.confirmPassword}
                onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
              />
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed pt-1">
              Kidokezo: Tumia angalau herufi 8, namba na alama kwa usalama imara.
            </p>
          </motion.div>
        );

      case 6:
        return (
          <motion.div initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
            <h3 className="text-sm font-bold text-orange-300 pb-2 border-b border-white/[0.08] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" /> Sehemu 6: Uthibitisho &amp; Masharti
            </h3>

            <div className="divide-y divide-white/[0.08]">
              <div className="flex items-start space-x-3 py-3.5">
                <Checkbox
                  id="confirm-correct"
                  checked={formData.confirmCorrect}
                  onCheckedChange={(val) => setFormData({ ...formData, confirmCorrect: !!val })}
                  className="mt-0.5 border-white/30 data-[state=checked]:bg-[#ff5a00] data-[state=checked]:border-[#ff5a00]"
                />
                <label htmlFor="confirm-correct" className="text-xs font-medium text-zinc-200 leading-relaxed cursor-pointer">
                  Nathibitisha kuwa taarifa zote nilizojaza ni sahihi na za kweli.
                </label>
              </div>
              <div className="flex items-start space-x-3 py-3.5">
                <Checkbox
                  id="agree-terms"
                  checked={formData.agreeTerms}
                  onCheckedChange={(val) => setFormData({ ...formData, agreeTerms: !!val })}
                  className="mt-0.5 border-white/30 data-[state=checked]:bg-[#ff5a00] data-[state=checked]:border-[#ff5a00]"
                />
                <label htmlFor="agree-terms" className="text-xs font-medium text-zinc-200 leading-relaxed cursor-pointer">
                  Nakubaliana na Vigezo na Masharti ya washirika wa Papo Hapo.
                </label>
              </div>
              <div className="flex items-start space-x-3 py-3.5">
                <Checkbox
                  id="agree-verify"
                  checked={formData.agreeVerification}
                  onCheckedChange={(val) => setFormData({ ...formData, agreeVerification: !!val })}
                  className="mt-0.5 border-white/30 data-[state=checked]:bg-[#ff5a00] data-[state=checked]:border-[#ff5a00]"
                />
                <label htmlFor="agree-verify" className="text-xs font-medium text-zinc-200 leading-relaxed cursor-pointer">
                  Nakubali uhakiki wa hoteli ufanywe na msimamizi kabla ya kuonekana hewani.
                </label>
              </div>
            </div>
          </motion.div>
        );

      default:
        return null;
    }
  };

  const vendorModeState = resolveVendorModeState(config);
  if (!isVendorSignupAllowed(config)) {
    return (
      <AuthLayout
        accent="orange"
        title="Usajili wa Wauzaji Umesitishwa"
        subtitle={
          vendorModeState.isSingleVendor
            ? 'Mfumo kwa sasa unafanya kazi kama Duka Moja (Single Vendor). Usajili wa maduka mengine utafunguliwa tukirudi kwenye Hybrid au Multi-Vendor.'
            : vendorModeState.isHybrid
            ? 'Usajili wa washirika wapya kwenye hali ya Hybrid umesitishwa kwa muda na msimamizi.'
            : 'Usajili wa wauzaji wapya umesitishwa kwa muda na msimamizi.'
        }
        topLink={{ to: '/login', label: 'Ingia' }}
      >
        <div className="space-y-4 text-center py-4">
          <p className="text-sm text-zinc-300 leading-relaxed">
            Unaweza kuendelea kufungua akaunti ya mteja ili kuagiza bidhaa na huduma za Papo Hapo, au wasiliana nasi kama ungependa kuorodheshwa baadaye.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <Link
              to="/register/customer"
              className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-sm font-semibold transition-colors"
            >
              Fungua Akaunti ya Mteja
            </Link>
            <Link
              to="/register"
              className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold transition-colors"
            >
              Rudi Nyuma
            </Link>
          </div>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      wide
      accent="orange"
      title={selectedCategory === 'hotel' ? 'Usajili wa Hoteli' : 'Kuwa Muuzaji'}
      subtitle={
        selectedCategory === 'hotel'
          ? `Hatua ya ${step} kati ya 6 ya usajili wa hoteli`
          : 'Sajili duka, mgahawa, dawa, tiketi au biashara yako kwenye Papo Hapo.'
      }
      topLink={{ to: '/login', label: 'Ingia' }}
      highlights={[
        {
          icon: <Store className="w-4 h-4 text-orange-400" />,
          title: 'Fikia Wateja Zaidi',
          desc: 'Tangaza bidhaa, vyakula au vyumba vyako kwa maelfu ya watumiaji.',
          iconBg: 'bg-orange-500/15 border-orange-500/25',
        },
        {
          icon: <Phone className="w-4 h-4 text-emerald-400" />,
          title: 'Oda Kupitia App & WhatsApp',
          desc: 'Pokea maagizo ya wateja na uyasimamie kutoka kwenye dashibodi moja.',
          iconBg: 'bg-emerald-500/15 border-emerald-500/25',
        },
        {
          icon: <ShieldCheck className="w-4 h-4 text-cyan-400" />,
          title: 'Uthibitisho wa Haraka',
          desc: 'Biashara zilizohakikiwa hupata alama ya kuaminika na wateja.',
          iconBg: 'bg-cyan-500/15 border-cyan-500/25',
        },
      ]}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-300 block">
            Aina ya Biashara <span className="text-rose-400">*</span>
          </label>
          <Select required onValueChange={(val: string | null) => val && handleCategoryChange(val)}>
            <SelectTrigger className={darkInputClass}>
              <SelectValue placeholder="Chagua aina ya biashara" />
            </SelectTrigger>
            <SelectContent className="bg-[#1b1c24] border-white/10 text-white">
              <SelectItem value="hotel">Hoteli &amp; Malazi (Fomu Maalum)</SelectItem>
              <SelectItem value="restaurant">Mgahawa / Chakula na Vinywaji</SelectItem>
              <SelectItem value="grocery">Soko / Mahitaji ya Nyumbani</SelectItem>
              <SelectItem value="pharmacy">Duka la Dawa / Afya</SelectItem>
              <SelectItem value="ecommerce">Maduka &amp; Bidhaa Mtandaoni</SelectItem>
              <SelectItem value="salon">Saluni / Kinyozi na Urembo</SelectItem>
              <SelectItem value="bus_ticket">Tiketi za Mabasi</SelectItem>
              <SelectItem value="car_rental">Kukodisha Magari</SelectItem>
              <SelectItem value="car_sale">Kuuza Magari</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {categoryMaintenanceError && (
          <div className="bg-rose-500/10 text-rose-200 border border-rose-500/30 p-4 rounded-2xl space-y-1.5">
            <p className="text-xs font-bold text-rose-300">Huduma ipo kwenye matengenezo</p>
            <p className="text-xs leading-relaxed">{categoryMaintenanceError}</p>
            <p className="text-[11px] text-rose-300/80">
              Usajili kwa kundi hili umesitishwa kwa muda hadi matengenezo yakamilike.
            </p>
          </div>
        )}

        {selectedCategory && selectedCategory !== 'hotel' && (
          <>
            <div className="pt-2 pb-2 border-b border-white/[0.08]">
              <p className="text-xs font-bold text-orange-300">
                Usajili wa {selectedCategory}
              </p>
              <p className="text-xs text-zinc-400 mt-0.5">
                Jaza taarifa za msingi za biashara yako kuanza kuuza.
              </p>
            </div>

            <div className="relative">
              <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                required
                placeholder="Jina Kamili la Mmiliki"
                className={`pl-10 ${darkInputClass}`}
                value={formData.ownerName}
                onChange={(e) => setFormData({ ...formData, ownerName: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 block">
                Jinsia ya Mmiliki <span className="text-rose-400">*</span>
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, gender: 'male' })}
                  className={`min-h-[44px] rounded-xl border flex items-center justify-center gap-2 font-semibold text-sm transition-all cursor-pointer ${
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
                  className={`min-h-[44px] rounded-xl border flex items-center justify-center gap-2 font-semibold text-sm transition-all cursor-pointer ${
                    formData.gender === 'female'
                      ? 'bg-orange-500/15 border-orange-500 text-orange-200'
                      : 'bg-[#14151a] border-white/10 text-zinc-400 hover:border-white/25'
                  }`}
                >
                  <span>Mwanamke</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="relative">
                <Store className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input
                  required
                  placeholder="Jina la Biashara"
                  className={`pl-10 ${darkInputClass}`}
                  value={formData.businessName}
                  onChange={(e) => setFormData({ ...formData, businessName: e.target.value })}
                />
              </div>
              <div className="relative">
                <FileText className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input
                  required
                  placeholder="Namba ya TIN"
                  className={`pl-10 ${darkInputClass} tabular-nums`}
                  value={formData.tinNumber}
                  onChange={(e) => setFormData({ ...formData, tinNumber: e.target.value })}
                />
              </div>
            </div>

            <div className="relative">
              <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                required
                placeholder="Mahali (Mtaa / Eneo)"
                className={`pl-10 ${darkInputClass}`}
                value={formData.fullAddress}
                onChange={(e) => setFormData({ ...formData, fullAddress: e.target.value })}
              />
            </div>

            <div className="relative">
              <Info className="absolute left-3.5 top-3.5 w-4 h-4 text-zinc-400" />
              <Textarea
                placeholder="Elezea kwa kifupi huduma au bidhaa zako"
                className="pl-10 min-h-[84px] bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 rounded-xl focus-visible:border-orange-500 focus-visible:ring-orange-500/20"
                value={formData.hotelDescription}
                onChange={(e) => setFormData({ ...formData, hotelDescription: e.target.value })}
              />
            </div>
          </>
        )}

        {selectedCategory === 'hotel' ? (
          renderHotelForm()
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input
                  type="email"
                  required
                  placeholder="Barua Pepe ya Biashara"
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
                  placeholder="Simu ya Biashara (0712...)"
                  className={`pl-10 ${darkInputClass}`}
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="relative">
                <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-400" />
                <Input
                  type="tel"
                  placeholder="Namba ya WhatsApp (Hiari — kama ni tofauti)"
                  className={`pl-10 ${darkInputClass}`}
                  value={formData.whatsAppNumber}
                  onChange={(e) => setFormData({ ...formData, whatsAppNumber: e.target.value })}
                />
              </div>
              <p className="text-[11px] text-emerald-300/80 px-1">
                Utaweza kupokea oda na kusimamia bidhaa kupitia WhatsApp ukitumia namba hii.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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

              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="Thibitisha Nenosiri"
                  className={`pl-10 ${darkInputClass}`}
                  value={formData.confirmPassword}
                  onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                />
              </div>
            </div>

            <div className="flex items-start space-x-3 py-1">
              <Checkbox
                id="terms"
                checked={formData.agreed}
                onCheckedChange={(checked) => setFormData({ ...formData, agreed: checked as boolean })}
                className="mt-0.5 border-white/30 data-[state=checked]:bg-[#ff5a00] data-[state=checked]:border-[#ff5a00]"
              />
              <label htmlFor="terms" className="text-xs text-zinc-400 leading-relaxed cursor-pointer">
                Nakubaliana na{' '}
                <Link to="#" className="text-orange-400 font-semibold hover:underline">
                  Vigezo na Masharti
                </Link>{' '}
                pamoja na{' '}
                <Link to="#" className="text-orange-400 font-semibold hover:underline">
                  Sera ya Faragha
                </Link>
                .
              </label>
            </div>
          </>
        )}

        <div className="flex gap-2.5 pt-2">
          {selectedCategory === 'hotel' && step > 1 && (
            <Button
              type="button"
              variant="outline"
              onClick={prevStep}
              className="h-12 px-4 rounded-xl bg-[#14151a] border border-white/10 text-zinc-200 hover:bg-[#1e2029] hover:text-white whitespace-nowrap cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>
          )}
          <Button
            type="submit"
            disabled={loading}
            className="flex-1 h-12 bg-gradient-to-r from-[#ff5a00] to-[#ff7b00] hover:from-[#ff6814] hover:to-[#ff8a1c] text-white rounded-xl text-sm font-bold shadow-lg shadow-orange-600/25 whitespace-nowrap cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : selectedCategory === 'hotel' ? (
              step === 6 ? (
                'Tuma Maombi ya Hoteli'
              ) : (
                'Endelea'
              )
            ) : (
              'Fungua Akaunti ya Biashara'
            )}
          </Button>
        </div>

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

import React, { useState } from 'react';
import AuthLayout from './AuthLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Store,
  Utensils,
  Building2,
  User,
  Mail,
  Phone,
  Lock,
  MapPin,
  ScanFace,
  CheckCircle2,
  Loader2,
  CreditCard,
  Eye,
  EyeOff,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../AuthContext';
import { toast } from 'sonner';

export default function RegisterMerchantPOS() {
  const { signUp } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [showPin, setShowPin] = useState(false);

  const [formData, setFormData] = useState({
    businessCategory: 'duka' as 'duka' | 'mgahawa' | 'hotel' | 'other',
    businessName: '',
    ownerName: '',
    phone: '',
    email: '',
    location: 'Dar es Salaam, Masaki',
    settlementAccount: 'M-Pesa 0754 111 222 (Biashara)',
    pin: '',
    confirmPin: '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.businessName.trim()) {
      toast.error('Weka jina la biashara au duka lako.');
      return;
    }
    if (!formData.ownerName.trim()) {
      toast.error('Weka jina la mmiliki au meneja.');
      return;
    }
    if (!formData.phone.trim()) {
      toast.error('Weka namba ya simu ya biashara.');
      return;
    }
    if (formData.pin !== formData.confirmPin) {
      toast.error('Nenosiri/PIN hazilingani.');
      return;
    }

    setLoading(true);
    const generatedTerminalId = `PAPO-POS-${formData.businessCategory.toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;

    const merchantProfile = {
      posTerminalId: generatedTerminalId,
      merchantStoreName: formData.businessName,
      businessName: formData.businessName,
      merchantCategory: formData.businessCategory,
      ownerName: formData.ownerName,
      fullName: formData.ownerName,
      phone: formData.phone,
      phoneNumber: formData.phone,
      email: formData.email || `${formData.phone.replace(/\s+/g, '')}@merchant.papo.tz`,
      location: formData.location,
      settlementAccount: formData.settlementAccount,
      role: 'merchant_pos',
      registeredAt: new Date().toISOString(),
    };

    try {
      const emailToUse = formData.email?.includes('@')
        ? formData.email.trim()
        : `${formData.phone.replace(/\D/g, '') || 'pos'}@merchant.papo.tz`;

      const cred = await signUp(emailToUse, formData.pin.padEnd(6, '0'), 'merchant_pos', {
        ...merchantProfile,
        merchantStationId: generatedTerminalId,
      });
      const registeredUid = cred?.user?.uid || '';
      try {
        localStorage.setItem(
          'papopay_current_merchant',
          JSON.stringify({
            ...merchantProfile,
            ownerUid: registeredUid,
          })
        );
        localStorage.setItem('papopay_active_role', 'merchant_pos');
      } catch {}

      if (cred?.user) {
        try {
          const idToken = await cred.user.getIdToken();
          await fetch('/api/merchant/register-sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              ...merchantProfile,
              email: emailToUse,
            }),
          });
        } catch {}
      }

      toast.success(`Hongera! Terminal ya ${formData.businessName} imesajiliwa kikamilifu.`);
      navigate('/merchant/dashboard', { replace: true });
    } catch (err: any) {
      console.error('Merchant POS signup failed:', err);
      toast.error(err?.message || 'Imeshindwa kusajili Merchant POS. Tafadhali jaribu tena.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      wide
      accent="cyan"
      title="Sajili Merchant POS"
      subtitle="Fungua terminal ya malipo ya FacePay, NFCPay na PalmPay kwa duka, mgahawa au hoteli yako."
      topLink={{ to: '/merchant/login', label: 'Ingia POS' }}
      highlights={[
        {
          icon: <ScanFace className="w-4 h-4 text-cyan-400" />,
          title: 'Malipo ya Uso (FacePay)',
          desc: 'Wateja wanalipa kaunta kwa kuangalia kamera na kuweka PIN.',
          iconBg: 'bg-cyan-500/15 border-cyan-500/25',
        },
        {
          icon: <CreditCard className="w-4 h-4 text-blue-400" />,
          title: 'NFCPay & PalmPay',
          desc: 'Pokea malipo kwa kugusa kadi/simu au kusoma kiganja cha mkono.',
          iconBg: 'bg-blue-500/15 border-blue-500/25',
        },
        {
          icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
          title: 'Malipo ya Moja kwa Moja',
          desc: 'Mauzo yanaingia kwenye akaunti yako ya biashara kwa uwazi.',
          iconBg: 'bg-emerald-500/15 border-emerald-500/25',
        },
      ]}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3.5 rounded-2xl bg-cyan-500/10 border border-cyan-500/25 text-xs text-cyan-200 flex items-start gap-2.5">
          <ScanFace className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Pokea malipo ya wateja kwa <strong className="text-white">FacePay, NFCPay &amp; PalmPay</strong> ndani ya sekunde chache bila foleni kaunta.
          </p>
        </div>

        {/* Business Category Selector */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-300 block">
            Aina ya Biashara Yako
          </label>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { id: 'duka', label: 'Duka & Market', icon: Store },
              { id: 'mgahawa', label: 'Mgahawa / Bar', icon: Utensils },
              { id: 'hotel', label: 'Hotel & Lodging', icon: Building2 },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setFormData({ ...formData, businessCategory: cat.id as any })}
                className={`min-h-[68px] py-3 px-2 rounded-2xl border flex flex-col items-center justify-center gap-1.5 transition-all text-xs font-semibold cursor-pointer ${
                  formData.businessCategory === cat.id
                    ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400 shadow-sm'
                    : 'bg-[#16171d] border-white/10 text-zinc-400 hover:border-white/25 hover:text-zinc-200'
                }`}
              >
                <cat.icon
                  className={`w-4 h-4 ${
                    formData.businessCategory === cat.id ? 'text-cyan-300' : 'text-zinc-400'
                  }`}
                />
                <span className="text-center leading-tight">{cat.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Jina la Biashara / Duka
            </label>
            <div className="relative">
              <Store className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="text"
                required
                placeholder="Mf. Shoppers Plaza Mikocheni"
                value={formData.businessName}
                onChange={(e) => setFormData({ ...formData, businessName: e.target.value })}
                className="pl-10 h-12 rounded-2xl bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-cyan-500 focus-visible:ring-cyan-500/20"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Jina la Mmiliki / Meneja
            </label>
            <div className="relative">
              <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="text"
                required
                placeholder="Mf. Zawadi Said"
                value={formData.ownerName}
                onChange={(e) => setFormData({ ...formData, ownerName: e.target.value })}
                className="pl-10 h-12 rounded-2xl bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-cyan-500 focus-visible:ring-cyan-500/20"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">Namba ya Simu</label>
            <div className="relative">
              <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="tel"
                required
                placeholder="0713 000 222"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="pl-10 h-12 rounded-2xl bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-cyan-500 focus-visible:ring-cyan-500/20 font-mono"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">Barua Pepe (Hiari)</label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="email"
                placeholder="pos@duka.co.tz"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="pl-10 h-12 rounded-2xl bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-cyan-500 focus-visible:ring-cyan-500/20"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Mahali / Eneo la Biashara
            </label>
            <div className="relative">
              <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="text"
                required
                placeholder="Dar es Salaam, Masaki"
                value={formData.location}
                onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                className="pl-10 h-12 rounded-2xl bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-cyan-500 focus-visible:ring-cyan-500/20"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Akaunti ya Malipo (Settlement)
            </label>
            <div className="relative">
              <CreditCard className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="text"
                required
                placeholder="CRDB Bank / M-Pesa Biashara"
                value={formData.settlementAccount}
                onChange={(e) => setFormData({ ...formData, settlementAccount: e.target.value })}
                className="pl-10 h-12 rounded-2xl bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-cyan-500 focus-visible:ring-cyan-500/20 text-xs"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              PIN ya Terminal ya Kaunta
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type={showPin ? 'text' : 'password'}
                required
                placeholder="PIN tarakimu 4 au 6"
                value={formData.pin}
                onChange={(e) => setFormData({ ...formData, pin: e.target.value })}
                className="pl-10 pr-12 h-12 rounded-2xl bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-cyan-500 focus-visible:ring-cyan-500/20 font-mono"
              />
              <button
                type="button"
                onClick={() => setShowPin(!showPin)}
                aria-label={showPin ? 'Ficha PIN' : 'Onyesha PIN'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">Thibitisha PIN</label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type={showPin ? 'text' : 'password'}
                required
                placeholder="Rudia PIN"
                value={formData.confirmPin}
                onChange={(e) => setFormData({ ...formData, confirmPin: e.target.value })}
                className="pl-10 h-12 rounded-2xl bg-[#16171d] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-cyan-500 focus-visible:ring-cyan-500/20 font-mono"
              />
            </div>
          </div>
        </div>

        <Button
          type="submit"
          disabled={loading}
          className="w-full h-13 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-zinc-950 font-bold text-sm shadow-lg shadow-cyan-500/25 active:scale-[0.99] transition-all mt-2 cursor-pointer"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin mr-2" />
          ) : (
            <CheckCircle2 className="w-5 h-5 mr-2" />
          )}
          <span>{loading ? 'Inasajili Merchant POS...' : 'Fungua Terminal ya POS Sasa'}</span>
        </Button>

        <div className="pt-4 border-t border-white/[0.08] text-center text-xs text-zinc-400 space-y-2">
          <p>
            Tayari una akaunti ya Biashara/POS?{' '}
            <Link to="/merchant/login" className="text-cyan-400 font-semibold hover:underline">
              Ingia kwenye POS Terminal
            </Link>
          </p>
          <p>
            Wakala wa PapoPay?{' '}
            <Link to="/wakala/login" className="text-emerald-400 font-semibold hover:underline">
              Ingia kama Wakala
            </Link>
          </p>
        </div>
      </form>
    </AuthLayout>
  );
}

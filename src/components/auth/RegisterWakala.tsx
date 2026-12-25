import React, { useState } from 'react';
import AuthLayout from './AuthLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Store,
  User,
  Mail,
  Phone,
  Lock,
  MapPin,
  ShieldCheck,
  Banknote,
  Loader2,
  CheckCircle2,
  Eye,
  EyeOff,
  ScanFace,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../AuthContext';
import { toast } from 'sonner';

export default function RegisterWakala() {
  const { signUp } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [showPin, setShowPin] = useState(false);

  const [formData, setFormData] = useState({
    businessName: '',
    fullName: '',
    email: '',
    phone: '',
    location: 'Dar es Salaam, Kinondoni',
    nidaNumber: '',
    initialFloat: '3000000',
    pin: '',
    confirmPin: '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.businessName.trim()) {
      toast.error('Weka jina la kituo cha Wakala.');
      return;
    }
    if (!formData.fullName.trim()) {
      toast.error('Weka jina lako kamili.');
      return;
    }
    if (!formData.phone.trim()) {
      toast.error('Weka namba yako ya simu.');
      return;
    }
    if (formData.pin !== formData.confirmPin) {
      toast.error('Nenosiri/PIN hazilingani.');
      return;
    }
    if (formData.pin.length < 4) {
      toast.error('PIN inapaswa kuwa angalau tarakimu 4.');
      return;
    }

    setLoading(true);
    const generatedWakalaId = `TZ-WAKALA-${Math.floor(1000 + Math.random() * 9000)}-DAR`;
    const floatAmount = Number(formData.initialFloat) || 2000000;

    const wakalaProfile = {
      wakalaId: generatedWakalaId,
      businessName: formData.businessName,
      agentName: formData.fullName,
      fullName: formData.fullName,
      phone: formData.phone,
      phoneNumber: formData.phone,
      email: formData.email || `${formData.phone.replace(/\s+/g, '')}@wakala.papo.tz`,
      location: formData.location,
      nidaNumber: formData.nidaNumber,
      role: 'wakala',
      registeredAt: new Date().toISOString(),
    };

    try {
      const emailToUse = formData.email?.includes('@')
        ? formData.email.trim()
        : `${formData.phone.replace(/\D/g, '') || 'wakala'}@wakala.papo.tz`;

      const cred = await signUp(emailToUse, formData.pin.padEnd(6, '0'), 'wakala', {
        ...wakalaProfile,
        wakalaStationId: generatedWakalaId,
      });
      const registeredUid = cred?.user?.uid || '';
      try {
        localStorage.setItem(
          'papopay_current_wakala',
          JSON.stringify({
            ...wakalaProfile,
            ownerUid: registeredUid,
            wakalaFloatBalance: 0,
            commissionEarned: 0,
          })
        );
        localStorage.setItem('papopay_active_role', 'wakala');
      } catch {}

      if (cred?.user) {
        try {
          const idToken = await cred.user.getIdToken();
          const syncRes = await fetch('/api/wakala/register-sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              ...wakalaProfile,
              email: emailToUse,
            }),
          });
          if (!syncRes.ok) {
            toast.warning('Usajili umehifadhiwa kwenye kifaa; mtandao ukirudi taarifa zitasawazishwa na seva.');
          }
        } catch {
          toast.warning('Usajili umehifadhiwa kwenye kifaa; mtandao ukirudi taarifa zitasawazishwa na seva.');
        }
      }

      toast.success(`Hongera! Kituo cha Wakala ${formData.businessName} kimesajiliwa. Omba Float ili uanze kutoa huduma.`);
      navigate('/wakala/dashboard', { replace: true });
    } catch (err: any) {
      console.error('Wakala signup failed:', err);
      toast.error(err?.message || 'Imeshindwa kusajili kituo cha Wakala. Tafadhali jaribu tena.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      wide
      accent="emerald"
      title="Sajili Kituo cha Wakala"
      subtitle="Jiunge na mtandao wa mawakala wa PapoPay kwa huduma za kuweka na kutoa pesa kwa uso."
      topLink={{ to: '/wakala/login', label: 'Ingia Wakala' }}
      highlights={[
        {
          icon: <Banknote className="w-4 h-4 text-emerald-400" />,
          title: 'Kamisheni ya 1.2% Papo Hapo',
          desc: 'Pata faida kwa kila muamala wa kuweka na kutoa pesa kituoni kwako.',
          iconBg: 'bg-emerald-500/15 border-emerald-500/25',
        },
        {
          icon: <ScanFace className="w-4 h-4 text-cyan-400" />,
          title: 'Usajili wa Wateja Kwa Uso',
          desc: 'Sajili wateja wapya na uthibitishe utambulisho wao kwa usalama.',
          iconBg: 'bg-cyan-500/15 border-cyan-500/25',
        },
        {
          icon: <ShieldCheck className="w-4 h-4 text-amber-400" />,
          title: 'Float & Rekodi za Miamala',
          desc: 'Simamia salio lako la float na risiti za siku zote kwa uwazi.',
          iconBg: 'bg-amber-500/15 border-amber-500/25',
        },
      ]}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="pb-3.5 border-b border-white/[0.08] text-xs text-zinc-300 flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Pata <strong className="text-white">kamisheni ya 1.2% papo hapo</strong> kwa kila muamala wa Cash-In na Cash-Out kituoni kwako.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Jina la Kituo cha Wakala
            </label>
            <div className="relative">
              <Store className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="text"
                required
                placeholder="Mf. Wakala Dar Express"
                value={formData.businessName}
                onChange={(e) => setFormData({ ...formData, businessName: e.target.value })}
                className="pl-10 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-emerald-500 focus-visible:ring-emerald-500/20"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Jina Kamili la Mmiliki
            </label>
            <div className="relative">
              <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="text"
                required
                placeholder="Mf. Baraka Juma Mrema"
                value={formData.fullName}
                onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                className="pl-10 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-emerald-500 focus-visible:ring-emerald-500/20"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Namba ya Simu ya Wakala
            </label>
            <div className="relative">
              <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="tel"
                required
                placeholder="0754 000 111"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="pl-10 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-emerald-500 focus-visible:ring-emerald-500/20 font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">Barua Pepe (Hiari)</label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="email"
                placeholder="wakala@papo.tz"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="pl-10 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-emerald-500 focus-visible:ring-emerald-500/20"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Eneo / Mtaa wa Kituo
            </label>
            <div className="relative">
              <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="text"
                required
                placeholder="Dar es Salaam, Kinondoni"
                value={formData.location}
                onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                className="pl-10 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-emerald-500 focus-visible:ring-emerald-500/20"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Namba ya NIDA (Kitambulisho)
            </label>
            <div className="relative">
              <ShieldCheck className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="text"
                placeholder="19900101123450000120"
                value={formData.nidaNumber}
                onChange={(e) => setFormData({ ...formData, nidaNumber: e.target.value })}
                className="pl-10 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-emerald-500 focus-visible:ring-emerald-500/20 font-mono tabular-nums text-xs"
              />
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-300 block">
            Kianzio cha Salio la Float (TZS)
          </label>
          <div className="relative">
            <Banknote className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-400" />
            <Input
              type="number"
              required
              value={formData.initialFloat}
              onChange={(e) => setFormData({ ...formData, initialFloat: e.target.value })}
              className="pl-10 h-12 rounded-xl bg-[#14151a] border border-white/10 text-emerald-300 placeholder:text-zinc-500 focus-visible:border-emerald-500 focus-visible:ring-emerald-500/20 font-mono tabular-nums font-bold text-base"
            />
          </div>
          <span className="text-[11px] text-zinc-400 block">
            Salio la float litatumika kuweka pesa kwa wateja (Cash-In) kituoni kwako.
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Nenosiri / PIN ya Wakala
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type={showPin ? 'text' : 'password'}
                required
                placeholder="PIN tarakimu 4 au 6"
                value={formData.pin}
                onChange={(e) => setFormData({ ...formData, pin: e.target.value })}
                className="pl-10 pr-12 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-emerald-500 focus-visible:ring-emerald-500/20 font-mono tabular-nums"
              />
              <button
                type="button"
                onClick={() => setShowPin(!showPin)}
                aria-label={showPin ? 'Ficha PIN' : 'Onyesha PIN'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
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
                className="pl-10 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-emerald-500 focus-visible:ring-emerald-500/20 font-mono tabular-nums"
              />
            </div>
          </div>
        </div>

        <Button
          type="submit"
          disabled={loading}
          className="w-full h-12 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-zinc-950 font-bold text-sm shadow-lg shadow-emerald-500/25 active:scale-[0.99] transition-all mt-2 whitespace-nowrap cursor-pointer"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin mr-2 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 mr-2 shrink-0" />
          )}
          <span>{loading ? 'Inasajili kituo...' : 'Sajili Kituo cha Wakala'}</span>
        </Button>

        <div className="pt-4 border-t border-white/[0.08] text-center text-xs text-zinc-400 space-y-2">
          <p>
            Tayari una akaunti ya Wakala?{' '}
            <Link to="/wakala/login" className="text-emerald-400 font-semibold hover:underline">
              Ingia Portal ya Wakala
            </Link>
          </p>
          <p>
            Mteja wa kawaida?{' '}
            <Link to="/login" className="text-orange-400 font-semibold hover:underline">
              Ingia kama Mteja
            </Link>
          </p>
        </div>
      </form>
    </AuthLayout>
  );
}

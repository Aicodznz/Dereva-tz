import React, { useState, useEffect } from 'react';
import AuthLayout from './AuthLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Phone,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  ScanFace,
  CreditCard,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../AuthContext';
import { toast } from 'sonner';

export default function MerchantLogin() {
  const [showPassword, setShowPassword] = useState(false);
  const [phoneOrEmail, setPhoneOrEmail] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const { login, user, profile, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!authLoading && user && profile) {
      const role = String(profile.role || '').toLowerCase();
      if (role === 'merchant_pos' || role === 'merchant' || role === 'vendor' || role === 'admin') {
        navigate('/merchant/dashboard', { replace: true });
      }
    }
  }, [user, profile, authLoading, navigate]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneOrEmail || !pin) {
      toast.error('Weka namba ya simu au barua pepe na POS PIN ya biashara.');
      return;
    }

    setLoading(true);
    const emailToUse = phoneOrEmail.includes('@')
      ? phoneOrEmail.trim()
      : `${phoneOrEmail.replace(/\D/g, '')}@merchant.papo.tz`;

    try {
      await login(emailToUse, pin.padEnd(6, '0'));
      toast.success('Karibu kwenye POS Terminal!');
      navigate('/merchant/dashboard', { replace: true });
    } catch (err: any) {
      console.error('Merchant POS login failed:', err);
      const code = err?.code || '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        toast.error('Namba ya simu/barua pepe au PIN ya POS si sahihi.');
      } else {
        toast.error(err?.message || 'Imeshindwa kufungua Merchant POS.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      accent="cyan"
      title="Merchant POS Portal"
      subtitle="Terminal ya malipo ya FacePay, NFCPay na PalmPay kwa maduka, migahawa na hoteli."
      topLink={{ to: '/register/merchant', label: 'Sajili POS' }}
      highlights={[
        {
          icon: <ScanFace className="w-4 h-4 text-cyan-400" />,
          title: 'FacePay & PalmPay Kaunta',
          desc: 'Pokea malipo bila simu wala kadi kwa uthibitisho wa PIN ya mteja.',
          iconBg: 'bg-cyan-500/15 border-cyan-500/25',
        },
        {
          icon: <CreditCard className="w-4 h-4 text-blue-400" />,
          title: 'NFCPay Tap & Pay',
          desc: 'Wateja wanagusa kadi au simu na kuthibitisha malipo papo hapo.',
          iconBg: 'bg-blue-500/15 border-blue-500/25',
        },
        {
          icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
          title: 'Mauzo & Risiti za Papo Hapo',
          desc: 'Fuatilia mapato ya biashara yako kila siku kwa uwazi.',
          iconBg: 'bg-emerald-500/15 border-emerald-500/25',
        },
      ]}
    >
      <form onSubmit={handleLogin} className="space-y-4">
        <div className="pb-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-300 flex items-center justify-center shrink-0">
              <ScanFace className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">Kaunta ya Malipo</p>
              <p className="text-[11px] text-zinc-400 truncate">FacePay &middot; NFCPay &middot; PalmPay &middot; TRA EFD</p>
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-300 block">
            Namba ya Simu au Barua Pepe ya Biashara
          </label>
          <div className="relative">
            <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <Input
              type="text"
              required
              placeholder="0713 000 222 au pos@duka.co.tz"
              value={phoneOrEmail}
              onChange={(e) => setPhoneOrEmail(e.target.value)}
              className="pl-10 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-cyan-500 focus-visible:ring-cyan-500/20 font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-300 block">
            PIN ya Kaunta (POS Terminal PIN)
          </label>
          <div className="relative">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <Input
              type={showPassword ? 'text' : 'password'}
              required
              placeholder="Weka PIN ya POS"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="pl-10 pr-12 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-cyan-500 focus-visible:ring-cyan-500/20 font-mono tabular-nums"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? 'Ficha PIN' : 'Onyesha PIN'}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          disabled={loading}
          className="w-full h-12 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-zinc-950 font-bold text-sm shadow-lg shadow-cyan-500/25 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin mr-2 shrink-0" />
          ) : (
            <ScanFace className="w-5 h-5 mr-2 shrink-0" />
          )}
          <span>{loading ? 'Inafungua terminal ya POS...' : 'Fungua Kaunta ya POS'}</span>
        </Button>

        <div className="pt-4 border-t border-white/[0.08] space-y-2 text-center text-xs text-zinc-400">
          <p>
            Bado huna akaunti ya biashara?{' '}
            <Link to="/register/merchant" className="text-cyan-400 font-semibold hover:underline">
              Sajili Merchant POS
            </Link>
          </p>
          <div className="flex items-center justify-center gap-3 pt-1 flex-wrap">
            <Link to="/wakala/login" className="text-emerald-400 font-semibold hover:underline whitespace-nowrap">
              Wakala Login
            </Link>
            <span className="text-zinc-600">&middot;</span>
            <Link to="/login" className="text-orange-400 font-semibold hover:underline whitespace-nowrap">
              Akaunti ya Mteja
            </Link>
          </div>
        </div>
      </form>
    </AuthLayout>
  );
}

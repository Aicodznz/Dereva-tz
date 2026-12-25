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
  Store,
  Banknote,
  ScanFace,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../AuthContext';
import { auth } from '../../firebase';
import { toast } from 'sonner';

export default function WakalaLogin() {
  const [showPassword, setShowPassword] = useState(false);
  const [phoneOrEmail, setPhoneOrEmail] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const { login, logout, user, profile, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!authLoading && user && profile) {
      const role = String(profile.role || '').toLowerCase();
      const isWakalaAccount =
        role === 'wakala' ||
        role === 'agent' ||
        role === 'admin' ||
        Boolean(
          (profile as any)?.wakalaId ||
            (profile as any)?.wakalaStationId ||
            (profile as any)?.wakalaCode ||
            (profile as any)?.agentName
        ) ||
        typeof (profile as any)?.wakalaFloatBalance === 'number' ||
        typeof (profile as any)?.wakalaCommissionBalance === 'number' ||
        String(user.email || '').toLowerCase().endsWith('@wakala.papo.tz');
      if (isWakalaAccount) {
        navigate('/wakala/dashboard', { replace: true });
      }
    }
  }, [user, profile, authLoading, navigate]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneOrEmail || !pin) {
      toast.error('Weka namba ya simu au barua pepe na PIN ya Wakala.');
      return;
    }

    setLoading(true);
    const trimmed = phoneOrEmail.trim();
    const candidateEmails: string[] = [];
    if (trimmed.includes('@')) {
      candidateEmails.push(trimmed.toLowerCase());
    } else {
      const digits = trimmed.replace(/\D/g, '');
      candidateEmails.push(`${digits}@wakala.papo.tz`);
      if (digits.startsWith('255') && digits.length === 12) {
        candidateEmails.push(`0${digits.slice(3)}@wakala.papo.tz`);
      } else if (digits.startsWith('0') && digits.length === 10) {
        candidateEmails.push(`255${digits.slice(1)}@wakala.papo.tz`);
      } else if (digits.length === 9 && /^[67]/.test(digits)) {
        candidateEmails.push(`0${digits}@wakala.papo.tz`);
        candidateEmails.push(`255${digits}@wakala.papo.tz`);
      }
    }
    const secret = pin.padEnd(6, '0');

    try {
      let lastError: any = null;
      let loggedIn = false;
      for (const candidate of Array.from(new Set(candidateEmails))) {
        try {
          await login(candidate, secret);
          loggedIn = true;
          break;
        } catch (err: any) {
          lastError = err;
          const c = err?.code || '';
          if (c !== 'auth/user-not-found' && c !== 'auth/invalid-credential') {
            throw err;
          }
        }
      }
      if (!loggedIn && lastError) {
        throw lastError;
      }

      const currentUser = auth.currentUser;
      if (currentUser) {
        const idToken = await currentUser.getIdToken(true).catch(() => currentUser.getIdToken());
        const verifyRes = await fetch('/api/wakala/profile', {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        }).catch(() => null);
        const verifyJson = await verifyRes?.json().catch(() => null);
        const emailLower = String(currentUser.email || '').toLowerCase();
        let hasLocalWakalaForUid = false;
        try {
          const rawLocal = localStorage.getItem('papopay_current_wakala');
          if (rawLocal) {
            const parsed = JSON.parse(rawLocal);
            hasLocalWakalaForUid = Boolean(parsed && parsed.ownerUid === currentUser.uid);
          }
        } catch {}
        if (verifyRes && verifyRes.status === 403 && !emailLower.endsWith('@wakala.papo.tz') && !hasLocalWakalaForUid) {
          await logout();
          toast.error('Akaunti hii haijasajiliwa kama kituo cha Wakala. Sajili kwanza kupitia "Sajili Kituo cha Wakala".');
          return;
        }
        try {
          if (verifyRes?.ok && verifyJson?.profile) {
            localStorage.setItem(
              'papopay_current_wakala',
              JSON.stringify({
                ownerUid: currentUser.uid,
                wakalaId: verifyJson.profile.wakalaId,
                businessName: verifyJson.profile.businessName,
                location: verifyJson.profile.location,
                phone: verifyJson.profile.phone,
                wakalaFloatBalance: verifyJson.profile.floatBalance,
                commissionEarned: verifyJson.profile.commissionBalance,
                role: 'wakala',
              })
            );
          }
          localStorage.setItem('papopay_active_role', 'wakala');
        } catch {}
      }

      toast.success('Karibu kwenye Portal ya Wakala!');
      navigate('/wakala/dashboard', { replace: true });
    } catch (err: any) {
      console.error('Wakala login failed:', err);
      const code = err?.code || '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        toast.error('Namba ya simu/barua pepe au PIN ya Wakala si sahihi.');
      } else {
        toast.error(err?.message || 'Imeshindwa kuingia kwenye Portal ya Wakala.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      accent="emerald"
      title="Portal ya Wakala wa PapoPay"
      subtitle="Kituo rasmi cha mawakala cha kuweka na kutoa pesa kwa utambuzi wa uso na usalama wa papo hapo."
      topLink={{ to: '/register/wakala', label: 'Sajili Wakala' }}
      highlights={[
        {
          icon: <Banknote className="w-4 h-4 text-emerald-400" />,
          title: 'Weka & Toa Pesa (Cash-In / Out)',
          desc: 'Hudumia wateja haraka kwa namba ya simu au kamera ya uso.',
          iconBg: 'bg-emerald-500/15 border-emerald-500/25',
        },
        {
          icon: <ScanFace className="w-4 h-4 text-cyan-400" />,
          title: 'Utambuzi wa Uso & Kiganja',
          desc: 'Wateja wanaweza kutoa pesa bila kadi wala simu kituoni kwako.',
          iconBg: 'bg-cyan-500/15 border-cyan-500/25',
        },
        {
          icon: <ShieldCheck className="w-4 h-4 text-amber-400" />,
          title: 'Kamisheni ya Papo Hapo',
          desc: 'Fuatilia float yako na faida ya kila muamala moja kwa moja.',
          iconBg: 'bg-amber-500/15 border-amber-500/25',
        },
      ]}
    >
      <form onSubmit={handleLogin} className="space-y-4">
        <div className="pb-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-300 flex items-center justify-center shrink-0">
              <Banknote className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">Kituo cha Wakala</p>
              <p className="text-[11px] text-zinc-400 truncate">Cash-In &amp; Cash-Out &middot; BOT Licenced</p>
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-300 block">
            Namba ya Simu au Barua Pepe ya Wakala
          </label>
          <div className="relative">
            <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <Input
              type="text"
              required
              placeholder="0754 000 111 au wakala@papo.tz"
              value={phoneOrEmail}
              onChange={(e) => setPhoneOrEmail(e.target.value)}
              className="pl-10 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-emerald-500 focus-visible:ring-emerald-500/20 font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-300 block">
            Nenosiri / PIN ya Wakala
          </label>
          <div className="relative">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <Input
              type={showPassword ? 'text' : 'password'}
              required
              placeholder="Weka PIN ya Wakala"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="pl-10 pr-12 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-emerald-500 focus-visible:ring-emerald-500/20 font-mono tabular-nums"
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
          className="w-full h-12 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-zinc-950 font-bold text-sm shadow-lg shadow-emerald-500/25 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin mr-2 shrink-0" />
          ) : (
            <Store className="w-5 h-5 mr-2 shrink-0" />
          )}
          <span>{loading ? 'Inaingia kwenye kituo...' : 'Ingia Portal ya Wakala'}</span>
        </Button>

        <div className="pt-4 border-t border-white/[0.08] space-y-2 text-center text-xs text-zinc-400">
          <p>
            Bado huna kituo cha Wakala?{' '}
            <Link to="/register/wakala" className="text-emerald-400 font-semibold hover:underline">
              Sajili Kituo cha Wakala
            </Link>
          </p>
          <div className="flex items-center justify-center gap-3 pt-1 flex-wrap">
            <Link to="/merchant/login" className="text-cyan-400 font-semibold hover:underline whitespace-nowrap">
              Merchant POS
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

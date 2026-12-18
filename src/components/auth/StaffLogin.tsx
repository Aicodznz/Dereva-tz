import React, { useState, useEffect } from 'react';
import AuthLayout from './AuthLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Phone, Lock, Eye, EyeOff, Loader2, LogIn, ShieldCheck, Briefcase } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../AuthContext';
import { toast } from 'sonner';
import { useLanguage } from '../../LanguageContext';

export default function StaffLogin() {
  const { t } = useLanguage();
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { staffLogin, user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (user && !authLoading) {
      navigate('/');
    }
  }, [user, authLoading, navigate]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone || !password) return;

    setLoading(true);
    try {
      await staffLogin(phone.trim(), password);
      toast.success(t('welcome_back') || 'Karibu Kazini!');
      navigate('/');
    } catch (error: any) {
      console.error('Staff Login error:', error);
      const errorMessage = error.message || error.code || String(error);
      if (errorMessage.includes('Namba ya simu au Password si sahihi')) {
        toast.error(errorMessage);
      } else {
        toast.error('Kuna tatizo la kiufundi. Tafadhali jaribu tena.', {
          description: errorMessage,
          duration: 6000,
        });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      accent="orange"
      title="Ingia Kazini"
      subtitle="Akaunti ya wahudumu na wafanyakazi wa biashara. Tumia namba ya simu uliyosajiliwa nayo."
      highlights={[
        {
          icon: <Briefcase className="w-4 h-4 text-orange-400" />,
          title: 'Zamu & Oda za Moja kwa Moja',
          desc: 'Pokea oda za wateja na simamia maagizo kwa haraka.',
          iconBg: 'bg-orange-500/15 border-orange-500/25',
        },
        {
          icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
          title: 'Ufikiaji Wenye Idhini',
          desc: 'Ingia kwa usalama kwa kutumia nenosiri lililotolewa na meneja.',
          iconBg: 'bg-emerald-500/15 border-emerald-500/25',
        },
      ]}
    >
      <form onSubmit={handleLogin} className="space-y-4">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              Namba ya Simu
            </label>
            <div className="relative">
              <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type="tel"
                required
                placeholder="Mfano: 0754 000 000"
                className="pl-10 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20 tabular-nums"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300 block">
              {t('password') || 'Nenosiri'}
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                type={showPassword ? 'text' : 'password'}
                required
                placeholder={t('password') || 'Weka nenosiri'}
                className="pl-10 pr-12 h-12 rounded-xl bg-[#14151a] border border-white/10 text-white placeholder:text-zinc-500 focus-visible:border-orange-500 focus-visible:ring-orange-500/20"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Ficha nenosiri' : 'Onyesha nenosiri'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        <Button
          type="submit"
          disabled={loading}
          className="w-full h-12 rounded-xl bg-gradient-to-r from-[#ff5a00] to-[#ff7b00] hover:from-[#ff6814] hover:to-[#ff8a1c] text-white font-bold text-sm shadow-lg shadow-orange-600/25 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin mr-2 shrink-0" />
          ) : (
            <LogIn className="w-4 h-4 mr-2 shrink-0" />
          )}
          <span>{loading ? 'Inaingia...' : 'Ingia Kazini'}</span>
        </Button>

        <div className="pt-4 border-t border-white/[0.08] text-center text-xs text-zinc-400">
          Mteja au mmiliki wa biashara?{' '}
          <Link to="/login" className="text-orange-400 font-semibold hover:underline">
            Rudi kwenye Login kuu
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}

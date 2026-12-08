import React, { useState, useEffect } from 'react';
import AuthLayout from './AuthLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Phone, Lock, Eye, EyeOff, Loader2, ScanFace } from 'lucide-react';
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
      title="Merchant POS Portal" 
      subtitle="Terminal ya Malipo ya Uso kwa Maduka, Migahawa & Hoteli (Smile-to-Pay)"
    >
      <form onSubmit={handleLogin} className="space-y-4">
        {/* Banner */}
        <div className="p-3.5 rounded-2xl bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-300 dark:border-cyan-800 text-xs text-cyan-800 dark:text-cyan-300 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ScanFace className="w-4 h-4 text-cyan-600 shrink-0" />
            <span className="font-bold">Kaunta ya Malipo ya Uso &bull; POS System</span>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-600 dark:text-cyan-300 text-[10px] font-black uppercase">
            TRA EFD Ready
          </span>
        </div>

        {/* Phone or Email */}
        <div>
          <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 block mb-1">
            Namba ya Simu au Barua Pepe ya Biashara:
          </label>
          <div className="relative">
            <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
            <Input
              type="text"
              required
              placeholder="0713 000 222 au pos@duka.co.tz"
              value={phoneOrEmail}
              onChange={(e) => setPhoneOrEmail(e.target.value)}
              className="pl-10 h-12 rounded-2xl bg-neutral-50 dark:bg-neutral-800/60 font-mono"
            />
          </div>
        </div>

        {/* PIN / Password */}
        <div>
          <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 block mb-1">
            PIN ya Kaunta (POS Terminal PIN):
          </label>
          <div className="relative">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
            <Input
              type={showPassword ? 'text' : 'password'}
              required
              placeholder="PIN ya POS"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="pl-10 pr-10 h-12 rounded-2xl bg-neutral-50 dark:bg-neutral-800/60 font-mono"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          disabled={loading}
          className="w-full h-14 rounded-2xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-black text-sm uppercase tracking-wider shadow-lg shadow-cyan-600/30 active:scale-98 transition-all"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin mr-2" />
          ) : (
            <ScanFace className="w-5 h-5 mr-2" />
          )}
          <span>{loading ? 'Inafungua Terminal ya POS...' : 'Fungua Kaunta ya POS'}</span>
        </Button>

        <div className="text-center text-xs text-neutral-500 pt-2 space-y-1.5 border-t border-neutral-100 dark:border-neutral-800">
          <p>
            Bado huna akaunti ya biashara?{' '}
            <Link to="/register/merchant" className="text-cyan-600 dark:text-cyan-400 font-bold hover:underline">
              Sajili Merchant POS Yako
            </Link>
          </p>
          <p>
            Wakala wa PapoPay?{' '}
            <Link to="/wakala/login" className="text-emerald-600 font-bold hover:underline">
              Ingia kama Wakala
            </Link>
          </p>
          <p>
            Mteja wa kawaida?{' '}
            <Link to="/login" className="text-blue-600 font-bold hover:underline">
              Rudi kwenye Akaunti ya Mteja
            </Link>
          </p>
        </div>
      </form>
    </AuthLayout>
  );
}

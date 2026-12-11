import React, { useEffect } from 'react';
import AuthLayout from './AuthLayout';
import {
  ShoppingBag,
  Truck,
  Store,
  ChevronRight,
  Banknote,
  ScanFace,
  Users,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { useAuth } from '../../AuthContext';

export default function RegisterChoice() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && user) {
      navigate('/');
    }
  }, [user, loading, navigate]);

  const options = [
    {
      title: 'Akaunti ya Mteja',
      subtitle: 'PapoPay Mkoba, usafiri, bili na manunuzi',
      icon: ShoppingBag,
      accent: 'bg-orange-500/15 border-orange-500/30 text-orange-400',
      featured: true,
      path: '/register/customer',
    },
    {
      title: 'Wakala wa PapoPay',
      subtitle: 'Kituo cha kuweka na kutoa pesa kwa uso',
      icon: Banknote,
      accent: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400',
      path: '/register/wakala',
    },
    {
      title: 'Merchant POS',
      subtitle: 'Duka, mgahawa, hoteli na kaunta ya malipo',
      icon: ScanFace,
      accent: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-400',
      path: '/register/merchant',
    },
    {
      title: 'Dereva / Msafirishaji',
      subtitle: 'Taxi, bodaboda, bajaji na usafirishaji mizigo',
      icon: Truck,
      accent: 'bg-amber-500/15 border-amber-500/30 text-amber-400',
      path: '/register/driver',
    },
    {
      title: 'Muuzaji / Biashara',
      subtitle: 'Uza bidhaa, chakula au huduma mtandaoni',
      icon: Store,
      accent: 'bg-violet-500/15 border-violet-500/30 text-violet-400',
      path: '/register/vendor',
    },
  ];

  return (
    <AuthLayout
      accent="orange"
      title="Jiunge na Papo Hapo"
      subtitle="Chagua aina ya akaunti unayotaka kufungua ili uanze kutumia huduma zetu."
      topLink={{ to: '/login', label: 'Ingia' }}
      highlights={[
        {
          icon: <Users className="w-4 h-4 text-orange-400" />,
          title: 'Akaunti kwa Kila Hitaji',
          desc: 'Chagua mteja, wakala, dereva, merchant POS au muuzaji.',
          iconBg: 'bg-orange-500/15 border-orange-500/25',
        },
        {
          icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
          title: 'Usajili wa Haraka',
          desc: 'Kamilisha taarifa zako chini ya dakika moja na uanze mara moja.',
          iconBg: 'bg-emerald-500/15 border-emerald-500/25',
        },
      ]}
    >
      <div className="space-y-3">
        {options.map((opt, i) => (
          <motion.div
            key={opt.path}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.04 }}
          >
            <Link
              to={opt.path}
              className={`flex items-center gap-3.5 p-3.5 sm:p-4 rounded-2xl border transition-all group ${
                opt.featured
                  ? 'bg-[#ff5a00]/10 border-[#ff5a00]/35 hover:bg-[#ff5a00]/18 hover:border-[#ff5a00]/55'
                  : 'bg-[#1a1b21] border-white/[0.08] hover:border-white/20 hover:bg-[#1f2129]'
              }`}
            >
              <div
                className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${opt.accent}`}
              >
                <opt.icon className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-white truncate">
                  {opt.title}
                </h3>
                <p className="text-xs text-zinc-400 truncate mt-0.5">{opt.subtitle}</p>
              </div>
              <div className="w-9 h-9 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-center text-zinc-400 group-hover:text-white group-hover:bg-white/[0.08] transition-all shrink-0">
                <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </div>
            </Link>
          </motion.div>
        ))}

        <p className="text-center text-xs text-zinc-400 pt-3 border-t border-white/[0.08]">
          Tayari una akaunti?{' '}
          <Link to="/login" className="text-orange-400 font-semibold hover:underline">
            Ingia hapa
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}

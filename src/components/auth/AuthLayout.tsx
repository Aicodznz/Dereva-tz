import React from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, ShieldCheck, Wallet, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';

export interface AuthHighlight {
  icon: React.ReactNode;
  title: string;
  desc: string;
  iconBg?: string;
}

interface AuthLayoutProps {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  accent?: 'orange' | 'emerald' | 'cyan';
  wide?: boolean;
  highlights?: AuthHighlight[];
  topLink?: {
    to: string;
    label: string;
  };
}

const ACCENT_MAP = {
  orange: {
    glowTop: 'bg-[#ff5a00]/10',
    glowBottom: 'bg-[#fde047]/6',
    highlightText: 'text-orange-400',
    cardBorder: 'border-white/[0.08]',
  },
  emerald: {
    glowTop: 'bg-emerald-500/10',
    glowBottom: 'bg-teal-400/6',
    highlightText: 'text-emerald-400',
    cardBorder: 'border-emerald-500/15',
  },
  cyan: {
    glowTop: 'bg-cyan-500/10',
    glowBottom: 'bg-blue-500/6',
    highlightText: 'text-cyan-400',
    cardBorder: 'border-cyan-500/15',
  },
} as const;

const DEFAULT_HIGHLIGHTS: AuthHighlight[] = [
  {
    icon: <Wallet className="w-4 h-4 text-amber-400" />,
    title: 'PapoPay Mkoba',
    desc: 'Malipo ya papo hapo, kutuma pesa na huduma za Wakala.',
    iconBg: 'bg-amber-500/15 border-amber-500/25',
  },
  {
    icon: <Zap className="w-4 h-4 text-orange-400" />,
    title: 'Usafiri & Soko',
    desc: 'Agiza usafiri, chakula na bidhaa kutoka maduka ya karibu.',
    iconBg: 'bg-orange-500/15 border-orange-500/25',
  },
  {
    icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
    title: 'Usalama Imara',
    desc: 'Akaunti yako inalindwa kwa PIN na uthibitisho wa kisasa.',
    iconBg: 'bg-emerald-500/15 border-emerald-500/25',
  },
];

export default function AuthLayout({
  children,
  title,
  subtitle,
  accent = 'orange',
  wide = false,
  highlights,
  topLink,
}: AuthLayoutProps) {
  const palette = ACCENT_MAP[accent];
  const featureItems = highlights && highlights.length > 0 ? highlights : DEFAULT_HIGHLIGHTS;

  return (
    <div className="min-h-screen w-full bg-[#111216] text-white flex flex-col relative overflow-x-clip pt-safe pb-safe scroll-touch selection:bg-[#ff5a00]/30 selection:text-white">
      {/* Subtle Ambient Background Glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className={`absolute -top-32 -left-24 w-[420px] h-[420px] rounded-full blur-[120px] ${palette.glowTop}`}
        />
        <div
          className={`absolute -bottom-32 -right-24 w-[380px] h-[380px] rounded-full blur-[130px] ${palette.glowBottom}`}
        />
      </div>

      {/* Top Navigation Bar */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-3 sm:px-8 pt-2 sm:pt-6 pb-0.5 flex items-center justify-between gap-2">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[42px] px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-[#1b1c22] hover:bg-[#23252d] border border-white/[0.08] text-zinc-200 hover:text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
          <span>Rudi Nyumbani</span>
        </Link>

        {topLink && (
          <Link
            to={topLink.to}
            className={`inline-flex items-center min-h-[36px] sm:min-h-[42px] px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-[#1b1c22] hover:bg-[#23252d] border border-white/[0.08] text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${palette.highlightText}`}
          >
            {topLink.label}
          </Link>
        )}
      </header>

      {/* Main Content Studio */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-3 sm:px-8 pt-1.5 pb-4 sm:py-8 flex items-start lg:items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-2.5 lg:gap-12 items-start">
          {/* Left Column: Editorial Brand Context (Compact Header on Mobile, Full Panel on Desktop) */}
          <section className="lg:col-span-5 lg:sticky lg:top-8 space-y-1.5 lg:space-y-5 text-center lg:text-left px-1 sm:px-0">
            <div className="flex justify-center lg:justify-start">
              <div className="inline-flex items-center justify-center rounded-xl sm:rounded-2xl bg-white px-2.5 py-1 sm:px-4 sm:py-2 shadow-lg">
                <img
                  src="/brand/logo-full.png"
                  alt="Papo Hapo"
                  className="h-7 sm:h-11 w-auto object-contain"
                />
              </div>
            </div>

            <div className="space-y-0.5 sm:space-y-2.5">
              <h1 className="text-xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight text-balance">
                {title}
              </h1>
              {subtitle && (
                <p className="text-[11px] sm:text-sm text-zinc-400 leading-snug sm:leading-relaxed max-w-md mx-auto lg:mx-0 line-clamp-2 sm:line-clamp-none text-balance">
                  {subtitle}
                </p>
              )}
            </div>

            {/* Desktop Highlights */}
            <div className="hidden lg:grid grid-cols-1 gap-3 pt-2">
              {featureItems.map((item, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl bg-[#18191e] border border-white/[0.06] p-4 flex items-start gap-3.5"
                >
                  <div
                    className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                      item.iconBg || 'bg-white/5 border-white/10'
                    }`}
                  >
                    {item.icon}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white">{item.title}</p>
                    <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Right Column: Single-Elevation Charcoal Auth Surface */}
          <section className="lg:col-span-7 flex justify-center lg:justify-end">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className={`w-full ${wide ? 'max-w-xl' : 'max-w-md'}`}
            >
              <div
                className={`bg-[#1e2027] border ${palette.cardBorder} rounded-2xl sm:rounded-[28px] p-3.5 sm:p-7 shadow-[0_24px_64px_rgba(0,0,0,0.48)]`}
              >
                {children}
              </div>
            </motion.div>
          </section>
        </div>
      </main>
    </div>
  );
}

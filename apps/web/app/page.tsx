'use client';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { TEAM_CODES, TEAMS } from '@arena/shared';
import { TeamBadge, Btn, Wordmark } from '@/components/ui';

export default function Home() {
  return (
    <div className="stage-bg relative min-h-[100dvh] overflow-hidden pb-24">
      <div className="pointer-events-none absolute inset-0 led-wall opacity-70" />
      <div className="spotlight left-[10%] rotate-[20deg] animate-pulseGlow" /><div className="spotlight right-[10%] -rotate-[20deg] animate-pulseGlow" />
      <section className="relative mx-auto max-w-6xl px-4 pt-10 text-center md:pt-16">
        <div className="mx-auto w-fit md:hidden"><Wordmark /></div>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-4 font-display text-sm font-bold uppercase tracking-[.5em] text-violet-200/80">Abu Dhabi · 16 December 2025 · and your living room</motion.p>
        <motion.h1 initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: .1 }} className="mt-3 font-display text-6xl font-extrabold uppercase leading-[.9] tracking-wide md:text-8xl">
          <span className="gold-text">IPL Auction</span><br /><span className="text-white">Arena 2026</span></motion.h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-violet-100/85">Raise the paddle against your friends while AI owners run every other franchise. Real players, real IPL ball-by-ball statistics through the 2026 final, the real 2026 auction purses — and every rule enforced by the server.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/play"><Btn className="min-h-14 px-8 text-2xl">Create auction room</Btn></Link>
          <Link href="/join"><Btn variant="purple" className="min-h-14 px-8 text-2xl">Join with code</Btn></Link>
        </div>
        <div className="mx-auto mt-12 flex max-w-3xl flex-wrap justify-center gap-3">{TEAM_CODES.map((c, i) => <motion.div key={c} initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: .2 + i * .05 }} title={TEAMS[c].name}><TeamBadge code={c} size={58} /></motion.div>)}</div>
      </section>
      <section className="relative mx-auto mt-14 grid max-w-6xl gap-3 px-4 md:grid-cols-3">
        {[
          ['Mode A — Recreate 2026', 'Replay the actual 2026 mini-auction lot by lot: real catalogue, base prices, retained squads and the ₹237.55 Cr in purses. Leave it alone and it reproduces every one of the 77 sales. Outbid history and the AI adapts.'],
          ['Mode B — Custom auction', 'Your own auction with ratings and valuations built from data through the IPL 2026 final. Choose mini- or mega-auction, purse, timer, order and AI difficulty.'],
          ['Then play the season', 'Take your squads into a ball-by-ball tournament: 70 league games, NRR, playoffs, Orange & Purple Caps and Player of the Tournament.'],
        ].map(([h, b]) => <div key={h} className="panel p-5 text-left"><h3 className="font-display text-2xl font-bold uppercase text-gold-300">{h}</h3><p className="mt-2 text-sm leading-relaxed text-violet-100/80">{b}</p></div>)}
      </section>
      <p className="relative mx-auto mt-10 max-w-3xl px-4 text-center text-xs text-violet-200/50">Unofficial fan simulator; not affiliated with the IPL or BCCI. Statistics computed from Cricsheet open data (ODC-BY). Valuations are model estimates, not official prices.</p>
    </div>
  );
}

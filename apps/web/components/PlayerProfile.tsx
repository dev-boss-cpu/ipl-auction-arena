'use client';
import { motion, AnimatePresence } from 'framer-motion';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { TEAMS, formatLakh, type TeamCode } from '@arena/shared';
import type { PlayerX } from '@/lib/players';
import { PlayerAvatar, Chip, Stat, Meter, countryFlag, TeamBadge, cx } from './ui';

const na = 'Data unavailable';
const f = (v: number | null | undefined, d = 1) => (v == null ? '—' : Number.isInteger(v) ? String(v) : v.toFixed(d));
const STYLE: Record<string, string> = { RF: 'Right-arm pace', RM: 'Right-arm medium', LF: 'Left-arm pace', OB: 'Off-spin', LB: 'Leg-spin', SLA: 'Slow left-arm orthodox', LWS: 'Left-arm wrist-spin' };

export function demandTone(d: string) { return d === 'Very High' ? 'red' : d === 'High' ? 'gold' : d === 'Medium' ? 'violet' : 'gray'; }

export function ValuationBlock({ p, asOf2025 = false }: { p: PlayerX; asOf2025?: boolean }) {
  const v = asOf2025 ? p.valuation2025 : p.valuation;
  return (
    <div className="space-y-2">
      <div className="flex items-end justify-between gap-2">
        <div><div className="text-[10px] uppercase tracking-wider text-violet-200/60">Player rating</div><div className="num font-display text-4xl font-extrabold gold-text leading-none">{v.rating}</div></div>
        <Chip tone={demandTone(v.demand) as any}>Demand: {v.demand}</Chip>
      </div>
      <Meter value={v.rating} />
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Estimated value*" value={formatLakh(v.estimatedValueLakh)} />
        <Stat label="Recommended max*" value={formatLakh(v.recommendedMaxLakh)} />
      </div>
      <p className="text-[10px] leading-snug text-violet-200/55">*Estimates from the Arena valuation model {asOf2025 ? '(using data available before the Dec-2025 auction)' : `(data through ${p.meta.lastUpdated})`}. Not official IPL prices. Confidence: {v.confidence}.</p>
    </div>
  );
}

export function PlayerProfile({ player, onClose, asOf2025 }: { player: PlayerX | null; onClose: () => void; asOf2025?: boolean }) {
  return (
    <AnimatePresence>
      {player && (
        <motion.div className="fixed inset-0 z-50 flex justify-end bg-black/50" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.aside role="dialog" aria-label={`${player.name} profile`} onClick={e => e.stopPropagation()}
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            className="stage-bg scrollbar-thin h-full w-full max-w-xl overflow-y-auto border-l border-neon/30 p-4 pb-24">
            <ProfileBody p={player} asOf2025={asOf2025} />
            <button onClick={onClose} className="fixed right-4 top-4 z-10 grid h-11 w-11 place-items-center rounded-full bg-black/50 text-xl ring-1 ring-white/20" aria-label="Close profile">✕</button>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function ProfileBody({ p, asOf2025 }: { p: PlayerX; asOf2025?: boolean }) {
  const b = p.batting, w = p.bowling;
  const seasons = [...p.seasons].reverse().slice(-8);
  const team = p.auction2026?.team ?? p.currentTeam;
  return (
    <div className="space-y-4">
      <div className="flex gap-4">
        <PlayerAvatar player={p} size={120} team={team as TeamCode | null} />
        <div className="min-w-0">
          <h2 className="font-display text-3xl font-extrabold uppercase leading-none tracking-wide">{p.name}</h2>
          <div className="mt-1 text-sm text-violet-100/80">{countryFlag(p.country)} {p.country}{p.age != null && ` · ${p.age} yrs`}</div>
          <div className="mt-2 flex flex-wrap gap-1">
            <Chip tone={p.overseas ? 'gold' : 'green'}>{p.overseas ? 'Overseas' : 'Indian'}</Chip>
            <Chip tone="gray">{p.capped == null ? 'Capped: n/a' : p.capped ? 'Capped' : 'Uncapped'}</Chip>
            {p.classifications.map(c => <Chip key={c}>{c}</Chip>)}
          </div>
          <div className="mt-2 text-xs text-violet-200/70">Bats: {p.battingHand ? (p.battingHand === 'R' ? 'Right-hand' : 'Left-hand') : na} · Bowls: {p.bowlingStyle ? STYLE[p.bowlingStyle] : p.role === 'BAT' || p.role === 'WK' ? '—' : na}</div>
          {team && <div className="mt-2 flex items-center gap-2 text-xs"><TeamBadge code={team as TeamCode} size={22} /> {TEAMS[team as TeamCode].name} {p.auction2026?.status === 'retained' && '(retained)'}</div>}
          {p.availability.status !== 'available' && <div className="mt-2 rounded-lg bg-rose-500/15 px-2 py-1 text-xs text-rose-200 ring-1 ring-rose-400/30">⚠ {p.availability.note}</div>}
        </div>
      </div>

      <div className="panel p-3"><ValuationBlock p={p} asOf2025={asOf2025} />
        {p.auction2026 && p.auction2026.status !== 'retained' && (
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-xs">
            <Stat label="2026 base price" value={formatLakh(p.auction2026.basePriceLakh)} sub="Actual (official)" />
            <Stat label="2026 auction" value={p.auction2026.status === 'sold' ? formatLakh(p.auction2026.priceLakh) : 'Unsold'} sub={p.auction2026.status === 'sold' ? `to ${p.auction2026.team} — historical price` : 'Historical'} />
            <Stat label="Underbidder" value={p.auction2026.underbidder ?? '—'} sub="Last rival bidder" />
          </div>)}
      </div>

      <div className="panel p-3">
        <h3 className="mb-2 font-display text-sm font-bold uppercase tracking-[.18em] text-gold-300">IPL batting</h3>
        {b ? (<>
          <div className="grid grid-cols-4 gap-2">
            <Stat label="Mat" value={b.matches} /><Stat label="Inns" value={b.innings} /><Stat label="Runs" value={b.runs} /><Stat label="HS" value={`${b.highest}${b.highestNotOut ? '*' : ''}`} />
            <Stat label="Avg" value={f(b.average)} /><Stat label="SR" value={f(b.strikeRate)} /><Stat label="100/50" value={`${b.hundreds}/${b.fifties}`} /><Stat label="4s/6s" value={`${b.fours}/${b.sixes}`} />
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
            {(['powerplay', 'middle', 'death'] as const).map(ph => <Stat key={ph} label={`${ph} SR`} value={f(b.phases[ph].sr)} sub={`${b.phases[ph].runs} runs · ${b.phases[ph].balls} balls`} />)}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
            <Stat label="vs pace SR" value={f(b.vsPace?.sr)} sub={b.vsPace ? `${b.vsPace.runs}r, out ${b.vsPace.outs}` : na} />
            <Stat label="vs spin SR" value={f(b.vsSpin?.sr)} sub={b.vsSpin ? `${b.vsSpin.runs}r, out ${b.vsSpin.outs}` : na} />
          </div></>) : <p className="text-sm text-violet-200/60">{na} — no IPL batting record in the dataset.</p>}
      </div>

      <div className="panel p-3">
        <h3 className="mb-2 font-display text-sm font-bold uppercase tracking-[.18em] text-gold-300">IPL bowling</h3>
        {w ? (<>
          <div className="grid grid-cols-4 gap-2">
            <Stat label="Inns" value={w.innings} /><Stat label="Overs" value={w.overs} /><Stat label="Wkts" value={w.wickets} /><Stat label="Best" value={w.best ?? '—'} />
            <Stat label="Avg" value={f(w.average)} /><Stat label="Econ" value={f(w.economy, 2)} /><Stat label="SR" value={f(w.strikeRate)} /><Stat label="4w/5w" value={`${w.fourW}/${w.fiveW}`} />
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
            {(['powerplay', 'middle', 'death'] as const).map(ph => <Stat key={ph} label={`${ph} econ`} value={f(w.phases[ph].econ, 2)} sub={`${w.phases[ph].wkts} wkts · ${Math.floor(w.phases[ph].balls / 6)} ov`} />)}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
            <Stat label="vs LHB econ" value={f(w.vsLeftHand?.econ, 2)} sub={w.vsLeftHand ? `${w.vsLeftHand.wkts} wkts` : na} />
            <Stat label="vs RHB econ" value={f(w.vsRightHand?.econ, 2)} sub={w.vsRightHand ? `${w.vsRightHand.wkts} wkts` : na} />
          </div></>) : <p className="text-sm text-violet-200/60">{p.role === 'BAT' || p.role === 'WK' ? 'Does not bowl in the IPL.' : `${na} — no IPL bowling record.`}</p>}
      </div>

      {seasons.length > 0 && (
        <div className="panel p-3">
          <h3 className="mb-2 font-display text-sm font-bold uppercase tracking-[.18em] text-gold-300">Season by season</h3>
          <div className="h-40"><ResponsiveContainer><BarChart data={seasons.map(s => ({ s: String(s.season).slice(2), runs: s.runs, wkts: s.wkts * 20, w: s.wkts, team: s.team }))}>
            <XAxis dataKey="s" stroke="#a78bfa" fontSize={11} tickLine={false} axisLine={false} /><YAxis hide />
            <Tooltip contentStyle={{ background: '#1f0b5c', border: '1px solid #8b5cf6', borderRadius: 10 }} formatter={(v: number, n: string, item: any) => (n === 'wkts' ? [item.payload.w, 'Wickets'] : [v, 'Runs'])} labelFormatter={(l, pl) => `20${l} · ${pl?.[0]?.payload.team ?? ''}`} />
            <Bar dataKey="runs" radius={[4, 4, 0, 0]}>{seasons.map((_, i) => <Cell key={i} fill="#f8cf55" />)}</Bar>
            <Bar dataKey="wkts" radius={[4, 4, 0, 0]} fill="#a855f7" />
          </BarChart></ResponsiveContainer></div>
          <p className="text-[10px] text-violet-200/55">Gold = runs, purple = wickets (scaled ×20 for display).</p>
        </div>)}

      {(p.last10Innings.length > 0 || p.last10Spells.length > 0) && (
        <div className="panel p-3">
          <h3 className="mb-2 font-display text-sm font-bold uppercase tracking-[.18em] text-gold-300">Recent form (last 10)</h3>
          {p.last10Innings.length > 0 && <div className="flex flex-wrap gap-1">{p.last10Innings.map((i, k) => <span key={k} className={cx('num rounded-md px-1.5 py-0.5 text-xs ring-1', i.runs >= 50 ? 'bg-gold-400/20 ring-gold-400/40 text-gold-300' : i.runs >= 25 ? 'bg-neon/20 ring-neon/30' : 'bg-white/5 ring-white/10 text-white/70')} title={`${i.date} vs ${i.opponent}`}>{i.runs}{i.out ? '' : '*'}<span className="text-white/40">({i.balls})</span></span>)}</div>}
          {p.last10Spells.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{p.last10Spells.map((s, k) => <span key={k} className={cx('num rounded-md px-1.5 py-0.5 text-xs ring-1', s.wkts >= 3 ? 'bg-gold-400/20 ring-gold-400/40 text-gold-300' : 'bg-white/5 ring-white/10 text-white/70')} title={`${s.date} vs ${s.opponent}`}>{s.wkts}/{s.runs}<span className="text-white/40"> ({Math.floor(s.balls / 6)}.{s.balls % 6})</span></span>)}</div>}
        </div>)}

      <div className="grid grid-cols-3 gap-2 text-xs">
        <Stat label="Catches" value={p.fielding?.catches ?? '—'} /><Stat label="Stumpings" value={p.fielding?.stumpings ?? '—'} /><Stat label="Run-outs" value={p.fielding?.runOuts ?? '—'} />
      </div>
      {p.previousTeams.length > 0 && <p className="text-xs text-violet-200/70">Previous IPL teams: {p.previousTeams.join(', ')}</p>}
      <div className="rounded-lg bg-black/20 p-2 text-[10px] leading-relaxed text-violet-200/55">
        <div>Sources: {p.meta.sources.join(' · ')}</div>
        <div>Last updated: {p.meta.lastUpdated} · Confidence: {p.meta.confidence} · Completeness: {p.meta.completeness}%</div>
        {p.meta.notes.map(n => <div key={n}>• {n}</div>)}
        <div>International statistics are not part of the open dataset and are shown as unavailable.</div>
      </div>
    </div>
  );
}

'use client';
import { useState } from 'react';
import { RadarChart, PolarGrid, PolarAngleAxis, Radar, ResponsiveContainer } from 'recharts';
import { TEAMS, formatLakh, analyseSquad, type TeamCode, type Player } from '@arena/shared';
import type { PlayerX, PlayerDB } from '@/lib/players';
import { TeamBadge, Chip, Panel, Stat, cx, countryFlag } from './ui';
import { PlayerProfile } from './PlayerProfile';

const RL: Record<string, string> = { batting: 'Bat', bowling: 'Bowl', spinAttack: 'Spin', paceAttack: 'Pace', deathBowling: 'Death', powerplayBatting: 'PP bat', finishing: 'Finish', allrounderDepth: 'AR', wicketkeeping: 'WK', indianDepth: 'Indian', overseasBalance: 'OS' };

/** Franchise dashboard: purse, composition, strength analysis, expected XI and full squad. */
export function SquadView({ code, entries, db, purse }: { code: TeamCode; entries: { playerId: string; priceLakh: number | null; acquired: string }[]; db: PlayerDB; purse?: { initial: number; remaining: number } }) {
  const [profile, setProfile] = useState<PlayerX | null>(null);
  const players = entries.map(e => db.byId.get(e.playerId)).filter(Boolean) as PlayerX[];
  const available = players.filter(p => p.availability.status === 'available');
  const a = analyseSquad(available as Player[]);
  const t = TEAMS[code]; const c = a.composition;
  const spent = entries.reduce((x, e) => x + (e.priceLakh ?? 0), 0);
  const price = new Map(entries.map(e => [e.playerId, e]));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl p-3" style={{ background: `linear-gradient(120deg, ${t.primary}, ${t.secondary} 70%)` }}>
        <TeamBadge code={code} size={64} />
        <div><div className="font-display text-3xl font-extrabold uppercase leading-none text-white drop-shadow">{t.name}</div><div className="text-sm text-white/85">{t.home} · AI identity: {t.personality}</div></div>
        <div className="ml-auto text-right"><div className="text-[10px] uppercase tracking-widest text-white/80">Squad rating</div><div className="num font-display text-5xl font-extrabold text-white drop-shadow">{a.overall}</div></div>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {purse && <><Stat label="Total purse" value={formatLakh(purse.initial)} /><Stat label="Remaining" value={formatLakh(purse.remaining)} /></>}
        <Stat label="Auction spend" value={formatLakh(spent)} /><Stat label="Players" value={c.total} sub={`${c.indian} Indian · ${c.overseas} overseas`} />
        <Stat label="Bat / WK / AR" value={`${c.batters}/${c.wicketkeepers}/${c.allrounders}`} /><Stat label="Pace / Spin" value={`${c.fastBowlers}/${c.spinners}`} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Squad strength">
          <div className="h-60"><ResponsiveContainer><RadarChart data={Object.entries(a.ratings).map(([k, v]) => ({ k: RL[k], v }))} outerRadius="72%"><PolarGrid stroke="rgba(167,139,250,.3)" /><PolarAngleAxis dataKey="k" tick={{ fill: '#ddd6fe', fontSize: 11 }} /><Radar dataKey="v" stroke="#f8cf55" fill={t.primary} fillOpacity={0.45} isAnimationActive={false} /></RadarChart></ResponsiveContainer></div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div><div className="text-xs font-semibold text-emerald-300">Strengths</div><ul className="mt-1 space-y-0.5 text-xs">{a.strengths.map(x => <li key={x}>✔ {x}</li>)}</ul></div>
            <div><div className="text-xs font-semibold text-rose-300">Weaknesses</div><ul className="mt-1 space-y-0.5 text-xs">{a.weaknesses.length ? a.weaknesses.map(x => <li key={x}>✖ {x}</li>) : <li>None flagged</li>}</ul></div>
          </div>
        </Panel>
        <Panel title="Expected playing XI (max 4 overseas)">
          <ol className="space-y-1">{a.xi.map((p, i) => <li key={p.id}><button onClick={() => setProfile(p as PlayerX)} className="flex w-full items-center gap-2 rounded-lg bg-black/20 px-2 py-1 text-left text-sm hover:bg-white/5"><span className="w-5 text-violet-200/50">{i + 1}</span>{countryFlag(p.country)} <span className="font-semibold">{p.name}</span><span className="ml-auto text-[11px] text-violet-200/60">{p.classifications[0] ?? p.role}</span></button></li>)}</ol>
          <div className="mt-2 text-xs text-violet-200/70">Impact Player options: {a.impactOptions.map(p => p.name).join(', ') || '—'}</div>
        </Panel>
      </div>
      <Panel title={`Full squad (${players.length})`}>
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">{players.map(p => { const e = price.get(p.id)!; return (
          <button key={p.id} onClick={() => setProfile(p)} className={cx('flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ring-1 hover:bg-white/5', e.acquired === 'auction' ? 'bg-gold-400/10 ring-gold-400/30' : 'bg-black/20 ring-white/10')}>
            <span>{countryFlag(p.country)}</span><span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
            {p.availability.status !== 'available' && <Chip tone="red">Released</Chip>}
            <span className="num text-xs text-gold-300">{e.acquired === 'retained' ? 'Retained' : formatLakh(e.priceLakh)}</span></button>); })}</div>
      </Panel>
      <PlayerProfile player={profile} onClose={() => setProfile(null)} />
    </div>
  );
}

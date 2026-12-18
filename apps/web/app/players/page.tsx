'use client';
import { useMemo, useState } from 'react';
import { formatLakh, TEAM_CODES, type TeamCode } from '@arena/shared';
import { usePlayers, type PlayerX } from '@/lib/players';
import { PlayerProfile, demandTone } from '@/components/PlayerProfile';
import { Chip, TeamBadge, countryFlag, cx } from '@/components/ui';

type SortKey = 'rating' | 'value' | 'base' | 'name' | 'runs' | 'wkts' | 'age';
const BOWL: Record<string, string> = { RF: 'Right-arm pace', RM: 'Right-arm medium', LF: 'Left-arm pace', OB: 'Off-spin', LB: 'Leg-spin', SLA: 'Left-arm orthodox', LWS: 'Left-arm wrist-spin' };

export default function Players() {
  const { db, error } = usePlayers();
  const [q, setQ] = useState(''); const [role, setRole] = useState(''); const [os, setOs] = useState(''); const [capped, setCapped] = useState('');
  const [country, setCountry] = useState(''); const [bat, setBat] = useState(''); const [bowl, setBowl] = useState(''); const [status, setStatus] = useState('');
  const [team, setTeam] = useState(''); const [minRating, setMinRating] = useState(0); const [sort, setSort] = useState<SortKey>('rating'); const [open, setOpen] = useState<PlayerX | null>(null);
  const list = useMemo(() => {
    if (!db) return [];
    const s = q.trim().toLowerCase();
    return db.players.filter(p => p.auction2026 && (!s || p.name.toLowerCase().includes(s)) && (!role || p.role === role || p.classifications.includes(role as any)) && (!os || (os === 'os') === p.overseas)
      && (!capped || String(p.capped) === capped) && (!country || p.country === country) && (!bat || p.battingHand === bat) && (!bowl || p.bowlingStyle === bowl) && (!status || p.auction2026?.status === status)
      && (!team || p.auction2026?.team === team) && p.valuation.rating >= minRating)
      .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'value' ? b.valuation.estimatedValueLakh - a.valuation.estimatedValueLakh : sort === 'base' ? (b.auction2026?.basePriceLakh ?? 0) - (a.auction2026?.basePriceLakh ?? 0) : sort === 'runs' ? (b.batting?.runs ?? 0) - (a.batting?.runs ?? 0) : sort === 'wkts' ? (b.bowling?.wickets ?? 0) - (a.bowling?.wickets ?? 0) : sort === 'age' ? (a.age ?? 99) - (b.age ?? 99) : b.valuation.rating - a.valuation.rating);
  }, [db, q, role, os, capped, country, bat, bowl, status, team, minRating, sort]);
  const countries = useMemo(() => [...new Set(db?.players.filter(p => p.auction2026).map(p => p.country) ?? [])].sort(), [db]);
  const sel = 'min-h-11 rounded-xl bg-violet-950/80 px-2 text-sm ring-1 ring-neon/30';
  return (
    <div className="stage-bg min-h-[100dvh] pb-28">
      <div className="mx-auto max-w-7xl px-3 py-5">
        <div className="flex flex-wrap items-end gap-2"><h1 className="font-display text-5xl font-extrabold uppercase gold-text">Player database</h1>
          {db && <span className="mb-2 text-sm text-violet-200/70">{list.length} players · IPL data through {db.dataThrough}{db.offline && ' · offline copy'}</span>}</div>
        {error && !db && <p className="text-rose-300">Could not load: {error}</p>}
        <div className="sticky top-0 z-10 -mx-3 mt-3 grid grid-cols-2 gap-2 bg-night/80 px-3 py-2 backdrop-blur sm:grid-cols-4 lg:grid-cols-6 md:top-[52px]">
          <input aria-label="Search player" value={q} onChange={e => setQ(e.target.value)} placeholder="Search name…" className={cx(sel, 'col-span-2 px-3')} />
          <select aria-label="Role" value={role} onChange={e => setRole(e.target.value)} className={sel}><option value="">All roles</option><option value="BAT">Batters</option><option value="WK">Wicketkeepers</option><option value="AR">All-rounders</option><option value="BOWL">Bowlers</option>{['Opening batter', 'Finisher', 'Death-over specialist', 'Swing bowler', 'Leg spinner', 'Off spinner', 'Left-arm spinner', 'Mystery spinner'].map(c => <option key={c}>{c}</option>)}</select>
          <select aria-label="Indian or overseas" value={os} onChange={e => setOs(e.target.value)} className={sel}><option value="">Indian + overseas</option><option value="in">Indian</option><option value="os">Overseas</option></select>
          <select aria-label="Capped" value={capped} onChange={e => setCapped(e.target.value)} className={sel}><option value="">Capped + uncapped</option><option value="true">Capped</option><option value="false">Uncapped</option></select>
          <select aria-label="Country" value={country} onChange={e => setCountry(e.target.value)} className={sel}><option value="">All countries</option>{countries.map(c => <option key={c}>{c}</option>)}</select>
          <select aria-label="Batting style" value={bat} onChange={e => setBat(e.target.value)} className={sel}><option value="">Any batting hand</option><option value="R">Right-hand bat</option><option value="L">Left-hand bat</option></select>
          <select aria-label="Bowling style" value={bowl} onChange={e => setBowl(e.target.value)} className={sel}><option value="">Any bowling style</option>{Object.entries(BOWL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select aria-label="2026 auction status" value={status} onChange={e => setStatus(e.target.value)} className={sel}><option value="">All 2026 statuses</option><option value="retained">Retained</option><option value="sold">Sold at auction</option><option value="unsold">Unsold</option></select>
          <select aria-label="Team" value={team} onChange={e => setTeam(e.target.value)} className={sel}><option value="">All teams</option>{TEAM_CODES.map(t => <option key={t}>{t}</option>)}</select>
          <label className="flex items-center gap-2 text-xs">Rating ≥ {minRating}<input type="range" min={0} max={90} value={minRating} onChange={e => setMinRating(+e.target.value)} className="flex-1 accent-amber-400" /></label>
          <select aria-label="Sort" value={sort} onChange={e => setSort(e.target.value as SortKey)} className={sel}><option value="rating">Sort: rating</option><option value="value">Sort: estimated value</option><option value="base">Sort: base price</option><option value="runs">Sort: IPL runs</option><option value="wkts">Sort: IPL wickets</option><option value="age">Sort: youngest</option><option value="name">Sort: name</option></select>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {list.map(p => (
            <button key={p.id} onClick={() => setOpen(p)} className="panel flex items-center gap-3 p-3 text-left transition hover:ring-1 hover:ring-gold-400/60">
              <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-neon/40 to-magenta/30 font-display text-2xl font-extrabold text-gold-300">{p.valuation.rating}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5"><span className="truncate font-display text-lg font-bold uppercase">{p.name}</span>{p.auction2026?.team && <TeamBadge code={p.auction2026.team as TeamCode} size={20} />}</div>
                <div className="truncate text-xs text-violet-200/70">{countryFlag(p.country)} {p.country} · {p.classifications.slice(0, 2).join(' · ') || p.role}</div>
                <div className="mt-1 flex flex-wrap gap-1"><Chip tone={demandTone(p.valuation.demand) as any}>{p.valuation.demand}</Chip><Chip tone="gold">Est. {formatLakh(p.valuation.estimatedValueLakh)}</Chip>{p.auction2026?.basePriceLakh && <Chip tone="gray">Base {formatLakh(p.auction2026.basePriceLakh)}</Chip>}{p.auction2026?.status === 'sold' && <Chip tone="green">2026: {formatLakh(p.auction2026.priceLakh)}</Chip>}</div>
              </div>
            </button>))}
        </div>
      </div>
      <PlayerProfile player={open} onClose={() => setOpen(null)} />
    </div>
  );
}

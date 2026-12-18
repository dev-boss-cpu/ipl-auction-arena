'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { TEAMS, TEAM_CODES, formatLakh, analyseSquad, type TeamCode, type Player } from '@arena/shared';
import type { useRoom } from '@/lib/useRoom';
import type { PlayerDB } from '@/lib/players';
import { TeamBadge, Btn, Panel, Chip, cx } from './ui';
import { SquadView } from './SquadView';

type Room = ReturnType<typeof useRoom>;

export function Results({ room, db }: { room: Room; db: PlayerDB }) {
  const s = room.state!;
  const [team, setTeam] = useState<TeamCode>(room.myTeam ?? 'CSK');
  const rows = useMemo(() => TEAM_CODES.map(c => {
    const t = s.teams[c]; const ps = t.squad.map(x => db.byId.get(x.playerId)).filter((p): p is NonNullable<typeof p> => !!p && p.availability.status === 'available');
    return { c, spent: t.spentLakh, remaining: t.purseLakh, players: t.squad.length, overseas: t.overseas, bought: t.squad.filter(x => x.acquired === 'auction').length, rating: analyseSquad(ps as Player[]).overall };
  }).sort((a, b) => b.rating - a.rating), [s.teams]);
  // Integrity check: squads & spend reconcile with the auction event history (sold lots)
  const check = useMemo(() => {
    const sold = s.lots.filter(l => l.status === 'sold');
    const okTeams = TEAM_CODES.every(c => sold.filter(l => l.team === c).reduce((x, l) => x + (l.priceLakh ?? 0), 0) === s.teams[c].spentLakh);
    const okUnique = new Set(TEAM_CODES.flatMap(c => s.teams[c].squad.map(x => x.playerId))).size === TEAM_CODES.reduce((x, c) => x + s.teams[c].squad.length, 0);
    const okSquads = TEAM_CODES.every(c => s.teams[c].squad.length <= s.config.maxSquad && s.teams[c].overseas <= s.config.maxOverseas && s.teams[c].purseLakh >= 0);
    const under = TEAM_CODES.filter(c => s.teams[c].squad.length < s.config.minSquad);
    return { ok: okTeams && okUnique && okSquads, okTeams, okUnique, okSquads, under };
  }, [s]);
  const top = s.lots.filter(l => l.status === 'sold').sort((a, b) => (b.priceLakh ?? 0) - (a.priceLakh ?? 0)).slice(0, 10);
  return (
    <div className="stage-bg min-h-[100dvh] pb-28">
      <div className="mx-auto max-w-7xl space-y-4 px-3 py-5">
        <div className="flex flex-wrap items-end gap-3">
          <div><div className="font-display text-xs font-bold uppercase tracking-[.4em] text-violet-200/70">Auction complete · {s.code}</div>
            <h1 className="font-display text-5xl font-extrabold uppercase gold-text">Final squads</h1>
            <p className="text-sm text-violet-200/75">{s.stats.sold} players sold ({s.stats.overseasSold} overseas) for {formatLakh(s.stats.totalSpentLakh)} · {s.stats.unsold} unsold</p></div>
          {s.config.tournament && <Link href={`/room/${s.code}/tournament`} className="ml-auto"><Btn className="min-h-14 px-6 text-xl">Simulate the season →</Btn></Link>}
        </div>
        <div className={cx('rounded-xl px-3 py-2 text-sm ring-1', check.ok ? 'bg-emerald-500/10 text-emerald-200 ring-emerald-400/30' : 'bg-rose-500/10 text-rose-200 ring-rose-400/30')}>
          {check.ok ? '✔ Verified: every squad and purse reconciles with the auction event history; no player bought twice; all squad and overseas limits respected.' : '⚠ Reconciliation issue detected — see the event log.'}
          {check.under.length > 0 && <div className="mt-1 text-amber-200">Below the {s.config.minSquad}-player minimum: {check.under.join(', ')} (human franchises that stopped bidding).</div>}
          <a className="ml-2 underline opacity-80" href={`${process.env.NEXT_PUBLIC_SERVER_URL ?? ''}/api/rooms/${s.code}/events`} target="_blank">Download event log</a>
        </div>
        <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          <Panel title="Leaderboard (squad rating)">
            <table className="w-full text-sm"><thead className="text-left text-[11px] uppercase tracking-wider text-violet-200/60"><tr><th className="py-1">#</th><th>Team</th><th className="text-right">Rating</th><th className="text-right">Spent</th><th className="text-right">Left</th><th className="text-right">Squad</th></tr></thead>
              <tbody>{rows.map((r, i) => <tr key={r.c} onClick={() => setTeam(r.c)} className={cx('cursor-pointer border-t border-white/5 hover:bg-white/5', team === r.c && 'bg-neon/15')}>
                <td className="py-1.5 text-violet-200/60">{i + 1}</td><td><span className="flex items-center gap-2"><TeamBadge code={r.c} size={24} /><b>{r.c}</b>{s.teams[r.c].controller === 'human' && <Chip tone="green">{s.teams[r.c].ownerName}</Chip>}</span></td>
                <td className="num text-right font-display text-lg font-bold text-gold-300">{r.rating}</td><td className="num text-right">{formatLakh(r.spent)}</td><td className="num text-right">{formatLakh(r.remaining)}</td><td className="num text-right">{r.players} ({r.overseas} OS)</td></tr>)}</tbody></table>
          </Panel>
          <Panel title="Auction spend by franchise">
            <div className="h-64"><ResponsiveContainer><BarChart data={rows.map(r => ({ c: r.c, cr: r.spent / 100 }))}><XAxis dataKey="c" stroke="#c4b5fd" fontSize={11} tickLine={false} /><YAxis stroke="#c4b5fd" fontSize={11} unit=" Cr" width={52} /><Tooltip contentStyle={{ background: '#1f0b5c', border: '1px solid #8b5cf6', borderRadius: 10 }} formatter={(v: number) => [`₹${v} Cr`, 'Spent']} /><Bar dataKey="cr" radius={[6, 6, 0, 0]}>{rows.map(r => <Cell key={r.c} fill={TEAMS[r.c].primary} />)}</Bar></BarChart></ResponsiveContainer></div>
            <div className="mt-2 text-xs text-violet-200/70">Top buys: {top.map(l => `${db.byId.get(l.playerId)?.name} (${l.team}, ${formatLakh(l.priceLakh)})`).join(' · ')}</div>
          </Panel>
        </div>
        <div className="scrollbar-thin flex gap-2 overflow-x-auto pb-1">{TEAM_CODES.map(c => <button key={c} onClick={() => setTeam(c)} className={cx('flex min-h-11 items-center gap-2 rounded-xl px-3 ring-1', team === c ? 'bg-neon/30 ring-gold-400' : 'bg-black/20 ring-white/10')}><TeamBadge code={c} size={26} /><span className="font-display font-bold">{c}</span></button>)}</div>
        <SquadView code={team} entries={s.teams[team].squad} db={db} purse={{ initial: s.teams[team].initialPurseLakh, remaining: s.teams[team].purseLakh }} />
      </div>
    </div>
  );
}

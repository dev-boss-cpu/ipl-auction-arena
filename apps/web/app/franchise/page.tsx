'use client';
import { useMemo, useState } from 'react';
import { TEAM_CODES, type TeamCode } from '@arena/shared';
import { usePlayers } from '@/lib/players';
import { SquadView } from '@/components/SquadView';
import { TeamBadge, cx } from '@/components/ui';

const PURSE: Record<TeamCode, number> = { CSK: 4340, DC: 2180, GT: 1290, KKR: 6430, LSG: 2295, MI: 275, PBKS: 1150, RR: 1605, RCB: 1640, SRH: 2550 };
export default function Franchises() {
  const { db } = usePlayers(); const [team, setTeam] = useState<TeamCode>('CSK');
  const entries = useMemo(() => db?.players.filter(p => p.auction2026 && p.auction2026.team === team && p.auction2026.status !== 'unsold').map(p => ({ playerId: p.id, priceLakh: p.auction2026!.priceLakh, acquired: p.auction2026!.status === 'retained' ? 'retained' : 'auction' })) ?? [], [db, team]);
  const spent = entries.reduce((x, e) => x + (e.priceLakh ?? 0), 0);
  return (
    <div className="stage-bg min-h-[100dvh] pb-28"><div className="mx-auto max-w-7xl space-y-3 px-3 py-5">
      <h1 className="font-display text-5xl font-extrabold uppercase gold-text">Franchises — real 2026 squads</h1>
      <p className="text-sm text-violet-200/70">Squads after the 16 Dec 2025 auction: official retentions plus auction buys. Your own in-room squads appear on each room&apos;s results screen.</p>
      <div className="scrollbar-thin flex gap-2 overflow-x-auto pb-1">{TEAM_CODES.map(c => <button key={c} onClick={() => setTeam(c)} className={cx('flex min-h-11 items-center gap-2 rounded-xl px-3 ring-1', team === c ? 'bg-neon/30 ring-gold-400' : 'bg-black/20 ring-white/10')}><TeamBadge code={c} size={26} /><span className="font-display font-bold">{c}</span></button>)}</div>
      {db && <SquadView code={team} entries={entries} db={db} purse={{ initial: PURSE[team], remaining: PURSE[team] - spent }} />}
    </div></div>
  );
}

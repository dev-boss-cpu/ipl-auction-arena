'use client';
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { TEAMS, type TournamentResult, type MatchResult, type TeamCode } from '@arena/shared';
import { api, ensureSession } from '@/lib/api';
import { usePlayers } from '@/lib/players';
import { TeamBadge, Btn, Panel, Chip, cx } from '@/components/ui';

export default function TournamentPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params); const C = code.toUpperCase();
  const { db } = usePlayers();
  const [t, setT] = useState<TournamentResult | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<MatchResult | null>(null);
  useEffect(() => { api<TournamentResult>(`/api/rooms/${C}/tournament`).then(setT).catch(() => {}); }, [C]);
  const run = async () => { setBusy(true); setErr(null); try { await ensureSession(); setT(await api(`/api/rooms/${C}/tournament`, { method: 'POST', body: JSON.stringify({ seed: Math.floor(Math.random() * 1e6) }) })); } catch (e: any) { setErr(e.message); } setBusy(false); };
  const nm = (id: string) => db?.byId.get(id)?.name ?? id;
  return (
    <div className="stage-bg min-h-[100dvh] pb-28">
      <div className="mx-auto max-w-7xl space-y-4 px-3 py-5">
        <div className="flex flex-wrap items-end gap-3">
          <div><Link href={`/room/${C}`} className="text-sm text-violet-200/70">← Back to squads</Link><h1 className="font-display text-5xl font-extrabold uppercase gold-text">Season simulation</h1>
            <p className="text-sm text-violet-200/70">Ball-by-ball model calibrated to real IPL 2024–26 scoring. {t && `Seed ${t.seed} — rerun for a new season.`}</p></div>
          <Btn className="ml-auto min-h-14 px-6 text-xl" disabled={busy} onClick={run}>{busy ? 'Simulating 74 matches…' : t ? 'Simulate again' : 'Simulate season'}</Btn>
        </div>
        {err && <div className="rounded-lg bg-rose-500/15 px-3 py-2 text-sm text-rose-200">{err}</div>}
        {t && <>
          <motion.div initial={{ scale: .95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="screen-frame"><div className="screen-inner flex flex-wrap items-center justify-center gap-6 p-6 text-center">
            <TeamBadge code={t.champion} size={110} ring />
            <div><div className="font-display text-sm font-bold uppercase tracking-[.4em] text-violet-200/70">Champions</div><div className="font-display text-5xl font-extrabold uppercase gold-text">{TEAMS[t.champion].name}</div><div className="text-sm text-violet-200/80">beat {TEAMS[t.runnerUp].name} in the final · {t.playoffs[3].margin}</div></div>
          </div></motion.div>
          <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
            <Panel title="Points table">
              <table className="w-full text-sm"><thead className="text-left text-[11px] uppercase tracking-wider text-violet-200/60"><tr><th>#</th><th>Team</th><th className="text-right">P</th><th className="text-right">W</th><th className="text-right">L</th><th className="text-right">NRR</th><th className="text-right">Pts</th></tr></thead>
                <tbody>{t.table.map((s, i) => <tr key={s.team} className={cx('border-t border-white/5', i < 4 && 'bg-gold-400/5')}><td className="py-1.5">{i + 1}</td><td><span className="flex items-center gap-2"><TeamBadge code={s.team} size={24} />{s.team}{i < 4 && <Chip tone="gold">Q</Chip>}</span></td><td className="num text-right">{s.played}</td><td className="num text-right">{s.won}</td><td className="num text-right">{s.lost}</td><td className="num text-right">{s.nrr > 0 ? '+' : ''}{s.nrr.toFixed(3)}</td><td className="num text-right font-display text-lg font-bold text-gold-300">{s.points}</td></tr>)}</tbody></table>
            </Panel>
            <div className="space-y-3">
              <Panel title="Playoffs">{t.playoffs.map(m => <MatchRow key={m.id} m={m} onOpen={setOpen} />)}</Panel>
              <div className="grid grid-cols-2 gap-3">
                <Panel title="Orange Cap"><ol className="space-y-1 text-sm">{t.orangeCap.map((o, i) => <li key={o.playerId} className={cx('flex justify-between', i === 0 && 'font-bold text-orange-300')}><span>{nm(o.playerId)}</span><span className="num">{o.runs}</span></li>)}</ol></Panel>
                <Panel title="Purple Cap"><ol className="space-y-1 text-sm">{t.purpleCap.map((o, i) => <li key={o.playerId} className={cx('flex justify-between', i === 0 && 'font-bold text-fuchsia-300')}><span>{nm(o.playerId)}</span><span className="num">{o.wkts}</span></li>)}</ol></Panel>
              </div>
              <Panel title="Player of the Tournament"><div className="font-display text-2xl font-bold">{nm(t.playerOfTournament.playerId)} <span className="text-base text-violet-200/70">· {t.playerOfTournament.points} MVP pts</span></div></Panel>
            </div>
          </div>
          <Panel title={`League matches (${t.matches.length})`}><div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">{t.matches.map(m => <MatchRow key={m.id} m={m} onOpen={setOpen} />)}</div></Panel>
          <Panel title="Model assumptions"><ul className="list-disc space-y-1 pl-5 text-xs text-violet-200/75">{t.assumptions.map(a => <li key={a}>{a}</li>)}</ul></Panel>
        </>}
      </div>
      {open && <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3" onClick={() => setOpen(null)}><div className="stage-bg scrollbar-thin max-h-[90dvh] w-full max-w-3xl overflow-y-auto rounded-2xl p-4 ring-1 ring-neon/40" onClick={e => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between"><h3 className="font-display text-2xl font-bold">{open.stage === 'league' ? open.id : open.stage}: {open.innings[0].team} v {open.innings[1].team}</h3><button onClick={() => setOpen(null)} className="h-10 w-10 rounded-full bg-white/10">✕</button></div>
        <p className="text-sm text-violet-200/80">{open.venue} · {open.toss.winner} won the toss and chose to {open.toss.decision} · {open.winner ? `${open.winner} won by ${open.margin}` : 'No result'} · Player of the match: {nm(open.playerOfMatch)}</p>
        {open.innings.map(inn => <div key={inn.team} className="mt-3"><div className="font-display text-lg font-bold text-gold-300">{inn.team} {inn.runs}/{inn.wkts} ({Math.floor(inn.balls / 6)}.{inn.balls % 6} ov){inn.impactSub && <span className="ml-2 text-xs text-violet-200/60">Impact: {nm(inn.impactSub)}</span>}</div>
          <table className="w-full text-xs"><tbody>{inn.batting.map(b => <tr key={b.playerId} className="border-t border-white/5"><td className="py-0.5">{nm(b.playerId)}</td><td className="text-violet-200/60">{b.out ? b.how : 'not out'}</td><td className="num text-right font-semibold">{b.runs}</td><td className="num text-right text-violet-200/60">({b.balls})</td></tr>)}</tbody></table>
          <div className="mt-1 text-xs text-violet-200/70">Bowling: {[...inn.bowling].map(b => `${nm(b.playerId)} ${Math.floor(b.balls / 6)}.${b.balls % 6}-${b.runs}-${b.wkts}`).join(' · ')}</div></div>)}
      </div></div>}
    </div>
  );
}
function MatchRow({ m, onOpen }: { m: MatchResult; onOpen: (m: MatchResult) => void }) {
  const [a, b] = m.innings;
  return <button onClick={() => onOpen(m)} className="flex w-full items-center gap-2 rounded-lg bg-black/20 px-2 py-1.5 text-left text-xs hover:bg-white/5"><span className="w-16 text-violet-200/60">{m.stage === 'league' ? m.id : m.stage}</span><TeamBadge code={a.team as TeamCode} size={20} /><span className={cx('num', m.winner === a.team && 'font-bold text-gold-300')}>{a.runs}/{a.wkts}</span><span className="text-violet-200/40">v</span><TeamBadge code={b.team as TeamCode} size={20} /><span className={cx('num', m.winner === b.team && 'font-bold text-gold-300')}>{b.runs}/{b.wkts}</span><span className="ml-auto text-violet-200/60">{m.margin}</span></button>;
}

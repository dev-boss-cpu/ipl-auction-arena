'use client';
import { useState } from 'react';
import { motion } from 'framer-motion';
import { TEAMS, TEAM_CODES, formatLakh, type TeamCode, type RoomConfig } from '@arena/shared';
import type { useRoom } from '@/lib/useRoom';
import type { PlayerDB } from '@/lib/players';
import { TeamBadge, Btn, Chip, Panel, cx } from './ui';

type Room = ReturnType<typeof useRoom>;
const PURSE_2026: Record<TeamCode, number> = { CSK: 4340, DC: 2180, GT: 1290, KKR: 6430, LSG: 2295, MI: 275, PBKS: 1150, RR: 1605, RCB: 1640, SRH: 2550 };

export function Lobby({ room, db }: { room: Room; db: PlayerDB }) {
  const s = room.state!; const [msg, setMsg] = useState<string | null>(null); const [copied, setCopied] = useState(false);
  const link = typeof window !== 'undefined' ? `${location.origin}/join?code=${s.code}` : '';
  const c = s.config;
  const set = async (patch: Partial<RoomConfig>) => { const r = await room.config(patch); if (!r.ok) setMsg(r.error ?? 'Could not update'); };
  const claim = async (t: TeamCode) => { const r = await room.claim(t); setMsg(r.ok ? null : r.error ?? 'Could not claim'); };
  const retainedCount = (t: TeamCode) => db.players.filter(p => p.auction2026?.status === 'retained' && p.auction2026.team === t).length;
  const share = async () => { try { if (navigator.share) await navigator.share({ title: 'Join my IPL auction', text: `Room code ${s.code}`, url: link }); else { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } } catch {} };
  const humans = TEAM_CODES.filter(t => s.teams[t].controller === 'human').length;

  return (
    <div className="stage-bg min-h-[100dvh] pb-28">
      <div className="mx-auto max-w-6xl px-3 py-5">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="font-display text-xs font-bold uppercase tracking-[.4em] text-violet-200/70">{s.name} · {c.mode === 'recreation' ? 'Mode A — IPL 2026 Recreation' : 'Mode B — Custom Auction'}</div>
            <div className="mt-1 flex items-center gap-3"><span className="font-display text-6xl font-extrabold tracking-[.25em] gold-text">{s.code}</span><Btn variant="ghost" onClick={share}>{copied ? 'Link copied' : 'Invite friends'}</Btn></div>
            <p className="mt-1 text-sm text-violet-200/70">Share the code — friends join from any phone, tablet or computer. {humans} human / {10 - humans} AI franchises.</p>
          </div>
          {room.isHost && <Btn className="ml-auto min-h-14 px-8 text-2xl" onClick={async () => { const r = await room.start(); if (!r.ok) setMsg(r.error ?? 'Could not start'); }}>Start auction</Btn>}
          {!room.isHost && <div className="ml-auto rounded-xl bg-black/30 px-4 py-3 text-sm text-violet-100/80 ring-1 ring-white/10">Waiting for the host to start…</div>}
        </div>
        {msg && <div className="mt-3 rounded-lg bg-rose-500/15 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-400/30">{msg}</div>}

        <h2 className="mt-6 font-display text-xl font-bold uppercase tracking-[.2em] text-gold-300">Choose your franchise</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {TEAM_CODES.map(t => {
            const team = s.teams[t]; const mine = room.myTeam === t; const taken = team.controller === 'human' && !mine;
            const purse = c.mode === 'recreation' || (c.useRetentions && c.purseLakh == null) ? PURSE_2026[t] : c.purseLakh ?? 12000;
            return (
              <motion.button key={t} whileHover={{ y: -3 }} whileTap={{ scale: .98 }} disabled={taken} onClick={() => (mine ? room.release() : claim(t))}
                className={cx('relative overflow-hidden rounded-2xl p-3 text-left ring-1 transition', mine ? 'ring-2 ring-gold-400 shadow-gold' : taken ? 'opacity-60 ring-white/10' : 'ring-white/15 hover:ring-neon')}
                style={{ background: `linear-gradient(160deg, ${TEAMS[t].primary}cc, ${TEAMS[t].secondary}aa 55%, #12063acc)` }}>
                <div className="flex items-center gap-2"><TeamBadge code={t} size={44} /><div className="font-display text-2xl font-extrabold">{t}</div></div>
                <div className="mt-2 text-xs font-semibold text-white/90">{TEAMS[t].name}</div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {team.controller === 'human' ? <Chip tone="green">{mine ? 'You' : team.ownerName}</Chip> : <Chip tone="gray">AI · {TEAMS[t].personality}</Chip>}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1 text-[11px] text-white/85"><span>Purse <b className="num">{formatLakh(purse)}</b></span><span>{c.mode === 'recreation' || c.useRetentions ? `${retainedCount(t)} retained` : 'Empty squad'}</span></div>
                {room.isHost && team.controller === 'human' && !mine && <span className="mt-1 block text-[10px] text-white/60">Assigned to {team.ownerName}</span>}
              </motion.button>);
          })}
        </div>

        <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_1.4fr]">
          <Panel title={`Participants (${s.participants.length})`}>
            <ul className="space-y-1.5">{s.participants.map(p => (
              <li key={p.id} className="flex items-center gap-2 rounded-lg bg-black/20 px-2 py-1.5 text-sm">
                <span className={cx('h-2 w-2 rounded-full', p.connected ? 'bg-emerald-400' : 'bg-white/30')} />{p.name}{p.isHost && <Chip tone="gold">Host</Chip>}{p.id === room.me && <Chip>You</Chip>}
                <span className="ml-auto">{p.team ? <TeamBadge code={p.team} size={24} /> : <span className="text-xs text-violet-200/50">no team</span>}</span>
                {room.isHost && p.id !== room.me && <select aria-label={`Assign ${p.name}`} className="rounded bg-violet-900 px-1 py-1 text-xs" value={p.team ?? ''} onChange={e => e.target.value && room.claim(e.target.value as TeamCode, p.id).then(r => !r.ok && setMsg(r.error ?? ''))}><option value="">Assign…</option>{TEAM_CODES.filter(t => s.teams[t].controller === 'ai' || s.teams[t].ownerId === p.id).map(t => <option key={t}>{t}</option>)}</select>}
              </li>))}</ul>
          </Panel>
          <Panel title="Auction settings" right={!room.isHost && <Chip tone="gray">Host only</Chip>}>
            <fieldset disabled={!room.isHost} className="grid gap-3 sm:grid-cols-2">
              <Field label="Auction mode"><select value={c.mode} onChange={e => set({ mode: e.target.value as any })} className="inp"><option value="recreation">A — Recreate the real IPL 2026 auction</option><option value="custom">B — Custom auction (live stats)</option></select></Field>
              <Field label="AI difficulty"><select value={c.aiDifficulty} onChange={e => set({ aiDifficulty: e.target.value as any })} className="inp" disabled={c.mode === 'recreation'}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option><option value="expert">Expert</option></select></Field>
              <Field label={`Bid timer: ${c.timerSec}s`}><input type="range" min={3} max={30} value={c.timerSec} onChange={e => set({ timerSec: +e.target.value })} className="w-full accent-amber-400" /></Field>
              <Field label="Bid increment"><select value={c.incrementOverrideLakh ?? ''} onChange={e => set({ incrementOverrideLakh: e.target.value ? +e.target.value : null })} className="inp" disabled={c.mode === 'recreation'}><option value="">Official ladder (5L / 10L / 20L)</option><option value="10">Flat ₹10 L</option><option value="25">Flat ₹25 L</option><option value="50">Flat ₹50 L</option></select></Field>
              {c.mode === 'custom' && <>
                <Field label="Retentions"><select value={String(c.useRetentions)} onChange={e => set({ useRetentions: e.target.value === 'true' })} className="inp"><option value="true">Keep real 2026 retentions (mini-auction)</option><option value="false">No retentions (mega-auction)</option></select></Field>
                <Field label="Purse per team"><select value={c.purseLakh ?? ''} onChange={e => set({ purseLakh: e.target.value ? +e.target.value : null })} className="inp"><option value="">{c.useRetentions ? 'Real 2026 remaining purses' : '₹120 Cr (2025-27 purse)'}</option>{[2000, 5000, 8000, 12000, 15000].map(v => <option key={v} value={v}>{formatLakh(v)}</option>)}</select></Field>
                <Field label="Player order"><select value={c.order} onChange={e => set({ order: e.target.value as any })} className="inp"><option value="sets">Auction sets (marquee → capped → uncapped)</option><option value="official">Official 2026 catalogue order</option><option value="random">Random</option></select></Field>
                <Field label={`Squad limits: ${c.minSquad}–${c.maxSquad}, ${c.maxOverseas} overseas`}><div className="flex gap-2"><input aria-label="Max squad" type="number" min={15} max={30} value={c.maxSquad} onChange={e => set({ maxSquad: +e.target.value })} className="inp w-20" /><input aria-label="Max overseas" type="number" min={0} max={12} value={c.maxOverseas} onChange={e => set({ maxOverseas: +e.target.value })} className="inp w-20" /></div></Field>
                <Toggle label="Accelerated round for unsold players" on={c.acceleratedRound} set={v => set({ acceleratedRound: v })} />
              </>}
              <Toggle label="Allow late joiners" on={c.allowLateJoin} set={v => set({ allowLateJoin: v })} />
              <Toggle label="Show AI reasoning in commentary" on={c.showAiReasoning} set={v => set({ showAiReasoning: v })} />
              <Toggle label="Enable tournament mode" on={c.tournament} set={v => set({ tournament: v })} />
            </fieldset>
            {c.mode === 'recreation' && <p className="mt-3 rounded-lg bg-neon/10 p-2 text-xs text-violet-100/80 ring-1 ring-neon/30">Recreation uses the actual 2026 catalogue order, base prices, retained squads and purses. AI franchises follow the verified real outcome (winner &amp; underbidder) — outbid them to rewrite history.</p>}
          </Panel>
        </div>
      </div>
      <style jsx global>{`.inp{width:100%;min-height:42px;border-radius:10px;background:rgba(22,7,67,.8);border:1px solid rgba(139,92,246,.4);padding:6px 10px;font-size:14px}`}</style>
    </div>
  );
}
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block text-xs font-semibold text-violet-200/80"><span className="mb-1 block">{label}</span>{children}</label>; }
function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={on} onClick={() => set(!on)} className="flex min-h-11 items-center justify-between gap-2 rounded-lg bg-black/20 px-3 text-left text-sm ring-1 ring-white/10"><span>{label}</span><span className={cx('relative h-6 w-11 rounded-full transition', on ? 'bg-gold-400' : 'bg-white/20')}><span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all', on ? 'left-[22px]' : 'left-0.5')} /></span></button>;
}

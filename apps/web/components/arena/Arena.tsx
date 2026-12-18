'use client';
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  TEAMS, TEAM_CODES, nextBid, formatLakh, maxLegalBid, validateBid, buildPlan, needKeys, NEED_LABEL, RULES_2026, REJECTION_TEXT,
  type TeamCode, type Player, type BidRejection,
} from '@arena/shared';
import type { useRoom } from '@/lib/useRoom';
import type { PlayerDB, PlayerX } from '@/lib/players';
import { useSettings, keyLabel } from '@/lib/settings';
import { sfx, haptic } from '@/lib/sound';
import { TeamBadge, PlayerAvatar, Chip, Btn, Meter, countryFlag, cx, Stat } from '../ui';
import { PlayerProfile, ValuationBlock } from '../PlayerProfile';

type Room = ReturnType<typeof useRoom>;
const ROLE: Record<string, string> = { BAT: 'Batter', WK: 'Wicketkeeper-batter', AR: 'All-rounder', BOWL: 'Bowler', UNKNOWN: 'Role unverified' };

function useNow(serverNow: () => number, fps = 20) {
  const [n, setN] = useState(() => serverNow());
  useEffect(() => { const i = setInterval(() => setN(serverNow()), 1000 / fps); return () => clearInterval(i); }, [serverNow, fps]);
  return n;
}
function useMedia(q: string) { const [m, setM] = useState(false); useEffect(() => { const mq = matchMedia(q); const f = () => setM(mq.matches); f(); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, [q]); return m; }

export function Arena({ room, db }: { room: Room; db: PlayerDB }) {
  const s = room.state!;
  const [settings, setSettings] = useSettings();
  const [profile, setProfile] = useState<PlayerX | null>(null);
  const [drawer, setDrawer] = useState<'teams' | 'stats' | 'log' | null>(null);
  const [tab, setTab] = useState<'teams' | 'stats' | 'log'>('stats');
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const [lastResult, setLastResult] = useState<{ seq: number; status: string; team: TeamCode | null; price: number | null; playerId: string } | null>(null);
  const desktop = useMedia('(min-width: 1100px) and (min-height: 640px)');
  const landscape = useMedia('(orientation: landscape)');
  const now = useNow(room.serverNow);
  const live = s.live; const player = live ? db.byId.get(live.playerId) ?? null : null;
  const recreation = s.config.mode === 'recreation';
  const prevSeq = useRef<number | null>(null);

  useEffect(() => {
    if (prevSeq.current != null && live?.seq !== prevSeq.current) {
      const lot = s.lots.find(l => l.seq === prevSeq.current);
      if (lot && (lot.status === 'sold' || lot.status === 'unsold')) { setLastResult({ seq: lot.seq, status: lot.status, team: lot.team, price: lot.priceLakh, playerId: lot.playerId }); setTimeout(() => setLastResult(r => (r?.seq === lot.seq ? null : r)), 2500); }
    }
    prevSeq.current = live?.seq ?? null;
  }, [live?.seq, s.lots]);

  const flash = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => { setToast({ text, tone }); setTimeout(() => setToast(t => (t?.text === text ? null : t)), 2200); }, []);

  // ---- my bidding position
  const my = room.myTeam ? s.teams[room.myTeam] : null;
  const next = live ? nextBid(live.bidLakh, live.basePriceLakh, RULES_2026, s.config.incrementOverrideLakh) : 0;
  const open = !!live && now >= live.biddingOpensAt && now <= live.deadline && s.status === 'running';
  const rejection: BidRejection | 'NOT_OPEN' | 'NO_TEAM' | 'LEADING' | 'PASSED' | null = !my ? 'NO_TEAM' : !live ? 'AUCTION_NOT_ACTIVE' : s.status === 'paused' ? 'PAUSED' : !open ? 'NOT_OPEN' : live.bidder === my.code ? 'LEADING' : live.passed.includes(my.code) ? 'PASSED'
    : validateBid({ size: my.squad.length, overseas: my.overseas, purseLakh: my.purseLakh }, live.overseas, next, { ...RULES_2026, minSquad: s.config.minSquad }, { maxSquad: s.config.maxSquad, maxOverseas: s.config.maxOverseas });
  const canBid = rejection === null;
  const ladder = useMemo(() => { if (!live) return []; const out: number[] = []; let x = next; for (let i = 0; i < 6; i++) { out.push(x); x = nextBid(x, live.basePriceLakh, RULES_2026, s.config.incrementOverrideLakh); } return out; }, [live?.bidLakh, live?.seq, next]);

  const doBid = useCallback(async (amount: number) => {
    if (!live) return;
    const r = await room.bid(live.seq, amount, live.bidLakh ?? 0);
    if (r.ok) { haptic(25); flash(`Paddle up — ${formatLakh(amount)}`); }
    else { haptic([10, 40, 10]); flash(REJECTION_TEXT[r.code as BidRejection] ?? r.error ?? 'Bid rejected', 'err'); }
  }, [live?.seq, live?.bidLakh, room, flash]);

  // ---- keyboard shortcuts (never fire while typing)
  const bidBtn = useRef<{ trigger: () => void } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement; if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      const k = settings.shortcuts; const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === k.bid.toLowerCase() || (k.bid === ' ' && e.key === ' ')) { e.preventDefault(); bidBtn.current?.trigger(); }
      else if (key === k.close) { setProfile(null); setDrawer(null); }
      else if (key === k.mute.toLowerCase()) { setSettings({ sound: !settings.sound }); flash(settings.sound ? 'Sound off' : 'Sound on'); }
      else if (key === k.panels) { e.preventDefault(); setTab(t => (t === 'stats' ? 'log' : t === 'log' ? 'teams' : 'stats')); }
      else if (key === k.bidControls.toLowerCase()) { document.getElementById('bid-console')?.focus(); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [settings, flash, setSettings]);

  // countdown beeps
  const remaining = live ? Math.max(0, live.deadline - now) : 0;
  const lastBeep = useRef(0);
  useEffect(() => { if (!live || now < live.biddingOpensAt || s.status !== 'running') return; const sec = Math.ceil(remaining / 1000); if (sec <= 3 && sec > 0 && sec !== lastBeep.current) { lastBeep.current = sec; sfx.beep(); } if (sec > 3) lastBeep.current = 0; }, [remaining, live, now, s.status]);

  const stage = <Stage room={room} player={player} now={now} lastResult={lastResult} db={db} onProfile={() => player && setProfile(player as PlayerX)} compact={!desktop} />;
  const teams = <TeamTables room={room} />;
  const stats = player ? <StatsPanel room={room} player={player as PlayerX} db={db} recreation={recreation} /> : <Waiting room={room} db={db} />;
  const log = <Commentary room={room} show={settings.commentary} />;
  const consoleEl = <BidConsole room={room} next={next} ladder={ladder} canBid={canBid} rejection={rejection} onBid={doBid} triggerRef={bidBtn} holdCr={settings.holdToConfirmCr} flash={flash} />;

  return (
    <div className="stage-bg relative min-h-[100dvh] overflow-hidden">
      <div className="pointer-events-none absolute inset-0 led-wall opacity-60" />
      <div className="spotlight left-[8%] rotate-[18deg] animate-pulseGlow" /><div className="spotlight right-[8%] -rotate-[18deg] animate-pulseGlow" />
      <TopBar room={room} onMenu={() => setDrawer('log')} />

      {desktop ? (
        <div className="relative mx-auto grid max-w-[1600px] grid-cols-[290px_1fr_360px] gap-3 px-3 pb-3" style={{ height: 'calc(100dvh - 64px)' }}>
          <div className="scrollbar-thin min-h-0 overflow-y-auto">{teams}</div>
          <div className="flex min-h-0 flex-col gap-3">{stage}{consoleEl}<div className="min-h-0 flex-1">{log}</div></div>
          <div className="scrollbar-thin min-h-0 overflow-y-auto">{stats}</div>
        </div>
      ) : landscape ? (
        // Mobile landscape HUD: stage centre, collapsible side panels, touch control bar at the bottom
        <div className="relative flex flex-col px-2" style={{ height: 'calc(100dvh - 52px)' }}>
          <div className="flex min-h-0 flex-1 gap-2">
            <button className="panel my-1 w-11 shrink-0 font-display text-xs font-bold uppercase tracking-widest [writing-mode:vertical-rl]" onClick={() => setDrawer('teams')} aria-label="Show franchises">Teams</button>
            <div className="min-h-0 flex-1">{stage}</div>
            <button className="panel my-1 w-11 shrink-0 font-display text-xs font-bold uppercase tracking-widest [writing-mode:vertical-rl]" onClick={() => setDrawer('stats')} aria-label="Show player stats">Stats</button>
          </div>
          <div style={{ paddingBottom: 'var(--safe-b)' }}>{consoleEl}</div>
        </div>
      ) : (
        // Mobile portrait: compact stage, tabbed panels, fixed bottom bid bar
        <div className="relative flex flex-col gap-2 px-2 pb-[190px]">
          {stage}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/30 p-1">{(['stats', 'teams', 'log'] as const).map(t => <button key={t} onClick={() => setTab(t)} className={cx('min-h-10 rounded-lg font-display text-sm font-bold uppercase tracking-wider', tab === t ? 'bg-neon/40 text-gold-300' : 'text-violet-200/70')}>{t === 'log' ? 'Live feed' : t}</button>)}</div>
          <div>{tab === 'stats' ? stats : tab === 'teams' ? teams : <div className="h-[50vh]">{log}</div>}</div>
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gold-400/30 bg-night/95 px-2 pt-2 backdrop-blur" style={{ paddingBottom: 'calc(8px + var(--safe-b))' }}>{consoleEl}</div>
        </div>
      )}

      <AnimatePresence>{drawer && !desktop && (
        <motion.div className="fixed inset-0 z-40 bg-black/50" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDrawer(null)}>
          <motion.div onClick={e => e.stopPropagation()} initial={{ x: drawer === 'teams' ? '-100%' : '100%' }} animate={{ x: 0 }} exit={{ x: drawer === 'teams' ? '-100%' : '100%' }}
            className={cx('stage-bg scrollbar-thin absolute top-0 h-full w-[min(380px,85vw)] overflow-y-auto p-2', drawer === 'teams' ? 'left-0' : 'right-0')}>
            {drawer === 'teams' ? teams : drawer === 'stats' ? stats : <div className="h-full">{log}</div>}
          </motion.div>
        </motion.div>)}</AnimatePresence>

      <AnimatePresence>{toast && (
        <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} role="status"
          className={cx('fixed left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-sm font-semibold shadow-lg', toast.tone === 'ok' ? 'bg-gold-400 text-violet-950' : 'bg-rose-600 text-white')} style={{ bottom: desktop ? 24 : 210 }}>{toast.text}</motion.div>)}</AnimatePresence>
      <PlayerProfile player={profile} onClose={() => setProfile(null)} asOf2025={recreation} />
    </div>
  );
}

// ============================================================================ top bar
function TopBar({ room, onMenu }: { room: Room; onMenu: () => void }) {
  const s = room.state!; const my = room.myTeam ? s.teams[room.myTeam] : null;
  const lot = s.live ? s.lots.find(l => l.seq === s.live!.seq) : null;
  const done = s.lots.filter(l => l.status === 'sold' || l.status === 'unsold').length;
  const dot = { online: 'bg-emerald-400', connecting: 'bg-amber-400', reconnecting: 'bg-amber-400 animate-pulse', offline: 'bg-rose-500' }[room.conn];
  return (
    <header className="relative z-20 flex items-center gap-2 px-3 py-2" style={{ paddingTop: 'calc(8px + var(--safe-t))' }}>
      <a href="/" className="hidden font-display text-lg font-extrabold uppercase tracking-[.14em] gold-text sm:block">Auction Arena</a>
      <span className="rounded-lg bg-black/30 px-2 py-1 font-display text-sm font-bold tracking-[.25em] ring-1 ring-gold-400/40" title="Room code">{s.code}</span>
      <span className="hidden rounded-lg bg-black/30 px-2 py-1 text-xs text-violet-100/80 ring-1 ring-white/10 md:inline">{lot ? `Lot ${lot.seq} · ${lot.set}` : 'Between lots'} · {done}/{s.lots.length} · Round {s.round}</span>
      <span className={cx('h-2.5 w-2.5 rounded-full', dot)} title={`Connection: ${room.conn}`} aria-label={`Connection ${room.conn}`} />
      {s.status === 'paused' && <Chip tone="red">PAUSED</Chip>}
      <div className="ml-auto flex items-center gap-2">
        {my && <span className="flex items-center gap-2 rounded-xl bg-black/30 px-2 py-1 ring-1 ring-gold-400/30"><TeamBadge code={my.code} size={26} /><span className="num font-display text-lg font-bold text-gold-300">{formatLakh(my.purseLakh)}</span><span className="hidden text-xs text-violet-200/70 sm:inline">{my.squad.length}/{s.config.maxSquad} · OS {my.overseas}/{s.config.maxOverseas}</span></span>}
        {room.isHost && (s.status === 'running' ? <Btn variant="ghost" className="min-h-9 px-3 text-sm" onClick={() => room.pause()}>Pause</Btn> : s.status === 'paused' ? <Btn className="min-h-9 px-3 text-sm" onClick={() => room.resume()}>Resume</Btn> : null)}
        <a href="/settings" className="grid h-9 w-9 place-items-center rounded-lg bg-white/5 ring-1 ring-white/10" aria-label="Settings">⚙</a>
      </div>
    </header>
  );
}

// ============================================================================ stage (LED screen)
function Stage({ room, player, now, lastResult, db, onProfile, compact }: { room: Room; player: Player | null; now: number; lastResult: { status: string; team: TeamCode | null; price: number | null; playerId: string } | null; db: PlayerDB; onProfile: () => void; compact: boolean }) {
  const s = room.state!; const l = s.live;
  const total = s.config.timerSec * 1000;
  const intro = !!l && now < l.biddingOpensAt;
  const remaining = l ? Math.max(0, l.deadline - now) : 0;
  const frac = intro ? 1 : Math.min(1, remaining / total);
  const phase = !l ? '' : intro ? 'NEXT UP' : remaining <= 1200 ? 'GOING TWICE…' : remaining <= 2600 ? 'GOING ONCE…' : l.bidder ? 'BIDDING' : 'OPEN FOR BIDS';
  const bidder = l?.bidder ? TEAMS[l.bidder] : null;
  const resultPlayer = lastResult ? db.byId.get(lastResult.playerId) : null;
  const size = compact ? 112 : 190;
  return (
    <div className="screen-frame shrink-0">
      <div className="screen-inner relative led-lines">
        <div className="pointer-events-none absolute inset-0 overflow-hidden"><div className="absolute inset-y-0 w-1/3 animate-sweep bg-gradient-to-r from-transparent via-white/[.04] to-transparent" /></div>
        {bidder && <div className="pointer-events-none absolute inset-0 transition-colors duration-500" style={{ background: `radial-gradient(500px 220px at 50% 100%, ${bidder.primary}40, transparent 70%)` }} />}
        <AnimatePresence mode="wait">
          {player && l ? (
            <motion.div key={l.seq} initial={{ opacity: 0, y: 16, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -16 }} transition={{ duration: .35 }}
              className={cx('relative grid items-center gap-4 p-4', compact ? 'grid-cols-[auto_1fr]' : 'grid-cols-[auto_1fr_auto] p-6')}>
              <button onClick={onProfile} className="relative rounded-3xl" aria-label={`Open ${player.name} profile`}>
                <PlayerAvatar player={player} size={size} team={l.bidder} />
                <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-gold-400 px-2 py-0.5 font-display text-[11px] font-bold uppercase tracking-wider text-violet-950">Profile ↗</span>
              </button>
              <div className={cx('min-w-0', compact && 'pr-14')}>
                <div className="font-display text-xs font-bold uppercase tracking-[.3em] text-gold-300/90">{phase}</div>
                <h1 className={cx('font-display font-extrabold uppercase leading-[.95] tracking-wide text-white drop-shadow', compact ? 'text-3xl' : 'text-5xl xl:text-6xl')}>{player.name}</h1>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-violet-100/85">
                  <span>{countryFlag(player.country)} {player.country}</span><span className="opacity-40">•</span><span>{player.classifications[0] ?? ROLE[player.role]}</span>
                  {player.overseas && <Chip tone="gold">Overseas</Chip>}{player.capped === false && <Chip tone="green">Uncapped</Chip>}
                </div>
                <div className={cx('mt-3 flex items-end gap-5', compact && 'mt-2 gap-3')}>
                  <div><div className="text-[10px] uppercase tracking-[.2em] text-violet-200/60">Base price</div><div className="num font-display text-xl font-bold">{formatLakh(l.basePriceLakh)}</div></div>
                  <div>
                    <div className="text-[10px] uppercase tracking-[.2em] text-violet-200/60">{l.bidLakh ? 'Current bid' : 'Opening bid'}</div>
                    <motion.div key={l.bidLakh ?? 0} initial={{ scale: 1.25, opacity: .4 }} animate={{ scale: 1, opacity: 1 }} className={cx('num font-display font-extrabold leading-none gold-text', compact ? 'text-4xl' : 'text-6xl xl:text-7xl')}>{formatLakh(l.bidLakh ?? l.basePriceLakh)}</motion.div>
                  </div>
                </div>
                <div className="mt-2 h-9">{bidder ? (
                  <motion.div key={l.bidder} initial={{ x: -20, opacity: 0 }} animate={{ x: 0, opacity: 1 }} className="inline-flex items-center gap-2 rounded-full py-1 pl-1 pr-3" style={{ background: `linear-gradient(90deg, ${bidder.primary}, ${bidder.secondary})` }}>
                    <TeamBadge code={l.bidder!} size={28} /><span className="font-display text-base font-bold uppercase tracking-wide text-white drop-shadow">{bidder.name}</span>
                    <motion.span initial={{ rotate: -30, y: 6 }} animate={{ rotate: 0, y: 0 }} className="text-lg" aria-hidden>🏓</motion.span>
                  </motion.div>) : <span className="text-sm text-violet-200/60">{intro ? 'Auctioneer introducing the lot…' : 'Waiting for the first paddle'}</span>}</div>
              </div>
              {!compact && <Countdown frac={frac} remaining={remaining} intro={intro} />}
              {compact && <div className="absolute right-3 top-3"><Countdown frac={frac} remaining={remaining} intro={intro} small /></div>}
            </motion.div>
          ) : (
            <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className={cx('grid place-items-center text-center', compact ? 'h-44' : 'h-72')}>
              <div><div className="font-display text-sm font-bold uppercase tracking-[.4em] text-gold-300">{s.status === 'paused' ? 'Auction paused' : 'The auctioneer is preparing the next lot'}</div><div className="mt-2 text-sm text-violet-200/60">{s.stats.sold} sold · {formatLakh(s.stats.totalSpentLakh)} spent</div></div>
            </motion.div>)}
        </AnimatePresence>
        <AnimatePresence>{lastResult && (
          <motion.div className="absolute inset-0 z-10 grid place-items-center bg-black/45" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div initial={{ scale: 2.6, rotate: -18, opacity: 0 }} animate={{ scale: 1, rotate: -8, opacity: 1 }} transition={{ type: 'spring', damping: 11, stiffness: 180 }}
              className={cx('rounded-2xl border-[6px] px-8 py-3 text-center font-display font-extrabold uppercase', lastResult.status === 'sold' ? 'border-gold-400 text-gold-300' : 'border-white/40 text-white/70')}
              style={lastResult.status === 'sold' && lastResult.team ? { boxShadow: `0 0 80px ${TEAMS[lastResult.team].primary}`, background: `${TEAMS[lastResult.team].primary}55` } : undefined}>
              <div className={compact ? 'text-5xl' : 'text-8xl'}>{lastResult.status === 'sold' ? 'SOLD' : 'UNSOLD'}</div>
              {lastResult.status === 'sold' && lastResult.team && <div className="mt-1 flex items-center justify-center gap-2 text-xl tracking-wide text-white"><TeamBadge code={lastResult.team} size={34} />{TEAMS[lastResult.team].short} · {formatLakh(lastResult.price)}</div>}
              {resultPlayer && <div className="mt-1 text-sm tracking-[.2em] text-white/80">{resultPlayer.name}</div>}
            </motion.div>
            {lastResult.status === 'sold' && <Confetti color={lastResult.team ? TEAMS[lastResult.team].primary : '#f8cf55'} />}
          </motion.div>)}</AnimatePresence>
      </div>
    </div>
  );
}

function Confetti({ color }: { color: string }) {
  const bits = useMemo(() => Array.from({ length: 36 }, (_, i) => ({ x: (Math.random() - .5) * 700, y: -Math.random() * 260 - 60, r: Math.random() * 720, c: i % 3 === 0 ? '#f8cf55' : i % 3 === 1 ? color : '#fff', d: Math.random() * .2 })), [color]);
  return <div className="pointer-events-none absolute inset-0 grid place-items-center">{bits.map((b, i) => <motion.span key={i} className="absolute h-2 w-3 rounded-sm" style={{ background: b.c }} initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }} animate={{ x: b.x, y: [b.y, b.y + 320], rotate: b.r, opacity: 0 }} transition={{ duration: 1.8, delay: b.d, ease: 'easeOut' }} />)}</div>;
}

function Countdown({ frac, remaining, intro, small }: { frac: number; remaining: number; intro: boolean; small?: boolean }) {
  const R = small ? 22 : 54; const C = 2 * Math.PI * R; const sz = (R + 8) * 2;
  const danger = !intro && remaining < 3000;
  return (
    <div className="relative grid place-items-center" style={{ width: sz, height: sz }} role="timer" aria-label={intro ? 'Bidding opens soon' : `${Math.ceil(remaining / 1000)} seconds left`}>
      <svg width={sz} height={sz} className="-rotate-90"><circle cx={sz / 2} cy={sz / 2} r={R} stroke="rgba(255,255,255,.12)" strokeWidth={small ? 4 : 8} fill="none" />
        <circle cx={sz / 2} cy={sz / 2} r={R} stroke={danger ? '#f43f5e' : '#f8cf55'} strokeWidth={small ? 4 : 8} fill="none" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} style={{ transition: 'stroke-dashoffset .1s linear, stroke .3s' }} /></svg>
      <div className="absolute text-center"><div className={cx('num font-display font-extrabold leading-none', small ? 'text-lg' : 'text-4xl', danger ? 'text-rose-400' : 'text-white')}>{intro ? '—' : Math.ceil(remaining / 1000)}</div>{!small && <div className="text-[10px] uppercase tracking-[.2em] text-violet-200/60">{intro ? 'ready' : 'secs'}</div>}</div>
    </div>
  );
}

// ============================================================================ franchise tables
function TeamTables({ room }: { room: Room }) {
  const s = room.state!; const l = s.live;
  return (
    <section className="panel p-2" aria-label="Franchise tables">
      <h3 className="mb-2 px-1 font-display text-sm font-bold uppercase tracking-[.18em] text-gold-300">Franchise tables</h3>
      <ul className="space-y-1.5">
        {TEAM_CODES.map(c => {
          const t = s.teams[c]; const leading = l?.bidder === c; const out = l?.passed.includes(c); const mine = room.myTeam === c;
          const bidHere = l?.bids.some(b => b.team === c);
          return (
            <li key={c} className={cx('relative overflow-hidden rounded-xl p-2 ring-1 transition-all', leading ? 'bg-white/10 ring-gold-400 shadow-gold' : 'bg-black/20 ring-white/10', out && 'opacity-45', mine && !leading && 'ring-neon')}>
              <div className="absolute inset-y-0 left-0 w-1" style={{ background: TEAMS[c].primary }} />
              <div className="flex items-center gap-2 pl-1">
                <motion.div animate={leading ? { y: [-2, -6, -2] } : { y: 0 }} transition={{ repeat: leading ? Infinity : 0, duration: 1.2 }}><TeamBadge code={c} size={34} ring={leading} /></motion.div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5"><span className="font-display text-base font-bold uppercase tracking-wide">{TEAMS[c].short}</span>
                    {t.controller === 'human' ? <Chip tone="green">{mine ? 'YOU' : t.ownerName}</Chip> : <Chip tone="gray">AI · {TEAMS[c].personality}</Chip>}
                    {leading && <Chip tone="gold">LEADS</Chip>}{out && <Chip tone="red">OUT</Chip>}{!leading && !out && bidHere && <Chip>IN</Chip>}</div>
                  <div className="mt-0.5 flex gap-3 text-[11px] text-violet-200/75"><span className="num font-semibold text-gold-300">{formatLakh(t.purseLakh)}</span><span>{t.squad.length}/{s.config.maxSquad}</span><span>OS {t.overseas}/{s.config.maxOverseas}</span><span>{s.config.maxSquad - t.squad.length} slots</span></div>
                </div>
              </div>
              <div className="mt-1.5"><Meter value={t.purseLakh} max={Math.max(1, t.initialPurseLakh)} color={TEAMS[c].primary} /></div>
            </li>);
        })}
      </ul>
    </section>
  );
}

// ============================================================================ stats + AI demand analysis
function StatsPanel({ room, player, db, recreation }: { room: Room; player: PlayerX; db: PlayerDB; recreation: boolean }) {
  const s = room.state!; const l = s.live!;
  const b = player.batting, w = player.bowling;
  const latest = player.seasons[0];
  // Public-information demand analysis (squads & purses are visible to all; no private human preferences used)
  const analysis = useMemo(() => {
    const cfg = { maxSquad: s.config.maxSquad, maxOverseas: s.config.maxOverseas, minSquad: s.config.minSquad, minBidLakh: 30 };
    const keys = needKeys(player);
    return TEAM_CODES.map(c => {
      const t = s.teams[c]; const plan = buildPlan(t, db.byId as Map<string, Player>, cfg);
      const k = keys.sort((a, b) => plan.needs[b] - plan.needs[a])[0]; const need = plan.needs[k];
      const afford = maxLegalBid({ size: t.squad.length, overseas: t.overseas, purseLakh: t.purseLakh }, { ...RULES_2026, minSquad: s.config.minSquad });
      const blocked = (player.overseas && t.overseas >= s.config.maxOverseas) || t.squad.length >= s.config.maxSquad || afford < l.basePriceLakh;
      return { c, need, key: k, afford, blocked };
    }).filter(x => !x.blocked).sort((a, b) => b.need - a.need);
  }, [s.teams, player.id]);
  const mine = room.myTeam ? analysis.find(a => a.c === room.myTeam) : null;
  return (
    <div className="space-y-3">
      <section className="panel p-3"><ValuationBlock p={player} asOf2025={recreation} /></section>
      <section className="panel p-3">
        <h3 className="mb-2 font-display text-sm font-bold uppercase tracking-[.18em] text-gold-300">IPL career</h3>
        <div className="grid grid-cols-3 gap-2">
          {b ? <><Stat label="Runs" value={b.runs} sub={`${b.innings} inns`} /><Stat label="Avg / SR" value={`${b.average ?? '—'} / ${b.strikeRate ?? '—'}`} /><Stat label="Death SR" value={b.phases.death.sr ?? '—'} sub={`${b.phases.death.balls} balls`} /></> : <Stat label="Batting" value="—" sub="Data unavailable" />}
          {w ? <><Stat label="Wickets" value={w.wickets} sub={`${w.innings} inns`} /><Stat label="Econ" value={w.economy ?? '—'} sub={`SR ${w.strikeRate ?? '—'}`} /><Stat label="Death econ" value={w.phases.death.econ ?? '—'} /></> : null}
        </div>
        {latest && <p className="mt-2 text-xs text-violet-200/70">Latest season ({latest.season}, {latest.team}): {latest.runs} runs{latest.sr ? ` @ SR ${latest.sr}` : ''}{latest.wkts ? `, ${latest.wkts} wkts @ ${latest.econ}` : ''} in {latest.matches} matches.</p>}
        {!b && !w && <p className="mt-2 text-xs text-violet-200/60">No IPL appearances in the open dataset — statistics unavailable (never fabricated).</p>}
      </section>
      <section className="panel p-3">
        <h3 className="mb-2 font-display text-sm font-bold uppercase tracking-[.18em] text-gold-300">AI demand analysis</h3>
        <p className="mb-2 text-[11px] text-violet-200/60">Squad needs computed from public squads & purses.</p>
        <ul className="space-y-1">{analysis.slice(0, 6).map(a => (
          <li key={a.c} className="flex items-center gap-2 text-xs"><TeamBadge code={a.c} size={22} /><span className="w-10 font-semibold">{a.c}</span>
            <div className="flex-1"><Meter value={a.need * 100} color={TEAMS[a.c].primary} /></div><span className="w-28 truncate text-right text-violet-200/70">{NEED_LABEL[a.key]}</span></li>))}</ul>
        {mine && <div className="mt-3 rounded-lg bg-neon/15 p-2 text-xs ring-1 ring-neon/30">Your need: <b>{NEED_LABEL[mine.key]}</b> ({Math.round(mine.need * 100)}%). Max legal bid: <b className="text-gold-300">{formatLakh(mine.afford)}</b> (keeps ₹30 L per slot to reach {s.config.minSquad}).</div>}
      </section>
      <section className="panel p-3">
        <h3 className="mb-2 font-display text-sm font-bold uppercase tracking-[.18em] text-gold-300">Bids on this lot</h3>
        {l.bids.length ? <ol className="space-y-1">{[...l.bids].reverse().slice(0, 10).map(b => <li key={b.eventId} className="flex items-center gap-2 text-xs"><TeamBadge code={b.team} size={20} /><span className="font-semibold">{b.team}</span><span className="text-violet-200/50">{b.by === 'ai' ? 'AI' : b.by === 'autobid' ? 'auto' : 'paddle'}</span><span className="num ml-auto font-display text-base font-bold text-gold-300">{formatLakh(b.amountLakh)}</span></li>)}</ol> : <p className="text-xs text-violet-200/60">No bids yet.</p>}
      </section>
    </div>
  );
}

function Waiting({ room, db }: { room: Room; db: PlayerDB }) {
  const s = room.state!; const up = s.lots.filter(l => l.status === 'pending').slice(0, 6);
  return <section className="panel p-3"><h3 className="mb-2 font-display text-sm font-bold uppercase tracking-[.18em] text-gold-300">Coming up</h3><ul className="space-y-1.5">{up.map(l => { const p = db.byId.get(l.playerId); return p ? <li key={l.seq} className="flex items-center justify-between text-sm"><span>{p.name} <span className="text-violet-200/50">· {l.set}</span></span><span className="num text-gold-300">{formatLakh(l.basePriceLakh)}</span></li> : null; })}</ul></section>;
}

// ============================================================================ commentary
function Commentary({ room, show }: { room: Room; show: boolean }) {
  const s = room.state!; const ref = useRef<HTMLDivElement>(null);
  const items = s.commentary.filter(c => show || c.kind !== 'ai').slice(-60);
  useEffect(() => { ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' }); }, [items.length]);
  const icon = { auctioneer: '🎙', bid: '🏓', sold: '🔨', unsold: '—', ai: '🧠', system: '•' } as const;
  return (
    <section className="panel flex h-full min-h-[140px] flex-col p-2" aria-live="polite" aria-label="Live auction feed">
      <h3 className="mb-1 px-1 font-display text-sm font-bold uppercase tracking-[.18em] text-gold-300">Auctioneer & live feed</h3>
      <div ref={ref} className="scrollbar-thin min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
        {items.map(c => (
          <div key={c.id + c.text} className={cx('rounded-lg px-2 py-1 text-[13px] leading-snug', c.kind === 'sold' ? 'bg-gold-400/15 text-gold-300 font-semibold' : c.kind === 'ai' ? 'text-violet-200/70 italic' : c.kind === 'auctioneer' ? 'bg-neon/10 text-white' : c.kind === 'unsold' ? 'text-white/50' : 'text-violet-50/90')}>
            <span className="mr-1.5" aria-hidden>{icon[c.kind]}</span>{c.team && c.kind === 'bid' && <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: TEAMS[c.team].primary }} />}{c.text}
          </div>))}
      </div>
    </section>
  );
}

// ============================================================================ bid console (touch + mouse + keyboard)
function BidConsole({ room, next, ladder, canBid, rejection, onBid, triggerRef, holdCr, flash }: {
  room: Room; next: number; ladder: number[]; canBid: boolean; rejection: string | null; onBid: (n: number) => void; triggerRef: React.MutableRefObject<{ trigger: () => void } | null>; holdCr: number; flash: (t: string, tone?: 'ok' | 'err') => void;
}) {
  const s = room.state!; const l = s.live; const my = room.myTeam ? s.teams[room.myTeam] : null;
  const [autoOn, setAutoOn] = useState(false); const [autoMax, setAutoMax] = useState<number>(0);
  const [holding, setHolding] = useState(0); const holdTimer = useRef<number | null>(null);
  const big = (amt: number) => !!my && (amt >= holdCr * 100 || amt >= my.purseLakh * 0.4);
  useEffect(() => { setAutoOn(false); setAutoMax(l ? Math.max(l.basePriceLakh, next) : 0); }, [l?.seq]);

  const startHold = (amt: number) => {
    if (!canBid) return;
    if (!big(amt)) { onBid(amt); return; }
    const t0 = performance.now(); haptic(10);
    const tick = () => { const p = Math.min(1, (performance.now() - t0) / 700); setHolding(p); if (p >= 1) { setHolding(0); holdTimer.current = null; onBid(amt); return; } holdTimer.current = requestAnimationFrame(tick); };
    holdTimer.current = requestAnimationFrame(tick);
  };
  const cancelHold = () => { if (holdTimer.current) cancelAnimationFrame(holdTimer.current); holdTimer.current = null; setHolding(0); };
  const [confirmKey, setConfirmKey] = useState(false);
  triggerRef.current = { trigger: () => { if (!canBid) return; if (big(next) && !confirmKey) { setConfirmKey(true); flash(`Press ${keyLabel('Enter')} to confirm ${formatLakh(next)}`); return; } onBid(next); } };
  useEffect(() => { if (!confirmKey) return; const h = (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); setConfirmKey(false); onBid(next); } else if (e.key === 'Escape') setConfirmKey(false); }; window.addEventListener('keydown', h); const t = setTimeout(() => setConfirmKey(false), 4000); return () => { window.removeEventListener('keydown', h); clearTimeout(t); }; }, [confirmKey, next, onBid]);

  const why: Record<string, string> = { NO_TEAM: 'Spectating — no franchise', NOT_OPEN: l ? 'Bidding opens shortly' : 'Waiting for next lot', LEADING: 'You hold the highest bid', PASSED: 'You withdrew from this lot', PAUSED: 'Paused by host', AUCTION_NOT_ACTIVE: 'Waiting for next lot', INSUFFICIENT_PURSE: 'Not enough purse', SQUAD_FULL: 'Squad full', OVERSEAS_LIMIT: 'Overseas slots full', RESERVE_FOR_MIN_SQUAD: 'Would break minimum-squad reserve' };
  const toggleAuto = async () => {
    if (!l) return;
    if (autoOn) { await room.autobid(l.seq, null); setAutoOn(false); flash('Auto-bid off'); return; }
    const r = await room.autobid(l.seq, autoMax); if (r.ok) { setAutoOn(true); flash(`Auto-bid up to ${formatLakh(autoMax)}`); } else flash(r.error ?? 'Could not set auto-bid', 'err');
  };
  const stepAuto = (dir: 1 | -1) => { if (!l) return; let x = l.basePriceLakh; const vals = [x]; for (let i = 0; i < 200; i++) { x = nextBid(x, l.basePriceLakh, RULES_2026, s.config.incrementOverrideLakh); vals.push(x); } const i = vals.findIndex(v => v >= autoMax); setAutoMax(vals[Math.max(0, Math.min(vals.length - 1, (i < 0 ? vals.length - 1 : i) + dir * (autoMax >= 500 ? 5 : 2)))]); };

  if (!my) return <div className="panel p-3 text-center text-sm text-violet-200/70">You are watching as a spectator. Every franchise you see bidding is either a friend or an AI owner.</div>;
  return (
    <div id="bid-console" tabIndex={-1} className="panel p-2 outline-none" aria-label="Bid console">
      <div className="flex flex-wrap items-stretch gap-2">
        <button
          onPointerDown={e => { e.preventDefault(); startHold(next); }} onPointerUp={cancelHold} onPointerLeave={cancelHold} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); triggerRef.current?.trigger(); } }}
          disabled={!canBid} aria-label={`Bid ${formatLakh(next)}`}
          className={cx('relative min-h-16 flex-1 basis-48 overflow-hidden rounded-2xl px-4 font-display font-extrabold uppercase tracking-wide transition active:scale-[.98] select-none touch-manipulation', canBid ? 'bg-gradient-to-b from-gold-300 via-gold-400 to-gold-600 text-violet-950 shadow-gold' : 'bg-white/5 text-white/40 ring-1 ring-white/10')}>
          {holding > 0 && <span className="absolute inset-y-0 left-0 bg-white/40" style={{ width: `${holding * 100}%` }} />}
          <span className="relative block text-2xl leading-none">{canBid ? `BID ${formatLakh(next)}` : why[rejection ?? ''] ?? (rejection ? (REJECTION_TEXT as any)[rejection] : '')}</span>
          {canBid && <span className="relative mt-0.5 block text-[11px] font-semibold tracking-[.2em] opacity-70">{big(next) ? 'Hold to confirm' : `Tap · ${keyLabel(' ')} key`}</span>}
        </button>
        <div className="flex gap-1.5">
          {ladder.slice(2, 4).map((amt, i) => <button key={amt} disabled={!canBid} onClick={() => (big(amt) ? startHold(amt) : onBid(amt))} className="min-h-16 min-w-16 rounded-2xl bg-neon/25 px-2 font-display text-sm font-bold ring-1 ring-neon/40 disabled:opacity-30" aria-label={`Jump bid ${formatLakh(amt)}`}><span className="block text-[10px] opacity-70">JUMP +{i + 2}</span><span className="num">{formatLakh(amt)}</span></button>)}
          <button disabled={!l || l.bidder === my.code || l.passed.includes(my.code)} onClick={async () => { if (!l) return; const r = await room.pass(l.seq); r.ok ? flash('You withdraw from this lot') : flash(r.error ?? 'Could not pass', 'err'); }} className="min-h-16 min-w-16 rounded-2xl bg-white/5 px-3 font-display text-sm font-bold uppercase ring-1 ring-white/15 disabled:opacity-30">Pass</button>
        </div>
        <div className={cx('flex min-h-16 items-center gap-1.5 rounded-2xl px-2 ring-1', autoOn ? 'bg-emerald-500/15 ring-emerald-400/50' : 'bg-black/25 ring-white/10')}>
          <button onClick={() => stepAuto(-1)} disabled={autoOn || !l} className="h-10 w-10 rounded-xl bg-white/10 text-xl disabled:opacity-30" aria-label="Lower auto-bid limit">−</button>
          <div className="text-center"><div className="text-[10px] uppercase tracking-wider text-violet-200/60">Auto-bid max</div><div className="num font-display text-lg font-bold">{formatLakh(autoMax)}</div></div>
          <button onClick={() => stepAuto(1)} disabled={autoOn || !l} className="h-10 w-10 rounded-xl bg-white/10 text-xl disabled:opacity-30" aria-label="Raise auto-bid limit">+</button>
          <button onClick={toggleAuto} disabled={!l} role="switch" aria-checked={autoOn} className={cx('h-10 rounded-xl px-3 font-display text-sm font-bold uppercase', autoOn ? 'bg-emerald-400 text-violet-950' : 'bg-white/10')}>{autoOn ? 'On' : 'Auto'}</button>
        </div>
      </div>
    </div>
  );
}

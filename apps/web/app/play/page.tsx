'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { RoomConfig } from '@arena/shared';
import { ensureSession, getSession } from '@/lib/api';
import { createRoom } from '@/lib/useRoom';
import { Btn, Panel, cx } from '@/components/ui';

export default function Play() {
  const router = useRouter();
  const [name, setName] = useState(''); const [room, setRoom] = useState('Friends League');
  const [mode, setMode] = useState<'recreation' | 'custom'>('custom');
  const [difficulty, setDifficulty] = useState<RoomConfig['aiDifficulty']>('hard');
  const [timer, setTimer] = useState(10); const [mega, setMega] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setName(getSession()?.name ?? ''); }, []);
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      await ensureSession(name.trim() || 'Host');
      const code = await createRoom(room.trim() || 'Auction', { mode, aiDifficulty: difficulty, timerSec: timer, useRetentions: !mega, purseLakh: null });
      router.push(`/room/${code}`);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };
  return (
    <div className="stage-bg min-h-[100dvh] pb-28">
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-8">
        <h1 className="font-display text-5xl font-extrabold uppercase gold-text">Create an auction room</h1>
        <Panel title="You">
          <label className="block text-sm">Display name<input value={name} onChange={e => setName(e.target.value)} maxLength={24} placeholder="e.g. Rahul" className="mt-1 w-full rounded-xl bg-violet-950/80 px-3 py-3 ring-1 ring-neon/40" /></label>
          <label className="mt-3 block text-sm">Room name<input value={room} onChange={e => setRoom(e.target.value)} maxLength={40} className="mt-1 w-full rounded-xl bg-violet-950/80 px-3 py-3 ring-1 ring-neon/40" /></label>
        </Panel>
        <div className="grid gap-3 sm:grid-cols-2">
          {([['recreation', 'Mode A · IPL 2026 recreation', 'The real 16 Dec 2025 auction: actual catalogue, base prices, retentions and purses. AI owners follow history unless you outbid them.'], ['custom', 'Mode B · Custom auction', 'Real players, live ratings from data through the 2026 final, strategic AI owners with distinct personalities.']] as const).map(([m, h, b]) => (
            <button key={m} onClick={() => setMode(m)} className={cx('panel p-4 text-left transition', mode === m ? 'ring-2 ring-gold-400 shadow-gold' : 'hover:ring-1 hover:ring-neon')}><div className="font-display text-xl font-bold uppercase text-gold-300">{h}</div><p className="mt-1 text-sm text-violet-100/80">{b}</p></button>))}
        </div>
        {mode === 'custom' && <Panel title="Quick settings (more in the lobby)">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm">AI difficulty<select value={difficulty} onChange={e => setDifficulty(e.target.value as any)} className="mt-1 w-full rounded-xl bg-violet-950/80 px-3 py-3 ring-1 ring-neon/40"><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option><option value="expert">Expert</option></select></label>
            <label className="text-sm">Bid timer: {timer}s<input type="range" min={5} max={20} value={timer} onChange={e => setTimer(+e.target.value)} className="mt-3 w-full accent-amber-400" /></label>
            <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={mega} onChange={e => setMega(e.target.checked)} className="h-5 w-5 accent-amber-400" /> Mega-auction (no retentions)</label>
          </div>
        </Panel>}
        {err && <div className="rounded-lg bg-rose-500/15 px-3 py-2 text-sm text-rose-200">{err} — is the game server running?</div>}
        <Btn disabled={busy} onClick={go} className="min-h-14 w-full text-2xl">{busy ? 'Opening the auction hall…' : 'Create room'}</Btn>
      </div>
    </div>
  );
}

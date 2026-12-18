'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, getSession } from '@/lib/api';
import { Chip, Panel } from '@/components/ui';

export default function History() {
  const [rooms, setRooms] = useState<{ code: string; name: string; status: string; mode: string; createdAt: number }[] | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!getSession()) { setErr('Create or join a room first — your history is tied to this device’s guest profile.'); return; } api('/api/history').then(setRooms).catch(e => setErr(e.message)); }, []);
  return (
    <div className="stage-bg min-h-[100dvh] pb-28"><div className="mx-auto max-w-3xl space-y-3 px-3 py-6">
      <h1 className="font-display text-5xl font-extrabold uppercase gold-text">Auction history</h1>
      {err && <p className="text-violet-200/80">{err}</p>}
      <Panel>{rooms?.length ? <ul className="space-y-1.5">{rooms.sort((a, b) => b.createdAt - a.createdAt).map(r => <li key={r.code}><Link href={`/room/${r.code}`} className="flex items-center gap-3 rounded-lg bg-black/20 px-3 py-2 hover:bg-white/5"><span className="font-display text-xl font-bold tracking-[.2em] text-gold-300">{r.code}</span><span className="flex-1">{r.name}</span><Chip tone={r.status === 'complete' ? 'green' : 'violet'}>{r.status}</Chip><Chip tone="gray">{r.mode}</Chip><span className="text-xs text-violet-200/60">{new Date(r.createdAt).toLocaleDateString()}</span></Link></li>)}</ul> : <p className="text-sm text-violet-200/70">{rooms ? 'No auctions yet.' : 'Loading…'}</p>}</Panel>
    </div></div>
  );
}

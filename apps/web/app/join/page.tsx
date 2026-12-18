'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ensureSession, getSession } from '@/lib/api';
import { Btn, Panel } from '@/components/ui';

function JoinForm() {
  const router = useRouter(); const q = useSearchParams();
  const [code, setCode] = useState(''); const [name, setName] = useState(''); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setCode((q.get('code') ?? '').toUpperCase()); setName(getSession()?.name ?? ''); }, [q]);
  const go = async () => {
    if (!/^[A-Z0-9]{6}$/.test(code)) return setErr('Room codes are 6 letters/numbers.');
    try { await ensureSession(name.trim() || 'Guest'); router.push(`/room/${code}`); } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="mx-auto max-w-md space-y-4 px-4 py-10">
      <h1 className="font-display text-5xl font-extrabold uppercase gold-text">Join friends</h1>
      <Panel>
        <label className="block text-sm">Room code<input value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} inputMode="text" autoCapitalize="characters" placeholder="ABC234" className="mt-1 w-full rounded-xl bg-violet-950/80 px-3 py-4 text-center font-display text-4xl font-extrabold tracking-[.4em] ring-1 ring-gold-400/50" /></label>
        <label className="mt-3 block text-sm">Your name<input value={name} onChange={e => setName(e.target.value)} maxLength={24} className="mt-1 w-full rounded-xl bg-violet-950/80 px-3 py-3 ring-1 ring-neon/40" /></label>
        {err && <p className="mt-2 text-sm text-rose-300">{err}</p>}
        <Btn onClick={go} className="mt-4 min-h-14 w-full text-2xl">Enter the hall</Btn>
      </Panel>
    </div>
  );
}
export default function Join() { return <div className="stage-bg min-h-[100dvh] pb-24"><Suspense><JoinForm /></Suspense></div>; }

'use client';
import { useEffect, useState } from 'react';
import { useSettings, keyLabel, DEFAULT_SETTINGS, type Action } from '@/lib/settings';
import { ensureSession, getSession } from '@/lib/api';
import { Btn, Panel, cx } from '@/components/ui';

const LABELS: Record<Action, string> = { bid: 'Place bid', confirm: 'Confirm large bid', close: 'Close player details', panels: 'Switch panels', mute: 'Mute / unmute', bidControls: 'Focus bid controls' };
export default function Settings() {
  const [s, set] = useSettings(); const [name, setName] = useState(''); const [capturing, setCapturing] = useState<Action | null>(null); const [saved, setSaved] = useState(false);
  useEffect(() => { setName(getSession()?.name ?? ''); }, []);
  useEffect(() => { if (!capturing) return; const h = (e: KeyboardEvent) => { e.preventDefault(); if (e.key !== 'Escape' || capturing === 'close') set({ shortcuts: { ...s.shortcuts, [capturing]: e.key.length === 1 ? e.key.toLowerCase() : e.key } }); setCapturing(null); }; window.addEventListener('keydown', h, { once: true }); return () => window.removeEventListener('keydown', h); }, [capturing]);
  const T = ({ k, label }: { k: 'sound' | 'commentary' | 'haptics'; label: string }) => <button role="switch" aria-checked={s[k]} onClick={() => set({ [k]: !s[k] })} className="flex min-h-12 w-full items-center justify-between rounded-xl bg-black/20 px-3 ring-1 ring-white/10"><span>{label}</span><span className={cx('relative h-6 w-11 rounded-full', s[k] ? 'bg-gold-400' : 'bg-white/20')}><span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all', s[k] ? 'left-[22px]' : 'left-0.5')} /></span></button>;
  return (
    <div className="stage-bg min-h-[100dvh] pb-28"><div className="mx-auto max-w-2xl space-y-3 px-3 py-6">
      <h1 className="font-display text-5xl font-extrabold uppercase gold-text">Settings</h1>
      <Panel title="Profile"><div className="flex gap-2"><input value={name} onChange={e => setName(e.target.value)} maxLength={24} className="min-h-11 flex-1 rounded-xl bg-violet-950/80 px-3 ring-1 ring-neon/40" aria-label="Display name" /><Btn onClick={async () => { await ensureSession(name); setSaved(true); setTimeout(() => setSaved(false), 1500); }}>{saved ? 'Saved' : 'Save'}</Btn></div></Panel>
      <Panel title="Sound, commentary & feedback"><div className="space-y-2"><T k="sound" label="Auction sound effects" /><T k="commentary" label="AI reasoning in live commentary" /><T k="haptics" label="Haptic feedback (mobile)" />
        <label className="block rounded-xl bg-black/20 p-3 text-sm ring-1 ring-white/10">Hold-to-confirm bids at or above ₹{s.holdToConfirmCr} Cr (or 40% of your purse)<input type="range" min={2} max={25} value={s.holdToConfirmCr} onChange={e => set({ holdToConfirmCr: +e.target.value })} className="mt-2 w-full accent-amber-400" /></label></div></Panel>
      <Panel title="Keyboard shortcuts (desktop)" right={<button className="text-xs underline" onClick={() => set({ shortcuts: DEFAULT_SETTINGS.shortcuts })}>Reset</button>}>
        <ul className="space-y-1.5">{(Object.keys(LABELS) as Action[]).map(a => <li key={a} className="flex items-center justify-between rounded-lg bg-black/20 px-3 py-2 text-sm"><span>{LABELS[a]}</span><button onClick={() => setCapturing(a)} className={cx('min-w-24 rounded-lg px-3 py-1.5 font-mono ring-1', capturing === a ? 'bg-gold-400 text-violet-950 ring-gold-400' : 'bg-white/5 ring-white/15')}>{capturing === a ? 'Press a key…' : keyLabel(s.shortcuts[a])}</button></li>)}</ul>
        <p className="mt-2 text-xs text-violet-200/60">Shortcuts never trigger while you are typing in a text field.</p>
      </Panel>
    </div></div>
  );
}

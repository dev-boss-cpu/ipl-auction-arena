'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { RoomState, TeamCode, RoomConfig } from '@arena/shared';
import { SERVER, ensureSession, getSession } from './api';
import { sfx, haptic } from './sound';

export type PublicState = RoomState & { serverNow: number; persistError: string | null };
export type Conn = 'connecting' | 'online' | 'reconnecting' | 'offline';
export interface Ack { ok: boolean; error?: string; code?: string; data?: any }

/**
 * Connects to the authoritative server, keeps a synchronized copy of the room, estimates server clock
 * offset for countdowns, and exposes typed actions. Reconnects automatically (token-based identity).
 */
export function useRoom(code: string | null) {
  const [state, setState] = useState<PublicState | null>(null);
  const [conn, setConn] = useState<Conn>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const sock = useRef<Socket | null>(null);
  const offset = useRef(0);
  const prev = useRef<PublicState | null>(null);

  useEffect(() => {
    if (!code) return;
    let alive = true;
    (async () => {
      const s = getSession() ?? (await ensureSession('Guest'));
      if (!alive) return;
      setMe(s.userId);
      const socket = io(SERVER, { auth: { token: s.token }, transports: ['websocket', 'polling'], reconnectionDelay: 500, reconnectionDelayMax: 4000 });
      sock.current = socket;
      const join = () => socket.emit('room:join', { code }, (r: Ack) => {
        if (!r.ok) { setError(r.error ?? 'Could not join'); return; }
        setError(null); apply(r.data.state);
      });
      socket.on('connect', () => { setConn('online'); join(); });
      socket.on('disconnect', () => setConn('reconnecting'));
      socket.io.on('reconnect_attempt', () => setConn('reconnecting'));
      socket.on('connect_error', e => { setConn('offline'); setError(e.message === 'unauthorized' ? 'Session expired — rejoin from the home screen.' : 'Server unreachable — retrying…'); });
      socket.on('state', apply);
      // when the app returns from background, force a fresh snapshot
      const vis = () => { if (document.visibilityState === 'visible' && socket.connected) socket.emit('state:sync', {}, (r: Ack) => r.ok && apply(r.data)); };
      document.addEventListener('visibilitychange', vis);
      window.addEventListener('online', vis);
      return () => { document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', vis); };
    })();
    function apply(st: PublicState) {
      offset.current = st.serverNow - Date.now();
      const p = prev.current;
      // sound + haptics on transitions
      if (p && st.live && (!p.live || p.live.seq !== st.live.seq)) sfx.open();
      if (p?.live && st.live && p.live.seq === st.live.seq && st.live.bids.length > p.live.bids.length) {
        const mine = st.participants.find(x => x.id === getSession()?.userId)?.team === st.live.bidder; sfx.bid(mine); if (!mine) haptic(15);
      }
      if (p?.live && (!st.live || st.live.seq !== p.live.seq)) {
        const lot = st.lots.find(l => l.seq === p.live!.seq);
        if (lot?.status === 'sold') { sfx.gavel(); sfx.sold(); haptic([30, 40, 60]); } else if (lot?.status === 'unsold') { sfx.gavel(); sfx.unsold(); }
      }
      prev.current = st; setState(st);
    }
    return () => { alive = false; sock.current?.disconnect(); sock.current = null; };
  }, [code]);

  const call = useCallback((ev: string, payload: unknown = {}) => new Promise<Ack>(res => {
    const s = sock.current; if (!s?.connected) return res({ ok: false, error: 'Not connected' });
    const t = setTimeout(() => res({ ok: false, error: 'Timed out' }), 6000);
    s.emit(ev, payload, (r: Ack) => { clearTimeout(t); res(r); });
  }), []);

  const serverNow = useCallback(() => Date.now() + offset.current, []);
  const myTeam: TeamCode | null = state?.participants.find(p => p.id === me)?.team ?? null;
  const isHost = !!state && state.hostId === me;

  return {
    state, conn, error, me, myTeam, isHost, serverNow,
    claim: (team: TeamCode, participantId?: string) => call('room:claim', { team, participantId }),
    release: () => call('room:release'),
    config: (patch: Partial<RoomConfig>) => call('room:config', patch),
    start: () => call('host:start'), pause: () => call('host:pause'), resume: () => call('host:resume'),
    bid: (seq: number, amountLakh: number, basisLakh: number) => call('bid', { seq, amountLakh, basisLakh, clientBidId: `${seq}-${amountLakh}-${Math.random().toString(36).slice(2, 8)}` }),
    pass: (seq: number) => call('pass', { seq }),
    autobid: (seq: number, maxLakh: number | null) => call('autobid', { seq, maxLakh }),
  };
}

export async function createRoom(name: string, config: Partial<RoomConfig>): Promise<string> {
  const s = getSession() ?? (await ensureSession('Host'));
  return new Promise((res, rej) => {
    const socket = io(SERVER, { auth: { token: s.token }, transports: ['websocket', 'polling'] });
    socket.on('connect_error', e => { socket.disconnect(); rej(new Error(e.message === 'unauthorized' ? 'Session expired' : 'Server unreachable')); });
    socket.on('connect', () => socket.emit('room:create', { name, config }, (r: Ack) => { socket.disconnect(); r.ok ? res(r.data.code) : rej(new Error(r.error)); }));
  });
}

'use client';
import { useEffect, useState } from 'react';
import { get, set } from 'idb-keyval';
import type { Player, Valuation } from '@arena/shared';
import { SERVER } from './api';

export type PlayerX = Player & { valuation: Valuation; valuation2025: Valuation };
export interface PlayerDB { generatedAt: string; dataThrough: string; sources: { name: string; url: string; license?: string; retrieved: string }[]; players: PlayerX[]; byId: Map<string, PlayerX>; offline?: boolean }

let memo: Promise<PlayerDB> | null = null;
function index(raw: Omit<PlayerDB, 'byId'>): PlayerDB { return { ...raw, byId: new Map(raw.players.map(p => [p.id, p])) }; }

/** Player database with offline cache (IndexedDB). Works without network once loaded once. */
export function loadPlayers(): Promise<PlayerDB> {
  if (memo) return memo;
  memo = (async () => {
    try {
      const r = await fetch(`${SERVER}/api/players`);
      if (!r.ok) throw new Error(String(r.status));
      const raw = await r.json(); set('arena.players', raw).catch(() => {});
      return index(raw);
    } catch (e) {
      const cached = await get('arena.players');
      if (cached) return { ...index(cached), offline: true };
      memo = null; throw e;
    }
  })();
  return memo;
}

export function usePlayers() {
  const [db, setDb] = useState<PlayerDB | null>(null); const [error, setError] = useState<string | null>(null);
  useEffect(() => { loadPlayers().then(setDb).catch(e => setError(String(e?.message ?? e))); }, []);
  return { db, error };
}

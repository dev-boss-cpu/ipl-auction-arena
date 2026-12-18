/** Builds the auction catalogue (lots) and opening team states for a room. */
import { TEAM_CODES, mulberry32, hashSeed, type Lot, type RoomConfig, type SquadEntry, type TeamCode, type Player, type Valuation } from '@arena/shared';
import type { DataBundle } from './data';

export function derivedBasePrice(v: Valuation | undefined): number {
  const r = v?.rating ?? 0;
  return r >= 80 ? 200 : r >= 72 ? 150 : r >= 65 ? 100 : r >= 58 ? 75 : r >= 50 ? 50 : 30;
}

export function setName(p: Player, v: Valuation | undefined, marquee: Set<string>): { name: string; order: number } {
  if (marquee.has(p.id)) return { name: 'Marquee', order: 0 };
  const capped = p.capped !== false; const pre = capped ? 'Capped' : 'Uncapped';
  const role = p.role === 'WK' ? 'wicketkeepers' : p.role === 'AR' ? 'all-rounders' : p.role === 'BAT' ? 'batters' : p.bowlType === 'spin' ? 'spinners' : 'fast bowlers';
  const roleOrder = { batters: 1, 'all-rounders': 2, wicketkeepers: 3, 'fast bowlers': 4, spinners: 5 } as Record<string, number>;
  if (!capped && (role === 'fast bowlers' || role === 'spinners')) return { name: 'Uncapped bowlers', order: 14 };
  void v;
  return { name: `${pre} ${role}`, order: (capped ? 0 : 10) + roleOrder[role] };
}

export function buildAuction(cfg: RoomConfig, d: DataBundle, roomCode: string): { lots: Lot[]; teams: Record<TeamCode, { purseLakh: number; squad: SquadEntry[] }> } {
  const A = d.auction2026;
  const vals = cfg.mode === 'recreation' ? d.valuations2025 : d.valuationsNow;
  const teams = {} as Record<TeamCode, { purseLakh: number; squad: SquadEntry[] }>;
  const retainedIds = new Set<string>();
  for (const c of TEAM_CODES) {
    const t = A.teams[c];
    const retain = cfg.mode === 'recreation' || cfg.useRetentions;
    const squad: SquadEntry[] = retain ? t.retained.map(id => ({ playerId: id, priceLakh: null, acquired: 'retained', lotSeq: null, eventId: null, overseas: d.players.get(id)?.overseas ?? false })) : [];
    squad.forEach(s => retainedIds.add(s.playerId));
    const purse = cfg.mode === 'recreation' ? t.purseLakh : cfg.purseLakh ?? (retain ? t.purseLakh : 12000);
    teams[c] = { purseLakh: purse, squad };
  }

  let entries: { playerId: string; set: string; setOrder: number; base: number; rank: number }[];
  if (cfg.mode === 'recreation') {
    entries = [...A.catalogue].sort((a, b) => a.order - b.order).map(c => ({ playerId: c.playerId, set: c.set, setOrder: c.order, base: c.basePriceLakh, rank: 0 }));
  } else {
    const pool = (cfg.pool === 'all' || !cfg.useRetentions ? d.verified : d.verified.filter(p => p.auction2026?.status !== 'retained')).filter(p => !retainedIds.has(p.id));
    const byRating = [...pool].sort((a, b) => (vals.get(b.id)?.rating ?? 0) - (vals.get(a.id)?.rating ?? 0));
    const marquee = new Set(byRating.filter(p => p.capped !== false).slice(0, cfg.useRetentions ? 8 : 16).map(p => p.id));
    const catOrder = new Map(A.catalogue.map(c => [c.playerId, c.order]));
    entries = pool.map(p => {
      const s = setName(p, vals.get(p.id), marquee);
      const base = p.auction2026?.status !== 'retained' && p.auction2026?.basePriceLakh ? p.auction2026.basePriceLakh : derivedBasePrice(vals.get(p.id));
      return { playerId: p.id, set: cfg.order === 'official' ? A.catalogue.find(c => c.playerId === p.id)?.set ?? s.name : s.name, setOrder: s.order, base, rank: vals.get(p.id)?.rating ?? 0 };
    });
    const rng = mulberry32(hashSeed(roomCode, 'order'));
    const jitter = new Map(entries.map(e => [e.playerId, rng()]));
    if (cfg.order === 'official') entries.sort((a, b) => (catOrder.get(a.playerId) ?? 999) - (catOrder.get(b.playerId) ?? 999) || b.rank - a.rank);
    else if (cfg.order === 'random') entries.sort((a, b) => jitter.get(a.playerId)! - jitter.get(b.playerId)!);
    else if (cfg.order === 'custom' && cfg.customOrder?.length) {
      const pos = new Map(cfg.customOrder.map((id, i) => [id, i]));
      entries = entries.filter(e => pos.has(e.playerId)).sort((a, b) => pos.get(a.playerId)! - pos.get(b.playerId)!).concat(entries.filter(e => !pos.has(e.playerId)).sort((a, b) => a.setOrder - b.setOrder || b.rank - a.rank));
    } else entries.sort((a, b) => a.setOrder - b.setOrder || (b.rank - a.rank) * 0.6 + (jitter.get(a.playerId)! - jitter.get(b.playerId)!) * 20);
  }
  const lots: Lot[] = entries.filter(e => d.players.has(e.playerId)).map((e, i) => ({
    seq: i + 1, playerId: e.playerId, set: e.set, basePriceLakh: e.base, overseas: d.players.get(e.playerId)!.overseas,
    status: 'pending', team: null, priceLakh: null, round: 1,
  }));
  return { lots, teams };
}

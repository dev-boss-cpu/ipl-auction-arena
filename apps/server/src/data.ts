/** Loads processed data files and pre-computes valuations. Cached in memory; reload() after admin imports. */
import fs from 'node:fs';
import path from 'node:path';
import { valuePlayer, type Player, type PlayerDatabase, type Valuation, type LeagueBaseline } from '@arena/shared';

export const DATA_DIR = process.env.DATA_DIR ?? path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../data/processed');

export interface Auction2026 {
  season: number; date: string; venue: string;
  totals: { playersSold: number; overseasSold: number; totalSpentLakh: number; pursesAvailableLakh: number };
  teams: Record<string, { purseLakh: number; slots: number; overseasSlots: number; retained: string[] }>;
  catalogue: { playerId: string; set: string; order: number; basePriceLakh: number; accelerated: boolean }[];
  results: { playerId: string; team: string; priceLakh: number; underbidder: string | null; basePriceLakh: number }[];
  unsold: string[];
  notes: string[];
}

export interface DataBundle {
  db: PlayerDatabase;
  players: Map<string, Player>;
  verified: Player[];                       // players with curated metadata (eligible for auction pools)
  auction2026: Auction2026;
  league: LeagueBaseline;
  valuationsNow: Map<string, Valuation>;    // using all data (custom mode, today)
  valuations2025: Map<string, Valuation>;   // as known before the Dec-2025 auction (recreation mode)
  publicJson: string;                       // cached API payload
  etag: string;
}

let bundle: DataBundle | null = null;

export function loadData(dir = DATA_DIR): DataBundle {
  const db: PlayerDatabase = JSON.parse(fs.readFileSync(path.join(dir, 'players.json'), 'utf8'));
  const photosPath = path.join(dir, 'photos.json');
  const photos: Record<string, string> = fs.existsSync(photosPath) ? JSON.parse(fs.readFileSync(photosPath, 'utf8')) : {};
  for (const p of db.players) if (photos[p.id]) p.photoUrl = photos[p.id];
  const auction2026: Auction2026 = JSON.parse(fs.readFileSync(path.join(dir, 'auction2026.json'), 'utf8'));
  const league: LeagueBaseline = JSON.parse(fs.readFileSync(path.join(dir, 'league.json'), 'utf8'));
  const players = new Map(db.players.map(p => [p.id, p]));
  const verified = db.players.filter(p => p.auction2026 != null);
  const valuationsNow = new Map(db.players.map(p => [p.id, valuePlayer(p)]));
  const valuations2025 = new Map(db.players.map(p => [p.id, valuePlayer(p, { asOfSeason: 2025 })]));
  const publicJson = JSON.stringify({
    generatedAt: db.generatedAt, dataThrough: db.dataThrough, sources: db.sources,
    players: db.players.map(p => ({ ...p, valuation: valuationsNow.get(p.id), valuation2025: valuations2025.get(p.id) })),
  });
  const etag = `"${db.generatedAt}-${Object.keys(photos).length}"`;
  bundle = { db, players, verified, auction2026, league, valuationsNow, valuations2025, publicJson, etag };
  return bundle;
}

export function data(): DataBundle { return bundle ?? loadData(); }

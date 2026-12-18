/**
 * Persistence. The authoritative room state lives in memory inside one Node process (all commands for a
 * room are processed sequentially, so conflicting purchases are impossible); every event is appended to a
 * durable store in order. PostgreSQL (Drizzle) in production; JSONL files for zero-setup local play; memory for tests.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, ne, inArray } from 'drizzle-orm';
import pg from 'pg';
import type { AuctionEvent, RoomState, TournamentResult } from '@arena/shared';
import * as T from './db/schema';

export interface UserRecord { id: string; displayName: string; tokenHash: string; provider: string }
export interface RoomSummary { code: string; name: string; status: string; mode: string; createdAt: number }

export interface EventStore {
  kind: string;
  init(): Promise<void>;
  append(code: string, events: AuctionEvent[], state: RoomState): Promise<void>;
  load(code: string): Promise<AuctionEvent[]>;
  listUnfinished(): Promise<string[]>;
  roomsForUser(userId: string): Promise<RoomSummary[]>;
  saveUser(u: UserRecord): Promise<void>;
  userByTokenHash(h: string): Promise<UserRecord | null>;
  saveTournament(code: string, t: TournamentResult): Promise<void>;
  loadTournament(code: string): Promise<TournamentResult | null>;
  close(): Promise<void>;
}

export const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

// ---------------------------------------------------------------- memory
export class MemoryStore implements EventStore {
  kind = 'memory';
  rooms = new Map<string, AuctionEvent[]>(); users = new Map<string, UserRecord>(); tours = new Map<string, TournamentResult>();
  participants = new Map<string, Set<string>>();
  async init() {}
  async append(code: string, events: AuctionEvent[], _state?: RoomState) {
    const list = this.rooms.get(code) ?? []; list.push(...events.map(e => structuredClone(e))); this.rooms.set(code, list);
    for (const e of events) if (e.type === 'ROOM_CREATED' || e.type === 'PARTICIPANT_JOINED') { const id = e.type === 'ROOM_CREATED' ? e.hostId : e.participantId; if (!this.participants.has(id)) this.participants.set(id, new Set()); this.participants.get(id)!.add(code); }
  }
  async load(code: string) { return structuredClone(this.rooms.get(code) ?? []); }
  async listUnfinished() { return [...this.rooms.entries()].filter(([, ev]) => !ev.some(e => e.type === 'AUCTION_COMPLETED')).map(([c]) => c); }
  async roomsForUser(userId: string) {
    return [...(this.participants.get(userId) ?? [])].map(code => { const ev = this.rooms.get(code)!; const c = ev[0] as Extract<AuctionEvent, { type: 'ROOM_CREATED' }>; return { code, name: c.name, mode: c.config.mode, createdAt: c.at, status: ev.some(e => e.type === 'AUCTION_COMPLETED') ? 'complete' : ev.some(e => e.type === 'AUCTION_STARTED') ? 'running' : 'lobby' }; });
  }
  async saveUser(u: UserRecord) { this.users.set(u.tokenHash, u); }
  async userByTokenHash(h: string) { return this.users.get(h) ?? null; }
  async saveTournament(code: string, t: TournamentResult) { this.tours.set(code, t); }
  async loadTournament(code: string) { return this.tours.get(code) ?? null; }
  async close() {}
}

// ---------------------------------------------------------------- files (JSONL)
export class FileStore extends MemoryStore {
  kind = 'file';
  constructor(private dir: string) { super(); }
  async init() {
    fs.mkdirSync(path.join(this.dir, 'rooms'), { recursive: true });
    for (const f of fs.readdirSync(path.join(this.dir, 'rooms')).filter(f => f.endsWith('.jsonl'))) {
      const code = f.replace('.jsonl', '');
      const events = fs.readFileSync(path.join(this.dir, 'rooms', f), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
      await super.append(code, events);
    }
    const uf = path.join(this.dir, 'users.json');
    if (fs.existsSync(uf)) for (const u of JSON.parse(fs.readFileSync(uf, 'utf8'))) this.users.set(u.tokenHash, u);
    const tf = path.join(this.dir, 'tournaments');
    if (fs.existsSync(tf)) for (const f of fs.readdirSync(tf)) this.tours.set(f.replace('.json', ''), JSON.parse(fs.readFileSync(path.join(tf, f), 'utf8')));
  }
  async append(code: string, events: AuctionEvent[], state: RoomState) {
    fs.appendFileSync(path.join(this.dir, 'rooms', `${code}.jsonl`), events.map(e => JSON.stringify(e)).join('\n') + '\n');
    await super.append(code, events, state);
  }
  async saveUser(u: UserRecord) { await super.saveUser(u); fs.writeFileSync(path.join(this.dir, 'users.json'), JSON.stringify([...this.users.values()])); }
  async saveTournament(code: string, t: TournamentResult) { await super.saveTournament(code, t); fs.mkdirSync(path.join(this.dir, 'tournaments'), { recursive: true }); fs.writeFileSync(path.join(this.dir, 'tournaments', `${code}.json`), JSON.stringify(t)); }
}

// ---------------------------------------------------------------- PostgreSQL (Drizzle)
export class PgStore implements EventStore {
  kind = 'postgres';
  pool: pg.Pool; db: NodePgDatabase<typeof T>;
  constructor(url: string) { this.pool = new pg.Pool({ connectionString: url, max: 10 }); this.db = drizzle(this.pool, { schema: T }); }
  async init() { await this.pool.query('select 1'); }
  async append(code: string, events: AuctionEvent[], state: RoomState) {
    await this.db.transaction(async tx => {
      for (const e of events) {
        const { id, at, type, ...payload } = e as any;
        if (e.type === 'ROOM_CREATED') {
          await tx.insert(T.auctionRooms).values({ code, name: e.name, hostId: e.hostId, mode: e.config.mode, season: e.config.season, status: 'lobby', config: e.config });
          await tx.insert(T.roomParticipants).values({ roomCode: code, userId: e.hostId, displayName: e.hostName, isHost: true });
        }
        await tx.insert(T.auctionEvents).values({ roomCode: code, eventId: id, type, at, payload });
        switch (e.type) {
          case 'PARTICIPANT_JOINED': await tx.insert(T.roomParticipants).values({ roomCode: code, userId: e.participantId, displayName: e.name }).onConflictDoNothing(); break;
          case 'TEAM_CLAIMED':
            await tx.delete(T.franchiseOwnership).where(and(eq(T.franchiseOwnership.roomCode, code), eq(T.franchiseOwnership.userId, e.participantId)));
            await tx.insert(T.franchiseOwnership).values({ roomCode: code, franchise: e.team, controller: 'human', userId: e.participantId }).onConflictDoUpdate({ target: [T.franchiseOwnership.roomCode, T.franchiseOwnership.franchise], set: { controller: 'human', userId: e.participantId } });
            break;
          case 'TEAM_RELEASED': await tx.delete(T.franchiseOwnership).where(and(eq(T.franchiseOwnership.roomCode, code), eq(T.franchiseOwnership.franchise, e.team))); break;
          case 'CONFIG_UPDATED': await tx.update(T.auctionRooms).set({ config: state.config, mode: state.config.mode }).where(eq(T.auctionRooms.code, code)); break;
          case 'AUCTION_STARTED':
            await tx.update(T.auctionRooms).set({ status: 'running', config: state.config }).where(eq(T.auctionRooms.code, code));
            if (e.lots.length) await tx.insert(T.auctionPool).values(e.lots.map(l => ({ roomCode: code, seq: l.seq, playerId: l.playerId, setName: l.set, basePriceLakh: l.basePriceLakh, round: l.round })));
            for (const [team, init] of Object.entries(e.teams)) if (init.squad.length) await tx.insert(T.squadComposition).values(init.squad.map(s => ({ roomCode: code, franchise: team, playerId: s.playerId, acquired: 'retained', priceLakh: s.priceLakh })));
            for (const t of Object.values(state.teams)) if (t.controller === 'ai') await tx.insert(T.franchiseOwnership).values({ roomCode: code, franchise: t.code, controller: 'ai', userId: null }).onConflictDoNothing();
            break;
          case 'BID_PLACED': await tx.insert(T.bids).values({ roomCode: code, eventId: id, lotSeq: e.seq, franchise: e.team, amountLakh: e.amountLakh, placedBy: e.by, userId: e.participantId, at }); break;
          case 'LOT_SOLD':
            await tx.insert(T.purchasedPlayers).values({ roomCode: code, playerId: e.playerId, franchise: e.team, priceLakh: e.amountLakh, lotSeq: e.seq, winningBidEventId: e.winningBidEventId, soldEventId: id });
            await tx.insert(T.squadComposition).values({ roomCode: code, franchise: e.team, playerId: e.playerId, acquired: 'auction', priceLakh: e.amountLakh });
            await tx.update(T.auctionPool).set({ status: 'sold' }).where(and(eq(T.auctionPool.roomCode, code), eq(T.auctionPool.seq, e.seq)));
            break;
          case 'LOT_UNSOLD': await tx.update(T.auctionPool).set({ status: 'unsold' }).where(and(eq(T.auctionPool.roomCode, code), eq(T.auctionPool.seq, e.seq))); break;
          case 'ROUND_STARTED': {
            const base = Math.max(...state.lots.map(l => l.seq)) - e.seqs.length + 1;
            const added = state.lots.filter(l => l.seq >= base);
            if (added.length) await tx.insert(T.auctionPool).values(added.map(l => ({ roomCode: code, seq: l.seq, playerId: l.playerId, setName: l.set, basePriceLakh: l.basePriceLakh, round: l.round }))).onConflictDoNothing();
            break;
          }
          case 'PAUSED': case 'RESUMED': await tx.update(T.auctionRooms).set({ status: state.status }).where(eq(T.auctionRooms.code, code)); break;
          case 'AUCTION_COMPLETED': await tx.update(T.auctionRooms).set({ status: 'complete', completedAt: new Date(at) }).where(eq(T.auctionRooms.code, code)); break;
        }
      }
    });
  }
  async load(code: string) {
    const rows = await this.db.select().from(T.auctionEvents).where(eq(T.auctionEvents.roomCode, code)).orderBy(T.auctionEvents.eventId);
    return rows.map(r => ({ id: r.eventId, at: r.at, type: r.type, ...(r.payload as object) })) as AuctionEvent[];
  }
  async listUnfinished() { return (await this.db.select({ code: T.auctionRooms.code }).from(T.auctionRooms).where(ne(T.auctionRooms.status, 'complete'))).map(r => r.code); }
  async roomsForUser(userId: string) {
    const codes = (await this.db.select({ c: T.roomParticipants.roomCode }).from(T.roomParticipants).where(eq(T.roomParticipants.userId, userId))).map(r => r.c);
    if (!codes.length) return [];
    return (await this.db.select().from(T.auctionRooms).where(inArray(T.auctionRooms.code, codes))).map(r => ({ code: r.code, name: r.name, status: r.status, mode: r.mode, createdAt: r.createdAt.getTime() }));
  }
  async saveUser(u: UserRecord) { await this.db.insert(T.users).values(u).onConflictDoUpdate({ target: T.users.id, set: { displayName: u.displayName, tokenHash: u.tokenHash } }); }
  async userByTokenHash(h: string) { const r = await this.db.select().from(T.users).where(eq(T.users.tokenHash, h)).limit(1); return r[0] ?? null; }
  async saveTournament(code: string, t: TournamentResult) {
    await this.db.transaction(async tx => {
      await tx.delete(T.matchSimulations).where(and(eq(T.matchSimulations.roomCode, code), eq(T.matchSimulations.seed, t.seed)));
      await tx.delete(T.tournamentStandings).where(and(eq(T.tournamentStandings.roomCode, code), eq(T.tournamentStandings.seed, t.seed)));
      const all = [...t.matches, ...t.playoffs];
      for (let i = 0; i < all.length; i += 50) await tx.insert(T.matchSimulations).values(all.slice(i, i + 50).map(m => ({ roomCode: code, seed: t.seed, matchId: m.id, stage: m.stage, home: m.home, away: m.away, winner: m.winner, result: m })));
      await tx.insert(T.tournamentStandings).values(t.table.map((s, i) => ({ roomCode: code, seed: t.seed, franchise: s.team, played: s.played, won: s.won, lost: s.lost, points: s.points, nrr: s.nrr, position: i + 1 })));
      await tx.insert(T.auctionEvents).values({ roomCode: code, eventId: -t.seed, type: 'TOURNAMENT_SUMMARY', at: Date.now(), payload: { ...t, matches: [] } }).onConflictDoUpdate({ target: [T.auctionEvents.roomCode, T.auctionEvents.eventId], set: { payload: { ...t, matches: [] } } });
    });
  }
  async loadTournament(code: string) {
    const r = await this.db.select().from(T.auctionEvents).where(and(eq(T.auctionEvents.roomCode, code), eq(T.auctionEvents.type, 'TOURNAMENT_SUMMARY'))).limit(1);
    if (!r[0]) return null;
    const t = r[0].payload as TournamentResult;
    const ms = await this.db.select().from(T.matchSimulations).where(and(eq(T.matchSimulations.roomCode, code), eq(T.matchSimulations.seed, t.seed), eq(T.matchSimulations.stage, 'league')));
    t.matches = ms.map(m => m.result as any).sort((a, b) => parseInt(a.id.slice(1)) - parseInt(b.id.slice(1)));
    return t;
  }
  async close() { await this.pool.end(); }
}

export function createStore(): EventStore {
  if (process.env.DATABASE_URL) return new PgStore(process.env.DATABASE_URL);
  if (process.env.STORE === 'memory') return new MemoryStore();
  return new FileStore(process.env.FILE_STORE_DIR ?? path.resolve(process.cwd(), '.arena-data'));
}

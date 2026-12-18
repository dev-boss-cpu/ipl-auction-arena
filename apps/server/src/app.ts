/** HTTP (REST) + Socket.IO server. Exported as a factory so integration tests can run it in-process. */
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import express from 'express';
import compression from 'compression';
import cors from 'cors';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import { TEAMS, TEAM_CODES, analyseSquad, simulateTournament, RULES_2026, type TeamCode, type RoomConfig, type Player } from '@arena/shared';
import { data, loadData, DATA_DIR } from './data';
import { createStore, hashToken, type EventStore } from './store';
import { RoomRuntime, realClock, newId, newRoomCode, type Clock, type CommandResult, type Timing } from './room';

const TeamZ = z.enum(TEAM_CODES as [TeamCode, ...TeamCode[]]);
const ConfigZ = z.object({
  mode: z.enum(['recreation', 'custom']), season: z.literal(2026), timerSec: z.number().int().min(3).max(60), introSec: z.number().int().min(0).max(10),
  aiDifficulty: z.enum(['easy', 'medium', 'hard', 'expert']), purseLakh: z.number().int().min(1000).max(30000).nullable(), useRetentions: z.boolean(),
  maxSquad: z.number().int().min(11).max(30), maxOverseas: z.number().int().min(0).max(12), minSquad: z.number().int().min(11).max(25),
  incrementOverrideLakh: z.number().int().min(5).max(500).nullable(), order: z.enum(['official', 'sets', 'random', 'custom']), customOrder: z.array(z.string().max(80)).max(500).nullable(),
  pool: z.enum(['2026-auction', 'all']), acceleratedRound: z.boolean(), allowLateJoin: z.boolean(), tournament: z.boolean(), showAiReasoning: z.boolean(),
}).partial().strict();

export interface AppOptions { store?: EventStore; clock?: Clock; timing?: Partial<Timing>; corsOrigin?: string | string[] }

export async function createApp(opts: AppOptions = {}) {
  const store = opts.store ?? createStore();
  await store.init();
  const clock = opts.clock ?? realClock;
  const app = express();
  const server = http.createServer(app);
  const origin = opts.corsOrigin ?? (process.env.CORS_ORIGIN?.split(',') ?? '*');
  const io = new Server(server, { cors: { origin }, pingInterval: 10000, pingTimeout: 8000, connectionStateRecovery: { maxDisconnectionDuration: 2 * 60 * 1000 } });
  app.use(cors({ origin })); app.use(compression()); app.use(express.json({ limit: '2mb' }));

  // ---------------- simple per-IP rate limiter for REST
  const hits = new Map<string, { n: number; t: number }>();
  app.use((req, res, next) => {
    const k = req.ip ?? 'x'; const now = Date.now(); const h = hits.get(k) ?? { n: 0, t: now };
    if (now - h.t > 60000) { h.n = 0; h.t = now; } h.n++; hits.set(k, h);
    if (h.n > 600) return res.status(429).json({ error: 'Too many requests' });
    next();
  });

  // ---------------- rooms registry
  const rooms = new Map<string, RoomRuntime>();
  const pending = new Map<string, boolean>();
  const broadcast = (room: RoomRuntime) => {
    if (pending.get(room.code)) return; pending.set(room.code, true);
    setImmediate(() => { pending.delete(room.code); io.to(room.code).emit('state', room.publicState()); });
  };
  const deps = () => ({ store, clock, data: data(), onChange: (r: RoomRuntime) => broadcast(r), timing: opts.timing });
  async function getRoom(code: string): Promise<RoomRuntime | null> {
    code = code.toUpperCase();
    if (rooms.has(code)) return rooms.get(code)!;
    const ev = await store.load(code); if (!ev.length) return null;
    const r = RoomRuntime.restore(deps(), ev); rooms.set(code, r); return r;
  }
  for (const code of await store.listUnfinished()) { try { await getRoom(code); } catch (e) { console.error('restore failed', code, e); } }

  // ---------------- auth (guest)
  async function userFromToken(token?: string) { if (!token) return null; return store.userByTokenHash(hashToken(token)); }
  app.post('/api/auth/guest', async (req, res) => {
    const name = z.string().trim().min(1).max(24).safeParse(req.body?.name);
    if (!name.success) return res.status(400).json({ error: 'Name must be 1–24 characters.' });
    const existing = await userFromToken(req.body?.token);
    if (existing) { existing.displayName = name.data; await store.saveUser(existing); return res.json({ userId: existing.id, token: req.body.token, name: existing.displayName }); }
    const token = newId(24); const userId = 'u_' + newId(8);
    await store.saveUser({ id: userId, displayName: name.data, tokenHash: hashToken(token), provider: 'guest' });
    res.json({ userId, token, name: name.data });
  });
  app.get('/api/auth/providers', (_req, res) => res.json({ guest: true, google: !!process.env.GOOGLE_CLIENT_ID, note: process.env.GOOGLE_CLIENT_ID ? undefined : 'Google sign-in is optional: set GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET to enable (see README).' }));

  // ---------------- data API
  app.get('/api/health', (_req, res) => res.json({ ok: true, store: store.kind, rooms: rooms.size, dataThrough: data().db.dataThrough }));
  app.get('/api/players', (req, res) => {
    const d = data(); res.setHeader('ETag', d.etag); res.setHeader('Cache-Control', 'public, max-age=300');
    if (req.headers['if-none-match'] === d.etag) return res.status(304).end();
    res.type('application/json').send(d.publicJson);
  });
  app.get('/api/players/:id', (req, res) => {
    const d = data(); const p = d.players.get(req.params.id); if (!p) return res.status(404).json({ error: 'Player not found' });
    res.json({ ...p, valuation: d.valuationsNow.get(p.id), valuation2025: d.valuations2025.get(p.id) });
  });
  app.get('/api/meta', (_req, res) => res.json({ teams: TEAMS, rules: { ...RULES_2026, increments: RULES_2026.increments.map(i => ({ ...i, upToLakh: Number.isFinite(i.upToLakh) ? i.upToLakh : null })) }, auction2026: { ...data().auction2026, catalogue: undefined } }));
  app.get('/api/teams/2026', (_req, res) => {
    const d = data();
    const out = TEAM_CODES.map(c => {
      const squad = d.verified.filter(p => p.auction2026?.team === c && p.auction2026.status !== 'unsold');
      const a = analyseSquad(squad.filter(p => p.availability.status === 'available'));
      return { code: c, purseBeforeLakh: d.auction2026.teams[c].purseLakh, spentLakh: d.auction2026.results.filter(r => r.team === c).reduce((x, r) => x + r.priceLakh, 0), squad: squad.map(p => p.id), analysis: { ...a, xi: a.xi.map(p => p.id), impactOptions: a.impactOptions.map(p => p.id) } };
    });
    res.json(out);
  });

  // ---------------- room REST (summaries, history, tournament)
  const auth = async (req: express.Request) => userFromToken(req.header('x-arena-token') ?? undefined);
  app.get('/api/history', async (req, res) => { const u = await auth(req); if (!u) return res.status(401).json({ error: 'Sign in as a guest first.' }); res.json(await store.roomsForUser(u.id)); });
  app.get('/api/rooms/:code', async (req, res) => { const r = await getRoom(req.params.code); if (!r) return res.status(404).json({ error: 'Room not found' }); res.json(r.publicState()); });
  app.get('/api/rooms/:code/events', async (req, res) => { const ev = await store.load(req.params.code.toUpperCase()); if (!ev.length) return res.status(404).json({ error: 'Room not found' }); res.json(ev); });
  const squadsOf = (r: RoomRuntime) => Object.fromEntries(TEAM_CODES.map(c => [c, r.state.teams[c].squad.map(s => data().players.get(s.playerId)!).filter((p): p is Player => !!p && p.availability.status === 'available')])) as Record<TeamCode, Player[]>;
  app.get('/api/rooms/:code/analysis', async (req, res) => {
    const r = await getRoom(req.params.code); if (!r) return res.status(404).json({ error: 'Room not found' });
    const sq = squadsOf(r);
    res.json(Object.fromEntries(TEAM_CODES.map(c => { const a = analyseSquad(sq[c]); return [c, { ...a, xi: a.xi.map(p => p.id), impactOptions: a.impactOptions.map(p => p.id) }]; })));
  });
  app.get('/api/rooms/:code/tournament', async (req, res) => { const t = await store.loadTournament(req.params.code.toUpperCase()); if (!t) return res.status(404).json({ error: 'No tournament simulated yet' }); res.json(t); });
  app.post('/api/rooms/:code/tournament', async (req, res) => {
    const u = await auth(req); if (!u) return res.status(401).json({ error: 'Sign in first.' });
    const r = await getRoom(req.params.code); if (!r) return res.status(404).json({ error: 'Room not found' });
    // any signed-in guest with the room code may simulate once the auction is complete (read-only on squads)
    if (r.state.status !== 'complete') return res.status(409).json({ error: 'Finish the auction first.' });
    if (!r.state.config.tournament) return res.status(409).json({ error: 'Tournament mode is disabled for this room.' });
    const seed = z.number().int().min(1).max(1e9).catch(Math.floor(Math.random() * 1e6)).parse(req.body?.seed);
    const t = simulateTournament(squadsOf(r), data().league, seed);
    await store.saveTournament(r.code, t);
    res.json(t);
  });

  // ---------------- admin data management
  const admin = (req: express.Request) => !!process.env.ADMIN_TOKEN && req.header('x-admin-token') === process.env.ADMIN_TOKEN;
  app.post('/api/admin/photos', (req, res) => {
    if (!admin(req)) return res.status(403).json({ error: 'Admin token required' });
    const m = z.record(z.string(), z.string().url()).safeParse(req.body); if (!m.success) return res.status(400).json({ error: 'Expected {playerId: imageUrl}' });
    const f = path.join(DATA_DIR, 'photos.json'); const cur = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
    fs.writeFileSync(f, JSON.stringify({ ...cur, ...m.data }, null, 1)); loadData(); res.json({ ok: true, count: Object.keys(m.data).length });
  });
  const SOURCE_FILES = { player_meta: 'player_meta.psv', auction_sold: 'auction2026_sold.csv', auction_unsold: 'auction2026_unsold.csv', retentions: 'retentions2026.json', aliases: 'aliases.json' } as const;
  app.post('/api/admin/import', async (req, res) => {
    if (!admin(req)) return res.status(403).json({ error: 'Admin token required' });
    const b = z.object({ file: z.enum(Object.keys(SOURCE_FILES) as [keyof typeof SOURCE_FILES]), content: z.string().min(10).max(5_000_000) }).safeParse(req.body);
    if (!b.success) return res.status(400).json({ error: b.error.message });
    const dir = path.resolve(DATA_DIR, '../sources'); const target = path.join(dir, SOURCE_FILES[b.data.file]);
    fs.copyFileSync(target, target + '.bak'); fs.writeFileSync(target, b.data.content);
    const ok = await reingest();
    if (!ok.ok) { fs.copyFileSync(target + '.bak', target); return res.status(422).json({ error: 'Ingestion failed — previous file restored.', log: ok.log }); }
    loadData(); res.json({ ok: true, log: ok.log });
  });
  app.post('/api/admin/reingest', async (req, res) => { if (!admin(req)) return res.status(403).json({ error: 'Admin token required' }); const r = await reingest(); if (r.ok) loadData(); res.status(r.ok ? 200 : 500).json(r); });
  function reingest(): Promise<{ ok: boolean; log: string }> {
    return new Promise(resolve => {
      const root = path.resolve(DATA_DIR, '../..');
      const p = spawn(process.execPath, ['--import', 'tsx', path.join(root, 'scripts/ingest-cricsheet.ts')], { cwd: root });
      let log = ''; p.stdout.on('data', d => (log += d)); p.stderr.on('data', d => (log += d));
      p.on('close', c => resolve({ ok: c === 0, log: log.slice(-4000) }));
    });
  }

  // ---------------- sockets
  io.use(async (socket, next) => {
    const u = await userFromToken(socket.handshake.auth?.token);
    if (!u) return next(new Error('unauthorized'));
    socket.data.userId = u.id; socket.data.name = u.displayName; next();
  });
  const socketsByUser = new Map<string, Set<string>>();

  io.on('connection', (socket: Socket) => {
    const uid: string = socket.data.userId;
    let current: RoomRuntime | null = null;
    const onRate = { n: 0, t: Date.now() };
    const guard = <T>(schema: z.ZodType<T>, fn: (input: T, ack: (r: CommandResult) => void) => void | Promise<void>) => async (input: unknown, ack?: (r: CommandResult) => void) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const now = Date.now(); if (now - onRate.t > 1000) { onRate.n = 0; onRate.t = now; } if (++onRate.n > 25) return reply({ ok: false, code: 'RATE_LIMITED', error: 'Slow down.' });
      const parsed = schema.safeParse(input); if (!parsed.success) return reply({ ok: false, code: 'BAD_INPUT', error: parsed.error.issues[0]?.message ?? 'Invalid input' });
      try { await fn(parsed.data, reply); } catch (e) { console.error(e); reply({ ok: false, code: 'SERVER', error: 'Server error' }); }
    };
    const need = (reply: (r: CommandResult) => void) => { if (!current) { reply({ ok: false, code: 'NO_ROOM', error: 'Join a room first.' }); return null; } return current; };
    const attach = (r: RoomRuntime) => {
      if (current && current !== r) { socket.leave(current.code); }
      current = r; socket.join(r.code);
      if (!socketsByUser.has(uid)) socketsByUser.set(uid, new Set()); socketsByUser.get(uid)!.add(socket.id);
      r.setConnected(uid, true); broadcast(r);
    };

    socket.on('room:create', guard(z.object({ name: z.string().trim().min(1).max(40), config: ConfigZ.optional() }), async (inp, reply) => {
      let code = newRoomCode(); while (rooms.has(code) || (await store.load(code)).length) code = newRoomCode();
      const r = await RoomRuntime.create(deps(), { code, name: inp.name, hostId: uid, hostName: socket.data.name, config: inp.config as Partial<RoomConfig> });
      rooms.set(code, r); attach(r); reply({ ok: true, data: { code, you: uid, state: r.publicState() } });
    }));
    socket.on('room:join', guard(z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/) }), async (inp, reply) => {
      const r = await getRoom(inp.code); if (!r) return reply({ ok: false, code: 'NOT_FOUND', error: 'No room with that code.' });
      const j = r.join(uid, socket.data.name); if (!j.ok) return reply(j);
      attach(r); reply({ ok: true, data: { code: r.code, you: uid, state: r.publicState(), autobid: null } });
    }));
    socket.on('room:claim', guard(z.object({ team: TeamZ, participantId: z.string().max(40).optional() }), (inp, reply) => { const r = need(reply); if (r) reply(r.claimTeam(uid, inp.team, !!inp.participantId, inp.participantId)); }));
    socket.on('room:release', guard(z.object({}).strict(), (_i, reply) => { const r = need(reply); if (r) reply(r.releaseTeam(uid)); }));
    socket.on('room:config', guard(ConfigZ, (patch, reply) => { const r = need(reply); if (r) reply(r.updateConfig(uid, patch as Partial<RoomConfig>)); }));
    socket.on('host:start', guard(z.object({}).strict(), (_i, reply) => { const r = need(reply); if (r) reply(r.start(uid)); }));
    socket.on('host:pause', guard(z.object({}).strict(), (_i, reply) => { const r = need(reply); if (r) reply(r.pause(uid)); }));
    socket.on('host:resume', guard(z.object({}).strict(), (_i, reply) => { const r = need(reply); if (r) reply(r.resume(uid)); }));
    socket.on('bid', guard(z.object({ seq: z.number().int().positive(), amountLakh: z.number().int().positive().max(100000), clientBidId: z.string().min(4).max(64), basisLakh: z.number().int().min(0).max(100000).optional() }), (inp, reply) => { const r = need(reply); if (r) reply(r.bid(uid, inp)); }));
    socket.on('pass', guard(z.object({ seq: z.number().int().positive() }), (inp, reply) => { const r = need(reply); if (r) reply(r.pass(uid, inp.seq)); }));
    socket.on('autobid', guard(z.object({ seq: z.number().int().positive(), maxLakh: z.number().int().positive().max(100000).nullable() }), (inp, reply) => { const r = need(reply); if (r) reply(r.setAutobid(uid, inp)); }));
    socket.on('state:sync', guard(z.object({}).strict(), (_i, reply) => { const r = need(reply); if (r) reply({ ok: true, data: r.publicState() }); }));
    socket.on('disconnect', () => {
      const set = socketsByUser.get(uid); set?.delete(socket.id);
      if (current && (!set || set.size === 0)) { current.setConnected(uid, false); broadcast(current); }
    });
  });

  return {
    app, server, io, store, rooms,
    listen: (port: number) => new Promise<number>(res => server.listen(port, () => res((server.address() as { port: number }).port))),
    close: async () => { for (const r of rooms.values()) { r.dispose(); await r.flush(); } io.close(); await new Promise(r => server.close(() => r(null))); await store.close(); },
  };
}

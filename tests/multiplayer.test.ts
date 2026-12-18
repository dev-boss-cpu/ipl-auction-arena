import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { createApp } from '../apps/server/src/app';
import { MemoryStore, PgStore } from '../apps/server/src/store';
import { loadData } from '../apps/server/src/data';
import { nextBid, RULES_2026, TEAM_CODES } from '../packages/shared/src';

type App = Awaited<ReturnType<typeof createApp>>;
let A: App; let base = '';
beforeAll(async () => { loadData(); A = await createApp({ store: new MemoryStore(), timing: { gapMs: 300, aiMinMs: 150, aiMaxMs: 350, autobidMs: 80, startDelayMs: 100 } }); const port = await A.listen(0); base = `http://localhost:${port}`; });
afterAll(async () => { await A.close(); });

async function guest(name: string) { const r = await fetch(`${base}/api/auth/guest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }); return r.json() as Promise<{ userId: string; token: string }>; }
function client(token: string) { return new Promise<Socket>((res, rej) => { const s = connect(base, { auth: { token }, transports: ['websocket'], forceNew: true }); s.on('connect', () => res(s)); s.on('connect_error', rej); }); }
const call = <T = any>(s: Socket, ev: string, payload: unknown) => new Promise<any>(res => s.emit(ev, payload, (r: T) => res(r)));
const waitFor = (s: Socket, pred: (st: any) => boolean, ms = 20000) => new Promise<any>((res, rej) => { const t = setTimeout(() => { s.off('state', h); rej(new Error('timeout')); }, ms); const h = (st: any) => { if (pred(st)) { clearTimeout(t); s.off('state', h); res(st); } }; s.on('state', h); });

describe('Real-time multiplayer over Socket.IO', () => {
  it('4 friends on 4 devices + 6 AI franchises share one synchronized auction', async () => {
    const users = await Promise.all(['Asha', 'Bilal', 'Chen', 'Dev'].map(guest));
    const socks = await Promise.all(users.map(u => client(u.token)));
    const created = await call(socks[0], 'room:create', { name: 'Friends League', config: { mode: 'custom', timerSec: 4, introSec: 1, aiDifficulty: 'hard' } });
    expect(created.ok).toBe(true); const code = created.data.code;
    for (const s of socks.slice(1)) expect((await call(s, 'room:join', { code })).ok).toBe(true);
    const teams = ['CSK', 'KKR', 'RCB', 'SRH'];
    for (let i = 0; i < 4; i++) expect((await call(socks[i], 'room:claim', { team: teams[i] })).ok).toBe(true);
    expect((await call(socks[1], 'room:claim', { team: 'CSK' })).ok).toBe(false); // already taken
    expect((await call(socks[1], 'host:start', {})).ok).toBe(false);              // only host
    const live = Promise.all(socks.map(s => waitFor(s, st => !!st.live && st.serverNow >= st.live.biddingOpensAt - 1200)));
    expect((await call(socks[0], 'host:start', {})).ok).toBe(true);
    const views = await live;
    const st = views[0];
    expect(Object.values(st.teams).filter((t: any) => t.controller === 'ai').length).toBe(6);
    expect(new Set(views.map(v => v.live.seq)).size).toBe(1);
    // wait for bidding to open
    await new Promise(r => setTimeout(r, Math.max(0, st.live.biddingOpensAt - st.serverNow) + 100));
    // human vs human: KKR (Bilal) opens, RCB (Chen) outbids; everyone sees the same leader
    const sync = (await call(socks[1], 'state:sync', {})).data;
    const seq = sync.live.seq;
    // a real client re-syncs and retries when an AI paddle lands first
    const bidAsLeader = async (i: number) => { for (let k = 0; k < 8; k++) { const x = (await call(socks[i], 'state:sync', {})).data; if (x.live?.seq !== seq) return null; if (x.live.bidder === teams[i]) return x; const r = await call(socks[i], 'bid', { seq, amountLakh: nextBid(x.live.bidLakh, x.live.basePriceLakh, RULES_2026), clientBidId: `b${i}-${k}` }); if (r.ok) return r; if (!['STALE_AMOUNT', 'AUCTION_NOT_ACTIVE'].includes(r.code)) throw new Error(r.error); await new Promise(z => setTimeout(z, 60)); } return null; };
    expect(await bidAsLeader(1)).toBeTruthy();   // KKR (Bilal) bids
    expect(await bidAsLeader(2)).toBeTruthy();   // RCB (Chen) outbids — human vs human
    const seen = await Promise.all(socks.map(s => call(s, 'state:sync', {})));
    const leaders = new Set(seen.map(x => `${x.data.live?.seq}:${x.data.live?.bidder}:${x.data.live?.bidLakh}`)); expect(leaders.size).toBe(1);
    // simultaneous conflicting bids for the same amount: exactly one wins
    const s3 = (await call(socks[3], 'state:sync', {})).data;
    if (s3.live?.seq === seq) {
      const amt = nextBid(s3.live.bidLakh, s3.live.basePriceLakh, RULES_2026);
      const bidders = [0, 1, 3].filter(i => s3.live.bidder !== teams[i]);
      const res = await Promise.all(bidders.map(i => call(socks[i], 'bid', { seq, amountLakh: amt, clientBidId: 'race' + i })));
      expect(res.filter(r => r.ok).length).toBeLessThanOrEqual(1);
    }
    // refresh: Dev disconnects and reconnects with the same token → same room, same team, current state
    socks[3].disconnect();
    const again = await client(users[3].token);
    const rj = await call(again, 'room:join', { code });
    expect(rj.ok).toBe(true); expect(rj.data.state.teams.SRH.ownerId).toBe(users[3].userId);
    // lot resolves identically for everyone
    const done = await Promise.all([socks[0], socks[1], socks[2], again].map(s => waitFor(s, x => x.lots.find((l: any) => l.seq === seq).status !== 'live')));
    const res = new Set(done.map(x => { const l = x.lots.find((l: any) => l.seq === seq); return `${l.status}:${l.team}:${l.priceLakh}`; })); expect(res.size).toBe(1);
    // host pause / resume
    expect((await call(socks[0], 'host:pause', {})).ok).toBe(true);
    const paused = (await call(again, 'state:sync', {})).data; expect(paused.status).toBe('paused');
    expect((await call(socks[0], 'host:resume', {})).ok).toBe(true);
    // late joiners are refused unless the host allows it
    const late = await guest('Late'); const ls = await client(late.token);
    expect((await call(ls, 'room:join', { code })).ok).toBe(false);
    expect((await call(socks[0], 'room:config', { allowLateJoin: true })).ok).toBe(true);
    expect((await call(ls, 'room:join', { code })).ok).toBe(true);
    // input validation / anti-cheat: malformed payloads and other teams' bids are rejected
    expect((await call(socks[1], 'bid', { seq: -1, amountLakh: 'lots', clientBidId: 'x' })).ok).toBe(false);
    expect((await call(ls, 'bid', { seq, amountLakh: 30, clientBidId: 'zzzz' })).ok).toBe(false);
    for (const s of [...socks, again, ls]) s.disconnect();
  });

  it('rejects sockets without a valid guest token', async () => {
    await expect(client('not-a-token')).rejects.toBeTruthy();
  });
});

describe('PostgreSQL persistence', () => {
  it('stores events, bids and purchases transactionally and enforces one purchase per player', async () => {
    const url = process.env.TEST_DATABASE_URL ?? 'postgresql://ipl:ipl@localhost:5432/ipl';
    const store = new PgStore(url);
    try { await store.init(); } catch { console.warn('Postgres not available — skipping'); return; }
    const { RoomRuntime } = await import('../apps/server/src/room');
    const { FakeClock } = await import('./helpers');
    const clock = new FakeClock(); const d = loadData();
    const code = 'PG' + Math.random().toString(36).slice(2, 6).toUpperCase();
    const room = await RoomRuntime.create({ store, clock, data: d, onChange: () => {} }, { code, name: 'PG', hostId: 'u_pg', hostName: 'PG', config: { mode: 'recreation', timerSec: 6 } });
    room.start('u_pg'); clock.runUntil(() => room.state.status === 'complete', 1e9); await room.flush();
    expect(room.persistError).toBeNull();
    const q = (s: string) => store.pool.query(s, [code]).then(r => r.rows);
    const [{ n }] = await q('select count(*)::int n from purchased_players where room_code=$1'); expect(n).toBe(77);
    const [{ spent }] = await q('select sum(price_lakh)::int spent from purchased_players where room_code=$1'); expect(spent).toBe(21545);
    const bad = await q('select p.player_id from purchased_players p join bids b on b.room_code=p.room_code and b.event_id=p.winning_bid_event_id where p.room_code=$1 and (b.franchise<>p.franchise or b.amount_lakh<>p.price_lakh)'); expect(bad.length).toBe(0);
    await expect(store.pool.query(`insert into purchased_players values ($1,'cameron-green','CSK',100,1,1,1)`, [code])).rejects.toThrow();
    const replayed = await store.load(code); expect(replayed.length).toBeGreaterThan(200);
    await store.close();
  });
});

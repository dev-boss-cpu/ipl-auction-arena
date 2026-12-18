import { describe, it, expect, beforeAll } from 'vitest';
import { RoomRuntime } from '../apps/server/src/room';
import { MemoryStore } from '../apps/server/src/store';
import { loadData, type DataBundle } from '../apps/server/src/data';
import { TEAM_CODES, nextBid, RULES_2026, replay, type TeamCode, type RoomConfig } from '../packages/shared/src';
import { FakeClock } from './helpers';

let d: DataBundle;
beforeAll(() => { d = loadData(); });

async function makeRoom(cfg: Partial<RoomConfig>, humans: TeamCode[] = []) {
  const clock = new FakeClock(); const store = new MemoryStore(); let changes = 0;
  const room = await RoomRuntime.create({ store, clock, data: d, onChange: () => { changes++; } }, { code: 'TEST01', name: 'Test', hostId: 'host', hostName: 'Host', config: cfg });
  humans.forEach((t, i) => { const pid = i === 0 ? 'host' : `h${i}`; if (i > 0) room.join(pid, `Human ${i}`); expect(room.claimTeam(pid, t).ok).toBe(true); });
  return { clock, store, room, changes: () => changes };
}
const runToEnd = (clock: FakeClock, room: RoomRuntime) => clock.runUntil(() => room.state.status === 'complete', 10 * 3600_000);

function checkInvariants(room: RoomRuntime) {
  const s = room.state; const seen = new Set<string>();
  for (const c of TEAM_CODES) {
    const t = s.teams[c];
    expect(t.purseLakh).toBeGreaterThanOrEqual(0);
    expect(t.squad.length).toBeLessThanOrEqual(s.config.maxSquad);
    expect(t.squad.filter(x => x.overseas).length).toBeLessThanOrEqual(s.config.maxOverseas);
    expect(t.overseas).toBe(t.squad.filter(x => x.overseas).length);
    expect(t.initialPurseLakh - t.spentLakh).toBe(t.purseLakh);
    for (const x of t.squad) { expect(seen.has(x.playerId)).toBe(false); seen.add(x.playerId); }
  }
}

describe('IPL 2026 recreation (Mode A)', () => {
  it('reproduces the verified historical results when no human intervenes', async () => {
    const { clock, room, store } = await makeRoom({ mode: 'recreation', timerSec: 8 });
    expect(room.start('host').ok).toBe(true);
    runToEnd(clock, room); await room.flush();
    const s = room.state;
    expect(s.stats.sold).toBe(77);
    expect(s.stats.overseasSold).toBe(29);
    expect(s.stats.totalSpentLakh).toBe(21545);
    for (const r of d.auction2026.results) {
      const lot = s.lots.find(l => l.playerId === r.playerId)!;
      expect([lot.playerId, lot.status, lot.team, lot.priceLakh]).toEqual([r.playerId, 'sold', r.team, r.priceLakh]);
    }
    for (const u of d.auction2026.unsold) expect(s.lots.find(l => l.playerId === u)!.status).toBe('unsold');
    // remaining purses match the official IPL figures (iplt20.com/auction/2026)
    const official: Record<string, number> = { CSK: 240, DC: 35, GT: 195, KKR: 45, LSG: 455, MI: 55, PBKS: 350, RR: 265, RCB: 25, SRH: 545 };
    for (const c of TEAM_CODES) { expect(s.teams[c].purseLakh).toBe(official[c]); expect(s.teams[c].squad.length).toBe(25); }
    checkInvariants(room);
    // every purchase is traceable to its winning bid event, and the event log replays to identical state
    const events = await store.load('TEST01');
    for (const c of TEAM_CODES) for (const x of s.teams[c].squad.filter(x => x.acquired === 'auction')) {
      const bid = events.find(e => e.id === x.eventId)!; expect(bid.type).toBe('BID_PLACED');
      expect((bid as any).team).toBe(c); expect((bid as any).amountLakh).toBe(x.priceLakh);
    }
    const re = replay(events)!; expect(re.teams).toEqual(s.teams); expect(re.lots).toEqual(s.lots);
    // Cameron Green's bidding war: underbidder CSK, sold to KKR for 25.2 Cr
    const green = events.filter(e => e.type === 'BID_PLACED' && (e as any).seq === s.lots.find(l => l.playerId === 'cameron-green')!.seq) as any[];
    expect(new Set(green.map(b => b.team))).toEqual(new Set(['KKR', 'CSK'])); expect(green.at(-1).team).toBe('KKR'); expect(green.at(-1).amountLakh).toBe(2520);
  });

  it('lets a human outbid the historical winner (what-if)', async () => {
    const { clock, room } = await makeRoom({ mode: 'recreation', timerSec: 8 }, ['CSK']);
    room.start('host');
    const greenSeq = room.state.lots.find(l => l.playerId === 'cameron-green')!.seq;
    clock.runUntil(() => room.state.live?.seq === greenSeq);
    // CSK (human) keeps raising until KKR's real ceiling (25.2 Cr) is exceeded
    clock.runUntil(() => { const l = room.state.live; if (!l || l.seq !== greenSeq) return room.state.lots.find(x => x.seq === greenSeq)!.status === 'sold'; if (l.bidder !== 'CSK' && clock.now() >= l.biddingOpensAt) { room.bid('host', { seq: greenSeq, amountLakh: nextBid(l.bidLakh, l.basePriceLakh, RULES_2026), clientBidId: 'b' + clock.now() }); } return false; });
    const lot = room.state.lots.find(l => l.seq === greenSeq)!;
    expect(lot.team).toBe('CSK'); expect(lot.priceLakh).toBe(2540); // one increment above KKR's real limit
    checkInvariants(room);
  });
});

describe('Custom auction (Mode B) with 10 AI franchises', () => {
  for (const difficulty of ['easy', 'medium', 'hard', 'expert'] as const) {
    it(`completes legally at ${difficulty} difficulty`, async () => {
      const { clock, room, store } = await makeRoom({ mode: 'custom', aiDifficulty: difficulty, timerSec: 6 });
      room.start('host'); runToEnd(clock, room); await room.flush();
      const s = room.state; expect(s.status).toBe('complete'); checkInvariants(room);
      for (const c of TEAM_CODES) expect(s.teams[c].squad.length).toBeGreaterThanOrEqual(18);
      expect(s.stats.sold).toBeGreaterThan(40);
      // AI vs AI competition happened (lots with at least two different bidding teams)
      const events = await store.load('TEST01');
      const bySeq = new Map<number, Set<string>>(); for (const e of events) if (e.type === 'BID_PLACED') { if (!bySeq.has(e.seq)) bySeq.set(e.seq, new Set()); bySeq.get(e.seq)!.add(e.team); }
      expect([...bySeq.values()].filter(x => x.size >= 2).length).toBeGreaterThan(10);
      // explainable decisions exist
      expect(events.some(e => e.type === 'TEAM_PASSED' && e.ai && (e.reason ?? '').includes('valuation'))).toBe(true);
    });
  }

  it('mega-auction (no retentions) fills every squad to at least 18 with 120 Cr purses', async () => {
    const { clock, room } = await makeRoom({ mode: 'custom', useRetentions: false, timerSec: 5, introSec: 1 });
    room.start('host'); runToEnd(clock, room);
    checkInvariants(room);
    for (const c of TEAM_CODES) { expect(room.state.teams[c].squad.length).toBeGreaterThanOrEqual(18); expect(room.state.teams[c].initialPurseLakh).toBe(12000); }
  });

  it('AI teams adapt their needs after purchases', async () => {
    const { clock, room } = await makeRoom({ mode: 'custom', timerSec: 6 });
    room.start('host');
    clock.runUntil(() => !!room.state.live);
    const before = Object.fromEntries(TEAM_CODES.map(c => [c, { ...room.plan(c)!.needs }]));
    clock.runUntil(() => room.state.stats.sold >= 25);
    clock.runUntil(() => !!room.state.live);
    const changed = TEAM_CODES.filter(c => JSON.stringify(room.plan(c)!.needs) !== JSON.stringify(before[c]));
    expect(changed.length).toBeGreaterThan(3);
    // a team that bought fast bowlers has a lower pace need than before
    const buyer = TEAM_CODES.find(c => room.state.teams[c].squad.some(x => x.acquired === 'auction' && d.players.get(x.playerId)!.bowlType === 'pace' && d.players.get(x.playerId)!.role === 'BOWL'));
    if (buyer) expect(room.plan(buyer)!.needs.pace).toBeLessThanOrEqual(before[buyer].pace);
  });
});

describe('Bid validation and integrity', () => {
  async function liveRoom(humans: TeamCode[] = ['MI', 'RCB']) {
    const r = await makeRoom({ mode: 'custom', timerSec: 10 }, humans);
    r.room.start('host'); r.clock.runUntil(() => !!r.room.state.live && r.clock.now() >= r.room.state.live.biddingOpensAt);
    return r;
  }
  it('human can outbid human and AI; stale and duplicate bids are rejected', async () => {
    const { room, clock } = await liveRoom();
    const l = () => room.state.live!;
    const amt = () => nextBid(l().bidLakh, l().basePriceLakh, RULES_2026);
    const seq = l().seq;
    // MI (host) has tiny purse (₹2.75 Cr). Use RCB (h1) for the war.
    const a1 = amt(); expect(room.bid('h1', { seq, amountLakh: a1, clientBidId: 'x1' }).ok).toBe(true);
    expect(room.bid('h1', { seq, amountLakh: amt(), clientBidId: 'x2' })).toMatchObject({ ok: false, code: 'ALREADY_HIGHEST' });
    expect(room.bid('host', { seq, amountLakh: a1, clientBidId: 'y1' })).toMatchObject({ ok: false, code: 'STALE_AMOUNT' });
    const a2 = amt(); const r2 = room.bid('host', { seq, amountLakh: a2, clientBidId: 'y2' });
    if (room.state.teams.MI.purseLakh >= a2 + 30 * 13) expect(r2.ok).toBe(true);
    expect(room.bid('host', { seq, amountLakh: a2, clientBidId: 'y2' })).toMatchObject({ ok: true, data: { duplicate: true } });
    // let AIs respond; then RCB outbids whoever leads
    clock.advance(3000);
    if (l().bidder !== 'RCB') expect(room.bid('h1', { seq, amountLakh: amt(), clientBidId: 'x3' }).ok).toBe(true);
    expect(l().bidder).toBe('RCB');
    checkInvariants(room);
  });

  it('enforces purse, reserve-for-minimum-squad, squad size and overseas limits', async () => {
    const { room } = await liveRoom(['MI']);
    const l = room.state.live!; const mi = room.state.teams.MI;
    // MI start with ₹2.75 Cr and 20 players: can only spend 2.75 Cr total; a bid above purse is illegal
    mi.purseLakh = 40; // force a tiny purse
    expect(room.bid('host', { seq: l.seq, amountLakh: nextBid(l.bidLakh, l.basePriceLakh, RULES_2026) + 1000, clientBidId: 'p1' }).ok).toBe(false);
    // squad full
    const full = room.state.teams.MI; const saved = full.squad.slice();
    while (full.squad.length < 25) full.squad.push({ ...saved[0], playerId: 'dummy' + full.squad.length });
    expect(room.bid('host', { seq: l.seq, amountLakh: nextBid(l.bidLakh, l.basePriceLakh, RULES_2026), clientBidId: 'p2' })).toMatchObject({ ok: false, code: 'SQUAD_FULL' });
    full.squad = saved;
    // overseas limit
    full.overseas = 8; (l as any).overseas = true; full.purseLakh = 5000;
    expect(room.bid('host', { seq: l.seq, amountLakh: nextBid(l.bidLakh, l.basePriceLakh, RULES_2026), clientBidId: 'p3' })).toMatchObject({ ok: false, code: 'OVERSEAS_LIMIT' });
    // reserve: with 10 players, must keep 30L × 7 for the remaining minimum squad
    full.overseas = 0; (l as any).overseas = false; full.squad = saved.slice(0, 10); full.purseLakh = 300;
    const next = nextBid(l.bidLakh, l.basePriceLakh, RULES_2026);
    const res = room.bid('host', { seq: l.seq, amountLakh: next, clientBidId: 'p4' });
    if (300 - next < 7 * 30) expect(res).toMatchObject({ ok: false, code: 'RESERVE_FOR_MIN_SQUAD' }); else expect(res.ok).toBe(true);
  });

  it('only the controller can bid for a franchise and bids before opening are rejected', async () => {
    const r = await makeRoom({ mode: 'custom', timerSec: 10 }, ['RCB']);
    r.room.join('intruder', 'X');
    r.room.start('host'); r.clock.runUntil(() => !!r.room.state.live);
    const l = r.room.state.live!;
    expect(r.room.bid('host', { seq: l.seq, amountLakh: l.basePriceLakh, clientBidId: 'early' })).toMatchObject({ ok: false });
    r.clock.advance(l.biddingOpensAt - r.clock.now() + 10);
    expect(r.room.bid('intruder', { seq: l.seq, amountLakh: l.basePriceLakh, clientBidId: 'i1' })).toMatchObject({ ok: false, code: 'NOT_YOUR_TEAM' });
  });

  it('pause/resume and full restore from the event log mid-auction', async () => {
    const { clock, room, store } = await makeRoom({ mode: 'custom', timerSec: 6 }, ['CSK']);
    room.start('host'); clock.runUntil(() => room.state.stats.sold >= 10);
    expect(room.pause('h9').ok).toBe(false);
    expect(room.pause('host').ok).toBe(true);
    const frozen = JSON.stringify(room.state.teams);
    clock.advance(60_000); expect(JSON.stringify(room.state.teams)).toBe(frozen);
    await room.flush(); room.dispose();
    const events = await store.load('TEST01');
    const restored = RoomRuntime.restore({ store, clock, data: d, onChange: () => {} }, events);
    expect(restored.state.teams).toEqual(room.state.teams);
    expect(restored.state.status).toBe('paused');
    expect(restored.resume('host').ok).toBe(true);
    clock.runUntil(() => restored.state.status === 'complete', 10 * 3600_000);
    checkInvariants(restored);
  });

  it('auto-bid places bids on the human\'s behalf up to the limit only', async () => {
    const { room, clock } = await liveRoom(['RCB']);
    const l = room.state.live!; const seq = l.seq;
    expect(room.setAutobid('host', { seq, maxLakh: l.basePriceLakh + 50 }).ok).toBe(true);
    clock.runUntil(() => room.state.live?.seq !== seq);
    const lot = room.state.lots.find(x => x.seq === seq)!;
    if (lot.team === 'RCB') expect(lot.priceLakh!).toBeLessThanOrEqual(l.basePriceLakh + 50);
    else if (lot.status === 'sold') expect(lot.priceLakh!).toBeGreaterThan(l.basePriceLakh + 50 - 30);
  });
});

describe('Jump bids', () => {
  it('accepts ladder jumps with a fresh basis and rejects stale or off-ladder amounts', async () => {
    const { room, clock } = await makeRoom({ mode: 'custom', timerSec: 30, introSec: 0 }, ['KKR']);
    room.start('host'); clock.runUntil(() => !!room.state.live && clock.now() >= room.state.live.biddingOpensAt);
    const l = room.state.live!; const basis = l.bidLakh ?? 0;
    let target = nextBid(l.bidLakh, l.basePriceLakh, RULES_2026); for (let i = 0; i < 3; i++) target = nextBid(target, l.basePriceLakh, RULES_2026);
    expect(room.bid('host', { seq: l.seq, amountLakh: target + 1, clientBidId: 'j0', basisLakh: basis }).ok).toBe(false);
    expect(room.bid('host', { seq: l.seq, amountLakh: target, clientBidId: 'j1', basisLakh: basis }).ok).toBe(true);
    expect(room.bid('host', { seq: l.seq, amountLakh: target + 500, clientBidId: 'j2', basisLakh: basis })).toMatchObject({ ok: false });
  });
});

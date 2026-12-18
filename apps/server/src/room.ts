/**
 * RoomRuntime — the server-authoritative auction engine for one room.
 * Every mutation goes through a command → validation → event → reduce → persist → broadcast pipeline.
 * Commands for one room run synchronously on the Node event loop, so two bids can never interleave.
 */
import crypto from 'node:crypto';
import {
  reduce, replay, buildPlan, assessLot, pickNextBidder, recreationOpener, mulberry32, hashSeed,
  nextBid, validateBid, playerFee, formatLakh, RULES_2026, TEAMS, TEAM_CODES, DEFAULT_CONFIG,
  type AuctionEvent, type EventInput, type RoomState, type RoomConfig, type TeamCode, type LotAssessment, type TeamPlan,
  type BidRejection, type SeasonRules,
} from '@arena/shared';
import type { DataBundle } from './data';
import type { EventStore } from './store';
import { buildAuction } from './catalogue';

export interface Clock { now(): number; setTimeout(fn: () => void, ms: number): unknown; clearTimeout(h: unknown): void }
export const realClock: Clock = { now: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: h => clearTimeout(h as NodeJS.Timeout) };

export type CommandResult = { ok: true; data?: unknown } | { ok: false; error: string; code?: BidRejection | string };
const fail = (code: string, error: string): CommandResult => ({ ok: false, code, error });

export interface RoomDeps { store: EventStore; clock: Clock; data: DataBundle; onChange: (room: RoomRuntime, events: AuctionEvent[]) => void; timing?: Partial<Timing> }
export interface Timing { gapMs: number; aiMinMs: number; aiMaxMs: number; autobidMs: number; startDelayMs: number }
const DEFAULT_TIMING: Timing = { gapMs: 2600, aiMinMs: 900, aiMaxMs: 2600, autobidMs: 450, startDelayMs: 1500 };

export class RoomRuntime {
  state!: RoomState;
  private nextEventId = 1;
  private persistChain: Promise<void> = Promise.resolve();
  private timers: Record<'deadline' | 'next' | 'ai', unknown> = { deadline: null, next: null, ai: null };
  private assessments = new Map<TeamCode, LotAssessment>();
  private plans = new Map<TeamCode, TeamPlan>();
  private autobids = new Map<TeamCode, { seq: number; maxLakh: number; participantId: string }>();
  private buckets = new Map<string, { tokens: number; at: number }>();
  private recentBidIds: string[] = [];
  private rng = mulberry32(1);
  private timing: Timing;
  persistError: string | null = null;
  readonly rules: SeasonRules = RULES_2026;

  constructor(private deps: RoomDeps) { this.timing = { ...DEFAULT_TIMING, ...deps.timing }; }

  get code() { return this.state.code; }
  private names = (id: string) => this.deps.data.players.get(id)?.name ?? id;
  private now() { return Math.round(this.deps.clock.now()); }

  // ------------------------------------------------------------------ lifecycle
  static async create(deps: RoomDeps, opts: { code: string; name: string; hostId: string; hostName: string; config?: Partial<RoomConfig> }) {
    const r = new RoomRuntime(deps);
    r.rng = mulberry32(hashSeed(opts.code));
    r.emit([{ type: 'ROOM_CREATED', code: opts.code, name: opts.name, hostId: opts.hostId, hostName: opts.hostName, config: { ...DEFAULT_CONFIG, ...opts.config, humanTeams: [] } }]);
    return r;
  }

  /** Rebuild from the event log. A lot that was live when the server stopped resumes in a paused state. */
  static restore(deps: RoomDeps, events: AuctionEvent[]) {
    const r = new RoomRuntime(deps);
    const s = replay(events, id => deps.data.players.get(id)?.name ?? id);
    if (!s) throw new Error('empty event log');
    r.state = s; r.nextEventId = Math.max(0, ...events.map(e => e.id)) + 1; r.rng = mulberry32(hashSeed(s.code, r.nextEventId));
    for (const p of r.state.participants) p.connected = false;
    if (s.status === 'running') {
      if (s.live) r.emit([{ type: 'PAUSED', remainingMs: s.config.timerSec * 1000 }]);
      else r.scheduleNextLot(r.timing.startDelayMs);
    }
    return r;
  }

  flush() { return this.persistChain; }
  dispose() { for (const k of Object.keys(this.timers) as (keyof RoomRuntime['timers'])[]) this.clear(k); }

  private emit(inputs: EventInput[]) {
    const out: AuctionEvent[] = [];
    for (const i of inputs) {
      const e = { ...i, id: this.nextEventId++, at: Math.round(this.now()) } as AuctionEvent;
      this.state = reduce(this.state ?? null, e, this.names);
      out.push(e);
    }
    const snapshot = this.state;
    this.persistChain = this.persistChain.then(() => this.deps.store.append(snapshot.code, out, snapshot)).catch(err => { this.persistError = String(err); console.error('[persist]', snapshot.code, err); });
    this.deps.onChange(this, out);
    return out;
  }

  private clear(k: keyof RoomRuntime['timers']) { if (this.timers[k]) { this.deps.clock.clearTimeout(this.timers[k]); this.timers[k] = null; } }
  private at(k: keyof RoomRuntime['timers'], ms: number, fn: () => void) { this.clear(k); this.timers[k] = this.deps.clock.setTimeout(() => { this.timers[k] = null; try { fn(); } catch (err) { console.error('[room timer]', k, err); } }, Math.max(0, ms)); }

  // ------------------------------------------------------------------ participants
  isHost(pid: string) { return this.state.hostId === pid; }
  participant(pid: string) { return this.state.participants.find(p => p.id === pid); }
  setConnected(pid: string, connected: boolean) { const p = this.participant(pid); if (p) p.connected = connected; }

  join(pid: string, name: string): CommandResult {
    if (this.participant(pid)) return { ok: true };
    if (this.state.status === 'complete') return { ok: true, data: { spectator: true } }; // anyone with the code can view final results
    if (this.state.status !== 'lobby' && !this.state.config.allowLateJoin) return fail('LATE_JOIN_DISABLED', 'The host has not allowed late participants for this auction.');
    if (this.state.participants.length >= 10) return fail('ROOM_FULL', 'Room is full.');
    this.emit([{ type: 'PARTICIPANT_JOINED', participantId: pid, name }]);
    return { ok: true };
  }

  claimTeam(pid: string, team: TeamCode, asHost = false, targetPid?: string): CommandResult {
    const who = asHost && targetPid ? targetPid : pid;
    if (asHost && !this.isHost(pid)) return fail('NOT_HOST', 'Only the host can assign franchises.');
    if (!this.participant(who)) return fail('NOT_IN_ROOM', 'Not in this room.');
    if (!TEAM_CODES.includes(team)) return fail('BAD_TEAM', 'Unknown franchise.');
    if (this.state.status === 'complete') return fail('COMPLETE', 'Auction is over.');
    if (this.state.status !== 'lobby' && !this.state.config.allowLateJoin) return fail('LOCKED', 'Franchises are locked once the auction starts.');
    const t = this.state.teams[team];
    if (t.controller === 'human' && t.ownerId !== who) return fail('TAKEN', `${TEAMS[team].name} is already controlled by ${t.ownerName}.`);
    if (this.state.live?.bidder === team) return fail('LOCKED', 'Wait until the current lot closes.');
    this.emit([{ type: 'TEAM_CLAIMED', participantId: who, team }]);
    return { ok: true };
  }

  releaseTeam(pid: string): CommandResult {
    const p = this.participant(pid); if (!p?.team) return { ok: true };
    if (this.state.status !== 'lobby') return fail('LOCKED', 'Franchises are locked once the auction starts.');
    this.emit([{ type: 'TEAM_RELEASED', participantId: pid, team: p.team }]);
    return { ok: true };
  }

  updateConfig(pid: string, patch: Partial<RoomConfig>): CommandResult {
    if (!this.isHost(pid)) return fail('NOT_HOST', 'Only the host can change settings.');
    if (this.state.status !== 'lobby' && Object.keys(patch).some(k => !['allowLateJoin', 'showAiReasoning', 'timerSec'].includes(k))) return fail('LOCKED', 'Only timer, late-join and commentary settings can change during the auction.');
    if (patch.mode === 'recreation') Object.assign(patch, { useRetentions: true, purseLakh: null, maxSquad: 25, maxOverseas: 8, minSquad: 18, incrementOverrideLakh: null, order: 'official' });
    this.emit([{ type: 'CONFIG_UPDATED', patch }]);
    return { ok: true };
  }

  // ------------------------------------------------------------------ host controls
  start(pid: string): CommandResult {
    if (!this.isHost(pid)) return fail('NOT_HOST', 'Only the host can start the auction.');
    if (this.state.status !== 'lobby') return fail('STARTED', 'Auction already started.');
    const { lots, teams } = buildAuction(this.state.config, this.deps.data, this.state.code);
    if (!lots.length) return fail('EMPTY', 'The player pool is empty.');
    this.emit([{ type: 'AUCTION_STARTED', teams, lots }]);
    this.scheduleNextLot(this.timing.startDelayMs);
    return { ok: true };
  }

  pause(pid: string): CommandResult {
    if (!this.isHost(pid)) return fail('NOT_HOST', 'Only the host can pause.');
    if (this.state.status !== 'running') return fail('NOT_RUNNING', 'Auction is not running.');
    const remaining = this.state.live ? Math.max(1000, this.state.live.deadline - this.now()) : 0;
    this.clear('deadline'); this.clear('ai'); this.clear('next');
    this.emit([{ type: 'PAUSED', remainingMs: remaining }]);
    return { ok: true };
  }

  resume(pid: string): CommandResult {
    if (!this.isHost(pid)) return fail('NOT_HOST', 'Only the host can resume.');
    if (this.state.status !== 'paused') return fail('NOT_PAUSED', 'Auction is not paused.');
    const rem = Math.max(this.state.pausedRemainingMs ?? 0, this.state.live ? 5000 : 0);
    const now = this.now();
    this.emit([{ type: 'RESUMED', deadline: now + rem, biddingOpensAt: now }]);
    if (this.state.live) { if (!this.assessments.size) this.assessAll(); this.scheduleDeadline(); this.scheduleAI(this.aiDelay()); }
    else this.scheduleNextLot(this.timing.startDelayMs);
    return { ok: true };
  }

  // ------------------------------------------------------------------ bidding
  private allowRate(pid: string) {
    const now = this.now(); const b = this.buckets.get(pid) ?? { tokens: 6, at: now };
    b.tokens = Math.min(6, b.tokens + ((now - b.at) / 1000) * 3); b.at = now;
    if (b.tokens < 1) { this.buckets.set(pid, b); return false; }
    b.tokens -= 1; this.buckets.set(pid, b); return true;
  }

  /** Validates and places a bid for `team`. Used for humans, auto-bids and AI alike. */
  private tryBid(team: TeamCode, seq: number, amountLakh: number, by: 'human' | 'ai' | 'autobid', pid: string | null, reason?: string, basisLakh?: number): CommandResult {
    const s = this.state; const l = s.live;
    if (s.status === 'paused') return fail('PAUSED', 'The auction is paused by the host.');
    if (s.status !== 'running' || !l) return fail('AUCTION_NOT_ACTIVE', 'No player is under the hammer right now.');
    if (l.seq !== seq) return fail('NOT_ON_PLAYER', 'That bid was for a different player.');
    const now = this.now();
    if (now < l.biddingOpensAt) return fail('AUCTION_NOT_ACTIVE', 'Bidding has not opened yet.');
    if (now > l.deadline) return fail('AUCTION_NOT_ACTIVE', 'The hammer has fallen.');
    if (l.bidder === team) return fail('ALREADY_HIGHEST', 'You already hold the highest bid.');
    if (l.passed.includes(team)) return fail('TEAM_PASSED', 'You have withdrawn from this player.');
    const expected = nextBid(l.bidLakh, l.basePriceLakh, this.rules, s.config.incrementOverrideLakh);
    // basis = the price the bidder was looking at; if it moved, the click is stale (prevents accidental jumps)
    if (basisLakh !== undefined && basisLakh !== (l.bidLakh ?? 0)) return fail('STALE_AMOUNT', `The price has moved — next bid is ${formatLakh(expected)}.`);
    if (amountLakh < expected) return fail('STALE_AMOUNT', `The price has moved — next bid is ${formatLakh(expected)}.`);
    if (amountLakh > expected) {
      // jump bids are allowed up to 10 increments, and must land on the official ladder
      let x = expected, ok = false; for (let i = 0; i < 10 && !ok; i++) { x = nextBid(x, l.basePriceLakh, this.rules, s.config.incrementOverrideLakh); ok = x === amountLakh; }
      if (!ok) return fail('BAD_AMOUNT', 'Jump bids must follow the increment ladder (max 10 steps).');
    }
    const t = s.teams[team];
    const rej = validateBid({ size: t.squad.length, overseas: t.overseas, purseLakh: t.purseLakh }, l.overseas, amountLakh, { ...this.rules, minSquad: s.config.minSquad }, { maxSquad: s.config.maxSquad, maxOverseas: s.config.maxOverseas });
    if (rej) return fail(rej, rej);
    const deadline = Math.max(l.deadline, now + s.config.timerSec * 1000);
    const [ev] = this.emit([{ type: 'BID_PLACED', seq, team, amountLakh, deadline, by, participantId: pid, reason }]);
    this.scheduleDeadline();
    // any human auto-bid that has just been outbid gets a quick response; AIs think a bit longer
    this.scheduleAI(this.hasLiveAutobid(team) ? this.timing.autobidMs : this.aiDelay());
    return { ok: true, data: { eventId: ev.id } };
  }

  bid(pid: string, input: { seq: number; amountLakh: number; clientBidId: string; basisLakh?: number }): CommandResult {
    const p = this.participant(pid); if (!p?.team) return fail('NOT_YOUR_TEAM', 'You do not control a franchise.');
    if (this.state.teams[p.team].ownerId !== pid) return fail('NOT_YOUR_TEAM', 'You do not control that franchise.');
    if (this.recentBidIds.includes(input.clientBidId)) return { ok: true, data: { duplicate: true } };
    if (!this.allowRate(pid)) return fail('RATE_LIMITED', 'Too many bids — slow down.');
    this.recentBidIds.push(input.clientBidId); if (this.recentBidIds.length > 200) this.recentBidIds.shift();
    return this.tryBid(p.team, input.seq, input.amountLakh, 'human', pid, undefined, input.basisLakh);
  }

  pass(pid: string, seq: number): CommandResult {
    const p = this.participant(pid); if (!p?.team) return fail('NOT_YOUR_TEAM', 'You do not control a franchise.');
    const l = this.state.live; if (!l || l.seq !== seq) return fail('NOT_ON_PLAYER', 'That lot has closed.');
    if (l.bidder === p.team) return fail('ALREADY_HIGHEST', 'You hold the highest bid — you cannot withdraw it.');
    if (l.passed.includes(p.team)) return { ok: true };
    this.autobids.delete(p.team);
    this.emit([{ type: 'TEAM_PASSED', seq, team: p.team, ai: false }]);
    this.maybeEarlyHammer();
    return { ok: true };
  }

  setAutobid(pid: string, input: { seq: number; maxLakh: number | null }): CommandResult {
    const p = this.participant(pid); if (!p?.team) return fail('NOT_YOUR_TEAM', 'You do not control a franchise.');
    const l = this.state.live; if (!l || l.seq !== input.seq) return fail('NOT_ON_PLAYER', 'That lot has closed.');
    if (input.maxLakh == null) { this.autobids.delete(p.team); return { ok: true }; }
    this.autobids.set(p.team, { seq: input.seq, maxLakh: Math.floor(input.maxLakh), participantId: pid });
    this.scheduleAI(this.timing.autobidMs);
    return { ok: true };
  }
  autobidFor(team: TeamCode) { const a = this.autobids.get(team); return a && a.seq === this.state.live?.seq ? a : null; }
  private hasLiveAutobid(except: TeamCode) { for (const [t, a] of this.autobids) if (t !== except && a.seq === this.state.live?.seq) return true; return false; }

  // ------------------------------------------------------------------ lot flow
  private scheduleNextLot(ms: number) { this.at('next', ms, () => this.openNextLot()); }

  private openNextLot() {
    const s = this.state; if (s.status !== 'running' || s.live) return;
    let lot = s.lots.find(l => l.status === 'pending');
    if (!lot && s.config.mode === 'custom' && s.config.acceleratedRound && s.round === 1) {
      const anyNeeds = TEAM_CODES.some(c => s.teams[c].squad.length < s.config.maxSquad);
      const unsold = s.lots.filter(l => l.status === 'unsold' && (this.deps.data.valuationsNow.get(l.playerId)?.rating ?? 0) >= 30);
      if (anyNeeds && unsold.length) { this.emit([{ type: 'ROUND_STARTED', round: 2, seqs: unsold.map(l => l.seq) }]); lot = s.lots.find(l => l.status === 'pending'); }
    }
    // Custom mode only: a final call at the minimum price if any franchise is still short of the minimum squad.
    if (!lot && s.config.mode === 'custom' && s.round === 2 && TEAM_CODES.some(c => s.teams[c].squad.length < s.config.minSquad)) {
      const seen = new Set(s.lots.filter(l => l.status === 'sold').map(l => l.playerId));
      const unsold = [...new Map(s.lots.filter(l => l.status === 'unsold' && !seen.has(l.playerId) && l.round === 2).map(l => [l.playerId, l])).values()];
      if (unsold.length) { this.emit([{ type: 'ROUND_STARTED', round: 3, seqs: unsold.map(l => l.seq), basePriceLakh: this.rules.minBidLakh }]); lot = s.lots.find(l => l.status === 'pending'); }
    }
    const allFull = TEAM_CODES.every(c => s.teams[c].squad.length >= s.config.maxSquad);
    if (!lot || allFull) { this.emit([{ type: 'AUCTION_COMPLETED' }]); return; }
    const p = this.deps.data.players.get(lot.playerId)!;
    const now = this.now(); const opens = now + s.config.introSec * 1000;
    const role = p.classifications[0] ?? ({ BAT: 'Batter', WK: 'Wicketkeeper', AR: 'All-rounder', BOWL: 'Bowler', UNKNOWN: 'Player' } as const)[p.role];
    const intro = `Lot ${lot.seq}${lot.set ? ` · ${lot.set}` : ''}: ${p.name} — ${p.country === 'Data unavailable' ? '' : p.country + ', '}${role}. Base price ${formatLakh(lot.basePriceLakh)}.`;
    this.autobids.clear();
    this.emit([{ type: 'LOT_OPENED', seq: lot.seq, playerId: lot.playerId, basePriceLakh: lot.basePriceLakh, biddingOpensAt: opens, deadline: opens + s.config.timerSec * 1000, intro }]);
    this.assessAll();
    this.scheduleDeadline();
    this.scheduleAI(s.config.introSec * 1000 + this.aiDelay());
  }

  private assessAll() {
    const s = this.state; const l = s.live!; const d = this.deps.data;
    const vals = s.config.mode === 'recreation' ? d.valuations2025 : d.valuationsNow;
    const cfg = { maxSquad: s.config.maxSquad, maxOverseas: s.config.maxOverseas, minSquad: s.config.minSquad, minBidLakh: this.rules.minBidLakh };
    const remaining = s.lots.filter(x => x.status === 'pending' && x.seq !== l.seq).map(x => ({ player: d.players.get(x.playerId)!, valuation: vals.get(x.playerId)! }));
    const hist = d.auction2026.results.find(r => r.playerId === l.playerId);
    const historical = s.config.mode === 'recreation' && hist && l.seq <= d.auction2026.catalogue.length ? { winner: hist.team as TeamCode, underbidder: hist.underbidder as TeamCode | null, priceLakh: hist.priceLakh, basePriceLakh: hist.basePriceLakh } : null;
    const historicalUnsold = s.config.mode === 'recreation' && d.auction2026.unsold.includes(l.playerId);
    this.assessments.clear();
    for (const c of TEAM_CODES) {
      const t = s.teams[c]; const plan = buildPlan(t, d.players, cfg); this.plans.set(c, plan);
      if (t.controller !== 'ai') continue;
      this.assessments.set(c, assessLot({ state: s, team: c, player: d.players.get(l.playerId)!, valuation: vals.get(l.playerId)!, plan, rules: this.rules, difficulty: s.config.aiDifficulty, remainingPool: remaining, historical, historicalUnsold, seed: hashSeed(s.code, l.seq, c) }));
    }
  }

  plan(team: TeamCode) { return this.plans.get(team) ?? null; }
  assessment(team: TeamCode) { return this.assessments.get(team) ?? null; }

  private aiDelay() {
    const t = this.timing; const fast = this.state.config.aiDifficulty === 'expert' ? 0.7 : 1;
    // Once a bidding war is under way paddles go up quickly, like a real auction floor.
    const war = (this.state.live?.bids.length ?? 0) >= 3 ? (this.state.live!.bids.length >= 12 ? 0.22 : 0.4) : 1;
    return (t.aiMinMs + this.rng() * (t.aiMaxMs - t.aiMinMs)) * fast * war;
  }

  private scheduleAI(ms: number) {
    const l = this.state.live; if (!l) return;
    const now = this.now();
    let wait = Math.max(ms, l.biddingOpensAt - now + 50);
    const left = l.deadline - now; if (wait > left - 400) wait = Math.max(50, left * 0.55);
    this.at('ai', wait, () => this.aiStep());
  }

  private aiStep() {
    const s = this.state; const l = s.live; if (s.status !== 'running' || !l) return;
    if (this.now() < l.biddingOpensAt) { this.scheduleAI(l.biddingOpensAt - this.now() + 50); return; }
    const next = nextBid(l.bidLakh, l.basePriceLakh, this.rules, s.config.incrementOverrideLakh);
    // 1) human auto-bids take priority (they are just a proxy for the human's paddle)
    for (const [team, a] of this.autobids) {
      if (a.seq !== l.seq || l.bidder === team || l.passed.includes(team)) continue;
      if (a.maxLakh >= next) { const r = this.tryBid(team, l.seq, next, 'autobid', a.participantId); if (r.ok) return; }
      this.autobids.delete(team);
      this.emit([{ type: 'COMMENTARY', kind: 'system', text: `${TEAMS[team].short} auto-bid limit (${formatLakh(a.maxLakh)}) reached.`, team }]);
    }
    // 2) AI franchises
    const drops: EventInput[] = []; const cands: { team: TeamCode; maxLakh: number; interest: number }[] = [];
    for (const [team, a] of this.assessments) {
      if (s.teams[team].controller !== 'ai' || l.bidder === team || l.passed.includes(team)) continue;
      const t = s.teams[team];
      const legal = !validateBid({ size: t.squad.length, overseas: t.overseas, purseLakh: t.purseLakh }, l.overseas, next, { ...this.rules, minSquad: s.config.minSquad }, { maxSquad: s.config.maxSquad, maxOverseas: s.config.maxOverseas });
      if (a.maxLakh >= next && legal) cands.push(a);
      else if (l.bids.some(b => b.team === team)) drops.push({ type: 'TEAM_PASSED', seq: l.seq, team, ai: true, reason: `stopped at ${formatLakh(l.bids.filter(b => b.team === team).at(-1)!.amountLakh)} — ${a.dropReason}` });
    }
    if (drops.length) this.emit(drops);
    let pick: TeamCode | null = null;
    if (s.config.mode === 'recreation' && l.bidLakh == null) {
      const h = this.deps.data.auction2026.results.find(r => r.playerId === l.playerId);
      if (h) { const opener = recreationOpener({ winner: h.team as TeamCode, underbidder: h.underbidder as TeamCode | null, priceLakh: h.priceLakh, basePriceLakh: h.basePriceLakh }, this.rules); pick = cands.find(c => c.team === opener)?.team ?? null; }
    }
    pick ??= pickNextBidder(cands, next, this.rng, s.config.mode);
    if (pick) {
      const a = this.assessments.get(pick)!; const first = !l.bids.some(b => b.team === pick);
      const r = this.tryBid(pick, l.seq, next, 'ai', null, first ? a.reason : undefined);
      if (!r.ok) this.scheduleAI(this.aiDelay());
      return;
    }
    this.maybeEarlyHammer();
  }

  /** Close early when every other franchise has dropped out (keeps the auction moving). */
  private maybeEarlyHammer() {
    const s = this.state; const l = s.live; if (!l) return;
    const someoneElseCould = TEAM_CODES.some(c => {
      if (c === l.bidder || l.passed.includes(c)) return false;
      const t = s.teams[c];
      if (t.controller === 'human') return true; // humans can always still raise
      const a = this.assessments.get(c);
      return !!a && a.maxLakh >= nextBid(l.bidLakh, l.basePriceLakh, this.rules, s.config.incrementOverrideLakh);
    });
    if (!someoneElseCould) {
      const soon = this.now() + 1800;
      if (l.deadline > soon && l.bidLakh != null) { l.deadline = soon; this.scheduleDeadline(); this.deps.onChange(this, []); }
    }
  }

  private scheduleDeadline() { const l = this.state.live; if (!l) return; this.at('deadline', l.deadline - this.now(), () => this.onDeadline()); }

  private onDeadline() {
    const s = this.state; const l = s.live; if (s.status !== 'running' || !l) return;
    if (this.now() < l.deadline) { this.scheduleDeadline(); return; }
    this.clear('ai');
    if (l.bidder && l.bidLakh != null) {
      const winning = l.bids[l.bids.length - 1];
      const t = s.teams[l.bidder];
      // final integrity check — should never fail because bids were validated when placed
      const rej = validateBid({ size: t.squad.length, overseas: t.overseas, purseLakh: t.purseLakh + 0 }, l.overseas, l.bidLakh, { ...this.rules, minSquad: s.config.minSquad }, { maxSquad: s.config.maxSquad, maxOverseas: s.config.maxOverseas });
      if (rej) { console.error('[integrity] rejecting sale', s.code, l.playerId, rej); this.emit([{ type: 'LOT_UNSOLD', seq: l.seq, playerId: l.playerId }]); }
      else {
        const fee = playerFee(l.bidLakh, l.overseas, this.rules);
        const ev: EventInput[] = [{ type: 'LOT_SOLD', seq: l.seq, playerId: l.playerId, team: l.bidder, amountLakh: l.bidLakh, winningBidEventId: winning.eventId }];
        if (fee.toBcciWelfare > 0) ev.push({ type: 'COMMENTARY', kind: 'system', text: `Overseas max-fee rule: ${this.names(l.playerId)} receives ${formatLakh(fee.playerReceives)}; ${formatLakh(fee.toBcciWelfare)} goes to BCCI player welfare. ${TEAMS[l.bidder].short}'s purse is debited the full ${formatLakh(l.bidLakh)}.` });
        this.emit(ev);
      }
    } else this.emit([{ type: 'LOT_UNSOLD', seq: l.seq, playerId: l.playerId }]);
    this.autobids.clear(); this.assessments.clear();
    this.scheduleNextLot(this.timing.gapMs);
  }

  // ------------------------------------------------------------------ views
  publicState() { return { ...this.state, serverNow: this.now(), persistError: this.persistError }; }
}

export function newId(bytes = 9) { return crypto.randomBytes(bytes).toString('base64url'); }
export function newRoomCode() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; const b = crypto.randomBytes(6); for (const x of b) s += a[x % a.length]; return s; }

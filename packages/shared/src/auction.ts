/**
 * Event-sourced auction state. The server is the only writer: it validates commands, emits events,
 * persists them, and applies them with `reduce`. Replaying the event log rebuilds identical state,
 * which is how rooms survive refreshes, disconnects and server restarts.
 */
import type { TeamCode } from './types';
import { TEAMS, TEAM_CODES } from './teams';
import { formatLakh } from './rules';

export type Mode = 'recreation' | 'custom';
export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';

export interface RoomConfig {
  mode: Mode;
  season: number;
  timerSec: number;
  introSec: number;
  aiDifficulty: Difficulty;
  /** custom mode: purse for every team (lakh). null = use the real 2026 pre-auction purses */
  purseLakh: number | null;
  useRetentions: boolean;
  maxSquad: number;
  maxOverseas: number;
  minSquad: number;
  incrementOverrideLakh: number | null;
  order: 'official' | 'sets' | 'random' | 'custom';
  customOrder: string[] | null;
  /** custom mode pool: '2026-auction' (the 156 players called) or 'all' (every verified player incl. released stars when retentions off) */
  pool: '2026-auction' | 'all';
  acceleratedRound: boolean;
  allowLateJoin: boolean;
  tournament: boolean;
  humanTeams: TeamCode[];
  showAiReasoning: boolean;
}

export const DEFAULT_CONFIG: RoomConfig = {
  mode: 'custom', season: 2026, timerSec: 10, introSec: 3, aiDifficulty: 'hard', purseLakh: null, useRetentions: true,
  maxSquad: 25, maxOverseas: 8, minSquad: 18, incrementOverrideLakh: null, order: 'sets', customOrder: null, pool: '2026-auction',
  acceleratedRound: true, allowLateJoin: false, tournament: true, humanTeams: [], showAiReasoning: true,
};

export interface SquadEntry { playerId: string; priceLakh: number | null; acquired: 'retained' | 'auction'; lotSeq: number | null; eventId: number | null; overseas: boolean }
export interface TeamState {
  code: TeamCode; controller: 'human' | 'ai'; ownerId: string | null; ownerName: string | null;
  purseLakh: number; initialPurseLakh: number; spentLakh: number; squad: SquadEntry[]; overseas: number;
}
export interface Lot { seq: number; playerId: string; set: string; basePriceLakh: number; overseas: boolean; status: 'pending' | 'live' | 'sold' | 'unsold' | 'withdrawn'; team: TeamCode | null; priceLakh: number | null; round: number }
export interface BidRecord { eventId: number; team: TeamCode; amountLakh: number; at: number; by: 'human' | 'ai' | 'autobid'; participantId: string | null }
export interface LiveLot {
  seq: number; playerId: string; basePriceLakh: number; overseas: boolean;
  bidLakh: number | null; bidder: TeamCode | null; openedAt: number; biddingOpensAt: number; deadline: number;
  bids: BidRecord[]; passed: TeamCode[];
}
export interface Participant { id: string; name: string; team: TeamCode | null; isHost: boolean; connected: boolean; joinedAt: number }
export interface Commentary { id: number; at: number; kind: 'auctioneer' | 'bid' | 'sold' | 'unsold' | 'ai' | 'system'; text: string; team?: TeamCode }

export interface RoomState {
  code: string; name: string; hostId: string; createdAt: number;
  status: 'lobby' | 'running' | 'paused' | 'complete';
  config: RoomConfig;
  teams: Record<TeamCode, TeamState>;
  participants: Participant[];
  lots: Lot[];
  cursor: number;              // index into lots of the next/live lot
  round: number;
  live: LiveLot | null;
  pausedRemainingMs: number | null;
  version: number;
  lastEventId: number;
  commentary: Commentary[];
  stats: { totalSpentLakh: number; sold: number; unsold: number; overseasSold: number };
}

// ---------------- events ----------------
interface Base { id: number; at: number }
export type AuctionEvent = Base & (
  | { type: 'ROOM_CREATED'; code: string; name: string; hostId: string; hostName: string; config: RoomConfig }
  | { type: 'PARTICIPANT_JOINED'; participantId: string; name: string }
  | { type: 'TEAM_CLAIMED'; participantId: string; team: TeamCode }
  | { type: 'TEAM_RELEASED'; participantId: string; team: TeamCode }
  | { type: 'CONFIG_UPDATED'; patch: Partial<RoomConfig> }
  | { type: 'AUCTION_STARTED'; teams: Record<TeamCode, { purseLakh: number; squad: SquadEntry[] }>; lots: Lot[] }
  | { type: 'LOT_OPENED'; seq: number; playerId: string; basePriceLakh: number; biddingOpensAt: number; deadline: number; intro: string }
  | { type: 'BID_PLACED'; seq: number; team: TeamCode; amountLakh: number; deadline: number; by: 'human' | 'ai' | 'autobid'; participantId: string | null; reason?: string }
  | { type: 'TEAM_PASSED'; seq: number; team: TeamCode; reason?: string; ai: boolean }
  | { type: 'LOT_SOLD'; seq: number; playerId: string; team: TeamCode; amountLakh: number; winningBidEventId: number }
  | { type: 'LOT_UNSOLD'; seq: number; playerId: string }
  | { type: 'PAUSED'; remainingMs: number }
  | { type: 'RESUMED'; deadline: number; biddingOpensAt: number }
  | { type: 'ROUND_STARTED'; round: number; seqs: number[]; basePriceLakh?: number }
  | { type: 'AUCTION_COMPLETED' }
  | { type: 'COMMENTARY'; kind: Commentary['kind']; text: string; team?: TeamCode }
);
export type EventInput = AuctionEvent extends infer E ? E extends Base ? Omit<E, 'id' | 'at'> : never : never;

export function emptyTeams(): Record<TeamCode, TeamState> {
  return Object.fromEntries(TEAM_CODES.map(c => [c, { code: c, controller: 'ai', ownerId: null, ownerName: null, purseLakh: 0, initialPurseLakh: 0, spentLakh: 0, squad: [], overseas: 0 }])) as unknown as Record<TeamCode, TeamState>;
}

const MAX_COMMENTARY = 80;
function say(s: RoomState, e: Base, kind: Commentary['kind'], text: string, team?: TeamCode) {
  s.commentary.push({ id: e.id, at: e.at, kind, text, team });
  if (s.commentary.length > MAX_COMMENTARY) s.commentary.splice(0, s.commentary.length - MAX_COMMENTARY);
}

/** Pure-ish reducer (mutates the passed state for speed; callers own the object). */
export function reduce(state: RoomState | null, e: AuctionEvent, names?: (playerId: string) => string): RoomState {
  const nm = (id: string) => (names ? names(id) : id);
  if (e.type === 'ROOM_CREATED') {
    return {
      code: e.code, name: e.name, hostId: e.hostId, createdAt: e.at, status: 'lobby', config: e.config, teams: emptyTeams(),
      participants: [{ id: e.hostId, name: e.hostName, team: null, isHost: true, connected: false, joinedAt: e.at }],
      lots: [], cursor: 0, round: 1, live: null, pausedRemainingMs: null, version: 1, lastEventId: e.id,
      commentary: [{ id: e.id, at: e.at, kind: 'system', text: `Auction room ${e.code} created.` }],
      stats: { totalSpentLakh: 0, sold: 0, unsold: 0, overseasSold: 0 },
    };
  }
  if (!state) throw new Error(`Event ${e.type} before ROOM_CREATED`);
  const s = state;
  s.version++; s.lastEventId = e.id;
  switch (e.type) {
    case 'PARTICIPANT_JOINED':
      if (!s.participants.find(p => p.id === e.participantId)) s.participants.push({ id: e.participantId, name: e.name, team: null, isHost: false, connected: false, joinedAt: e.at });
      say(s, e, 'system', `${e.name} joined the room.`);
      break;
    case 'TEAM_CLAIMED': {
      const p = s.participants.find(x => x.id === e.participantId);
      if (p) { if (p.team) { const old = s.teams[p.team]; old.controller = 'ai'; old.ownerId = null; old.ownerName = null; } p.team = e.team; }
      const t = s.teams[e.team]; t.controller = 'human'; t.ownerId = e.participantId; t.ownerName = p?.name ?? null;
      s.config.humanTeams = TEAM_CODES.filter(c => s.teams[c].controller === 'human');
      say(s, e, 'system', `${p?.name ?? 'A player'} takes control of ${TEAMS[e.team].name}.`, e.team);
      break;
    }
    case 'TEAM_RELEASED': {
      const t = s.teams[e.team]; t.controller = 'ai'; t.ownerId = null; t.ownerName = null;
      const p = s.participants.find(x => x.id === e.participantId); if (p) p.team = null;
      s.config.humanTeams = TEAM_CODES.filter(c => s.teams[c].controller === 'human');
      break;
    }
    case 'CONFIG_UPDATED': s.config = { ...s.config, ...e.patch, humanTeams: s.config.humanTeams }; break;
    case 'AUCTION_STARTED':
      for (const c of TEAM_CODES) {
        const t = s.teams[c]; const init = e.teams[c];
        t.purseLakh = init.purseLakh; t.initialPurseLakh = init.purseLakh; t.spentLakh = 0; t.squad = init.squad.map(x => ({ ...x })); t.overseas = t.squad.filter(x => x.overseas).length;
      }
      s.lots = e.lots.map(l => ({ ...l })); s.cursor = 0; s.status = 'running'; s.round = 1;
      say(s, e, 'auctioneer', `Ladies and gentlemen, welcome to the ${s.config.mode === 'recreation' ? 'IPL 2026 Auction recreation' : 'IPL Auction Arena'}! ${s.lots.length} players in the catalogue. Paddles ready!`);
      break;
    case 'LOT_OPENED': {
      const idx = s.lots.findIndex(l => l.seq === e.seq); const lot = s.lots[idx];
      lot.status = 'live'; s.cursor = idx;
      s.live = { seq: e.seq, playerId: e.playerId, basePriceLakh: e.basePriceLakh, overseas: lot.overseas, bidLakh: null, bidder: null, openedAt: e.at, biddingOpensAt: e.biddingOpensAt, deadline: e.deadline, bids: [], passed: [] };
      say(s, e, 'auctioneer', e.intro);
      break;
    }
    case 'BID_PLACED': {
      const l = s.live!; const first = l.bidLakh == null;
      const prevTeams = new Set(l.bids.map(b => b.team));
      l.bidLakh = e.amountLakh; l.bidder = e.team; l.deadline = e.deadline;
      l.bids.push({ eventId: e.id, team: e.team, amountLakh: e.amountLakh, at: e.at, by: e.by, participantId: e.participantId });
      const tn = TEAMS[e.team].name;
      const line = first ? `${tn} open the bidding at ${formatLakh(e.amountLakh)}!` : !prevTeams.has(e.team) ? `${tn} enter the bidding — ${formatLakh(e.amountLakh)}!` : `${tn} raise the paddle to ${formatLakh(e.amountLakh)}!`;
      say(s, e, 'bid', line, e.team);
      if (e.reason && s.config.showAiReasoning) say(s, e, 'ai', `${e.team}: ${e.reason}`, e.team);
      break;
    }
    case 'TEAM_PASSED':
      if (s.live && !s.live.passed.includes(e.team)) s.live.passed.push(e.team);
      if (e.reason && s.config.showAiReasoning) say(s, e, 'ai', `${e.team} drop out: ${e.reason}`, e.team);
      break;
    case 'LOT_SOLD': {
      const lot = s.lots.find(l => l.seq === e.seq)!; lot.status = 'sold'; lot.team = e.team; lot.priceLakh = e.amountLakh;
      const t = s.teams[e.team]; t.purseLakh -= e.amountLakh; t.spentLakh += e.amountLakh;
      t.squad.push({ playerId: e.playerId, priceLakh: e.amountLakh, acquired: 'auction', lotSeq: e.seq, eventId: e.winningBidEventId, overseas: lot.overseas });
      if (lot.overseas) { t.overseas++; s.stats.overseasSold++; }
      s.stats.sold++; s.stats.totalSpentLakh += e.amountLakh;
      s.live = null; s.cursor++;
      say(s, e, 'sold', `${formatLakh(e.amountLakh)}… going once… going twice… SOLD to ${TEAMS[e.team].name}! ${nm(e.playerId)} is a ${e.team} player.`, e.team);
      break;
    }
    case 'LOT_UNSOLD': {
      const lot = s.lots.find(l => l.seq === e.seq)!; lot.status = 'unsold'; s.stats.unsold++;
      s.live = null; s.cursor++;
      say(s, e, 'unsold', `No bids. ${nm(e.playerId)} goes UNSOLD.`);
      break;
    }
    case 'PAUSED': s.status = 'paused'; s.pausedRemainingMs = e.remainingMs; say(s, e, 'system', 'The auctioneer calls a pause.'); break;
    case 'RESUMED': s.status = 'running'; s.pausedRemainingMs = null; if (s.live) { s.live.deadline = e.deadline; s.live.biddingOpensAt = e.biddingOpensAt; } say(s, e, 'system', 'Bidding resumes!'); break;
    case 'ROUND_STARTED': {
      s.round = e.round;
      const base = Math.max(0, ...s.lots.map(l => l.seq)) + 1;
      e.seqs.forEach((seq, i) => { const orig = s.lots.find(l => l.seq === seq)!; s.lots.push({ ...orig, seq: base + i, status: 'pending', team: null, priceLakh: null, round: e.round, set: e.basePriceLakh ? 'Final call' : 'Accelerated round', basePriceLakh: e.basePriceLakh ?? orig.basePriceLakh }); s.stats.unsold--; });
      s.cursor = s.lots.findIndex(l => l.status === 'pending');
      say(s, e, 'auctioneer', e.basePriceLakh ? `Final call: ${e.seqs.length} unsold players return at ₹${e.basePriceLakh} L so every franchise can complete its minimum squad.` : `Accelerated round: ${e.seqs.length} unsold players return to the block.`);
      break;
    }
    case 'AUCTION_COMPLETED': s.status = 'complete'; s.live = null; for (const l of s.lots) if (l.status === 'pending' || l.status === 'live') { l.status = 'unsold'; s.stats.unsold++; } say(s, e, 'auctioneer', `That concludes the auction! ${s.stats.sold} players sold for ${formatLakh(s.stats.totalSpentLakh)}.`); break;
    case 'COMMENTARY': say(s, e, e.kind, e.text, e.team); break;
  }
  return s;
}

export function replay(events: AuctionEvent[], names?: (id: string) => string): RoomState | null {
  let s: RoomState | null = null;
  for (const e of events) s = reduce(s, e, names);
  return s;
}

/** Remaining slots/purse helpers */
export function squadState(t: TeamState) { return { size: t.squad.length, overseas: t.overseas, purseLakh: t.purseLakh }; }

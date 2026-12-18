/**
 * AI franchise decision engine.
 * Deterministic core (seeded per room/lot/team) with explainable reasoning.
 * - Builds a squad plan from retained players (role targets, overseas slots, budget per slot).
 * - Values every lot for its own squad: generic market estimate × need fit × personality × alternatives × budget.
 * - Recomputes needs after every purchase (adaptive), tracks rival purses (opportunistic/expert).
 * - Never proposes an illegal bid (the server validates again anyway).
 */
import type { Player, TeamCode } from './types';
import { TEAMS, type AIPersonality } from './teams';
import { needKeys, computeSkills, type NeedKey, type Valuation } from './valuation';
import { maxLegalBid, nextBid, formatLakh, type SeasonRules } from './rules';
import type { RoomState, TeamState, Difficulty } from './auction';

export const NEED_LABEL: Record<NeedKey, string> = {
  opener: 'opening batter', topMiddle: 'top/middle-order batter', finisher: 'finisher', wk: 'wicketkeeper',
  allrounder: 'all-rounder', pace: 'fast bowler', death: 'death-over specialist', spin: 'spinner',
};
/** Targets for a 25-man squad (scaled for other squad sizes). Counts include overlaps (e.g. a WK opener counts for both). */
const TARGET_25: Record<NeedKey, number> = { opener: 3, topMiddle: 4, finisher: 2, wk: 2, allrounder: 4, pace: 6, death: 2, spin: 4 };

export interface TeamPlan {
  team: TeamCode;
  personality: AIPersonality;
  needs: Record<NeedKey, number>;    // 0..1
  have: Record<NeedKey, number>;     // quality-weighted counts
  slotsLeft: number;
  overseasLeft: number;
  minToFill: number;
  budgetPerSlotLakh: number;
  topNeeds: NeedKey[];
  summary: string;
}

export function mulberry32(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hashSeed(...parts: (string | number)[]) { let h = 2166136261; for (const c of parts.join('|')) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

export function buildPlan(t: TeamState, players: Map<string, Player>, cfg: { maxSquad: number; maxOverseas: number; minSquad: number; minBidLakh: number }): TeamPlan {
  const have = { opener: 0, topMiddle: 0, finisher: 0, wk: 0, allrounder: 0, pace: 0, death: 0, spin: 0 } as Record<NeedKey, number>;
  for (const e of t.squad) {
    const p = players.get(e.playerId); if (!p) continue;
    const s = computeSkills(p); const q = Math.min(1.2, Math.max(0.35, Math.max(s.bat, s.bowl) / 55));
    for (const k of needKeys(p)) have[k] += q;
  }
  const scale = cfg.maxSquad / 25;
  const needs = {} as Record<NeedKey, number>;
  for (const k of Object.keys(TARGET_25) as NeedKey[]) {
    const target = TARGET_25[k] * scale; const deficit = Math.max(0, target - have[k]);
    needs[k] = deficit <= 0 ? 0.08 : Math.min(1, 0.35 + 0.65 * (deficit / target));
  }
  const slotsLeft = cfg.maxSquad - t.squad.length;
  const minToFill = Math.max(0, cfg.minSquad - t.squad.length);
  const topNeeds = (Object.keys(needs) as NeedKey[]).sort((a, b) => needs[b] - needs[a]).slice(0, 3).filter(k => needs[k] > 0.3);
  const budgetPerSlotLakh = slotsLeft > 0 ? t.purseLakh / slotsLeft : 0;
  const personality = TEAMS[t.code].personality;
  const summary = slotsLeft <= 0 ? 'Squad complete.' : `${slotsLeft} slots (${cfg.maxOverseas - t.overseas} overseas), ${formatLakh(t.purseLakh)} purse. Priorities: ${topNeeds.map(k => NEED_LABEL[k]).join(', ') || 'best available value'}.`;
  return { team: t.code, personality, needs, have, slotsLeft, overseasLeft: cfg.maxOverseas - t.overseas, minToFill, budgetPerSlotLakh, topNeeds, summary };
}

export interface LotAssessment { team: TeamCode; maxLakh: number; interest: number; reason: string; dropReason: string }

export interface AssessInput {
  state: RoomState;
  team: TeamCode;
  player: Player;
  valuation: Valuation;           // generic valuation (as-of the auction date)
  plan: TeamPlan;
  rules: SeasonRules;
  difficulty: Difficulty;
  remainingPool: { player: Player; valuation: Valuation }[]; // pending lots after this one
  historical?: { winner: TeamCode; underbidder: TeamCode | null; priceLakh: number; basePriceLakh: number } | null;
  historicalUnsold?: boolean;
  seed: number;
}

export function assessLot(inp: AssessInput): LotAssessment {
  const { state, team, player: p, valuation: v, plan, rules, difficulty } = inp;
  const t = state.teams[team]; const cfg = state.config;
  const name = TEAMS[team].short;
  const legalMax = maxLegalBid({ size: t.squad.length, overseas: t.overseas, purseLakh: t.purseLakh }, { ...rules, minSquad: cfg.minSquad });
  const none = (why: string): LotAssessment => ({ team, maxLakh: 0, interest: 0, reason: why, dropReason: why });
  if (plan.slotsLeft <= 0) return none('squad complete');
  if (p.overseas && plan.overseasLeft <= 0) return none('no overseas slots left');
  if (legalMax < (state.live?.basePriceLakh ?? 0)) return none('cannot afford the base price while keeping enough for the minimum squad');

  // --- Recreation: follow the verified historical outcome when it exists ---
  if (cfg.mode === 'recreation' && (inp.historical || inp.historicalUnsold)) {
    const h = inp.historical;
    if (!h) return none('passed on this player in the real auction');
    if (team === h.winner) return { team, maxLakh: Math.min(legalMax, h.priceLakh), interest: 1, reason: 'chased him in the real auction', dropReason: `stopped at the real-auction ceiling of ${formatLakh(h.priceLakh)}` };
    if (team === h.underbidder) {
      // underbidder's ceiling is one step below the winning price
      let ceiling = h.basePriceLakh; while (nextBid(ceiling, h.basePriceLakh, rules) < h.priceLakh) ceiling = nextBid(ceiling, h.basePriceLakh, rules);
      return { team, maxLakh: Math.min(legalMax, ceiling), interest: 0.9, reason: 'was the underbidder in the real auction', dropReason: `matched its real-auction limit of ${formatLakh(ceiling)}` };
    }
    return none('not in the real bidding for this player');
  }

  // (availability after the auction date does not apply to the recreation above)
  if (p.availability.status !== 'available') return none(`player unavailable (${p.availability.note ?? p.availability.status})`);
  const rng = mulberry32(inp.seed);
  const pers = TEAMS[team].personality; const id = TEAMS[team].identity;
  const keys = needKeys(p);
  const bestKey = keys.sort((a, b) => plan.needs[b] - plan.needs[a])[0];
  const need = plan.needs[bestKey];
  const skills = computeSkills(p);
  let value = v.estimatedValueLakh;

  // Fit: a good player who doesn't improve the squad is worth much less to *this* team.
  let fit = 0.45 + need * 0.95;
  if (need < 0.15 && v.rating < 80) fit *= 0.55;
  // Personality
  const persMult: Record<AIPersonality, number> = { aggressive: 1.22, analytical: 1.0, conservative: 0.86, tactical: 0.92 + 0.25 * need, opportunistic: 0.85 };
  let mult = persMult[pers];
  if (pers === 'aggressive' && v.rating >= 75) mult *= 1 + 0.25 * id.starPower;
  if (p.age != null && p.age <= 23) mult *= 1 + 0.2 * id.youthBias;
  if (p.bowlType === 'spin') mult *= 0.9 + 0.2 * id.spinBias;
  // Opportunistic & expert: price against what rivals can actually pay.
  const rivals = (Object.values(state.teams) as TeamState[]).filter(r => r.code !== team && r.squad.length < cfg.maxSquad && (!p.overseas || r.overseas < cfg.maxOverseas));
  const rivalMax = Math.max(0, ...rivals.map(r => maxLegalBid({ size: r.squad.length, overseas: r.overseas, purseLakh: r.purseLakh }, { ...rules, minSquad: cfg.minSquad })));
  // Alternatives: how many comparable players remain for the same need?
  const alts = inp.remainingPool.filter(x => needKeys(x.player).includes(bestKey) && x.valuation.rating >= v.rating - 5 && (!x.player.overseas || plan.overseasLeft > 1)).length;
  if (difficulty !== 'easy') mult *= 1 - Math.min(0.3, alts * 0.045 * (0.5 + id.patience));
  // Scarce overseas slots should only go to quality
  if (p.overseas && plan.overseasLeft <= 2 && v.rating < 70) mult *= 0.6;
  // Minimum squad urgency late in the auction: cheap fillers become attractive
  const lotsLeft = inp.remainingPool.length + 1;
  if (plan.minToFill > 0 && (lotsLeft < plan.minToFill * 4 || state.round >= 3)) { fit = Math.max(fit, 1); value = Math.max(value, p.auction2026?.basePriceLakh ?? rules.minBidLakh); }

  // Market inflation: mini-auctions price players by the money chasing each open slot (2026: ~₹3 Cr per slot).
  const allTeams = Object.values(state.teams) as TeamState[];
  const openSlots = allTeams.reduce((x, r) => x + Math.max(0, cfg.maxSquad - r.squad.length), 0);
  const money = allTeams.reduce((x, r) => x + r.purseLakh, 0);
  const inflation = Math.max(0.6, Math.min(1.6, Math.pow((money / Math.max(1, openSlots)) / 230, 0.8)));
  value *= inflation;
  // Squad-filling drive: franchises fill every slot by the end (all ten did in 2026), mostly with cheap depth.
  const lotsLeftNow = inp.remainingPool.length + 1;
  if (plan.slotsLeft > 0 && (state.round > 1 || lotsLeftNow < plan.slotsLeft * 5) && v.rating >= 35) { fit = Math.max(fit, 0.9); value = Math.max(value, (p.auction2026?.basePriceLakh ?? rules.minBidLakh) * 1.3); }
  let max = value * fit * mult;
  // Budget discipline: share of purse a single player may take, preserving funds for the remaining slots.
  const starShare = v.rating >= 80 && need >= 0.5 ? (pers === 'aggressive' ? 0.6 : pers === 'conservative' ? 0.35 : 0.45) : need >= 0.5 ? 0.3 : 0.18;
  const afterSlots = Math.max(0, Math.min(plan.slotsLeft, 22 - t.squad.length) - 1);
  const softReserve = afterSlots * Math.max(rules.minBidLakh, Math.min(plan.budgetPerSlotLakh * 0.35, 60));
  const hardReserve = Math.max(0, plan.minToFill - 1) * rules.minBidLakh; // the legal minimum-squad reserve
  const reserve = t.purseLakh - softReserve >= (state.live?.basePriceLakh ?? rules.minBidLakh) ? softReserve : hardReserve;
  const budgetCap = Math.min(t.purseLakh * starShare + rules.minBidLakh, t.purseLakh - reserve);
  // Sanity ceiling near the all-time record (₹27 Cr), scaled for custom purses.
  const recordCap = 2700 * Math.max(1, t.initialPurseLakh / 12000);
  max = Math.min(max, budgetCap, legalMax, recordCap);
  if (pers === 'opportunistic' || difficulty === 'expert') {
    // no point paying more than the richest interested rival can bid
    if (rivalMax < max) max = Math.min(max, rivalMax + 25);
  }
  // Difficulty noise
  const noise = { easy: 0.3, medium: 0.12, hard: 0.05, expert: 0.03 }[difficulty];
  max *= 1 + (rng() * 2 - 1) * noise;
  // Sometimes leave good players alone (realism), sometimes pounce
  if (difficulty !== 'expert' && rng() < 0.08 && need < 0.4) max *= 0.5;
  if (pers === 'aggressive' && rng() < 0.12 && need >= 0.5) max *= 1.15;
  max = Math.floor(Math.max(0, Math.min(max, legalMax)));
  const base = state.live?.basePriceLakh ?? p.auction2026?.basePriceLakh ?? rules.minBidLakh;
  if (max < base) return { team, maxLakh: 0, interest: 0, reason: '', dropReason: `${p.name} valued below base price for ${name}'s needs` };

  const interest = Math.min(1, need * 0.6 + v.rating / 200);
  // Public reasoning never reveals the AI's private ceiling while bidding is live (fairness for human players).
  const reason = need >= 0.6 ? `priority target — fills its ${NEED_LABEL[bestKey]} gap` : need >= 0.35 ? `${NEED_LABEL[bestKey]} would strengthen the squad` : `sees value at this price (squad already covered for ${NEED_LABEL[bestKey]})`;
  const reserveTxt = afterSlots > 0 ? `; preserving funds for ${afterSlots} more slots${plan.topNeeds.length ? ` (priority: ${plan.topNeeds.filter(k => k !== bestKey).map(k => NEED_LABEL[k]).join(', ') || NEED_LABEL[plan.topNeeds[0]]})` : ''}` : '';
  const dropReason = `beyond its ${formatLakh(max)} valuation${reserveTxt}`;
  void skills;
  return { team, maxLakh: max, interest, reason, dropReason };
}

/**
 * Choose which AI (if any) bids next. Returns null if nobody wants to.
 * Prefers teams with the largest headroom; adds a little randomness so wars feel natural.
 */
export function pickNextBidder(
  candidates: { team: TeamCode; maxLakh: number; interest: number }[], nextLakh: number, rng: () => number, mode: 'recreation' | 'custom',
): TeamCode | null {
  const willing = candidates.filter(c => c.maxLakh >= nextLakh);
  if (!willing.length) return null;
  if (mode === 'recreation') return willing.sort((a, b) => b.maxLakh - a.maxLakh)[0].team;
  const weights = willing.map(c => (0.3 + c.interest) * (0.4 + (c.maxLakh - nextLakh) / Math.max(1, c.maxLakh)) * (0.6 + rng() * 0.8));
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < willing.length; i++) { r -= weights[i]; if (r <= 0) return willing[i].team; }
  return willing[willing.length - 1].team;
}

/** Recreation: which side opens so that the historical winner places the final (winning) bid. */
export function recreationOpener(h: { winner: TeamCode; underbidder: TeamCode | null; priceLakh: number; basePriceLakh: number }, rules: SeasonRules): TeamCode {
  if (!h.underbidder) return h.winner;
  let steps = 0; let p = h.basePriceLakh; while (p < h.priceLakh) { p = nextBid(p, h.basePriceLakh, rules); steps++; }
  return steps % 2 === 0 ? h.winner : h.underbidder;
}

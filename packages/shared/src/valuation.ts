/**
 * Player skill model + dynamic valuation engine.
 * All outputs are ESTIMATES derived from IPL ball-by-ball data; they are not official IPL prices.
 */
import type { Player, Classification, TeamCode } from './types';
import { RULES_2026, type SeasonRules } from './rules';

export interface ValuationWeights {
  recent: number; overall: number; scarcity: number; form: number; age: number; international: number; fit: number;
}
export const DEFAULT_WEIGHTS: ValuationWeights = { recent: 0.25, overall: 0.15, scarcity: 0.15, form: 0.15, age: 0.10, international: 0.10, fit: 0.10 };

export interface Skills {
  bat: number; bowl: number; powerplayBat: number; deathBat: number; finishing: number;
  powerplayBowl: number; deathBowl: number; spin: number; pace: number; field: number; keeping: number;
  sample: { batBalls: number; bowlBalls: number };
}

export type Demand = 'Low' | 'Medium' | 'High' | 'Very High';

export interface Valuation {
  playerId: string;
  rating: number;                       // 0..100 overall player rating
  components: Record<keyof ValuationWeights, number | null>;
  weightsUsed: ValuationWeights;
  estimatedValueLakh: number;           // market estimate (label as estimate)
  recommendedMaxLakh: number;           // generic recommended max (team-specific max comes from the AI engine)
  demand: Demand;
  popularity: number;                   // 0..100 auction popularity
  confidence: 'high' | 'medium' | 'low';
  notes: string[];
}

const clamp = (x: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));
// League par values for the 2024-26 era (computed from Cricsheet; see data/processed/league.json)
const PAR = { sr: 145, econ: 9.4, bowlSR: 19.5, ppSR: 150, deathSR: 175, ppEcon: 9.7, deathEcon: 10.9 };
const ERA_PAR = (season: number) => (season >= 2024 ? { sr: 150, econ: 9.6 } : season >= 2022 ? { sr: 133, econ: 8.4 } : { sr: 127, econ: 8.0 });

/** Shrink a measured value toward a prior depending on sample size. */
const shrink = (value: number, prior: number, n: number, k: number) => (value * n + prior * k) / (n + k);
/** Map a ratio (1 = league par) to 0..100 where par = 50. */
const ratioScore = (ratio: number, spread = 0.35) => clamp(50 + ((ratio - 1) / spread) * 40);

/** Per-match T20 impact using era-adjusted batting and bowling value. */
function impactPerMatch(s: { runs: number; balls: number; wkts: number; bowlBalls: number; bowlRuns: number; matches: number; season: number }) {
  const par = ERA_PAR(s.season);
  const batValue = s.runs + (s.runs - (s.balls * par.sr) / 100) * 0.6;
  const bowlValue = s.wkts * 26 + ((s.bowlBalls * par.econ) / 6 - s.bowlRuns) * 1.0;
  return (batValue + bowlValue) / Math.max(1, s.matches);
}

export function computeSkills(p: Player): Skills {
  const b = p.batting, w = p.bowling;
  const batBalls = b?.balls ?? 0, bowlBalls = w?.balls ?? 0;
  const prior = p.role === 'BOWL' ? 18 : p.role === 'UNKNOWN' ? 30 : 38;
  let bat = prior;
  if (b && b.balls > 0) {
    const sr = b.strikeRate ?? 0, avg = b.average ?? b.runs;
    const srS = ratioScore(sr / PAR.sr, 0.3), avgS = clamp((avg / 32) * 55);
    const raw = 0.55 * srS + 0.45 * avgS;
    bat = shrink(raw, prior, batBalls, 220);
  }
  let bowl = p.role === 'BAT' || p.role === 'WK' ? 8 : p.role === 'BOWL' ? 40 : 30;
  if (w && w.balls > 0) {
    const econS = ratioScore(PAR.econ / Math.max(5, w.economy ?? 12), 0.25);
    const srS = w.strikeRate ? ratioScore(PAR.bowlSR / w.strikeRate, 0.4) : 20;
    bowl = shrink(0.55 * econS + 0.45 * srS, bowl, bowlBalls, 240);
  }
  const ph = (pb: { runs: number; balls: number } | undefined, par: number, prior: number) => (pb && pb.balls > 0 ? shrink(ratioScore(((pb.runs / pb.balls) * 100) / par, 0.3), prior, pb.balls, 90) : prior);
  const pw = (pw: { runs: number; balls: number; wkts: number } | undefined, par: number, prior: number) => (pw && pw.balls > 0 ? shrink(0.65 * ratioScore(par / Math.max(5, (pw.runs / pw.balls) * 6), 0.25) + 0.35 * clamp((pw.wkts / pw.balls) * 6 * 40), prior, pw.balls, 90) : prior);
  const powerplayBat = ph(b?.phases.powerplay, PAR.ppSR, bat * 0.9);
  const deathBat = ph(b?.phases.death, PAR.deathSR, bat * 0.9);
  const finishing = p.classifications.includes('Finisher') ? Math.max(deathBat, 55) : deathBat * 0.9;
  const powerplayBowl = pw(w?.phases.powerplay, PAR.ppEcon, bowl * 0.9);
  const deathBowl = pw(w?.phases.death, PAR.deathEcon, bowl * 0.9);
  const field = p.fielding ? clamp(35 + ((p.fielding.catches + p.fielding.runOuts * 1.5) / Math.max(1, b?.matches ?? w?.matches ?? 1)) * 60) : 40;
  const keeping = p.role === 'WK' ? clamp(45 + ((p.fielding?.stumpings ?? 0) + (p.fielding?.catches ?? 0)) / Math.max(1, b?.matches ?? 1) * 40) : 0;
  return {
    bat: Math.round(bat), bowl: Math.round(bowl), powerplayBat: Math.round(powerplayBat), deathBat: Math.round(deathBat), finishing: Math.round(finishing),
    powerplayBowl: Math.round(powerplayBowl), deathBowl: Math.round(deathBowl),
    spin: p.bowlType === 'spin' ? Math.round(bowl) : 0, pace: p.bowlType === 'pace' ? Math.round(bowl) : 0,
    field: Math.round(field), keeping: Math.round(keeping), sample: { batBalls, bowlBalls },
  };
}

/** Primary role bucket used for scarcity and squad needs. */
export type NeedKey = 'opener' | 'topMiddle' | 'finisher' | 'wk' | 'allrounder' | 'pace' | 'death' | 'spin';
export function needKeys(p: Player): NeedKey[] {
  const c = new Set<Classification>(p.classifications); const k = new Set<NeedKey>();
  if (c.has('Opening batter')) k.add('opener');
  if (c.has('Top-order batter') || c.has('Middle-order batter')) k.add('topMiddle');
  if (c.has('Finisher')) k.add('finisher');
  if (c.has('Wicketkeeper-batter') || p.role === 'WK') k.add('wk');
  if (p.role === 'AR') k.add('allrounder');
  if (p.bowlType === 'pace' && (p.role === 'BOWL' || p.role === 'AR')) k.add('pace');
  if (c.has('Death-over specialist')) k.add('death');
  if (p.bowlType === 'spin' && (p.role === 'BOWL' || p.role === 'AR')) k.add('spin');
  if (!k.size) k.add(p.role === 'BOWL' ? 'pace' : 'topMiddle');
  return [...k];
}

/** Static scarcity prior per need (how hard these are to find in a mini-auction). */
const SCARCITY_PRIOR: Record<NeedKey, number> = { opener: 50, topMiddle: 40, finisher: 65, wk: 60, allrounder: 70, pace: 50, death: 75, spin: 55 };

export interface ValuationContext {
  rules?: SeasonRules;
  weights?: ValuationWeights;
  /** players still available in the pool (for scarcity) */
  pool?: Player[];
  /** per-team need weights 0..1 for each NeedKey (for demand + fit) */
  teamNeeds?: Partial<Record<TeamCode, Partial<Record<NeedKey, number>>>>;
  /** average purse per open slot across teams, in lakh — scales prices to the money in the room */
  moneyPerSlotLakh?: number;
  forTeam?: TeamCode;
  /** Only use data up to and including this IPL season (e.g. 2025 when recreating the Dec-2025 auction). */
  asOfSeason?: number;
}

export function seasonImpact(p: Player, season: number) {
  const s = p.seasons.find(x => x.season === season);
  if (!s || s.matches === 0) return null;
  return { impact: impactPerMatch({ ...s, season }), matches: s.matches };
}

export function valuePlayer(p0: Player, ctx: ValuationContext = {}): Valuation {
  const p = ctx.asOfSeason ? asOf(p0, ctx.asOfSeason) : p0;
  const rules = ctx.rules ?? RULES_2026;
  const W = { ...(ctx.weights ?? DEFAULT_WEIGHTS) };
  const notes: string[] = [];
  const latest = ctx.asOfSeason ?? Math.max(2026, ...p.seasons.map(s => s.season));
  // ---- recent IPL (last two seasons) ----
  const imp = (x: { impact: number; matches: number } | null) => x;
  const s1 = imp(seasonImpact(p, latest)), s2 = imp(seasonImpact(p, latest - 1));
  let recent: number | null = null;
  if (s1 || s2) {
    const tot = (s1?.matches ?? 0) * 0.65 + (s2?.matches ?? 0) * 0.35;
    const val = ((s1?.impact ?? 0) * (s1?.matches ?? 0) * 0.65 + (s2?.impact ?? 0) * (s2?.matches ?? 0) * 0.35) / Math.max(0.01, tot);
    const n = (s1?.matches ?? 0) + (s2?.matches ?? 0);
    recent = clamp(shrink(30 + val * 1.25, 38, n, 9));
  }
  // ---- overall IPL ----
  let overall: number | null = null;
  if (p.seasons.length) {
    let num = 0, den = 0;
    for (const s of p.seasons) { num += impactPerMatch({ ...s, season: s.season }) * s.matches; den += s.matches; }
    overall = clamp(shrink(30 + (num / Math.max(1, den)) * 1.25, 38, den, 12));
  }
  // ---- current form (last 10 innings/spells vs career) ----
  let form: number | null = null;
  const li = p.last10Innings, ls = p.last10Spells;
  if (li.length >= 3 || ls.length >= 3) {
    const runs = li.reduce((a, x) => a + x.runs, 0), balls = li.reduce((a, x) => a + x.balls, 0);
    const wk = ls.reduce((a, x) => a + x.wkts, 0), bb = ls.reduce((a, x) => a + x.balls, 0), br = ls.reduce((a, x) => a + x.runs, 0);
    const n = Math.max(li.length, ls.length);
    const val = (runs + (runs - balls * 1.5) * 0.6 + wk * 26 + ((bb * 9.6) / 6 - br) * 1.0) / n;
    form = clamp(shrink(30 + val * 1.25, 38, n, 3));
  }
  // ---- age & potential ----
  let age: number | null = null;
  if (p.age != null) age = p.age <= 21 ? 78 : p.age <= 24 ? 72 : p.age <= 29 ? 65 : p.age <= 32 ? 55 : p.age <= 35 ? 40 : 25;
  // ---- international (proxy) ----
  // International statistics are not in the open dataset; capped status is used as a weak, labelled proxy.
  const international = p.capped == null ? null : p.capped ? (p.overseas ? 62 : 60) : 40;
  if (international != null) notes.push('International component uses capped status as a proxy (international stats not in dataset).');
  // ---- scarcity ----
  const keys = needKeys(p);
  let scarcity = Math.max(...keys.map(k => SCARCITY_PRIOR[k]));
  if (ctx.pool && ctx.pool.length) {
    const mine = computeSkills(p);
    const myQ = Math.max(mine.bat, mine.bowl);
    const comparable = ctx.pool.filter(q => q.id !== p.id && needKeys(q).some(k => keys.includes(k)) && Math.max(computeSkills(q).bat, computeSkills(q).bowl) >= myQ - 6).length;
    scarcity = clamp(scarcity + 25 - comparable * 4);
  }
  if (!p.overseas && (keys.includes('wk') || keys.includes('death'))) scarcity = clamp(scarcity + 10);
  // ---- team fit ----
  let fit: number | null = null;
  if (ctx.forTeam && ctx.teamNeeds?.[ctx.forTeam]) {
    const n = ctx.teamNeeds[ctx.forTeam]!; fit = clamp(Math.max(...keys.map(k => (n[k] ?? 0) * 100)));
  }

  const comps: Record<keyof ValuationWeights, number | null> = { recent, overall, scarcity, form, age, international, fit };
  // redistribute weights of missing components
  let wsum = 0; for (const k of Object.keys(W) as (keyof ValuationWeights)[]) if (comps[k] == null) W[k] = 0; else wsum += W[k];
  let rating = 0; for (const k of Object.keys(W) as (keyof ValuationWeights)[]) if (comps[k] != null) rating += (comps[k]! * W[k]) / wsum;
  const hasIpl = recent != null || overall != null;
  if (!hasIpl) {
    // Unknown quantity: lean on the market's own signal (registered base price) and cap the rating.
    const base = p.auction2026?.basePriceLakh ?? 30;
    const prior = base >= 200 ? 60 : base >= 100 ? 52 : base >= 75 ? 48 : 40;
    rating = Math.min(60, 0.5 * rating + 0.5 * prior);
    notes.push('No IPL data: rating blends base-price signal with available metadata.');
  }
  if (p.availability.status !== 'available') { rating *= 0.6; notes.push(`Availability: ${p.availability.note ?? p.availability.status}`); }
  rating = Math.round(clamp(50 + (rating - 50) * 1.65));

  // ---- price model (lakh). Calibrated loosely on recent mini-auction outcomes. ----
  const base = p.auction2026?.basePriceLakh ?? rules.minBidLakh;
  const x = Math.max(0, (rating - 38) / 57);
  let value = 30 + 1900 * Math.pow(x, 2.7);
  if (!p.overseas) value *= 1.12;                      // Indian quality is scarcer in mini auctions
  if (keys.includes('allrounder')) value *= 1.1;
  if (keys.includes('death') || keys.includes('wk')) value *= 1.06;
  if (p.age != null) value *= p.age >= 35 ? 0.55 : p.age >= 33 ? 0.75 : p.age <= 23 ? 1.1 : 1; // franchises discount ageing players, pay for youth
  if (ctx.moneyPerSlotLakh) value *= clamp(ctx.moneyPerSlotLakh / 230, 0.5, 1.8); // 2026 mini-auction had ~₹2.3 Cr per open slot
  value = Math.max(base, value);
  const round = (l: number) => (l < 100 ? Math.round(l / 5) * 5 : l < 200 ? Math.round(l / 10) * 10 : l < 500 ? Math.round(l / 20) * 20 : Math.round(l / 25) * 25);
  const estimatedValueLakh = round(value);
  const recommendedMaxLakh = round(Math.max(base, value * 1.2));

  // ---- demand ----
  let demand: Demand;
  if (ctx.teamNeeds) {
    const wanting = Object.values(ctx.teamNeeds).filter(n => n && keys.some(k => (n[k] ?? 0) >= 0.5)).length;
    const score = wanting * (rating / 60);
    demand = score >= 5 ? 'Very High' : score >= 3 ? 'High' : score >= 1.5 ? 'Medium' : 'Low';
  } else demand = rating >= 78 ? 'Very High' : rating >= 66 ? 'High' : rating >= 52 ? 'Medium' : 'Low';

  const youth = p.age != null && p.age <= 23 ? 10 : 0;
  const popularity = Math.round(clamp(rating * 0.75 + (p.capped ? 12 : 0) + youth + (p.tags.includes('finisher') ? 5 : 0) + (p.seasons.length >= 8 ? 6 : 0)));
  const confidence: Valuation['confidence'] = hasIpl && (p.batting?.balls ?? 0) + (p.bowling?.balls ?? 0) > 300 ? 'high' : hasIpl ? 'medium' : 'low';
  return { playerId: p.id, rating, components: comps, weightsUsed: W, estimatedValueLakh, recommendedMaxLakh, demand, popularity, confidence, notes };
}

/** View of a player as known at the end of a given season (drops later seasons / innings). */
export function asOf(p: Player, season: number): Player {
  if (!p.seasons.some(s => s.season > season)) return p;
  const cutoff = `${season + 1}-01-01`;
  return { ...p, seasons: p.seasons.filter(s => s.season <= season), last10Innings: p.last10Innings.filter(i => i.date < cutoff), last10Spells: p.last10Spells.filter(i => i.date < cutoff) };
}

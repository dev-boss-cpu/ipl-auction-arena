/**
 * Statistical T20 match + IPL tournament simulator.
 * Transparent model: each legal ball's outcome distribution starts from the real 2024-26 IPL phase
 * distribution (data/processed/league.json) and is tilted by batter skill vs bowler skill, phase
 * specialisation, pace/spin matchup, venue (pitch) and chase pressure. Controlled randomness via a seeded RNG.
 */
import type { Player, TeamCode } from './types';
import { TEAMS } from './teams';
import { computeSkills, type Skills } from './valuation';
import { selectXI } from './squad';
import { mulberry32 } from './ai';

export interface LeagueBaseline { phases: Record<'powerplay' | 'middle' | 'death', { dist: Record<'dot' | 'one' | 'two' | 'three' | 'four' | 'six' | 'wkt', number>; widePerBall: number }> }
type Phase = 'powerplay' | 'middle' | 'death';
const phaseOf = (over: number): Phase => (over < 6 ? 'powerplay' : over < 15 ? 'middle' : 'death');

/** Venue assumptions (public, general knowledge; transparent and editable). */
export const PITCH: Record<TeamCode, { label: string; spin: number; pace: number; scoring: number }> = {
  CSK: { label: 'Slow, turning', spin: 1.15, pace: 0.95, scoring: 0.95 },
  DC: { label: 'Flat, small', spin: 1.0, pace: 0.98, scoring: 1.05 },
  GT: { label: 'True, large', spin: 1.0, pace: 1.03, scoring: 1.0 },
  KKR: { label: 'Batting-friendly, aids spin', spin: 1.08, pace: 0.97, scoring: 1.03 },
  LSG: { label: 'Two-paced', spin: 1.05, pace: 1.0, scoring: 0.96 },
  MI: { label: 'Red soil, bounce', spin: 0.95, pace: 1.08, scoring: 1.04 },
  PBKS: { label: 'Seam early', spin: 0.97, pace: 1.06, scoring: 1.0 },
  RR: { label: 'Large, slow', spin: 1.06, pace: 1.0, scoring: 0.97 },
  RCB: { label: 'High-scoring, short boundaries', spin: 0.95, pace: 0.98, scoring: 1.1 },
  SRH: { label: 'Flat, high-scoring', spin: 0.97, pace: 1.0, scoring: 1.08 },
};

export interface BatLine { playerId: string; runs: number; balls: number; fours: number; sixes: number; out: boolean; how: string }
export interface BowlLine { playerId: string; balls: number; runs: number; wkts: number }
export interface InningsResult { team: TeamCode; runs: number; wkts: number; balls: number; batting: BatLine[]; bowling: BowlLine[]; impactSub: string | null }
export interface MatchResult {
  id: string; home: TeamCode; away: TeamCode; venue: string; stage: 'league' | 'Qualifier 1' | 'Eliminator' | 'Qualifier 2' | 'Final';
  toss: { winner: TeamCode; decision: 'bat' | 'bowl' }; innings: [InningsResult, InningsResult]; superOver: boolean;
  winner: TeamCode | null; margin: string; playerOfMatch: string;
}

interface SimPlayer { p: Player; s: Skills }

function phaseBatSkill(sp: SimPlayer, ph: Phase) { return ph === 'powerplay' ? sp.s.powerplayBat * 0.6 + sp.s.bat * 0.4 : ph === 'death' ? sp.s.deathBat * 0.6 + sp.s.bat * 0.4 : sp.s.bat; }
function phaseBowlSkill(sp: SimPlayer, ph: Phase) { return ph === 'powerplay' ? sp.s.powerplayBowl * 0.6 + sp.s.bowl * 0.4 : ph === 'death' ? sp.s.deathBowl * 0.6 + sp.s.bowl * 0.4 : sp.s.bowl; }

function vsType(b: SimPlayer, bowler: SimPlayer) {
  const split = bowler.p.bowlType === 'spin' ? b.p.batting?.vsSpin : b.p.batting?.vsPace;
  if (!split || split.balls < 60 || !b.p.batting?.strikeRate) return 1;
  return Math.max(0.85, Math.min(1.15, (split.sr ?? b.p.batting.strikeRate) / b.p.batting.strikeRate));
}

/** Calibration so simulated league scoring matches the real 2024-26 average (~190 first-innings). */
export const EDGE_CALIBRATION = 0.2;
/** Tilt the league distribution. edge > 0 favours the batter. */
function ballDistribution(base: LeagueBaseline['phases'][Phase]['dist'], edge: number, scoring: number, pressure: number) {
  const e = Math.max(-0.9, Math.min(0.9, edge + EDGE_CALIBRATION));
  const boundaryF = Math.exp(0.45 * e) * scoring * (1 + 0.15 * pressure);
  const wktF = Math.exp(-0.6 * e) * (1 + 0.35 * pressure);
  const dotF = Math.exp(-0.25 * e) * (1 - 0.1 * pressure);
  const d = { dot: base.dot * dotF, one: base.one, two: base.two, three: base.three, four: base.four * boundaryF, six: base.six * boundaryF * (1 + 0.1 * e), wkt: base.wkt * wktF };
  const tot = Object.values(d).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v / tot])) as typeof d;
}

function pickBowlers(xi: SimPlayer[]) {
  const bowlers = xi.filter(x => (x.p.role === 'BOWL' || x.p.role === 'AR') && x.p.bowlType).sort((a, b) => b.s.bowl - a.s.bowl);
  while (bowlers.length < 5) { const extra = xi.filter(x => !bowlers.includes(x)).sort((a, b) => b.s.bowl - a.s.bowl)[0]; if (!extra) break; bowlers.push(extra); }
  return bowlers.slice(0, 6);
}

function simInnings(bat: TeamCode, bowlTeam: TeamCode, batXI: SimPlayer[], bowlXI: SimPlayer[], venue: TeamCode, league: LeagueBaseline, rng: () => number, target: number | null, maxBalls = 120): InningsResult {
  const pitch = PITCH[venue];
  const bowlers = pickBowlers(bowlXI); const overs = new Map<string, number>();
  const lines = new Map<string, BatLine>(); const blines = new Map<string, BowlLine>();
  const order = [...batXI]; let striker = 0, nonStriker = 1, next = 2;
  const getL = (sp: SimPlayer) => { let l = lines.get(sp.p.id); if (!l) { l = { playerId: sp.p.id, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, how: 'not out' }; lines.set(sp.p.id, l); } return l; };
  getL(order[0]); getL(order[1]);
  let runs = 0, wkts = 0, balls = 0, lastBowler = '';
  const fielders = bowlXI;
  for (let over = 0; over < maxBalls / 6 && wkts < 10; over++) {
    const ph = phaseOf(over);
    // choose bowler: max 4 overs, not consecutive; phase specialists preferred
    const opts = bowlers.filter(b => (overs.get(b.p.id) ?? 0) < 4 && b.p.id !== lastBowler);
    const bowler = opts.sort((a, b) => phaseBowlSkill(b, ph) * (b.p.bowlType === 'spin' ? pitch.spin : pitch.pace) + rng() * 8 - (phaseBowlSkill(a, ph) * (a.p.bowlType === 'spin' ? pitch.spin : pitch.pace) + rng() * 8))[0] ?? bowlers[0];
    overs.set(bowler.p.id, (overs.get(bowler.p.id) ?? 0) + 1); lastBowler = bowler.p.id;
    const bl = blines.get(bowler.p.id) ?? { playerId: bowler.p.id, balls: 0, runs: 0, wkts: 0 }; blines.set(bowler.p.id, bl);
    let legal = 0;
    while (legal < 6 && wkts < 10) {
      if (target != null && runs >= target) break;
      if (rng() < league.phases[ph].widePerBall * 0.9) { runs++; bl.runs++; continue; }
      const sp = order[striker]; const line = getL(sp);
      const tilt = pitch[bowler.p.bowlType === 'spin' ? 'spin' : 'pace'];
      const edge = ((phaseBatSkill(sp, ph) * vsType(sp, bowler)) - phaseBowlSkill(bowler, ph) * tilt) / 40;
      let pressure = 0;
      if (target != null) { const need = target - runs, left = maxBalls - balls; const rrr = (need / Math.max(1, left)) * 6; pressure = Math.max(-0.5, Math.min(1, (rrr - 9.5) / 6)); }
      const d = ballDistribution(league.phases[ph].dist, edge, pitch.scoring, pressure);
      let r = rng(); let outcome: keyof typeof d = 'dot';
      for (const k of Object.keys(d) as (keyof typeof d)[]) { r -= d[k]; if (r <= 0) { outcome = k; break; } }
      legal++; balls++; line.balls++; bl.balls++;
      if (outcome === 'wkt') {
        wkts++; bl.wkts++; line.out = true;
        const f = fielders[Math.floor(rng() * fielders.length)];
        const kind = rng(); line.how = kind < 0.62 ? `c ${f.p.name} b ${bowler.p.name}` : kind < 0.8 ? `b ${bowler.p.name}` : kind < 0.92 ? `lbw b ${bowler.p.name}` : `c&b ${bowler.p.name}`;
        if (next < order.length) { striker = next++; getL(order[striker]); }
        continue;
      }
      const runsMap = { dot: 0, one: 1, two: 2, three: 3, four: 4, six: 6 } as const;
      const rr = runsMap[outcome as keyof typeof runsMap]; runs += rr; line.runs += rr; bl.runs += rr;
      if (rr === 4) line.fours++; if (rr === 6) line.sixes++;
      if (rr % 2 === 1) [striker, nonStriker] = [nonStriker, striker];
    }
    [striker, nonStriker] = [nonStriker, striker];
    if (target != null && runs >= target) break;
  }
  return { team: bat, runs, wkts, balls, batting: [...lines.values()], bowling: [...blines.values()], impactSub: null };
}

export function simulateMatch(id: string, home: TeamCode, away: TeamCode, squads: Record<TeamCode, Player[]>, league: LeagueBaseline, seed: number, stage: MatchResult['stage'] = 'league', venueOverride?: TeamCode): MatchResult {
  const rng = mulberry32(seed);
  const venue = venueOverride ?? home;
  const mk = (t: TeamCode) => { const { xi, impact } = selectXI(squads[t]); return { xi: xi.map(p => ({ p, s: computeSkills(p) })), impact: impact.map(p => ({ p, s: computeSkills(p) })) }; };
  const H = mk(home), A = mk(away);
  // Home advantage: small skill bump (crowd, familiarity) — transparent constant.
  if (!venueOverride) for (const x of H.xi) x.s = { ...x.s, bat: x.s.bat + 2, bowl: x.s.bowl + 2 };
  const tossWinner = rng() < 0.5 ? home : away;
  const decision: 'bat' | 'bowl' = rng() < 0.7 ? 'bowl' : 'bat'; // modern IPL: most captains chase
  const first = decision === 'bat' ? tossWinner : tossWinner === home ? away : home; const second = first === home ? away : home;
  const XI = (t: TeamCode) => (t === home ? H : A);
  // Impact Player: batting side swaps its weakest bowler for best impact batter when batting, and vice-versa.
  const withImpact = (t: TeamCode, batting: boolean) => {
    const T = XI(t); const xi = [...T.xi]; const sub = T.impact.sort((a, b) => (batting ? b.s.bat - a.s.bat : b.s.bowl - a.s.bowl))[0];
    if (!sub) return { xi, sub: null as string | null };
    if (batting) { const weakest = [...xi].sort((a, b) => a.s.bat - b.s.bat)[0]; const i = xi.indexOf(weakest); xi.splice(i, 1); xi.splice(Math.min(i, 7), 0, sub); }
    else { const weakest = [...xi].filter(x => x.p.role === 'BAT').sort((a, b) => a.s.bat - b.s.bat)[0]; if (weakest) xi.splice(xi.indexOf(weakest), 1, sub); }
    return { xi, sub: sub.p.id };
  };
  const b1 = withImpact(first, true), f1 = withImpact(second, false);
  const i1 = simInnings(first, second, b1.xi, f1.xi, venue, league, rng, null); i1.impactSub = b1.sub;
  const b2 = withImpact(second, true), f2 = withImpact(first, false);
  const i2 = simInnings(second, first, b2.xi, f2.xi, venue, league, rng, i1.runs + 1); i2.impactSub = b2.sub;
  let winner: TeamCode | null; let margin: string; let superOver = false;
  if (i2.runs > i1.runs) { winner = second; margin = `${10 - i2.wkts} wickets`; }
  else if (i1.runs > i2.runs) { winner = first; margin = `${i1.runs - i2.runs} runs`; }
  else {
    superOver = true;
    const s1 = simInnings(second, first, b2.xi.slice(0, 3), f2.xi, venue, league, rng, null, 6);
    const s2 = simInnings(first, second, b1.xi.slice(0, 3), f1.xi, venue, league, rng, s1.runs + 1, 6);
    winner = s2.runs > s1.runs ? first : second; margin = 'Super Over';
  }
  // Player of the match: impact points
  const pts = new Map<string, number>();
  for (const inn of [i1, i2]) { for (const b of inn.batting) pts.set(b.playerId, (pts.get(b.playerId) ?? 0) + b.runs + (b.runs - b.balls * 1.4) * 0.5 + (inn.team === winner ? 10 : 0)); for (const b of inn.bowling) pts.set(b.playerId, (pts.get(b.playerId) ?? 0) + b.wkts * 25 + (b.balls * 1.6 - b.runs) * 0.8); }
  const pom = [...pts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  return { id, home, away, venue: TEAMS[venue].home, stage, toss: { winner: tossWinner, decision }, innings: [i1, i2], superOver, winner, margin, playerOfMatch: pom };
}

export interface Standing { team: TeamCode; played: number; won: number; lost: number; nr: number; points: number; nrr: number; runsFor: number; ballsFaced: number; runsAgainst: number; ballsBowled: number }
export interface TournamentResult {
  seed: number; matches: MatchResult[]; table: Standing[]; playoffs: MatchResult[]; champion: TeamCode; runnerUp: TeamCode;
  orangeCap: { playerId: string; runs: number }[]; purpleCap: { playerId: string; wkts: number }[]; playerOfTournament: { playerId: string; points: number };
  assumptions: string[];
}

/** IPL 2022+ league format: two virtual groups of five, 14 games each (70 league matches). */
export function iplFixtures(teams: TeamCode[], rng: () => number): [TeamCode, TeamCode][] {
  const t = [...teams]; for (let i = t.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [t[i], t[j]] = [t[j], t[i]]; }
  const A = t.slice(0, 5), B = t.slice(5, 10); const fx: [TeamCode, TeamCode][] = [];
  for (const G of [A, B]) for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) { fx.push([G[i], G[j]]); fx.push([G[j], G[i]]); }
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { if (i === j) { fx.push([A[i], B[j]]); fx.push([B[j], A[i]]); } else if (i < j) fx.push([A[i], B[j]]); else fx.push([B[j], A[i]]); }
  for (let i = fx.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [fx[i], fx[j]] = [fx[j], fx[i]]; }
  return fx;
}

export function simulateTournament(squads: Record<TeamCode, Player[]>, league: LeagueBaseline, seed = 2026): TournamentResult {
  const rng = mulberry32(seed);
  const teams = Object.keys(squads) as TeamCode[];
  const table = new Map<TeamCode, Standing>(teams.map(t => [t, { team: t, played: 0, won: 0, lost: 0, nr: 0, points: 0, nrr: 0, runsFor: 0, ballsFaced: 0, runsAgainst: 0, ballsBowled: 0 }]));
  const matches: MatchResult[] = [];
  iplFixtures(teams, rng).forEach(([h, a], i) => {
    const m = simulateMatch(`M${i + 1}`, h, a, squads, league, seed * 1000 + i); matches.push(m);
    for (const [inn, opp] of [[m.innings[0], m.innings[1]], [m.innings[1], m.innings[0]]] as const) {
      const s = table.get(inn.team)!; s.runsFor += inn.runs; s.ballsFaced += inn.wkts >= 10 ? 120 : inn.balls; s.runsAgainst += opp.runs; s.ballsBowled += opp.wkts >= 10 ? 120 : opp.balls;
    }
    for (const t of [h, a]) { const s = table.get(t)!; s.played++; if (m.winner === t) { s.won++; s.points += 2; } else s.lost++; }
  });
  for (const s of table.values()) s.nrr = Math.round(((s.runsFor / Math.max(1, s.ballsFaced)) * 6 - (s.runsAgainst / Math.max(1, s.ballsBowled)) * 6) * 1000) / 1000;
  const sorted = [...table.values()].sort((a, b) => b.points - a.points || b.nrr - a.nrr);
  const [t1, t2, t3, t4] = sorted.map(s => s.team);
  const neutral = t1; // playoff venues vary; use top seed's venue for Q1/Final as a simple assumption
  const q1 = simulateMatch('Q1', t1, t2, squads, league, seed * 7 + 1, 'Qualifier 1', neutral);
  const el = simulateMatch('EL', t3, t4, squads, league, seed * 7 + 2, 'Eliminator', t3);
  const q1Loser = q1.winner === t1 ? t2 : t1;
  const q2 = simulateMatch('Q2', q1Loser, el.winner!, squads, league, seed * 7 + 3, 'Qualifier 2', q1Loser);
  const fin = simulateMatch('F', q1.winner!, q2.winner!, squads, league, seed * 7 + 4, 'Final', neutral);
  const all = [...matches, q1, el, q2, fin];
  const runs = new Map<string, number>(), wkts = new Map<string, number>(), mvp = new Map<string, number>();
  for (const m of all) for (const inn of m.innings) {
    for (const b of inn.batting) { runs.set(b.playerId, (runs.get(b.playerId) ?? 0) + b.runs); mvp.set(b.playerId, (mvp.get(b.playerId) ?? 0) + b.runs + b.fours * 1 + b.sixes * 2.5); }
    for (const b of inn.bowling) { wkts.set(b.playerId, (wkts.get(b.playerId) ?? 0) + b.wkts); mvp.set(b.playerId, (mvp.get(b.playerId) ?? 0) + b.wkts * 25 + Math.max(0, b.balls - b.runs)); }
  }
  const top = <T,>(m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  return {
    seed, matches, table: sorted, playoffs: [q1, el, q2, fin], champion: fin.winner!, runnerUp: fin.winner === q1.winner ? q2.winner! : q1.winner!,
    orangeCap: top(runs, 5).map(([playerId, r]) => ({ playerId, runs: r })), purpleCap: top(wkts, 5).map(([playerId, w]) => ({ playerId, wkts: w })),
    playerOfTournament: (([playerId, points]) => ({ playerId, points: Math.round(points) }))(top(mvp, 1)[0]),
    assumptions: [
      'Ball outcomes start from the real IPL 2024-26 per-phase outcome distribution (Cricsheet).',
      'Batter vs bowler edge = (phase-weighted batting skill × pace/spin split) − (phase bowling skill × pitch factor).',
      'Venue pitch factors and +2 home skill bump are transparent editable constants (PITCH table).',
      'Toss winners bowl first 70% of the time; Impact Player swaps in the best bench batter/bowler.',
      'Seeded RNG: the same seed and squads reproduce the same tournament.',
    ],
  };
}

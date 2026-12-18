/** Squad composition, strength analysis and best-XI selection. */
import type { Player } from './types';
import { computeSkills, needKeys, type NeedKey, type Skills } from './valuation';

export interface SquadMember { player: Player; skills: Skills; priceLakh: number | null; acquired: 'retained' | 'auction' }

export interface Composition {
  total: number; indian: number; overseas: number;
  batters: number; wicketkeepers: number; allrounders: number; fastBowlers: number; spinners: number;
  byNeed: Record<NeedKey, number>;
}

export interface SquadAnalysis {
  composition: Composition;
  ratings: {
    batting: number; bowling: number; spinAttack: number; paceAttack: number; deathBowling: number; powerplayBatting: number;
    finishing: number; allrounderDepth: number; wicketkeeping: number; indianDepth: number; overseasBalance: number;
  };
  overall: number;
  strengths: string[];
  weaknesses: string[];
  xi: Player[];
  impactOptions: Player[];
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const topN = (xs: number[], n: number) => [...xs].sort((a, b) => b - a).slice(0, n);
const clamp = (x: number) => Math.max(0, Math.min(100, Math.round(x)));

export function composition(players: Player[]): Composition {
  const byNeed = { opener: 0, topMiddle: 0, finisher: 0, wk: 0, allrounder: 0, pace: 0, death: 0, spin: 0 } as Record<NeedKey, number>;
  for (const p of players) for (const k of needKeys(p)) byNeed[k]++;
  return {
    total: players.length, indian: players.filter(p => !p.overseas).length, overseas: players.filter(p => p.overseas).length,
    batters: players.filter(p => p.role === 'BAT').length, wicketkeepers: players.filter(p => p.role === 'WK').length,
    allrounders: players.filter(p => p.role === 'AR').length,
    fastBowlers: players.filter(p => p.bowlType === 'pace' && (p.role === 'BOWL' || p.role === 'AR')).length,
    spinners: players.filter(p => p.bowlType === 'spin' && (p.role === 'BOWL' || p.role === 'AR')).length,
    byNeed,
  };
}

/** Pick a balanced XI: ≤4 overseas, 1 keeper, ≥5 bowling options incl. ≥1 spinner and ≥2 pacers, then best remaining. */
export function selectXI(players: Player[], maxOverseas = 4): { xi: Player[]; impact: Player[] } {
  const sk = new Map(players.map(p => [p.id, computeSkills(p)]));
  const val = (p: Player) => { const s = sk.get(p.id)!; return Math.max(s.bat, s.bowl) + Math.min(s.bat, s.bowl) * 0.35; };
  const xi: Player[] = []; let os = 0;
  const canAdd = (p: Player) => !xi.includes(p) && (!p.overseas || os < maxOverseas);
  const add = (p?: Player) => { if (p && canAdd(p)) { xi.push(p); if (p.overseas) os++; } };
  const best = (f: (p: Player) => boolean, score: (p: Player) => number) => players.filter(p => f(p) && canAdd(p)).sort((a, b) => score(b) - score(a))[0];
  add(best(p => p.role === 'WK', p => sk.get(p.id)!.bat + sk.get(p.id)!.keeping * 0.05));
  for (let i = 0; i < 2; i++) add(best(p => needKeys(p).includes('opener'), p => sk.get(p.id)!.powerplayBat + sk.get(p.id)!.bat));
  add(best(p => p.bowlType === 'spin' && p.role !== 'BAT' && p.role !== 'WK', p => sk.get(p.id)!.bowl));
  for (let i = 0; i < 2; i++) add(best(p => p.bowlType === 'pace' && p.role !== 'BAT' && p.role !== 'WK', p => sk.get(p.id)!.bowl + sk.get(p.id)!.deathBowl * 0.3));
  add(best(p => needKeys(p).includes('finisher'), p => sk.get(p.id)!.deathBat));
  const bowlingOptions = () => xi.filter(p => (p.role === 'BOWL' || p.role === 'AR') && p.bowlType).length;
  while (bowlingOptions() < 5) { const b = best(p => (p.role === 'BOWL' || p.role === 'AR') && !!p.bowlType, p => sk.get(p.id)!.bowl + sk.get(p.id)!.bat * 0.3); if (!b) break; add(b); if (xi.length >= 11) break; }
  while (xi.length < 11) { const b = best(() => true, val); if (!b) break; add(b); }
  // batting order: openers, top/middle, wk, finishers, all-rounders, bowlers
  const order = (p: Player) => { const k = needKeys(p); const s = sk.get(p.id)!; if (k.includes('opener')) return 0 - s.powerplayBat / 1000; if (p.role === 'BAT' && !k.includes('finisher')) return 1 - s.bat / 1000; if (p.role === 'WK') return 2 - s.bat / 1000; if (k.includes('finisher')) return 3; if (p.role === 'AR') return 4 - s.bat / 1000; return 6 - s.bat / 1000; };
  xi.sort((a, b) => order(a) - order(b));
  const impact = players.filter(p => !xi.includes(p) && (!p.overseas || os < maxOverseas)).sort((a, b) => val(b) - val(a)).slice(0, 4);
  return { xi, impact };
}

export function analyseSquad(players: Player[]): SquadAnalysis {
  const comp = composition(players);
  const S = players.map(p => ({ p, s: computeSkills(p) }));
  const bats = topN(S.map(x => x.s.bat), 7), bowls = topN(S.filter(x => x.p.role === 'BOWL' || x.p.role === 'AR').map(x => x.s.bowl), 6);
  const ratings = {
    batting: clamp(avg(bats) * 1.3),
    bowling: clamp(avg(bowls) * 1.25),
    spinAttack: clamp(avg(topN(S.filter(x => x.p.bowlType === 'spin' && x.p.role !== 'BAT').map(x => x.s.bowl), 2)) * 1.15),
    paceAttack: clamp(avg(topN(S.filter(x => x.p.bowlType === 'pace' && x.p.role !== 'BAT').map(x => x.s.bowl), 3)) * 1.15),
    deathBowling: clamp(avg(topN(S.filter(x => x.p.role === 'BOWL' || x.p.role === 'AR').map(x => x.s.deathBowl), 2)) * 1.2),
    powerplayBatting: clamp(avg(topN(S.filter(x => needKeys(x.p).includes('opener')).map(x => x.s.powerplayBat), 2)) * 1.15),
    finishing: clamp(avg(topN(S.filter(x => x.p.role !== 'BOWL').map(x => x.s.finishing), 2)) * 1.2),
    allrounderDepth: clamp(Math.min(1, comp.allrounders / 3) * avg(topN(S.filter(x => x.p.role === 'AR').map(x => Math.max(x.s.bat, x.s.bowl) * 0.75 + Math.min(x.s.bat, x.s.bowl) * 0.5), 3)) * 1.25),
    wicketkeeping: clamp(comp.wicketkeepers ? avg(topN(S.filter(x => x.p.role === 'WK').map(x => x.s.bat), 1)) * 1.25 + (comp.wicketkeepers >= 2 ? 8 : 0) : 0),
    indianDepth: clamp(avg(topN(S.filter(x => !x.p.overseas).map(x => Math.max(x.s.bat, x.s.bowl)), 9)) * 1.2),
    overseasBalance: clamp(avg(topN(S.filter(x => x.p.overseas).map(x => Math.max(x.s.bat, x.s.bowl)), 4)) * 1.25 * Math.min(1, comp.overseas / 4) + (new Set(S.filter(x => x.p.overseas).map(x => x.p.role)).size >= 3 ? 6 : 0)),
  };
  const w = { batting: 0.18, bowling: 0.18, spinAttack: 0.07, paceAttack: 0.07, deathBowling: 0.1, powerplayBatting: 0.08, finishing: 0.08, allrounderDepth: 0.07, wicketkeeping: 0.05, indianDepth: 0.07, overseasBalance: 0.05 };
  let overall = 0; for (const [k, v] of Object.entries(w)) overall += (ratings as any)[k] * v;
  if (comp.total < 18) overall *= 0.85 + (comp.total / 18) * 0.15;
  const label: Record<string, string> = { batting: 'Batting', bowling: 'Bowling', spinAttack: 'Spin attack', paceAttack: 'Pace attack', deathBowling: 'Death bowling', powerplayBatting: 'Powerplay batting', finishing: 'Finishing', allrounderDepth: 'All-rounder depth', wicketkeeping: 'Wicketkeeping', indianDepth: 'Indian depth', overseasBalance: 'Overseas balance' };
  const entries = Object.entries(ratings).sort((a, b) => b[1] - a[1]);
  const strengths = entries.slice(0, 3).filter(e => e[1] >= 55).map(e => `${label[e[0]]} (${e[1]})`);
  const weaknesses = entries.slice(-3).filter(e => e[1] < 60).map(e => `${label[e[0]]} (${e[1]})`);
  if (comp.wicketkeepers === 0) weaknesses.unshift('No specialist wicketkeeper');
  if (comp.spinners < 2) weaknesses.push('Thin spin options');
  if (comp.byNeed.death < 1) weaknesses.push('No proven death-over specialist');
  const { xi, impact } = selectXI(players);
  return { composition: comp, ratings, overall: clamp(overall), strengths, weaknesses: [...new Set(weaknesses)], xi, impactOptions: impact };
}

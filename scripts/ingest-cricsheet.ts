/**
 * Data ingestion: Cricsheet IPL ball-by-ball JSON (Open Data Commons Attribution License)
 * + official IPL 2026 auction/retention records + curated player metadata
 *   -> data/processed/players.json and data/processed/auction2026.json
 *
 * Usage: npm run ingest [-- --cricsheet ./data/raw/cricsheet]
 * Download the source archive from https://cricsheet.org/downloads/ipl_json.zip and unzip it into data/raw/cricsheet.
 * Never fabricates: any statistic that cannot be computed is left null ("Data unavailable").
 */
import fs from 'node:fs';
import path from 'node:path';
import type {
  Player, PlayerDatabase, BattingStats, BowlingStats, PhaseBat, PhaseBowl, SeasonLine, InningsLine, SpellLine,
  Role, BowlStyle, Classification, TeamCode, Auction2026Record, AuctionCatalogueEntry,
} from '../packages/shared/src/types';
import { HISTORICAL_TEAM_NAMES } from '../packages/shared/src/teams';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const argDir = process.argv.indexOf('--cricsheet');
const CS_DIR = argDir > 0 ? path.resolve(process.argv[argDir + 1]) : path.join(ROOT, 'data/raw/cricsheet');
const SRC = path.join(ROOT, 'data/sources');
const OUT = path.join(ROOT, 'data/processed');
const TODAY = new Date();

// ---------- helpers ----------
const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z ]/g, '').trim();
const r1 = (n: number) => Math.round(n * 100) / 100;
const div = (a: number, b: number, k = 1) => (b > 0 ? r1((a / b) * k) : null);
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []; let cur: string[] = []; let field = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += c; }
    else if (c === '"') q = true; else if (c === ',') { cur.push(field); field = ''; }
    else if (c === '\n') { cur.push(field); rows.push(cur); cur = []; field = ''; } else if (c !== '\r') field += c;
  }
  if (field || cur.length) { cur.push(field); rows.push(cur); }
  const [h, ...rest] = rows; return rest.filter(r => r.length > 1).map(r => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ''])));
}
const seasonYear = (s: string | number) => { const t = String(s); if (t === '2007/08') return 2008; if (t === '2009/10') return 2010; if (t === '2020/21') return 2020; return parseInt(t.slice(0, 4), 10); };
const phaseOf = (over: number) => (over < 6 ? 'powerplay' : over < 15 ? 'middle' : 'death') as 'powerplay' | 'middle' | 'death';
const NON_BOWLER_WKTS = new Set(['run out', 'retired hurt', 'retired out', 'obstructing the field', 'retired not out']);

// ---------- load sources ----------
const sold = parseCsv(fs.readFileSync(path.join(SRC, 'auction2026_sold.csv'), 'utf8'));
const unsold = parseCsv(fs.readFileSync(path.join(SRC, 'auction2026_unsold.csv'), 'utf8'));
const retentions = JSON.parse(fs.readFileSync(path.join(SRC, 'retentions2026.json'), 'utf8'));
const aliases: Record<string, string> = JSON.parse(fs.readFileSync(path.join(SRC, 'aliases.json'), 'utf8'));
const details = parseCsv(fs.readFileSync(path.join(SRC, '2024_players_details.csv'), 'utf8'));
const detailsByLong = new Map(details.map(d => [d.longName, d]));
const detailsByShort = new Map(details.map(d => [d.Name, d]));

interface Meta { country: string; role: Role; bat: 'R' | 'L' | null; bowl: BowlStyle | null; capped: boolean | null; tags: string[] }
const meta = new Map<string, Meta>();
for (const line of fs.readFileSync(path.join(SRC, 'player_meta.psv'), 'utf8').split('\n')) {
  if (!line.trim() || line.startsWith('#')) continue;
  const [name, country, role, bat, bowl, capped, tags] = line.split('|');
  meta.set(name, {
    country, role: (role === '?' ? 'UNKNOWN' : role) as Role,
    bat: bat === 'R' || bat === 'L' ? bat : null,
    bowl: bowl && !['?', '-'].includes(bowl) ? bowl as BowlStyle : null,
    capped: capped === 'Y' ? true : capped === 'N' ? false : null,
    tags: (tags || '').split(',').map(s => s.trim()).filter(Boolean),
  });
}

// Pool of all players: retained + sold + unsold
interface Entry { name: string; a: Auction2026Record }
const entries: Entry[] = [];
for (const [team, v] of Object.entries<any>(retentions.teams)) {
  for (const raw of v.players as string[]) {
    entries.push({ name: raw.replace(/^\*/, '').replace(/\s*\(T\)$/, ''), a: { status: 'retained', team: team as TeamCode, basePriceLakh: null, priceLakh: null, set: null, order: null, underbidder: null, traded: /\(T\)$/.test(raw) } });
  }
}
for (const s of sold) entries.push({ name: s.player, a: { status: 'sold', team: s.team as TeamCode, basePriceLakh: +s.base_lakh, priceLakh: +s.price_lakh, set: s.set, order: +s.order, underbidder: (s.underbidder || null) as TeamCode | null } });
unsold.forEach((u, i) => entries.push({ name: u.player, a: { status: 'unsold', team: null, basePriceLakh: +u.base_lakh, priceLakh: null, set: 'Unsold', order: 100 + i, underbidder: null } }));

// ---------- parse cricsheet ----------
if (!fs.existsSync(CS_DIR)) { console.error(`Cricsheet folder not found: ${CS_DIR}\nUnzip data/raw/ipl_json.zip (or https://cricsheet.org/downloads/ipl_json.zip) into data/raw/cricsheet first.`); process.exit(1); }
const files = fs.readdirSync(CS_DIR).filter(f => f.endsWith('.json'));
const matches = files.map(f => JSON.parse(fs.readFileSync(path.join(CS_DIR, f), 'utf8'))).filter(m => m.info?.event?.name?.includes('Indian Premier League') || m.info?.event?.name == null);
matches.sort((a, b) => a.info.dates[0].localeCompare(b.info.dates[0]));
const lastMatchDate = matches[matches.length - 1].info.dates[0];

// style lookup for matchup splits: cricsheet name -> style
const styleByCs = new Map<string, { bowl: BowlStyle | null; bat: 'R' | 'L' | null }>();
const mapDetailsBowl = (s: string): BowlStyle | null => {
  const t = s.toLowerCase();
  if (t.includes('legbreak') || t.includes('leg break')) return 'LB';
  if (t.includes('offbreak') || t.includes('off break')) return 'OB';
  if (t.includes('left-arm orthodox') || t.includes('slow left-arm')) return 'SLA';
  if (t.includes('wrist')) return 'LWS';
  if (t.includes('left-arm') && (t.includes('fast') || t.includes('medium'))) return 'LF';
  if (t.includes('fast')) return 'RF';
  if (t.includes('medium')) return 'RM';
  return null;
};
for (const d of details) styleByCs.set(d.Name, { bowl: mapDetailsBowl(d.longBowlingStyles || ''), bat: d.battingStyles === 'lhb' ? 'L' : d.battingStyles === 'rhb' ? 'R' : null });

// registry: name -> id, and appearances
const nameToId = new Map<string, string>();
const idToNames = new Map<string, Set<string>>();
const lastTeam = new Map<string, { date: string; team: string }>();
for (const m of matches) {
  for (const [team, pl] of Object.entries<string[]>(m.info.players)) for (const p of pl) {
    const id = m.info.registry.people[p]; nameToId.set(p, id);
    if (!idToNames.has(id)) idToNames.set(id, new Set()); idToNames.get(id)!.add(p);
    const lt = lastTeam.get(id); if (!lt || m.info.dates[0] >= lt.date) lastTeam.set(id, { date: m.info.dates[0], team });
  }
}
const surnameIndex = new Map<string, string[]>();
for (const n of nameToId.keys()) { const sn = norm(n).split(' ').pop()!; if (!surnameIndex.has(sn)) surnameIndex.set(sn, []); surnameIndex.get(sn)!.push(n); }

const COMMON_SURNAMES = new Set(['kumar', 'singh', 'khan', 'sharma', 'yadav', 'patel', 'ahmed', 'reddy', 'gupta', 'mishra', 'pandey', 'verma', 'chahar', 'pandya', 'iyer', 'shah', 'raj']);
function resolve(name: string): { cs: string | null; how: string } {
  if (aliases[name] && nameToId.has(aliases[name])) return { cs: aliases[name], how: 'alias' };
  if (nameToId.has(name)) return { cs: name, how: 'exact' };
  const d = detailsByLong.get(name); if (d && nameToId.has(d.Name)) return { cs: d.Name, how: 'details' };
  const parts = norm(name).split(' ');
  if (COMMON_SURNAMES.has(parts[parts.length - 1])) return { cs: null, how: 'no IPL appearances in Cricsheet (common surname; add alias if needed)' };
  const cands = (surnameIndex.get(parts[parts.length - 1]) ?? []).filter(c => norm(c)[0] === parts[0][0]);
  const uniqIds = new Set(cands.map(c => nameToId.get(c)));
  if (uniqIds.size === 1) return { cs: cands[0], how: 'surname+initial' };
  return { cs: null, how: cands.length ? 'ambiguous' : 'no IPL appearances in Cricsheet' };
}

// ---------- accumulate stats per cricsheet id ----------
const zb = (): PhaseBat => ({ runs: 0, balls: 0, outs: 0, sr: null });
const zw = (): PhaseBowl => ({ balls: 0, runs: 0, wkts: 0, econ: null });
interface Acc {
  matches: Set<string>; batInn: number; notOuts: number; runs: number; balls: number; hs: number; hsNo: boolean; h100: number; h50: number; f4: number; f6: number; ducks: number;
  bp: Record<string, PhaseBat>; vsPace: PhaseBat; vsSpin: PhaseBat; positions: number[];
  bowlInn: number; bBalls: number; bRuns: number; wkts: number; best: [number, number] | null; w4: number; w5: number; dots: number;
  wp: Record<string, PhaseBowl>; vsL: PhaseBowl; vsR: PhaseBowl;
  catches: number; stumpings: number; runOuts: number;
  seasons: Map<number, SeasonLine>; innings: InningsLine[]; spells: SpellLine[]; teams: Set<string>;
}
const acc = new Map<string, Acc>();
const A = (id: string): Acc => {
  let a = acc.get(id);
  if (!a) { a = { matches: new Set(), batInn: 0, notOuts: 0, runs: 0, balls: 0, hs: 0, hsNo: false, h100: 0, h50: 0, f4: 0, f6: 0, ducks: 0, bp: { powerplay: zb(), middle: zb(), death: zb() }, vsPace: zb(), vsSpin: zb(), positions: [], bowlInn: 0, bBalls: 0, bRuns: 0, wkts: 0, best: null, w4: 0, w5: 0, dots: 0, wp: { powerplay: zw(), middle: zw(), death: zw() }, vsL: zw(), vsR: zw(), catches: 0, stumpings: 0, runOuts: 0, seasons: new Map(), innings: [], spells: [], teams: new Set() }; acc.set(id, a); }
  return a;
};
const typeOfStyle = (b: BowlStyle | null) => (b == null ? null : ['RF', 'RM', 'LF'].includes(b) ? 'pace' : 'spin');

// Pre-compute style per cricsheet name for our pool (curated meta wins)
for (const e of entries) { const r = resolve(e.name); const m = meta.get(e.name); if (r.cs && m) styleByCs.set(r.cs, { bowl: m.bowl, bat: m.bat }); }

for (const m of matches) {
  const info = m.info; const date = info.dates[0]; const season = seasonYear(info.season); const reg = info.registry.people;
  const teamOf = new Map<string, string>();
  for (const [team, pl] of Object.entries<string[]>(info.players)) for (const p of pl) {
    teamOf.set(p, team); const a = A(reg[p]); a.matches.add(date + info.teams.join());
    a.teams.add(HISTORICAL_TEAM_NAMES[team] ?? team);
    const sl = a.seasons.get(season) ?? { season, team: HISTORICAL_TEAM_NAMES[team] ?? team, matches: 0, runs: 0, balls: 0, outs: 0, sr: null, avg: null, wkts: 0, bowlBalls: 0, bowlRuns: 0, econ: null };
    sl.matches++; a.seasons.set(season, sl);
  }
  for (const inn of m.innings ?? []) {
    if (inn.super_over) continue;
    const batTeam = inn.team; const opp = info.teams.find((t: string) => t !== batTeam) ?? '';
    const bat = new Map<string, { runs: number; balls: number; out: boolean; pos: number }>();
    const bowl = new Map<string, { balls: number; runs: number; wkts: number }>();
    let pos = 0;
    const seen = (p: string) => { if (!bat.has(p)) bat.set(p, { runs: 0, balls: 0, out: false, pos: ++pos }); return bat.get(p)!; };
    for (const ov of inn.overs ?? []) {
      const ph = phaseOf(ov.over);
      for (const d of ov.deliveries) {
        const b = seen(d.batter); seen(d.non_striker);
        const ex = d.extras ?? {}; const wide = !!ex.wides; const nb = !!ex.noballs;
        const bid = reg[d.batter]; const bwid = reg[d.bowler]; const ba = A(bid); const wa = A(bwid);
        const bowlerStyle = styleByCs.get(d.bowler)?.bowl ?? null; const bt = typeOfStyle(bowlerStyle);
        const batterHand = styleByCs.get(d.batter)?.bat ?? null;
        const runsBat = d.runs.batter;
        if (!wide) { b.balls++; ba.bp[ph].balls++; if (bt === 'pace') ba.vsPace.balls++; if (bt === 'spin') ba.vsSpin.balls++; }
        b.runs += runsBat; ba.bp[ph].runs += runsBat; if (bt === 'pace') ba.vsPace.runs += runsBat; if (bt === 'spin') ba.vsSpin.runs += runsBat;
        if (runsBat === 4 && !d.runs.non_boundary) ba.f4++; if (runsBat === 6) ba.f6++;
        const conceded = runsBat + (ex.wides ?? 0) + (ex.noballs ?? 0);
        const sp = bowl.get(d.bowler) ?? { balls: 0, runs: 0, wkts: 0 }; bowl.set(d.bowler, sp);
        sp.runs += conceded; wa.wp[ph].runs += conceded;
        const hand = batterHand === 'L' ? wa.vsL : batterHand === 'R' ? wa.vsR : null; if (hand) hand.runs += conceded;
        if (!wide && !nb) { sp.balls++; wa.wp[ph].balls++; if (hand) hand.balls++; if (d.runs.total === 0) wa.dots++; }
        for (const w of d.wickets ?? []) {
          const outP = seen(w.player_out); outP.out = true;
          const oa = A(reg[w.player_out]); oa.bp[ph].outs++;
          if (w.player_out === d.batter) { if (bt === 'pace') ba.vsPace.outs++; if (bt === 'spin') ba.vsSpin.outs++; }
          if (!NON_BOWLER_WKTS.has(w.kind)) { sp.wkts++; wa.wp[ph].wkts++; if (hand) hand.wkts++; }
          if (w.kind === 'caught') for (const f of w.fielders ?? []) { if (!f.substitute && reg[f.name]) A(reg[f.name]).catches++; }
          if (w.kind === 'caught and bowled') wa.catches++;
          if (w.kind === 'stumped') for (const f of w.fielders ?? []) { if (reg[f.name]) A(reg[f.name]).stumpings++; }
          if (w.kind === 'run out') for (const f of w.fielders ?? []) { if (!f.substitute && reg[f.name]) A(reg[f.name]).runOuts++; }
        }
      }
    }
    for (const [p, s] of bat) {
      const a = A(reg[p]); if (s.balls === 0 && !s.out) continue; // did not face & not dismissed: not counted as an innings
      a.batInn++; a.runs += s.runs; a.balls += s.balls; a.positions.push(s.pos);
      if (!s.out) a.notOuts++; if (s.runs > a.hs || (s.runs === a.hs && !s.out)) { a.hs = s.runs; a.hsNo = !s.out; }
      if (s.runs >= 100) a.h100++; else if (s.runs >= 50) a.h50++; if (s.runs === 0 && s.out) a.ducks++;
      const sl = a.seasons.get(season)!; sl.runs += s.runs; sl.balls += s.balls; if (s.out) sl.outs++;
      a.innings.push({ date, opponent: HISTORICAL_TEAM_NAMES[opp] ?? opp, runs: s.runs, balls: s.balls, out: s.out });
    }
    for (const [p, s] of bowl) {
      const a = A(reg[p]); a.bowlInn++; a.bBalls += s.balls; a.bRuns += s.runs; a.wkts += s.wkts;
      if (s.wkts >= 5) a.w5++; else if (s.wkts >= 4) a.w4++;
      if (!a.best || s.wkts > a.best[0] || (s.wkts === a.best[0] && s.runs < a.best[1])) a.best = [s.wkts, s.runs];
      const sl = a.seasons.get(season)!; sl.wkts += s.wkts; sl.bowlBalls += s.balls; sl.bowlRuns += s.runs;
      a.spells.push({ date, opponent: HISTORICAL_TEAM_NAMES[opp] ?? opp, balls: s.balls, runs: s.runs, wkts: s.wkts });
    }
  }
}

// ---------- build players ----------
const fin = (p: PhaseBat): PhaseBat => ({ ...p, sr: div(p.runs, p.balls, 100) });
const finw = (p: PhaseBowl): PhaseBowl => ({ ...p, econ: div(p.runs, p.balls, 6) });
const overs = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;
const report: string[] = [];
const players: Player[] = [];
const seenIds = new Set<string>();

for (const e of entries) {
  const id = slug(e.name);
  if (seenIds.has(id)) { report.push(`DUPLICATE ${e.name}`); continue; }
  seenIds.add(id);
  const m = meta.get(e.name);
  const r = resolve(e.name);
  const csId = r.cs ? nameToId.get(r.cs)! : null;
  const a = csId ? acc.get(csId) : undefined;
  report.push(`${e.name.padEnd(26)} -> ${(r.cs ?? '-').padEnd(20)} [${r.how}] last IPL team: ${csId ? lastTeam.get(csId)?.team + ' ' + lastTeam.get(csId)?.date : '-'}  auction: ${e.a.status} ${e.a.team ?? ''}`);
  const det = (r.cs && detailsByShort.get(r.cs)) || detailsByLong.get(e.name);
  const dob = det?.dob ? (() => { const [d, mo, y] = det.dob.split('/').map(Number); return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; })() : null;
  const age = dob ? Math.floor((TODAY.getTime() - new Date(dob).getTime()) / (365.25 * 864e5)) : null;

  let batting: BattingStats | null = null, bowling: BowlingStats | null = null;
  if (a && a.batInn > 0) {
    const outs = a.batInn - a.notOuts;
    batting = { matches: a.matches.size, innings: a.batInn, notOuts: a.notOuts, runs: a.runs, balls: a.balls, average: div(a.runs, outs), strikeRate: div(a.runs, a.balls, 100), highest: a.hs, highestNotOut: a.hsNo, hundreds: a.h100, fifties: a.h50, fours: a.f4, sixes: a.f6, ducks: a.ducks,
      phases: { powerplay: fin(a.bp.powerplay), middle: fin(a.bp.middle), death: fin(a.bp.death) },
      vsPace: a.vsPace.balls ? fin(a.vsPace) : null, vsSpin: a.vsSpin.balls ? fin(a.vsSpin) : null };
  }
  if (a && a.bowlInn > 0 && a.bBalls > 0) {
    bowling = { matches: a.matches.size, innings: a.bowlInn, balls: a.bBalls, overs: overs(a.bBalls), runs: a.bRuns, wickets: a.wkts, average: div(a.bRuns, a.wkts), economy: div(a.bRuns, a.bBalls, 6), strikeRate: div(a.bBalls, a.wkts), best: a.best ? `${a.best[0]}/${a.best[1]}` : null, fourW: a.w4, fiveW: a.w5, dots: a.dots,
      phases: { powerplay: finw(a.wp.powerplay), middle: finw(a.wp.middle), death: finw(a.wp.death) },
      vsLeftHand: a.vsL.balls ? finw(a.vsL) : null, vsRightHand: a.vsR.balls ? finw(a.vsR) : null };
  }
  const seasons = a ? [...a.seasons.values()].sort((x, y) => y.season - x.season).map(s => ({ ...s, sr: div(s.runs, s.balls, 100), avg: div(s.runs, s.outs), econ: div(s.bowlRuns, s.bowlBalls, 6) })) : [];

  // ---- classifications (derived from role, style, tags and phase usage) ----
  const role: Role = m?.role ?? 'UNKNOWN';
  const bowl = m?.bowl ?? (r.cs ? styleByCs.get(r.cs)?.bowl ?? null : null);
  const cls = new Set<Classification>();
  const tags = m?.tags ?? [];
  const avgPos = a && a.positions.length ? a.positions.reduce((x, y) => x + y, 0) / a.positions.length : null;
  if (role === 'WK') cls.add('Wicketkeeper-batter');
  if (role === 'BAT' || role === 'WK' || role === 'AR') {
    if (tags.includes('opener') || (avgPos != null && avgPos <= 2.3)) cls.add('Opening batter');
    else if (avgPos != null && avgPos <= 3.6) cls.add('Top-order batter');
    else if (avgPos != null && avgPos <= 6) cls.add('Middle-order batter');
    if (tags.includes('finisher') || (batting && batting.phases.death.balls >= 60 && (batting.phases.death.sr ?? 0) >= 170 && (avgPos ?? 0) >= 4.5)) cls.add('Finisher');
    if (!cls.has('Opening batter') && !cls.has('Top-order batter') && !cls.has('Middle-order batter') && role !== 'AR') cls.add(tags.includes('finisher') ? 'Middle-order batter' : 'Top-order batter');
  }
  if (role === 'AR') {
    const batScore = batting ? batting.runs / Math.max(1, batting.innings) : 0; const bowlScore = bowling ? (bowling.wickets / Math.max(1, bowling.innings)) * 25 : 0;
    cls.add(batScore >= bowlScore ? 'Batting all-rounder' : 'Bowling all-rounder');
  }
  if (bowl && ['RF', 'LF', 'RM'].includes(bowl) && (role === 'BOWL' || role === 'AR')) {
    if (bowl !== 'RM') cls.add('Fast bowler');
    const ppShare = bowling ? bowling.phases.powerplay.balls / Math.max(1, bowling.balls) : 0;
    const dShare = bowling ? bowling.phases.death.balls / Math.max(1, bowling.balls) : 0;
    if (tags.includes('swing') || (bowling && bowling.balls >= 240 && ppShare >= 0.45)) cls.add('Swing bowler');
    if (tags.includes('death') || (bowling && bowling.balls >= 240 && dShare >= 0.33 && (bowling.phases.death.econ ?? 99) <= 10)) cls.add('Death-over specialist');
    if (bowl === 'RM' && !cls.size) cls.add('Fast bowler');
  }
  if (bowl === 'LB') cls.add('Leg spinner'); if (bowl === 'OB' && (role === 'BOWL' || role === 'AR')) cls.add('Off spinner');
  if ((bowl === 'SLA' || bowl === 'LWS') && (role === 'BOWL' || role === 'AR' || role === 'BAT')) cls.add('Left-arm spinner');
  if (tags.includes('mystery')) cls.add('Mystery spinner');
  if (bowl === 'LB' && role === 'BAT') cls.delete('Leg spinner');

  const notes: string[] = [];
  if (!a) notes.push('No IPL appearances in Cricsheet data (2008–2026): IPL statistics unavailable.');
  if (!m) notes.push('No curated metadata.');
  if (m && m.role === 'UNKNOWN') notes.push('Playing role not verified.');
  const availability: Player['availability'] = { status: 'available' };
  if (e.name === 'Mustafizur Rahman') { availability.status = 'released'; availability.note = 'Released by KKR on 3 Jan 2026 on BCCI instruction; replaced by Blessing Muzarabani.'; }
  const fields = [m?.country, m?.role !== 'UNKNOWN', m?.bat, bowl || m?.role === 'BAT' || m?.role === 'WK', m?.capped != null, dob, batting || bowling];
  const completeness = Math.round((fields.filter(Boolean).length / fields.length) * 100);
  const sources = ['IPL official retention list / auction records (iplt20.com)', 'Wisden & ESPNcricinfo auction reporting'];
  if (a) sources.push('Cricsheet IPL ball-by-ball data (ODC-BY 1.0)');
  if (m) sources.push('Curated metadata (data/sources/player_meta.psv)');
  if (det) sources.push('Player details (ritesh-ojha/IPL-DATASET, MIT)');

  players.push({
    id, name: e.name, cricsheetName: r.cs, country: m?.country ?? 'Data unavailable', overseas: m ? m.country !== 'India' : false, capped: m?.capped ?? null,
    role, battingHand: m?.bat ?? null, bowlingStyle: bowl, bowlType: typeOfStyle(bowl) as any, classifications: [...cls], tags,
    dob, age, photoUrl: null,
    currentTeam: e.a.status === 'unsold' ? null : e.a.team,
    previousTeams: a ? [...a.teams].filter(t => t !== e.a.team) : [],
    batting, bowling, fielding: a ? { catches: a.catches, stumpings: a.stumpings, runOuts: a.runOuts } : null,
    seasons, last10Innings: a ? a.innings.slice(-10).reverse() : [], last10Spells: a ? a.spells.slice(-10).reverse() : [],
    availability, auction2026: e.a,
    meta: { sources, lastUpdated: lastMatchDate, confidence: a && m && m.role !== 'UNKNOWN' ? 'high' : m && m.role !== 'UNKNOWN' ? 'medium' : 'low', completeness, notes },
  });
}

// Also expose every other player who appeared in IPL 2025 or 2026 (for Custom mode pools), stats only.
const inPool = new Set(players.map(p => p.cricsheetName).filter(Boolean));
let extras = 0;
for (const [id, a] of acc) {
  const names = [...(idToNames.get(id) ?? [])]; const cs = names[0];
  if (!cs || inPool.has(cs)) continue;
  const recent = [...a.seasons.keys()].some(s => s >= 2025); if (!recent) continue;
  const st = styleByCs.get(cs); const det = detailsByShort.get(cs);
  const outs = a.batInn - a.notOuts;
  players.push({
    id: slug(cs) + '-cs', name: det?.longName || cs, cricsheetName: cs, country: 'Data unavailable', overseas: false, capped: null,
    role: 'UNKNOWN', battingHand: st?.bat ?? null, bowlingStyle: st?.bowl ?? null, bowlType: typeOfStyle(st?.bowl ?? null) as any, classifications: [], tags: [],
    dob: null, age: null, photoUrl: null, currentTeam: null, previousTeams: [...a.teams],
    batting: a.batInn ? { matches: a.matches.size, innings: a.batInn, notOuts: a.notOuts, runs: a.runs, balls: a.balls, average: div(a.runs, outs), strikeRate: div(a.runs, a.balls, 100), highest: a.hs, highestNotOut: a.hsNo, hundreds: a.h100, fifties: a.h50, fours: a.f4, sixes: a.f6, ducks: a.ducks, phases: { powerplay: fin(a.bp.powerplay), middle: fin(a.bp.middle), death: fin(a.bp.death) }, vsPace: a.vsPace.balls ? fin(a.vsPace) : null, vsSpin: a.vsSpin.balls ? fin(a.vsSpin) : null } : null,
    bowling: a.bBalls ? { matches: a.matches.size, innings: a.bowlInn, balls: a.bBalls, overs: overs(a.bBalls), runs: a.bRuns, wickets: a.wkts, average: div(a.bRuns, a.wkts), economy: div(a.bRuns, a.bBalls, 6), strikeRate: div(a.bBalls, a.wkts), best: a.best ? `${a.best[0]}/${a.best[1]}` : null, fourW: a.w4, fiveW: a.w5, dots: a.dots, phases: { powerplay: finw(a.wp.powerplay), middle: finw(a.wp.middle), death: finw(a.wp.death) }, vsLeftHand: a.vsL.balls ? finw(a.vsL) : null, vsRightHand: a.vsR.balls ? finw(a.vsR) : null } : null,
    fielding: { catches: a.catches, stumpings: a.stumpings, runOuts: a.runOuts },
    seasons: [...a.seasons.values()].sort((x, y) => y.season - x.season).map(s => ({ ...s, sr: div(s.runs, s.balls, 100), avg: div(s.runs, s.outs), econ: div(s.bowlRuns, s.bowlBalls, 6) })),
    last10Innings: a.innings.slice(-10).reverse(), last10Spells: a.spells.slice(-10).reverse(),
    availability: { status: 'available' }, auction2026: null,
    meta: { sources: ['Cricsheet IPL ball-by-ball data (ODC-BY 1.0)'], lastUpdated: lastMatchDate, confidence: 'low', completeness: 30, notes: ['Not part of the 2026 auction/retention lists. Nationality and role unverified — excluded from Custom pools until metadata is imported.'] },
  });
  extras++;
}

const db: PlayerDatabase = {
  generatedAt: new Date().toISOString(), dataThrough: lastMatchDate,
  sources: [
    { name: 'Cricsheet — IPL ball-by-ball (JSON)', url: 'https://cricsheet.org/downloads/ipl_json.zip', license: 'Open Data Commons Attribution License 1.0', retrieved: '2026-12-18 (via GitHub mirror ritesh-ojha/IPL-DATASET)' },
    { name: 'IPL 2026 retentions', url: 'https://www.iplt20.com/news/article/tata-ipl-2026-player-retentions-announced', retrieved: '2026-12-18' },
    { name: 'IPL 2026 auction summary', url: 'https://www.iplt20.com/auction/2026', retrieved: '2026-12-18' },
    { name: 'Wisden — IPL 2026 auction sold list with underbidders', url: 'https://www.wisden.com/series/ipl-2026/cricket-news/ipl-2026-auction-full-list-of-players-sold-along-with-final-bid-price', retrieved: '2026-12-18' },
    { name: 'The Federal / Outlook — full sold & unsold lists', url: 'https://thefederal.com/sports/cricket/ipl-2026-auction-full-list-of-sold-players-220987', retrieved: '2026-12-18' },
    { name: 'IPL Player Regulations 2025-27', url: 'https://www.iplt20.com/news/article/ipl-governing-council-announces-tata-ipl-player-regulations-2025-27', retrieved: '2026-12-18' },
  ],
  players,
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'players.json'), JSON.stringify(db));

// Auction 2026 package: catalogue (actual order), team seeds, historical results
const catalogue: AuctionCatalogueEntry[] = [
  ...sold.map(s => ({ playerId: slug(s.player), set: s.set, order: +s.order, basePriceLakh: +s.base_lakh, accelerated: /Accelerated|Final/.test(s.set) })),
  ...unsold.map((u, i) => ({ playerId: slug(u.player), set: 'Unsold (order not published)', order: 100 + i, basePriceLakh: +u.base_lakh, accelerated: false })),
];
const auction2026 = {
  season: 2026, date: '2025-12-16', venue: 'Etihad Arena, Abu Dhabi',
  totals: { playersSold: 77, overseasSold: 29, totalSpentLakh: 21545, pursesAvailableLakh: 23755 },
  teams: Object.fromEntries(Object.entries<any>(retentions.teams).map(([t, v]) => [t, { purseLakh: Math.round(v.purseCr * 100), slots: v.slots, overseasSlots: v.overseasSlots, retained: (v.players as string[]).map(p => slug(p.replace(/^\*/, '').replace(/\s*\(T\)$/, ''))) }])),
  catalogue,
  results: sold.map(s => ({ playerId: slug(s.player), team: s.team, priceLakh: +s.price_lakh, underbidder: s.underbidder || null, basePriceLakh: +s.base_lakh })),
  unsold: unsold.map(u => slug(u.player)),
  notes: [
    'Order of lots is approximate within each set (taken from set-by-set reporting); 213 shortlisted players were never called and are not included.',
    'Underbidder = last rival franchise in the bidding war (Wisden). Intermediate bids were not published, so recreation replays opening bid → underbidder → winner.',
    'Mustafizur Rahman (KKR, ₹9.2 Cr) was released on 3 Jan 2026 after the auction on BCCI instruction.',
    'Overseas max-fee rule: Cameron Green (₹25.2 Cr) and Matheesha Pathirana (₹18 Cr) — purse deducted in full; Green receives ₹18 Cr, ₹7.2 Cr to BCCI player welfare.',
  ],
};
fs.writeFileSync(path.join(OUT, 'auction2026.json'), JSON.stringify(auction2026, null, 1));
fs.writeFileSync(path.join(OUT, 'name-resolution-report.txt'), report.join('\n'));
console.log(`matches: ${matches.length} (through ${lastMatchDate}); pool players: ${players.length - extras}; extra recent players: ${extras}`);
console.log(`with IPL stats: ${players.filter(p => p.batting || p.bowling).length}`);

// ---------- league baselines (2024-2026) for valuation par values and match simulation ----------
{
  const out: Record<string, number> = {};
  const ph: Record<string, { balls: number; runs: number; wkts: number; dots: number; ones: number; twos: number; threes: number; fours: number; sixes: number; wides: number; nbs: number }> = {};
  let firstInnTotals: number[] = [];
  for (const m of matches) {
    if (seasonYear(m.info.season) < 2024) continue;
    m.innings?.forEach((inn: any, idx: number) => {
      if (inn.super_over) return; let tot = 0;
      for (const ov of inn.overs ?? []) {
        const p = phaseOf(ov.over); ph[p] ??= { balls: 0, runs: 0, wkts: 0, dots: 0, ones: 0, twos: 0, threes: 0, fours: 0, sixes: 0, wides: 0, nbs: 0 }; const s = ph[p];
        for (const d of ov.deliveries) {
          tot += d.runs.total; s.runs += d.runs.total; const ex = d.extras ?? {};
          if (ex.wides) { s.wides++; continue; } if (ex.noballs) s.nbs++;
          s.balls++; const r = d.runs.batter;
          if (d.wickets?.some((w: any) => !NON_BOWLER_WKTS.has(w.kind) || w.kind === 'run out')) s.wkts++;
          else if (r === 0 && d.runs.total === 0) s.dots++; else if (r === 1) s.ones++; else if (r === 2) s.twos++; else if (r === 3) s.threes++; else if (r === 4) s.fours++; else if (r === 6) s.sixes++;
        }
      }
      if (idx === 0) firstInnTotals.push(tot);
    });
  }
  const league = {
    seasons: '2024-2026', avgFirstInnings: r1(firstInnTotals.reduce((a, b) => a + b, 0) / firstInnTotals.length),
    phases: Object.fromEntries(Object.entries(ph).map(([k, s]) => [k, { runRate: r1((s.runs / s.balls) * 6), wktPerBall: s.wkts / s.balls, dist: { dot: s.dots / s.balls, one: s.ones / s.balls, two: s.twos / s.balls, three: s.threes / s.balls, four: s.fours / s.balls, six: s.sixes / s.balls, wkt: s.wkts / s.balls }, widePerBall: s.wides / s.balls, nbPerBall: s.nbs / s.balls }])),
  };
  fs.writeFileSync(path.join(OUT, 'league.json'), JSON.stringify(league, null, 1));
  console.log('league', JSON.stringify(league));
}

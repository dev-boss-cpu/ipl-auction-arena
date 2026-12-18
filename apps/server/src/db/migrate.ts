/** Applies SQL migrations, then seeds reference data (franchises, AI strategies, players, stats, valuations, retentions, 2026 results). */
import path from 'node:path';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { sql } from 'drizzle-orm';
import { TEAMS, TEAM_CODES } from '@arena/shared';
import * as T from './schema';
import { loadData } from '../data';

const url = process.env.DATABASE_URL; if (!url) { console.error('DATABASE_URL not set'); process.exit(1); }
const pool = new pg.Pool({ connectionString: url }); const db = drizzle(pool);
await migrate(db, { migrationsFolder: path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../drizzle') });
const d = loadData();
await db.transaction(async tx => {
  for (const c of TEAM_CODES) {
    const t = TEAMS[c];
    await tx.insert(T.franchises).values({ code: c, name: t.name, home: t.home, primaryColor: t.primary, secondaryColor: t.secondary }).onConflictDoUpdate({ target: T.franchises.code, set: { name: t.name, home: t.home } });
    await tx.insert(T.aiStrategies).values({ franchise: c, personality: t.personality, identity: t.identity, description: t.description }).onConflictDoUpdate({ target: T.aiStrategies.franchise, set: { personality: t.personality, identity: t.identity } });
  }
  await tx.execute(sql`delete from player_valuations; delete from player_statistics; delete from retained_players; delete from historical_auction_results;`);
  await tx.execute(sql`delete from players where id not in (select player_id from auction_player_pool)`);
  for (const p of d.db.players) {
    await tx.insert(T.players).values({ id: p.id, name: p.name, cricsheetName: p.cricsheetName, country: p.country, overseas: p.overseas, capped: p.capped, role: p.role, battingHand: p.battingHand, bowlingStyle: p.bowlingStyle, classifications: p.classifications, dob: p.dob, photoUrl: p.photoUrl, currentTeam: p.currentTeam, previousTeams: p.previousTeams, availability: p.availability, source: p.meta })
      .onConflictDoUpdate({ target: T.players.id, set: { name: p.name, availability: p.availability, source: p.meta, photoUrl: p.photoUrl, currentTeam: p.currentTeam } });
    const rows = p.seasons.map(s => ({ playerId: p.id, season: s.season, team: s.team, matches: s.matches, runs: s.runs, balls: s.balls, outs: s.outs, wickets: s.wkts, bowlBalls: s.bowlBalls, bowlRuns: s.bowlRuns, detail: null }));
    if (p.batting || p.bowling) rows.push({ playerId: p.id, season: 0, team: null as any, matches: p.batting?.matches ?? p.bowling?.matches ?? 0, runs: p.batting?.runs ?? 0, balls: p.batting?.balls ?? 0, outs: (p.batting ? p.batting.innings - p.batting.notOuts : 0), wickets: p.bowling?.wickets ?? 0, bowlBalls: p.bowling?.balls ?? 0, bowlRuns: p.bowling?.runs ?? 0, detail: { batting: p.batting, bowling: p.bowling, fielding: p.fielding } as any });
    if (rows.length) await tx.insert(T.playerStatistics).values(rows);
    for (const [asOf, v] of [[2026, d.valuationsNow.get(p.id)!], [2025, d.valuations2025.get(p.id)!]] as const)
      await tx.insert(T.playerValuations).values({ playerId: p.id, asOfSeason: asOf, rating: v.rating, estimatedValueLakh: v.estimatedValueLakh, recommendedMaxLakh: v.recommendedMaxLakh, demand: v.demand, popularity: v.popularity, components: v.components });
  }
  for (const [team, t] of Object.entries(d.auction2026.teams)) for (const id of t.retained) await tx.insert(T.retainedPlayers).values({ season: 2026, franchise: team, playerId: id, traded: !!d.players.get(id)?.auction2026?.traded });
  for (const c of d.auction2026.catalogue) {
    const r = d.auction2026.results.find(x => x.playerId === c.playerId);
    await tx.insert(T.historicalAuctionResults).values({ season: 2026, playerId: c.playerId, status: r ? 'sold' : 'unsold', franchise: r?.team ?? null, basePriceLakh: c.basePriceLakh, priceLakh: r?.priceLakh ?? null, underbidder: r?.underbidder ?? null, setName: c.set, lotOrder: c.order });
  }
});
console.log(`migrated + seeded ${d.db.players.length} players`);
await pool.end();

/**
 * Normalized PostgreSQL schema (Drizzle ORM).
 * The auction itself is event-sourced: `auction_events` is the source of truth; `bids`, `purchases`
 * and `squad_members` are written in the same transaction as their events for querying and integrity.
 * Unique constraints make double purchases impossible even if application checks were bypassed.
 */
import { pgTable, serial, text, integer, boolean, timestamp, jsonb, real, primaryKey, uniqueIndex, index, bigint } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: text('id').primaryKey(),                       // guest id (random) or OAuth subject
  displayName: text('display_name').notNull(),
  provider: text('provider').notNull().default('guest'), // guest | google
  tokenHash: text('token_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const franchises = pgTable('franchises', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  home: text('home').notNull(),
  primaryColor: text('primary_color').notNull(),
  secondaryColor: text('secondary_color').notNull(),
});

export const aiStrategies = pgTable('ai_franchise_strategies', {
  franchise: text('franchise').primaryKey().references(() => franchises.code),
  personality: text('personality').notNull(),
  identity: jsonb('identity').notNull(),
  description: text('description').notNull(),
});

export const players = pgTable('players', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  cricsheetName: text('cricsheet_name'),
  country: text('country').notNull(),
  overseas: boolean('overseas').notNull(),
  capped: boolean('capped'),
  role: text('role').notNull(),
  battingHand: text('batting_hand'),
  bowlingStyle: text('bowling_style'),
  classifications: jsonb('classifications').notNull(),
  dob: text('dob'),
  photoUrl: text('photo_url'),
  currentTeam: text('current_team'),
  previousTeams: jsonb('previous_teams').notNull(),
  availability: jsonb('availability').notNull(),
  source: jsonb('source').notNull(),             // sources[], lastUpdated, confidence, completeness, notes
});

export const playerStatistics = pgTable('player_statistics', {
  playerId: text('player_id').references(() => players.id).notNull(),
  season: integer('season').notNull(),           // 0 = career
  team: text('team'),
  matches: integer('matches').notNull(),
  runs: integer('runs').notNull(), balls: integer('balls').notNull(), outs: integer('outs').notNull(),
  wickets: integer('wickets').notNull(), bowlBalls: integer('bowl_balls').notNull(), bowlRuns: integer('bowl_runs').notNull(),
  detail: jsonb('detail'),                       // full batting/bowling/fielding/phase splits for season 0
}, t => [primaryKey({ columns: [t.playerId, t.season] })]);

export const playerValuations = pgTable('player_valuations', {
  playerId: text('player_id').references(() => players.id).notNull(),
  asOfSeason: integer('as_of_season').notNull(),
  rating: integer('rating').notNull(),
  estimatedValueLakh: integer('estimated_value_lakh').notNull(),
  recommendedMaxLakh: integer('recommended_max_lakh').notNull(),
  demand: text('demand').notNull(),
  popularity: integer('popularity').notNull(),
  components: jsonb('components').notNull(),
  computedAt: timestamp('computed_at', { withTimezone: true }).defaultNow().notNull(),
}, t => [primaryKey({ columns: [t.playerId, t.asOfSeason] })]);

export const retainedPlayers = pgTable('retained_players', {
  season: integer('season').notNull(),
  franchise: text('franchise').references(() => franchises.code).notNull(),
  playerId: text('player_id').references(() => players.id).notNull(),
  traded: boolean('traded').notNull().default(false),
}, t => [primaryKey({ columns: [t.season, t.playerId] })]);

export const historicalAuctionResults = pgTable('historical_auction_results', {
  season: integer('season').notNull(),
  playerId: text('player_id').references(() => players.id).notNull(),
  status: text('status').notNull(),              // sold | unsold
  franchise: text('franchise'),
  basePriceLakh: integer('base_price_lakh').notNull(),
  priceLakh: integer('price_lakh'),
  underbidder: text('underbidder'),
  setName: text('set_name'),
  lotOrder: integer('lot_order'),
}, t => [primaryKey({ columns: [t.season, t.playerId] })]);

export const auctionRooms = pgTable('auction_rooms', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  hostId: text('host_id').notNull(),
  mode: text('mode').notNull(),
  season: integer('season').notNull(),
  status: text('status').notNull(),
  config: jsonb('config').notNull(),             // auction configuration
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
});

export const roomParticipants = pgTable('room_participants', {
  roomCode: text('room_code').references(() => auctionRooms.code).notNull(),
  userId: text('user_id').notNull(),
  displayName: text('display_name').notNull(),
  isHost: boolean('is_host').notNull().default(false),
  joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
}, t => [primaryKey({ columns: [t.roomCode, t.userId] })]);

export const franchiseOwnership = pgTable('franchise_ownership', {
  roomCode: text('room_code').references(() => auctionRooms.code).notNull(),
  franchise: text('franchise').references(() => franchises.code).notNull(),
  controller: text('controller').notNull(),      // human | ai
  userId: text('user_id'),
}, t => [primaryKey({ columns: [t.roomCode, t.franchise] }), uniqueIndex('one_team_per_user').on(t.roomCode, t.userId)]);

export const auctionPool = pgTable('auction_player_pool', {
  roomCode: text('room_code').references(() => auctionRooms.code).notNull(),
  seq: integer('seq').notNull(),
  playerId: text('player_id').notNull(),
  setName: text('set_name').notNull(),
  basePriceLakh: integer('base_price_lakh').notNull(),
  round: integer('round').notNull().default(1),
  status: text('status').notNull().default('pending'),
}, t => [primaryKey({ columns: [t.roomCode, t.seq] })]);

export const auctionEvents = pgTable('auction_events', {
  roomCode: text('room_code').references(() => auctionRooms.code).notNull(),
  eventId: integer('event_id').notNull(),
  type: text('type').notNull(),
  at: bigint('at', { mode: 'number' }).notNull(),
  payload: jsonb('payload').notNull(),
}, t => [primaryKey({ columns: [t.roomCode, t.eventId] }), index('events_by_type').on(t.roomCode, t.type)]);

export const bids = pgTable('bids', {
  roomCode: text('room_code').notNull(),
  eventId: integer('event_id').notNull(),
  lotSeq: integer('lot_seq').notNull(),
  franchise: text('franchise').notNull(),
  amountLakh: integer('amount_lakh').notNull(),
  placedBy: text('placed_by').notNull(),         // human | ai | autobid
  userId: text('user_id'),
  at: bigint('at', { mode: 'number' }).notNull(),
}, t => [primaryKey({ columns: [t.roomCode, t.eventId] }), uniqueIndex('one_amount_per_lot').on(t.roomCode, t.lotSeq, t.amountLakh)]);

export const purchasedPlayers = pgTable('purchased_players', {
  roomCode: text('room_code').notNull(),
  playerId: text('player_id').notNull(),
  franchise: text('franchise').notNull(),
  priceLakh: integer('price_lakh').notNull(),
  lotSeq: integer('lot_seq').notNull(),
  winningBidEventId: integer('winning_bid_event_id').notNull(),
  soldEventId: integer('sold_event_id').notNull(),
}, t => [primaryKey({ columns: [t.roomCode, t.playerId] })]);   // a player can be bought once per room

export const squadComposition = pgTable('squad_composition', {
  roomCode: text('room_code').notNull(),
  franchise: text('franchise').notNull(),
  playerId: text('player_id').notNull(),
  acquired: text('acquired').notNull(),          // retained | auction
  priceLakh: integer('price_lakh'),
}, t => [primaryKey({ columns: [t.roomCode, t.playerId] })]);

export const matchSimulations = pgTable('match_simulations', {
  id: serial('id').primaryKey(),
  roomCode: text('room_code').notNull(),
  seed: integer('seed').notNull(),
  matchId: text('match_id').notNull(),
  stage: text('stage').notNull(),
  home: text('home').notNull(), away: text('away').notNull(),
  winner: text('winner'),
  result: jsonb('result').notNull(),
}, t => [uniqueIndex('match_per_run').on(t.roomCode, t.seed, t.matchId)]);

export const tournamentStandings = pgTable('tournament_standings', {
  roomCode: text('room_code').notNull(),
  seed: integer('seed').notNull(),
  franchise: text('franchise').notNull(),
  played: integer('played').notNull(), won: integer('won').notNull(), lost: integer('lost').notNull(),
  points: integer('points').notNull(), nrr: real('nrr').notNull(), position: integer('position').notNull(),
}, t => [primaryKey({ columns: [t.roomCode, t.seed, t.franchise] })]);

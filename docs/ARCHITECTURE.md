# Architecture, database design and implementation plan

## 1. Architecture

```
 Phones / tablets / PCs (browser or installed PWA; Flutter later)
        │  HTTPS (REST: players, meta, history, tournament, admin)
        │  WebSocket (Socket.IO: rooms, bids, live state)
        ▼
 ┌───────────────────────────── apps/server (Node 22, TypeScript) ─────────────────────────────┐
 │ Express REST ─ guest auth (hashed bearer tokens) ─ per-IP + per-socket rate limiting ─ zod  │
 │ Socket.IO gateway ──► RoomRuntime (one per room, authoritative)                             │
 │      command → validate (rules.ts) → event → reduce (auction.ts) → persist → broadcast       │
 │      timers: intro → bidding countdown (resets on each bid) → hammer → next lot              │
 │      AI engine (ai.ts): plan per franchise → assess each lot → pick bidder → explain         │
 │ EventStore: PostgreSQL via Drizzle (prod) │ JSONL files (zero setup) │ memory (tests)       │
 └──────────────────────────────────────────────────────────────────────────────────────────────┘
        ▲
 packages/shared  (pure TS, used by server AND client: rules, valuation, AI, squad analysis, reducer, tournament)
 scripts/ingest-cricsheet.ts  (Cricsheet JSON + official auction records + curated metadata → data/processed)
```

**Why the server is authoritative.** Clients send intents (`bid {seq, amount, basis}`, `pass`, `autobid`). The server checks the lot sequence, whether bidding is open, the expected amount from the official ladder, stale clicks (via `basis`), purse, the minimum-squad reserve, squad size and overseas limit, and franchise ownership, all before emitting an event. Every command for a room runs synchronously on the Node event loop, so two bids can't interleave and a player can't be sold twice. Postgres adds defence in depth: `purchased_players` has the primary key (room, player), `bids` has a unique key (room, lot, amount), and each LOT_SOLD writes its purchase, squad row and event in one transaction.

**Event sourcing.** The room state is a fold over its events (`replay(events)`). That gives:
- full traceability: every purchase points to its winning `BID_PLACED` event id;
- recovery: after a refresh, a disconnect or a server restart, the room is rebuilt from the log, and a lot that was live resumes paused;
- an audit export at `GET /api/rooms/:code/events`.

**Real time.** Socket.IO uses WebSocket with a polling fallback, heartbeats and connection-state recovery. The server broadcasts a compact public state after each change, coalesced per tick, with `serverNow` so clients correct clock offset for the countdown. When a client reconnects it rejoins by token, and returning to the foreground forces a fresh snapshot.

**Fairness.** The AI only reads public information: squads, purses and the pool. It can't see human auto-bid limits or private preferences. During a lot its commentary never shows its private ceiling; the figure appears only after it drops out. Every platform uses the same protocol, and the server applies the same rate limits to touch, mouse and keyboard.

**ORM choice.** The brief preferred Prisma. Prisma's CLI needs native engine binaries downloaded from `binaries.prisma.sh`, which this build environment couldn't reach, so its migrations couldn't be tested. Drizzle ORM is pure TypeScript, typed end to end, supports transactions and generates SQL migrations. Every migration and the Postgres integration test were run against PostgreSQL 16.

## 2. Database design (PostgreSQL)

| Table | Purpose |
|---|---|
| `users` | guest/OAuth identities (`token_hash` only; raw tokens are never stored) |
| `franchises`, `ai_franchise_strategies` | 10 franchises; personality + identity knobs (aggression, youth bias, spin bias, star power, patience) |
| `players` | identity, role, styles, availability, provenance (sources, last updated, confidence, completeness) |
| `player_statistics` | per-season lines + career row (season 0) with full batting/bowling/fielding/phase splits |
| `player_valuations` | rating, estimate, recommended max, demand, components — as of 2025 (recreation) and 2026 (custom) |
| `retained_players` | official 2026 retentions (incl. trade flag) |
| `historical_auction_results` | 2026 sold/unsold, base, price, underbidder, set, lot order |
| `auction_rooms`, `room_participants`, `franchise_ownership` | rooms, configuration (jsonb), who controls what (one team per user) |
| `auction_player_pool` | the room's catalogue (seq, set, base, round, status) |
| `auction_events` | **source of truth** — append-only, (room, event_id) PK |
| `bids` | every bid (who, how: human / AI / auto-bid), unique per (room, lot, amount) |
| `purchased_players` | one row per sale, PK (room, player), traceable to winning bid + sold event |
| `squad_composition` | retained + bought players per room/franchise |
| `match_simulations`, `tournament_standings` | simulated seasons per (room, seed) |

The migration is in `apps/server/drizzle/0000_init.sql`. `npm -w apps/server run db:migrate` applies it and seeds the reference data idempotently.

## 3. Rules engine (2026 season, configurable per season in `rules.ts`)
- 10 franchises; squad 18–25; at most 8 overseas in a squad and 4 in the XI (enforced when selecting the XI); the Impact Player rule is on.
- Bid ladder: ₹5 L steps below ₹1 Cr, ₹10 L from ₹1–2 Cr, ₹20 L from ₹2 Cr. Every published 2026 price above ₹2 Cr is a multiple of ₹20 L (₹25.20 Cr, ₹14.20 Cr, ₹8.60 Cr…), so the ₹25 L step seen at the 2025 mega-auction above ₹5 Cr wasn't used. Jump bids are allowed only along the ladder. Rooms can override the increment.
- **Minimum-squad reserve:** a bid is legal only if the team can still buy enough ₹30 L players to reach 18.
- **Overseas max-fee rule:** the purse is debited the full bid, the player receives at most ₹18 Cr, and the excess goes to BCCI player welfare. Green: ₹25.2 Cr bid, ₹18 Cr to the player, ₹7.2 Cr to welfare. This is announced in the feed.
- The ₹151 Cr 2026 **salary cap** (purse + performance pay + match fees) is stored separately from the auction purse and is never used as purse.
- Custom mode only: an accelerated round for unsold players, then a ₹30 L final call if any team is still under 18.

## 4. Valuation engine (`valuation.ts`)
Components on a 0–100 scale, with configurable weights (default 25/15/15/15/10/10/10 as in the brief): recent IPL (last two seasons, era-adjusted runs-above-par plus wickets and economy value per match, shrunk by sample size), overall IPL, role scarcity (supply of comparable players left in the pool), current form (last 10 innings and spells), age and potential, international (proxy: capped status, labelled because international stats aren't in open data), and team fit (team-specific). Missing components redistribute their weight. Players with no IPL data lean on the base-price signal and their rating is capped. Prices follow a convex curve calibrated loosely on recent mini-auctions, with adjustments for Indian scarcity, all-rounders, death bowlers and keepers, and age. Recreation mode values players **as of the 2025 season**, the information available before the December 2025 auction. Every figure is labelled as an estimate.

## 5. AI franchise engine (`ai.ts`)
1. **Plan** (rebuilt before every lot, so it adapts): quality-weighted holdings per need (opener, top/middle order, finisher, keeper, all-rounder, pace, death, spin) against 25-player targets → need scores; slots, overseas slots and minimum-to-fill; budget per slot.
2. **Assess a lot:** market estimate × purse-pressure inflation (money per open slot) × need fit × personality (aggressive, analytical, conservative, tactical, opportunistic) × identity (star power, youth bias, spin bias) × alternatives still in the pool (patience) × overseas-slot scarcity. That is capped by the budget share, a soft reserve for remaining slots (falling back to the legal minimum when money is tight), what rivals can actually afford (opportunistic and expert AIs), a near-record ceiling and the legal maximum. Seeded noise by difficulty: Easy ±30%, Medium ±12%, Hard ±5%, Expert ±3%. A squad-filling drive late in the auction mirrors how real teams fill 25 slots with cheap depth.
3. **Bid:** among willing AIs one is picked, weighted by interest and headroom. Response delays shorten as a bidding war heats up. When an AI that was bidding stops, it posts its reason ("stopped at ₹8.4 Cr — beyond its valuation; preserving funds for 6 more slots (priority: death-over specialist)").
4. **Recreation:** for each historical lot the real winner's ceiling is the real price and the underbidder's is one step below. The opener is chosen so that the winner places the final bid. Teams that didn't bid in reality stay out, and historically unsold players stay unsold. Humans can outbid history at any point.

## 6. Tournament simulator (`tournament.ts`)
Each ball's outcome distribution (dot, 1, 2, 3, 4, 6, wicket, wide) starts from the real 2024–26 IPL per-phase distribution. It's tilted by the batter's phase skill × their pace/spin split against the bowler's phase skill × pitch factor, plus chase pressure. Other inputs: transparent venue constants, a +2 home bump, a toss model (70% of captains bowl first), and Impact Player swaps. The fixtures follow the IPL 2022+ two-group format (70 matches), then Q1, Eliminator, Q2 and Final, with super overs for ties. A seeded RNG makes every season reproducible. The average first innings in tests is about 190, close to the real 190.5.

## 7. Implementation plan (phases) and status

| Phase | Scope | Status |
|---|---|---|
| 1 Foundation | monorepo, schema, guest auth, rooms, franchise selection | ✅ |
| 2 Cricket data | 2026 dataset, retentions, auction records, stats, valuation | ✅ (see DATA.md for gaps) |
| 3 Auction engine | catalogue/sets, bids, countdown, sold/unsold, purse, squad validation | ✅ |
| 4 AI | 10 strategy profiles, squad analysis, evaluation, adaptive bidding, budgets | ✅ |
| 5 Multiplayer | sync, multiple humans, AI participants, reconnection, host controls | ✅ |
| 6 UI | purple auction hall, franchise dashboards, profiles, history, mobile HUDs | ✅ web/PWA |
| 7 Tournament | ratings, XI selection, match sim, points table | ✅ |
| 8 Testing & deployment | unit/integration/multiplayer tests, deployment docs | ✅ (Docker files not built in this environment) |
| 9 Native apps | Flutter Android/iOS/Windows/macOS on the same backend | ⏭ next — see CROSS_PLATFORM.md |

## Status against the brief

**Mandatory acceptance tests (section 20)**, all automated in `tests/`:
1–4: four socket clients plus six AI teams, one synchronized lot, the same leader seen by everyone. 5: human outbids human. 6: human outbids the AI (the what-if Green lot). 7: AI-vs-AI wars counted in every custom run. 8: needs change after purchases. 9–12: purse, squad size and overseas limits, and no double purchase (in the engine and in the database). 13: restore from the event log; reconnection with a token. 14: sold/unsold recorded. 15: every squad ≥ 18 in custom and mega runs. 16: event-to-squad reconciliation, checked in tests and shown on the results screen. 17: the 2026 recreation reproduces all 77 sales and the official remaining purses. 18: custom mode uses the same database.

**Not done / partial:**
- Native Flutter apps, push notifications and store packaging come in the next phase (the PWA is installable today).
- Google OAuth isn't implemented (guest and room-code login only).
- No international stats, injury feed or licensed photos. They show as unavailable, and an admin can import photos.
- LLM-written strategy explanations aren't used. Explanations are deterministic templates built from the actual decision factors, which keeps them truthful and testable.
- The order of the 79 unsold lots within the real auction wasn't published, so they're queued after the sold lots in recreation. The 213 shortlisted players who were never called aren't included.
- Multiplayer load beyond the four-client test hasn't been stress-tested. A single Node process holds rooms in memory; for horizontal scaling, pin each room to one instance (sticky sessions via the Socket.IO Redis adapter).

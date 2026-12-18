# IPL Auction Arena 2026

A real-time multiplayer IPL auction game. Friends each run a franchise from their own phone, tablet or computer. AI owners with distinct strategies run every other team. One server is authoritative over every bid, purse and squad rule.

- **Real data:** every IPL match from 2008 to the 2026 final (Cricsheet ball-by-ball data, 1,243 matches). Also the official 2026 retention lists and purses, and all 77 sales plus 79 unsold players from the auction of 16 Dec 2025.
- **Mode A, IPL 2026 recreation:** the actual catalogue, base prices, retained squads and ₹237.55 Cr of purses. If no human intervenes, it reproduces all 77 sales exactly: ₹215.45 Cr in total, and every team's remaining purse matches iplt20.com. Outbid history and the auction diverges.
- **Mode B, custom auction:** ratings and valuations built from data through the 2026 final. Mini- or mega-auction, any purse, timer, increment, order and AI difficulty (Easy/Medium/Hard/Expert).
- **AI franchises** plan from their squad, adapt after every purchase, respect budgets and overseas slots, and explain their decisions in the commentary feed.
- **Tournament simulator:** ball-by-ball, calibrated to real 2024–26 IPL scoring. 70 league games, NRR, playoffs, Orange/Purple Caps and Player of the Tournament.
- **Purple auction-hall UI:** LED wall, gold trim, franchise tables, a SOLD stamp, synthesized gavel sounds and haptics. Separate layouts for desktop, landscape phones (touch HUD) and portrait phones. It's an installable PWA with offline player-database browsing.

> An unofficial fan project, not affiliated with the IPL or BCCI. No IPL logos or player photos are bundled; franchises appear as original colour badges and players as generated portraits. An admin can import licensed photo URLs.

---

## Quick start (local, no Docker)

Requires Node 20+ (22 recommended).

```bash
npm install
unzip -q data/raw/ipl_json.zip -d data/raw/cricsheet   # optional: only needed to re-run ingestion
npm run dev:server     # game server on :4000 (stores events as JSONL in ./.arena-data)
npm run dev:web        # web client on :3000
```

Open http://localhost:3000, create a room, and share the 6-character code.

### Play with friends on the same Wi-Fi
Find your computer's LAN IP (for example `192.168.1.20`), then run:
```bash
CORS_ORIGIN='*' npm run dev:server
NEXT_PUBLIC_SERVER_URL=http://192.168.1.20:4000 npm run dev:web
```
Friends open `http://192.168.1.20:3000/join` on their phones. Rotate to landscape for the touch HUD. To play over the internet, deploy as described in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

### With PostgreSQL
```bash
docker compose up --build             # Postgres + server + web, all in one
# or, with your own Postgres:
export DATABASE_URL=postgresql://ipl:ipl@localhost:5432/ipl
npm -w apps/server run db:migrate     # creates tables and seeds players, stats, valuations, retentions, 2026 results
npm run dev:server
```

## Tests

```bash
npm test          # 17 tests: engine, AI, rules, multiplayer over real sockets, PostgreSQL persistence
```
`tests/engine.test.ts` replays the whole 2026 auction and checks every price, team, purse and event trace. It runs complete all-AI auctions at all four difficulties plus a mega-auction, and covers validation, pause/resume, restore from the event log, auto-bid and jump bids. `tests/multiplayer.test.ts` connects four real Socket.IO clients with six AI teams, a human-vs-human bidding war, a simultaneous-bid race, reconnection, host controls, the late-join policy and anti-cheat checks. It also runs a full auction against PostgreSQL and checks the unique-purchase constraint. The Postgres test is skipped if no database is reachable; set `TEST_DATABASE_URL` to point it at one.

## Project layout

```
packages/shared   Pure TypeScript domain logic shared by server and client:
                  rules.ts (season rules, increments, bid validation), valuation.ts (skills + valuation engine),
                  ai.ts (franchise AI), squad.ts (composition, strength analysis, best XI), auction.ts (event-sourced
                  state + reducer), tournament.ts (match + season simulator), teams.ts (franchise identities)
apps/server       Express + Socket.IO; room.ts = authoritative auction engine; store.ts = Postgres/JSONL/memory
                  event stores; db/schema.ts = Drizzle schema; drizzle/ = SQL migrations
apps/web          Next.js 15 + React 19 + Tailwind + Framer Motion + Recharts (PWA)
scripts           ingest-cricsheet.ts (data pipeline), demo-room.ts (generates a finished demo auction)
data/sources      Verified inputs: auction results, unsold list, retentions, curated metadata, name aliases
data/processed    Generated: players.json, auction2026.json, league.json, name-resolution-report.txt
tests             Vitest suites
docs              Architecture & database design, data provenance, deployment, cross-platform roadmap
```

## Controls

- **Touch:** a large BID button. Bids at or above ₹10 Cr, or 40% of your purse, need a hold to confirm. There are jump-bid buttons, Pass, and an auto-bid stepper with an on/off switch. Haptic feedback is on by default.
- **Keyboard (desktop):** Space = bid, Enter = confirm a large bid, Esc = close, Tab = switch panels, M = mute, B = focus the bid console. Rebind them in Settings. Shortcuts never fire while you're typing.

## Status and honest limitations

See [docs/ARCHITECTURE.md § Status](docs/ARCHITECTURE.md#status-against-the-brief) for the full checklist. In short:
- **Native apps:** this release is the web client plus an installable PWA. The Flutter apps for Android, iOS, Windows and macOS are the next phase; the backend is already platform-independent (see [docs/CROSS_PLATFORM.md](docs/CROSS_PLATFORM.md)).
- **Data gaps:** international statistics, injury feeds and photographs aren't in open data, so they show as "Data unavailable" or can be imported by an admin. Batting and bowling styles, roles and nationality come from a curated, reviewable metadata file.
- **Sign-in:** guest login and room codes only. Google OAuth isn't implemented; the server reports it as unconfigured.

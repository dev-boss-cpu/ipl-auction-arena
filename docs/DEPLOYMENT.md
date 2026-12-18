# Deployment

## Option A: Docker Compose (single machine)
```bash
cp .env.example .env          # set ADMIN_TOKEN
docker compose up --build -d  # Postgres :5432, server :4000, web :3000
```
The server container runs the migrations and seed on start, then serves. Change the `NEXT_PUBLIC_SERVER_URL` build arg to your public server URL when exposing it beyond localhost.
*Note: the Dockerfiles weren't built in the authoring environment because Docker Hub wasn't reachable. Every command they run was tested natively.*

## Option B: Managed (Render + Vercel)
1. **Database and server on Render:** create a Blueprint from `render.yaml`. It provisions Postgres and a Docker web service with WebSocket support. Set `CORS_ORIGIN` to your Vercel URL. Health check: `/api/health`.
   Railway or Fly.io work the same way: build `apps/server/Dockerfile`, set `DATABASE_URL`, `CORS_ORIGIN` and `ADMIN_TOKEN`, and expose port 4000.
2. **Web on Vercel:** import the repo and set the root directory to `apps/web`, the install command to `npm install` (run at the repo root), the build command to `npm run build`, and the env var `NEXT_PUBLIC_SERVER_URL=https://<your-render-service>`.
3. Open the Vercel URL, create a room and share the code.

## Operational notes
- Rooms live in the memory of one server process, and events are written to Postgres in order. On restart, unfinished rooms are restored from their event logs, and a live lot comes back paused until the host presses Resume.
- To run several server instances, use sticky sessions plus `@socket.io/redis-adapter`, and route each room to a single instance (by room code hash).
- Rate limits: 600 REST requests per minute per IP, 25 socket messages per second per connection, and roughly 3 bids per second per participant (a token bucket of 6).
- Backups: back up the `auction_events` table; it's the source of truth, and every other table can be rebuilt from it.

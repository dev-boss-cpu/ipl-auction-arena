FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server apps/server
COPY data/processed data/processed
COPY data/sources data/sources
COPY scripts scripts
RUN npm ci --workspace apps/server --include-workspace-root || npm install --workspace apps/server --include-workspace-root
ENV NODE_ENV=production PORT=4000
EXPOSE 4000
# migrate + seed (idempotent), then serve
CMD ["sh", "-c", "if [ -n \"$DATABASE_URL\" ]; then npx tsx apps/server/src/db/migrate.ts; fi && npx tsx apps/server/src/index.ts"]

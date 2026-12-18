FROM node:22-slim AS build
WORKDIR /app
ARG NEXT_PUBLIC_SERVER_URL
ENV NEXT_PUBLIC_SERVER_URL=$NEXT_PUBLIC_SERVER_URL NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm ci --workspace apps/web --include-workspace-root || npm install --workspace apps/web --include-workspace-root
RUN npm -w apps/web run build

FROM node:22-slim
WORKDIR /app
COPY --from=build /app/apps/web/.next/standalone ./
ENV PORT=3000 HOSTNAME=0.0.0.0
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

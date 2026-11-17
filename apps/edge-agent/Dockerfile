# Build context: repository root (npm workspace).
#   docker build -f apps/edge-agent/Dockerfile -t shopdesign/edge-agent .
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/engine/package.json packages/engine/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/edge-agent/package.json apps/edge-agent/
RUN npm ci --workspace @shopdesign/edge-agent --include-workspace-root
COPY apps/edge-agent apps/edge-agent
# Build, and fail here if the bundle can't even start.
RUN npm run test:bundle -w @shopdesign/edge-agent

# Dependencies (mqtt) are bundled: the agent is one file.
FROM node:24-alpine
# openssl: edge-init issues the hub's MQTT certificates with it.
RUN apk add --no-cache openssl
ENV NODE_ENV=production DATA_DIR=/data
WORKDIR /app
COPY --from=build /app/apps/edge-agent/dist/agent.js ./agent.js
# The hub credential lives here; mount a volume so it survives upgrades.
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s --retries=3 CMD ["node", "agent.js", "health"]
CMD ["node", "agent.js"]

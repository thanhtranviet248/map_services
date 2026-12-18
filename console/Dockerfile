# ---------- build web ----------
FROM node:22-alpine AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm install --no-audit --no-fund
COPY web/ ./
RUN npm run build

# ---------- runtime ----------
FROM node:22-alpine
ENV NODE_ENV=production TZ=UTC
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund \
 && mkdir -p vendor \
 && cd /tmp && npm pack maplibre-gl@5 >/dev/null && tar xzf maplibre-gl-*.tgz \
 && cp package/dist/maplibre-gl.js package/dist/maplibre-gl.css /app/vendor/ \
 && rm -rf /tmp/package /tmp/maplibre-gl-*.tgz
COPY server ./server
COPY public ./public
COPY --from=web /web/dist ./web/dist
EXPOSE 4000
USER node
CMD ["node", "server/index.mjs"]

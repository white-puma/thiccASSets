
# The web interface is the same for every processor, so it is built only once.
FROM --platform=$BUILDPLATFORM node:26-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts ./
COPY src ./src
RUN npm run build

# What the server needs to run, for the processor the image is for.
FROM node:26-slim AS packages
WORKDIR /app
COPY package.json package-lock.json ./
# Some packages list build tools as optional companions. The server uses none of them, except for
# the part of sharp that is made for this processor.
RUN npm ci --omit=dev --omit=peer --no-audit --no-fund \
  && mv node_modules/@img /tmp/img \
  && npm ci --omit=dev --omit=optional --omit=peer --no-audit --no-fund \
  && rm -rf node_modules/@img && mv /tmp/img node_modules/@img \
  && cd node_modules/libheif-js && rm -rf libheif libheif-wasm/libheif.* libheif-wasm/*.mjs && cd ../.. \
  && cd node_modules/better-sqlite3 && rm -rf deps src prebuilds/darwin-* prebuilds/win32-* prebuilds/linuxmusl-*

FROM node:26-slim
LABEL org.opencontainers.image.title="ThiccASSets" \
      org.opencontainers.image.description="Self-hosted home asset management. For all the junk in your trunk." \
      org.opencontainers.image.source="https://github.com/white-puma/thiccASSets" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later" \
      net.unraid.docker.icon="https://raw.githubusercontent.com/white-puma/thiccASSets/main/src/web/public/icon-512.png" \
      net.unraid.docker.webui="http://[IP]:[PORT:8080]/"

# The application installs nothing while it runs.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /opt/yarn* \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg \
  && mkdir -p /data && chown 1000:1000 /data

WORKDIR /app
COPY --from=packages /app/node_modules ./node_modules
COPY package.json LICENSE ./
COPY migrations ./migrations
COPY src/server ./src/server
COPY src/shared ./src/shared
COPY docker/healthcheck.ts ./docker/healthcheck.ts
COPY --chmod=755 docker/thiccassets.sh /usr/local/bin/thiccassets
COPY --from=web /app/dist/web ./dist/web

ENV NODE_ENV=production DATA_DIR=/data
EXPOSE 8080
VOLUME /data
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s \
  CMD ["node", "/app/docker/healthcheck.ts"]
ENTRYPOINT ["thiccassets"]

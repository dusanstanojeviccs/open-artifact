FROM node:24-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
# This is the only frontend dependency download step. The final image carries
# the complete locked production tree, including compiler/native dependencies.
RUN npm ci --omit=dev --no-audit --no-fund
COPY scripts ./scripts
COPY web ./web
COPY ui ./ui
RUN node scripts/build.mjs

FROM rust:1.93-bookworm AS backend
WORKDIR /app
# Keep compiler memory bounded on small build hosts; builders can override this.
ARG CARGO_BUILD_JOBS=2
COPY Cargo.toml Cargo.lock ./
COPY src ./src
COPY skills ./skills
COPY ui ./ui
COPY web ./web
# Avoid platform-specific cache mount IDs so this also builds on Railway.
RUN cargo build --release --locked && cp target/release/open-artifact /app/open-artifact \
    && rm -rf target

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates gosu firefox-esr fonts-liberation && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /data && chown node:node /data
# Artifact builds use only Node and the shipped dependency tree. No JavaScript
# package manager or registry-refresh script is available in the running image.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
       /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/pnpm /usr/local/bin/pnpx
WORKDIR /app
COPY --from=frontend /app/node_modules ./node_modules
COPY --from=frontend /app/package.json /app/package-lock.json ./
COPY --from=frontend /app/dist ./dist
COPY --from=frontend /app/scripts/compile.mjs /app/scripts/review-browser.mjs /app/scripts/mcp-stdio.mjs /app/scripts/mcp-auth.mjs /app/scripts/mcp-login.mjs ./scripts/
COPY --from=frontend /app/web ./web
COPY --from=frontend /app/ui ./ui
COPY --from=backend /app/open-artifact /usr/local/bin/open-artifact
COPY skills ./skills
COPY scripts/docker-entrypoint.sh /usr/local/bin/docker-entrypoint
ENV HOME=/home/node ARTIFACT_FIREFOX=/usr/bin/firefox-esr ALLOW_OUTSIDE_REQUESTS=true PORT=3000 DATA_DIR=/data APP_DIR=/app
EXPOSE 3000
ENTRYPOINT ["docker-entrypoint"]
CMD ["open-artifact"]

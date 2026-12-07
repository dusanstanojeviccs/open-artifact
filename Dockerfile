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
COPY Cargo.toml Cargo.lock build.rs ./
COPY src ./src
COPY skills ./skills
COPY ui ./ui
COPY web ./web
# Avoid platform-specific cache mount IDs so this also builds on Railway.
RUN cargo build --release --locked && cp target/release/open-artifact /app/open-artifact \
    && rm -rf target

# Pin and verify the upstream collector for each supported release architecture.
FROM --platform=$BUILDPLATFORM debian:bookworm-slim AS agent
ARG TARGETARCH
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN set -eu; case "$TARGETARCH" in \
      amd64) digest=ac2eb9aecc44f55b6e76c84389a8f4de72fe0da7468b90a4bdad6e0479088807 ;; \
      arm64) digest=a2cf8e64e8c424d671149a77d2fe6b1fe6841caa434342304a0c8cfe55540f08 ;; \
      *) exit 1 ;; esac; \
    name="traceway-otel-agent_v1.0.0_linux_${TARGETARCH}"; \
    curl -fsSL --retry 3 "https://github.com/tracewayapp/traceway-otel-agent/releases/download/v1.0.0/$name.tar.gz" -o /tmp/agent.tgz; \
    echo "$digest  /tmp/agent.tgz" | sha256sum -c -; \
    tar -xzf /tmp/agent.tgz --strip-components=1 -C /tmp "$name/traceway-otel-agent" "$name/LICENSE"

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
COPY --from=agent /tmp/traceway-otel-agent /usr/local/bin/traceway-otel-agent
COPY --from=agent /tmp/LICENSE /usr/share/doc/traceway-otel-agent/LICENSE
COPY docker/agent*.yaml /etc/open-artifact/
COPY scripts/with-otel-agent.mjs /app/scripts/with-otel-agent.mjs
COPY scripts/docker-entrypoint.sh /usr/local/bin/docker-entrypoint
ENV HOME=/home/node ARTIFACT_FIREFOX=/usr/bin/firefox-esr ALLOW_OUTSIDE_REQUESTS=true PORT=3000 DATA_DIR=/data APP_DIR=/app
EXPOSE 3000
ENTRYPOINT ["docker-entrypoint"]
CMD ["open-artifact"]

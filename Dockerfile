# DomusVox Wall with the demo house as a container image (ghcr.io/motom001/domusvox).
# Build: docker build -t domusvox .   Run: docker run -p 8080:8080 domusvox
# The image serves the app and, when set up, talks to Homey and keeps OpenStreetMap
# answers in /data (#47, #209). It holds no house data and no secrets.

# --- Build stage: runs on the build machine's own platform, output is platform-neutral ---
FROM --platform=$BUILDPLATFORM node:26-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/domusvox-demo-house/package.json packages/domusvox-demo-house/
COPY packages/wall/package.json packages/wall/
RUN npm ci --no-audit --no-fund --ignore-scripts
COPY tsconfig.base.json ./
COPY packages/ packages/
COPY registry/npm/ registry/npm/
COPY scripts/build-packages.mjs scripts/
RUN npm run build && node scripts/build-packages.mjs

# --- Runtime stage: Node.js only, no npm dependencies, runs as an unprivileged user ---
FROM node:26-alpine
# The app needs only the node binary: remove npm, npx, Yarn and Corepack, which
# the base image bundles together with their own dependencies (smaller attack surface).
# Security fixes of Alpine packages (OpenSSL, say) arrive before a new base image does.
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
    /usr/local/bin/yarn /usr/local/bin/yarnpkg
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    DOMUSVOX_DATA=/data
WORKDIR /app
COPY --from=build --chown=root:root /src/registry/npm/domusvox/ ./
# The data folder belongs to the app user, so a fresh Docker volume is writable.
RUN mkdir -p /data && chown 1000:1000 /data
# 1000 is the unprivileged user "node" of the official Node.js images.
USER 1000:1000
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]
CMD ["node", "bin/domusvox.js"]

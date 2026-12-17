# DomusVox Wall with the demo house as a container image (ghcr.io/motom001/domusvox).
# Build: docker build -t domusvox .   Run: docker run -p 8080:8080 domusvox
# The image serves the app and, when set up, talks to Homey and Home Assistant and keeps
# OpenStreetMap answers in /data (#47, #12, #209). It holds no house data and no secrets.

# Base images are pinned by digest; Dependabot (docker) moves tag and digest together.

# --- Build stage: runs on the build machine's own platform, output is platform-neutral ---
# The openPlan3D commit inside the image, see the openplan3d stage below.
ARG OPENPLAN3D_COMMIT=1e6837d7f35b093900a9608947e13cb0bf73683a

FROM --platform=$BUILDPLATFORM node:26-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/domusvox-demo-house/package.json packages/domusvox-demo-house/
COPY packages/wall/package.json packages/wall/
COPY packages/hub/package.json packages/hub/
RUN npm ci --no-audit --no-fund --ignore-scripts
COPY tsconfig.base.json ./
COPY version.txt ./
COPY packages/ packages/
COPY registry/npm/ registry/npm/
COPY scripts/build-packages.mjs scripts/
# What Workbench → Versions and packages shows; publish.yml passes them, a build of one's own
# leaves them empty. OPENPLAN3D_COMMIT is the pin below (declared before the first FROM).
ARG DOMUSVOX_RELEASE=""
ARG DOMUSVOX_CHANNEL=""
ARG DOMUSVOX_BUILT=""
ARG OPENPLAN3D_COMMIT
RUN npm run build && node scripts/build-packages.mjs

# --- openPlan3D (#187): the floor plan editor, opened inside DomusVox under /plan/ ---
# A fixed commit of the fork motom001/openplan3d (branch embed-mode, which adds the
# embed mode). Never "the newest": a new commit comes as a pull request the CI checks.
FROM --platform=$BUILDPLATFORM node:26-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS openplan3d
ARG OPENPLAN3D_COMMIT
WORKDIR /src
ADD --keep-git-dir=false https://github.com/motom001/openPlan3D.git#${OPENPLAN3D_COMMIT} ./
# No Firebase, no analytics, served under /plan; then only what its server needs at run time.
RUN NPM_CONFIG_INCLUDE=dev npm ci --no-audit --no-fund --ignore-scripts \
 && npx svelte-kit sync \
 && NODE_ENV=production OPENPLAN3D_BASE_PATH=/plan PUBLIC_ENABLE_ANALYTICS=false PUBLIC_EMBED_ALLOWED_ORIGINS=self npm run build \
 && rm -rf node_modules \
 && npm ci --omit=dev --no-audit --no-fund --ignore-scripts \
 && mkdir /out && cp -r build node_modules package.json LICENSE /out/

# --- Runtime stage: Node.js only, no npm dependencies, runs as an unprivileged user ---
FROM node:26-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f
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
COPY --from=openplan3d --chown=root:root /out/ ./openplan3d/
# bin/domusvox.js starts it on 127.0.0.1 and forwards /plan/ to it.
ENV OPENPLAN3D=/app/openplan3d
# The data folder belongs to the app user, so a fresh Docker volume is writable. A folder
# mounted from the host may belong to anyone: bin/container-start.js starts as root only for a
# moment, takes the folder's owner (startAsDataOwner of @basis-app/server, #830), hands over what
# belongs to root and drops root for good. DomusVox itself never runs as root.
# The key for the secrets in /data (#582) lies apart from it, in /keys/secret.key
# (created on the first start when /keys exists). The backups (#805) go into /backups,
# a volume of their own, never inside /data.
RUN mkdir -p /data /keys /backups && chown 1000:1000 /data /keys /backups
# 1000 is the unprivileged user "node" of the official Node.js images; no USER here, the start
# file switches to it (or to the owner of /data).
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]
CMD ["node", "bin/container-start.js"]

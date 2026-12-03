FROM node:22.23.4-bookworm-slim

# Chromium runtime libs (Puppeteer: slides, motion decks), ffmpeg (Motion Deck video/voiceover),
# curl (healthcheck), build tools (only used if better-sqlite3 has no prebuilt binary for the platform).
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl ffmpeg fonts-liberation libasound2 libatk-bridge2.0-0 libatk1.0-0 \
    libcups2 libdrm2 libgbm1 libnspr4 libnss3 libpangocairo-1.0-0 libxcomposite1 \
    libxdamage1 libxfixes3 libxkbcommon0 libxrandr2 unzip wget xdg-utils \
    python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

RUN corepack enable && corepack prepare pnpm@10.20.0 --activate

# Chromium is downloaded here at install time and must be readable by the non-root runtime user.
ENV PUPPETEER_CACHE_DIR=/opt/puppeteer

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

# Run as a normal user. /app/data is the ONLY place Pix60 writes: database, encryption key, jobs, brand files.
RUN useradd --uid 10001 --create-home --shell /usr/sbin/nologin pix60 \
  && mkdir -p /app/data \
  && chown -R pix60:pix60 /app/data /app/.next /home/pix60 \
  && chmod -R a+rX /opt/puppeteer
USER pix60

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
EXPOSE 3000
VOLUME /app/data

HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1

# Start Next directly: `pnpm start` would make corepack download pnpm again at runtime (the non-root user
# has no corepack cache), which crash-loops when the container has no internet.
CMD ["node", "node_modules/next/dist/bin/next", "start"]

# Where can I run Pix60?

Pix60 is a one-person tool: you, your Instagram and your LinkedIn. It keeps its data in one folder (`data/`), renders slides with a real Chromium browser, makes video with ffmpeg and runs a scheduler. That decides where it can live.

| Where | Works? | Guide |
|---|---|---|
| Your own computer, Docker | Yes | [local.md](local.md) |
| Your own computer, no Docker | Yes | [local.md](local.md#no-docker) |
| **Coolify** | Yes | [coolify.md](coolify.md) |
| **AWS** Lightsail or EC2 | Yes | [aws.md](aws.md) |
| Any VPS or host that runs Docker with a persistent disk (Hetzner, DigitalOcean, Railway, Fly, Render...) | Yes | Use the image and the settings below |
| AWS ECS/Fargate with EFS | Not recommended | SQLite on a network file system (EFS/NFS) can corrupt. Use EC2 or Lightsail, where the disk is local. |
| **Vercel**, Netlify, Cloudflare Pages, AWS Lambda | **No** | See below |

## Why not Vercel?

Serverless hosts run your code in short-lived functions. Pix60 needs the opposite:

| Pix60 needs | Serverless gives |
|---|---|
| A disk that keeps files: database, encryption key, every job's slides | A read-only, throw-away file system |
| A scheduler and a pipeline that waits at gates for hours | No long-running process; functions time out |
| Chromium to draw slide PNGs | Not available at this size |
| ffmpeg for Motion Deck and reels | Not available |

Making it work there means rewriting storage, the scheduler and rendering. That is a different app, so it is not supported. One idea that does work: keep Pix60 on a server and put only your public blog or website on Vercel.

## What every server install needs

| Need | Why |
|---|---|
| **2 GB RAM or more** | Chromium renders the slides. 1 GB tends to get killed mid-render. Add swap if you must. |
| **A disk that survives restarts**, mounted at `/app/data` | Everything lives there. |
| **One instance only** | SQLite and files cannot be shared between two copies. |
| **HTTPS and a domain** | Meta and LinkedIn only accept HTTPS redirect addresses for the Connect buttons. |
| `PIX60_PUBLIC=1` | Tells Pix60 it is reachable from outside. Every compose file here already sets it. |

The image is `ghcr.io/shuvgenai/pix60:latest`. It exists once a version tag such as `v1.0.0` has been pushed to GitHub. Until then, build it yourself with `docker build -t pix60:local .` and run it with `PIX60_IMAGE=pix60:local`.

## First run: claim your install

A server with no admin password would let the first visitor take over your Instagram and LinkedIn connections. So a public Pix60 with no password **locks itself**: every page and API call is blocked except `/setup` and `/api/health`.

You claim it in one of two ways:

1. **Password in the environment.** Set `PIX60_ADMIN_PASSWORD` (8 to 200 characters) before the first start. It is stored hashed. It is only read while no password exists, so changing it later does not override a password set in Settings.
2. **One-time token.** Leave `PIX60_ADMIN_PASSWORD` out. On boot the server prints a token in its log (and saves it to `data/.setup-token`). Open `https://your-domain/setup`, paste the token and choose a password. The token is then deleted.

Reading the token: `docker logs pix60`, or `docker exec pix60 cat /app/data/.setup-token`.

LAN addresses such as `192.168.1.20` count as "the network", not "this computer", so a Pix60 opened that way is locked too until it has a password. Only `localhost`, `*.localhost`, `127.x` and `pix60` are open by default, and only when no reverse proxy is in front and `PIX60_PUBLIC` is not set.

## Settings

| Variable | Needed? | What it does |
|---|---|---|
| `PIX60_PUBLIC` | Yes on any server | `1` = reachable from outside, so lock until a password exists. |
| `PIX60_ADMIN_PASSWORD` | No | Seeds the admin password on first start. |
| `PIX60_DOMAIN` | Only in `docker-compose.server.yml` | The domain Caddy gets a certificate for. |
| `PIX60_IMAGE` | No | Use another image, for example `pix60:local`. |

There is no `.env` for API keys. Paste them in **Settings** after you sign in. They are stored encrypted in `data/pix60.db`.

## After it is running

1. Open `https://your-domain/dashboard/settings`. Paste the Anthropic key and click **Test**. Add the Cloudinary keys (Instagram only accepts public image links).
2. In **Settings**, set **Public site URL** to `https://your-domain`. The blog uses it for links and the sitemap.
3. Add these redirect addresses in the developer apps, then use **Connect** in Pix60:
   - Instagram (Meta app): `https://your-domain/api/connect/instagram/callback`
   - LinkedIn: `https://your-domain/api/connect/linkedin/callback`
4. Set up [backups](backup.md). Do it now, not after the first loss.

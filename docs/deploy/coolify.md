# Deploy on Coolify

Coolify v4 builds Pix60 from the repo's Dockerfile and puts HTTPS in front. Pix60 uses SQLite, so there is **no database to create**.

You need: a Coolify server with **2 GB RAM or more** (the build is heavier; add swap if it is killed), a domain whose DNS points at that server, and the repo on GitHub (`shuvgenai/pix60`; for a private repo give Coolify a deploy key or the GitHub App).

## Option A: build from the repo (works today)

1. **Projects** -> your project -> **+ New** -> **Public/Private Repository**. Pick `shuvgenai/pix60` and the branch you deploy.
2. **Build Pack: Docker Compose**. Set **Docker Compose Location** to `/docker-compose.coolify.yml`.
3. Open the **pix60** service and set its **Domain** to `https://pix60.example.com:3000`. The `:3000` is the port inside the container.
4. **Environment Variables**: add `PIX60_ADMIN_PASSWORD` with a long password. Or skip it and use the setup token in step 6.
5. **Deploy**. The first build takes several minutes.
6. Open `https://pix60.example.com`.
   - You set a password: you land on `/login`. Sign in.
   - You did not: you land on `/setup`. Get the token from the app's **Logs** tab (line "open /setup and enter this one-time token"), paste it and choose a password.
7. Continue with [After it is running](README.md#after-it-is-running).

## Option B: ready-made image (after a version tag is published)

1. **+ New** -> **Docker Image**: `ghcr.io/shuvgenai/pix60`, tag `latest`.
2. Port `3000`. Domain `https://pix60.example.com`.
3. **Persistent Storage**: add a volume mounted at `/app/data`.
4. **Environment Variables**: `PIX60_PUBLIC=1`, and optionally `PIX60_ADMIN_PASSWORD`.
5. Deploy.

## Update

Option A: **Redeploy** (pulls the new commit and rebuilds). Option B: **Redeploy** after pushing a new tag. Your `/app/data` volume is kept.

## Problems

| Symptom | Cause | Fix |
|---|---|---|
| The `sslip.io` address works, your domain does not | Domain not attached | Put `https://pix60.example.com:3000` in the service's **Domain** field, Save, Redeploy. |
| Build killed or "out of memory" | Server too small | Add swap, or build on a bigger server. |
| Everything redirects to `/setup` | No admin password yet (expected) | Use the token from the logs, or set `PIX60_ADMIN_PASSWORD` and redeploy. |
| Slides fail to render | Chromium short of memory | Use 2 GB or more. The compose file already gives the container 1 GB shared memory. |
| Connect to Instagram/LinkedIn rejected | Redirect address not registered | Add `https://pix60.example.com/api/connect/<instagram or linkedin>/callback` in the developer app. |

Back up the volume: see [backup.md](backup.md).

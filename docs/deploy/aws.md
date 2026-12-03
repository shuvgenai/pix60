# Deploy on AWS

Use **Lightsail** (simplest) or a plain **EC2** instance. Both give you a normal Linux server with a local disk, which is what SQLite needs. Avoid ECS/Fargate with EFS: SQLite on a network file system can corrupt.

Pix60 + Caddy (automatic HTTPS) run from one file, `docker-compose.server.yml`.

## 1. Create the server

- **Lightsail:** Create instance -> Linux/Unix -> OS only -> Ubuntu 24.04 -> a plan with **2 GB RAM or more**.
- **EC2:** Ubuntu 24.04, `t3.small` (2 GB) or larger, 20 GB disk.

Give it a fixed address: a Lightsail **static IP** or an EC2 **Elastic IP**.

## 2. Open the right ports

Firewall (Lightsail) or security group (EC2): allow **22** (SSH, ideally only from your IP), **80** and **443**. Do **not** open 3000.

## 3. Point your domain at it

Create a DNS **A record**: `pix60.example.com` -> the static/Elastic IP. Wait until `ping pix60.example.com` shows that IP.

## 4. Install Docker and get the files

SSH in, then:

```sh
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # log out and back in once
mkdir pix60 && cd pix60
```

Copy `docker-compose.server.yml` from the repo into this folder (from GitHub, or with `scp` from your computer).

Create `.env` in the same folder:

```sh
PIX60_DOMAIN=pix60.example.com
PIX60_ADMIN_PASSWORD=choose-a-long-password
```

Leave out the password line if you prefer the one-time setup token.

## 5. Start

If the `ghcr.io/shuvgenai/pix60` image is published:

```sh
docker compose -f docker-compose.server.yml up -d
```

If it is not published yet, build it on the server first (needs the repo cloned next to it, 2 GB RAM plus swap):

```sh
git clone https://github.com/shuvgenai/pix60.git src && docker build -t pix60:local src
PIX60_IMAGE=pix60:local docker compose -f docker-compose.server.yml up -d
```

(Put `PIX60_IMAGE=pix60:local` in `.env` so later restarts keep using it.)

Caddy requests the HTTPS certificate on its own after the first start. Give it a minute.

## 6. Sign in

Open `https://pix60.example.com`.

- With `PIX60_ADMIN_PASSWORD`: sign in on `/login`.
- Without: you land on `/setup`. Read the token with `docker logs pix60`, paste it and choose a password.

Then continue with [After it is running](README.md#after-it-is-running) and set up [backups](backup.md). On AWS you can also snapshot the disk (Lightsail snapshots, EBS snapshots) as a second layer.

## Update

```sh
docker compose -f docker-compose.server.yml pull
docker compose -f docker-compose.server.yml up -d
```

Your data is in the `pix60-data` volume and survives updates.

## Problems

| Symptom | Cause | Fix |
|---|---|---|
| Browser says certificate error or can't connect | DNS not pointing at the server yet, or port 80/443 closed | Fix the A record / firewall, then `docker restart pix60-caddy`. Check `docker logs pix60-caddy`. |
| `PIX60_DOMAIN` error on start | `.env` missing or not in the same folder | Create it next to the compose file. |
| Container keeps restarting, "Killed" | Out of memory | Use 2 GB or more, or add swap: `sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile`. |
| Lost the setup token | Not copied in time | `docker exec pix60 cat /app/data/.setup-token` |
| Forgot the password | | See [backup.md](backup.md#lost-the-admin-password). |

# Run Pix60 on your own computer

Local is the default and the safest: only your computer can open it, so no password is required. If you later want it reachable from other devices, read [the server rules](README.md#first-run-claim-your-install) first.

## With Docker

Windows, in PowerShell:

```powershell
irm https://pix60.com/install.ps1 | iex
```

Mac or Linux:

```sh
curl -fsSL https://pix60.com/install.sh | sh
```

Your browser opens `http://pix60.localhost/dashboard/settings`. Paste your Anthropic key and click **Test**.

Day to day: `pix60.ps1` (Windows) or `pix60.sh` (Mac/Linux) in `~/.pix60` can open, stop and show logs. Run the installer line again to update; your data is kept.

Reachable from other computers on your network (phone, laptop): add `--public` (Mac/Linux) or `-Public` (Windows). The installer then sets `PIX60_PUBLIC=1`, and Pix60 stays locked until you create the admin password at `/setup` (token from `docker logs pix60`).

## No Docker

You need Node.js 22 or newer. Chromium and ffmpeg are installed for you.

```powershell
irm https://pix60.com/install-native.ps1 | iex
```

```sh
curl -fsSL https://pix60.com/install-native.sh | sh
```

Then use the `pix60` command: `pix60 start`, `pix60 stop`, `pix60 status`, `pix60 open`, `pix60 logs`, `pix60 autostart on`. Open `http://pix60:3000` (or `http://localhost:3000`).

## From source

```sh
git clone https://github.com/shuvgenai/pix60.git
cd pix60
pnpm install
pnpm dev
```

Use `pnpm`, not `npx next dev`. Open `http://localhost:3000`.

## Your data

All of it is in the `data/` folder (Docker volume `pix60-data`). See [backup.md](backup.md).

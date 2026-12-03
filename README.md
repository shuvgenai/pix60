<div align="center">

# 🟣 Pix60

### Your own AI content studio. Free and open source.

**Carousels, reels, motion decks and blog posts. Ten AI agents do the work. You approve every step.**

<br/>

![Price: free](https://img.shields.io/badge/price-FREE-22C55E?style=for-the-badge)
![License: MIT](https://img.shields.io/badge/license-MIT-22C55E?style=for-the-badge)
![Status](https://img.shields.io/badge/status-pre--release-F59E0B?style=for-the-badge)
![PRs welcome](https://img.shields.io/badge/PRs-welcome-8B5CF6?style=for-the-badge)

![Next.js](https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-bundled-0F80CC?style=flat-square&logo=sqlite&logoColor=white)
![Claude](https://img.shields.io/badge/Claude-powered-D97757?style=flat-square&logo=anthropic&logoColor=white)

[**Free forever**](#-free-and-mit-licensed) · [**Quick start**](#-quick-start) · [**How it works**](#-how-it-works) · [**Settings**](#-settings-and-api-keys) · [**Hosting**](#-host-it-on-a-server) · [**Contribute**](#-contribute)

</div>

---

## 💚 Free and MIT licensed

Pix60 is **100% free**. There is no paid tier, no subscription, no account and no locked feature. This repository is the whole app.

| ✅ You may | 📄 You must | ⚠️ Know this |
|---|---|---|
| Use it for yourself, your clients or your company | Keep the copyright and license notice in copies | It comes **as is**, with no warranty |
| Change it however you like | | AI and publishing services bill you directly through **your own** API keys |
| Share it, sell it, or build a product on it | | Those services have their own terms |

Full text: [**MIT License**](LICENSE).

---

## ✨ What is Pix60?

A **single-user, self-hosted** app that turns an idea into finished social content. It researches topics, writes the copy, designs the slides, checks quality and publishes. It pauses for your approval along the way.

It runs on **your** computer or **your** server. No database to install and no `.env` file to edit: you paste API keys into a Settings page and they are stored encrypted.

> [!NOTE]
> *Pix60* is the app and appears only in the dashboard. Your slides and captions carry **your** brand (name, handle, logo, colors, fonts), taken from your profile.

---

## 🎬 What you can make

| | Format | What you get |
|---|---|---|
| 🖼️ | **Carousel** | Instagram-ready slide decks (1080×1350) with hook, call to action, caption and hashtags |
| 🎞️ | **Reel** | Mixed image and video decks with editable slots and AI video clips |
| 🎥 | **Motion Deck** | Animated deck rendered to video, with optional AI voiceover |
| ✍️ | **Blog** | Researched, SEO-checked posts with a public page, title image, view stats, claps and a Listen player |

---

## 🚀 Quick start

You need **Git** and **[Node.js](https://nodejs.org) 22 or newer** (on the Node 24 line, 24.22.1 or newer). [pnpm](https://pnpm.io/installation) is recommended. ffmpeg for video comes with the packages.

```bash
git clone https://github.com/shuvgenai/pix60.git
cd pix60
node bin/pix60.mjs install     # installs, builds, adds the `pix60` command
pix60 start                    # → http://pix60:3000
```

Open the address and you land **straight on the dashboard**. Then:

1. Open **Settings**, paste your Anthropic key, click **Test**. It is the only required key.
2. Open **Profile** and enter your brand.
3. Go to **Create**, type a brief, pick a format.

`pix60 install` asks **once** for administrator permission to add `127.0.0.1 pix60` to your hosts file. If you say no, use `http://localhost:3000`.

| Command | What it does |
|---|---|
| `pix60 start` / `stop` | Start in the background on port 3000 (restarts itself after a crash) / stop |
| `pix60 status` | Is it running, and where? |
| `pix60 open` / `logs` | Open in the browser / show recent log lines |
| `pix60 autostart on` / `off` | Start when you log in |
| `pix60 dev` | Developer mode with hot reload |

Use `pix60 start --port 3001` if port 3000 is taken.

> [!IMPORTANT]
> **Pre-release.** Run from source as shown above. One-line installers and a ready-made Docker image are not available yet.

---

## 🧠 How it works

Ten agents run in order. The pipeline **pauses at four gates** and waits for you.

```mermaid
flowchart LR
    S([⏰ Schedule]) --> R[🔎 Research] --> T[📈 Trending Topics]
    T --> G1{{🚦 Gate 1<br/>pick a topic}}
    G1 --> A[🧰 Asset Builder] --> C[📝 Content] --> B[🧵 Binder]
    B --> G2{{🚦 Gate 2<br/>approve copy}}
    G2 --> D[🎨 Slide Design] --> G3{{🚦 Gate 3<br/>approve slides}}
    G3 --> CA[💬 Caption] --> Q[✅ QA] --> G4{{🚦 Gate 4<br/>final OK}}
    G4 --> P([🚀 Publisher])
```

| # | Agent | Job | Powered by |
|---|---|---|---|
| 1 | ⏰ Schedule | Runs daily or on demand | node-cron |
| 2 | 🔎 Research | Gathers recent launches and signals | Perplexity (sample data without a key) |
| 3 | 📈 Trending Topics | Ranks three candidate topics | Claude |
| 4 | 🧰 Asset Builder | Collects logos, images and sources | Google Search (optional) |
| 5 | 📝 Content | Writes the hook and per-slide copy | Claude |
| 6 | 🧵 Binder | Assembles the deck | plain code |
| 7 | 🎨 Slide Design | Renders slides in your brand | Puppeteer |
| 8 | 💬 Caption | Writes caption and hashtags | Claude |
| 9 | ✅ QA | Checks brand rules, length and completeness | Claude and code checks |
| 10 | 🚀 Publisher | Posts to Instagram or LinkedIn | Meta and LinkedIn APIs |

Edit each agent's Soul, Tools, Identity and Rules in the **Agent Studio**. No code needed.

**Safety checks run before every publish.** API keys and tokens found in a post block it. Email addresses and phone numbers need your confirmation. The checks do not read screenshots, video clips or audio, so still read your post.

---

## 🔑 Settings and API keys

Keys are saved encrypted (AES-256-GCM) in your local database and only ever shown masked.

| Key | Needed for | Required? |
|---|---|---|
| Anthropic (Claude) | Topics, content, captions, QA, blog | ✅ **Yes** |
| OpenAI | Slide images and blog title images | optional |
| Perplexity | Live research | optional |
| ElevenLabs key and voice ID | Motion Deck voiceover | optional |
| Seedance | AI video clips for Reels | optional |
| Cloudinary (3 values) | Image hosting for Instagram | for Instagram |
| Instagram token and user ID, app ID and secret | Publishing and Connect Instagram | for Instagram |
| LinkedIn client ID and secret, or token | Publishing and Connect LinkedIn | for LinkedIn |
| Google Custom Search, GitHub, Product Hunt | Extra topic and image sources | optional |
| Public site URL | Blog links and sitemap | for the blog |

---

## 🌍 Host it on a server

Use a server with **2 GB RAM or more**, a persistent disk and HTTPS. Guides are in [**docs/deploy**](docs/deploy/README.md), including [Coolify](docs/deploy/coolify.md) (build from this repo with `docker-compose.coolify.yml`) and [AWS](docs/deploy/aws.md). Serverless hosts such as Vercel are not supported.

> [!WARNING]
> A server install with no admin password **locks itself** until you claim it at `/setup` with the one-time token from the server log, or set `PIX60_ADMIN_PASSWORD`.

---

## 🔒 Security

| Protection | Details |
|---|---|
| 🏠 Local by default | Meant for your own computer unless you choose to host it |
| 🔐 Encrypted keys | The encryption key is created on first run in `data/.secret` (never commit it) |
| 🔑 Admin password | Optional locally. Scrypt hash, signed sessions, rate-limited login |
| 🛡️ Cross-site guard | Writes from other websites are rejected |
| 🚧 Path safety | File routes are confined to their folder |

Found a vulnerability? Report it privately to the repository owner, not in a public issue.

---

## 💾 Your data

Everything lives in one folder, `data/`:

```text
data/
├── pix60.db     SQLite: blog, analytics, connections, encrypted keys
├── .secret      encryption key (back it up together with the database)
├── profile/     your brand and logo
├── jobs/        every run: topic, content, caption, slides
└── agents/      your agent instructions
```

To back up, stop Pix60 and copy the whole folder, including hidden files.

---

## 🩺 Troubleshooting

| Problem | Fix |
|---|---|
| `http://pix60:3000` does not open | Run `pix60 install` again and accept the administrator prompt, or use `http://localhost:3000` |
| Port 3000 is already used | Close the other program, or run `pix60 start --port 3001` |
| A key shows "re-enter" | The encryption key changed or was lost. Paste that key again |
| Publishing says a key is missing | Open Settings, Publishing. Instagram also needs Cloudinary |
| Connect Instagram or LinkedIn is rejected | Use a public HTTPS address and register `https://<your-domain>/api/connect/<instagram or linkedin>/callback` in the developer app, or use a manual token |

---

## 🤝 Contribute

Developers are warmly invited. Bug fixes, features, docs and testing all help.

1. Read [**CONTRIBUTING.md**](CONTRIBUTING.md).
2. Pick or open an [**issue**](https://github.com/shuvgenai/pix60/issues).
3. Fork, branch from `selfhost`, open a pull request.

**Stack:** Next.js 15 · React 19 · TypeScript · Tailwind CSS · SQLite with Drizzle · Puppeteer · ffmpeg

```text
src/app/          dashboard, public blog, API routes
src/lib/agents/   the pipeline agents
src/lib/          orchestrator, slide renderer, key store, database
bin/              the pix60 command
```

### Roadmap

- [ ] Ready-made Docker image
- [ ] One-line installers for Windows, Mac and Linux
- [ ] `npx pix60`
- [ ] Verified arm64 (Apple Silicon) image

---

## 📄 License

Pix60 is **free and open source** under the [**MIT License**](LICENSE).
Copyright © 2026 Shuv Chowdhury.

<div align="center">

**If Pix60 helps you, give it a ⭐ and tell a friend.**

</div>

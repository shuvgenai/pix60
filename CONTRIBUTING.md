# Contributing to Pix60

Developers are welcome. Bug fixes, features, docs and testing all help.

## Find something to do

- Browse [issues](https://github.com/shuvgenai/pix60/issues), or open one for a bug or an idea.
- For a large change, open an issue first so we can agree on the approach.

## Set up

You need Node.js 22 or newer (on the Node 24 line, 24.22.1 or newer) and pnpm.

```bash
git clone -b selfhost https://github.com/shuvgenai/pix60.git
cd pix60
pnpm install
pnpm dev          # use this, not `npx next dev`
```

No `.env` file is needed. Paste API keys in the Settings page.

## Before you open a pull request

```bash
node --test "src/lib/**/*.test.mjs" "scripts/cli/*.test.mjs" "scripts/evals/*.test.mjs"
pnpm exec tsc --noEmit
```

- Fork the repository and branch from `selfhost`. Open the pull request into `selfhost`.
- Keep one topic per pull request and say how you checked it.
- Read API keys through `src/lib/keys`, never `process.env`.
- Never commit anything from `data/`, API keys or tokens.
- The word "Pix60" must never appear on a published slide or in a caption.
- Modules covered by `node --test` import siblings with an explicit `.ts` extension.

## Security

Report a vulnerability privately to the repository owner, not in a public issue.

## License

By contributing you agree that your work is released under the [MIT License](LICENSE).

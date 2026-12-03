#!/usr/bin/env node
// The `pix60` command:  pix60 install | start | stop | status | open | logs | dev | autostart on|off
// Pure helpers live in scripts/cli/lib.mjs (tested). This file does the I/O.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  hostsHasPix60, addHostsEntry, nextBackoffMs, shouldResetBackoff, parseArgs, appUrl,
  launchdPlist, systemdUnit, windowsStartupCmd, prependPath,
} from '../scripts/cli/lib.mjs'
import { createRequire } from 'node:module'

const SCRIPT = fileURLToPath(import.meta.url)
const ROOT = path.resolve(path.dirname(SCRIPT), '..')
const DATA = path.join(ROOT, 'data')
const PID_FILE = path.join(DATA, '.pix60.pid')
const LOG_FILE = path.join(DATA, 'pix60.log')
const NEXT_BIN = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next')
const HOSTS_FILE = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'drivers', 'etc', 'hosts') : '/etc/hosts'
const DEFAULT_PORT = 3000

// Folders of the bundled ffmpeg / ffprobe (npm packages), so Motion Deck video works with nothing else installed.
// The server code runs plain `ffmpeg` / `ffprobe`; putting these folders first on PATH is all it needs.
function toolDirs() {
  const req = createRequire(path.join(ROOT, 'package.json'))
  const dirs = []
  for (const load of [() => req('ffmpeg-static'), () => req('ffprobe-static').path]) {
    try { const p = load(); if (p && fs.existsSync(p)) dirs.push(path.dirname(p)) } catch { /* package not installed: fall back to system tools */ }
  }
  return dirs
}

const { cmd, flags, arg } = parseArgs(process.argv.slice(2))
const port = Number(flags.port ?? DEFAULT_PORT)

const say = (m = '') => console.log(m)
const fail = (m) => { console.error(`\n✖ ${m}\n`); process.exit(1) }

function run(command, args, opts = {}) {
  // pnpm/npm are .cmd shims on Windows and need a shell; node itself must NOT go through one
  // (its path can contain spaces, e.g. C:\Program Files\nodejs\node.exe).
  const needsShell = process.platform === 'win32' && command !== process.execPath
  const r = spawnSync(command, args, { stdio: 'inherit', cwd: ROOT, shell: needsShell, ...opts })
  return r.status === 0
}
const have = (bin) => spawnSync(bin, ['--version'], { stdio: 'ignore', shell: process.platform === 'win32' }).status === 0

function ask(question) {
  if (flags.yes) return Promise.resolve(true)
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise((resolve) => rl.question(`${question} (y/n) `, (a) => { rl.close(); resolve(/^y/i.test(a.trim())) }))
}

const readHosts = () => { try { return fs.readFileSync(HOSTS_FILE, 'utf8') } catch { return '' } }
const hostsOk = () => hostsHasPix60(readHosts())

async function healthy(p = port) {
  try { return (await fetch(`http://127.0.0.1:${p}/api/health`, { signal: AbortSignal.timeout(2000) })).ok } catch { return false }
}

const readPid = () => { try { return Number(fs.readFileSync(PID_FILE, 'utf8').trim()) || null } catch { return null } }
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }

function killTree(pid) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
  else { try { process.kill(-pid, 'SIGTERM') } catch { try { process.kill(pid, 'SIGTERM') } catch { /* gone */ } } }
}

function isBuilt() { return fs.existsSync(path.join(ROOT, '.next', 'BUILD_ID')) }

function build() {
  say('Building Pix60 (first time takes a few minutes)...')
  if (!run(process.execPath, [NEXT_BIN, 'build'])) fail('The build failed. Scroll up for the error.')
}

// ── hosts entry ──────────────────────────────────────────────────────────────

async function ensureHosts() {
  if (hostsOk()) return true
  say('\nTo open Pix60 at http://pix60:3000 your computer needs one line in its hosts file:')
  say('   127.0.0.1 pix60')
  if (!(await ask('Add it now? (asks for administrator permission)'))) return false
  try {
    fs.writeFileSync(HOSTS_FILE, addHostsEntry(readHosts()))
  } catch {
    if (process.platform === 'win32') {
      const inner = `Add-Content -Path "${HOSTS_FILE}" -Value "127.0.0.1 pix60"`
      const encoded = Buffer.from(inner, 'utf16le').toString('base64')
      spawnSync('powershell', ['-NoProfile', '-Command', `Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile','-EncodedCommand','${encoded}'`], { stdio: 'inherit' })
    } else {
      spawnSync('sudo', ['sh', '-c', `echo '127.0.0.1 pix60' >> ${HOSTS_FILE}`], { stdio: 'inherit' })
    }
  }
  return hostsOk()
}

// ── commands ─────────────────────────────────────────────────────────────────

async function install() {
  if (Number(process.versions.node.split('.')[0]) < 22) fail(`Pix60 needs Node 22 or newer (you have ${process.versions.node}).`)
  say('1/4  Installing dependencies...')
  const ok = have('pnpm') ? run('pnpm', ['install']) : run('npm', ['install'])
  if (!ok) fail('Installing dependencies failed. Scroll up for the error.')
  say('\n2/4  Building...')
  build()
  say('\n3/4  Adding the "pix60" command to your terminal...')
  if (!run('npm', ['link'], { stdio: 'ignore' })) say('   (could not link it globally; you can still run:  node bin/pix60.mjs start)')
  say('\n4/4  Setting up the pix60 address...')
  const ok2 = await ensureHosts()
  say(`\n✔ Installed. Start it with:  pix60 start`)
  say(`  Then open ${appUrl(port, ok2)}${ok2 ? '' : '   (the pix60 name was not added; localhost works)'}`)
}

async function start() {
  if (!fs.existsSync(NEXT_BIN)) fail('Dependencies are missing. Run:  pix60 install')
  if (!isBuilt()) build()
  fs.mkdirSync(DATA, { recursive: true })

  const existing = readPid()
  if (existing && alive(existing) && (await healthy())) {
    say(`Pix60 is already running: ${appUrl(port, hostsOk())}`)
    return
  }
  if (await healthy()) fail(`Port ${port} is already used by another program. Close it, or run:  pix60 start --port 3001`)

  if (flags.foreground) return supervise()

  const log = fs.openSync(LOG_FILE, 'a')
  const child = spawn(process.execPath, [SCRIPT, 'supervise', '--port', String(port)], {
    cwd: ROOT, detached: true, stdio: ['ignore', log, log], windowsHide: true,
  })
  child.unref()
  process.stdout.write('Starting Pix60')
  for (let i = 0; i < 60; i++) {
    if (await healthy()) {
      say(`\n✔ Pix60 is running: ${appUrl(port, hostsOk())}`)
      say('  It restarts itself if it crashes. Stop it with:  pix60 stop')
      return
    }
    process.stdout.write('.')
    await new Promise((r) => setTimeout(r, 1000))
  }
  fail(`Pix60 did not start in time. See the log:  pix60 logs`)
}

// The keep-alive loop: runs `next start` and restarts it whenever it exits (until told to stop).
function supervise() {
  fs.mkdirSync(DATA, { recursive: true })
  fs.writeFileSync(PID_FILE, String(process.pid))
  let child = null
  let stopping = false
  let attempt = 0

  const shutdown = () => {
    stopping = true
    if (child) child.kill()
    try { fs.unlinkSync(PID_FILE) } catch { /* already gone */ }
    setTimeout(() => process.exit(0), 300)
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)

  const launch = () => {
    const startedAt = Date.now()
    console.log(`[pix60] starting server on port ${port}`)
    child = spawn(process.execPath, [NEXT_BIN, 'start', '-p', String(port), '-H', '127.0.0.1'], {
      cwd: ROOT, stdio: 'inherit', env: prependPath({ ...process.env, NODE_ENV: 'production', PIX60_LOCAL_ONLY: '1' }, toolDirs()), windowsHide: true,
    })
    child.on('exit', (code, signal) => {
      if (stopping) return
      if (shouldResetBackoff(Date.now() - startedAt)) attempt = 0
      const wait = nextBackoffMs(attempt++)
      console.log(`[pix60] server exited (${signal ?? code}); restarting in ${wait / 1000}s`)
      setTimeout(launch, wait)
    })
  }
  launch()
}

async function stop() {
  const pid = readPid()
  if (!pid || !alive(pid)) { try { fs.unlinkSync(PID_FILE) } catch { /* none */ } return say('Pix60 is not running.') }
  killTree(pid)
  try { fs.unlinkSync(PID_FILE) } catch { /* already gone */ }
  say('✔ Pix60 stopped.')
}

async function status() {
  const pid = readPid()
  const up = await healthy()
  if (up) say(`✔ Pix60 is running (${pid ? `pid ${pid}` : 'started elsewhere'}): ${appUrl(port, hostsOk())}`)
  else say('Pix60 is not running. Start it with:  pix60 start')
  say(hostsOk() ? '  Address "pix60": set up' : '  Address "pix60": not set up (run  pix60 install  to add it)')
}

function openBrowser() {
  const url = appUrl(port, hostsOk())
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true }).unref()
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore', detached: true }).unref()
  say(`Opening ${url}`)
}

function logs() {
  if (!fs.existsSync(LOG_FILE)) return say('No log yet.')
  say(fs.readFileSync(LOG_FILE, 'utf8').split('\n').slice(-60).join('\n'))
}

function dev() {
  run(process.execPath, [NEXT_BIN, 'dev', '-p', String(port), '-H', '127.0.0.1'], { env: prependPath({ ...process.env, PIX60_LOCAL_ONLY: '1' }, toolDirs()) })
}

function autostart() {
  const o = { node: process.execPath, script: SCRIPT, cwd: ROOT }
  const on = arg !== 'off'
  if (arg !== 'on' && arg !== 'off') fail('Use:  pix60 autostart on   or   pix60 autostart off')

  if (process.platform === 'win32') {
    const file = path.join(process.env.APPDATA ?? os.homedir(), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'pix60.cmd')
    if (on) { fs.writeFileSync(file, windowsStartupCmd(o)); say(`✔ Pix60 will start when you log in.  (${file})`) }
    else { try { fs.unlinkSync(file) } catch { /* not set */ } say('✔ Start-at-login removed.') }
  } else if (process.platform === 'darwin') {
    const file = path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.pix60.app.plist')
    if (on) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, launchdPlist(o)); spawnSync('launchctl', ['load', '-w', file], { stdio: 'ignore' }); say('✔ Pix60 will start when you log in.') }
    else { spawnSync('launchctl', ['unload', '-w', file], { stdio: 'ignore' }); try { fs.unlinkSync(file) } catch { /* not set */ } say('✔ Start-at-login removed.') }
  } else {
    const file = path.join(os.homedir(), '.config', 'systemd', 'user', 'pix60.service')
    if (on) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, systemdUnit(o)); spawnSync('systemctl', ['--user', 'enable', '--now', 'pix60'], { stdio: 'inherit' }); say('✔ Pix60 will start when you log in.') }
    else { spawnSync('systemctl', ['--user', 'disable', '--now', 'pix60'], { stdio: 'ignore' }); try { fs.unlinkSync(file) } catch { /* not set */ } say('✔ Start-at-login removed.') }
  }
}

function help() {
  say(`
Pix60 — your own AI content studio

  pix60 install            install everything, build, set up the "pix60" address
  pix60 start              start Pix60 in the background (restarts itself if it crashes)
  pix60 stop               stop it
  pix60 status             is it running?
  pix60 open               open it in your browser
  pix60 logs               show the latest log lines
  pix60 autostart on|off   start automatically when you log in
  pix60 dev                developer mode (hot reload)

Options:  --port 3001   use another port      --foreground   run in this window
Default address: http://pix60:3000  (http://localhost:3000 if the name was not added)
`)
}

const commands = { install, start, supervise, stop, status, open: openBrowser, logs, dev, autostart, help }
await (commands[cmd] ?? help)()

// Pure helpers for the `pix60` command (no I/O, so they can be tested).
import { delimiter } from 'node:path'

/**
 * Returns a copy of `env` with `dirs` put first on PATH (no duplicates, blanks ignored).
 * Used to make the bundled ffmpeg/ffprobe visible to the server without a system install.
 */
export function prependPath(env, dirs) {
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
  const existing = (env[key] ?? '').split(delimiter).filter(Boolean)
  const merged = [...new Set([...dirs.filter(Boolean), ...existing])]
  return { ...env, [key]: merged.join(delimiter) }
}

const LOOPBACK = new Set(['127.0.0.1', '::1'])

/** True when the hosts file already maps the name `pix60` to this computer. */
export function hostsHasPix60(text) {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split('#')[0].trim()
    if (!line) continue
    const [ip, ...names] = line.split(/\s+/)
    if (LOOPBACK.has(ip) && names.some((n) => n.toLowerCase() === 'pix60')) return true
  }
  return false
}

/** Returns the hosts text with `127.0.0.1 pix60` added (once), keeping its line-ending style. */
export function addHostsEntry(text) {
  if (hostsHasPix60(text)) return text
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const needsBreak = text.length > 0 && !text.endsWith('\n')
  return `${text}${needsBreak ? eol : ''}127.0.0.1 pix60${eol}`
}

/** Restart delay after the Nth consecutive quick crash: 1s, 2s, 4s ... capped at 30s. */
export const nextBackoffMs = (attempt) => Math.min(1000 * 2 ** attempt, 30_000)

/** A run that stayed up this long counts as healthy: the next crash starts the delay over. */
export const shouldResetBackoff = (uptimeMs) => uptimeMs >= 60_000

const VALUE_FLAGS = new Set(['port'])

export function parseArgs(argv) {
  const out = { cmd: argv[0] && !argv[0].startsWith('--') ? argv[0] : 'help', flags: {} }
  const rest = argv[0] && !argv[0].startsWith('--') ? argv.slice(1) : argv
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    if (a.startsWith('--')) {
      const name = a.slice(2)
      if (VALUE_FLAGS.has(name)) out.flags[name] = rest[++i]
      else out.flags[name] = true
    } else if (out.arg === undefined) {
      out.arg = a
    }
  }
  return out
}

export const appUrl = (port, hostsOk) => `http://${hostsOk ? 'pix60' : 'localhost'}:${port}`

// ── start-at-login files ─────────────────────────────────────────────────────

export function launchdPlist({ node, script, cwd }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.pix60.app</string>
  <key>ProgramArguments</key>
  <array>
    <string>${node}</string>
    <string>${script}</string>
    <string>supervise</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${cwd}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
</dict>
</plist>
`
}

export function systemdUnit({ node, script, cwd }) {
  return `[Unit]
Description=Pix60
After=network.target

[Service]
ExecStart=${node} ${script} supervise
WorkingDirectory=${cwd}
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
`
}

export function windowsStartupCmd({ node, script, cwd }) {
  return `@echo off\r\ncd /d "${cwd}"\r\nstart "" /min "${node}" "${script}" supervise\r\n`
}

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  hostsHasPix60, addHostsEntry, nextBackoffMs, shouldResetBackoff, parseArgs, appUrl,
  launchdPlist, systemdUnit, windowsStartupCmd, prependPath,
} from './lib.mjs'

test('prependPath: bundled tool folders go first, no duplicates, empty entries ignored', () => {
  const sep = process.platform === 'win32' ? ';' : ':'
  const env = { PATH: ['/usr/bin', '/bin'].join(sep), Other: 'x' }
  const out = prependPath(env, ['/opt/ffmpeg', '', null, '/opt/ffprobe', '/usr/bin'])
  assert.deepEqual(out.PATH.split(sep), ['/opt/ffmpeg', '/opt/ffprobe', '/usr/bin', '/bin'])
  assert.equal(out.Other, 'x')
  assert.equal(env.PATH, ['/usr/bin', '/bin'].join(sep), 'input env not mutated')
  assert.equal(prependPath({}, ['/a']).PATH, '/a')
  // Windows spells it "Path": keep that key instead of creating a second one
  if (process.platform === 'win32') assert.deepEqual(Object.keys(prependPath({ Path: 'C:\\x' }, ['C:\\y'])).filter((k) => /^path$/i.test(k)), ['Path'])
})

test('hosts: detects an existing pix60 entry, ignores comments and look-alikes', () => {
  assert.equal(hostsHasPix60('127.0.0.1 localhost\n127.0.0.1 pix60\n'), true)
  assert.equal(hostsHasPix60('127.0.0.1\tlocalhost pix60  # mine\n'), true)
  assert.equal(hostsHasPix60('# 127.0.0.1 pix60\n127.0.0.1 localhost\n'), false)
  assert.equal(hostsHasPix60('127.0.0.1 pix60.com\n127.0.0.1 mypix60\n'), false)
  assert.equal(hostsHasPix60('192.168.1.5 pix60\n'), false, 'must point at this machine')
  assert.equal(hostsHasPix60(''), false)
})

test('hosts: addHostsEntry appends once, keeps existing lines and the file line endings', () => {
  const unix = addHostsEntry('127.0.0.1 localhost\n')
  assert.equal(unix, '127.0.0.1 localhost\n127.0.0.1 pix60\n')
  assert.equal(addHostsEntry(unix), unix, 'idempotent')
  const win = addHostsEntry('127.0.0.1 localhost\r\n')
  assert.equal(win, '127.0.0.1 localhost\r\n127.0.0.1 pix60\r\n')
  assert.equal(addHostsEntry('127.0.0.1 localhost'), '127.0.0.1 localhost\n127.0.0.1 pix60\n', 'no trailing newline')
  assert.equal(addHostsEntry(''), '127.0.0.1 pix60\n')
})

test('supervisor backoff: 1s, 2s, 4s ... capped at 30s; resets after a stable run', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 20].map(nextBackoffMs), [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000])
  assert.equal(shouldResetBackoff(5_000), false)
  assert.equal(shouldResetBackoff(61_000), true)
})

test('parseArgs: command, flags, values', () => {
  assert.deepEqual(parseArgs(['start']), { cmd: 'start', flags: {} })
  assert.deepEqual(parseArgs(['start', '--foreground', '--port', '3001']), { cmd: 'start', flags: { foreground: true, port: '3001' } })
  assert.deepEqual(parseArgs(['autostart', 'on']), { cmd: 'autostart', flags: {}, arg: 'on' })
  assert.deepEqual(parseArgs([]), { cmd: 'help', flags: {} })
})

test('appUrl: friendly name when the hosts entry exists, otherwise localhost', () => {
  assert.equal(appUrl(3000, true), 'http://pix60:3000')
  assert.equal(appUrl(3000, false), 'http://localhost:3000')
  assert.equal(appUrl(3456, true), 'http://pix60:3456')
})

test('autostart files point at node + the CLI + the project folder', () => {
  const o = { node: '/usr/bin/node', script: '/home/u/pix60/bin/pix60.mjs', cwd: '/home/u/pix60' }
  const plist = launchdPlist(o)
  assert.match(plist, /<string>com\.pix60\.app<\/string>/)
  assert.match(plist, /<string>\/usr\/bin\/node<\/string>/)
  assert.match(plist, /<string>supervise<\/string>/)
  assert.match(plist, /<key>KeepAlive<\/key>\s*<true\/>/)
  const unit = systemdUnit(o)
  assert.match(unit, /ExecStart=\/usr\/bin\/node \/home\/u\/pix60\/bin\/pix60\.mjs supervise/)
  assert.match(unit, /Restart=always/)
  assert.match(unit, /WorkingDirectory=\/home\/u\/pix60/)
  const cmd = windowsStartupCmd({ node: 'C:\\Program Files\\nodejs\\node.exe', script: 'D:\\Pix60\\bin\\pix60.mjs', cwd: 'D:\\Pix60' })
  assert.match(cmd, /cd \/d "D:\\Pix60"/)
  assert.match(cmd, /"C:\\Program Files\\nodejs\\node\.exe" "D:\\Pix60\\bin\\pix60\.mjs" supervise/)
})

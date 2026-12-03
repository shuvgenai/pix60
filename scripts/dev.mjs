// Starts Next.js dev server on first available port starting at 3000.
import { createServer } from 'net'
import { spawn } from 'child_process'

const START_PORT = 3000

function findFreePort(port) {
  return new Promise((resolve) => {
    const server = createServer()
    server.listen(port, () => {
      server.close(() => resolve(port))
    })
    server.on('error', () => resolve(findFreePort(port + 1)))
  })
}

const port = await findFreePort(START_PORT)
if (port !== START_PORT) {
  console.log(`Port ${START_PORT} in use — using port ${port}`)
}

// On Windows use .cmd wrapper; on Unix use the shell script via shell:true
const isWindows = process.platform === 'win32'
const next = spawn(
  isWindows ? 'node_modules\\.bin\\next.CMD' : 'node_modules/.bin/next',
  // Bind to this computer only and tell the app it is local (see src/lib/admin-password/public-host.ts).
  ['dev', '-p', String(port), '-H', '127.0.0.1'],
  { stdio: 'inherit', shell: isWindows, env: { ...process.env, PIX60_LOCAL_ONLY: '1' } }
)
next.on('exit', (code) => process.exit(code ?? 0))

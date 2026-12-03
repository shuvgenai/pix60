/**
 * Next.js instrumentation hook — runs once on server start.
 * Initializes the cron scheduler and agent config files.
 */

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { initScheduler } = await import('./lib/scheduler')
    const { initAgentConfigs } = await import('./lib/init-agents')
    const { initPublishScheduler } = await import('./lib/publish-scheduler')

    try {
      // Hosted installs: seed the admin password from PIX60_ADMIN_PASSWORD, or print a one-time /setup token.
      const { bootstrapAdminAccess } = await import('./lib/admin-password/bootstrap')
      const { getPasswordHash, setPasswordHash } = await import('./lib/admin-password/store')
      bootstrapAdminAccess({
        dataDir: `${process.cwd()}/data`,
        envPassword: process.env.PIX60_ADMIN_PASSWORD,
        getHash: getPasswordHash,
        setHash: setPasswordHash,
        log: (m) => console.log(m),
      })
    } catch (err) {
      console.error('[Pix60] Admin bootstrap error:', err)
    }

    try {
      initAgentConfigs()
      initScheduler()
      initPublishScheduler()
      console.log('[Pix60] Server initialized')
    } catch (err) {
      console.error('[Pix60] Server init error:', err)
    }
  }
}

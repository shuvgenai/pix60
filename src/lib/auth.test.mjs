import test from 'node:test'
import assert from 'node:assert/strict'

delete process.env.SAAS_ENABLED
delete process.env.DEV_USER_ID

const { getCurrentUserId, isOwnedBy } = await import('./auth.ts')
const { canPublishForUser, canCreateDeckForUser } = await import('./plans.ts')

test('getCurrentUserId is the local user with no env at all', async () => {
  assert.equal(await getCurrentUserId(), 'local-user')
})

test('isOwnedBy: everything belongs to the single local user', () => {
  assert.equal(isOwnedBy(null, 'local-user'), true)
  assert.equal(isOwnedBy('someone-else', 'local-user'), true)
})

test('plans are unlimited: publish and deck creation always allowed', async () => {
  assert.equal(await canPublishForUser('local-user'), true)
  assert.equal(await canPublishForUser(null), true)
  assert.deepEqual(await canCreateDeckForUser('local-user', []), { allowed: true })
})

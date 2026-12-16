import { expect, test } from '@playwright/test'
import { createUser, openDevice, PASSWORD } from './helpers'

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1'

test('a login deleted on the server signs the app out and says why', async ({ browser }) => {
  const ctx = await browser.newContext()
  await ctx.clock.install()
  const user = await createUser('revoked')
  const page = await openDevice(ctx, user, 'A')

  // Delete the account on the server, from outside the app.
  const signIn = await fetch(`${AUTH}/accounts:signInWithPassword?key=demo-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: PASSWORD, returnSecureToken: true }),
  })
  const { idToken } = (await signIn.json()) as { idToken: string }
  const del = await fetch(`${AUTH}/accounts:delete?key=demo-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  })
  expect(del.ok).toBe(true)

  // Move the clock past the one-minute throttle, then wake the window.
  await page.clock.fastForward('02:00')
  // The flag lives only in this document, so it disappearing proves the page really reloaded.
  await page.evaluate(() => {
    ;(window as unknown as { __beforeReload: boolean }).__beforeReload = true
    window.dispatchEvent(new Event('focus'))
  })

  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible()
  await expect(page.getByText('You were signed out. Log in again to keep syncing.')).toBeVisible()
  // Still there after the reload that signOutAndClear performs.
  await page.waitForFunction(() => !(window as unknown as { __beforeReload?: boolean }).__beforeReload)
  await expect(page.getByText('You were signed out. Log in again to keep syncing.')).toBeVisible()
})

import { expect, test } from '@playwright/test'
import { badge, createUser, openDevice, PASSWORD } from './helpers'

test('Settings shows the account, changes its password, and logs out', async ({ browser }) => {
  const user = await createUser('acc')
  const page = await openDevice(await browser.newContext(), user, 'A')
  const settings = async () => {
    await page.getByLabel('Sidebar').getByRole('link', { name: 'Settings' }).click()
    return page.getByRole('region', { name: 'Account' })
  }
  let account = await settings()
  await expect(account.getByText(user.email)).toBeVisible()
  const change = async (current: string, next: string) => {
    await account.getByLabel('Current password').fill(current)
    await account.getByLabel('New password', { exact: true }).fill(next)
    await account.getByLabel('New password again').fill(next)
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
    await account.getByRole('button', { name: 'Save password' }).click()
  }
  await account.getByRole('button', { name: 'Change password' }).click()
  await change('not-my-password', 'a-new-password')
  await expect(account.getByRole('alert')).toHaveText('That is not your current password.')
  await change(PASSWORD, 'a-new-password')
  await expect(page.getByText('Password changed')).toBeVisible()
  // This device stays logged in, also after a restart.
  await page.reload()
  await expect(badge(page)).toHaveText('Synced')

  account = await settings()
  await account.getByRole('button', { name: 'Log out' }).click()
  const logIn = async (password: string) => {
    await page.getByLabel('Email').fill(user.email)
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', { name: 'Log in' }).click()
  }
  await logIn(PASSWORD)
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password.')
  await logIn('a-new-password')
  await expect(badge(page)).toHaveText('Synced')
})

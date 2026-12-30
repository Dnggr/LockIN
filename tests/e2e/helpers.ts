import { expect, type BrowserContext, type Page } from '@playwright/test'

declare global {
  interface Window {
    __lockinTest?: {
      commitLocal(): Promise<void>
      disableNetwork(): Promise<void>
      enableNetwork(): Promise<void>
    }
    /** Every text the sync badge has shown since the page loaded. */
    __badgeLog?: string[]
  }
}

const AUTH = 'http://127.0.0.1:9099'
const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-lockin/databases/(default)/documents'
const EMULATOR_HOSTS = /127\.0\.0\.1:(8080|9099)/
const OFFLINE_KEY = 'lockin.e2e.offline'
export const PASSWORD = 'password123'
export const OFFLINE_LABEL = 'Offline, changes saved on this device'

export interface TestUser { email: string; uid: string }

/** Creates an email user through the Auth emulator REST API. */
export async function createUser(prefix = 'e2e'): Promise<TestUser> {
  const email = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}@test.lockin`
  const res = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  })
  if (!res.ok) throw new Error(`signUp failed: ${res.status} ${await res.text()}`)
  const body = (await res.json()) as { localId: string }
  return { email, uid: body.localId }
}

/** Uses LockIN without an account, and keeps the Sunday review from opening, so tests do not depend on the weekday. */
export async function localMode(ctx: BrowserContext): Promise<void> {
  await ctx.addInitScript(() => {
    localStorage.setItem('lockin.mode', 'local')
    const n = new Date()
    localStorage.setItem('lockin.review.autoOpened', `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`)
  })
}

/** A fresh browser context (own IndexedDB) = one device. Logs in through the real LoginScreen. */
export async function openDevice(ctx: BrowserContext, user: TestUser, name: string): Promise<Page> {
  await ctx.addInitScript(() => {
    // Keep the Sunday review auto-open from firing, so the suite does not depend on the weekday.
    const n = new Date()
    const p2 = (v: number) => String(v).padStart(2, '0')
    localStorage.setItem('lockin.review.autoOpened', `${n.getFullYear()}-${p2(n.getMonth() + 1)}-${p2(n.getDate())}`)
    window.__badgeLog = []
    new MutationObserver(() => {
      const el = document.querySelector('[aria-label="Sidebar"] [aria-label="Sync status"] [role="status"]')
      const text = el?.textContent ?? null
      const log = window.__badgeLog!
      if (text !== null && log[log.length - 1] !== text) log.push(text)
    }).observe(document, { subtree: true, childList: true, characterData: true })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (err) => console.log(`[${name} pageerror]`, err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') console.log(`[${name} ${msg.type()}]`, msg.text())
  })
  await page.goto('/')
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  await openNotes(page)
  return page
}

/**
 * Simulated offline. Not ctx.setOffline: that would also block reloading the app from localhost.
 * The route survives reloads. disableNetwork closes a Firestore channel that was already open
 * (a route only catches new requests).
 */
export async function goOffline(ctx: BrowserContext): Promise<void> {
  await ctx.route(EMULATOR_HOSTS, (r) => r.abort())
  for (const page of ctx.pages()) {
    await page.evaluate(async (key) => {
      localStorage.setItem(key, '1')
      window.dispatchEvent(new Event('offline'))
      await window.__lockinTest!.disableNetwork()
    }, OFFLINE_KEY)
  }
}

/** Reverses goOffline. enableNetwork undoes goOffline's disableNetwork in tests that did not reload; the disable first makes it a full restart. */
export async function goOnline(ctx: BrowserContext): Promise<void> {
  await ctx.unroute(EMULATOR_HOSTS)
  for (const page of ctx.pages()) {
    await page.evaluate(async (key) => {
      localStorage.removeItem(key)
      await window.__lockinTest!.disableNetwork()
      await window.__lockinTest!.enableNetwork()
      window.dispatchEvent(new Event('online'))
    }, OFFLINE_KEY)
  }
}

/** Stand-in for force-close: the queued writes are in IndexedDB before the page goes away. */
export async function closeAndReopen(page: Page): Promise<void> {
  await page.evaluate(() => window.__lockinTest!.commitLocal())
  await page.reload()
}

export const badge = (page: Page) => page.getByLabel('Sidebar').getByLabel('Sync status').getByRole('status')
export const editor = (page: Page) => page.locator('.ProseMirror')
export const badgeLog = (page: Page) => page.evaluate(() => window.__badgeLog ?? [])

export function openPageId(page: Page): string {
  const m = /#\/page\/([^/?#]+)/.exec(page.url())
  if (!m) throw new Error(`not on a page: ${page.url()}`)
  return m[1]
}

/** The notes list is beside notes only, not beside Today or Tasks. */
export async function openNotes(page: Page): Promise<void> {
  await page.getByLabel('Sidebar').getByRole('link', { name: 'Notes', exact: true }).click()
  await expect(page.getByRole('button', { name: 'New page' })).toBeVisible()
}

export async function newPage(page: Page): Promise<string> {
  if (!(await page.getByRole('button', { name: 'New page' }).isVisible())) await openNotes(page)
  const before = page.url()
  await page.getByRole('button', { name: 'New page' }).click()
  await expect(page).not.toHaveURL(before)
  await expect(page).toHaveURL(/#\/page\//)
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toBeVisible()
  return openPageId(page)
}

export async function typeInEditor(page: Page, text: string): Promise<void> {
  await editor(page).click()
  await page.keyboard.press('End')
  await page.keyboard.type(text)
}

/** Server-side read through the Firestore emulator (bypasses rules). */
export async function serverGet(path: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${FIRESTORE}/${path}`, { headers: { Authorization: 'Bearer owner' } })
  return { status: res.status, body: await res.json() }
}

export async function versionContents(uid: string, pageId: string): Promise<string[]> {
  const { body } = await serverGet(`users/${uid}/pages/${pageId}/versions`)
  const docs = (body as { documents?: Array<{ fields: { content?: { stringValue?: string } } }> }).documents ?? []
  return docs.map((d) => d.fields.content?.stringValue ?? '')
}

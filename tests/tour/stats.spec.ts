import { expect, test, type Page } from '@playwright/test'
import { createUser, openDevice, type TestUser } from '../e2e/helpers'

const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-lockin/databases/(default)/documents'
const p2 = (n: number) => String(n).padStart(2, '0')
const ds = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
const daysAgo = (n: number) => new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() - n)

// Deterministic noise so the shots are the same every run.
let seed = 7
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296)

type V = string | number | boolean | null | V[] | { [k: string]: V }
function enc(v: V): unknown {
  if (v === null) return { nullValue: null }
  if (typeof v === 'string') return { stringValue: v }
  if (typeof v === 'boolean') return { booleanValue: v }
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } }
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } }
}

/** Writes through the emulator REST API (rules bypassed). Every doc carries a server-style syncedAt so the delta listener sees it. */
async function put(uid: string, col: string, id: string, data: Record<string, V>) {
  const now = Date.now()
  const fields = { ...Object.fromEntries(Object.entries({ updatedAt: now, deletedAt: null, ...data }).map(([k, v]) => [k, enc(v)])), syncedAt: { timestampValue: new Date().toISOString() } }
  const res = await fetch(`${FIRESTORE}/users/${uid}/${col}?documentId=${encodeURIComponent(id)}`, {
    method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }),
  })
  if (!res.ok) throw new Error(`seed ${col}/${id}: ${res.status} ${await res.text()}`)
}

async function seed90(user: TestUser) {
  const uid = user.uid
  const jobs: Promise<void>[] = []
  const at = (n: number, h: number) => new Date(daysAgo(n).getFullYear(), daysAgo(n).getMonth(), daysAgo(n).getDate(), h).getTime()
  await put(uid, 'hoursLogs', 'ojt', { name: 'OJT', targetHours: 486, createdAt: at(120, 9) })
  const checks = (rate: number, days: number[]) => {
    const out: Record<string, boolean> = {}
    for (let n = 83; n >= 0; n--) {
      const d = daysAgo(n)
      if (days.includes(d.getDay()) && rnd() < rate) out[ds(d)] = true
    }
    return out
  }
  jobs.push(put(uid, 'habits', 'h1', { name: 'Read 20 pages', days: [1, 2, 3, 4, 5], checkins: checks(0.8, [1, 2, 3, 4, 5]), createdAt: at(120, 9) }))
  jobs.push(put(uid, 'habits', 'h2', { name: 'Walk', days: [0, 1, 2, 3, 4, 5, 6], checkins: checks(0.55, [0, 1, 2, 3, 4, 5, 6]), createdAt: at(120, 9) }))
  jobs.push(put(uid, 'habits', 'h3', { name: 'Review flashcards', days: [2, 4, 6], checkins: checks(0.7, [2, 4, 6]), createdAt: at(50, 9) }))
  for (let n = 0; n < 100; n++) {
    const d = daysAgo(n)
    const dow = d.getDay()
    const date = ds(d)
    if (dow !== 0 && dow !== 6 && rnd() < 0.9) {
      jobs.push(put(uid, 'hoursEntries', `e${n}`, { logId: 'ojt', date, timeIn: '08:00', timeOut: rnd() < 0.5 ? '17:00' : '16:00', breakMin: 60, work: 'Support', createdAt: at(n, 18) }))
      const sessions = Math.floor(rnd() * 4)
      for (let s = 0; s < sessions; s++) {
        const minutes = [25, 25, 50, 15][Math.floor(rnd() * 4)]
        jobs.push(put(uid, 'focusSessions', `f${n}_${s}`, { taskId: null, startedAt: at(n, 9 + s * 2), endedAt: at(n, 9 + s * 2) + minutes * 60000, minutes }))
      }
    }
    const tasks = Math.floor(rnd() * 5)
    for (let t = 0; t < tasks; t++) {
      jobs.push(put(uid, 'tasks', `t${n}_${t}`, { title: `Task ${n}-${t}`, notes: '', priority: 0, status: 'done', repeat: 'none', completedAt: at(n, 10 + t) }))
    }
    if (n < 90 && rnd() < 0.8) {
      const sleepEnd = `0${6 + Math.floor(rnd() * 3)}:${rnd() < 0.5 ? '00' : '30'}`
      const sleepStart = rnd() < 0.5 ? '23:00' : '00:30'
      jobs.push(put(uid, 'health', date, {
        date, water: 5, sleepStart, sleepEnd, exercise: {}, mood: rnd() < 0.15 ? null : 1 + Math.floor(rnd() * 5), moodNote: '',
      }))
    }
    if (jobs.length > 40) await Promise.all(jobs.splice(0))
  }
  await Promise.all(jobs)
}

async function goStats(page: Page) {
  await page.goto('/#/stats')
  await expect(page.getByRole('heading', { name: 'Stats' })).toBeVisible()
  await expect(page.getByRole('img', { name: /Focus minutes per day/ })).toBeVisible()
  await page.waitForTimeout(600)
}
const shot = (page: Page, name: string, full = true) => page.screenshot({ path: `tour-shots/ux/${name}.png`, fullPage: full })

test('stats shots', async ({ browser }) => {
  test.setTimeout(240_000)
  const user = await createUser('stats')
  await seed90(user)
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1100 } })
  const page = await openDevice(ctx, user, 'stats')
  await page.evaluate(() => localStorage.setItem('lockin.theme', 'dark'))
  await page.reload()
  await goStats(page)
  // The app scrolls inside <main>; make the page tall instead so one shot holds everything.
  await page.setViewportSize({ width: 1280, height: 1500 })
  await page.waitForTimeout(400)
  await shot(page, 'A1-d-stats-30')
  await page.getByRole('button', { name: '90 days' }).click()
  await page.waitForTimeout(500)
  await shot(page, 'A2-d-stats-90')
  await page.getByRole('button', { name: '7 days' }).click()
  await page.waitForTimeout(500)
  await shot(page, 'A3-d-stats-7')
  await page.getByRole('button', { name: '30 days' }).click()
  await page.waitForTimeout(400)

  // Hovered tooltips
  const focusSvg = page.getByRole('img', { name: /Focus minutes per day/ })
  const box = (await focusSvg.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.5)
  await page.waitForTimeout(300)
  await shot(page, 'A4-d-tooltip-bar')
  const ojt = page.getByRole('img', { name: /OJT hours/ })
  const ob = (await ojt.boundingBox())!
  await page.mouse.move(ob.x + ob.width * 0.9, ob.y + ob.height * 0.5)
  await page.waitForTimeout(300)
  await shot(page, 'A5-d-tooltip-line')
  const habit = page.getByRole('img', { name: /Walk, last 12 weeks/ })
  const hb = (await habit.boundingBox())!
  await page.mouse.move(hb.x + hb.width * 0.5, hb.y + hb.height / 2)
  await page.waitForTimeout(300)
  await shot(page, 'A6-d-tooltip-heat')
  const mood = page.getByRole('img', { name: /Mood per day/ })
  const mb = (await mood.boundingBox())!
  await page.mouse.move(mb.x + mb.width * 0.4, mb.y + mb.height * 0.5)
  await page.waitForTimeout(300)
  await shot(page, 'A7-d-tooltip-mood')
  await page.mouse.move(0, 0)

  // Table view
  for (let k = await page.getByRole('button', { name: 'Show table' }).count(); k > 0; k--) await page.getByRole('button', { name: 'Show table' }).first().click()
  await page.waitForTimeout(300)
  await shot(page, 'A8-d-tables')
  for (let k = await page.getByRole('button', { name: 'Hide table' }).count(); k > 0; k--) await page.getByRole('button', { name: 'Hide table' }).first().click()

  // Light
  await page.evaluate(() => localStorage.setItem('lockin.theme', 'light'))
  await page.reload()
  await goStats(page)
  await page.setViewportSize({ width: 1280, height: 1500 })
  await page.waitForTimeout(300)
  await shot(page, 'A9-l-stats-30')
  const lb = (await page.getByRole('img', { name: /Focus minutes per day/ }).boundingBox())!
  await page.mouse.move(lb.x + lb.width * 0.62, lb.y + lb.height * 0.5)
  await page.waitForTimeout(300)
  await shot(page, 'A10-l-tooltip-bar')

  // Phone
  await page.evaluate(() => localStorage.setItem('lockin.theme', 'dark'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await goStats(page)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  const mainOverflow = await page.evaluate(() => { const m = document.querySelector('main')!; return m.scrollWidth - m.clientWidth })
  expect(overflow).toBeLessThanOrEqual(0)
  expect(mainOverflow).toBeLessThanOrEqual(0)
  await page.getByRole('button', { name: '90 days' }).click()
  await page.waitForTimeout(500)
  // The phone scrolls inside <main>; photograph it in three screens.
  for (const [i, y] of [0, 700, 1500, 2300, 3100].entries()) {
    await page.evaluate((top) => document.querySelector('main')!.scrollTo(0, top), y)
    await page.waitForTimeout(200)
    await shot(page, `A11-p-stats-${i}`, false)
  }
  // Tooltip at the right edge must stay inside the viewport.
  await page.evaluate(() => document.querySelector('main')!.scrollTo(0, 0))
  const pf = (await page.getByRole('img', { name: /Focus minutes per day/ }).boundingBox())!
  await page.mouse.move(pf.x + pf.width - 12, pf.y + pf.height * 0.4)
  await page.waitForTimeout(300)
  const tip = (await page.getByRole('status').filter({ hasText: /min|h/ }).last().boundingBox())!
  expect(tip.x).toBeGreaterThanOrEqual(0)
  expect(tip.x + tip.width).toBeLessThanOrEqual(390)
  await shot(page, 'A12-p-tooltip-edge', false)
  await page.evaluate(() => localStorage.setItem('lockin.theme', 'light'))
  await page.reload()
  await goStats(page)
  await shot(page, 'A13-p-light', false)
})

test('stats empty shots', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1500 } })
  const page = await openDevice(ctx, await createUser('statsempty'), 'statsempty')
  await page.goto('/#/stats')
  await expect(page.getByText('Your charts fill in as you use LockIN')).toBeVisible()
  await page.waitForTimeout(400)
  await shot(page, 'A14-d-empty')
})

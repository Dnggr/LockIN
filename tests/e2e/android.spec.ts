import { expect, test } from '@playwright/test'
import { createUser, openDevice } from './helpers'

// The real app in Android mode, with the phone's side of the Capacitor bridge simulated.
interface Bridge { calls: { plugin: string; method: string; options: Record<string, unknown> }[]; pending: () => Record<string, unknown>; fire: (event: string, data: unknown) => void }
declare global { interface Window { fakePhone: Bridge } }

test('Android mode: a reminder becomes an alarm, a tap opens the task, back closes a dialog and never exits', async ({ browser }) => {
  const ctx = await browser.newContext({ hasTouch: true })
  await ctx.addInitScript(() => {
    const methods: Record<string, string[]> = {
      LocalNotifications: ['checkPermissions', 'requestPermissions', 'checkExactNotificationSetting', 'createChannel', 'getPending', 'schedule', 'cancel'],
      App: ['minimizeApp'],
    }
    const listeners: { event: string; cb: (d: unknown) => void }[] = []
    const phone: Bridge = {
      calls: [],
      // The phone keeps its alarms when the page reloads.
      pending: () => JSON.parse(sessionStorage.getItem('fakePhone') ?? '{}') as Record<string, unknown>,
      fire: (event, data) => listeners.filter((l) => l.event === event).forEach((l) => l.cb(data)),
    }
    window.fakePhone = phone
    Object.assign(window, {
      androidBridge: { postMessage() {} },
      Capacitor: {
        PluginHeaders: Object.entries(methods).map(([name, m]) => ({
          name,
          methods: [...m.map((x) => ({ name: x, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }],
        })),
        nativeCallback: (_plugin: string, method: string, options: { eventName: string }, cb: (d: unknown) => void) => {
          if (method === 'addListener') listeners.push({ event: options.eventName, cb })
          return Promise.resolve(String(listeners.length))
        },
        nativePromise: async (plugin: string, method: string, raw: object) => {
          // The real bridge sends JSON, so a Date arrives as text.
          const options = JSON.parse(JSON.stringify(raw ?? {})) as { notifications?: { id: number }[] }
          phone.calls.push({ plugin, method, options })
          if (method === 'checkPermissions' || method === 'requestPermissions') return { display: 'granted' }
          if (method === 'checkExactNotificationSetting') return { exact_alarm: 'granted' }
          if (method === 'getPending') return { notifications: Object.values(phone.pending()) }
          const alarms = phone.pending()
          if (method === 'schedule') options.notifications!.forEach((n) => { alarms[n.id] = n })
          if (method === 'cancel') options.notifications!.forEach((n) => { delete alarms[n.id] })
          sessionStorage.setItem('fakePhone', JSON.stringify(alarms))
          return {}
        },
      },
    })
  })
  // openDevice waits for the sidebar, which a phone does not show: log in wide, then narrow.
  const page = await openDevice(ctx, await createUser('android'), 'phone')
  await page.setViewportSize({ width: 390, height: 844 })

  await page.goto('/#/tasks/new')
  await page.getByLabel('Title').fill('Call the bank')
  const at = new Date(Date.now() + 2 * 3_600_000)
  at.setSeconds(0, 0)
  const p = (n: number) => String(n).padStart(2, '0')
  await page.getByLabel('Remind me').fill(`${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}T${p(at.getHours())}:${p(at.getMinutes())}`)
  await page.getByRole('button', { name: '25 min' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(/#\/tasks\/(?!new)[^/?]+/)
  const taskHash = new URL(page.url()).hash.split('?')[0]

  const alarms = () => page.evaluate(() => Object.values(window.fakePhone.pending()) as { title: string; schedule: { at: string }; extra: { route: string } }[])
  await expect.poll(async () => (await alarms()).map((a) => a.title)).toEqual(['Call the bank'])
  const [alarm] = await alarms()
  expect(alarm.schedule.at).toBe(at.toISOString())
  expect(`#${alarm.extra.route}`).toBe(taskHash)

  await page.goto('/#/settings')
  await page.getByRole('button', { name: 'Test reminder' }).click()
  await expect(page.getByText('A test reminder shows in about 5 seconds.')).toBeVisible()

  await page.evaluate((route) => window.fakePhone.fire('localNotificationActionPerformed', { notification: { extra: { route } } }), alarm.extra.route)
  await expect(page.getByLabel('Task editor').getByLabel('Title')).toHaveValue('Call the bank')

  // Back: first the open dialog, then history, and at the start the app is minimized.
  await page.goto('/#/today')
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.evaluate(() => window.fakePhone.fire('backButton', { canGoBack: true }))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/#\/today$/)
  await page.evaluate(() => window.fakePhone.fire('backButton', { canGoBack: true }))
  await expect(page).toHaveURL(new RegExp(`${taskHash}`))
  await page.evaluate(() => window.fakePhone.fire('backButton', { canGoBack: false }))
  await expect.poll(() => page.evaluate(() => window.fakePhone.calls.some((c) => c.method === 'minimizeApp'))).toBe(true)

  // Logging out leaves no alarm of this account on the phone.
  await page.goto('/#/more')
  await expect(page.getByRole('main').getByText('Synced', { exact: true })).toBeVisible()
  await page.goto('/#/settings')
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page.getByRole('button', { name: /Log in|Create account/ }).first()).toBeVisible()
  // Logging out reloads the page, which can cut off a question to it: ask again.
  await expect.poll(async () => alarms().then((a) => a.length, () => -1)).toBe(0)
})

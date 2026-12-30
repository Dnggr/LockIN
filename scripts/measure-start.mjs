// Before/after start-up timing for a returning, signed-in user (4x CPU throttle, 200 notes, 50 tasks).
// Takes finished `vite build --mode e2e` outputs; the first is the reference. Run inside the emulators:
//   npx firebase emulators:exec --project demo-lockin --only firestore,auth "node scripts/measure-start.mjs <distDir> [<distDir> ...]"
// COLD=1 caches nothing between loads. The desktop app itself is not measured here.
// TRACE_DUMP=1 also prints which trace events the script time is made of.
import { chromium, devices } from 'playwright'
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'

const RUNS = 7
const WARMUPS = 1
const THROTTLE = 4
const NOTES = 200
const TASKS = 50
const PASSWORD = 'password123'
const AUTH = 'http://127.0.0.1:9099'
const DOCS = 'projects/demo-lockin/databases/(default)/documents'
const FIRESTORE = 'http://127.0.0.1:8080/v1/'
const TARGET_TITLE = 'Project kickoff notes 001'
const SCRIPT_EVENTS = new Set(['EvaluateScript', 'v8.compile', 'v8.compileModule', 'v8.evaluateModule'])
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
}

// ---------- static server ----------

// COLD=1: nothing is cached, neither the files nor the browser's compiled code, as on a first start.
const COLD = process.env.COLD === '1'

async function serve(dir) {
  const root = resolve(dir)
  const server = createServer((req, res) => {
    let file
    try {
      file = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname))
    } catch {
      return res.writeHead(400).end()
    }
    if (file === root) file = join(root, 'index.html')
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end()
    const { size, mtime } = statSync(file)
    const headers = {
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Last-Modified': mtime.toUTCString(),
      // The document is revalidated; everything it pulls in is served from the browser's cache.
      'Cache-Control': COLD ? 'no-store' : file.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable',
    }
    if (!COLD && req.headers['if-modified-since'] === headers['Last-Modified']) return res.writeHead(304, headers).end()
    res.writeHead(200, { ...headers, 'Content-Length': size })
    createReadStream(file).pipe(res)
  })
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok))
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => { server.closeAllConnections(); server.close() } }
}

// ---------- account and data ----------

async function post(url, body, headers = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`${url}: ${res.status} ${await res.text()}`)
  return res.json()
}

const WORDS = ('plan review draft client meeting budget design sync report notes follow up schedule deadline feature ' +
  'release testing feedback idea research summary action owner next week today improve simple clear before after').split(' ')

/** Deterministic text, so every account holds exactly the same data. */
function sentence(seed, n) {
  const words = Array.from({ length: n }, (_, i) => WORDS[(seed * 31 + i * 17 + ((seed + i) % 7)) % WORDS.length])
  const s = words.join(' ')
  return s[0].toUpperCase() + s.slice(1) + '.'
}

const text = (t, marks) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) })
const para = (...content) => ({ type: 'paragraph', content })
const heading = (level, t) => ({ type: 'heading', attrs: { level }, content: [text(t)] })

function noteContent(i) {
  const nodes = [heading(2, sentence(i, 4)), para(text(sentence(i + 1, 18) + ' '), text(sentence(i + 2, 5), [{ type: 'bold' }]))]
  for (let k = 0; k < 1 + (i % 3); k++) {
    nodes.push(
      heading(3, sentence(i + k + 3, 3)),
      para(text(sentence(i + k + 4, 30) + ' '), text(sentence(i + k + 5, 6), [{ type: 'italic' }])),
      { type: 'bulletList', content: [0, 1, 2, 3].map((j) => ({ type: 'listItem', content: [para(text(sentence(i + j + k, 9)))] })) },
      { type: 'taskList', content: [0, 1, 2].map((j) => ({ type: 'taskItem', attrs: { checked: j === 0 }, content: [para(text(sentence(i + j + k + 9, 7)))] })) },
    )
  }
  return JSON.stringify({ type: 'doc', content: nodes })
}

function value(v) {
  if (v === null) return { nullValue: null }
  if (typeof v === 'boolean') return { booleanValue: v }
  if (typeof v === 'number') return { integerValue: String(v) }
  if (v instanceof Date) return { timestampValue: v.toISOString() }
  return { stringValue: v }
}

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
const pad = (n) => String(n).padStart(3, '0')

async function seed(uid) {
  const now = Date.now()
  const stamp = { updatedAt: now, syncedAt: new Date(now), deletedAt: null }
  const write = (path, data) => ({
    update: {
      name: `${DOCS}/users/${uid}/${path}`,
      fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, value(v)])),
    },
  })
  const writes = []
  for (let i = 1; i <= NOTES; i++) {
    // Every fifth note is a subpage of the one before it.
    const parentId = i % 5 === 0 ? `note${pad(i - 1)}` : null
    const title = i === 1 ? TARGET_TITLE : `${sentence(i, 3).slice(0, -1)} ${pad(i)}`
    writes.push(write(`pages/note${pad(i)}`, { title, content: noteContent(i), parentId, order: i * 1000, pinned: false, ...stamp }))
  }
  for (let i = 1; i <= TASKS; i++) {
    const done = i % 5 === 0
    writes.push(write(`tasks/task${pad(i)}`, {
      title: sentence(i + 100, 5), notes: i % 4 === 0 ? sentence(i, 12) : '', priority: i % 4,
      deadline: i % 3 === 0 ? day((i % 21) - 5) : null, targetDate: i % 2 === 0 ? day((i % 14) - 3) : null,
      estimateMin: i % 3 === 0 ? 30 : null, limitMin: null, actualMin: null, status: done ? 'done' : 'open',
      reminderAt: null, repeat: 'none', pageId: null, seriesId: null, completedAt: done ? now : null, ...stamp,
    }))
  }
  await post(`${FIRESTORE}${DOCS}:commit`, { writes }, { Authorization: 'Bearer owner' })
}

// ---------- inside the page ----------

/** Runs at the start of every document. All times are performance.now(), i.e. ms since navigation start. */
function observe(title) {
  const n = new Date()
  const p2 = (v) => String(v).padStart(2, '0')
  localStorage.setItem('lockin.review.autoOpened', `${n.getFullYear()}-${p2(n.getMonth() + 1)}-${p2(n.getDate())}`)
  const mode = localStorage.getItem('measure.mode') // 'now' | 'later' | null (not measuring)
  if (!mode) return
  const m = (window.__measure = {})
  const visible = (el) => !!el && el.getClientRects().length > 0 && el.checkVisibility({ visibilityProperty: true })
  const link = () => {
    for (const a of document.querySelectorAll('[aria-label="Pages"] a[data-tree-link]')) if (a.textContent === title) return a
    return null
  }
  const open = () => {
    if (document.querySelector('.ProseMirror')) m.error = 'an editor was on screen before the click'
    m.clickedAt = performance.now()
    link().click()
    check()
  }
  const check = () => {
    const now = performance.now()
    if (m.newPage === undefined && visible(document.querySelector('button[aria-label="New page"]'))) m.newPage = now
    if (m.title === undefined && visible(link())) {
      m.title = now
      // 'now' = as early as a person could: right after the first frame that shows the title.
      if (mode === 'now') requestAnimationFrame(() => setTimeout(open, 0))
      else setTimeout(open, 1500)
    }
    if (m.clickedAt !== undefined && m.open === undefined && visible(document.querySelector('.ProseMirror'))) {
      m.open = performance.now() - m.clickedAt
      observer.disconnect()
    }
  }
  const observer = new MutationObserver(check)
  observer.observe(document, { subtree: true, childList: true, attributes: true })
}

// ---------- one device per dist ----------

async function setUp(dir, index, cleanups) {
  const server = await serve(dir)
  cleanups.push(server.close)
  const email = `measure-${Date.now()}-${index}@test.lockin`
  const { localId: uid } = await post(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
    email, password: PASSWORD, returnSecureToken: true,
  })
  await seed(uid)

  // A real profile directory: IndexedDB, HTTP cache and V8 code cache live on disk, as for a returning user.
  const profile = mkdtempSync(join(tmpdir(), 'lockin-measure-'))
  cleanups.push(() => rmSync(profile, { recursive: true, force: true, maxRetries: 5 }))
  const context = await chromium.launchPersistentContext(profile, { ...devices['Desktop Chrome'] })
  cleanups.push(() => context.close())
  context.setDefaultTimeout(30_000)
  await context.addInitScript(observe, TARGET_TITLE)
  const page = context.pages()[0] ?? (await context.newPage())
  const problems = []
  page.on('pageerror', (err) => problems.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' || /persistence/i.test(msg.text())) problems.push(msg.text())
  })

  await page.goto(`${server.url}#/notes`)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  // "Synced" alone shows before anything is downloaded: wait for every row and both delta cursors too.
  await page.waitForFunction(
    ([uid, notes]) =>
      document.querySelectorAll('[aria-label="Pages"] a[data-tree-link]').length === notes &&
      localStorage.getItem(`lockin.cursor.${uid}.pages`) !== null &&
      localStorage.getItem(`lockin.cursor.${uid}.tasks`) !== null &&
      document.querySelector('[aria-label="Sidebar"] [aria-label="Sync status"] [role="status"]')?.textContent === 'Synced',
    [uid, NOTES],
  )
  const cdp = await context.newCDPSession(page)
  return { dir, page, cdp, problems, results: [] }
}

// ---------- measuring ----------

async function reload({ page, cdp }, mode) {
  const before = await page.evaluate((mode) => {
    localStorage.setItem('measure.mode', mode)
    history.replaceState(null, '', '#/notes')
    return performance.timeOrigin
  }, mode)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  await page.reload({ waitUntil: 'commit' })
  await page.waitForFunction((before) => performance.timeOrigin !== before && window.__measure, before, { polling: 100 })
}

async function result(page) {
  await page.waitForFunction(() => window.__measure.open !== undefined || window.__measure.error, null, { polling: 100 })
  const m = await page.evaluate(() => window.__measure)
  if (m.error) throw new Error(m.error)
  return m
}

async function startTrace(cdp) {
  const events = []
  const collect = ({ value }) => events.push(...value)
  cdp.on('Tracing.dataCollected', collect)
  await cdp.send('Tracing.start', {
    traceConfig: { includedCategories: ['devtools.timeline', 'v8', 'v8.execute', 'blink.user_timing', '__metadata'] },
    transferMode: 'ReportEvents',
  })
  return async () => {
    const done = new Promise((ok) => cdp.once('Tracing.tracingComplete', ok))
    await cdp.send('Tracing.end')
    await done
    cdp.off('Tracing.dataCollected', collect)
    return events
  }
}

/** Main-thread ms spent compiling and evaluating scripts and modules in (start, end); nested events count once. */
function scriptTime(events, start, end, pid, tid, dump) {
  const spans = []
  const open = []
  for (const e of events.filter((e) => e.pid === pid && e.tid === tid && SCRIPT_EVENTS.has(e.name)).sort((a, b) => a.ts - b.ts)) {
    if (e.ph === 'X') spans.push([e.ts, e.ts + (e.dur ?? 0), e.name])
    else if (e.ph === 'B') open.push(e)
    else if (e.ph === 'E') {
      const b = open.pop()
      if (b) spans.push([b.ts, e.ts, b.name])
    }
  }
  spans.sort((a, b) => a[0] - b[0])
  let total = 0
  let reached = start
  for (const [from, to, name] of spans) {
    const add = Math.min(to, end) - Math.max(from, reached)
    if (add <= 0) continue
    total += add
    reached = Math.min(to, end)
    if (dump) dump[name] = (dump[name] ?? 0) + add / 1000
  }
  return total / 1000
}

async function measure(device) {
  const { page, cdp } = device

  // Load 1: screen times, and a click the moment the title shows.
  await reload(device, 'now')
  const now = await result(page)

  // Load 2: script time (traced), then a click 1.5 s after the title, with tracing already off.
  const stop = await startTrace(cdp)
  await reload(device, 'later')
  await page.waitForFunction(() => window.__measure.title !== undefined, null, { polling: 100 })
  const titleAt = await page.evaluate(() => {
    performance.mark('measure-title-seen', { startTime: window.__measure.title })
    return window.__measure.title
  })
  await page.waitForFunction(() => performance.now() > window.__measure.title + 1000, null, { polling: 50 })
  const events = await stop()
  const later = await result(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })

  const mark = events.find((e) => e.name === 'measure-title-seen')
  if (!mark) throw new Error('trace lacks the title mark')
  const start = mark.ts - titleAt * 1000
  const dump = process.env.TRACE_DUMP ? {} : null
  const script = scriptTime(events, start, start + (titleAt + 1000) * 1000, mark.pid, mark.tid, dump)
  if (dump) console.log(device.dir, Object.entries(dump).map(([k, v]) => `${k}=${v.toFixed(0)}ms`).join(' '))
  if (!(script > 0)) throw new Error('trace holds no script events on the main thread')

  return { newPage: now.newPage, title: now.title, script, openLater: later.open, openNow: now.open }
}

// ---------- report ----------

const METRICS = [
  ['newPage', '"New page" visible'],
  ['title', 'note title in sidebar'],
  ['script', 'script compile+eval'],
  ['openLater', 'open note, 1.5 s later'],
  ['openNow', 'open note, at once'],
]

/** Linear interpolation between the sorted values. */
function quantile(sorted, q) {
  const at = (sorted.length - 1) * q
  const low = Math.floor(at)
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low)
}

function stats(values) {
  const s = [...values].sort((a, b) => a - b)
  return { min: s[0], q1: quantile(s, 0.25), median: quantile(s, 0.5), q3: quantile(s, 0.75), max: s[s.length - 1] }
}

function report(devices_) {
  devices_.forEach((d, i) => console.log(`[${i + 1}] ${d.dir}`))
  console.log(`\nms, median (min-max) of ${RUNS} reloads, ${THROTTLE}x CPU throttle, ${NOTES} notes, ${TASKS} tasks${COLD ? ', nothing cached' : ''}`)
  const rows = [['metric', ...devices_.map((_, i) => `[${i + 1}]`), ...devices_.slice(1).map((_, i) => `[${i + 2}] vs [1]`)]]
  for (const [key, label] of METRICS) {
    const all = devices_.map((d) => stats(d.results.map((r) => r[key])))
    const [base, ...others] = all
    rows.push([
      label,
      ...all.map((s) => `${s.median.toFixed(0)} (${s.min.toFixed(0)}-${s.max.toFixed(0)})`),
      ...others.map((s) => {
        const diff = s.median - base.median
        const signed = `${diff >= 0 ? '+' : ''}${diff.toFixed(0)}`
        const percent = `${diff >= 0 ? '+' : ''}${((diff / base.median) * 100).toFixed(0)}%`
        const overlap = s.q1 <= base.q3 && base.q1 <= s.q3
        return `${signed} (${percent})${overlap ? ' within noise' : ''}`
      }),
    ])
  }
  const widths = rows[0].map((_, c) => Math.max(...rows.map((r) => r[c].length)))
  for (const row of rows) console.log(row.map((cell, c) => cell.padEnd(widths[c])).join('  ').trimEnd())
}

// ---------- run ----------

const dirs = process.argv.slice(2)
const missing = dirs.filter((d) => !existsSync(join(d, 'index.html')))
if (dirs.length === 0 || missing.length > 0) {
  console.error(missing.length ? `no index.html in: ${missing.join(', ')}` : 'usage: node scripts/measure-start.mjs <distDir> [<distDir> ...]')
  process.exit(2)
}

const cleanups = []
let current
try {
  const list = []
  for (const [i, dir] of dirs.entries()) list.push((current = await setUp(dir, i, cleanups)))
  for (let run = 0; run < WARMUPS + RUNS; run++) {
    // Strictly alternating (A B A B), so every measurement follows one of another dist.
    for (const device of list) {
      current = device
      const r = await measure(device)
      if (run < WARMUPS) {
        const fetched = await device.page.evaluate(() =>
          performance.getEntriesByType('resource').filter((e) => /\.(js|css)$/.test(e.name) && e.transferSize > 0).map((e) => e.name),
        )
        if (fetched.length && !COLD) throw new Error(`not served from the browser cache: ${fetched.join(', ')}`)
      } else device.results.push(r)
      if (process.env.TRACE_DUMP) console.log(run, JSON.stringify(r, (_, v) => (typeof v === 'number' ? Math.round(v) : v)))
    }
  }
  const failed = list.find((d) => d.problems.length)
  if (failed) throw new Error(`the app logged errors (${failed.dir}):\n${failed.problems.slice(0, 5).join('\n')}`)
  report(list)
} catch (err) {
  console.error(`measure-start failed: ${err.stack ?? err}`)
  if (current?.problems.length) console.error(current.problems.slice(0, 5).join('\n'))
  process.exitCode = 1
} finally {
  for (const cleanup of cleanups.reverse()) await Promise.resolve().then(cleanup).catch((e) => console.error('cleanup:', e.message))
}

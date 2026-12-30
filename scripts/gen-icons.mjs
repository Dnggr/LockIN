// Draws every icon image from docs/icon/*.svg. Run it after changing one: node scripts/gen-icons.mjs
// Android's icons are vector files, changed by hand: ic_launcher_foreground.xml and ic_stat_lockin.xml.
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const full = readFileSync('docs/icon/lockin-icon.svg', 'utf8')
const small = readFileSync('docs/icon/lockin-icon-small.svg', 'utf8')
// Maskable: launchers cut their own shape, so the color fills the square and the lock stays in the middle 80 %.
const maskable = full
  .replace(/<rect id="Background"[^>]*\/>/, '<rect width="512" height="512" fill="#6366F1"/><g transform="translate(38.4 41.8) scale(0.85)">')
  .replace('</svg>', '</g></svg>')

const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }))
const page = await browser.newPage()
async function png(svg, size) {
  await page.setViewportSize({ width: size, height: size })
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  await page.setContent(`<style>body{margin:0}img{display:block}</style><img width="${size}" height="${size}" src="${src}">`)
  await page.locator('img').evaluate((img) => img.decode())
  return page.screenshot({ omitBackground: true })
}

/** An .ico holding one PNG per size, so Windows never shrinks the detailed icon to 16 pixels. */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(images.length, 4)
  let offset = head.length
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i
    head[at] = head[at + 1] = size % 256 // 0 means 256
    head.writeUInt16LE(1, at + 4)
    head.writeUInt16LE(32, at + 6)
    head.writeUInt32LE(data.length, at + 8)
    head.writeUInt32LE(offset, at + 12)
    offset += data.length
  })
  return Buffer.concat([head, ...images.map((i) => i.data)])
}

const sizes = []
for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) sizes.push({ size, data: await png(size < 48 ? small : full, size) })
writeFileSync('build/icon.ico', ico(sizes))
for (const [file, svg, size] of [
  ['build/icon.png', full, 512],
  ['build/tray.png', small, 24],
  ['build/tray@2x.png', small, 48],
  ['public/favicon.png', full, 512],
  ['public/favicon-small.png', small, 64],
  ['public/icon-192.png', full, 192],
  ['public/icon-maskable.png', maskable, 512],
]) writeFileSync(file, await png(svg, size))
await browser.close()

// Regenerates the E2E photo fixtures (real JPEGs drawn in a browser canvas). Run: node tests/fixtures/generate.mjs
//   wall-baseline.jpg   move-in wall (no EXIF)
//   wall-moveout.jpg    the same wall, same framing, with a new scuff (no EXIF)
//   exif-dated.jpg      camera-roll photo with EXIF DateTimeOriginal 2023:08:30 14:05:00 and OffsetTimeOriginal +05:30
//   exif-stripped.jpg   the same photo with no metadata (as WhatsApp sends it)
import { existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const dir = dirname(fileURLToPath(import.meta.url))
const executablePath = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find((p) => existsSync(p))

const browser = await chromium.launch({ executablePath, headless: true })
const page = await browser.newPage()
const draw = (kind) =>
  page.evaluate(async (kind) => {
    const c = document.createElement('canvas')
    c.width = 960
    c.height = 720
    const g = c.getContext('2d')
    if (kind === 'room') {
      g.fillStyle = '#dfe7ea'; g.fillRect(0, 0, 960, 720)
      g.fillStyle = '#c9b48f'; g.fillRect(0, 520, 960, 200)
      g.fillStyle = '#7d8b91'; g.fillRect(380, 160, 200, 250)
      g.fillStyle = '#2f3b40'; g.font = '28px sans-serif'; g.fillText('Bathroom mirror · camera roll', 32, 52)
    } else {
      g.fillStyle = '#e8e1d4'; g.fillRect(0, 0, 960, 720)
      g.fillStyle = '#b58f63'; g.fillRect(0, 560, 960, 160)
      g.fillStyle = '#8a7f72'; g.beginPath(); g.arc(640, 240, 6, 0, 7); g.arc(670, 248, 6, 0, 7); g.fill()
      if (kind === 'moveout') { g.fillStyle = 'rgba(70,60,50,0.75)'; g.fillRect(260, 330, 170, 22) }
      g.fillStyle = '#4a4338'; g.font = '28px sans-serif'; g.fillText(kind === 'moveout' ? 'Living room wall · MOVE-OUT' : 'Living room wall · MOVE-IN', 32, 52)
    }
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9))
    return Array.from(new Uint8Array(await blob.arrayBuffer()))
  }, kind)

/** Splices an EXIF APP1 segment (DateTimeOriginal + OffsetTimeOriginal) in right after the JPEG SOI marker. */
function withExif(jpeg, dateTimeOriginal, offset) {
  const ascii = (s) => [...s].map((ch) => ch.charCodeAt(0)).concat(0)
  const u16 = (n) => [(n >> 8) & 0xff, n & 0xff]
  const u32 = (n) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]
  const entries = [{ tag: 0x9003, data: ascii(dateTimeOriginal) }, { tag: 0x9011, data: ascii(offset) }]
  const ifd0Offset = 8
  const exifIfdOffset = ifd0Offset + 2 + 12 + 4
  let cursor = exifIfdOffset + 2 + entries.length * 12 + 4
  const ifd0 = [...u16(1), ...u16(0x8769), ...u16(4), ...u32(1), ...u32(exifIfdOffset), ...u32(0)]
  const exifEntries = []
  const values = []
  for (const e of entries) {
    exifEntries.push(...u16(e.tag), ...u16(2), ...u32(e.data.length), ...u32(cursor))
    values.push(...e.data)
    cursor += e.data.length
  }
  const tiff = [0x4d, 0x4d, 0x00, 0x2a, ...u32(ifd0Offset), ...ifd0, ...u16(entries.length), ...exifEntries, ...u32(0), ...values]
  const app1 = [0xff, 0xe1, ...u16(2 + 6 + tiff.length), 0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('not a JPEG')
  return Uint8Array.from([0xff, 0xd8, ...app1, ...jpeg.slice(2)])
}

const baseline = await draw('baseline')
const moveout = await draw('moveout')
const room = await draw('room')
writeFileSync(join(dir, 'wall-baseline.jpg'), Uint8Array.from(baseline))
writeFileSync(join(dir, 'wall-moveout.jpg'), Uint8Array.from(moveout))
writeFileSync(join(dir, 'exif-stripped.jpg'), Uint8Array.from(room))
writeFileSync(join(dir, 'exif-dated.jpg'), withExif(room, '2023:08:30 14:05:00', '+05:30'))
await browser.close()
console.log('wrote 4 fixtures')

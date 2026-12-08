// Generates the demo workspace's placeholder photos (SVG) and their SHA-256 manifest.
// Output is deterministic. Run: node scripts/gen-demo-assets.mjs
// The SVGs are illustrations standing in for photos; the app labels the workspace as a simulation.
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'public', 'demo')
mkdirSync(outDir, { recursive: true })

const frame = (title, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600" role="img" aria-label="${title}">\n` +
  `<title>${title}</title>\n${body}\n</svg>\n`

const scuff = '<path d="M250 250 q30 -20 60 5 t55 -8 l10 14 q-30 22 -62 4 t-60 6 z" fill="#8a7f72" opacity="0.7"/>'
const nails = '<circle cx="520" cy="190" r="4" fill="#5b5249"/><circle cx="548" cy="196" r="4" fill="#5b5249"/>'
const burn = '<ellipse cx="430" cy="395" rx="46" ry="22" fill="#3b2a20" opacity="0.85"/><ellipse cx="430" cy="395" rx="26" ry="11" fill="#1f130c"/>'
const grout = '<path d="M120 470 h560" stroke="#9a8b55" stroke-width="10" opacity="0.75"/><path d="M300 440 v60 M500 440 v60" stroke="#9a8b55" stroke-width="8" opacity="0.7"/>'

const scenes = {
  'living-move-in': frame(
    'Living room wall, move-in: scuff mark and two nail holes',
    `<rect width="800" height="600" fill="#e8e1d4"/><rect y="470" width="800" height="130" fill="#b58f63"/>${scuff}${nails}<text x="24" y="40" font-family="sans-serif" font-size="22" fill="#4a4338">Living room · wall · MOVE-IN</text>`,
  ),
  'living-move-out': frame(
    'Living room wall, move-out: same scuff mark and nail holes',
    `<rect width="800" height="600" fill="#e3dccb"/><rect y="470" width="800" height="130" fill="#b08a5e"/>${scuff}${nails}<text x="24" y="40" font-family="sans-serif" font-size="22" fill="#4a4338">Living room · wall · MOVE-OUT</text>`,
  ),
  'kitchen-move-in': frame(
    'Kitchen countertop, move-in: burn mark by the stove',
    `<rect width="800" height="600" fill="#d9dde0"/><rect y="340" width="800" height="120" fill="#a9a095"/><rect y="460" width="800" height="140" fill="#6d727a"/>${burn}<text x="24" y="40" font-family="sans-serif" font-size="22" fill="#33383d">Kitchen · countertop · MOVE-IN</text>`,
  ),
  'kitchen-move-out': frame(
    'Kitchen countertop, move-out: the same burn mark',
    `<rect width="800" height="600" fill="#d9dde0"/><rect y="340" width="800" height="120" fill="#a59c91"/><rect y="460" width="800" height="140" fill="#6d727a"/>${burn}<text x="24" y="40" font-family="sans-serif" font-size="22" fill="#33383d">Kitchen · countertop · MOVE-OUT</text>`,
  ),
  'bedroom-move-in': frame(
    'Bedroom window, move-in: aged yellowed blinds',
    `<rect width="800" height="600" fill="#ddd6e3"/><rect x="200" y="90" width="400" height="360" fill="#9ec3de"/>${Array.from({ length: 12 }, (_, i) => `<rect x="200" y="${90 + i * 30}" width="400" height="22" fill="#d8c98a"/>`).join('')}<text x="24" y="40" font-family="sans-serif" font-size="22" fill="#3d3745">Bedroom · window blinds · MOVE-IN</text>`,
  ),
  'bedroom-move-out': frame(
    'Bedroom window, move-out: same blinds, one slat bent',
    `<rect width="800" height="600" fill="#d8d1de"/><rect x="200" y="90" width="400" height="360" fill="#9ec3de"/>${Array.from({ length: 12 }, (_, i) => `<rect x="200" y="${90 + i * 30}" width="400" height="22" fill="#d2c280"/>`).join('')}<rect x="330" y="240" width="140" height="22" fill="#b3a35f" transform="rotate(-4 400 251)"/><text x="24" y="40" font-family="sans-serif" font-size="22" fill="#3d3745">Bedroom · window blinds · MOVE-OUT</text>`,
  ),
  'bathroom-move-in': frame(
    'Bathroom tub surround, move-in: grout staining',
    `<rect width="800" height="600" fill="#dfeaec"/><rect x="100" y="240" width="600" height="260" fill="#f4f7f8" stroke="#b7c5c9" stroke-width="4"/>${grout}<rect x="580" y="120" width="120" height="10" fill="#8f979b"/><text x="24" y="40" font-family="sans-serif" font-size="22" fill="#2f4347">Bathroom · tub surround · MOVE-IN</text>`,
  ),
  'bathroom-move-out': frame(
    'Bathroom tub surround, move-out: grout staining and a broken towel rail',
    `<rect width="800" height="600" fill="#dfeaec"/><rect x="100" y="240" width="600" height="260" fill="#f4f7f8" stroke="#b7c5c9" stroke-width="4"/>${grout}<rect x="580" y="120" width="70" height="10" fill="#8f979b"/><rect x="640" y="140" width="60" height="10" fill="#8f979b" transform="rotate(25 640 145)"/><text x="24" y="40" font-family="sans-serif" font-size="22" fill="#2f4347">Bathroom · tub surround · MOVE-OUT</text>`,
  ),
}

const manifest = {}
for (const [name, svg] of Object.entries(scenes)) {
  writeFileSync(join(outDir, `${name}.svg`), svg, { encoding: 'utf8' })
  const bytes = Buffer.from(svg, 'utf8')
  manifest[name] = {
    file: `/demo/${name}.svg`,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
  }
}

const ts =
  '// GENERATED by scripts/gen-demo-assets.mjs. Do not edit by hand.\n' +
  'export const DEMO_ASSETS = ' +
  JSON.stringify(manifest, null, 2) +
  ' as const\n\n' +
  'export type DemoAssetKey = keyof typeof DEMO_ASSETS\n'
mkdirSync(join(root, 'src', 'lib', 'demo'), { recursive: true })
writeFileSync(join(root, 'src', 'lib', 'demo', 'assets.generated.ts'), ts, { encoding: 'utf8' })
console.log(`wrote ${Object.keys(scenes).length} SVGs and src/lib/demo/assets.generated.ts`)

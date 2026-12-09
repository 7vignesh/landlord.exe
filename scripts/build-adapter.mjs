// Builds the Amplify Node.js adapter artifact.
//
// Two Windows/CI hazards are avoided here:
//  1. The adapter's dependency tracer (@vercel/nft) follows the AWS SDK's ~/.aws resolution and
//     turns it into a glob of the real home directory, which can hang and copy private files.
//  2. This workspace is on ReFS (Dev Drive), where renaming the staging folder to `.amplify`
//     fails with EPERM.
//
// The server bundle is self-contained (Vite bundles the SDK), so the artifact is built in a small
// temporary staging directory with tracing off, then copied into the project's `.amplify`.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const run = (cmd, args, options = {}) => {
  const result = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', ...options })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const shell = process.platform === 'win32'

// 1. Build the SPA and the self-contained server bundle.
run(npm, ['run', 'build'], { shell })

// 2. Stage only what the artifact needs.
const staging = join(tmpdir(), 'cleardeposit-adapter-staging')
const emptyHome = join(tmpdir(), 'cleardeposit-adapter-home')
for (const dir of [staging, emptyHome]) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
}
cpSync(join(root, 'dist'), join(staging, 'dist'), { recursive: true })
cpSync(join(root, 'dist-server'), join(staging, 'dist-server'), { recursive: true })
cpSync(join(root, 'amplify.jsonc'), join(staging, 'amplify.jsonc'))
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
writeFileSync(
  join(staging, 'package.json'),
  `${JSON.stringify({ name: pkg.name, private: true, version: pkg.version, type: 'module' }, null, 2)}\n`,
)

// 3. Package without tracing (the server bundle has no runtime imports to resolve).
const cli = join(root, 'node_modules', '@aws-amplifygen3', 'adapter-nodejs', 'dist', 'bundle', 'cli.mjs')
run(process.execPath, [cli, 'build', staging, '--entrypoint', 'dist-server/index.js', '--route', '/api', '--static-dir', 'dist', '--no-trace'], {
  env: { ...process.env, HOME: emptyHome, USERPROFILE: emptyHome, HOMEPATH: emptyHome },
})

// 4. Copy the finished artifact into the project (copy, not rename: this works on ReFS).
const built = join(staging, '.amplify')
if (!existsSync(join(built, 'deployment-manifest.json'))) throw new Error('The adapter did not produce a deployment manifest.')
const target = join(root, '.amplify')
rmSync(target, { recursive: true, force: true })
cpSync(built, target, { recursive: true })
console.log(`[adapter] artifact ready: ${join(target, 'compute', 'default', 'index.js')}`)

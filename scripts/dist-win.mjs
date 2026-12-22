// Builds the Windows installer (NSIS) into release/. Run after `npm run build:electron`.
// electron-builder needs Wine to make NSIS installers on Linux. If Wine is missing, the build
// runs inside electron-builder's official Docker image instead, so nothing is installed system-wide.
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'

const args = ['electron-builder', '--win', 'nsis', '--x64']
const has = (cmd) => spawnSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' }).status === 0

function run(cmd, argv) {
  const r = spawnSync(cmd, argv, { stdio: 'inherit' })
  if (r.error) throw r.error
  process.exit(r.status ?? 1)
}

// Through Node, not npx: on Windows npx is a .cmd file, which spawnSync cannot start without a shell.
if (process.platform === 'win32' || has('wine')) run(process.execPath, [join('node_modules', 'electron-builder', 'cli.js'), ...args.slice(1)])

if (!has('docker')) {
  console.error('dist:win needs Wine or Docker on Linux. Install either one, then run it again.')
  process.exit(1)
}

const cache = join(homedir(), '.cache', 'lockin-winbuild')
spawnSync('mkdir', ['-p', cache])
run('docker', [
  'run', '--rm',
  '--user', `${process.getuid()}:${process.getgid()}`,
  '-e', 'HOME=/cache',
  '-e', 'ELECTRON_CACHE=/cache/electron',
  '-e', 'ELECTRON_BUILDER_CACHE=/cache/electron-builder',
  '-v', `${process.cwd()}:/project`,
  '-v', `${cache}:/cache`,
  '-w', '/project',
  'electronuserland/builder:wine',
  'npx', ...args,
])

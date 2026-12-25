// Builds the release APK and puts it in release/LockIN-<version>.apk. Run via: npm run android:apk
// Signed when LOCKIN_KEYSTORE and LOCKIN_KEYSTORE_PASSWORD are set; Android installs only signed APKs.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const win = process.platform === 'win32'
const run = spawnSync(win ? 'gradlew.bat' : './gradlew', ['assembleRelease', '--no-daemon'], { cwd: 'android', stdio: 'inherit', shell: win })
if (run.status !== 0) process.exit(run.status ?? 1)

const dir = 'android/app/build/outputs/apk/release'
const signed = existsSync(`${dir}/app-release.apk`) && !!process.env.LOCKIN_KEYSTORE
mkdirSync('release', { recursive: true })
const out = `release/LockIN-${version}${signed ? '' : '-unsigned'}.apk`
copyFileSync(`${dir}/${signed ? 'app-release' : 'app-release-unsigned'}.apk`, out)
console.log(`Built ${out}`)

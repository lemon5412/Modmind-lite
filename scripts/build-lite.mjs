import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const require = createRequire(import.meta.url)
const env = { ...process.env, MODMIND_EDITION: 'lite' }

function run(script, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, env, stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run('scripts/verify-workspace.mjs')
run('scripts/verify-gradle-wrapper.mjs')
run('scripts/prepare-bundled-studios.mjs')
run('scripts/build-feature-plugins.mjs', '--only=testing,shader-testing')
run(path.join(path.dirname(require.resolve('electron-vite/package.json')), 'bin/electron-vite.js'), 'build', '--outDir', 'out-lite')
if (process.argv.includes('--package')) {
  run(require.resolve('electron-builder/cli.js'), '--config', 'build/lite.cjs', '--win', '--dir', '--x64', '--publish', 'never')
  run('scripts/package-lite-windows.mjs')
}

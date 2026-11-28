import { spawnSync } from 'node:child_process'
import { createWriteStream, promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import archiver from 'archiver'
import extractZip from 'extract-zip'
import liteConfig from '../build/lite.cjs'

const root = path.resolve(import.meta.dirname, '..')
const release = path.join(root, liteConfig.directories.output)
const unpacked = path.resolve(process.argv[2] || path.join(release, 'win-unpacked'))
const runtime = '程序文件'
const executable = 'ModMind 极速版.exe'
const version = liteConfig.extraMetadata.version
const archivePath = path.join(release, `ModMind-Lite-${version}-win-x64.zip`)
await fs.access(path.join(unpacked, 'ModMind Lite.exe'))
await fs.access(path.join(unpacked, 'resources', 'app.asar'))

const work = await fs.mkdtemp(path.join(os.tmpdir(), 'modmind-lite-launcher-'))
const partial = path.join(release, `.modmind-${path.basename(work)}.zip`)
try {
  const windows = process.platform === 'win32'
  const compiler = windows ? path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe') : 'mcs'
  const launcher = path.join(work, executable)
  const options = ['-target:winexe', '-platform:anycpu', '-optimize+', '-r:System.Windows.Forms.dll', '-win32icon:' + path.join(root, 'resources', 'icon.ico'), '-out:' + launcher, path.join(root, 'build', 'LiteLauncher.cs')]
  if (windows) options.unshift('-nologo', '-codepage:65001')
  const compiled = spawnSync(compiler, options, { cwd: root, stdio: 'inherit', windowsHide: true })
  if (compiled.error) throw compiled.error
  if (compiled.status !== 0) throw new Error('启动程序编译失败')

  const zip = archiver('zip', { zlib: { level: 6 } })
  zip.on('warning', error => zip.destroy(error))
  const written = pipeline(zip, createWriteStream(partial, { flags: 'wx' }))
  zip.file(launcher, { name: executable })
  zip.directory(unpacked, runtime)
  await Promise.all([zip.finalize(), written])
  await fs.rename(partial, archivePath)
  console.log(archivePath)
  const staged = await fs.mkdtemp(path.join(release, '.modmind-portable-'))
  try {
    await extractZip(archivePath, { dir: staged })
    for (const file of [executable, path.join(runtime, 'ModMind Lite.exe'), path.join(runtime, 'resources', 'app.asar')]) {
      await fs.access(path.join(staged, file))
    }
    // A rebuild of the same version can coexist with an already running copy.
    for (let copy = 1; ; copy++) {
      const suffix = copy === 1 ? '' : ` (${copy})`
      const folder = path.join(release, `ModMind 极速版 ${version}${suffix}`)
      try {
        await fs.rename(staged, folder)
      } catch (error) {
        if (['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(error.code) && await fs.stat(folder).then(() => true, () => false)) continue
        throw error
      }
      console.log(path.join(folder, executable))
      break
    }
  } finally {
    await fs.rm(staged, { recursive: true, force: true })
  }
} finally {
  await fs.rm(partial, { force: true })
  await fs.rm(work, { recursive: true, force: true })
}


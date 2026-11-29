import { createHash, randomUUID } from 'node:crypto'
import { constants, promises as fs } from 'node:fs'
import path from 'node:path'
import { artifactHash } from './creationBuildEvidence'
import { readModJarIdentities } from './jarInspection'
import type { ProjectInfo } from '../shared/types'
import { scopedFilePath } from './scopedFilePath'

type VersionFile = {
  id?: string; inheritsFrom?: string; clientVersion?: string; jar?: string; mainClass?: string
  patches?: { id?: string; version?: string }[]; libraries?: { name?: string }[]
  arguments?: { game?: unknown[] }
}
const vanilla = (id?: string) => typeof id === 'string' && /^(?:(?:1|[2-9]\d)\.\d+(?:\.\d+)?(?:-(?:pre|rc)\d+)?|\d{2}w\d{2}[a-z])$/i.test(id) ? id : undefined

export async function matchingInstances(library: string, project: Pick<ProjectInfo, 'minecraftVersion' | 'loader'>): Promise<string[]> {
  const versions = path.join(library, 'versions')
  const dirs = await fs.readdir(versions, { withFileTypes: true })
  const names = new Set(dirs.filter(d => d.isDirectory() && !d.isSymbolicLink()).map(d => d.name))
  const cache = new Map<string, VersionFile>()
  async function load(id: string): Promise<VersionFile> {
    if (!names.has(id)) return {}
    const cached = cache.get(id)
    if (cached) return cached
    const target = await scopedFilePath(versions, id + '/' + id + '.json')
    const stat = await fs.stat(target)
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) return {}
    const manifest = JSON.parse((await fs.readFile(target, 'utf8')).replace(/^\uFEFF/, '')) as VersionFile
    cache.set(id, manifest)
    return manifest
  }
  const matches: string[] = []
  for (const id of names) {
    try {
      let next: string | undefined = id, version: string | undefined, loader: string | undefined
      const visited = new Set<string>()
      while (next && !visited.has(next) && visited.size < 12) {
        visited.add(next)
        const m: VersionFile = await load(next)
        const patches = Array.isArray(m.patches) ? m.patches : []
        const libs = (Array.isArray(m.libraries) ? m.libraries : []).map(l => l?.name ?? '')
        const args = Array.isArray(m.arguments?.game) ? m.arguments.game : []
        const mcArg = args.indexOf('--fml.mcVersion')
        const indicators = [...libs, ...patches.map(p => p?.id ?? ''), m.mainClass ?? ''].join('\n').toLowerCase()
        if (!loader) {
          if (/net\.neoforged:|^neoforge$/m.test(indicators)) loader = 'neoforge'
          else if (/org\.quiltmc:quilt-loader:|^quilt$/m.test(indicators)) loader = 'quilt'
          else if (/net\.fabricmc:fabric-loader:|net\.fabricmc\.loader|^fabric$/m.test(indicators)) loader = 'fabric'
          else if (/net\.minecraftforge:forge:|^forge$/m.test(indicators)) loader = 'forge'
        }
        version ??= vanilla(m.clientVersion) ?? vanilla(patches.find(p => p?.id === 'game' || p?.id === 'minecraft')?.version)
          ?? vanilla(mcArg >= 0 ? String(args[mcArg + 1]) : undefined) ?? vanilla(m.inheritsFrom) ?? vanilla(m.jar)
          ?? vanilla(libs.find(l => /^net\.minecraftforge:forge:/.test(l))?.split(':')[2]?.split('-')[0])
          ?? vanilla(libs.find(l => l.startsWith('net.fabricmc:intermediary:'))?.split(':')[2])
          ?? vanilla(m.id)
        next = typeof m.inheritsFrom === 'string' && names.has(m.inheritsFrom) ? m.inheritsFrom : undefined
      }
      if (version === project.minecraftVersion && loader === project.loader) matches.push(id)
    } catch { /* Ignore invalid or incomplete instance manifests in this library. */ }
  }
  return matches.sort((a,b) => a.localeCompare(b, 'zh-CN', { numeric: true }))
}

export function testJarName(project: Pick<ProjectInfo, 'path' | 'namespace'>): string {
  const id = createHash('sha256').update(path.resolve(project.path).toLowerCase()).digest('hex').slice(0, 10)
  return 'modmind-' + project.namespace.replace(/[^a-z0-9_-]/gi, '_').slice(0, 64) + '-' + id + '.jar'
}

export async function installTestJar(source: string, gameDirectory: string, name: string, ownedHash?: string): Promise<string> {
  if (!/^[a-z0-9_-]+\.jar$/i.test(name)) throw new Error('无效的测试模组文件名')
  const mods = await scopedFilePath(gameDirectory, 'mods')
  await fs.mkdir(mods, { recursive: true })
  const dest = await scopedFilePath(mods, name)
  const ids = new Set((await readModJarIdentities(source)).map(mod => mod.id))
  if (!ids.size) throw new Error('构建文件中未找到 Java 模组元数据')
  for (const file of await fs.readdir(mods, { withFileTypes: true })) {
    if (file.name.toLowerCase() === name.toLowerCase() || !/\.jar$/i.test(file.name) || !file.isFile()) continue
    const others = await readModJarIdentities(path.join(mods, file.name))
    if (others.some(mod => ids.has(mod.id))) throw new Error('实例里已有同 ID 的模组 ' + file.name + '。请在启动器中禁用旧版或选择其他实例。')
  }
  const temp = path.join(mods, '.modmind-' + randomUUID() + '.part')
  try {
    await fs.copyFile(source, temp, constants.COPYFILE_EXCL)
    const hash = await artifactHash(temp)
    let existing: string | undefined
    try { existing = await artifactHash(dest) } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e }
    if (existing && existing !== ownedHash && existing !== hash) throw new Error('目标 JAR 已被其他程序修改，请在启动器中核对该文件。')
    if (existing !== hash) {
      if (existing) await fs.rename(temp, dest)
      else {
        try { await fs.link(temp, dest) }
        catch (e) {
          if (!['ENOTSUP','EPERM','EOPNOTSUPP','ENOSYS'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
          await fs.copyFile(temp, dest, constants.COPYFILE_EXCL)
        }
      }
    }
    return hash
  } finally { await fs.rm(temp, { force: true }) }
}

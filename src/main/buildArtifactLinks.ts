import path from 'node:path'
import { promises as fs } from 'node:fs'
import type { BuildArtifactLink, CreationBuild } from '../shared/creationFeedback'
import { scopedFilePath } from './scopedFilePath'
import { artifactHash } from './creationBuildEvidence'

function linkFor(root: string, build: CreationBuild): BuildArtifactLink | undefined {
  if (build.status !== 'built' || !build.taskId || !build.sha256 || !/^[a-f0-9]{64}$/i.test(build.sha256)) return
  const file = path.relative(root, build.path).split(path.sep).join('/')
  if (!file || file.startsWith('../') || path.isAbsolute(file) || file.includes(':') || !/\.(jar|zip|mrpack|mcaddon|mcpack)$/i.test(file)) return
  return { id: build.id, turnId: build.taskId, runId: build.runId, path: file, sha256: build.sha256 }
}

export async function buildArtifactList(root: string, builds: CreationBuild[]): Promise<BuildArtifactLink[]> {
  const latest = new Map<string, CreationBuild>()
  for (const build of builds) if (build.taskId) latest.set(build.taskId, build)
  const links = await Promise.all([...latest.values()].map(async build => {
    const link = linkFor(root, build)
    if (!link) return
    try {
      const stat = await fs.stat(await scopedFilePath(root, link.path))
      if (stat.isFile()) return { ...link, size: stat.size }
    } catch { /* Old projects can retain receipts for files that have been moved. */ }
  }))
  return links.filter(link => link !== undefined)
}

export async function resolveBuildArtifact(root: string, builds: CreationBuild[], id: string): Promise<string> {
  const build = builds.find(item => item.id === id)
  const link = build && linkFor(root, build)
  if (!link) throw new Error('找不到这次构建的成品记录')
  const file = await scopedFilePath(root, link.path)
  if (await artifactHash(file).catch(() => '') !== link.sha256) throw new Error('这份成品已移动或被后续构建替换，请打开最新的构建结果')
  return file
}

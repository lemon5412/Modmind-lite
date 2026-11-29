import { promises as fs } from 'node:fs'
import { archiveEntries } from './archiveInspection'
import { verifiedDownload, type DownloadSource } from './downloadService'
import type { LiteRelease } from './liteReleaseCheck'

export async function downloadLiteRelease(release: LiteRelease, destination: string) {
  const sources: DownloadSource[] = []
  if (release.officialUrl) sources.push({ id: 'official', label: '官网', url: release.officialUrl })
  if (release.githubUrl) sources.push({ id: 'github', label: 'GitHub', url: release.githubUrl })
  return verifiedDownload.download({
    destination, sources, retriesPerSource: 1, headersTimeoutMs: 15_000, stallTimeoutMs: 30_000,
    activityLabel: 'ModMind 极速版 ' + release.latestVersion,
    expectedHash: release.sha256 ? { algorithm: 'sha256', value: release.sha256 } : undefined,
    validate: async file => {
      if (release.assetSize && (await fs.stat(file)).size !== release.assetSize) throw new Error('便携包大小与发布记录不符')
      const entries = await archiveEntries(file)
      for (const required of ['ModMind 极速版.exe', '程序文件/ModMind Lite.exe', '程序文件/resources/app.asar']) {
        if (!entries.includes(required)) throw new Error('下载的文件缺少极速版组件：' + required)
      }
    }
  })
}

import type { AppVersionCheckResult } from '../shared/types'
import { compareSemanticAppVersions, decideAppUpdate } from './appUpdatePolicy'
import { isIP } from 'node:net'

const repository = 'lemon5412/Modmind-lite'
const api = `https://api.github.com/repos/${repository}/releases`

type Fetcher = (url: string, init: RequestInit) => Promise<Response>
export interface LiteRelease extends AppVersionCheckResult {
  officialUrl?: string
  githubUrl?: string
  sha256?: string
  assetSize?: number
}
export const liteDownloadsPage = 'https://ether-studio.top/downloads'

export async function checkGithubLiteRelease(currentVersion: string, fetcher: Fetcher): Promise<LiteRelease> {
  const options = {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ModMind-Lite' },
    signal: AbortSignal.timeout(12_000)
  }
  const response = await fetcher(api + '/latest', options)
  if (response.status === 404) {
    // GitHub also returns 404 for inaccessible repositories. Check that its release list is public.
    const list = await fetcher(api + '?per_page=1', options)
    if (list.ok && Array.isArray(await list.json())) {
      const current = decideAppUpdate(currentVersion, currentVersion)
      if (!current) throw new Error('无法识别当前客户端版本')
      return { ...current, portableRelease: 'unpublished' }
    }
    throw new Error('暂时无法读取极速版的 GitHub Releases')
  }
  if (!response.ok) throw new Error(`GitHub 检查更新失败（HTTP ${response.status}）`)
  const release = await response.json()
  const tag = release?.tag_name
  if (typeof tag !== 'string' || !/^v?\d+\.\d+\.\d+$/.test(tag) || release.draft !== false || release.prerelease !== false) {
    throw new Error('GitHub Release 缺少有效的正式版本号')
  }
  const latestVersion = tag.replace(/^v/, '')
  const decision = decideAppUpdate(currentVersion, latestVersion)
  if (!decision) throw new Error('无法比较极速版版本号')
  const name = `ModMind-Lite-${latestVersion}-win-x64.zip`
  const url = `https://github.com/${repository}/releases/download/${tag}/${name}`
  const ready = Array.isArray(release.assets) && release.assets.find((asset: { name?: string; state?: string; size?: number; browser_download_url?: string } | null) =>
    asset?.name === name && asset.state === 'uploaded' && Number(asset.size) > 0 && asset.browser_download_url === url)
  return { ...decision, portableRelease: ready ? 'ready' : 'missing-asset', downloadUrl: ready ? url : undefined,
    githubUrl: ready ? url : undefined, assetSize: ready ? Number(ready.size) : undefined,
    sha256: typeof ready?.digest === 'string' ? /^sha256:([a-f0-9]{64})$/i.exec(ready.digest)?.[1] : undefined }
}

async function officialPackage(fetcher: Fetcher) {
  const response = await fetcher(liteDownloadsPage, { headers: { Accept: 'text/html', 'Accept-Language': 'zh-CN' }, signal: AbortSignal.timeout(5000) })
  if (!response.ok) return
  const { load } = await import('cheerio')
  const $ = load(await response.text())
  const label = $('span').filter((_, el) => $(el).text().normalize('NFKC').replace(/\s/g, '').toLowerCase() === 'modmind极速版(测试中)')
  if (label.length !== 1) return
  const href = label.parent().siblings('a[href]').attr('href')
  if (!href) return
  const url = new URL(href, liteDownloadsPage)
  const host = url.hostname
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') ||
      !host.includes('.') || isIP(host) || /(?:^|\.)(?:github\.com|githubusercontent\.com|localhost|local|internal)$/i.test(host)) return
  const file = decodeURIComponent(url.pathname.split('/').pop() || '')
  const version = /^ModMind-Lite-(\d+\.\d+\.\d+)-win-x64\.zip$/i.exec(file)?.[1]
  return { url: url.href, version }
}

export async function checkLiteRelease(currentVersion: string, fetcher: Fetcher = fetch): Promise<LiteRelease> {
  const [github, official] = await Promise.allSettled([checkGithubLiteRelease(currentVersion, fetcher), officialPackage(fetcher)])
  const mirror = official.status === 'fulfilled' ? official.value : undefined
  const release = github.status === 'fulfilled' ? github.value : undefined
  const decision = mirror?.version && decideAppUpdate(currentVersion, mirror.version)
  if (mirror && decision && (!release || release.portableRelease === 'unpublished' || compareSemanticAppVersions(decision.latestVersion, release.latestVersion) === 1)) {
    return { ...decision, portableRelease: 'ready', officialUrl: mirror.url, downloadUrl: mirror.url }
  }
  if (!release) throw github.status === 'rejected' ? github.reason : new Error('无法检查极速版更新')
  // A stable OSS object key (or signed URL) can represent any build. Only pair it with a known digest.
  if (mirror && (mirror.version === release.latestVersion || (!mirror.version && release.sha256))) {
    return { ...release, portableRelease: 'ready', officialUrl: mirror.url, downloadUrl: mirror.url }
  }
  return release
}

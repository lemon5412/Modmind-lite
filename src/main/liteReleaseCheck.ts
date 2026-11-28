import type { AppVersionCheckResult } from '../shared/types'
import { decideAppUpdate } from './appUpdatePolicy'

const repository = 'lemon5412/Modmind-lite'
const api = `https://api.github.com/repos/${repository}/releases`

export async function checkLiteRelease(currentVersion: string, fetcher: (url: string, init: RequestInit) => Promise<Response> = fetch): Promise<AppVersionCheckResult> {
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
  const ready = Array.isArray(release.assets) && release.assets.some((asset: { name?: string; state?: string; size?: number; browser_download_url?: string } | null) =>
    asset?.name === name && asset.state === 'uploaded' && Number(asset.size) > 0 && asset.browser_download_url === url)
  return { ...decision, portableRelease: ready ? 'ready' : 'missing-asset', downloadUrl: ready ? url : undefined }
}

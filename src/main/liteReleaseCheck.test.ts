import { describe, expect, it, vi } from 'vitest'
import { checkGithubLiteRelease as checkLiteRelease, checkLiteRelease as checkBoth, liteDownloadsPage } from './liteReleaseCheck'

const name = 'ModMind-Lite-2.0.10-win-x64.zip'
const asset = { name, state: 'uploaded', size: 20, browser_download_url: 'https://github.com/lemon5412/Modmind-lite/releases/download/v2.0.10/' + name }
const release = { tag_name: 'v2.0.10', draft: false, prerelease: false, assets: [asset] }
const reply = (value: unknown) => async () => Response.json(value)

describe('Lite portable GitHub releases', () => {
  it('offers the exact Windows asset for a newer stable version', async () => {
    expect(await checkLiteRelease('2.0.6', reply(release))).toMatchObject({ updateAvailable: true, latestVersion: '2.0.10', downloadUrl: asset.browser_download_url })
  })
  it.each(['2.0.10', '2.1.0'])('never offers a reinstall or downgrade to %s', async current => {
    expect((await checkLiteRelease(current, reply(release))).updateAvailable).toBe(false)
  })
  it.each([[], [{ ...asset, state: 'new' }], [{ ...asset, name: 'Source code.zip' }], [{ ...asset, browser_download_url: 'https://example.com/app.zip' }]])('requires a published asset from this repo', async (...assets) => {
    expect(await checkLiteRelease('2.0.6', reply({ ...release, assets }))).toMatchObject({ portableRelease: 'missing-asset', downloadUrl: undefined })
  })
  it.each([{ draft: true }, { prerelease: true }, { tag_name: 'nightly' }])('rejects an ineligible latest release', async patch => {
    await expect(checkLiteRelease('2.0.6', reply({ ...release, ...patch }))).rejects.toThrow('正式版本号')
  })
  it('distinguishes an empty public release list from a missing repository', async () => {
    const missing = () => new Response(null, { status: 404 })
    const fetcher = vi.fn().mockResolvedValueOnce(missing()).mockResolvedValueOnce(Response.json([]))
    expect(await checkLiteRelease('2.0.6', fetcher)).toMatchObject({ updateAvailable: false, portableRelease: 'unpublished' })
    await expect(checkLiteRelease('2.0.6', async () => missing())).rejects.toThrow('无法读取')
  })
  it('reports network and rate-limit failures for manual retries', async () => {
    await expect(checkLiteRelease('2.0.6', async () => new Response(null, { status: 403 }))).rejects.toThrow('403')
    await expect(checkLiteRelease('2.0.6', async () => { throw new Error('offline') })).rejects.toThrow('offline')
  })
})

describe('official portable channel', () => {
  const mirror = 'https://downloads.example.org/releases/'
  const github = { ...release, assets: [{ ...asset, digest: 'sha256:' + 'ab'.repeat(32) }] }
  const check = (href: string, online = true) => checkBoth('2.0.6', async url => url === liteDownloadsPage
    ? new Response('<div><div><span>正式版</span></div><a href="https://example.com/setup.exe"></a></div><div><div><span>Modmind 极速版（测试中）</span></div><a href="' + href + '">立即下载</a></div>')
    : online ? Response.json(github) : new Response(null, { status: 503 }))
  it('accepts a rotating signed OSS link paired with the GitHub digest', async () => {
    const href = mirror + 'latest.zip?token=one&amp;expires=two'
    expect(await check(href)).toMatchObject({ officialUrl: href.replace('&amp;', '&'), githubUrl: asset.browser_download_url, sha256: 'ab'.repeat(32) })
  })
  it('retains GitHub when the website lists an older build or the repository homepage', async () => {
    for (const href of [mirror + name.replace('2.0.10', '2.0.9'), 'https://github.com/lemon5412/Modmind-lite']) {
      const actual = await check(href)
      expect(actual.officialUrl).toBeUndefined()
      expect(actual.downloadUrl).toBe(asset.browser_download_url)
    }
  })
  it('recognizes a newer versioned OSS package even when GitHub is offline', async () => {
    const href = mirror + name.replace('2.0.10', '2.0.12')
    for (const online of [true, false]) {
      const actual = await check(href, online)
      expect(actual).toMatchObject({ latestVersion: '2.0.12', officialUrl: href, updateAvailable: true })
      expect(actual.githubUrl).toBeUndefined()
    }
  })
})

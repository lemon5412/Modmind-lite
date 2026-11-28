import { describe, expect, it, vi } from 'vitest'
import { checkLiteRelease } from './liteReleaseCheck'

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

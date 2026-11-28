import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { afterEach, expect, it, vi } from 'vitest'
import { createStoredZip } from './bedrockAddon'
import { matchingInstances, testJarName } from './localLauncherInstances'
import { registerLocalLauncherIpc } from './localLauncherIpc'
import type { ProjectInfo } from '../shared/types'
import type { LocalLauncherAction, LocalLauncherState } from '../shared/localLauncher'

const native = vi.hoisted(() => ({
  handle: vi.fn(), getPath: vi.fn(), pick: vi.fn(), open: vi.fn()
}))
vi.mock('electron', () => ({ app: { getPath: native.getPath }, ipcMain: { handle: native.handle },
  BrowserWindow: { fromWebContents: () => ({}) }, dialog: { showOpenDialog: native.pick }, shell: { openPath: native.open } }))
const roots: string[] = []
afterEach(async () => { vi.resetAllMocks(); for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true }) })

async function setup() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'modmind-existing-instance-'))
  roots.push(root)
  const library = path.join(root, '.minecraft'), profile = '本地 Fabric 1.21.1'
  async function version(id: string, data: object) {
    const dir = path.join(library, 'versions', id)
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(path.join(dir, id + '.json'), JSON.stringify(data))
  }
  await version('1.21.1', { id: '1.21.1' })
  await version(profile, { inheritsFrom: '1.21.1', libraries: [{ name: 'net.fabricmc:fabric-loader:0.16.0' }] })
  await version('same name 1.21.1 Fabric', { clientVersion: '1.20.1', libraries: [{ name: 'net.fabricmc:fabric-loader:0.14' }] })
  await version('HMCL Quilt', { patches: [{ id: 'game', version: '1.21.1' }, { id: 'quilt', version: '0.27' }] })
  const project = { path: path.join(root, 'project'), loader: 'fabric', kind: 'mod', minecraftVersion: '1.21.1', namespace: 'club' } as ProjectInfo
  const source = path.join(root, 'club.jar')
  const jar = (v: string) => createStoredZip([
    { name: 'fabric.mod.json', data: Buffer.from(JSON.stringify({ schemaVersion: 1, id: 'club', version: v, name: 'Club' })) },
    { name: 'example/Club.class', data: Buffer.from('cafebabe00000041', 'hex') },
    { name: 'assets/club/lang/en_us.json', data: Buffer.from(JSON.stringify({ fixture: 'x'.repeat(1400) })) }
  ])
  await fs.writeFile(source, jar('1.0.0'))
  const shortcut = path.join(root, '启动游戏.lnk')
  await fs.writeFile(shortcut, 'native-dialog-stub')
  native.getPath.mockReturnValue(root); native.open.mockResolvedValue('')
  const build = vi.fn(async () => ({ path: source })), latest = vi.fn(async () => ({ path: source }))
  registerLocalLauncherIpc({ check: vi.fn(), project: () => project, build, latest })
  const handler = native.handle.mock.calls[0][1]
  const call = (action: LocalLauncherAction): Promise<LocalLauncherState> => handler({ sender: {} }, project.path, action)
  const pick = (p: string) => native.pick.mockResolvedValueOnce({ canceled: false, filePaths: [p] })
  return { root, library, project, profile, source, shortcut, build, latest, call, pick, jar }
}

it.each(['PCL','HMCL'] as const)('syncs an existing artifact and hands the selected instance shortcut to %s', async kind => {
  const f = await setup()
  f.pick(f.shortcut)
  expect(await f.call({ op: 'launcher', kind })).toMatchObject({ kind, library: f.library, versions: [f.profile] })
  await expect(f.call({ op: 'latestAndPlay' })).rejects.toThrow('游戏目录')
  const { mods } = await f.call({ op: 'layout', layout: 'isolated' })
  const dest = path.join(mods!, testJarName(f.project))
  await f.call({ op: 'latestAndPlay' })
  expect(native.open).toHaveBeenCalledWith(f.shortcut); expect(f.build).not.toHaveBeenCalled()
  expect(await fs.readFile(dest)).toEqual(await fs.readFile(f.source))
  await fs.writeFile(f.source, f.jar('1.1.0'))
  await f.call({ op: 'sync' })
  expect(await fs.readFile(dest)).toEqual(await fs.readFile(f.source))
  await fs.writeFile(dest, 'user replaced this')
  await expect(f.call({ op: 'sync' })).rejects.toThrow('其他程序修改')
  expect(await fs.readFile(dest, 'utf8')).toBe('user replaced this')
  expect((await f.call({ op: 'state' })).mods).toBe(mods)
})

it('matches metadata, handles shared/custom directories and leaves a conflicting user mod intact', async () => {
  const f = await setup()
  expect(await matchingInstances(f.library, { loader: 'quilt', minecraftVersion: '1.21.1' })).toEqual(['HMCL Quilt'])
  f.pick(f.library)
  await f.call({ op: 'library' })
  expect((await f.call({ op: 'layout', layout: 'shared' })).mods).toBe(path.join(f.library, 'mods'))
  const custom = path.join(f.root, 'custom game')
  await fs.mkdir(path.join(custom, 'mods'), { recursive: true })
  f.pick(custom)
  expect((await f.call({ op: 'gameDirectory' })).mods).toBe(path.join(custom, 'mods'))
  const userMod = path.join(custom, 'mods', 'installed.jar')
  await fs.copyFile(f.source, userMod)
  await expect(f.call({ op: 'sync' })).rejects.toThrow('同 ID')
  expect(await fs.readFile(userMod)).toEqual(await fs.readFile(f.source))
})

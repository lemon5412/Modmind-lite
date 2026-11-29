import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { validateRuntimeModArtifact } from './modpackArtifactValidation'
import { installTestJar, matchingInstances, testJarName } from './localLauncherInstances'
import { scopedFilePath } from './scopedFilePath'
import type { ProjectInfo } from '../shared/types'
import { supportsLocalLauncher, type InstanceLayout, type LocalLauncherAction, type LocalLauncherKind, type LocalLauncherState } from '../shared/localLauncher'

interface Profile {
  kind?: LocalLauncherKind; launcher?: string; library?: string; version?: string
  environment?: 'local' | 'builtin'
  layout?: InstanceLayout; customDirectory?: string; installed?: Record<string, string>
}

async function openLauncher(file: string) {
  if (!(await fs.stat(file)).isFile()) throw new Error('启动器文件已移动，请重新选择')
  if (path.extname(file).toLowerCase() === '.lnk') {
    const error = await shell.openPath(file)
    if (error) throw new Error(error)
    return
  }
  const jar = path.extname(file).toLowerCase() === '.jar'
  const java = process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin', 'javaw.exe')
  const javaExe = java && await fs.access(java).then(() => true, () => false) ? java : 'javaw.exe'
  await new Promise<void>((resolve, reject) => {
    const child = spawn(jar ? javaExe : file, jar ? ['-jar', file] : [], {
      cwd: path.dirname(file), detached: true, stdio: 'ignore', shell: false
    })
    child.once('error', err => reject(jar ? new Error('无法启动 HMCL JAR。请配置 Java 或选择 HMCL.exe。' + err.message) : err))
    child.once('spawn', () => { child.unref(); resolve() })
  })
}

const busy = new Set<string>()
function profilePath(project: ProjectInfo) {
  const key = createHash('sha256').update(path.resolve(project.path).toLowerCase()).digest('hex')
  const root = path.join(app.getPath('userData'), 'local-game-launchers')
  return { key, root, target: path.join(root, key + '.json') }
}
async function readProfile(target: string): Promise<Profile> {
  return fs.readFile(target, 'utf8').then(s => JSON.parse(s), (err: NodeJS.ErrnoException) => {
    if (err.code !== 'ENOENT') throw err
    return {}
  })
}
async function gameDirectory(profile: Profile, version?: string) {
  if (!version || !profile.library) return undefined
  if (profile.layout === 'shared') return profile.library
  if (profile.layout === 'isolated') return scopedFilePath(profile.library, 'versions/' + version)
  if (profile.layout === 'custom') return profile.customDirectory
}
async function environmentHint(profile: Profile, game?: string) {
  if (!profile.launcher || !(await fs.stat(profile.launcher).catch(() => null))?.isFile()) return '请先在「游戏测试 → 本机启动器」选择 PCL 或 HMCL'
  if (!profile.library) return '请先选择本机游戏目录'
  if (!game || !(await fs.stat(game).catch(() => null))?.isDirectory()) return '请在「游戏测试 → 本机启动器」确认匹配的实例和模组位置'
}
type ClientProject = (project: ProjectInfo) => Promise<ProjectInfo>
async function matchingClientInstances(library: string, project: ProjectInfo, clientProject?: ClientProject) {
  const target = project.kind === 'server-plugin' && clientProject ? await clientProject(project) : project
  const loader = project.kind === 'shader' || project.kind === 'server-plugin' ? 'fabric' : project.loader
  return matchingInstances(library, { minecraftVersion: target.minecraftVersion, loader })
}
export async function selectedLocalLauncher(project: ProjectInfo, clientProject?: ClientProject) {
  const { target } = profilePath(project)
  const profile = await readProfile(target).catch((error: unknown) => {
    if (error instanceof SyntaxError) return undefined
    throw error
  })
  if (!profile || profile.environment !== 'local' || project.draft || !profile.library || !profile.launcher || !profile.kind) return
  const versions = await matchingClientInstances(profile.library, project, clientProject).catch((): string[] => [])
  const version = profile.version ?? (versions.length === 1 ? versions[0] : undefined)
  if (!version || !versions.includes(version)) return
  const game = await gameDirectory(profile, version)
  if (!game || await environmentHint(profile, game)) return
  return { projectPath: project.path, library: profile.library, version, kind: profile.kind, launcher: profile.launcher, game }
}
export type SelectedLocalLauncher = NonNullable<Awaited<ReturnType<typeof selectedLocalLauncher>>>

async function saveProfile(target: string, profile: Profile) {
  await fs.mkdir(path.dirname(target), { recursive: true })
  const temp = target + '.' + randomUUID() + '.tmp'
  try { await fs.writeFile(temp, JSON.stringify(profile), { flag: 'wx', mode: 0o600 }); await fs.rename(temp, target) }
  finally { await fs.rm(temp, { force: true }) }
}

type LogMark = { size: number; identity: string; prefix: Buffer }
async function launcherLogMark(file: string): Promise<LogMark | undefined> {
  const handle = await fs.open(file, 'r').catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e
    return undefined
  })
  if (!handle) return
  try {
    const stat = await handle.stat()
    const prefix = Buffer.alloc(Math.min(256, stat.size))
    await handle.read(prefix, 0, prefix.length, 0)
    return { size: stat.size, identity: stat.dev + ':' + stat.ino, prefix }
  } finally { await handle.close() }
}
const launcherTrials = new WeakMap<SelectedLocalLauncher, { file: string; before?: LogMark; started: number; synced: string }>()
export async function localLauncherTrialState(selection: SelectedLocalLauncher) {
  const trial = launcherTrials.get(selection)
  if (!trial) return { status: 'idle', gameplayVerified: false }
  const { file, before } = trial
  const current = await launcherLogMark(file)
  let status = 'waiting-for-game'
  if (current) {
    const same = before && current.identity === before.identity && current.size >= before.size && current.prefix.subarray(0, before.prefix.length).equals(before.prefix)
    const from = same && before ? before.size : 0
    const handle = await fs.open(file, 'r').catch(() => undefined)
    if (handle) try {
      const data = Buffer.alloc(Math.min(1024 * 1024, Math.max(0, current.size - from)))
      const { bytesRead } = await handle.read(data, 0, data.length, from)
      const lines = data.toString('utf8', 0, bytesRead)
      // Require both a new client bootstrap and a later render-thread milestone.
      const startup = lines.search(/Loading Minecraft .* with |ModLauncher running:|Setting user:|Starting up minecraft/i)
      if (startup >= 0 && /Sound engine started|OpenAL initialized|Created: .*textures-atlas/i.test(lines.slice(startup))) status = 'client-started'
      if (startup >= 0 && /Crash report saved to|Failed to start the minecraft client|Incompatible mods found/i.test(lines.slice(startup))) status = 'failed'
    } finally { await handle.close() }
  }
  if (status === 'waiting-for-game' && Date.now() - trial.started > 180_000) status = 'unconfirmed'
  return { status, launcher: selection.kind, instance: selection.version, synced: trial.synced, gameplayVerified: false, visualVerified: false,
    message: status === 'client-started' ? '本次启动后的实例日志已确认客户端初始化完成；具体玩法需单独验证。' : status === 'failed' ? '本次启动日志报告了失败。' : status === 'unconfirmed' ? '未收到新客户端启动证据。' : '等待启动器进入所选实例，可查询 state；自动截图和交互可使用玩家测试会话。' }
}

export async function launchLocalTest(project: ProjectInfo, selection: SelectedLocalLauncher, artifact: string, signal?: AbortSignal) {
  const { key, target } = profilePath(project)
  if (busy.has(key)) throw new Error('此项目的启动器操作尚未结束')
  busy.add(key)
  try {
    const current = await selectedLocalLauncher(project)
    if (!current || current.launcher !== selection.launcher || current.game !== selection.game || current.version !== selection.version) throw new Error('启动器配置已变更，请重新发起测试')
    signal?.throwIfAborted()
    await validateRuntimeModArtifact(artifact, project.loader)
    const profile = await readProfile(target)
    const name = testJarName(project), destination = path.join(current.game, 'mods', name)
    const hash = await installTestJar(artifact, current.game, name, profile.installed?.[destination])
    profile.installed = { ...profile.installed, [destination]: hash }
    await saveProfile(target, profile)
    signal?.throwIfAborted()
    const file = path.join(current.game, 'logs', 'latest.log')
    const before = await launcherLogMark(file)
    signal?.throwIfAborted()
    await openLauncher(current.launcher)
    launcherTrials.set(selection, { file, before, started: Date.now(), synced: name })
    return { status: 'launcher-opened', launcher: current.kind, instance: current.version, synced: name,
      gameplayVerified: false, visualVerified: false, message: '已同步测试模组并调用本机启动器。如未自动进入，请在启动器选择该实例并启动。此回执仅确认启动器已打开；自动截图或交互请用 test_session 的 rendered 模式。' }
  } finally { busy.delete(key) }
}

export function registerLocalLauncherIpc(deps: {
  check: (event: Electron.IpcMainInvokeEvent) => void
  project: () => ProjectInfo
  build: () => Promise<{ path: string }>
  clientProject?: ClientProject
  ensureLocalAdapter?: (project: ProjectInfo) => Promise<void>
  latest: (project: ProjectInfo) => Promise<{ path: string }>
}) {
  ipcMain.handle('minecraft:localLauncher', async (event, projectPath: string, action: LocalLauncherAction): Promise<LocalLauncherState> => {
    deps.check(event)
    const project = deps.project()
    const checkProject = () => {
      if (path.resolve(deps.project().path).toLowerCase() !== path.resolve(projectPath).toLowerCase()) throw new Error('项目已切换，请重新打开游戏测试')
    }
    checkProject()
    if (!supportsLocalLauncher(project)) throw new Error('请选择支持 Java 客户端测试的项目')
    const { key, target } = profilePath(project)
    const operation = action?.op
    if (busy.has(key) && operation !== 'state') throw new Error('此项目的启动器操作尚未结束')
    if (operation !== 'state') busy.add(key)
    try {
      const profile = await readProfile(target)
      const window = BrowserWindow.fromWebContents(event.sender)
      if (!window) throw new Error('无法找到游戏测试窗口')
      let save = false, message: string | undefined
      if (operation === 'launcher') {
        if (action.kind !== 'PCL' && action.kind !== 'HMCL') throw new Error('未知启动器')
        const extensions = action.kind === 'HMCL' ? ['exe','jar','lnk'] : ['exe','lnk']
        const picked = await dialog.showOpenDialog(window, { title: '选择 ' + action.kind + ' 或它创建的实例快捷方式', properties: ['openFile','noResolveAliases'], filters: [{ name: action.kind, extensions }] })
        if (!picked.canceled) {
          const selected = picked.filePaths[0]
          if (!extensions.includes(path.extname(selected).slice(1).toLowerCase())) throw new Error('所选文件类型不受支持')
          profile.kind = action.kind; profile.launcher = selected; save = true
          if (!profile.library) {
            const folder = path.dirname(selected)
            for (const guess of [path.join(folder, '.minecraft'), folder]) {
              if ((await fs.stat(path.join(guess, 'versions')).catch(() => null))?.isDirectory()) {
                profile.library = await fs.realpath(guess)
                break
              }
            }
          }
        }
      } else if (operation === 'library' || operation === 'gameDirectory') {
        const picked = await dialog.showOpenDialog(window, { title: operation === 'library' ? '选择 .minecraft、versions 或具体版本文件夹' : '选择启动器设置中的实际游戏目录（包含 mods）',
          defaultPath: profile.library ?? (profile.launcher ? path.dirname(profile.launcher) : undefined), properties: ['openDirectory'] })
        if (!picked.canceled) {
          const selected = await fs.realpath(picked.filePaths[0])
          if (operation === 'gameDirectory') {
            profile.customDirectory = selected; profile.layout = 'custom'
          } else {
            const inVersions = path.basename(path.dirname(selected)).toLowerCase() === 'versions'
            const library = inVersions ? path.dirname(path.dirname(selected)) : path.basename(selected).toLowerCase() === 'versions' ? path.dirname(selected) : selected
            if (!(await fs.stat(path.join(library, 'versions')).catch(() => null))?.isDirectory()) throw new Error('所选游戏目录中找不到 versions 文件夹')
            profile.library = library; profile.version = inVersions ? path.basename(selected) : undefined
            delete profile.layout; delete profile.customDirectory
          }
          save = true
        }
      } else if (operation === 'layout') {
        if (!['isolated','shared'].includes(action.layout)) throw new Error('无效的游戏目录类型')
        profile.layout = action.layout; save = true
      } else if (!['environment','state','version','sync','play','latestAndPlay','buildAndPlay'].includes(operation)) throw new Error('未知的本机启动器操作')

      const versions = profile.library ? await matchingClientInstances(profile.library, project, deps.clientProject).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
        return []
      }) : []
      if (operation === 'version') {
        if (!versions.includes(action.id)) throw new Error('该实例与当前 Minecraft 版本或加载器不匹配')
        profile.version = action.id; delete profile.layout; delete profile.customDirectory; save = true
      }
      if (profile.version && !versions.includes(profile.version)) {
        message = '所选实例与项目版本或加载器不匹配，请选择其他实例。'
        delete profile.version; delete profile.layout; delete profile.customDirectory
      } else if (!profile.version && versions.length === 1) profile.version = versions[0]
      const game = await gameDirectory(profile, profile.version)
      const hint = await environmentHint(profile, game)
      if (operation === 'environment') {
        if (action.environment !== 'builtin' && action.environment !== 'local') throw new Error('未知测试环境')
        if (action.environment === 'local') {
          if (hint) throw new Error(hint)
          await deps.ensureLocalAdapter?.(project)
        }
        profile.environment = action.environment
        save = true
      }
      const mods = game ? path.join(game, 'mods') : undefined
      const sync = operation === 'sync' || operation === 'latestAndPlay' || operation === 'buildAndPlay'
      const play = operation === 'play' || operation === 'latestAndPlay' || operation === 'buildAndPlay'
      if (play && !profile.launcher) throw new Error('请先选择本机启动器')
      if (sync) {
        if (!game || !mods || (project.kind ?? 'mod') !== 'mod') throw new Error('同步模组需要 Java 模组项目和匹配的游戏目录')
        checkProject()
        const artifact = operation === 'latestAndPlay' ? await deps.latest(project) : await deps.build()
        checkProject()
        await validateRuntimeModArtifact(artifact.path, project.loader)
        const name = testJarName(project), destination = path.join(mods, name)
        const digest = await installTestJar(artifact.path, game, name, profile.installed?.[destination])
        profile.installed = { ...profile.installed, [destination]: digest }; save = true
        message = '已同步 ' + name
      }
      if (save) {
        checkProject()
        await saveProfile(target, profile)
      }
      if (play && profile.launcher) {
        checkProject()
        await openLauncher(profile.launcher)
        const shortcut = path.extname(profile.launcher).toLowerCase() === '.lnk'
        message = [message, shortcut ? '已打开实例快捷方式' : '已打开 ' + profile.kind + (profile.version ? '，请选择「' + profile.version + '」并启动游戏' : '，请在启动器内选择实例')].filter(Boolean).join('。')
      }
      return { environment: !hint && profile.environment === 'local' ? 'local' : 'builtin', environmentHint: hint, kind: profile.kind, launcher: profile.launcher, library: profile.library, versions, version: profile.version, layout: profile.layout, mods, message }
    } finally { if (operation !== 'state') busy.delete(key) }
  })
}

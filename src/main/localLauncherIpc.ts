import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { validateRuntimeModArtifact } from './modpackArtifactValidation'
import { installTestJar, matchingInstances, testJarName } from './localLauncherInstances'
import { scopedFilePath } from './scopedFilePath'
import type { ProjectInfo } from '../shared/types'
import type { InstanceLayout, LocalLauncherAction, LocalLauncherKind, LocalLauncherState } from '../shared/localLauncher'

interface Profile {
  kind?: LocalLauncherKind; launcher?: string; library?: string; version?: string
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

export function registerLocalLauncherIpc(deps: {
  check: (event: Electron.IpcMainInvokeEvent) => void
  project: () => ProjectInfo
  build: () => Promise<{ path: string }>
  latest: (project: ProjectInfo) => Promise<{ path: string }>
}) {
  const busy = new Set<string>()
  ipcMain.handle('minecraft:localLauncher', async (event, projectPath: string, action: LocalLauncherAction): Promise<LocalLauncherState> => {
    deps.check(event)
    const project = deps.project()
    const checkProject = () => {
      if (path.resolve(deps.project().path).toLowerCase() !== path.resolve(projectPath).toLowerCase()) throw new Error('项目已切换，请重新打开游戏测试')
    }
    checkProject()
    if (!['fabric','quilt','forge','neoforge'].includes(project.loader) || project.draft) throw new Error('请选择已创建的 Java 模组或整合包项目')
    const key = createHash('sha256').update(path.resolve(project.path).toLowerCase()).digest('hex')
    const root = path.join(app.getPath('userData'), 'local-game-launchers')
    const target = path.join(root, key + '.json')
    const operation = action?.op
    if (busy.has(key) && operation !== 'state') throw new Error('此项目的启动器操作尚未结束')
    if (operation !== 'state') busy.add(key)
    try {
      const profile: Profile = await fs.readFile(target, 'utf8').then(s => JSON.parse(s), (err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') throw err
        return {}
      })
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
      } else if (!['state','version','sync','play','latestAndPlay'].includes(operation)) throw new Error('未知的本机启动器操作')

      const versions = profile.library ? await matchingInstances(profile.library, project).catch((error: NodeJS.ErrnoException) => {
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
      let game: string | undefined
      if (profile.library && profile.version) {
        if (profile.layout === 'isolated') game = await scopedFilePath(profile.library, 'versions/' + profile.version)
        if (profile.layout === 'shared') game = profile.library
        if (profile.layout === 'custom') game = profile.customDirectory
      }
      const mods = game ? path.join(game, 'mods') : undefined
      const sync = operation === 'sync' || operation === 'latestAndPlay'
      const play = operation === 'play' || operation === 'latestAndPlay'
      if (play && !profile.launcher) throw new Error('请先选择本机启动器')
      if (sync) {
        if (!game || !mods || project.kind === 'modpack') throw new Error('请先选择与项目匹配的实例和游戏目录')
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
        await fs.mkdir(root, { recursive: true })
        const temp = target + '.' + randomUUID() + '.tmp'
        try { await fs.writeFile(temp, JSON.stringify(profile), { flag: 'wx', mode: 0o600 }); await fs.rename(temp, target) }
        finally { await fs.rm(temp, { force: true }) }
      }
      if (play && profile.launcher) {
        checkProject()
        await openLauncher(profile.launcher)
        const shortcut = path.extname(profile.launcher).toLowerCase() === '.lnk'
        message = [message, shortcut ? '已打开实例快捷方式' : '已打开 ' + profile.kind + (profile.version ? '，请选择「' + profile.version + '」并启动游戏' : '，请在启动器内选择实例')].filter(Boolean).join('。')
      }
      return { kind: profile.kind, launcher: profile.launcher, library: profile.library, versions, version: profile.version, layout: profile.layout, mods, message }
    } finally { if (operation !== 'state') busy.delete(key) }
  })
}

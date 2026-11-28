import { shell } from 'electron'
import { promises as fs } from 'node:fs'
import path from 'node:path'

/** Explorer resolves the taskbar group's icon through the shortcut with this AppUserModelID. */
export async function syncLiteTaskbarShortcut(programs: string, executable: string, appId: string): Promise<void> {
  await fs.mkdir(programs, { recursive: true })
  const shortcut = path.join(programs, 'ModMind Lite.lnk')
  const exists = await fs.lstat(shortcut).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  if (exists) {
    if (!exists.isFile()) return
    const current = shell.readShortcutLink(shortcut)
    if (current.appUserModelId !== appId) return
    if (current.target.toLowerCase() === executable.toLowerCase() &&
        current.icon?.toLowerCase() === executable.toLowerCase() && current.iconIndex === 0) return
  }
  const saved = shell.writeShortcutLink(shortcut, exists ? 'update' : 'create', {
    target: executable, cwd: path.dirname(executable), icon: executable, iconIndex: 0, appUserModelId: appId
  })
  if (!saved) throw new Error('Windows 未能保存 ModMind 极速版的任务栏快捷方式')
}

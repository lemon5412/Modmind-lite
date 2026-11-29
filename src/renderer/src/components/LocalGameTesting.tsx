import { useEffect, useRef, useState, type ReactNode } from 'react'
import { FolderOpen, Gamepad2, Package, Play } from 'lucide-react'
import type { ProjectInfo } from '../../../shared/types'
import type { LocalLauncherAction, LocalLauncherState } from '../../../shared/localLauncher'
import './local-game-testing.css'

export default function LocalGameTesting({ project, children, quick, exportPack }: {
  project: ProjectInfo; children: (quick?: number) => ReactNode; quick?: number; exportPack: () => void
}): React.JSX.Element {
  const key = 'modmind.testEnvironment.' + project.path
  const [external, setExternal] = useState(() => !quick && localStorage.getItem(key) === 'external')
  const handledQuick = useRef<number | undefined>(undefined)
  const [managedQuick, setManagedQuick] = useState<number>()
  const [managedVisited, setManagedVisited] = useState(!external)
  const [profile, setProfile] = useState<LocalLauncherState>({ versions: [] })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!quick) return
    let current = true
    void window.modmind.minecraft.localLauncher(project.path, { op: 'state' }).then(state => {
      if (!current) return
      const handoff = state.environment === 'local' && (project.kind ?? 'mod') === 'mod'
      setExternal(handoff)
      if (!handoff) { setManagedVisited(true); setManagedQuick(quick) }
      else {
        setManagedQuick(undefined); setProfile(state)
        if (handledQuick.current !== quick) {
          handledQuick.current = quick
          void run({ op: 'buildAndPlay' })
        }
      }
    }).catch(() => { if (current) { setExternal(false); setManagedVisited(true); setManagedQuick(quick) } })
    return () => { current = false }
  }, [quick, project.path, project.kind])
  useEffect(() => {
    if (!external) return
    let live = true
    window.modmind.minecraft.localLauncher(project.path, { op: 'state' }).then(next => {
      if (live) setProfile(next)
    }).catch(e => { if (live) { setError(true); setNotice(String(e.message ?? e)) } })
    return () => { live = false }
  }, [external, project.path])
  const choose = (local: boolean) => {
    setExternal(local)
    if (!local) setManagedVisited(true)
    localStorage.setItem(key, local ? 'external' : 'managed')
  }
  async function run(action: LocalLauncherAction) {
    if (busy) return
    setBusy(true); setNotice(''); setError(false)
    try {
      const next = await window.modmind.minecraft.localLauncher(project.path, action)
      setProfile(next); setNotice(next.message ?? '')
    } catch (e) { setError(true); setNotice(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : String(e)) }
    finally { setBusy(false) }
  }
  const mod = (project.kind ?? 'mod') === 'mod'
  const modpack = project.kind === 'modpack'
  const syncReady = Boolean(profile.version && profile.mods)
  return <div className="local-game-shell">
    <div className="production-tabs workspace-tabs-nav" role="group" aria-label="游戏测试环境">
      <button type="button" className={external ? '' : 'active'} aria-pressed={!external} onClick={() => choose(false)}>内置测试</button>
      <button type="button" className={external ? 'active' : ''} aria-pressed={external} onClick={() => choose(true)}>本机启动器</button>
    </div>
    <div className="local-game-content" hidden={external}>{managedVisited && children(managedQuick)}</div>
    {external && <section className="local-game-panel">
      <header><Gamepad2 size={20}/><div><h2>本机启动器</h2><p>{project.name} · Minecraft {project.minecraftVersion} · {project.loader}</p></div></header>
      <fieldset disabled={busy}><legend>启动器</legend>
        <div className="local-game-actions">{(['PCL','HMCL'] as const).map(kind => <button key={kind} onClick={() => void run({ op: 'launcher', kind })}><FolderOpen size={15}/>{profile.kind === kind ? '更换 ' : '选择 '}{kind}</button>)}</div>
        <small>{profile.launcher || '选择启动器程序，也可以选择已有的实例快捷方式。'}</small>
      </fieldset>
      <fieldset disabled={busy}><legend>游戏实例</legend>
        <button onClick={() => void run({ op: 'library' })}><FolderOpen size={15}/>{profile.library ? '更换游戏目录' : '选择游戏目录'}</button>
        <small>{profile.library || '选择启动器使用的 .minecraft 文件夹。'}</small>
        {profile.library && (profile.versions.length ? <label>匹配的实例<select value={profile.version ?? ''} onChange={e => void run({ op: 'version', id: e.target.value })}>
          <option value="" disabled>选择版本</option>{profile.versions.map(id => <option key={id}>{id}</option>)}</select></label>
          : <small role="status">这里没有找到匹配 {project.minecraftVersion} · {project.loader} 的实例。可以更换目录，或先在启动器中安装这个版本。</small>)}
        {profile.version && <><label>模组位置<select value={profile.layout ?? ''} onChange={e => void run(e.target.value === 'custom' ? { op: 'gameDirectory' } : { op: 'layout', layout: e.target.value as 'isolated' | 'shared' })}>
          <option value="" disabled>与启动器的版本隔离设置保持一致</option><option value="isolated">独立 · 此版本目录</option><option value="shared">共享 · 游戏根目录</option><option value="custom">自定义游戏目录…</option>
        </select></label>{profile.layout === 'custom' && <button onClick={() => void run({ op: 'gameDirectory' })}>更换自定义目录</button>}<small>{profile.mods}</small></>}
      </fieldset>
      <div className="local-game-actions">
        {modpack ? <button onClick={exportPack}><Package size={15}/>导出整合包供启动器导入</button> : mod ? <>
          <button className="primary" disabled={busy || !syncReady || !profile.launcher} onClick={() => void run({ op: 'latestAndPlay' })}><Play size={15}/>同步已有成品并打开</button>
          <button disabled={busy || !syncReady} onClick={() => void run({ op: 'sync' })}>重新构建并同步</button></> : null}
        <button disabled={busy || !profile.launcher} onClick={() => void run({ op: 'play' })}>打开启动器</button>
      </div>
      <p className={error ? 'local-game-error' : ''} role="status">{busy ? '正在处理…' : notice || profile.environmentHint || '账号、Java 和游戏启动参数沿用启动器设置。'}</p>
    </section>}
  </div>
}

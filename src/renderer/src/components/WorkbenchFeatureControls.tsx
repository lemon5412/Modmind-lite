import { useFeaturePlugins } from '../featurePlugins'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Box, Check, Image, Monitor, SlidersHorizontal, Terminal, Users } from 'lucide-react'
import { WORKBENCH_FEATURES, type WorkbenchFeatures } from '../../../shared/workbenchFeatures'
import { useWorkbenchPopover } from '../useWorkbenchPopover'
import type { GameTestEnvironment, LocalLauncherState } from '../../../shared/localLauncher'
import './workbench-feature-controls.css'

const icons = { renderedTesting: Monitor, headlessTesting: Terminal, imageGeneration: Image, modeling: Box, subagents: Users }

export default function WorkbenchFeatureControls({ value, disabled, onChange, projectPath }: {
  projectPath?: string
  value: WorkbenchFeatures
  disabled: boolean
  onChange: (value: WorkbenchFeatures) => void
}): React.JSX.Element {
  const { modules } = useFeaturePlugins()
  const availableFeatures = WORKBENCH_FEATURES.filter(item => item.id !== 'imageGeneration' || Boolean(modules['image-studio']))
  const [open, setOpen] = useState(false)
  const [profile, setProfile] = useState<LocalLauncherState>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open || !projectPath) return
    let current = true
    setProfile(undefined); setError('')
    void window.modmind.minecraft.localLauncher(projectPath, { op: 'state' }).then(state => {
      if (current) setProfile(state)
    }).catch(reason => { if (current) setError(String(reason.message ?? reason)) })
    return () => { current = false }
  }, [open, projectPath])
  async function chooseEnvironment(environment: GameTestEnvironment) {
    if (!projectPath || saving) return
    setSaving(true); setError('')
    try { setProfile(await window.modmind.minecraft.localLauncher(projectPath, { op: 'environment', environment })) }
    catch (reason) { setError(reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : String(reason)) }
    finally { setSaving(false) }
  }
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const selected = availableFeatures.filter(({ id }) => value[id]).length
  useWorkbenchPopover(root, open, setOpen, '.workbench-feature-menu', '.workbench-feature-trigger')
  useEffect(() => { if (disabled) setOpen(false) }, [disabled])
  useLayoutEffect(() => {
    if (!open || !panel.current || !trigger.current) return
    const surface = panel.current
    // The top layer keeps the upward picker clear of the conversation's clipping container.
    surface.setAttribute('popover', 'manual')
    surface.showPopover()
    const position = (): void => {
      const anchor = trigger.current!.getBoundingClientRect()
      surface.style.left = `${Math.max(12, Math.min(anchor.left, window.innerWidth - surface.offsetWidth - 12))}px`
      surface.style.bottom = `${window.innerHeight - anchor.top + 8}px`
      surface.style.maxHeight = `${Math.max(80, anchor.top - 20)}px`
    }
    position()
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      surface.hidePopover()
    }
  }, [open])
  return <div ref={root} className="workbench-feature-controls">
    <button ref={trigger} type="button" className={`agent-icon-button workbench-feature-trigger${open ? ' active' : ''}`} title={`制作功能（已选 ${selected}/${availableFeatures.length}）`} aria-label="制作功能" aria-expanded={open} aria-controls={open ? panelId : undefined} disabled={disabled} onClick={() => setOpen(current => !current)}><SlidersHorizontal size={16} /></button>
    {open ? <div ref={panel} id={panelId} className="agent-picker-menu workbench-feature-menu" role="group" aria-label="制作功能">
      <div className="workbench-feature-heading"><span>制作功能</span><span>{selected}/{availableFeatures.length}</span></div>
      {availableFeatures.map(({ id, label }) => {
        const Icon = icons[id]
        return <button type="button" role="checkbox" aria-checked={value[id]} className={value[id] ? 'selected' : ''} key={id} disabled={disabled} onClick={() => onChange({ ...value, [id]: !value[id] })}><Icon size={16} aria-hidden="true" /><span>{label}</span><span className="workbench-feature-check" aria-hidden="true">{value[id] ? <Check size={15} strokeWidth={2.4} /> : null}</span></button>
      })}
      {projectPath && <div className="workbench-test-environment">
        <label>游戏测试环境<select value={profile?.environment ?? 'builtin'} disabled={!profile || saving || disabled} onChange={e => void chooseEnvironment(e.target.value as GameTestEnvironment)}>
          <option value="builtin">内置测试</option>
          <option value="local" disabled={Boolean(profile?.environmentHint)}>本机启动器{profile?.kind ? ' · ' + profile.kind : ''}</option>
        </select></label>
        {(error || profile?.environmentHint || profile?.environment === 'local') && <small role="status">{error || profile?.environmentHint || profile?.version}</small>}
      </div>}
    </div> : null}
  </div>
}

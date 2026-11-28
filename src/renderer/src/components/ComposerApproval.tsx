import { useRef, useState } from 'react'
import { Check, Eye, Hand, ShieldAlert, ShieldCheck } from 'lucide-react'
import type { AgentApprovalMode } from '../../../shared/agentApproval'
import { useWorkbenchPopover } from '../useWorkbenchPopover'

const modes = [
  { value: 'manual', label: '手动审批', detail: '遇到需要授权的操作时询问你', icon: Hand },
  { value: 'auto-review', label: '自动审批', detail: '审核不可用时由你确认', icon: ShieldCheck },
  { value: 'yolo', label: '完全访问', detail: '跳过执行审批和沙箱限制', icon: ShieldAlert }
] as const

export function ReadOnlyPermission(): React.JSX.Element {
  return <span className="composer-permission-readonly" title="当前对话可以读取项目文件，源码编辑在工作台进行"><Eye size={14} />只读</span>
}

export default function ComposerApproval({ mode, onChange }: {
  mode: AgentApprovalMode
  onChange: (mode: AgentApprovalMode) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useWorkbenchPopover(root, open, setOpen, '.composer-permission-menu', '.composer-permission-trigger')
  const selected = modes.find(item => item.value === mode)!
  const Icon = selected.icon
  return <div className="composer-permission" ref={root}>
    <button type="button" className="composer-permission-trigger" aria-label={`工作台权限，${selected.label}`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(value => !value)}>
      <Icon size={14} /><span>{selected.label}</span>
    </button>
    {open && <div role="dialog" aria-label="工作台执行审批" className="composer-permission-menu">
      <small>Codex 工作台 · 新任务生效</small>
      {modes.map(({ value, label, detail, icon: OptionIcon }) => <button key={value} type="button" aria-pressed={mode === value}
        onClick={() => { if (mode !== value) onChange(value); setOpen(false); root.current?.querySelector<HTMLButtonElement>('.composer-permission-trigger')?.focus() }}>
        <OptionIcon size={16} /><span>{label}<small>{detail}</small></span>{mode === value && <Check size={15} />}
      </button>)}
    </div>}
  </div>
}


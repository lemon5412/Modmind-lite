import { isPreparationStep, preparationLabel } from '../preparationSteps'
import { useState, type ReactNode } from 'react'
import { Brain, ChevronDown, SquareTerminal, Wrench } from 'lucide-react'
import type { ChatLine } from '../chatPresentation'
import type { WorkbenchTimelineItem } from '../workbenchTimeline'
import { activityIcon, activityTitle, ActivityRow } from './AgentActivityList'
import ActivityElapsed from './ActivityElapsed'

function action(item: WorkbenchTimelineItem) {
  const firstLine = item.content.split('\n', 1)[0]
  const Icon = activityIcon(item, firstLine)
  if (Icon === SquareTerminal) return { Icon, title: item.status === 'running' ? '正在运行命令' : '运行了命令' }
  let title = activityTitle(item, firstLine, Icon)
  if (!title || title === '调用工具') title = item.activity?.tool || firstLine || '工具操作'
  return { Icon, title }
}
function ToolSteps({ items, active, onOpenFile }: { items: WorkbenchTimelineItem[]; active: boolean; onOpenFile?: (path: string) => void }) {
  const groups: { title: string; Icon: typeof Wrench; items: WorkbenchTimelineItem[] }[] = []
  for (const item of items) {
    const step = isPreparationStep(item) ? { title: '工作环境已准备好', Icon: Wrench } : action(item)
    const previous = groups.at(-1)
    if (previous?.title === step.title) previous.items.push(item)
    else groups.push({ ...step, items: [item] })
  }
  return <>{groups.map(({ title, Icon, items: group }) => {
    let label = title
    if (isPreparationStep(group[0])) label = preparationLabel(group, active && group.at(-1) === items.at(-1))
    else if (group.length > 1) label = title === '运行了命令' ? '运行了 ' + group.length + ' 条命令' : title + ' × ' + group.length
    return <ProcessDisclosure key={group[0].id} title={label} icon={<Icon size={14} />}>
      {group.map(item => <ActivityRow key={item.id} item={item} normalize={value => value} onOpenFile={onOpenFile} />)}
    </ProcessDisclosure>
  })}</>
}
function ProcessDisclosure({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return <div className="chat-process-step"><button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
    {icon}<span>{title}</span><ChevronDown size={12} /></button>{open && <div className="chat-step-details">{children}</div>}</div>
}
export function ChatProcess<T extends { id: string }>({ line, renderRow, onOpenFile }: { line: ChatLine<T>; renderRow: (row: T) => ReactNode; onOpenFile?: (path: string) => void }) {
  const [open, setOpen] = useState(true)
  const steps = line.steps!, thoughts = steps.filter(s => s.info.kind === 'thinking')
  const running = !line.finished && !!steps.at(-1)?.info.running
  const seconds = Math.round((Date.parse(line.end || '') - Date.parse(line.start || '')) / 1000)
  const elapsed = seconds >= 0 ? (seconds >= 60 ? Math.floor(seconds / 60) + ' 分钟 ' : '') + seconds % 60 + ' 秒' : ''
  const title = running ? '进行中' : elapsed ? '用时 ' + elapsed : '执行过程'
  const body: ReactNode[] = []
  let tools: WorkbenchTimelineItem[] = []
  function flush(active = false) { if (tools.length) body.push(<ToolSteps key={tools[0].id} active={active} items={tools} onOpenFile={onOpenFile} />); tools = [] }
  if (open) {
    for (const { row, info } of steps) {
      if (info.kind === 'tools') tools.push(...(info.items ?? []))
      if (info.kind === 'note') { flush(); body.push(<div key={row.id} className="chat-process-note">{renderRow(row)}</div>) }
    }
    flush(running && steps.at(-1)?.info.kind === 'tools')
    if (thoughts.length) body.push(<ProcessDisclosure key="thoughts" icon={<Brain size={14} />} title={running && steps.at(-1)?.info.kind === 'thinking' ? '正在思考' : '思考摘要'}>
      {thoughts.map(s => s.info.text ? <p key={s.row.id}>{s.info.text}</p> : <div key={s.row.id}>{renderRow(s.row)}</div>)}
    </ProcessDisclosure>)
  }
  return <section className="chat-process"><button className="chat-process-toggle" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
    {title}{running && <ActivityElapsed startedAt={line.start} />}<ChevronDown size={13} /></button>{body}</section>
}

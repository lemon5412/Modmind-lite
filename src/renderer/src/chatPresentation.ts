import type { WorkbenchTimelineItem } from './workbenchTimeline'
import type { InspirationTimelineRow } from './inspirationOutput'
import { inspirationActivityRows } from './inspirationActivity'

type WorkRow = WorkbenchTimelineItem | { id: string; kind: 'tool-group'; items: WorkbenchTimelineItem[]; preparation?: boolean }
export interface ChatDescription {
  kind: 'user' | 'reply' | 'note' | 'tools' | 'thinking' | 'other'
  text?: string
  time?: string
  end?: string
  running?: boolean
  items?: WorkbenchTimelineItem[]
}

function describeTools(items: WorkbenchTimelineItem[]): ChatDescription {
  // Approval prompts, warnings and specialist controls stay directly actionable.
  if (items.some(item => item.notice || item.kind === 'error' || item.kind === 'warning' || item.activity?.kind === 'approval' ||
    ['failed', 'cancelled', 'interrupted'].includes(item.activity?.status ?? '') ||
    ['workbench_specialist', 'workbench_workflow'].includes(item.activity?.tool ?? ''))) return { kind: 'other' }
  return { kind: 'tools', items, time: items[0]?.activity?.startedAt ?? items[0]?.time,
    end: items.at(-1)?.activity?.completedAt ?? items.at(-1)?.time, running: items.some(item => item.status === 'running') }
}
export function describeWorkRow(row: WorkRow): ChatDescription {
  if (row.kind === 'tool-group') return describeTools(row.items)
  const time = row.time, text = row.content
  if (row.kind === 'user') return { kind: 'user', time, text }
  if (row.kind === 'answer') return { kind: 'reply', time, text }
  if (row.kind === 'response') return { kind: 'note', time, text }
  if (row.kind === 'reasoning' || row.kind === 'thinking') return { kind: 'thinking', time, text: row.reasoning?.summary.join(' ') || (row.kind === 'thinking' ? text : ''), running: row.status === 'running' }
  return { kind: 'other', time }
}
export function describeIdeaRow(row: InspirationTimelineRow): ChatDescription {
  if (row.kind === 'tool-group') return describeTools(inspirationActivityRows(row.items))
  const msg = row.message
  if (row.kind === 'reasoning') return { kind: 'thinking', time: msg.time, text: msg.reasoning?.summary.join(' '), running: msg.status === 'streaming' }
  if (msg.onboarding || msg.notice || msg.status === 'error') return { kind: 'other', time: msg.time }
  return { kind: msg.role === 'user' ? 'user' : msg.phase === 'commentary' ? 'note' : 'reply', time: msg.time, text: msg.content }
}

export interface ProcessStep<T> { row: T; info: ChatDescription }
export interface ChatLine<T> { id: string; row: T; steps?: ProcessStep<T>[]; finished?: boolean; start?: string; end?: string }
export interface TurnMark { id: string; index: number; title: string; excerpt: string; url?: string; offset?: number }
export function previewUrl(text?: string): URL | undefined {
  const raw = text?.match(/https?:\/\/[^\s<>"'）】\])]+/i)?.[0].replace(/[.,;，。；]+$/, '')
  if (!raw) return
  try {
    const url = new URL(raw)
    if (!url.username && !url.password && url.href.length <= 2048) return url
  } catch { /* The message remains readable without a link. */ }
}
export function presentChat<T extends { id: string }>(rows: T[], describe?: (row: T) => ChatDescription) {
  const lines: ChatLine<T>[] = [], turns: TurnMark[] = []
  let block: ChatLine<T> | undefined, turn: TurnMark | undefined, start: string | undefined
  for (const row of rows) {
    const info = describe?.(row)
    if (info?.kind === 'user') {
      start = info.time
      turn = { id: row.id, index: lines.length, title: (info.text || '提问').slice(0, 160), excerpt: '' }
      turns.push(turn)
    } else if (turn && (info?.kind === 'reply' || info?.kind === 'note') && info.text) {
      turn.excerpt = info.text.slice(0, 240)
      turn.url ??= previewUrl(info.text.slice(0, 8192))?.href
    }
    if (info && (info.kind === 'tools' || info.kind === 'thinking' || info.kind === 'note')) {
      if (!block) {
        block = { id: row.id, row, steps: [], start: start ?? info.time }
        lines.push(block)
      }
      block.steps!.push({ row, info })
      block.end = info.end ?? info.time ?? block.end
    } else {
      if (block) {
        block.finished = true
        if (info?.kind !== 'user' && info?.time) block.end = info.time
      }
      block = undefined
      if (info?.kind !== 'user') start = undefined
      lines.push({ id: row.id, row })
    }
  }
  for (const line of lines) if (line.steps?.length === 1 && line.steps[0].info.kind === 'note') delete line.steps
  return { lines, turns }
}

import type { ConversationSummary, ProjectInfo } from '../../shared/types'
import { parseStoredWorkbenchTimeline, replayWorkbenchEventsAsync } from './workbenchTimeline'
import { normalizeStoredInspirationMessages } from './inspirationStorage'
import { replayInspirationEventsAsync } from './inspirationOutput'

export type ChatEntry = { project: ProjectInfo; row: ConversationSummary }
export async function threadSnapshot({ project, row }: ChatEntry) {
  const doc = await window.modmind.conversations.read(project.path, row.id)
  if (!doc) throw new Error('找不到这段对话，请刷新后重试')
  const view = doc.surface === 'workspace' ? { timeline: await replayWorkbenchEventsAsync(parseStoredWorkbenchTimeline(doc.view.timeline), doc.events) }
    : { messages: await replayInspirationEventsAsync(normalizeStoredInspirationMessages(doc.view.messages ?? []), doc.events, () => false) }
  const messages = view.timeline ? view.timeline.filter(i => ['user','answer','response'].includes(i.kind)).map(i => ({ role: i.kind === 'user' ? '你' : 'ModMind', text: i.content }))
    : (view.messages ?? []).filter(i => !i.kind).map(i => ({ role: i.role === 'user' ? '你' : 'ModMind', text: i.content }))
  const markdown = ['# ' + doc.title, ...messages.filter(m => m.text.trim()).map(m => '## ' + m.role + '\n\n' + m.text)].join('\n\n')
  return { doc, view, markdown }
}
export async function forkThread(entry: ChatEntry, title?: string) {
  const { doc, view } = await threadSnapshot(entry)
  return window.modmind.conversations.fork(entry.project.path, { sourceConversationId: doc.id, title: title || doc.title + '（分支）', throughSequence: doc.lastSequence, view })
}
export async function copyThreadTo(entry: ChatEntry, destination: ProjectInfo) {
  const { doc, view } = await threadSnapshot(entry)
  const copiedView = view.timeline ? { timeline: view.timeline.map(({sequence, ...item}) => item) } :
    { messages: (view.messages ?? []).map(({sequence, ...item}) => item) }
  return window.modmind.conversations.create(destination.path, { surface: doc.surface, agentMode:doc.agentMode, title: doc.title, view:copiedView })
}

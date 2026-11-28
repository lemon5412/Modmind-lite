import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { it, expect } from 'vitest'
import { WorkbenchDataStore } from './workbenchDataStore'
import { ConversationStore } from './conversationStore'

it('migrates legacy journals, records readable live updates, and replays individual events after restarting', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'modmind-journal-live-'))
  const project = path.join(root, 'project'), profile = path.join(root, 'profile')
  const visible = (id: string) => path.join(project, '.modmind/workbench-journal', id, 'events.jsonl')
  const key = (id: string) => '.modmind/conversations-v3/' + id + '.jsonl'
  const tool = (sequence: number, state: string) => ({ conversationId: 'workspace', generation: 0, turnId: 'turn', runId: 'test-run',
    time: '12:00', eventId: 'event-' + sequence, kind: 'output', sequence,
    payload: { kind: 'tool', itemId: 'tool-1', activity: { title: '编译🌲', status: state, output: 'diagnostic '.repeat(200) } } })
  const index = (order: string, title: string) => JSON.stringify({ order, id: 'workspace', summary: { title, surface: 'workspace', updatedAt: order } }) + '\n'
  try {
    const old = tool(1, 'running'), done = tool(2, 'completed')
    await fs.mkdir(path.dirname(visible('workspace')), { recursive: true })
    await fs.writeFile(visible('workspace'), JSON.stringify(old) + '\n')
    const data = new WorkbenchDataStore(profile)
    await data.prepareProjectJournals(project)
    expect(JSON.parse(await fs.readFile(visible('workspace'), 'utf8'))).toMatchObject({ 事件: '工具', 内容: '编译🌲', 状态: '进行中' })
    await data.appendJournal(project, key('workspace'), JSON.stringify(done) + '\n')
    expect(JSON.parse(await fs.readFile(visible('workspace'), 'utf8'))).toMatchObject({ 状态: '完成' })
    await data.appendJournal(project, key('index-updates'), index('1', '旧名'))
    await data.appendJournal(project, key('index-updates'), index('2', '新名'))
    expect(JSON.parse(await fs.readFile(visible('index-updates'), 'utf8'))).toMatchObject({ 对话: 'workspace', 名称: '新名' })
    const reopened = new WorkbenchDataStore(profile)
    expect(await reopened.conversationJournalPage(project, key('workspace'), 'workspace', 0, 0, 10)).toEqual([old, done])
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

it('pages a legacy branch with inherited duplicates and keeps its own later update', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'modmind-rewind-'))
  try {
    const data = new WorkbenchDataStore(path.join(root, 'profile')), store = new ConversationStore(data)
    const base = await store.create(root, { id: 'ws-branch', surface: 'workspace' })
    const inherited = Array.from({ length: 220 }, (_, i) => ({ id: 'answer-' + i, kind: 'answer', content: '回复' + i }))
    const duplicate = { ...inherited.at(-1)!, sequence: 4200 }
    const fresh = { id: 'fresh', kind: 'answer', content: '分支的最后一条回复', sequence: 1 }
    await data.write(root, '.modmind/conversations-v2/ws-branch.json', JSON.stringify({ ...base, generation: 1, lastSequence: 1, checkpointSequence: 1,
      parent: { conversationId: 'workspace', generation: 0 }, view: { timeline: [...inherited, duplicate, fresh] } }))
    const page = await store.historyPage(root, base.id, { limit: 3 })
    expect(page?.total).toBe(221)
    expect(page?.items).toEqual([inherited[218], inherited[219], fresh])
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

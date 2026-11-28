import { randomUUID } from 'node:crypto'
import { createReadStream, promises as fs } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { stripVTControlCharacters, isDeepStrictEqual } from 'node:util'
import { expandJournalLine } from './conversationJournalCodec'
import { isMissingFileError, retryTransientFileLock } from './fileLockRetry'

type Fields = Record<string, unknown>
type Row = Record<string, string>
const fields = (value: unknown): Fields => value && typeof value === 'object' && !Array.isArray(value) ? value as Fields : {}
function text(value: unknown): string {
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join('\n')
  return typeof value === 'string' ? stripVTControlCharacters(value).replace(/\uFFFD+/gu, '〔原记录缺字〕').replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+/giu, '〔图片数据〕').replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/gu, '') : ''
}
const statusNames: Record<string, string> = { running: '进行中', completed: '完成', failed: '失败', cancelled: '已取消', pending: '等待中' }

class JournalRows {
  private specialistSequence = 0
  readonly rows = new Map<string, Row>()
  private readonly streams = new Map<string, string>()
  private readonly seen = new Map<string, number>()
  private readonly unlabelledReply = new Map<string, string>()
  private readonly indexOrder = new Map<string, string>()

  apply(line: string, specialist: boolean): boolean {
    let event: Fields
    try { event = fields(JSON.parse(line)) } catch { return false }
    if (specialist) {
      const payload = fields(event.payload), sequence = ++this.specialistSequence
      event = { ...event, sequence, eventId: text(payload.eventId) || String(sequence), turnId: 'specialist', time: payload.time }
    }
    const summary = fields(event.summary)
    if (typeof event.order === 'string' && typeof event.id === 'string') {
      const id = event.id
      if ((this.indexOrder.get(id) ?? '') >= event.order) return false
      this.indexOrder.set(id, event.order)
      if (event.deleted) return this.rows.delete(id)
      return this.set(id, { 对话: id, 名称: text(summary.title), 页面: summary.surface === 'inspiration' ? '灵感' : '工作', 更新: text(summary.updatedAt), ...(summary.archived ? { 状态: '已归档' } : {}) })
    }
    if (typeof event.eventId !== 'string' || typeof event.sequence !== 'number') return false
    const eventKey = JSON.stringify([event.generation, event.eventId])
    if ((this.seen.get(eventKey) ?? -1) >= event.sequence) return false
    this.seen.set(eventKey, event.sequence)
    const p = fields(event.payload), a = fields(p.activity), reasoning = fields(p.reasoning)
    const turn = JSON.stringify([event.generation, event.turnId, event.runId ?? ''])
    const item = text(p.itemId) || text(p.streamId)
    const key = (type: string, id: string) => JSON.stringify([turn, type, id])
    const record = (kind: string, body: string, extra: Row = {}): Row => ({ 时间: text(event.time), 事件: kind, ...(body ? { 内容: body } : {}), ...extra })
    if (event.kind === 'user') return this.set(eventKey, record('提问', text(p.prompt) || text(p.content) || text(event.payload)))
    if (event.kind === 'progress') return this.set(key('stage', text(p.stage) || text(p.id)), record('进度', text(p.title) || text(p.detail), { 状态: statusNames[text(p.status)] || text(p.status) }))
    if (event.kind === 'system') return this.set(eventKey, record('系统', text(p.content) || text(p.message) || text(event.payload)))
    if (event.kind !== 'output') return false
    if (p.kind === 'usage' || p.kind === 'start') return false
    if (p.kind === 'tool') {
      const id = key('tool', item || event.eventId)
      const state = text(a.status)
      const title = text(a.title) || text(a.tool) || text(p.content)
      const fileList = Array.isArray(a.files) ? a.files.map(file => text(file) || text(fields(file).path)).filter(Boolean).join('、') : ''
      const delivery = a.specialist && state === 'completed' ? text(a.detail) : ''
      return this.set(id, record('工具', title, { ...(delivery ? { 结果: delivery.length > 480 ? delivery.slice(0, 480) + '…' : delivery } : {}), 状态: statusNames[state] || state, ...(fileList ? { 文件: fileList } : {}), ...(state === 'failed' ? { 原因: (text(a.detail) || text(a.output)).slice(-2000) } : {}) }))
    }
    if (p.kind === 'reasoning') {
      const id = key('summary', item || 'current')
      if (reasoning.phase === 'completed') {
        const body = text(reasoning.summary) || this.streams.get(id)
        this.streams.delete(id)
        return body ? this.set(id, record('思考摘要', body)) : false
      }
      if (reasoning.phase !== 'delta' || reasoning.channel !== 'summary') return false
      const body = (this.streams.get(id) ?? '') + text(p.content)
      this.streams.set(id, body)
      return body ? this.set(id, record('思考摘要', body)) : false
    }
    const body = text(p.content)
    if (p.kind === 'delta' || p.kind === 'response' || p.kind === 'answer') {
      let id = key('reply', item || event.eventId)
      if (!item) {
        const prior = this.unlabelledReply.get(turn)
        if (prior && (this.streams.has(prior) || p.kind !== 'delta' && this.rows.get(prior)?.内容 === body)) id = prior
        this.unlabelledReply.set(turn, id)
      }
      const content = p.kind === 'delta' ? (this.streams.get(id) ?? '') + body : body || this.streams.get(id)
      if (!content) return false
      if (p.kind === 'delta') this.streams.set(id, content)
      else this.streams.delete(id)
      return this.set(id, record('回复', content))
    }
    if (!body) return false
    const kind = ({ warning: '提醒', error: '错误', message: '消息' } as Record<string, string>)[text(p.kind)] ?? '消息'
    return this.set(key(kind, item || event.eventId), record(kind, body))
  }

  private set(id: string, row: Row): boolean {
    const prior = this.rows.get(id)
    if (prior?.时间 && row.时间) row.时间 = prior.时间
    if (isDeepStrictEqual(prior, row)) return false
    this.rows.set(id, row)
    return true
  }
}

type Cursor = { identity: string; size: number; modified: number; view: JournalRows }

/** Called under the replay file lock. The durable cursor is the replay itself. */
export class ReadableWorkbenchJournal {
  private readonly cursors = new Map<string, Cursor>()

  constructor(private readonly specialist = false) {}

  async sync(replay: string, visible: string): Promise<void> {
    const stat = await fs.stat(replay)
    const prior = this.cursors.get(replay), identity = stat.dev + ':' + stat.ino
    const incremental = prior?.identity === identity && prior.size <= stat.size &&
      (prior.size < stat.size || prior.modified === stat.mtimeMs)
    const start = incremental ? prior.size : 0
    const view = incremental ? prior.view : new JournalRows()
    let changed = !incremental
    try {
      if (start < stat.size) {
        const input = createReadStream(replay, { start, end: stat.size - 1, encoding: 'utf8' })
        const lines = createInterface({ input, crlfDelay: Infinity })
        try {
          for await (const line of lines) for (const expanded of expandJournalLine(line)) {
            if (view.apply(expanded, this.specialist)) changed = true
          }
        } finally { lines.close(); input.destroy() }
      }
      if (changed) {
        await fs.mkdir(path.dirname(visible), { recursive: true })
        const tmp = visible + '.' + randomUUID() + '.tmp'
        try {
          await fs.writeFile(tmp, Array.from(view.rows.values(), row => JSON.stringify(row) + '\n').join(''), { flag: 'wx', mode: 0o600 })
          await retryTransientFileLock(() => fs.rename(tmp, visible))
        } finally { await fs.rm(tmp, { force: true }) }
      }
      this.cursors.delete(replay)
      if (this.cursors.size >= 8) this.cursors.delete(this.cursors.keys().next().value!)
      this.cursors.set(replay, { identity, size: stat.size, modified: stat.mtimeMs, view })
    } catch (error) { this.cursors.delete(replay); throw error }
  }

  /** An old project may have this as its only surviving replay. Preserve it before replacing its display. */
  async migrate(replay: string, visible: string): Promise<void> {
    try { await fs.stat(replay); return } catch (error) { if (!isMissingFileError(error)) throw error }
    const handle = await fs.open(visible, 'r').catch(error => { if (!isMissingFileError(error)) throw error })
    if (!handle) return
    let legacy = false
    try {
      const bytes = Buffer.alloc(64)
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0)
      legacy = bytesRead > 0 && !/^\{"(?:时间|对话)":/u.test(bytes.subarray(0, bytesRead).toString('utf8'))
    } finally { await handle.close() }
    if (!legacy) return
    await fs.mkdir(path.dirname(replay), { recursive: true })
    await retryTransientFileLock(() => fs.rename(visible, replay))
    for (const suffix of ['.offsets.bin', '.offsets.json']) {
      try { await fs.rename(visible + suffix, replay + suffix) } catch (error) { if (!isMissingFileError(error)) throw error }
    }
    await this.sync(replay, visible)
  }
}

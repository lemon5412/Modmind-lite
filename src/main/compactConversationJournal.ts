import { createReadStream, promises as fs } from 'node:fs'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { compactJournalLines, expandJournalLine, formatConversationLines } from './conversationJournalCodec'

const marker = '{"journalFormat":2}'
const compactedSizes = new Map<string, number>()

/** Caller holds this replica's journal lock. The old inode survives until a verified replacement is ready. */
export async function compactLegacyJournal(target: string, endOfTurn = false, readableCopy = false): Promise<void> {
  const file = await fs.open(target, 'r').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!file) return
  try {
    const size = (await file.stat()).size
    if (size < 512 * 1024) return
    const header = Buffer.alloc(marker.length)
    await file.read(header, 0, header.length, 0)
    if (header.toString() === marker) {
      if (!endOfTurn) return
      const previous = compactedSizes.get(target) ?? 0
      if (size >= previous && size - previous < Math.max(256 * 1024, previous / 4)) return
    }
  } finally { await file.close() }
  const temporary = target + '.' + randomUUID() + '.tmp'
  const out = await fs.open(temporary, 'wx', 0o600)
  try {
    try {
      await out.writeFile(marker + '\n')
      const input = createReadStream(target, { encoding: 'utf8' })
      const reader = createInterface({ input, crlfDelay: Infinity })
      let rows: string[] = [], bytes = 0
      async function flush(): Promise<void> {
        if (!rows.length) return
        const blocks = compactJournalLines(rows)
        const packed = readableCopy ? formatConversationLines(blocks) : blocks
        const restored = packed.flatMap(expandJournalLine)
        if (restored.length !== rows.length || restored.some((line, i) => line !== rows[i] && !isDeepStrictEqual(JSON.parse(line), JSON.parse(rows[i])))) throw new Error('对话日志还原校验失败')
        await out.writeFile(packed.join('\n') + '\n')
        rows = []; bytes = 0
      }
      try {
        for await (const line of reader) {
          for (const event of expandJournalLine(line)) {
            rows.push(event); bytes += event.length
            if (rows.length >= 256 || bytes >= 512 * 1024) await flush()
          }
        }
        await flush()
      } finally { reader.close(); input.destroy() }
      await out.sync()
    } finally { await out.close() }
    await fs.rename(temporary, target)
    if (compactedSizes.size >= 512) compactedSizes.delete(compactedSizes.keys().next().value!)
    compactedSizes.set(target, (await fs.stat(target)).size)
  } finally { await fs.rm(temporary, { force: true }) }
}

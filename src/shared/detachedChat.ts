import type { AiSurface } from './types'

export function detachedChatTarget(path: string, id: string, surface: AiSurface): string {
  return 'chat:' + JSON.stringify([path, id, surface])
}
export function parseDetachedChat(value: string | null) {
  if (!value?.startsWith('chat:')) return null
  try {
    const data: unknown = JSON.parse(value.slice(5))
    if (!Array.isArray(data) || data.length !== 3) return null
    const [path, id, surface] = data
    if (typeof path !== 'string' || !path || typeof id !== 'string' || !id || (surface !== 'inspiration' && surface !== 'workspace')) return null
    return { path, id, surface: surface as AiSurface }
  } catch { return null }
}

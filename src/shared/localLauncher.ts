import type { ProjectInfo } from './types'

export function supportsLocalLauncher(project: ProjectInfo) {
  return !project.draft && (['fabric','quilt','forge','neoforge'].includes(project.loader) || project.kind === 'server-plugin' || project.kind === 'shader')
}

export type GameTestEnvironment = 'builtin' | 'local'
export type LocalLauncherKind = 'PCL' | 'HMCL'
export type InstanceLayout = 'isolated' | 'shared' | 'custom'

export type LocalLauncherAction =
  | { op: 'state' | 'library' | 'gameDirectory' | 'sync' | 'play' | 'latestAndPlay' | 'buildAndPlay' }
  | { op: 'environment'; environment: GameTestEnvironment }
  | { op: 'launcher'; kind: LocalLauncherKind }
  | { op: 'version'; id: string }
  | { op: 'layout'; layout: 'isolated' | 'shared' }

export interface LocalLauncherState {
  kind?: LocalLauncherKind
  launcher?: string
  library?: string
  version?: string
  versions: string[]
  environment?: GameTestEnvironment
  environmentHint?: string
  layout?: InstanceLayout
  mods?: string
  message?: string
}

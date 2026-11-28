export type LocalLauncherKind = 'PCL' | 'HMCL'
export type InstanceLayout = 'isolated' | 'shared' | 'custom'

export type LocalLauncherAction =
  | { op: 'state' | 'library' | 'gameDirectory' | 'sync' | 'play' | 'latestAndPlay' }
  | { op: 'launcher'; kind: LocalLauncherKind }
  | { op: 'version'; id: string }
  | { op: 'layout'; layout: 'isolated' | 'shared' }

export interface LocalLauncherState {
  kind?: LocalLauncherKind
  launcher?: string
  library?: string
  version?: string
  versions: string[]
  layout?: InstanceLayout
  mods?: string
  message?: string
}

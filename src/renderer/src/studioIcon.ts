import { Blocks, Box, Layers, Server, Sun, type LucideIcon } from 'lucide-react'
import { liteEdition } from '../../shared/edition'

export function studioIcon(pluginId: string): LucideIcon {
  switch (pluginId) {
    case 'studio-mod': return liteEdition ? Box : Blocks
    case 'studio-modpack': return Layers
    case 'studio-server-plugin': return Server
    case 'studio-shader': return Sun
    default: return Blocks
  }
}

import { useEffect, useRef, useState } from 'react'
import { FolderOpen, Package, Plus, Puzzle, X, type LucideIcon } from 'lucide-react'
import type { FeatureNavigationEntry, FeaturePluginCatalogEntry } from '../../../shared/featurePlugins'
import type { ProjectInfo, UiMode } from '../../../shared/types'
import { featurePageApplies, featureProjectStudioId } from '../../../shared/featureApplicability'
import type { FeaturePageDefinition, FeatureRendererModule } from '../featurePluginTypes'
import { featureNavigationIcon } from '../featureNavigationIcons'
import { studioIcon } from '../studioIcon'

export interface RailShortcut {
  key: string
  label: string
  icon: LucideIcon
  record: Pick<FeaturePluginCatalogEntry, 'id' | 'enabled'>
  page?: Pick<FeaturePageDefinition, 'id'>
  studioId?: string
}

function shortcutOrder(a: RailShortcut, b: RailShortcut): number {
  return Number(Boolean(a.studioId)) - Number(Boolean(b.studioId)) || a.label.localeCompare(b.label, 'zh-CN')
}

export function initialShortcuts(entries: readonly FeatureNavigationEntry[]): RailShortcut[] {
  return entries.map(entry => ({
    key: entry.kind + ':' + entry.id,
    label: entry.label,
    record: { id: entry.pluginId, enabled: entry.enabled },
    page: entry.kind === 'page' ? { id: entry.id } : undefined,
    studioId: entry.kind === 'studio' ? entry.id : undefined,
    icon: entry.kind === 'studio' ? studioIcon(entry.pluginId)
      : entry.kind === 'page' ? featureNavigationIcon(entry.icon ?? '') ?? Puzzle : Package
  })).sort(shortcutOrder)
}

export interface InstalledShortcut extends RailShortcut {
  record: FeaturePluginCatalogEntry
  page?: FeaturePageDefinition
}

export function installedShortcuts(catalog: FeaturePluginCatalogEntry[], modules: Record<string, FeatureRendererModule>): InstalledShortcut[] {
  const entries: InstalledShortcut[] = []
  for (const record of catalog) {
    if (!record.installed) continue
    const pages = record.available ? modules[record.id]?.pages ?? [] : []
    const studios = record.available ? record.manifest?.studios ?? [] : []
    for (const page of pages) entries.push({ key: 'page:' + page.id, label: page.label, icon: page.icon, record, page })
    for (const studio of studios) entries.push({ key: 'studio:' + studio.id, label: studio.name, icon: studioIcon(record.id), record, studioId: studio.id })
    if (!pages.length && !studios.length) entries.push({ key: 'package:' + record.id, label: record.name, icon: Package, record })
  }
  return entries.sort(shortcutOrder)
}

export function acceptsShortcut(item: InstalledShortcut, project: ProjectInfo | null, mode: UiMode): boolean {
  if (item.studioId) return Boolean(project && item.studioId === featureProjectStudioId(project))
  if (!item.page || (!project && (item.page.sidebarWithoutProject === false || item.page.scope === 'project'))) return false
  return featurePageApplies(item.page, project, mode)
}

export function ShortcutProjectPicker({ item, projects, onOpen, onCreate, onClose }: {
  item: InstalledShortcut; projects: ProjectInfo[]; onOpen: (project: ProjectInfo) => Promise<void>
  onCreate: () => void; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close() }, [])
  return <dialog ref={ref} className="dialog shortcut-project-picker" aria-labelledby="shortcut-project-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <div className="dialog-header"><h2 id="shortcut-project-title">{item.label}</h2>
      <button className="icon-button" aria-label="关闭" disabled={busy} onClick={onClose}><X size={16} /></button></div>
    <div className="shortcut-project-list">
      <p>{projects.length ? '选择要使用此功能的项目' : '暂无适用的最近项目，可新建项目后使用。'}</p>
      {projects.map(project => <button type="button" key={project.path} disabled={busy} onClick={async () => {
        setBusy(true); setError('')
        try { await onOpen(project) } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); setBusy(false) }
      }}><FolderOpen size={16} /><span>{project.name}<small>{project.path}</small></span></button>)}
      {error && <p role="alert">{error}</p>}
    </div>
    <div className="dialog-footer"><button className="secondary-button" disabled={busy} onClick={onCreate}><Plus size={15} />新建项目</button></div>
  </dialog>
}

export function InstalledFeatureList({ items, view, onOpen }: {
  items: RailShortcut[]; view: string; onOpen: (item: RailShortcut) => void
}) {
  if (!items.length) return null
  return <details open className="installed-shortcuts">
    <summary>已安装功能</summary>
    <nav aria-label="已安装功能">{items.map(item => {
      const Icon = item.icon
      return <button type="button" key={item.key} title={item.label} aria-current={item.page?.id === view ? 'page' : undefined}
        onClick={() => onOpen(item)}><Icon /><span className="truncate">{item.label}</span>
        {!item.record.enabled && <small>已停用</small>}</button>
    })}</nav>
  </details>
}

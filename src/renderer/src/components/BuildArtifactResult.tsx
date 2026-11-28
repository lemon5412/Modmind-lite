import { createContext, useState, type ReactNode } from 'react'
import { Check, MoreHorizontal, Package } from 'lucide-react'
import type { ProjectFileTarget } from '../../../shared/projectFileLinks'
import type { BuildArtifactLink } from '../../../shared/creationFeedback'
import './build-artifact-result.css'

export const ReplyBuildArtifact = createContext<BuildArtifactLink | undefined>(undefined)

export function BuildFileLink({ target, projectPath, children }: { target: ProjectFileTarget; projectPath: string; children: ReactNode }) {
  const [error, setError] = useState('')
  async function act(action: 'reveal' | 'menu') {
    setError('')
    try { await window.modmind.project.fileLinkAction(projectPath, target, action) }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
  }
  return <><a className="build-file-link" href={'#file-' + encodeURIComponent(target.path)} title={'在文件资源管理器中打开 ' + target.path}
    onClick={event => { event.preventDefault(); void act('reveal') }}
    onContextMenu={event => { event.preventDefault(); void act('menu') }}>{children}</a>
    {error && <span role="status" className="build-artifact-feedback">{error}</span>}</>
}

export default function BuildArtifactResult({ artifact, projectPath }: { artifact: BuildArtifactLink; projectPath: string }) {
  const [error, setError] = useState('')
  const name = artifact.path.split('/').at(-1)
  const size = artifact.size
  async function act(action: 'reveal' | 'menu') {
    setError('')
    try { await window.modmind.project.fileLinkAction(projectPath, { path: artifact.path, artifactId: artifact.id }, action) }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
  }
  return <section className="build-artifact-result" aria-label="构建成品">
    <strong className="build-success"><Check size={15} />构建成功</strong>
    <div className="build-artifact-file">
      <BuildFileLink target={{ path: artifact.path, artifactId: artifact.id }} projectPath={projectPath}><Package size={16} /><span>{name}</span></BuildFileLink>
      {size !== undefined && <small>{size < 1024 ? size + ' B' : size < 1048576 ? (size / 1024).toFixed(1) + ' KiB' : (size / 1048576).toFixed(1) + ' MiB'}</small>}
      <button type="button" aria-label={'更多文件操作 ' + name} aria-haspopup="menu" onClick={() => void act('menu')}><MoreHorizontal size={17} /></button>
    </div>
    <div className="build-artifact-path">{artifact.path}</div>
    {error && <div role="status" className="build-artifact-feedback">{error}</div>}
  </section>
}

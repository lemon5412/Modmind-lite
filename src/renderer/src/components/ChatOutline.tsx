import { useEffect, useRef, useState } from 'react'
import { Bookmark, CornerDownLeft, Globe } from 'lucide-react'
import { previewUrl, type TurnMark } from '../chatPresentation'

function readSaved(key: string): TurnMark[] {
  try { const value = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(value) ? value.filter(m => m && typeof m.id === 'string' && typeof m.title === 'string' && typeof m.excerpt === 'string') : []
  } catch { return [] }
}
export default function ChatOutline({ turns, active, storageKey, jump, getOffset }: {
  turns: TurnMark[]; active?: string; storageKey: string; jump: (m: TurnMark) => void; getOffset?: (id: string) => number | undefined
}) {
  const [saved, setSaved] = useState(() => readSaved(storageKey))
  const [hover, setHover] = useState<string>()
  const [onlySaved, setOnlySaved] = useState(false)
  const [error, setError] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  const shown = onlySaved ? saved.map(m => turns.find(t => t.id === m.id) ?? m) : turns
  const selected = shown.find(m => m.id === hover)
  const link = previewUrl(selected?.url)
  const marked = saved.some(m => m.id === hover)
  useEffect(() => { const el = list.current?.querySelector<HTMLElement>('[aria-current="true"]'); if (!el || !list.current || hover) return
    if (el.offsetTop < list.current.scrollTop || el.offsetTop + el.clientHeight > list.current.scrollTop + list.current.clientHeight) list.current.scrollTop = el.offsetTop - list.current.clientHeight / 2
  }, [active, onlySaved, hover])
  function toggle(mark: TurnMark) {
    const next = marked ? saved.filter(m => m.id !== mark.id) : [...saved, { ...mark, offset: getOffset?.(mark.id) }]
    try { localStorage.setItem(storageKey, JSON.stringify(next)); setSaved(next); setError(''); if (!next.length) setOnlySaved(false) }
    catch { setError('书签未能保存') }
  }
  if (!turns.length && !saved.length) return null
  return <nav className="chat-outline" aria-label="对话定位" onPointerLeave={() => setHover(undefined)}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setHover(undefined) }}
    onKeyDown={e => { if (e.key === 'Escape') { setHover(undefined); e.stopPropagation() } }}>
    {saved.length > 0 && <button className="outline-saved" aria-label="只看收藏" title="只看收藏" aria-pressed={onlySaved} onClick={() => { setOnlySaved(!onlySaved); setHover(undefined) }}><Bookmark size={13} /></button>}
    <div className="outline-marks" ref={list} onScroll={() => setHover(undefined)}>{shown.map(mark => {
      const preview = (el: HTMLElement) => { setTop(el.getBoundingClientRect().top - el.closest('nav')!.getBoundingClientRect().top); setHover(mark.id) }
      return <button type="button" key={mark.id} aria-label={'定位：' + mark.title} aria-current={active === mark.id}
        data-saved={saved.some(m => m.id === mark.id) || undefined} onFocus={e => preview(e.currentTarget)}
        onPointerEnter={e => preview(e.currentTarget)} onClick={() => jump(mark)}><i /></button>
    })}</div>
    {selected && <div className="outline-flyout" style={{ top }}><div className="outline-card">
      <button className="outline-bookmark" aria-label={marked ? '取消收藏' : '收藏此轮'} aria-pressed={marked} onClick={() => toggle(selected)}><Bookmark size={15} /></button>
      <button className="outline-preview" onClick={() => jump(selected)}><strong>{selected.title}</strong>
        {selected.excerpt && <span>{selected.excerpt}</span>}<small><CornerDownLeft size={12} />定位到此轮</small></button>
      {link && <a className="outline-link" href={link.href} target="_blank" rel="noopener noreferrer"><Globe size={12}/>网页预览 · {link.host}</a>}
      {error && <small role="alert">{error}</small>}</div></div>}
  </nav>
}

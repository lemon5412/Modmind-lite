import { useState } from 'react'
import { ArrowUpRight, Globe } from 'lucide-react'

interface WebLink { href: string; title: string; site: string; description: string }
export function collectWebLinks(fragment: DocumentFragment): WebLink[] {
  const links = new Map<string, WebLink>()
  for (const a of fragment.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    try {
      const url = new URL(a.href)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || links.has(url.href)) continue
      const label = a.textContent?.trim() || ''
      const title = label && label !== url.href ? label : url.hostname
      const paragraph = a.closest('p, li')?.textContent?.trim() || ''
      links.set(url.href, { href: url.href, site: url.host, title,
        description: (paragraph && paragraph !== label ? paragraph : url.pathname + url.search).slice(0, 180) })
    } catch { /* A malformed reference remains plain content. */ }
  }
  return [...links.values()]
}
export default function WebPreviewCards({ links }: { links: WebLink[] }) {
  const [all, setAll] = useState(false)
  if (!links.length) return null
  return <div className="chat-web-previews">{(all ? links : links.slice(0, 2)).map(link =>
    <a key={link.href} className="chat-web-card" aria-label={'打开网页预览：' + link.title} href={link.href} target="_blank" rel="noopener noreferrer">
      <strong>{link.title}</strong><ArrowUpRight size={14} />{link.description !== '/' && <span>{link.description}</span>}
      <small><Globe size={13} />网页预览 · {link.site}</small></a>)}
    {links.length > 2 && <button onClick={() => setAll(!all)}>{all ? '收起链接' : '显示其余 ' + (links.length - 2) + ' 个链接'}</button>}</div>
}

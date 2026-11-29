import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'

interface WebLink { href: string; site: string }
export function collectWebLinks(fragment: DocumentFragment): WebLink[] {
  const links = new Map<string, WebLink>()
  for (const a of fragment.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    try {
      const url = new URL(a.getAttribute('href') || '')
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || links.has(url.href)) continue
      links.set(url.href, { href: url.href, site: url.host.replace(/^www\./i, '') })
    } catch { /* A malformed reference remains plain content. */ }
  }
  return [...links.values()]
}
export default function WebPreviewCards({ links }: { links: WebLink[] }) {
  const [all, setAll] = useState(false)
  if (!links.length) return null
  return <div className="chat-web-previews">{(all ? links : links.slice(0, 2)).map(link =>
    <a key={link.href} className="chat-web-card" aria-label={'打开 ' + link.href} title={link.href} href={link.href} target="_blank" rel="noopener noreferrer">
      <strong>{link.site}</strong><ArrowUpRight size={13} aria-hidden="true" /></a>)}
    {links.length > 2 && <button onClick={() => setAll(!all)}>{all ? '收起链接' : '显示其余 ' + (links.length - 2) + ' 个链接'}</button>}</div>
}

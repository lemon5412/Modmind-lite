import { useEffect, useState } from 'react'
import { UserRound } from 'lucide-react'
import { accountAppearance, type AccountAppearance } from '../../../shared/accountProfile'
import { formatQuotaCredits, quotaRing } from '../../../shared/quotaCredits'
import './account-avatar.css'

export function AccountAvatar({ profile, name, size = 29, className = '', balanceCents }: {
  profile?: AccountAppearance; name?: string; size?: number; className?: string; balanceCents?: string
}): React.JSX.Element {
  const [clock, tick] = useState(0)
  const [failed, setFailed] = useState<string>()
  const [failedFrame, setFailedFrame] = useState<string>()
  const { avatarUrl, avatarFrameUrl } = accountAppearance(profile ?? {})
  useEffect(() => {
    const expires = Date.parse(profile?.helperExpiresAt ?? '')
    if (!(expires > Date.now())) return
    const timer = setTimeout(() => tick(value => value + 1), Math.min(expires - Date.now() + 1, 2_147_483_647))
    return () => clearTimeout(timer)
  }, [profile?.helperExpiresAt, avatarFrameUrl, clock])
  // Remounting an image after a URL change or explicit refresh permits recovery from an earlier failure.
  useEffect(() => { setFailed(undefined); setFailedFrame(undefined) }, [profile])
  const ring = quotaRing(balanceCents)
  const balanceLabel = ring ? '余额 ' + formatQuotaCredits(balanceCents) + ' · 每圈 1,000 额度' : undefined
  const layer = Number(ring && ring.layer < 1000n ? ring.layer : 1000n)
  const light = 50 + 20 * Math.max(0, layer - 2) / Math.max(1, layer)
  const arcColor = layer <= 1 ? 'var(--theme-accent)' : `color-mix(in srgb, var(--theme-accent) ${100 - light}%, white)`
  return <span title={balanceLabel} className={`account-avatar ${className}`} style={{ width: size, height: size, flexBasis: size }} role="img" aria-label={[name ? `${name}的头像` : '账号头像', balanceLabel].filter(Boolean).join('，')}>
    {avatarUrl && failed !== avatarUrl
      ? <img className="account-avatar-photo" src={avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setFailed(avatarUrl)} />
      : name ? <span aria-hidden="true">{Array.from(name.trim())[0]?.toLocaleUpperCase()}</span> : <UserRound size={Math.max(12, Math.round(size * .55))} aria-hidden="true" />}
    {avatarFrameUrl && failedFrame !== avatarFrameUrl && <img className="account-avatar-frame" src={avatarFrameUrl} alt="" referrerPolicy="no-referrer" onError={() => setFailedFrame(avatarFrameUrl)} />}
    {ring && <svg className="account-quota-ring" viewBox="0 0 40 40" aria-hidden="true" fill="none" strokeWidth="3">
      <circle cx="20" cy="20" r="18"
        style={{ color: ring.layer > 1n ? 'var(--quota-base)' : 'var(--quota-track)' }} stroke="currentColor" />
      {ring.layer > 0n && <circle key={String(ring.layer)} className="account-quota-arc account-quota-lit" cx="20" cy="20" r="18" pathLength="1"
        transform="rotate(-90 20 20)" style={{ color: arcColor }} stroke="currentColor" strokeLinecap="round" strokeDasharray="1 1" strokeDashoffset={1 - ring.fraction} />}
    </svg>}
  </span>
}

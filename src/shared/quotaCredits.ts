/** Device amounts are integer hundredths of a ModMind credit. */
export const QUOTA_CREDIT_SCALE = 100n

/** One ring represents 1,000 displayed credits, stored as hundredths. */
export function quotaRing(value?: string) {
  if (!value || !/^\d+$/.test(value)) return undefined
  const unit = 1000n * QUOTA_CREDIT_SCALE
  const amount = BigInt(value)
  const layer = amount ? (amount - 1n) / unit + 1n : 0n
  const fraction = amount ? Number((amount - 1n) % unit + 1n) / Number(unit) : 0
  return { layer, fraction }
}

export function formatQuotaCredits(value?: string): string {
  if (!value || !/^\d+$/.test(value)) return '—'
  const amount = BigInt(value)
  return `◈${amount / QUOTA_CREDIT_SCALE}.${String(amount % QUOTA_CREDIT_SCALE).padStart(2, '0')}`
}

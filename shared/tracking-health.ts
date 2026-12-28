import type { WishItem } from './types'
import { trackingLinks } from './tracking'
export type TrackingHealth = 'fresh'|'stale'|'failed'|'out_of_stock'|'manual'|'never'|'missing'|'paused'|'pending'
export const healthLabels: Record<TrackingHealth,string> = {fresh:'Up to date',stale:'Out of date',failed:'Check failed',out_of_stock:'Out of stock',manual:'Update by hand',never:'Not checked yet',missing:'Needs a link',paused:'Paused',pending:'Waiting to sync'}
export const needsAttention=(health:TrackingHealth)=>['failed','missing','stale'].includes(health)
// Only ask for help when a person can fix it. A sold-out product or a store that refuses
// automated checks is not a broken link.
const unfixable=['out_of_stock','no_offer','blocked','unpriced']
function failedHealth(item:WishItem):TrackingHealth {
  const reasons=(item.price_check_details?.retailer_checks||[]).map(check=>check.reason)
  if (!reasons.length || reasons.some(reason=>!reason || !unfixable.includes(reason))) return 'failed'
  return reasons.includes('out_of_stock')?'out_of_stock':'manual'
}
export function trackingHealth(item: WishItem, now=Date.now()):TrackingHealth {
  if (item.status && item.status!=='active') return 'paused'
  if (item.pending_sync) return 'pending'
  if (!trackingLinks(item).length) return 'missing'
  if (item.refresh_status==='failed') return failedHealth(item)
  if (!item.checked_at || item.refresh_status==='never') return 'never'
  const checked=Date.parse(item.checked_at)
  return !Number.isFinite(checked) || now-checked>36*3600000 ? 'stale':'fresh'
}
// The result of pressing Retry or Refresh, in the same words as the saved status.
export function checkResult(item:Pick<WishItem,'price_check_details'|'refresh_status'>&Partial<WishItem>) {
  const health=item.refresh_status==='failed'?failedHealth(item as WishItem):'fresh'
  return {health,message:health==='out_of_stock'?'Still out of stock. We’ll keep checking.':health==='manual'?'This store can’t be checked automatically. Update the price by hand.':health==='failed'?'We couldn’t get a current price. Open the item for details; previous prices kept.':'Price check finished.'}
}
export function trackingReason(item:WishItem) {
  if (item.status && item.status!=='active') return 'Received and archived wishes keep their history; checks are paused.'
  if (item.pending_sync) return 'Sync this wish before checking its prices or setting a target.'
  if (!trackingLinks(item).length) return 'Add a product link so its price can be checked.'
  if (item.refresh_status==='never') return 'Manual prices are saved. The first price check is still to come.'
  if (item.refresh_status==='failed') {
    // Say which store and why, starting with one that can be fixed.
    const checks=(item.price_check_details?.retailer_checks||[]).filter(check=>check.reason)
    const check=checks.find(entry=>!unfixable.includes(entry.reason!)) || checks.find(entry=>entry.reason==='out_of_stock') || checks[0]
    if (check) return `${check.retailer.replace(/^www\./,'')}: ${check.note}`
  }
  return item.price_check_details?.warnings?.[0] || (item.refresh_status==='failed'?'No current price could be verified. The previous price was kept.':'')
}

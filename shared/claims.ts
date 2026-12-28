import type { WishItem } from './types'

// "taken" holds only wish IDs. The API never says who claimed someone else's gift.
export interface MyClaim {
  id: string
  item_id: string | null
  recipient: string
  name: string
  variant: string
  bought: boolean
  created_at: string
}
export interface ClaimData { taken: string[]; mine: MyClaim[] }
export function claimChanged(claim: MyClaim, item?: Pick<WishItem, 'name' | 'variant'>) {
  return !!item && (item.name !== claim.name || item.variant !== claim.variant)
}

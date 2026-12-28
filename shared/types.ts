export interface Offer {
  retailer: string
  url: string
  price_cents: number
  seller_type: 'manufacturer' | 'retailer' | 'marketplace'
  us_shipping: 'confirmed' | 'unknown'
  availability: 'in_stock' | 'unknown'
  shipping_note: string
}
export type WishPriority = 'idea' | 'really_want'
export type WishStatus = 'active' | 'received' | 'archived'
export interface ProductDraft {
  priority?: WishPriority
  gift_preferences?: string
  status?: WishStatus
  image_url?: string | null
  image_source_url?: string | null
  image_mode?: 'auto' | 'custom' | 'none'
  name: string
  variant: string
  category: string
  msrp_cents: number | null
  msrp_source_url: string | null
  offers: Offer[]
  notes: string
}
export interface WishItem extends ProductDraft {
  pending_sync?: boolean
  id: string
  list_id: string
  created_at: string
  checked_at: string | null
  refresh_status: 'never' | 'ok' | 'failed'
  last_attempt_at: string | null
  price_check_details?: PriceCheckDetails
}
export interface WishList {
  pending_sync?: boolean
  id: string
  owner_id: string
  name: string
  description: string
  occasion: 'everyday' | 'christmas' | 'birthday' | 'other'
  managed_for?: string | null
  // Set by the server on lists that belong to someone else.
  owner_name?: string
  created_at: string
  share_token: string | null
}
export interface SearchResult {
  resolved_urls?: { input: string; url: string }[]
  summary: string
  products: ProductDraft[]
  sources: { title: string; url: string }[]
  checked_at: string
  variants?: { label: string; url: string }[]
  retailer_checks?: PriceCheckDetails['retailer_checks']
  listings?: StoreListing[]
  warnings?: string[]
}

export type CheckReason = 'invalid' | 'no_links' | 'blocked' | 'busy' | 'unavailable' | 'response' | 'ambiguous' | 'metadata' | 'identity' | 'option' | 'redirected' | 'timeout' | 'connection' | 'out_of_stock' | 'replaced' | 'no_offer' | 'unpriced' | 'unverified' | 'provider'
// What a store called the product at a saved link when its price was last verified.
export interface StoreListing { url: string; name: string }
export interface PriceCheckDetails {
  warnings: string[]
  retailer_checks: { retailer: string; url: string | null; note: string; reason?: CheckReason }[]
  listings?: StoreListing[]
}
export interface PriceObservation {
  id: string
  item_id: string
  name: string
  variant: string
  observed_at: string
  source: 'search' | 'manual'
  offers: Offer[]
  msrp_cents: number | null
}
export interface Family {
  id: string
  owner_id: string
  name: string
  created_at: string
}
export interface FamilyMember {
  user_id: string
  display_name: string
  avatar_url: string | null
}
export interface FamilyDetail {
  family: Family
  members: FamilyMember[]
  links: { list_id: string }[]
}

export interface SearchStage {
  id: string
  label: string
  status: 'waiting' | 'running' | 'completed' | 'failed'
}
export interface ProductSearchJob {
  id: string
  user_id: string
  query: string
  product_url: string | null
  status: 'queued' | 'running' | 'completed' | 'failed'
  stages: SearchStage[]
  result: SearchResult | null
  error_message: string | null
  approved_item_id: string | null
  approved_snapshot: WishItem | null
  created_at: string
  updated_at: string
  finished_at: string | null
}

export interface PriceWatch {
  id: string
  user_id: string
  item_id: string
  target_cents: number
  is_met: boolean
  last_price_cents: number | null
  last_checked_at: string | null
  created_at: string
  updated_at: string
}
export interface PriceAlert {
  id: string
  watch_id: string
  user_id: string
  item_id: string
  name: string
  variant: string
  price_cents: number
  target_cents: number
  offer: Offer
  observed_at: string
  read_at: string | null
}
export interface PriceTrackingData {
  watches: PriceWatch[]
  alerts: PriceAlert[]
  unread_count: number
}

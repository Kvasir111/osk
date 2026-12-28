import type { SupabaseClient } from '@supabase/supabase-js'
import type { Offer, SearchResult, WishItem } from '../../shared/types'
import { trackingLinks } from '../../shared/tracking'
import { nameMatches, optionState } from './product-identity'
import { priceCents } from './product-scraper'

import { brightDataObservation, RetailCheckError as HomeDepotCheckError } from './brightdata-check'
export { RetailCheckError as HomeDepotCheckError } from './brightdata-check'

const dataset = 'gd_lmusivh019i7g97q2n'
export function homeDepotId(value: string): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || !/^(www\.)?homedepot\.com$/.test(url.hostname) || url.port || url.username || url.password) return null
    return url.pathname.match(/^\/p\/[^/]+\/(\d{9})\/?$/)?.[1] || null
  } catch { return null }
}
export function homeDepotEnabled() {
  return process.env.BRIGHTDATA_HOME_DEPOT_ENABLED === 'true' && !!process.env.BRIGHTDATA_API_KEY && /^\d{5}$/.test(process.env.HOME_DEPOT_ZIPCODE || '')
}
export function homeDepotLink(item: WishItem) { return trackingLinks(item).find(url => homeDepotId(url)) }
export function homeDepotOffer(record: any, url: string, item: WishItem, zipcode: string): Offer {
  if (!record || typeof record !== 'object') throw new HomeDepotCheckError('Home Depot returned no product details.')
  const id = homeDepotId(url)
  const cents = priceCents(record.final_price)
  const variation = record.variation?.value || ''
  const name = `${record.manufacturer || ''} ${record.product_name}`
  if (id && String(record.product_id) === id && record.zipcode === zipcode && record.in_stock === false && record.discontinued !== true)
    throw new HomeDepotCheckError('Home Depot says this is out of stock for your ZIP code. Its last price was kept.', 'out_of_stock')
  if (!id || String(record.product_id) !== id || homeDepotId(record.url) !== id || record.zipcode !== zipcode
    || record.currency !== 'USD' || cents === null || record.add_to_cart !== false || record.discontinued === true
    || record.in_stock !== true || typeof record.product_name !== 'string'
    || typeof record.seller_url !== 'string' || !/^https:\/\/(?:www\.)?homedepot\.com\/?$/.test(record.seller_url)
    || !nameMatches(item, url, name) || optionState(item.variant, name, variation) === 'different')
    throw new HomeDepotCheckError('Home Depot did not verify an available price for this exact product and variant.', 'unverified')
  // Conditional discounts are not a generally available checkout price.
  if (record.promotion_fulltext && /credit|card|member|coupon|code|subscribe|subscription|rebate|bulk|minimum|buy\s+\d/i.test(record.promotion_fulltext))
    throw new HomeDepotCheckError('Home Depot reported a conditional promotion. Keep this price manual until verified.', 'unverified')
  return { retailer: 'The Home Depot', url, price_cents: cents, seller_type: 'retailer', us_shipping: 'unknown', availability: 'in_stock',
    shipping_note: `Delivery ZIP requested: ${zipcode}${record.store_name ? ` · Provider store: ${String(record.store_name).slice(0,100)}` : ''}. Local pickup and shipping not verified. Before tax and shipping. ${String(record.promotion_fulltext || '').slice(0,400)}`.trim() }
}

// Only called inside a background worker. No retries of POST, no redirects, no
// arbitrary provider URLs, and bounded response size/time. A saved snapshot can
// be polled again after a timeout without launching another paid job.
export async function checkHomeDepot(db: SupabaseClient, item: WishItem, url: string): Promise<SearchResult> {
  if (!homeDepotEnabled()) throw new HomeDepotCheckError('Home Depot background checks are disabled.')
  const zipcode = process.env.HOME_DEPOT_ZIPCODE!
  const observation=await brightDataObservation(db,{label:'Home Depot',migration:'home-depot-checks.sql',rpc:'reserve_home_depot_check',table:'home_depot_checks',
    product:homeDepotId(url),zipcode,dataset,input:{url,zipcode,all_variations:false},validate:record=>homeDepotOffer(record,url,item,zipcode),
    fields:['product_id','url','product_name','manufacturer','variation','final_price','initial_price','currency','zipcode','in_stock','add_to_cart','discontinued','promotion_fulltext','store_name','seller_url']})
  const job={result:observation.record,checked_at:observation.checked_at}
  const offer=homeDepotOffer(job.result,url,item,zipcode)
  return {products:[{...item,offers:[offer]}],sources:[{title:job.result.product_name,url}],listings:[{url,name:`${job.result.manufacturer || ''} ${job.result.product_name}`.trim()}],checked_at:job.checked_at,
    summary:'Home Depot product price checked.',warnings:[],retailer_checks:[]}
}

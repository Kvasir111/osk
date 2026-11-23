import type { SupabaseClient } from '@supabase/supabase-js'
import type { Offer,SearchResult,WishItem } from '../../shared/types'
import { trackingLinks } from '../../shared/tracking'
import { amazonProductId } from './amazon-product-data'
import { amazonListingUrl,amazonShortLink,verifiedAmazonRedirect } from './amazon-links'
import { fetchProductPage } from './product-images'
import { identityMatches,priceCents } from './product-scraper'
import { brightDataObservation,RetailCheckError } from './brightdata-check'

export function amazonEnabled() {
  return process.env.BRIGHTDATA_AMAZON_ENABLED==='true' && !!process.env.BRIGHTDATA_API_KEY && /^\d{5}$/.test(process.env.AMAZON_ZIPCODE||process.env.HOME_DEPOT_ZIPCODE||'')
}
export function amazonLink(item:WishItem) {
  const links=trackingLinks(item)
  return links.find(url=>amazonProductId(url))||links.find(amazonShortLink)
}
export async function resolveAmazonListing(value:string,reader=fetchProductPage) {
  const direct=amazonListingUrl(value)
  if(direct)return direct
  if(!amazonShortLink(value))throw new RetailCheckError('Use an Amazon US product link or Amazon share link.')
  const page=await reader(value,AbortSignal.timeout(10000))
  if(!verifiedAmazonRedirect(value,page))throw new RetailCheckError('The Amazon share link did not resolve to a verified US product. Update its store link.')
  return amazonListingUrl(page.url)!
}
export function amazonOffer(record:any,url:string,item:WishItem,zipcode:string):Offer {
  const asin=amazonProductId(url)
  const box=record?.buybox_prices
  const oneTime=box?.one_time_purchase
  const standard=box?.final_price
  const amount=oneTime && typeof oneTime==='object' ? oneTime.price : oneTime ?? standard ?? record?.final_price
  const cents=priceCents(amount)
  const seller=record?.buybox_seller||record?.seller_name
  const variant=(Array.isArray(record?.variant_attributes)?record.variant_attributes:[]).map((value:any)=>String(value?.value||'')).join(' ')
  if(!record || !asin || record.asin!==asin || amazonProductId(record.url)!==asin || record.zipcode!==zipcode
    || record.currency!=='USD' || record.is_available!==true || cents===null
    || typeof seller!=='string' || !seller.trim() || /unknown|unverified|not specified/i.test(seller)
    || typeof record.title!=='string' || !identityMatches(item,`${record.brand||''} ${record.title}`,variant)
    || record.final_price_high!=null && priceCents(record.final_price_high)!==cents)
    throw new RetailCheckError('Amazon did not verify this exact product, variant, seller, and available USD price. Previous prices were kept.')
  const condition=String(record.variant_condition||'')
  const kind=String(record.buying_option_type||'')
  // The live catalogue's standard product responses use buybox_prices.final_price
  // and leave buying_option_type/variant_condition null. A matching regular
  // buy-box quote is acceptable unless another purchase type is identified.
  const regular=standard!=null && priceCents(standard)===priceCents(record.final_price)
    && !Object.keys(box).some(key=>/subscribe|subscription|sns/i.test(key))
  if(condition && !/^new$/i.test(condition) || /\b(?:renewed|refurbished|pre-owned|used condition)\b/i.test(record.title)
    || !oneTime && !(kind ? /^(?:new|buy_new|one[_ -]time[_ -]purchase)$/i.test(kind) : regular))
    throw new RetailCheckError('An ordinary new, one-time Amazon purchase price was not confirmed. Keep the price manual.')
  if(!oneTime && (record.coupon || record.coupon_description || record.amazon_checkout_promotion && Object.keys(record.amazon_checkout_promotion).length
    || /prime|member|coupon|subscribe|subscription|rebate/i.test(String(record.discount||''))))
    throw new RetailCheckError('Amazon reported discount conditions without a separate one-time price. Keep this price manual.')
  return {retailer:'Amazon',url,price_cents:cents,seller_type:'marketplace',availability:/\bin stock\b/i.test(record.availability||'') && !/out of|not in/i.test(record.availability)?'in_stock':'unknown',us_shipping:'unknown',
    shipping_note:`Seller: ${seller.slice(0,150)}. Delivery ZIP requested: ${zipcode}. One-time purchase; coupons, subscriptions, tax, shipping, and checkout eligibility unverified.`}
}
export async function checkAmazon(db:SupabaseClient,item:WishItem,value:string):Promise<SearchResult> {
  if(!amazonEnabled())throw new RetailCheckError('Amazon background checks are disabled.')
  const url=await resolveAmazonListing(value),zipcode=(process.env.AMAZON_ZIPCODE||process.env.HOME_DEPOT_ZIPCODE)!
  if([...new URL(url).searchParams.keys()].some(key=>!['th','psc'].includes(key)))throw new RetailCheckError('Use the exact Amazon product link without seller or offer selectors.')
  const observation=await brightDataObservation(db,{label:'Amazon',migration:'amazon-checks.sql',rpc:'reserve_amazon_price_check',table:'amazon_price_checks',
    product:amazonProductId(url),zipcode,dataset:'gd_l7q7dkf244hwjntr0',input:{url,zipcode,all_variations:false},validate:record=>amazonOffer(record,url,item,zipcode),
    fields:['asin','url','title','brand','variant_attributes','final_price','final_price_high','initial_price','currency','zipcode','seller_name','buybox_seller','seller_id','seller_url','is_available','availability','variant_condition','buying_option_type','buybox_prices','coupon','coupon_description','discount','amazon_checkout_promotion']})
  return {products:[{...item,offers:[amazonOffer(observation.record,url,item,zipcode)]}],sources:[{title:observation.record.title,url}],
    resolved_urls:[{input:value,url}],checked_at:observation.checked_at,summary:'Amazon product price checked.',warnings:[],retailer_checks:[]}
}

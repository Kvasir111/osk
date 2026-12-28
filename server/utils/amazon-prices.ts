import type { SupabaseClient } from '@supabase/supabase-js'
import type { Offer,SearchResult,WishItem } from '../../shared/types'
import { trackingLinks } from '../../shared/tracking'
import { amazonProductId } from './amazon-product-data'
import { amazonListingUrl,amazonShortLink,verifiedAmazonRedirect } from './amazon-links'
import { fetchShareTarget } from './product-images'
import { nameMatches,optionState } from './product-identity'
import { priceCents } from './product-scraper'
import { ProductPageError } from './product-page-errors'
import { brightDataObservation,RetailCheckError } from './brightdata-check'

export function amazonEnabled() {
  return process.env.BRIGHTDATA_AMAZON_ENABLED==='true' && !!process.env.BRIGHTDATA_API_KEY && /^\d{5}$/.test(process.env.AMAZON_ZIPCODE||process.env.HOME_DEPOT_ZIPCODE||'')
}
export function amazonLink(item:WishItem) {
  const links=trackingLinks(item)
  return links.find(url=>amazonProductId(url))||links.find(amazonShortLink)
}
function amazonSeller(value:string) {const query=new URL(value).searchParams;return query.get('smid')||query.get('m')}
export async function resolveAmazonListing(value:string,reader=fetchShareTarget) {
  const direct=amazonListingUrl(value)
  if(direct)return direct
  if(!amazonShortLink(value))throw new RetailCheckError('Use an Amazon US product link or Amazon share link.')
  const page=await reader(value,AbortSignal.timeout(10000))
  if(!verifiedAmazonRedirect(value,page))throw new RetailCheckError('The Amazon share link did not resolve to a verified US product. Update its store link.')
  return amazonListingUrl(page.url)!
}
export function amazonOffer(record:any,url:string,item:WishItem,zipcode:string,savedUrl=url):Offer {
  const asin=amazonProductId(url),selector=amazonSeller(url)
  const box=record?.buybox_prices
  const oneTime=box?.one_time_purchase
  const standard=box?.final_price
  const amount=oneTime && typeof oneTime==='object' ? oneTime.price : oneTime ?? standard ?? record?.final_price
  const cents=priceCents(amount)
  const seller=record?.buybox_seller||record?.seller_name
  const variant=(Array.isArray(record?.variant_attributes)?record.variant_attributes:[]).map((value:any)=>String(value?.value||'')).join(' ')
  if(record && asin && /^[A-Z0-9]{10}$/.test(record.asin||'') && record.asin!==asin)
    throw new RetailCheckError(new ProductPageError('replaced').message,'replaced')
  if(record?.asin===asin && (record.is_available===false || /^(?:currently unavailable|(?:temporarily )?out of stock)/i.test(String(record.availability||'').trim())))
    throw new RetailCheckError(new ProductPageError('out_of_stock').message,'out_of_stock')
  if(!record || !asin || record.asin!==asin || amazonProductId(record.url)!==asin || record.zipcode!==zipcode || typeof record.title!=='string')
    throw new RetailCheckError('Amazon did not return details for this exact product. Previous prices were kept.','unverified')
  // The product ID already matches exactly, so the wish itself can have any related name.
  if(!nameMatches(item,savedUrl,`${record.brand||''} ${record.title}`) || optionState(item.variant,`${record.brand||''} ${record.title}`,variant)==='different')
    throw new RetailCheckError('Amazon shows a different product or option at this link. Check the saved name, color, and size in Edit item.','identity')
  if(record.is_available!==true || record.currency!=='USD' || cents===null
    || typeof seller!=='string' || !seller.trim() || /unknown|unverified|not specified/i.test(seller)
    || record.final_price_high!=null && priceCents(record.final_price_high)!==cents)
    throw new RetailCheckError('Amazon did not confirm one available USD price and seller. Previous prices were kept.','unverified')
  if(selector && record.seller_id!==selector)
    throw new RetailCheckError('This link asks for one particular Amazon seller, and Amazon’s main offer is from another. Save the plain product link to follow the main offer.','option')
  const condition=String(record.variant_condition||'')
  const kind=String(record.buying_option_type||'')
  // The live catalogue's standard product responses use buybox_prices.final_price
  // and leave buying_option_type/variant_condition null. A matching regular
  // buy-box quote is acceptable unless another purchase type is identified.
  const regular=standard!=null && priceCents(standard)===priceCents(record.final_price)
    && !Object.keys(box).some(key=>/subscribe|subscription|sns/i.test(key))
  if(condition && !/^new$/i.test(condition) || /\b(?:renewed|refurbished|pre-owned|used condition)\b/i.test(record.title)
    || !oneTime && !(kind ? /^(?:new|buy_new|one[_ -]time[_ -]purchase)$/i.test(kind) : regular))
    throw new RetailCheckError('An ordinary new, one-time Amazon purchase price was not confirmed. Keep the price manual.','unverified')
  if(!oneTime && (record.coupon || record.coupon_description || record.amazon_checkout_promotion && Object.keys(record.amazon_checkout_promotion).length
    || /prime|member|coupon|subscribe|subscription|rebate/i.test(String(record.discount||''))))
    throw new RetailCheckError('Amazon reported discount conditions without a separate one-time price. Keep this price manual.','unverified')
  return {retailer:'Amazon',url,price_cents:cents,seller_type:'marketplace',availability:/\bin stock\b/i.test(record.availability||'') && !/out of|not in/i.test(record.availability)?'in_stock':'unknown',us_shipping:'unknown',
    shipping_note:`Seller: ${seller.slice(0,150)}. Delivery ZIP requested: ${zipcode}. One-time purchase; coupons, subscriptions, tax, shipping, and checkout eligibility unverified.`}
}
export async function checkAmazon(db:SupabaseClient,item:WishItem,value:string):Promise<SearchResult> {
  if(!amazonEnabled())throw new RetailCheckError('Amazon background checks are disabled.')
  const url=await resolveAmazonListing(value),zipcode=(process.env.AMAZON_ZIPCODE||process.env.HOME_DEPOT_ZIPCODE)!
  if([...new URL(url).searchParams.keys()].some(key=>!['th','psc','m','smid'].includes(key)))throw new RetailCheckError('Use the exact Amazon product link without seller or offer selectors.','option')
  // The provider looks up the product page itself; the seller is checked against its answer.
  const input=new URL(url);input.searchParams.delete('m');input.searchParams.delete('smid')
  const observation=await brightDataObservation(db,{label:'Amazon',migration:'amazon-checks.sql',rpc:'reserve_amazon_price_check',table:'amazon_price_checks',
    product:amazonProductId(url),zipcode,dataset:'gd_l7q7dkf244hwjntr0',input:{url:input.href,zipcode,all_variations:false},validate:record=>amazonOffer(record,url,item,zipcode,value),
    fields:['asin','url','title','brand','variant_attributes','final_price','final_price_high','initial_price','currency','zipcode','seller_name','buybox_seller','seller_id','seller_url','is_available','availability','variant_condition','buying_option_type','buybox_prices','coupon','coupon_description','discount','amazon_checkout_promotion']})
  return {products:[{...item,offers:[amazonOffer(observation.record,url,item,zipcode,value)]}],sources:[{title:observation.record.title,url}],
    listings:[...new Set([value,url])].map(link=>({url:link,name:`${observation.record.brand||''} ${observation.record.title}`.trim()})),
    resolved_urls:[{input:value,url}],checked_at:observation.checked_at,summary:'Amazon product price checked.',warnings:[],retailer_checks:[]}
}

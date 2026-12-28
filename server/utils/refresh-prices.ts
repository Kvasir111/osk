import type { SupabaseClient } from '@supabase/supabase-js'
import type { WishItem, SearchResult, ProductDraft, PriceCheckDetails } from '../../shared/types'
import { fillItemPicture } from './product-images'
import { searchProducts } from './product-search'
import { publicUrl } from '../../shared/validation'
import { retailerDomain } from '../../shared/retailers'
import { aiResearchEnabled } from './research-mode'
import { scrapeProducts, savedProductUrls } from './product-scraper'
import { ProductPageError, productPageFailure, productPageReason } from './product-page-errors'
import { RetailCheckError } from './brightdata-check'
import { checkHomeDepot, homeDepotEnabled, homeDepotId, homeDepotLink } from './home-depot'
import { amazonEnabled,amazonLink,checkAmazon } from './amazon-prices'
import { amazonProductId } from './amazon-product-data'
import { amazonShortLink } from './amazon-links'

function savedListings(item: WishItem) {
  return [...item.offers.map(o => ({ retailer: o.retailer, url: o.url })), ...(item.refresh_status === 'never' ? [] : item.price_check_details?.retailer_checks || [])]
    .filter((entry): entry is { retailer: string; url: string } => !!entry.url && publicUrl.safeParse(entry.url).success)
}
function checkDetails(item: WishItem, result?: SearchResult, product?: ProductDraft): PriceCheckDetails {
  const checks = (result?.retailer_checks || []).map(check => ({ ...check }))
  const priced = new Set((product?.offers || []).map(o => retailerDomain(o.url)))
  for (const listing of savedListings(item)) {
    const resolved=result?.resolved_urls?.find(entry=>entry.input===listing.url)
    const domain = retailerDomain(resolved?.url||listing.url)
    if (priced.has(domain) || checks.some(check => check.url && retailerDomain(check.url) === domain)) continue
    const retailer = listing.retailer || domain
    const generic = checks.find(check => !check.url && check.retailer.toLowerCase() === retailer.toLowerCase())
    if (generic) generic.url = listing.url
    else checks.push({ retailer, url: listing.url, note: 'Previously saved listing. No current price was verified for this exact variant in the latest check.' })
  }
  // Remember what each store calls this product, so renaming the wish cannot break tracking.
  const listings = new Map([...item.price_check_details?.listings || [], ...result?.listings || []].map(listing => [listing.url, listing]))
  return { warnings: result?.warnings || [], retailer_checks: checks.slice(0, 20), listings: [...listings.values()].slice(-20) }
}

// Check every saved store independently. A blocked or failed store must never stop the others.
async function checkStores(db: SupabaseClient, item: WishItem, background: boolean): Promise<SearchResult> {
  const depotUrl = homeDepotEnabled() ? homeDepotLink(item) : undefined
  const amazonUrl = amazonEnabled() ? amazonLink(item) : undefined
  const providers = [depotUrl && { retailer: 'The Home Depot', url: depotUrl, run: () => checkHomeDepot(db, item, depotUrl) },
    amazonUrl && { retailer: 'Amazon', url: amazonUrl, run: () => checkAmazon(db, item, amazonUrl) }].filter(entry => !!entry)
  if (!providers.length && aiResearchEnabled())
    return searchProducts(`Find current offers for ${item.name}, variant ${item.variant}. Existing listing URLs: ${[...new Set(savedListings(item).map(o => o.url))].slice(0, 20).join(', ')}`, item)
  const urls = savedProductUrls(item).filter(url => !(depotUrl && homeDepotId(url)) && !(amazonUrl && (amazonProductId(url) || amazonShortLink(url))))
  if (!providers.length) return scrapeProducts(urls, item, undefined, background)
  const failures: NonNullable<SearchResult['retailer_checks']> = []
  const [others, ...answers] = await Promise.all([
    urls.length ? scrapeProducts(urls, item, undefined, background) : null,
    ...providers.map(provider => provider.run().catch(async (error: unknown) => {
      // If the lookup service had no usable answer, the product page itself may.
      if (provider.url === amazonUrl && !(error instanceof RetailCheckError && ['identity', 'option', 'out_of_stock', 'replaced'].includes(error.reason))) {
        const direct = await scrapeProducts([amazonUrl], item, undefined, background).catch(() => null)
        if (direct?.products[0]?.offers.length) return direct
        const seen = direct?.retailer_checks?.[0]
        if (seen && ['identity', 'option', 'out_of_stock', 'replaced', 'no_offer'].includes(seen.reason || '')) { failures.push({ ...seen, retailer: provider.retailer }); return null }
      }
      const known = error instanceof RetailCheckError
      failures.push({ retailer: provider.retailer, url: provider.url, note: known ? error.message : productPageFailure(error), reason: known ? error.reason : productPageReason(error) })
      return null
    })),
  ])
  const found = [...answers, others].filter(result => !!result)
  const msrp = found.flatMap(result => result.products).find(product => product.msrp_cents)
  return { summary: 'Saved stores checked.', sources: found.flatMap(result => result.sources),
    products: [{ ...item, offers: found.flatMap(result => result.products.flatMap(product => product.offers)).slice(0, 10), msrp_cents: msrp?.msrp_cents ?? null, msrp_source_url: msrp?.msrp_source_url ?? null }],
    // Provider answers can be reused for a day; never relabel an older observation as newer.
    checked_at: (answers.find(result => !!result) || others)?.checked_at || new Date().toISOString(),
    resolved_urls: found.flatMap(result => result.resolved_urls || []), listings: found.flatMap(result => result.listings || []),
    retailer_checks: [...failures, ...others?.retailer_checks || []], warnings: [...new Set([...failures.map(failure => failure.note), ...others?.warnings || []])] }
}
async function mayEdit(db: SupabaseClient, item: WishItem, actorId?: string) {
  if (!actorId) return true // Authenticated scheduled worker.
  const {data:list,error}=await db.from('wish_lists').select('owner_id').eq('id',item.list_id).maybeSingle()
  if(error || !list)return false
  if(list.owner_id===actorId)return true
  const membership=await db.from('list_members').select('role').eq('list_id',item.list_id).eq('user_id',actorId).maybeSingle()
  return !membership.error && membership.data?.role==='editor'
}
export async function refreshItem(db: SupabaseClient, itemId: string, cutoff: string, actorId?: string, background = false) {
  const { data, error } = await db.rpc('claim_price_check', { target: itemId, cutoff })
  if (error) throw new Error('Could not claim price check')
  const item = data?.[0] as WishItem | undefined
  if (!item) return 'skipped'
  if (!await mayEdit(db,item,actorId)) return 'skipped'
  let result: SearchResult | undefined
  try {
    result = await checkStores(db, item, background)
    const product = result.products.find(p => p.name === item.name && p.variant === item.variant)
    if (!product?.offers.length) throw new Error('No exact, sourced offers found')
    if (!await mayEdit(db,item,actorId)) return 'skipped'
    const { data: saved, error: saveError } = await db.from('wish_items').update({
      price_check_details: checkDetails(item, result, product),
      offers: product.offers, checked_at: result.checked_at, refresh_status: 'ok',
      // Keep the original MSRP baseline once established.
      msrp_cents: item.msrp_cents ?? product.msrp_cents,
      msrp_source_url: item.msrp_source_url ?? product.msrp_source_url,
    }).eq('id', itemId).eq('list_id',item.list_id).eq('status','active').eq('last_attempt_at',item.last_attempt_at!).select('id')
    if (saveError) throw saveError
    if (!saved?.length) return 'skipped'
    try{await fillItemPicture(db,itemId)}catch{/* A missing image must not fail a successful price check. */}
    return 'ok'
  } catch (error) {
    if (!await mayEdit(db,item,actorId)) return 'skipped'
    const details = checkDetails(item, result)
    const { data: saved, error: saveError } = await db.from('wish_items').update({ refresh_status: 'failed', price_check_details: {
      warnings: result?.warnings?.length ? result.warnings : [error instanceof ProductPageError || error instanceof RetailCheckError ? error.message : 'The latest check could not verify current prices for this exact variant. Previous offers were kept.'],
      retailer_checks: details.retailer_checks, listings: details.listings,
    } }).eq('id', itemId).eq('list_id',item.list_id).eq('status','active').eq('last_attempt_at',item.last_attempt_at!).select('id')
    if (saveError) throw new Error('Could not record failed price check')
    if (!saved?.length) return 'skipped'
    return 'failed'
  }
}

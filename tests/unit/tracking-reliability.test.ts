import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { WishItem } from '../../shared/types'
import { parseProductPage, scrapeProducts } from '../../server/utils/product-scraper'
import { ProductPageError } from '../../server/utils/product-page-errors'
import { amazonListingUrl, verifiedAmazonRedirect } from '../../server/utils/amazon-links'
import { amazonOffer } from '../../server/utils/amazon-prices'
import { refreshItem } from '../../server/utils/refresh-prices'
import { checkResult, trackingHealth, trackingReason, needsAttention } from '../../shared/tracking-health'
// Never reach a real store: background refreshes use the default page reader.
const readPage = vi.hoisted(() => vi.fn())
vi.mock('../../server/utils/product-images', async original => ({ ...await original<typeof import('../../server/utils/product-images')>(), fetchProductPage: readPage }))
const base = 'https://shop.example.com/products/mug'
const offer = (extra = {}) => ({ '@type': 'Offer', price: '19.99', priceCurrency: 'USD', availability: 'https://schema.org/InStock', ...extra })
const product = (extra = {}) => ({ '@type': 'Product', name: 'Ceramic Mug', url: base, offers: offer(), ...extra })
const page = (node: unknown, type = 'application/ld+json') => `<title>Ceramic Mug</title><script type="${type}">${typeof node === 'string' ? node : JSON.stringify(node)}</script>`
const wish = (name: string, variant = '', extra = {}) => ({ name, variant, category: 'Home', notes: '', msrp_cents: null, msrp_source_url: null, offers: [], ...extra })
const amazonPage = ({ price = '33.99', cart = price, priceAsin = 'B0DXTY4XW2', seller = '<a id="sellerProfileTriggerId" href="/gp/help/seller/at-a-glance.html?seller=S1&amp;asin=B0DXTY4XW2">Toy Shop</a>', currency = 'USD', stock = 'In Stock', title = 'Weighted dog mug', extra = '', box = true } = {}) => `<title>${title}</title><input id="ASIN" value="B0DXTY4XW2"><span id="productTitle">${title}</span><input id="currencyOfPreference" value="${currency}">
<div id="corePrice_feature_div" data-csa-c-asin="${priceAsin}"><span class="a-price" data-a-size="xl" data-a-color="base"><span class="a-offscreen">$${price}</span></span></div>${cart ? `<input name="items[0.base][customerVisiblePrice][amount]" value="${cart}">` : ''}
${box ? `<div id="desktop_qualifiedBuyBox" data-csa-c-asin="B0DXTY4XW2"><div id="availability">${stock}</div><div id="merchantInfoFeature_feature_div" data-csa-c-asin="B0DXTY4XW2">${seller}</div></div>` : `<div id="availability">${stock}</div>`}${extra}`
const cents = (html: string, url = base, expected?: any) => parseProductPage(html, url, expected).product.offers[0]?.price_cents
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('Names people give their wishes', () => {
  it('follows the saved link through ordinary renames and plurals', () => {
    for (const name of ['Coffee mug for Mom', 'Ceramic Mugs', 'New Ceramic Mug']) expect(cents(page(product()), base, wish(name))).toBe(1999)
    expect(cents(page(product()), base, wish('Ceramic Mug', 'Blue'))).toBe(1999)
  })
  it('remembers the store title so any wish name works, but notices a different product at the link', () => {
    const known = { price_check_details: { listings: [{ url: base, name: 'Ceramic Mug' }] } }
    expect(cents(page(product()), base, wish('Dad’s favorite', '', known))).toBe(1999)
    expect(() => cents(page(product({ name: 'Garden Hose' })), base, wish('Ceramic Mug', '', known))).toThrow('something else')
    expect(() => cents(page(product({ name: 'Garden Hose' })), base, wish('Ceramic Mug'))).toThrow('something else')
  })
  it('still rejects a page that shows another color, size, or flavor', () => {
    expect(() => cents(page(product({ color: 'Black' })), base, wish('Ceramic Mug', 'Red'))).toThrow('variant')
    expect(() => cents(page(product({ size: 'M' })), base, wish('Ceramic Mug', 'S'))).toThrow('variant')
    expect(() => cents(page(product({ name: 'Ceramic Mug - Black' })), base, wish('Ceramic Mug', 'Red'))).toThrow('variant')
    expect(() => cents(page(product({ name: 'Drink (Sour Worms)', model: 'Sour Worms' })), base, wish('Drink', 'Blue Raspberry'))).toThrow('variant')
    expect(cents(page(product({ color: 'Black' })), base, wish('Ceramic Mug', 'Black Large'))).toBe(1999)
  })
})
describe('Links as people actually save them', () => {
  it('ignores advertising, search, and collection parts without ignoring option selectors', () => {
    for (const url of [base + '?srsltid=x', base + '?gad_source=1&gbraid=x', base + '?_pos=1&_sid=a&_ss=r', base.replace('/products', '/collections/gifts/products')]) expect(cents(page(product()), url)).toBe(1999)
    expect(cents(page(product()), base + '?variant=9')).toBeUndefined()
    expect(cents(page(product()), base + '?size=9')).toBeUndefined()
  })
  it('accepts www and renamed addresses for the same product only', async () => {
    const read = (to: string, node = product({ url: to })) => scrapeProducts([base], wish('Ceramic Mug'), vi.fn().mockResolvedValue({ html: page(node), url: to }))
    expect((await read(base.replace('shop.', 'www.shop.'))).products[0]?.offers).toHaveLength(1)
    expect((await read(base + '-12oz')).products[0]?.offers).toHaveLength(1)
    expect((await read(base + '-2', product({ url: base + '-2', name: 'Ceramic Plate' }))).retailer_checks?.[0]?.reason).toBe('redirected')
    expect((await read('https://other.example.com/products/mug')).retailer_checks?.[0]?.reason).toBe('redirected')
    expect((await read(base + '?variant=2')).retailer_checks?.[0]?.reason).toBe('redirected')
  })
  it('reads Amazon’s current three-hop share links and drops browsing parameters, not sellers', () => {
    const short = 'https://a.co/d/0ilZvmnV', dp = 'https://www.amazon.com/dp/B0DXTY4XW2', clp = 'https://www.amazon.com/clp/B0DXTY4XW2?lv=shuf'
    expect(verifiedAmazonRedirect(short, { url: dp, redirect_chain: [short, dp + '?ref=x', clp, dp] })).toBe(true)
    expect(verifiedAmazonRedirect(short, { url: dp, redirect_chain: [short, 'https://evil.example/dp/B0DXTY4XW2', dp] })).toBe(false)
    expect(amazonListingUrl('https://www.amazon.com/Thing/dp/B0DXTY4XW2/ref=sr_1_1?crid=1&dib=x&keywords=dog&qid=2&sr=8-1&pd_rd_w=x&th=1')).toBe(dp + '?th=1')
    expect(amazonListingUrl(dp + '?smid=SELLER')).toBe(dp + '?smid=SELLER')
  })
})
describe('Prices as stores actually publish them', () => {
  it('reads common formats exactly', () => {
    expect(cents(page(product({ offers: offer({ price: '$1,299.00' }) })))).toBe(129900)
    expect(cents(page(product({ offers: offer({ price: '19.9900' }) })))).toBe(1999)
    expect(cents(page(product({ offers: { '@type': 'AggregateOffer', lowPrice: 19.99, highPrice: 19.99, priceCurrency: 'USD' } })))).toBe(1999)
    const spec = (priceSpecification: unknown) => page(product({ offers: { '@type': 'Offer', priceSpecification } }))
    expect(cents(spec([{ price: '19.99', priceCurrency: 'USD' }, { price: '29.99', priceCurrency: 'USD', priceType: 'https://schema.org/ListPrice' }]))).toBe(1999)
    expect(cents(spec([{ price: '19.99', priceCurrency: 'USD' }, { price: '29.99', priceCurrency: 'USD' }]))).toBeUndefined()
    expect(cents(spec([{ price: '19.99', priceCurrency: 'USD', validForMemberTier: 'VIP' }]))).toBeUndefined()
    for (const price of ['19,99', '1.299,00', '€19.99', '19.999']) expect(cents(page(product({ offers: offer({ price }) })))).toBeUndefined()
  })
  it('tolerates sloppy structured data and unrelated products', () => {
    expect(cents(page(product(), 'application/ld+json; charset=utf-8'))).toBe(1999)
    expect(cents(page(JSON.stringify(product({ description: 'a__b' })).replace('__', '\n')))).toBe(1999)
    const plate = product({ name: 'Plate', url: 'https://shop.example.com/products/plate' })
    expect(cents(page([product({ url: undefined }), plate]))).toBe(1999)
    expect(() => cents(page([product({ url: undefined }), product({ url: undefined, name: 'Plate' })]))).toThrow('multiple')
  })
  it('uses an old expiry date only when the page’s own price tag agrees', () => {
    const old = page(product({ offers: offer({ priceValidUntil: '2024-12-31' }) }))
    expect(cents(old)).toBeUndefined()
    expect(cents('<meta property="og:price:amount" content="19.99">' + old)).toBe(1999)
    expect(cents('<meta property="og:price:amount" content="24.99">' + old)).toBeUndefined()
  })
  it('accepts one shared price across options, never a range or a partial match', () => {
    const offers = (second: object) => page(product({ offers: [offer({ url: base + '?variant=1' }), offer({ url: base + '?variant=2', ...second })] }))
    expect(cents(offers({}))).toBe(1999)
    expect(cents(offers({ price: '29.99' }))).toBeUndefined()
    expect(cents(offers({ priceCurrency: 'CAD' }))).toBeUndefined()
    expect(cents(offers({ validForMemberTier: 'VIP' }))).toBeUndefined()
    expect(cents(offers({ price: '29.99' }), base + '?variant=2')).toBe(2999)
    expect(cents(offers({ price: '29.99' }), base + '?variant=3')).toBeUndefined()
  })
  it('reports sold-out and unpublished prices as their own reasons', () => {
    expect(parseProductPage(page(product({ offers: offer({ availability: 'https://schema.org/OutOfStock' }) })), base)).toMatchObject({ reason: 'out_of_stock', product: { offers: [] } })
    expect(parseProductPage(page(product({ offers: undefined })), base).reason).toBe('unpriced')
  })
})
describe('Shopify option data', () => {
  const variants = [{ id: 1, price: 2199, name: 'Mug - Black / Large', public_title: 'Black / Large', sku: 'B' }, { id: 2, price: 2499, name: 'Mug - White / Large', public_title: 'White / Large', sku: 'W' }]
  const shop = (list = variants, ld: unknown = null, currency = 'USD') => `<meta property="og:type" content="product"><meta property="og:title" content="Mug"><meta property="og:price:currency" content="${currency}"><script>window.Shopify = {};\nvar meta = ${JSON.stringify({ product: { handle: 'mug', variants: list } })};\nfor (var a in meta) {}</script>${ld ? page(ld) : ''}`
  it('selects by link, by the saved option, or because there is only one', () => {
    expect(parseProductPage(shop(), base + '?variant=2&srsltid=x').product).toMatchObject({ name: 'Mug', variant: 'White / Large', offers: [{ price_cents: 2499 }] })
    expect(cents(shop(), base, wish('Mug', 'Large, white'))).toBe(2499)
    expect(cents(shop([variants[0]!]))).toBe(2199)
    expect(cents(shop([{ ...variants[0]!, public_title: null as any, name: 'Mug' }]))).toBe(2199)
  })
  it('does not guess an option, an unknown ID, a currency, or a contradicted price', () => {
    expect(parseProductPage(shop(), base)).toMatchObject({ reason: 'option', product: { offers: [] } })
    expect(cents(shop(), base, wish('Mug', 'Green / Large'))).toBeUndefined()
    expect(cents(shop(), base + '?variant=3')).toBeUndefined()
    expect(() => cents(shop(), base + '?variant=2', wish('Mug', 'Black / Large'))).toThrow('variant')
    expect(cents(shop(variants, null, 'CAD'), base + '?variant=2')).toBeUndefined()
    const ld = (extra: object) => product({ name: 'Mug', offers: [offer({ url: base + '?variant=1', price: 21.99, ...extra }), offer({ url: base + '?variant=2', price: 24.99 })] })
    expect(cents(shop(variants, ld({})), base + '?variant=1')).toBe(2199)
    expect(cents(shop(variants, ld({ price: 18 })), base + '?variant=1')).toBeUndefined()
    expect(parseProductPage(shop(variants, ld({ availability: 'https://schema.org/OutOfStock' })), base + '?variant=1').reason).toBe('out_of_stock')
  })
})
describe('Independent store checks', () => {
  it('retries a temporary failure once in the background, never interactively or for a block', async () => {
    vi.useFakeTimers()
    const flaky = vi.fn().mockRejectedValueOnce(new ProductPageError('busy')).mockResolvedValue({ html: page(product()), url: base })
    const pending = scrapeProducts([base], undefined, flaky, true)
    await vi.advanceTimersByTimeAsync(6000)
    expect((await pending).products[0]?.offers).toHaveLength(1)
    const busy = vi.fn().mockRejectedValue(new ProductPageError('busy'))
    expect((await scrapeProducts([base], undefined, busy)).retailer_checks?.[0]?.reason).toBe('busy')
    expect(busy).toHaveBeenCalledTimes(1)
    const blocked = vi.fn().mockRejectedValue(new ProductPageError('blocked'))
    await scrapeProducts([base], undefined, blocked, true)
    expect(blocked).toHaveBeenCalledTimes(1)
  })
  it('gives different stores their own time and keeps saved order', async () => {
    const urls = Array.from({ length: 6 }, (_, i) => `https://shop${i}.example.com/products/mug`)
    let running = 0, peak = 0
    const reader = vi.fn(async (url: string) => { peak = Math.max(peak, ++running); await new Promise(resolve => setTimeout(resolve, url.includes('shop0') ? 20 : 2)); running--; return { html: page(product({ url })), url } })
    const result = await scrapeProducts(urls, wish('Ceramic Mug'), reader)
    expect(peak).toBe(6)
    expect(result.products[0]?.offers.map(entry => entry.url)).toEqual(urls)
    expect(result.listings).toHaveLength(6)
  })
  it('recognizes a redirect to a challenge page as a block', async () => {
    const result = await scrapeProducts([base], wish('Ceramic Mug'), vi.fn().mockResolvedValue({ html: '<title>Robot or human?</title>', url: 'https://shop.example.com/blocked?url=x' }))
    expect(result.retailer_checks?.[0]?.reason).toBe('blocked')
  })
  it('still checks other stores when the paid lookup is unavailable, and records why', async () => {
    vi.stubEnv('BRIGHTDATA_AMAZON_ENABLED', 'true'); vi.stubEnv('BRIGHTDATA_API_KEY', 'test-only'); vi.stubEnv('AMAZON_ZIPCODE', '55437')
    const amazon = 'https://www.amazon.com/dp/B0DXTY4XW2'
    const item = { ...wish('Mug'), id: 'id', list_id: 'list', last_attempt_at: 'lease', offers: [{ retailer: 'Amazon', url: amazon, price_cents: 1 }, { retailer: 'Local', url: 'https://local.example.com/products/mug', price_cents: 2 }] }
    const saved = vi.fn(), query: any = { eq: () => query, select: async () => ({ data: [{ id: 'id' }], error: null }) }
    const db = { rpc: vi.fn(async (name: string) => name === 'claim_price_check' ? { data: [item], error: null } : { data: null, error: null }), from: () => ({ update: (value: unknown) => { saved(value); return query } }) } as unknown as SupabaseClient
    readPage.mockRejectedValue(new ProductPageError('blocked'))
    expect(await refreshItem(db, 'id', 'cutoff')).toBe('failed')
    const checks = saved.mock.calls[0]![0].price_check_details.retailer_checks
    expect(checks).toEqual(expect.arrayContaining([expect.objectContaining({ retailer: 'Amazon', reason: 'provider', note: expect.stringContaining('allowance') }), expect.objectContaining({ retailer: 'local.example.com', reason: 'blocked' })]))
    expect(saved.mock.calls[0]![0]).not.toHaveProperty('offers')
    // The product page is the backup when the lookup service has no answer.
    readPage.mockImplementation(async (url: string) => { if (!url.includes('amazon')) throw new ProductPageError('blocked'); return { html: amazonPage(), url } })
    expect(await refreshItem(db, 'id', 'cutoff')).toBe('ok')
    expect(saved.mock.calls[1]![0].offers).toMatchObject([{ url: amazon, price_cents: 3399 }])
  })
})
describe('Amazon answers', () => {
  const url = 'https://www.amazon.com/dp/B0DXTY4XW2'
  const record = { asin: 'B0DXTY4XW2', url, title: 'Weighted dog plush 26 inches', final_price: 49.99, currency: 'USD', zipcode: '55437', is_available: true, seller_name: 'Seller', seller_id: 'S1', buying_option_type: 'NEW' }
  const item = wish('Weighted puppy for Anna') as unknown as WishItem
  it('trusts the exact product ID for renamed wishes and explains sold-out and seller mismatches', () => {
    expect(amazonOffer(record, url, item, '55437').price_cents).toBe(4999)
    expect(() => amazonOffer({ ...record, is_available: false, final_price: null }, url, item, '55437')).toThrow('Out of stock')
    expect(amazonOffer(record, url + '?smid=S1', item, '55437').price_cents).toBe(4999)
    expect(() => amazonOffer(record, url + '?smid=S2', item, '55437')).toThrow('particular Amazon seller')
  })
})
describe('Ordinary Amazon pages', () => {
  const url = 'https://www.amazon.com/dp/B0DXTY4XW2', read = (html: string) => parseProductPage(html, url)
  it('reads the single buy box, including offers sold by Amazon itself', () => {
    expect(read(amazonPage()).product).toMatchObject({ name: 'Weighted dog mug', offers: [{ price_cents: 3399, availability: 'in_stock', shipping_note: expect.stringContaining('Seller: Toy Shop') }] })
    expect(read(amazonPage({ seller: '<span class="offer-display-feature-text-message">Amazon.com</span>' })).product.offers[0]?.shipping_note).toContain('Seller: Amazon.com')
    expect(read(amazonPage({ stock: 'Only 3 left in stock - order soon.' })).product.offers).toHaveLength(1)
  })
  it('requires the displayed price, cart price, product ID, seller and currency to agree', () => {
    for (const change of [{ cart: '29.99' }, { cart: '' }, { priceAsin: 'B0OTHER001' }, { seller: '' }, { currency: 'CAD' }, { extra: '<div id="snsAccordionRow_1"></div>' }, { title: 'Weighted dog mug (Renewed)' }, { stock: 'Usually ships in 2 months' }])
      expect(read(amazonPage(change)).product.offers).toEqual([])
    expect(parseProductPage(amazonPage(), url + '?smid=OTHER').product.offers).toEqual([])
  })
  it('explains sold-out, swapped, and other-seller-only listings', () => {
    expect(read(amazonPage({ box: false, stock: 'Currently unavailable. We don’t know when this item will be back.' })).reason).toBe('out_of_stock')
    expect(read(amazonPage({ box: false, stock: '', extra: '<div id="desktop_buybox">See All Buying Options</div>' })).reason).toBe('no_offer')
    expect(() => parseProductPage(amazonPage(), 'https://www.amazon.com/dp/B0OTHER001')).toThrow('different product or option')
  })
})
describe('Out-of-stock wording', () => {
  it('says so plainly, without a generic failure alongside it', async () => {
    const sold = await scrapeProducts([base], wish('Ceramic Mug'), vi.fn().mockResolvedValue({ html: page(product({ offers: [offer({ url: base + '?variant=1', availability: 'OutOfStock' }), offer({ url: base + '?variant=2', price: '25', availability: 'OutOfStock' })] })), url: base }))
    expect(sold.retailer_checks).toMatchObject([{ reason: 'out_of_stock', note: 'Out of stock at this store right now. Ósk will keep checking for a price.' }])
    expect(sold.warnings?.join()).not.toContain('could not be verified')
    expect(parseProductPage('<meta property="product:availability" content="out of stock">' + page(product({ offers: { '@type': 'Offer', price: '19.99', priceCurrency: 'USD' } })), base).reason).toBe('out_of_stock')
    const checked = (reason: any) => checkResult({ refresh_status: 'failed', price_check_details: { warnings: [], retailer_checks: [{ retailer: 'Shop', url: base, note: '', reason }] } })
    expect(checked('out_of_stock')).toEqual({ health: 'out_of_stock', message: 'Still out of stock. We’ll keep checking.' })
    expect(checked('identity').health).toBe('failed')
  })
})
describe('What needs a person', () => {
  const item = (reasons: (string | undefined)[]) => ({ ...wish('Mug'), notes: base, refresh_status: 'failed', checked_at: null, price_check_details: { warnings: ['General'], retailer_checks: reasons.map((reason, i) => ({ retailer: `www.shop${i}.example.com`, url: base, note: `Because ${reason}`, reason })) } }) as unknown as WishItem
  it('separates sold-out and unreadable stores from links worth fixing', () => {
    expect(trackingHealth(item(['out_of_stock', 'blocked']))).toBe('out_of_stock')
    expect(trackingHealth(item(['blocked', 'unpriced']))).toBe('manual')
    expect(trackingHealth(item(['blocked', 'identity']))).toBe('failed')
    expect(trackingHealth(item([undefined]))).toBe('failed')
    expect(['out_of_stock', 'manual', 'failed'].map(health => needsAttention(health as any))).toEqual([false, false, true])
    expect(trackingReason(item(['blocked', 'identity']))).toBe('shop1.example.com: Because identity')
    expect(trackingReason(item([undefined]))).toBe('General')
  })
})

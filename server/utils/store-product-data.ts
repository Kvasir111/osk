// Parse publisher-owned JSON only. Never execute storefront JavaScript or fetch extra endpoints.
type Node = Record<string, any>
const array = (value: unknown): any[] => Array.isArray(value) ? value.slice(0, 250) : []
// Titan publishes a canonical Product URL and a variant Offer URL even for a
// single Default Title item. Require independent publisher JSON to agree with
// that exact offer; never infer the default on a configurable product.
export function titanDefaultOffer(html:string,pageUrl:string,node:Node|null,readAttributes:(tag:string)=>Record<string,string>):string|null {
  const page=new URL(pageUrl)
  if(!/^(?:www\.)?titan\.fitness$/.test(page.hostname)||!node||!Array.isArray(node.offers)||node.offers.length!==1)return null
  const offer=node.offers[0]
  if(!offer||offer['@type']!=='Offer'||typeof node.sku!=='string'||offer.sku!==node.sku||typeof offer.url!=='string'||typeof node.url!=='string')return null
  let canonical:URL,selected:URL
  try{canonical=new URL(node.url,pageUrl);selected=new URL(offer.url,pageUrl)}catch{return null}
  if(canonical.origin!==page.origin||canonical.pathname!==page.pathname||selected.origin!==page.origin||selected.pathname!==page.pathname
    ||[...selected.searchParams.keys()].length!==1||!/^\d+$/.test(selected.searchParams.get('variant')||''))return null
  for(const key of page.searchParams.keys())if(key!=='variant'&&!/^(utm_|ref$|tag$|fbclid$|gclid$)/i.test(key))return null
  if(page.searchParams.has('variant')&&(page.searchParams.getAll('variant').length!==1||page.searchParams.get('variant')!==selected.searchParams.get('variant')))return null
  for(const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs=readAttributes(script[1]||'')
    if(attrs.type!=='application/json'||attrs.id!=='elevar-product-view')continue
    let data:Node
    try{data=JSON.parse(script[2]!)}catch{continue}
    if(!data||!Array.isArray(data.items)||data.items.length!==1)continue
    const item=data.items[0],initial=data.defaultVariant
    if(!item||!initial||data.currencyCode!=='USD'||offer.priceCurrency!=='USD'||item.variant!=='Default Title'||initial.variant!=='Default Title'
      ||item.id!==node.sku||initial.id!==node.sku||String(item.variantId)!==selected.searchParams.get('variant')||initial.variantId!==item.variantId
      ||item.name!==node.name||initial.name!==node.name||Number(item.price)!==Number(offer.price)||initial.price!==item.price)continue
    try {if(new URL(item.url,pageUrl).href!==selected.href||new URL(initial.url,pageUrl).href!==selected.href)continue}catch{continue}
    return selected.href
  }
  return null
}
// Shopify writes every option's ID, name and price into its own analytics object on each
// product page. Combine it with matching structured-data offers for currency and stock;
// if the two disagree about a price, publish neither.
export function shopifyProductNode(html: string, pageUrl: string, meta: Map<string, string>, declared: Node[]): Node | null {
  const page = new URL(pageUrl), handle = page.pathname.match(/\/products\/([^/]+)$/)?.[1]
  if (!handle || !/\bShopify\b/.test(html)) return null
  const source = html.match(/\bvar meta = (\{.*\});/)?.[1]
  let data: Node
  try { data = JSON.parse(source || '') } catch { return null }
  const product = data?.product
  if (!product || !Array.isArray(product.variants) || !product.variants.length || product.variants.length > 250) return null
  if (product.handle ? product.handle !== decodeURIComponent(handle) : data.page?.pageType !== 'product') return null
  const offers = new Map<string, Node>()
  for (const offer of declared.flatMap(node => Array.isArray(node.offers) ? node.offers : node.offers ? [node.offers] : [])) {
    try { const id = new URL(offer.url || offer['@id'], pageUrl).searchParams.get('variant'); if (id) offers.set(id, offer) } catch { /* Offers without a link add nothing here. */ }
  }
  const currency = meta.get('og:price:currency') || meta.get('product:price:currency') || html.match(/Shopify\.currency = \{"active":"([A-Z]{3})"/)?.[1]
  const base = new URL(pageUrl); base.search = ''; base.hash = ''
  const first = product.variants[0], suffix = first?.public_title ? ` - ${first.public_title}` : ''
  const title = declared.length === 1 && typeof declared[0]!.name === 'string' ? declared[0]!.name
    : typeof first?.name === 'string' ? suffix && first.name.endsWith(suffix) ? first.name.slice(0, -suffix.length) : first.name : meta.get('og:title')
  const options = product.variants.flatMap((variant: Node) => {
    if (!variant || !/^\d+$/.test(String(variant.id)) || !Number.isSafeInteger(variant.price)) return []
    const url = new URL(base); url.searchParams.set('variant', String(variant.id))
    const offer = offers.get(String(variant.id)) || {}, amount = variant.price > 0 ? (variant.price / 100).toFixed(2) : undefined
    const agrees = offer.price === undefined || Number(offer.price) * 100 === variant.price || Math.round(Number(offer.price) * 100) === variant.price
    return [{ '@type': 'Product', name: title, model: variant.public_title || '', sku: variant.sku, url: url.href, image: meta.get('og:image:secure_url') || meta.get('og:image'),
      offers: { ...offer, '@type': 'Offer', url: url.href, price: agrees ? amount : undefined, priceSpecification: agrees ? offer.priceSpecification : undefined, priceCurrency: offer.priceCurrency || currency } }]
  })
  return options.length === product.variants.length ? { '@type': 'ProductGroup', name: title, url: base.href, hasVariant: options } : null
}
export function storeProductNodes(html: string, pageUrl: string, meta: Map<string, string>, readAttributes: (tag: string) => Record<string, string>) {
  const page = new URL(pageUrl), nodes: Node[] = []
  const base = new URL(pageUrl); base.search = ''; base.hash = ''
  for (const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = readAttributes(script[1] || '')
    let data: Node
    try { data = JSON.parse(script[2]!) } catch { continue }
    if (!data || typeof data !== 'object') continue
    if (/^(?:www\.)?511tactical\.com$/.test(page.hostname) && attrs.type === 'text/x-magento-init') {
      const configs = Object.values(data).flatMap(value => value && typeof value === 'object' ? [value['Magento_Swatches/js/swatch-renderer']?.jsonConfig] : []).filter(Boolean)
      for (const config of configs) {
        if (!config.index || !config.attributes || !config.optionPrices || !meta.get('og:title')) continue
        const variants = Object.entries(config.index).slice(0, 250).flatMap(([id, selected]) => {
          if (!selected || typeof selected !== 'object') return []
          const url = new URL(base), labels: Record<string, string> = {}
          for (const [attributeId, optionId] of Object.entries(selected)) {
            const attribute = config.attributes[attributeId]
            if (!attribute || !['color', 'size'].includes(attribute.code)) return []
            const option = array(attribute.options).find(option => String(option.id) === String(optionId) && array(option.products).some(product => String(product) === id))
            if (!option || typeof option.label !== 'string') return []
            url.searchParams.set(attribute.code, String(optionId)); labels[attribute.code] = option.label
          }
          if (Object.keys(labels).length !== Object.keys(config.attributes).length) return []
          const amount = config.optionPrices[id]?.finalPrice?.amount
          const price = config.optionPrices[id]
          const vip = [true, 1, '1'].includes(config.is_vip)
          // The page exposes a global VIP flag even for unchanged public prices.
          // Never import a member discount; require agreement with both regular amounts.
          const memberPrice = vip && !(typeof amount === 'number' && amount === price?.basePrice?.amount && amount === price?.oldPrice?.amount)
          // "$" alone is ambiguous; require the page's explicit ISO currency.
          const currency = meta.get('product:price:currency')
          return [{ '@type': 'Product', name: meta.get('og:title'), ...labels, url: url.href,
            image: array(config.images?.[id]).find(image => image?.isMain)?.img,
            offers: memberPrice || array(price?.tierPrices).length ? [] : { '@type': 'Offer', price: amount, priceCurrency: currency,
              description: vip ? 'Store exposes VIP-program metadata; no member discount was inferred. Confirm eligibility at checkout.' : '' } }]
        })
        if (variants.length) nodes.push({ '@type': 'ProductGroup', name: meta.get('og:title'), url: base.href, hasVariant: variants })
      }
    }
    if (attrs.type !== 'application/json' || !/product/i.test(attrs.id || '') && !Object.hasOwn(attrs, 'data-product-json')) continue
    const product = data.product || data
    if (typeof product.title !== 'string' || !Array.isArray(product.variants) || typeof product.handle !== 'string' || !base.pathname.endsWith('/products/' + product.handle)) continue
    const currency = product.currency || meta.get('product:price:currency')
    const variants = array(product.variants).flatMap(variant => {
      if (!variant || !/^\d+$/.test(String(variant.id)) || typeof variant.title !== 'string') return []
      const url = new URL(base); url.searchParams.set('variant', String(variant.id))
      const cents = typeof variant.price === 'number' && Number.isSafeInteger(variant.price) && variant.price > 0 ? variant.price : null
      return [{ '@type': 'Product', name: product.title, model: variant.title === 'Default Title' ? '' : variant.title, sku: variant.sku, url: url.href,
        image: variant.featured_image?.src,
        offers: { '@type': 'Offer', price: cents === null ? undefined : (cents / 100).toFixed(2), priceCurrency: currency,
          availability: variant.available === true ? 'https://schema.org/InStock' : variant.available === false ? 'https://schema.org/OutOfStock' : undefined,
          validForMemberTier: product.requires_selling_plan || variant.requires_selling_plan ? 'Subscription required' : undefined } }]
    })
    if (variants.length) nodes.push({ '@type': 'ProductGroup', name: product.title, url: base.href, hasVariant: variants })
  }
  return nodes
}

import { ProductPageError } from './product-page-errors'
// Read only the selected product and its NEW one-time offer: either the purchase
// accordion's new row, or the single buy box used when there is no subscription choice. Never execute
// Amazon scripts, crawl sellers, or use subscription/recommendation prices.
type Attrs = Record<string, string>
type Element = { attrs: Attrs; inner: string }
const tagPattern = '<(/?)([a-z][\\w:-]*)\\b(?:[^"\'<>]|"[^"]*"|\'[^\']*\')*>'
export function amazonProductId(value: string) {
  try {
    const url=new URL(value)
    if(url.protocol!=='https:' || !/^(?:www\.)?amazon\.com$/.test(url.hostname) || url.username || url.password || url.port)return null
    return url.pathname.match(/\/(?:dp|clp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/i)?.[1]?.toUpperCase() || null
  } catch {return null}
}
export function amazonProductNode(html: string, pageUrl: string, readAttributes: (tag:string)=>Attrs, decode: (value:string)=>string) {
  const asin=amazonProductId(pageUrl)
  if(!asin)return null
  // Script/template text is not rendered evidence, even if it contains HTML.
  const source=html.replace(/<!--[^]*?(?:-->|$)/g,'').replace(/<(script|style|template)\b[^>]*>[^]*?(?:<\/\1\s*>|$)/gi,'')
  const clean=(value:string)=>decode(value.replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim()
  const hasClass=(attrs:Attrs,name:string)=>(attrs.class||'').split(/\s+/).includes(name)
  function elements(input:string,accept:(attrs:Attrs,tag:string)=>boolean):Element[] {
    const found:Element[]=[]
    for(const token of input.matchAll(new RegExp(tagPattern,'gi'))) {
      if(token[1])continue
      const tag=token[2]!.toLowerCase(),attrs=readAttributes(token[0])
      if(!accept(attrs,tag))continue
      if(/^(input|img|link|meta|br|hr)$/.test(tag)){found.push({attrs,inner:''});continue}
      const nested=new RegExp(tagPattern,'gi');nested.lastIndex=token.index!+token[0].length
      let depth=1,closing:RegExpExecArray|null
      while((closing=nested.exec(input))) {
        if(closing[2]!.toLowerCase()!==tag)continue
        depth+=closing[1]?-1:1
        if(!depth){found.push({attrs,inner:input.slice(token.index!+token[0].length,closing.index)});break}
      }
      if(found.length>=50)break
    }
    return found
  }
  const unique=(values:string[])=>[...new Set(values.filter(Boolean))]
  const values=(input:string,id:string)=>elements(input,a=>a.id===id).map(e=>e.attrs.value||'')
  const selected=unique(elements(source,(a,tag)=>tag==='input'&&a.id?.toUpperCase()==='ASIN').map(e=>e.attrs.value?.toUpperCase()||''))
  // Amazon silently swaps in another option when the requested one is sold out or retired.
  if(selected.length===1 && /^[A-Z0-9]{10}$/.test(selected[0]!) && selected[0]!==asin)throw new ProductPageError('replaced')
  if(selected.length!==1 || selected[0]!==asin)return null
  const names=unique(elements(source,(a,tag)=>a.id==='productTitle' && tag==='span').map(e=>clean(e.inner)))
  if(names.length!==1)return null
  const variant=unique(elements(source,a=>a['data-asin']===asin && a['data-initiallyselected']==='true').flatMap(swatch=>
    elements(swatch.inner,a=>hasClass(a,'swatch-title-text')).map(label=>clean(label.inner)))).join(' · ').slice(0,200)
  const rows=elements(source,a=>/^newAccordionRow_\d+$/.test(a.id||''))
  const supportedQuery=[...new URL(pageUrl).searchParams.keys()].every(key=>/^(?:th|psc|ref|ref_|social_share|rsd|edk|sts|tag|linkCode|linkId|camp|creative|creativeASIN)$/.test(key)||key.startsWith('utm_'))
  const offers:Record<string,unknown>[]=[]
  const boxes=rows.length?[]:elements(source,a=>a.id==='desktop_qualifiedBuyBox' && a['data-csa-c-asin']===asin)
  const subscription=!rows.length && elements(source,a=>/^snsAccordionRow/.test(a.id||'')).length>0
  const used=/\b(?:renewed|refurbished|pre-owned)\b/i.test(names[0]!)
  const stockText=unique(elements(source,a=>a.id==='availability').map(value=>clean(value.inner)))
  const soldOut=elements(source,a=>a.id==='outOfStock').length>0 || stockText.some(value=>/^(?:currently unavailable|(?:temporarily )?out of stock)/i.test(value))
  let notice:string|undefined
  if(!rows.length && !boxes.length) {
    if(soldOut)offers.push({'@type':'Offer',url:pageUrl,availability:'https://schema.org/OutOfStock'})
    else if(elements(source,a=>a.id==='buybox-see-all-buying-choices').length || /see all buying options/i.test(clean(elements(source,a=>a.id==='desktop_buybox')[0]?.inner||'')))notice='no_offer'
  }
  if((rows.length===1 || boxes.length===1 && !subscription) && supportedQuery && !used) {
    const row=(rows[0]||boxes[0])!.inner
    const rowAsins=unique(elements(row,a=>!!a['data-csa-c-asin']).map(e=>e.attrs['data-csa-c-asin']!))
    // The add-to-cart form repeats the price it will charge; it must agree with the displayed one.
    // A single buy box keeps its price beside the box, tagged with the same product ID.
    const single=!rows.length
    const cart=(field:string)=>unique(elements(single?source:row,(a,tag)=>tag==='input' && a.name===`items[0.base][customerVisiblePrice][${field}]`).map(e=>e.attrs.value||''))
    const cartAmounts=cart('amount'),currency=unique([...values(source,'currencyOfPreference'),...cart('currencyCode')])
    const priceAreas=elements(single?source:row,a=>a.id==='corePrice_feature_div' && (!single || a['data-csa-c-asin']===asin))
    const prices=unique(priceAreas.flatMap(area=>elements(area.inner,a=>hasClass(a,'a-price') && !hasClass(a,'a-text-price') && /^(?:l|xl)$/.test(a['data-a-size']||'') && a['data-a-color']==='base')
      .flatMap(price=>elements(price.inner,a=>hasClass(a,'a-offscreen')).map(value=>clean(value.inner)))))
    const sellers=elements(row,a=>a.id==='sellerProfileTriggerId').filter(seller=>{
      try {const link=new URL(seller.attrs.href!,pageUrl);return /^(?:www\.)?amazon\.com$/.test(link.hostname) && (!link.searchParams.has('asin') || link.searchParams.get('asin')===asin)}catch{return false}
    })
    // Amazon's own offers name the seller as plain text instead of a profile link.
    const sellerNames=unique((sellers.length?sellers:elements(row,a=>a.id==='merchantInfoFeature_feature_div').flatMap(area=>elements(area.inner,a=>hasClass(a,'offer-display-feature-text-message'))))
      .map(seller=>clean(seller.inner)))
    const stock=unique(elements(row,a=>a.id==='availability').map(value=>clean(value.inner)))
    const conditional=priceAreas.some(area=>/\bprime\b|members? only|member price|after coupon|with coupon|coupon applied|with code|after rebate|when you buy|minimum purchase|subscribe|subscription|add to cart to see|sign in to see/i.test(clean(area.inner)))
    if(rowAsins.length===1 && rowAsins[0]===asin && currency.length===1 && currency[0]==='USD'
      && prices.length===1 && /^\$(?:\d+|\d{1,3}(?:,\d{3})+)\.\d{2}$/.test(prices[0]!) && sellerNames.length===1 && stock.length===1 && /^(?:in stock[.!]?$|in stock |only \d+ left in stock\b)/i.test(stock[0]!) && !conditional
      && (!single && cartAmounts.length===0 || cartAmounts.length===1 && Number(cartAmounts[0])===Number(prices[0]!.replace(/[$,]/g,'')))) {
      offers.push({'@type':'Offer',url:pageUrl,price:prices[0]!.replace(/[$,]/g,''),priceCurrency:'USD',
        seller:{name:sellerNames[0]},availability:'https://schema.org/InStock',itemCondition:'https://schema.org/NewCondition',
        description:'One-time purchase price; coupons, subscription savings and Prime eligibility were not applied.'})
    }
  }
  const image=elements(source,(a,tag)=>tag==='img'&&a.id==='landingImage')[0]?.attrs
  return {'@type':'Product',url:pageUrl,sku:asin,name:names[0],model:variant,notice,image:image?.['data-old-hires']||image?.src,offers}
}

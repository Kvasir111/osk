import { describe, expect, it, vi } from 'vitest'
import { parseProductPage, scrapeProducts } from '../../server/utils/product-scraper'
const asin='B0DVC217X9',url=`https://www.amazon.com/dp/${asin}?th=1`
const price=(value:string)=>`<span class="a-price" data-a-size="l" data-a-color="base"><span class="a-offscreen">${value}</span><span aria-hidden="true">${value}</span></span>`
const row=`<div id="newAccordionRow_0"><div data-csa-c-asin="${asin}"><div id="corePrice_feature_div">${price('$59.99')}<span class="a-price a-text-price" data-a-size="l" data-a-color="base"><span class="a-offscreen">$69.99</span></span></div><div id="availability"><span>In Stock</span></div><a id='sellerProfileTriggerId' href='/gp/help/seller/at-a-glance.html?seller=SELLER&amp;asin=${asin}'>Gorilla Mind, LLC</a></div></div>`
const page=`<title>Amazon.com: Gorilla Mode Nitric (Sour Gummy Worms)</title><link rel="canonical" href="https://www.amazon.com/Gorilla-Nitric/dp/${asin}"><input id="ASIN" value="${asin}"><span id="productTitle">Gorilla Mode Nitric | 808 Grams (Sour Gummy Worms)</span><input id="currencyOfPreference" value="USD"><img id="landingImage" src="https://m.media-amazon.com/images/I/photo.jpg"><li data-asin="${asin}" data-initiallySelected="true"><span class="swatch-title-text">Sour Gummy Worm</span></li>${row}<div id="snsAccordionRow_1">${price('$49.99')}<span>Subscribe &amp; Save</span></div><aside>${price('$19.99')}Recommended product</aside>`
describe('Amazon selected-ASIN HTML adapter',()=>{
  it('reads the exact flavor, seller and one-time price without JSON-LD or paid APIs',()=>{
    const found=parseProductPage(page,url)
    expect(found.product).toMatchObject({name:'Gorilla Mode Nitric | 808 Grams (Sour Gummy Worms)',variant:'Sour Gummy Worm',msrp_cents:null,image_url:'https://m.media-amazon.com/images/I/photo.jpg',offers:[{url,price_cents:5999,seller_type:'marketplace',us_shipping:'unknown',availability:'in_stock'}]})
    expect(found.product.offers[0]?.shipping_note).toContain('Seller: Gorilla Mind, LLC')
    expect(found.product.offers).toHaveLength(1)
  })
  it('does not substitute another ASIN, flavor, or marketplace domain',()=>{
    expect(()=>parseProductPage(page,url.replace(asin,'B0DVC217X8'))).toThrow()
    expect(()=>parseProductPage(page,'https://amazon.com.evil.example/dp/'+asin)).toThrow()
    const expected={name:'Gorilla Mode Nitric',variant:'Blue Raspberry',category:'Health',notes:'',offers:[],msrp_cents:null,msrp_source_url:null}
    expect(()=>parseProductPage(page,url,expected)).toThrow('variant')
  })
  it('keeps details unpriced when seller, currency, stock or the exact one-time price is unconfirmed',()=>{
    for(const altered of [
      page.replace(/id='sellerProfileTriggerId'/,"id='other'"),page.replace('Gorilla Mind, LLC','Unknown'),
      page.replace('value="USD"','value="CAD"'),page.replace('In Stock','Currently unavailable'),
      page.replace(row,''),page.replace(price('$59.99'),price('$5,,9.99')),page.replace(price('$59.99'),price('$59.99')+price('$54.99')),
      page.replace(price('$59.99'),'<span>Subscribe &amp; Save</span>'+price('$49.99')),
      page.replace(price('$59.99'),'<span>Prime exclusive price</span>'+price('$49.99')),
    ])expect(parseProductPage(altered,url).product.offers).toEqual([])
    expect(parseProductPage(page,url+'&m=another-seller').product.offers).toEqual([])
  })
  it('ignores script and template prices and preserves no-price details with a subscription-only offer',()=>{
    const noOffer=page.replace(row,'')+`<script>const example=${JSON.stringify(row)}</script><template>${row}</template>`
    expect(parseProductPage(noOffer,url).product.offers).toEqual([])
  })
  it('recognizes Amazon checkpoints and reads ordinary share tracking without allowing seller selection',()=>{
    expect(()=>parseProductPage('<title>Amazon.com</title><p>Click the button below to continue shopping</p>',url)).toThrow('blocked automated access')
    expect(parseProductPage(page,url+'&social_share=share&rsd=tracking&edk=tracking&sts=1').product.offers[0]?.price_cents).toBe(5999)
    expect(parseProductPage(page,url+'&social_share=share&smid=another-seller').product.offers).toEqual([])
  })
  it('accepts a.co redirects only with the fetcher redirect chain and exact saved product identity',async()=>{
    const short='https://a.co/d/0ilZvmnV'
    const expected={name:'Gorilla Mode Nitric',variant:'Sour Gummy Worms',category:'Health',notes:'',offers:[],msrp_cents:null,msrp_source_url:null}
    const reader=vi.fn().mockResolvedValue({html:page,url,redirect_chain:[short,url]})
    expect((await scrapeProducts([short],expected,reader)).products[0]?.offers[0]?.price_cents).toBe(5999)
    for(const redirect_chain of [undefined,[short,'https://unrelated.example.com',url],['https://a.co/d/other',url]]) {
      reader.mockResolvedValue({html:page,url,redirect_chain} as any)
      expect((await scrapeProducts([short],expected,reader)).products).toEqual([])
    }
    reader.mockResolvedValue({html:page,url,redirect_chain:[short,url]})
    expect((await scrapeProducts([short],{...expected,variant:'Blue Raspberry'},reader)).products).toEqual([])
  })
  it('accepts safe canonical URL changes for the same ASIN but rejects another product or seller selector',async()=>{
    const full=`https://www.amazon.com/Gorilla-Nitric/dp/${asin}`
    const expected={name:'Gorilla Mode Nitric',variant:'Sour Gummy Worms',category:'Health',notes:'',offers:[],msrp_cents:null,msrp_source_url:null}
    const reader=vi.fn().mockResolvedValue({html:page,url:full})
    expect((await scrapeProducts([url],expected,reader)).products[0]?.offers[0]?.price_cents).toBe(5999)
    reader.mockResolvedValue({html:page,url:full.replace(asin,'B0DVC217X8')})
    expect((await scrapeProducts([url],expected,reader)).retailer_checks?.[0]?.note).toContain('redirected')
    reader.mockResolvedValue({html:page,url:full+'?m=another-seller'})
    expect((await scrapeProducts([url],expected,reader)).products).toEqual([])
  })
})

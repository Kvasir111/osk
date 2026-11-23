import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import type {SupabaseClient} from '@supabase/supabase-js'
import type {WishItem} from '../../shared/types'
import {amazonEnabled,amazonOffer,checkAmazon,resolveAmazonListing} from '../../server/utils/amazon-prices'
import {amazonListingUrl} from '../../server/utils/amazon-links'
const url='https://www.amazon.com/dp/B0DXTY4XW2'
const item={name:'Weighted dog plush',variant:'26 inches',category:'Home',notes:'',offers:[],msrp_cents:null,msrp_source_url:null} as unknown as WishItem
const record={asin:'B0DXTY4XW2',url,title:'Weighted dog plush 26 inches',brand:'Example',final_price:49.99,currency:'USD',zipcode:'55437',is_available:true,seller_name:'Example Seller',variant_condition:'New',buying_option_type:'NEW'}
beforeEach(()=>{vi.stubEnv('BRIGHTDATA_AMAZON_ENABLED','true');vi.stubEnv('BRIGHTDATA_API_KEY','test-only');vi.stubEnv('AMAZON_ZIPCODE','55437')})
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})
describe('Amazon provider checks',()=>{
  it('requires explicit opt-in and strips share tracking while retaining seller selectors',()=>{
    vi.stubEnv('BRIGHTDATA_AMAZON_ENABLED','')
    expect(amazonEnabled()).toBe(false)
    expect(amazonListingUrl(url+'?ref=share&social_share=share&rsd=opaque&edk=opaque&sts=1')).toBe(url)
    expect(amazonListingUrl(url+'?m=seller')).toBe(url+'?m=seller')
  })
  it('resolves short links through verified redirect evidence, even when the final page is blocked',async()=>{
    const short='https://a.co/d/0ilZvmnV'
    const reader=vi.fn().mockResolvedValue({html:'<title>Amazon.com</title>',url:url+'?social_share=share',redirect_chain:[short,url+'?social_share=share']})
    expect(await resolveAmazonListing(short,reader)).toBe(url)
    reader.mockResolvedValue({html:'',url,redirect_chain:[short,'https://other.example.com',url]})
    await expect(resolveAmazonListing(short,reader)).rejects.toThrow('verified US product')
  })
  it('preserves seller and one-time price evidence without importing retailer reference prices as MSRP',()=>{
    expect(amazonOffer(record,url,item,'55437')).toMatchObject({price_cents:4999,url,seller_type:'marketplace'})
    expect(amazonOffer({...record,buybox_prices:{one_time_purchase:54.99},coupon:'10%',buying_option_type:'SUBSCRIBE'},url,item,'55437').price_cents).toBe(5499)
    for(const changed of [{asin:'B0G7M6Q1KN'},{title:'A different product'},{zipcode:'00000'},{seller_name:'Unknown'},{is_available:false},{currency:'CAD'},{final_price_high:69.99},{buying_option_type:'SUBSCRIBE'},{buying_option_type:null},{variant_condition:'Used'},{coupon:'10%'}])
      expect(()=>amazonOffer({...record,...changed},url,item,'55437')).toThrow()
  })
  it('uses cached observations without a network request and fails closed when usage controls are missing',async()=>{
    const fetch=vi.fn();vi.stubGlobal('fetch',fetch)
    const db={rpc:vi.fn().mockResolvedValue({data:{start:false,job:{id:'job',result:record,checked_at:'2026-11-23T12:00:00Z'}},error:null})} as unknown as SupabaseClient
    const result=await checkAmazon(db,item,url)
    expect(result.products[0]?.msrp_cents).toBeNull()
    expect(result.checked_at).toBe('2026-11-23T12:00:00Z')
    expect(db.rpc).toHaveBeenCalledWith('reserve_amazon_price_check',expect.objectContaining({product:record.asin}))
    expect(fetch).not.toHaveBeenCalled()
    vi.mocked(db.rpc).mockResolvedValue({data:null,error:{message:'missing function'}} as any)
    await expect(checkAmazon(db,item,url)).rejects.toThrow('amazon-checks.sql')
    expect(fetch).not.toHaveBeenCalled()
  })
  it('reads standard buy-box responses with null optional labels while rejecting mixed subscription evidence',()=>{
    const standard={...record,variant_condition:null,buying_option_type:null,availability:'In Stock',buybox_prices:{final_price:49.99,initial_price:59.99,discount:'-17%',unit_price:null},discount:'-17%'}
    expect(amazonOffer(standard,url,item,'55437')).toMatchObject({price_cents:4999,availability:'in_stock'})
    for(const changed of [{buybox_prices:{final_price:39.99}},{buybox_prices:{final_price:49.99,subscribe_save:39.99}},{buying_option_type:'SUBSCRIBE'},{variant_condition:'Renewed'}])
      expect(()=>amazonOffer({...standard,...changed},url,item,'55437')).toThrow()
  })
})

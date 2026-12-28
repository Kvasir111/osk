import { amazonProductId } from './amazon-product-data'

export function amazonShortLink(value:string) {
  try {const url=new URL(value);return url.protocol==='https:' && url.hostname==='a.co' && !url.username && !url.password && !url.port && /^\/d\/[a-z0-9]+$/i.test(url.pathname)}catch{return false}
}
// Everything else on an Amazon link describes how it was found or shared.
const selectors=/^(?:th|psc|m|smid|seller|aod|condition)$/i
export function amazonListingUrl(value:string) {
  const asin=amazonProductId(value)
  if(!asin)return null
  const url=new URL(value);url.hostname='www.amazon.com';url.pathname=`/dp/${asin}`;url.hash=''
  for(const key of [...url.searchParams.keys()])if(!selectors.test(key))url.searchParams.delete(key)
  return url.href
}
export function verifiedAmazonRedirect(input:string,page:{url:string;redirect_chain?:string[]}) {
  const chain=page.redirect_chain
  if(!amazonShortLink(input)||!amazonProductId(page.url)||!chain||chain.length<2||chain.length>6||chain[0]!==input||chain.at(-1)!==page.url)return false
  return chain.every(value=>amazonShortLink(value)||!!amazonProductId(value))
}

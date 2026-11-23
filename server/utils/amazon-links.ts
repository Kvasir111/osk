import { amazonProductId } from './amazon-product-data'

export function amazonShortLink(value:string) {
  try {const url=new URL(value);return url.protocol==='https:' && url.hostname==='a.co' && !url.username && !url.password && !url.port && /^\/d\/[a-z0-9]+$/i.test(url.pathname)}catch{return false}
}
const tracking=/^(?:ref|ref_|social_share|rsd|edk|sts|tag|linkCode|linkId|camp|creative|creativeASIN|fbclid|gclid)$/
export function amazonListingUrl(value:string) {
  const asin=amazonProductId(value)
  if(!asin)return null
  const url=new URL(value);url.hostname='www.amazon.com';url.pathname=`/dp/${asin}`;url.hash=''
  for(const key of [...url.searchParams.keys()])if(tracking.test(key)||key.startsWith('utm_'))url.searchParams.delete(key)
  return url.href
}
export function verifiedAmazonRedirect(input:string,page:{url:string;redirect_chain?:string[]}) {
  const chain=page.redirect_chain
  if(!amazonShortLink(input)||!amazonProductId(page.url)||!chain||chain.length<2||chain.length>3||chain[0]!==input||chain.at(-1)!==page.url)return false
  return chain.every(value=>amazonShortLink(value)||!!amazonProductId(value))
}

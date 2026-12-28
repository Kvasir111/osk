// Advertising, analytics and store-search parameters never select a product or option.
const tracking = /^(?:utm_.*|ref|ref_|tag|srsltid|gclid|gclsrc|dclid|gbraid|wbraid|gad_.*|fbclid|msclkid|ttclid|twclid|yclid|igshid|igsh|epik|mc_cid|mc_eid|_ga|_gl|_kx|_pos|_sid|_ss|_psq|_fid|pr_prod_strat|pr_rec_id|pr_rec_pid|pr_ref_pid|pr_seq|irclickid|irgwc|cjevent|cjdata|sscid|bvstate)$/i

export function isTrackingParameter(key: string) { return tracking.test(key) }
// Compare saved links by the product/option they select, not by how someone arrived there.
// The original link is still what gets fetched, shown and saved.
export function listingUrl(value: string) {
  const url = new URL(value)
  url.hash = ''
  url.hostname = url.hostname.replace(/^www\./, '')
  for (const key of [...url.searchParams.keys()]) if (tracking.test(key)) url.searchParams.delete(key)
  // Shopify serves the same product inside every collection it belongs to.
  url.pathname = url.pathname.replace(/^((?:\/[a-z]{2}(?:-[a-z]{2})?)?)\/collections\/[^/]+(?=\/products\/[^/]+)/i, '$1').replace(/(.)\/$/, '$1')
  return url
}

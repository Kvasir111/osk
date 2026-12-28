import type { ProductDraft, StoreListing } from '../../shared/types'

export type ExpectedProduct = ProductDraft & { price_check_details?: { listings?: StoreListing[] } }
const filler = new Set(['the', 'and', 'with', 'for', 'a', 'an', 'of', 'in', 'to', 'size', 'color', 'colour', 'style'])
const colors = new Set(['black', 'white', 'red', 'blue', 'green', 'yellow', 'orange', 'purple', 'pink', 'brown', 'gray', 'grey', 'tan', 'navy', 'beige', 'gold', 'silver'])
const sizes = new Set(['xxs', 'xs', 's', 'm', 'l', 'xl', 'xxl', 'xxxl', '2xl', '3xl', '4xl', 'small', 'medium', 'large'])
const spelling: Record<string, string> = { grey: 'gray', inches: 'inch', lbs: 'lb', pounds: 'lb', pound: 'lb' }
export function words(value: string) {
  const found = value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[\p{L}\p{N}]+/gu) || []
  return new Set(found.filter(word => !filler.has(word)).map(word => spelling[word] || (word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word)))
}
const within = (inner: Set<string>, outer: Set<string>) => [...inner].every(word => outer.has(word))
export function sameWords(a: string, b: string) {
  const first = words(a), second = words(b)
  return first.size > 0 && first.size === second.size && within(first, second)
}

// Does a page say it sells a different option from the saved one?
// Silence is not a contradiction: many stores never repeat the selected option.
export function optionState(saved: string, name: string, option: string): 'confirmed' | 'unstated' | 'different' {
  const wanted = words(saved), title = words(name), offered = words(option)
  if (!wanted.size || within(wanted, new Set([...title, ...offered]))) return 'confirmed'
  const wantedColors = [...wanted].filter(word => colors.has(word)), titleColors = [...title].filter(word => colors.has(word))
  if (wantedColors.length && titleColors.length && !wantedColors.some(word => title.has(word) || offered.has(word))) return 'different'
  // The page names an option of its own. It may still be ours if it only leaves out the size.
  const missing = [...wanted].filter(word => !title.has(word) && !offered.has(word))
  const sizeOnly = missing.every(word => sizes.has(word)) && ![...offered].some(word => sizes.has(word) || /\d/.test(word))
  return within(offered, wanted) || sizeOnly ? 'unstated' : 'different'
}

// The saved link identifies the product, so people may name a wish however they like.
// After one verified check, compare against the store's own title for that link instead.
export function nameMatches(expected: ExpectedProduct, url: string, name: string) {
  const known = expected.price_check_details?.listings?.find(listing => listing.url === url)
  const actual = words(name)
  if (known) {
    const before = [...words(known.name)]
    return before.length > 0 && before.filter(word => actual.has(word)).length * 2 >= before.length
  }
  return [...words(`${expected.name} ${expected.variant}`)].some(word => actual.has(word))
}

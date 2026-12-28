import { test, expect, type Page } from '@playwright/test'
const giver = '10000000-0000-4000-8000-000000000001'
const mom = '10000000-0000-4000-8000-000000000002'
const momList = '20000000-0000-4000-8000-000000000001'
const ownList = '20000000-0000-4000-8000-000000000002'
const kidList = '20000000-0000-4000-8000-000000000003'
const lamp = '30000000-0000-4000-8000-000000000001'
const scarf = '30000000-0000-4000-8000-000000000002'
const mug = '30000000-0000-4000-8000-000000000003'
const blocks = '30000000-0000-4000-8000-000000000004'
const claimId = '40000000-0000-4000-8000-000000000001'
async function connected(page: Page) {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const payload = Buffer.from(JSON.stringify({ sub: giver, role: 'authenticated', exp })).toString('base64url')
  await page.addInitScript(session => localStorage.setItem('sb-qa-auth-token', JSON.stringify(session)), {
    access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.test`, refresh_token: 'test-only', token_type: 'bearer', expires_in: 3600, expires_at: exp,
    user: { id: giver, email: 'giver@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date().toISOString() },
  })
  await page.route('https://qa.supabase.co/**', route => route.fulfill({ status: 400, json: {} }))
  await page.route('**/*', async route => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    const response = await route.fetch()
    const body = (await response.text()).replace('supabaseUrl:"",supabasePublishableKey:""', 'supabaseUrl:"https://qa.supabase.co",supabasePublishableKey:"sb_publishable_test_only"')
    return route.fulfill({ response, body })
  })
  const created_at = new Date().toISOString()
  const list = (id: string, owner_id: string, name: string, managed_for: string | null = null) => ({ id, owner_id, name, managed_for, description: '', occasion: 'christmas', share_token: null, created_at })
  const item = (id: string, list_id: string, name: string) => ({ id, list_id, name, variant: 'Blue', category: 'Home', notes: '', msrp_cents: null, msrp_source_url: null, offers: [], status: 'active', created_at, checked_at: null, last_attempt_at: null, refresh_status: 'never' })
  const state = {
    lists: [list(momList, mom, 'Mom’s wishes'), list(ownList, giver, 'My wishes'), list(kidList, giver, 'Toys', 'Emma')] as any[],
    items: [item(lamp, momList, 'Lamp'), item(scarf, momList, 'Scarf'), item(mug, ownList, 'Mug'), item(blocks, kidList, 'Blocks')],
    taken: [scarf], mine: [] as any[], raced: false, broken: false, reads: 0, posted: [] as any[], invites: [] as any[],
  }
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname, method = request.method()
    if (path === '/api/lists' && method === 'POST') { state.posted.push(request.postDataJSON()); const input = request.postDataJSON(); const saved = { ...list(input.client_id, giver, input.name, input.managed_for || null) }; state.lists.push(saved); return route.fulfill({ json: saved }) }
    if (path === '/api/lists') return route.fulfill({ json: { lists: state.lists, memberships: [{ list_id: momList, role: 'editor' }], user_id: giver } })
    const items = path.match(/^\/api\/lists\/([^/]+)\/items$/)
    if (items) return route.fulfill({ json: state.items.filter(i => i.list_id === items[1]) })
    if (path.endsWith('/members')) return route.fulfill({ json: [] })
    if (path.endsWith('/invite')) { state.invites.push(request.postDataJSON()); return route.fulfill({ json: { token: claimId } }) }
    if (path === '/api/claims') state.reads++
    if (path === '/api/claims') return state.broken ? route.fulfill({ status: 400, json: {} }) : route.fulfill({ json: { taken: state.taken, mine: state.mine } })
    if (path === `/api/items/${lamp}/claim`) {
      if (state.raced) { state.taken.push(lamp); return route.fulfill({ status: 409, json: { statusMessage: 'Someone is already getting this one.' } }) }
      state.mine.push({ id: claimId, item_id: lamp, recipient: 'Mom', name: 'Lamp', variant: 'Blue', bought: false, created_at })
      return route.fulfill({ json: { id: claimId } })
    }
    if (path === `/api/claims/${claimId}`) {
      if (method === 'DELETE') state.mine = []; else state.mine[0].bought = request.postDataJSON().bought
      return route.fulfill({ json: { ok: true } })
    }
    if (path === '/api/profile') return route.fulfill({ json: { display_name: 'Alex', avatar_url: null } })
    if (path === '/api/tracking') return route.fulfill({ json: { watches: [], alerts: [], unread_count: 0 } })
    return route.fulfill({ json: [] })
  })
  return state
}
const card = (page: Page, name: string) => page.locator('.product-card').filter({ hasText: name })
const plans = (page: Page) => page.getByRole('region', { name: 'Gift plans' })

test('a giver claims, buys and releases a gift, and can hide taken wishes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const state = await connected(page)
  await page.goto('/')
  await expect(card(page, 'Scarf')).toContainText('Someone’s getting this')
  await page.getByRole('button', { name: 'Still available', exact: true }).click()
  await expect(page.locator('.product-card')).toHaveCount(1)
  await page.getByRole('button', { name: 'Still available', exact: true }).click()
  await page.getByRole('button', { name: 'View Scarf', exact: true }).click()
  await expect(plans(page)).toContainText('Someone’s getting this.')
  await expect(plans(page).getByRole('button')).toHaveCount(0)
  // Received is the owner’s call; an editor marking it would spoil the surprise.
  await page.getByText('Manage wish', { exact: true }).click()
  await expect(page.getByRole('button', { name: 'Archive wish' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mark as received' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'View Lamp', exact: true }).click()
  await plans(page).getByRole('button', { name: 'I’m getting this' }).click()
  await expect(plans(page)).toContainText('You’re getting this.')
  await page.keyboard.press('Escape')
  await expect(card(page, 'Lamp')).toContainText('You’re getting this')
  state.items[0]!.variant = 'Green'
  await page.goto('/gifts')
  const gifts = page.getByRole('region', { name: 'Gifts for Mom' })
  await expect(gifts).toContainText('It’s now: Lamp · Green')
  await gifts.getByRole('button', { name: 'Mark as bought: Lamp' }).click()
  await expect(gifts.locator('.mini-badge')).toHaveText('Bought')
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  state.mine[0].item_id = null
  await page.reload()
  await expect(gifts).toContainText('no longer on a list you can see')
  await gifts.getByRole('button', { name: 'Remove Lamp from my gifts' }).click()
  await expect(page.getByText('Nothing yet.')).toBeVisible()
})
test('someone else claiming first is explained and updates the wish', async ({ page }) => {
  const state = await connected(page)
  state.raced = true
  await page.goto('/')
  await page.getByRole('button', { name: 'View Lamp', exact: true }).click()
  await plans(page).getByRole('button', { name: 'I’m getting this' }).click()
  await expect(plans(page).getByRole('alert')).toContainText('already getting this one')
  await expect(plans(page)).toContainText('Someone’s getting this.')
})
test('owners see no claims on their own list, but managers do', async ({ page }) => {
  const state = await connected(page)
  // Even if the server were to send one, the owner’s screen must not show it.
  state.taken.push(mug, blocks)
  await page.goto('/')
  await expect(card(page, 'Lamp')).toBeVisible()
  await page.getByRole('navigation', { name: 'Wishlists' }).getByRole('button', { name: /My wishes/ }).click()
  await expect(card(page, 'Mug')).toBeVisible()
  await expect(card(page, 'Mug')).not.toContainText('getting this')
  await expect(page.getByRole('button', { name: 'Still available', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'View Mug', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(plans(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Share list', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('you won’t see what’s been claimed')
  await page.getByRole('button', { name: 'Create invite', exact: true }).click()
  await expect(page.getByLabel('Collaboration invitation link')).toBeVisible()
  expect(state.invites).toEqual([{ role: 'viewer' }])
  await page.keyboard.press('Escape')
  await page.getByRole('navigation', { name: 'Wishlists' }).getByRole('button', { name: /Toys/ }).click()
  await expect(page.getByText('For Emma · you manage this list', { exact: true })).toBeVisible()
  await expect(card(page, 'Blocks')).toContainText('Someone’s getting this')
})
test('a list can be made for someone else only when it is created', async ({ page }) => {
  const state = await connected(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Make a new list' }).click()
  await page.getByLabel('List name').fill('Noah’s birthday')
  await page.getByLabel('This list is for someone else').check()
  await page.getByLabel('Who is it for?').fill('Noah')
  await page.getByRole('button', { name: 'Create my list' }).click()
  await expect(page.getByText('For Noah · you manage this list', { exact: true })).toBeVisible()
  // New lists are saved on the device first, then synced.
  await expect.poll(() => state.posted[0]).toMatchObject({ name: 'Noah’s birthday', managed_for: 'Noah' })
  await page.getByRole('button', { name: 'Edit list' }).click()
  await expect(page.getByLabel('List name')).toHaveValue('Noah’s birthday')
  await expect(page.getByLabel('This list is for someone else')).toHaveCount(0)
})
test('unknown claims are never shown as available', async ({ page, context }) => {
  const state = await connected(page)
  state.broken = true
  await page.goto('/')
  await expect(page.getByText('Couldn’t check which gifts are already taken.')).toBeVisible()
  await page.getByRole('button', { name: 'View Lamp', exact: true }).click()
  await expect(plans(page)).toContainText('Couldn’t check')
  await expect(plans(page).getByRole('button', { name: 'I’m getting this' })).toHaveCount(0)
  // 400 is not retried automatically. Opening a wish rechecks on its own. Let that finish failing before recovering.
  await expect.poll(() => state.reads).toBeGreaterThanOrEqual(2)
  state.broken = false
  await plans(page).getByRole('button', { name: 'Try again' }).click()
  await expect(plans(page)).toContainText('Still available.')
  await context.setOffline(true)
  await expect(plans(page)).toContainText('Connect to see')
  await expect(plans(page).getByRole('button', { name: 'I’m getting this' })).toHaveCount(0)
})

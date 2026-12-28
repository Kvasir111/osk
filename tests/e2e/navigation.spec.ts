import { test, expect, type Page } from '@playwright/test'
const me = '10000000-0000-4000-8000-000000000001'
const mom = '10000000-0000-4000-8000-000000000002'
const mine = '20000000-0000-4000-8000-000000000001'
const hers = '20000000-0000-4000-8000-000000000002'
async function connected(page: Page, canInvite = false) {
  const exp = Math.floor(Date.now() / 1000) + 3600, created_at = new Date().toISOString()
  const payload = Buffer.from(JSON.stringify({ sub: me, role: 'authenticated', exp })).toString('base64url')
  await page.addInitScript(session => localStorage.setItem('sb-qa-auth-token', JSON.stringify(session)), {
    access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.test`, refresh_token: 'test-only', token_type: 'bearer', expires_in: 3600, expires_at: exp,
    user: { id: me, email: 'me@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {}, created_at },
  })
  await page.route('https://qa.supabase.co/**', route => route.fulfill({ status: 400, json: {} }))
  await page.route('**/*', async route => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    const response = await route.fetch()
    return route.fulfill({ response, body: (await response.text()).replace('supabaseUrl:"",supabasePublishableKey:""', 'supabaseUrl:"https://qa.supabase.co",supabasePublishableKey:"sb_publishable_test_only"') })
  })
  const calls: string[] = []
  const list = (id: string, owner_id: string, extra = {}) => ({ id, owner_id, name: 'Christmas', managed_for: null, description: '', occasion: 'christmas', share_token: id, created_at, ...extra })
  await page.route('**/api/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (request.method() !== 'GET') { calls.push(`${request.method()} ${path}`); return route.fulfill({ json: { token: null } }) }
    if (path === '/api/lists') return route.fulfill({ json: { lists: [list(mine, me), list(hers, mom, { owner_name: 'Mom' })], memberships: [{ list_id: hers, role: 'viewer' }], user_id: me } })
    if (path.endsWith('/members')) return route.fulfill({ json: [{ user_id: mom, role: 'viewer', email: 'mom@example.com', display_name: 'Mom', avatar_url: null }] })
    if (path === '/api/profile') return route.fulfill({ json: { display_name: 'Alex', avatar_url: null, email: 'me@example.com', can_invite: canInvite } })
    if (path === '/api/tracking') return route.fulfill({ json: { watches: [], alerts: [], unread_count: 2 } })
    if (path === '/api/claims') return route.fulfill({ json: { taken: [], mine: [] } })
    return route.fulfill({ json: [] })
  })
  return calls
}

test('lists with the same name are separated by owner, and the menu works from every page', async ({ page }) => {
  await connected(page)
  await page.goto('/gifts')
  await expect(page).toHaveTitle('My gifts · Ósk')
  await expect(page.getByRole('link', { name: 'My gifts', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('link', { name: 'Invite people' })).toHaveCount(0)
  await page.getByRole('region', { name: 'Shared with me' }).getByRole('button', { name: /Christmas/ }).click()
  await expect(page.getByText('Shared by Mom · view only', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add a wish', exact: true })).toHaveCount(0)
  await page.getByRole('region', { name: 'My lists' }).getByRole('button', { name: /Christmas/ }).click()
  await expect(page.getByText('Your list', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Family hub', exact: true }).click()
  await page.getByRole('button', { name: 'Make a new list' }).click()
  await expect(page.getByRole('dialog', { name: 'New list' })).toBeVisible()
})
test('people who can send invitations see the link', async ({ page }) => {
  await connected(page, true)
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Invite people' })).toBeVisible()
})
test('the phone menu is out of reach when closed and manages focus when open', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await connected(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Christmas/ })).toBeVisible()
  const toggle = page.getByRole('button', { name: 'Open menu' })
  await expect(page.getByRole('link', { name: 'Open price alerts' })).toContainText('2 price alerts')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Tab')
  await expect(toggle).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Close menu' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  expect(await page.evaluate(() => !!document.activeElement?.closest('.main-content'))).toBe(false)
  await page.getByRole('button', { name: 'Close menu' }).focus()
  await page.keyboard.press('Escape')
  await expect(toggle).toBeFocused()
  await expect(page.getByRole('link', { name: 'My gifts' })).toHaveCount(0)
})
test('ending someone’s access or a sharing link needs a yes', async ({ page }) => {
  const calls = await connected(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Share list', exact: true }).click()
  const questions: string[] = []
  let answer = false
  page.on('dialog', dialog => { questions.push(dialog.message()); return answer ? dialog.accept() : dialog.dismiss() })
  for (const name of ['Remove access', 'Replace link', 'Turn off sharing', 'Revoke all outstanding invitations']) await page.getByRole('button', { name, exact: true }).click()
  expect(questions).toHaveLength(4)
  expect(questions[0]).toContain('Remove Mom’s access')
  expect(calls).toEqual([])
  answer = true
  await page.getByRole('button', { name: 'Remove access', exact: true }).click()
  await expect.poll(() => calls).toEqual([`DELETE /api/lists/${mine}/members`])
})
test('a draft survives stray clicks and Escape until it is knowingly discarded', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Add a wish', exact: true }).click()
  const dialog = page.getByRole('dialog'), name = page.getByLabel('Product name', { exact: true })
  const box = (await dialog.boundingBox())!
  await page.mouse.click(box.x + 8, box.y + 60)
  await expect(dialog).toBeVisible()
  await name.fill('A half-written wish')
  const field = (await name.boundingBox())!
  await page.mouse.move(field.x + 60, field.y + 20)
  await page.mouse.down(); await page.mouse.move(box.x - 60, field.y + 20); await page.mouse.up()
  await expect(name).toHaveValue('A half-written wish')
  let asked = 0, answer = false
  page.on('dialog', question => { asked++; return answer ? question.accept() : question.dismiss() })
  // Chromium stops offering a cancellable event after the first Escape, so press it repeatedly.
  for (const count of [1, 2, 3]) { await page.keyboard.press('Escape'); await expect.poll(() => asked).toBe(count) }
  await expect(name).toHaveValue('A half-written wish')
  await expect(name).toBeVisible()
  answer = true
  await page.mouse.click(box.x - 40, box.y + 60)
  await expect(dialog).toHaveCount(0)
  // Nothing typed, nothing to ask.
  await page.getByRole('button', { name: 'Add a wish', exact: true }).click()
  await page.mouse.click(box.x - 40, box.y + 60)
  await expect(dialog).toHaveCount(0)
  expect(asked).toBe(4)
})

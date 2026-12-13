import {test,expect,type Page} from '@playwright/test'

// Use the app's router to exercise parameter reuse without a document reload.
async function navigate(page:Page,path:string) {
  await page.evaluate(async path=>{
    await (document.querySelector('#__nuxt') as any).__vue_app__.config.globalProperties.$router.push(path)
  },path)
}
test('shared-list parameter changes clear the old list and ignore delayed responses',async({page})=>{
  const first='10000000-0000-4000-8000-000000000001',second='20000000-0000-4000-8000-000000000001',third='30000000-0000-4000-8000-000000000001'
  let release!:()=>void,started!:()=>void
  const pending=new Promise<void>(resolve=>{release=resolve}),requested=new Promise<void>(resolve=>{started=resolve})
  await page.route(`**/api/share/${first}`,route=>route.fulfill({json:{list:{name:'First shared list',description:'',occasion:'everyday'},items:[]}}))
  await page.route(`**/api/share/${second}`,async route=>{started();await pending;await route.fulfill({json:{list:{name:'Late second list',description:'',occasion:'everyday'},items:[]}})})
  await page.route(`**/api/share/${third}`,route=>route.fulfill({json:{list:{name:'Current third list',description:'',occasion:'everyday'},items:[]}}))
  await page.goto(`/share/${first}`)
  await expect(page.getByRole('heading',{name:'First shared list'})).toBeVisible()
  await navigate(page,`/share/${second}`);await requested
  await expect(page.getByRole('heading',{name:'First shared list'})).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('Opening')
  await navigate(page,`/share/${third}`)
  await expect(page.getByRole('heading',{name:'Current third list'})).toBeVisible()
  const response=page.waitForResponse(`**/api/share/${second}`)
  release();await response
  // Wait for the pending fetch to resolve into Vue's rendering queue.
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  await expect(page.getByRole('heading',{name:'Current third list'})).toBeVisible()
  await expect(page.getByRole('heading',{name:'Late second list'})).toHaveCount(0)
})
test('opening an item defers history requests until its history panel is expanded',async({page})=>{
  const token='10000000-0000-4000-8000-000000000001',now=new Date().toISOString()
  let reads=0
  const item={id:'item',list_id:'list',name:'A shared book',variant:'Hardcover',category:'Books',notes:'',offers:[],msrp_cents:null,msrp_source_url:null,refresh_status:'never',checked_at:null,last_attempt_at:null,created_at:now}
  await page.route(`**/api/share/${token}`,route=>route.fulfill({json:{list:{name:'Shared books',description:'',occasion:'everyday'},items:[item]}}))
  await page.route(`**/api/share/${token}/history/item`,route=>{reads++;return route.fulfill({json:[]})})
  await page.goto(`/share/${token}`)
  await page.getByRole('button',{name:'A shared book',exact:true}).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(reads).toBe(0)
  await page.getByText('Price history',{exact:true}).click()
  await expect(page.getByRole('region',{name:'Price history',exact:true})).toContainText('No automated price checks')
  expect(reads).toBe(1)
})

test('account changes discard page-local item dialogs and manual drafts',async({page})=>{
  await page.goto('/')
  await page.getByRole('button',{name:'Razer DeathAdder V3',exact:true}).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  async function switchAccount(id:string) {
    // Simulate the identity update made by the Auth plugin, without a real session.
    await page.evaluate(id=>{
      const app=(document.querySelector('#__nuxt') as any).__vue_app__.config.globalProperties.$nuxt
      app.payload.state['$saccount-user']={id,email:`${id}@example.com`}
    },id)
  }
  await switchAccount('first-account')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button',{name:'Add a wish',exact:true}).click()
  await page.getByLabel('Product name',{exact:true}).fill('A private unsaved draft')
  await switchAccount('second-account')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button',{name:'Add a wish',exact:true}).click()
  await expect(page.getByLabel('Product name',{exact:true})).toHaveValue('')
})

import { test, expect } from '@playwright/test'
test.use({baseURL:'http://127.0.0.1:3212'})
test('production CSP permits the hashed bootstrap and reports unapproved inline scripts without blocking this rollout', async ({page}) => {
  await page.addInitScript(() => {
    (window as any).__cspViolations=[]
    document.addEventListener('securitypolicyviolation', event => {
      (window as any).__cspViolations.push({directive:event.effectiveDirective,disposition:event.disposition})
    })
  })
  const response=await page.goto('/login')
  const policy=response!.headers()['content-security-policy-report-only']
  expect(policy).toContain("script-src 'self' 'sha256-")
  expect(policy).not.toMatch(/script-src[^;]*unsafe-/)
  await expect(page.getByLabel('Your email',{exact:true})).toBeVisible()
  expect(await page.evaluate(()=>(window as any).__cspViolations)).toEqual([])
  await page.evaluate(()=>{const script=document.createElement('script');script.textContent='window.__cspProbe=true';document.body.append(script)})
  await expect.poll(()=>page.evaluate(()=>(window as any).__cspViolations.some((v:any)=>v.directive==='script-src-elem'&&v.disposition==='report'))).toBe(true)
  expect(await page.evaluate(()=>(window as any).__cspProbe)).toBe(true)
})

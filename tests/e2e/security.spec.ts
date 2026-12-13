import { test, expect } from '@playwright/test'
test('public invitation redemption rejects oversized, compressed, invalid and non-JSON input before external services', async ({request}) => {
  const url='/api/account-invitations/redeem'
  expect((await request.post(url,{data:'x'.repeat(65537),headers:{'Content-Type':'application/json'}})).status()).toBe(413)
  expect((await request.post(url,{data:'{}',headers:{'Content-Type':'application/json','Content-Encoding':'gzip'}})).status()).toBe(415)
  expect((await request.post(url,{data:'{broken',headers:{'Content-Type':'application/json'}})).status()).toBe(400)
  expect((await request.post(url,{data:'email=test',headers:{'Content-Type':'application/x-www-form-urlencoded'}})).status()).toBe(415)
  // Oversized authenticated-route input is rejected before an auth lookup too.
  expect((await request.post('/api/profile/avatar',{data:'x'.repeat(3*1024*1024+65537),headers:{'Content-Type':'multipart/form-data; boundary=test'}})).status()).toBe(413)
})

import { afterEach, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import { once } from 'node:events'
import { createApp, defineEventHandler, toNodeListener, toWebHandler } from 'h3'
import { readJsonBody, readAvatarBody, JSON_BODY_LIMIT, AVATAR_BODY_LIMIT } from '../../server/utils/request-body'
import { AVATAR_MAX_BYTES } from '../../shared/profile'
const servers: Server[] = []
afterEach(async () => { for (const server of servers.splice(0)) { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())) } })
function handler(avatar = false) {
  const app = createApp()
  app.use(defineEventHandler(async event => avatar ? { bytes: (await readAvatarBody(event)).length } : await readJsonBody(event)))
  return app
}
async function web(body: BodyInit, headers: Record<string,string>, avatar = false) {
  return toWebHandler(handler(avatar))(new Request('https://osk.example.com/api/test', {method:'POST',body,headers,duplex:'half'} as RequestInit))
}
describe('bounded request parsing', () => {
  it('accepts normal JSON with a charset and rejects malformed JSON and form submissions', async () => {
    expect(await (await web('{"name":"Ósk"}',{'Content-Type':'application/json; charset=utf-8'})).json()).toEqual({name:'Ósk'})
    expect((await web('{broken',{'Content-Type':'application/json'})).status).toBe(400)
    expect((await web('name=Osk',{'Content-Type':'application/x-www-form-urlencoded'})).status).toBe(415)
  })
  it('rejects a declared oversized body before parsing, compressed input, and oversized data with a spoofed length', async () => {
    expect((await web('{}',{'Content-Type':'application/json','Content-Length':String(JSON_BODY_LIMIT+1)})).status).toBe(413)
    expect((await web('{}',{'Content-Type':'application/json','Content-Encoding':'gzip'})).status).toBe(415)
    expect((await web(' '.repeat(JSON_BODY_LIMIT+1),{'Content-Type':'application/json','Content-Length':'2'})).status).toBe(413)
  })
  it('counts streamed bytes without requiring a Content-Length header and cancels after the limit', async () => {
    let cancelled = false
    const body = new ReadableStream({ start(controller) {controller.enqueue(new Uint8Array(JSON_BODY_LIMIT));controller.enqueue(new Uint8Array(1))},cancel(){cancelled=true} })
    expect((await web(body,{'Content-Type':'application/json'})).status).toBe(413)
    expect(cancelled).toBe(true)
  })
  it('allows one file and rejects duplicate fields, oversized files and oversized multipart requests', async () => {
    const form = new FormData();form.set('avatar',new Blob(['picture'],{type:'image/png'}),'picture.png')
    expect(await (await web(form,{},true)).json()).toEqual({bytes:7})
    form.append('avatar',new Blob(['other']),'other.png')
    expect((await web(form,{},true)).status).toBe(400)
    const large = new FormData();large.set('avatar',new Blob([new Uint8Array(AVATAR_MAX_BYTES+1)]),'large.png')
    expect((await web(large,{},true)).status).toBe(413)
    expect((await web('x',{'Content-Type':'multipart/form-data; boundary=test','Content-Length':String(AVATAR_BODY_LIMIT+1)},true)).status).toBe(413)
  })
  it('returns a real 413 for chunked Node requests instead of destroying the response socket', async () => {
    const server = createServer(toNodeListener(handler()));servers.push(server)
    server.listen(0,'127.0.0.1');await once(server,'listening')
    const address=server.address() as {port:number}
    const body=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(JSON_BODY_LIMIT));controller.enqueue(new Uint8Array(128));controller.close()}})
    const response=await fetch(`http://127.0.0.1:${address.port}/api/test`,{method:'POST',headers:{'Content-Type':'application/json'},body,duplex:'half'} as RequestInit)
    expect(response.status).toBe(413);expect(await response.text()).toContain('too large')
  })
})

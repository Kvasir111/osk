import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { contentSecurityPolicy, buildSecurity } from '../../scripts/build-security.mjs'
describe('production report-only CSP', () => {
  it('hashes exact inline script contents and restricts scripts, connections, framing, and form targets', () => {
    const inline=' window.__NUXT__ = {config:{}}; '
    const policy=contentSecurityPolicy(`<script>${inline}</script><script src="/app.js"></script>`,'https://qa.supabase.co')
    expect(policy).toContain(`'sha256-${createHash('sha256').update(inline).digest('base64')}'`)
    expect(policy).toContain("script-src 'self' '")
    expect(policy).not.toMatch(/script-src[^;]*unsafe-/)
    expect(policy).toContain("connect-src 'self' https://qa.supabase.co wss://qa.supabase.co")
    expect(policy).not.toContain('*.supabase.co')
    expect(policy).toContain("object-src 'none'");expect(policy).toContain("frame-ancestors 'none'");expect(policy).toContain("form-action 'self'")
    expect(()=>contentSecurityPolicy('', 'https://project.supabase.co/path')).toThrow('origin')
  })
  it('preserves generated asset headers and is idempotent without enforcing the policy', async () => {
    const dir=await mkdtemp(join(tmpdir(),'osk-csp-'))
    try {
      await writeFile(join(dir,'index.html'),'<script>window.test=true</script>')
      await writeFile(join(dir,'_headers'),'/_nuxt/*\n  Cache-Control: public, max-age=31536000, immutable\n')
      await buildSecurity(dir,'https://qa.supabase.co');await buildSecurity(dir,'https://qa.supabase.co')
      const headers=await readFile(join(dir,'_headers'),'utf8')
      expect(headers.match(/Content-Security-Policy-Report-Only:/g)).toHaveLength(1)
      expect(headers).toContain('Cache-Control: public, max-age=31536000, immutable')
      expect(headers).not.toMatch(/\n\s*Content-Security-Policy:/)
    } finally {await rm(dir,{recursive:true,force:true})}
  })
})

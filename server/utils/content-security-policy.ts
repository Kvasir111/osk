import { createHash } from 'node:crypto'

export function contentSecurityPolicy(html: string, supabaseUrl = '') {
  const hashes = new Set<string>()
  for (const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (/\bsrc\s*=/i.test(script[1]!) || !script[2]!.trim()) continue
    hashes.add(`'sha256-${createHash('sha256').update(script[2]!).digest('base64')}'`)
  }
  const connections = new Set(["'self'"])
  if (supabaseUrl) {
    const url = new URL(supabaseUrl)
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('CSP requires a public HTTPS Supabase origin')
    connections.add(url.origin); connections.add(url.origin.replace(/^https:/, 'wss:'))
  }
  return ["default-src 'self'", `script-src 'self' ${[...hashes].join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'", "img-src 'self' https: data: blob:", "font-src 'self'",
    `connect-src ${[...connections].join(' ')}`, "worker-src 'self'", "manifest-src 'self'",
    "object-src 'none'", "frame-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'"].join('; ')
}

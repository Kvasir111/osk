import { contentSecurityPolicy } from '../server/utils/content-security-policy.ts'
export { contentSecurityPolicy } from '../server/utils/content-security-policy.ts'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export async function buildSecurity(directory, supabaseUrl = process.env.NUXT_PUBLIC_SUPABASE_URL || '') {
  const root = resolve(directory), html = await readFile(resolve(root, 'index.html'), 'utf8')
  const file = resolve(root, '_headers')
  let previous = ''
  try { previous = await readFile(file, 'utf8') } catch (error) { if (error.code !== 'ENOENT') throw error }
  const marker = '# Ósk CSP (generated)'
  previous = previous.split(marker)[0].trimEnd()
  await writeFile(file, `${previous}\n${marker}\n/*\n  Content-Security-Policy-Report-Only: ${contentSecurityPolicy(html, supabaseUrl)}\n`)
  console.log('Security: report-only CSP generated with build-specific script hashes.')
}
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname))
  await buildSecurity(process.argv[2] || (process.env.NITRO_PRESET === 'netlify' ? 'dist' : '.output/public'))

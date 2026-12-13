import { contentSecurityPolicy } from '../utils/content-security-policy'

// Netlify's static _headers do not cover pages served by a Function. Hash the
// actual rendered response as well, including runtime public config changes.
export default defineNitroPlugin(nitro => {
  if (process.env.NODE_ENV !== 'production') return
  nitro.hooks.hook('render:response', response => {
    if (typeof response.body !== 'string' || !/<html(?:\s|>)/i.test(response.body)) return
    const config = useRuntimeConfig()
    response.headers ||= {}
    response.headers['Content-Security-Policy-Report-Only'] = contentSecurityPolicy(response.body, String(config.public?.supabaseUrl || ''))
  })
})

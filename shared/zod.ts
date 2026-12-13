import { z } from 'zod'

// Configure before defining shared schemas: even Zod's caught eval probe creates
// a CSP report. The interpreter preserves validation without runtime compilation.
z.config({ jitless: true })
export { z }

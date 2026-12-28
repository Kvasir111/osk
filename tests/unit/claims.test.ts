import { describe, expect, it, vi } from 'vitest'
import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import { claimsRequest } from '../../server/utils/claims'
import { claimChanged } from '../../shared/claims'

const wish = '30000000-0000-4000-8000-000000000001'
const claim = '40000000-0000-4000-8000-000000000001'
const call = (method: string, path: string[], result: unknown) => {
  const rpc = vi.fn().mockResolvedValue(result)
  return { rpc, response: claimsRequest({ method } as H3Event, path, { rpc } as unknown as SupabaseClient) }
}
describe('Gift claims API', () => {
  it('returns only wish IDs for gifts other people claimed', async () => {
    const { response } = call('GET', ['claims'], { error: null, data: [
      { item_id: wish, mine: false, claim_id: null, bought: null, recipient_id: null, recipient_label: null, name: null, variant: null, created_at: null },
      { item_id: null, mine: true, claim_id: claim, bought: true, recipient_id: null, recipient_label: 'Emma', name: 'Blocks', variant: '', created_at: '2026-12-01' },
    ] })
    expect(await response).toEqual({ taken: [wish], mine: [{ id: claim, item_id: null, recipient: 'Emma', name: 'Blocks', variant: '', bought: true, created_at: '2026-12-01' }] })
  })
  it('distinguishes a taken wish from one the caller may not claim', async () => {
    await expect(call('POST', ['items', wish, 'claim'], { data: null, error: { code: '23505' } }).response).rejects.toMatchObject({ statusCode: 409 })
    await expect(call('POST', ['items', wish, 'claim'], { data: null, error: { code: '42501' } }).response).rejects.toMatchObject({ statusCode: 403 })
  })
  it('reports claims that are not the caller’s as missing and rejects malformed IDs', async () => {
    await expect(call('DELETE', ['claims', claim], { data: false, error: null }).response).rejects.toMatchObject({ statusCode: 404 })
    const { rpc, response } = call('POST', ['items', 'nope', 'claim'], { data: null, error: null })
    await expect(response).rejects.toThrow()
    expect(rpc).not.toHaveBeenCalled()
  })
  it('notices when a claimed wish was edited', () => {
    const mine = { id: claim, item_id: wish, recipient: 'Mom', name: 'Lamp', variant: 'Blue', bought: false, created_at: '' }
    expect(claimChanged(mine, { name: 'Lamp', variant: 'Blue' })).toBe(false)
    expect(claimChanged(mine, { name: 'Lamp', variant: 'Green' })).toBe(true)
    expect(claimChanged(mine)).toBe(false)
  })
})

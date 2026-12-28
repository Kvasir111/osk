import { z } from 'zod'
import { createError, type H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ClaimData } from '../../shared/claims'
import { profileName } from '../../shared/profile'
import { adminDatabase, dbResult } from './database-core'
import { readJsonBody } from './request-body'

interface ClaimRow {
  item_id: string | null; mine: boolean; claim_id: string; bought: boolean
  recipient_id: string | null; recipient_label: string | null; name: string; variant: string; created_at: string
}
const uuid = z.string().uuid()
// Every read and write uses the caller's own client; the database decides what they may know.
export async function claimsRequest(event: H3Event, path: string[], db: SupabaseClient) {
  const [resource, id] = path
  const method = event.method
  if (resource === 'claims' && path.length === 1 && method === 'GET') return listClaims(db)
  if (resource === 'items' && path.length === 3 && method === 'POST') {
    const { data, error } = await db.rpc('claim_wish', { target: uuid.parse(id) })
    if (error?.code === '23505') throw createError({ statusCode: 409, statusMessage: 'Someone is already getting this one.' })
    if (error?.code === '42501') throw createError({ statusCode: 403, statusMessage: 'This wish can’t be claimed.' })
    return { id: dbResult({ data, error }) as string }
  }
  if (resource === 'claims' && path.length === 2 && (method === 'PATCH' || method === 'DELETE')) {
    const target = uuid.parse(id)
    const changed = method === 'PATCH'
      ? dbResult(await db.rpc('set_claim_bought', { target, is_bought: z.object({ bought: z.boolean() }).strict().parse(await readJsonBody(event)).bought }))
      : dbResult(await db.rpc('release_claim', { target }))
    if (!changed) throw createError({ statusCode: 404, statusMessage: 'This gift is no longer in your list.' })
    return { ok: true }
  }
  throw createError({ statusCode: 404, statusMessage: 'Not found.' })
}
async function listClaims(db: SupabaseClient): Promise<ClaimData> {
  const rows = (dbResult(await db.rpc('list_wish_claims')) || []) as ClaimRow[]
  const mine = rows.filter(row => row.mine)
  const names = new Map<string, string>()
  const recipients = [...new Set(mine.filter(row => !row.recipient_label && row.recipient_id).map(row => row.recipient_id!))]
  if (recipients.length) {
    const admin = adminDatabase()
    await Promise.all(recipients.map(async recipient => {
      const { data } = await admin.auth.admin.getUserById(recipient)
      if (data.user) names.set(recipient, profileName(data.user.user_metadata))
    }))
  }
  return {
    taken: rows.filter(row => !row.mine && row.item_id).map(row => row.item_id!),
    mine: mine.map(row => ({ id: row.claim_id, item_id: row.item_id, name: row.name, variant: row.variant, bought: row.bought, created_at: row.created_at,
      recipient: row.recipient_label || names.get(row.recipient_id || '') || 'Someone you know' })),
  }
}

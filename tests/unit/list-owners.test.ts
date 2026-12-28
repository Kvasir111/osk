import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineEventHandler, toWebHandler } from 'h3'
import handler from '../../server/api/[...path]'
import { requireUser } from '../../server/utils/database'
import { adminDatabase } from '../../server/utils/database-core'
import { listLabel } from '../../shared/wishes'
vi.mock('../../server/utils/database', async original => ({ ...await original<typeof import('../../server/utils/database')>(), requireUser: vi.fn() }))
vi.mock('../../server/utils/database-core', async original => ({ ...await original<typeof import('../../server/utils/database-core')>(), adminDatabase: vi.fn() }))
const getUserById = vi.fn()
async function lists() {
  const app = createApp()
  app.use(defineEventHandler(event => { event.context.params = { path: 'lists' }; return handler(event) }))
  return (await toWebHandler(app)(new Request('https://osk.example.com/api/lists'))).json()
}
beforeEach(() => {
  vi.clearAllMocks()
  const rows: Record<string, unknown[]> = {
    wish_lists: [{ id: 'mine', owner_id: 'me', name: 'Christmas' }, { id: 'hers', owner_id: 'mom', name: 'Christmas' }, { id: 'also-hers', owner_id: 'mom', name: 'Birthday' }, { id: 'his', owner_id: 'dad', name: 'Tools' }],
    list_members: [],
  }
  const db = { from: (table: string) => ({ select: () => ({ order: async () => ({ data: rows[table], error: null }), eq: async () => ({ data: rows[table], error: null }) }) }) }
  vi.mocked(requireUser).mockResolvedValue({ db: db as any, user: { id: 'me' } as any })
  vi.mocked(adminDatabase).mockReturnValue({ auth: { admin: { getUserById } } } as any)
})
describe('List owner names', () => {
  it('names other owners once each, never by email, and leaves your own lists alone', async () => {
    getUserById.mockImplementation(async (id: string) => ({ data: { user: { email: `${id}@example.com`, user_metadata: id === 'mom' ? { display_name: 'Mom' } : {} } } }))
    const result = await lists()
    expect(result.lists.map((list: any) => list.owner_name)).toEqual([undefined, 'Mom', 'Mom', undefined])
    expect(JSON.stringify(result)).not.toContain('@example.com')
    expect(getUserById.mock.calls.map(([id]) => id).sort()).toEqual(['dad', 'mom'])
    expect(result.lists.slice(0, 2).map(listLabel)).toEqual(['Christmas', 'Christmas (Mom)'])
  })
  it('still returns every list when names cannot be read', async () => {
    getUserById.mockRejectedValue(new Error('unavailable'))
    expect((await lists()).lists).toHaveLength(4)
  })
})

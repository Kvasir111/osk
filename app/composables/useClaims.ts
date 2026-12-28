import type { WishItem } from '../../shared/types'
import type { ClaimData } from '../../shared/claims'

// Kept in memory only. A cached "available" could be out of date and cause a duplicate gift.
export function useClaims() {
  const { user, demo, api } = useAccount()
  const { lists, online } = useWishlists()
  const data = useState<ClaimData>('claim-data', () => ({ taken: [], mine: [] }))
  const owner = useState('claim-owner', () => '')
  const loaded = useState('claim-loaded', () => false)
  const failed = useState('claim-failed', () => false)
  const revision = useState('claim-revision', () => 0)
  const ready = computed(() => loaded.value && !failed.value && online.value && owner.value === user.value?.id)
  function reset(account = '') { owner.value = account; data.value = { taken: [], mine: [] }; loaded.value = false; failed.value = false; revision.value++ }
  async function load() {
    const account = user.value?.id || ''
    if (owner.value !== account) reset(account)
    if (demo || !account || !navigator.onLine) return
    const started = ++revision.value
    const current = () => user.value?.id === account && owner.value === account && revision.value === started
    try {
      const result = await api<ClaimData>('/api/claims', { accountId: account, timeout: 10000 })
      if (current()) { data.value = result; loaded.value = true; failed.value = false }
    } catch { if (current()) failed.value = true }
  }
  async function change(action: (account: string) => Promise<unknown>) {
    const account = user.value?.id
    if (demo || !account) throw new Error('Sign in to claim gifts.')
    if (!navigator.onLine) throw new Error('Reconnect to change what you’re getting.')
    // Reload even after a failure: a refused claim usually means someone else was first.
    try { await action(account) } finally { await load() }
  }
  const claim = (itemId: string) => change(accountId => api(`/api/items/${itemId}/claim`, { method: 'POST', accountId }))
  const release = (id: string) => change(accountId => api(`/api/claims/${id}`, { method: 'DELETE', accountId }))
  const setBought = (id: string, bought: boolean) => change(accountId => api(`/api/claims/${id}`, { method: 'PATCH', body: { bought }, accountId }))
  // The database enforces this too. Owners only take part in lists they manage for someone else.
  function givingList(listId: string) {
    const list = lists.value.find(l => l.id === listId)
    return !demo && !!list && !list.pending_sync && (list.owner_id !== user.value?.id || !!list.managed_for)
  }
  const mineFor = (itemId: string) => data.value.mine.find(c => c.item_id === itemId)
  function stateFor(item: WishItem): 'mine' | 'bought' | 'taken' | 'open' | undefined {
    if (!ready.value || !givingList(item.list_id)) return
    const mine = mineFor(item.id)
    if (mine) return mine.bought ? 'bought' : 'mine'
    if (data.value.taken.includes(item.id)) return 'taken'
    return !item.pending_sync && (!item.status || item.status === 'active') ? 'open' : undefined
  }
  return { data, ready, failed, loaded, load, claim, release, setBought, givingList, mineFor, stateFor }
}

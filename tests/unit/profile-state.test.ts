import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref, type Ref } from 'vue'
import { useProfile } from '../../app/composables/useProfile'
import type { Profile } from '../../shared/profile'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
const alice: Profile = { display_name: 'Alice', email: 'alice@example.com', avatar_url: null }
const bob: Profile = { display_name: 'Bob', email: 'bob@example.com', avatar_url: null }
const user = ref<{ id: string; email: string } | null>(null)
const api = vi.fn()
const states = new Map<string, Ref>()
beforeEach(() => {
  states.clear(); api.mockReset(); user.value = { id: 'alice', email: alice.email }
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!states.has(key)) states.set(key, ref(init()))
    return states.get(key)
  })
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useAccount', () => ({ user, demo: false, api }))
  vi.stubGlobal('navigator', { onLine: true })
})
afterEach(() => vi.unstubAllGlobals())

describe('account-scoped profile state', () => {
  it('discards a delayed response from the previous account and loads the new account despite the cache TTL', async () => {
    const pending = deferred<Profile>()
    api.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(bob)
    const profile = useProfile(), first = profile.loadProfile()
    user.value = { id: 'bob', email: bob.email }
    await profile.loadProfile()
    pending.resolve(alice); await first
    expect(profile.profile.value).toEqual(bob)
    expect(api).toHaveBeenNthCalledWith(1, '/api/profile', { accountId: 'alice' })
    expect(api).toHaveBeenNthCalledWith(2, '/api/profile', { accountId: 'bob' })
    user.value = { id: 'alice', email: alice.email }
    api.mockResolvedValueOnce(alice)
    await profile.loadProfile()
    expect(profile.profile.value).toEqual(alice)
    expect(api).toHaveBeenCalledTimes(3)
  })
  it('does not let an earlier read overwrite a later profile edit', async () => {
    const pending = deferred<Profile>(), updated = { ...alice, display_name: 'A new name' }
    api.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(updated)
    const profile = useProfile(), first = profile.loadProfile()
    await profile.saveName(updated.display_name)
    pending.resolve(alice); await first
    expect(profile.profile.value).toEqual(updated)
    expect(api).toHaveBeenLastCalledWith('/api/profile', { method: 'PATCH', body: {display_name: updated.display_name}, accountId: 'alice' })
  })
  it('keeps an edit when a read started during that edit returns an older snapshot', async () => {
    const write = deferred<Profile>(), read = deferred<Profile>(), updated = { ...alice, display_name: 'Updated' }
    api.mockReturnValueOnce(write.promise).mockReturnValueOnce(read.promise)
    const profile = useProfile(), saving = profile.saveName(updated.display_name), loading = profile.loadProfile(true)
    write.resolve(updated); await saving
    read.resolve(alice); await loading
    expect(profile.profile.value).toEqual(updated)
  })
  it('does not apply a delayed avatar update after switching accounts', async () => {
    const pending = deferred<Profile>()
    api.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(bob)
    const profile = useProfile(), first = profile.removeAvatar()
    user.value = { id: 'bob', email: bob.email }
    await profile.loadProfile()
    pending.resolve(alice); await first
    expect(profile.profile.value).toEqual(bob)
  })
  it('does not restore a response invalidated by signing out, even when the same account signs back in', async () => {
    const pending = deferred<Profile>()
    api.mockReturnValueOnce(pending.promise)
    const profile = useProfile(), first = profile.loadProfile()
    states.get('profile-revision')!.value++
    pending.resolve(alice); await first
    expect(profile.profile.value).toBeNull()
    user.value = null
    await expect(profile.saveName('No account')).rejects.toThrow('Sign in')
    expect(api).toHaveBeenCalledTimes(1)
  })
})

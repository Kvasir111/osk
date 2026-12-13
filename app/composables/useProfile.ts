import { AVATAR_MAX_BYTES, profileSchema, type Profile } from '../../shared/profile'

export function useProfile() {
  const { api, demo, user } = useAccount()
  const profile = useState<Profile | null>('account-profile', () => null)
  const loadedAt = useState('profile-loaded-at', () => 0)
  const displayName = computed(() => profile.value?.display_name || user.value?.email?.split('@')[0] || 'Your space')
  const avatarUrl = computed(() => profile.value?.avatar_url || null)

  const owner = useState('profile-owner', () => '')
  const revision = useState('profile-revision', () => 0)
  const loadRequest = useState('profile-load-request', () => 0)
  function account() { return demo ? 'demo' : user.value?.id || '' }
  function prepare(required = false) {
    const id = account()
    if (required && !id) throw new Error('Sign in before changing your profile.')
    if (owner.value !== id) {
      owner.value = id; profile.value = null; loadedAt.value = 0; revision.value++
    }
    return id
  }
  function apply(next: Profile, id: string, started: number, edited = false) {
    if (account() !== id || owner.value !== id || revision.value !== started) return
    // Also invalidate reads started while this edit was in flight.
    if (edited) revision.value++
    profile.value = next; loadedAt.value = Date.now()
  }
  async function loadProfile(force = false) {
    const id = prepare()
    if (!id || (!force && profile.value && Date.now() - loadedAt.value < 45 * 60000)) return
    const started = revision.value, request = ++loadRequest.value
    let next: Profile
    if (demo) {
      try {
        const saved = JSON.parse(localStorage.getItem('osk-demo-profile-v1') || 'null')
        next = saved && typeof saved.display_name === 'string' ? saved : { display_name: '', avatar_url: null, email: '' }
      } catch { next = { display_name: '', avatar_url: null, email: '' } }
    } else if (!navigator.onLine) {
      next = { display_name: user.value?.user_metadata?.display_name || '', avatar_url: null, email: user.value?.email || '' }
    } else next = await api<Profile>('/api/profile', { accountId: id })
    if (request === loadRequest.value) apply(next, id, started)
  }
  function persistDemo(next: Profile) {
    localStorage.setItem('osk-demo-profile-v1', JSON.stringify(next))
    profile.value = next
  }
  async function saveName(name: string) {
    const input = profileSchema.parse({ display_name: name })
    if (demo) persistDemo({ ...profile.value!, ...input })
    else {
      const id = prepare(true), started = ++revision.value
      apply(await api<Profile>('/api/profile', { method: 'PATCH', body: input, accountId: id }), id, started, true)
    }
  }
  async function uploadAvatar(file: File) {
    if (file.size > AVATAR_MAX_BYTES) throw new Error('Choose a picture smaller than 3 MB.')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPG, PNG, or WebP picture.')
    if (demo) {
      const bitmap = await createImageBitmap(file)
      try {
        if (bitmap.width * bitmap.height > 20_000_000) throw new Error('Choose a picture up to 20 megapixels.')
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 512
        const context = canvas.getContext('2d')!
        const side = Math.min(bitmap.width, bitmap.height)
        context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 512, 512)
        persistDemo({ ...profile.value!, avatar_url: canvas.toDataURL('image/webp', 0.82) })
      } finally { bitmap.close() }
    } else {
      const body = new FormData()
      body.append('avatar', file)
      const id = prepare(true), started = ++revision.value
      apply(await api<Profile>('/api/profile/avatar', { method: 'POST', body, accountId: id }), id, started, true)
    }
  }
  async function removeAvatar() {
    if (demo) persistDemo({ ...profile.value!, avatar_url: null })
    else {
      const id = prepare(true), started = ++revision.value
      apply(await api<Profile>('/api/profile/avatar', { method: 'DELETE', accountId: id }), id, started, true)
    }
  }
  return { profile, displayName, avatarUrl, loadProfile, saveName, uploadAvatar, removeAvatar }
}

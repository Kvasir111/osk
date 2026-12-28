<script setup lang="ts">
import { claimChanged, type MyClaim } from '../../shared/claims'
const { user, demo } = useAccount()
const store = useWishlists()
const claims = useClaims()
const loading = ref(true)
const busy = ref(false)
const error = ref('')
useHead({ title: 'My gifts · Ósk', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })
const people = computed(() => {
  const groups = new Map<string, MyClaim[]>()
  for (const claim of claims.data.value.mine) groups.set(claim.recipient, [...(groups.get(claim.recipient) || []), claim])
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([name, gifts]) => ({ name, gifts: [...gifts].sort((a, b) => Number(a.bought) - Number(b.bought) || a.created_at.localeCompare(b.created_at)) }))
})
const itemFor = (claim: MyClaim) => store.items.value.find(i => i.id === claim.item_id)
async function load() {
  error.value = ''
  try { await Promise.all([store.load(), claims.load()]) } catch (e: any) { error.value = e.data?.statusMessage || e.message || 'Your gifts could not load.' }
}
async function run(action: () => Promise<unknown>) {
  busy.value = true; error.value = ''
  try { await action() } catch (e: any) { error.value = e.data?.statusMessage || e.message || 'That didn’t save. Please try again.' }
  finally { busy.value = false }
}
function openList(claim: MyClaim) { store.activeId.value = itemFor(claim)!.list_id; navigateTo('/') }
onMounted(async () => {
  if (!demo && !user.value) { await navigateTo('/login?next=/gifts'); return }
  await load(); loading.value = false
})
watch(() => user.value?.id, value => { if (!demo && !value) navigateTo('/login') })
watch(store.online, value => { if (value) void claims.load() })
</script>
<template>
  <main class="feature-page"><OskBrand /><NuxtLink to="/" class="feature-back">← Back to wishes</NuxtLink>
    <header class="feature-header"><h1>My gifts</h1><p>What you’re getting for your people. Only you can see this page.</p></header>
    <p v-if="error" class="error-message" role="alert">{{ error }}</p>
    <p v-if="demo" class="note-box">Preview. Gift plans begin once accounts are connected and someone shares a list with you.</p>
    <p v-else-if="loading" role="status">Loading your gifts…</p>
    <p v-else-if="!claims.ready.value" class="note-box" role="status">{{ claims.failed.value ? 'Your gifts could not load.' : 'Reconnect to see your gifts. They aren’t kept on this device.' }} <button v-if="claims.failed.value" class="text-button" @click="load">Try again</button></p>
    <p v-else-if="!people.length" class="empty-inline">Nothing yet. Open a wish on someone’s list and choose “I’m getting this”.</p>
    <template v-else>
      <section v-for="person in people" :key="person.name" class="feature-panel gift-person" :aria-label="`Gifts for ${person.name}`"><h2>For {{ person.name }}</h2>
        <article v-for="gift in person.gifts" :key="gift.id" class="gift-row">
          <div><strong>{{ gift.name }}</strong><p v-if="gift.variant" class="field-note">{{ gift.variant }}</p>
            <p v-if="!gift.item_id" class="note-box">This wish is no longer on a list you can see. It may have been removed or moved.</p>
            <p v-else-if="claimChanged(gift, itemFor(gift))" class="note-box">This wish changed since you chose it. It’s now: {{ itemFor(gift)!.name }}{{ itemFor(gift)!.variant ? ` · ${itemFor(gift)!.variant}` : '' }}</p></div>
          <span class="mini-badge">{{ gift.bought ? 'Bought' : 'To buy' }}</span>
          <div class="archive-actions"><button class="secondary-button" :disabled="busy" :aria-label="`${gift.bought ? 'Mark as not bought' : 'Mark as bought'}: ${gift.name}`" @click="run(() => claims.setBought(gift.id, !gift.bought))">{{ gift.bought ? 'Not bought yet' : 'Mark as bought' }}</button><button v-if="itemFor(gift)" class="text-button" @click="openList(gift)">Open list</button><button class="text-button" :disabled="busy" :aria-label="`Remove ${gift.name} from my gifts`" @click="run(() => claims.release(gift.id))">{{ gift.item_id ? 'I’m not getting this' : 'Remove' }}</button></div>
        </article>
      </section>
    </template>
  </main>
</template>

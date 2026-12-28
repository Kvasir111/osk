<script setup lang="ts">
import type { WishList } from '../../shared/types'
const { user, demo, signOut } = useAccount()
const { profile, displayName, avatarUrl, loadProfile } = useProfile()
const { lists, items, activeId, loaded } = useWishlists()
const tracking = usePriceTracking()
const route = useRoute()
const newListRequested = useState('new-list-requested', () => false)
const menuOpen = ref(false)
const sidebar = ref<HTMLElement>()
const toggle = ref<HTMLButtonElement>()
const home = computed(() => route.path === '/')
const groups = computed(() => {
  const mine: WishList[] = [], managed: WishList[] = [], shared: WishList[] = []
  for (const list of lists.value) (!demo && list.owner_id !== user.value?.id ? shared : list.managed_for ? managed : mine).push(list)
  return [{ title: 'My lists', lists: mine }, { title: 'Lists I manage', lists: managed }, { title: 'Shared with me', lists: shared }].filter(group => group.lists.length)
})
const owner = (list: WishList) => list.managed_for ? `For ${list.managed_for}` : list.owner_name || (!demo && list.owner_id !== user.value?.id ? 'Someone you know' : '')
const count = (id: string) => items.value.filter(i => i.list_id === id && (!i.status || i.status === 'active')).length
const icon = (list: WishList) => list.occasion === 'everyday' ? 'heart' : 'gift'

async function openMenu() {
  menuOpen.value = true
  await nextTick()
  sidebar.value?.querySelector<HTMLElement>('.sidebar-close')?.focus()
}
async function closeMenu(refocus = true) {
  if (!menuOpen.value) return
  menuOpen.value = false
  await nextTick()
  if (refocus) toggle.value?.focus()
}
function openList(id: string) { activeId.value = id; void closeMenu(false); if (!home.value) void navigateTo('/') }
function newList() { newListRequested.value = true; void closeMenu(false); if (!home.value) void navigateTo('/') }
let wide: MediaQueryList | undefined
const onWide = () => { menuOpen.value = false }
onMounted(() => {
  wide = matchMedia('(min-width: 721px)'); wide.addEventListener('change', onWide)
  loadProfile().catch(() => { /* Navigation still works without a name or picture. */ })
})
onBeforeUnmount(() => wide?.removeEventListener('change', onWide))
</script>
<template>
  <div class="app-shell">
    <aside id="app-menu" ref="sidebar" class="sidebar" :class="{ 'mobile-open': menuOpen }" @keydown.esc="closeMenu()">
      <div class="sidebar-heading"><OskBrand /><button type="button" class="icon-button sidebar-close" aria-label="Close menu" @click="closeMenu()"><WishIcon name="close" /></button></div>
      <p class="sidebar-tagline">Considered things. Shared wishes.</p>
      <nav class="sidebar-lists" aria-label="Wishlists">
        <section v-for="group in groups" :key="group.title" :aria-label="group.title">
          <h2 class="nav-section-title">{{ group.title }}</h2>
          <button v-for="list in group.lists" :key="list.id" type="button" class="list-nav" :class="{ active: home && activeId === list.id }" :aria-current="home && activeId === list.id ? 'page' : undefined" @click="openList(list.id)"><WishIcon :name="icon(list)" :size="18" /><span class="list-nav-name">{{ list.name }}<small v-if="owner(list)">{{ owner(list) }}</small></span><span class="list-count">{{ count(list.id) }}</span></button>
        </section>
        <button v-if="loaded" type="button" class="new-list-button" @click="newList"><WishIcon name="plus" :size="17" />Make a new list</button>
      </nav>
      <nav class="sidebar-links" aria-label="Main">
        <NuxtLink v-if="!home" to="/" class="new-list-button"><WishIcon name="heart" :size="17" />Wishes</NuxtLink>
        <NuxtLink to="/gifts" class="new-list-button"><WishIcon name="gift" :size="17" />My gifts</NuxtLink>
        <NuxtLink to="/family" class="new-list-button"><WishIcon name="user" :size="17" />Family hub</NuxtLink>
        <NuxtLink to="/capture" class="new-list-button"><WishIcon name="link" :size="17" />Add from a link or photo</NuxtLink>
        <NuxtLink to="/tracking" class="new-list-button"><WishIcon name="trend" :size="17" />Tracking &amp; alerts<span v-if="tracking.unread.value" class="list-count">{{ tracking.unread.value }}<span class="sr-only"> unread</span></span></NuxtLink>
        <NuxtLink v-if="profile?.can_invite" to="/invitations" class="new-list-button"><WishIcon name="mail" :size="17" />Invite people</NuxtLink>
      </nav>
      <div class="sidebar-bottom">
        <PwaInstall />
        <ThemeToggle />
        <div class="account-row"><NuxtLink to="/profile" class="account-profile-link" aria-label="Edit your profile"><UserAvatar :name="displayName" :src="avatarUrl" /><div><strong>{{ displayName }}</strong><span>Edit profile{{ demo ? ' · demo' : '' }}</span></div></NuxtLink><button v-if="!demo" type="button" class="icon-button" aria-label="Sign out" @click="signOut"><WishIcon name="logout" :size="18" /></button></div>
      </div>
    </aside>
    <button v-if="menuOpen" type="button" class="mobile-overlay" tabindex="-1" aria-label="Dismiss menu" @click="closeMenu()"></button>
    <div class="main-content" :inert="menuOpen">
      <header class="topbar">
        <button ref="toggle" type="button" class="icon-button mobile-toggle" aria-label="Open menu" :aria-expanded="menuOpen" aria-controls="app-menu" @click="openMenu"><WishIcon name="menu" /></button>
        <OskBrand />
        <NuxtLink v-if="tracking.unread.value" to="/tracking?tab=alerts" class="topbar-alerts" aria-label="Open price alerts"><WishIcon name="trend" :size="17" />{{ tracking.unread.value }} {{ tracking.unread.value === 1 ? 'price alert' : 'price alerts' }}</NuxtLink>
      </header>
      <slot />
    </div>
  </div>
</template>

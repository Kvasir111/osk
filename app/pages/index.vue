<script setup lang="ts">
import type { ProductDraft, WishItem, PriceCheckDetails } from '../../shared/types'
import { filterWishes } from '../../shared/wishes'
import { savings, bestOffer } from '../../shared/pricing'
const { user, demo, api, signOut } = useAccount()
const { displayName, avatarUrl, loadProfile } = useProfile()
const store = useWishlists()
const priceTracking = usePriceTracking()
const claims = useClaims()
const availableOnly = ref(false)
const { lists, items, active, activeId, activeItems, canEdit, isOwner, loaded } = store
const modal = ref<'list' | 'edit-list' | 'manual' | 'edit-item' | 'quick' | 'transfer' | 'repair' | 'detail' | 'search' | 'share' | null>(null)
const selected = ref<WishItem>()
const busy = ref(false)
const loading = ref(true)
const error = ref('')
const toast = ref('')
const search = ref('')
const showFilters = ref(false)
const extraFilterCount = computed(() => Number(listScope.value !== 'current') + Number(statusFilter.value !== 'active') + Number(!!priorityFilter.value) + Number(!!minPrice.value) + Number(!!maxPrice.value) + Number(!['All wishes','On sale'].includes(filter.value)))
function resetFilters() { listScope.value='current'; filter.value='All wishes'; statusFilter.value='active'; priorityFilter.value=''; minPrice.value=''; maxPrice.value='' }
const captureSeed = ref<string>()
const captureName = ref<string>()
function manualFromSearch(url?: string, name?: string) { captureSeed.value = url; captureName.value = name; error.value = ''; modal.value = 'manual' }
const filter = ref('All wishes')
const sort = ref('recent')
const savedQuery = ref('')
const listScope = ref('current')
const statusFilter = ref('active')
const priorityFilter = ref('')
const minPrice = ref('')
const maxPrice = ref('')
const selecting = ref(false)
const selectedIds = ref<string[]>([])
const transferMode = ref<'move'|'copy'>('copy')
const transferIds = ref<string[]>([])
const sourceItems = computed(() => listScope.value === 'current' ? activeItems.value : items.value.filter(i => listScope.value === 'all' || i.list_id === listScope.value))
const selectedEditable = computed(() => !!selected.value && store.editableList(selected.value.list_id))
const editableLists = computed(() => lists.value.filter(l => store.editableList(l.id)))
const canMoveSelection = computed(() => selectedIds.value.length > 0 && selectedIds.value.every(id => store.editableList(items.value.find(i => i.id === id)?.list_id || '')))
function toggleSelection(id:string) {
  if (selectedIds.value.includes(id)) selectedIds.value = selectedIds.value.filter(value => value !== id)
  else if (selectedIds.value.length < 50) selectedIds.value.push(id)
  else notify('Move or copy up to 50 wishes at a time.')
}
function openTransfer(mode:'move'|'copy', ids = selectedIds.value) { transferMode.value=mode;transferIds.value=[...ids];modal.value='transfer' }
function transfer(entries:{id:string;copy_id:string}[], target:string, mode:'move'|'copy') { run(async()=>{
  await store.transferItems(entries,target,mode)
  selectedIds.value=[];selecting.value=false;modal.value=null
  notify(mode==='move'?'Wishes moved. Their price history comes with them.':'Wishes copied to your list.')
}) }
function changeStatus(status: 'active'|'received'|'archived') { run(async()=>{
  await store.updateDetails(selected.value!.id,{status})
  modal.value=null; notify(status==='active'?'Wish restored.':status==='received'?'Marked as received. Find it under Received.':'Wish archived. Find it under Archived.')
}) }
watch([savedQuery,listScope,filter,statusFilter,priorityFilter,minPrice,maxPrice],()=>{selectedIds.value=[]})
const listForm = reactive({ name: '', description: '', occasion: 'everyday' as 'everyday' | 'christmas' | 'birthday' | 'other', managed: false, managed_for: '' })
const confirmDelete = ref(false)
const refreshing = ref<string[]>([])
const mobileMenu = ref(false)
const showsClaims = computed(() => claims.ready.value && sourceItems.value.some(i => claims.givingList(i.list_id)))
const tabs = computed(() => ['All wishes', 'On sale', ...[...new Set(sourceItems.value.map(i=>i.category).filter(category=>category && !['All wishes','On sale'].includes(category)))].sort()])
const filtered = computed(() => {
  const result = filterWishes(items.value,{query:savedQuery.value,listId:listScope.value==='current'?activeId.value:listScope.value==='all'?'':listScope.value,category:['All wishes','On sale'].includes(filter.value)?'':filter.value,status:statusFilter.value,min:minPrice.value,max:maxPrice.value,priority:priorityFilter.value}).filter(i => filter.value !== 'On sale' || savings(i)).filter(i => !showsClaims.value || !availableOnly.value || claims.stateFor(i) === 'open')
  return [...result].sort((a, b) => sort.value === 'priority' ? Number(b.priority==='really_want')-Number(a.priority==='really_want') || b.created_at.localeCompare(a.created_at) : sort.value === 'price' ? (bestOffer(a.offers)?.price_cents ?? Infinity) - (bestOffer(b.offers)?.price_cents ?? Infinity)
    : sort.value === 'savings' ? (savings(b)?.cents || 0) - (savings(a)?.cents || 0) : b.created_at.localeCompare(a.created_at))
})
let toastTimer: ReturnType<typeof setTimeout>
function notify(message: string) { toast.value = message; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast.value = '' }, 4500) }
onBeforeUnmount(() => clearTimeout(toastTimer))
// Claims change while a list sits open, so check again on return and before showing a wish.
function refreshClaims() { if (document.visibilityState === 'visible') void claims.load() }
onMounted(() => document.addEventListener('visibilitychange', refreshClaims))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', refreshClaims))
watch(store.online, value => { if (value) void claims.load() })
async function run(fn: () => Promise<void>) {
  busy.value = true; error.value = ''
  try { await fn() } catch (e: any) { error.value = e.data?.statusMessage || e.message || 'Something went wrong. Please try again.' }
  finally { busy.value = false }
}
onMounted(async () => {
  if (!demo && !user.value) { await navigateTo('/login'); return }
  await run(async () => { await Promise.all([store.load(), claims.load()]) }); loading.value = false
  try { await loadProfile() } catch { /* Keep the account link usable if profile loading fails. */ }
})
watch(user, value => { if (!demo && !value) navigateTo('/login') })
watch(activeId, () => { availableOnly.value = false; filter.value = 'All wishes'; mobileMenu.value = false;selectedIds.value=[] })
function openList(editing = false) {
  Object.assign(listForm, editing && active.value ? active.value : { name: '', description: '', occasion: 'everyday' }, { managed: false, managed_for: '' })
  confirmDelete.value = false; modal.value = editing ? 'edit-list' : 'list'
}
function saveList() { run(async () => {
  const input = { name: listForm.name, description: listForm.description, occasion: listForm.occasion }
  if (modal.value === 'edit-list') await store.updateList(input); else await store.createList({ ...input, ...(listForm.managed ? { managed_for: listForm.managed_for.trim() } : {}) })
  modal.value = null; notify('Your list is ready.')
}) }
function saveItem(product: ProductDraft, checkedAt: string | null = null, details?: PriceCheckDetails, searchId?: string) { run(async () => {
  await store.saveItem(product, checkedAt, modal.value === 'edit-item' || modal.value === 'quick' || modal.value === 'repair' ? selected.value?.id : undefined, details, searchId)
  modal.value = null; notify(store.pending.value.length ? 'Saved on this device. Waiting to sync.' : 'A good wish, saved.')
}) }
function quickEdit(item:WishItem) {selected.value=item;modal.value='quick'}
function openItem(item: WishItem) { selected.value = item; modal.value = 'detail'; if (claims.givingList(item.list_id)) void claims.load() }
async function refresh(id: string) {
  if (refreshing.value.includes(id)) return
  refreshing.value.push(id); error.value = ''
  try {
    const result = await api<{ status: string }>(`/api/items/${id}/refresh`, { method: 'POST' })
    await store.load()
    if (selected.value?.id === id) selected.value = store.items.value.find(i => i.id === id)
    notify(result.status === 'background' ? 'Store price check started in the background. Reload in a few minutes to see the result.' : result.status === 'failed' ? 'Price check failed. Open the item for details; previous prices kept.' : result.status === 'skipped' ? 'This item was checked recently. Try again in a few minutes.' : 'Prices refreshed.')
  } catch (e: any) { error.value = e.data?.statusMessage || 'The price check could not finish.' }
  finally { refreshing.value = refreshing.value.filter(item => item !== id) }
}
function removeItem() { run(async () => { await store.deleteItem(selected.value!.id); modal.value = null; notify('Item removed.') }) }
function removeList() { run(async () => { await store.deleteList(); modal.value = null; notify('List removed.') }) }
function openSearch() { if (active.value && canEdit.value) modal.value = 'search' }
const occasionIcon = (occasion: string) => occasion === 'everyday' ? 'heart' : 'gift'
</script>
<template>
  <div class="app-shell">
    <aside class="sidebar" :class="{ 'mobile-open': mobileMenu }">
      <OskBrand />
      <p class="sidebar-tagline">Considered things. Shared wishes.</p>
      <div class="sidebar-divider"></div>
      <div class="nav-section-title">YOUR COLLECTION</div>
      <nav aria-label="Wishlists"><button v-for="list in lists" :key="list.id" class="list-nav" :class="{ active: activeId === list.id }" @click="activeId = list.id"><WishIcon :name="occasionIcon(list.occasion)" :size="18" /><span>{{ list.name }}</span><span class="list-count">{{ items.filter(i => i.list_id === list.id && (!i.status || i.status === 'active')).length }}</span></button></nav>
      <button v-if="lists.length" class="new-list-button" @click="openList()"><WishIcon name="plus" :size="17" />Make a new list</button>
      <NuxtLink to="/tracking" class="new-list-button"><WishIcon name="trend" :size="17" />Tracking &amp; alerts<span v-if="priceTracking.unread.value" class="list-count">{{ priceTracking.unread.value }}</span></NuxtLink>
      <NuxtLink to="/family" class="new-list-button"><WishIcon name="user" :size="17" />Family hub</NuxtLink>
      <NuxtLink to="/gifts" class="new-list-button"><WishIcon name="gift" :size="17" />My gifts</NuxtLink>
      <NuxtLink to="/invitations" class="new-list-button"><WishIcon name="plus" :size="17" />Invite people</NuxtLink>
      <NuxtLink to="/capture" class="new-list-button"><WishIcon name="link" :size="17" />Quick capture</NuxtLink>
      <PwaInstall />
      <div class="sidebar-bottom">
        <div class="account-row"><NuxtLink to="/profile" class="account-profile-link" aria-label="Edit your profile"><UserAvatar :name="displayName" :src="avatarUrl" /><div><strong>{{ displayName }}</strong><span>Edit profile{{ demo ? ' · demo' : '' }}</span></div></NuxtLink><button v-if="!demo" class="icon-button" aria-label="Sign out" @click="signOut"><WishIcon name="logout" :size="17" /></button><WishIcon v-else name="heart" :size="16" /></div>
      </div>
    </aside>
    <button v-if="mobileMenu" class="mobile-overlay" aria-label="Close menu" @click="mobileMenu = false"></button>
    <main class="main-content">
      <header class="topbar"><div><button class="icon-button mobile-toggle" aria-label="Open wishlist menu" @click="mobileMenu = !mobileMenu"><WishIcon name="menu" /></button><span class="topbar-label">ÓSK · YOUR COLLECTION</span></div></header>
      <div v-if="demo" class="demo-banner"><span><strong>Preview.</strong> Sample prices, local lists. Nothing here is being tracked yet.</span><NuxtLink to="/login">About setup <WishIcon name="arrow" :size="14" /></NuxtLink></div>
      <div class="page-content">
        <div v-if="error" class="error-message page-error" role="alert">{{ error }}<button class="icon-button" aria-label="Dismiss error" @click="error = ''"><WishIcon name="close" :size="15" /></button></div>
        <div v-if="loading" class="page-loading" role="status"><WishIcon name="refresh" class="spinning" /> Gathering your wishes…</div>
        <template v-else>
          <section class="list-section">
            <div class="list-heading"><div><div class="eyebrow">{{ active ? (active.managed_for ? `FOR ${active.managed_for.toLocaleUpperCase()}` : isOwner ? 'YOUR WISHLIST' : 'SHARED WITH YOU') : 'ROOM FOR SOMETHING GOOD' }}</div><h1>{{ active?.name || 'Your wishes' }}<button v-if="active && isOwner" class="icon-button" aria-label="Edit list" @click="openList(true)"><WishIcon name="edit" :size="16" /></button></h1><p v-if="active?.description || !active">{{ active?.description || (!active ? 'Create a list, then add something you’d love.' : '') }}</p></div><div class="list-actions"><button v-if="active && isOwner" class="secondary-button" @click="modal = 'share'"><WishIcon name="share" :size="16" />Share list</button><button v-if="active && canEdit" class="primary-button" @click="manualFromSearch()"><WishIcon name="plus" :size="17" />Add a wish</button><button v-if="!active" class="primary-button" @click="openList()"><WishIcon name="plus" :size="17" />Create a list</button></div></div>
            <div v-if="active" class="wish-toolbar">
              <label class="wish-query">Search your saved wishes<input v-model="savedQuery" type="search" placeholder="Name, size, notes, or store…" /></label>
              <button class="secondary-button filter-toggle" :aria-expanded="showFilters" aria-controls="wish-filters" @click="showFilters=!showFilters">Filters<span v-if="extraFilterCount" class="mini-badge">{{ extraFilterCount }}</span><WishIcon name="down" :size="15" /></button>
            </div>
            <div v-if="active" v-show="showFilters" id="wish-filters" class="saved-wish-tools filter-panel">
              <label>Search in<select v-model="listScope"><option value="current">This list</option><option value="all">All my lists</option><option v-for="list in lists" :key="list.id" :value="list.id">{{ list.name }}</option></select></label>
              <label>Category<select :value="['All wishes','On sale'].includes(filter) ? '' : filter" @change="filter=($event.target as HTMLSelectElement).value || 'All wishes'"><option value="">All categories</option><option v-for="tab in tabs.filter(t => !['All wishes','On sale'].includes(t))" :key="tab">{{ tab }}</option></select></label>
              <label>Wish status<select v-model="statusFilter"><option value="active">Active wishes</option><option value="received">Received</option><option value="archived">Archived</option><option value="all">All statuses</option></select></label>
              <label class="priority-filter">Priority<select v-model="priorityFilter"><option value="">Any priority</option><option value="really_want">Really want</option><option value="idea">Just an idea</option></select></label>
              <div class="form-row"><label>Min price (USD)<input v-model="minPrice" type="number" min="0" step="0.01" placeholder="Any" /></label><label>Max price (USD)<input v-model="maxPrice" type="number" min="0" step="0.01" placeholder="Any" /></label></div>

              <button class="text-button" @click="resetFilters">Reset filters</button>
            </div>
            <div v-if="active" class="filter-row"><div class="filter-tabs" role="group" aria-label="Filter wishes"><button v-for="tab in ['All wishes', 'On sale']" :key="tab" :class="{ selected: filter === tab }" :aria-pressed="filter === tab" @click="filter = tab">{{ tab }}<span v-if="tab === 'All wishes'">{{ sourceItems.filter(i => !i.status || i.status==='active').length }}</span><span v-if="tab === 'On sale'" class="sale-dot"></span></button><button v-if="showsClaims" :class="{ selected: availableOnly }" :aria-pressed="availableOnly" @click="availableOnly = !availableOnly">Still available</button></div><label class="sort-label">Sort by<select v-model="sort" aria-label="Sort wishes"><option value="recent">Recently added</option><option value="price">Lowest price</option><option value="savings">Biggest savings</option><option value="priority">Most wanted</option></select></label><button v-if="editableLists.length" class="text-button" :aria-pressed="selecting" @click="selecting=!selecting;selectedIds=[]">{{ selecting ? 'Cancel selection' : 'Select wishes' }}</button></div>
            <div v-if="active && editableLists.length && selecting" class="bulk-actions"><template v-if="selecting"><span>{{ selectedIds.length }} selected · up to 50</span><button class="text-button" :disabled="!filtered.length" @click="selectedIds=filtered.slice(0,50).map(i=>i.id)">Select shown</button><button class="secondary-button" :disabled="!selectedIds.length || busy || (!demo && !store.online.value)" @click="openTransfer('copy')">Copy to list</button><button class="secondary-button" :disabled="!canMoveSelection || busy || (!demo && !store.online.value)" @click="openTransfer('move')">Move to list</button></template></div>
            <p v-if="active" class="field-note" aria-live="polite">{{ filtered.length }} {{ filtered.length===1?'wish':'wishes' }} shown{{ minPrice || maxPrice ? ' · wishes without prices are excluded from price filters' : '' }}</p>
            <p v-if="active && claims.failed.value && claims.givingList(active.id)" class="note-box" role="status">Couldn’t check which gifts are already taken. <button class="text-button" @click="claims.load">Try again</button></p>
            <div v-if="filtered.length" class="product-grid"><ProductCard v-for="item in filtered" :key="item.id" :item="item" :demo="demo" :editable="store.editableList(item.list_id)" :claim="claims.stateFor(item)" :selectable="selecting" :selected="selectedIds.includes(item.id)" :list-name="listScope!=='current'?lists.find(l=>l.id===item.list_id)?.name:undefined" :refreshing="refreshing.includes(item.id)" @select="toggleSelection" @quick="quickEdit" @open="openItem" @refresh="refresh" /></div>
            <div v-else class="empty-state"><span class="empty-icon"><WishIcon name="gift" :size="32" /></span><h3>{{ !active ? 'A home for your wishes.' : sourceItems.length ? 'No matching wishes' : 'Your list is ready' }}</h3><p>{{ !active ? 'Keep ideas together and share them with your people.' : sourceItems.length ? 'Try another search or adjust your filters.' : 'Use Add a wish to save your first item.' }}</p><button v-if="active && (extraFilterCount || filter !== 'All wishes' || savedQuery || availableOnly)" class="text-button" @click="resetFilters();savedQuery='';availableOnly=false">Clear search &amp; filters</button></div>
          </section>
          <footer class="page-footer"><span><WishIcon name="clock" :size="14" />{{ demo ? 'Daily checks begin after setup.' : 'Prices checked daily · 12:00 UTC' }}</span></footer>
        </template>
      </div>
    </main>
    <WishModal v-if="modal === 'list' || modal === 'edit-list'" :title="modal === 'list' ? 'New list' : 'Edit list'" @close="modal = null"><form class="form-stack" @submit.prevent="saveList"><label>List name<input v-model="listForm.name" required maxlength="100" placeholder="Christmas wishes, Birthday ideas…" /></label><label>Occasion<select v-model="listForm.occasion"><option value="everyday">Just because</option><option value="christmas">Christmas</option><option value="birthday">Birthday</option><option value="other">Another occasion</option></select></label><label>A little introduction<textarea v-model="listForm.description" maxlength="500" placeholder="A note for the people you’ll share this with." rows="3" /></label><template v-if="modal === 'list'"><label class="managed-choice"><input v-model="listForm.managed" type="checkbox" />This list is for someone else</label><template v-if="listForm.managed"><label>Who is it for?<input v-model="listForm.managed_for" required maxlength="100" placeholder="Your child’s name, for example" /></label><p class="field-note">You’ll see which gifts are taken, and can claim them too. This can’t be changed later, so nobody can use it to peek at their own gifts.</p></template></template><button class="primary-button full" :disabled="busy">{{ busy ? 'Saving…' : modal === 'list' ? 'Create my list' : 'Save changes' }}<WishIcon name="arrow" :size="17" /></button><button v-if="modal === 'edit-list'" type="button" class="text-button danger" :disabled="busy" @click="confirmDelete ? removeList() : confirmDelete = true">{{ confirmDelete ? 'Confirm: delete this list and its items' : 'Delete this list' }}</button><p v-if="error" class="error-message" role="alert">{{ error }}</p></form></WishModal>
    <WishModal v-if="modal === 'manual' || modal === 'edit-item' || modal === 'search'" :title="modal === 'edit-item' ? 'Edit item' : 'Add a wish'" wide @close="modal = null"><ItemEditor v-show="modal !== 'search'" :allow-preview="modal !== 'edit-item'" :preview-disabled="!demo && !store.online.value" @preview="search=$event;openSearch()" :item="modal === 'edit-item' ? selected : undefined" :busy="busy" :initial-url="captureSeed" :initial-name="captureName" @save="saveItem" /><ProductSearch v-if="modal === 'search'" :initial-query="search" :saving="busy" @approve="saveItem" @manual="manualFromSearch" /><p v-if="error" class="error-message" role="alert">{{ error }}</p></WishModal>
    <WishModal v-if="modal === 'detail' && selected" :title="selected.name" wide @close="modal = null"><ProductDetails :item="selected" :editable="selectedEditable" :owned="demo || lists.find(l => l.id === selected?.list_id)?.owner_id === user?.id" :demo="demo" @status="changeStatus" @transfer="openTransfer($event,[selected.id])" @edit="modal = 'edit-item'" @repair="modal = 'repair'" @remove="removeItem" /><p v-if="error" class="error-message" role="alert">{{ error }}</p></WishModal>
    <WishModal v-if="modal === 'quick' && selected && selectedEditable" :title="`Quick edit: ${selected.name}`" @close="modal=null"><QuickEdit :item="selected" :busy="busy" @save="saveItem" /><p v-if="error" class="error-message" role="alert">{{ error }}</p></WishModal>
    <WishModal v-if="modal === 'transfer'" :title="transferMode==='move'?'Move wishes to a list':'Copy wishes to a list'" @close="modal=null"><TransferWishes :ids="transferIds" :mode="transferMode" :lists="editableLists" :busy="busy" @save="transfer" /><p v-if="error" class="error-message" role="alert">{{ error }}</p></WishModal>
    <WishModal v-if="modal === 'repair' && selected && selectedEditable" title="Fix price tracking" wide @close="modal = null"><TrackingRepair :item="selected" :saving="busy" @save="saveItem" @manual="modal = 'edit-item'" /><p v-if="error" class="error-message" role="alert">{{ error }}</p></WishModal>

    <WishModal v-if="modal === 'share' && active" title="Share list" @close="modal = null"><ShareList :list="active" @updated="active.share_token = $event" /></WishModal>
    <div v-if="toast" class="toast" role="status"><WishIcon name="check" :size="18" />{{ toast }}</div>
  </div>
</template>

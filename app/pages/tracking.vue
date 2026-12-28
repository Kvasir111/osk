<script setup lang="ts">
import type { ProductDraft, WishItem } from '../../shared/types'
import {trackingHealth,needsAttention,healthLabels,trackingReason,type TrackingHealth} from '../../shared/tracking-health'
import {listLabel} from '../../shared/wishes'
import {bestOffer,money} from '../../shared/pricing'
const {user,demo,api}=useAccount()
const store=useWishlists()
const tracking=usePriceTracking()
const route=useRoute()
const tab=ref(route.query.tab==='alerts'?'alerts':'health')
watch(()=>route.query.tab,value=>{if(value==='alerts')tab.value='alerts'})
const loading=ref(true),error=ref(''),busy=ref(false),message=ref('')
const query=ref(''),listId=ref(''),health=ref('all')
const selectedIds=ref<string[]>([])
const selected=ref<WishItem>()
const modal=ref<'detail'|'edit'|'repair'|null>(null)
const now=ref(Date.now())
let clock:ReturnType<typeof setInterval>|undefined
const metrics=computed(()=>Object.fromEntries(Object.keys(healthLabels).map(key=>[key,store.items.value.filter(i=>trackingHealth(i,now.value)===key).length])) as Record<TrackingHealth,number>)
const visible=computed(()=>store.items.value.filter(i=>(!listId.value || i.list_id===listId.value) && (health.value==='all' || trackingHealth(i,now.value)===health.value)
  && `${i.name} ${i.variant} ${trackingReason(i)}`.toLowerCase().includes(query.value.trim().toLowerCase())))
const filtering=computed(()=>!!query.value.trim()||!!listId.value||health.value!=='all')
// Wishes just retried stay where they are, so their result is easy to find.
const urgent=(item:WishItem)=>(needsAttention(trackingHealth(item,now.value))&&store.editableList(item.list_id))||!!results.value[item.id]
const groups=computed(()=>filtering.value?[{key:'all',items:visible.value}]:[{key:'attention',items:visible.value.filter(urgent)},{key:'rest',items:visible.value.filter(i=>!urgent(i))}].filter(group=>group.key!=='rest'||group.items.length))
const failing=computed(()=>visible.value.some(i=>trackingHealth(i,now.value)==='failed'&&eligible(i)))
const target=(item:WishItem)=>tracking.data.value.watches.find(w=>w.item_id===item.id)
const alertItems=computed(()=>tracking.data.value.alerts.filter(a=>store.items.value.some(i=>i.id===a.item_id && (!i.status||i.status==='active') && i.name===a.name && i.variant===a.variant)))
const results=ref<Record<string,{state:'queued'|'running'|'ok'|'failed'|'skipped'|'background'|'error';message:string}>>({})
const running=computed(()=>Object.values(results.value).some(r=>r.state==='running'||r.state==='queued'))
const progress=computed(()=>{const values=Object.values(results.value);return {total:values.length,done:values.filter(r=>!['running','queued'].includes(r.state)).length}})
let generation=0
watch(()=>user.value?.id,()=>{generation++;selected.value=undefined;modal.value=null;selectedIds.value=[];results.value={};if(!demo && !user.value)navigateTo('/login')})
watch([query,listId,health],()=>{selectedIds.value=[]})
useHead({title:'Tracking & alerts · Ósk',meta:[{name:'robots',content:'noindex, nofollow'}]})
onMounted(async()=>{
  if(!demo && !user.value){await navigateTo('/login?next=/tracking');return}
  try{await store.load();await tracking.load()}catch(e:any){error.value=e.data?.statusMessage||e.message||'Your saved wishes could not load.'}
  finally{loading.value=false}
  clock=setInterval(()=>{now.value=Date.now()},60000)
})
onBeforeUnmount(()=>{generation++;clearInterval(clock)})
function eligible(item:WishItem) {return !demo && store.online.value && store.editableList(item.list_id) && !['paused','pending','missing'].includes(trackingHealth(item,now.value))}
function select(id:string,checked:boolean) {
  if(!checked)selectedIds.value=selectedIds.value.filter(value=>value!==id)
  else if(selectedIds.value.length<10)selectedIds.value.push(id)
  else message.value='Select up to 10 wishes per retry batch.'
}
function selectFailed() {selectedIds.value=visible.value.filter(i=>trackingHealth(i,now.value)==='failed'&&eligible(i)).slice(0,10).map(i=>i.id)}
function listName(item:WishItem) {const list=store.lists.value.find(l=>l.id===item.list_id);return list&&listLabel(list)}
function open(item:WishItem,view:'detail'|'edit'|'repair'='detail') {selected.value=item;modal.value=view;error.value=''}
async function retry(ids:string[]) {
  if(running.value)return
  const account=user.value?.id,current=++generation
  const candidates=ids.map(id=>store.items.value.find(i=>i.id===id)).filter((i):i is WishItem=>!!i&&eligible(i)).slice(0,10)
  if(!candidates.length)return
  results.value=Object.fromEntries(candidates.map(i=>[i.id,{state:'queued',message:'Waiting'}]));error.value='';message.value=''
  // One request at a time respects the lookup budget and keeps per-item failures visible.
  for(const item of candidates) {
    if(current!==generation || user.value?.id!==account) return
    if(!navigator.onLine) {results.value[item.id]={state:'error',message:'Offline. This wish has not been retried.'};continue}
    results.value[item.id]={state:'running',message:'Checking saved product pages…'}
    try {
      const response=await api<{status:'ok'|'failed'|'skipped'|'background';health?:TrackingHealth;message?:string}>(`/api/items/${item.id}/refresh`,{method:'POST',accountId:account,timeout:30000})
      if(current!==generation || user.value?.id!==account)return
      results.value[item.id]={state:response.status==='failed'&&response.health&&!needsAttention(response.health)?'ok':response.status,message:response.status==='background'?'Store price check queued. Reload in a few minutes for the result.':response.status==='ok'?'Price check finished.':response.status==='failed'?response.message||'We couldn’t get a current price; previous prices kept.':'Skipped: checked recently, already running, or paused.'}
    }catch(e:any){
      if(current!==generation || user.value?.id!==account)return
      const reason=e.data?.statusMessage||e.message||'This check could not finish.'
      results.value[item.id]={state:'error',message:reason}
      const status=Number(e.statusCode||e.status||e.response?.status||0)
      if(status===401 || status===429){for(const pending of candidates)if(results.value[pending.id]?.state==='queued')results.value[pending.id]={state:'error',message:status===429?'Not retried: daily lookup limit reached.':'Not retried: sign in again.'};break}
    }
  }
  if(current!==generation || user.value?.id!==account)return
  await store.load().catch(()=>{error.value='Checks finished, but saved prices could not reload. Retry loading the dashboard.'})
  await tracking.load();selectedIds.value=[];now.value=Date.now()
}
async function save(product:ProductDraft) {
  if(!selected.value)return
  busy.value=true;error.value=''
  try{await store.saveItem(product,null,selected.value.id,undefined,undefined,selected.value.list_id);modal.value=null;message.value='Tracking details saved. Retry the price check when ready.'}
  catch(e:any){error.value=e.data?.statusMessage||e.message||'Changes could not be saved.'}
  finally{busy.value=false}
}
async function read(id?:string) {busy.value=true;error.value='';try{await tracking.markRead(id)}catch(e:any){error.value=e.data?.statusMessage||e.message||'Alerts could not be updated.'}finally{busy.value=false}}
const date=(value:string|null)=>value?new Date(value).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'}):'not yet'
</script>
<template>
  <AppShell>
  <main class="feature-page tracking-page"><header class="feature-header"><h1>Tracking &amp; alerts</h1><p>See which prices need a hand, and which reached your target.</p></header>
    <p v-if="demo" class="note-box">Preview · sample prices and local targets. Live checks and real alerts begin after setup.</p>
    <p v-else-if="!store.online.value || tracking.cached.value" class="note-box">Showing saved data. Reconnect and reload to see the latest prices and alerts. You need a connection to change targets or retry checks.</p>
    <div class="page-tabs" role="group" aria-label="Tracking views"><button class="secondary-button" :aria-pressed="tab==='health'" @click="tab='health'">Price checks</button><button class="secondary-button" :aria-pressed="tab==='alerts'" @click="tab='alerts'">Price alerts{{ tracking.unread.value?` (${tracking.unread.value} unread)`:'' }}</button></div>
    <p v-if="loading" role="status">Loading your saved wishes…</p><p v-if="error" class="error-message" role="alert">{{ error }}</p><p v-if="tracking.error.value" class="error-message" role="alert">{{ tracking.error.value }} <button class="text-button" :disabled="!demo && !store.online.value" @click="tracking.load">Retry alerts</button></p>
    <template v-if="!loading && tab==='health'">
      <section class="feature-panel form-stack" aria-label="Price checks">
        <div class="tracking-filters"><label>Search tracked wishes<input v-model="query" type="search" placeholder="Product, size, color, or problem…" /></label><label>Wishlist<select v-model="listId"><option value="">All lists</option><option v-for="list in store.lists.value" :key="list.id" :value="list.id">{{ listLabel(list) }}</option></select></label><label>Tracking status<select v-model="health"><option value="all">All statuses</option><option v-for="(label,key) in healthLabels" :key="key" :value="key">{{ label }} ({{ metrics[key] }})</option></select></label></div>
        <p v-if="progress.total" class="note-box" role="status">{{ progress.done }} / {{ progress.total }} checks finished{{ running?' · keep this page open':'' }}.</p>
        <p v-if="message" class="success-message" role="status">{{ message }}</p>
        <p v-if="filtering && !visible.length" class="empty-inline">No wishes match. Try another search or status.</p>
        <component :is="group.key==='rest'?'details':'div'" v-for="group in groups" :key="group.key" :class="{'tracking-rest':group.key==='rest'}">
          <summary v-if="group.key==='rest'">{{ group.items.length }} other {{ group.items.length===1?'wish':'wishes' }} with no link to fix</summary>
          <h2 v-else-if="group.key==='attention'">{{ group.items.length?'Needs attention':store.items.value.length?'Everything looks good':'No wishes to track yet' }}</h2>
          <p v-if="group.key==='attention'" class="field-note">{{ group.items.length?'We couldn’t get a current price for these. Retry, or fix the link.':store.items.value.length?'No price checks need your help right now.':'Add a wish with a product link and its price will show up here.' }}</p>
          <div v-if="group.key!=='rest' && (failing || selectedIds.length)" class="bulk-actions"><button class="text-button" :disabled="demo || running || !store.online.value" @click="selectFailed">Select failed checks</button><button v-if="selectedIds.length" class="secondary-button" :disabled="running || demo || !store.online.value" @click="retry(selectedIds)">Retry selected checks ({{ selectedIds.length }})</button></div>
          <article v-for="item in group.items" :key="item.id" class="tracking-row"><div class="tracking-item-heading"><label v-if="eligible(item)" class="tracking-checkbox"><input type="checkbox" :checked="selectedIds.includes(item.id)" :disabled="running" :aria-label="`Select ${item.name} for price check`" @change="select(item.id,($event.target as HTMLInputElement).checked)" /></label><div><button class="text-button tracking-item-title" @click="open(item)">{{ item.name }}</button><p class="field-note">{{ [item.variant, listName(item)].filter(Boolean).join(' · ') }}</p></div><span class="mini-badge">{{ healthLabels[trackingHealth(item,now)] }}</span></div>
            <div class="tracking-row-details"><p class="tracking-price"><strong>{{ bestOffer(item.offers)?money(bestOffer(item.offers)!.price_cents):'Price unknown' }}</strong><span v-if="target(item)"> · Your target: {{ money(target(item)!.target_cents) }}</span></p><p v-if="trackingReason(item)" class="field-note">{{ trackingReason(item) }}</p><p class="field-note">Last price found: {{ date(item.checked_at) }}{{ item.last_attempt_at && item.last_attempt_at!==item.checked_at?` · last tried: ${date(item.last_attempt_at)}`:'' }}</p><p v-if="results[item.id]" class="tracking-result" :class="{'error-message':['failed','error'].includes(results[item.id]!.state)}" aria-live="polite">{{ results[item.id]!.message }}</p><div v-if="store.editableList(item.list_id)" class="archive-actions"><button v-if="eligible(item)" class="secondary-button" :disabled="running" @click="retry([item.id])">Retry check</button><button class="text-button" :disabled="running || (!demo && (!store.online.value || item.pending_sync))" @click="open(item,'repair')">Fix tracking</button><button class="text-button" :disabled="running || (!demo && (!store.online.value || item.pending_sync))" @click="open(item,'edit')">Edit links &amp; price</button></div></div>
          </article>
        </component>
        <p class="field-note">You can check up to 20 prices a day. <button class="text-button" :disabled="running" @click="store.load().catch(()=>{error='Could not reload saved wishes.'});tracking.load()">Reload prices</button></p>
      </section>
    </template>
    <section v-if="!loading && tab==='alerts'" class="feature-panel form-stack" aria-label="Your price alerts"><div class="section-label"><h2>Your price alerts</h2><button class="text-button" :disabled="busy || !tracking.unread.value || (!demo && !store.online.value)" @click="read()">Mark all as read</button></div><p class="field-note">Only you can see these. You get one alert when a price reaches your target, and another if it goes up and drops again.</p><p v-if="!alertItems.length" class="empty-inline">No price alerts yet. Open a wish and set your target price to start watching.</p>
      <article v-for="alert in alertItems" :key="alert.id" class="price-alert-row"><div class="section-label"><strong>{{ alert.name }}</strong><span class="mini-badge">{{ alert.read_at?'Read':'Unread' }}</span></div><p v-if="alert.variant" class="field-note">{{ alert.variant }}</p><p><strong>{{ money(alert.price_cents) }}</strong> at {{ alert.offer.retailer }} · target {{ money(alert.target_cents) }}</p><p class="field-note">Seen {{ date(alert.observed_at) }} · {{ alert.offer.availability==='in_stock'?'In stock when checked':'Stock not verified' }} · {{ alert.offer.us_shipping==='confirmed'?'US shipping reported':'US shipping not verified' }}</p><p v-if="alert.offer.shipping_note" class="note-box">{{ alert.offer.shipping_note }}</p><div class="archive-actions"><a class="secondary-button" :href="alert.offer.url" target="_blank" rel="noopener noreferrer">Open store ↗</a><button class="text-button" @click="open(store.items.value.find(i=>i.id===alert.item_id)!)">View wish</button><button v-if="!alert.read_at" class="text-button" :disabled="busy || (!demo && !store.online.value)" @click="read(alert.id)">Mark as read</button></div></article>
      <p class="field-note">Prices exclude tax and shipping. Check the size, color, seller, and any coupon or membership rules before you buy. Alerts appear here when you open Ósk; we don’t send emails.</p>
    </section>
    <WishModal v-if="modal && selected" :title="modal==='repair'?'Fix price tracking':modal==='edit'?'Edit tracking details':selected.name" wide :discard-message="modal==='edit'?'Discard your changes to this wish?':undefined" @close="modal=null"><ProductDetails v-if="modal==='detail'" :item="selected" :demo="demo" /><TrackingRepair v-else-if="modal==='repair'" :item="selected" :saving="busy" @save="save" @manual="modal='edit'" /><ItemEditor v-else :item="selected" :busy="busy" @save="save" /><p v-if="error" class="error-message" role="alert">{{ error }}</p></WishModal>
  </main>
  </AppShell>
</template>

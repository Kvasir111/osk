<script setup lang="ts">
import type { WishItem } from '../../shared/types'
import { money, savings } from '../../shared/pricing'
import { healthLabels, trackingHealth } from '../../shared/tracking-health'
const props = defineProps<{ item: WishItem; editable?: boolean; owned?: boolean; demo?: boolean; shareToken?: string }>()
defineEmits<{ edit: []; remove: []; repair: []; status:['active'|'received'|'archived']; transfer:['move'|'copy'] }>()
const {user,demo:localDemo}=useAccount()
const online = useState('offline-online',()=>true)
const sorted = computed(() => [...props.item.offers].sort((a, b) => a.price_cents - b.price_cents))
const discount = computed(() => savings(props.item))
const health = computed(() => trackingHealth(props.item))
const deleting = ref(false)
const historyOpen = ref(false)
const targetOpen = ref(false)
</script>
<template>
  <div class="form-stack">
    <div class="detail-product-picture"><ProductPicture :product="item" eager /></div>
    <a v-if="item.image_url && item.image_source_url && item.image_mode !== 'none'" class="field-note picture-source" :href="item.image_source_url" target="_blank" rel="noopener noreferrer">Picture from product listing ↗</a>
    <div><span class="eyebrow">{{ item.category }}</span><p class="detail-variant">{{ item.variant }}</p><p v-if="item.notes" class="note-box">{{ item.notes }}</p></div>
    <div v-if="item.priority==='really_want' || item.gift_preferences || (item.status && item.status!=='active')" class="note-box"><strong v-if="item.priority==='really_want'">Really want</strong><p v-if="item.gift_preferences">{{ item.gift_preferences }}</p><p v-if="item.status && item.status!=='active'">{{ item.status==='received'?'Received':'Archived' }} · price checks paused</p></div>
    <ClaimPanel v-if="!shareToken && user" :item="item" />
    <div v-if="item.msrp_cents" class="baseline-box"><span>Manufacturer’s list price</span><a v-if="item.msrp_source_url" :href="item.msrp_source_url" target="_blank" rel="noopener noreferrer">{{ money(item.msrp_cents) }} <WishIcon name="external" :size="13" /></a><strong v-else>{{ money(item.msrp_cents) }}</strong></div>
    <div class="section-label"><span>{{ sorted.length }} STORE {{ sorted.length === 1 ? 'OFFER' : 'OFFERS' }}</span><span>USD · before tax &amp; shipping</span></div>
    <p v-if="!sorted.length" class="empty-inline">No prices yet. Add a store or check again later.</p>
    <a v-for="(offer, index) in sorted" :key="offer.url + index" :href="offer.url" target="_blank" rel="noopener noreferrer" class="store-offer">
      <div><div class="store-name">{{ offer.retailer }} <span v-if="index === 0" class="mini-badge">Lowest listed</span></div><p>{{ offer.seller_type === 'marketplace' ? 'Third-party seller' : offer.seller_type === 'manufacturer' ? 'Manufacturer store' : 'Retailer' }} · {{ offer.us_shipping === 'confirmed' ? 'US shipping reported' : 'US shipping not verified' }}</p><p>{{ offer.availability === 'in_stock' ? 'In stock when checked' : 'Availability not verified' }}</p><p v-if="offer.shipping_note">{{ offer.shipping_note }}</p></div>
      <div class="offer-price"><strong>{{ money(offer.price_cents) }}</strong><WishIcon name="external" :size="15" /></div>
    </a>
    <p class="field-note">{{ demo ? 'These are sample offers, not live prices.' : item.checked_at ? `Recorded prices checked ${new Date(item.checked_at).toLocaleString('en-US')}. Confirm the exact model, seller, eligibility, and final price at checkout.` : 'Manually entered prices. Confirm the exact model and final price at checkout.' }}</p>
    <p v-if="discount" class="savings-note">{{ money(discount.cents) }} below the manufacturer’s list price.</p>
    <details v-if="!shareToken && (user || localDemo)" class="detail-disclosure" @toggle="targetOpen=($event.target as HTMLDetailsElement).open"><summary>Target price &amp; alerts</summary><LazyTargetPrice v-if="targetOpen" :item="item" /></details>
    <details class="detail-disclosure" @toggle="historyOpen=($event.target as HTMLDetailsElement).open"><summary>Price history</summary><LazyPriceHistory v-if="historyOpen" :item="item" :demo="demo" :share-token="shareToken" /></details>
    <details class="detail-disclosure" :open="item.refresh_status==='failed'"><summary>Price check status<span v-if="item.refresh_status==='failed'" class="mini-badge">{{ ['out_of_stock','manual'].includes(health) ? healthLabels[health] : 'Needs attention' }}</span></summary><PriceCheckStatus :item="item" :demo="demo" /><button v-if="editable && !demo && !item.pending_sync" class="secondary-button" @click="$emit('repair')">Fix price tracking</button></details>
    <details v-if="editable" class="detail-disclosure"><summary>Manage wish</summary>
    <div v-if="editable" class="archive-actions"><template v-if="!item.status || item.status==='active'"><button v-if="owned" class="secondary-button" :disabled="!demo && (!online || item.pending_sync)" @click="$emit('status','received')">Mark as received</button><button class="secondary-button" :disabled="!demo && (!online || item.pending_sync)" @click="$emit('status','archived')">Archive wish</button></template><button v-else class="secondary-button" :disabled="!demo && (!online || item.pending_sync)" @click="$emit('status','active')">Restore to wishlist</button><button class="text-button" :disabled="!demo && (!online || item.pending_sync)" @click="$emit('transfer','move')">Move to another list</button><button class="text-button" :disabled="!demo && (!online || item.pending_sync)" @click="$emit('transfer','copy')">Copy to another list</button></div>
    </details>
    <div v-if="editable" class="modal-actions"><button class="secondary-button" @click="$emit('edit')"><WishIcon name="edit" :size="16" />Edit item</button><button class="text-button danger" @click="deleting ? $emit('remove') : deleting = true">{{ deleting ? 'Confirm removal' : 'Remove item' }}</button></div>
  </div>
</template>

<script setup lang="ts">
import type { WishItem } from '../../shared/types'
import { artworkFor } from '../../shared/product-images'
import { bestOffer, money, savings } from '../../shared/pricing'
import { trackingHealth } from '../../shared/tracking-health'
const online = useState('offline-online', () => true)
const props = defineProps<{ item: WishItem; editable?: boolean; demo?: boolean; refreshing?: boolean; selectable?:boolean; selected?:boolean; listName?:string; claim?:'mine'|'bought'|'taken'|'open' }>()
defineEmits<{ open: [item: WishItem]; refresh: [id: string]; quick:[item:WishItem]; select:[id:string] }>()
const best = computed(() => bestOffer(props.item.offers))
const discount = computed(() => savings(props.item))
const artwork = computed(() => artworkFor(props.item.name))
const health = computed(() => trackingHealth(props.item))
const checked = computed(() => props.item.checked_at ? new Date(props.item.checked_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null)
</script>
<template>
  <article class="product-card">
    <label v-if="selectable" class="wish-selection"><input type="checkbox" :checked="selected" :aria-label="`Select ${item.name}`" @change="$emit('select',item.id)" />Select wish</label>
    <button class="product-art" :class="artwork" :aria-label="`View ${item.name}`" @click="$emit('open', item)">
      <span v-if="discount" class="sale-tag"><WishIcon name="trend" :size="13" /> {{ discount.percent }}% below list price</span>
      <ProductPicture :product="item" />
    </button>
    <div class="product-info">
      <p v-if="listName" class="wish-list-caption">{{ listName }}</p>
      <div v-if="item.priority==='really_want' || (item.status && item.status!=='active') || (claim && claim!=='open')" class="wish-badges"><span v-if="claim && claim!=='open'" class="mini-badge">{{ claim==='bought'?'You bought this':claim==='mine'?'You’re getting this':'Someone’s getting this' }}</span><span v-if="item.priority==='really_want'" class="mini-badge">Really want</span><span v-if="item.status && item.status!=='active'" class="mini-badge">{{ item.status==='received'?'Received':'Archived' }}</span></div>
      <p class="product-retailer">{{ best?.retailer || item.category || 'Wishlist' }} <span v-if="item.offers.length > 1">+ {{ item.offers.length - 1 }} more</span></p>
      <button class="product-title" @click="$emit('open', item)">{{ item.name }}</button>
      <p v-if="item.variant" class="product-variant">{{ item.variant }}</p>
      <div class="price-row"><strong>{{ best ? money(best.price_cents) : 'Price unknown' }}</strong><span v-if="discount" class="old-price">{{ money(item.msrp_cents!) }}</span></div>
      <p v-if="item.pending_sync" class="coverage-caption">Saved on this device · waiting to sync</p>
      <div class="card-bottom"><span :class="{ 'text-amber-700': health === 'failed' }"><WishIcon :name="item.refresh_status === 'failed' ? 'clock' : 'refresh'" :size="12" />{{ demo ? 'Sample prices' : health === 'out_of_stock' ? item.offers.length ? 'Out of stock · last known price' : 'Out of stock' : health === 'manual' ? 'Price updated by hand' : item.refresh_status === 'failed' ? 'Check failed · price kept' : checked ? `Checked ${checked}` : 'Not checked yet' }}</span>
        <button v-if="editable && !demo && (!item.status || item.status==='active')" class="icon-button small" :disabled="refreshing || item.pending_sync || !online" :aria-label="`Refresh price for ${item.name}`" @click="$emit('refresh', item.id)"><WishIcon name="refresh" :size="14" :class="{ spinning: refreshing }" /></button>
      </div>
      <button v-if="editable" class="icon-button card-edit" :disabled="!demo && (!online || item.pending_sync)" :aria-label="`Quick edit ${item.name}`" @click="$emit('quick',item)"><WishIcon name="edit" :size="16" /></button>
    </div>
  </article>
</template>

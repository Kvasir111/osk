<script setup lang="ts">
import type { WishItem } from '../../shared/types'
import { claimChanged } from '../../shared/claims'
const props = defineProps<{ item: WishItem }>()
const claims = useClaims()
const { lists } = useWishlists()
const managed = computed(() => lists.value.find(l => l.id === props.item.list_id)?.managed_for)
const busy = ref(false)
const error = ref('')
const state = computed(() => claims.stateFor(props.item))
const mine = computed(() => claims.mineFor(props.item.id))
async function run(action: () => Promise<unknown>) {
  busy.value = true; error.value = ''
  try { await action() } catch (e: any) { error.value = e.data?.statusMessage || e.message || 'That didn’t save. Please try again.' }
  finally { busy.value = false }
}
</script>
<template>
  <section v-if="claims.givingList(item.list_id)" class="claim-panel form-stack" aria-label="Gift plans">
    <p v-if="!claims.ready.value" class="field-note" role="status">{{ claims.failed.value ? 'Couldn’t check whether someone is already getting this.' : 'Connect to see whether someone is already getting this.' }} <button v-if="claims.failed.value" type="button" class="text-button" @click="claims.load">Try again</button></p>
    <template v-else>
      <p role="status"><strong>{{ state === 'bought' ? 'You bought this.' : state === 'mine' ? 'You’re getting this.' : state === 'taken' ? 'Someone’s getting this.' : state === 'open' ? 'Still available.' : 'Not available to claim.' }}</strong></p>
      <p v-if="mine && claimChanged(mine, item)" class="note-box">This wish changed since you chose it. You picked: {{ mine.name }}{{ mine.variant ? ` · ${mine.variant}` : '' }}</p>
      <div v-if="state === 'open' || mine" class="archive-actions">
        <button v-if="!mine" type="button" class="primary-button" :disabled="busy" @click="run(() => claims.claim(item.id))"><WishIcon name="gift" :size="16" />I’m getting this</button>
        <template v-else><button type="button" class="secondary-button" :disabled="busy" @click="run(() => claims.setBought(mine!.id, !mine!.bought))">{{ mine.bought ? 'Not bought yet' : 'Mark as bought' }}</button><button type="button" class="text-button" :disabled="busy" @click="run(() => claims.release(mine!.id))">I’m not getting this</button></template>
      </div>
      <p class="field-note">Other givers see that it’s taken, but not by whom. {{ managed ? `The person managing this list for ${managed} can see that too.` : 'The person whose list it is can’t see any of this.' }}</p>
    </template>
    <p v-if="error" class="error-message" role="alert">{{ error }}</p>
  </section>
</template>

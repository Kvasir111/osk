<script setup lang="ts">
const props = defineProps<{ title: string; wide?: boolean; discardMessage?: string }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const headingId = useId()
let previous: Element | null = null
const changed = ref(false)
const pressedOutside = ref(false)
onMounted(() => { previous = document.activeElement; dialog.value?.showModal() })
onBeforeUnmount(() => { if (previous instanceof HTMLElement) previous.focus() })
// With a discardMessage, typed changes are only thrown away after a clear yes.
function mayClose() { return !props.discardMessage || !changed.value || confirm(props.discardMessage) }
function close() { if (mayClose()) emit('close') }
// If a cancel can't be stopped, the close event follows and asks the question instead.
function cancelled(event: Event) { if (event.cancelable) { event.preventDefault(); close() } }
// Browsers may close a dialog on a repeated Escape without asking first.
function closedByBrowser() { if (mayClose()) emit('close'); else dialog.value?.showModal() }
// The dialog's own padding is not outside, and neither is a text selection dragged past its edge.
function outside(event: MouseEvent) {
  const box = dialog.value!.getBoundingClientRect()
  return event.target === dialog.value && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)
}
function release(event: MouseEvent) { if (pressedOutside.value && outside(event)) close(); pressedOutside.value = false }
</script>
<template>
  <Teleport to="body"><dialog ref="dialog" class="wish-modal" :class="{ wide: props.wide }" :aria-labelledby="headingId" @cancel.self="cancelled" @close.self="closedByBrowser" @input="changed = true" @change="changed = true" @mousedown="pressedOutside = outside($event)" @click="release">
    <div class="modal-heading"><h2 :id="headingId">{{ title }}</h2><button type="button" class="icon-button" aria-label="Close dialog" @click="close"><WishIcon name="close" /></button></div>
    <slot />
  </dialog></Teleport>
</template>

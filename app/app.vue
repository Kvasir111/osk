<script setup lang="ts">
const { user } = useAccount()
</script>
<template><OfflineStatus /><AppUpdate /><NuxtPage :key="user?.id || 'guest'" /><ResearchActivity /><DuplicatePrompt /><TrackingActivity /></template>

<script setup lang="ts">
const { user } = useAccount()
</script>
<template><ThemeToggle class="theme-toggle-global" /><OfflineStatus /><AppUpdate /><NuxtPage :key="user?.id || 'guest'" /><ResearchActivity /><DuplicatePrompt /><TrackingActivity /></template>

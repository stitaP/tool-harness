<script setup lang="ts">
// Navigation from the CMS pages (stitaP site pack).
const { data } = await useCms()
const route = useRoute()
const items = computed(() => (data.value?.pages ?? []).filter(p => p.nav).map(p => ({ label: p.nav, to: pageHref(p.file), active: route.path === pageHref(p.file) })))
</script>

<template>
  <UHeader :title="data?.site.name" to="/">
    <UNavigationMenu :items="items" variant="link" />
    <template #right>
      <UColorModeButton />
    </template>
    <template #body>
      <UNavigationMenu :items="items" orientation="vertical" />
    </template>
  </UHeader>
</template>

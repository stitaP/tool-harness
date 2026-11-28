<script setup lang="ts">
const { data } = await useCms()
const links = computed(() => (data.value?.pages ?? []).map(p => ({ label: p.nav, to: pageHref(p.file) })))
</script>

<template>
  <UFooter :ui="{ container: 'border-t border-default lg:py-8', right: 'gap-x-0 flex-wrap' }">
    <template #left>
      <p class="text-sm text-dimmed">
        {{ data?.site.footNote || `${data?.site.name}. Content gathered from cited sources and checked before publishing.` }}
      </p>
    </template>
    <template #right>
      <UButton v-for="link in links" :key="link.to" :label="link.label" :to="link.to" color="neutral" variant="link" size="sm" class="font-light" />
    </template>
  </UFooter>
</template>

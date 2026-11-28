<script setup lang="ts">
const colorMode = useColorMode()
const color = computed(() => colorMode.value === 'dark' ? '#09090b' : 'white')
const { data } = await useCms()

useHead({
  meta: [
    { name: 'viewport', content: 'width=device-width, initial-scale=1' },
    { key: 'theme-color', name: 'theme-color', content: color }
  ],
  link: [{ rel: 'icon', href: '/favicon.ico' }],
  htmlAttrs: { lang: 'en' },
  titleTemplate: t => (t && data.value?.site.name && t !== data.value.site.name ? `${t} · ${data.value.site.name}` : t || data.value?.site.name || '')
})
useSeoMeta({ twitterCard: 'summary' })
</script>

<template>
  <UApp :toaster="{ expand: false }">
    <AppHeader />
    <UMain>
      <NuxtPage />
    </UMain>
    <AppFooter />
  </UApp>
</template>

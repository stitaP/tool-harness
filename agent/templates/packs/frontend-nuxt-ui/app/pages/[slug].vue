<script setup lang="ts">
const route = useRoute()
const { data } = await useCms()
const page = computed(() => data.value?.pages.find(p => pageHref(p.file) === `/${route.params.slug}`))
if (!page.value) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
useSeoMeta({ title: page.value.title, ogTitle: page.value.title, description: page.value.description, ogDescription: page.value.description })
</script>

<template>
  <CmsPage v-if="page && data" :page="page" :site="data.site" />
</template>

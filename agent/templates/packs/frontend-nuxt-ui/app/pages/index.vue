<script setup lang="ts">
const { data } = await useCms()
const page = computed(() => data.value?.pages.find(p => p.slug === 'index' || p.file === 'index.html'))
if (!page.value) throw createError({ statusCode: 404, statusMessage: 'the CMS has no index page', fatal: true })
useSeoMeta({ title: page.value.title, ogTitle: page.value.title, description: page.value.description, ogDescription: page.value.description })
</script>

<template>
  <CmsPage v-if="page && data" :page="page" :site="data.site" />
</template>

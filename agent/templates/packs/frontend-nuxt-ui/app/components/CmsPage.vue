<script setup lang="ts">
/**
 * One CMS page with Nuxt UI (stitaP site pack): intro → UPageHero, facts → stat cards, cards → UPageCard grid,
 * grid → FilterGrid, timeline → UTimeline, sections, sources. Vue escapes all text from the CMS.
 */
import type { CmsPage, CmsSite } from '~/composables/useCms'

const props = defineProps<{ page: CmsPage, site: CmsSite }>()
const b = computed(() => props.page.blocks ?? {})
const timeline = computed(() => [...(b.value.timeline?.items ?? [])].sort((x, y) => x.date.localeCompare(y.date))
  .map(t => ({ date: t.date, title: t.date, description: t.text, icon: 'i-lucide-calendar' })))
const sectionUi = { root: 'py-12 sm:py-16', container: 'max-w-5xl' }
</script>

<template>
  <div>
    <UPageHero
      :headline="site.name"
      :title="page.h1"
      :description="page.intro"
      :ui="{ root: 'relative overflow-hidden', container: 'relative z-10 lg:py-28', title: 'sm:text-6xl tracking-tighter', description: 'max-w-2xl mx-auto text-lg' }"
    >
      <template #top>
        <GradientGlow class="top-0 w-2/3 h-1/2" />
      </template>
    </UPageHero>

    <UPageSection v-if="b.facts?.items?.length" title="Key facts" :ui="sectionUi">
      <UPageGrid>
        <UPageCard
          v-for="(f, i) in b.facts.items"
          :key="i"
          :title="f.value"
          :description="f.year ? `${f.label} (${f.year})` : f.label"
          :ui="{ root: 'text-center', title: 'text-2xl text-primary font-bold' }"
        />
      </UPageGrid>
    </UPageSection>

    <UPageSection v-if="b.cards?.items?.length" title="Explore" :ui="sectionUi">
      <UPageGrid>
        <UPageCard
          v-for="(c, i) in b.cards.items"
          :key="i"
          :title="c.title"
          :description="c.text"
          :to="pageHref(c.link)"
          icon="i-lucide-arrow-right"
          spotlight
        />
      </UPageGrid>
    </UPageSection>

    <UPageSection v-if="b.grid?.items?.length" title="All crafts" :ui="sectionUi">
      <FilterGrid :items="b.grid.items" :keys="b.grid.filterKeys ?? []" />
    </UPageSection>

    <UPageSection v-if="timeline.length" title="Timeline" :ui="sectionUi">
      <UTimeline :items="timeline" class="max-w-2xl mx-auto" />
    </UPageSection>

    <UPageSection
      v-for="(s, i) in b.sections ?? []"
      :key="`s${i}`"
      :title="s.heading"
      :ui="{ root: 'py-10', container: 'max-w-3xl', title: 'text-2xl sm:text-3xl text-left', wrapper: 'text-left' }"
    >
      <div class="space-y-4 text-lg text-muted">
        <p v-for="(p, j) in s.paragraphs ?? []" :key="j">
          {{ p }}
        </p>
        <ul v-if="s.bullets?.length" class="list-disc space-y-1 ps-6">
          <li v-for="(x, j) in s.bullets" :key="j">
            {{ x }}
          </li>
        </ul>
        <ul v-if="s.links?.length" class="space-y-1">
          <li v-for="(l, j) in s.links" :key="j">
            <ULink :to="l.url" target="_blank" class="text-primary underline underline-offset-2">
              {{ l.label }}
            </ULink>
          </li>
        </ul>
      </div>
    </UPageSection>

    <UPageSection v-if="b.sources?.length" title="Sources" :ui="{ root: 'py-10', container: 'max-w-3xl', title: 'text-xl text-left', wrapper: 'text-left' }">
      <ul class="space-y-1 text-sm">
        <li v-for="(s, i) in b.sources" :key="i">
          <ULink :to="s.url" target="_blank" class="text-primary underline underline-offset-2">
            {{ s.label }}
          </ULink>
        </li>
      </ul>
    </UPageSection>
  </div>
</template>

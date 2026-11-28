<script setup lang="ts">
/** Filterable card grid (stitaP site pack): one select per filter key; prerendered with every card shown. */
const props = defineProps<{ items: Record<string, string>[], keys: string[] }>()
const chosen = reactive<Record<string, string>>({})
const values = computed(() => Object.fromEntries(props.keys.map(k => [k, [...new Set(props.items.map(i => i[k]).filter(Boolean))].sort()])))
const shown = computed(() => props.items.filter(it => props.keys.every(k => !chosen[k] || it[k] === chosen[k])))
</script>

<template>
  <div>
    <form v-if="keys.length" class="mb-6 flex flex-wrap items-end justify-center gap-4" aria-label="Filter the list" @submit.prevent>
      <label v-for="k in keys" :key="k" class="flex flex-col text-sm font-semibold capitalize">
        {{ k }}
        <select v-model="chosen[k]" class="mt-1 rounded-md border border-default bg-default px-3 py-2 font-normal">
          <option value="">All</option>
          <option v-for="v in values[k]" :key="v" :value="v">{{ v }}</option>
        </select>
      </label>
      <p class="text-sm text-muted" aria-live="polite">
        {{ shown.length }} of {{ items.length }} shown
      </p>
    </form>
    <UPageGrid>
      <UPageCard v-for="(it, i) in shown" :key="`${it.title}-${i}`" :title="it.title" :description="it.summary">
        <template v-if="keys.length" #footer>
          <div class="flex flex-wrap gap-2">
            <UBadge v-for="k in keys.filter(k => it[k])" :key="k" :label="it[k]" variant="soft" />
          </div>
        </template>
      </UPageCard>
    </UPageGrid>
  </div>
</template>

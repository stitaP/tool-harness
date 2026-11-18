// stitaP site pack: Nuxt UI landing template rendering pages from a headless CMS; `nuxt generate` prerenders every
// page reachable from the navigation into .output/public.
export default defineNuxtConfig({
  modules: ['@nuxt/eslint', '@nuxt/ui', '@vueuse/nuxt', 'motion-v/nuxt'],
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  runtimeConfig: {
    cmsUrl: process.env.CMS_URL || 'http://localhost:3000',
    cmsKind: process.env.CMS_KIND || 'payload',
    cmsToken: process.env.CMS_TOKEN || ''
  },
  compatibilityDate: '2026-06-30',
  nitro: { prerender: { crawlLinks: true, routes: ['/'], failOnError: true } },
  eslint: { config: { stylistic: { commaDangle: 'never', braceStyle: '1tbs' } } }
})

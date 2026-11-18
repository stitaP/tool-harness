# Ready-made sites, headless CMS and finance tools

stitaP builds whole websites from **open-source templates** instead of writing them from scratch. A small local
model fills in names, colours and settings; the code it starts from is a maintained project that already works.

| Tool | What it does |
|---|---|
| `site_template` | `list` the catalog, `info <id>`, `create <id>` a project: downloads the upstream project at a pinned version, applies our patch, applies your branding (`site_name`, `description`, `brand_color`, `company`), writes `.env`, keeps the upstream LICENSE and writes `TEMPLATE-NOTICE.md`; `install=true` also runs `npm install` |
| `strapi_cms` | drives a Strapi project: `create_type` (content types as Strapi's own files), `types`, `setup` (first admin + API token into `.env`), `list` / `get` / `create` / `update` / `delete` entries over the REST API |
| `finance_calc` | exact loan maths: EMI, amortization schedule, flat vs reducing interest, part prepayment, eligibility (FOIR), implied rate, simple and compound interest |
| `page_check` | opens every page of a site in headless Chromium and lists broken ones (script errors, missing files, empty pages) |

`site_template`, `strapi_cms` and `finance_calc` are **on demand**: they are not sent with every model call (saves
~1,500 tokens of context per call); the agent is told they exist and finds them with `tool_search`. To always send
one, set it to *Always on* in ⚙ Settings ▸ Tools.

Ask in plain words — *"create an online store for PrakritTattva in green"*, *"set up a Strapi CMS with products and
categories"*, *"what is the EMI on ₹5 lakh at 12% for 3 years"* — or call the tools directly.

## The catalog

`agent/templates/catalog.json`. **Adapted** packs are patched and tested end to end; **listed** ones are pinned and
license-checked and used as upstream ships them.

| id | What | Stack | License | Status |
|---|---|---|---|---|
| `ecommerce-next` | Store + headless CMS: products, variants, categories, carts, orders, accounts, admin, Stripe | Next.js + Payload CMS (SQLite) | MIT | adapted |
| `ecommerce-nuxt` | Storefront: product grid, search, colour/size variants, cart, cash-on-delivery checkout into Payload orders, 4 languages | Nuxt (zackha/nuxtcommerce) on `ecommerce-next` | MIT | adapted |
| `cms-strapi` | Headless CMS: content types, REST API, media library, roles | Strapi 5 Community Edition (SQLite) | MIT* | adapted |
| `lending-portal-nuxt` | Lender / NBFC portal: portfolio per currency, loans + schedules, collections, investors, calculators, WhatsApp updates, login | Nuxt UI dashboard on Apache Fineract | MIT | adapted |
| `website-next` | Company website + CMS: layout blocks, posts, forms, SEO, search | Next.js + Payload | MIT | listed |
| `docs-next` / `docs-nuxt` | Documentation portal | Docusaurus / Nuxt UI docs | MIT | listed |
| `landing-nuxt`, `saas-nuxt`, `portfolio-nuxt` | Landing page, SaaS site (pricing, blog, auth pages), portfolio | Nuxt UI templates | MIT | listed |
| `dashboard-nuxt` | Admin dashboard (base for back-office portals) | Nuxt UI | MIT | listed |
| `chat-nuxt` | Chat app with AI assistant | Nuxt UI + AI SDK | MIT | listed |
| `streaming-homehost` | Self-hosted Netflix-like streaming | React (homehost) | MIT | listed |
| `iot-mqtt-tiles` | IoT dashboard over MQTT (watch and control devices) | Vue (MQTT-Tiles) | MIT | listed |
| `ev-chargers-ocm` | EV charger finder (Open Charge Map) | Ionic / Angular | MIT | listed |
| `lending-fineract` | Core banking / lending / NBFC backend | Apache Fineract (Java) | Apache-2.0 | listed |
| `lending-mifos-web` | Full back-office app for Fineract | Mifos X (Angular) | MPL-2.0 | listed |
| `remote-desktop-guacamole` | Remote desktop in the browser (RDP, VNC, SSH) | Apache Guacamole | Apache-2.0 | listed |

\* Strapi Community Edition is MIT as long as you do not use code under an `ee/` folder (Enterprise features) or a
Strapi Cloud account; the pack skips the cloud login.

### Example: a store with a Nuxt front-end

```text
site_template action=create id=ecommerce-next name=shop-cms site_name="PrakritTattva" company="Prakrit Pvt Ltd" install=true
site_template action=create id=ecommerce-nuxt name=shop site_name="PrakritTattva" brand_color=green backend_url=http://localhost:3000 install=true
```

Start `shop-cms` (`npm run dev`, port 3000), open `/admin` to create the admin user, add products (inventory > 0),
put that admin's email/password in `shop/.env` (`PAYLOAD_EMAIL`, `PAYLOAD_PASSWORD` — the storefront's server uses
them only to create orders) and start `shop` (`npx nuxt dev --port 3001`).

### Example: Strapi

```text
site_template action=create id=cms-strapi name=content install=true      # then: cd content && npm run develop
strapi_cms action=setup dir=content email=admin@example.com password=Str0ngPass
strapi_cms action=create_type dir=content name=product fields={"title":"string!","price":"decimal","status":"enumeration:draft,live","image":"media","category":"relation:category"}
strapi_cms action=create dir=content type=products data={"title":"Organic ghee","price":499}
strapi_cms action=list dir=content type=products
```

Field shorthand: `string`, `text`, `richtext`, `blocks`, `email`, `integer`, `decimal`, `float`, `boolean`, `date`,
`datetime`, `json`, `uid:<field>`, `enumeration:a,b,c`, `media`, `media[]` (several), `relation:<type>` (many-to-one),
`relation[]:<type>` (many-to-many); end with `!` for required.

### Example: lending portal with WhatsApp

```text
site_template action=create id=lending-portal-nuxt name=finance site_name="Prakrit Finance" admin_email=ops admin_password=<portal password> install=true
```

It runs against the public Mifos demo until you set `FINERACT_URL` / `FINERACT_USER` / `FINERACT_PASSWORD`.
Set `PORTAL_PASSWORD` (login) and `WEBHOOK_SECRET`. WhatsApp uses Meta's **official** WhatsApp Business Cloud API:
add `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID`, create the message templates listed in the project's
`README-LENDING.md` (WhatsApp delivers only approved templates outside a 24-hour chat), add a Fineract *Web* hook to
`/api/webhooks/fineract?secret=…` for disbursements and repayments, and run `POST /api/notify/overdue?secret=…` daily
(`/cron add "every day at 10:00" curl -X POST …`). Without a token every update is recorded as a dry run and shown
in the portal's notifications. Investors' and collectors' numbers go in `data/contacts.json`.

## Licensing

Changing code does not change its license, so the catalog only takes sources you are free to use commercially:

- **MIT, Apache-2.0, BSD** — use, change and sell; keep the upstream `LICENSE` file (and `NOTICE` for Apache).
  `site_template` leaves it in place and records the source in `TEMPLATE-NOTICE.md`.
- **MPL-2.0** (Mifos X) — files you change stay MPL (share those files' source when you distribute them); your own
  new files can use any license.
- **Not catalogued:** repositories without a license (no permission to use them at all — most "clone" projects),
  GPL/AGPL projects (distributed changes must be open-sourced), and unofficial WhatsApp libraries (against WhatsApp's
  terms; numbers get banned).

A unit test (`agent/test/unit.test.mjs`) fails if a catalog entry is unpinned, has a non-permissive license or a missing patch.

## Adding a pack

1. Find a maintained upstream with an MIT/Apache/BSD license (check the `LICENSE` file, not just the badge).
2. Pin it: a full commit (`git ls-remote <repo> HEAD`) or a versioned generator (`npx create-x@1.2.3 …`).
3. Make your changes in a clone, then `git add -N . && git diff --binary > agent/templates/packs/<id>.patch`
   (exclude lock files; list deleted files under `remove` instead).
4. Add the entry to `catalog.json`: `source`, `patch`, `remove`, `env`, `replace` (brand settings), `defaults`,
   `install`, `dev`, `port`, `provides`, `after_create`.
5. Create it with `site_template` into a scratch folder, install, run it and check every page with `page_check`
   (static sites) or a browser before marking it `adapted`.

## Content sites built by a local model (`site board`, `site build`)

For an informational site (pages of text with sources), the model writes **content, not HTML**. The page list and the
site name come from the spec: its first `#` heading and every `.html` file named in its `## Pages` section.

| Step | Who does it | What |
|---|---|---|
| scaffold | harness | `content/site.json` (pages), shared `css/style.css`, `js/main.js`, `tests/check_site.py` (an existing checker is kept) |
| requirements | harness | each page's line in `## Pages` becomes required blocks: "filterable grid (filter by material and state)" → `grid` with `material`/`state` on every item; "cards linking to …" → `cards` (links must be pages of the site); "facts strip" / "sector facts" / "figures" → `facts` (with a `year` when the line asks for years); "timeline" → `timeline` |
| fill | model | one JSON object per page, forced into that page's schema (llama-server `json_schema`; Anthropic `output_config.format`) |
| validate | harness | the schema; every source URL must be in the research file; every figure and year must be in the facts or the spec (no "2010" for "2011"); a value that reaches its length limit is treated as cut off; years must be plausible. Each problem names the field and quotes the value |
| render + check | harness | the theme lays out the blocks (cards, filterable grid with `js/filter.js`, facts strip, dated timeline) around one h1, title, description, social tags, structured data, favicon and skip link; then the HTML structure check, the site checker, and a browser check when Playwright is installed. Also `404.html`, `robots.txt`, and with `--base-url` a `sitemap.xml` |
| fix | model | a failing page goes back with the checker's exact messages (`--rounds`, default 2) |

```text
harness -p flint site build specs/design.md --out site/          # whole pipeline; a stopped run resumes (--fresh to redo all)
        [--redo crafts,index] [--base-url https://example.org] [--check-links] [--commit]
harness -p flint site board specs/design.md --project site/      # or: a draft kanban board, one card per page
harness -p flint kanban approve "Website pages" && harness -p flint kanban run
```

Board cards are written by code: each has the page's files, a test command (`! grep -q stitap-placeholder page.html &&
python3 -I tests/check_site.py page.html`) and only four tools (`site_content`, `site_build`, `read_file`, `terminal`),
so a small model never searches for tools. Pages that are not written yet are rendered as marked placeholders, so the
other pages' links resolve but a placeholder never passes its card.

A resumed run keeps a saved page only if it still passes and was written under the same page rules (the harness keeps a
hash of each page's schema in `content/schemas.json`); `--redo` forces named pages. Sources show the date the facts were
gathered (a date on a "checked / research notes" line of the facts file, else the file's date). `--check-links` warns
(does not fail) when a cited source no longer answers; government sites often answer 401/403 to scripts. `--commit`
commits the site in its own repository (created in the output folder if it has none) only when something besides
`report.md` changed. The theme's colour pairs are measured against WCAG AA in every report.

### Automated research (`--research`, `site research`)

A name the site mentions without a source (the checker's list) can be looked up on the web by the harness:

```
harness -p flint site build specs/design.md --out <dir> --research
harness -p flint site research specs/design.md --out <dir> --topics "Kinnal,Nirmal"
```

The harness does the searching, reading and checking; the model only reads short passages and writes facts.

1. Search `"<name>" <context>`, then narrower forms, with the configured provider (the sandboxed browser on the Flint
   profile), and Wikipedia's full-text search when too few hits name the site's subject. The context is the site
   name ("India Handicraft Toys") unless `--research-context` gives one (Varanasi needed "wooden lacquerware toys").
   Shops, social media, dictionaries and job sites are dropped, and so is any hit that does not name the topic.
   Hits naming the subject come first, then encyclopedia, government, university and .org pages.
2. Read up to three pages and keep only the sentences that name the topic, each with its neighbours (about 1,800
   characters per page), so a prompt is a few hundred tokens per page. A page whose passages never mention the
   subject (the city of Varanasi, a film called Varanasi) is skipped; at most seven pages are read per name.
3. The model replies in a schema: up to four facts, each with a verbatim quote and the number of its source.
4. A fact is kept only if its quote is in a passage about the topic (case and punctuation ignored), the fact names
   the topic, every figure or year in the fact is in the quote, and the quote is a whole sentence (a table row
   was misread by Flint). Rejected facts go back once with the reason; a second fact with the same quote is dropped.

Kept facts are saved in `content/research.json` (with every page looked at and why it gave nothing) and
`content/research.md`. The pipeline appends `research.md` to the FACTS, so its URLs and figures pass the page
checks. The sources page gets a "Found by automated research" section with each topic, page and check date.
`content/research-used.json` records which researched topics each page was written knowing about: a page that names
a topic researched since is written again on the next build, with or without `--research`. A name already looked up
is not searched again unless `--research-again` is given.

A page's source URL that is not in the FACTS but close to one on the same site gets the exact URL in its error
("the facts have …: copy it exactly"); Flint miscopied `Toy_QC_order.pdf` three times with the plain message and
got it right on the first try with the hint.

Measured on the toy-crafts site (2026-11-17, Flint 40B on TokenWing): five crafts researched with 6 model calls,
13 facts kept, every page passing; the pages naming them were written again (index, crafts, wooden, clay).

### Framework + headless CMS (`site stack`, `site publish`)

The pages the model wrote and the harness checked can be published into a modern framework fed by a headless CMS
instead of the built-in static theme.

```
harness -p flint site stack specs/design.md --out <site dir>        # the model picks the pair; content/stack.json
harness site publish --out <site dir> [--projects <dir>]            # lists what it would download
harness site publish --out <site dir> --yes                         # creates, pushes, builds, checks
```

**Stack choice.** A catalog entry with a `content` section is a content pack: a front-end with an adapter that renders
the harness's page blocks from a CMS API, or a CMS with the matching content model. The harness keeps the packs whose
adapter folder exists, that suit the site kind (content, blog, docs, store, portal: from the spec's words), and whose
front-end reads the CMS within the memory budget (`--budget-mb`, default 4096). The model picks from that shortlist
only (schema enum) and gives a reason. A pick that does not work is sent back once, and then the harness takes the
lightest working pair and records that it did.

**Content contract.** Every CMS pack stores a `pages` collection (slug, file, nav, order, title, description, h1,
intro, and `blocks`: facts, cards, grid with its filter keys, timeline, sections, sources) and a `site` record (name,
description, footNote). Every front-end adapter reads that one shape, so any front-end works with any CMS it lists.

**Publish.** No model call. The harness:
1. creates both projects with `site_template` (pinned upstream, the pack's overlay files and setup command, `npm install`);
2. starts the CMS and creates its local admin with a generated password, kept in the CMS project's `.env`;
3. pushes every page that passes its checks, the sources page and the site record, updating by slug on later runs;
4. builds the front-end with `CMS_URL` set and stops the CMS, even when something failed;
5. checks that every page was built and shows its heading, then runs the browser check, and writes `content/publish.md`.

| pack | role | what |
|---|---|---|
| `cms-payload` | CMS | Payload 3 blank template (SQLite) + `Pages` collection and `Site` global (`stitap-setup.mjs` wires them into `payload.config.ts`) |
| `site-astrowind` | front-end | AstroWind (Astro 7, Tailwind 4) pinned at 14e1a69; demo pages removed; `CmsPage.astro` maps intro→Hero, facts→Stats, cards→Features2, grid→FilterGrid, timeline→Timeline, sections, sources. Text from the CMS is escaped wherever the theme inserts HTML |
| `site-nuxt-ui` | front-end | Nuxt UI landing template (Nuxt 4, Nuxt UI 4) pinned at 891a7a2; Nuxt Content demo removed; `useCms()` reads the CMS on the server while `nuxt generate` prerenders every linked page into `.output/public`; UPageHero with the template's glow, UPageCard grids, UTimeline, filter grid, colour-mode switch |
| `site-next-tailwind` | front-end | Tailwind Next.js starter (Next 15, Tailwind 4) pinned at b45bef6; blog, tags, projects, about and API routes removed; `scripts/cms-sync.mjs` snapshots the CMS into `data/cms.json` before `next build` (static export to `out/`); gradient hero, stat tiles, hover cards, timeline, typography sections |

Each front-end entry names its `build` command and `output` folder; the publish step builds with `CMS_URL` and
`CMS_KIND`, then checks `<output>/index.html` and `<output>/<page>/index.html`. With the default 4,096 MB budget all
three front-ends are offered with `cms-payload`; Next.js (about 2.5 GB to build) drops out below about 3.7 GB.

**Diagnosis.** When the browser check finds a script error on the built site, publish diagnoses it before stopping
the CMS, and writes a "Diagnosis" section in `content/publish.md`:
- React's numbered production errors are decoded (`#418` → hydration failed, server and client disagree);
- the outline of the page the server sent is compared with the page in the browser, and the first difference shown
  (components that change once loaded, such as a theme switch, appear here too);
- the front-end's development server is started on 127.0.0.1 (in the sandbox, reading the running CMS), the same
  pages are checked, and React's full development message, which names the component and shows the server and
  client markup, is quoted.

Measured on the toy-crafts site: the Next.js theme failed hydration on every page. The report showed a Headless UI
dialog (the mobile menu, `unmount={false}`) whose portal the server rendered as a hidden `<span>` and the browser
as a `<div>`. The pack now renders that dialog only in the browser, and all 8 pages pass.

**Sandbox.** Every publish step runs in the profile's terminal backend. With Seatbelt, publish needs network access
and write access to the projects folder and `~/.npm`. It checks this first and says what to add; a separate profile
(e.g. `flint-publish`) keeps the agent's own commands offline. Catalog `pins` set exact versions that fix advisories
in what an upstream ships (cms-payload: next 16.4.6, sharp 0.35.5; site-next-tailwind: next 15.5.29, image-size
2.1.0), and every report lists the advisories that remain (`npm audit`, production dependencies). Dev servers listen
on 127.0.0.1 only.

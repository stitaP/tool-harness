# PrakritTattva: Backend + Staff Console Context (read in phases 12–20)

Phases 00–11 built a static storefront. Phases 12–20 add:
- a **stateless REST API** (Node.js, no framework, no database server),
- an **admin console** (add, change and delete staff and customer users),
- a **CRM** (update stock quantities, see orders and customers),
- a **support portal** (customers raise requests; staff reply, prioritise, assign and close),
- a **customer account and help desk** on the storefront.

Read `docs/00-context.md` too: the storefront rules still apply to all browser code.

---

## 1. Architecture (fixed)

```
Browser (storefront pages, admin/*.html)
   │  fetch() JSON  +  Authorization: Bearer <JWT>
   ▼
server/index.js ──► createApp() (node:http)
   ├─ GET non-/api paths → serveStatic() (provided, blocks server/ data/ tests/ docs/ node_modules/ dotfiles)
   └─ /api/* → router → route handler(ctx) → { status, body } → sendJson()
                                   │
                                   ▼
                       store (JSON files in DATA_DIR, atomic writes)
```
- **Stateless:** the server keeps **no sessions in memory**. Every request carries a signed JWT
  (`signToken` / `verifyToken` in the provided `server/lib/crypto.js`, HS256, 8-hour expiry).
  Any number of server processes can serve requests. Log out = the browser deletes its token.
- **Storage:** one JSON array file per collection in `DATA_DIR` (default `data/`): `users.json`, `inventory.json`,
  `stockLog.json`, `orders.json`, `tickets.json`. Writes go to `<file>.tmp`, then `renameSync` (atomic).
  Node runs your handlers one at a time and the store uses **synchronous** fs calls, so writes never interleave.
- **No new npm dependencies.** Use only Node built-ins (`node:http`, `node:fs`, `node:path`, `node:crypto`, `node:url`).
- **Shared logic:** the server imports the storefront's pure modules: `js/data/products.js`, `js/lib/cart.js`
  (`calculateTotals`, `generateOrderId`, `MAX_QTY`) and `js/lib/validate.js`. Prices are **always** computed on the server.

## 2. Folder additions
```
server/
  lib/crypto.js   PROVIDED: hashPassword, verifyPassword, signToken, verifyToken
  lib/http.js     PROVIDED: readJson, sendJson, sendError, serveStatic, HttpError, MAX_BODY_BYTES
  store.js        createStore(dataDir), COLLECTIONS
  router.js       createRouter()
  auth.js         ROLES, STAFF_ROLES, publicUser, authenticate, requireUser, requireRole
  users.js        validateNewUser, createUserRecord
  inventory.js    seedInventory, inventoryView
  seed.js         seedAdmin(store, {...}) + CLI
  app.js          createApp({ dataDir, jwtSecret, staticDir, tokenTtl })
  index.js        reads env, starts the server
  routes/auth.js users.js inventory.js orders.js tickets.js
admin/            login.html index.html users.html customers.html inventory.html orders.html tickets.html ticket.html
css/admin.css     console styles (admin pages link main.css THEN admin.css)
js/admin/api.js   createApi(), ApiError: the ONE fetch wrapper (storefront and console both use it)
js/admin/session.js  createSession(storage, key), ADMIN_NAV, canAccess, navFor
js/admin/views/   common.js layout.js dashboard.js users.js customers.js inventory.js orders.js tickets.js
js/pages/admin/   boot.js login.js dashboard.js users.js customers.js inventory.js orders.js tickets.js ticket.js
js/components/account.js support.js      (storefront customer area)
account.html support.html               (storefront pages)
data/            created at runtime, git-ignored, NEVER served
```
`js/admin/**` follows the storefront purity rule: no `window.`, `document.` or `localStorage` (tests check this).
Side effects live only in `js/pages/admin/*.js`.

## 3. Roles and permissions
| Role | Console pages | API rights |
|---|---|---|
| `admin` | everything | everything, incl. users |
| `inventory` | dashboard, customers, inventory, orders | stock, stock log, orders (change status), customers |
| `support` | dashboard, customers, orders, tickets | tickets (read, reply, update), orders (read), customers |
| `customer` | none (storefront only) | own orders, own tickets |

**The server enforces every rule.** The console hides links a role cannot use, but that is only convenience.

## 4. API contract (all JSON; errors are `{ "error": "message", "details"?: { field: message } }`)
| Method + path | Who | Success |
|---|---|---|
| GET `/api/health` | public | 200 `{ ok: true }` |
| POST `/api/auth/register` `{name,email,password}` | public | 201 `{ token, user }` (role always `customer`) |
| POST `/api/auth/login` `{email,password}` | public | 200 `{ token, user }`; wrong → 401 "Invalid email or password" |
| GET `/api/me` | any user | 200 `{ user }` |
| GET `/api/users?role=` · POST `/api/users` · PATCH `/api/users/:id` · DELETE `/api/users/:id` | admin | `{ users }` · 201 `{ user }` · `{ user }` · `{ ok: true }` |
| GET `/api/stock` | public | `{ stock: { variantId: number } }` |
| GET `/api/inventory?low=1` | admin, inventory | `{ items, lowStockThreshold: 5 }` |
| PATCH `/api/inventory/:variantId` `{stock}` or `{delta}`, `reason` | admin, inventory | `{ item }` |
| GET `/api/inventory/log?variantId=` | admin, inventory | `{ log }` newest first |
| POST `/api/orders` `{items, customer, coupon}` | public (links customer if logged in) | 201 `{ order }`; 409 not enough stock |
| GET `/api/orders/mine` | any user | `{ orders }` |
| GET `/api/orders?status=` | admin, inventory, support | `{ orders }` newest first |
| PATCH `/api/orders/:id` `{status}` | admin, inventory | `{ order }` (cancel puts stock back) |
| GET `/api/customers` | admin, inventory, support | `{ customers }` with orderCount, totalSpent |
| POST `/api/tickets` | public (uses account name/email if logged in) | 201 `{ ticket }` |
| GET `/api/tickets/mine` | any user | `{ tickets }` |
| GET `/api/tickets?status=&assignee=` | admin, support | `{ tickets }` newest first |
| GET `/api/tickets/:id` | admin, support, or the ticket owner (others → 404) | `{ ticket }` |
| POST `/api/tickets/:id/messages` `{body}` | admin, support, or owner | 201 `{ ticket }` |
| PATCH `/api/tickets/:id` `{status?, priority?, assigneeId?}` | admin, support | `{ ticket }` |

Status codes: 400 validation · 401 no or invalid token · 403 wrong role · 404 not found · 405 wrong method ·
409 conflict (duplicate email, not enough stock) · 413 body > 100 KB · 415 not JSON · 500 unexpected (log the stack, return a generic message).

## 5. Security rules (tests check most of them)
1. Passwords: only `hashPassword()` output is stored (`passwordHash`). **Never** return `passwordHash` in a response:
   always pass users through `publicUser()`.
2. Login errors never say which part was wrong. Emails are stored lowercase.
3. `JWT_SECRET` comes from the environment and must be ≥ 32 characters; the server refuses to start otherwise.
4. Tokens are checked on every request **and** the user must still exist and be `active` (deactivating someone locks them out immediately).
5. Admins cannot delete, demote or deactivate themselves (keeps at least one admin).
6. Browser code escapes all data with `escapeHtml` (ticket messages are user input!).
7. Staff tokens live in `sessionStorage` (cleared when the tab closes); customer tokens in `localStorage`.
8. `data/` and `.env` are git-ignored and never served.
9. In production, run behind HTTPS (a reverse proxy such as Caddy or Nginx) and back up `data/` daily.

## 6. Handler pattern (use it everywhere)
```js
router.add('PATCH', '/api/inventory/:variantId', (ctx) => {
  const me = requireRole(ctx, 'admin', 'inventory');          // throws HttpError 401/403
  const item = ctx.store.get('inventory', ctx.params.variantId);
  if (!item) throw new HttpError(404, 'Variant not found');
  // validate ctx.body … throw new HttpError(400, 'message', details?)
  return { status: 200, body: { item } };
});
```
`ctx = { req, res, params, query (URLSearchParams), body, store, config: { jwtSecret, tokenTtl }, user (or null) }`.

## 7. Browser pattern for API calls (console and storefront)
```js
try {
  const { items } = await api.listInventory();
  mount.innerHTML = renderInventoryTable(items);
} catch (err) {                       // err is ApiError: err.status, err.message, err.details
  mount.innerHTML = renderAlert(err.message);
}
```
`err.status === 0` means the server is not reachable (for example, the site was opened with python's static server).


# PrakritTattva: Project Context (read this first, every phase)

You are building **PrakritTattva**, an e-commerce website for organic Indian groceries
(dal, rice, atta, oils and ghee, spices, dry fruits, health foods, combos).
Theme: **forest green + light green**, earthy, clean and trustworthy.

This file is the single source of truth. Each phase file (`docs/phase-XX.md`) says
exactly what to build in that phase. **Build only the current phase.**

---

## 1. Tech stack (fixed, do not change)

- Plain **HTML5 + CSS3 + vanilla JavaScript (ES modules)**. No frameworks, no build step, no TypeScript.
- No CSS frameworks (no Bootstrap or Tailwind). No jQuery.
- Only runtime dependency: Google Fonts (**Lora** for headings, **DM Sans** for body).
- Tests: Node's built-in test runner (`node --test`) + `jsdom` (already in package.json).
- Local preview: `python3 -m http.server 8000`, then open http://localhost:8000
- Cart and orders are stored in `localStorage`. There is **no backend** and no real payment.

## 2. Folder structure (final state; create files only when your phase asks)

```
index.html shop.html product.html cart.html checkout.html order-success.html
about.html contact.html blog.html article.html faq.html policy.html 404.html styleguide.html
css/
  main.css                 <- only @import lines, fixed order
  tokens.css               <- ALL colors, fonts, spacing, radius, shadows (CSS custom properties)
  base.css                 <- reset, typography, links, focus, reduced motion
  layout.css               <- .container, .section, .grid, header, footer
  utilities.css            <- .u-* helpers (the only file allowed to use !important)
  components/buttons.css badges.css forms.css rating.css product-card.css
             slider.css accordion.css tabs.css toast.css qty.css breadcrumb.css
  pages/home.css shop.css product.css cart.css content.css
js/
  data/categories.js products.js content.js states.js
  lib/format.js dom.js url.js catalog.js cart.js validate.js order.js
      icons.js             <- PROVIDED, do not edit. icon('cart'), icon('star', {size:16, className:'star star--full'})
  components/header.js footer.js toast.js rating.js productCard.js slider.js sections.js
             breadcrumb.js shopView.js qty.js tabs.js productDetail.js cartView.js
             formUtils.js accordion.js content.js
  pages/app.js             <- shared boot: header, footer, cart, toast
  pages/<page>.js          <- one entry script per HTML page (side effects live ONLY here)
assets/img/                <- PROVIDED SVG placeholders (do not create images)
tests/                     <- PROVIDED tests. NEVER edit tests.
docs/                      <- specs + PROGRESS.md
```

Provided images: `assets/img/cat-<category-slug>.svg` (10, also used as product images),
`hero-1.svg hero-2.svg hero-3.svg` (1600×700), `blog-placeholder.svg recipe-placeholder.svg video-poster.svg` (800×450),
`logo-mark.svg favicon.svg` (64×64).

## 2b. Phase map (one Hermes session per phase)

| Phase | Builds | Test file |
|---|---|---|
| 00 | Scaffold: folders, empty CSS files, main.css, README, .gitignore | phase-00 |
| 01 | Design system: tokens, base, utilities, buttons, badges, forms, rating + styleguide.html | phase-01 |
| 02 | Data (categories, 28 products) + format/dom/url helpers | phase-02 |
| 03 | Catalog, cart and validation logic (pure JS) | phase-03 |
| 04 | Header, footer, layout.css, all 13 page shells, app.js | phase-04 |
| 05 | Home A: rating, product card, toast, hero slider, category grid, product rails | phase-05 |
| 06 | Home B: why-us, testimonials, blog cards, trust strip, video, CTA band | phase-06 |
| 07 | Shop page: filters, sort, search, pagination, breadcrumb | phase-07 |
| 08 | Product page: variants, qty stepper, tabs, related products | phase-08 |
| 09 | Cart, checkout, order success | phase-09 |
| 10 | About, contact, blog, article, FAQ, policies, 404 | phase-10 |
| 11 | QA: links, SEO, a11y, code quality, README, sitemap | phase-11 |
| 12–20 | Backend API, admin console, CRM, support portal, customer area: see `docs/00-backend-context.md` | phase-12…20 |

## 3. Design tokens (define exactly these in `css/tokens.css` on `:root`)

| Token | Value | Use |
|---|---|---|
| `--color-forest-900` | `#133A22` | footer bg, darkest text on light green |
| `--color-forest-800` | `#1F5132` | PRIMARY: buttons, header nav bar, headings accent |
| `--color-forest-700` | `#246B42` | links, success |
| `--color-forest-500` | `#2E7D4F` | hover tints, icons |
| `--color-leaf-300` | `#A8D5A2` | light green accents, borders on hover, footer links |
| `--color-leaf-100` | `#E6F4E2` | section background tint, badges |
| `--color-leaf-50` | `#F4FAF2` | card hover bg, subtle panels |
| `--color-cream` | `#FBFAF5` | page background |
| `--color-white` | `#FFFFFF` | cards, inputs |
| `--color-ink-900` | `#1B2A20` | body text |
| `--color-ink-600` | `#4A5A4F` | secondary text |
| `--color-ink-400` | `#5E6E63` | muted text, placeholders |
| `--color-border` | `#D7E3D3` | borders, dividers |
| `--color-sale` | `#B8472A` | discount badge, % OFF |
| `--color-gold` | `#D99A1E` | rating stars |
| `--color-error` | `#B3261E` | form errors |
| `--font-heading` | `"Lora", Georgia, serif` | h1–h4, prices |
| `--font-body` | `"DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif` | everything else |
| `--space-1` … `--space-16` | 4px, 8px, 12px, 16px, 20px, 24px, 32px, 40px, 48px, 64px (keys 1,2,3,4,5,6,8,10,12,16) | margins/paddings/gaps |
| `--radius-sm` / `--radius-md` / `--radius-lg` / `--radius-pill` | 6px / 12px / 20px / 999px | corners |
| `--shadow-sm` | `0 1px 3px rgba(19, 58, 34, 0.08)` | cards |
| `--shadow-md` | `0 8px 24px rgba(19, 58, 34, 0.12)` | card hover, dropdowns |
| `--container-max` | `1240px` | page width |
| `--header-height` | `72px` | sticky header |
| `--transition` | `180ms ease` | all hover/focus transitions |

Font sizes use `clamp()` tokens: `--fs-xs: 0.75rem; --fs-sm: 0.875rem; --fs-base: 1rem;
--fs-lg: 1.125rem; --fs-xl: 1.375rem; --fs-2xl: clamp(1.5rem, 1.2rem + 1.2vw, 2rem);
--fs-3xl: clamp(1.875rem, 1.4rem + 2vw, 2.75rem); --fs-hero: clamp(2.25rem, 1.6rem + 3vw, 3.5rem);`

## 4. CSS rules (tests enforce the starred ones)

1. ★ Hex colors appear **only in tokens.css**. Everywhere else use `var(--color-…)`.
2. ★ **No ID selectors** in CSS (`#x { }` is forbidden). Style classes only.
3. ★ `!important` only in `utilities.css`.
4. Naming: **BEM**: `.block`, `.block__element`, `.block--modifier`. One block per component file.
5. State classes: `.is-open`, `.is-active`, `.is-hidden`, `.is-invalid`. JS hooks use `data-js="…"`
   or `data-action="…"`. **Never style `data-js`.**
6. **Mobile-first**. Only `min-width` media queries at **480px, 768px, 1024px, 1280px**
   (CSS variables cannot be used inside media queries; write the px values).
7. Layout: **CSS Grid** for 2D grids (product grids, footer columns); **Flexbox** for 1D rows
   (header, button groups). Product grid (in layout.css): `grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: var(--space-4);`
   (2 columns on phones); at `min-width: 1024px` change to `minmax(220px, 1fr)` and `gap: var(--space-6)`.
8. Max selector depth 2 (for example `.product-card__title a`). No `>` chains longer than 2.
9. Every interactive element has `:hover` and `:focus-visible` styles. Focus ring:
   `outline: 3px solid var(--color-leaf-300); outline-offset: 2px;`
10. Transitions use `var(--transition)`; wrap motion in `@media (prefers-reduced-motion: no-preference)`
    or disable it in `@media (prefers-reduced-motion: reduce)`.
11. Images: `max-width: 100%; height: auto; display: block;` and `aspect-ratio` on media boxes
    (product image `1 / 1`, hero `16 / 7` on desktop and `4 / 5` on mobile, blog `16 / 9`).
12. ★ No `style="…"` attributes and no `onclick=` style attributes in HTML.

## 5. JavaScript rules

1. Every file is an ES module (`export` / `import`, with the `.js` extension in import paths).
2. **Files in `js/lib`, `js/data`, `js/components` have NO side effects on import.** They must not
   touch `window`, `document` or `localStorage` at the top level. They export functions only.
   (Tests import them in Node.)
3. DOM helpers take a root element parameter and use `root.ownerDocument` if they need `document`
   (and `root.ownerDocument.defaultView` for `setTimeout` / `setInterval`). The words `window.`,
   `document.` and `localStorage` must NOT appear in `js/lib`, `js/data` or `js/components` (a test checks this).
4. `render*()` functions **return HTML strings**. `init*(root)` functions attach event listeners.
5. Always escape data inserted into HTML with `escapeHtml()` from `js/lib/dom.js`.
6. `js/pages/<page>.js` is the only place that uses `document`, `window`, `localStorage` and
   calls `render*()` / `init*()`.
7. Use `const` / `let`, arrow functions, template literals, and named exports only (no default exports).
8. Prices are numbers in rupees (e.g. `349`). Display with `formatINR()` which gives `₹349.00`.

## 6. Brand content

- Name: **PrakritTattva**. Tagline: **"Pure by Nature, Rooted in Tradition"**.
- Announcement bar: **"Flat 10% off on your first order: use code PRAKRIT10 · Free delivery above ₹499"**
- Voice: warm, honest, simple English. No medical claims.
- Write **original** copy. Do not copy text from any other brand's website.
- Certifications are **placeholders** labelled "Certification placeholder". Do not claim real certificates.

## 7. How each phase works (the loop)

1. Read `docs/00-context.md` (this file), `docs/PROGRESS.md` and the phase file. Read other files **only**
   if the phase file lists them under "Files to read".
2. Create or modify only the files listed in the phase.
3. Run the phase test: `node --test tests/phase-XX.test.js`
4. If a test fails, read the failure message, fix **your code** (never the tests), and run again.
5. When green, run `npm test` to make sure earlier phases still pass.
6. Append 3–6 lines to `docs/PROGRESS.md`: phase number, files created, exported function names, notes.
7. Stop. Do not start the next phase.

**Editing rule:** when a phase says *add to* or *append to* an existing file, keep everything already
in it. Never delete working code from earlier phases. Never rewrite a whole file just to add one function.


# IDEA.md

Creating a e-commerce website


# PrakritTattva: Progress Log

Each phase appends a short entry below (phase number, files created, exported functions, notes).


# Phase 00: Scaffold

**Goal:** create the empty project skeleton so every later phase has a place to put code.
**Test:** `node --test tests/phase-00.test.js`
**Files to read:** `docs/00-context.md` only.

## Already provided (do not recreate)
`package.json`, `tests/`, `docs/`, `assets/img/*.svg`, `js/lib/icons.js`.
If `node_modules/` is missing, run `npm install` first.

## Tasks

### 1. Create folders
```
css/components  css/pages  js/data  js/lib  js/components  js/pages
```
(`assets/img`, `docs`, `tests` already exist.)

### 2. Create each CSS file with ONLY a one-line header comment
Every file starts with `/* <path>: <purpose> */`. For example `css/components/buttons.css`:
```css
/* components/buttons.css: .btn block (primary, secondary, ghost, sizes) */
```
Create these 20 files (paths relative to `css/`):
```
tokens.css  base.css  layout.css  utilities.css
components/buttons.css  components/badges.css  components/forms.css  components/rating.css
components/product-card.css  components/slider.css  components/accordion.css  components/tabs.css
components/toast.css  components/qty.css  components/breadcrumb.css
pages/home.css  pages/shop.css  pages/product.css  pages/cart.css  pages/content.css
```

### 3. `css/main.css`: import order is part of the architecture
Tokens first (variables), then base, then layout, then components, then pages, then utilities LAST
(so utilities can override). Write exactly:
```css
/* main.css: the only stylesheet linked from HTML. Order matters. */
@import url("tokens.css");
@import url("base.css");
@import url("layout.css");
@import url("components/buttons.css");
@import url("components/badges.css");
@import url("components/forms.css");
@import url("components/rating.css");
@import url("components/product-card.css");
@import url("components/slider.css");
@import url("components/accordion.css");
@import url("components/tabs.css");
@import url("components/toast.css");
@import url("components/qty.css");
@import url("components/breadcrumb.css");
@import url("pages/home.css");
@import url("pages/shop.css");
@import url("pages/product.css");
@import url("pages/cart.css");
@import url("pages/content.css");
@import url("utilities.css");
```

### 4. `.gitignore`
```
node_modules/
.DS_Store
```

### 5. `README.md` (short now; completed in Phase 11)
Must contain the word **PrakritTattva**, a "Run" line with `python3 -m http.server 8000`
and a "Test" line with `npm test`.

### 6. `docs/PROGRESS.md`
Append:
```
## Phase 00: Scaffold
- Created folders, 20 empty CSS files, css/main.css import order, README, .gitignore
```

## Done when
`node --test tests/phase-00.test.js` shows `# fail 0`.

## Hermes prompt (paste this)
> Read docs/00-context.md, docs/PROGRESS.md and docs/phase-00.md. Do ONLY Phase 00 exactly as written.
> Run `npm install` if node_modules is missing, then run `node --test tests/phase-00.test.js`,
> fix failures in your files (never edit tests) until it passes, update docs/PROGRESS.md, then stop.


# Phase 01: Design System

**Goal:** build the visual foundation (tokens, reset, typography, buttons, badges, form fields, rating)
and a `styleguide.html` page that shows them all.
**Test:** `node --test tests/phase-01.test.js`
**Files to read:** `docs/00-context.md` (section 3 has every token value).
**Files to write:** `css/tokens.css`, `css/base.css`, `css/utilities.css`, `css/components/buttons.css`,
`css/components/badges.css`, `css/components/forms.css`, `css/components/rating.css`,
`css/pages/content.css` (swatch styles only), `styleguide.html`.

Keep the header comment on line 1 of every CSS file.

---

## 1. `css/tokens.css`
One `:root { … }` block containing **every** token from the table in 00-context.md section 3,
with the exact values, plus the `--fs-*` font-size tokens. Group them with comments:
`/* Colors */`, `/* Typography */`, `/* Spacing */`, `/* Radius & shadow */`, `/* Layout */`.
This is the **only** CSS file allowed to contain hex colors.

## 2. `css/base.css`: reset and typography
Write these rules in this order:
1. `*, *::before, *::after { box-sizing: border-box; }` and `* { margin: 0; }`
2. `html { -webkit-text-size-adjust: 100%; scroll-padding-top: var(--header-height); }`
3. `body`: `font-family: var(--font-body); font-size: var(--fs-base); line-height: 1.6;
   color: var(--color-ink-900); background-color: var(--color-cream); -webkit-font-smoothing: antialiased;`
4. `h1, h2, h3, h4`: `font-family: var(--font-heading); line-height: 1.2; color: var(--color-forest-900); font-weight: 600;`
   Then sizes: h1 `--fs-3xl`, h2 `--fs-2xl`, h3 `--fs-xl`, h4 `--fs-lg`.
5. `p { max-width: 70ch; }`
6. `img, svg, video { max-width: 100%; height: auto; display: block; }`
7. Links: `a { color: var(--color-forest-700); text-underline-offset: 3px; }`, `a:hover { color: var(--color-forest-900); }`
8. `button, input, select, textarea { font: inherit; color: inherit; }` and `button { cursor: pointer; }`
9. `ul[class], ol[class] { list-style: none; padding: 0; }` (lists with a class are unstyled)
10. Focus: `:focus-visible { outline: 3px solid var(--color-leaf-300); outline-offset: 2px; }`
11. Reduced motion:
```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms; transition-duration: 0.01ms; scroll-behavior: auto; }
}
```

## 3. `css/utilities.css`
Only file where `!important` is allowed. Create:
- `.u-visually-hidden`: the standard screen-reader-only pattern (position absolute, 1px × 1px, overflow hidden,
  `clip: rect(0, 0, 0, 0)`, white-space nowrap, border 0), every declaration with `!important`.
- `.u-text-center { text-align: center !important; }`
- `.u-mt-0 { margin-top: 0 !important; }`
- `.u-hidden { display: none !important; }`

## 4. `css/components/buttons.css`: `.btn` block (BEM)
Base `.btn`: `display: inline-flex; align-items: center; justify-content: center; gap: var(--space-2);
min-height: 44px` (touch target), `padding: var(--space-3) var(--space-6); border: 2px solid transparent;
border-radius: var(--radius-pill); font-weight: 600; font-size: var(--fs-sm); text-decoration: none;
transition: background-color var(--transition), color var(--transition), border-color var(--transition);`

| Modifier | Default | `:hover` |
|---|---|---|
| `.btn--primary` | bg `--color-forest-800`, text `--color-white` | bg `--color-forest-900` |
| `.btn--secondary` | bg `--color-leaf-100`, text `--color-forest-800`, border `--color-leaf-300` | bg `--color-leaf-300` |
| `.btn--ghost` | transparent bg, text + border `--color-forest-800` | bg `--color-forest-800`, text white |
| `.btn--sm` | min-height 36px, padding `var(--space-2) var(--space-4)` | |
| `.btn--lg` | min-height 52px, padding `var(--space-4) var(--space-8)`, font-size `--fs-base` | |
| `.btn--block` | `width: 100%` | |

Also: `.btn:focus-visible { outline: 3px solid var(--color-leaf-300); outline-offset: 2px; }` and
`.btn:disabled { opacity: 0.5; cursor: not-allowed; }` (disabled must not change color on hover:
use `.btn--primary:hover:not(:disabled)` for hover rules, or reset in `.btn:disabled`).

## 5. `css/components/badges.css`
`.badge`: inline-block, padding `2px var(--space-2)`, radius pill, font-size `--fs-xs`, weight 700,
uppercase, letter-spacing 0.02em.
- `.badge--sale`: bg `--color-sale`, text white (for "18% OFF")
- `.badge--organic`: bg `--color-leaf-100`, text `--color-forest-800`
- `.badge--new`: bg `--color-forest-800`, text white

## 6. `css/components/forms.css`
Field pattern used by every form on the site:
```html
<div class="field">
  <label class="field__label" for="x">Label</label>
  <input class="field__input" id="x" name="x" aria-describedby="x-error">
  <p class="field__error" id="x-error"></p>
</div>
```
- `.field`: `display: grid; gap: var(--space-1);`
- `.field__label`: weight 600, `--fs-sm`
- `.field__input` (inputs, selects, textareas): width 100%, min-height 44px, padding `var(--space-2) var(--space-3)`,
  border `1px solid var(--color-border)`, radius `--radius-sm`, bg white, transition border-color.
  `:hover` border `--color-leaf-300`; `:focus-visible` outline leaf-300 + border `--color-forest-700`.
- `.field__error`: color `--color-error`, `--fs-sm`, `min-height: 1.2em` (so layout does not jump).
- `.field.is-invalid .field__input { border-color: var(--color-error); }`
- `.checkbox`: inline-flex, align center, gap `--space-2` (for radio/checkbox + text).

## 7. `css/components/rating.css`
- `.rating`: inline-flex, align center, gap `--space-1`
- `.rating__stars`: inline-flex, `color: var(--color-gold)` (icons use currentColor)
- `.rating__count`: `--fs-sm`, color `--color-ink-600`

## 8. Swatch styles in `css/pages/content.css` (for the styleguide)
`.swatch-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: var(--space-4); }`
`.swatch`: aspect-ratio `1 / 1`, radius `--radius-md`, border `1px solid var(--color-border)`, padding `--space-2`,
font-size `--fs-xs`, display flex, align-items end.
One modifier per color token, using the variable (no hex!):
`.swatch--forest-900 { background: var(--color-forest-900); color: var(--color-white); }` … for all 16 colors.

## 9. `styleguide.html`
A developer page (not linked from the site). Skeleton:
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Styleguide | PrakritTattva</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Lora:wght@500;600;700&display=swap">
  <link rel="stylesheet" href="css/main.css">
</head>
<body> … </body>
</html>
```
Body sections (each `<section>` with an `<h2>`):
1. `<h1>PrakritTattva Styleguide</h1>`
2. **Colors**: `<div class="swatch-grid">` with 16 `<div class="swatch swatch--NAME">--color-NAME</div>`
3. **Typography**: one h2, h3, h4 and a paragraph
4. **Buttons**: `.btn--primary`, `.btn--secondary`, `.btn--ghost`, `.btn--sm`, `.btn--lg`, and a
   disabled one: `<button class="btn btn--primary" type="button" disabled>Disabled</button>`
5. **Badges**: sale ("18% OFF"), organic ("Organic"), new ("New")
6. **Form**: one complete `.field` (email input) and one `.field is-invalid` with an error message
7. **Rating**: static markup `<span class="rating"><span class="rating__stars">★★★★☆</span><span class="rating__count">(212)</span></span>`

Never use `style="…"` attributes.

## Done when
`node --test tests/phase-01.test.js` passes and `npm test` shows no failures from phase 00.
Open http://localhost:8000/styleguide.html to eyeball it.

## Hermes prompt
> Read docs/00-context.md, docs/PROGRESS.md and docs/phase-01.md. Do ONLY Phase 01.
> Run `node --test tests/phase-01.test.js`, fix your files until it passes, run `npm test`,
> append a Phase 01 entry to docs/PROGRESS.md, then stop.


# Phase 02: Product Data + Small Helpers

**Goal:** create the catalog data and three tiny helper modules. Pure JavaScript, no DOM.
**Test:** `node --test tests/phase-02.test.js`
**Files to read:** `docs/00-context.md`.
**Files to write:** `js/data/categories.js`, `js/data/products.js`, `js/lib/format.js`, `js/lib/dom.js`, `js/lib/url.js`.

---

## 1. `js/data/categories.js`
```js
export const categories = [ { slug, name, description, image }, … ];
```
Exactly these 10, **in this order**. `image` is always `assets/img/cat-<slug>.svg`.
`description` is one original sentence of at least 20 characters.

| slug | name |
|---|---|
| pulses-dal | Pulses & Dal |
| rice | Rice & Rice Products |
| flours | Flours & Atta |
| oils-ghee | Oils & Ghee |
| spices | Spices & Masalas |
| dry-fruits | Dry Fruits & Nuts |
| sweeteners | Salt, Sugar & Jaggery |
| health-foods | Health Foods |
| ready-to-cook | Ready to Cook |
| combos | Combos & Gift Packs |

## 2. `js/data/products.js`
```js
export const products = [ /* 28 objects, ids p01..p28 in order */ ];
```
### Product object shape (every field required)
```js
{
  id: 'p01',                          // p01..p28
  slug: 'organic-toor-dal',           // lowercase-kebab, unique
  name: 'Organic Toor Dal',
  category: 'pulses-dal',             // a category slug
  image: 'assets/img/cat-pulses-dal.svg',   // ALWAYS assets/img/cat-<category>.svg
  description: 'Unpolished toor dal …',     // 1–2 original sentences, at least 40 characters
  highlights: ['…', '…', '…'],        // exactly 3 short bullet points (under 50 chars each)
  rating: 4.6,                        // from the table
  reviewCount: 212,                   // from the table
  isBestseller: true,                 // true ONLY for p01 p05 p08 p11 p12 p14
  badges: ['Organic'],                // use ['Organic'] for all; combos use ['Value Pack']
  variants: [
    { id: 'p01-500g', label: '500 g', price: 135, mrp: 165, stock: 25 },
    { id: 'p01-1kg',  label: '1 kg',  price: 259, mrp: 310, stock: 25 },
  ],
}
```
**Variant id rule:** `<productId>-<label without spaces, lowercase>`:
`'500 g' → p01-500g`, `'1 kg' → p01-1kg`, `'500 ml' → p12-500ml`, `'1 L' → p12-1l`, `'1 pack' → p26-1pack`.
**Stock:** `25` for every variant, except **p19 → `stock: 0`** (out-of-stock example).
Write descriptions in your own words: warm, factual, **no health or medical claims**.
Do not mention "ghee" in the description of any product except p12 and the combos.

### Product table (variants are `label:price:mrp`, separated by commas)
| id | slug | name | category | variants | rating | reviews |
|---|---|---|---|---|---|---|
| p01 | organic-toor-dal | Organic Toor Dal | pulses-dal | 500 g:135:165, 1 kg:259:310 | 4.6 | 212 |
| p02 | organic-moong-dal | Organic Yellow Moong Dal | pulses-dal | 500 g:149:170, 1 kg:289:330 | 4.5 | 148 |
| p03 | organic-chana-dal | Organic Chana Dal | pulses-dal | 500 g:119:135 | 4.4 | 96 |
| p04 | organic-rajma-chitra | Organic Rajma Chitra | pulses-dal | 500 g:169:189 | 4.5 | 77 |
| p05 | traditional-basmati-rice | Organic Traditional Basmati Rice | rice | 1 kg:280:299, 5 kg:1290:1450 | 4.7 | 310 |
| p06 | sona-masoori-rice | Organic Sona Masoori Rice | rice | 1 kg:139:150, 5 kg:649:720 | 4.4 | 88 |
| p07 | organic-red-poha | Organic Red Poha | rice | 500 g:89:99 | 4.3 | 41 |
| p08 | whole-wheat-atta | Organic Whole Wheat Atta | flours | 1 kg:89:99, 5 kg:419:465 | 4.6 | 402 |
| p09 | organic-besan | Organic Besan | flours | 500 g:109:125 | 4.5 | 120 |
| p10 | organic-ragi-flour | Organic Ragi Flour | flours | 500 g:99:115 | 4.4 | 64 |
| p11 | cold-pressed-mustard-oil | Cold Pressed Mustard Oil | oils-ghee | 1 L:349:349 | 4.6 | 189 |
| p12 | a2-cow-ghee | A2 Desi Cow Ghee | oils-ghee | 500 ml:899:999, 1 L:1699:1899 | 4.8 | 265 |
| p13 | cold-pressed-groundnut-oil | Cold Pressed Groundnut Oil | oils-ghee | 1 L:399:449 | 4.5 | 92 |
| p14 | organic-turmeric-powder | Organic Turmeric Powder | spices | 200 g:99:115 | 4.7 | 230 |
| p15 | organic-red-chilli-powder | Organic Red Chilli Powder | spices | 200 g:95:110 | 4.4 | 76 |
| p16 | organic-garam-masala | Organic Garam Masala | spices | 100 g:129:145 | 4.6 | 58 |
| p17 | roasted-makhana | Roasted Makhana | dry-fruits | 100 g:199:229, 250 g:469:525 | 4.5 | 144 |
| p18 | premium-almonds | Premium Almonds | dry-fruits | 250 g:329:375 | 4.6 | 101 |
| p19 | whole-cashews-w320 | Whole Cashews W320 | dry-fruits | 250 g:379:420 (stock 0) | 4.5 | 83 |
| p20 | organic-jaggery-powder | Organic Jaggery Powder | sweeteners | 500 g:99:110 | 4.5 | 97 |
| p21 | pink-rock-salt | Pink Rock Salt | sweeteners | 1 kg:89:99 | 4.3 | 52 |
| p22 | organic-chia-seeds | Organic Chia Seeds | health-foods | 200 g:179:210 | 4.4 | 66 |
| p23 | roasted-flax-seeds | Roasted Flax Seeds | health-foods | 200 g:99:120 | 4.3 | 39 |
| p24 | vegetable-dalia-mix | Vegetable Dalia Mix | ready-to-cook | 300 g:119:135 | 4.2 | 28 |
| p25 | moong-dal-khichdi-mix | Moong Dal Khichdi Mix | ready-to-cook | 300 g:129:145 | 4.3 | 34 |
| p26 | rasoi-essentials-combo | Rasoi Essentials Combo | combos | 1 pack:1899:2240 | 4.7 | 56 |
| p27 | festive-gift-hamper | Festive Gift Hamper | combos | 1 pack:2499:2899 | 4.8 | 41 |
| p28 | healthy-snacking-combo | Healthy Snacking Combo | combos | 1 pack:999:1180 | 4.6 | 37 |

Tip: write the file in two edits (p01–p14, then p15–p28) to keep each edit small.

## 3. `js/lib/format.js`
```js
export function formatINR(amount)            // Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR',
                                             //   minimumFractionDigits: 2, maximumFractionDigits: 2 })
                                             // 349 → '₹349.00', 2903 → '₹2,903.00', 123456.5 → '₹1,23,456.50'
export function discountPercent(mrp, price)  // Math.round((mrp - price) / mrp * 100); return 0 if !mrp or mrp <= price
export function pluralize(n, word)           // (1,'item') → '1 item', (0,'item') → '0 items'
```
Create the `Intl.NumberFormat` object once at module level (that is not a side effect on the page).

## 4. `js/lib/dom.js`
```js
export function escapeHtml(value)  // null/undefined → ''. Otherwise String(value) with
                                   // & → &amp;  < → &lt;  > → &gt;  " → &quot;  ' → &#39;
export function qs(root, selector)   // root.querySelector(selector)
export function qsa(root, selector)  // Array.from(root.querySelectorAll(selector))  (a real Array)
```

## 5. `js/lib/url.js`
```js
export const SORT_OPTIONS = [
  { value: 'featured',   label: 'Featured' },
  { value: 'price-asc',  label: 'Price: Low to High' },
  { value: 'price-desc', label: 'Price: High to Low' },
  { value: 'rating',     label: 'Top Rated' },
  { value: 'name',       label: 'Name: A to Z' },
];
export function getParam(search, name)     // new URLSearchParams(search).get(name)  → string or null
export function buildUrl(path, params = {})
  // Skip values that are null, undefined or ''. Keep insertion order. Use URLSearchParams (space → '+').
  // buildUrl('shop.html', { category: 'rice', q: '', sort: 'price-asc', page: null }) → 'shop.html?category=rice&sort=price-asc'
  // buildUrl('shop.html', {}) → 'shop.html'
export function parseShopParams(search)
  // → { category: string|null, q: string (trimmed, '' default), sort: one of SORT_OPTIONS values (default 'featured'),
  //     page: integer >= 1 (default 1; invalid or < 1 → 1) }
```

## Done when
`node --test tests/phase-02.test.js` passes and `npm test` has no failures from earlier phases.

## Hermes prompt
> Read docs/00-context.md, docs/PROGRESS.md and docs/phase-02.md. Do ONLY Phase 02.
> Write products.js in two edits. Run `node --test tests/phase-02.test.js` until it passes, then `npm test`,
> append a Phase 02 entry to docs/PROGRESS.md, then stop.


# Phase 03: Catalog, Cart and Validation Logic

**Goal:** all business logic as pure, testable functions. No DOM, no `localStorage` (the cart receives a
`storage` object as a parameter).
**Test:** `node --test tests/phase-03.test.js`
**Files to read:** `docs/00-context.md`, `js/data/products.js` (first 40 lines only, to see the shape).
**Files to write:** `js/lib/catalog.js`, `js/lib/cart.js`, `js/lib/validate.js`.

---

## 1. `js/lib/catalog.js`
```js
import { products } from '../data/products.js';
import { categories } from '../data/categories.js';
```
Every function that takes `list` uses `list = products` as the default parameter.

| Function | Behaviour |
|---|---|
| `getProductById(id, list)` | the product or `null` |
| `getProductBySlug(slug, list)` | the product or `null` |
| `getCategoryBySlug(slug)` | the category or `null` |
| `getProductsByCategory(slug, list)` | products in that category (original order) |
| `getBestsellers(list)` | `isBestseller === true` |
| `getCombos(list)` | `category === 'combos'` |
| `minPrice(product)` | lowest variant `price` |
| `getDefaultVariant(product)` | first variant with `stock > 0`, otherwise `variants[0]` |
| `searchProducts(query, list)` | trim + lowercase the query; `''` returns a copy of all; else keep products whose `name` or `description` (lowercased) includes it |
| `sortProducts(list, sort)` | returns a **new** array (never `list.sort()` directly: copy with `[...list]` first). `'price-asc'` / `'price-desc'` by `minPrice`; `'rating'` by rating desc, then reviewCount desc; `'name'` by `a.name.localeCompare(b.name)`; anything else → original order |
| `filterProducts(list, { category = null, q = '' } = {})` | filter by category (if given), then `searchProducts(q, filtered)` |
| `getRelated(product, n = 4, list)` | up to `n` products, no duplicates, never the product itself: first same category, then bestsellers, then any others |
| `paginate(list, page, perPage)` | `totalPages = max(1, ceil(total / perPage))`; clamp page to `1..totalPages`; return `{ items, page, totalPages, total }` |

## 2. `js/lib/cart.js`
```js
import { products } from '../data/products.js';
export const CART_KEY = 'pt_cart_v1';
export const MAX_QTY = 10;
export const FREE_SHIPPING_MIN = 499;
export const SHIPPING_FEE = 49;
export const COUPONS = { PRAKRIT10: { percent: 10, max: 200 } };
export const round2 = (n) => Math.round(n * 100) / 100;
```
**Round every money value with `round2`** (floating-point: `518 * 0.1` is `51.800000000000004`).

### `createCart(storage)` → cart object
`storage` has `getItem(key)` / `setItem(key, value)` (it is `localStorage` in the browser, a fake in tests).
- On creation, load `JSON.parse(storage.getItem(CART_KEY))`. If it throws or is not an array, use `[]`.
- Items look like `{ productId, variantId, qty }`. A line is identified by `variantId`.
- After every change, save with `storage.setItem(CART_KEY, JSON.stringify(items))`.

| Method | Behaviour |
|---|---|
| `getItems()` | a **copy**: `items.map((i) => ({ ...i }))` |
| `add(productId, variantId, qty = 1)` | ignore if `qty < 1`; if the variant exists add to its qty; else push a new line; cap at `MAX_QTY` |
| `setQty(variantId, qty)` | `qty <= 0` removes the line; otherwise set, capped at `MAX_QTY` |
| `remove(variantId)` | remove the line |
| `clear()` | empty the cart |
| `count()` | sum of all `qty` |

### `calculateTotals(items, list = products, couponCode = '')`
1. For each item find product and variant; **skip** it if either is missing.
   Line = `{ product, variant, qty, lineTotal: round2(variant.price * qty) }`.
2. `subtotal` = sum of lineTotal; `mrpTotal` = sum of `variant.mrp * qty`; `savings = mrpTotal - subtotal`.
3. Coupon: `code = couponCode.trim().toUpperCase()`. If `code === ''` → `coupon = null`.
   Otherwise `coupon = { code, valid: code in COUPONS }`.
   If valid: `discount = round2(min(max, subtotal * percent / 100))`, else `0`.
4. `shipping = 0` if `subtotal === 0` **or** `subtotal - discount >= FREE_SHIPPING_MIN`, else `SHIPPING_FEE`.
5. `total = round2(subtotal - discount + shipping)`.
Return `{ lines, subtotal, mrpTotal, savings, discount, shipping, total, coupon }`.

Worked example: 2 × p01-1kg (259) with `PRAKRIT10` → subtotal 518, discount 51.8, 466.2 < 499 so shipping 49, total 515.2.

### `generateOrderId(date, rand)`
`'PT-' + YYYYMMDD (local date, zero-padded) + '-' + String(Math.floor(rand() * 10000)).padStart(4, '0')`.
`generateOrderId(new Date(2026, 8, 5), () => 0.0421)` → `'PT-20260905-0421'`.

## 3. `js/lib/validate.js`
```js
export const isRequired = (v) => typeof v === 'string' && v.trim().length > 0;
export const isValidEmail = (v) => /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/.test(v || '');
export function isValidPhone(v)    // remove spaces, then remove a leading '+91' or '0', then /^[6-9]\d{9}$/
export const isValidPincode = (v) => /^[1-9]\d{5}$/.test(String(v || ''));
```
### `validateCheckout(data)` → `{ field: message }` (empty object `{}` when valid)
| field | rule | message |
|---|---|---|
| fullName | required, trimmed length ≥ 2 | Please enter your full name. |
| phone | `isValidPhone` | Enter a valid 10-digit mobile number. |
| email | `isValidEmail` | Enter a valid email address. |
| address | required, trimmed length ≥ 10 | Enter your full address (at least 10 characters). |
| city | required | Please enter your city. |
| state | required | Please select your state. |
| pincode | `isValidPincode` | Enter a valid 6-digit pincode. |
| payment | `'cod'` or `'upi'` | Choose a payment method. |

### `validateContact(data)` → errors object
`name` required ("Please enter your name."), `email` valid, `message` trimmed length ≥ 10
("Message must be at least 10 characters.").

## Done when
`node --test tests/phase-03.test.js` passes; `npm test` shows no failures in phases 00–03.

## Hermes prompt
> Read docs/00-context.md, docs/PROGRESS.md and docs/phase-03.md. Do ONLY Phase 03 (three files in js/lib).
> Run `node --test tests/phase-03.test.js` until it passes, then `npm test`, append a Phase 03 entry to
> docs/PROGRESS.md (list every exported function), then stop.


# Phase 04: Layout (Header, Footer, Page Shells)

**Goal:** a shared header and footer rendered by JS, 13 HTML page shells, the shared boot script, and `layout.css`.
**Test:** `node --test tests/phase-04.test.js`
**Files to read:** `docs/00-context.md`, `js/lib/icons.js` (top comment only).
**Files to write:** `js/components/header.js`, `js/components/footer.js`, `js/pages/app.js`,
13 `js/pages/<name>.js`, 13 HTML files, `css/layout.css`.

---

## 1. `js/components/header.js`
```js
export const NAV_LINKS = [
  { key: 'home',    label: 'Home',           href: 'index.html' },
  { key: 'shop',    label: 'Shop',           href: 'shop.html' },
  { key: 'combos',  label: 'Combos',         href: 'shop.html?category=combos' },
  { key: 'blog',    label: 'Recipes & Blog', href: 'blog.html' },
  { key: 'about',   label: 'About Us',       href: 'about.html' },
  { key: 'contact', label: 'Contact',        href: 'contact.html' },
];
export function renderHeader({ cartCount = 0, active = '' } = {})  // returns HTML string
export function updateCartCount(root, n)
export function initHeader(root)
```
### `renderHeader` markup (exact classes; icons from `icon()`)
```html
<div class="announcement-bar"><p class="announcement-bar__text">Flat 10% off on your first order: use code PRAKRIT10 · Free delivery above ₹499</p></div>
<header class="site-header">
  <div class="container site-header__inner">
    <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="mobile-nav" aria-label="Open menu">${icon('menu')}</button>
    <a class="site-header__logo" href="index.html"><img src="assets/img/logo-mark.svg" alt="" width="40" height="40"><span>PrakritTattva</span></a>
    <form class="search" role="search" action="shop.html" method="get">
      <label class="u-visually-hidden" for="site-search">Search products</label>
      <input class="search__input" id="site-search" type="search" name="q" placeholder="Search dal, ghee, spices…">
      <button class="search__button" type="submit" aria-label="Search">${icon('search')}</button>
    </form>
    <a class="site-header__cart" href="cart.html" aria-label="Cart, 3 items">${icon('cart')}<span class="cart-count" data-js="cart-count">3</span></a>
  </div>
  <nav class="main-nav" id="mobile-nav" aria-label="Primary">
    <ul class="main-nav__list container">
      <li class="main-nav__item"><a class="main-nav__link" href="index.html">Home</a></li>
      <li class="main-nav__item main-nav__item--has-menu">
        <a class="main-nav__link" href="shop.html">Shop</a>
        <ul class="main-nav__menu"> <!-- one li per category: <li><a href="shop.html?category=SLUG">NAME</a></li> --> </ul>
      </li>
      … the other 4 NAV_LINKS …
    </ul>
  </nav>
</header>
```
- Build links from `NAV_LINKS` and `categories` with `.map().join('')`. Escape labels with `escapeHtml`.
- The link whose `key === active` gets `aria-current="page"` (only one).
- Cart `aria-label` = `` `Cart, ${pluralize(cartCount, 'item')}` ``.

`updateCartCount(root, n)`: set `[data-js="cart-count"]` text to `n` and the `.site-header__cart` aria-label.
`initHeader(root)`: on `.nav-toggle` click, flip `aria-expanded` ("true"/"false"), set `aria-label` to
"Close menu"/"Open menu", and toggle class `is-open` on `.main-nav`. Also close on `Escape` keydown.

## 2. `js/components/footer.js`
```js
export function renderFooter()     // HTML string; year = new Date().getFullYear()
export function initNewsletter(root)
```
Structure: `<footer class="site-footer"><div class="container site-footer__grid">` + **5** columns, each with
class `site-footer__col`, then `<div class="site-footer__bottom container"><p>© YEAR PrakritTattva. All rights reserved.</p></div>`.
1. `<section class="site-footer__col">`: logo + tagline "Pure by Nature, Rooted in Tradition" + a 2-sentence mission +
   `<ul class="social-links">` with text links Instagram, Facebook, YouTube (`href="#"`).
2. `<nav class="site-footer__col" aria-label="Shop categories">`: `<h2 class="site-footer__title">Shop</h2>` + 10 category links.
3. `<nav class="site-footer__col" aria-label="Help">`: title "Help" + links: about.html (About Us), contact.html (Contact),
   faq.html (FAQs), blog.html (Blog), policy.html?type=privacy, policy.html?type=shipping, policy.html?type=returns,
   policy.html?type=terms.
4. `<section class="site-footer__col">`: title "Cities we serve" + list: Delhi NCR, Bengaluru, Mumbai, Hyderabad,
   Kolkata, Chennai, Pune, Pan India.
5. `<section class="site-footer__col">`: title "Stay in touch" +
```html
<form class="newsletter" novalidate>
  <label class="u-visually-hidden" for="newsletter-email">Email address</label>
  <input class="field__input" id="newsletter-email" type="email" name="email" placeholder="Your email" required>
  <button class="btn btn--primary" type="submit">Subscribe</button>
</form>
<p class="newsletter__msg" aria-live="polite"></p>
<h3 class="site-footer__title">We accept</h3>
<ul class="payment-list"><li>UPI</li><li>Visa</li><li>Mastercard</li><li>RuPay</li><li>Cash on Delivery</li></ul>
```
`initNewsletter(root)`: on form `submit` → `preventDefault()`; if `!isValidEmail(value)` set message
"Please enter a valid email address."; else "Thank you for subscribing!" and `form.reset()`.

## 3. HTML page shell: every page uses exactly this skeleton
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>TITLE</title>
  <meta name="description" content="DESCRIPTION">
  <link rel="icon" href="assets/img/favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Lora:wght@500;600;700&display=swap">
  <link rel="stylesheet" href="css/main.css">
</head>
<body data-page="NAME">
  <a class="skip-link" href="#main">Skip to content</a>
  <div data-mount="header"></div>
  <main id="main" tabindex="-1">
    <!-- page content comes in later phases -->
  </main>
  <div data-mount="footer"></div>
  <script type="module" src="js/pages/NAME.js"></script>
</body>
</html>
```
| file | NAME | TITLE | DESCRIPTION (write ≥ 50 chars, unique) |
|---|---|---|---|
| index.html | home | PrakritTattva: Organic Groceries from Indian Farms | about the brand + organic staples |
| shop.html | shop | Shop Organic Groceries \| PrakritTattva | browse dals, rice, atta, oils… |
| product.html | product | Product \| PrakritTattva | product details… |
| cart.html | cart | Your Cart \| PrakritTattva | … |
| checkout.html | checkout | Checkout \| PrakritTattva | … |
| order-success.html | order-success | Order Confirmed \| PrakritTattva | … |
| about.html | about | About Us \| PrakritTattva | … |
| contact.html | contact | Contact Us \| PrakritTattva | … |
| blog.html | blog | Recipes & Blog \| PrakritTattva | … |
| article.html | article | Article \| PrakritTattva | … |
| faq.html | faq | FAQs \| PrakritTattva | … |
| policy.html | policy | Policies \| PrakritTattva | … |
| 404.html | not-found | Page Not Found \| PrakritTattva | … |

## 4. `js/pages/app.js`: shared boot (side effects allowed here)
```js
export const cart = createCart(localStorage);
export function refreshCartCount()                 // updateCartCount(document.body, cart.count())
export function addToCart({ productId, variantId, qty = 1 })  // cart.add → refreshCartCount → showToast (Phase 05)
export function bootPage(active = '') {
  // replace [data-mount="header"] with renderHeader({ cartCount: cart.count(), active }) (use outerHTML)
  // replace [data-mount="footer"] with renderFooter()
  // initHeader(document.body); initNewsletter(document.body);
}
```
Leave `showToast` out for now (Phase 05 adds it). Each page script is two lines, for example `js/pages/shop.js`:
```js
import { bootPage } from './app.js';
bootPage('shop');
```
Active keys: home→'home', shop/product→'shop', blog/article→'blog', about→'about', contact→'contact', others→''.

## 5. `css/layout.css`: CSS patterns
- `.container { width: 100%; max-width: var(--container-max); margin-inline: auto; padding-inline: var(--space-4); }`
  and at `min-width: 768px` padding-inline `--space-6`.
- `.section { padding-block: var(--space-12); }`, `.section--tint { background: var(--color-leaf-50); }`
- `.product-grid` (see 00-context rule 7; mobile 160px / desktop 220px).
- `.skip-link`: absolutely positioned off-screen (`top: -100px`), `:focus` → `top: var(--space-2)`, forest bg, white text.
- `.announcement-bar`: bg `--color-forest-900`, text `--color-leaf-100`, centered, `--fs-sm`, padding `--space-2`.
- `.site-header { position: sticky; top: 0; z-index: 50; background: var(--color-white); box-shadow: var(--shadow-sm); }`
- `.site-header__inner`: flex, align center, gap `--space-4`, min-height `var(--header-height)`.
  Order on mobile: toggle, logo, cart; the `.search` takes a full second row (`flex-basis: 100%; order: 3`).
  At 1024px: search sits inline and grows (`flex: 1; order: 0`), `.nav-toggle` hidden.
- `.site-header__logo`: flex, gap `--space-2`, `font-family: var(--font-heading)`, `--fs-xl`, forest-800, no underline.
- `.search`: flex; input pill-shaped (`--radius-pill`) with border; button forest bg with white icon.
- `.cart-count`: small pill badge (min-width 20px, `--fs-xs`, bg `--color-sale`, white) positioned top-right of the cart icon.
- **Mobile nav (default):** `.main-nav { display: none; }` and `.main-nav.is-open { display: block; }`,
  links stacked, each 48px tall with a bottom border. `.main-nav__menu` indented list.
- **Desktop nav (`@media (min-width: 1024px)`):** `.main-nav` displayed as a forest-800 bar; `.main-nav__list` flex;
  links white; `.main-nav__item--has-menu` `position: relative`; `.main-nav__menu` is a dropdown
  (`position: absolute; top: 100%; min-width: 240px; background: white; box-shadow: var(--shadow-md); display: none;`)
  shown on `.main-nav__item--has-menu:hover .main-nav__menu, .main-nav__item--has-menu:focus-within .main-nav__menu { display: block; }`.
  `[aria-current="page"]` link gets a leaf-300 bottom border.
- `.site-footer { background: var(--color-forest-900); color: var(--color-leaf-100); padding-block: var(--space-12) var(--space-6); }`
  links `--color-leaf-300`, hover white. `.site-footer__title` white, `--fs-lg`.
- `.site-footer__grid { display: grid; gap: var(--space-8); grid-template-columns: 1fr; }` → 768px: `repeat(2, 1fr)` →
  1024px: `2fr 1fr 1fr 1fr 2fr`.
- `.payment-list`: flex-wrap chips (border leaf-300, radius pill, `--fs-xs`).
- `.site-footer__bottom`: top border `1px solid var(--color-forest-700)`, margin-top `--space-8`, padding-top `--space-4`, `--fs-sm`.

No hex colors, no ID selectors (style `.main-nav`, never `#mobile-nav`).

## Done when
Phase 04 test passes, `npm test` is green, and `python3 -m http.server 8000` shows header + footer on every page.

## Hermes prompt
> Read docs/00-context.md, docs/PROGRESS.md and docs/phase-04.md. Do ONLY Phase 04.
> Order: header.js, footer.js, app.js, the 13 page scripts, the 13 HTML files, then layout.css.
> Run `node --test tests/phase-04.test.js` until it passes, then `npm test`, append a Phase 04 entry to docs/PROGRESS.md, then stop.


# Phase 05: Home Page, Part A (Product Card, Hero Slider, Categories, Rails)

**Goal:** the reusable product card (with add-to-cart), star rating, toast messages, hero carousel,
category tiles and product rails, wired into `index.html`.
**Test:** `node --test tests/phase-05.test.js`
**Files to read:** `docs/00-context.md`, `docs/PROGRESS.md`, `js/pages/app.js`.
**Files to write:** `js/components/rating.js`, `productCard.js`, `toast.js`, `slider.js`, `sections.js`,
`js/data/content.js` (new), `js/pages/home.js`, update `js/pages/app.js`, `index.html` (main content),
CSS: `components/rating.css` (extend), `product-card.css`, `slider.css`, `toast.css`, `pages/home.css`,
`layout.css` (add `.section__head`).

---

## 1. `js/components/rating.js`: `renderRating(rating, count)`
```html
<span class="rating" role="img" aria-label="Rated 4.5 out of 5 from 212 reviews">
  <span class="rating__stars" aria-hidden="true"> 5 × star svg </span>
  <span class="rating__count">(212)</span>
</span>
```
Star `i` (1..5): `rating >= i` → `icon('star', {size:16, className:'star star--full'})`;
else `rating >= i - 0.5` → `icon('starHalf', {…, className:'star star--half'})`; else `icon('starEmpty', {…'star star--empty'})`.
Use `pluralize(count, 'review')` in the label ("1 review").

## 2. `js/components/productCard.js`
```js
export function renderProductCard(product)     // HTML string
export function initProductCards(root, onAdd)  // event delegation on root
```
### Card markup (uses the product's default variant `v = getDefaultVariant(product)`)
```html
<article class="product-card" data-product-id="p01">
  <a class="product-card__media" href="product.html?slug=organic-toor-dal">
    <img src="assets/img/cat-pulses-dal.svg" alt="Organic Toor Dal" width="400" height="400" loading="lazy">
  </a>
  <div class="product-card__badges"><span class="badge badge--sale">18% OFF</span><span class="badge badge--organic">Organic</span></div>
  <div class="product-card__body">
    <h3 class="product-card__title"><a href="product.html?slug=organic-toor-dal">Organic Toor Dal</a></h3>
    RATING HTML
    <div class="price" data-js="price"><span class="price__current">₹135.00</span> <s class="price__mrp">₹165.00</s></div>
    <label class="u-visually-hidden" for="v-p01">Pack size</label>
    <select class="product-card__variant" id="v-p01" data-js="variant-select">
      <option value="p01-500g" selected>500 g</option><option value="p01-1kg">1 kg</option>
    </select>
    <button class="btn btn--primary btn--block" type="button" data-action="add-to-cart" data-product-id="p01" data-variant-id="p01-500g">Add to Cart</button>
  </div>
</article>
```
Rules:
- Sale badge only when `discountPercent(v.mrp, v.price) > 0`; text `` `${d}% OFF` ``. Then one `.badge--organic` per `product.badges`.
- `<s class="price__mrp">` only when `v.mrp > v.price`.
- Only one variant → no select; show `<p class="product-card__size">500 g</p>` instead.
- `v.stock === 0` → button gets `disabled` and text "Out of Stock".
- Escape every text/attribute value with `escapeHtml`. Keep a small `priceHtml(v)` helper; you reuse it on change.

`initProductCards(root, onAdd)`:
- `change` listener on root: if `e.target.closest('[data-js="variant-select"]')` → find card → product by
  `data-product-id` → selected variant → replace `[data-js="price"]` innerHTML with `priceHtml(v)`; update the
  button's `data-variant-id`, `disabled`, and text.
- `click` listener on root: `e.target.closest('[data-action="add-to-cart"]')`, not disabled →
  `onAdd({ productId, variantId })` using the button's dataset.

## 3. `js/components/toast.js`
```js
export const renderToastRegion = () => '<div class="toast-region" role="status" aria-live="polite" data-js="toast-region"></div>';
export function showToast(region, message, { duration = 2500 } = {})
  // create div.toast (region.ownerDocument.createElement), textContent = message, append,
  // if duration > 0 remove it after duration with region.ownerDocument.defaultView.setTimeout. Return the element.
```

## 4. `js/components/slider.js`
```js
export function createSliderState(count, start = 0)
  // returns { get index(), next(), prev(), goTo(i) }; next/prev wrap around; goTo ignores out-of-range
export function initSlider(root, { autoplay = true, interval = 5000 } = {})
```
`initSlider`: slides = `.slider__slide`, dots = `.slider__dot`. `render()` toggles `is-active` on the current slide,
sets `aria-hidden="true"` on the others, and sets `aria-current="true"` on the current dot (remove the attribute on others).
One `click` listener on root: `[data-action="slider-next"]`, `[data-action="slider-prev"]`, or a dot (go to its index).
Autoplay with `root.ownerDocument.defaultView.setInterval`; pause on `mouseenter`/`focusin`, resume on
`mouseleave`/`focusout`. Call `render()` once at the end. Return `{ goTo, destroy }`.

## 5. `js/data/content.js` (new file; later phases add more exports)
```js
export const heroSlides = [ { id, eyebrow, title, text, cta: { label, href }, image } ×3 ];
```
Images `assets/img/hero-1.svg`, `-2`, `-3`. Suggested copy (write your own words):
1. "Pure by Nature" / "Organic staples from Indian farms to your kitchen" → Shop Now (shop.html)
2. "Festive Hampers" / "Thoughtful gift boxes for the season" → Explore Combos (shop.html?category=combos)
3. "Cold Pressed Oils & A2 Ghee" / "Slow-made, full of flavour" → Shop Oils & Ghee (shop.html?category=oils-ghee)

## 6. `js/components/sections.js`
```js
export function renderHero(slides)
export function renderCategoryGrid(categories)
export function renderProductRail({ title, products, viewAllHref })
```
**Hero:**
```html
<div class="slider hero" aria-roledescription="carousel" aria-label="Featured offers">
  <div class="slider__slide hero__slide is-active" role="group" aria-roledescription="slide" aria-label="1 of 3">
    <img class="hero__image" src="assets/img/hero-1.svg" alt="" width="1600" height="700">
    <div class="hero__content container">
      <p class="hero__eyebrow">Pure by Nature</p>
      <h2 class="hero__title">Organic staples from Indian farms to your kitchen</h2>
      <p class="hero__text">…</p>
      <a class="btn btn--primary btn--lg" href="shop.html">Shop Now</a>
    </div>
  </div>
  … 2 more slides (without is-active) …
  <button class="slider__arrow slider__arrow--prev" type="button" data-action="slider-prev" aria-label="Previous slide">${icon('chevronLeft')}</button>
  <button class="slider__arrow slider__arrow--next" type="button" data-action="slider-next" aria-label="Next slide">${icon('chevronRight')}</button>
  <div class="slider__dots"><button class="slider__dot" type="button" aria-label="Go to slide 1"></button> ×3</div>
</div>
```
**Category grid:** `<ul class="category-grid">` → per category
`<li><a class="category-tile" href="shop.html?category=SLUG"><img src="IMAGE" alt="" width="160" height="160" loading="lazy"><span class="category-tile__name">NAME</span></a></li>`
**Product rail:**
`<div class="section__head"><h2 class="section__title">TITLE</h2><a class="section__link" href="HREF">View all</a></div><div class="product-grid">CARDS</div>`

## 7. `index.html`: add inside `<main>` (the h1 is visually hidden)
```html
<h1 class="u-visually-hidden">PrakritTattva: organic groceries from Indian farms</h1>
<section class="hero-section" data-mount="hero"></section>
<section class="section" aria-labelledby="categories-title">
  <div class="container">
    <h2 class="section__title" id="categories-title">Shop by Category</h2>
    <div data-mount="categories"></div>
  </div>
</section>
<section class="section section--tint"><div class="container" data-mount="bestsellers"></div></section>
<section class="section"><div class="container" data-mount="combos"></div></section>
```

## 8. `js/pages/home.js`
`bootPage('home')`, then fill each mount: hero (then `initSlider(... .querySelector('.slider'))`),
categories, bestsellers `renderProductRail({ title: 'Bestsellers', products: getBestsellers(), viewAllHref: 'shop.html?sort=rating' })`,
combos `{ title: 'Combos & Gift Packs', products: getCombos(), viewAllHref: 'shop.html?category=combos' }`.
Call `initProductCards(mountEl, addToCart)` on both rails.

## 9. Update `js/pages/app.js`
Import `renderToastRegion`, `showToast`, `getProductById`. In `bootPage` append the toast region to `<body>`.
`addToCart` → `cart.add(...)`, `refreshCartCount()`, then `showToast(region, `${product.name} added to cart`)`.

## 10. CSS patterns
**product-card.css**: `.product-card` = flex column, bg white, border `1px solid var(--color-border)`, radius `--radius-md`,
overflow hidden, `box-shadow: var(--shadow-sm)`, `position: relative`, transition box-shadow + transform.
`:hover` → `box-shadow: var(--shadow-md); transform: translateY(-2px)` (inside `prefers-reduced-motion: no-preference`).
`.product-card__media img { aspect-ratio: 1 / 1; object-fit: cover; width: 100%; background: var(--color-leaf-50); }`
`.product-card__badges` absolute top-left, flex gap `--space-1`. `.product-card__body` flex column, gap `--space-2`,
padding `--space-3`, `flex: 1`. Title: `--fs-base`, 2-line clamp (`display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden`),
link ink-900 no underline. `.price` flex baseline gap `--space-2`; `.price__current` heading font, 700, forest-800, `--fs-lg`;
`.price__mrp` ink-400, `--fs-sm`. Button pushed to bottom with `margin-top: auto`.
**slider.css**: `.slider` relative, overflow hidden. `.slider__slide` `display: none`; `.slider__slide.is-active` `display: grid`
(image and content stacked in the same grid cell: `grid-area: 1 / 1`). `.slider__arrow` absolute, vertically centered,
44×44 round white buttons. `.slider__dots` absolute bottom center, flex gap; `.slider__dot` 10px circles, border white;
`.slider__dot[aria-current="true"]` filled white.
**home.css**: `.hero__image { aspect-ratio: 4 / 5; object-fit: cover; }` → 768px `16 / 7`. `.hero__content` self-centered,
white text, max-width 36rem; `.hero__title` `--fs-hero`, white. `.category-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--space-4); }`
→ 768px `repeat(5, 1fr)`. `.category-tile`: flex column center, white card, radius `--radius-lg`, padding `--space-3`,
hover border leaf-300 and shadow-md; image radius `--radius-md`.
**toast.css**: `.toast-region { position: fixed; bottom: var(--space-4); left: 50%; transform: translateX(-50%); z-index: 100; display: grid; gap: var(--space-2); }`
`.toast`: forest-900 bg, white text, radius md, padding `--space-3 --space-4`, shadow-md, fade-in animation (no-preference only).
**layout.css**: `.section__head` flex, space-between, align baseline, margin-bottom `--space-6`; `.section__link` forest-700, 600.

## Done when
Phase 05 test passes, `npm test` is green, and on the home page "Add to Cart" increases the header count and shows a toast.

## Hermes prompt
> Read docs/00-context.md, docs/PROGRESS.md and docs/phase-05.md. Do ONLY Phase 05.
> Build in this order: rating.js, productCard.js, toast.js, slider.js, content.js, sections.js, app.js update,
> index.html, home.js, then CSS. Run `node --test tests/phase-05.test.js` until it passes, then `npm test`,
> append a Phase 05 entry to docs/PROGRESS.md, then stop.


# Phase 06: Home Page, Part B (Trust, Why Us, Video, Testimonials, Blog, CTA)

**Goal:** finish the home page with content data and the remaining sections.
**Test:** `node --test tests/phase-06.test.js`
**Files to read:** `docs/00-context.md`, `docs/PROGRESS.md`, `index.html`, `js/pages/home.js`.
**Files to write:** add to `js/lib/format.js`, `js/data/content.js`, `js/components/sections.js`;
update `index.html`, `js/pages/home.js`, `css/pages/home.css`.

---

## 1. Add to `js/lib/format.js`
```js
export function formatDate(iso)   // '2026-09-20' → '20 Sep 2026'; '2026-01-05' → '5 Jan 2026'
```
Split the string (do not use `new Date(iso)`, which shifts by time zone). Months: Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec.

## 2. Add to `js/data/content.js` (keep `heroSlides`)
```js
export const whyUs = [ { icon, title, text } ×5 ];
```
`icon` must be one of: `sprout`, `shield`, `leaf`, `dna`, `handshake`, `flask`, `truck`. `text` ≥ 30 chars. Suggested:
sprout "Farm-to-kitchen sourcing", shield "Grown without chemical pesticides", dna "Non-GMO seeds",
handshake "Fair prices for farmers", flask "Tested in every batch".
```js
export const testimonials = [ { name, city, rating, quote } ×3 ];   // quote ≥ 40 chars, rating 4–5
export const blogPosts = [ …6 posts, NEWEST FIRST… ];
```
Post shape:
```js
{
  slug: 'moong-dal-khichdi',              // unique kebab-case
  title: 'Comforting Moong Dal Khichdi',
  category: 'Recipe',                     // 'Recipe' | 'Guide' | 'Festive'  (at least 3 Recipes)
  date: '2026-09-20',                     // YYYY-MM-DD, list sorted newest first
  readMinutes: 6,
  excerpt: '…',                           // 60–200 characters
  image: 'assets/img/recipe-placeholder.svg',   // recipes; others use assets/img/blog-placeholder.svg
  body: [                                 // at least 4 blocks
    { type: 'p', text: '…' },
    { type: 'h2', text: 'Ingredients' },
    { type: 'ul', items: ['1 cup moong dal', '½ cup rice', '…'] },
    { type: 'h2', text: 'Method' },
    { type: 'ol', items: ['Rinse…', 'Pressure cook…'] },
    { type: 'p', text: '…' },
  ],
}
```
Topics (original writing): 3 recipes (moong dal khichdi, besan chilla, ragi dosa), 1 guide (how to store dals and flours),
1 guide (cold pressed vs refined oils: facts only), 1 festive (a simple festive sweet with jaggery).

## 3. Add to `js/components/sections.js`
```js
export function renderFeatureGrid(items)
// <ul class="feature-grid"><li class="feature">${icon(item.icon, { size: 40, className: 'feature__icon' })}
//   <h3 class="feature__title">TITLE</h3><p class="feature__text">TEXT</p></li>…</ul>

export function renderTestimonials(items)
// <div class="testimonial-grid"><blockquote class="testimonial">${icon('quote', { className: 'testimonial__icon' })}
//   RATING(renderRating(t.rating, 1))<p class="testimonial__quote">QUOTE</p>
//   <footer class="testimonial__author">NAME, CITY</footer></blockquote>…</div>

export function renderBlogCards(posts)
// <div class="blog-grid"><article class="blog-card">
//   <img class="blog-card__image" src="IMAGE" alt="" width="800" height="450" loading="lazy">
//   <div class="blog-card__body">
//     <p class="blog-card__meta">CATEGORY · <time datetime="2026-09-20">20 Sep 2026</time></p>
//     <h3 class="blog-card__title"><a href="article.html?slug=SLUG">TITLE</a></h3>
//     <p class="blog-card__excerpt">EXCERPT</p>
//     <a class="blog-card__more" href="article.html?slug=SLUG" aria-label="Read more about TITLE">Read more</a>
//   </div></article>…</div>
```

## 4. `index.html`: final section order inside `<main>`
```
h1 (hidden) → [data-mount="hero"] → .trust-strip → categories section → bestsellers section →
why-us section → combos section → .video-feature → testimonials section → blog section → .cta-band
```
New static markup (insert at the right places):
```html
<section class="trust-strip" aria-label="Why shop with us">
  <ul class="trust-strip__list container">
    <li class="trust-strip__item">[Certification placeholder 1]</li>
    <li class="trust-strip__item">[Certification placeholder 2]</li>
    <li class="trust-strip__item">Free delivery above ₹499</li>
    <li class="trust-strip__item">Cash on Delivery available</li>
  </ul>
</section>

<section class="section" aria-labelledby="why-title">
  <div class="container"><h2 class="section__title u-text-center" id="why-title">Why PrakritTattva</h2>
  <div data-mount="why-us"></div></div>
</section>

<section class="section video-feature" aria-labelledby="video-title">
  <div class="container video-feature__inner">
    <div class="video-feature__text">
      <h2 id="video-title">From our farms to your kitchen</h2>
      <p>…two original sentences…</p>
      <a class="btn btn--secondary" href="about.html">Our story</a>
    </div>
    <a class="video-feature__media" href="about.html" aria-label="Watch our story">
      <img src="assets/img/video-poster.svg" alt="" width="800" height="450" loading="lazy">
      <span class="video-feature__play">ICON</span>
    </a>
  </div>
</section>

<section class="section section--tint" aria-labelledby="reviews-title">
  <div class="container"><h2 class="section__title" id="reviews-title">Loved by Families</h2><div data-mount="testimonials"></div></div>
</section>
<section class="section" aria-labelledby="blog-title">
  <div class="container"><div class="section__head"><h2 class="section__title" id="blog-title">From Our Kitchen</h2>
  <a class="section__link" href="blog.html">All recipes</a></div><div data-mount="blog"></div></div>
</section>

<section class="cta-band" aria-labelledby="cta-title">
  <div class="container cta-band__inner">
    <h2 id="cta-title">Get 10% off your first order</h2>
    <p>Use code <strong>PRAKRIT10</strong> at checkout.</p>
    <a class="btn btn--secondary btn--lg" href="shop.html">Start Shopping</a>
  </div>
</section>
```
For the play icon use a small inline SVG triangle **in the HTML** (no JS needed) with `aria-hidden="true"` and `fill="currentColor"` (no hex colors).
Every `aria-labelledby` must point to an id that exists.

## 5. `js/pages/home.js`
Also mount: `why-us` ← `renderFeatureGrid(whyUs)`, `testimonials` ← `renderTestimonials(testimonials)`,
`blog` ← `renderBlogCards(blogPosts.slice(0, 3))`.

## 6. `css/pages/home.css`: add
- `.trust-strip`: bg `--color-leaf-100`; `.trust-strip__list` grid 2 columns → 1024px 4 columns; items centered, forest-800, 600, `--fs-sm`, padding `--space-4`.
- `.feature-grid`: grid, 1 → 480px 2 → 1024px 5 columns, gap `--space-6`. `.feature` centered text, white card, radius lg, padding `--space-6`;
  `.feature__icon` color forest-500, 40px, centered with `margin-inline: auto`.
- `.video-feature__inner`: grid 1 col → 768px `1fr 1fr`, gap `--space-8`, align center.
  `.video-feature__media` relative, radius lg, overflow hidden; `.video-feature__play` absolute center, 72px white circle, forest icon;
  hover → scale 1.05 (motion-safe).
- `.testimonial-grid`: grid 1 → 768px 3 cols, gap `--space-6`. `.testimonial` white card, radius lg, padding `--space-6`, shadow-sm;
  `.testimonial__icon` leaf-300; `.testimonial__author` 600, forest-800.
- `.blog-grid`: grid 1 → 768px 3 cols, gap `--space-6`. `.blog-card` white, radius md, overflow hidden, border; image `aspect-ratio: 16 / 9`;
  `.blog-card__body` padding `--space-4`, grid gap `--space-2`; `.blog-card__meta` `--fs-xs` uppercase ink-600.
- `.cta-band { background: var(--color-forest-800); color: var(--color-white); padding-block: var(--space-12); text-align: center; }`
  h2 white. Decorative leaf shape with a `::before` radial gradient using `var(--color-forest-700)`.

## Done when
Phase 06 test passes and `npm test` is green. The home page shows all 10 sections in order.

## Hermes prompt
> Read docs/00-context.md, docs/PROGRESS.md and docs/phase-06.md. Do ONLY Phase 06. Add to existing files, do not rewrite them.
> Write content.js blog posts in 2 edits. Run `node --test tests/phase-06.test.js` until it passes, then `npm test`,
> append a Phase 06 entry to docs/PROGRESS.md, then stop.


# Phase 07: Shop / Listing Page

**Goal:** `shop.html` lists products with category filter, search (from the header search box), sort and pagination,
all driven by the URL (`shop.html?category=rice&q=basmati&sort=rating&page=2`).
**Test:** `node --test tests/phase-07.test.js`
**Files to read:** `docs/00-context.md`, `docs/PROGRESS.md`, `js/lib/url.js`, `js/lib/catalog.js` (export names only).
**Files to write:** `js/components/breadcrumb.js`, `js/components/shopView.js`, `shop.html` (main),
`js/pages/shop.js`, `css/pages/shop.css`, `css/components/breadcrumb.css`, add `.page-header` to `css/pages/content.css`,
add `.empty-state` to `css/layout.css`.

---

## 1. `js/components/breadcrumb.js`
```js
export function renderBreadcrumb(items)   // items: [{ label, href }, …, { label }]  (last has no href)
```
```html
<nav class="breadcrumb" aria-label="Breadcrumb"><ol class="breadcrumb__list">
  <li class="breadcrumb__item"><a href="index.html">Home</a></li>
  <li class="breadcrumb__item"><a href="shop.html">Shop</a></li>
  <li class="breadcrumb__item" aria-current="page">Rice & Rice Products</li>
</ol></nav>
```
CSS: `.breadcrumb__list` flex-wrap, gap `--space-2`, `--fs-sm`, ink-600. Separator with
`.breadcrumb__item + .breadcrumb__item::before { content: "/"; margin-right: var(--space-2); color: var(--color-ink-400); }`.

## 2. `js/components/shopView.js`
```js
export const PER_PAGE = 12;
export function getShopView(search, perPage = PER_PAGE)
export function renderFilters(categories, activeSlug, { sort = 'featured' } = {})
export function renderToolbar({ shown, total, sort })
export function renderPagination({ page, totalPages, params })
export function renderEmptyState(query)
```
### `getShopView(search)`: pure; the page calls it with `location.search`
1. `params = parseShopParams(search)`
2. `category = params.category ? getCategoryBySlug(params.category) : null` (unknown slug → `null`, show all)
3. `list = sortProducts(filterProducts(products, { category: category?.slug ?? null, q: params.q }), params.sort)`
4. `pg = paginate(list, params.page, perPage)`
5. `heading` = category name, else `` `Search results for "${params.q}"` `` if q, else `'All Products'`
6. return `{ params, category, items: pg.items, page: pg.page, totalPages: pg.totalPages, total: pg.total, heading }`

### `renderFilters`: 11 links (All + 10 categories), each with a count
```html
<nav class="filters" aria-label="Categories"><ul class="filters__list">
  <li><a class="filters__link" href="shop.html?sort=rating">All products <span class="filters__count">28</span></a></li>
  <li><a class="filters__link" href="shop.html?category=rice&sort=rating" aria-current="page">Rice & Rice Products <span class="filters__count">3</span></a></li>
  …
</ul></nav>
```
href = `buildUrl('shop.html', { category: slug, sort: sort === 'featured' ? null : sort })` (escape it: `&` → `&amp;`).
"All products" is current when `activeSlug` is null. Counts come from `products.filter(...)`.

### `renderToolbar`
```html
<div class="shop-toolbar">
  <p class="shop-toolbar__count">Showing 12 of 28 products</p>
  <div class="shop-toolbar__sort">
    <label for="sort-select">Sort by</label>
    <select class="field__input" id="sort-select" name="sort"> 5 options from SORT_OPTIONS, current one selected </select>
  </div>
</div>
```

### `renderPagination`: return `''` when `totalPages <= 1`
```html
<nav class="pagination" aria-label="Pagination">
  <a class="pagination__link" rel="prev" href="…page=1">Previous</a>          <!-- only if page > 1 -->
  <a class="pagination__page" href="shop.html?category=rice&sort=featured&page=1">1</a>
  <a class="pagination__page" href="…page=2" aria-current="page">2</a>
  <a class="pagination__link" rel="next" href="…page=3">Next</a>               <!-- only if page < totalPages -->
</nav>
```
href = `buildUrl('shop.html', { ...params, page: n })` (q '' and null values are skipped automatically).

### `renderEmptyState(query)`
`<div class="empty-state"><h2>No products found</h2><p>We couldn't find anything for "QUERY". Try another word or browse all products.</p><a class="btn btn--primary" href="shop.html">Clear filters</a></div>`

## 3. `shop.html` `<main>`
```html
<div class="page-header">
  <div class="container">
    <div data-mount="breadcrumb"></div>
    <h1 class="page-header__title" data-js="shop-title">Shop</h1>
  </div>
</div>
<div class="container shop-layout">
  <aside class="shop-layout__sidebar"><div data-mount="filters"></div></aside>
  <div class="shop-layout__main">
    <div data-mount="toolbar"></div>
    <div data-mount="results"></div>
    <div data-mount="pagination"></div>
  </div>
</div>
```

## 4. `js/pages/shop.js`
```js
const view = getShopView(location.search);
bootPage(view.params.category === 'combos' ? 'combos' : 'shop');
```
Then: set `[data-js="shop-title"]` text and `document.title = `${view.heading} | PrakritTattva``;
breadcrumb (Home › Shop › category name if any); filters; toolbar (`shown: view.items.length`);
results = `<div class="product-grid">…cards…</div>` or `renderEmptyState(view.params.q)`; pagination;
`initProductCards(resultsMount, addToCart)`; on sort `change` →
`location.href = buildUrl('shop.html', { ...view.params, sort: value, page: null })`.
Also pre-fill the header search input (`#site-search`) with `view.params.q`.

## 5. `css/pages/shop.css`
- `.page-header` goes in **`css/pages/content.css`** (other pages reuse it): bg `--color-leaf-50`, padding-block `--space-8`,
  border-bottom `1px solid var(--color-border)`; `.page-header__title` margin-top `--space-2`.
- `.shop-layout`: grid, gap `--space-6`, padding-block `--space-8`.
  `@media (min-width: 1024px) { .shop-layout { grid-template-columns: 260px 1fr; align-items: start; } }`
- **Mobile filters = horizontal chips:** `.filters__list { display: flex; gap: var(--space-2); overflow-x: auto; scroll-snap-type: x mandatory; padding-bottom: var(--space-2); }`
  `.filters__link` pill (border, radius pill, white-space nowrap, padding `--space-2 --space-4`, scroll-snap-align start).
  `[aria-current="page"]` → bg forest-800, white text.
- **Desktop (1024px) = vertical sidebar:** `.filters__list { flex-direction: column; overflow: visible; }`, links full-width with
  radius sm, count pushed right (`display: flex; justify-content: space-between`). Sidebar sticky (`top: calc(var(--header-height) + var(--space-4))`).
- `.filters__count`: `--fs-xs`, bg leaf-100, radius pill, padding `0 var(--space-2)`.
- `.shop-toolbar`: flex-wrap, space-between, align center, gap `--space-3`, margin-bottom `--space-4`.
- `.pagination`: flex, center, gap `--space-2`, margin-top `--space-8`; links 40px squares, border, radius sm;
  `[aria-current="page"]` forest-800 bg + white.
- `.empty-state` (put in `layout.css`; reused later): centered, padding `--space-12`, bg white, radius lg, border dashed leaf-300.

## Done when
Phase 07 test passes and `npm test` is green. Try: header search "dal", category chips, sort, and page 2.

## Hermes prompt
> Read docs/00-context.md, docs/PROGRESS.md and docs/phase-07.md. Do ONLY Phase 07.
> Run `node --test tests/phase-07.test.js` until it passes, then `npm test`, append a Phase 07 entry to docs/PROGRESS.md, then stop.


# Phase 08: Product Detail Page

**Goal:** `product.html?slug=a2-cow-ghee` shows one product with image, price, pack-size picker,
quantity stepper, add to cart / buy now, highlights, accessible tabs and related products.
**Test:** `node --test tests/phase-08.test.js`
**Files to read:** `docs/00-context.md`, `docs/PROGRESS.md`, `js/components/productCard.js` (to reuse the price pattern).
**Files to write:** `js/components/qty.js`, `js/components/tabs.js`, `js/components/productDetail.js`,
`product.html` (main), `js/pages/product.js`, `css/components/qty.css`, `css/components/tabs.css`, `css/pages/product.css`.

---

## 1. `js/components/qty.js`
```js
export function clampQty(value, min, max)   // Math.trunc(Number(value)); not finite → min; clamp to [min, max]
export function renderQty({ id, value = 1, min = 1, max = 10 })
export function initQty(root, onChange = () => {})
```
```html
<div class="qty" data-js="qty">
  <button class="qty__btn" type="button" data-action="qty-dec" aria-label="Decrease quantity">${icon('minus', {size:16})}</button>
  <label class="u-visually-hidden" for="ID">Quantity</label>
  <input class="qty__input" id="ID" type="number" inputmode="numeric" min="1" max="10" value="1">
  <button class="qty__btn" type="button" data-action="qty-inc" aria-label="Increase quantity">${icon('plus', {size:16})}</button>
</div>
```
`initQty(root)`: click on inc/dec → `input.value = clampQty(current ± 1)`; `change` on input → clamp. Call `onChange(newValue)`.

## 2. `js/components/tabs.js`: WAI-ARIA tabs pattern
```js
export function renderTabs(id, tabs, label = 'Product information')   // tabs: [{ id, label, html }]
export function initTabs(root)
```
```html
<div class="tabs" data-js="tabs">
  <div class="tabs__list" role="tablist" aria-label="Product information">
    <button class="tabs__tab" type="button" role="tab" id="ID-tab-description" aria-controls="ID-panel-description" aria-selected="true" tabindex="0">Description</button>
    <button class="tabs__tab" type="button" role="tab" id="ID-tab-details" aria-controls="ID-panel-details" aria-selected="false" tabindex="-1">Details</button>
  </div>
  <div class="tabs__panel" role="tabpanel" id="ID-panel-description" aria-labelledby="ID-tab-description" tabindex="0">…</div>
  <div class="tabs__panel" role="tabpanel" id="ID-panel-details" aria-labelledby="ID-tab-details" tabindex="0" hidden>…</div>
</div>
```
`initTabs(root)`: `select(i)` sets `aria-selected` true/false, `tabIndex` 0/-1, the matching panel's `hidden`
(find it with `root.ownerDocument.getElementById(tab.getAttribute('aria-controls'))`) and focuses the selected tab.
Click → select. Keydown: `ArrowRight` next (wraps), `ArrowLeft` previous (wraps), `Home` first, `End` last; `preventDefault()`.

## 3. `js/components/productDetail.js`
```js
export function renderProductDetail(product)
export function initProductDetail(root, product, onAdd)   // root = the .pdp element
export function renderProductNotFound()
```
### Markup
```html
<div class="pdp" data-product-id="p12">
  <div class="pdp__gallery"><img class="pdp__image" src="IMAGE" alt="NAME" width="600" height="600"></div>
  <div class="pdp__info">
    <p class="pdp__category"><a href="shop.html?category=oils-ghee">Oils & Ghee</a></p>
    <h1 class="pdp__title">A2 Desi Cow Ghee</h1>
    RATING
    <div class="price price--lg" data-js="price">
      <span class="price__current">₹899.00</span> <s class="price__mrp">₹999.00</s> <span class="badge badge--sale">10% OFF</span>
      <!-- when v.stock === 0 also: <span class="pdp__stock">Out of stock</span> -->
    </div>
    <p class="pdp__tax">Inclusive of all taxes</p>
    <fieldset class="variant-picker">
      <legend class="variant-picker__legend">Pack size</legend>
      <label class="variant-picker__option"><input type="radio" name="variant" value="p12-500ml" checked><span>500 ml</span></label>
      <label class="variant-picker__option"><input type="radio" name="variant" value="p12-1l"><span>1 L</span></label>
      <!-- stock 0 → the input gets disabled -->
    </fieldset>
    QTY (renderQty({ id: 'pdp-qty' }))
    <div class="pdp__actions">
      <button class="btn btn--primary btn--lg" type="button" data-action="pdp-add">Add to Cart</button>   <!-- disabled if stock 0 -->
      <a class="btn btn--ghost btn--lg" href="cart.html" data-action="buy-now">Buy Now</a>
    </div>
    <ul class="pdp__highlights"> one <li> per product.highlights, each starting with icon('check') </ul>
    <ul class="pdp__assurance">
      <li>${icon('truck')} Free delivery above ₹499</li>
      <li>${icon('shield')} Easy returns within 7 days</li>
      <li>${icon('handshake')} Cash on Delivery available</li>
    </ul>
  </div>
  <div class="pdp__tabs">TABS</div>
</div>
```
Tabs: `renderTabs('pdp', [...])` with:
1. `description` / "Description" → `<p>DESCRIPTION</p>` plus a short storage tip
2. `details` / "Details" → `<dl class="spec-list">` with Category, Pack sizes (labels joined by ", "), Shelf life "9 months from packing", Storage "Store in a cool, dry place"
3. `reviews` / `` `Reviews (${reviewCount})` `` → rating + `<p>Reviews are coming soon.</p>`

### `initProductDetail(root, product, onAdd)`
- `change` on a `name="variant"` radio → re-render `[data-js="price"]`, update the add button's `disabled`.
- `click` on `[data-action="pdp-add"]` or `[data-action="buy-now"]` → `onAdd({ productId, variantId: checkedRadio.value, qty: Number(qtyInput.value) })`.
  (Buy Now is a link, so the browser then goes to cart.html.)

`renderProductNotFound()` → `<div class="empty-state"><h1>Product not found</h1><p>…</p><a class="btn btn--primary" href="shop.html">Back to shop</a></div>`

## 4. `product.html` `<main>`
```html
<div class="container">
  <div data-mount="breadcrumb"></div>
  <div data-mount="product"></div>
</div>
<section class="section section--tint"><div class="container" data-mount="related"></div></section>
```

## 5. `js/pages/product.js`
`bootPage('shop')`; `const product = getProductBySlug(getParam(location.search, 'slug'))`.
- Not found → `renderProductNotFound()`, `document.title = 'Product not found | PrakritTattva'`, hide the related section.
- Found → `document.title = `${product.name} | PrakritTattva``; update `meta[name="description"]` content with the description;
  breadcrumb Home › category › name; render detail; `initProductDetail(pdp, product, addToCart)`; `initTabs(...)`; `initQty(...)`;
  related = `renderProductRail({ title: 'You may also like', products: getRelated(product, 4), viewAllHref: `shop.html?category=${product.category}` })`
  and `initProductCards(relatedMount, addToCart)`.

## 6. CSS patterns
**product.css**: `.pdp { display: grid; gap: var(--space-8); padding-block: var(--space-8); }`
`@media (min-width: 768px) { .pdp { grid-template-columns: 1fr 1fr; align-items: start; } }`; `.pdp__tabs { grid-column: 1 / -1; }`.
`.pdp__gallery` white, radius lg, border, padding `--space-4`; at 768px `position: sticky; top: calc(var(--header-height) + var(--space-4))`.
`.pdp__image` aspect-ratio `1 / 1`, width 100%. `.pdp__info` grid gap `--space-4`. `.price--lg .price__current` `--fs-2xl`.
`.variant-picker` no border, flex-wrap gap `--space-2`; hide the radio visually (`.variant-picker__option input` = the visually-hidden
pattern without !important) and style the `span` as a pill; `input:checked + span` → forest-800 bg, white;
`input:focus-visible + span` → focus ring; `input:disabled + span` → line-through, opacity .5.
`.pdp__actions` flex-wrap gap `--space-3`. `.pdp__highlights li`, `.pdp__assurance li` flex gap `--space-2`, icons forest-500.
`.spec-list` grid `max-content 1fr`, gap `--space-2 --space-6`.
**qty.css**: `.qty { display: inline-flex; align-items: center; border: 1px solid var(--color-border); border-radius: var(--radius-pill); overflow: hidden; background: var(--color-white); }`
`.qty__btn` 40×40, no border, transparent, hover leaf-50. `.qty__input` width 3rem, centered text, no border, and hide the number spinners
(`-moz-appearance: textfield`; `::-webkit-inner-spin-button { -webkit-appearance: none; }`).
**tabs.css**: `.tabs__list` flex, border-bottom, overflow-x auto. `.tabs__tab` no bg/border, padding `--space-3 --space-4`, 600, ink-600,
`border-bottom: 3px solid transparent`. `.tabs__tab[aria-selected="true"]` forest-800 text, border-bottom-color forest-800.
`.tabs__panel` padding-block `--space-6`.

## Done when
Phase 08 test passes; `npm test` is green; try product.html?slug=a2-cow-ghee and product.html?slug=whole-cashews-w320 (out of stock).

## Hermes prompt
> Read docs/00-context.md, docs/PROGRESS.md and docs/phase-08.md. Do ONLY Phase 08.
> Run `node --test tests/phase-08.test.js` until it passes, then `npm test`, append a Phase 08 entry to docs/PROGRESS.md, then stop.


# Phase 09: Cart, Checkout, Order Success

**Goal:** a working cart page (change qty, remove, coupon), a validated checkout form (no real payment),
and an order confirmation page. Data lives in `localStorage`.
**Test:** `node --test tests/phase-09.test.js`
**Files to read:** `docs/00-context.md`, `docs/PROGRESS.md`, `js/lib/cart.js` (exports only), `js/components/qty.js`.
**Files to write:** `js/data/states.js`, `js/lib/order.js`, `js/components/formUtils.js`, `js/components/cartView.js`,
`cart.html`, `checkout.html`, `order-success.html` (main), `js/pages/cart.js`, `checkout.js`, `order-success.js`, `css/pages/cart.css`.

---

## 1. `js/data/states.js`
`export const INDIAN_STATES = [ … ]`: all **28 states + 8 union territories = 36**, sorted A→Z:
Andaman and Nicobar Islands, Andhra Pradesh, Arunachal Pradesh, Assam, Bihar, Chandigarh, Chhattisgarh,
Dadra and Nagar Haveli and Daman and Diu, Delhi, Goa, Gujarat, Haryana, Himachal Pradesh, Jammu and Kashmir,
Jharkhand, Karnataka, Kerala, Ladakh, Lakshadweep, Madhya Pradesh, Maharashtra, Manipur, Meghalaya, Mizoram,
Nagaland, Odisha, Puducherry, Punjab, Rajasthan, Sikkim, Tamil Nadu, Telangana, Tripura, Uttar Pradesh, Uttarakhand, West Bengal.

## 2. `js/lib/order.js`
```js
export const ORDER_KEY = 'pt_last_order';
export const COUPON_KEY = 'pt_coupon';
export function buildOrder(items, customer, couponCode, date, rand)
```
Uses `calculateTotals(items, undefined, couponCode)` and `generateOrderId(date, rand)`. Returns:
```js
{ id, date: date.toISOString(), customer: { ...customer }, payment: customer.payment,
  lines: [{ name, label, qty, lineTotal }],             // from totals.lines (product.name, variant.label)
  totals: { subtotal, discount, shipping, total } }
```

## 3. `js/components/formUtils.js`: reused by checkout and contact
```js
export function readForm(form)
  // for each form.elements with a name: radio → value of the checked one ('' if none);
  // checkbox → checked (boolean); others → value.trim(). Returns a plain object.
export function applyErrors(form, errors)
  // for each .field in the form: input = field.querySelector('[name]'); msg = errors[input.name]
  //   toggle class is-invalid on .field; set/remove aria-invalid="true" on input;
  //   put msg (or '') into the field's .field__error
  // focus the FIRST invalid input (DOM order). Return true when there are no errors.
```

## 4. `js/components/cartView.js`
```js
export function renderCartLines(totals)
export function renderSummary(totals, { showCheckout = true } = {})
export function renderEmptyCart()
export function initCartView(root, { onQty, onRemove, onCoupon })
export function renderCheckoutForm(states)
export function renderOrderSuccess(order)       // order may be null
```
### Cart line
```html
<ul class="cart-lines">
  <li class="cart-line" data-variant-id="p01-500g">
    <img class="cart-line__image" src="IMAGE" alt="" width="96" height="96">
    <div class="cart-line__info">
      <a class="cart-line__name" href="product.html?slug=SLUG">NAME</a>
      <p class="cart-line__meta">500 g · ₹135.00</p>
    </div>
    QTY (renderQty({ id: `qty-${variantId}`, value: qty }))
    <p class="cart-line__total">₹270.00</p>
    <button class="cart-line__remove" type="button" data-action="remove-line" aria-label="Remove NAME (500 g)">${icon('trash')}</button>
  </li>
</ul>
```
### Summary
```html
<aside class="order-summary" aria-labelledby="summary-title">
  <h2 id="summary-title">Order Summary</h2>
  <dl class="order-summary__rows">
    <div class="order-summary__row"><dt>Subtotal</dt><dd>₹270.00</dd></div>
    <div class="order-summary__row"><dt>You save</dt><dd>₹60.00</dd></div>                       <!-- only if savings > 0 -->
    <div class="order-summary__row"><dt>Coupon (PRAKRIT10)</dt><dd>−₹89.90</dd></div>             <!-- only if discount > 0 -->
    <div class="order-summary__row"><dt>Shipping</dt><dd>₹49.00 or FREE</dd></div>
  </dl>
  <p class="order-summary__total"><span>Total</span><span>₹319.00</span></p>
  <p class="order-summary__note">Add ₹229.00 more for free delivery</p>   <!-- only if shipping > 0; amount = FREE_SHIPPING_MIN - (subtotal - discount) -->
  <form class="coupon" novalidate>
    <label class="field__label" for="coupon-code">Coupon code</label>
    <div class="coupon__row"><input class="field__input" id="coupon-code" name="coupon" placeholder="PRAKRIT10"><button class="btn btn--secondary" type="submit">Apply</button></div>
    <p class="coupon__msg" aria-live="polite">"PRAKRIT10 applied" | "FAKE is not a valid code" | ''</p>
  </form>
  <a class="btn btn--primary btn--block btn--lg" href="checkout.html">Proceed to Checkout</a>   <!-- only if showCheckout -->
</aside>
```
`renderEmptyCart()` → `.empty-state` with `<h2>Your cart is empty</h2>`, a sentence and `<a class="btn btn--primary" href="shop.html">Start shopping</a>`.

`initCartView(root, …)` (event delegation):
- click `qty-inc` / `qty-dec` inside a `.cart-line` → `q = clampQty(current ± 1, 1, 10)`, set input, `onQty(variantId, q)`
- `change` on `.qty__input` → `onQty(variantId, clampQty(value, 1, 10))`
- click `[data-action="remove-line"]` → `onRemove(variantId)`
- `submit` of `form.coupon` → `preventDefault()`; `onCoupon(value.trim().toUpperCase())`

### Checkout form
`<form class="checkout-form" novalidate>` with 3 fieldsets (`<legend>`): **Contact details** (fullName `type=text autocomplete=name`,
phone `type=tel autocomplete=tel`, email `type=email autocomplete=email`), **Delivery address** (address `<textarea>` autocomplete street-address,
city autocomplete address-level2, state `<select>` with `<option value="">Select state</option>` + 36 states, pincode `inputmode=numeric autocomplete=postal-code`),
**Payment** (`<fieldset class="field">` with two `.checkbox` labels: radio `payment` value `cod` "Cash on Delivery", value `upi` "UPI on delivery",
plus `<p class="field__error" id="co-payment-error">`). Every field uses the `.field` pattern from Phase 01 with ids `co-NAME`,
error ids `co-NAME-error` and `aria-describedby="co-NAME-error"`. Submit: `<button class="btn btn--primary btn--lg btn--block" type="submit">Place Order</button>`.

### Order success
`renderOrderSuccess(order)`: `null` → `.empty-state` with `<h1>No recent order</h1>` and a shop link. Otherwise:
```html
<div class="order-success">
  ${icon('check', { size: 48, className: 'order-success__icon' })}
  <h1>Thank you, FIRSTNAME!</h1>          <!-- first word of customer.fullName -->
  <p>Your order <strong class="order-success__id">PT-20260926-1234</strong> is confirmed. Pay by Cash on Delivery / UPI on delivery.</p>
  <ul class="order-success__lines"><li>NAME (LABEL) × QTY <span>₹LINE</span></li>…</ul>
  <dl> Subtotal / Discount / Shipping / Total (formatINR) </dl>
  <a class="btn btn--primary" href="shop.html">Continue shopping</a>
</div>
```

## 5. HTML
- `cart.html` main: `<div class="container section"><h1>Your Cart</h1><div data-mount="cart"></div></div>`
- `checkout.html` main: `<div class="container section"><h1>Checkout</h1><div data-mount="checkout"></div></div>`
- `order-success.html` main: `<div class="container section"><div data-mount="order"></div></div>` (h1 comes from JS)

## 6. Page scripts
**cart.js**: `bootPage('')`. `render()` = `calculateTotals(cart.getItems(), undefined, localStorage.getItem(COUPON_KEY) || '')`;
if no lines → `renderEmptyCart()`, else `<div class="cart-layout">${renderCartLines(t)}${renderSummary(t)}</div>`; then `refreshCartCount()`.
`initCartView(mount, { onQty: (id, q) => { cart.setQty(id, q); render(); }, onRemove: …, onCoupon: (code) => { localStorage.setItem(COUPON_KEY, code); render(); } })`.
**checkout.js**: empty cart → redirect to `cart.html`. Render `<div class="cart-layout">${renderCheckoutForm(INDIAN_STATES)}${renderSummary(t, { showCheckout: false })}</div>`.
On submit: `preventDefault`; `data = readForm(form)`; `if (!applyErrors(form, validateCheckout(data))) return;`
`localStorage.setItem(ORDER_KEY, JSON.stringify(buildOrder(cart.getItems(), data, coupon, new Date(), Math.random)))`;
`cart.clear()`; remove COUPON_KEY; `location.href = 'order-success.html'`.
**order-success.js**: parse `ORDER_KEY` inside `try/catch` (bad JSON → null), render.

## 7. `css/pages/cart.css`
- `.cart-layout { display: grid; gap: var(--space-8); }` and `@media (min-width: 1024px) { .cart-layout { grid-template-columns: 1fr 360px; align-items: start; } }`
- `.cart-line { display: grid; grid-template-columns: 72px 1fr auto; grid-template-areas: "img info remove" "img qty total"; gap: var(--space-2) var(--space-4); align-items: center; padding-block: var(--space-4); border-bottom: 1px solid var(--color-border); }`
  assign `grid-area` to image/info/qty/total/remove; at 768px switch to one row: `96px 1fr auto auto auto` with areas `"img info qty total remove"`.
- `.cart-line__total` heading font 700; `.cart-line__remove` 40×40 icon button, ink-400 → hover `--color-error`.
- `.order-summary { position: sticky; top: calc(var(--header-height) + var(--space-4)); background: var(--color-white); border: 1px solid var(--color-border); border-radius: var(--radius-lg); padding: var(--space-6); display: grid; gap: var(--space-4); }`
  rows flex space-between; `.order-summary__total` flex space-between, `--fs-xl`, 700, top border; `.order-summary__note` leaf-100 bg, radius sm, padding `--space-2`, `--fs-sm`.
- `.coupon__row` flex gap `--space-2`. `.checkout-form` grid gap `--space-6`; fieldset border `1px solid var(--color-border)`, radius md, padding `--space-4`, grid gap `--space-4`;
  at 768px city/state/pincode in 3 columns (wrap them or use `grid-template-columns` on the fieldset).
- `.order-success` centered, max-width 40rem, margin-inline auto, grid gap `--space-4`; `.order-success__icon` 64px circle leaf-100 bg, forest-700.

## Done when
Phase 09 test passes, `npm test` is green, and a full flow works: add items → cart → apply PRAKRIT10 → checkout
(try submitting empty to see errors) → order success → header cart count back to 0.

## Hermes prompt
> Read docs/00-context.md, docs/PROGRESS.md and docs/phase-09.md. Do ONLY Phase 09.
> Build order: states.js, order.js, formUtils.js, cartView.js (in 2 edits), HTML, page scripts, CSS.
> Run `node --test tests/phase-09.test.js` until it passes, then `npm test`, append a Phase 09 entry to docs/PROGRESS.md, then stop.


# Phase 10: Content Pages (About, Contact, Blog, Article, FAQ, Policies, 404)

**Goal:** all remaining pages, with an accessible FAQ accordion and a validated contact form.
**Test:** `node --test tests/phase-10.test.js`
**Files to read:** `docs/00-context.md`, `docs/PROGRESS.md`, `js/data/content.js` (export names only),
`js/components/formUtils.js`.
**Files to write:** add to `js/data/content.js`; new `js/components/accordion.js`, `js/components/content.js`;
main content of `about.html contact.html blog.html article.html faq.html policy.html 404.html`; their page scripts;
`css/components/accordion.css`, `css/pages/content.css`.

---

## 1. Add to `js/data/content.js`
```js
export const faqs = [ { group, q, a } ];            // at least 8; group: 'Orders' | 'Delivery' | 'Products' | 'Payments'
                                                    // q ends with '?', a ≥ 40 chars
export const policies = {
  privacy:  { title: 'Privacy Policy',              updated: '2026-09-01', sections: [ { heading, text } ×3+ ] },
  shipping: { title: 'Shipping Policy',             updated: '2026-09-01', sections: [...] },
  returns:  { title: 'Cancellation & Returns',      updated: '2026-09-01', sections: [...] },
  terms:    { title: 'Terms & Conditions',          updated: '2026-09-01', sections: [...] },
};                                                  // each section text ≥ 60 chars, plain and general
export const storeContact = {
  phone: '+91 00000 00000', email: 'hello@prakrittattva.example',
  address: 'PrakritTattva (address placeholder), India', hours: 'Mon–Sat, 9:00 am – 7:00 pm',
};
```
Policy text must stay general and add the line "This is sample text. Replace it with your reviewed policy."
Use the shipping rules already in the site: free delivery above ₹499, otherwise ₹49; COD available.

## 2. `js/components/accordion.js`
```js
export function renderAccordion(items, idPrefix)   // items: [{ q, a }]
export function initAccordion(root)
```
```html
<div class="accordion">
  <div class="accordion__item">
    <h3 class="accordion__heading">
      <button class="accordion__trigger" type="button" id="faq-trigger-0" aria-expanded="false" aria-controls="faq-panel-0">
        QUESTION ${icon('chevronDown', { className: 'accordion__icon' })}
      </button>
    </h3>
    <div class="accordion__panel" id="faq-panel-0" role="region" aria-labelledby="faq-trigger-0" hidden><p>ANSWER</p></div>
  </div>
</div>
```
`initAccordion(root)`: click on a trigger toggles `aria-expanded` and the panel's `hidden` (several may be open).

## 3. `js/components/content.js`
```js
export function renderArticle(post)
export function getPolicy(type)            // policies[type] || null
export function renderPolicy(policy)
export function filterPosts(posts, category)   // 'Recipe'|'Guide'|'Festive' → filtered; anything else → all posts
export function renderNotFound(title)      // <div class="empty-state"><h1>TITLE</h1><p>…</p><a class="btn btn--primary" href="index.html">Go home</a></div>
export function renderBlogFilters(active)  // chip links: blog.html, blog.html?category=Recipe, …Guide, …Festive (aria-current on active)
```
**Article:**
```html
<article class="article">
  <header class="article__header">
    <p class="article__meta">CATEGORY · <time datetime="DATE">FORMATTED</time> · 6 min read</p>
    <h1 class="article__title">TITLE</h1>
  </header>
  <img class="article__image" src="IMAGE" alt="" width="800" height="450">
  <div class="article__body"> blocks: p → <p>, h2 → <h2>, ul/ol → <ul>/<ol> with <li> per item (all text escaped) </div>
  <a class="btn btn--ghost" href="blog.html">← Back to all posts</a>
</article>
```
**Policy:** `<div class="policy"><h1>TITLE</h1><p class="policy__updated">Last updated: 1 Sep 2026</p>` + per section `<h2>` + `<p>` + `</div>`.

## 4. Pages (inside `<main>`; use `.page-header` for the top band on every page)
**about.html**: `.page-header` with `<h1>Our Story</h1>`; `<section class="section about-story">` two columns: text (3 short
paragraphs: who we are, how we source, what we promise) + `<img src="assets/img/blog-placeholder.svg" alt="" width="800" height="450">`;
values section with `<div data-mount="values"></div>` (rendered with `renderFeatureGrid(whyUs)`); `.cta-band` linking to shop.html.
**contact.html**: `.page-header` `<h1>Contact Us</h1>`; `.contact-layout` 2 columns: `<div data-mount="contact-info"></div>`
(3 `.contact-card`s: phone `tel:`, email `mailto:`, address + hours, with icons phone/mail/mapPin) and
```html
<form class="contact-form" novalidate>
  .field name (autocomplete name) · .field email · .field phone (optional, type tel) · .field message (<textarea rows="5">)
  <button class="btn btn--primary" type="submit">Send Message</button>
  <p class="contact-form__msg" aria-live="polite"></p>
</form>
```
contact.js: submit → `readForm` → `applyErrors(form, validateContact(data))` → if valid show "Thank you! We will reply within one working day." and `form.reset()`.
**blog.html**: `.page-header` `<h1>Recipes & Blog</h1>`; `<div data-mount="blog-filters"></div>`; `<div data-mount="posts"></div>`.
blog.js: `category = getParam(location.search, 'category')`; filters + `renderBlogCards(filterPosts(blogPosts, category))`.
**article.html**: `<div class="container section"><div data-mount="article"></div></div>`. article.js: find by slug; found →
`renderArticle` + `document.title = `${post.title} | PrakritTattva``; else `renderNotFound('Article not found')`.
**faq.html**: `.page-header` `<h1>Frequently Asked Questions</h1>`; `<div data-mount="faq"></div>`. faq.js: for each group in order
Orders, Delivery, Products, Payments: `<h2>GROUP</h2>` + `renderAccordion(groupItems, 'faq-' + group.toLowerCase())`; then `initAccordion` on each `.accordion`.
**policy.html**: `<div class="container section"><div data-mount="policy"></div></div>`. policy.js: `getPolicy(getParam(location.search, 'type'))`
→ `renderPolicy` + title, or `renderNotFound('Page not found')`.
**404.html**: add `<meta name="robots" content="noindex">` in head; main: `.empty-state` with `<h1>Page not found</h1>`, a sentence,
links `index.html` (Go home) and `shop.html` (Browse products).

## 5. CSS
**accordion.css**: `.accordion__item` border-bottom; `.accordion__trigger` full-width flex space-between, no bg/border, text-align left,
padding `--space-4 0`, heading font `--fs-lg`, forest-900; `.accordion__icon` transition transform;
`.accordion__trigger[aria-expanded="true"] .accordion__icon { transform: rotate(180deg); }`; `.accordion__panel` padding-bottom `--space-4`, ink-600.
**content.css** (keep swatch styles):
- `.page-header` (added in Phase 07; keep it).
- `.article` max-width 760px, margin-inline auto; `.article__title` `--fs-3xl`; `.article__image` radius lg, aspect-ratio 16 / 9.
- `.article__body { max-width: 68ch; }` with vertical rhythm: `.article__body > * + * { margin-top: var(--space-4); }`,
  h2 margin-top `--space-8`; lists `padding-left: var(--space-6)`; li markers forest-500 (`li::marker { color: var(--color-forest-500); }`).
- `.policy` same reading width; `.policy__updated` ink-600 `--fs-sm`.
- `.about-story` grid 1 → 768px `1fr 1fr`, gap `--space-8`, align center; image radius lg.
- `.contact-layout` grid 1 → 1024px `1fr 1.4fr`, gap `--space-8`. `.contact-card` flex gap `--space-3`, white, radius md, padding `--space-4`, border.
- `.contact-form` grid gap `--space-4`, white panel, radius lg, padding `--space-6`, shadow-sm.
- `.blog-filters` chip row (reuse the pill look from shop filters).

## Done when
Phase 10 test passes, `npm test` is green, every footer link opens a real page.

## Hermes prompt
> Read docs/00-context.md, docs/PROGRESS.md and docs/phase-10.md. Do ONLY Phase 10.
> Build order: content.js data (2 edits), accordion.js, content.js component, HTML pages, page scripts, CSS.
> Run `node --test tests/phase-10.test.js` until it passes, then `npm test`, append a Phase 10 entry to docs/PROGRESS.md, then stop.


# Phase 11: QA, Accessibility, SEO and Polish

**Goal:** make the whole site production-clean. This phase mostly **fixes** things the test finds.
**Test:** `node --test tests/phase-11.test.js`, then the full `npm test` (all 12 phases must pass).
**Files to read:** `docs/00-context.md`, `docs/PROGRESS.md`. Then read only the files a failing test names.
**Files to write:** `robots.txt`, `sitemap.xml`, `README.md` (complete), fixes anywhere, `css/base.css` (print styles).

---

## 1. Run the test first
Run `node --test tests/phase-11.test.js` and fix failures **one at a time**. The checks:

| Check | Rule |
|---|---|
| Links | Every `href` in the 13 HTML files and in the rendered header/footer points to an existing file (query strings are fine). |
| Images | Every static `<img>` has `alt` (may be empty for decorative), `width`, `height`, and the file exists. |
| Headings | Exactly one static `<h1>` per page, except product, article, policy and order-success, where the h1 comes from JS (0 static). |
| Assets | Each page links exactly one stylesheet from `css/` (main.css) and has exactly one `<script>`. |
| SEO | Unique `<title>` and meta description on every page. `index.html` also has `og:title`, `og:description`, `og:type` (website), `og:image` (`assets/img/hero-1.svg`) and `<meta name="theme-color" content="#1F5132">`. `404.html` has `<meta name="robots" content="noindex">`. |
| JS quality | No `console.log`, no `var`, no `export default`, relative imports end in `.js`, and `js/lib`, `js/data`, `js/components` never use `window.`, `document.` or `localStorage`. |
| CSS | `base.css` has `@media print` and `prefers-reduced-motion`. |
| Docs | README has `## Run`, `## Test`, `## Structure`, `## Deploy`. PROGRESS.md has Phase 00 … Phase 11. |

## 2. `robots.txt`
```
User-agent: *
Allow: /
Sitemap: https://www.example.com/sitemap.xml
```
## 3. `sitemap.xml`
Standard `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">` with one `<url><loc>https://www.example.com/PAGE</loc></url>`
for index.html, shop.html, about.html, contact.html, blog.html, faq.html and the 4 policy URLs (`policy.html?type=…`, write `&amp;` if needed).

## 4. Print styles (end of `css/base.css`)
```css
@media print {
  .announcement-bar, .site-header, .site-footer, .toast-region, .skip-link { display: none; }
  body { background: var(--color-white); }
  a { text-decoration: underline; }
}
```

## 5. README.md: final version
Sections:
- `# PrakritTattva`: one paragraph about the project.
- `## Run`: `python3 -m http.server 8000` then open http://localhost:8000
- `## Test`: `npm install` once, then `npm test` (and `node --test tests/phase-XX.test.js` for one phase)
- `## Structure`: the folder tree from 00-context.md with one line per folder
- `## Deploy`: static hosting (GitHub Pages, Netlify or any web server). Upload everything except `node_modules`, `tests`, `docs`.
- `## Content to replace before launch`: certification placeholders, store contact details, policy sample text, sitemap domain.

## 6. Manual checklist (do these in the browser, then note them in PROGRESS.md)
1. Tab through the home page: the skip link appears first; every control shows the leaf-green focus ring.
2. Resize to 375px wide: no horizontal scroll on any page; product grid shows 2 columns; nav opens with the menu button.
3. Full purchase flow works; refresh keeps the cart; the order-success page shows the order id.
4. `product.html?slug=nope`, `article.html?slug=nope`, `policy.html?type=nope` show friendly not-found states.
5. Turn on "reduce motion" in the OS: the slider does not animate or transition.

## Done when
`npm test` shows `# fail 0` for all phases. Add the Phase 11 entry to PROGRESS.md.

## Hermes prompt
> Read docs/00-context.md, docs/PROGRESS.md and docs/phase-11.md. Do ONLY Phase 11.
> Run `node --test tests/phase-11.test.js`, fix ONE failure at a time (read only the file it names), repeat until it passes,
> then run `npm test` and fix anything else. Create robots.txt, sitemap.xml, finish README.md, add print styles,
> append a Phase 11 entry to docs/PROGRESS.md, then stop.


# Phase 12: Backend Foundation

**Goal:** a running Node server that serves the website, answers `/api/health` and `/api/stock`,
stores data in JSON files, and can create the first admin.
**Test:** `node --test tests/phase-12.test.js`
**Files to read:** `docs/00-backend-context.md`, `docs/PROGRESS.md`, the top comments of `server/lib/crypto.js` and `server/lib/http.js`.
**Files to write:** `server/store.js`, `server/router.js`, `server/auth.js`, `server/users.js`, `server/inventory.js`,
`server/seed.js`, `server/app.js`, `server/index.js`, `.env.example`; update `package.json`, `.gitignore`.
**Do not edit:** `server/lib/*` (provided, security-sensitive).

---

## 1. `server/store.js`: JSON file store
```js
export const COLLECTIONS = ['users', 'inventory', 'stockLog', 'orders', 'tickets'];
export function createStore(dataDir)
```
- `mkdirSync(dataDir, { recursive: true })` once.
- `file(name)`: throw `new Error('Unknown collection: ' + name)` if not in COLLECTIONS; else `join(dataDir, name + '.json')`.
- `load(name)`: missing file → `[]`; parse JSON; not an array or bad JSON → `[]`.
- `save(name, docs)`: `writeFileSync(file + '.tmp', JSON.stringify(docs, null, 2))` then `renameSync(file + '.tmp', file)`.
- Every document has a string `id`. Return an object with these methods (all **synchronous**, all return copies via `structuredClone`):

| Method | Behaviour |
|---|---|
| `list(name)` | all docs |
| `get(name, id)` | doc or `null` |
| `findOne(name, predicate)` | first match or `null` |
| `insert(name, doc)` | throw `Error('Duplicate id …')` if the id exists; append; save; return copy |
| `update(name, id, patch)` | `null` if missing; else `{ ...old, ...patch, id }` (id can never change); save; return copy |
| `remove(name, id)` | `true` if removed, `false` if not found |
| `replaceAll(name, docs)` | overwrite the collection |

## 2. `server/router.js`
```js
export function createRouter()   // → { add(method, pattern, handler), match(method, pathname) }
```
- Patterns like `/api/users/:id`. Compile to a RegExp: each `/:name` becomes `/([^/]+)`; allow an optional trailing `/`; anchor `^…$`.
- `match` returns `{ handler, params }` (params values `decodeURIComponent`-ed), or `{ methodNotAllowed: true }`
  if the path matched some route but not with this method, or `null` if no route matches the path.

## 3. `server/auth.js`
```js
export const ROLES = ['admin', 'inventory', 'support', 'customer'];
export const STAFF_ROLES = ['admin', 'inventory', 'support'];
export function publicUser(user)                  // copy without passwordHash (null → null)
export function authenticate(req, store, secret)  // "Authorization: Bearer <token>" → verifyToken → store.get('users', payload.sub)
                                                  // → user if found AND active, else null
export function requireUser(ctx)                  // no ctx.user → throw new HttpError(401, 'Authentication required')
export function requireRole(ctx, ...roles)        // requireUser, then role not in roles → throw new HttpError(403, 'You do not have permission')
```

## 4. `server/users.js`
```js
export function validateNewUser(body)     // { name?, email?, password? } messages: name required, email valid (isValidEmail), password ≥ 8
export function createUserRecord(store, { name, email, password, role })
  // email = trim + lowercase; if a user already has it → throw new HttpError(409, 'Email already registered')
  // insert { id: 'u_' + randomUUID(), name: name.trim(), email, role, active: true,
  //          passwordHash: hashPassword(password), createdAt: new Date().toISOString() }
```

## 5. `server/inventory.js`
```js
export function seedInventory(store)   // for every product variant NOT yet in 'inventory', insert
                                       // { id: variant.id, productId, stock: variant.stock, updatedAt: now, updatedBy: null }
export function inventoryView(store)   // rows in product order: { variantId, productId, productName, category, label, price,
                                       //   stock (from store), updatedAt, updatedBy }
```

## 6. `server/seed.js`
```js
export function seedAdmin(store, { name, email, password })
  // if any user has role 'admin' → return { created: false, user }
  // else → return { created: true, user: createUserRecord(store, { name, email, password, role: 'admin' }) }
```
CLI part (runs only when executed directly: `if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)`):
read `ADMIN_NAME` (default 'Store Admin'), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `DATA_DIR` (default 'data'); missing email/password → print a
message to stderr and `process.exit(1)`; else seed and print "Admin created: <email>" or "An admin already exists. Nothing changed."

## 7. `server/app.js`
```js
export function createApp({ dataDir, jwtSecret, staticDir = PROJECT_ROOT, tokenTtl = 8 * 3600 } = {})  // returns an http.Server (not listening)
```
1. Throw `Error('dataDir is required')` / `Error('jwtSecret must be at least 32 characters')`.
2. `store = createStore(dataDir)`; `seedInventory(store)`; `config = { jwtSecret, tokenTtl }`; `router = createRouter()`.
3. Routes this phase: `GET /api/health` → `{ ok: true }`, and `GET /api/stock` →
   `{ stock: Object.fromEntries(store.list('inventory').map((i) => [i.id, i.stock])) }`.
   (Phase 14 moves `/api/stock` into `routes/inventory.js`.)
4. Request handler (`createServer(async (req, res) => { … })`):
   - `url = new URL(req.url, 'http://localhost')`.
   - Not starting with `/api/`: for GET/HEAD try `serveStatic(req, res, staticDir)`; if it returns false,
     respond 404 with the contents of `404.html` (`text/html`).
   - `/api/…` inside `try`: `found = router.match(...)`; `null` → HttpError 404 'Not found'; `methodNotAllowed` → 405;
     body = `await readJson(req)` for POST/PATCH/PUT else `{}`; build `ctx` (section 6 of the backend context, with
     `user: authenticate(req, store, jwtSecret)`); `out = await found.handler(ctx)`; `sendJson(res, out.status, out.body)`.
   - `catch`: `HttpError` → `sendError(res, err.status, err.message, err.details)`; anything else → write `err.stack` to stderr and
     `sendError(res, 500, 'Internal server error')`.
   `PROJECT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))`.

## 8. `server/index.js`
Read `PORT` (3000), `DATA_DIR` ('data'), `JWT_SECRET`. If JWT_SECRET is missing or shorter than 32 → stderr
"Set JWT_SECRET (at least 32 characters). Example: export JWT_SECRET=$(openssl rand -hex 32)" and `process.exit(1)`.
Else `createApp({ dataDir: DATA_DIR, jwtSecret: JWT_SECRET }).listen(Number(PORT), …)` and print the URL.

## 9. Project files
- `package.json` scripts: add `"start": "node server/index.js"` and `"seed": "node server/seed.js"` (keep test/serve).
- `.gitignore`: add a line `data/` and a line `.env`.
- `.env.example`:
```
JWT_SECRET=replace-with-output-of-openssl-rand-hex-32
PORT=3000
DATA_DIR=data
ADMIN_NAME=Store Admin
ADMIN_EMAIL=
ADMIN_PASSWORD=
```

## Try it
```bash
export JWT_SECRET=$(openssl rand -hex 32)
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='choose-a-strong-one' npm run seed
npm start          # open http://localhost:3000, then http://localhost:3000/api/stock
```

## Hermes prompt
> Read docs/00-backend-context.md, docs/PROGRESS.md and docs/phase-12.md. Do ONLY Phase 12. Do not edit server/lib/.
> Build in order: store.js, router.js, auth.js, users.js, inventory.js, seed.js, app.js, index.js, then package.json/.gitignore/.env.example.
> Run `node --test tests/phase-12.test.js` until it passes, then `npm test`, append a Phase 12 entry to docs/PROGRESS.md, then stop.


# Phase 13: Stateless Auth + User Management API (Admin Console backend)

**Goal:** register, login and "who am I" with JWTs, plus admin-only endpoints to list, add, update (role, active) and delete users.
**Test:** `node --test tests/phase-13.test.js`
**Files to read:** `docs/00-backend-context.md` (sections 3–6), `docs/PROGRESS.md`, `server/app.js`, `server/users.js`.
**Files to write:** `server/routes/auth.js`, `server/routes/users.js`; register both in `server/app.js`.

---

## 1. `server/routes/auth.js`
```js
export function registerAuthRoutes(router)
```
**POST `/api/auth/register`**
1. `errors = validateNewUser(ctx.body)`; any → `throw new HttpError(400, 'Validation failed', errors)`.
2. `user = createUserRecord(ctx.store, { ...ctx.body, role: 'customer' })`. The role is **always** customer, whatever the body says.
3. `token = signToken({ sub: user.id, role: user.role }, config.jwtSecret, config.tokenTtl)`.
4. Return `{ status: 201, body: { token, user: publicUser(user) } }`.

**POST `/api/auth/login`**
1. `email = String(body.email || '').trim().toLowerCase()`; find the user by email.
2. If no user, or `!user.active`, or `!verifyPassword(String(body.password || ''), user.passwordHash)` →
   `throw new HttpError(401, 'Invalid email or password')` (**same message for every failure**).
3. Return 200 `{ token, user: publicUser(user) }`.

**GET `/api/me`**: `{ user: publicUser(requireUser(ctx)) }`.

## 2. `server/routes/users.js` (admin only: start every handler with `requireRole(ctx, 'admin')`)
```js
export function registerUserRoutes(router)
```
| Route | Rules |
|---|---|
| GET `/api/users` | optional `?role=` filter; return `{ users: [...].map(publicUser) }` |
| POST `/api/users` | `validateNewUser` + role must be in `ROLES` (`details.role` = "Role must be one of admin, inventory, support, customer.") → 400; else `createUserRecord` → 201 `{ user }` |
| PATCH `/api/users/:id` | 404 if missing. Accept only `name` (non-empty string), `role` (in ROLES), `active` (boolean); anything invalid → 400. If the target is **me** and the patch would set a non-admin role or `active: false` → 400 "You cannot remove your own admin access". Return `{ user }` |
| DELETE `/api/users/:id` | id === me → 400 "You cannot delete your own account"; `store.remove` false → 404; else `{ ok: true }` |

Build the patch object field by field. **Never** spread `ctx.body` into the store (it could set `passwordHash` or `id`).

## 3. `server/app.js`
Import and call `registerAuthRoutes(router)` and `registerUserRoutes(router)` after the health route.

## 4. Manual check (optional)
```bash
npm start
curl -s -X POST localhost:3000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"…"}'
# copy the token
curl -s localhost:3000/api/users -H "Authorization: Bearer TOKEN"
```

## Done when
Phase 13 test passes (it also checks body parsing: 400 bad JSON, 415 wrong type, 413 too large) and `npm test` is green.

## Hermes prompt
> Read docs/00-backend-context.md, docs/PROGRESS.md and docs/phase-13.md. Do ONLY Phase 13.
> Run `node --test tests/phase-13.test.js` until it passes, then `npm test`, append a Phase 13 entry to docs/PROGRESS.md, then stop.


# Phase 14: CRM Backend: Inventory, Orders, Customers

**Goal:** staff can update stock quantities (with an audit log), orders are placed through the API with server-side prices
and stock checks, and the CRM can list orders and customers.
**Test:** `node --test tests/phase-14.test.js`
**Files to read:** `docs/00-backend-context.md`, `docs/PROGRESS.md`, `server/app.js`, `server/inventory.js`, exports of `js/lib/cart.js`.
**Files to write:** `server/routes/inventory.js`, `server/routes/orders.js`; update `server/app.js` (move `/api/stock` into routes/inventory.js).

---

## 1. `server/routes/inventory.js`
```js
export const LOW_STOCK = 5;
export function registerInventoryRoutes(router)
```
| Route | Who | Behaviour |
|---|---|---|
| GET `/api/stock` | public | `{ stock: { [variantId]: stock } }` |
| GET `/api/inventory` | admin, inventory | `items = inventoryView(store)`; if `?low=1` keep `stock <= LOW_STOCK`; `{ items, lowStockThreshold: LOW_STOCK }` |
| PATCH `/api/inventory/:variantId` | admin, inventory | see below |
| GET `/api/inventory/log` | admin, inventory | `stockLog` filtered by optional `?variantId=`, **newest first** (`.reverse()`); `{ log }` |

**PATCH rules** (body `{ stock }` OR `{ delta }`, optional `reason`):
- Unknown variant → 404 'Variant not found'.
- `stock` given: must be an integer ≥ 0 (`Number.isInteger`; the string "10" is invalid) → new value.
- else `delta` given: non-zero integer; `item.stock + delta` must be ≥ 0 → new value.
- Neither → 400 'Send stock or delta'. `reason` longer than 200 chars → 400.
- Update inventory `{ stock, updatedAt: now, updatedBy: me.id }`, insert stockLog
  `{ id: 'l_' + randomUUID(), variantId, from, to, reason: String(reason), userId: me.id, userName: me.name, at: now }`.
- Return `{ item }` = the matching row from `inventoryView(store)`.

## 2. `server/routes/orders.js`
```js
export const ORDER_STATUSES = ['placed', 'packed', 'shipped', 'delivered', 'cancelled'];
export function registerOrderRoutes(router)
```
### POST `/api/orders` (public; `ctx.user` may be null)
Body `{ items: [{ productId, variantId, qty }], customer: { …checkout fields… }, coupon }`. In this order:
1. `items` must be a non-empty array (max 50) → else 400 'Cart is empty'. Each `qty` an integer 1..`MAX_QTY` → else 400 'Invalid quantity'.
2. `errors = validateCheckout(customer)` → any → 400 'Validation failed' with details.
3. `totals = calculateTotals(items, undefined, String(coupon || ''))`. If `totals.lines.length !== items.length` → 400 'Unknown product in cart'.
4. **Check all lines first**: for each line, `inv = store.get('inventory', variant.id)`; if missing or `inv.stock < qty` →
   `throw new HttpError(409, 'Insufficient stock', { variantId, available })`. (Nothing is deducted if any line fails.)
5. Then deduct each line's qty (`updatedBy: 'order'`).
6. `id = generateOrderId(new Date(), Math.random)` (repeat while an order with that id exists).
7. Save and return 201 `{ order }`:
```js
{ id, customerId: ctx.user && ctx.user.role === 'customer' ? ctx.user.id : null,
  customer: { fullName, phone, email, address, city, state, pincode, payment }   // copy ONLY these keys, as trimmed strings
  payment, lines: [{ productId, variantId, name, label, qty, price, lineTotal }],
  totals: { subtotal, discount, shipping, total }, status: 'placed', createdAt }
```
### Other order routes
| Route | Who | Behaviour |
|---|---|---|
| GET `/api/orders/mine` | any logged-in user | orders with `customerId === me.id`, newest first |
| GET `/api/orders?status=` | admin, inventory, support | all (optionally filtered), newest first |
| PATCH `/api/orders/:id` `{status}` | admin, inventory | 404 missing; status not in ORDER_STATUSES → 400; already cancelled → 400; if new status is `cancelled`, add each line's qty back to inventory; return `{ order }` |
| GET `/api/customers` | admin, inventory, support | every `customer` user → `{ id, name, email, active, createdAt, orderCount, totalSpent }` counting only **non-cancelled** orders; totalSpent rounded to 2 decimals |

Register `/api/orders/mine` **before** any `/api/orders/:id` GET route so "mine" is not treated as an id.

## 3. `server/app.js`
Remove the inline `/api/stock` route; call `registerInventoryRoutes(router)` and `registerOrderRoutes(router)`.

## Done when
Phase 14 test passes and `npm test` is green.

## Hermes prompt
> Read docs/00-backend-context.md, docs/PROGRESS.md and docs/phase-14.md. Do ONLY Phase 14.
> Run `node --test tests/phase-14.test.js` until it passes, then `npm test`, append a Phase 14 entry to docs/PROGRESS.md, then stop.


# Phase 15: Support Portal Backend: Tickets

**Goal:** anyone can raise a support request; customers see and reply to their own; support staff see the queue,
reply, change status and priority, and assign tickets.
**Test:** `node --test tests/phase-15.test.js`
**Files to read:** `docs/00-backend-context.md`, `docs/PROGRESS.md`, `server/app.js`, `server/auth.js`.
**Files to write:** `server/routes/tickets.js`; register it in `server/app.js`.

---

```js
export const TICKET_CATEGORIES = ['order', 'product', 'delivery', 'payment', 'other'];
export const TICKET_STATUSES = ['open', 'in_progress', 'resolved', 'closed'];
export const TICKET_PRIORITIES = ['low', 'normal', 'high'];
export function registerTicketRoutes(router)
```
Helpers inside the file: `SUPPORT = ['admin', 'support']`;
`canSee(user, ticket) = user && (SUPPORT.includes(user.role) || (ticket.userId && ticket.userId === user.id))`.

## Ticket document
```js
{ id: 'TK-0001',                      // 'TK-' + (number of tickets + 1) padded to 4 digits
  userId: null | 'u_…', name, email,  // if logged in, name/email come from the ACCOUNT, not the body
  subject, category, orderId: null | 'PT-…', priority: 'normal', status: 'open', assigneeId: null,
  messages: [{ id: 'm_' + randomUUID(), authorId, authorName, fromStaff: false, body, at }],
  createdAt, updatedAt }
```

## Routes
**POST `/api/tickets`** (public). Validate and collect all errors in `details`:
name required · email valid (store lowercase) · subject required, trimmed ≤ 120 · category in TICKET_CATEGORIES ·
message trimmed length 10–5000. `orderId` optional (store trimmed string or null). → 201 `{ ticket }`.

**GET `/api/tickets/mine`** (any user): tickets with `userId === me.id`, newest first.

**GET `/api/tickets`** (admin, support): optional `?status=` and `?assignee=<userId>` filters, newest first.
Register `/mine` **before** `/:id`.

**GET `/api/tickets/:id`**: `requireUser`; if missing **or** `!canSee` → 404 'Ticket not found'
(a 404 does not reveal that the ticket exists).

**POST `/api/tickets/:id/messages`** `{ body }`: `requireUser`; missing or `!canSee` → 404; body trimmed 1–5000 → else 400;
status `closed` → 400 'Ticket is closed'. `fromStaff = SUPPORT.includes(me.role)`. Status changes automatically:
staff reply on `open` → `in_progress`; customer reply on `resolved` → `open`. Append the message, set `updatedAt` → 201 `{ ticket }`.

**PATCH `/api/tickets/:id`** (admin, support): 404 if missing. Optional fields, each validated:
`status` in TICKET_STATUSES, `priority` in TICKET_PRIORITIES, `assigneeId` = `null` or the id of an existing
**admin/support** user (else 400 'Assignee must be a support or admin user'). Always set `updatedAt`. → `{ ticket }`.

## Done when
Phase 15 test passes and `npm test` is green. The backend is complete.

## Hermes prompt
> Read docs/00-backend-context.md, docs/PROGRESS.md and docs/phase-15.md. Do ONLY Phase 15.
> Run `node --test tests/phase-15.test.js` until it passes, then `npm test`, append a Phase 15 entry to docs/PROGRESS.md, then stop.


# Phase 16: Staff Console Foundation (API client, Session, Shell, Login, Dashboard)

**Goal:** a staff-only console at `/admin/` with sign-in, a role-aware sidebar and a dashboard.
**Test:** `node --test tests/phase-16.test.js`
**Files to read:** `docs/00-context.md` (CSS/JS rules), `docs/00-backend-context.md` (sections 3, 4, 7), `docs/PROGRESS.md`.
**Files to write:** `js/admin/api.js`, `js/admin/session.js`, `js/admin/views/common.js`, `js/admin/views/layout.js`,
`js/admin/views/dashboard.js`, `js/pages/admin/boot.js`, `js/pages/admin/login.js`, `js/pages/admin/dashboard.js`,
`admin/login.html`, `admin/index.html`, `css/admin.css`.

---

## 1. `js/admin/api.js`: the only fetch wrapper
```js
export class ApiError extends Error { constructor(message, status, details = null) }   // name 'ApiError'
export function createApi({ baseUrl = '', fetchImpl, getToken = () => null, onUnauthorized = () => {} })
```
`request(method, path, body)`:
1. headers `{ Accept: 'application/json' }`; add `Authorization: 'Bearer ' + token` only if `getToken()` returns one.
2. If `body !== undefined`: `Content-Type: application/json` and `JSON.stringify(body)`.
3. `fetchImpl(baseUrl + path, init)`: if it throws → `throw new ApiError('Cannot reach the server. Is it running?', 0)`.
4. Parse JSON (bad JSON → `null`). If `!res.ok`: 401 → call `onUnauthorized()`; throw `ApiError(data.error || 'Request failed (STATUS)', status, data.details || null)`.
5. Return data.

Methods (one line each, all return `request(...)`); build query strings with `URLSearchParams`, skipping empty values:
`login(email, password)`, `register(data)`, `me()`, `listUsers(role)`, `createUser(data)`, `updateUser(id, patch)`, `deleteUser(id)`,
`getStock()`, `listInventory({ low } = {})` (`?low=1` when true), `updateStock(variantId, change)`, `stockLog(variantId)`,
`placeOrder(data)`, `myOrders()`, `listOrders(status)`, `updateOrder(id, status)` (body `{ status }`), `listCustomers()`,
`createTicket(data)`, `myTickets()`, `listTickets({ status, assignee } = {})`, `getTicket(id)`, `replyTicket(id, body)` (body `{ body }`),
`updateTicket(id, patch)`. Use `encodeURIComponent` for ids in paths.

## 2. `js/admin/session.js`
```js
export const STAFF_TOKEN_KEY = 'pt_staff_session';
export const CUSTOMER_TOKEN_KEY = 'pt_customer_session';
export const STAFF_ROLES = ['admin', 'inventory', 'support'];
export const ADMIN_NAV = [   // key, label, href, icon (from icons.js), roles
  { key: 'dashboard', label: 'Dashboard', href: 'index.html',     icon: 'leaf',      roles: ['admin', 'inventory', 'support'] },
  { key: 'users',     label: 'Users',     href: 'users.html',     icon: 'handshake', roles: ['admin'] },
  { key: 'customers', label: 'Customers', href: 'customers.html', icon: 'sprout',    roles: ['admin', 'inventory', 'support'] },
  { key: 'inventory', label: 'Inventory', href: 'inventory.html', icon: 'truck',     roles: ['admin', 'inventory'] },
  { key: 'orders',    label: 'Orders',    href: 'orders.html',    icon: 'cart',      roles: ['admin', 'inventory', 'support'] },
  { key: 'tickets',   label: 'Support',   href: 'tickets.html',   icon: 'mail',      roles: ['admin', 'support'] },
];
export const canAccess = (role, key) => …   // false for unknown keys
export const navFor = (role) => …           // ADMIN_NAV items for that role
export function createSession(storage, key = STAFF_TOKEN_KEY)
  // stores JSON { token, user } under key → { getToken, getUser, save(token, user), clear(), isLoggedIn() }
  // bad JSON or a missing token/user → treated as logged out
```

## 3. `js/admin/views/common.js`
```js
export const labelFor = (value) => …   // open→'Open', in_progress→'In progress', resolved, closed, placed, packed, shipped,
                                       // delivered, cancelled, low, normal, high, admin, inventory, support, customer,
                                       // active→'Active', inactive→'Inactive'; unknown → String(value)
export const renderStatusBadge = (value) => `<span class="status status--VALUE">LABEL</span>`
export function formatDateTime(iso)    // '26 Sep 2026, 09:05' (local time, 24h, zero-padded); invalid → ''
export const renderAlert = (message, type = 'error')   // '' when no message; else <div class="alert alert--TYPE" role="alert|status">
export const renderEmptyRow = (cols, text)            // <tr><td colspan="COLS" class="data-table__empty">TEXT</td></tr>
```

## 4. `js/admin/views/layout.js`
`renderAdminShell({ user, active, title })`:
```html
<a class="skip-link" href="#admin-main">Skip to content</a>
<div class="admin">
  <aside class="admin__sidebar">
    <a class="admin__brand" href="index.html"><img src="../assets/img/logo-mark.svg" alt="" width="32" height="32"><span>PrakritTattva <small>Console</small></span></a>
    <nav class="admin-nav" aria-label="Console"><ul class="admin-nav__list">
      <li><a class="admin-nav__link" href="HREF" [aria-current="page"]>ICON<span>LABEL</span></a></li>  ← navFor(user.role)
    </ul></nav>
  </aside>
  <div class="admin__body">
    <header class="admin__topbar"><h1 class="admin__title">TITLE</h1>
      <div class="admin__user"><span class="admin__user-name">NAME</span> STATUS-BADGE(role)
        <a class="admin__store-link" href="../index.html">View store</a>
        <button class="btn btn--ghost btn--sm" type="button" data-action="logout">Log out</button></div></header>
    <main class="admin__main" id="admin-main" tabindex="-1" data-mount="admin-main"></main>
  </div>
</div>
```
`renderLoginForm({ error = '' } = {})`: `form.login-form[novalidate][data-js="login-form"]` with `<h1 class="login-form__title">Staff sign in</h1>`,
optional `.alert.alert--error[role="alert"]`, email field (`id="login-email"`, `autocomplete="username"`), password field
(`id="login-password"`, `type="password"`, `autocomplete="current-password"`), submit "Sign in". Use the `.field` pattern.
`renderStatCards(stats)`: `<ul class="stat-grid"><li class="stat-card"><a class="stat-card__link" href><span class="stat-card__value">…</span><span class="stat-card__label">…</span></a></li></ul>`.

## 5. `js/admin/views/dashboard.js`: `buildDashboardStats(role, { users, inventory, orders, tickets })`
Stat objects `{ key, label, value, href }`:
`users` "Users" (count, users.html) · `low` "Low-stock items" (stock ≤ 5, `inventory.html?low=1`) ·
`toShip` "Orders to ship" (status placed or packed, orders.html) · `tickets` "Open tickets" (open or in_progress, tickets.html).
Per role: admin → users, low, toShip, tickets · inventory → low, toShip · support → tickets, toShip · other → [].

## 6. Admin HTML (all 8 console pages share this head; create login and index now, the rest in later phases)
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Dashboard | PrakritTattva Console</title>
  <link rel="icon" href="../assets/img/favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Lora:wght@500;600;700&display=swap">
  <link rel="stylesheet" href="../css/main.css">
  <link rel="stylesheet" href="../css/admin.css">
</head>
<body class="admin-page">
  <p class="admin-loading">Loading console…</p>
  <script type="module" src="../js/pages/admin/dashboard.js"></script>
</body>
</html>
```
`admin/login.html` body: `<main class="login-page" id="main"><div data-mount="login"></div></main>` + script `login.js`.

## 7. Page scripts (side effects allowed)
**`js/pages/admin/boot.js`**
```js
export const session = createSession(sessionStorage);                 // staff tokens: sessionStorage
export const api = createApi({ fetchImpl: (...a) => fetch(...a), getToken: session.getToken,
  onUnauthorized: () => { session.clear(); location.href = 'login.html'; } });
export function bootAdmin(pageKey, title) {
  // no user → location.href = 'login.html'; return null
  // !canAccess(user.role, pageKey) → location.href = 'index.html'; return null
  // document.body.innerHTML = renderAdminShell({ user, active: pageKey, title }); wire [data-action="logout"] (clear + go to login)
  // return { user, main: document.querySelector('[data-mount="admin-main"]') }
}
```
**`login.js`**: if already logged in → index.html. Render the form; on submit `api.login` → if role not in `STAFF_ROLES`
show "This sign-in is for staff only. Customers can sign in on the store." and do NOT save; else `session.save(token, user)` → index.html.
Errors → re-render with `err.message`. Disable the button while waiting.
**`dashboard.js`**: `bootAdmin('dashboard', 'Dashboard')`; load only what the role may see (admin: users; admin/inventory: inventory;
everyone: orders; admin/support: tickets) with `Promise.all`; render greeting + `renderStatCards(buildDashboardStats(...))`; errors → `renderAlert`.

## 8. `css/admin.css`: patterns
Same rules as the storefront (tokens only, BEM, no IDs, mobile-first).
- `.admin-page` bg leaf-50. `.admin { display: grid; min-height: 100vh; }` → 1024px `grid-template-columns: 240px 1fr`.
- `.admin__sidebar` `background: var(--color-forest-900)`, leaf-100 text; at 1024px `position: sticky; top: 0; height: 100vh`.
- `.admin-nav__list` horizontal scroll on mobile (flex, overflow-x auto) → vertical column at 1024px.
  `.admin-nav__link` flex with icon, radius sm, hover forest-800; `.admin-nav__link[aria-current="page"]` forest-700 bg, white, 600.
- `.admin__topbar` white bar, flex-wrap space-between, bottom border. `.admin__main` padding `--space-6`, grid gap `--space-6`.
- `.table-wrap { overflow-x: auto; }` white, border, radius md. `.data-table` full width, collapse, `--fs-sm`; `th` leaf-50 bg, ink-600;
  cells padding `--space-3`, bottom border; row hover leaf-50; `.data-table__num` right-aligned, `font-variant-numeric: tabular-nums`.
- `.status` pill (`--fs-xs`, 700). Colours: open/placed/high → sale bg + white; in_progress/packed → gold bg + ink-900;
  resolved/shipped/delivered/active → leaf-100 + forest-800; closed/cancelled/inactive/low → border colour + ink-600; admin/support → forest-800 + white.
- `.alert` left border 4px; `.alert--error` error colour; `.alert--success` leaf-100 bg, forest-700 border.
- `.stat-grid` `repeat(auto-fill, minmax(200px, 1fr))`; `.stat-card__value` heading font `--fs-3xl` forest-800.
- `.login-page` full-height grid `place-items: center`; `.login-form` white card, max 400px, shadow-md.
- `.btn--danger` error bg, white (used in Phase 17).

## Try it
`npm start` → http://localhost:3000/admin/login.html → sign in with the seeded admin.

## Hermes prompt
> Read docs/00-context.md, docs/00-backend-context.md, docs/PROGRESS.md and docs/phase-16.md. Do ONLY Phase 16.
> Run `node --test tests/phase-16.test.js` until it passes, then `npm test`, append a Phase 16 entry to docs/PROGRESS.md, then stop.


# Phase 17: Admin Console: Users and Customers

**Goal:** admins add staff or customer users, change roles, deactivate or reactivate, and delete users. Staff can view the customer list (CRM).
**Test:** `node --test tests/phase-17.test.js`
**Files to read:** `docs/00-backend-context.md` (sections 3–5, 7), `docs/PROGRESS.md`, `js/pages/admin/boot.js`, `js/admin/views/common.js` (exports).
**Files to write:** `js/admin/views/users.js`, `js/admin/views/customers.js`, `js/pages/admin/users.js`, `js/pages/admin/customers.js`,
`admin/users.html`, `admin/customers.html`, additions to `css/admin.css`.

---

## 1. `js/admin/views/users.js`
```js
export const ROLE_OPTIONS = ['admin', 'inventory', 'support', 'customer'];
export function renderUsersTable(users, meId)
export function renderUserForm()
export function validateUserForm(data)   // name required · email valid (same regex as js/lib/validate.js) · password ≥ 8 · role in ROLE_OPTIONS
```
**Table** (`.table-wrap > table.data-table`, `<caption class="u-visually-hidden">Users</caption>`, 6 `<th scope="col">`:
Name, Email, Role, Status, Created, and a visually hidden "Actions"). One row per user:
```html
<tr data-user-id="ID">
  <td>NAME [<small>(you)</small> when id === meId]</td><td>EMAIL</td>
  <td><label class="u-visually-hidden" for="role-ID">Role for NAME</label>
      <select class="field__input field__input--sm" id="role-ID" data-action="change-role">…ROLE_OPTIONS, current selected…</select></td>
  <td>renderStatusBadge(active ? 'active' : 'inactive')</td>
  <td>formatDateTime(createdAt)</td>
  <td class="data-table__actions">
    <button class="btn btn--ghost btn--sm" type="button" data-action="toggle-active">Deactivate | Activate</button>
    <button class="btn btn--danger btn--sm" type="button" data-action="delete-user" aria-label="Delete NAME">Delete</button></td>
</tr>
```
For **your own row** (`id === meId`) the select and both buttons get `disabled`. No users → `renderEmptyRow(6, 'No users found.')`.
Escape every value.

**Form** `form.admin-form[novalidate][data-js="user-form"]` with `<h2 class="admin-form__title">Add user</h2>` and `.field`s (ids `nu-NAME`,
error slots `nu-NAME-error`, `aria-describedby`): name, email (`type=email`), password (`type=password`, `autocomplete="new-password"`,
label "Temporary password"), role `<select>` of ROLE_OPTIONS (default `support`). Submit "Create user".

## 2. `js/admin/views/customers.js`
```js
export function sortCustomers(list, by = 'spent')   // 'spent' → totalSpent desc; 'orders' → orderCount desc; 'name' → A–Z; new array
export function renderCustomersTable(customers)
```
Columns: Name, Email (`mailto:` link), Orders (`.data-table__num`), Total spent (`formatINR`, num), Joined (`formatDateTime`).
Rows `tr[data-customer-id]`. Empty → `renderEmptyRow(5, 'No customers yet.')`.

## 3. Pages
`admin/users.html` and `admin/customers.html`: the Phase 16 head, titles "Users | PrakritTattva Console" / "Customers | PrakritTattva Console",
scripts `../js/pages/admin/users.js` / `customers.js`.

**`js/pages/admin/users.js`**
```js
const ctx = bootAdmin('users', 'Users');
if (ctx) { … }
```
- Main layout: `<div data-js="flash" aria-live="polite"></div><div class="admin-split"><section data-mount="users-table"></section><aside>FORM</aside></div>`.
- `flash(message, type)` → `renderAlert` into the flash box. `load()` → `api.listUsers()` → `renderUsersTable(users, me.id)`.
- Delegated `change` on the table: `[data-action="change-role"]` → `api.updateUser(id, { role })` → flash → `load()`.
- Delegated `click`: `delete-user` → `window.confirm('Delete NAME? This cannot be undone.')` → `api.deleteUser(id)`;
  `toggle-active` → `api.updateUser(id, { active: !currentlyActive })`. Always `load()` after; errors → flash error.
- Form submit: `readForm` → `applyErrors(form, validateUserForm(data))` → `api.createUser(data)` → reset, flash "NAME added.", `load()`.
  Server errors: if `err.details` → `applyErrors(form, err.details)`; flash `err.message` (e.g. 409 "Email already registered").

**`js/pages/admin/customers.js`**: `bootAdmin('customers', 'Customers')` → `api.listCustomers()` →
`renderCustomersTable(sortCustomers(customers, 'spent'))`; error → `renderAlert`.

## 4. `css/admin.css` additions
`.admin-split { display: grid; gap: var(--space-6); align-items: start; }` → 1024px `grid-template-columns: 1fr 360px`.
`.admin-form, .admin-card` white panels (border, radius md, padding `--space-6`, grid gap `--space-4`).
`.data-table__actions` flex-wrap, gap `--space-2`, justify end. `.data-table__empty` centered ink-400, padding `--space-8`.
`.field__input--sm` min-height 36px, smaller padding. `.btn--danger:hover:not(:disabled)` darker (ink-900 bg).

## Try it
Sign in as admin → Users → add a "support" user → sign out → sign in as that user: the Users link is gone and `/admin/users.html` redirects.

## Hermes prompt
> Read docs/00-backend-context.md, docs/PROGRESS.md and docs/phase-17.md. Do ONLY Phase 17.
> Run `node --test tests/phase-17.test.js` until it passes, then `npm test`, append a Phase 17 entry to docs/PROGRESS.md, then stop.


# Phase 18: CRM: Inventory Quantities, Stock Log, Orders Board

**Goal:** inventory staff search and filter stock, update quantities (add, remove, or set an exact count, with a reason),
see recent stock changes, and move orders through `placed → packed → shipped → delivered` (or cancel).
**Test:** `node --test tests/phase-18.test.js`
**Files to read:** `docs/00-backend-context.md` (sections 3, 4, 7), `docs/PROGRESS.md`, `js/pages/admin/users.js` (pattern to copy).
**Files to write:** `js/admin/views/inventory.js`, `js/admin/views/orders.js`, `js/pages/admin/inventory.js`, `js/pages/admin/orders.js`,
`admin/inventory.html`, `admin/orders.html`, additions to `css/admin.css`.

---

## 1. `js/admin/views/inventory.js`
```js
export const LOW = 5;
export const stockLevel = (n) => (n === 0 ? 'out' : n <= LOW ? 'low' : 'ok');
export function filterInventory(items, { q = '', level = 'all' } = {})
  // q: case-insensitive match on productName OR variantId; level: 'all' | 'ok' | 'out' | 'low' ('low' ALSO includes 'out')
export function parseStockChange(mode, value, reason = '')
  // value is the input string. Not a whole number → { error: 'Enter a whole number.' }
  // 'set'    → n ≥ 0  → { change: { stock: n, reason } }
  // 'add'    → n > 0  → { change: { delta: n, reason } }
  // 'remove' → n > 0  → { change: { delta: -n, reason } }
  // other mode → { error: 'Choose an action.' }   (reason is trimmed; every failure returns { error })
export function renderInventoryTable(items)
export function renderStockDialog(item)
export function renderStockLog(log)
```
**Table** columns: Product (name + `<br><small>variantId</small>`), Pack, Price (INR, num), Stock (num, `data-js="stock"`),
Level (`<span class="level level--ok|low|out">In stock | Low | Out of stock</span>`), Updated (formatDateTime or ''), Actions.
Row: `<tr data-variant-id="ID" class="data-table__row--LEVEL">`. Action:
`<button class="btn btn--secondary btn--sm" type="button" data-action="edit-stock" aria-label="Update stock for NAME LABEL">Update</button>`.
Empty → `renderEmptyRow(7, 'No items match.')`.

**Dialog** (native `<dialog>`: focus trapping and Esc to close come free):
```html
<dialog class="dialog" data-js="stock-dialog" aria-labelledby="stock-dialog-title">
  <form class="admin-form" method="dialog" novalidate data-js="stock-form" data-variant-id="ID">
    <h2 class="admin-form__title" id="stock-dialog-title">NAME (LABEL)</h2>
    <p>Current stock: <strong>N</strong></p>
    <fieldset class="field"><legend class="field__label">Action</legend>
      radio name="mode": add (checked) "Add stock" · remove "Remove stock" · set "Set exact count"   (label.checkbox)
    </fieldset>
    .field qty: <input id="stock-qty" name="qty" type="number" inputmode="numeric" min="0" step="1" aria-describedby="stock-qty-error"> + error slot
    .field reason: <input id="stock-reason" name="reason" maxlength="200" placeholder="New batch, damaged, stock count…">
    <div class="dialog__actions"><button class="btn btn--ghost" type="button" data-action="close-dialog">Cancel</button>
      <button class="btn btn--primary" type="submit">Save</button></div>
  </form>
</dialog>
```
**Log**: `<ol class="log-list">` → `<li class="log-list__item"><strong>VARIANT</strong>: FROM → TO <span class="log-list__meta">USER · DATE · REASON</span></li>`;
empty → one item "No changes yet."

## 2. `js/admin/views/orders.js`
```js
export const ORDER_STATUSES = ['placed', 'packed', 'shipped', 'delivered', 'cancelled'];
export const nextStatuses = (s) => ({ placed: ['packed', 'cancelled'], packed: ['shipped', 'cancelled'], shipped: ['delivered'], delivered: [], cancelled: [] }[s] || []);
export function renderOrdersTable(orders, { canEdit = false } = {})
```
Columns: Order (id + small date), Customer (name + small "city · phone"), Items (`NAME (LABEL) × QTY` joined with `<br>`),
Total (INR, num), Status (badge), Actions. Row `tr[data-order-id]`. When `canEdit` **and** `nextStatuses` is not empty:
a labelled `<select class="field__input field__input--sm" id="os-ID" data-action="order-status">` with a first option `value=""` "Move to…"
plus the next statuses. Empty → `renderEmptyRow(6, 'No orders yet.')`.

## 3. Pages
HTML: Phase 16 head; titles "Inventory | …" / "Orders | …"; scripts `inventory.js` / `orders.js`.

**`js/pages/admin/inventory.js`**: `bootAdmin('inventory', 'Inventory')`. Main:
flash box · `<form class="toolbar" data-js="inv-filter" role="search">` with labelled search input `q` and level select
(`all`, `low` "Low + out of stock", `out`, `ok`; pre-select `low` when `new URLSearchParams(location.search).get('low') === '1'`) ·
table mount · `<section class="admin-card"><h2>Recent changes</h2><div data-mount="stock-log"></div></section>` · dialog mount.
- `load()`: `api.listInventory()` → keep `items` → `draw()`; `api.stockLog()` → first 20 → `renderStockLog`.
- `draw()`: `renderInventoryTable(filterInventory(items, { q, level }))`; re-draw on the filter form's `input` event (prevent its submit).
- Click `edit-stock` → render the dialog for that item → `dialog.showModal()` → focus qty. Cancel → `dialog.close()`.
  Submit → `parseStockChange(form.mode.value, form.qty.value, form.reason.value)`; error → show in `#stock-qty-error`, `aria-invalid`;
  else `api.updateStock(variantId, change)` → close → flash "NAME (LABEL) is now N." → `load()`; API error → show in the error slot.

**`js/pages/admin/orders.js`**: `bootAdmin('orders', 'Orders')`; `canEdit = role is admin or inventory`; status filter chips
(`nav.chip-row` of `a.chip`, All + each status, `aria-current="page"` on the current `?status=`); table mount;
`change` on `[data-action="order-status"]` (non-empty) → `api.updateOrder(id, value)` → flash → reload.

## 4. `css/admin.css` additions
- `.toolbar` flex-wrap gap; inputs `flex: 1 1 200px; width: auto`.
- `.chip-row` flex, gap, overflow-x auto; `.chip` pill (white, border); `.chip[aria-current="page"]` forest-800 bg, white.
- `.level` pill like `.status`; `.level--ok` leaf-100/forest-800; `.level--low` gold/ink-900; `.level--out` sale/white.
- `.dialog { border: 0; border-radius: var(--radius-lg); padding: 0; width: min(480px, calc(100% - 32px)); box-shadow: var(--shadow-md); }`
  `.dialog::backdrop { background: rgba(19, 58, 34, 0.45); }` (rgba is fine; hex is not). `.dialog__actions` flex end, gap.
- `.log-list` grid gap `--space-2`, no bullets; `.log-list__meta` ink-600.

## Hermes prompt
> Read docs/00-backend-context.md, docs/PROGRESS.md and docs/phase-18.md. Do ONLY Phase 18.
> Run `node --test tests/phase-18.test.js` until it passes, then `npm test`, append a Phase 18 entry to docs/PROGRESS.md, then stop.


# Phase 19: Support Portal (Staff Side)

**Goal:** support staff see a prioritised ticket queue, open a ticket, read the conversation, reply, and change status, priority and assignee.
**Test:** `node --test tests/phase-19.test.js`
**Files to read:** `docs/00-backend-context.md` (sections 3, 4, 7), `docs/PROGRESS.md`, `js/pages/admin/orders.js` (pattern).
**Files to write:** `js/admin/views/tickets.js`, `js/pages/admin/tickets.js`, `js/pages/admin/ticket.js`, `admin/tickets.html`,
`admin/ticket.html`, additions to `css/admin.css`.

---

## 1. `js/admin/views/tickets.js` (reused by the customer help desk in Phase 20, so keep it generic)
```js
export const TICKET_STATUSES = ['open', 'in_progress', 'resolved', 'closed'];
export const TICKET_PRIORITIES = ['low', 'normal', 'high'];
export function sortTickets(list)          // new array: priority high → normal → low, then updatedAt newest first (ISO strings compare as text)
export function renderTicketFilters(activeStatus)
export function renderTicketList(tickets, { basePath = 'ticket.html' } = {})
export function renderThread(ticket)
export function renderReplyForm({ disabled = false } = {})
export function renderTicketDetail(ticket, { staff = [] } = {})
```
**Filters**: `<nav class="chip-row" aria-label="Filter tickets">`, chips: All (`tickets.html`) + one per status (`tickets.html?status=S`,
text `labelFor(S)`); the active one (or All when empty) gets `aria-current="page"`.

**List**: empty → `<p class="empty-note">No tickets here.</p>`. Else:
```html
<ul class="ticket-list">
  <li class="ticket-list__item ticket-list__item--PRIORITY">
    <a class="ticket-list__link" href="BASEPATH?id=TK-0001">
      <span class="ticket-list__id">TK-0001</span><span class="ticket-list__subject">SUBJECT</span>
      <span class="ticket-list__meta">NAME · CATEGORY LABEL · UPDATED</span></a>
    STATUS BADGE PRIORITY BADGE
  </li>
</ul>
```
**Thread**: `<ol class="thread">` → `<li class="thread__message [thread__message--staff]"><p class="thread__meta"><strong>AUTHOR</strong>
[<span class="status status--support">Support</span>] · <time datetime="AT">formatDateTime</time></p><p class="thread__body">BODY</p></li>`.
**Escape the body**: it is customer input.
**Reply form**: `disabled` → `<p class="empty-note">This ticket is closed.</p>`; else `form.reply-form[novalidate][data-js="reply-form"]`
with a `.field` textarea `id="reply-body" name="body" rows="4" maxlength="5000"` labelled "Your reply" + error slot, submit "Send reply".
**Detail**:
```html
<article class="ticket" data-ticket-id="ID">
  <header class="ticket__header"><p class="ticket__id">ID STATUS-BADGE</p><h2 class="ticket__subject">SUBJECT</h2>
    <dl class="ticket__facts"><dt>From</dt><dd>NAME (<a href="mailto:EMAIL">EMAIL</a>)</dd><dt>Category</dt><dd>…</dd>
      [<dt>Order</dt><dd>ORDER ID</dd>]<dt>Opened</dt><dd>…</dd></dl></header>
  <form class="ticket__controls" data-js="ticket-controls">
    3 labelled selects: status (id tk-status, name status) · priority (tk-priority, priority) · assignee (tk-assignee, name assigneeId:
    first option value="" "Unassigned", then one per staff user) with current values selected
  </form>
  THREAD
  REPLY FORM (disabled when status is closed)
</article>
```

## 2. Pages
HTML: Phase 16 head; "Support tickets | …" → `tickets.js`; "Ticket | …" → `ticket.js`.
**`tickets.js`**: `bootAdmin('tickets', 'Support tickets')`; `status = ?status`; `api.listTickets({ status })` →
`renderTicketFilters(status) + renderTicketList(sortTickets(tickets))`.
**`ticket.js`**: `bootAdmin('tickets', 'Ticket')`; `id = ?id`. Staff list for the assignee select: admin → `api.listUsers()` filtered to
active admin/support users; support → just `[user]` (they can assign to themselves). `draw(ticket, flashHtml)` renders
`<p><a href="tickets.html">← All tickets</a></p>`, a flash box and the detail, then wires:
- `change` on `[data-js="ticket-controls"]` → `api.updateTicket(id, { [name]: value === '' ? null : value })` → `draw(updated, success alert)`.
- reply submit → `readForm` → empty → `applyErrors(form, { body: 'Write a reply first.' })`; else `api.replyTicket(id, body)` → `draw(updated, 'Reply sent.')`.
- Errors → re-draw with an error alert. Load with `api.getTicket(id)`.

## 3. `css/admin.css` additions
- `.ticket-list` grid gap; `.ticket-list__item` white card, flex-wrap, `border-left: 4px solid var(--color-leaf-300)`;
  `.ticket-list__item--high { border-left-color: var(--color-sale); }`; link grid, subject 700, meta ink-600 `--fs-sm`.
- `.ticket__facts` grid `max-content 1fr`; `.ticket__controls` white panel, grid → 768px 3 columns.
- `.thread` grid gap `--space-3`; `.thread__message` white bubble (border, radius md, max-width 60ch);
  `.thread__message--staff { background: var(--color-leaf-100); border-color: var(--color-leaf-300); margin-left: auto; }`;
  `.thread__body { white-space: pre-wrap; }` (keeps the customer's line breaks, still escaped).
- Make sure `.status--open` and `.status--high` exist (Phase 16).

## Hermes prompt
> Read docs/00-backend-context.md, docs/PROGRESS.md and docs/phase-19.md. Do ONLY Phase 19.
> Run `node --test tests/phase-19.test.js` until it passes, then `npm test`, append a Phase 19 entry to docs/PROGRESS.md, then stop.


# Phase 20: Customer Account, Help Desk, and Connecting the Storefront

**Goal:** customers can register, sign in, see their orders and raise or track support requests. Checkout saves real orders
(with stock checks), the contact form creates tickets, and product pages show live stock. If the API is not running
(python static preview), the site still works as before.
**Test:** `node --test tests/phase-20.test.js`
**Files to read:** `docs/00-context.md`, `docs/00-backend-context.md` (sections 4, 7), `docs/PROGRESS.md`, `js/pages/app.js`, `js/pages/checkout.js`.
**Files to write:** add `applyStock` to `js/lib/catalog.js`; new `js/components/account.js`, `js/components/support.js`,
`account.html`, `support.html`, `js/pages/account.js`, `js/pages/support.js`; update `js/components/header.js`, `js/pages/app.js`,
`js/pages/checkout.js`, `js/pages/contact.js`, every `js/pages/*.js`, `css/layout.css`, `css/pages/content.css`, `README.md`.

---

## 1. `applyStock(stockMap, list = products)` in `js/lib/catalog.js`
For every variant whose id is in `stockMap` with an integer value ≥ 0, set `variant.stock` to it. Ignore anything else.
Return how many variants were updated. `null` or a non-object → 0. (It mutates the product objects on purpose, so every
component that reads `products` sees live stock.)

## 2. Header: account link
In `renderHeader`, before the cart link:
`<a class="site-header__account" href="account.html" aria-label="My account">${icon('handshake')}</a>` (style it like the cart icon).

## 3. `js/pages/app.js`
```js
export const cart = createCart(localStorage);
export const customer = createSession(localStorage, CUSTOMER_TOKEN_KEY);
export const api = createApi({ fetchImpl: (...a) => fetch(...a), getToken: customer.getToken, onUnauthorized: () => customer.clear() });
async function syncStock()          // race api.getStock() against a 2.5 s timeout; on success applyStock(r.stock); swallow every error
export async function bootPage(active = '') { await syncStock(); …everything it did before… }
```
Update **every** page script to `await bootPage(...)` (top-level await works in module scripts) so pages render **after** live stock arrives.

## 4. Checkout → API (`js/pages/checkout.js`)
After client validation passes: disable the button, then
```js
try {
  const { order } = await api.placeOrder({ items: cart.getItems(), customer: data, coupon });
  finish(order);                                   // save to ORDER_KEY, clear cart + coupon, go to order-success.html
} catch (err) {
  if (err.status === 0) { finish(buildOrder(cart.getItems(), data, coupon, new Date(), Math.random)); return; }   // offline preview
  if (err.status === 409 && err.details) { show "Sorry, only AVAILABLE left of PRODUCT NAME. Please update your cart." as .alert--error; return; }
  if (err.details) { applyErrors(form, err.details); return; }
  show a generic .alert--error
}
```
(The server order has the same shape `renderOrderSuccess` expects, so the success page needs no change.)
Also redirect to `cart.html` if the cart is empty. Move the `.alert`, `.alert--error` and `.alert--success` styles into `css/layout.css`
(storefront pages do not load admin.css), using the same token-only colours.

## 5. Contact form → ticket (`js/pages/contact.js`)
After `validateContact` passes: `api.createTicket({ name, email, subject: 'Message from contact form', category: 'other', message })`
→ message "Thank you! Your request TK-0007 is with our team. We will reply within one working day." and reset.
`err.status === 0` → "We could not send your message right now. Please email us instead."; other errors → `err.message`.

## 6. `js/components/account.js`
```js
export function renderAuthForms()           // two forms side by side in <div class="auth-grid">
export function validateRegister(data)      // name required, email valid, password ≥ 8
export function renderAccountHeader(user)   // greeting "Namaste, FIRSTNAME", email, link support.html, button[data-action="customer-logout"]
export function renderOrderHistory(orders)
```
- Sign-in form `form.auth-form[novalidate][data-js="login-form"][aria-labelledby="login-title"]` with `<h2 id="login-title">Sign in</h2>`,
  fields `li-email` (`type=email autocomplete=email`) and `li-password` (`type=password autocomplete=current-password`),
  `<p class="auth-form__msg" aria-live="polite"></p>`, submit.
- Register form `data-js="register-form"`, `<h2 id="register-title">Create an account</h2>`, fields `rg-name` (`autocomplete=name`),
  `rg-email`, `rg-password` (`autocomplete=new-password minlength=8`, label "Password (8+ characters)"), message `p`, submit.
- Every input uses the `.field` pattern with an error slot `ID-error` and `aria-describedby`.
- **Order history**: empty → `.empty-state` "No orders yet" / "You have not placed any orders yet." / link shop.html.
  Else `<ul class="order-history">` → `<li class="order-history__item" data-order-id="ID">` with id + status badge
  (`renderStatusBadge` from `js/admin/views/common.js`), meta line `<time datetime="createdAt">formatDate(createdAt.slice(0, 10))</time> · N items · TOTAL`,
  a `<ul class="order-history__lines">` of `NAME (LABEL) × QTY`, and `<a class="order-history__help" href="support.html?order=ID">Need help with this order?</a>`.

## 7. `js/components/support.js`
```js
export const TICKET_CATEGORY_OPTIONS = [['order', 'My order'], ['product', 'A product'], ['delivery', 'Delivery'], ['payment', 'Payment'], ['other', 'Something else']];
export function renderTicketForm({ user = null, orderId = '' } = {})
export function validateTicket(data, { loggedIn = false } = {})
```
Form `form.ticket-form[novalidate][data-js="ticket-form"]`, `<h2>Raise a request</h2>`:
- Guest: `.field`s `tf-name` (name) and `tf-email` (email). Signed in: instead `<p class="ticket-form__who">Signed in as NAME (EMAIL)</p>`.
- `tf-category` select (default `order` when orderId is given, else `other`), `tf-order` "Order ID (optional)" (value = orderId),
  `tf-subject` (maxlength 120), `tf-message` textarea (rows 5, maxlength 5000), `<p class="ticket-form__msg" aria-live="polite"></p>`, submit "Send request".
- `validateTicket`: guests need name + valid email; category in the list; subject 1–120; message ≥ 10;
  orderId optional but if given must match `/^PT-\d{8}-\d{4}$/`.

## 8. Pages
`account.html` and `support.html` use the **standard storefront shell** (Phase 04) with:
titles "My Account | PrakritTattva" / "Help & Support | PrakritTattva", unique descriptions (≥ 50 chars), `data-page="account"` / `"support"`,
main = `.page-header` with the page `<h1>` + `<div class="container section"><div data-mount="account|support"></div></div>`.
Do not add them to `sitemap.xml` (they are personal pages).

**`js/pages/account.js`** (`await bootPage('')`): `draw()`:
- Signed out → `renderAuthForms()`. Sign-in submit → `api.login` → if role is not `customer` show "Staff should sign in at the staff console."
  (don't save) → else `customer.save(token, user)` → `draw()`. Register submit → `validateRegister` + `applyErrors` → `api.register` → save → `draw()`;
  server details → `applyErrors`; message → `.auth-form__msg`.
- Signed in → `renderAccountHeader(user)` + `<h2>Your orders</h2>` + `api.myOrders()` → `renderOrderHistory`. Logout → `customer.clear()` → `draw()`.
  401 → it was cleared by `onUnauthorized`, so `draw()` again.

**`js/pages/support.js`** (`await bootPage('contact')`):
- `?id=` and signed in → load `api.getTicket(id)`, show "← All my requests", `<h2>ID: SUBJECT</h2>`, `renderThread(ticket)` and
  `renderReplyForm({ disabled: status === 'closed' })` (reuse from `js/admin/views/tickets.js`); reply → `api.replyTicket` → reload.
- Otherwise: `<div class="support-layout">` with the ticket form (prefilled from `?order=`) and, if signed in, "My requests" =
  `renderTicketList(myTickets, { basePath: 'support.html' })`, else a note linking to account.html.
  Submit → `validateTicket` → `api.createTicket({ ...data, orderId: data.orderId || null })` → "Thank you! Your request number is TK-…".

## 9. CSS (`css/pages/content.css`)
`.auth-grid` 1 → 768px 2 columns; `.auth-form` white panel. `.account-head` flex-wrap panel. `.order-history` grid gap;
`.order-history__item` white card. `.support-layout` 1 → 1024px `1.2fr 1fr`. `.ticket-form` white panel grid gap.
The shared `.thread`, `.ticket-list`, `.status` styles live in admin.css; **copy the few you need** into content.css
(storefront pages must not load admin.css).

## 10. README.md: add sections
`## Backend`: `export JWT_SECRET=$(openssl rand -hex 32)`, `ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run seed`, `npm start`, data lives in `data/`.
`## Staff console`: open `/admin/login.html`; the roles table from 00-backend-context.md.
`## Security`: HTTPS reverse proxy, keep `JWT_SECRET` private (changing it signs everyone out), back up `data/`, never commit `data/` or `.env`,
the python static server has no API (orders then stay in the browser only).

## Done when
Phase 20 test passes and the **whole** `npm test` is green (220 tests). Then walk through:
register → order → see it in "My account" → raise a ticket → staff replies in the console → customer sees the reply.

## Hermes prompt
> Read docs/00-context.md, docs/00-backend-context.md, docs/PROGRESS.md and docs/phase-20.md. Do ONLY Phase 20.
> Work in the section order. Run `node --test tests/phase-20.test.js` until it passes, then `npm test` and fix any earlier phase you broke,
> append a Phase 20 entry to docs/PROGRESS.md, then stop.

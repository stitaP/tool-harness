# India's Handicraft Toys — static information website

## Goal
A static website (plain HTML, CSS and a little vanilla JavaScript; no build step, no frameworks, no external CDNs) that
introduces the traditional handicraft toy industries of India: what each craft is, where it is made, the materials and
techniques, the artisans and clusters, Geographical Indication (GI) status, and the latest facts about the sector
(market, exports, government schemes, recent news). It must open straight from `index.html` and work offline.

## Audience
Students, tourists, buyers and gift shops who want a reliable, readable overview, with sources.

## Content (research needed — use current, cited sources)
- Wooden and lacquerware toys: Channapatna (Karnataka), Etikoppaka (Andhra Pradesh), Kondapalli (Andhra Pradesh),
  Varanasi wooden lacquerware toys (Uttar Pradesh), Kinnal (Karnataka), Nirmal (Telangana), Sawantwadi (Maharashtra).
- Clay and terracotta toys: Krishnanagar clay dolls (West Bengal), Bankura terracotta (West Bengal), Thanjavur dolls
  (Tamil Nadu), Asharikandi terracotta (Assam).
- Cloth, fibre and other toys: Rajasthani kathputli puppets, Tholu Bommalata leather puppets (Andhra Pradesh),
  Nadaun / sola-pith and other regional crafts where sources allow.
- For each craft: region, materials, technique, colours/dyes (natural vs. chemical), GI tag (yes/no, year where known),
  typical products, a cluster/artisan fact, and source links.
- Sector facts: size of India's toy market, toy exports/imports trend, BIS quality-control order for toys, National
  Action Plan for Toys / Toycathon, the GI and ODOP (One District One Product) programmes — with the year of every figure.

## Pages
1. `index.html` — home: hero, what makes Indian handicraft toys special, cards linking to each craft family, latest facts strip.
2. `crafts.html` — all crafts in a filterable grid (filter by material and state), each card with a short summary.
3. One detail section per craft family: `wooden.html`, `clay.html`, `puppets.html` (each craft with the fields above).
4. `industry.html` — sector facts, schemes and a timeline of recent developments, every figure with year and source.
5. `sources.html` — every source used, grouped by page, with the date it was checked.
6. `about.html` — purpose of the site and how the facts were gathered.

## Requirements
- Shared `css/style.css` (responsive: phone 360px to desktop; accessible colour contrast; visible focus states).
- Shared header navigation and footer on every page; correct relative links (no broken links).
- `js/filter.js` for the crafts grid filter (works with keyboard; no JS errors in the console).
- Semantic HTML (header/nav/main/footer, one h1 per page, alt text on any images); page titles and meta descriptions.
- No copied paragraphs from sources: facts summarised in our own words, each with a link.
- Images optional: use CSS/emoji/SVG illustrations made locally; do not hotlink images.

## Open questions (research these on the web; record every answer with its source URL and year)
1. Which Indian handicraft toys hold a Geographical Indication (GI) tag, and in which year was each registered (Channapatna, Etikoppaka, Kondapalli, Varanasi wooden lacquerware, Thanjavur dolls, Krishnanagar clay dolls, Nirmal, Asharikandi)?
2. How are Channapatna toys made today (wood species, lac turning, vegetable dyes), and how many artisans work in the cluster?
3. What materials and natural dyes do Etikoppaka and Kondapalli toy makers use, and what are their signature products?
4. What are Krishnanagar clay dolls, Bankura terracotta horses and Thanjavur dolls made of, and how are they made?
5. What are Rajasthani kathputli and Andhra Tholu Bommalata leather puppets, and what is their current state?
6. What is the latest estimate of India's toy market size, and how have India's toy exports and imports changed since 2020 (with years)?
7. What does the BIS Quality Control Order for toys require, and from when has it applied (including handicraft toy exemptions)?
8. What are the National Action Plan for Toys, Toycathon and the ODOP (One District One Product) entries for toys, and what did they do?
9. What recent news (2024-2026) is there about Indian handicraft toy clusters (orders, exhibitions, challenges)?

## Checks
`tests/check_site.py` (Python standard library only): every page exists, internal links and assets resolve, one `<h1>`, a
`<title>` and a meta description per page, and `sources.html` has at least one link per craft.

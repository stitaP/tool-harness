# India's Handicraft Toys: design → board

Board: **India Toy Crafts** (draft): 27 stories in 7 main features (MF001, MF002, MF003, MF004, MF005, MF006, MF007)
Source: <projects>/india-toy-crafts/specs/design.md

## Summary
A static, offline-capable information website for people seeking accessible details about India's traditional handicraft toy industries, built with plain HTML, CSS, and vanilla JavaScript for artisans, educators, and craft enthusiasts.

Stack: HTML, CSS, vanilla JavaScript, Python standard library
Checking: No build step or framework; validate by opening index.html directly, checking static file paths, running local server via Python standard library if needed, and manually checking offline behavior, links, accessibility, and content sources before build completion.

## Research
0 of 0 questions answered (research.md), 0 PDF(s) read and saved in sources/.

## Prior art
- none

## Story check
20 story(ies) rewritten by the check, 4 added for uncovered requirements, 6 still flagged for review, 4 dead reference link(s) removed.

## Requirements still uncovered (check before approving)
- No story explicitly covers GI status for all craft categories, especially clay, cloth/fibre/other, and sector-wide GI facts.
- No story explicitly covers materials and techniques for cloth/fibre/other toys beyond basic content.
- No story explicitly covers artisan clusters and GI status for clay and terracotta crafts.
- No story explicitly covers latest sector facts with sourced information before final content review.
- No story explicitly validates absence of external CDNs or build tools in final validation.
- Ordering: E5 puppet content appears before E6 industry/GI facts, but final sourced content review should likely follow all latest sector facts.

## Stories
- US0011 Scaffold static project structure and base index.html
- US0012 Add shared responsive base stylesheet (after US0011)
- US0013 Add shared vanilla JavaScript foundation and wire into base page (after US0011, US0012)
- US0021 Add home introduction content and hero (after US0011, US0012, US0013)
- US0022 Add craft category cards overview (after US0021)
- US0023 Add crafts overview content structure (after US0011, US0012, US0013, US0021, US0022)
- US0024 Add cloth fibre and other toy content (after US0021, US0022, US0023) ⚑
- US0025 Validate home crafts clay offline accessibility (after US0011, US0012, US0013, US0021, US0022, US0023) ⚑
- US0031 Add wooden toys craft detail content and clusters (after US0023)
- US0032 Add lacquerware toy craft details and cluster content (after US0031)
- US0033 Add wooden toys craft cluster map and artisan details (after US0031, US0032)
- US0034 Validate wooden and lacquerware pages offline and accessibility (after US0031, US0032, US0033)
- US0041 Add clay and terracotta craft detail content
- US0051 Add Rajasthani kathputli puppet craft content
- US0052 Add Tholu Bommalata and regional toy content (after US0051)
- US0053 Validate puppets and other toy types pages offline and accessibility (after US0052) ⚑
- US0054 Add sources and final content-source review for puppet pages (after US0053)
- US0061 Add dated industry facts and sources
- US0062 Add GI and artisan cluster facts (after US0061) ⚑
- US0063 Add sources page and content-source review (after US0061, US0062)
- US0064 Validate industry, sources, and craft pages offline and accessibility (after US0061, US0062, US0063)
- US0065 Add latest sourced sector facts (after US0061, US0062, US0063) ⚑
- US0071 Add sourced information pages
- US0072 Add about page and content background (after US0071)
- US0073 Complete sourced content and final source review (after US0071, US0072)
- US0074 Validate sources, about, and content pages offline and accessibility (after US0073)
- US0075 Final complete site offline accessibility validation (after US0011, US0012, US0013, US0021, US0022, US0023, US0031, US0032, US0033, US0034) ⚑
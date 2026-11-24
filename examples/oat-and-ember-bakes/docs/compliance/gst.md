# GST compliance — MRP pricing

- MRP for each owner-approved SKU is inclusive of the 18% GST rate
  (`CATALOG_GST_RATE` in `src/catalog.ts`, mirrored in `src/components/SKUAttributes.tsx`).
- `mrpIncludingGst` computes the MRP incl. 18% GST; `mrpExclusiveGst` derives the
  exclusive figure for internal calculation display.
- TODO_OWNER: owner confirmation of the GST rate is pending.

See also: `docs/compliance/organic-claims.md` (organic claim gating).

# Storefront catalogue source (reference only)

These are the hand-written TypeScript catalogue files the storefront used
before the API existed (`src/app/data/` in the Angular app). They were
converted once into `../catalog.json`, which `prisma/seed.ts` loads.

They are **not compiled or imported** by either app — kept only so the
original authoring format (listing shorthand, photo keys, seeded review
generator) isn't lost. Edit `catalog.json` (or add listings through Seller Hub)
instead. Safe to delete once you no longer need them.

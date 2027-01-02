# The Muse Studio

The website and Instagram content for The Muse Studio (formerly The Melted Muse): hand-poured candles,
handmade crochet and gift hampers from Mumbai.

- **Website:** <https://themeltedmuse.vercel.app>
- **Instagram:** [@thee_muse_studio](https://www.instagram.com/thee_muse_studio/)
- **What is being worked on:** [docs/ROADMAP.md](docs/ROADMAP.md)

## Where things are

| Folder | What is in it |
|---|---|
| `apps/storefront` | The live website |
| `marketing` | Instagram posts, reels, stories, the posting calendar, and the scripts that make them |
| `docs` | The roadmap, `architecture`, `runbooks` for when something breaks, and `archive` for old records |
| `packages` | Shared code the website and backend use |
| `apps/backend`, `apps/workers` | A full commerce backend. Built, **not deployed**; the live site does not use it |
| `infra`, `load-tests` | Setup for that backend |
| `Product Image` | The original design files. On this computer only, not in git |

## Common changes

| To change | Edit |
|---|---|
| A product, price or description | `apps/storefront/lib/catalogue/static-catalogue.ts` |
| A product photo | `apps/storefront/public/products/`, using the same file name |
| Instagram, WhatsApp or email details | `apps/storefront/lib/content/contact-channels.ts` |
| Homepage wording | `apps/storefront/features/home/content.ts` |
| The crochet, hamper and bulk page | `apps/storefront/app/(marketing)/custom-orders/page.tsx` |
| The logo | `marketing/scripts/brand.py` |

## Run, test and publish

```bash
npm install
npm run build:packages
npm run dev --workspace @tmm/storefront    # http://localhost:3000
npm test
npx vercel --prod                          # publishes to the live site
```

For local use, copy `apps/storefront/.env.example` to `.env.local` beside it and set `TMM_STATIC_CATALOGUE=1`, or the shop will look for
the undeployed backend. Every setting is explained in `apps/storefront/.env.example`.

Code comments cite section numbers such as §9.1. Those refer to the original planning document in
[docs/archive](docs/archive/README.md). Package names still start with `@tmm`, from the old brand;
customers never see them.

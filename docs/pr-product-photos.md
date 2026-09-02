Title: Add product photo placeholders and product-photography image system

Summary

This PR adds the product-photography image system documentation and updates the storefront product fixture so the storefront can render the full gallery structure (six shots per product). Every referenced path now has a file behind it — a generated placeholder tile, not a photograph — so the fixture preview renders without broken images while the real shoot is outstanding.

What changed

- docs/product-photography-image-system.md — new: full image system, per-product prompts and guidance
- apps/storefront/lib/catalogue/get-product.ts — updated fixture: added eight product entries and mapped a six-shot gallery per product (hero_lifestyle, clean_product, texture_closeup, scale_reference, packaging_gift, brand_edit)
- scripts/generate-placeholder-photos.ts — new: fills any empty slot with an obviously-fake tile. Never overwrites an existing file, so photographs replace placeholders one at a time, in any order.
- apps/storefront/lib/catalogue/gallery-assets.test.ts — new: asserts every fixture image resolves to a file, and that the manifest and the fixture name the same photographs.

Corrections made while writing the checks

- **The Amber & Oud gallery pointed at the wrong directory.** Its slug is `amber-oud-soy-candle`, and the manifest and the upload instruction below both use that. The fixture cited `/products/amber-oud/`. Six photographs delivered exactly as documented would have landed where nothing reads them, and the only symptom would have been six broken images on one PDP. The gallery-assets test is what now holds the manifest, the fixture and the disk in agreement.
- **Amber & Oud was missing its sixth shot.** The manifest lists `brand-edit.jpg` for it; the gallery had five entries.
- **Three hand-made SVG tiles were removed.** They were extra gallery entries on `motichoor-candle` alone, their alt text read "(placeholder)" — text a customer would have heard from a screen reader — and `next/image` rejects SVG unless `dangerouslyAllowSVG` is set, so they would not have rendered anyway.

Why

- Prepares the code and content model to accept the new eight-shot product system while preserving brand identity and the website's existing image logic (4:5 product cards + lifestyle-first gallery).
- Enables staging previews (with placeholder uploads) and a clear manifest for photographers/content team to upload final images.

Files to be added by content team (image uploads)

Place images at:
  apps/storefront/public/products/<slug>/

Per product, add these files (recommended):
  - lifestyle.jpg (hero_lifestyle) — 1200 × 1500 px
  - packshot.jpg (clean_product) — 1200 × 1500 px
  - detail.jpg (texture_closeup) — 1200 × 1500 px
  - scale.jpg (scale_reference) — 1200 × 1500 px
  - packaging.jpg (packaging_gift) — 1200 × 1500 px
  - brand-edit.jpg (brand_edit) — 1200 × 1500 px

Optional (for performance): also add WebP/AVIF versions with the same basename (.webp, .avif).

Every one of those paths currently holds a placeholder. Overwrite the file in place — nothing else has to change, no code, no manifest row. To confirm what is still outstanding:

  npm run photos:check

It lists every slot that is empty or still holds a stand-in and exits non-zero if any do, so it works as a gate before promoting to production. It can tell the difference because each generated tile carries a `TMM-PLACEHOLDER` comment in its own bytes; a real photograph dropped over one has no such mark and is reported as photographed. If the manifest gains a product, fill its new slots with:

  npm run photos:placeholders

Local testing instructions

1. Create a feature branch:
   git checkout -b feature/product-photo-placeholders

2. Add the image files under apps/storefront/public/products/<slug>/ as listed in the manifest (docs/image-upload-manifest.csv).

3. Stage and commit:
   git add apps/storefront/lib/catalogue/get-product.ts docs/product-photography-image-system.md docs/pr-product-photos.md apps/storefront/public/products
   git commit -m "Add product gallery fixture and product-photography image system

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"

4. Push and open a PR:
   git push origin feature/product-photo-placeholders

5. For a local preview (fixture-driven):
   set TMM_PDP_FIXTURE=1
   npm install
   npm run dev --workspace @tmm/storefront

Vercel preview guidance

- Push the branch to GitHub. Vercel will create a preview deployment.
- Option A (recommended): set the preview environment variable TMM_PDP_FIXTURE = 1 in Vercel for the preview deployment so it renders from the fixture without needing a backend.
- Option B: if you want the preview to fetch from the real backend, set MEDUSA_BACKEND_URL and MEDUSA_PUBLISHABLE_KEY in the preview environment.

Reviewer checklist

- [x] No broken links or 404s for images — asserted by `gallery-assets.test.ts`, in `npm test`
- [ ] Product pages for each slug load without missing-image placeholders
- [ ] Hero images display correctly on product cards (4:5 crop) and on PDP hero area
- [ ] Gallery thumbnails and switching works on desktop and mobile
- [ ] Alt text is present and descriptive on each image
- [ ] Lit images (if provided) look realistic and not CGI
- [ ] Performance: check Lighthouse image recommendations on a sample PDP

Merge & deploy

- Merge PR after review.
- If images are included in the PR, Vercel will build and deploy automatically. If relying on the fixture (TMM_PDP_FIXTURE), unset that in production environment.

Notes

- This PR intentionally updates only the fixture for staging and leaves the PDP rendering logic unchanged.
- Final photography should follow docs/product-photography-image-system.md for consistency and brand alignment.
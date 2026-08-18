Title: Add product photo placeholders and product-photography image system

Summary

This PR adds the product-photography image system documentation and updates the storefront product fixture so the storefront can render the full gallery structure (six shots per product). The code references planned image paths under apps/storefront/public/products/<slug>/*.jpg — real image files are required before the staging preview shows finished photos.

What changed

- docs/product-photography-image-system.md — new: full image system, per-product prompts and guidance
- apps/storefront/lib/catalogue/get-product.ts — updated fixture: added eight product entries and mapped a six-shot gallery per product (hero_lifestyle, clean_product, texture_closeup, scale_reference, packaging_gift, brand_edit)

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

- [ ] Product pages for each slug load without missing-image placeholders
- [ ] Hero images display correctly on product cards (4:5 crop) and on PDP hero area
- [ ] Gallery thumbnails and switching works on desktop and mobile
- [ ] Alt text is present and descriptive on each image
- [ ] Lit images (if provided) look realistic and not CGI
- [ ] No broken links or 404s for images
- [ ] Performance: check Lighthouse image recommendations on a sample PDP

Merge & deploy

- Merge PR after review.
- If images are included in the PR, Vercel will build and deploy automatically. If relying on the fixture (TMM_PDP_FIXTURE), unset that in production environment.

Notes

- This PR intentionally updates only the fixture for staging and leaves the PDP rendering logic unchanged.
- Final photography should follow docs/product-photography-image-system.md for consistency and brand alignment.
/**
 * Every image the PDP asks for is a file, and the content team is being asked
 * for exactly those files.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE BUG THIS IS BUILT FROM
 *
 * `docs/image-upload-manifest.csv` is what the content team uploads against, and
 * `docs/pr-product-photos.md` tells them where to put the files:
 * `apps/storefront/public/products/<slug>/`. The fixture's `AMBER_OUD` had slug
 * `amber-oud-soy-candle` and a gallery pointing at `/products/amber-oud/`.
 *
 * Six photographs, delivered exactly as documented, would have landed in a
 * directory nothing reads. Nothing would have failed: no build error, no type
 * error, no failing test — just one product page with six broken images, found
 * by whoever opened it, after the shoot.
 *
 * Two documents and one literal have to agree, and only a test can hold three
 * things in agreement. So this asserts the agreement in both directions:
 *
 *   fixture → disk        every `src` resolves to a real file under `public/`
 *   manifest → fixture    every commissioned shot is actually rendered somewhere
 *   fixture → manifest    every rendered shot is one somebody was asked to take
 *
 * The second direction is the one that catches a shoot being commissioned into
 * the void; the third catches a gallery entry nobody will ever supply an image
 * for. The `amber-oud` mismatch broke both at once.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * IT PASSES ON PLACEHOLDERS, AND THAT IS CORRECT
 *
 * The files on disk today are generated tiles from
 * `scripts/generate-placeholder-photos.ts`, not photographs. This test cannot
 * tell the difference and should not try — "is this a real photograph" is a
 * judgement about content, and a checker that guessed would either be fooled by
 * the first real photo of a plain cream candle or block the placeholders it is
 * meant to allow.
 *
 * The question it does answer is the one that fails silently. "Are we still
 * shipping placeholders" is answered by
 * `generate-placeholder-photos.ts --check`, and it is a deploy gate, not a test.
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';

import { CATALOGUE } from './get-product.ts';
import type { ProductImage } from './product-view.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..', '..');
const PUBLIC_DIR = join(REPO_ROOT, 'apps', 'storefront', 'public');

/** CRLF or LF: .gitattributes pins the tree to LF, but a hand-edited CSV may not be. */
const SPLIT_LINES = /\r?\n/u;

/**
 * Every image the fixture renders, gallery and review photos alike.
 *
 * Review photos are included because they are `<Image>` elements on the same
 * page and 404 the same way. They are the reason this walks the product rather
 * than reading `gallery` — a future zone that adds an image would be covered
 * without anybody remembering to come back here, provided it is reachable from
 * `ProductView`.
 */
function imagesOf(): readonly { readonly src: string; readonly from: string }[] {
  const found: { src: string; from: string }[] = [];

  for (const product of CATALOGUE.values()) {
    const push = (image: ProductImage, where: string): void => {
      found.push({ src: image.src, from: `${product.slug} ${where}` });
    };

    product.gallery.forEach((image) => {
      push(image, `gallery/${image.kind}`);
    });
    product.reviews.forEach((review) => {
      (review.photos ?? []).forEach((photo) => {
        push(photo, `review ${review.id}`);
      });
    });
  }
  return found;
}

/** `/products/x/y.jpg` → the absolute path Next would serve it from. */
function servedFrom(src: string): string {
  return join(PUBLIC_DIR, ...src.replace(/^\//u, '').split('/'));
}

describe('the PDP asks only for images that exist', () => {
  it('resolves every fixture image to a file under public/', () => {
    const missing = imagesOf()
      .filter(({ src }) => !existsSync(servedFrom(src)))
      .map(({ src, from }) => `${src}  (${from})`);

    assert.deepEqual(
      missing,
      [],
      'These render as broken images under TMM_PDP_FIXTURE=1. ' +
        'Run `node --experimental-strip-types scripts/generate-placeholder-photos.ts`.',
    );
  });

  /**
   * The canary. A `gallery` renamed, or a fixture that stops being exported,
   * would leave the check above comparing an empty list against an empty list
   * and passing forever — the same failure this repository guards against in
   * `check-references.ts` and the R7 payload test.
   */
  it('actually checked the whole catalogue', () => {
    assert.equal(CATALOGUE.size, 9, 'fixture products');
    assert.ok(imagesOf().length >= 54, `only ${imagesOf().length} images checked`);
  });
});

/**
 * The manifest's image paths, read here rather than imported.
 *
 * `scripts/generate-placeholder-photos.ts` has a full CSV parser and exporting
 * it would save twelve lines — but then the generator and its checker would
 * agree by construction. A parser that mis-reads the file would produce
 * placeholders for the wrong paths *and* a test that confirms they are the right
 * ones. Reading it independently is the whole value of the second reader.
 *
 * It can be this small because of where the quoting is: `slug`, `shot_kind` and
 * `filename` are identifiers and never quoted, and everything that needs quoting
 * — the prose alt text — comes after them. Splitting on the first two commas is
 * therefore exact, and it stops before reaching anything it could get wrong.
 */
function manifestImagePaths(): readonly string[] {
  const csv = readFileSync(join(REPO_ROOT, 'docs', 'image-upload-manifest.csv'), 'utf8');
  const [header, ...rows] = csv.split(SPLIT_LINES).filter((line) => line.trim().length > 0);

  assert.equal(
    header?.split(',').slice(0, 3).join(','),
    'slug,shot_kind,filename',
    'the manifest columns moved — this reader assumes the first three',
  );

  return rows.map((line) => {
    const [slug, , filename] = line.split(',', 3);
    return `/products/${slug}/${filename}`;
  });
}

describe('the upload manifest and the fixture name the same photographs', () => {
  const manifestPaths = new Set(manifestImagePaths());
  const fixturePaths = new Set(imagesOf().map(({ src }) => src));

  it('renders every shot the content team is asked to deliver', () => {
    const commissionedButUnused = [...manifestPaths].filter((p) => !fixturePaths.has(p));

    assert.deepEqual(
      commissionedButUnused,
      [],
      'docs/image-upload-manifest.csv asks for these and no product renders them — ' +
        'a shoot delivered into a directory nothing reads.',
    );
  });

  /**
   * The exception list is short and each entry states why no photographer will
   * ever supply it. It is a list rather than a pattern so that adding to it is a
   * visible decision in review, which is the only thing stopping it from
   * becoming the place unexplained images go.
   */
  const NOT_COMMISSIONED = new Set([
    // A customer's own photo attached to a review — see FIXTURE_EXTRAS in
    // scripts/generate-placeholder-photos.ts.
    '/products/amber-oud-soy-candle/review-3.jpg',
  ]);

  it('renders no shot that nobody was asked to take', () => {
    const unaccountedFor = [...fixturePaths].filter(
      (p) => !manifestPaths.has(p) && !NOT_COMMISSIONED.has(p),
    );

    assert.deepEqual(
      unaccountedFor,
      [],
      'The fixture renders these and docs/image-upload-manifest.csv does not list ' +
        'them, so no photograph is coming. Add the row, or remove the entry.',
    );
  });
});

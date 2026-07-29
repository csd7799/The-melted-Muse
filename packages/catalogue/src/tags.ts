/**
 * §21.2 — the tagging layer.
 *
 * > "Categories describe what a product is. Tags describe what it is *for* — and
 * >  for a gifting store, the second matters more."
 *
 * Roadmap E2 is explicit that this ships in Phase 1 "even though most consumers
 * are Phase 2": the gift finder, occasion landing pages, search facets,
 * related-product logic and email segmentation all read it. Tags applied from the
 * first product cost nothing; tags backfilled across a live catalogue are a
 * week of data entry nobody scheduled.
 *
 * THE CLOSED VOCABULARY IS THE POINT. §21.2 prints exact value lists, and the
 * reason to enforce them is the same reason the ledger's `reason` is an enum:
 * free text becomes "Birthday", "birthday" and "bday" within a month, and then
 * the occasion page shows a third of its products.
 */

import { CatalogueDataError, TAG_DIMENSIONS, type Tag, type TagDimension } from './types.ts'

/**
 * §21.2's table, transcribed. Values are stored lower-case with hyphens; the
 * display label is the admin's business, not this package's.
 *
 * Adding a value here is a merchandising decision — it creates a facet, a
 * potential landing page and an email segment — so it is a reviewed change to a
 * source file rather than a row someone types into a form at 11pm.
 */
export const TAG_VOCABULARY = {
  [TAG_DIMENSIONS.OCCASION]: [
    'birthday',
    'anniversary',
    'wedding',
    'diwali',
    'raksha-bandhan',
    'valentines',
    'housewarming',
    'thank-you',
    'congratulations',
    'just-because',
  ],
  [TAG_DIMENSIONS.RECIPIENT]: [
    'partner',
    'mother',
    'father',
    'friend',
    'sibling',
    'colleague',
    'couple',
    'self',
  ],
  [TAG_DIMENSIONS.MOOD]: [
    'calming',
    'fresh',
    'warm',
    'sweet',
    'floral',
    'woody',
    'festive',
  ],
  [TAG_DIMENSIONS.ATTRIBUTE]: [
    'personalisable',
    'bundle',
    'bestseller',
    'new',
    'made-to-order',
    'limited-edition',
    'corporate-suitable',
  ],
} as const satisfies Record<TagDimension, readonly string[]>

export type TagValue<D extends TagDimension = TagDimension> =
  (typeof TAG_VOCABULARY)[D][number]

/** Is this dimension/value pair in §21.2's vocabulary? */
export function isKnownTag(tag: Tag): boolean {
  const values: readonly string[] | undefined = TAG_VOCABULARY[tag.dimension]
  return values !== undefined && values.includes(tag.value)
}

/**
 * Throw unless the tag is in the vocabulary.
 *
 * Used at the write boundary — the admin route — so an unknown value never
 * reaches the database. The `CHECK` constraint in the migration is the guarantee;
 * this is the error message, the same division of labour the compliance module
 * uses for its append-only tables.
 */
export function assertKnownTag(tag: Tag): void {
  const values: readonly string[] | undefined = TAG_VOCABULARY[tag.dimension]

  if (values === undefined) {
    throw new CatalogueDataError(
      `\`${tag.dimension}\` is not one of §21.2's four dimensions ` +
        `(${Object.values(TAG_DIMENSIONS).join(', ')}).`,
    )
  }

  if (!values.includes(tag.value)) {
    throw new CatalogueDataError(
      `\`${tag.value}\` is not a permitted \`${tag.dimension}\` value. ` +
        `§21.2 allows: ${values.join(', ')}. ` +
        'Adding a value is a merchandising decision — it creates a facet, a landing page and an ' +
        'email segment — so it is a change to packages/catalogue/src/tags.ts, not a free-text entry.',
    )
  }
}

/** Every tag a product carries in one dimension. Order preserved for display. */
export function tagsInDimension(
  tags: readonly Tag[],
  dimension: TagDimension,
): readonly Tag[] {
  return tags.filter((tag) => tag.dimension === dimension)
}

/** Does the product carry this exact tag? The primitive every occasion page reads. */
export function hasTag(tags: readonly Tag[], dimension: TagDimension, value: string): boolean {
  return tags.some((tag) => tag.dimension === dimension && tag.value === value)
}

/**
 * §25.3 — dynamic Open Graph images.
 *
 * A gifting catalogue is shared by link constantly (§22): into a family
 * WhatsApp group, into a chat with the person paying half. The card that
 * appears in that conversation is, for a large share of visitors, the **first**
 * thing they see of the brand — before any page loads.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE RULE THAT MAKES A DYNAMIC OG ENDPOINT SAFE
 *
 * An endpoint that renders arbitrary text supplied in a query string is an image
 * generator anybody can point at anything — a free meme host on the brand's own
 * domain, served under its Open Graph tags. Every parameter is therefore:
 *
 *   - **enumerated** — a fixed set, refused if anything else appears;
 *   - **bounded** — length-capped before rendering, not after;
 *   - **derived from a stored entity** wherever possible, which is why
 *     {@link ogImageParams} takes the entity and produces the parameters rather
 *     than accepting them.
 *
 * The remaining freedom is a title and a price, both of which the caller has
 * already committed to the database. The endpoint renders what the site already
 * says.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * 1200×630 is the size every consumer crops predictably. The safe area exists
 * because WhatsApp and X crop to different aspect ratios: anything that must be
 * legible has to survive a centre crop to roughly 1.91:1 **and** to square.
 */

import { SeoInputError } from './types.ts'

export const OG_IMAGE_WIDTH = 1200
export const OG_IMAGE_HEIGHT = 630

/**
 * The centre region that survives every crop a messaging app applies.
 *
 * Square-crop-safe: 630 wide, centred. Anything outside it — a decorative edge,
 * a texture — may be cut without losing meaning; nothing inside it may be.
 */
export const OG_SAFE_AREA = Object.freeze({
  x: (OG_IMAGE_WIDTH - OG_IMAGE_HEIGHT) / 2,
  y: 0,
  width: OG_IMAGE_HEIGHT,
  height: OG_IMAGE_HEIGHT,
})

/** Past this, the title cannot be set large enough to read on a phone. */
export const OG_TITLE_MAX_LENGTH = 70

/** The card variants. A closed set: a template is code, not a parameter. */
export const OG_TEMPLATES = {
  PRODUCT: 'product',
  COLLECTION: 'collection',
  JOURNAL: 'journal',
  DEFAULT: 'default',
} as const

export type OgTemplate = (typeof OG_TEMPLATES)[keyof typeof OG_TEMPLATES]

export type OgImageParams = {
  readonly template: OgTemplate
  readonly title: string
  /** Integer paise (§43.4), or null. Formatted by the renderer, never by the caller. */
  readonly price_minor: number | null
  /** A storage key for the product photograph, never a full URL. See below. */
  readonly image_key: string | null
}

/**
 * Build the parameters for one entity.
 *
 * **`image_key`, not `image_url`.** A URL parameter would let the endpoint fetch
 * and re-serve any image on the internet under this domain; a key is resolved
 * against the media store by the renderer, so the only images it can composite
 * are ones already in it.
 *
 * The title is **truncated here** — the one place in this package that shortens
 * anything. A `<title>` is text a person reads in full in a SERP; an OG card is
 * a fixed-size box, and text that overflows it is not "long", it is invisible.
 */
export function ogImageParams(input: {
  readonly template: OgTemplate
  readonly title: string
  readonly price_minor?: number | null
  readonly image_key?: string | null
}): OgImageParams {
  const title = input.title.replace(/\s+/gu, ' ').trim()
  if (title === '') {
    throw new SeoInputError('An OG card with no title is a blank grey box in a chat thread.')
  }

  const price = input.price_minor ?? null
  if (price !== null && (!Number.isInteger(price) || price < 0)) {
    throw new SeoInputError(
      `Price must be a non-negative integer in paise (§43.4); received ${String(price)}.`,
    )
  }

  const key = input.image_key ?? null
  if (key !== null && !/^[A-Za-z0-9._/-]{1,200}$/u.test(key)) {
    throw new SeoInputError(
      `\`${key}\` is not a media key. The renderer resolves keys against the media store — ` +
        'accepting a URL here would turn this endpoint into an open image proxy on the brand domain.',
    )
  }

  return {
    template: input.template,
    title:
      title.length <= OG_TITLE_MAX_LENGTH
        ? title
        : `${title.slice(0, OG_TITLE_MAX_LENGTH - 1).replace(/\s+\S*$/u, '')}…`,
    price_minor: price,
    image_key: key,
  }
}

/**
 * Read parameters back off a query string, refusing anything unexpected.
 *
 * An unknown parameter is an error rather than an ignored key: the caller
 * believed it would change the image, and silently producing a different card
 * than the one the page's `og:image` tag describes is how a stale card gets
 * cached by a platform that will not re-fetch it for days.
 */
export function parseOgImageParams(
  raw: Readonly<Record<string, string | undefined>>,
): OgImageParams {
  const allowed = new Set(['template', 'title', 'price_minor', 'image_key'])
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) {
      throw new SeoInputError(`\`${key}\` is not an OG image parameter.`)
    }
  }

  const template = raw['template'] ?? OG_TEMPLATES.DEFAULT
  if (!(Object.values(OG_TEMPLATES) as readonly string[]).includes(template)) {
    throw new SeoInputError(
      `\`${template}\` is not a card template. A template is code, not a parameter.`,
    )
  }

  const price = raw['price_minor']

  return ogImageParams({
    template: template as OgTemplate,
    title: raw['title'] ?? '',
    price_minor: price === undefined || price === '' ? null : Number(price),
    image_key: raw['image_key'] ?? null,
  })
}

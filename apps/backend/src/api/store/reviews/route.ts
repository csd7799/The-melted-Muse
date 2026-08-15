import { createHash, randomUUID } from 'node:crypto'

import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import {
  MAX_BODY_LENGTH,
  ReviewInputError,
  aggregate,
  assertRating,
  displayablePhotos,
  isInviteUsable,
  screen,
  type ModerationState,
  type Rating,
} from '@tmm/reviews'

import { CONTENT_MODULE } from '../../../modules/content'
import type ContentModuleService from '../../../modules/content/service'

/**
 * `GET /store/reviews?product_id=…` — published reviews and the aggregate.
 * `POST /store/reviews` — a submission, screened, never auto-published.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE TOKEN IS WHAT MAKES "VERIFIED PURCHASE" TRUE
 *
 * A submission carrying a valid, unexpired, unconsumed invite token gets an
 * `order_line_item_id`; one without gets `null` and is never labelled verified. The
 * token is compared by **hash** — the plaintext exists only in the email, exactly
 * as `proof_token` works (D6) — so a leaked `review_invite` table hands nobody the
 * ability to post as a buyer.
 *
 * Consuming the token and inserting the review happen in that order, and the
 * consume is a conditional `UPDATE … WHERE consumed_at IS NULL` via the unique
 * index on the line item: a double-submitted form produces one review, not two.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const productId = typeof req.query['product_id'] === 'string' ? req.query['product_id'] : ''
  if (productId === '') {
    res.status(400).json({ code: 'product_id_required', message: '`product_id` is required.' })
    return
  }

  const content = req.scope.resolve<ContentModuleService>(CONTENT_MODULE)

  // Every review for the product, filtered here. `aggregate` applies the published
  // filter itself — the invariant lives in one place, and a caller that forgets it
  // cannot inflate a rating.
  /**
   * One cast, at one boundary — the same discipline the PDP route applies.
   *
   * The generated row type widens `model.json()` columns to
   * `Record<string, unknown>`, and `photo_keys` is an array. Going through
   * `unknown` states plainly that this is a projection of a row rather than a
   * structural match, and it is the only place in the file that does so.
   */
  const rows = (await content.listReviews(
    { product_id: productId },
    { order: { submitted_at: 'DESC' } },
  )) as unknown as {
    id: string
    rating: Rating
    title: string | null
    body: string
    photo_keys: string[]
    photo_consent: boolean
    author_display_name: string
    moderation_state: ModerationState
    order_line_item_id: string | null
    submitted_at: Date
  }[]

  res.json({
    aggregate: aggregate(rows),
    reviews: rows
      .filter((row) => row.moderation_state === 'published')
      .map((row) => ({
        id: row.id,
        rating: row.rating,
        title: row.title,
        body: row.body,
        author_display_name: row.author_display_name,
        /** §30.3 — the photographs are a second permission, checked separately. */
        photo_keys: displayablePhotos(row),
        verified_purchase: row.order_line_item_id !== null,
        submitted_at: row.submitted_at,
      })),
  })
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const body = (req.body ?? {}) as {
    product_id?: string
    invite_token?: string
    rating?: number
    title?: string | null
    body?: string
    photo_keys?: string[]
    photo_consent?: boolean
    author_display_name?: string
  }

  const productId = body.product_id?.trim() ?? ''
  const text = body.body?.trim() ?? ''
  const name = body.author_display_name?.trim() ?? ''

  if (productId === '' || text === '' || name === '') {
    res.status(400).json({
      code: 'invalid_review',
      message: '`product_id`, `body` and `author_display_name` are required.',
    })
    return
  }
  if (text.length > MAX_BODY_LENGTH) {
    res.status(400).json({
      code: 'review_too_long',
      message: `A review is at most ${String(MAX_BODY_LENGTH)} characters.`,
    })
    return
  }

  let rating: Rating
  try {
    rating = assertRating(Number(body.rating))
  } catch (error) {
    res.status(400).json({
      code: 'invalid_rating',
      message: error instanceof ReviewInputError ? error.message : 'A rating from 1 to 5 is required.',
    })
    return
  }

  const content = req.scope.resolve<ContentModuleService>(CONTENT_MODULE)
  const now = new Date()

  /* ── The invite, if one was presented ─────────────────────────────────────── */

  let lineItemId: string | null = null
  let inviteId: string | null = null

  const token = body.invite_token?.trim() ?? ''
  if (token !== '') {
    const tokenHash = createHash('sha256').update(token).digest('hex')
    const [invite] = (await content.listReviewInvites({ token_hash: tokenHash })) as {
      id: string
      order_line_item_id: string
      product_id: string
      eligible_at: Date
      expires_at: Date
      consumed_at: Date | null
    }[]

    // A bad token is refused rather than downgraded to an unverified review. The
    // customer believes they are reviewing their purchase; silently dropping the
    // verification would put an unverified review on the page under their name and
    // leave the invite unconsumed, so the reminder would come again.
    if (invite === undefined || !isInviteUsable(invite, now) || invite.product_id !== productId) {
      res.status(400).json({
        code: 'invite_not_usable',
        message:
          'That review link is not usable — it may have expired, already been used, or belong to a ' +
          'different product. Reviewing without the link still works; it simply will not be marked ' +
          'as a verified purchase.',
      })
      return
    }

    lineItemId = invite.order_line_item_id
    inviteId = invite.id
  }

  /* ── Screening ────────────────────────────────────────────────────────────── */

  const screened = screen({
    rating,
    title: body.title ?? null,
    body: text,
    photo_keys: body.photo_keys ?? [],
    photo_consent: body.photo_consent === true,
    author_display_name: name,
    order_line_item_id: lineItemId,
  })

  // Cast for the same reason as the read above: `photo_keys` and `flags` are JSON
  // arrays, which the generated `Record<string, unknown>` json type does not admit.
  const createReviews = content.createReviews as unknown as (
    data: readonly Record<string, unknown>[],
  ) => Promise<unknown[]>

  const [review] = await createReviews([
    {
      id: `rev_${randomUUID()}`,
      product_id: productId,
      order_line_item_id: lineItemId,
      rating,
      title: body.title ?? null,
      body: text,
      photo_keys: body.photo_keys ?? [],
      photo_consent: body.photo_consent === true,
      author_display_name: name,
      moderation_state: screened.state,
      flags: [...screened.flags],
      submitted_at: now,
      decided_at: null,
      decided_by: null,
    },
  ])

  if (inviteId !== null) {
    await content.updateReviewInvites({ id: inviteId, consumed_at: now })
  }

  // 202, not 201. Nothing auto-publishes (§15.2), and a 201 with the review in the
  // body would invite a storefront to render it immediately — which is how an
  // unmoderated review appears on a page for its own author and nobody else, and
  // then gets reported as a caching bug.
  res.status(202).json({
    id: (review as { id: string } | undefined)?.id ?? null,
    state: screened.state,
    verified_purchase: lineItemId !== null,
    message:
      'Thank you — your review is with us. We read every one before it goes up, usually within a day.',
  })
}

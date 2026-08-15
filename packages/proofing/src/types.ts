/**
 * The Melted Muse — Proofing and production types (roadmap E5)
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS PACKAGE IS FOR
 *
 * E5 is the half of the system that stands between "the customer paid" and "we
 * made the thing". §43.3 puts one rule over all of it: **for an order containing
 * a personalised line, the only path into `in_production` is through
 * `proof_approved`.** `@tmm/order-lifecycle` enforces that edge. This package
 * owns everything that happens along it — what a proof freezes, what the
 * renderer must flag before a human sees it, what artefact each product type
 * yields, what a print file's colour and geometry have to be, how the queue is
 * worked in bulk, how a customer approves without an account, how many rounds
 * they get, what happens when they say nothing, and how much the workshop can
 * take on in a day.
 *
 * TIME IS AN INPUT, NEVER READ. No `Date.now()`, no `new Date()` without
 * arguments — the same rule `@tmm/delivery-promise` states and for the same
 * reason: a chase schedule that reads the clock cannot be tested against the
 * Diwali week where §38.3 says it breaks.
 *
 * NO I/O. Nothing here renders, hashes, signs, or writes. It decides; the tier
 * that owns the bytes acts. `verifyProofToken` takes the digest as an argument
 * rather than computing it, which is what lets the whole approval path be tested
 * without a key.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §14.5 Proofing, §28.2 the schema, §37.1 the SLA clock, §37.3 bounded rounds
 * @see DECISIONS.md C1 (non-response), D3 (typed artefacts), I6/G13 (sample gate)
 */

/* ========================================================================== *
 * NAMES BORROWED FROM SIBLING PACKAGES
 *
 * This package has **zero dependencies**, and the empty `dependencies` object in
 * package.json is deliberate rather than an omission. The domain-tests CI job
 * runs every pure package with nothing installed — `node --test` straight from a
 * checkout — so a `@tmm/personalisation-core` import here would not resolve at
 * all in the one job that runs on every commit.
 *
 * So the handful of names this package needs from its siblings are re-declared
 * below, and `parity.test.ts` imports those siblings **from source by relative
 * path** and asserts the declarations agree — the same posture `@tmm/rbac` and
 * `@tmm/operations` take, for the same reason.
 *
 * The failure mode that test exists for is silent in every direction: a fourth
 * artefact type added to the constraint engine and not here means a product with
 * no production path; `MAX_PROOF_ROUNDS` changed in the machine and not here
 * means the queue holds a batch at a different round than §37.3 escalates at.
 * ========================================================================== */

/**
 * D3's three artefact types. Mirrors `ARTEFACT_TYPES` in
 * `@tmm/personalisation-core`.
 */
export const ARTEFACT_TYPES = {
  /** T-shirt DTF/DTG and anything else that consumes a raster at a stated DPI. */
  PRINT_RASTER: 'print_raster',
  /** Candle label, box sleeve — vector, cut paths, spot colours. */
  PRINT_VECTOR: 'print_vector',
  /** Teddy bears. Produced by manual digitising, never by a renderer (D3). */
  EMBROIDERY_STITCH: 'embroidery_stitch',
} as const

export type ArtefactType = (typeof ARTEFACT_TYPES)[keyof typeof ARTEFACT_TYPES]

export const ALL_ARTEFACT_TYPES: readonly ArtefactType[] = Object.freeze(
  Object.values(ARTEFACT_TYPES),
)

/** Mirrors `TEMPLATE_STATUSES`. `sample_pending` is the state E5.11's gate moves. */
export const TEMPLATE_STATUSES = {
  DRAFT: 'draft',
  SAMPLE_PENDING: 'sample_pending',
  PUBLISHED: 'published',
  RETIRED: 'retired',
} as const

export type TemplateStatus = (typeof TEMPLATE_STATUSES)[keyof typeof TEMPLATE_STATUSES]

/**
 * §37.3 / §43.3: "Bounded: after three rounds it escalates to a call rather than
 * a fourth proof." Mirrors `MAX_PROOF_ROUNDS` in `@tmm/order-lifecycle`, which
 * is where the guard that enforces it lives.
 */
export const MAX_PROOF_ROUNDS = 3

/**
 * §43.3: "Chased at 24 and 72 hours." Mirrors `REQUIRED_CHASE_ATTEMPTS`. The
 * machine refuses to cancel and refund below this count (C1), so a schedule that
 * books fewer chases produces an order that can never leave `proof_sent`.
 */
export const REQUIRED_CHASE_ATTEMPTS = 2

/* ========================================================================== *
 * THE DESIGN, AS THIS PACKAGE NEEDS TO SEE IT
 *
 * Structural mirrors of `PersonalisationArea`, `AreaValue`, `Design` and
 * `PersonalisationTemplate`. `parity.test.ts` asserts assignability in both
 * directions, so a field added to the constraint engine's types either arrives
 * here or fails the build.
 * ========================================================================== */

/**
 * §14.6's character sets. Mirrors `CHARSETS`.
 *
 * A union rather than `string`, even though nothing in this package branches on
 * it: `TextArea` has to be assignable to the constraint engine's `TextArea` in
 * both directions for the snapshot to be a faithful copy, and `string` is
 * assignable one way only.
 */
export const CHARSETS = {
  LATIN_BASIC: 'latin_basic',
  LATIN_EXTENDED: 'latin_extended',
  DEVANAGARI: 'devanagari',
} as const

export type Charset = (typeof CHARSETS)[keyof typeof CHARSETS]

interface AreaBase {
  readonly id: string
  readonly name: string
  readonly priceDeltaMinor: number
  readonly optional?: boolean
}

export interface TextArea extends AreaBase {
  readonly type: 'text'
  readonly maxCharacters: number
  readonly allowedCharset: Charset
  readonly allowedFonts: readonly string[]
  readonly allowedColours: readonly string[]
}

export interface ImageArea extends AreaBase {
  readonly type: 'image'
  readonly minResolutionPx: { readonly width: number; readonly height: number }
}

export type PersonalisationArea = TextArea | ImageArea

export interface TextValue {
  readonly type: 'text'
  readonly text: string
  readonly font: string
  readonly colour: string
}

export interface ImageValue {
  readonly type: 'image'
  readonly assetId: string
  readonly widthPx: number
  readonly heightPx: number
  readonly byteSize: number
  /** §14.4 step 3 — an asset may not attach to a cart until it is clean. */
  readonly scanStatus: 'pending' | 'clean' | 'infected'
  /** C3 / I5 — `flagged` still reaches a person. */
  readonly moderationStatus: 'pending' | 'passed' | 'flagged' | 'rejected'
}

export type AreaValue = TextValue | ImageValue

export interface Design {
  readonly id: string
  readonly templateId: string
  readonly values: Readonly<Record<string, AreaValue>>
  // No `price`, here as there. A type that cannot represent a client-supplied
  // price cannot be used to accept one (risk R7).
}

export interface PersonalisationTemplate {
  readonly id: string
  readonly productId: string
  readonly artefactType: ArtefactType
  readonly status: TemplateStatus
  readonly requiredDpi: number
  readonly areas: readonly PersonalisationArea[]
}

/** `YYYY-MM-DD`, shop-local (Asia/Kolkata). Same convention as `@tmm/delivery-promise`. */
export type IsoDate = string

/** An RFC 3339 instant, UTC. Sorts lexicographically, which is half of why it is a string. */
export type IsoInstant = string

/* ========================================================================== *
 * THE PROOF (§28.2, E5.1)
 * ========================================================================== */

/**
 * Where a proof is in its own small lifecycle.
 *
 * Deliberately **not** the order's lifecycle state. An order has one
 * `lifecycle_state`; it may have several proofs, one per personalised line per
 * round, and a two-line order can have one line approved while the other is
 * still being re-rendered. §43.3's machine answers "may this order go into
 * production"; this answers "what has happened to this piece of artwork".
 * Collapsing the two would make a two-line order unrepresentable.
 */
export const PROOF_STATUSES = {
  /** The row exists and the render is queued. §27.2: long work is never inline in a request. */
  PENDING_RENDER: 'pending_render',
  /** Rendered, auto-flagged, and waiting for a human to look at it (§14.5 step 3). */
  AWAITING_REVIEW: 'awaiting_review',
  /** Staff rejected the render itself — a bad composite, a flag they agree with. Never sent. */
  REJECTED_INTERNALLY: 'rejected_internally',
  /** Sent to the customer on a signed expiring link. The §37.1 SLA clock is running. */
  SENT: 'sent',
  /** The customer approved. This row is the evidence in any later dispute (§43.3). */
  APPROVED: 'approved',
  /** The customer asked for a change. A successor proof carries the next round. */
  CHANGES_REQUESTED: 'changes_requested',
  /** Three rounds used. §37.3 escalates to a call rather than a fourth proof. */
  ESCALATED: 'escalated',
  /** No response by the cut-off. The order is cancelled and refunded (C1). */
  EXPIRED_NO_RESPONSE: 'expired_no_response',
  /** Superseded by a later proof for the same line — kept, never deleted (§27.2 history is evidence). */
  SUPERSEDED: 'superseded',
} as const

export type ProofStatus = (typeof PROOF_STATUSES)[keyof typeof PROOF_STATUSES]

export const ALL_PROOF_STATUSES: readonly ProofStatus[] = Object.freeze(
  Object.values(PROOF_STATUSES),
)

/**
 * Statuses from which no further movement is possible for **that proof**.
 *
 * `changes_requested` is not terminal-looking but is: the change produces a new
 * proof row, and this one never moves again.
 */
export const TERMINAL_PROOF_STATUSES: readonly ProofStatus[] = Object.freeze([
  PROOF_STATUSES.APPROVED,
  PROOF_STATUSES.CHANGES_REQUESTED,
  PROOF_STATUSES.ESCALATED,
  PROOF_STATUSES.EXPIRED_NO_RESPONSE,
  PROOF_STATUSES.SUPERSEDED,
  PROOF_STATUSES.REJECTED_INTERNALLY,
])

export function isTerminalProofStatus(status: ProofStatus): boolean {
  return TERMINAL_PROOF_STATUSES.includes(status)
}

/**
 * A proof the customer may still act on. Anything else and the token route
 * answers "this proof has already been decided" rather than 404 — the same
 * reasoning `design.status = 'expired'` records: an explanation generates a
 * reply, a 404 generates a support ticket.
 */
export function isActionableByCustomer(status: ProofStatus): boolean {
  return status === PROOF_STATUSES.SENT
}

/* ========================================================================== *
 * CAPABILITY (§21.4, E5.10)
 * ========================================================================== */

/**
 * The three daily capacity pools.
 *
 * Identical to `Capability` in `@tmm/delivery-promise`, and **deliberately not
 * imported from it**: the dependency would run backwards. The promise engine
 * reads capacity to answer "what date"; this package writes it. A shared
 * definition would make the pure delivery calculator a dependency of the
 * production pipeline, and `capabilityMatchesDeliveryPromise` below is the
 * cheap parity check that keeps the two lists honest instead.
 */
export const CAPABILITIES = {
  POUR: 'pour',
  EMBROIDERY: 'embroidery',
  PRINT: 'print',
} as const

export type Capability = (typeof CAPABILITIES)[keyof typeof CAPABILITIES]

export const ALL_CAPABILITIES: readonly Capability[] = Object.freeze(
  Object.values(CAPABILITIES),
)

/**
 * Which pool an artefact type draws from.
 *
 * A candle's label is printed but the candle is *poured*, and it is the pour
 * that is the day's scarce resource — so this map is not the whole answer for a
 * product, only for its artefact. `capabilityForLine` in `capacity.ts` is where
 * a line's full set of pools is assembled.
 */
export const CAPABILITY_OF_ARTEFACT: Readonly<Record<ArtefactType, Capability>> =
  Object.freeze({
    print_raster: CAPABILITIES.PRINT,
    print_vector: CAPABILITIES.PRINT,
    embroidery_stitch: CAPABILITIES.EMBROIDERY,
  })

/* ========================================================================== *
 * ERRORS
 * ========================================================================== */

/**
 * Malformed input — a negative DPI, a snapshot missing its template, a capacity
 * row with more used than total. Our data, our bug, never the customer's.
 *
 * Distinct from a *refusal*, which is a legitimate "no" with a code the customer
 * and the audit log both get to see. Throwing where a refusal belongs is how a
 * business rule becomes a 500.
 */
export class ProofingDataError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProofingDataError'
  }
}

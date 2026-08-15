/**
 * E5.3 — the production artefact abstraction (DECISIONS.md **D3**, gap **G5**).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE ABSTRACTION, THREE THINGS THAT ARE NOT ALIKE
 *
 * D3's ruling is a `type` discriminator over `print_raster`, `print_vector` and
 * `embroidery_stitch`. The temptation is to treat that as three renderer
 * back-ends behind one interface. It is not, and pretending otherwise is exactly
 * the hole D3 was written to close:
 *
 *   §14.1 says teddies are personalised by embroidery. §14.3 says the system
 *   generates a print-ready DPI/CMYK raster. **No renderer produces a stitch
 *   file.** An embroidery machine consumes DST/PES/EXP emitted by licensed
 *   digitising software driven by a person who decides stitch direction,
 *   density, underlay and pull compensation. As the planning document was
 *   written, the teddy line had no production path at all.
 *
 * So this file's central function is `planArtefact`, and it returns one of two
 * fundamentally different things: a render job, or **a task for a human**. The
 * type system makes that fork unavoidable — there is no code path that asks the
 * renderer for a stitch file, because the renderer is never handed one.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * D3's consequence, stated so it is not lost: the teddy proof shows a *rendered
 * simulation*, and §36.2 step 8's QC compares the physical stitch-out to the
 * approved proof, not to a file.
 *
 * @see DECISIONS.md D3, §14.1, §14.3, §28.2 `production_artefact` / `digitising_task`
 */

import {
  ARTEFACT_TYPES,
  ProofingDataError,
  type ArtefactType,
  type IsoInstant,
} from './types.ts'

/* ========================================================================== *
 * FORMATS
 * ========================================================================== */

/**
 * The file formats each artefact type may exist in.
 *
 * An allow-list rather than a free-text column because `production_artefact
 * .format` is read by whoever loads the machine, and "the file was a .png but
 * the cutter wanted vector paths" is discovered at 6am on dispatch day
 * otherwise.
 *
 * Embroidery lists three because the machine decides, not us: Tajima reads DST,
 * Brother reads PES, Melco reads EXP, and which supplier is engaged is a
 * commercial decision (risk R2) that must not require a schema change.
 */
export const ARTEFACT_FORMATS: Readonly<Record<ArtefactType, readonly string[]>> =
  Object.freeze({
    /** Flattened, at the template's DPI, in the template's output profile. TIFF is the archival one. */
    [ARTEFACT_TYPES.PRINT_RASTER]: Object.freeze(['tiff', 'png']),
    /** Cut paths and spot colours survive in both; PDF/X-4 is what a trade printer asks for. */
    [ARTEFACT_TYPES.PRINT_VECTOR]: Object.freeze(['pdf', 'svg']),
    /** Stitch files. Uploaded by a person (D3), never emitted by us. */
    [ARTEFACT_TYPES.EMBROIDERY_STITCH]: Object.freeze(['dst', 'pes', 'exp']),
  })

/** The format the pipeline produces when it has a choice. Preferred, not exclusive. */
export const DEFAULT_ARTEFACT_FORMAT: Readonly<Record<ArtefactType, string>> = Object.freeze({
  [ARTEFACT_TYPES.PRINT_RASTER]: 'tiff',
  [ARTEFACT_TYPES.PRINT_VECTOR]: 'pdf',
  // No default: nothing in this system chooses it. The supplier's software does.
  [ARTEFACT_TYPES.EMBROIDERY_STITCH]: 'dst',
})

/**
 * Can a machine produce this, or must a person?
 *
 * The single most load-bearing predicate in E5. Everything downstream — whether
 * `artefact.generate` enqueues a render or opens a task, whether a missing
 * artefact is a worker failure or a supplier waiting, whether the proofing queue
 * shows a spinner or a due date — forks here.
 */
export function isMachineGenerable(type: ArtefactType): boolean {
  return type !== ARTEFACT_TYPES.EMBROIDERY_STITCH
}

/* ========================================================================== *
 * THE PLAN
 * ========================================================================== */

export type ArtefactPlan =
  | {
      readonly kind: 'render'
      readonly artefactType: ArtefactType
      readonly format: string
      /** The colour transform the renderer must apply. See `print-spec.ts`. */
      readonly colourProfile: string
      readonly dpi: number
    }
  | {
      readonly kind: 'digitising_task'
      readonly artefactType: typeof ARTEFACT_TYPES.EMBROIDERY_STITCH
      /** What the supplier may hand back. */
      readonly acceptedFormats: readonly string[]
      /**
       * The proof the stitch file is versioned against (§28.2 `digitising_task
       * .source_proof_id`). A stitch file digitised from anything other than the
       * approved proof is a stitch file of artwork nobody approved.
       */
      readonly sourceProofId: string
      readonly dueAt: IsoInstant
    }

export interface PlanInput {
  readonly artefactType: ArtefactType
  readonly colourProfile: string
  readonly dpi: number
  readonly sourceProofId: string
  /**
   * When the digitising must be back. Computed by the caller from the delivery
   * promise, never from a fixed offset here — the whole point of `production_
   * capacity` is that a Diwali week and a February week are not the same week.
   */
  readonly digitisingDueAt: IsoInstant
  /** Overrides the default. Must be in `ARTEFACT_FORMATS` for the type. */
  readonly format?: string
}

/**
 * What has to happen for this line to become a producible file.
 *
 * Called once, at `proof_approved`, per personalised line. Refuses an unknown
 * format rather than falling back to the default: a caller that asked for `jpg`
 * on a vector artefact has a bug, and silently handing them a PDF hides it until
 * a print house rejects the file.
 */
export function planArtefact(input: PlanInput): ArtefactPlan {
  const allowed = ARTEFACT_FORMATS[input.artefactType]

  if (input.format !== undefined && !allowed.includes(input.format)) {
    throw new ProofingDataError(
      `\`${input.format}\` is not a valid format for a \`${input.artefactType}\` artefact. ` +
        `Permitted: ${allowed.join(', ')}.`,
    )
  }

  if (input.artefactType === ARTEFACT_TYPES.EMBROIDERY_STITCH) {
    return {
      kind: 'digitising_task',
      artefactType: ARTEFACT_TYPES.EMBROIDERY_STITCH,
      acceptedFormats: allowed,
      sourceProofId: input.sourceProofId,
      dueAt: input.digitisingDueAt,
    }
  }

  if (!Number.isInteger(input.dpi) || input.dpi <= 0) {
    throw new ProofingDataError(
      `A render plan needs a positive integer DPI; got ${input.dpi}. §14.3 makes the density part ` +
        'of the print specification, not a renderer default.',
    )
  }

  return {
    kind: 'render',
    artefactType: input.artefactType,
    format: input.format ?? DEFAULT_ARTEFACT_FORMAT[input.artefactType],
    colourProfile: input.colourProfile,
    dpi: input.dpi,
  }
}

/* ========================================================================== *
 * THE DIGITISING TASK (§28.2 `digitising_task`)
 * ========================================================================== */

/**
 * "The manual step §14.3 assumed away."
 *
 * A small machine of its own, because the states are operationally distinct and
 * each one is a different answer to "why has this order not moved". `unassigned`
 * is our problem; `awaiting_supplier` is theirs; `rejected` is a conversation.
 */
export const DIGITISING_STATUSES = {
  /** Created by the system at `proof_approved`. Nobody owns it yet. */
  UNASSIGNED: 'unassigned',
  /** Assigned to a person or a supplier. The `due_at` clock is what the queue sorts on. */
  AWAITING_SUPPLIER: 'awaiting_supplier',
  /** A stitch file has been uploaded and is waiting to be checked against the proof. */
  SUBMITTED: 'submitted',
  /** Checked and versioned into `production_artefact`. The line can now be produced. */
  ACCEPTED: 'accepted',
  /** Checked and sent back. A new submission carries a new version; this row keeps the reason. */
  REJECTED: 'rejected',
  /** The order was cancelled underneath it. Closed without an artefact. */
  ABANDONED: 'abandoned',
} as const

export type DigitisingStatus =
  (typeof DIGITISING_STATUSES)[keyof typeof DIGITISING_STATUSES]

export const ALL_DIGITISING_STATUSES: readonly DigitisingStatus[] = Object.freeze(
  Object.values(DIGITISING_STATUSES),
)

/**
 * Legal moves. A table rather than a switch, for the reason
 * `@tmm/order-lifecycle` gives at length: a switch hides the rows that are
 * missing, and a table can be walked by a test.
 *
 * `rejected → submitted` is the resubmission loop and is deliberately not
 * bounded: unlike the customer-facing proof rounds (§37.3), this is a supplier
 * we are paying, and capping their attempts would leave an order with no
 * production path rather than with a difficult conversation.
 */
export const DIGITISING_TRANSITIONS: Readonly<
  Record<DigitisingStatus, readonly DigitisingStatus[]>
> = Object.freeze({
  [DIGITISING_STATUSES.UNASSIGNED]: Object.freeze([
    DIGITISING_STATUSES.AWAITING_SUPPLIER,
    DIGITISING_STATUSES.ABANDONED,
  ]),
  [DIGITISING_STATUSES.AWAITING_SUPPLIER]: Object.freeze([
    DIGITISING_STATUSES.SUBMITTED,
    // Reassignment: back to unassigned so the queue shows it as ours again.
    DIGITISING_STATUSES.UNASSIGNED,
    DIGITISING_STATUSES.ABANDONED,
  ]),
  [DIGITISING_STATUSES.SUBMITTED]: Object.freeze([
    DIGITISING_STATUSES.ACCEPTED,
    DIGITISING_STATUSES.REJECTED,
    DIGITISING_STATUSES.ABANDONED,
  ]),
  [DIGITISING_STATUSES.REJECTED]: Object.freeze([
    DIGITISING_STATUSES.SUBMITTED,
    DIGITISING_STATUSES.ABANDONED,
  ]),
  [DIGITISING_STATUSES.ACCEPTED]: Object.freeze([]),
  [DIGITISING_STATUSES.ABANDONED]: Object.freeze([]),
})

export function canMoveDigitising(from: DigitisingStatus, to: DigitisingStatus): boolean {
  return DIGITISING_TRANSITIONS[from].includes(to)
}

/* ========================================================================== *
 * VERSIONING AND THE PRODUCTION LOCK
 * ========================================================================== */

export interface ExistingArtefact {
  readonly version: number
  readonly type: ArtefactType
  readonly storageKey: string
}

export type ArtefactWriteDecision =
  | { readonly ok: true; readonly version: number }
  | { readonly ok: false; readonly code: ArtefactRefusalCode; readonly message: string }

export const ARTEFACT_REFUSAL_CODES = {
  /** §43.3's `lock_print_file` effect fired. The file backing a running job may not change. */
  LOCKED_BY_PRODUCTION: 'artefact_locked_by_production',
  /** The type on the row does not match the type on the template. Two different products. */
  TYPE_MISMATCH: 'artefact_type_mismatch',
  /** A stitch file arrived through the render path, or vice versa. */
  WRONG_ORIGIN: 'artefact_wrong_origin',
} as const

export type ArtefactRefusalCode =
  (typeof ARTEFACT_REFUSAL_CODES)[keyof typeof ARTEFACT_REFUSAL_CODES]

/**
 * May this artefact be written, and at what version?
 *
 * Versions start at 1 and only ever increase. Nothing overwrites: §43.5 says a
 * remake never depends on a derived asset, and the corollary is that the file
 * used for the first attempt has to remain retrievable when the second attempt
 * is investigated. Storage is cheap; "we cannot tell which file we printed" is
 * not.
 *
 * `productionStarted` is the `lock_print_file` effect made checkable. The
 * worker's `artefact.generate` policy is `guarded_by_key` specifically so this
 * refusal happens instead of a retry silently replacing a file the workshop is
 * already cutting from.
 */
export function decideArtefactWrite(input: {
  readonly artefactType: ArtefactType
  readonly existing: readonly ExistingArtefact[]
  readonly productionStarted: boolean
  /** `render` for a machine-produced file, `upload` for a digitised one. */
  readonly origin: 'render' | 'upload'
}): ArtefactWriteDecision {
  const generable = isMachineGenerable(input.artefactType)

  if (generable && input.origin === 'upload') {
    return {
      ok: false,
      code: ARTEFACT_REFUSAL_CODES.WRONG_ORIGIN,
      message:
        `A \`${input.artefactType}\` artefact is generated from the approved snapshot, not uploaded. ` +
        'An uploaded one has no provable relationship to what the customer approved.',
    }
  }

  if (!generable && input.origin === 'render') {
    return {
      ok: false,
      code: ARTEFACT_REFUSAL_CODES.WRONG_ORIGIN,
      message:
        'A stitch file cannot be rendered. D3: it comes from licensed digitising software driven by ' +
        'a person, and the pipeline has to know that before it tries.',
    }
  }

  const mismatched = input.existing.find((artefact) => artefact.type !== input.artefactType)
  if (mismatched !== undefined) {
    return {
      ok: false,
      code: ARTEFACT_REFUSAL_CODES.TYPE_MISMATCH,
      message:
        `This line already carries a \`${mismatched.type}\` artefact and is now being handed a ` +
        `\`${input.artefactType}\` one. One line produces one kind of thing; two kinds means the ` +
        'template changed under a placed order, which §14.3 forbids.',
    }
  }

  if (input.productionStarted) {
    return {
      ok: false,
      code: ARTEFACT_REFUSAL_CODES.LOCKED_BY_PRODUCTION,
      message:
        'Production has begun, so the print file is locked (§43.3). Changing the file under a job ' +
        'already on the machine produces a unit that matches neither the proof nor the record of it. ' +
        'A genuine correction is a QC failure and a remake, which is a state, not a file swap.',
    }
  }

  const highest = input.existing.reduce((max, artefact) => Math.max(max, artefact.version), 0)
  return { ok: true, version: highest + 1 }
}

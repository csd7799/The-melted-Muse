/**
 * E5.9 — print-file download, access-logged and audited (§27.3, §30.1).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS FILE DOES **NOT** DO
 *
 * It does not decide whether the actor may download. `@tmm/rbac` already owns
 * that — `CAPABILITIES.DOWNLOAD_PRODUCTION_ARTEFACT` exists, with §30.1's own
 * words attached to it, and re-answering the question here would create the
 * second place to be wrong about it that §8's capability model exists to avoid.
 *
 * What is left is the part §27.3 actually asks for and no permission check
 * provides: **the record**. "Print-file downloads are audit-logged" is not a
 * property of an endpoint, it is a row that has to exist for every copy that
 * left the building. This is the customer's photograph of their child and a
 * commercially reusable artwork file; the question asked afterwards is not "was
 * that person allowed to" but "who took a copy, and when".
 *
 * So `decideArtefactDownload` returns the record **inside the success case**.
 * There is no shape of its result that grants access without also handing the
 * caller the row it must write. "Allowed but unlogged" is not representable.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §27.3, §30.1, §28.2 `artefact_download`, packages/rbac
 */

import { ProofingDataError, type ArtefactType, type IsoInstant } from './types.ts'

/**
 * How long a signed download URL lives, in seconds.
 *
 * 300 — five minutes. Long enough to click through and for a slow connection to
 * start the transfer; short enough that the URL in a browser history, a proxy
 * log or a screen-shared address bar is dead before it is interesting. The
 * upload path uses the same reasoning (`UPLOAD_URL_TTL_SECONDS` in
 * `@tmm/personalisation-core`) and this is deliberately shorter: an upload URL
 * grants the right to write one unknown object, a download URL grants a copy of
 * a customer's photograph.
 */
export const DOWNLOAD_URL_TTL_SECONDS = 300

/** §28.2 — one row per copy that left. The table is append-only in spirit and in the migration. */
export interface ArtefactDownloadRecord {
  readonly artefactId: string
  readonly actorId: string
  readonly actorRole: string
  readonly downloadedAt: IsoInstant
  /** Null when the request arrived without one — recorded as null, never as a placeholder. */
  readonly ip: string | null
  /** Why the copy was taken. Free text is refused; see `DOWNLOAD_PURPOSES`. */
  readonly purpose: DownloadPurpose
  readonly artefactVersion: number
}

/**
 * Why somebody is taking a copy.
 *
 * A closed list rather than a free-text note, because the value of this column
 * is in aggregate: "how many artefacts were re-downloaded for a remake last
 * month" is §34's remake rate with a cause attached, and free text cannot be
 * counted. Free text also invites the empty string.
 */
export const DOWNLOAD_PURPOSES = {
  /** The normal case — loading the machine for the first run. */
  PRODUCTION: 'production',
  /** A QC failure sent this line back (§36.3). Counted against the remake rate. */
  REMAKE: 'remake',
  /** Sent to an external printer or the embroidery supplier. */
  SUPPLIER: 'supplier',
  /** A dispute, a support case, a customer asking what was produced. */
  INVESTIGATION: 'investigation',
} as const

export type DownloadPurpose = (typeof DOWNLOAD_PURPOSES)[keyof typeof DOWNLOAD_PURPOSES]

export const ALL_DOWNLOAD_PURPOSES: readonly DownloadPurpose[] = Object.freeze(
  Object.values(DOWNLOAD_PURPOSES),
)

export const DOWNLOAD_REFUSAL_CODES = {
  /** No such artefact, or none for this line. */
  NOT_FOUND: 'artefact_not_found',
  /**
   * An older version was asked for without saying so. Not a hard no — a
   * deliberate one, see the note on `versionRequested`.
   */
  SUPERSEDED: 'artefact_superseded',
  /** The order is cancelled or refunded. The artwork is no longer ours to hand out. */
  ORDER_CLOSED: 'order_closed',
  /** A digitising task that has not been accepted yet. The file exists; it has not been checked. */
  NOT_ACCEPTED: 'artefact_not_accepted',
} as const

export type DownloadRefusalCode =
  (typeof DOWNLOAD_REFUSAL_CODES)[keyof typeof DOWNLOAD_REFUSAL_CODES]

export type DownloadDecision =
  | {
      readonly allowed: true
      readonly storageKey: string
      readonly urlTtlSeconds: number
      /** **Write this before the URL is issued.** See the header. */
      readonly record: ArtefactDownloadRecord
    }
  | {
      readonly allowed: false
      readonly code: DownloadRefusalCode
      readonly message: string
    }

export interface DownloadableArtefact {
  readonly id: string
  readonly type: ArtefactType
  readonly version: number
  readonly storageKey: string
  /** Digitised artefacts are not downloadable until a person has checked them against the proof. */
  readonly accepted: boolean
}

/**
 * Decide, and produce the record that must accompany the decision.
 *
 * `versionRequested` deserves its own note. The default is the highest version,
 * and asking for an older one is refused **unless the caller says explicitly
 * that it wants a historical copy**. That asymmetry is deliberate: the common
 * cause of an old-version download is a stale link or a bookmarked URL, and
 * silently serving version 1 to somebody about to load a machine is how a
 * corrected file gets ignored. An investigator who genuinely wants version 1
 * says so, and the record says they did.
 */
export function decideArtefactDownload(input: {
  readonly artefacts: readonly DownloadableArtefact[]
  readonly actorId: string
  readonly actorRole: string
  readonly at: IsoInstant
  readonly ip: string | null
  readonly purpose: DownloadPurpose
  readonly orderClosed: boolean
  readonly versionRequested?: number
  /** Set when an older version is wanted on purpose. Recorded on the row. */
  readonly historical?: boolean
}): DownloadDecision {
  if (input.actorId.trim().length === 0) {
    throw new ProofingDataError(
      'An artefact download needs an identified actor. §27.3 asks who took a copy, and "unknown" ' +
        'is not an answer that can be given three weeks later.',
    )
  }

  if (input.artefacts.length === 0) {
    return {
      allowed: false,
      code: DOWNLOAD_REFUSAL_CODES.NOT_FOUND,
      message:
        'No production artefact exists for this line yet. For an embroidery line that is normal — ' +
        'the stitch file is digitised by a person (D3) and appears when the task is accepted.',
    }
  }

  if (input.orderClosed) {
    return {
      allowed: false,
      code: DOWNLOAD_REFUSAL_CODES.ORDER_CLOSED,
      message:
        'This order is cancelled or refunded. The artwork was the customer\'s, the transaction that ' +
        'licensed us to produce it is undone, and there is no production reason to take a copy. If ' +
        'there is an investigation reason, it goes through the audit-log route, not this one.',
    }
  }

  const latest = input.artefacts.reduce((best, candidate) =>
    candidate.version > best.version ? candidate : best,
  )

  const wanted =
    input.versionRequested === undefined
      ? latest
      : input.artefacts.find((artefact) => artefact.version === input.versionRequested)

  if (wanted === undefined) {
    return {
      allowed: false,
      code: DOWNLOAD_REFUSAL_CODES.NOT_FOUND,
      message: `No version ${String(input.versionRequested)} of this artefact exists.`,
    }
  }

  if (wanted.version < latest.version && input.historical !== true) {
    return {
      allowed: false,
      code: DOWNLOAD_REFUSAL_CODES.SUPERSEDED,
      message:
        `Version ${wanted.version} has been superseded by version ${latest.version}. If you meant to ` +
        'take a historical copy, say so explicitly — a machine loaded from a superseded file ' +
        'produces the unit the correction was made to prevent.',
    }
  }

  if (!wanted.accepted) {
    return {
      allowed: false,
      code: DOWNLOAD_REFUSAL_CODES.NOT_ACCEPTED,
      message:
        'This artefact has been uploaded but not yet checked against the approved proof. D3 makes ' +
        'that check the only thing standing between a digitised file and a stitched teddy nobody ' +
        'approved.',
    }
  }

  return {
    allowed: true,
    storageKey: wanted.storageKey,
    urlTtlSeconds: DOWNLOAD_URL_TTL_SECONDS,
    record: {
      artefactId: wanted.id,
      actorId: input.actorId,
      actorRole: input.actorRole,
      downloadedAt: input.at,
      ip: input.ip,
      purpose: input.purpose,
      artefactVersion: wanted.version,
    },
  }
}

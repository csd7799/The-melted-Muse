/**
 * E5.1 — `design_snapshot`, **a frozen copy, never a reference**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A COPY, AND WHY THAT IS NOT AN OPTIMISATION QUESTION
 *
 * §28.2 gives the reason in one line: *editing a template must never rewrite
 * history.* A proof is the document a customer approved. If the proof stored
 * `template_id` and the print worker resolved it at production time, then moving
 * an area 3mm in the template editor in November silently changes what a
 * customer approved in October — and the evidence that they approved something
 * else no longer exists anywhere. The order would print correctly against a
 * template nobody agreed to.
 *
 * `design.status = 'ordered'` is frozen by a trigger for the same reason, but it
 * is only half the guarantee: it freezes the *values*, and the values are
 * meaningless without the geometry, the fonts, the DPI and the colour profile
 * they were composed against. The snapshot is the other half.
 *
 * So the snapshot carries **everything the renderer needs and nothing it can
 * look up**. The test for whether a field belongs here is not "is it likely to
 * change" — it is "if this changed, would the print differ from the proof". If
 * yes, it is copied.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THE HASH IS NOT A CHECKSUM OF A FILE. It is computed over the canonical JSON
 * of the snapshot, so two snapshots with the same content hash are the same
 * artwork regardless of key order or when they were taken. That is what lets
 * `artefact.generate` be idempotent (its policy in the worker tier says
 * `guarded_by_key`) and what lets a re-render prove it produced the same thing.
 *
 * @see §14.3, §28.2, DECISIONS.md D3
 */

import {
  ProofingDataError,
  type AreaValue,
  type ArtefactType,
  type Design,
  type IsoInstant,
  type PersonalisationArea,
  type PersonalisationTemplate,
} from './types.ts'

/**
 * The print specification, copied out of the template at snapshot time.
 *
 * Every one of these changes what comes off the machine, which is the test for
 * inclusion stated in the header.
 */
export interface PrintSpecSnapshot {
  readonly artefactType: ArtefactType
  readonly printWidthMm: number
  readonly printHeightMm: number
  readonly requiredDpi: number
  /** G4 / E5.4 — e.g. `FOGRA39`, `sRGB`. The transform is named, never assumed. */
  readonly colourProfile: string
  readonly bleedMm: number
  readonly safeMarginMm: number
}

/**
 * One asset, as it stood when the proof was taken.
 *
 * `printMasterKey` rather than `originalKey` is what the renderer consumes, and
 * both are copied: §43.5 requires that "a remake never depends on a derived
 * asset", so the original has to remain findable from the snapshot even after
 * every derivative has been regenerated.
 */
export interface AssetSnapshot {
  readonly assetId: string
  readonly originalKey: string
  readonly printMasterKey: string | null
  readonly widthPx: number
  readonly heightPx: number
  /** Density this file achieves at the physical size of the area it fills (§14.4 step 5). */
  readonly dpiAtPrintSize: number
}

/**
 * One font, as it stood when the proof was taken — including its licence.
 *
 * G4: commercial print and embroidery rights are a purchase, tracked as data.
 * The licence flags are copied rather than resolved because a licence that
 * expires in December must not retroactively make an October proof unprintable
 * — but it must also be visible, at production time, that the file was made
 * under a licence that has since lapsed. Copying records both.
 */
export interface FontSnapshot {
  readonly family: string
  readonly weight: string
  readonly fileKey: string
  readonly licenceType: string
  readonly permitsEmbedding: boolean
  readonly permitsEmbroidery: boolean
  readonly licenceExpiresAt: IsoInstant | null
}

/**
 * The frozen copy. Stored as `proof.design_snapshot` (jsonb).
 *
 * `schemaVersion` is here because this document has to be readable years after
 * it was written, by code that has moved on. A snapshot that cannot say which
 * shape it is in is a snapshot that becomes unreadable the first time a field is
 * renamed — which is the exact failure the snapshot exists to prevent, arriving
 * by a different door.
 */
export interface DesignSnapshot {
  readonly schemaVersion: 1
  readonly takenAt: IsoInstant
  readonly designId: string
  readonly templateId: string
  /** The template's status **at snapshot time**, so a later retirement is visible rather than confusing. */
  readonly templateStatus: string
  readonly printSpec: PrintSpecSnapshot
  /** Full area definitions — geometry, limits, allow-lists. Not ids. */
  readonly areas: readonly PersonalisationArea[]
  /** Area id → what the customer put there. */
  readonly values: Readonly<Record<string, AreaValue>>
  readonly assets: readonly AssetSnapshot[]
  readonly fonts: readonly FontSnapshot[]
}

export interface SnapshotInput {
  readonly takenAt: IsoInstant
  readonly design: Design
  readonly template: PersonalisationTemplate
  readonly printSpec: Omit<PrintSpecSnapshot, 'artefactType' | 'requiredDpi'>
  readonly assets: readonly AssetSnapshot[]
  readonly fonts: readonly FontSnapshot[]
}

/**
 * Take the snapshot.
 *
 * Refuses rather than repairs when the design and the template disagree, because
 * every repair available here is a guess about what the customer meant. A value
 * for an area the template does not have is not a stale key to drop — it is
 * evidence that the design was configured against a different template, and
 * printing the rest of it would produce a gift with a line missing.
 */
export function takeSnapshot(input: SnapshotInput): DesignSnapshot {
  const { design, template } = input

  if (design.templateId !== template.id) {
    throw new ProofingDataError(
      `Design \`${design.id}\` was configured against template \`${design.templateId}\` but the ` +
        `snapshot was handed template \`${template.id}\`. A proof composed from the wrong ` +
        'template is a proof of something the customer never configured.',
    )
  }

  const areaIds = new Set(template.areas.map((area) => area.id))
  const orphans = Object.keys(design.values).filter((id) => !areaIds.has(id))

  if (orphans.length > 0) {
    throw new ProofingDataError(
      `Design \`${design.id}\` carries values for area(s) ${orphans.join(', ')}, which template ` +
        `\`${template.id}\` does not define. This is a template that changed under a design, and ` +
        'dropping the orphans would print a gift with a line silently missing.',
    )
  }

  const referenced = new Set(
    Object.values(design.values)
      .filter((value): value is Extract<AreaValue, { type: 'image' }> => value.type === 'image')
      .map((value) => value.assetId),
  )
  const supplied = new Set(input.assets.map((asset) => asset.assetId))
  const missing = [...referenced].filter((id) => !supplied.has(id))

  if (missing.length > 0) {
    throw new ProofingDataError(
      `Design \`${design.id}\` references asset(s) ${missing.join(', ')} that were not supplied to ` +
        'the snapshot. A snapshot that points at an asset it did not copy is the reference this ' +
        'whole mechanism exists to avoid.',
    )
  }

  return {
    schemaVersion: 1,
    takenAt: input.takenAt,
    designId: design.id,
    templateId: template.id,
    templateStatus: template.status,
    printSpec: {
      artefactType: template.artefactType,
      requiredDpi: template.requiredDpi,
      ...input.printSpec,
    },
    // Copied, not referenced. The array is rebuilt so that a caller mutating its
    // own template object afterwards cannot reach into a snapshot already taken.
    areas: template.areas.map((area) => ({ ...area })),
    values: { ...design.values },
    assets: input.assets.map((asset) => ({ ...asset })),
    fonts: input.fonts.map((font) => ({ ...font })),
  }
}

/* ========================================================================== *
 * CANONICAL FORM AND CONTENT HASH
 * ========================================================================== */

/**
 * A JSON string in which key order does not depend on how the object was built.
 *
 * `JSON.stringify` preserves insertion order, so two snapshots holding identical
 * data hash differently if one was assembled by a different code path. That
 * would make the artefact job's idempotency key unstable, which turns
 * "regenerating produces the same file" into "regenerating produces a second
 * file", which is the D3 lock-after-production rule quietly defeated.
 *
 * Arrays keep their order — `areas` is in `position` order and that order is the
 * tab order §33.2 requires, so it is content, not incidental.
 */
export function canonicalise(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'

  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalise(entry)).join(',')}]`
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalise(entry)}`)

  return `{${entries.join(',')}}`
}

/**
 * The bytes a digest is taken over.
 *
 * **`takenAt` is excluded.** Two snapshots of the same unchanged design taken a
 * minute apart are the same artwork, and the artefact generated from either is
 * byte-identical; letting the timestamp into the hash would mean a retry after a
 * crash produced a different key and generated a second file. The timestamp is
 * still in the snapshot — it is evidence — it is simply not part of *what this
 * is*.
 *
 * `schemaVersion` **is** included: a future shape that reorders or renames must
 * not collide with this one.
 */
export function hashableContent(snapshot: DesignSnapshot): string {
  const { takenAt: _takenAt, ...content } = snapshot
  return canonicalise(content)
}

/**
 * A stable, non-cryptographic content fingerprint.
 *
 * FNV-1a over the canonical form, 64-bit, hex. Not a security primitive and not
 * used as one — `verifyProofToken` in `tokens.ts` takes a real HMAC digest
 * computed by the caller, because a token is an authorisation and this is not.
 * This exists so a worker can ask "have I already made this exact file?" without
 * a key, in a package that owns no crypto.
 *
 * Implemented with `BigInt` rather than the usual 32-bit `Math.imul` trick
 * because 32 bits is roughly a 50% collision chance at 77 000 artefacts, and a
 * collision here means an order silently reusing another order's print file.
 */
export function contentHash(snapshot: DesignSnapshot): string {
  const OFFSET = 0xcbf29ce484222325n
  const PRIME = 0x100000001b3n
  const MASK = 0xffffffffffffffffn

  let hash = OFFSET
  const content = hashableContent(snapshot)

  for (let index = 0; index < content.length; index += 1) {
    const code = content.charCodeAt(index)
    // Two bytes per UTF-16 unit, low byte first. Devanagari and Latin text must
    // not fold into the same digest by having their high bytes discarded.
    hash = ((hash ^ BigInt(code & 0xff)) * PRIME) & MASK
    hash = ((hash ^ BigInt((code >> 8) & 0xff)) * PRIME) & MASK
  }

  return hash.toString(16).padStart(16, '0')
}

/**
 * Has the live template drifted from what this proof froze?
 *
 * Not a failure — a **fact staff need**, and the reason §28.2 wanted a copy in
 * the first place. When a customer comes back for a reorder, or when a proof
 * from three rounds ago is compared with the current one, this answers "is the
 * difference the customer's change or ours?".
 *
 * Returns the field paths that differ, so the answer is legible rather than a
 * boolean somebody has to investigate.
 */
export function snapshotDrift(
  snapshot: DesignSnapshot,
  live: {
    readonly template: PersonalisationTemplate
    readonly printSpec: Omit<PrintSpecSnapshot, 'artefactType' | 'requiredDpi'>
  },
): readonly string[] {
  const drift: string[] = []

  const spec = snapshot.printSpec
  if (spec.artefactType !== live.template.artefactType) drift.push('printSpec.artefactType')
  if (spec.requiredDpi !== live.template.requiredDpi) drift.push('printSpec.requiredDpi')
  if (spec.printWidthMm !== live.printSpec.printWidthMm) drift.push('printSpec.printWidthMm')
  if (spec.printHeightMm !== live.printSpec.printHeightMm) drift.push('printSpec.printHeightMm')
  if (spec.colourProfile !== live.printSpec.colourProfile) drift.push('printSpec.colourProfile')
  if (spec.bleedMm !== live.printSpec.bleedMm) drift.push('printSpec.bleedMm')
  if (spec.safeMarginMm !== live.printSpec.safeMarginMm) drift.push('printSpec.safeMarginMm')

  const frozen = new Map(snapshot.areas.map((area) => [area.id, area]))
  const current = new Map(live.template.areas.map((area) => [area.id, area]))

  for (const [id, area] of frozen) {
    const now = current.get(id)
    if (now === undefined) {
      drift.push(`areas.${id} (removed from the template)`)
      continue
    }
    if (canonicalise(area) !== canonicalise(now)) drift.push(`areas.${id}`)
  }

  for (const id of current.keys()) {
    if (!frozen.has(id)) drift.push(`areas.${id} (added to the template)`)
  }

  return Object.freeze(drift)
}

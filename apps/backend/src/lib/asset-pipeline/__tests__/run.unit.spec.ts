import {
  PIPELINE_HALT_CODES,
  classifierUnavailable,
  type ModerationVerdict,
} from '@tmm/personalisation-core'

import type { AssetRow } from '../facts'
import type { AssetPipelinePorts } from '../ports'
import {
  MODERATION_ESCALATION_TOPIC,
  TranscoderUnavailableError,
  UploadNotArrivedError,
  advanceAsset,
  type AdvanceOutcome,
  type AssetWriter,
  type PipelineRecorder,
} from '../run'

/**
 * The driver — §14.4's eight steps, performed.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IS BEING TESTED HERE THAT `pipeline.test.ts` DOES NOT ALREADY COVER
 *
 * The ordering is proved in the pure package, exhaustively, without a network.
 * This file is about the four things only the driver can get wrong:
 *
 *   1. **One write per step.** A run that dies after step 4 must resume at
 *      step 5, which is only true if step 4's fact was committed on its own.
 *   2. **A halt is not a failure.** An infected file must persist a halt and
 *      delete the bytes; a scanner timeout must throw so the caller backs off,
 *      and must NOT tell the customer their photograph was refused.
 *   3. **The escalation is raised**, from the verdict, before the status has
 *      forgotten the scores.
 *   4. **Nothing reads the customer's word for anything.** Step 1 asks storage,
 *      step 2 asks the bytes, step 5 asks the decoder.
 *
 * Everything is driven through fakes rather than mocks with expectations, so a
 * test says what the world looked like and what came out of it, rather than
 * asserting on the shape of the calls in between.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const HEIC = new Uint8Array([
  0, 0, 0, 0x18,
  ...[...'ftyp'].map((c) => c.charCodeAt(0)),
  ...[...'heic'].map((c) => c.charCodeAt(0)),
])

const NOW = new Date('2026-08-07T10:00:00.000Z')
const CLEAN_VERDICT: ModerationVerdict = { available: true, scores: {}, provider: 'fake' }

/* ── the world ────────────────────────────────────────────────────────────── */

type World = {
  row: AssetRow
  /** Every patch written, in order. The count is the "one write per step" assertion. */
  writes: Record<string, unknown>[]
  audits: { action: string; reason?: string }[]
  effects: { topic: string }[]
  objects: Set<string>
  removed: string[]
  derived: string[]
}

function makeWorld(overrides: Partial<AssetRow> = {}): World {
  return {
    row: {
      id: 'asset_1',
      original_url: 'quarantine/asset_1.jpg',
      clean_url: null,
      processed_url: null,
      print_master_url: null,
      declared_mime_type: 'image/jpeg',
      detected_mime_type: null,
      width_px: 1,
      height_px: 1,
      byte_size: 2_000_000,
      received_at: null,
      measured_at: null,
      retain_until: null,
      scan_status: 'pending',
      moderation_status: 'pending',
      exif_stripped: false,
      halt_code: null,
      halt_problem: null,
      halt_remedy: null,
      ...overrides,
    },
    writes: [],
    audits: [],
    effects: [],
    objects: new Set(['quarantine/asset_1.jpg']),
    removed: [],
    derived: [],
  }
}

type PortOverrides = {
  bytes?: Uint8Array
  scan?: () => Promise<{ infected: boolean; signature: string | null }>
  measure?: () => Promise<{ widthPx: number; heightPx: number }>
  verdict?: ModerationVerdict
  storedSize?: number
}

/**
 * The four ports, as a world that actually holds objects.
 *
 * Fakes rather than mocks on purpose: `stripExif` really adds a key to the set,
 * so a later step reading the wrong key fails the way it would in production
 * instead of quietly returning `undefined` from a stub.
 */
function makePorts(world: World, overrides: PortOverrides = {}): AssetPipelinePorts {
  return {
    store: {
      head: (key) =>
        Promise.resolve(
          world.objects.has(key)
            ? { byteSize: overrides.storedSize ?? world.row.byte_size }
            : null,
        ),
      readRange: (key) => {
        if (!world.objects.has(key)) throw new Error(`no object at ${key}`)
        return Promise.resolve(overrides.bytes ?? JPEG)
      },
      remove: (key) => {
        world.removed.push(key)
        world.objects.delete(key)
        return Promise.resolve()
      },
    },
    scanner: {
      scan: overrides.scan ?? (() => Promise.resolve({ infected: false, signature: null })),
    },
    processor: {
      stripExif: ({ from, to }) => {
        if (!world.objects.has(from)) throw new Error(`cannot strip a missing object: ${from}`)
        world.objects.add(to)
        return Promise.resolve()
      },
      measure:
        overrides.measure ?? (() => Promise.resolve({ widthPx: 3024, heightPx: 4032 })),
      derive: ({ from, to }) => {
        if (!world.objects.has(from)) throw new Error(`cannot derive from a missing object: ${from}`)
        world.derived.push(to)
        world.objects.add(to)
        return Promise.resolve()
      },
    },
    classifier: {
      classify: () => Promise.resolve(overrides.verdict ?? CLEAN_VERDICT),
    },
  }
}

/**
 * A writer that applies each patch to the row.
 *
 * Applying rather than merely recording is what lets a test resume a run: the
 * second `advanceAsset` call sees exactly the row the first one left behind,
 * which is the property the whole "one write per step" design exists for.
 */
function makeWriter(world: World): AssetWriter {
  return {
    updateDesignAssets: (input) => {
      const { id: _id, ...patch } = input as { id: string } & Record<string, unknown>
      world.writes.push(patch)
      world.row = { ...world.row, ...patch } as AssetRow
      return Promise.resolve(undefined)
    },
  }
}

function makeRecorder(world: World): PipelineRecorder {
  return {
    recordTransition: (input) => {
      world.audits.push({ action: input.audit.action, ...(input.audit.reason !== undefined ? { reason: input.audit.reason } : {}) })
      world.effects.push(...input.effects.map((effect) => ({ topic: effect.topic })))
      return Promise.resolve()
    },
  }
}

function run(world: World, ports: AssetPipelinePorts): Promise<AdvanceOutcome> {
  return advanceAsset({
    row: world.row,
    ports,
    assets: makeWriter(world),
    compliance: makeRecorder(world),
    now: NOW,
  })
}

/* ========================================================================== *
 * THE HAPPY PATH
 * ========================================================================== */

describe('§14.4 — a clean upload through all eight steps', () => {
  it('completes, and writes each step separately', async () => {
    const world = makeWorld()
    const outcome = await run(world, makePorts(world))

    expect(outcome.kind).toBe('complete')
    expect(outcome.steps).toEqual([
      'receive_upload',
      'verify_content',
      'scan_for_malware',
      'strip_exif',
      'measure',
      'pre_moderate',
      'generate_derivatives',
      'schedule_retention',
    ])

    // One write per step. Not one write per run — see the header. If this ever
    // becomes 1, a crash mid-pipeline replays the scan and re-pays step 6's
    // per-image cost.
    expect(world.writes).toHaveLength(8)
  })

  it('records what it learned from the file, not what the client claimed', async () => {
    const world = makeWorld()
    await run(world, makePorts(world))

    expect(world.row.detected_mime_type).toBe('image/jpeg')
    expect(world.row.scan_status).toBe('clean')
    expect(world.row.exif_stripped).toBe(true)
    expect(world.row.clean_url).toBe('originals/asset_1.jpg')
    // 1×1 was the placeholder the signing endpoint inserted. This is the decoder.
    expect(world.row.width_px).toBe(3024)
    expect(world.row.height_px).toBe(4032)
    expect(world.row.measured_at).not.toBeNull()
    expect(world.row.moderation_status).toBe('passed')
  })

  it('derives both files from the stripped original, never one from the other', async () => {
    const world = makeWorld()
    await run(world, makePorts(world))

    expect(world.derived).toEqual([
      'previews/asset_1.webp',
      'artefacts/print-masters/asset_1.tif',
    ])
    // A print master rendered from the preview is a web-sized image on a
    // t-shirt, and it is indistinguishable from a correct one until it prints.
    expect(world.row.processed_url).toBe('previews/asset_1.webp')
    expect(world.row.print_master_url).toBe('artefacts/print-masters/asset_1.tif')
  })

  it('schedules retention thirty days out (§14.4 step 8)', async () => {
    const world = makeWorld()
    await run(world, makePorts(world))

    const retainUntil = world.row.retain_until as unknown as Date
    expect(retainUntil.toISOString()).toBe('2026-09-06T10:00:00.000Z')
  })

  it('resumes where it stopped rather than starting over', async () => {
    const world = makeWorld()

    // Fail step 5 once, so the run dies with steps 1–4 committed.
    const flaky = makePorts(world, {
      measure: () => Promise.reject(new Error('decoder busy')),
    })
    await expect(run(world, flaky)).rejects.toThrow('decoder busy')

    const writesBefore = world.writes.length
    expect(world.row.clean_url).not.toBeNull()

    const outcome = await run(world, makePorts(world))

    expect(outcome.kind).toBe('complete')
    // Four steps left, four writes — the first four were not repeated.
    expect(outcome.steps).toEqual([
      'measure',
      'pre_moderate',
      'generate_derivatives',
      'schedule_retention',
    ])
    expect(world.writes.length - writesBefore).toBe(4)

    // And in particular the scan did not run twice. §14.4 step 3 is the
    // expensive, non-negotiable one; replaying it on every retry would make a
    // flaky decoder a scanning bill.
    expect(world.audits.filter((a) => a.action.startsWith('asset.scan')).length).toBe(1)
  })
})

/* ========================================================================== *
 * STEP 1 — THE CLIENT'S WORD IS NOT EVIDENCE
 * ========================================================================== */

describe('§14.4 step 1 — arrival is confirmed with storage, not with the browser', () => {
  it('throws — and does not halt — when nothing was uploaded', async () => {
    const world = makeWorld()
    world.objects.clear()

    await expect(run(world, makePorts(world))).rejects.toBeInstanceOf(UploadNotArrivedError)

    // Nothing written at all, and crucially no halt: a `/complete` can race the
    // storage provider, and refusing the customer's photograph because their
    // last packet was in flight would be wrong and unrecoverable.
    expect(world.writes).toHaveLength(0)
    expect(world.row.halt_code).toBeNull()
  })
})

/* ========================================================================== *
 * STEP 2 — THE BYTES DECIDE
 * ========================================================================== */

describe('§14.4 step 2 — content verified by inspection', () => {
  it('halts with a problem and a remedy when the bytes contradict the declaration', async () => {
    const world = makeWorld()
    const outcome = await run(world, makePorts(world, { bytes: PNG }))

    expect(outcome.kind).toBe('halted')
    if (outcome.kind !== 'halted') return
    expect(outcome.halt.code).toBe(PIPELINE_HALT_CODES.CONTENT_REFUSED)

    // §33.2, and the database CHECK constraint asserts the same pair.
    expect(world.row.halt_problem).toBeTruthy()
    expect(world.row.halt_remedy).toBeTruthy()
  })

  it('uses the stored size, so a signed URL that was lied to is caught', async () => {
    // Told 2 MB at signing; 40 MB arrived. C2's cap applies to the fact.
    const world = makeWorld()
    const outcome = await run(world, makePorts(world, { storedSize: 40 * 1024 * 1024 }))

    expect(outcome.kind).toBe('halted')
    if (outcome.kind !== 'halted') return
    expect(outcome.halt.code).toBe(PIPELINE_HALT_CODES.CONTENT_REFUSED)
    expect(world.row.halt_problem).toMatch(/limit is/)
  })
})

/* ========================================================================== *
 * STEP 3 — THE SCAN
 * ========================================================================== */

describe('§14.4 step 3 — the malware scan', () => {
  it('halts, deletes the bytes and audits, and never reaches step 4', async () => {
    const world = makeWorld()
    const outcome = await run(world, {
      ...makePorts(world),
      scanner: { scan: () => Promise.resolve({ infected: true, signature: 'Eicar-Test' }) },
    })

    expect(outcome.kind).toBe('halted')
    if (outcome.kind !== 'halted') return
    expect(outcome.halt.code).toBe(PIPELINE_HALT_CODES.INFECTED)

    expect(world.row.scan_status).toBe('infected')
    expect(world.removed).toContain('quarantine/asset_1.jpg')
    expect(world.row.clean_url).toBeNull()
    expect(world.derived).toEqual([])
    expect(world.audits.map((a) => a.action)).toContain('asset.scan_infected')
  })

  it('throws rather than halting when the scanner itself fails', async () => {
    const world = makeWorld()
    const ports = {
      ...makePorts(world),
      scanner: { scan: () => Promise.reject(new Error('clamd: connection refused')) },
    }

    await expect(run(world, ports)).rejects.toThrow('connection refused')

    // The distinction this whole design rests on. An outage is not evidence
    // about the customer's photograph — telling them it was refused would be a
    // lie, and it would take the asset out of the queue that shows it is stuck.
    expect(world.row.halt_code).toBeNull()
    expect(world.row.scan_status).toBe('pending')
    expect(world.removed).toEqual([])
  })

  it('audits a clean scan too, so "was this scanned" survives log rotation', async () => {
    const world = makeWorld()
    await run(world, makePorts(world))
    expect(world.audits.map((a) => a.action)).toContain('asset.scan_clean')
  })
})

/* ========================================================================== *
 * STEP 6 — MODERATION
 * ========================================================================== */

describe('I5 / C3 — pre-moderation', () => {
  it('lets a flagged asset finish, because a human decides (§30.4)', async () => {
    const world = makeWorld()
    const outcome = await run(
      world,
      makePorts(world, { verdict: classifierUnavailable('fake') }),
    )

    expect(outcome.kind).toBe('complete')
    expect(world.row.moderation_status).toBe('flagged')
    // Ready for the cart. Blocking on a classifier's suspicion would let a false
    // positive silently end a sale with no reason given and no appeal.
    expect(world.row.retain_until).not.toBeNull()
  })

  it('rejects, deletes both objects, and raises the escalation exactly once', async () => {
    const world = makeWorld()
    const outcome = await run(
      world,
      makePorts(world, {
        verdict: { available: true, scores: { adult: 0.9, minor_present: 0.9 }, provider: 'fake' },
      }),
    )

    expect(outcome.kind).toBe('halted')
    if (outcome.kind !== 'halted') return
    expect(outcome.halt.code).toBe(PIPELINE_HALT_CODES.MODERATION_REJECTED)

    // Both copies. The stripped original is as much a liability as the upload.
    expect(world.removed).toEqual(
      expect.arrayContaining(['quarantine/asset_1.jpg', 'originals/asset_1.jpg']),
    )

    // The obligation that a column cannot discharge.
    expect(world.effects.map((e) => e.topic)).toEqual([MODERATION_ESCALATION_TOPIC])
    expect(world.derived).toEqual([])
  })

  it('raises no escalation for a merely flagged image', async () => {
    const world = makeWorld()
    await run(
      world,
      makePorts(world, {
        verdict: { available: true, scores: { violence: 0.95 }, provider: 'fake' },
      }),
    )

    expect(world.row.moderation_status).toBe('flagged')
    expect(world.effects).toEqual([])
  })

  it('writes the scores to the audit trail, not just the outcome', async () => {
    const world = makeWorld()
    await run(
      world,
      makePorts(world, {
        verdict: { available: true, scores: { gore: 0.8 }, provider: 'fake' },
      }),
    )

    const moderation = world.audits.find((a) => a.action === 'asset.pre_moderated')
    expect(moderation).toBeDefined()
    // A threshold argued about in six months is only answerable if what it was
    // applied to was written down.
    expect(moderation?.reason).toMatch(/graphic injury/)
  })
})

/* ========================================================================== *
 * STEP 5 AND STEP 7 — THE REMAINING HALTS
 * ========================================================================== */

describe('The remaining halts', () => {
  it('halts when the decoder returns nothing, rather than recording a zero', async () => {
    const world = makeWorld()
    const outcome = await run(
      world,
      makePorts(world, { measure: () => Promise.resolve({ widthPx: 0, heightPx: 0 }) }),
    )

    expect(outcome.kind).toBe('halted')
    if (outcome.kind !== 'halted') return
    expect(outcome.halt.code).toBe(PIPELINE_HALT_CODES.UNREADABLE)
    expect(world.row.halt_remedy).toBeTruthy()
  })

  it('halts a HEIC with the camera-format remedy rather than a decoder exception (OQ23)', async () => {
    const world = makeWorld({ declared_mime_type: 'image/heic' })
    world.objects = new Set(['quarantine/asset_1.jpg'])

    const outcome = await run(world, makePorts(world, { bytes: HEIC }))

    expect(outcome.kind).toBe('halted')
    if (outcome.kind !== 'halted') return
    expect(outcome.halt.code).toBe(PIPELINE_HALT_CODES.TRANSCODE_UNAVAILABLE)
    // Thirty seconds of work for the customer, rather than a dead end.
    expect(world.row.halt_remedy).toMatch(/Most Compatible/)
    expect(world.derived).toEqual([])
  })

  it('exposes the transcoder halt as a typed error carrying its own remedy', () => {
    const error = new TranscoderUnavailableError('image/heic')
    expect(error.halt.code).toBe(PIPELINE_HALT_CODES.TRANSCODE_UNAVAILABLE)
    expect(error.halt.remedy.length).toBeGreaterThan(0)
  })

  it('does not undo a committed halt when deleting the bytes fails', async () => {
    const world = makeWorld()
    const ports = makePorts(world)

    const outcome = await run(world, {
      ...ports,
      scanner: { scan: () => Promise.resolve({ infected: true, signature: null }) },
      store: {
        ...ports.store,
        remove: () => Promise.reject(new Error('s3 unavailable')),
      },
    })

    // The row already says infected and the constraint engine already refuses
    // it; §10's bucket lifecycle catches the object. Throwing here would put the
    // asset back through a scan it has already failed.
    expect(outcome.kind).toBe('halted')
    expect(world.row.halt_code).toBe(PIPELINE_HALT_CODES.INFECTED)
  })
})

/**
 * §14.4's pipeline — "in order, none skippable", as a test suite.
 *
 * The interesting assertions here are the negative ones. It is easy to test that
 * eight steps run in order when you call them in order; what this file is
 * actually for is proving that they *cannot* run any other way — that there is
 * no sequence of `recordStep` calls which produces a derivative of an unscanned
 * file, and none which resurrects an asset the scanner condemned.
 *
 * Run:
 *   node --test --experimental-strip-types packages/personalisation-core/src/pipeline.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  NO_FACTS_YET,
  PIPELINE_HALT_CODES,
  PIPELINE_STEPS,
  PipelineOrderError,
  ContentRefusedError,
  UnreadableAssetError,
  isReady,
  needsTranscoder,
  nextStep,
  recordStep,
  stepsCompleted,
  type PipelineFacts,
  type PipelineStep,
  type PipelineStepResult,
} from './pipeline.ts'
import { classifierUnavailable, type ModerationVerdict } from './moderation.ts'

/* ── fixtures ─────────────────────────────────────────────────────────────── */

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const HEIC_BYTES = new Uint8Array([
  0, 0, 0, 0x18, ...[...'ftyp'].map((c) => c.charCodeAt(0)), ...[...'heic'].map((c) => c.charCodeAt(0)),
])

const CLEAN: ModerationVerdict = { available: true, scores: {}, provider: 'test' }

const BYTE_SIZE = 2 * 1024 * 1024

/** The happy path, as data. Each entry is the result of the step at the same index. */
const HAPPY_PATH: readonly PipelineStepResult[] = [
  { step: 'receive_upload', quarantineKey: 'quarantine/asset_1.jpg', byteSize: BYTE_SIZE },
  { step: 'verify_content', declaredType: 'image/jpeg', leadingBytes: JPEG_BYTES, byteSize: BYTE_SIZE },
  { step: 'scan_for_malware', infected: false },
  { step: 'strip_exif', cleanKey: 'originals/asset_1.jpg' },
  { step: 'measure', widthPx: 3024, heightPx: 4032 },
  { step: 'pre_moderate', verdict: CLEAN },
  { step: 'generate_derivatives', previewKey: 'previews/asset_1.webp', printMasterKey: 'artefacts/print-masters/asset_1.tif' },
  { step: 'schedule_retention', retainUntil: '2026-09-06T00:00:00.000Z' },
]

/** Replay the happy path up to (but not including) `stopBefore`. */
function factsBefore(stopBefore: PipelineStep): PipelineFacts {
  const stopIndex = PIPELINE_STEPS.indexOf(stopBefore)
  return HAPPY_PATH.slice(0, stopIndex).reduce(recordStep, NO_FACTS_YET)
}

/* ── the order ────────────────────────────────────────────────────────────── */

describe('§14.4 — the eight steps, in order', () => {
  it('asks for each step in the order §14.4 states, and only then reports complete', () => {
    let facts = NO_FACTS_YET
    const asked: PipelineStep[] = []

    for (const result of HAPPY_PATH) {
      const progress = nextStep(facts)
      assert.equal(progress.kind, 'awaiting')
      if (progress.kind === 'awaiting') asked.push(progress.step)
      facts = recordStep(facts, result)
    }

    assert.deepEqual(asked, [...PIPELINE_STEPS])
    assert.deepEqual(nextStep(facts), { kind: 'complete' })
    assert.equal(isReady(facts), true)
  })

  it('has one fact per step and one step per fact — the correspondence the walk relies on', () => {
    assert.equal(PIPELINE_STEPS.length, 8)
    assert.equal(Object.keys(NO_FACTS_YET).length, PIPELINE_STEPS.length)
    assert.equal(HAPPY_PATH.length, PIPELINE_STEPS.length)
    assert.deepEqual(
      HAPPY_PATH.map((result) => result.step),
      [...PIPELINE_STEPS],
    )
  })

  it('counts progress from the facts rather than from a counter', () => {
    assert.equal(stepsCompleted(NO_FACTS_YET), 0)
    assert.equal(stepsCompleted(factsBefore('pre_moderate')), 5)
    assert.equal(stepsCompleted(HAPPY_PATH.reduce(recordStep, NO_FACTS_YET)), 8)
  })
})

/* ── none skippable ───────────────────────────────────────────────────────── */

describe('§14.4 — none skippable', () => {
  /**
   * The suite that matters. For every step, every *other* step's result is
   * refused — so this is 8 × 7 assertions that the machine has no side door,
   * not a spot check on the one somebody thought of.
   */
  it('refuses every step that is not the one due, from every position', () => {
    for (const due of PIPELINE_STEPS) {
      const facts = factsBefore(due)

      for (const result of HAPPY_PATH) {
        if (result.step === due) continue

        assert.throws(
          () => recordStep(facts, result),
          (error: unknown) => {
            assert.ok(error instanceof PipelineOrderError)
            assert.equal(error.attempted, result.step)
            assert.equal(error.due, due)
            return true
          },
          `recording \`${result.step}\` while \`${due}\` was due should have thrown`,
        )
      }
    }
  })

  it('cannot produce a derivative for a file that was never scanned', () => {
    // The specific nightmare, spelled out: skip step 3 and try to reach step 7.
    let facts = factsBefore('scan_for_malware')
    assert.equal(facts.scanStatus, 'pending')

    assert.throws(() => recordStep(facts, HAPPY_PATH[6]!), PipelineOrderError)
    assert.throws(() => recordStep(facts, HAPPY_PATH[3]!), PipelineOrderError)

    // And there is no ordering of the remaining results that gets there either:
    // every one of them is refused until the scan is recorded.
    for (const result of HAPPY_PATH.slice(3)) {
      assert.throws(() => recordStep(facts, result), PipelineOrderError)
    }

    facts = recordStep(facts, HAPPY_PATH[2]!)
    assert.equal(facts.scanStatus, 'clean')
  })

  it('refuses any further step once the pipeline is complete', () => {
    const done = HAPPY_PATH.reduce(recordStep, NO_FACTS_YET)

    for (const result of HAPPY_PATH) {
      assert.throws(
        () => recordStep(done, result),
        (error: unknown) => error instanceof PipelineOrderError && error.due === null,
      )
    }
  })

  it('does not mutate the facts it was given', () => {
    const before = factsBefore('scan_for_malware')
    const snapshot = structuredClone(before)
    recordStep(before, HAPPY_PATH[2]!)
    assert.deepEqual(before, snapshot)
  })
})

/* ── halts ────────────────────────────────────────────────────────────────── */

describe('§14.4 step 3 — an infected file is terminal', () => {
  it('halts, with a remedy, and stays halted', () => {
    const facts = recordStep(factsBefore('scan_for_malware'), {
      step: 'scan_for_malware',
      infected: true,
    })

    const progress = nextStep(facts)
    assert.equal(progress.kind, 'halted')
    if (progress.kind !== 'halted') return

    assert.equal(progress.halt.code, PIPELINE_HALT_CODES.INFECTED)
    assert.equal(progress.halt.at, 'scan_for_malware')
    // §33.2 — the problem AND the remedy, on both.
    assert.ok(progress.halt.problem.length > 0)
    assert.ok(progress.halt.remedy.length > 0)
    assert.equal(isReady(facts), false)
  })

  it('reads as halted even if later facts somehow exist beside the infection', () => {
    // Contradictory evidence about malware resolves pessimistically. This is the
    // state a partial write or a hand-edited row could produce, and the answer
    // must not depend on which column was written last.
    const contradictory: PipelineFacts = {
      ...HAPPY_PATH.reduce(recordStep, NO_FACTS_YET),
      scanStatus: 'infected',
    }

    const progress = nextStep(contradictory)
    assert.equal(progress.kind, 'halted')
    assert.equal(isReady(contradictory), false)
  })
})

describe('§14.4 step 2 — the bytes decide, not the declaration', () => {
  it('refuses a file whose contents contradict what the client declared', () => {
    assert.throws(
      () =>
        recordStep(factsBefore('verify_content'), {
          step: 'verify_content',
          declaredType: 'image/jpeg',
          leadingBytes: PNG_BYTES,
          byteSize: BYTE_SIZE,
        }),
      (error: unknown) => {
        assert.ok(error instanceof ContentRefusedError)
        assert.equal(error.refusal.code, 'content_does_not_match_type')
        assert.ok(error.refusal.remedy.length > 0)
        return true
      },
    )
  })

  it('refuses a size the signing endpoint was lied to about', () => {
    // The endpoint was told 2 MB and signed for it; 40 MB arrived. Step 2 is
    // where the claim meets the object, and C2's cap is re-applied to the fact.
    assert.throws(
      () =>
        recordStep(factsBefore('verify_content'), {
          step: 'verify_content',
          declaredType: 'image/jpeg',
          leadingBytes: JPEG_BYTES,
          byteSize: 40 * 1024 * 1024,
        }),
      (error: unknown) => error instanceof ContentRefusedError && error.refusal.code === 'file_too_large',
    )
  })
})

describe('§14.4 step 5 — measured, not asserted', () => {
  it('refuses a decoder that returned nothing rather than recording a zero', () => {
    for (const [width, height] of [
      [0, 0],
      [3024, 0],
      [-1, 100],
      [1.5, 100],
    ] as const) {
      assert.throws(
        () => recordStep(factsBefore('measure'), { step: 'measure', widthPx: width, heightPx: height }),
        UnreadableAssetError,
        `${String(width)}×${String(height)} should be refused`,
      )
    }
  })
})

describe('I5 / C3 — step 6 writes a status, and `flagged` is not a halt', () => {
  it('lets a flagged asset finish the pipeline, because a human decides', () => {
    let facts = recordStep(factsBefore('pre_moderate'), {
      step: 'pre_moderate',
      verdict: classifierUnavailable('none-configured'),
    })
    assert.equal(facts.moderationStatus, 'flagged')

    facts = recordStep(facts, HAPPY_PATH[6]!)
    facts = recordStep(facts, HAPPY_PATH[7]!)

    // Ready — the studio may show it and the cart may take it. §30.4 puts the
    // decision in the proofing queue, not in front of the customer.
    assert.equal(isReady(facts), true)
  })

  it('halts on rejection, terminally', () => {
    const facts = recordStep(factsBefore('pre_moderate'), {
      step: 'pre_moderate',
      verdict: {
        available: true,
        scores: { adult: 0.9, minor_present: 0.9 },
        provider: 'test',
      },
    })

    assert.equal(facts.moderationStatus, 'rejected')
    const progress = nextStep(facts)
    assert.equal(progress.kind, 'halted')
    if (progress.kind === 'halted') {
      assert.equal(progress.halt.code, PIPELINE_HALT_CODES.MODERATION_REJECTED)
    }
    assert.throws(() => recordStep(facts, HAPPY_PATH[6]!), PipelineOrderError)
  })
})

describe('OQ21/OQ23 — HEIC needs a transcoder before step 7', () => {
  it('reports the need from the detected type, not the declared one', () => {
    const heic = recordStep(factsBefore('verify_content'), {
      step: 'verify_content',
      declaredType: 'image/heic',
      leadingBytes: HEIC_BYTES,
      byteSize: BYTE_SIZE,
    })

    assert.equal(heic.detectedMimeType, 'image/heic')
    assert.equal(needsTranscoder(heic), true)
    assert.equal(needsTranscoder(factsBefore('scan_for_malware')), false)
    assert.equal(needsTranscoder(NO_FACTS_YET), false)
  })
})

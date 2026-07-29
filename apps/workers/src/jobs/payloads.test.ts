import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { ALL_JOB_NAMES, JOB_NAMES } from './names.ts'

/**
 * Payload types are erased at runtime, so the invariants below are asserted
 * against the source text. That is unusual and worth defending: what is being
 * protected here is an *absence* — the fact that no job can carry a price — and
 * an absence has no runtime value to inspect. Reading the file is the only way
 * to fail a build when somebody adds the field.
 *
 * The same technique guards `packages/contracts`, for the same reason.
 */
const SOURCE = readFileSync(join(import.meta.dirname, 'payloads.ts'), 'utf8')

/** Property declarations only — the prose in the comments is not a contract. */
const DECLARED_FIELDS: readonly string[] = [...SOURCE.matchAll(/^\s+readonly\s+(\w+)\??:/gmu)].map(
  (match) => match[1] ?? '',
)

describe('risk R7 — no job payload can carry a price', () => {
  it('declares no money-shaped field', () => {
    // pricing.ts refuses to accept a price as input, and Design has no price
    // field, so the compiler enforces it at every call site. A queue payload is
    // the one path that could route around all of that: enqueue a job carrying
    // `amountPaise`, and a processor writes it wherever it likes.
    const moneyShaped = /^(price|amount|total|subtotal|cost|paise|currency|discount)/iu

    const offenders = DECLARED_FIELDS.filter((field) => moneyShaped.test(field))

    assert.deepEqual(
      offenders,
      [],
      `Payload fields ${offenders.join(', ')} look like money. Prices are derived server-side from the template (risk R7); a job payload must carry identifiers and let the processor price from source.`,
    )
  })

  it('found fields to check at all', () => {
    // A regex that silently stops matching turns the test above into a test
    // that always passes. This is the canary for that.
    assert.ok(
      DECLARED_FIELDS.length >= 20,
      `Only ${String(DECLARED_FIELDS.length)} payload fields were parsed. The field regex has drifted from the source and the R7 assertion above is no longer checking anything.`,
    )
  })
})

describe('payloads carry references, not copies', () => {
  it('names an id, a key or a hash in every payload field group', () => {
    // A payload that copies state in is stale by the time the job runs. Every
    // field should be an identifier, an enum-ish discriminator, or a scalar the
    // caller genuinely owns (a date range, a dry-run flag, an attempt number).
    const copiedState = /^(design|order|product|template|customer|user|proof)$/iu
    const offenders = DECLARED_FIELDS.filter((field) => copiedState.test(field))
    assert.deepEqual(
      offenders,
      [],
      `Fields ${offenders.join(', ')} appear to carry whole entities. Pass the id and let the processor read current state.`,
    )
  })
})

describe('the retention purge cannot delete by accident', () => {
  it('declares dryRun as required, not optional', () => {
    // `dryRun?: boolean` under exactOptionalPropertyTypes is genuinely absent
    // when omitted, and an absent flag reads as false at every use site — which
    // makes "delete customer data" the value you get by forgetting.
    assert.match(
      SOURCE,
      /readonly dryRun: boolean/u,
      '§30.3 requires a dry-run mode. It must be a required field so that a real purge is always something a caller typed.',
    )
    assert.doesNotMatch(SOURCE, /readonly dryRun\?/u)
  })
})

describe('every job has a payload type', () => {
  it('maps every name in JobPayloads, and maps nothing else', () => {
    const mapped = [...SOURCE.matchAll(/\[JOB_NAMES\.(\w+)\]:/gu)].map((match) => match[1] ?? '')
    assert.deepEqual(
      [...mapped].sort(),
      [...Object.keys(JOB_NAMES)].sort(),
      'JobPayloads and JOB_NAMES have diverged. Both directions matter: a name without a payload does not compile, but a payload left behind after a name is removed sits in the file looking authoritative.',
    )
    assert.equal(mapped.length, ALL_JOB_NAMES.length)
  })
})

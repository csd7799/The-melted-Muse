import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ALL_JOB_NAMES, JOB_NAMES } from './names.ts'
import {
  IDEMPOTENCY,
  JOB_POLICIES,
  ON_EXHAUSTION,
  policyFor,
  worstCaseDurationMs,
} from './policies.ts'

describe('the policy table covers every job', () => {
  it('has an entry for each name', () => {
    for (const name of ALL_JOB_NAMES) {
      assert.ok(policyFor(name) !== undefined, `\`${name}\` has no policy.`)
    }
  })

  it('has no entry for a job that does not exist', () => {
    // The compiler enforces the forward direction; this catches a name deleted
    // from `names.ts` while its policy was left behind, which would otherwise
    // sit in the table looking authoritative.
    const policied = Object.keys(JOB_POLICIES)
    assert.deepEqual([...policied].sort(), [...ALL_JOB_NAMES].sort())
  })
})

describe('no job retries without bound', () => {
  it('keeps attempts between 1 and 10', () => {
    for (const name of ALL_JOB_NAMES) {
      const { attempts } = policyFor(name)
      assert.ok(
        Number.isInteger(attempts) && attempts >= 1 && attempts <= 10,
        `\`${name}\` has attempts=${String(attempts)}. A job that retries indefinitely hides a permanent failure behind a busy queue.`,
      )
    }
  })

  it('gives every job a positive timeout', () => {
    for (const name of ALL_JOB_NAMES) {
      assert.ok(policyFor(name).timeoutMs > 0, `\`${name}\` has no timeout.`)
    }
  })

  it('never backs off from a job it will retry', () => {
    for (const name of ALL_JOB_NAMES) {
      const policy = policyFor(name)
      if (policy.attempts > 1) {
        assert.ok(
          policy.backoffMs > 0,
          `\`${name}\` retries ${String(policy.attempts)} times with no backoff — that is a tight loop against whatever just failed.`,
        )
      }
    }
  })
})

describe('the rules that are not merely tuning', () => {
  it('never retries the retention purge', () => {
    // §30.3's purge is the only job that deletes customer data. A retry runs it
    // against a half-purged state, which is a different job from the one that
    // was authorised.
    assert.equal(policyFor(JOB_NAMES.RETENTION_PURGE).attempts, 1)
  })

  it('alerts when anything customer-visible exhausts', () => {
    for (const name of ALL_JOB_NAMES) {
      const policy = policyFor(name)
      if (policy.idempotency === IDEMPOTENCY.EXTERNALLY_VISIBLE) {
        assert.equal(
          policy.onExhaustion,
          ON_EXHAUSTION.ALERT,
          `\`${name}\` has an externally visible effect. If it exhausts, a person outside the company noticed before anyone inside did.`,
        )
      }
    }
  })

  it('alerts on the jobs §31.3 names explicitly', () => {
    // "Any failure — a failed print file blocks an order", and "any message in
    // the DLQ" for the outbox.
    assert.equal(policyFor(JOB_NAMES.ARTEFACT_GENERATE).onExhaustion, ON_EXHAUSTION.ALERT)
    assert.equal(policyFor(JOB_NAMES.OUTBOX_DISPATCH).onExhaustion, ON_EXHAUSTION.ALERT)
  })

  it('gives the print artefact longer than any interactive job', () => {
    const artefact = policyFor(JOB_NAMES.ARTEFACT_GENERATE)
    const preview = policyFor(JOB_NAMES.RENDER_PREVIEW)
    assert.ok(
      artefact.timeoutMs > preview.timeoutMs,
      'A production artefact is a print-resolution render. Timing it out on a preview budget produces a blocked order.',
    )
  })

  it('states a cited rationale for every policy', () => {
    for (const name of ALL_JOB_NAMES) {
      const { rationale } = policyFor(name)
      assert.ok(
        rationale.length > 40 && /§|DECISIONS|roadmap|I\d|C\d|G\d|E\d/u.test(rationale),
        `\`${name}\` has a policy nobody has justified against the specification.`,
      )
    }
  })
})

describe('worstCaseDurationMs', () => {
  it('sums attempts and the exponential backoff between them', () => {
    // 3 attempts at 1000ms each, with backoffs of 100 and 200.
    const duration = worstCaseDurationMs({
      attempts: 3,
      backoffMs: 100,
      timeoutMs: 1_000,
      idempotency: IDEMPOTENCY.NATURALLY_SAFE,
      onExhaustion: ON_EXHAUSTION.LOG_ONLY,
      rationale: 'test fixture',
    })
    assert.equal(duration, 3 * 1_000 + 100 + 200)
  })

  it('adds no backoff to a job that never retries', () => {
    assert.equal(
      worstCaseDurationMs({
        attempts: 1,
        backoffMs: 5_000,
        timeoutMs: 2_000,
        idempotency: IDEMPOTENCY.NATURALLY_SAFE,
        onExhaustion: ON_EXHAUSTION.LOG_ONLY,
        rationale: 'test fixture',
      }),
      2_000,
    )
  })
})

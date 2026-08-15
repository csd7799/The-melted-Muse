/**
 * E5.6 — the signed, expiring, single-purpose approval token.
 *
 * This is the only place in the system where an unauthenticated request moves an
 * order. So the suite spends most of its assertions on what a *wrong* token can
 * learn, which is the property that is easy to lose in a refactor and impossible
 * to notice afterwards.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  DECISION_TOKEN_TTL_HOURS,
  TOKEN_PURPOSES,
  TOKEN_REFUSAL_CODES,
  constantTimeEquals,
  expiryFor,
  tokenMaterial,
  ttlHoursFor,
  verifyProofToken,
  type ProofTokenRecord,
} from './tokens.ts'
import { PROOF_STATUSES, ProofingDataError } from './types.ts'

const NOW = '2026-11-02T12:00:00.000Z'

function record(overrides: Partial<ProofTokenRecord> = {}): ProofTokenRecord {
  return {
    proofId: 'prf_1',
    purpose: TOKEN_PURPOSES.PROOF_DECISION,
    tokenHash: 'a1b2c3d4e5f6',
    expiresAt: '2026-11-09T12:00:00.000Z',
    consumedAt: null,
    ...overrides,
  }
}

function verify(overrides: Partial<Parameters<typeof verifyProofToken>[0]> = {}) {
  return verifyProofToken({
    presentedHash: 'a1b2c3d4e5f6',
    record: record(),
    expectedPurpose: TOKEN_PURPOSES.PROOF_DECISION,
    proofStatus: PROOF_STATUSES.SENT,
    now: NOW,
    ...overrides,
  })
}

describe('tokenMaterial', () => {
  it('binds the proof id and purpose, so a digest cannot be moved between rows', () => {
    const a = tokenMaterial({ proofId: 'prf_1', purpose: TOKEN_PURPOSES.PROOF_DECISION, secret: 's' })
    const b = tokenMaterial({ proofId: 'prf_2', purpose: TOKEN_PURPOSES.PROOF_DECISION, secret: 's' })
    const c = tokenMaterial({ proofId: 'prf_1', purpose: TOKEN_PURPOSES.PROOF_VIEW, secret: 's' })

    assert.notEqual(a, b)
    assert.notEqual(a, c)
  })

  it('cannot be made ambiguous by rearranging its parts', () => {
    // The classic concatenation bug: ("ab","c") and ("a","bc") must not collide.
    const left = tokenMaterial({ proofId: 'ab', purpose: TOKEN_PURPOSES.PROOF_VIEW, secret: 'c' })
    const right = tokenMaterial({ proofId: 'a', purpose: TOKEN_PURPOSES.PROOF_VIEW, secret: 'bc' })

    assert.notEqual(left, right)
  })

  it('refuses a part carrying the separator itself', () => {
    // NUL is the separator precisely because no id, token or purpose can contain
    // one — but "cannot" has to be enforced somewhere, or the ambiguity above
    // comes back through a crafted id.
    assert.throws(
      () =>
        tokenMaterial({
          proofId: `prf${String.fromCharCode(0)}1`,
          purpose: TOKEN_PURPOSES.PROOF_DECISION,
          secret: 's',
        }),
      ProofingDataError,
    )
  })

  it('refuses an empty part', () => {
    assert.throws(
      () => tokenMaterial({ proofId: 'prf_1', purpose: TOKEN_PURPOSES.PROOF_DECISION, secret: '' }),
      ProofingDataError,
    )
  })

  it('accepts ordinary characters a NUL separator makes safe', () => {
    // A space is not special here, and refusing one would be a rule invented to
    // protect a separator this function does not use.
    assert.doesNotThrow(() =>
      tokenMaterial({ proofId: 'prf 1', purpose: TOKEN_PURPOSES.PROOF_DECISION, secret: 's' }),
    )
  })
})

describe('verifyProofToken — what a wrong token learns', () => {
  it('accepts a good token', () => {
    assert.deepEqual(verify(), { ok: true })
  })

  it('gives the same answer for a wrong digest as for no record at all', () => {
    // The property that stops an unauthenticated caller enumerating proof ids.
    const wrong = verify({ presentedHash: 'deadbeef0000' })
    const absent = verify({ record: null })

    assert.deepEqual(wrong, absent)
    assert.equal(wrong.ok === false ? wrong.code : null, TOKEN_REFUSAL_CODES.INVALID)
  })

  it('checks the digest before expiry, so an expired proof id is not confirmed', () => {
    const decision = verify({
      presentedHash: 'wrongwrongwro',
      record: record({ expiresAt: '2026-01-01T00:00:00.000Z' }),
    })

    assert.equal(decision.ok === false ? decision.code : null, TOKEN_REFUSAL_CODES.INVALID)
  })

  it('checks the digest before consumption', () => {
    const decision = verify({
      presentedHash: 'wrongwrongwro',
      record: record({ consumedAt: '2026-11-01T00:00:00.000Z' }),
    })

    assert.equal(decision.ok === false ? decision.code : null, TOKEN_REFUSAL_CODES.INVALID)
  })

  it('checks the digest before the proof status', () => {
    const decision = verify({
      presentedHash: 'wrongwrongwro',
      proofStatus: PROOF_STATUSES.APPROVED,
    })

    assert.equal(decision.ok === false ? decision.code : null, TOKEN_REFUSAL_CODES.INVALID)
  })
})

describe('verifyProofToken — refusals a real holder is entitled to', () => {
  it('refuses a view token presented to the decision endpoint', () => {
    const decision = verify({ record: record({ purpose: TOKEN_PURPOSES.PROOF_VIEW }) })

    assert.equal(decision.ok === false ? decision.code : null, TOKEN_REFUSAL_CODES.WRONG_PURPOSE)
  })

  it('refuses an expired token', () => {
    const decision = verify({ record: record({ expiresAt: '2026-11-01T00:00:00.000Z' }) })

    assert.equal(decision.ok === false ? decision.code : null, TOKEN_REFUSAL_CODES.EXPIRED)
  })

  it('treats the expiry instant itself as expired', () => {
    assert.equal(verify({ record: record({ expiresAt: NOW }) }).ok, false)
  })

  it('refuses a consumed token and says when, so nothing feels lost', () => {
    const decision = verify({ record: record({ consumedAt: '2026-11-01T09:00:00.000Z' }) })

    assert.equal(decision.ok === false ? decision.code : null, TOKEN_REFUSAL_CODES.CONSUMED)
    assert.match(decision.ok === false ? decision.message : '', /2026-11-01/)
  })

  it('explains rather than 404s when the proof has already been decided', () => {
    const decision = verify({ proofStatus: PROOF_STATUSES.APPROVED })

    assert.equal(
      decision.ok === false ? decision.code : null,
      TOKEN_REFUSAL_CODES.PROOF_NOT_ACTIONABLE,
    )
  })

  it('does not apply the status check to a view token', () => {
    // Looking at what was approved must keep working after the decision.
    const decision = verifyProofToken({
      presentedHash: 'a1b2c3d4e5f6',
      record: record({ purpose: TOKEN_PURPOSES.PROOF_VIEW }),
      expectedPurpose: TOKEN_PURPOSES.PROOF_VIEW,
      proofStatus: PROOF_STATUSES.APPROVED,
      now: NOW,
    })

    assert.deepEqual(decision, { ok: true })
  })
})

describe('constantTimeEquals', () => {
  it('agrees with === on the cases that matter', () => {
    assert.equal(constantTimeEquals('abc', 'abc'), true)
    assert.equal(constantTimeEquals('abc', 'abd'), false)
    assert.equal(constantTimeEquals('', ''), true)
  })

  it('does not treat a prefix as equal to the longer string', () => {
    // The bug the `|| 0` guard exists for: charCodeAt past the end is NaN, and
    // NaN ^ n is 0, which would cancel the length difference already folded in.
    assert.equal(constantTimeEquals('abc', 'abcd'), false)
    assert.equal(constantTimeEquals('abcd', 'abc'), false)
  })

  it('is false for a string padded with NUL', () => {
    assert.equal(constantTimeEquals('abc', 'abc\u0000'), false)
  })
})

describe('expiryFor', () => {
  it('uses the purpose\'s TTL by default', () => {
    assert.equal(ttlHoursFor(TOKEN_PURPOSES.PROOF_DECISION), DECISION_TOKEN_TTL_HOURS)
    assert.equal(
      expiryFor({ issuedAt: NOW, purpose: TOKEN_PURPOSES.PROOF_DECISION }),
      '2026-11-09T12:00:00.000Z',
    )
  })

  it('outlives the C1 cut-off, so the token is never the thing that failed', () => {
    // 168h against a 96h cut-off. A dead link must say "cancelled and refunded,
    // here is why", not "expired", which tells the customer nothing.
    assert.ok(DECISION_TOKEN_TTL_HOURS > 96)
  })

  it('accepts an explicit TTL', () => {
    assert.equal(
      expiryFor({ issuedAt: NOW, purpose: TOKEN_PURPOSES.PROOF_VIEW, ttlHours: 1 }),
      '2026-11-02T13:00:00.000Z',
    )
  })

  it('refuses a malformed instant or a non-positive TTL', () => {
    assert.throws(
      () => expiryFor({ issuedAt: 'yesterday', purpose: TOKEN_PURPOSES.PROOF_VIEW }),
      ProofingDataError,
    )
    assert.throws(
      () => expiryFor({ issuedAt: NOW, purpose: TOKEN_PURPOSES.PROOF_VIEW, ttlHours: 0 }),
      ProofingDataError,
    )
  })
})

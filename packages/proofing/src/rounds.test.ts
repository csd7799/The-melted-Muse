/**
 * E5.7 — three rounds, then a call.
 *
 * The assertion that carries the file: a fourth request produces an *escalation*
 * and never nothing. §43.3's bound implemented as a bare refusal leaves an order
 * stalled in `proof_sent` until C1's cut-off cancels and refunds it — the exact
 * outcome the bound was meant to avoid.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  CHANGE_REQUEST_REFUSAL_CODES,
  ESCALATION_SLA_HOURS,
  MAX_CHANGE_REQUEST_CHARACTERS,
  MAX_PROOF_ROUNDS,
  buildEscalation,
  countGraphemes,
  decideChangeRequest,
  roundLabel,
  statusAfterChangeRequest,
} from './rounds.ts'
import { PROOF_STATUSES, ProofingDataError } from './types.ts'

const RAISED = '2026-11-02T12:00:00.000Z'

describe('decideChangeRequest — the ordinary loop', () => {
  it('opens a new round when the customer has rounds left', () => {
    const outcome = decideChangeRequest({
      status: PROOF_STATUSES.SENT,
      roundsUsed: 1,
      text: 'Aisha, not Ayesha',
    })

    assert.equal(outcome.kind, 'new_round')
    assert.equal(outcome.kind === 'new_round' ? outcome.nextRound : null, 3)
    assert.equal(outcome.kind === 'new_round' ? outcome.remainingAfter : null, 1)
  })

  it('numbers the first round 1, because the number is shown to the customer', () => {
    const outcome = decideChangeRequest({
      status: PROOF_STATUSES.SENT,
      roundsUsed: 0,
      text: 'move the heart up',
    })

    assert.equal(outcome.kind === 'new_round' ? outcome.nextRound : null, 2)
    assert.equal(roundLabel(1), `Proof 1 of ${MAX_PROOF_ROUNDS}`)
  })

  it('returns the trimmed text, so what was judged is what gets stored', () => {
    const outcome = decideChangeRequest({
      status: PROOF_STATUSES.SENT,
      roundsUsed: 0,
      text: '   spelling   ',
    })

    assert.equal(outcome.kind === 'new_round' ? outcome.text : null, 'spelling')
  })

  it('marks the outgoing proof as the customer\'s doing, not ours', () => {
    // `changes_requested`, never `superseded` — the difference is whether the
    // audit trail says the customer acted.
    assert.equal(statusAfterChangeRequest(), PROOF_STATUSES.CHANGES_REQUESTED)
  })
})

describe('decideChangeRequest — the bound', () => {
  it('escalates rather than refusing at the third round', () => {
    const outcome = decideChangeRequest({
      status: PROOF_STATUSES.SENT,
      roundsUsed: MAX_PROOF_ROUNDS,
      text: 'still not right',
    })

    assert.equal(outcome.kind, 'escalate')
    assert.match(outcome.kind === 'escalate' ? outcome.reason : '', /§37\.3/)
  })

  it('carries the customer\'s own words into the escalation', () => {
    const outcome = decideChangeRequest({
      status: PROOF_STATUSES.SENT,
      roundsUsed: 3,
      text: 'the accent is still missing',
    })

    assert.equal(outcome.kind === 'escalate' ? outcome.text : null, 'the accent is still missing')
  })

  it('escalates past the bound too, rather than falling through', () => {
    const outcome = decideChangeRequest({
      status: PROOF_STATUSES.SENT,
      roundsUsed: 7,
      text: 'x',
    })

    assert.equal(outcome.kind, 'escalate')
  })

  it('honours an explicit maxRounds for a festive-week override', () => {
    assert.equal(
      decideChangeRequest({
        status: PROOF_STATUSES.SENT,
        roundsUsed: 1,
        text: 'x',
        maxRounds: 1,
      }).kind,
      'escalate',
    )
  })
})

describe('decideChangeRequest — refusals', () => {
  it('refuses on a proof that is not with the customer', () => {
    const outcome = decideChangeRequest({
      status: PROOF_STATUSES.APPROVED,
      roundsUsed: 0,
      text: 'actually...',
    })

    assert.equal(
      outcome.kind === 'refuse' ? outcome.code : null,
      CHANGE_REQUEST_REFUSAL_CODES.NOT_ACTIONABLE,
    )
  })

  it('refuses an empty request rather than spending a round on it', () => {
    for (const text of ['', '   ', '\n\t']) {
      const outcome = decideChangeRequest({ status: PROOF_STATUSES.SENT, roundsUsed: 0, text })
      assert.equal(
        outcome.kind === 'refuse' ? outcome.code : null,
        CHANGE_REQUEST_REFUSAL_CODES.EMPTY,
        JSON.stringify(text),
      )
    }
  })

  it('refuses an over-long request', () => {
    const outcome = decideChangeRequest({
      status: PROOF_STATUSES.SENT,
      roundsUsed: 0,
      text: 'x'.repeat(MAX_CHANGE_REQUEST_CHARACTERS + 1),
    })

    assert.equal(
      outcome.kind === 'refuse' ? outcome.code : null,
      CHANGE_REQUEST_REFUSAL_CODES.TOO_LONG,
    )
  })

  it('accepts exactly the limit', () => {
    assert.equal(
      decideChangeRequest({
        status: PROOF_STATUSES.SENT,
        roundsUsed: 0,
        text: 'x'.repeat(MAX_CHANGE_REQUEST_CHARACTERS),
      }).kind,
      'new_round',
    )
  })

  it('measures the limit in graphemes, so Devanagari is not penalised', () => {
    // Each cluster is several code units; a code-unit limit would give a Hindi
    // customer a materially shorter message than an English one.
    const devanagari = 'अ'.repeat(MAX_CHANGE_REQUEST_CHARACTERS)

    assert.equal(countGraphemes(devanagari), MAX_CHANGE_REQUEST_CHARACTERS)
    assert.ok(devanagari.length >= MAX_CHANGE_REQUEST_CHARACTERS)
    assert.equal(
      decideChangeRequest({ status: PROOF_STATUSES.SENT, roundsUsed: 0, text: devanagari }).kind,
      'new_round',
    )
  })

  it('refuses to reason about a negative round count', () => {
    // The one direction this must not fail in: a negative count would hand the
    // customer unlimited proofs.
    assert.throws(
      () => decideChangeRequest({ status: PROOF_STATUSES.SENT, roundsUsed: -1, text: 'x' }),
      ProofingDataError,
    )
  })
})

describe('buildEscalation', () => {
  const outcome = decideChangeRequest({
    status: PROOF_STATUSES.SENT,
    roundsUsed: 3,
    text: 'still wrong',
  })

  it('produces a row with an owner-facing deadline', () => {
    assert.equal(outcome.kind, 'escalate')
    if (outcome.kind !== 'escalate') return

    const escalation = buildEscalation({
      proofId: 'prf_1',
      orderId: 'ord_1',
      outcome,
      raisedAt: RAISED,
    })

    assert.equal(escalation.roundsUsed, 3)
    assert.equal(escalation.customerText, 'still wrong')
    assert.equal(escalation.dueAt, '2026-11-03T12:00:00.000Z')
    assert.equal(ESCALATION_SLA_HOURS, 24)
  })

  it('refuses a malformed timestamp', () => {
    assert.equal(outcome.kind, 'escalate')
    if (outcome.kind !== 'escalate') return

    assert.throws(
      () => buildEscalation({ proofId: 'p', orderId: 'o', outcome, raisedAt: 'soon' }),
      ProofingDataError,
    )
  })
})

describe('roundLabel', () => {
  it('refuses to label a zero-indexed round', () => {
    // "Proof 0 of 3" in a customer's inbox is the failure this guards.
    assert.throws(() => roundLabel(0), ProofingDataError)
  })
})

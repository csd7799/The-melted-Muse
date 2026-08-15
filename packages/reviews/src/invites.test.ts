import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  DEFAULT_SETTLING_DAYS,
  INVITE_VALID_DAYS,
  SETTLING_DAYS,
  inviteEligibility,
  invitePrompt,
  isInviteUsable,
  type InviteCandidate,
} from './invites.ts'
import { INVITE_KINDS } from './types.ts'

const DELIVERED_AT = new Date('2026-07-01T10:00:00.000Z')
const NOW = new Date('2026-07-20T10:00:00.000Z')

function candidate(overrides: Partial<InviteCandidate> = {}): InviteCandidate {
  return {
    order_id: 'order_1',
    order_line_item_id: 'line_1',
    product_id: 'prod_1',
    lifecycle_state: 'delivered',
    delivered_at: DELIVERED_AT,
    capability: 'pour',
    is_gift: false,
    invite_already_issued: false,
    review_already_submitted: false,
    ...overrides,
  }
}

describe('inviteEligibility — delivered, settled, once, and never after a failure', () => {
  it('owes an invite a settling period after delivery', () => {
    const decision = inviteEligibility(candidate(), NOW)

    assert.equal(decision.owed, true)
    assert.ok(decision.owed)
    assert.equal(
      decision.eligible_at.toISOString(),
      new Date(DELIVERED_AT.getTime() + SETTLING_DAYS['pour']! * 86_400_000).toISOString(),
    )
  })

  it('waits longer for a poured product than for a printed one', () => {
    const poured = inviteEligibility(candidate({ capability: 'pour' }), NOW)
    const printed = inviteEligibility(candidate({ capability: 'print' }), NOW)

    assert.ok(poured.owed && printed.owed)
    assert.ok(poured.eligible_at.getTime() > printed.eligible_at.getTime())
  })

  it('uses the longer default when the capability is unrecorded', () => {
    const decision = inviteEligibility(candidate({ capability: null }), NOW)

    assert.ok(decision.owed)
    assert.equal(
      decision.eligible_at.getTime(),
      DELIVERED_AT.getTime() + DEFAULT_SETTLING_DAYS * 86_400_000,
    )
  })

  it('refuses while the parcel is still in transit', () => {
    const decision = inviteEligibility(
      candidate({ lifecycle_state: 'shipped', delivered_at: null }),
      NOW,
    )

    assert.equal(decision.owed, false)
    assert.ok(!decision.owed && /courier/.test(decision.reason))
  })

  it('never invites after a cancellation, a refund or a remake', () => {
    for (const state of ['cancelled', 'cancelled_no_response', 'refunded', 'remake']) {
      const decision = inviteEligibility(candidate({ lifecycle_state: state }), NOW)
      assert.equal(decision.owed, false, state)
    }
  })

  it('issues one invite per line, ever', () => {
    assert.equal(inviteEligibility(candidate({ invite_already_issued: true }), NOW).owed, false)
    assert.equal(inviteEligibility(candidate({ review_already_submitted: true }), NOW).owed, false)
  })

  it('asks a gift buyer a different question, still as a verified purchase', () => {
    const decision = inviteEligibility(candidate({ is_gift: true }), NOW)

    assert.ok(decision.owed)
    assert.equal(decision.kind, INVITE_KINDS.GIFTING)
    assert.match(invitePrompt(decision.kind), /did not keep this one/)
  })

  it('expires an invite so a link cannot be used a year later', () => {
    const decision = inviteEligibility(candidate(), NOW)

    assert.ok(decision.owed)
    assert.equal(
      decision.expires_at.getTime() - decision.eligible_at.getTime(),
      INVITE_VALID_DAYS * 86_400_000,
    )
  })

  it('reads the clock from its argument, never from the machine', () => {
    const first = inviteEligibility(candidate(), NOW)
    const second = inviteEligibility(candidate(), new Date('2027-01-01T00:00:00.000Z'))

    assert.ok(first.owed && second.owed)
    assert.equal(first.eligible_at.getTime(), second.eligible_at.getTime())
  })
})

describe('isInviteUsable', () => {
  const invite = {
    eligible_at: new Date('2026-07-08T10:00:00.000Z'),
    expires_at: new Date('2026-09-06T10:00:00.000Z'),
    consumed_at: null,
  }

  it('is unusable before the settling period ends', () => {
    assert.equal(isInviteUsable(invite, new Date('2026-07-02T10:00:00.000Z')), false)
  })

  it('is usable inside the window', () => {
    assert.equal(isInviteUsable(invite, NOW), true)
  })

  it('is unusable after expiry', () => {
    assert.equal(isInviteUsable(invite, new Date('2026-10-01T10:00:00.000Z')), false)
  })

  it('is unusable once consumed, so a link is single-use', () => {
    assert.equal(isInviteUsable({ ...invite, consumed_at: NOW }, NOW), false)
  })
})

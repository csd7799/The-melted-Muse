/**
 * §18.2 / §23.1 / §43.3 — payment recovery.
 *
 * The block that matters most is **D15**. WhatsApp is deferred out of Phase 1,
 * so a launch caller passes `has_whatsapp: false` and the schedule must come back
 * email-only — without the policy constant being edited, because reversing D15
 * should be a change to one caller and not an archaeology exercise across a
 * package. The test below is what makes that reversal safe to attempt.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  DEFAULT_RECOVERY_POLICY,
  RECOVERY_CHANNELS,
  checkRecoveryLink,
  planRecovery,
  type RecoveryPolicy,
  type RecoveryReachability,
} from './recovery.ts'
import { CheckoutDataError } from './types.ts'

const FAILED_AT = new Date('2026-10-18T09:00:00.000Z')
const HOUR = 3_600_000

/** Reachable everywhere. Not the launch posture — see the D15 block. */
const FULLY_REACHABLE: RecoveryReachability = {
  transactional_consent: true,
  has_email: true,
  has_whatsapp: true,
}

/** D15: email is the sole automated channel at launch. */
const LAUNCH_REACHABLE: RecoveryReachability = { ...FULLY_REACHABLE, has_whatsapp: false }

function plan(reachability: RecoveryReachability, policy?: RecoveryPolicy) {
  return planRecovery(
    policy === undefined
      ? { failed_at: FAILED_AT, reachability }
      : { failed_at: FAILED_AT, reachability, policy },
  )
}

describe('D15 — email is the sole automated channel at launch', () => {
  it('schedules email only when WhatsApp is unreachable', () => {
    const { attempts } = plan(LAUNCH_REACHABLE)

    assert.ok(attempts.length > 0)
    assert.ok(
      attempts.every((attempt) => attempt.channel === RECOVERY_CHANNELS.EMAIL),
      'D15 defers the Cloud API send; a WhatsApp attempt here dead-letters in the dispatcher',
    )
  })

  it('keeps WhatsApp in the default policy, so reversing D15 is one caller and not a rewrite', () => {
    assert.ok(
      DEFAULT_RECOVERY_POLICY.first_attempt_channels.includes(RECOVERY_CHANNELS.WHATSAPP),
      'the channel outage belongs in reachability, not in a policy constant that needs un-editing',
    )
    assert.ok(
      plan(FULLY_REACHABLE).attempts.some(
        (attempt) => attempt.channel === RECOVERY_CHANNELS.WHATSAPP,
      ),
    )
  })
})

describe('the schedule', () => {
  it('sends the first attempt immediately, then spreads the rest', () => {
    const { attempts } = plan(LAUNCH_REACHABLE)
    const sendTimes = attempts.map((attempt) => attempt.send_at.getTime() - FAILED_AT.getTime())

    assert.deepEqual(sendTimes, [0, 6 * HOUR, 24 * HOUR])
  })

  it('numbers attempts from one, for the §23.2 frequency cap in notification_log', () => {
    assert.deepEqual(
      plan(LAUNCH_REACHABLE).attempts.map((attempt) => attempt.attempt),
      [1, 2, 3],
    )
  })

  it('repeats on email only — the first attempt is the one that uses both channels', () => {
    const { attempts } = plan(FULLY_REACHABLE)
    const whatsapp = attempts.filter((attempt) => attempt.channel === RECOVERY_CHANNELS.WHATSAPP)

    assert.equal(whatsapp.length, 1, 'repeating on WhatsApp is what costs the quality rating')
    assert.equal(whatsapp[0]?.attempt, 1)
  })

  it('stops at three — a fourth is nagging, not a nudge', () => {
    assert.equal(DEFAULT_RECOVERY_POLICY.attempt_offsets_hours.length, 3)
  })

  it('expires the link at the configured lifetime', () => {
    const { link_expires_at } = plan(LAUNCH_REACHABLE)
    assert.equal(link_expires_at.getTime() - FAILED_AT.getTime(), 72 * HOUR)
  })
})

describe('nobody to tell is not an error', () => {
  it('sends nothing without transactional consent (§30.3), but still dates the link', () => {
    const { attempts, link_expires_at } = plan({ ...LAUNCH_REACHABLE, transactional_consent: false })

    assert.deepEqual([...attempts], [])
    assert.equal(link_expires_at.getTime() - FAILED_AT.getTime(), 72 * HOUR)
  })

  it('sends nothing when there is no reachable channel at all', () => {
    assert.deepEqual(
      [...plan({ transactional_consent: true, has_email: false, has_whatsapp: false }).attempts],
      [],
      'a guest checkout that failed before the contact step still releases stock; it just has nobody to tell',
    )
  })

  it('drops an attempt scheduled past the link it would point at', () => {
    const { attempts } = plan(LAUNCH_REACHABLE, {
      attempt_offsets_hours: [0, 100],
      first_attempt_channels: [RECOVERY_CHANNELS.EMAIL],
      link_lifetime_hours: 72,
    })

    assert.equal(attempts.length, 1, 'a link that 410s on arrival is worse than no message')
  })
})

describe('a misconfigured policy stops the request', () => {
  it('refuses an empty schedule', () => {
    assert.throws(
      () =>
        plan(LAUNCH_REACHABLE, {
          attempt_offsets_hours: [],
          first_attempt_channels: [RECOVERY_CHANNELS.EMAIL],
          link_lifetime_hours: 72,
        }),
      CheckoutDataError,
    )
  })

  it('refuses offsets that do not strictly increase — one message received twice', () => {
    assert.throws(
      () =>
        plan(LAUNCH_REACHABLE, {
          attempt_offsets_hours: [0, 6, 6],
          first_attempt_channels: [RECOVERY_CHANNELS.EMAIL],
          link_lifetime_hours: 72,
        }),
      CheckoutDataError,
    )
  })

  it('refuses a link lifetime of zero', () => {
    assert.throws(
      () =>
        plan(LAUNCH_REACHABLE, {
          attempt_offsets_hours: [0],
          first_attempt_channels: [RECOVERY_CHANNELS.EMAIL],
          link_lifetime_hours: 0,
        }),
      CheckoutDataError,
    )
  })
})

describe('checkRecoveryLink', () => {
  const expires_at = new Date(FAILED_AT.getTime() + 72 * HOUR)

  it('is usable before expiry', () => {
    assert.deepEqual(
      checkRecoveryLink({ expires_at, consumed_at: null, now: FAILED_AT }),
      { usable: true },
    )
  })

  it('is expired at the stroke of expiry', () => {
    assert.deepEqual(checkRecoveryLink({ expires_at, consumed_at: null, now: expires_at }), {
      usable: false,
      reason: 'expired',
    })
  })

  it('reports "consumed" before "expired", because the customer needs different words', () => {
    const afterExpiry = new Date(expires_at.getTime() + HOUR)

    assert.deepEqual(
      checkRecoveryLink({ expires_at, consumed_at: FAILED_AT, now: afterExpiry }),
      { usable: false, reason: 'consumed' },
      '"you have already completed this order" is not "this link has expired"',
    )
  })
})

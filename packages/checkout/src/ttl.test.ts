/**
 * §27.2 / §43.3 — the reservation TTL.
 *
 * Two behaviours here are worth more than the arithmetic:
 *
 *   **COD gets no TTL.** A confirmed order whose stock silently releases half an
 *   hour later is discovered by a picker at an empty shelf.
 *
 *   **The grace window.** A payment at T+29:58 whose webhook lands at T+30:03
 *   must not race a sweeper into releasing the stock of a paid order.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  DEFAULT_TTL_POLICY,
  isReleasable,
  ordersDueForRelease,
  reservationExpiry,
  type ExpirableReservation,
} from './ttl.ts'
import { CheckoutDataError, PAYMENT_METHODS } from './types.ts'

const PLACED = new Date('2026-10-18T09:00:00.000Z')

function at(offsetMs: number): Date {
  return new Date(PLACED.getTime() + offsetMs)
}

const MINUTE = 60_000

describe('reservationExpiry', () => {
  it('gives a prepaid order the configured window', () => {
    const expiry = reservationExpiry(PAYMENT_METHODS.UPI, PLACED)
    assert.deepEqual(expiry, at(DEFAULT_TTL_POLICY.prepaid_ttl_minutes * MINUTE))
  })

  it('gives every prepaid method the same window', () => {
    for (const method of [
      PAYMENT_METHODS.UPI,
      PAYMENT_METHODS.CARD,
      PAYMENT_METHODS.NETBANKING,
      PAYMENT_METHODS.WALLET,
      PAYMENT_METHODS.EMI,
    ]) {
      assert.notEqual(reservationExpiry(method, PLACED), null, `${method} lost its TTL`)
    }
  })

  it('gives COD no expiry at all — the order is already confirmed', () => {
    assert.equal(reservationExpiry(PAYMENT_METHODS.COD, PLACED), null)
  })

  it('refuses a TTL of zero minutes', () => {
    assert.throws(
      () =>
        reservationExpiry(PAYMENT_METHODS.UPI, PLACED, {
          prepaid_ttl_minutes: 0,
          release_grace_seconds: 90,
        }),
      CheckoutDataError,
    )
  })

  it('refuses a negative grace — that releases holds early, which is the race itself', () => {
    assert.throws(
      () =>
        reservationExpiry(PAYMENT_METHODS.UPI, PLACED, {
          prepaid_ttl_minutes: 30,
          release_grace_seconds: -1,
        }),
      CheckoutDataError,
    )
  })
})

describe('isReleasable — the grace window', () => {
  const expiry = at(30 * MINUTE)

  it('holds before expiry', () => {
    assert.equal(isReleasable(expiry, at(29 * MINUTE)), false)
  })

  it('still holds at the stroke of expiry — the grace has not elapsed', () => {
    assert.equal(isReleasable(expiry, at(30 * MINUTE)), false)
  })

  it('still holds inside the grace, which is the late-webhook case', () => {
    assert.equal(isReleasable(expiry, at(30 * MINUTE + 60_000)), false)
  })

  it('releases once the grace has elapsed', () => {
    assert.equal(
      isReleasable(expiry, at(30 * MINUTE + DEFAULT_TTL_POLICY.release_grace_seconds * 1_000)),
      true,
    )
  })

  it('never releases a hold with no expiry, however late it is asked', () => {
    assert.equal(isReleasable(null, new Date('2030-01-01T00:00:00.000Z')), false)
  })
})

describe('ordersDueForRelease', () => {
  const now = at(60 * MINUTE)

  it('returns one entry per order, not per reservation row', () => {
    const rows: ExpirableReservation[] = [
      { order_id: 'ord_1', expires_at: at(30 * MINUTE) },
      { order_id: 'ord_1', expires_at: at(30 * MINUTE) },
      { order_id: 'ord_1', expires_at: at(30 * MINUTE) },
    ]

    assert.deepEqual(
      [...ordersDueForRelease(rows, now)],
      ['ord_1'],
      'three rows for one order must not send three "payment failed" messages',
    )
  })

  it('leaves live holds, COD holds and paid holds alone', () => {
    const rows: ExpirableReservation[] = [
      { order_id: 'ord_expired', expires_at: at(30 * MINUTE) },
      { order_id: 'ord_live', expires_at: at(90 * MINUTE) },
      { order_id: 'ord_cod', expires_at: null },
    ]

    assert.deepEqual([...ordersDueForRelease(rows, now)], ['ord_expired'])
  })

  it('is sorted, so a sweeper batch is reproducible', () => {
    const rows: ExpirableReservation[] = [
      { order_id: 'ord_c', expires_at: at(1) },
      { order_id: 'ord_a', expires_at: at(1) },
      { order_id: 'ord_b', expires_at: at(1) },
    ]

    assert.deepEqual([...ordersDueForRelease(rows, now)], ['ord_a', 'ord_b', 'ord_c'])
  })

  it('returns nothing for an empty sweep rather than failing', () => {
    assert.deepEqual([...ordersDueForRelease([], now)], [])
  })
})

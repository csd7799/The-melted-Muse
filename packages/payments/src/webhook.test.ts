/**
 * §11.1 / §27.2 / §43.4 — webhook classification.
 *
 * The block worth reading first is the dedupe key. `payment.captured` and
 * `order.paid` are two events with two event ids describing **one payment**, and
 * both mean "confirmed". Keyed on the event id, the second is a fresh request
 * that tries to confirm an already-confirmed order — so a perfectly normal
 * payment logs an illegal-transition error on every single order. Keyed on the
 * Razorpay order, it collapses correctly.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  RAZORPAY_EVENTS,
  WEBHOOK_OUTCOMES,
  WebhookPayloadError,
  checkAmount,
  classifyWebhook,
  type RazorpayWebhookBody,
} from './webhook.ts'

function paymentBody(event: string, overrides: Record<string, unknown> = {}): RazorpayWebhookBody {
  return {
    event,
    payload: {
      payment: {
        entity: {
          id: 'pay_1',
          order_id: 'order_1',
          amount: 129_900,
          currency: 'INR',
          method: 'upi',
          ...overrides,
        },
      },
    },
  }
}

describe('what an event means', () => {
  it('treats payment.captured as confirmation', () => {
    const result = classifyWebhook({
      body: paymentBody(RAZORPAY_EVENTS.PAYMENT_CAPTURED),
      event_id: 'evt_1',
    })

    assert.equal(result.outcome, WEBHOOK_OUTCOMES.PAYMENT_CONFIRMED)
    assert.equal(result.razorpay_order_id, 'order_1')
    assert.equal(result.razorpay_payment_id, 'pay_1')
    assert.equal(result.amount_minor, 129_900)
  })

  it('does NOT treat payment.authorized as confirmation — a hold is not money', () => {
    const result = classifyWebhook({
      body: paymentBody('payment.authorized'),
      event_id: 'evt_1',
    })

    assert.equal(
      result.outcome,
      WEBHOOK_OUTCOMES.IGNORED,
      'shipping against an authorisation ships against a hold that can still fail to capture',
    )
  })

  it('treats payment.failed as failure and carries the reason', () => {
    const result = classifyWebhook({
      body: paymentBody(RAZORPAY_EVENTS.PAYMENT_FAILED, {
        error_code: 'BAD_REQUEST_ERROR',
        error_description: 'Payment was not completed on time',
      }),
      event_id: 'evt_2',
    })

    assert.equal(result.outcome, WEBHOOK_OUTCOMES.PAYMENT_FAILED)
    assert.equal(result.failure_reason, 'Payment was not completed on time')
  })

  it('falls back to the error code when there is no description', () => {
    const result = classifyWebhook({
      body: paymentBody(RAZORPAY_EVENTS.PAYMENT_FAILED, {
        error_code: 'GATEWAY_ERROR',
        error_description: null,
      }),
      event_id: 'evt_2',
    })

    assert.equal(result.failure_reason, 'GATEWAY_ERROR')
  })

  it('recognises refunds in both directions', () => {
    const refundBody = (event: string): RazorpayWebhookBody => ({
      event,
      payload: {
        refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1', amount: 50_000, currency: 'INR' } },
      },
    })

    assert.equal(
      classifyWebhook({ body: refundBody(RAZORPAY_EVENTS.REFUND_PROCESSED), event_id: 'e' }).outcome,
      WEBHOOK_OUTCOMES.REFUND_PROCESSED,
    )
    assert.equal(
      classifyWebhook({ body: refundBody(RAZORPAY_EVENTS.REFUND_FAILED), event_id: 'e' }).outcome,
      WEBHOOK_OUTCOMES.REFUND_FAILED,
    )
  })

  it('ignores an event nobody asked for, rather than failing on it', () => {
    const result = classifyWebhook({
      body: { event: 'payment.downtime.started' },
      event_id: 'evt_3',
    })

    assert.equal(result.outcome, WEBHOOK_OUTCOMES.IGNORED)
    assert.equal(result.dedupe_key, 'event:evt_3', 'still deduplicated, still logged')
  })

  it('refuses a body that is not a webhook at all', () => {
    assert.throws(
      () => classifyWebhook({ body: {} as RazorpayWebhookBody, event_id: 'evt_4' }),
      WebhookPayloadError,
    )
  })
})

describe('the dedupe key', () => {
  it('collapses payment.captured and order.paid onto one key', () => {
    const captured = classifyWebhook({
      body: paymentBody(RAZORPAY_EVENTS.PAYMENT_CAPTURED),
      event_id: 'evt_captured',
    })
    const orderPaid = classifyWebhook({
      body: {
        event: RAZORPAY_EVENTS.ORDER_PAID,
        payload: {
          order: { entity: { id: 'order_1', amount: 129_900, currency: 'INR', receipt: 'ord_1' } },
        },
      },
      event_id: 'evt_order_paid',
    })

    assert.equal(captured.outcome, orderPaid.outcome)
    assert.equal(
      captured.dedupe_key,
      orderPaid.dedupe_key,
      'two event ids, one payment — keyed apart, the second confirmation logs an illegal transition',
    )
    assert.equal(captured.dedupe_key, 'payment_confirmed:order_1')
  })

  it('does not collapse two different orders', () => {
    const a = classifyWebhook({
      body: paymentBody(RAZORPAY_EVENTS.PAYMENT_CAPTURED, { order_id: 'order_a' }),
      event_id: 'evt_a',
    })
    const b = classifyWebhook({
      body: paymentBody(RAZORPAY_EVENTS.PAYMENT_CAPTURED, { order_id: 'order_b' }),
      event_id: 'evt_b',
    })

    assert.notEqual(a.dedupe_key, b.dedupe_key)
  })

  it('keys refunds on the refund, so two refunds on one payment stay separate', () => {
    const refund = (id: string): RazorpayWebhookBody => ({
      event: RAZORPAY_EVENTS.REFUND_PROCESSED,
      payload: { refund: { entity: { id, payment_id: 'pay_1', amount: 1_000, currency: 'INR' } } },
    })

    assert.notEqual(
      classifyWebhook({ body: refund('rfnd_1'), event_id: 'e1' }).dedupe_key,
      classifyWebhook({ body: refund('rfnd_2'), event_id: 'e2' }).dedupe_key,
      'two refunds against one payment are two separate obligations',
    )
  })

  it('falls back to the event id when the payload carries no identity', () => {
    const result = classifyWebhook({
      body: { event: RAZORPAY_EVENTS.PAYMENT_CAPTURED },
      event_id: 'evt_lonely',
    })

    assert.equal(result.dedupe_key, 'event:evt_lonely')
  })

  it('refuses a webhook with no event id — a redelivery could not be told from a new event', () => {
    assert.throws(
      () => classifyWebhook({ body: paymentBody(RAZORPAY_EVENTS.PAYMENT_CAPTURED), event_id: '' }),
      WebhookPayloadError,
    )
  })
})

describe('amount reconciliation — what a verified signature does not tell you', () => {
  it('passes when the paid amount is the amount owed', () => {
    assert.deepEqual(
      checkAmount({ expected_minor: 129_900, received_minor: 129_900, received_currency: 'INR' }),
      { ok: true },
    )
  })

  it('catches a short payment — the cart changed after the session was created', () => {
    const result = checkAmount({
      expected_minor: 259_800,
      received_minor: 129_900,
      received_currency: 'INR',
    })

    assert.equal(result.ok, false)
    assert.equal(!result.ok && result.reason, 'amount_mismatch')
  })

  it('catches an overpayment too — an unexplained surplus is still a discrepancy', () => {
    const result = checkAmount({
      expected_minor: 129_900,
      received_minor: 259_800,
      received_currency: 'INR',
    })
    assert.equal(!result.ok && result.reason, 'amount_mismatch')
  })

  it('has no tolerance — one paisa is a mismatch', () => {
    const result = checkAmount({
      expected_minor: 129_900,
      received_minor: 129_899,
      received_currency: 'INR',
    })

    assert.equal(
      !result.ok && result.reason,
      'amount_mismatch',
      'a tolerance here is a rounding budget for exactly the bug it is meant to find',
    )
  })

  it('refuses a currency that is not INR', () => {
    const result = checkAmount({
      expected_minor: 129_900,
      received_minor: 129_900,
      received_currency: 'EUR',
    })
    assert.equal(!result.ok && result.reason, 'currency_mismatch')
  })

  it('refuses a missing or fractional amount rather than coercing it', () => {
    assert.equal(
      !checkAmount({ expected_minor: 1, received_minor: null, received_currency: 'INR' }).ok,
      true,
    )
    assert.equal(
      !checkAmount({ expected_minor: 1, received_minor: 1.5, received_currency: 'INR' }).ok,
      true,
    )
  })
})

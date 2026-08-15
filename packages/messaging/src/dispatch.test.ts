import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  CAP_MAX_MESSAGES,
  DUPLICATE_WINDOW_HOURS,
  SUPPRESSION_REASONS,
  consentTypeFor,
  decideDispatch,
  type DispatchRequest,
} from './dispatch.ts'
import {
  CHANNELS,
  CONSENT_TYPES,
  DELIVERY_STATES,
  MESSAGE_EVENTS,
  type ConsentRecord,
  type DeliveryState,
  type MessageEvent,
  type NotificationLogEntry,
} from './types.ts'

const NOW = new Date('2026-08-08T10:00:00.000Z')
const RECIPIENT = 'hash_recipient'

const PROOF_VARIABLES = {
  proof_url: 'https://themeltedmuse.in/proofs/abc',
  respond_by: '2026-08-11',
  order_number: 'TMM-1042',
}

function logEntry(
  event: MessageEvent,
  state: DeliveryState,
  at: string,
  overrides: Partial<NotificationLogEntry> = {},
): NotificationLogEntry {
  return {
    id: `log_${event}_${at}`,
    event,
    channel: CHANNELS.EMAIL,
    template_id: `email.${event}.v1`,
    recipient_hash: RECIPIENT,
    state,
    provider_message_id: 'prov_1',
    attempts: 1,
    suppression_reason: null,
    occurred_at: new Date(at),
    ...overrides,
  }
}

function request(overrides: Partial<DispatchRequest> = {}): DispatchRequest {
  return {
    event: MESSAGE_EVENTS.PROOF_READY,
    channel: CHANNELS.EMAIL,
    entity_id: 'line_1',
    recipient_hash: RECIPIENT,
    consents: [],
    recent: [],
    variables: PROOF_VARIABLES,
    now: NOW,
    ...overrides,
  }
}

describe('the proof email sends without an opt-in, because it is not marketing', () => {
  it('sends with no consent records at all', () => {
    const decision = decideDispatch(request())

    assert.equal(decision.send, true)
    assert.ok(decision.send)
    assert.equal(decision.template.id, 'email.proof_ready.v1')
  })
})

describe('D15 — a WhatsApp send is refused at the policy layer', () => {
  it('refuses, and does not treat it as a delivery failure', () => {
    const decision = decideDispatch(request({ channel: CHANNELS.WHATSAPP }))

    assert.equal(decision.send, false)
    assert.ok(!decision.send)
    assert.equal(decision.reason, SUPPRESSION_REASONS.CHANNEL_DISABLED)
    assert.match(decision.explanation, /D15/)
    assert.equal(decision.escalate, false, 'a disabled channel is a routing bug, not a bounce')
  })
})

describe('hard suppression outranks everything, including the proof', () => {
  it('refuses to mail an address that hard-bounced', () => {
    const decision = decideDispatch(
      request({ recent: [logEntry(MESSAGE_EVENTS.ORDER_CONFIRMED, DELIVERY_STATES.BOUNCED, '2026-08-01T10:00:00.000Z')] }),
    )

    assert.ok(!decision.send)
    assert.equal(decision.reason, SUPPRESSION_REASONS.HARD_BOUNCE)
  })

  it('escalates an undeliverable proof to a human — roadmap R14', () => {
    const decision = decideDispatch(
      request({ recent: [logEntry(MESSAGE_EVENTS.PROOF_READY, DELIVERY_STATES.COMPLAINED, '2026-08-01T10:00:00.000Z')] }),
    )

    assert.ok(!decision.send)
    assert.equal(decision.escalate, true)
  })

  it('does not escalate a skippable message to the same dead address', () => {
    const decision = decideDispatch(
      request({
        event: MESSAGE_EVENTS.REVIEW_INVITE,
        variables: { review_url: 'https://x', product_title: 'Candle' },
        recent: [logEntry(MESSAGE_EVENTS.ORDER_DELIVERED, DELIVERY_STATES.BOUNCED, '2026-08-01T10:00:00.000Z')],
      }),
    )

    assert.ok(!decision.send)
    assert.equal(decision.escalate, false)
  })

  it('ignores a bounce recorded against a different recipient', () => {
    const decision = decideDispatch(
      request({
        recent: [
          logEntry(MESSAGE_EVENTS.ORDER_CONFIRMED, DELIVERY_STATES.BOUNCED, '2026-08-01T10:00:00.000Z', {
            recipient_hash: 'someone_else',
          }),
        ],
      }),
    )

    assert.equal(decision.send, true)
  })
})

describe('duplicate suppression — webhook replay is normal (I4)', () => {
  it('refuses a second identical send inside the window', () => {
    const decision = decideDispatch(
      request({ recent: [logEntry(MESSAGE_EVENTS.PROOF_READY, DELIVERY_STATES.DELIVERED, '2026-08-08T09:00:00.000Z')] }),
    )

    assert.ok(!decision.send)
    assert.equal(decision.reason, SUPPRESSION_REASONS.DUPLICATE)
  })

  it('allows the send again once the window has passed', () => {
    const longAgo = new Date(NOW.getTime() - (DUPLICATE_WINDOW_HOURS + 1) * 3_600_000).toISOString()
    const decision = decideDispatch(
      request({ recent: [logEntry(MESSAGE_EVENTS.PROOF_READY, DELIVERY_STATES.DELIVERED, longAgo)] }),
    )

    assert.equal(decision.send, true)
  })

  it('does not count a previous suppression or failure as a send', () => {
    for (const state of [DELIVERY_STATES.SUPPRESSED, DELIVERY_STATES.FAILED] as const) {
      const decision = decideDispatch(
        request({ recent: [logEntry(MESSAGE_EVENTS.PROOF_READY, state, '2026-08-08T09:00:00.000Z')] }),
      )
      assert.equal(decision.send, true, state)
    }
  })

  it('does not confuse the two proof chases with each other', () => {
    const decision = decideDispatch(
      request({
        event: MESSAGE_EVENTS.PROOF_CHASE_SECOND,
        variables: { proof_url: 'https://x', cancel_at: '2026-08-12', order_number: 'TMM-1042' },
        recent: [logEntry(MESSAGE_EVENTS.PROOF_CHASE_FIRST, DELIVERY_STATES.DELIVERED, '2026-08-07T10:00:00.000Z')],
      }),
    )

    assert.equal(decision.send, true)
  })
})

describe('§23.2 frequency cap — central, and never applied to the proof loop', () => {
  const cappedSends = Array.from({ length: CAP_MAX_MESSAGES }, (_, index) =>
    logEntry(MESSAGE_EVENTS.LOW_STOCK, DELIVERY_STATES.SENT, `2026-08-0${String(index + 2)}T10:00:00.000Z`),
  )

  it('suppresses a capped message once the window is full', () => {
    const decision = decideDispatch(
      request({
        event: MESSAGE_EVENTS.LOW_STOCK,
        variables: { variant_count: 3, lines: ['a'] },
        recent: cappedSends,
      }),
    )

    assert.ok(!decision.send)
    assert.equal(decision.reason, SUPPRESSION_REASONS.FREQUENCY_CAP)
    assert.match(decision.explanation, /not three/)
  })

  it('never suppresses a cap-exempt message, however full the window', () => {
    const decision = decideDispatch(request({ recent: cappedSends }))
    assert.equal(decision.send, true)
  })

  it('does not let cap-exempt sends fill the cap for capped ones', () => {
    const proofs = [
      logEntry(MESSAGE_EVENTS.PROOF_READY, DELIVERY_STATES.DELIVERED, '2026-08-02T10:00:00.000Z'),
      logEntry(MESSAGE_EVENTS.PROOF_CHASE_FIRST, DELIVERY_STATES.DELIVERED, '2026-08-03T10:00:00.000Z'),
      logEntry(MESSAGE_EVENTS.ORDER_SHIPPED, DELIVERY_STATES.DELIVERED, '2026-08-04T10:00:00.000Z'),
    ]

    const decision = decideDispatch(
      request({
        event: MESSAGE_EVENTS.LOW_STOCK,
        variables: { variant_count: 3, lines: ['a'] },
        recent: proofs,
      }),
    )

    assert.equal(decision.send, true)
  })

  it('caps the review invite, which is transactional and entirely skippable', () => {
    const decision = decideDispatch(
      request({
        event: MESSAGE_EVENTS.REVIEW_INVITE,
        variables: { review_url: 'https://x', product_title: 'Candle' },
        recent: cappedSends,
      }),
    )

    assert.ok(!decision.send)
    assert.equal(decision.reason, SUPPRESSION_REASONS.FREQUENCY_CAP)
  })

  it('exempts the proof-queue alert, because the second day is when it matters', () => {
    const decision = decideDispatch(
      request({
        event: MESSAGE_EVENTS.PROOF_QUEUE_AGEING,
        variables: { oldest_hours: 40, pending_count: 9 },
        recent: cappedSends,
      }),
    )

    assert.equal(decision.send, true)
  })
})

describe('renderability is checked before the provider is called', () => {
  it('refuses rather than sending "Hello {{name}}", and reports every gap at once', () => {
    const decision = decideDispatch(request({ variables: { order_number: 'TMM-1042' } }))

    assert.ok(!decision.send)
    assert.equal(decision.reason, SUPPRESSION_REASONS.MISSING_VARIABLES)
    assert.match(decision.explanation, /proof_url/)
    assert.match(decision.explanation, /respond_by/)
  })

  it('treats an empty string as missing', () => {
    const decision = decideDispatch(request({ variables: { ...PROOF_VARIABLES, proof_url: '' } }))
    assert.ok(!decision.send)
  })

  it('escalates a proof that cannot be rendered, because the order stalls either way', () => {
    const decision = decideDispatch(request({ variables: {} }))
    assert.ok(!decision.send)
    assert.equal(decision.escalate, true)
  })
})

describe('consent is checked for marketing, per channel', () => {
  it('maps each channel to its own consent type', () => {
    assert.equal(consentTypeFor(CHANNELS.EMAIL), CONSENT_TYPES.MARKETING_EMAIL)
    assert.equal(consentTypeFor(CHANNELS.WHATSAPP), CONSENT_TYPES.WHATSAPP_MARKETING)
  })

  it('is not consulted for a transactional message', () => {
    const withdrawn: ConsentRecord[] = [
      {
        id: 'c1',
        customer_id: 'cust_1',
        subject_hash: RECIPIENT,
        type: CONSENT_TYPES.MARKETING_EMAIL,
        granted: false,
        source: 'unsubscribe_link',
        policy_version: '2026-07-01',
        occurred_at: new Date('2026-07-01T00:00:00.000Z'),
      },
    ]

    assert.equal(decideDispatch(request({ consents: withdrawn })).send, true)
  })
})

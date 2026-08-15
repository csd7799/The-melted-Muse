import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  SHIPROCKET_STATUS_MAP,
  applyTrackingEvent,
  isTerminal,
  mapProviderStatus,
  reduceTrackingFeed,
} from './tracking.ts'
import { SHIPMENT_STATES, type ShipmentState, type TrackingEvent } from './types.ts'

function event(
  state: ShipmentState,
  at: string,
  overrides: Partial<TrackingEvent> = {},
): TrackingEvent {
  return {
    provider_event_id: `evt_${state}_${at}`,
    awb: 'AWB123',
    state,
    provider_status: state,
    location: 'Pune',
    reason: null,
    occurred_at: new Date(at),
    ...overrides,
  }
}

describe('mapProviderStatus — an unknown code is not a state', () => {
  it('maps the documented codes', () => {
    assert.equal(mapProviderStatus('7'), SHIPMENT_STATES.DELIVERED)
    assert.equal(mapProviderStatus('19'), SHIPMENT_STATES.OUT_FOR_DELIVERY)
    assert.equal(mapProviderStatus('38'), SHIPMENT_STATES.PICKED_UP)
  })

  it('returns null for a code this build does not know', () => {
    assert.equal(mapProviderStatus('999'), null)
    assert.equal(mapProviderStatus(''), null)
  })

  it('maps every code to a real shipment state', () => {
    const states = new Set(Object.values(SHIPMENT_STATES) as string[])
    for (const [code, state] of Object.entries(SHIPROCKET_STATUS_MAP)) {
      assert.ok(states.has(state), `${code} maps to an unknown state`)
    }
  })
})

describe('applyTrackingEvent — monotonic, because webhooks arrive out of order', () => {
  it('advances on a forward update', () => {
    const applied = applyTrackingEvent(
      SHIPMENT_STATES.IN_TRANSIT,
      event(SHIPMENT_STATES.OUT_FOR_DELIVERY, '2026-08-05T10:00:00.000Z'),
    )

    assert.equal(applied.state, SHIPMENT_STATES.OUT_FOR_DELIVERY)
    assert.equal(applied.changed, true)
  })

  it('refuses to un-deliver a delivered shipment', () => {
    const applied = applyTrackingEvent(
      SHIPMENT_STATES.DELIVERED,
      event(SHIPMENT_STATES.IN_TRANSIT, '2026-08-04T10:00:00.000Z'),
    )

    assert.equal(applied.state, SHIPMENT_STATES.DELIVERED)
    assert.equal(applied.changed, false)
    assert.match(applied.ignored_reason ?? '', /re-open a closed order/)
  })

  it('treats a repeated event as no change', () => {
    const applied = applyTrackingEvent(
      SHIPMENT_STATES.IN_TRANSIT,
      event(SHIPMENT_STATES.IN_TRANSIT, '2026-08-04T10:00:00.000Z'),
    )

    assert.equal(applied.changed, false)
    assert.equal(applied.ignored_reason, null)
  })

  it('names the lifecycle event a pickup owes, and writes nothing', () => {
    const applied = applyTrackingEvent(
      SHIPMENT_STATES.AWAITING_PICKUP,
      event(SHIPMENT_STATES.PICKED_UP, '2026-08-03T10:00:00.000Z'),
    )

    assert.equal(applied.lifecycle_event, 'mark_shipped')
  })

  it('names mark_delivered on delivery', () => {
    const applied = applyTrackingEvent(
      SHIPMENT_STATES.OUT_FOR_DELIVERY,
      event(SHIPMENT_STATES.DELIVERED, '2026-08-06T10:00:00.000Z'),
    )

    assert.equal(applied.lifecycle_event, 'mark_delivered')
  })

  it('owes no lifecycle event for an intermediate transit update', () => {
    const applied = applyTrackingEvent(
      SHIPMENT_STATES.PICKED_UP,
      event(SHIPMENT_STATES.IN_TRANSIT, '2026-08-04T10:00:00.000Z'),
    )

    assert.equal(applied.lifecycle_event, null)
  })

  it('raises the exception queue on a failed delivery attempt (§36.1)', () => {
    const applied = applyTrackingEvent(
      SHIPMENT_STATES.OUT_FOR_DELIVERY,
      event(SHIPMENT_STATES.UNDELIVERED, '2026-08-06T10:00:00.000Z', {
        reason: 'Recipient not available',
      }),
    )

    assert.equal(applied.needs_attention, true)
  })

  it('keeps raising attention while a shipment stays undelivered', () => {
    const applied = applyTrackingEvent(
      SHIPMENT_STATES.UNDELIVERED,
      event(SHIPMENT_STATES.UNDELIVERED, '2026-08-07T10:00:00.000Z'),
    )

    assert.equal(applied.needs_attention, true)
  })

  it('allows a return after a failed attempt — equal rank is an update, not a regression', () => {
    const applied = applyTrackingEvent(
      SHIPMENT_STATES.UNDELIVERED,
      event(SHIPMENT_STATES.RETURNED_TO_ORIGIN, '2026-08-08T10:00:00.000Z'),
    )

    assert.equal(applied.state, SHIPMENT_STATES.RETURNED_TO_ORIGIN)
    assert.equal(applied.changed, true)
  })
})

describe('reduceTrackingFeed — any arrival order, one answer', () => {
  const feed = [
    event(SHIPMENT_STATES.DELIVERED, '2026-08-06T10:00:00.000Z'),
    event(SHIPMENT_STATES.AWAITING_PICKUP, '2026-08-02T10:00:00.000Z'),
    event(SHIPMENT_STATES.PICKED_UP, '2026-08-03T10:00:00.000Z'),
    event(SHIPMENT_STATES.IN_TRANSIT, '2026-08-04T10:00:00.000Z'),
  ]

  it('lands on delivered whatever order the webhooks arrived in', () => {
    assert.equal(
      reduceTrackingFeed(SHIPMENT_STATES.AWAITING_PICKUP, feed).state,
      SHIPMENT_STATES.DELIVERED,
    )
    assert.equal(
      reduceTrackingFeed(SHIPMENT_STATES.AWAITING_PICKUP, [...feed].reverse()).state,
      SHIPMENT_STATES.DELIVERED,
    )
  })

  it('owes the furthest lifecycle event, not the first one it saw', () => {
    assert.equal(
      reduceTrackingFeed(SHIPMENT_STATES.AWAITING_PICKUP, feed).lifecycle_event,
      'mark_delivered',
    )
  })

  it('changes nothing for an empty feed', () => {
    const applied = reduceTrackingFeed(SHIPMENT_STATES.IN_TRANSIT, [])

    assert.equal(applied.state, SHIPMENT_STATES.IN_TRANSIT)
    assert.equal(applied.changed, false)
  })

  it('remembers that attention was needed even after the shipment moved on', () => {
    const applied = reduceTrackingFeed(SHIPMENT_STATES.OUT_FOR_DELIVERY, [
      event(SHIPMENT_STATES.UNDELIVERED, '2026-08-06T10:00:00.000Z'),
      event(SHIPMENT_STATES.DELIVERED, '2026-08-07T10:00:00.000Z'),
    ])

    assert.equal(applied.state, SHIPMENT_STATES.DELIVERED)
    assert.equal(applied.needs_attention, true)
  })
})

describe('isTerminal', () => {
  it('names the four states no further update can follow', () => {
    for (const state of [
      SHIPMENT_STATES.DELIVERED,
      SHIPMENT_STATES.RETURNED_TO_ORIGIN,
      SHIPMENT_STATES.LOST,
      SHIPMENT_STATES.CANCELLED,
    ] as const) {
      assert.equal(isTerminal(state), true, state)
    }
  })

  it('does not treat a failed attempt as terminal — it needs a person, not a close', () => {
    assert.equal(isTerminal(SHIPMENT_STATES.UNDELIVERED), false)
  })
})

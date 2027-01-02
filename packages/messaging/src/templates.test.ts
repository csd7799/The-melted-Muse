import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { TEMPLATES, missingVariables, templateFor, templatesFor } from './templates.ts'
import {
  CHANNELS,
  MESSAGE_CLASSES,
  MESSAGE_EVENTS,
  MessagingPolicyError,
  type MessageEvent,
} from './types.ts'

const ALL_EVENTS = Object.values(MESSAGE_EVENTS) as readonly MessageEvent[]

describe('every event is deliverable on the guaranteed channel', () => {
  for (const event of ALL_EVENTS) {
    it(`\`${event}\` has an email template`, () => {
      assert.doesNotThrow(() => templateFor(event, CHANNELS.EMAIL))
    })
  }

  it('has no event without a template at all', () => {
    for (const event of ALL_EVENTS) {
      assert.ok(templatesFor(event).length > 0, event)
    }
  })

  it('has no template for a disabled channel — D15 defers the channel, not the drafts', () => {
    // The nine WhatsApp drafts live in docs/archive/whatsapp-templates.md, deliberately
    // not in this catalogue: a registered template on a disabled channel is one
    // a dispatcher can select and then fail on.
    for (const event of ALL_EVENTS) {
      assert.ok(
        !templatesFor(event).some((template) => template.channel === CHANNELS.WHATSAPP),
        event,
      )
    }
  })
})

describe('§23.2 — every email must render usefully with images blocked', () => {
  for (const event of ALL_EVENTS) {
    it(`\`${event}\` declares it renders without images`, () => {
      assert.equal(templateFor(event, CHANNELS.EMAIL).renders_without_images, true)
    })
  }
})

describe('the cap exemptions are a list of decisions, not a class rule', () => {
  it('exempts the whole proof loop', () => {
    for (const event of [
      MESSAGE_EVENTS.PROOF_READY,
      MESSAGE_EVENTS.PROOF_CHASE_FIRST,
      MESSAGE_EVENTS.PROOF_CHASE_SECOND,
      MESSAGE_EVENTS.ORDER_CANCELLED_NO_RESPONSE,
    ] as const) {
      assert.equal(templateFor(event, CHANNELS.EMAIL).cap_exempt, true, event)
    }
  })

  it('does not exempt the review invite, though it is transactional', () => {
    const template = templateFor(MESSAGE_EVENTS.REVIEW_INVITE, CHANNELS.EMAIL)

    assert.equal(template.message_class, MESSAGE_CLASSES.TRANSACTIONAL)
    assert.equal(template.cap_exempt, false)
  })

  it('does not exempt the low-stock digest, which can fire twenty times in an hour', () => {
    assert.equal(templateFor(MESSAGE_EVENTS.LOW_STOCK, CHANNELS.EMAIL).cap_exempt, false)
  })
})

describe('template ids and subjects', () => {
  it('gives every template a unique, versioned id', () => {
    const ids = Object.values(TEMPLATES)
      .flat()
      .map((template) => template.id)

    assert.equal(new Set(ids).size, ids.length)
    for (const id of ids) assert.match(id, /^email\.[a-z_]+\.v\d+$/)
  })

  it('gives every email a subject line', () => {
    for (const event of ALL_EVENTS) {
      const subject = templateFor(event, CHANNELS.EMAIL).subject
      assert.ok(subject !== null && subject.length > 0, event)
    }
  })

  it('names the event in its own template id, so a log row is readable', () => {
    for (const event of ALL_EVENTS) {
      assert.ok(templateFor(event, CHANNELS.EMAIL).id.includes(event), event)
    }
  })
})

describe('missingVariables', () => {
  const template = templateFor(MESSAGE_EVENTS.PROOF_READY, CHANNELS.EMAIL)

  it('reports every gap at once', () => {
    assert.deepEqual(missingVariables(template, { order_number: 'TMM-1' }), [
      'proof_url',
      'respond_by',
    ])
  })

  it('treats null and empty string as missing', () => {
    assert.deepEqual(
      missingVariables(template, { proof_url: '', respond_by: null, order_number: 'TMM-1' }),
      ['proof_url', 'respond_by'],
    )
  })

  it('is empty for a complete set', () => {
    assert.deepEqual(
      missingVariables(template, {
        proof_url: 'https://x',
        respond_by: '2026-08-11',
        order_number: 'TMM-1',
      }),
      [],
    )
  })
})

describe('templateFor', () => {
  it('refuses with an explanation rather than returning null', () => {
    assert.throws(
      () => templateFor(MESSAGE_EVENTS.PROOF_READY, CHANNELS.WHATSAPP),
      (error: unknown) => error instanceof MessagingPolicyError && /guaranteed channel/.test(error.message),
    )
  })
})

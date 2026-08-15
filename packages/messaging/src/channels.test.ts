import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  CHANNEL_REGISTRY,
  assertChannelEnabled,
  enabledChannels,
  guaranteedChannel,
  isChannelEnabled,
} from './channels.ts'
import { CHANNELS, MessagingPolicyError } from './types.ts'

describe('D15 — WhatsApp is a disabled row, not a deleted concept', () => {
  it('keeps the channel dimension in the type system', () => {
    assert.deepEqual(Object.keys(CHANNEL_REGISTRY).sort(), ['email', 'whatsapp'])
  })

  it('has email enabled and WhatsApp not', () => {
    assert.equal(isChannelEnabled(CHANNELS.EMAIL), true)
    assert.equal(isChannelEnabled(CHANNELS.WHATSAPP), false)
    assert.deepEqual([...enabledChannels()], ['email'])
  })

  it('records why WhatsApp is off, and what reverses it', () => {
    const deferral = CHANNEL_REGISTRY[CHANNELS.WHATSAPP].deferral ?? ''

    assert.match(deferral, /D15/)
    assert.match(deferral, /adapter/, 'reversal must be documented as an adapter, not a rewrite')
    assert.match(deferral, /wa\.me/, 'click-to-chat is explicitly not deferred')
  })

  it('says nothing about a deferral for an enabled channel', () => {
    assert.equal(CHANNEL_REGISTRY[CHANNELS.EMAIL].deferral, null)
  })
})

describe('guaranteedChannel — exactly one, per §23.1', () => {
  it('is email', () => {
    assert.equal(guaranteedChannel(), CHANNELS.EMAIL)
  })

  it('is the only guaranteed channel — two would mean each flow assumes the other covers it', () => {
    const guaranteed = Object.values(CHANNEL_REGISTRY).filter(
      (status) => status.enabled && status.guaranteed,
    )
    assert.equal(guaranteed.length, 1)
  })
})

describe('assertChannelEnabled', () => {
  it('passes for email', () => {
    assert.doesNotThrow(() => assertChannelEnabled(CHANNELS.EMAIL))
  })

  it('refuses WhatsApp with the ruling attached, not "not supported"', () => {
    assert.throws(
      () => assertChannelEnabled(CHANNELS.WHATSAPP),
      (error: unknown) =>
        error instanceof MessagingPolicyError &&
        /D15/.test(error.message) &&
        /DECISIONS\.md/.test(error.message),
    )
  })
})

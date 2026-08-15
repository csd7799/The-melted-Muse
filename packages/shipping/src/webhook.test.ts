import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { describe, it } from 'node:test'

import {
  CREDENTIAL_SCHEMES,
  WEBHOOK_SCOPE,
  verifyWebhookCredential,
  webhookIdempotencyKey,
} from './webhook.ts'
import { ShippingInputError } from './types.ts'

const BODY = '{"awb":"AWB123","current_status":"Delivered","status_code":7}'
const SECRET = 'shiprocket-shared-token'

describe('verifyWebhookCredential — shared token (Shiprocket’s mechanism)', () => {
  it('accepts the configured token', () => {
    assert.equal(
      verifyWebhookCredential({
        scheme: CREDENTIAL_SCHEMES.SHARED_TOKEN,
        raw_body: BODY,
        presented: SECRET,
        secret: SECRET,
      }),
      true,
    )
  })

  it('rejects a wrong token', () => {
    assert.equal(
      verifyWebhookCredential({
        scheme: CREDENTIAL_SCHEMES.SHARED_TOKEN,
        raw_body: BODY,
        presented: 'guess',
        secret: SECRET,
      }),
      false,
    )
  })

  it('rejects an absent header rather than treating it as a match', () => {
    assert.equal(
      verifyWebhookCredential({
        scheme: CREDENTIAL_SCHEMES.SHARED_TOKEN,
        raw_body: BODY,
        presented: undefined,
        secret: SECRET,
      }),
      false,
    )
  })

  it('rejects everything when the secret is unconfigured', () => {
    assert.equal(
      verifyWebhookCredential({
        scheme: CREDENTIAL_SCHEMES.SHARED_TOKEN,
        raw_body: BODY,
        presented: '',
        secret: '',
      }),
      false,
    )
    assert.equal(
      verifyWebhookCredential({
        scheme: CREDENTIAL_SCHEMES.SHARED_TOKEN,
        raw_body: BODY,
        presented: 'anything',
        secret: '',
      }),
      false,
    )
  })

  it('does not throw on a length mismatch — a 500 makes the provider retry forever', () => {
    assert.doesNotThrow(() =>
      verifyWebhookCredential({
        scheme: CREDENTIAL_SCHEMES.SHARED_TOKEN,
        raw_body: BODY,
        presented: 'x',
        secret: SECRET,
      }),
    )
  })
})

describe('verifyWebhookCredential — HMAC over the raw body', () => {
  const signature = createHmac('sha256', SECRET).update(BODY, 'utf8').digest('hex')

  it('accepts a correct signature', () => {
    assert.equal(
      verifyWebhookCredential({
        scheme: CREDENTIAL_SCHEMES.HMAC_SHA256,
        raw_body: BODY,
        presented: signature,
        secret: SECRET,
      }),
      true,
    )
  })

  it('rejects a signature over a different body — which is the point of HMAC', () => {
    assert.equal(
      verifyWebhookCredential({
        scheme: CREDENTIAL_SCHEMES.HMAC_SHA256,
        raw_body: BODY.replace('Delivered', 'Cancelled'),
        presented: signature,
        secret: SECRET,
      }),
      false,
    )
  })

  it('rejects a valid-looking signature made with the wrong secret', () => {
    assert.equal(
      verifyWebhookCredential({
        scheme: CREDENTIAL_SCHEMES.HMAC_SHA256,
        raw_body: BODY,
        presented: createHmac('sha256', 'wrong', ).update(BODY, 'utf8').digest('hex'),
        secret: SECRET,
      }),
      false,
    )
  })
})

describe('webhookIdempotencyKey — derived from the provider’s event id', () => {
  it('claims under the provider scope', () => {
    const claim = webhookIdempotencyKey({ provider_event_id: 'sr_evt_9', awb: 'AWB123' })

    assert.equal(claim.scope, WEBHOOK_SCOPE)
    assert.equal(claim.key, 'AWB123:sr_evt_9')
  })

  it('keeps two shipments apart even if the provider recycles event ids', () => {
    assert.notEqual(
      webhookIdempotencyKey({ provider_event_id: 'sr_evt_9', awb: 'AWB123' }).key,
      webhookIdempotencyKey({ provider_event_id: 'sr_evt_9', awb: 'AWB999' }).key,
    )
  })

  it('is stable across retries of the same event', () => {
    assert.equal(
      webhookIdempotencyKey({ provider_event_id: ' sr_evt_9 ', awb: 'AWB123' }).key,
      webhookIdempotencyKey({ provider_event_id: 'sr_evt_9', awb: 'AWB123' }).key,
    )
  })

  it('refuses an absent event id rather than hashing the body', () => {
    for (const id of [null, undefined, '', '   ']) {
      assert.throws(
        () => webhookIdempotencyKey({ provider_event_id: id, awb: 'AWB123' }),
        (error: unknown) => error instanceof ShippingInputError && /replay/.test(error.message),
      )
    }
  })
})

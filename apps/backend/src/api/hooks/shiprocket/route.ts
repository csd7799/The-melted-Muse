import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import {
  CREDENTIAL_SCHEMES,
  ShippingInputError,
  mapProviderStatus,
  verifyWebhookCredential,
  webhookIdempotencyKey,
  type TrackingEvent,
} from '@tmm/shipping'

import { COMPLIANCE_MODULE } from '../../../modules/compliance'
import type ComplianceModuleService from '../../../modules/compliance/service'
import { LOGISTICS_MODULE } from '../../../modules/logistics'
import type LogisticsModuleService from '../../../modules/logistics/service'

/**
 * `POST /hooks/shiprocket` — §6.4, §27.2.
 *
 * > "**Every inbound webhook writes to `idempotency_key` before it acts.**"
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ORDER OF OPERATIONS IS THE CONTRACT
 *
 *   1. **Verify the credential** against the raw body, in constant time. Shiprocket
 *      authenticates with a static token, which proves the caller knows the token
 *      and says nothing about the body — so step 2 is not an optimisation here, it
 *      is the other half of the defence.
 *   2. **Claim `(scope, key)` from the provider's event id**, before acting. A
 *      replay returns the original response and performs nothing.
 *   3. **Apply the update** under a row lock, monotonically.
 *   4. **Enqueue the lifecycle event through the outbox** — never write
 *      `lifecycle_state` here. D4 makes `/admin/orders/:id/transition` its only
 *      writer, and I4 makes the enqueue commit with the read that decided it.
 *
 * ALWAYS 200 FOR A REQUEST WE UNDERSTOOD, EVEN WHEN WE DID NOTHING. A provider
 * that receives a 4xx or 5xx retries, and Shiprocket retries for hours. A duplicate
 * we have already applied, an AWB we do not recognise, a status code this build has
 * never seen — all of those are *understood* and all get a 200 with a body saying
 * what happened. The only non-200s are a failed credential (401) and a payload with
 * no event id (400), because both should stop rather than repeat.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** How long a claimed-but-unfinished attempt blocks its own retry. */
const RECLAIM_AFTER_SECONDS = 60

type ShiprocketPayload = {
  awb?: string | number
  order_id?: string
  current_status?: string
  status_code?: string | number
  scan_time?: string
  location?: string
  ndr_reason?: string
  'ndr-reason'?: string
  event_id?: string
  awb_status_id?: string | number
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  /* 1 — credential */

  const secret = process.env['SHIPROCKET_WEBHOOK_TOKEN']?.trim() ?? ''
  const presented = req.headers['x-api-key']
  const rawBody =
    // Medusa gives the parsed body; the raw text is needed for an HMAC scheme and
    // is preserved by the framework where available. Re-serialising is explicitly
    // wrong for HMAC (key order and number formatting do not round-trip), so the
    // shared-token scheme is used when the raw body is absent — which is what
    // Shiprocket sends anyway.
    typeof (req as unknown as { rawBody?: unknown }).rawBody === 'string'
      ? ((req as unknown as { rawBody: string }).rawBody)
      : JSON.stringify(req.body ?? {})

  const verified = verifyWebhookCredential({
    scheme: CREDENTIAL_SCHEMES.SHARED_TOKEN,
    raw_body: rawBody,
    presented: Array.isArray(presented) ? presented[0] : presented,
    secret,
  })

  if (!verified) {
    // No detail in the body. A 401 that explains which part failed is a 401 that
    // helps somebody guess the token.
    res.status(401).json({ code: 'unauthorised', message: 'Invalid webhook credential.' })
    return
  }

  const payload = (req.body ?? {}) as ShiprocketPayload
  const awb = String(payload.awb ?? '').trim()
  const statusCode = String(payload.status_code ?? payload.awb_status_id ?? '').trim()

  /* 2 — idempotency */

  let claim: { scope: string; key: string }
  try {
    claim = webhookIdempotencyKey({
      // Shiprocket does not always send a dedicated event id; the AWB plus the
      // status-code plus the scan timestamp is its natural key for one update, and
      // it is stable across retries of that update. Assembled here rather than in
      // the package because it is provider knowledge.
      provider_event_id:
        payload.event_id ?? (statusCode === '' ? '' : `${statusCode}:${payload.scan_time ?? ''}`),
      awb: awb === '' ? 'unknown' : awb,
    })
  } catch (error) {
    res.status(400).json({
      code: 'not_deduplicable',
      message: error instanceof ShippingInputError ? error.message : 'Missing event identity.',
    })
    return
  }

  const compliance = req.scope.resolve<ComplianceModuleService>(COMPLIANCE_MODULE)
  const logistics = req.scope.resolve<LogisticsModuleService>(LOGISTICS_MODULE)

  const outcome = await compliance.beginIdempotent({
    scope: claim.scope,
    key: claim.key,
    now: new Date(),
    reclaimAfterSeconds: RECLAIM_AFTER_SECONDS,
  })

  if (outcome.outcome === 'replay') {
    res.status(outcome.response.status).json(outcome.response.body)
    return
  }
  if (outcome.outcome === 'in_flight') {
    // 200, not 409. An identical update is being processed right now; telling the
    // provider to retry would produce a third attempt at the same work.
    res.json({ applied: false, reason: 'in_flight' })
    return
  }

  /* 3 — apply */

  try {
    const state = mapProviderStatus(statusCode)

    if (state === null || awb === '') {
      // Understood, and deliberately not acted on. An unknown status code is a
      // provider change, and the shipment keeps the state it had rather than a
      // `default:` arm quietly mapping it to `in_transit`.
      const body = {
        applied: false,
        reason: awb === '' ? 'missing_awb' : 'unknown_status_code',
        status_code: statusCode,
      }
      console.warn(
        `[hooks/shiprocket] ${body.reason} — awb="${awb}" status_code="${statusCode}". ` +
          'The shipment is unchanged. If this code is legitimate, add it to SHIPROCKET_STATUS_MAP ' +
          'in packages/shipping/src/tracking.ts.',
      )
      await compliance.completeIdempotent({ scope: claim.scope, key: claim.key, response: { status: 200, body } })
      res.json(body)
      return
    }

    const event: TrackingEvent = {
      provider_event_id: claim.key,
      awb,
      state,
      provider_status: String(payload.current_status ?? statusCode),
      location: payload.location ?? null,
      reason: payload.ndr_reason ?? payload['ndr-reason'] ?? null,
      occurred_at: payload.scan_time === undefined ? new Date() : new Date(payload.scan_time),
    }

    const applied = await logistics.applyCourierUpdate({ event })

    /* 4 — the lifecycle event, through the outbox, never written here */

    if (applied.lifecycle_event !== null && applied.shipment_id !== null) {
      await compliance.createOutboxes([
        {
          topic: applied.lifecycle_event,
          payload: {
            shipment_id: applied.shipment_id,
            awb,
            state: applied.state,
            occurred_at: event.occurred_at.toISOString(),
          },
          status: 'pending' as const,
          attempts: 0,
          available_at: new Date(),
        },
      ])
    }

    const body = {
      applied: applied.changed,
      state: applied.state,
      needs_attention: applied.needs_attention,
      lifecycle_event: applied.lifecycle_event,
      ignored_reason: applied.ignored_reason,
    }

    await compliance.completeIdempotent({
      scope: claim.scope,
      key: claim.key,
      response: { status: 200, body },
    })
    res.json(body)
  } catch (error) {
    // Release the claim so the provider's retry can actually retry. Recording a
    // response here would make a transient failure permanent — the replay would
    // return the failure forever.
    await compliance.abandonIdempotent({ scope: claim.scope, key: claim.key })

    console.error(
      `[hooks/shiprocket] failed to apply update for awb="${awb}": ${
        error instanceof Error ? error.message : String(error)
      }`,
    )
    res.status(500).json({ code: 'webhook_failed', message: 'Could not apply the tracking update.' })
  }
}

import { randomUUID } from 'node:crypto'

import type { Context } from '@medusajs/framework/types'
import { InjectTransactionManager, MedusaContext, MedusaService } from '@medusajs/framework/utils'
import { applyTrackingEvent, type ShipmentState, type TrackingEvent } from '@tmm/shipping'

import { Shipment } from './models/shipment'
import { ShipmentTrackingEvent } from './models/shipment-tracking-event'

class LogisticsModuleService extends MedusaService({
  Shipment,
  ShipmentTrackingEvent,
}) {
  /**
   * Apply one courier update: record the event, advance the shipment if the update
   * is genuinely forward, and **name** the lifecycle event owed.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * ONE TRANSACTION, AND THE ROW LOCK IS THE POINT
   *
   * `SELECT … FOR UPDATE` before the decision, because two webhooks for one AWB
   * arriving together would otherwise both read `in_transit`, both decide they are
   * a forward move, and the later-committing one would win regardless of which
   * update was actually further along. The lock makes the second one read the
   * first one's result, at which point `applyTrackingEvent` declines it correctly.
   *
   * The insert is `ON CONFLICT DO NOTHING` on `provider_event_id`, so a retry of
   * the same event records nothing twice and still returns a truthful answer to the
   * caller. Together with the `idempotency_key` claim the route makes first, that
   * is §27.2's "safe to replay" in both directions.
   * ───────────────────────────────────────────────────────────────────────────
   *
   * Writes no lifecycle state. D4 makes `/admin/orders/:id/transition` the only
   * writer, and this returns the event name for the caller to enqueue through the
   * outbox (I4) — the same division `@tmm/order-lifecycle` uses when it names
   * effects and performs none of them.
   */
  @InjectTransactionManager()
  async applyCourierUpdate(
    input: { event: TrackingEvent },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<{
    shipment_id: string | null
    state: ShipmentState
    changed: boolean
    needs_attention: boolean
    lifecycle_event: 'mark_shipped' | 'mark_delivered' | null
    ignored_reason: string | null
  }> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    const [locked] = await manager.execute(
      `SELECT "id", "state" FROM "shipment"
       WHERE "awb" = ? AND "deleted_at" IS NULL
       FOR UPDATE;`,
      [input.event.awb],
    )

    if (locked === undefined) {
      // An update for an AWB we never booked. Not an error to the provider — a
      // 200 stops it retrying — but it must not be silently discarded either: the
      // event row is written with no shipment, and the count of those is a
      // reconciliation signal ("we are receiving another seller's webhooks", or
      // "a booking failed to persist after the courier accepted it").
      await this.insertEvent(manager, null, input.event, false)
      return {
        shipment_id: null,
        state: input.event.state,
        changed: false,
        needs_attention: true,
        lifecycle_event: null,
        ignored_reason: `No shipment booked against AWB ${input.event.awb}.`,
      }
    }

    const shipmentId = String(locked['id'])
    const applied = applyTrackingEvent(String(locked['state']) as ShipmentState, input.event)

    await this.insertEvent(manager, shipmentId, input.event, applied.changed)

    if (applied.changed || applied.needs_attention) {
      await manager.execute(
        `UPDATE "shipment" SET
           "state"           = ?,
           "needs_attention" = "needs_attention" OR ?,
           "picked_up_at"    = coalesce("picked_up_at", CASE WHEN ? = 'picked_up' THEN ?::timestamptz END),
           "delivered_at"    = coalesce("delivered_at", CASE WHEN ? = 'delivered' THEN ?::timestamptz END),
           "updated_at"      = now()
         WHERE "id" = ?;`,
        [
          applied.state,
          applied.needs_attention,
          applied.state,
          input.event.occurred_at,
          applied.state,
          input.event.occurred_at,
          shipmentId,
        ],
      )
    }

    return { shipment_id: shipmentId, ...applied }
  }

  private async insertEvent(
    manager: { execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]> },
    shipmentId: string | null,
    event: TrackingEvent,
    applied: boolean,
  ): Promise<void> {
    await manager.execute(
      `INSERT INTO "shipment_tracking_event"
         ("id", "shipment_id", "provider_event_id", "awb", "state", "provider_status",
          "location", "reason", "applied", "occurred_at", "created_at", "updated_at")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::timestamptz, now(), now())
       ON CONFLICT ("provider_event_id") DO NOTHING;`,
      [
        `ste_${randomUUID()}`,
        shipmentId,
        event.provider_event_id,
        event.awb,
        event.state,
        event.provider_status,
        event.location,
        event.reason,
        applied,
        event.occurred_at,
      ],
    )
  }

  /**
   * §36.1's exception queue, as one query.
   *
   * Two conditions, both of which mean "a customer is going to be disappointed and
   * nobody has told them yet": a courier update that needs a person (an NDR, a lost
   * parcel), and a booking that could not meet the promised date.
   */
  async exceptionQueue(): Promise<Record<string, unknown>[]> {
    return this.listShipments(
      { $or: [{ needs_attention: true }, { promise_compromised: true }] },
      { order: { updated_at: 'ASC' } },
    ) as Promise<Record<string, unknown>[]>
  }
}

export default LogisticsModuleService

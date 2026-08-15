import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ContainerRegistrationKeys, MedusaError } from '@medusajs/framework/utils'
import { buildPackingSlip, OperationsDataError, type PackingSlipLineInput } from '@tmm/operations'
import { CAPABILITIES } from '@tmm/rbac'

import {
  PRODUCTION_RELEVANT_STATES,
  isProductionScoped,
  maySeeRevenue,
  requireCapability,
} from '../../../../../lib/admin-guard'
import { loadOrderSnapshotsByIds } from '../../../../../lib/admin-orders'

/**
 * `GET /admin/orders/:id/packing-slip` — §36.4's packing slip (roadmap E8).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * TWO DIFFERENT RULES END UP AT THE SAME SWITCH
 *
 *   §8.1 / §12.2 — a **gift** must not arrive with the price in the box.
 *   §8            — `staff` and `production` hold no money capability.
 *
 * Both are answered by `hideInvoice`, and this route ORs them. That is not a
 * shortcut: the document is the same document either way, and the alternative —
 * two independent suppression paths through one template — is how one of them
 * gets missed.
 *
 * The suppression itself happens in `@tmm/operations`, where the money fields
 * are **absent from the object** rather than nulled, so a renderer cannot print
 * a field it was never given. `packing-slip.test.ts` walks the whole structure
 * asserting no amount survived.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * The response carries structured data, not a rendered page. §29 puts no budget
 * on an admin PDF and there is no reason for this tier to own a layout engine —
 * the admin renders it, prints it, and the rules stay testable without a
 * headless browser.
 *
 * @see packages/operations/src/packing-slip.ts
 */

type QueriedOrder = {
  id: string
  display_id: number | null
  created_at: string | Date | null
  currency_code: string | null
  shipping_total: number | null
  total: number | null
  metadata: Record<string, unknown> | null
  shipping_address: {
    first_name: string | null
    last_name: string | null
    address_1: string | null
    address_2: string | null
    city: string | null
    province: string | null
    postal_code: string | null
    country_code: string | null
  } | null
  items:
    | {
        id: string
        title: string | null
        variant_title: string | null
        quantity: number | null
        unit_price: number | null
        metadata: Record<string, unknown> | null
      }[]
    | null
}

const MINOR_UNITS_PER_MAJOR = 100

/**
 * Order metadata keys this route reads.
 *
 * E7's checkout owns writing them (§18.2's gift note, gift wrap and hide-invoice
 * flag). Until it does, an order carrying none of them produces an ordinary
 * slip — which is the correct answer for an ordinary order, so the route is
 * honest both before and after E7 lands.
 */
const META = {
  HIDE_INVOICE: 'hide_invoice',
  GIFT_WRAP: 'gift_wrap',
  GIFT_MESSAGE: 'gift_message',
  DESIGN_ID: 'design_id',
  DESIGN_SUMMARY: 'design_summary',
  PROOF_APPROVED: 'proof_approved',
  HANDLING_NOTE: 'handling_note',
} as const

function flag(metadata: Record<string, unknown> | null | undefined, key: string): boolean {
  return metadata?.[key] === true || metadata?.[key] === 'true'
}

function text(metadata: Record<string, unknown> | null | undefined, key: string): string | undefined {
  const value = metadata?.[key]
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function toMinor(major: number | null | undefined): number {
  // Medusa v2 stores decimal MAJOR units — the same conversion, and the same
  // reason, as every other money read in this codebase.
  return Math.round((major ?? 0) * MINOR_UNITS_PER_MAJOR)
}

export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
): Promise<void> {
  const orderId = req.params['id']
  if (orderId === undefined) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Order id is required.')
  }

  const actor = await requireCapability(req, res, CAPABILITIES.VIEW_ORDERS)
  if (actor === null) return

  const [snapshot] = await loadOrderSnapshotsByIds(req, [orderId])

  if (snapshot === undefined) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order \`${orderId}\` was not found.`)
  }

  // Same 404-not-403 reasoning as the lifecycle detail route: a 403 confirms the
  // order exists, which turns an id guess into an inventory of the order book.
  if (isProductionScoped(actor) && !PRODUCTION_RELEVANT_STATES.includes(snapshot.state)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order \`${orderId}\` was not found.`)
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: 'order',
    filters: { id: orderId },
    fields: [
      'id',
      'display_id',
      'created_at',
      'currency_code',
      'shipping_total',
      'total',
      'metadata',
      // The name and address go on the box. No email, no telephone — §19's data
      // minimisation applies to paper, which is the most durable surface there is.
      'shipping_address.first_name',
      'shipping_address.last_name',
      'shipping_address.address_1',
      'shipping_address.address_2',
      'shipping_address.city',
      'shipping_address.province',
      'shipping_address.postal_code',
      'shipping_address.country_code',
      'items.id',
      'items.title',
      'items.variant_title',
      'items.quantity',
      'items.unit_price',
      'items.metadata',
    ],
  })

  const [order] = data as QueriedOrder[]

  if (order === undefined) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order \`${orderId}\` was not found.`)
  }

  const address = order.shipping_address
  const recipientName =
    [address?.first_name, address?.last_name].filter(Boolean).join(' ').trim() || 'Recipient'

  const lines: PackingSlipLineInput[] = (order.items ?? []).map((item) => {
    const designId = text(item.metadata, META.DESIGN_ID)

    return {
      lineId: item.id,
      productTitle: item.title ?? 'Item',
      ...(item.variant_title === null || item.variant_title === undefined
        ? {}
        : { variantTitle: item.variant_title }),
      quantity: item.quantity ?? 0,
      unitPriceMinor: toMinor(item.unit_price),
      ...(designId === undefined
        ? {}
        : {
            personalisation: {
              designId,
              summary: text(item.metadata, META.DESIGN_SUMMARY) ?? designId,
              proofApproved: flag(item.metadata, META.PROOF_APPROVED),
            },
          }),
      ...(text(item.metadata, META.HANDLING_NOTE) === undefined
        ? {}
        : { handlingNote: text(item.metadata, META.HANDLING_NOTE) as string }),
    }
  })

  const giftMessage = text(order.metadata, META.GIFT_MESSAGE)

  try {
    const slip = buildPackingSlip({
      orderId: order.id,
      displayId: snapshot.displayId,
      placedAt: snapshot.createdAt,
      state: snapshot.state,

      /* The OR described in the header. Two rules, one switch. */
      hideInvoice: flag(order.metadata, META.HIDE_INVOICE) || !maySeeRevenue(actor.role),

      giftWrap: flag(order.metadata, META.GIFT_WRAP),
      ...(giftMessage === undefined ? {} : { giftMessage }),
      lines,
      recipientName,
      addressLines: [
        address?.address_1,
        address?.address_2,
        [address?.city, address?.province, address?.postal_code].filter(Boolean).join(' '),
        address?.country_code?.toUpperCase(),
      ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0),
      shippingMinor: toMinor(order.shipping_total),
      grandTotalMinor: toMinor(order.total),
      currency: (order.currency_code ?? 'inr').toUpperCase(),
    })

    res.json({
      ...slip,
      /**
       * Why the money is missing, when it is.
       *
       * `invoice_hidden` alone cannot distinguish "this is a gift" from "you are
       * not permitted to see money", and a packer needs to know which — the
       * first is a fact about the parcel, the second is a fact about them.
       */
      hidden_because: slip.invoiceHidden
        ? flag(order.metadata, META.HIDE_INVOICE)
          ? 'gift'
          : 'capability'
        : null,
    })
  } catch (error) {
    if (error instanceof OperationsDataError) {
      // A refusal, not a fault: the order is too early to have a real slip, or
      // it has no lines. §33.2 — state the problem and the remedy, which the
      // package's own message already does.
      res.status(409).json({
        code: 'packing_slip_unavailable',
        message: error.message,
        request_id: req.requestId,
      })
      return
    }

    throw error
  }
}

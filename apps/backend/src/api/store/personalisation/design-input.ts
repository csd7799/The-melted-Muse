import { MedusaError } from '@medusajs/framework/utils'
import type { AreaValue, Design } from '@tmm/personalisation-core'

import type PersonalisationModuleService from '../../../modules/personalisation/service'

/**
 * The wire shape of `DesignInput.values`, and how it becomes the domain shape.
 *
 * Shared by `validate/route.ts` and `designs/route.ts`. Not a route itself —
 * Medusa's file router only registers `route.ts`, so a sibling module here is
 * shared code rather than a URL.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE BROWSER SENDS AN ASSET ID AND NOT THE ASSET'S PROPERTIES
 *
 * `ImageValue` in `@tmm/personalisation-core` carries `widthPx`, `heightPx`,
 * `byteSize`, `scanStatus` and `moderationStatus` — and every one of those is a
 * fact the constraint engine makes a *decision* on: whether the file clears the
 * area's minimum resolution (§14.4 step 5), whether it is under the 15 MB cap
 * (C2), whether it has been scanned (§14.4 step 3) and whether it passed
 * moderation (I5/C3).
 *
 * If the browser supplied those, every one of them would be attacker-controlled:
 * a request claiming `scanStatus: 'clean'` and a 4000×4000 size would sail
 * through validation regardless of what was actually uploaded. So the wire
 * carries an **asset id**, and these five values are read from `design_asset` —
 * where the upload pipeline wrote them from the file itself.
 *
 * This is the same rule as §27.2's on price, applied to the other four numbers
 * on this request that decide an outcome.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** `{ "area_01": { type: 'text', … } }` — area id → what the customer put there. */
export type WireValues = Readonly<Record<string, unknown>>

export type DesignInputBody = {
  template_id?: unknown
  values?: unknown
  asset_ids?: unknown
}

/** Narrow and validate the request envelope. Shape errors are 400, not violations. */
export function readDesignInput(body: DesignInputBody | undefined): {
  templateId: string
  values: WireValues
} {
  const templateId = body?.template_id
  const values = body?.values

  if (typeof templateId !== 'string' || templateId === '') {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, '`template_id` is required.')
  }

  if (values === null || typeof values !== 'object' || Array.isArray(values)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      '`values` must be an object keyed by area id.',
    )
  }

  // A price in this body is a schema violation rather than an ignored field —
  // the contract says so in as many words, "so that an attempt is visible rather
  // than silent" (§27.2, risk R7). Refusing loudly is what makes it visible.
  for (const forbidden of ['price', 'price_minor', 'amount', 'surcharge', 'total']) {
    if (forbidden in (body ?? {})) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `\`${forbidden}\` is not accepted on this request. Personalisation pricing is computed ` +
          'server-side from the template (§27.2); a price in a request body is never read.',
      )
    }
  }

  return { templateId, values: values as WireValues }
}

/**
 * Wire values → the domain's `Design['values']`.
 *
 * Unknown area ids and wrong value types are passed through as-is rather than
 * rejected here: `validateDesign` already has `UNKNOWN_AREA` and
 * `WRONG_VALUE_TYPE` codes for exactly those, with a problem and a remedy
 * (§33.2). Rejecting them at this layer would turn a violation the customer can
 * act on into a 400 that says nothing useful.
 */
export async function toDomainValues(
  wire: WireValues,
  personalisation: PersonalisationModuleService,
): Promise<Design['values']> {
  const assetIds: string[] = []

  for (const value of Object.values(wire)) {
    if (isRecord(value) && value['type'] === 'image' && typeof value['asset_id'] === 'string') {
      assetIds.push(value['asset_id'])
    }
  }

  const assets =
    assetIds.length === 0 ? [] : await personalisation.listDesignAssets({ id: assetIds })
  const byId = new Map(assets.map((asset) => [asset.id, asset]))

  const values: Record<string, AreaValue> = {}

  for (const [areaId, value] of Object.entries(wire)) {
    if (!isRecord(value)) continue

    if (value['type'] === 'text') {
      values[areaId] = {
        type: 'text',
        text: typeof value['text'] === 'string' ? value['text'] : '',
        font: typeof value['font'] === 'string' ? value['font'] : '',
        colour: typeof value['colour'] === 'string' ? value['colour'] : '',
      }
      continue
    }

    if (value['type'] === 'image') {
      const assetId = typeof value['asset_id'] === 'string' ? value['asset_id'] : ''
      const asset = byId.get(assetId)

      if (asset === undefined) {
        throw new MedusaError(
          MedusaError.Types.NOT_FOUND,
          `Asset \`${assetId}\` does not exist. An image area references an upload by id; the ` +
            'file must be uploaded before the design that uses it.',
        )
      }

      values[areaId] = {
        type: 'image',
        assetId: asset.id,
        // Read from the row, never from the request. See the header note.
        widthPx: asset.width_px,
        heightPx: asset.height_px,
        byteSize: asset.byte_size,
        scanStatus: asset.scan_status as 'pending' | 'clean' | 'infected',
        moderationStatus: asset.moderation_status as
          | 'pending'
          | 'passed'
          | 'flagged'
          | 'rejected',
      }
      continue
    }

    // Neither shape. Left out of the map so the area reads as empty, which
    // `validateDesign` reports as REQUIRED_AREA_EMPTY with a remedy — better
    // than a transport error that names no area.
  }

  return values
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

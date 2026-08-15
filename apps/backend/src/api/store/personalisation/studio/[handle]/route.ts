import { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ContainerRegistrationKeys, MedusaError } from '@medusajs/framework/utils'
import { areaWithinPrint } from '@tmm/personalisation-core'

import { CATALOGUE_MODULE } from '../../../../../modules/catalogue'
import type CatalogueModuleService from '../../../../../modules/catalogue/service'
import { PERSONALISATION_MODULE } from '../../../../../modules/personalisation'
import type PersonalisationModuleService from '../../../../../modules/personalisation/service'

/**
 * `GET /store/personalisation/studio/:handle` — everything the studio needs.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE REQUEST, AND THE REASON IS §19 RATHER THAN PERFORMANCE ALONE
 *
 * The studio is reached from the PDP by a plain link (E4.9 — it must never enter
 * the PDP bundle), so it is a cold navigation: nothing is warm, and the customer
 * has just committed to the interaction §19 calls the one that sells the
 * product. Three sequential round trips — product, then template, then
 * photograph — is three chances to show an empty frame while somebody waits.
 *
 * It follows the precedent `GET /store/product-page/:handle` set for the same
 * reason. A page-shaped endpoint is a smaller sin than a waterfall on the page
 * that converts.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THE TEMPLATE IT RETURNS IS THE ONE THE SERVER WILL RE-VALIDATE AGAINST (I3).
 *
 * `toDomain` is the only row→domain mapping in the system, and this endpoint
 * serialises *that* object. So the constraints the customer's browser enforces
 * as they type are the same constraints `POST /store/personalisation/validate`
 * applies afterwards and `/designs` applies again before it writes (§27.2).
 * There is no second transcription of a character limit to drift.
 *
 * A DRAFT TEMPLATE IS A 404, NOT AN EMPTY STUDIO. §14.3/I6: a template that has
 * not passed its physical-sample gate must not accept designs, and a studio
 * rendered against one is a customer spending ten minutes on a design that will
 * be refused when they save it. Same posture as the PDP's treatment of
 * unpublished products — indistinguishable from not existing.
 *
 * NO PRICE IS RETURNED FOR THE DESIGN AS A WHOLE. Each area carries its own
 * `price_delta_minor`, which §12.1 requires be visible before the customer
 * commits, but the total is computed by `priceDesign` server-side on add-to-cart
 * and again at checkout (§27.2, risk R7). A total in this response is a number a
 * client could cache and then submit.
 *
 * @see packages/contracts/openapi.yaml
 * @see packages/personalisation-core/src/preview-geometry.ts — what `placement` is for
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const handle = req.params['handle']

  if (typeof handle !== 'string' || handle === '') {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'A product handle is required.')
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const personalisation: PersonalisationModuleService = req.scope.resolve(PERSONALISATION_MODULE)
  const catalogue: CatalogueModuleService = req.scope.resolve(CATALOGUE_MODULE)

  const { data } = await query.graph({
    entity: 'product',
    fields: ['id', 'handle', 'title', 'status'],
    filters: { handle },
  })

  const product = data[0] as
    | { id: string; handle: string; title: string; status: string }
    | undefined

  // Drafts are 404 for the same reason they are on the PDP: otherwise this
  // endpoint enumerates the unreleased catalogue, and a festive drop prepared
  // eight weeks ahead (§11.2) leaks before its campaign.
  if (product === undefined || product.status !== 'published') {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `No product \`${handle}\`.`)
  }

  const [templateRow] = await personalisation.listPersonalisationTemplates({
    product_id: product.id,
    status: 'published',
  })

  if (templateRow === undefined) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `\`${handle}\` has no published personalisation template. A template must pass its ` +
        'physical-sample gate before it may accept designs (I6, §14.3).',
    )
  }

  // The one row→domain mapping (I3). See the header.
  const template = await personalisation.toDomain(templateRow.id)

  const areaRows = await personalisation.listPersonalisationAreas(
    { template_id: templateRow.id },
    { order: { position: 'ASC' } },
  )

  const print = {
    printWidthMm: templateRow.print_width_mm,
    printHeightMm: templateRow.print_height_mm,
  }

  /* ── The photograph §19 composites over ─────────────────────────────────── */

  const shots = await catalogue.listProductShots(
    { product_id: product.id },
    { order: { position: 'ASC' } },
  )

  /*
   * The named base image, or the clean product shot, or nothing.
   *
   * `clean_product` rather than `hero_lifestyle` as the fallback, and the
   * ordering is not arbitrary: §7.1's hero is styled — props, a hand, a table —
   * and a name composited onto a candle that is half behind a sprig of eucalyptus
   * looks like a bug. The clean shot is the one framed to show the product, which
   * is what a preview needs.
   *
   * When there is neither, the studio renders without a preview rather than over
   * a placeholder. A grey box with somebody's daughter's name on it is worse than
   * an honest "we will show you a proof before we make anything" — which the
   * studio says, and which is true either way (§14.5).
   */
  const base =
    shots.find((shot) => shot.id === templateRow.base_image_id) ??
    shots.find((shot) => shot.shot_type === 'clean_product') ??
    null

  /*
   * All four or none — the database CHECK says the same thing, and this is the
   * reader that honours it. A partial placement would let `previewBoxFor`
   * compose a box from three real numbers and one guess, and put the customer's
   * name confidently in the wrong place.
   */
  const placement =
    templateRow.preview_left_pct === null ||
    templateRow.preview_top_pct === null ||
    templateRow.preview_width_pct === null ||
    templateRow.preview_height_pct === null
      ? null
      : {
          left_pct: templateRow.preview_left_pct,
          top_pct: templateRow.preview_top_pct,
          width_pct: templateRow.preview_width_pct,
          height_pct: templateRow.preview_height_pct,
          rotation_deg: templateRow.preview_rotation_deg,
        }

  res.status(200).json({
    product: { id: product.id, handle: product.handle, name: product.title },

    template: {
      id: template.id,
      /*
       * Sent even though this endpoint 404s on anything but `published`.
       *
       * Because the browser runs `validateDesign` — the same engine, on the same
       * template object (I3) — and that engine has a `TEMPLATE_NOT_PUBLISHED`
       * violation it must be able to reach. A client that had to *infer*
       * `published` from "the request succeeded" would be synthesising a domain
       * value from an HTTP status, and the day this endpoint learns to serve a
       * preview of a draft to staff, the inference is silently wrong.
       */
      status: template.status,
      artefact_type: template.artefactType,
      required_dpi: template.requiredDpi,
      print_width_mm: print.printWidthMm,
      print_height_mm: print.printHeightMm,
    },

    base_image:
      base === null
        ? null
        : {
            url: base.url,
            alt_text: base.alt_text,
            width_px: base.width_px,
            height_px: base.height_px,
          },

    placement,

    /*
     * Areas carry BOTH their constraints and their geometry.
     *
     * The constraints come from `toDomain` — the same object the server
     * re-validates against (I3). The geometry is millimetres straight off the
     * row, because the studio composes it with `placement` client-side via
     * `previewBoxFor`; sending a pre-composed CSS box instead would put that
     * arithmetic on the server, where the proof renderer cannot reuse it and
     * where a second implementation would eventually disagree with it.
     *
     * `fits_print` is computed here rather than left for the browser to notice.
     * An area hanging off the edge of its print is a misconfigured template, and
     * the studio renders it truthfully — sliding off the candle — while this
     * flag is what lets the page say so rather than looking broken.
     */
    areas: template.areas.map((area) => {
      const row = areaRows.find((candidate) => candidate.id === area.id)

      const geometry =
        row === undefined
          ? null
          : {
              x_mm: row.x_mm,
              y_mm: row.y_mm,
              width_mm: row.width_mm,
              height_mm: row.height_mm,
              rotation_deg: row.rotation_deg,
            }

      return {
        ...serialiseArea(area),
        geometry,
        fits_print:
          geometry === null
            ? false
            : areaWithinPrint({
                area: {
                  xMm: geometry.x_mm,
                  yMm: geometry.y_mm,
                  widthMm: geometry.width_mm,
                  heightMm: geometry.height_mm,
                  rotationDeg: geometry.rotation_deg,
                },
                print,
              }),
      }
    }),
  })
}

/**
 * One domain area → the wire.
 *
 * Snake-case on the wire, camel-case in the domain, and the translation happens
 * once, here. The alternative — serialising the domain object directly — leaks a
 * TypeScript naming convention into a published contract, and then a rename in
 * the domain is a breaking API change.
 */
function serialiseArea(
  area: Awaited<ReturnType<PersonalisationModuleService['toDomain']>>['areas'][number],
): Record<string, unknown> {
  const base = {
    id: area.id,
    name: area.name,
    type: area.type,
    // §12.1 — "a price delta shown before the customer commits". Per area,
    // never summed: the total is `priceDesign`'s answer, server-side (§27.2).
    price_delta_minor: area.priceDeltaMinor,
    optional: area.optional === true,
  }

  if (area.type === 'text') {
    return {
      ...base,
      max_characters: area.maxCharacters,
      allowed_charset: area.allowedCharset,
      allowed_fonts: area.allowedFonts,
      allowed_colours: area.allowedColours,
    }
  }

  return {
    ...base,
    min_resolution_px: {
      width: area.minResolutionPx.width,
      height: area.minResolutionPx.height,
    },
  }
}

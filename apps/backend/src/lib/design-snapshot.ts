import { MedusaError } from '@medusajs/framework/utils'
import { dpiAtPrintSize } from '@tmm/personalisation-core'
import {
  contentHash,
  takeSnapshot,
  type AssetSnapshot,
  type DesignSnapshot,
  type FontSnapshot,
} from '@tmm/proofing'

import { PERSONALISATION_MODULE } from '../modules/personalisation'
import type PersonalisationModuleService from '../modules/personalisation/service'

/**
 * Rows → `DesignSnapshot` — **E4.7**, §14.3.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE SNAPSHOT IS TAKEN AT **ORDER CREATION**, NOT AT PROOF GENERATION
 *
 * §28.2 puts `design_snapshot` on `proof`, and it stays there. What this file
 * settles is *when the copy is made*, and the answer is earlier than the table
 * it lives in suggests.
 *
 * §14.3's rule is about a **placed order**: "later edits to the template must
 * never alter what a placed order looks like." A proof is generated after
 * payment confirms — a webhook, then a queued render that today is still a stub
 * (OQ29). Between the customer paying and that render running there is an
 * unbounded window: minutes on a quiet Tuesday, and considerably longer if the
 * queue backs up during a festive week, which §38.3 says it will.
 *
 * If the snapshot were taken at render time, an owner editing a template inside
 * that window — moving an area, removing a font, correcting a DPI — would change
 * what a paid order prints. The order was placed against one specification and
 * would be produced against another, and nothing would record that it had
 * happened.
 *
 * So the copy is taken when the money is agreed, and frozen onto the order line
 * exactly as `invoice_basis` is frozen onto the order in the same route and for
 * the same stated reason. Proof generation reads it rather than re-deriving it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THE OTHER HALF IS THE TRIGGER, AND NEITHER IS SUFFICIENT ALONE
 *
 * `design_frozen_once_ordered` stops the *source* document being edited once its
 * status is `ordered`. That freezes the customer's values. It does nothing about
 * the template — the geometry, the fonts, the DPI and the colour profile those
 * values were composed against — and values without their specification are not
 * a design. This function copies the specification; the trigger holds the values
 * still. Together they are §14.3.
 *
 * @see packages/proofing/src/snapshot.ts — `takeSnapshot`, and why a copy
 * @see apps/backend/src/api/store/checkout/route.ts — the caller
 */

/** What the order line stores, and what proof generation later reads. */
export interface FrozenDesign {
  readonly snapshot: DesignSnapshot
  /**
   * The content hash, computed once and stored beside the document.
   *
   * Stored rather than recomputed on read because it is the artefact job's
   * idempotency key: `artefact.generate` is `guarded_by_key`, and a key derived
   * on each read is a key that changes the day the canonicaliser is touched.
   * Recomputing it is still possible and `snapshotDrift` is what compares them —
   * this is the value that was true when the order was placed.
   */
  readonly hash: string
}

/**
 * Freeze one design.
 *
 * Throws rather than returning a partial snapshot. Every failure here means the
 * order about to be created cannot be produced as configured, and discovering
 * that at checkout — before the customer's card is charged — is enormously
 * cheaper than discovering it in the proofing queue, where the remedy is a
 * refund and an apology.
 */
export async function freezeDesign(
  scope: { resolve: <T>(key: string) => T },
  designId: string,
  takenAt: Date,
): Promise<FrozenDesign> {
  const personalisation: PersonalisationModuleService = scope.resolve(PERSONALISATION_MODULE)

  const [design] = await personalisation.listDesigns({ id: designId })

  if (design === undefined) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Design \`${designId}\` does not exist, so the order line referencing it cannot be frozen.`,
    )
  }

  // The one row→domain mapping (I3) — the same object the constraint engine
  // validated against, so the snapshot cannot disagree with what was accepted.
  const template = await personalisation.toDomain(design.template_id)

  const [templateRow] = await personalisation.listPersonalisationTemplates({
    id: design.template_id,
  })

  if (templateRow === undefined) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Template \`${design.template_id}\` vanished between two reads.`,
    )
  }

  const values = design.values as unknown as Parameters<typeof takeSnapshot>[0]['design']['values']

  /*
   * The area rows, for their millimetres.
   *
   * `PersonalisationArea` in the domain deliberately carries no geometry — the
   * constraint engine has no opinion about where an area sits, and adding
   * millimetres to it to serve this one call would put layout into the type that
   * decides validity. So the physical sizes are read from the rows alongside.
   */
  const areaRows = await personalisation.listPersonalisationAreas({
    template_id: design.template_id,
  })
  const widthMmByArea = new Map(areaRows.map((area) => [area.id, area.width_mm]))

  /* ── Assets ─────────────────────────────────────────────────────────────── */

  const assets = await personalisation.listDesignAssets({ design_id: designId })

  const areaByAsset = new Map<string, string>()
  for (const [areaId, value] of Object.entries(values)) {
    if (value.type === 'image') areaByAsset.set(value.assetId, areaId)
  }

  const assetSnapshots: AssetSnapshot[] = assets.map((asset) => {
    /*
     * `dpi_at_print_size` is recomputed here rather than read from the column.
     *
     * The column is nullable and is written when the asset is attached to an
     * area — but an asset uploaded before its area was chosen, or attached and
     * then moved to a different area, leaves it null or stale. The snapshot must
     * carry the density this file achieves **in the area it actually fills on
     * this order**, because that number is what §14.5's borderline-resolution
     * flag is computed from, and a stale one flags the wrong proofs.
     *
     * The arithmetic is `dpiAtPrintSize` from the pure package — the same
     * function `minResolutionForArea` inverts, so the check and the record agree.
     */
    const areaId = areaByAsset.get(asset.id)
    const widthMm = areaId === undefined ? undefined : widthMmByArea.get(areaId)

    /*
     * An asset with no area is an orphan — uploaded, then not used, or attached
     * to an area that has since been removed from the template. Its density is
     * recorded as 0 rather than guessed, and 0 is the value §14.5's
     * borderline-resolution check will flag: a number nobody can justify must
     * reach a person, not slip through as adequate.
     */
    const dpi = widthMm === undefined ? 0 : dpiAtPrintSize(asset.width_px, widthMm)

    return {
      assetId: asset.id,
      // §43.5 — "a remake never depends on a derived asset", so the original is
      // recorded even though nothing renders from it. `clean_url` rather than
      // `original_url`: the quarantined upload may already have been deleted,
      // and the EXIF-stripped copy is the one §10 lets anything read.
      originalKey: asset.clean_url ?? asset.original_url,
      printMasterKey: asset.print_master_url,
      widthPx: asset.width_px,
      heightPx: asset.height_px,
      dpiAtPrintSize: Math.round(dpi),
    }
  })

  /* ── Fonts (G4) ─────────────────────────────────────────────────────────── */

  const families = [
    ...new Set(
      Object.values(values)
        .filter((value): value is Extract<typeof value, { type: 'text' }> => value.type === 'text')
        .map((value) => value.font)
        .filter((family) => family !== ''),
    ),
  ]

  const fontRows =
    families.length === 0 ? [] : await personalisation.listFontAssets({ family: families })

  const fontSnapshots: FontSnapshot[] = fontRows.map((font) => ({
    family: font.family,
    weight: font.weight,
    fileKey: font.file_key,
    licenceType: font.licence_type,
    permitsEmbedding: font.permits_embedding,
    permitsEmbroidery: font.permits_embroidery,
    /*
     * Copied, not resolved. G4: a licence that expires in December must not
     * retroactively make an October order unprintable — but it must also be
     * visible at production time that the file was made under a licence that has
     * since lapsed. Recording the expiry date does both.
     */
    licenceExpiresAt: font.licence_expires_at === null ? null : font.licence_expires_at.toISOString(),
  }))

  /*
   * A font the design names and `font_asset` does not have is **not** an error
   * here, and the omission is deliberate rather than lenient.
   *
   * `font_asset` is G4's licence register, and it is populated as licences are
   * bought. A template may legitimately allow a system font that carries no
   * purchased licence at all. Refusing the order would make an unbought licence
   * block a sale; recording the font list as it stands is what lets E5.4 refuse
   * at *production* time, where the question ("may we embed this in a print
   * file?") is actually being asked and a person can answer it.
   */

  const snapshot = takeSnapshot({
    takenAt: takenAt.toISOString(),
    design: {
      id: design.id,
      templateId: design.template_id,
      values,
    },
    template: {
      id: template.id,
      productId: template.productId,
      artefactType: template.artefactType,
      status: template.status,
      requiredDpi: template.requiredDpi,
      areas: template.areas,
    },
    printSpec: {
      printWidthMm: templateRow.print_width_mm,
      printHeightMm: templateRow.print_height_mm,
      colourProfile: templateRow.colour_profile,
      bleedMm: templateRow.bleed_mm,
      safeMarginMm: templateRow.safe_margin_mm,
    },
    assets: assetSnapshots,
    fonts: fontSnapshots,
  })

  return { snapshot, hash: contentHash(snapshot) }
}

/**
 * Read the frozen copy back off an order line — **what proof generation must
 * use** (E5.2).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE POINT OF THIS FUNCTION IS THE ONE IT REPLACES
 *
 * The obvious way to build a proof is to take its `design_id`, load the design
 * and its template, and call `takeSnapshot`. That is `freezeDesign` above, and
 * calling it at proof time would silently undo everything this file is for: the
 * template read would be the template *now*, not the template the customer
 * bought against, and §14.3's guarantee would hold only for as long as nobody
 * edited anything.
 *
 * `proof.design_snapshot` is still where the copy lives — §28.2 puts it there
 * and a database trigger freezes it. What this returns is the copy taken when
 * the money was agreed, which is what belongs in that column.
 *
 * Returns `null` for a line with no design (an unpersonalised item) and throws
 * for a line that names a design but carries no snapshot — the second is an
 * order placed before this freeze existed, or written by something that bypassed
 * the checkout route, and generating a proof for it by re-deriving would be the
 * exact substitution described above. It needs a person, not a fallback.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function frozenDesignOf(
  lineMetadata: Record<string, unknown> | null | undefined,
): FrozenDesign | null {
  const designId = lineMetadata?.['design_id']

  if (typeof designId !== 'string' || designId === '') return null

  const snapshot = lineMetadata?.['design_snapshot']
  const hash = lineMetadata?.['snapshot_hash']

  if (snapshot === undefined || snapshot === null || typeof hash !== 'string') {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Order line references design \`${designId}\` but carries no frozen snapshot. §14.3 ` +
        'requires that what a placed order prints is fixed at the moment the price was agreed, ' +
        'so this line cannot be proofed by re-reading the template — the template may have ' +
        'changed since. This is either an order placed before E4.7 landed, or a line written ' +
        'outside `POST /store/checkout`. It needs a human decision, not a fallback.',
    )
  }

  return { snapshot: snapshot as DesignSnapshot, hash }
}

import { MedusaError } from '@medusajs/framework/utils'

import { PERSONALISATION_MODULE } from '../../modules/personalisation'
import { freezeDesign, frozenDesignOf } from '../design-snapshot'

/**
 * E4.7 / §14.3 — the snapshot taken when the money is agreed.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS IS DEFENDING
 *
 * §28.2, in its own words: *"if a template is later edited — a font removed, an
 * area moved — every past order must still show and print exactly what the
 * customer approved. Without the snapshot, editing a template silently rewrites
 * history, and disputes become unanswerable."*
 *
 * The freeze has two halves and only one of them is a trigger. The database
 * refuses to update a `design` row once it is `ordered`, which holds the
 * customer's **values** still. This function copies the **specification** those
 * values were composed against — geometry, fonts, DPI, colour profile — because
 * values without their specification are not a design.
 *
 * The tests below are mostly about the second half, and about the one thing
 * that can quietly undo it: re-deriving a snapshot at proof time instead of
 * reading the frozen one.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/* ── A personalisation module, as far as this function is concerned ───────── */

type Rows = {
  designs: Record<string, unknown>[]
  templates: Record<string, unknown>[]
  areas: Record<string, unknown>[]
  assets: Record<string, unknown>[]
  fonts: Record<string, unknown>[]
}

function makeScope(rows: Rows) {
  const service = {
    listDesigns: ({ id }: { id: string }) =>
      Promise.resolve(rows.designs.filter((d) => d['id'] === id)),
    listPersonalisationTemplates: ({ id }: { id: string }) =>
      Promise.resolve(rows.templates.filter((t) => t['id'] === id)),
    listPersonalisationAreas: ({ template_id }: { template_id: string }) =>
      Promise.resolve(rows.areas.filter((a) => a['template_id'] === template_id)),
    listDesignAssets: ({ design_id }: { design_id: string }) =>
      Promise.resolve(rows.assets.filter((a) => a['design_id'] === design_id)),
    listFontAssets: ({ family }: { family: string[] }) =>
      Promise.resolve(rows.fonts.filter((f) => family.includes(f['family'] as string))),

    // `toDomain` is the real mapping's contract, faked here at the same shape.
    // The point of the fake is the *specification* it returns, which is what the
    // snapshot copies.
    toDomain: (templateId: string) => {
      const template = rows.templates.find((t) => t['id'] === templateId)
      return Promise.resolve({
        id: templateId,
        productId: template?.['product_id'],
        artefactType: template?.['artefact_type'],
        status: template?.['status'],
        requiredDpi: template?.['required_dpi'],
        areas: rows.areas
          .filter((a) => a['template_id'] === templateId)
          .map((a) =>
            a['type'] === 'text'
              ? {
                  id: a['id'],
                  name: a['name'],
                  type: 'text',
                  priceDeltaMinor: a['price_delta_minor'],
                  maxCharacters: a['max_characters'],
                  allowedCharset: a['allowed_charset'],
                  allowedFonts: a['allowed_fonts'],
                  allowedColours: a['allowed_colours'],
                }
              : {
                  id: a['id'],
                  name: a['name'],
                  type: 'image',
                  priceDeltaMinor: a['price_delta_minor'],
                  minResolutionPx: {
                    width: a['min_resolution_width_px'],
                    height: a['min_resolution_height_px'],
                  },
                },
          ),
      })
    },
  }

  return {
    rows,
    scope: {
      resolve: <T,>(key: string): T => {
        if (key !== PERSONALISATION_MODULE) throw new Error(`unexpected resolve: ${key}`)
        return service as unknown as T
      },
    },
  }
}

const TAKEN_AT = new Date('2026-08-08T09:00:00.000Z')

function baseRows(): Rows {
  return {
    designs: [
      {
        id: 'des_1',
        template_id: 'tpl_1',
        status: 'attached',
        values: {
          area_name: { type: 'text', text: 'Ravi', font: 'Playfair Display', colour: 'gold' },
          area_photo: {
            type: 'image',
            assetId: 'ast_1',
            widthPx: 3000,
            heightPx: 2000,
            byteSize: 1000,
            scanStatus: 'clean',
            moderationStatus: 'passed',
          },
        },
      },
    ],
    templates: [
      {
        id: 'tpl_1',
        product_id: 'prod_1',
        artefact_type: 'print_raster',
        status: 'published',
        required_dpi: 300,
        print_width_mm: 60,
        print_height_mm: 40,
        colour_profile: 'FOGRA39',
        bleed_mm: 3,
        safe_margin_mm: 2,
      },
    ],
    areas: [
      {
        id: 'area_name',
        template_id: 'tpl_1',
        name: 'Name',
        type: 'text',
        price_delta_minor: 14900,
        width_mm: 30,
        max_characters: 24,
        allowed_charset: 'latin_basic',
        allowed_fonts: ['Playfair Display'],
        allowed_colours: ['gold'],
      },
      {
        id: 'area_photo',
        template_id: 'tpl_1',
        name: 'Photograph',
        type: 'image',
        price_delta_minor: 20000,
        // 25.4mm wide — one inch, so a 3000px image is exactly 3000 DPI. Chosen
        // so the arithmetic below is checkable by eye rather than by trusting
        // the same function that produced it.
        width_mm: 25.4,
        min_resolution_width_px: 900,
        min_resolution_height_px: 600,
      },
    ],
    assets: [
      {
        id: 'ast_1',
        design_id: 'des_1',
        original_url: 'quarantine/ast_1.jpg',
        clean_url: 'originals/ast_1.jpg',
        print_master_url: 'artefacts/print-masters/ast_1.tif',
        width_px: 3000,
        height_px: 2000,
      },
    ],
    fonts: [
      {
        family: 'Playfair Display',
        weight: '400',
        file_key: 'fonts/playfair-400.woff2',
        licence_type: 'desktop+web',
        permits_embedding: true,
        permits_embroidery: false,
        licence_expires_at: new Date('2027-01-01T00:00:00.000Z'),
      },
    ],
  }
}

/* ========================================================================== *
 * THE FREEZE
 * ========================================================================== */

describe('§14.3 — freezing a design at the moment the price is agreed', () => {
  it('copies the print specification, not a reference to it', async () => {
    const { scope, rows } = makeScope(baseRows())
    const { snapshot } = await freezeDesign(scope, 'des_1', TAKEN_AT)

    expect(snapshot.printSpec).toEqual({
      artefactType: 'print_raster',
      requiredDpi: 300,
      printWidthMm: 60,
      printHeightMm: 40,
      colourProfile: 'FOGRA39',
      bleedMm: 3,
      safeMarginMm: 2,
    })

    // The whole argument, as an assertion: edit the template afterwards and the
    // snapshot does not move. Without this, moving an area 3mm in November
    // changes what a customer approved in October.
    rows.templates[0]!['colour_profile'] = 'sRGB'
    rows.templates[0]!['print_width_mm'] = 999
    rows.areas[0]!['max_characters'] = 4

    expect(snapshot.printSpec.colourProfile).toBe('FOGRA39')
    expect(snapshot.printSpec.printWidthMm).toBe(60)
    expect((snapshot.areas[0] as { maxCharacters: number }).maxCharacters).toBe(24)
  })

  it('copies the areas in full — geometry, limits and allow-lists, not ids', async () => {
    const { scope } = makeScope(baseRows())
    const { snapshot } = await freezeDesign(scope, 'des_1', TAKEN_AT)

    expect(snapshot.areas).toHaveLength(2)
    // Ids alone would be a reference wearing a copy's clothes: the renderer
    // would have to look the area up, and the lookup is the thing that drifts.
    expect(snapshot.areas[0]).toMatchObject({
      id: 'area_name',
      maxCharacters: 24,
      allowedFonts: ['Playfair Display'],
    })
  })

  it('copies the customer’s values', async () => {
    const { scope } = makeScope(baseRows())
    const { snapshot } = await freezeDesign(scope, 'des_1', TAKEN_AT)

    expect(snapshot.values['area_name']).toMatchObject({ text: 'Ravi', colour: 'gold' })
    expect(snapshot.designId).toBe('des_1')
    expect(snapshot.templateId).toBe('tpl_1')
    // The template's status at snapshot time, so a later retirement reads as a
    // fact about afterwards rather than as confusion.
    expect(snapshot.templateStatus).toBe('published')
  })

  it('records the template status as it was, even if it changes later', async () => {
    const { scope, rows } = makeScope(baseRows())
    const { snapshot } = await freezeDesign(scope, 'des_1', TAKEN_AT)

    rows.templates[0]!['status'] = 'retired'
    expect(snapshot.templateStatus).toBe('published')
  })
})

describe('assets', () => {
  it('computes DPI against the AREA’s physical size, not the print’s', async () => {
    const { scope } = makeScope(baseRows())
    const { snapshot } = await freezeDesign(scope, 'des_1', TAKEN_AT)

    // 3000px across 25.4mm — one inch — is 3000 DPI. Against the print's 60mm it
    // would be 1270, and that is the number §14.5's borderline-resolution flag
    // would have been computed from: a photograph judged against a size it does
    // not occupy is judged wrongly, in whichever direction the template happens
    // to differ.
    expect(snapshot.assets[0]?.dpiAtPrintSize).toBe(3000)
  })

  it('records 0 for an asset no area uses, so it reaches a person', async () => {
    const rows = baseRows()
    // The photograph area removed from the template — a template edited under a
    // design. The asset row survives.
    rows.areas = rows.areas.filter((a) => a['id'] !== 'area_photo')
    ;(rows.designs[0]!['values'] as Record<string, unknown>)['area_photo'] = undefined
    delete (rows.designs[0]!['values'] as Record<string, unknown>)['area_photo']

    const { scope } = makeScope(rows)
    const { snapshot } = await freezeDesign(scope, 'des_1', TAKEN_AT)

    // Not a guess and not an optimistic default. 0 is what the borderline check
    // flags, which is the correct destination for a number nobody can justify.
    expect(snapshot.assets[0]?.dpiAtPrintSize).toBe(0)
  })

  it('records the EXIF-stripped original rather than the quarantined upload', async () => {
    const { scope } = makeScope(baseRows())
    const { snapshot } = await freezeDesign(scope, 'des_1', TAKEN_AT)

    // §43.5 — "a remake never depends on a derived asset" — so an original is
    // recorded. `clean_url`, because the quarantined copy may already have been
    // deleted and §10 lets nothing read it anyway.
    expect(snapshot.assets[0]?.originalKey).toBe('originals/ast_1.jpg')
    expect(snapshot.assets[0]?.printMasterKey).toBe('artefacts/print-masters/ast_1.tif')
  })

  it('falls back to the quarantine key when the pipeline has not promoted yet', async () => {
    const rows = baseRows()
    rows.assets[0]!['clean_url'] = null

    const { scope } = makeScope(rows)
    const { snapshot } = await freezeDesign(scope, 'des_1', TAKEN_AT)

    expect(snapshot.assets[0]?.originalKey).toBe('quarantine/ast_1.jpg')
  })

  it('refuses when a referenced asset was not supplied — a reference, not a copy', async () => {
    const rows = baseRows()
    rows.assets = []

    const { scope } = makeScope(rows)
    await expect(freezeDesign(scope, 'des_1', TAKEN_AT)).rejects.toThrow(/asset/i)
  })
})

describe('fonts (G4)', () => {
  it('copies the licence, including its expiry', async () => {
    const { scope } = makeScope(baseRows())
    const { snapshot } = await freezeDesign(scope, 'des_1', TAKEN_AT)

    expect(snapshot.fonts[0]).toEqual({
      family: 'Playfair Display',
      weight: '400',
      fileKey: 'fonts/playfair-400.woff2',
      licenceType: 'desktop+web',
      permitsEmbedding: true,
      permitsEmbroidery: false,
      // Copied, not resolved: a licence expiring in December must not
      // retroactively make an October order unprintable, but it must be visible
      // at production time that it has since lapsed.
      licenceExpiresAt: '2027-01-01T00:00:00.000Z',
    })
  })

  it('does not refuse a font that has no licence row', async () => {
    // `font_asset` is a licence register, populated as licences are bought. A
    // template may legitimately allow a system font. Refusing here would make an
    // unbought licence block a sale; E5.4 asks the question at production time,
    // where a person can answer it.
    const rows = baseRows()
    rows.fonts = []

    const { scope } = makeScope(rows)
    const { snapshot } = await freezeDesign(scope, 'des_1', TAKEN_AT)

    expect(snapshot.fonts).toEqual([])
  })
})

describe('the content hash', () => {
  it('is stable for the same artwork', async () => {
    const first = await freezeDesign(makeScope(baseRows()).scope, 'des_1', TAKEN_AT)
    const second = await freezeDesign(makeScope(baseRows()).scope, 'des_1', TAKEN_AT)

    // What makes `artefact.generate` idempotent — its policy in the worker tier
    // is `guarded_by_key`, and an unstable key is a second print file.
    expect(first.hash).toBe(second.hash)
  })

  it('changes when the artwork does', async () => {
    const changed = baseRows()
    ;(changed.designs[0]!['values'] as Record<string, Record<string, unknown>>)['area_name']![
      'text'
    ] = 'Ravi K'

    const before = await freezeDesign(makeScope(baseRows()).scope, 'des_1', TAKEN_AT)
    const after = await freezeDesign(makeScope(changed).scope, 'des_1', TAKEN_AT)

    expect(after.hash).not.toBe(before.hash)
  })
})

describe('missing rows', () => {
  it('refuses an order line naming a design that does not exist', async () => {
    const { scope } = makeScope(baseRows())
    await expect(freezeDesign(scope, 'des_missing', TAKEN_AT)).rejects.toBeInstanceOf(MedusaError)
  })
})

/* ========================================================================== *
 * READING IT BACK — the substitution this whole mechanism prevents
 * ========================================================================== */

describe('frozenDesignOf', () => {
  it('returns nothing for a line with no design', () => {
    expect(frozenDesignOf(null)).toBeNull()
    expect(frozenDesignOf({})).toBeNull()
    expect(frozenDesignOf({ design_id: '' })).toBeNull()
  })

  it('returns the frozen copy for a complete line', () => {
    const frozen = frozenDesignOf({
      design_id: 'des_1',
      design_snapshot: { schemaVersion: 1, designId: 'des_1' },
      snapshot_hash: 'abc',
    })

    expect(frozen?.hash).toBe('abc')
    expect(frozen?.snapshot.designId).toBe('des_1')
  })

  it('THROWS for a line that names a design and carries no snapshot', () => {
    /*
     * The most important assertion in this file.
     *
     * The tempting fallback is to re-derive the snapshot from the design and its
     * template — which is exactly the substitution §14.3 forbids: the template
     * read at proof time is the template *now*, not the one the customer bought
     * against. Throwing sends it to a person; falling back sends a plausible,
     * silently wrong proof to a customer.
     */
    expect(() => frozenDesignOf({ design_id: 'des_1' })).toThrow(/frozen snapshot/)
    expect(() =>
      frozenDesignOf({ design_id: 'des_1', design_snapshot: { a: 1 } }),
    ).toThrow(/frozen snapshot/)
  })
})

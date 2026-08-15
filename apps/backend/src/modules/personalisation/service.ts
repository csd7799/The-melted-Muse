import { MedusaError, MedusaService } from '@medusajs/framework/utils'
import {
  minResolutionForArea,
  type ArtefactType,
  type Charset,
  type PersonalisationArea as DomainArea,
  type PersonalisationTemplate as DomainTemplate,
  type TemplateStatus,
} from '@tmm/personalisation-core'

import { Design } from './models/design'
import { DesignAsset } from './models/design-asset'
import { FontAsset } from './models/font-asset'
import { PersonalisationArea } from './models/personalisation-area'
import { PersonalisationTemplate } from './models/personalisation-template'
import { TemplateSampleVerification } from './models/template-sample-verification'

/**
 * The personalisation module's persistence — roadmap **E4.1**.
 *
 * **It holds no personalisation rules.** What is valid, what it costs, and what
 * resolution an upload needs are all decided by `@tmm/personalisation-core`,
 * which is pure, zero-dependency and exhaustively tested — including the R7
 * attack suite that submits forged prices. This service reads rows, writes rows,
 * and maps between the two shapes.
 *
 * That mapping is the one thing here worth reading, and it is `toDomain` below.
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE MAPPING IS IN ONE PLACE
 *
 * Improvement **I3**: the same schema validates in the browser and on the
 * server. That only holds if both sides see the same template — and the browser
 * gets its copy over HTTP while the server gets its copy from these tables. Two
 * mappings would be two templates that agree until someone adds a constraint to
 * one of them.
 *
 * So `toDomain` is the only place a row becomes a `PersonalisationTemplate`, the
 * store route serialises *that* object to the browser, and the validation the
 * customer sees is the validation the server re-runs (§27.2).
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** What `createTemplateArea` needs. The pixel floor is computed, never supplied. */
export type NewAreaInput = {
  readonly template_id: string
  readonly name: string
  readonly type: 'text' | 'image'
  readonly x_mm: number
  readonly y_mm: number
  readonly width_mm: number
  readonly height_mm: number
  readonly rotation_deg?: number
  readonly position?: number
  readonly price_delta_minor?: number
  readonly optional?: boolean
  readonly max_characters?: number
  readonly allowed_charset?: Charset
  readonly allowed_fonts?: readonly string[]
  readonly allowed_colours?: readonly string[]
}

class PersonalisationModuleService extends MedusaService({
  PersonalisationTemplate,
  PersonalisationArea,
  Design,
  DesignAsset,
  // E5.11 (I6/G13) and E5.4 (G4). Both are properties of a *template*, read
  // before any order exists, which is why §5.2 files them here rather than in
  // the proofing module — see Migration20260808130000.
  TemplateSampleVerification,
  FontAsset,
}) {
  /**
   * Load a template in the shape the constraint engine and the pricing function
   * expect.
   *
   * THE ONLY ROW→DOMAIN MAPPING. See the header note on I3.
   *
   * Areas arrive in `position` order, which matters beyond cosmetics: §33.2
   * requires every studio action to be reachable through form controls, and the
   * tab order of those controls is this order.
   */
  async toDomain(templateId: string): Promise<DomainTemplate> {
    const [row] = await this.listPersonalisationTemplates({ id: templateId })

    if (row === undefined) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Personalisation template \`${templateId}\` does not exist.`,
      )
    }

    const areaRows = await this.listPersonalisationAreas(
      { template_id: templateId },
      { order: { position: 'ASC' } },
    )

    return {
      id: row.id,
      productId: row.product_id,
      artefactType: row.artefact_type as ArtefactType,
      status: row.status as TemplateStatus,
      requiredDpi: row.required_dpi,
      areas: areaRows.map((area) => this.areaToDomain(area)),
    }
  }

  /**
   * One area row → one member of the domain's discriminated union.
   *
   * The nullable columns are asserted rather than defaulted. A text area with no
   * `max_characters` is not "unlimited" — it is a row that should not exist, and
   * silently treating it as unlimited would disable §14.6's limit on exactly the
   * template someone mis-configured. The CHECK constraints in the migration make
   * this branch unreachable; this is the error message for the day something
   * reaches the table another way, which for §21.4's CSV import is a real path.
   */
  private areaToDomain(area: {
    id: string
    name: string
    type: string
    price_delta_minor: number
    optional: boolean
    max_characters: number | null
    allowed_charset: string | null
    allowed_fonts: unknown
    allowed_colours: unknown
    min_resolution_width_px: number | null
    min_resolution_height_px: number | null
  }): DomainArea {
    const base = {
      id: area.id,
      name: area.name,
      priceDeltaMinor: area.price_delta_minor,
      ...(area.optional ? { optional: true as const } : {}),
    }

    if (area.type === 'text') {
      if (area.max_characters === null || area.allowed_charset === null) {
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          `Text area \`${area.id}\` is missing max_characters or allowed_charset. An unconstrained ` +
            'text area is §14.6\'s limit silently disabled, so this refuses rather than defaulting.',
        )
      }

      return {
        ...base,
        type: 'text',
        maxCharacters: area.max_characters,
        allowedCharset: area.allowed_charset as Charset,
        allowedFonts: asStringArray(area.allowed_fonts, area.id, 'allowed_fonts'),
        allowedColours: asStringArray(area.allowed_colours, area.id, 'allowed_colours'),
      }
    }

    if (area.min_resolution_width_px === null || area.min_resolution_height_px === null) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `Image area \`${area.id}\` has no stored minimum resolution. It is computed at creation ` +
          'from the area size and the template DPI (§14.4 step 5); a null here means the row was ' +
          'written outside createTemplateArea.',
      )
    }

    return {
      ...base,
      type: 'image',
      minResolutionPx: {
        width: area.min_resolution_width_px,
        height: area.min_resolution_height_px,
      },
    }
  }

  /**
   * Create an area, computing its pixel floor rather than accepting one.
   *
   * §14.4 step 5's minimum resolution is arithmetic — the area's physical size
   * against the template's required DPI — and `minResolutionForArea` in
   * `@tmm/personalisation-core` is where that arithmetic lives, rounding up so
   * a file fractionally under the density is refused rather than printed soft.
   *
   * It is **not** a parameter. A hand-entered minimum is a number that is wrong
   * on the one template nobody re-checked, and it would be wrong in the direction
   * that costs a reprint.
   */
  async createTemplateArea(input: NewAreaInput): Promise<{ id: string }> {
    const [template] = await this.listPersonalisationTemplates({ id: input.template_id })

    if (template === undefined) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Personalisation template \`${input.template_id}\` does not exist.`,
      )
    }

    const geometry =
      input.type === 'image'
        ? minResolutionForArea({
            widthMm: input.width_mm,
            heightMm: input.height_mm,
            requiredDpi: template.required_dpi,
          })
        : null

    // An array of one, because the generated `create*` signature resolves its
    // single-object overload against the relation key (`template`) rather than
    // the column (`template_id`), and the array overload accepts the column.
    // Writing the column is what keeps this call readable next to the migration.
    const [created] = await this.createPersonalisationAreas([
      {
        template_id: input.template_id,
        name: input.name,
        type: input.type,
        x_mm: input.x_mm,
        y_mm: input.y_mm,
        width_mm: input.width_mm,
        height_mm: input.height_mm,
        rotation_deg: input.rotation_deg ?? 0,
        position: input.position ?? 0,
        price_delta_minor: input.price_delta_minor ?? 0,
        optional: input.optional ?? false,
        max_characters: input.max_characters ?? null,
        allowed_charset: input.allowed_charset ?? null,
        allowed_fonts: jsonArray(input.allowed_fonts),
        allowed_colours: jsonArray(input.allowed_colours),
        min_resolution_width_px: geometry?.width ?? null,
        min_resolution_height_px: geometry?.height ?? null,
      },
    ])

    if (created === undefined) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        'The area insert returned no row.',
      )
    }

    return { id: created.id }
  }

  /**
   * §14.3 — "later edits to the template must never alter what a placed order
   * looks like."
   *
   * Refuses any update to a design that has reached `ordered`. Deliberately
   * redundant with the trigger in the migration, and for the same reason the
   * compliance module states its own append-only refusals in TypeScript: the
   * trigger is the guarantee, this is the error message. A developer who tries
   * should learn why it is wrong at the call site, with a sentence, rather than
   * from a Postgres exception three layers away.
   */
  async assertDesignsMutable(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return

    const existing = await this.listDesigns({ id: [...ids] })
    const frozen = existing.filter((design) => design.status === 'ordered')

    if (frozen.length === 0) return

    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Design(s) ${frozen.map((design) => design.id).join(', ')} are attached to a placed order ` +
        'and are frozen (§14.3). What the customer approved must keep rendering and printing ' +
        'exactly as it did — editing the source document would rewrite the history the proof ' +
        'snapshot exists to preserve. Create a new design instead. The database enforces this ' +
        'with a trigger, so a write attempted around this check would fail there too.',
    )
  }

  /**
   * The sanctioned way to change a design's configuration.
   *
   * Guarded by `assertDesignsMutable`, so the §14.3 refusal arrives as a
   * sentence at the call site rather than as a Postgres exception three layers
   * away — the same division of labour the compliance module uses for its
   * append-only tables: the trigger is the guarantee, this is the message.
   */
  async updateDesignValues(
    id: string,
    patch: {
      /**
       * Shaped like `Record<string, AreaValue>` from `@tmm/personalisation-core`
       * — area id → the customer's value. Typed as a plain record here rather
       * than as `Design['values']` because this method persists whatever the
       * caller validated; the validation is the constraint engine's job and the
       * route calls it first. Typing it as the domain shape would imply this
       * method checks it, which it does not.
       */
      values?: Record<string, unknown>
      preview_url?: string | null
      status?: 'draft' | 'attached' | 'ordered'
    },
  ): Promise<void> {
    await this.assertDesignsMutable([id])
    await this.updateDesigns({ id, ...patch })
  }
}

/**
 * A JSON array, in the shape Medusa's DML will accept.
 *
 * `model.json()` is typed as `Record<string, unknown>` even though the
 * underlying column is `jsonb`, which holds any JSON value — an array included.
 * The allow-lists in §14.6 (fonts) and §5.1 (colour token names) are genuinely
 * arrays, and wrapping them in an object to satisfy a type would put a
 * meaningless key in the database forever.
 *
 * So the cast is here, in one named function, rather than repeated at each call
 * site. `asStringArray` below is the reader and validates on the way back out,
 * so the pair is symmetric: cast once going in, checked once coming out.
 */
function jsonArray(
  value: readonly string[] | undefined,
): Record<string, unknown> | null {
  if (value === undefined) return null
  return [...value] as unknown as Record<string, unknown>
}

/** JSON columns arrive as `unknown`; a bad shape is our data being wrong, not a default. */
function asStringArray(value: unknown, areaId: string, column: string): readonly string[] {
  if (value === null || value === undefined) return []

  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Area \`${areaId}\` has a malformed \`${column}\`; expected an array of strings.`,
    )
  }

  return value as readonly string[]
}

export default PersonalisationModuleService

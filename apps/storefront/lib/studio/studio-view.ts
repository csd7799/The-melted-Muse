import type {
  AreaGeometryMm,
  Charset,
  PersonalisationArea,
  PersonalisationTemplate,
  PrintAreaPlacement,
  PrintSizeMm,
  TemplateStatus,
} from '@tmm/personalisation-core';

/**
 * The studio's data contract (§19, roadmap E4.5).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE TEMPLATE IS KEPT AS THE DOMAIN OBJECT, NOT FLATTENED INTO VIEW PROPS
 *
 * `StudioView.template` is a `PersonalisationTemplate` from
 * `@tmm/personalisation-core` — the exact type `validateDesign` takes — and that
 * is the single most important decision in this file.
 *
 * Improvement **I3** is that the same engine validates in the browser and on the
 * server, which is what makes §27.2's "validate again on the server" structural
 * rather than a matter of discipline. That only holds if the browser's copy of
 * the template *is* a template. The moment this file flattens it into
 * `{ maxChars, fonts, colours }` view props, the studio has to re-implement the
 * character limit, the charset rule and the emoji exclusion in its components —
 * and those re-implementations are a second constraint engine that will drift
 * from the first.
 *
 * So the mapping below translates naming (snake_case wire → camelCase domain)
 * and nothing else. It adds no rule and drops no constraint.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * GEOMETRY IS SEPARATE FROM CONSTRAINTS, AND THAT SPLIT IS THE DOMAIN'S
 *
 * `PersonalisationArea` carries what is *allowed* — characters, charset, fonts,
 * colours, minimum resolution. It deliberately carries no position, because
 * `validateDesign` has no opinion about where an area sits. The preview does, so
 * the millimetres arrive alongside in `geometry`, keyed by area id.
 *
 * @see §19  Mobile-first studio: preview above, controls below, no pinch-to-position
 * @see §14.6 Emoji excluded at the charset level, never by a filter
 * @see §33.2 Every action available through form controls
 */

/** The photograph the preview composites over. Dimensions are required — §29.1's CLS budget. */
export interface StudioImage {
  readonly src: string;
  /** §33.2 — describes the product, not the file. */
  readonly alt: string;
  readonly width: number;
  readonly height: number;
}

export interface StudioView {
  readonly product: {
    readonly id: string;
    readonly handle: string;
    readonly name: string;
  };

  /** The domain object, unflattened. See the header. */
  readonly template: PersonalisationTemplate;

  readonly print: PrintSizeMm;

  /**
   * Null when the template names no base image and the product has no clean
   * product shot.
   *
   * The studio then renders its controls with no preview and says so, rather
   * than compositing over a placeholder — a grey box with somebody's daughter's
   * name on it is worse than the honest sentence, and §14.5's proof is the real
   * guarantee either way.
   */
  readonly baseImage: StudioImage | null;

  /** Null when the template has no measured placement. No placement, no preview. */
  readonly placement: PrintAreaPlacement | null;

  /** Area id → its box within the print, in millimetres. */
  readonly geometry: Readonly<Record<string, AreaGeometryMm>>;

  /**
   * Areas whose box overruns the print — a misconfigured template.
   *
   * Surfaced rather than swallowed. The preview renders them truthfully, sliding
   * off the product, and this is what lets the page say why instead of looking
   * like a rendering bug.
   */
  readonly overrunningAreaIds: readonly string[];
}

/* ========================================================================== *
 * THE WIRE
 * ========================================================================== */

/** `GET /store/personalisation/studio/:handle`, as published. */
export interface StoreStudioPayload {
  product: { id: string; handle: string; name: string };
  template: {
    id: string;
    status: string;
    artefact_type: string;
    required_dpi: number;
    print_width_mm: number;
    print_height_mm: number;
  };
  base_image: {
    url: string;
    alt_text: string;
    width_px: number;
    height_px: number;
  } | null;
  placement: {
    left_pct: number;
    top_pct: number;
    width_pct: number;
    height_pct: number;
    rotation_deg: number;
  } | null;
  areas: StoreStudioArea[];
}

export interface StoreStudioArea {
  id: string;
  name: string;
  type: string;
  price_delta_minor: number;
  optional: boolean;
  geometry: {
    x_mm: number;
    y_mm: number;
    width_mm: number;
    height_mm: number;
    rotation_deg: number;
  } | null;
  fits_print: boolean;
  max_characters?: number;
  allowed_charset?: string;
  allowed_fonts?: string[];
  allowed_colours?: string[];
  min_resolution_px?: { width: number; height: number };
}

/**
 * Wire → view.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A MALFORMED AREA THROWS RATHER THAN BEING DROPPED
 *
 * The tempting alternative is to filter out an area the payload describes
 * incompletely — a text area with no `max_characters`, an image area with no
 * `min_resolution_px` — and render the rest. It is wrong here, and specifically
 * so: a dropped area is a field the customer never sees, on a product whose
 * template says it exists. They design around the gap, approve a proof that is
 * missing a line, and the discrepancy surfaces in production.
 *
 * The backend's `areaToDomain` refuses these same shapes for the same stated
 * reason: a text area with no limit is "§14.6's limit silently disabled", not an
 * unlimited one. This is the browser's half of that refusal.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function toStudioView(payload: StoreStudioPayload): StudioView {
  const geometry: Record<string, AreaGeometryMm> = {};
  const overrunning: string[] = [];

  const areas = payload.areas.map((area): PersonalisationArea => {
    if (area.geometry !== null) {
      geometry[area.id] = {
        xMm: area.geometry.x_mm,
        yMm: area.geometry.y_mm,
        widthMm: area.geometry.width_mm,
        heightMm: area.geometry.height_mm,
        rotationDeg: area.geometry.rotation_deg,
      };
    }

    if (!area.fits_print) {
      overrunning.push(area.id);
    }

    const base = {
      id: area.id,
      name: area.name,
      priceDeltaMinor: area.price_delta_minor,
      // Spread rather than `optional: area.optional`, because
      // `exactOptionalPropertyTypes` makes an explicit `undefined` a different
      // thing from an absent key, and the domain's `optional?: boolean` means
      // absent.
      ...(area.optional ? { optional: true as const } : {}),
    };

    if (area.type === 'text') {
      if (area.max_characters === undefined || area.allowed_charset === undefined) {
        throw new StudioPayloadError(
          `Text area \`${area.id}\` arrived without a character limit or charset. An ` +
            'unconstrained text area is §14.6\'s limit silently disabled, so the studio refuses ' +
            'to render it rather than offering a field the server will reject.',
        );
      }

      return {
        ...base,
        type: 'text',
        maxCharacters: area.max_characters,
        allowedCharset: area.allowed_charset as Charset,
        allowedFonts: area.allowed_fonts ?? [],
        allowedColours: area.allowed_colours ?? [],
      };
    }

    if (area.min_resolution_px === undefined) {
      throw new StudioPayloadError(
        `Image area \`${area.id}\` arrived without a minimum resolution. It is derived from the ` +
          'area\'s physical size and the template\'s DPI (§14.4 step 5); its absence means the ' +
          'row was written outside `createTemplateArea`, and rendering an upload field without ' +
          'it would accept a photograph that cannot print.',
      );
    }

    return {
      ...base,
      type: 'image',
      minResolutionPx: {
        width: area.min_resolution_px.width,
        height: area.min_resolution_px.height,
      },
    };
  });

  return {
    product: payload.product,

    template: {
      id: payload.template.id,
      productId: payload.product.id,
      artefactType: payload.template.artefact_type as PersonalisationTemplate['artefactType'],
      status: payload.template.status as TemplateStatus,
      requiredDpi: payload.template.required_dpi,
      areas,
    },

    print: {
      printWidthMm: payload.template.print_width_mm,
      printHeightMm: payload.template.print_height_mm,
    },

    baseImage:
      payload.base_image === null
        ? null
        : {
            src: payload.base_image.url,
            alt: payload.base_image.alt_text,
            width: payload.base_image.width_px,
            height: payload.base_image.height_px,
          },

    placement:
      payload.placement === null
        ? null
        : {
            leftPct: payload.placement.left_pct,
            topPct: payload.placement.top_pct,
            widthPct: payload.placement.width_pct,
            heightPct: payload.placement.height_pct,
            rotationDeg: payload.placement.rotation_deg,
          },

    geometry,
    overrunningAreaIds: overrunning,
  };
}

export class StudioPayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StudioPayloadError';
  }
}

/**
 * Can this view actually show a preview?
 *
 * Both halves or neither — §19's "composited over a real product photograph"
 * needs a photograph *and* the measurement of where the print sits on it, and
 * one without the other composites nothing.
 */
export function canPreview(view: StudioView): boolean {
  return view.baseImage !== null && view.placement !== null;
}

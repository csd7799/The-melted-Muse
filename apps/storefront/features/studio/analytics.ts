/**
 * The studio's four events — **E4.10**, §34.1.
 *
 * > E4.10: "Analytics events: `personalisation_started`, `_field_completed`,
 * >  `_upload`, `_completed`."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY FOUR EVENTS AND NOT ONE "STUDIO USED"
 *
 * They are a funnel, and the funnel is the point. §41.1 calls the studio "the
 * most likely source of overrun in this project" and §19 calls it the
 * interaction that sells the product; the question the business will actually
 * ask is *where people stop*. One event answers "did anyone open it". Four
 * answer "they open it, they type the name, and then two thirds of them never
 * finish the photograph" — which is a thing you can go and fix.
 *
 * `_upload` is deliberately its own step rather than a kind of
 * `_field_completed`, because §14.4's eight-step pipeline sits behind it. An
 * upload that fails at the scan and an upload the customer abandoned mid-choose
 * look identical from a field-completion event, and they need completely
 * different responses.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NOTHING HERE CARRIES WHAT THE CUSTOMER TYPED
 *
 * Not the name, not the message, not the file name. §19's redaction list exists
 * because people put private things in free-text fields, and an analytics
 * payload is the least controlled place in the system — it leaves our origin, it
 * is retained by a third party on their schedule, and it is not covered by the
 * §30.3 purge. What is measured is **shape**: which area, what type, how many
 * characters, whether it passed. `charCount` is a number; the string it came
 * from never leaves the browser.
 *
 * NO MONEY, EITHER — AND WHERE IT APPEARS IT IS INTEGER PAISE. §43.4 extends the
 * money rule to analytics payloads in as many words. The studio has no total to
 * report (the server owns it, §27.2), so the only figure below is an area's own
 * `priceDeltaMinor`, which the PDP already showed the customer.
 */

export const STUDIO_EVENTS = {
  /** The studio rendered and the customer can interact. Fired once per session in the studio. */
  STARTED: 'personalisation_started',
  /** One area went from empty to filled — or from filled to a different value that validates. */
  FIELD_COMPLETED: 'personalisation_field_completed',
  /** An upload finished §14.4's pipeline, or stopped in it. Both are reported. */
  UPLOAD: 'personalisation_upload',
  /** The design validated and was saved. The end of the funnel. */
  COMPLETED: 'personalisation_completed',
} as const;

export type StudioEventName = (typeof STUDIO_EVENTS)[keyof typeof STUDIO_EVENTS];

/** Every payload carries these, so a funnel can be assembled without a join. */
interface StudioEventBase {
  readonly template_id: string;
  readonly product_handle: string;
}

export type StudioEvent =
  | (StudioEventBase & {
      readonly name: typeof STUDIO_EVENTS.STARTED;
      /** How many areas this template asks for — the denominator of the funnel. */
      readonly area_count: number;
      /** Whether §19's composited preview is actually available. See below. */
      readonly has_preview: boolean;
    })
  | (StudioEventBase & {
      readonly name: typeof STUDIO_EVENTS.FIELD_COMPLETED;
      readonly area_id: string;
      readonly area_type: 'text' | 'image';
      /** Length only. Never the text. See the header. */
      readonly char_count?: number;
      /** Integer paise (§43.4). The figure the PDP already showed. */
      readonly price_delta_minor: number;
    })
  | (StudioEventBase & {
      readonly name: typeof STUDIO_EVENTS.UPLOAD;
      readonly area_id: string;
      /**
       * `ready`, or the pipeline halt code that stopped it.
       *
       * The halt codes are the interesting values and the reason this is not a
       * boolean: `transcode_unavailable` on a fifth of uploads is OQ23 costing
       * real sales, `content_refused` is customers renaming files, `infected` is
       * something else entirely. A `success: false` collapses all three.
       */
      readonly outcome: string;
      /** Milliseconds from the file being chosen to the pipeline settling. */
      readonly duration_ms: number;
    })
  | (StudioEventBase & {
      readonly name: typeof STUDIO_EVENTS.COMPLETED;
      readonly design_id: string;
      readonly area_count: number;
      /** Seconds in the studio. The number that says whether §19's flow is working. */
      readonly elapsed_seconds: number;
    });

/**
 * Where an event goes.
 *
 * A port, for the same reason the upload pipeline has four: no analytics
 * provider is chosen (§34.1 names the events, not the vendor), and adding one is
 * an approved decision. The default sink below drops events rather than
 * buffering them — see its note.
 */
export type StudioAnalyticsSink = (event: StudioEvent) => void;

let sink: StudioAnalyticsSink | null = null;

/** Bind the real sink. Called once, from the app's analytics bootstrap. */
export function setStudioAnalyticsSink(next: StudioAnalyticsSink | null): void {
  sink = next;
}

/**
 * Report an event.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * IT SWALLOWS EVERYTHING, AND THAT IS NOT LAZINESS
 *
 * An analytics provider that throws — a blocked script, an ad blocker, a CSP
 * refusal, a network partition — must not be able to break the studio. The
 * customer is mid-way through configuring a gift; losing that to a measurement
 * call is the single worst trade available on this surface, and it is a common
 * one because analytics snippets are third-party code running inside our own
 * event handlers.
 *
 * The cost is that a broken sink is silent. That is the right way round: §34's
 * numbers being wrong is a reporting problem, and the studio failing is a
 * revenue one.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function reportStudioEvent(event: StudioEvent): void {
  if (sink === null) return;

  try {
    sink(event);
  } catch {
    // Deliberately swallowed. See above.
  }
}

/**
 * `has_preview` — whether the customer is actually seeing §19's composite.
 *
 * On the `started` event rather than derived later, because it changes what
 * every other number in the funnel means. A template with no measured placement
 * shows controls and no picture, and if those sessions convert at half the rate
 * that is not a UX finding about the form — it is a missing measurement on one
 * template, and it is fixable in ten minutes by whoever set it up.
 *
 * Without this flag the two populations are averaged together and the signal
 * disappears into the mean.
 */
export function startedEvent(input: {
  readonly templateId: string;
  readonly productHandle: string;
  readonly areaCount: number;
  readonly hasPreview: boolean;
}): StudioEvent {
  return {
    name: STUDIO_EVENTS.STARTED,
    template_id: input.templateId,
    product_handle: input.productHandle,
    area_count: input.areaCount,
    has_preview: input.hasPreview,
  };
}

export function fieldCompletedEvent(input: {
  readonly templateId: string;
  readonly productHandle: string;
  readonly areaId: string;
  readonly areaType: 'text' | 'image';
  readonly priceDeltaMinor: number;
  readonly charCount?: number;
}): StudioEvent {
  return {
    name: STUDIO_EVENTS.FIELD_COMPLETED,
    template_id: input.templateId,
    product_handle: input.productHandle,
    area_id: input.areaId,
    area_type: input.areaType,
    price_delta_minor: input.priceDeltaMinor,
    // Spread, not `charCount: input.charCount` — `exactOptionalPropertyTypes`
    // makes an explicit `undefined` a different thing from an absent key, and an
    // image area genuinely has no character count rather than one that is
    // unknown.
    ...(input.charCount === undefined ? {} : { char_count: input.charCount }),
  };
}

export function uploadEvent(input: {
  readonly templateId: string;
  readonly productHandle: string;
  readonly areaId: string;
  readonly outcome: string;
  readonly durationMs: number;
}): StudioEvent {
  return {
    name: STUDIO_EVENTS.UPLOAD,
    template_id: input.templateId,
    product_handle: input.productHandle,
    area_id: input.areaId,
    outcome: input.outcome,
    duration_ms: Math.round(input.durationMs),
  };
}

export function completedEvent(input: {
  readonly templateId: string;
  readonly productHandle: string;
  readonly designId: string;
  readonly areaCount: number;
  readonly elapsedMs: number;
}): StudioEvent {
  return {
    name: STUDIO_EVENTS.COMPLETED,
    template_id: input.templateId,
    product_handle: input.productHandle,
    design_id: input.designId,
    area_count: input.areaCount,
    elapsed_seconds: Math.round(input.elapsedMs / 1000),
  };
}

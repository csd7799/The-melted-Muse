'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@tmm/ui/button';
import { validateDesign, type AreaValue, type ImageValue, type TextValue } from '@tmm/personalisation-core';

import type { Currency } from '@tmm/ui/money';
import { canPreview, type StudioView } from '@/lib/studio/studio-view.ts';

import {
  completedEvent,
  fieldCompletedEvent,
  reportStudioEvent,
  startedEvent,
  uploadEvent,
} from './analytics.ts';
import { ImageControl } from './image-control.tsx';
import { Preview } from './preview.tsx';
import { completionOf, configurationSummary, violationSummary } from './summary.ts';
import { TextControl } from './text-control.tsx';

/**
 * The personalisation studio — **E4.5**, §19.
 *
 * > §19: "a live preview composited over a real product photograph — **mobile
 * >  first, preview above, controls below**, no pinch-to-position."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * "PREVIEW ABOVE, CONTROLS BELOW" IS DOM ORDER, NOT A BREAKPOINT
 *
 * The preview is first in the document and the controls follow, at every
 * viewport. On a wide screen they sit side by side — but by grid *placement*,
 * with nothing reordered.
 *
 * That distinction is the whole of §33.1's "meaningful sequence": a screen
 * reader, a keyboard tab order and a stylesheet-disabled render all follow the
 * DOM, so a layout that reorders visually gives three different customers three
 * different experiences of the same page. It is the same rule the PDP holds to
 * (see `features/product/layout.ts`), and this is the surface where it matters
 * most — §33.2 names the studio as the hardest one on the site, and risk **R10**
 * carries it.
 *
 * On a phone, "preview above" is also just correct: the customer's thumb is on
 * the keyboard and their eyes are above it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THE ENGINE RUNS HERE — THE SAME ENGINE (I3)
 *
 * `validateDesign` from `@tmm/personalisation-core`, on the template object the
 * server serialised from `toDomain`. Not a copy of the rules, not a Zod schema
 * generated from a description of them: the function. So the violations the
 * customer sees as they type are the violations `/validate` returns, and the
 * ones `/designs` refuses to write on. §27.2's "validate again on the server" is
 * structural here rather than a matter of discipline, and there is no second
 * implementation to drift.
 *
 * IT VALIDATES LOCALLY AND SAVES REMOTELY, AND ONLY THE SECOND ONE COUNTS.
 * Nothing below trusts its own answer. `POST /store/personalisation/designs`
 * re-runs the whole thing server-side and answers 422 with violations if it
 * disagrees — which it will, for instance, when a template changed while this
 * tab sat open.
 */

export interface StudioProps {
  readonly view: StudioView;
  readonly currency: Currency;
  /** Where to go once the design is saved. The cart takes it from there (G2). */
  readonly returnHref: string;
}

export function Studio({ view, currency, returnHref }: StudioProps) {
  const [values, setValues] = useState<Readonly<Record<string, AreaValue>>>({});
  const [imagePreviews, setImagePreviews] = useState<Readonly<Record<string, string>>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const openedAt = useRef(Date.now());
  const reportedAreas = useRef(new Set<string>());

  /* ── E4.10: the funnel starts here ─────────────────────────────────────── */

  useEffect(() => {
    reportStudioEvent(
      startedEvent({
        templateId: view.template.id,
        productHandle: view.product.handle,
        areaCount: view.template.areas.length,
        hasPreview: canPreview(view),
      }),
    );
  }, [view]);

  /*
   * Object URLs are revoked when this unmounts.
   *
   * Each is a reference to a file the browser is holding in memory — up to 15 MB
   * apiece (C2). On a phone, a customer who opens the studio, changes their mind
   * about the photograph four times and leaves would otherwise strand 60 MB
   * until the tab is closed, on the device least able to spare it.
   */
  useEffect(() => {
    const urls = Object.values(imagePreviews);
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [imagePreviews]);

  /* ── The engine (I3) ───────────────────────────────────────────────────── */

  const result = useMemo(
    () => validateDesign(view.template, { id: 'unsaved', templateId: view.template.id, values }),
    [view.template, values],
  );

  const byArea = useMemo(() => {
    const grouped = new Map<string, typeof result.violations>();
    for (const violation of result.violations) {
      grouped.set(violation.areaId, [...(grouped.get(violation.areaId) ?? []), violation]);
    }
    return grouped;
  }, [result]);

  const completion = completionOf(view.template, values);
  const summary = configurationSummary(view.template, values);
  const problems = violationSummary(view.template, result.violations);

  /* ── Changes ───────────────────────────────────────────────────────────── */

  function setArea(areaId: string, next: AreaValue): void {
    setValues((previous) => ({ ...previous, [areaId]: next }));

    /*
     * E4.10 — reported once per area, on first completion.
     *
     * Not on every keystroke: `_field_completed` is a funnel step, and firing it
     * per character turns the denominator of every later ratio into a typing
     * speed. "First time this area became non-empty" is the event the question
     * is actually about.
     */
    const area = view.template.areas.find((candidate) => candidate.id === areaId);
    if (area === undefined || reportedAreas.current.has(areaId)) return;

    const filled = next.type === 'text' ? next.text.trim() !== '' : next.scanStatus === 'clean';
    if (!filled) return;

    reportedAreas.current.add(areaId);
    reportStudioEvent(
      fieldCompletedEvent({
        templateId: view.template.id,
        productHandle: view.product.handle,
        areaId,
        areaType: area.type,
        priceDeltaMinor: area.priceDeltaMinor,
        // Length only. The string never leaves the browser — see `analytics.ts`.
        ...(next.type === 'text' ? { charCount: next.text.length } : {}),
      }),
    );
  }

  /* ── Saving ────────────────────────────────────────────────────────────── */

  async function save(): Promise<void> {
    /*
     * Pressing submit on an invalid design is a *question*, and this is the
     * answer. The live region below already carries every problem and its
     * remedy; this stops the request without silently doing nothing, which is
     * what a disabled button would have done. See the note on the button.
     */
    if (!result.valid) {
      setSaveError(
        result.violations.length === 1
          ? 'There is one thing to fix before we can save this.'
          : `There are ${String(result.violations.length)} things to fix before we can save this.`,
      );
      return;
    }

    setSaving(true);
    setSaveError(null);

    try {
      const backendUrl =
        process.env['NEXT_PUBLIC_MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000';
      const key = process.env['NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY'];

      const response = await fetch(`${backendUrl}/store/personalisation/designs`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(key === undefined ? {} : { 'x-publishable-api-key': key }),
        },
        /*
         * The wire shape, not the domain shape — an image area sends an
         * `asset_id` and nothing else. Every property the engine decides on
         * (dimensions, size, scan status, moderation status) is read from
         * `design_asset` server-side, because a request claiming
         * `scanStatus: 'clean'` and a 4000×4000 size would otherwise sail
         * through validation regardless of what was uploaded (§27.2).
         *
         * And no price. `readDesignInput` refuses a body containing one — the
         * contract says so in as many words, "so that an attempt is visible
         * rather than silent" (risk R7).
         */
        body: JSON.stringify({
          template_id: view.template.id,
          values: Object.fromEntries(
            Object.entries(values).map(([areaId, value]) => [
              areaId,
              value.type === 'text'
                ? { type: 'text', text: value.text, font: value.font, colour: value.colour }
                : { type: 'image', asset_id: value.assetId },
            ]),
          ),
        }),
      });

      if (response.status === 422) {
        const body = (await response.json()) as { message: string };
        // The server disagreed with the browser's copy of the engine — which
        // happens when a template changed while this tab was open. Its answer
        // wins, and the live region below announces the detail.
        setSaveError(body.message);
        return;
      }

      if (!response.ok) {
        setSaveError('We could not save your design just now. Please try again.');
        return;
      }

      const design = (await response.json()) as { id: string };

      reportStudioEvent(
        completedEvent({
          templateId: view.template.id,
          productHandle: view.product.handle,
          designId: design.id,
          areaCount: view.template.areas.length,
          elapsedMs: Date.now() - openedAt.current,
        }),
      );

      // A full navigation rather than a router push: the design id has to reach
      // the PDP's add-to-cart, and the studio is deliberately a separate bundle
      // (E4.9) that should not be kept alive behind the page that follows it.
      window.location.assign(`${returnHref}?design=${encodeURIComponent(design.id)}`);
    } finally {
      setSaving(false);
    }
  }

  /* ── Render ────────────────────────────────────────────────────────────── */

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      {/*
        FIRST IN THE DOM, at every viewport. On a wide screen the grid places the
        controls beside it; nothing is reordered. See the header.
      */}
      <div className="lg:sticky lg:top-4 lg:self-start">
        <Preview view={view} values={values} imagePreviews={imagePreviews} />
      </div>

      <form
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className="font-body text-body-sm text-text-muted">
          {completion.done} of {completion.total} filled in.
        </p>

        {view.template.areas.map((area) => (
          <div key={area.id}>
            {area.type === 'text' ? (
              <TextControl
                area={area}
                value={values[area.id] as TextValue | undefined}
                violations={byArea.get(area.id) ?? []}
                currency={currency}
                onChange={(next) => {
                  setArea(area.id, next);
                }}
              />
            ) : (
              <ImageControl
                area={area}
                value={values[area.id] as ImageValue | undefined}
                violations={byArea.get(area.id) ?? []}
                currency={currency}
                onUploaded={(value, objectUrl) => {
                  setImagePreviews((previous) => {
                    // Revoke the one being replaced, immediately. The unmount
                    // cleanup above cannot see it once it has been overwritten.
                    const stale = previous[value.assetId];
                    if (stale !== undefined) URL.revokeObjectURL(stale);
                    return { ...previous, [value.assetId]: objectUrl };
                  });
                  setArea(area.id, value);
                }}
                onOutcome={(outcome) => {
                  reportStudioEvent(
                    uploadEvent({
                      templateId: view.template.id,
                      productHandle: view.product.handle,
                      areaId: area.id,
                      outcome: outcome.result,
                      durationMs: outcome.durationMs,
                    }),
                  );
                }}
              />
            )}
          </div>
        ))}

        {saveError !== null ? (
          <p role="alert" className="font-body text-body-sm text-text-body">
            {saveError}
          </p>
        ) : null}

        {/*
          ─────────────────────────────────────────────────────────────────────
          THE BUTTON IS NEVER DISABLED, INCLUDING WHEN THE DESIGN IS INVALID
          ─────────────────────────────────────────────────────────────────────

          Disabling submit until every field validates is the standard pattern
          and it is wrong on this surface, for two separate reasons.

          A disabled button is removed from the tab order — `Button`'s own
          `loading` prop exists because of that, and its note says it: a customer
          who tabbed to it loses their place and hears nothing explaining why.

          The larger reason is that a disabled submit answers the wrong question.
          The customer's question is "why can't I continue?", and a control that
          simply does not respond answers it with silence. Pressing it and being
          told — in a live region, with the problem *and* the remedy for each
          field (§33.2) — is the interaction that actually helps.

          `loading` rather than `disabled` for the in-flight state, for the same
          tab-order reason; it suppresses the click itself.
        */}
        <Button type="submit" loading={saving} loadingLabel="Saving your design">
          Save and continue
        </Button>

        {/*
          E4.8 / §33.2 — the live text summary.

          `polite`, and after the controls in the DOM: an assertive region would
          interrupt the customer's own typing echo, and a region placed before
          the fields would be re-read on the way to every one of them.

          `sr-only` because it is the *equivalent* of the preview, not an
          addition to it. A sighted customer already has the picture; rendering
          the same thing as a paragraph of prose beside it would be noise for
          them and would tempt somebody to shorten it later for tidiness.
        */}
        <p aria-live="polite" className="sr-only">
          {problems === '' ? summary : `${summary} ${problems}`}
        </p>
      </form>
    </div>
  );
}

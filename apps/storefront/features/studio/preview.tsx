import { previewBoxFor, textHeightPct, type AreaValue } from '@tmm/personalisation-core';

import type { StudioView } from '@/lib/studio/studio-view.ts';

/**
 * §19's live preview — the customer's name, on a real photograph.
 *
 * > §19: "a live preview composited over a real product photograph — **mobile
 * >  first, preview above, controls below, no pinch-to-position**."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * NOT A CANVAS
 *
 * The obvious implementation is `<canvas>`: draw the photograph, draw the text
 * on top. It is what most personalisation studios do and it is the wrong choice
 * here, for three reasons that all point the same way.
 *
 * **Accessibility.** A canvas is one opaque node. §33.2 makes the studio the
 * hardest surface on the site for accessibility (risk R10), and a canvas hands a
 * screen-reader user nothing at all — no text, no structure, not even a
 * selectable string. The DOM version below is read by `configurationSummary`
 * into a live region *and* is inspectable, which matters when a customer is
 * proofreading a name.
 *
 * **Fonts.** Canvas text needs the font loaded before it draws, or it silently
 * paints a fallback and never repaints. That failure looks like "the preview
 * shows the wrong font", it only happens on a cold cache, and it is invisible in
 * development. CSS `font-display` handles the same case by rendering the real
 * font when it arrives, in every browser, for free.
 *
 * **Weight.** §29.2 budgets the JavaScript and risk **R8** is "the studio bundle
 * breaks the budget". Positioned DOM costs no library; a canvas compositor costs
 * text measurement, wrapping, and DPI handling — all of which browsers already
 * have.
 *
 * The trade is real and worth stating: this preview is an *approximation* of the
 * print. A browser's letter spacing is not a print engine's. That is exactly why
 * §14.5 exists — the customer approves a **proof**, rendered by the same
 * pipeline that produces the artefact, before anything is made. This is the
 * shopping aid; the proof is the promise.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NO PINCH-TO-POSITION, AND IT IS NOT A MISSING FEATURE
 *
 * Nothing here is draggable, and there is no gesture handler. §19 rules it out
 * and §14.3 is why: the template's areas are what the print specification
 * guarantees can be produced, inside bleed and safe margins. A customer-chosen
 * position is one nobody verified, and it reaches the proofing queue as a change
 * request every single time.
 *
 * NO `'use client'` OF ITS OWN, AND IT IS STILL PART OF THE CLIENT BUNDLE.
 *
 * Worth being exact about, because the absence of the directive is easy to
 * misread as "this stays on the server". It does not: `Studio` is a client
 * component and imports this, so React pulls it across the boundary with it.
 *
 * What the missing directive buys is that this file adds no *second* boundary
 * and holds no state — no `useState`, no `useEffect`, no event handler. Every
 * value it renders is a prop, so it re-renders as its parent does and there is
 * nothing here to hydrate independently. That keeps it cheap on the route whose
 * LCP element it contains (§29.2), and it keeps the whole preview a pure
 * function of `(view, values)`, which is what makes it reviewable against the
 * proof renderer.
 */

export interface PreviewProps {
  readonly view: StudioView;
  readonly values: Readonly<Record<string, AreaValue>>;
  /**
   * Asset id → an object URL for the file **in this browser**.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * THE PHOTOGRAPH IN THE PREVIEW IS THE CUSTOMER'S OWN COPY, NOT OURS
   *
   * The alternative is to serve the processed derivative back: a signed read
   * against the private `uploads-clean` bucket, once §14.4 step 7 has produced
   * it. Every part of that is worse here.
   *
   * It cannot be shown until the whole eight-step pipeline finishes, which
   * includes a ClamAV round trip and a vendor moderation call — so the customer
   * watches an empty frame for seconds after choosing a photograph, during the
   * one interaction §19 says sells the product. It needs a signed-read endpoint
   * on a bucket whose entire posture is "no read by anyone" until clean (§10).
   * And it costs a full round trip for bytes the browser is already holding.
   *
   * `URL.createObjectURL(file)` is instant, needs no endpoint, and is *more*
   * honest: it is literally the file they chose. Nothing is served from our
   * origin, so §14.4's "scanned before it is ever served" is untouched — there
   * is nothing to serve.
   *
   * What it is not is a rendering of the print. That is the proof (§14.5), and
   * the caption says so.
   * ───────────────────────────────────────────────────────────────────────────
   */
  readonly imagePreviews: Readonly<Record<string, string>>;
}

export function Preview({ view, values, imagePreviews }: PreviewProps) {
  const { baseImage, placement } = view;

  if (baseImage === null || placement === null) {
    return <PreviewUnavailable />;
  }

  return (
    <figure className="m-0">
      <div
        className="relative overflow-hidden rounded-md bg-surface-card"
        /*
         * The aspect ratio comes from the photograph's own dimensions, so the
         * box is reserved before the bytes arrive — §29.1's CLS budget, and on
         * this route the shift would be under the customer's own controls.
         */
        style={{ aspectRatio: `${String(baseImage.width)} / ${String(baseImage.height)}` }}
      >
        {/*
          A plain `<img>`, not `next/image`.

          The source is a signed or CDN URL from the catalogue, and `next/image`
          would proxy it through the optimiser — which on this route buys little
          (the photograph is already sized for the shoot) and costs a round trip
          on the LCP element of a cold navigation. `fetchPriority="high"` is the
          part that actually matters here.
        */}
        <img
          src={baseImage.src}
          alt={baseImage.alt}
          width={baseImage.width}
          height={baseImage.height}
          fetchPriority="high"
          decoding="async"
          className="h-full w-full object-cover"
        />

        {view.template.areas.map((area) => {
          const geometry = view.geometry[area.id];
          const value = values[area.id];

          if (geometry === undefined || value === undefined) return null;

          const box = previewBoxFor({ area: geometry, print: view.print, placement });
          const localSrc = value.type === 'image' ? imagePreviews[value.assetId] : undefined;

          return (
            <div
              key={area.id}
              /*
               * `container-type: size` is what lets the lettering be sized in
               * `cqh` — a percentage of this box's own height — with no
               * measurement, no layout effect and no frame where the text is the
               * wrong size. See `textHeightPct`.
               */
              className="absolute flex items-center justify-center overflow-hidden [container-type:size]"
              style={{
                left: `${String(box.leftPct)}%`,
                top: `${String(box.topPct)}%`,
                width: `${String(box.widthPct)}%`,
                height: `${String(box.heightPct)}%`,
                transform: `rotate(${String(box.rotationDeg)}deg)`,
              }}
              /*
               * Hidden from assistive technology, and that is deliberate rather
               * than an oversight. The composite is decorative *as a tree* — a
               * screen reader walking these boxes would read the name with no
               * indication of which field it came from, out of tab order, and
               * again on every keystroke. The accessible version of this picture
               * is the live text summary (E4.8), which says which area each value
               * belongs to and what state it is in.
               */
              aria-hidden="true"
            >
              {/*
                Spread rather than `localSrc={localSrc}`, because
                `exactOptionalPropertyTypes` makes an explicit `undefined` a
                different thing from an absent prop — and absent is what "this
                browser is not holding the file" means.
              */}
              <AreaContent value={value} {...(localSrc === undefined ? {} : { localSrc })} />
            </div>
          );
        })}
      </div>

      <figcaption className="mt-2 font-body text-body-sm text-text-muted">
        {/*
          §6.1 forbids manufactured claims, and "this is exactly what you will
          get" would be one — the trade named in the header is real. The sentence
          says what this is and what the guarantee actually is (§14.5).
        */}
        A preview, so you can see the shape of it. You approve a proof made by the
        same machines that print it before we make anything.
      </figcaption>
    </figure>
  );
}

/** One area's content, positioned by its parent. */
function AreaContent({
  value,
  localSrc,
}: {
  readonly value: AreaValue;
  readonly localSrc?: string;
}) {
  if (value.type === 'text') {
    return (
      <span
        className="whitespace-nowrap leading-none"
        style={{
          // A percentage of the box's own height — see `textHeightPct` for why
          // the size follows the area rather than being a column of its own.
          fontSize: `${String(textHeightPct())}cqh`,
          fontFamily: value.font === '' ? 'inherit' : `"${value.font}", serif`,
          color: value.colour === '' ? 'inherit' : value.colour,
        }}
      >
        {value.text}
      </span>
    );
  }

  /*
   * The customer's own copy, or nothing.
   *
   * `localSrc` is absent when the studio was reloaded — a design restored from
   * an earlier session references an asset id, and the browser no longer holds
   * the file. Showing nothing is correct there: the area is genuinely empty as
   * far as *this* browser is concerned, and the controls below say the
   * photograph is already uploaded.
   *
   * Deliberately no fallback to a served derivative. See `imagePreviews`.
   */
  if (localSrc === undefined) return null;

  return <img src={localSrc} alt="" className="h-full w-full object-cover" decoding="async" />;
}

/**
 * No photograph, or no measured placement.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * AN HONEST SENTENCE, NOT A GREY BOX WITH A NAME ON IT
 *
 * The tempting fallback is to composite over a neutral rectangle so the studio
 * "still works". It is worse than nothing: a customer sees their daughter's name
 * on a grey box, cannot tell whether that is the product or a bug, and either
 * abandons or complains. §6.1's rule against manufactured claims applies to
 * pictures as much as to copy.
 *
 * The guarantee that actually matters is unchanged and is what this says: §14.5
 * puts a real proof in front of them before anything is made.
 * ─────────────────────────────────────────────────────────────────────────────
 */
function PreviewUnavailable() {
  return (
    <div className="rounded-md bg-surface-card p-4">
      <p className="font-body text-body-md text-text-body">
        We do not have a photograph set up for this one yet, so there is no live preview.
      </p>
      <p className="mt-2 font-body text-body-sm text-text-muted">
        Everything below still works, and nothing changes about what you get: we send you a
        proof made by the same machines that print it, and we make nothing until you approve it.
      </p>
    </div>
  );
}

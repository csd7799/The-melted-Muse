import type {
  AreaValue,
  ConstraintViolation,
  PersonalisationArea,
  PersonalisationTemplate,
} from '@tmm/personalisation-core';

/**
 * The studio's live text summary — **E4.8**, §33.2.
 *
 * > §33.2: "every action available through form controls; a **live text summary
 * >  of the configuration**; upload errors stating problem *and* remedy."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A SENTENCE AND NOT AN ARIA-LABELLED CANVAS
 *
 * The studio's whole output is a picture. A customer who cannot see it has no
 * way to know what they have configured — not because the controls are
 * inaccessible, but because the *result* is. Labelling the preview does not
 * help: "preview of your candle" describes the container, not the contents.
 *
 * So the configuration is also rendered as prose, into a polite live region.
 * When the customer types a name, the region announces the whole current state.
 * That is the sighted customer's glance at the preview, in the only form a
 * screen reader can deliver it.
 *
 * §33.2 names the studio as the hardest surface on the site for accessibility
 * and risk **R10** carries it. This function is the specific answer to it, which
 * is why it is a pure, tested function rather than a string built inline in a
 * component: it is a *feature*, and a feature that only exists inside JSX is one
 * nobody can assert on.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * POLITE, NOT ASSERTIVE, AND NOT ON EVERY KEYSTROKE. The consumer debounces and
 * uses `aria-live="polite"`. An assertive region re-announcing on each character
 * interrupts the customer's own typing echo, which makes the field unusable — the
 * accessibility equivalent of the preview flickering.
 */

/**
 * The whole configuration, as one paragraph.
 *
 * Areas appear in template order, which is also tab order (§33.2) — so the
 * sentence a customer hears matches the order they moved through the form, and
 * "the second one" means the same thing in both.
 *
 * Empty areas are **stated, not omitted**. "Second line: empty" is the fact a
 * customer needs before they submit; silence about it is indistinguishable from
 * a field they have already filled.
 */
export function configurationSummary(
  template: PersonalisationTemplate,
  values: Readonly<Record<string, AreaValue>>,
): string {
  if (template.areas.length === 0) {
    return 'This product has nothing to personalise.';
  }

  const parts = template.areas.map((area) => describeArea(area, values[area.id]));

  return parts.join(' ');
}

function describeArea(area: PersonalisationArea, value: AreaValue | undefined): string {
  const label = area.name;

  if (value === undefined) {
    return area.optional === true
      ? `${label}: empty, and optional.`
      : `${label}: empty, and still needed.`;
  }

  if (value.type === 'text') {
    if (value.text.trim() === '') {
      return area.optional === true
        ? `${label}: empty, and optional.`
        : `${label}: empty, and still needed.`;
    }

    /*
     * The text is quoted and then spelled out for anything short.
     *
     * A name is the whole point of this product and it is the thing most likely
     * to be misheard — "Aanya" and "Ananya" are one synthesised syllable apart.
     * A sighted customer proofreads by looking at the preview; this is the
     * equivalent, and it is why the threshold is generous rather than minimal.
     */
    const spelled =
      value.text.length <= SPELL_OUT_UP_TO ? ` Spelled: ${spellOut(value.text)}.` : '';

    return (
      `${label}: “${value.text}”, ${describeCount(value.text.length)}` +
      `${value.font === '' ? '' : `, in ${value.font}`}` +
      `${value.colour === '' ? '' : `, ${value.colour}`}.${spelled}`
    );
  }

  /*
   * An image is described by what the customer can act on, and nothing else.
   *
   * Not the file name — they did not choose it in this session and it is often
   * `IMG_4821`. Not the asset id. The pixel size is here because it is the one
   * property that decides whether the photograph can print at this size, and
   * `resolution_too_low` is the violation they may be about to see.
   */
  if (value.scanStatus !== 'clean') {
    return `${label}: a photograph is being checked. It is not ready yet.`;
  }

  return `${label}: a photograph, ${String(value.widthPx)} by ${String(value.heightPx)} pixels.`;
}

/** Above this, spelling a message out is noise rather than help. */
const SPELL_OUT_UP_TO = 20;

/**
 * "Ravi" → "R, a, v, i".
 *
 * Comma-separated because that is what makes a screen reader pause between
 * letters; without the punctuation most voices run them into a word again, which
 * defeats the purpose entirely.
 *
 * A space is named rather than skipped — "Ravi Kumar" spelled without it gives a
 * customer no way to know whether the space is there, and a missing space in a
 * printed name is a reprint.
 */
function spellOut(text: string): string {
  return [...text].map((character) => (character === ' ' ? 'space' : character)).join(', ');
}

function describeCount(length: number): string {
  return length === 1 ? '1 character' : `${String(length)} characters`;
}

/**
 * What is stopping this design from being saved, as prose.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * PROBLEM **AND** REMEDY, BECAUSE §33.2 REQUIRES BOTH AND THE REMEDY IS THE HALF
 * THAT GETS DROPPED
 *
 * The engine already produces both on every violation, and this joins them into
 * a sentence rather than announcing a list of problems. A live region that says
 * "your message is too long" and stops has told a screen-reader user exactly as
 * much as a red border tells a sighted one — which is that something is wrong,
 * and nothing about what to do.
 *
 * The area's name leads, because the violations arrive as a flat list and a
 * customer with four fields needs to know which one is being talked about before
 * they hear what is wrong with it.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function violationSummary(
  template: PersonalisationTemplate,
  violations: readonly ConstraintViolation[],
): string {
  if (violations.length === 0) return '';

  const nameOf = new Map(template.areas.map((area) => [area.id, area.name]));

  const sentences = violations.map((violation) => {
    const label = nameOf.get(violation.areaId);
    const prefix = label === undefined ? '' : `${label}: `;
    return `${prefix}${violation.problem} ${violation.remedy}`;
  });

  const count =
    violations.length === 1 ? '1 thing to fix.' : `${String(violations.length)} things to fix.`;

  return `${count} ${sentences.join(' ')}`;
}

/**
 * How many areas are done, for the progress line above the controls.
 *
 * Optional areas count toward the total only when the customer has put something
 * in them. An empty optional line reported as "2 of 3 complete" reads as
 * unfinished work and sends people looking for a field they were never required
 * to fill.
 */
export function completionOf(
  template: PersonalisationTemplate,
  values: Readonly<Record<string, AreaValue>>,
): { readonly done: number; readonly total: number } {
  const required = template.areas.filter((area) => area.optional !== true);
  const done = required.filter((area) => isFilled(values[area.id])).length;

  return { done, total: required.length };
}

function isFilled(value: AreaValue | undefined): boolean {
  if (value === undefined) return false;
  if (value.type === 'text') return value.text.trim() !== '';
  return value.scanStatus === 'clean';
}

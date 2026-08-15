'use client';

import { Field } from '@tmm/ui/field';
import { formatMoney } from '@tmm/ui/money';
import { countCharacters, type ConstraintViolation, type TextArea, type TextValue } from '@tmm/personalisation-core';

import type { Currency } from '@tmm/ui/money';

/**
 * One text area, as form controls — **E4.8**, §33.2.
 *
 * > §33.2: "**every action available through form controls**; a live text
 * >  summary of the configuration; upload errors stating problem *and* remedy."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A `<select>` FOR THE FONT AND RADIO BUTTONS FOR THE COLOUR, NOT SWATCHES
 *
 * The obvious studio design gives fonts a row of styled previews and colours a
 * row of circles. Both are div-and-click widgets, and both fail §33.2's first
 * clause — not because they cannot be given ARIA, but because "every action
 * available through form controls" is a rule about what the customer gets, not
 * about what the markup claims.
 *
 * A real `<select>` is operable by keyboard, by voice control ("click Font"), by
 * a switch device, and by a screen reader that announces the current value and
 * the number of options. Every one of those is free and none of them is free on
 * a custom listbox.
 *
 * The colour choice is a radio group rather than a select, because it is a small
 * closed set the customer benefits from seeing at once — and the swatch is a
 * decorative span *inside* the label, so it is visible without being the control.
 * The input is still an `<input type="radio">`, and it still works with the
 * stylesheet disabled.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THE COUNTER COUNTS WHAT §14.6 COUNTS
 *
 * `countCharacters` from the domain, not `text.length`. They differ on exactly
 * the input this product attracts: an emoji is one character to a customer, one
 * to §14.6's charset rule, and two to `String.length`. A counter that said "26 of
 * 24" for a 24-character message would be the studio contradicting the server
 * that is about to accept it.
 */

export interface TextControlProps {
  readonly area: TextArea;
  readonly value: TextValue | undefined;
  readonly violations: readonly ConstraintViolation[];
  readonly currency: Currency;
  readonly onChange: (next: TextValue) => void;
}

export function TextControl({ area, value, violations, currency, onChange }: TextControlProps) {
  const current: TextValue = value ?? {
    type: 'text',
    text: '',
    font: area.allowedFonts[0] ?? '',
    colour: area.allowedColours[0] ?? '',
  };

  const used = countCharacters(current.text);
  const fieldId = `area-${area.id}`;

  /*
   * The first violation, not all of them.
   *
   * `Field` ties one message to the control with `aria-describedby` and
   * `role="alert"`. Stacking three under one input announces them as one run-on
   * sentence and gives the customer no way to tell which applies to what they
   * just typed. The complete list is in the live summary (E4.8), where it is
   * structured; this is the one thing to fix next.
   */
  const violation = violations[0];

  return (
    <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
      <legend className="sr-only">{area.name}</legend>

      <Field
        id={fieldId}
        label={
          <span className="flex items-baseline justify-between gap-2">
            <span>{area.name}</span>
            {area.priceDeltaMinor > 0 ? (
              // §12.1 — the delta is visible before the customer commits, and
              // §6.1 forbids the alternative: a price that grows after they have
              // invested effort is manufactured urgency wearing a different hat.
              <span className="font-body text-body-sm text-text-muted">
                + {formatMoney(area.priceDeltaMinor, currency)}
              </span>
            ) : null}
          </span>
        }
        helper={
          <span>
            {/*
              The remaining count, not the used one, and stated as a sentence
              rather than "12/24". A bare fraction is read by a screen reader as
              "twelve slash twenty-four", which is not a number of characters.
            */}
            {area.maxCharacters - used >= 0
              ? `${String(area.maxCharacters - used)} characters left of ${String(area.maxCharacters)}.`
              : `${String(used - area.maxCharacters)} characters too many.`}
            {area.optional === true ? ' Optional.' : ''}
          </span>
        }
        {...(violation === undefined
          ? {}
          : // §33.2 — the problem AND the remedy. The engine produces both; this
            // renders both, because the remedy is the half that gets dropped.
            { error: `${violation.problem} ${violation.remedy}` })}
        value={current.text}
        /*
         * No `maxLength`. The engine decides, and it counts differently
         * (see the header) — a hard stop at 24 UTF-16 units would silently
         * truncate a name mid-grapheme with no message at all, which is worse
         * than an over-count the customer can see and fix.
         */
        inputMode="text"
        autoComplete="off"
        onChange={(event) => {
          onChange({ ...current, text: event.target.value });
        }}
      />

      {area.allowedFonts.length > 1 ? (
        <label className="flex flex-col gap-1">
          <span className="font-body text-body-sm text-text-body">Lettering</span>
          <select
            className="rounded-sm border border-border-subtle bg-surface-page p-2 font-body text-body-md text-text-body"
            value={current.font}
            onChange={(event) => {
              onChange({ ...current, font: event.target.value });
            }}
          >
            {area.allowedFonts.map((font) => (
              // The option is styled in its own font so the choice is visible
              // where it is made. It remains a real `<option>`, so a customer
              // who cannot see it still gets the name read out.
              <option key={font} value={font} style={{ fontFamily: `"${font}", serif` }}>
                {font}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {area.allowedColours.length > 1 ? (
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-1 font-body text-body-sm text-text-body">Colour</legend>
          <div className="flex flex-wrap gap-2">
            {area.allowedColours.map((colour) => (
              <label
                key={colour}
                className="flex cursor-pointer items-center gap-2 rounded-sm border border-border-subtle px-3 py-2 font-body text-body-sm text-text-body has-[:checked]:border-border-strong"
              >
                <input
                  type="radio"
                  name={`${fieldId}-colour`}
                  value={colour}
                  checked={current.colour === colour}
                  onChange={() => {
                    onChange({ ...current, colour });
                  }}
                />
                {/*
                  Decorative, and marked so. The colour's *name* is the label
                  text and is what gets announced; a swatch with no name is a
                  choice a screen-reader user cannot make.
                */}
                <span
                  aria-hidden="true"
                  className="inline-block h-4 w-4 rounded-full border border-border-subtle"
                  style={{ backgroundColor: colour }}
                />
                {colour}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
    </fieldset>
  );
}

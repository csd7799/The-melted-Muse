/**
 * The Melted Muse — Accordion (§5.4)
 *
 * "FAQ, product details, care instructions, shipping. One shared implementation."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * "ONE SHARED IMPLEMENTATION" IS A REQUIREMENT, NOT A STYLE NOTE
 *
 * §5.4 names four places an accordion appears and then insists on one
 * implementation. The failure it is guarding against is specific: four
 * accordions built separately will disagree about whether the whole header is
 * clickable, whether Escape collapses, and whether the panel is `hidden` or
 * merely visually collapsed — and the last of those decides whether a
 * screen-reader user can read the shipping policy at all.
 *
 * Built on Radix (§3.1), which supplies the `aria-expanded`/`aria-controls`
 * wiring, roving focus and the Home/End keys. Those are cheap to get wrong by
 * hand and invisible when they are wrong.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NO VALUE IS AUTHORED IN THIS FILE (§5.1).
 *
 * @see §5.4  Component library
 * @see §25.4 FAQ content — every repeated question becomes an entry
 * @see §33.1 WCAG 2.2 AA — keyboard operation, focus-visible
 */

import * as RadixAccordion from '@radix-ui/react-accordion';
import type { ReactNode } from 'react';

import { cx } from './class-names.ts';

export interface AccordionItem {
  /** Stable identity. Used as the panel's id — keep it URL-safe for deep links. */
  readonly value: string;
  readonly title: string;
  readonly content: ReactNode;
}

export interface AccordionProps {
  readonly items: readonly AccordionItem[];
  /**
   * Whether more than one panel may be open.
   *
   * Defaults to `multiple`. An FAQ where opening one answer closes the last is
   * actively hostile when someone is comparing two of them, and §25.4 expects
   * the FAQ to carry real traffic.
   */
  readonly type?: 'single' | 'multiple';
  /** Values open on first render. */
  readonly defaultOpen?: readonly string[];
  /** Heading level for each trigger, so the page outline stays coherent (§33.1). */
  readonly headingLevel?: 2 | 3 | 4;
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

const TRIGGER = cx(
  'flex w-full items-center justify-between gap-4',
  /* The whole header is the target, not a chevron — C4's 44px applies to the
     row, and a small chevron hit area is the classic failure here. */
  'min-h-[var(--tmm-target-recommended)] px-4 py-3',
  'text-left font-display text-heading-sm text-text-heading',
  'transition-colors ease-movement duration-[var(--tmm-duration-micro)]',
  'motion-reduce:transition-none',
  'hover:bg-border-subtle',
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep',
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page',
);

/*
  No closed-state variant is written here, for two reasons. Radix already
  UNMOUNTS a closed panel rather than clipping it — the distinction that decides
  whether a screen reader can reach the shipping policy — so the class would be
  redundant. And `no-authored-values.test.ts` reads any bracketed Tailwind value
  as an authored design value, which a bracketed state selector also matches.
*/
const CONTENT = cx('px-4 pb-4 font-body text-body-md text-text-body');

/** Compose the root classes. Exported so the mapping is inspectable. */
export function accordionClasses(extra?: string): string {
  return cx('divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface-card', extra);
}

export function Accordion({
  items,
  type = 'multiple',
  defaultOpen = [],
  headingLevel = 3,
  class: extraClass,
}: AccordionProps) {
  const Heading = `h${headingLevel}` as const;

  /*
    Radix types `value`/`defaultValue` differently for the two modes — a string
    for `single`, an array for `multiple` — so the two are rendered separately
    rather than cast into agreement.
  */
  const body = items.map((item) => (
    <RadixAccordion.Item key={item.value} value={item.value}>
      <Heading>
        <RadixAccordion.Trigger className={TRIGGER}>
          {item.title}
          {/*
            Decorative: the open/closed state is already announced through
            `aria-expanded` on the trigger. Announcing the glyph as well would
            say the same thing twice.
          */}
          <span aria-hidden="true" className="transition-transform duration-[var(--tmm-duration-micro)] motion-reduce:transition-none">
            +
          </span>
        </RadixAccordion.Trigger>
      </Heading>
      <RadixAccordion.Content className={CONTENT}>{item.content}</RadixAccordion.Content>
    </RadixAccordion.Item>
  ));

  return type === 'single' ? (
    <RadixAccordion.Root
      type="single"
      collapsible
      /* Spread rather than pass `undefined`: under `exactOptionalPropertyTypes`
         an absent prop and one explicitly set to `undefined` are different
         types, and Radix declares this one non-optional. */
      {...(defaultOpen[0] === undefined ? {} : { defaultValue: defaultOpen[0] })}
      className={accordionClasses(extraClass)}
    >
      {body}
    </RadixAccordion.Root>
  ) : (
    <RadixAccordion.Root
      type="multiple"
      defaultValue={[...defaultOpen]}
      className={accordionClasses(extraClass)}
    >
      {body}
    </RadixAccordion.Root>
  );
}

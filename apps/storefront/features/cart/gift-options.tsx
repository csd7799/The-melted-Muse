import { formatMoney, type Currency } from '@tmm/ui/money';

import type { GiftOptions } from '@/lib/commerce/cart-view.ts';

/**
 * §18.1 — "gift options at cart level. Gift wrap, gift note, and hide-price
 * flags apply per order and per item where relevant."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE HIDE-PRICE FLAG IS THE IMPORTANT ONE, AND IT IS EASY TO SHIP AS DECORATION
 *
 * §8.1 and §12.2 both name it, and the ERD gives the order a real `hide_invoice`
 * column for it — because it is not a preference about a checkbox, it is an
 * instruction that changes what goes in the box. A tick here that does not reach
 * the packing slip is worse than no tick: the customer believes the recipient
 * will not see the price, and the recipient sees the price.
 *
 * So this panel is deliberately **read-only until E7 owns the write path**. It
 * shows the three options and what each costs, and it states plainly that they
 * are set at checkout. A live checkbox posting to nothing would be exactly the
 * failure above, on the one flag where being wrong is embarrassing in someone
 * else's living room.
 *
 * §18.2's "character limit and a preview" for the note is a checkout concern for
 * the same reason: the note is printed, so the preview has to show what will be
 * printed, and that needs the card template E5 defines.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Gift options at cart level
 * @see §8.1, §12.2 — the hide-invoice flag
 * @see IMPLEMENTATION_ROADMAP.md E7 — the write path
 */

export interface GiftOptionsPanelProps {
  readonly options: GiftOptions;
  readonly currency: Currency;
}

export function GiftOptionsPanel({ options, currency }: GiftOptionsPanelProps) {
  const rows: readonly { readonly label: string; readonly detail: string }[] = [
    {
      label: 'Gift wrap',
      detail:
        options.wrapPriceMinor === 0
          ? 'Recycled kraft box and tissue, included.'
          : `Recycled kraft box, tissue and ribbon — ${formatMoney(options.wrapPriceMinor, currency)}.`,
    },
    {
      label: 'Gift note',
      detail: `A handwritten card, up to ${String(options.noteMaxCharacters)} characters.`,
    },
    {
      label: 'Hide the price',
      /*
       * §8.1's flag, described by what it does rather than by its name. "Hide
       * invoice" is our word for it; "they will not see what you paid" is what
       * the customer is buying.
       */
      detail: 'No invoice in the parcel — the recipient never sees what you paid.',
    },
  ];

  return (
    <section
      aria-labelledby="gift-options-heading"
      className="rounded-md border border-border-subtle bg-surface-card p-5"
    >
      <h2 id="gift-options-heading" className="font-display text-heading-sm text-text-heading">
        Sending this as a gift?
      </h2>

      <dl className="mt-3 flex flex-col gap-2">
        {rows.map((row) => (
          <div key={row.label}>
            <dt className="font-body text-body-sm font-medium text-text-heading">{row.label}</dt>
            <dd className="font-body text-body-sm text-text-muted">{row.detail}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-4 font-body text-body-sm text-text-body">
        You choose these at checkout, on the same page as the delivery address.
      </p>
    </section>
  );
}

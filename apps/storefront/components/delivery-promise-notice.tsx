import type { DeliveryPromise, OrderPromise } from '@tmm/delivery-promise';

/**
 * The one place a delivery promise is turned into sentences.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS IN `components/` AND NOT IN A FEATURE
 *
 * §4.1's rule: `features/a` may never import from `features/b`; shared code
 * moves up. The delivery promise is shown in §12.1's PDP zone, in §18.1's cart
 * and on §18.2's checkout page — three features. Putting the wording in any one
 * of them makes the other two either import across a boundary or write their
 * own, and "write their own" is how "arrives Tuesday" on the PDP becomes
 * "delivery in 3–5 days" at checkout.
 *
 * §21.4 requires the date shown on the product page to be the date enforced at
 * checkout. `@tmm/delivery-promise` makes the *number* the same; this file makes
 * the *sentence* the same.
 *
 * FOUR RULES ABOUT THE WORDING, EACH FROM THE SPECIFICATION
 *
 * **A date, never a duration** (§12.2). "Ships in 3–5 days" is not something
 * anybody can plan a birthday around, and it is not what the engine computes.
 *
 * **A missed festive date is said out loud** (§38.2). Not a warning icon, not a
 * colour — a sentence naming the festival. A promise that quietly lands after
 * Diwali is the single worst output this system can produce.
 *
 * **Every refusal states the problem AND the remedy** (§33.2). "We do not
 * deliver there" is a dead end; "message us and we will find a way" is not, and
 * for a business this size it is also true.
 *
 * **No colour-only signalling** (§5.5). Every distinction here is carried by
 * words. The styling is emphasis, never information.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §12.2, §18.1, §18.2, §21.4, §33.2, §38.2
 */

/** Render an ISO date the way a customer reads one: "Tuesday, 4 August". */
export function readableDate(iso: string): string {
  // `en-IN` with an explicit timezone so server and client agree — a locale
  // difference here is a hydration mismatch on the one string that matters.
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(`${iso}T00:00:00+05:30`));
}

/**
 * The sentence for an unserviceable result.
 *
 * The two reasons need different sentences and the difference matters: a
 * pincode we cannot reach is fixed by a different address, while a full schedule
 * is ours to fix — sending the customer to edit an address would be a wasted
 * instruction (§33.2).
 */
function refusal(reason: 'pincode_not_serviceable' | 'no_capacity_within_horizon'): string {
  return reason === 'pincode_not_serviceable'
    ? 'Our courier does not reach this pincode yet. Message us and we will find a way to get it to you.'
    : 'We are fully booked beyond our scheduling window for this item. Message us and we will work something out.';
}

export interface DeliveryPromiseNoticeProps {
  readonly promise: DeliveryPromise;
  /** "Arrives" on the PDP; the cart overrides it to name the whole order. */
  readonly lead?: string;
}

/** One line's promise, as sentences. */
export function DeliveryPromiseNotice({
  promise,
  lead = 'Arrives',
}: DeliveryPromiseNoticeProps) {
  if (!promise.serviceable) {
    return <p className="text-text-body">{refusal(promise.reason)}</p>;
  }

  return (
    <p className="text-text-body">
      {lead}{' '}
      <strong className="text-text-heading">{readableDate(promise.promisedDate)}</strong>
      {promise.basis.missesFestiveDate === undefined ? null : (
        <span className="block text-text-body">
          That is after {promise.basis.missesFestiveDate.name}. If you need it sooner, message us
          and we will tell you what is possible.
        </span>
      )}
      {promise.codAvailable ? null : (
        <span className="block text-body-sm text-text-muted">
          Cash on delivery is not available for this pincode.
        </span>
      )}
    </p>
  );
}

export interface OrderPromiseNoticeProps {
  readonly promise: OrderPromise;
}

/**
 * The **order's** promise, for §18.1's cart and §18.2's checkout.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * IT NAMES THE SLOW LINE, AND THAT IS THE WHOLE POINT
 *
 * A basket arrives on its slowest line. Showing only the date leaves the
 * customer with a Friday and no idea why — and no idea that removing the
 * embroidered cushion would make it Tuesday. §16.1 names deadline risk the #1
 * conversion barrier; a date the customer cannot act on is only half an answer
 * to it.
 *
 * The line is named only when it is genuinely the constraint — when at least one
 * other line would have arrived sooner. On a single-line cart, or where
 * everything lands the same day, the sentence would be noise.
 *
 * COD IS REPORTED AT THE ORDER LEVEL BECAUSE THAT IS WHERE IT APPLIES (§20.1)
 *
 * One line without COD withdraws it from the whole basket, and finding that out
 * at the payment step is a checkout abandoned at the last screen.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function OrderPromiseNotice({ promise }: OrderPromiseNoticeProps) {
  if (!promise.serviceable) {
    return (
      <div className="text-text-body">
        <p>{refusal(promise.reason)}</p>
        {promise.blockingLines.length === 0 ? null : (
          <p className="mt-2 text-body-sm">
            {promise.blockingLines.length === 1
              ? `This applies to ${promise.blockingLines[0]?.label ?? 'one item'}. Removing it lets the rest of your order through.`
              : `This applies to ${promise.blockingLines.map((line) => line.label).join(', ')}. Removing them lets the rest of your order through.`}
          </p>
        )}
      </div>
    );
  }

  const earlier = promise.lineDates.filter(
    (line) => line.promisedDate < promise.promisedDate,
  );

  return (
    <div className="text-text-body">
      <p>
        Your order arrives{' '}
        <strong className="text-text-heading">{readableDate(promise.promisedDate)}</strong>
      </p>

      {earlier.length === 0 ? null : (
        <p className="mt-1 text-body-sm">
          {promise.slowestLine.label} is what sets that date — everything else is ready sooner.
        </p>
      )}

      {promise.missesFestiveDate === undefined ? null : (
        <p className="mt-2">
          That is after {promise.missesFestiveDate.name}. If you need it sooner, message us and we
          will tell you what is possible.
        </p>
      )}

      {promise.codAvailable ? null : (
        <p className="mt-2 text-body-sm text-text-muted">
          Cash on delivery is not available for this order.
        </p>
      )}
    </div>
  );
}

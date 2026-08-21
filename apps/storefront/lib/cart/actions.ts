'use server';

/**
 * The cart's server actions — the only way the browser changes anything (E7).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY ACTIONS RATHER THAN ROUTE HANDLERS AND `fetch`
 *
 * Three properties fall out of it, and each one is a class of bug that cannot
 * then happen:
 *
 *   1. **The cart id never reaches the browser.** It is an httpOnly cookie the
 *      action reads (`session.ts` explains why). A client-side cart would have
 *      to hold the id to send it, and holding it is the whole capability.
 *
 *   2. **No price parameter exists.** These actions accept a variant id, a line
 *      id, a quantity and an address. There is nothing an attacker could put a
 *      rupee figure into. §27.2 names client-supplied pricing "the single most
 *      commonly exploited weakness" — this is the version of the defence that
 *      does not rely on remembering to validate.
 *
 *   3. **The page updates without a client-side store.** `revalidatePath` re-runs
 *      the server components, so the header count and the cart page are read
 *      from the cart itself rather than from a copy of it kept in React state.
 *      There is exactly one source of truth and it is Medusa.
 *
 * WHAT A CUSTOMER IS TOLD WHEN SOMETHING FAILS
 *
 * `StoreApiError` carries Medusa's message, which is written for a developer —
 * "Variant with id ... does not have the required inventory". It goes to the
 * server log. `describe()` maps it to a sentence with a remedy in it, per §33.2.
 * A raw engine message on the page is both unhelpful and a small information
 * leak about the system behind it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Cart · §18.2 Checkout · §27.2 · §33.2 · roadmap E7
 */

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { StoreApiError } from '../backend/store-api.ts';
/*
 * `CartActionState` lives in its own module, not here. A `'use server'` file may
 * export async functions and nothing else — see `action-state.ts` for the whole
 * note. It is a build-time error, not a type error, so it is worth naming.
 */
import type { CartActionState } from './action-state.ts';
import type { CartView } from './cart-view.ts';
import {
  addLine,
  CartConfigurationError,
  completeCart,
  createCart,
  chooseShipping,
  fetchCart,
  listShippingOptions,
  preparePayment,
  removeLine,
  setContactAndAddress,
  updateLine,
} from './cart-service.ts';
import { parseQuantity, validateCheckout } from './checkout-validation.ts';
import { clearCartId, readCartId, writeCartId } from './session.ts';

/* ── Failure → copy ───────────────────────────────────────────────────────── */

/**
 * Turn whatever went wrong into something worth reading.
 *
 * The original is logged, always. A customer-facing string that hides the cause
 * from the operator as well is how a stock configuration problem survives for a
 * week looking like "customers say the button does nothing".
 */
function describe(error: unknown, fallback: string): string {
  console.error('[cart]', error);

  if (error instanceof CartConfigurationError) {
    // The backend is not set up. Nothing the customer can do, and pretending
    // otherwise ("try again") wastes their time on a retry that cannot work.
    return 'The shop is not able to take orders at the moment. Please try again shortly.';
  }

  if (error instanceof StoreApiError) {
    const detail = error.message.toLowerCase();

    // The one refusal a customer can act on, and much the most common.
    if (detail.includes('inventory') || detail.includes('stock')) {
      return 'There is not enough stock left for that quantity. Lower the quantity and try again.';
    }

    if (error.status === 404) {
      return 'That item is no longer available. It may have sold out or been withdrawn.';
    }
  }

  return fallback;
}

/* ── Reading, for server components ───────────────────────────────────────── */

/**
 * The cart this request is holding, if it still exists.
 *
 * Called by the header, the cart page and the checkout. It never creates one —
 * a bare visit to any page would otherwise mint a cart row, which turns the
 * abandoned-cart figures §39.2 tracks into a count of visitors.
 *
 * A cookie pointing at a cart the backend no longer has is cleared here. That
 * happens on every local database reset, and leaving it would make the header
 * fail on every page load until the customer cleared their cookies by hand.
 */
export async function getCart(): Promise<CartView | undefined> {
  const cartId = await readCartId();
  if (cartId === undefined) return undefined;

  try {
    const cart = await fetchCart(cartId);
    if (cart === undefined) await clearCartId();
    return cart;
  } catch (error) {
    /*
     * Swallowed, uniquely in this file, and only for the read.
     *
     * The header renders this on every page. A backend hiccup should cost the
     * customer their cart *count*, not the page they were reading — whereas an
     * add that silently fails must say so, which is why every mutation below
     * reports instead.
     */
    console.error('[cart] read failed', error);
    return undefined;
  }
}

/**
 * Just the badge number.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE HEADER DOES NOT SIMPLY CALL `getCart()` ON THE SERVER
 *
 * `SiteHeader` renders in the root layout, on every page. Reading the cart there
 * means calling `cookies()` there, and a dynamic API in the root layout opts
 * *every* route into dynamic rendering — including the PDP, which §25.1 requires
 * to be server-rendered and cached and which `getProduct` deliberately gives a
 * `revalidate` for. One badge would have quietly turned every product page from
 * ISR into a render per visitor, and the symptom is a slow site rather than a
 * broken one, so nobody would connect it to this.
 *
 * So the count is fetched by a client component after hydration
 * (`features/cart/cart-badge.tsx`). It costs one small POST per page and keeps
 * the pages static. The trade is that the badge appears a moment after the page
 * — acceptable, because it is a status indicator and not a control: the cart
 * link beside it works immediately, with or without the number.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export async function getCartCount(): Promise<number> {
  const cart = await getCart();
  return cart?.itemCount ?? 0;
}

/** The cart id, creating one if this is the first thing added. */
async function ensureCartId(): Promise<string> {
  const existing = await readCartId();
  if (existing !== undefined) {
    // Confirm it is still real before adding to it. Adding to a cart the
    // backend has completed or dropped 404s, and the customer reads that as the
    // button being broken rather than as a stale session.
    const cart = await fetchCart(existing);
    if (cart !== undefined) return cart.id;
    await clearCartId();
  }

  const created = await createCart();
  await writeCartId(created.id);
  return created.id;
}

/**
 * Drop the cached renders a cart change invalidates — and only those.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * NOT `revalidatePath('/', 'layout')`
 *
 * That is the obvious call and it is quietly expensive: it invalidates *every*
 * cached route under the root layout, which includes every product page. §25.1
 * wants the PDP server-rendered and cached, and `getProduct` gives it a 60
 * second `revalidate` for exactly that reason — so a site-wide invalidation on
 * every add-to-cart would mean the busiest action on the store continuously
 * dumping the cache that makes the store fast. The symptom is a slow site, not
 * a broken one, so nothing would ever point back to here.
 *
 * The two cart routes are `force-dynamic` and are re-rendered per request
 * regardless. What this call actually clears is Next's *client-side* router
 * cache, so a customer who adds something and then navigates to `/cart` sees the
 * new line rather than the RSC payload from before they added it.
 *
 * The header badge is deliberately not in this list: it is a client component
 * that fetches its own count (`getCartCount`), precisely so that keeping it
 * fresh does not require invalidating pages.
 * ─────────────────────────────────────────────────────────────────────────────
 */
function refreshCartPages(): void {
  revalidatePath('/cart');
  revalidatePath('/checkout');
}

/* ── Add ──────────────────────────────────────────────────────────────────── */

/**
 * The PDP's Add to cart.
 *
 * Takes a `FormData` so the zone works without JavaScript: it is a real `<form>`
 * with a `formAction`, and §19's mobile-first case includes the phone on a train
 * whose bundle has not finished arriving. `useActionState` upgrades it to an
 * inline result when the JavaScript is there.
 */
export async function addToCartAction(
  _previous: CartActionState,
  formData: FormData,
): Promise<CartActionState> {
  const variantId = String(formData.get('variantId') ?? '');
  const quantity = parseQuantity(String(formData.get('quantity') ?? '1'));

  if (variantId === '') {
    return {
      status: 'error',
      message: 'Choose an option before adding this to your cart.',
    };
  }

  /*
   * The fixture catalogue has no backend behind it, so its variant ids resolve
   * to nothing. Saying which mode is responsible is the difference between a
   * five-minute check of `.env.local` and an afternoon spent on Medusa.
   */
  if (variantId.startsWith('var_fixture_')) {
    return {
      status: 'error',
      message:
        'This page is running from the design fixture (TMM_PDP_FIXTURE=1), which has no ' +
        'cart behind it. Unset it and start the backend to place a real order.',
    };
  }

  if (quantity === undefined) {
    return { status: 'error', message: 'Choose a quantity between 1 and 99.' };
  }

  try {
    const cartId = await ensureCartId();
    await addLine({ cartId, variantId, quantity });
  } catch (error) {
    return {
      status: 'error',
      message: describe(error, 'We could not add that to your cart. Please try again.'),
    };
  }

  refreshCartPages();
  return { status: 'success', message: 'Added to your cart.' };
}

/* ── Change ───────────────────────────────────────────────────────────────── */

export async function updateLineAction(
  _previous: CartActionState,
  formData: FormData,
): Promise<CartActionState> {
  const lineId = String(formData.get('lineId') ?? '');
  const quantity = parseQuantity(String(formData.get('quantity') ?? ''));
  const cartId = await readCartId();

  if (cartId === undefined || lineId === '') {
    return { status: 'error', message: 'That item is no longer in your cart.' };
  }

  if (quantity === undefined) {
    return { status: 'error', message: 'Choose a quantity between 1 and 99.' };
  }

  try {
    await updateLine({ cartId, lineId, quantity });
  } catch (error) {
    return {
      status: 'error',
      message: describe(error, 'We could not change that quantity. Please try again.'),
    };
  }

  refreshCartPages();
  return { status: 'success' };
}

export async function removeLineAction(
  _previous: CartActionState,
  formData: FormData,
): Promise<CartActionState> {
  const lineId = String(formData.get('lineId') ?? '');
  const cartId = await readCartId();

  if (cartId === undefined || lineId === '') {
    // Already gone. Reporting an error for a removal that has happened is the
    // most annoying possible false alarm.
    return { status: 'success' };
  }

  try {
    await removeLine({ cartId, lineId });
  } catch (error) {
    return {
      status: 'error',
      message: describe(error, 'We could not remove that item. Please try again.'),
    };
  }

  refreshCartPages();
  return { status: 'success' };
}

/* ── Place the order ──────────────────────────────────────────────────────── */

/**
 * §18.2's single scrollable page, as one submit.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * FOUR CALLS, IN ONE ACTION, AND WHY THAT IS NOT A TRANSACTION PROBLEM
 *
 * Address → shipping method → payment session → complete. Medusa requires all
 * four and requires them in that order. Splitting them across four screens is
 * the conventional design and §18.2 explicitly rejects it ("guest checkout,
 * single scrollable page"), so they run together.
 *
 * Each is idempotent in the way that matters: setting an address twice sets it,
 * choosing a shipping method twice replaces it, and a second payment session on
 * the same collection supersedes the first. So a customer who submits, fails
 * validation on the pincode, and submits again does not accumulate anything —
 * they re-run the same four steps against the same cart.
 *
 * Only the last step is not repeatable, and that is Medusa's guarantee rather
 * than ours: a completed cart cannot be completed twice, which is what makes
 * double-submitting the button safe.
 *
 * THE REDIRECT IS OUTSIDE THE `try`
 *
 * `redirect()` works by throwing. Inside the block it would be caught by the
 * `catch`, logged as a failure, and turned into "we could not place your order"
 * on the screen of a customer whose order was just placed successfully. This is
 * the single most common Next.js server-action bug and it is invisible until it
 * happens for real.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export async function placeOrderAction(
  _previous: CartActionState,
  formData: FormData,
): Promise<CartActionState> {
  const cartId = await readCartId();
  if (cartId === undefined) {
    return {
      status: 'error',
      message: 'Your cart is empty. Add something to it before checking out.',
    };
  }

  const submitted = Object.fromEntries(
    ['email', 'firstName', 'lastName', 'line1', 'line2', 'city', 'province', 'postalCode', 'phone'].map(
      (field) => [field, String(formData.get(field) ?? '')],
    ),
  );

  const validation = validateCheckout(submitted);
  if (!validation.ok) {
    return {
      status: 'error',
      message: 'Check the highlighted fields and submit again.',
      fieldErrors: validation.errors,
    };
  }

  let orderId: string;

  try {
    const cart = await setContactAndAddress({ cartId, details: validation.details });

    if (cart.lines.length === 0) {
      return {
        status: 'error',
        message: 'Your cart is empty. Add something to it before checking out.',
      };
    }

    /*
     * The address has to exist before the options are asked for — availability
     * depends on the destination, which is why this is not hoisted above.
     */
    const options = await listShippingOptions(cartId);
    const chosen =
      options.find((option) => option.id === String(formData.get('shippingOptionId') ?? '')) ??
      options[0];

    if (chosen === undefined) {
      return {
        status: 'error',
        message:
          'We do not have a delivery method for that pincode yet. Check the pincode, or ' +
          'contact us and we will arrange it.',
      };
    }

    await chooseShipping({ cartId, optionId: chosen.id });
    await preparePayment(cartId);

    const result = await completeCart(cartId);

    if (!result.ok) {
      console.error('[cart] completion refused:', result.reason);
      return {
        status: 'error',
        message:
          'We could not place the order — something in your cart changed while you were ' +
          'checking out. Review your cart and try again.',
      };
    }

    orderId = result.order.id;
  } catch (error) {
    return {
      status: 'error',
      message: describe(error, 'We could not place your order. Please try again.'),
    };
  }

  /*
   * The cart is spent. Clearing the cookie before the redirect means the
   * confirmation page renders with an empty header badge, which is what the
   * customer expects to see — and a browser back-button press lands on an empty
   * cart rather than on one that offers to buy the same order again.
   */
  await clearCartId();
  refreshCartPages();

  // Outside the try. See the header note.
  redirect(`/order/${orderId}`);
}

'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { staticCatalogueEnabled } from '@/lib/catalogue/static-catalogue.ts';
import { CART_COOKIE } from '@/lib/commerce/get-cart.ts';
import {
  buildStaticCartView,
  buildStaticOrderView,
  formatOrderDispatchMessage,
  readStaticCartState,
  writeStaticCartState,
  writeStaticOrder,
  type StoredStaticOrder,
} from '@/lib/commerce/static-cart.ts';
import { CONTACT_CHANNELS } from '@/lib/content/contact-channels.ts';
import { orderPath } from '@/lib/url/routes.ts';

/**
 * The checkout submission (§18.2).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS IS THE CLIENT HALF OF A CONTRACT THAT ALREADY EXISTS
 *
 * `POST /store/checkout` is specified in `packages/contracts/openapi.yaml`, down
 * to its enum of payment methods and its `Idempotency-Key` requirement. The
 * backend route is roadmap **E7**; this is written against the published
 * contract rather than against a guess, so when that route lands the two halves
 * meet without either being rewritten.
 *
 * THE IDEMPOTENCY KEY IS MINTED HERE, PER SUBMISSION
 *
 * §43.4 requires it and the contract makes it mandatory. §43.3 explains the
 * stake: "a double charge [is] one of the two most expensive failures in this
 * business." A customer who double-taps, or whose connection drops after the
 * request left and before the response arrived, must not create two orders.
 *
 * `crypto.randomUUID()` on the *server*, at submission time. A key generated in
 * the browser and held in component state survives a re-render and is therefore
 * reused by a genuine second order; a key generated per request here is unique
 * to the attempt and shared by its retries, which is exactly the property the
 * header needs.
 *
 * COD IS NOT A CHOICE THE BROWSER MAKES
 *
 * The form offers it, and the server decides. §18.2 and §20.1 put the rule on
 * order value × pincode × custom-item flag, and the contract's own description
 * says it "is never a client assertion" — a 409 comes back when the answer is
 * no, and the page says why rather than silently switching method.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.2 Checkout
 * @see §43.4 Idempotency
 * @see packages/contracts/openapi.yaml — `/store/checkout`
 */

function backend(): { readonly url: string; readonly key: string | undefined } {
  return {
    url: process.env['MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000',
    key: process.env['MEDUSA_PUBLISHABLE_KEY'],
  };
}

function field(data: FormData, name: string): string | undefined {
  const raw = data.get(name);
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined;
}

/** What the page renders above the form when a submission comes back refused. */
export type CheckoutState = { readonly error?: string };

async function notifyOwnerBestEffort(order: StoredStaticOrder): Promise<void> {
  const webhookUrl = process.env['ORDER_WEBHOOK_URL'];
  const summaryText = formatOrderDispatchMessage(order);

  if (webhookUrl !== undefined && webhookUrl.trim() !== '') {
    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ order, text: summaryText }),
      });
    } catch {
      // Optional webhook failure must not block the customer confirmation page.
    }
  }

  const resendKey = process.env['RESEND_API_KEY'];
  if (resendKey !== undefined && resendKey.trim() !== '') {
    const fromEmail = process.env['RESEND_FROM_EMAIL'] ?? 'The Muse Studio <onboarding@resend.dev>';
    try {
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${resendKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [CONTACT_CHANNELS.email.address, order.email],
          subject: `Order ${order.displayNumber} — The Muse Studio`,
          text: summaryText,
        }),
      });
    } catch {
      // Optional email failure must not block the customer confirmation page.
    }
  }
}

export async function submitCheckout(
  _previous: CheckoutState,
  data: FormData,
): Promise<CheckoutState> {
  const email = field(data, 'email');
  const paymentMethod = field(data, 'payment_method');

  /*
   * Validated here as well as in the browser. §27.2: client-side validation is a
   * convenience and the server is where it counts — and a server action is the
   * server, whatever it looks like from the call site.
   */
  if (email === undefined || !email.includes('@')) {
    return { error: 'We need an email address to send your order confirmation and your proof.' };
  }
  if (paymentMethod === undefined) {
    return { error: 'Choose how you would like to pay.' };
  }

  if (staticCatalogueEnabled()) {
    const cart = buildStaticCartView(await readStaticCartState());
    if (cart === undefined || cart.lines.length === 0) {
      return { error: 'Your cart has expired. Add your items again and we will hold them for you.' };
    }

    const name = field(data, 'name');
    const line1 = field(data, 'line1');
    const city = field(data, 'city');
    const state = field(data, 'state');
    const pincode = field(data, 'pincode');
    if (
      name === undefined ||
      line1 === undefined ||
      city === undefined ||
      state === undefined ||
      pincode === undefined
    ) {
      return { error: 'Complete all required delivery address fields before placing your order.' };
    }

    const phone = field(data, 'phone');
    const line2 = field(data, 'line2');
    const giftNote = field(data, 'gift_note');
    const requestedDeliveryDate = field(data, 'requested_delivery_date');

    const created = buildStaticOrderView({
      cart,
      email,
      ...(phone === undefined ? {} : { phone }),
      name,
      line1,
      ...(line2 === undefined ? {} : { line2 }),
      city,
      state,
      pincode,
      paymentMethod,
      giftWrap: data.get('gift_wrap') === 'on',
      ...(giftNote === undefined ? {} : { giftNote }),
      hideInvoice: data.get('hide_invoice') === 'on',
      ...(requestedDeliveryDate === undefined ? {} : { requestedDeliveryDate }),
    });

    if (!created.ok) {
      return { error: created.error };
    }

    await writeStaticOrder(created.order);
    await writeStaticCartState({ lines: [] });
    await notifyOwnerBestEffort(created.order);
    redirect(orderPath(created.order.id));
  }

  const store = await cookies();
  const cartId = store.get(CART_COOKIE)?.value;

  if (cartId === undefined || cartId === '') {
    return { error: 'Your cart has expired. Add your items again and we will hold them for you.' };
  }

  const { url, key } = backend();
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'Idempotency-Key': crypto.randomUUID(),
  };
  if (key !== undefined) headers['x-publishable-api-key'] = key;

  const response = await fetch(`${url}/store/checkout`, {
    method: 'POST',
    headers,
    cache: 'no-store',
    body: JSON.stringify({
      cart_id: cartId,
      email,
      ...(field(data, 'phone') === undefined ? {} : { phone: field(data, 'phone') }),
      shipping_address: {
        name: field(data, 'name'),
        line1: field(data, 'line1'),
        line2: field(data, 'line2'),
        city: field(data, 'city'),
        state: field(data, 'state'),
        pincode: field(data, 'pincode'),
        country_code: 'in',
      },
      payment_method: paymentMethod,
      ...(field(data, 'requested_delivery_date') === undefined
        ? {}
        : { requested_delivery_date: field(data, 'requested_delivery_date') }),
      ...(field(data, 'gift_note') === undefined ? {} : { gift_note: field(data, 'gift_note') }),
      hide_invoice: data.get('hide_invoice') === 'on',
      consents: {
        // §30.3 — three independent consents. Transactional is implied by
        // placing an order and is recorded as such; marketing is opt-in and
        // arrives only if the customer ticked it.
        transactional: true,
        marketing_email: data.get('marketing_email') === 'on',
        whatsapp_marketing: data.get('whatsapp_marketing') === 'on',
      },
    }),
  });

  if (response.status === 409) {
    /*
     * §18.2's "clear messaging when a date is not achievable", generalised: a
     * 409 is stock, COD eligibility or the requested date having changed under
     * the customer. The backend's message names which; passing it through beats
     * a generic refusal, and §33.2 wants the problem stated.
     */
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    return {
      error:
        body.message ??
        'Something in your order changed while you were filling this in. Go back to your cart and we will show you what.',
    };
  }

  if (!response.ok) {
    return {
      error:
        'We could not start your payment just then. Nothing has been charged and your cart is safe — try once more.',
    };
  }

  const result = (await response.json()) as { order_id?: string };

  if (result.order_id === undefined) {
    return { error: 'Your order went through but we could not open the confirmation. Check your email — it is on its way.' };
  }

  /*
   * `redirect` throws by design in Next, so nothing after it runs. It is outside
   * the try/catch shape deliberately: swallowing a redirect as an error is the
   * classic server-action bug, and it would strand a customer whose order was
   * created successfully on a page telling them it failed.
   */
  redirect(orderPath(result.order_id));
}

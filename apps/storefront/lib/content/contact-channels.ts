/**
 * How a customer reaches a person (§9.2, §23.1).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE DEFINITION, BECAUSE A STALE PHONE NUMBER IS A LOST ORDER
 *
 * These appear on the contact page, in the FAQ, in the newsletter section, on
 * the checkout's trust row (§18.2 — "support contact visible on the payment
 * step") and in the order-confirmation copy. Written out five times, four of
 * them are wrong the first time the number changes.
 *
 * WHATSAPP IS A DEEP LINK, AND THE PREFILLED TEXT IS DELIBERATE
 *
 * §23.1 makes WhatsApp the primary support channel for this market. `wa.me`
 * with a prefilled message means the customer's first message already says what
 * they are asking about, which is the difference between a conversation that
 * starts with "hi" and one that starts with a question. The number is in
 * international format without punctuation, which is the only format `wa.me`
 * accepts — a formatted number produces a link that opens WhatsApp and then
 * fails to find the contact.
 *
 * PROVISIONAL VALUES. The number and address below are placeholders for the
 * owner's real ones and are marked as such rather than looking authoritative.
 * They belong in the admin's settings when E8 builds it; until then, changing
 * them is a change to this file and nothing else.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.2  Contact / FAQ
 * @see §23.1 Channel strategy
 * @see §18.2 Trust marks — support contact visible at payment
 */

/**
 * Real WhatsApp number from `NEXT_PUBLIC_WHATSAPP_NUMBER` (digits only,
 * international format without `+`). Unset or still equal to the old
 * placeholder (`919000000000`), WhatsApp links are omitted rather than
 * rendering a dead link.
 */
function whatsappNumber(): string | undefined {
  const raw = process.env['NEXT_PUBLIC_WHATSAPP_NUMBER'];
  if (raw === undefined) return undefined;
  const digits = raw.replace(/\D/gu, '');
  if (digits.length === 0 || digits === '919000000000') return undefined;
  return digits;
}

const WHATSAPP_GREETING = 'Hello — I have a question about an order from The Muse Studio.';
const RESOLVED_WHATSAPP_NUMBER = whatsappNumber();
const EMAIL_ADDRESS = 'chetanyasingh20@gmail.com';

export const CONTACT_CHANNELS = Object.freeze({
  whatsapp: {
    label: 'WhatsApp',
    action: 'Message us on WhatsApp',
    href:
      RESOLVED_WHATSAPP_NUMBER === undefined
        ? undefined
        : `https://wa.me/${RESOLVED_WHATSAPP_NUMBER}?text=${encodeURIComponent(WHATSAPP_GREETING)}`,
    /** What to tell the customer to expect. §6.1 — no promise we cannot keep. */
    availability: 'Replies within a few hours, 10am to 7pm IST, Monday to Saturday.',
  },
  /**
   * The brand's Instagram. `ig.me/m/` opens a direct message to the account, which
   * is where crochet, hampers and custom orders are quoted.
   */
  instagram: {
    label: 'Instagram',
    action: 'Message us on Instagram',
    handle: '@thee_muse_studio',
    href: 'https://ig.me/m/thee_muse_studio',
    profileHref: 'https://www.instagram.com/thee_muse_studio/',
    availability: 'New pieces, custom orders and bulk enquiries.',
  },
  email: {
    label: 'Email',
    action: 'Email us',
    address: EMAIL_ADDRESS,
    href: `mailto:${EMAIL_ADDRESS}`,
    availability: 'We answer within one working day.',
  },
  /**
   * §30.4 requires a published business address on an Indian storefront. This is
   * the workshop, and it is deliberately *not* presented as somewhere to visit —
   * §25.2's `LocalBusiness` note applies for the same reason: it is not open to
   * the public.
   */
  postal: {
    label: 'Workshop',
    lines: ['The Muse Studio', 'Mumbai, Maharashtra, India'],
    note: 'A workshop rather than a shop — not open to visitors.',
  },
} as const);

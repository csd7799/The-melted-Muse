import { ZoneSection } from './zone-section.tsx';

/**
 * Zone 6 — Trust row (§12.1).
 *
 * "Handmade, secure payment, easy returns, GST invoice. Icons plus labels."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * "ICONS PLUS LABELS" IS THE REQUIREMENT, AND IT IS A REQUIREMENT
 *
 * §12.1 says icons *plus* labels, and §5.5 says never signal with an icon or a
 * colour alone. A row of four glyphs is the version of this that ships most
 * often and communicates least: a shield means "secure" to a designer and
 * nothing in particular to a first-time buyer deciding whether to enter a card
 * number on a brand they met four minutes ago.
 *
 * So every item here carries a label, and the icon is `aria-hidden` — it is
 * decoration on top of text, not text substituted by decoration.
 *
 * THE CLAIMS ARE SPECIFIC, WHICH IS WHAT MAKES THEM WORTH ANYTHING
 *
 * "Secure payment" is a claim any site makes. "Razorpay — cards, UPI, netbanking"
 * is a checkable fact. §16.1 lists trust as a conversion barrier for a new
 * brand, and the generic version of this row is the one that fails to address
 * it. Each item is therefore one short, verifiable sentence rather than a badge.
 * ─────────────────────────────────────────────────────────────────────────────
 */

interface TrustItem {
  readonly label: string;
  readonly detail: string;
  /** Inline SVG rather than an icon font — no extra request, no FOIT (§29.2). */
  readonly icon: React.ReactNode;
}

/** 20×20, `currentColor`, no fill. Sized by the text they sit beside. */
const iconProps = {
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

const ITEMS: readonly TrustItem[] = [
  {
    label: 'Hand-poured',
    detail: 'Made in small batches in Mumbai, not imported and relabelled.',
    icon: (
      <svg {...iconProps}>
        <path d="M12 3c1.5 2.5 3 4 3 6a3 3 0 1 1-6 0c0-2 1.5-3.5 3-6Z" />
        <path d="M6 21h12" />
        <path d="M8 21v-3a4 4 0 0 1 8 0v3" />
      </svg>
    ),
  },
  {
    label: 'Pay after we confirm',
    detail: 'We message you UPI details once your order is confirmed. No card needed here.',
    icon: (
      <svg {...iconProps}>
        <rect x="4" y="10" width="16" height="10" rx="2" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      </svg>
    ),
  },
  {
    label: 'Easy returns',
    detail: 'Seven days on unopened items. Personalised pieces are the exception.',
    icon: (
      <svg {...iconProps}>
        <path d="M3 12a9 9 0 1 0 3-6.7" />
        <path d="M3 4v5h5" />
      </svg>
    ),
  },
  {
    label: 'Talk to the maker',
    detail: 'Questions or a custom colour? Message @thee_muse_studio on Instagram.',
    icon: (
      <svg {...iconProps}>
        <path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z" />
        <path d="M9 8h6M9 12h6" />
      </svg>
    ),
  },
];

export function TrustRow() {
  return (
    <ZoneSection id="trust-row" heading="Why you can order with confidence" headingHidden>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {ITEMS.map((item) => (
          <li key={item.label} className="flex items-start gap-3">
            <span className="mt-1 shrink-0 text-brand-amber-deep">{item.icon}</span>
            <span className="font-body text-body-sm">
              <strong className="block text-text-heading">{item.label}</strong>
              <span className="text-text-muted">{item.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </ZoneSection>
  );
}

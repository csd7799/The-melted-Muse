import Image from 'next/image';

import { FOOTER_SECTIONS } from '@/features/navigation/primary-nav.ts';
import { CONTACT_CHANNELS } from '@/lib/content/contact-channels.ts';

/**
 * The site footer (§9.2).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THE FOOTER IS FOR, GIVEN THE HEADER IS CAPPED AT FIVE
 *
 * §9.1 allows five top-level nav items and spends all five on shopping routes.
 * That is the right call and it leaves the policy, help and company pages
 * somewhere — here. A "Legal" entry in the header would spend a fifth of the
 * menu's attention on pages a customer visits once.
 *
 * §30.4 also makes some of these non-optional rather than courtesy links: an
 * Indian storefront must reach its cancellation, refund and privacy policies
 * from every page, and the footer is the only element that appears on all of
 * them.
 *
 * A server component. Nothing here is interactive, so none of it needs to reach
 * the client bundle (§29.2).
 * ─────────────────────────────────────────────────────────────────────────────
 */

const FOOTER_LINK =
  'inline-flex min-h-[var(--tmm-target-recommended)] items-center rounded-md ' +
  'font-body text-body-sm text-text-muted ' +
  'hover:text-text-heading hover:underline underline-offset-4 ' +
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page';

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-border-subtle bg-surface-page">
      <div className="mx-auto max-w-6xl px-4 py-10">
        <div className="grid grid-cols-2 gap-8 lg:grid-cols-4">
          {FOOTER_SECTIONS.map((section) => (
            <nav key={section.label} aria-labelledby={`footer-${section.label.toLowerCase()}`}>
              {/*
                Each column is a named landmark rather than an unlabelled list.
                Four `<nav>` elements with no accessible name are announced as
                four identical "navigation" regions, which is worse than one.
              */}
              <h2
                id={`footer-${section.label.toLowerCase()}`}
                className="font-display text-heading-sm text-text-heading"
              >
                {section.label}
              </h2>
              <ul className="mt-2 flex flex-col">
                {section.links.map((link) => (
                  <li key={link.href}>
                    <a href={link.href} className={FOOTER_LINK}>
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-10 flex flex-col items-center gap-3 border-t border-border-subtle pt-8 text-center">
          <Image src="/brand/logo.png" alt="" width={112} height={112} loading="lazy" />
          <p className="font-display text-body-md text-text-heading">Made by hand. Chosen by heart.</p>
          <a href={CONTACT_CHANNELS.instagram.profileHref} className={FOOTER_LINK}>
            Follow {CONTACT_CHANNELS.instagram.handle} on Instagram
          </a>
          <p className="font-body text-body-sm text-text-muted">
            {/*
              A fixed year, not `new Date().getFullYear()`. On a statically
              rendered page that call is evaluated at BUILD time, so a site built
              in December quietly shows the wrong year all through January — and
              in a client component it is a hydration mismatch instead. Neither
              failure is worth the automation on a string that changes annually.
            */}
            © 2027 The Muse Studio. Hand-poured in Mumbai, India.
          </p>
        </div>
      </div>
    </footer>
  );
}

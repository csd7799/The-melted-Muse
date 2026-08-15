import { GIFT_FINDER_STEPS } from '../content.ts';

import { HomeSection } from './home-section.tsx';

/**
 * Section 7 — the gift finder entry (§10.1, §13.2).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §13.2: "THIS IS THE MOST VALUABLE DISCOVERY TOOL ON THE SITE AND DESERVES MORE
 * THOUGHT THAN A QUIZ WIDGET."
 *
 * The finder itself — occasion, then recipient, then budget, then a shortlist —
 * is roadmap **E9**. §10.1 calls this slot "the highest-value module for the
 * undecided shopper", which is the largest and least-served segment on the site,
 * so leaving it as a disabled tile reading "coming soon" would be the worst
 * available answer: a dead control in the one place §13.2 says a decision gets
 * made.
 *
 * So the entry point ships without the quiz. The three steps are shown as
 * §13.2's own sequence, and each example under them is a **real link to a page
 * that exists today** — the occasion pages, the recipient pages, the budget
 * collections. An undecided visitor gets exactly what the finished finder would
 * have given them, minus the state that carries an answer from step one into
 * step two.
 *
 * That missing state is the whole of E9's value, and it is why this is an entry
 * point rather than a replacement. When the finder lands, the heading and the
 * three steps stay and the examples become its first question.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §13.2 The gift finder
 * @see §10.1 Section 7
 */
export function GiftFinderEntry() {
  return (
    <HomeSection
      id="gift-finder"
      heading="Not sure what to send?"
      standfirst="Three questions, and each answer is already a page you can browse."
    >
      <ol className="grid gap-4 sm:grid-cols-3">
        {GIFT_FINDER_STEPS.map((step, index) => (
          <li
            key={step.step}
            className="flex flex-col gap-3 rounded-md border border-border-subtle bg-surface-card p-5"
          >
            <p className="font-body text-body-sm text-text-muted">
              {/*
                The step number is in the text rather than only in the ordered
                list's marker: a `<ol>` inside a grid loses its visible numbering
                in most browsers, and "Occasion → Recipient → Budget" is a
                sequence the customer needs to read as one.
              */}
              Step {index + 1}
            </p>
            <h3 className="font-display text-heading-sm text-text-heading">{step.question}</h3>
            <ul className="flex flex-wrap gap-2">
              {step.examples.map((example) => (
                <li key={example.href}>
                  <a
                    href={example.href}
                    className={
                      'inline-flex min-h-[var(--tmm-target-minimum)] items-center rounded-full ' +
                      'border border-border-strong px-3 font-body text-body-sm text-text-body ' +
                      'hover:border-brand-amber-deep hover:text-text-heading ' +
                      'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
                      'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-card'
                    }
                  >
                    {example.label}
                    <span className="sr-only"> — {step.step.toLowerCase()}</span>
                  </a>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </HomeSection>
  );
}

import { ANNOUNCEMENT } from '../content.ts';

/**
 * Section 1 — the announcement bar (§10.1).
 *
 * "Free-shipping threshold, festive delivery cut-off, active sale. **One message
 * at a time — a rotating carousel here is read by nobody.**"
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE RULE IS ENFORCED BY THE TYPE, NOT BY THIS COMPONENT
 *
 * `ANNOUNCEMENT` is one object with one `message`. It could as easily have been
 * an array, and within a month it would hold three — a second message is always
 * defensible on its own, and the third arrives as a carousel. §10.2 rules
 * carousels out for primary content and §10.1 rules them out here specifically.
 *
 * "STICKY" IS NOT `position: sticky` HERE
 *
 * §10.1's table calls the bar sticky. On a phone, a bar pinned to the top of the
 * viewport costs a permanent slice of a screen that §10.2 has already fully
 * allocated — "above the fold on mobile: hero image, one line of copy, one
 * button. Nothing else." A sticky bar means one of those three moves below the
 * fold, which contradicts the harder rule.
 *
 * So it scrolls away. If the owner wants it pinned, the class list is one word
 * and the trade is stated here rather than discovered in a Lighthouse report.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function AnnouncementBar() {
  const content = (
    <>
      {ANNOUNCEMENT.message}
      {ANNOUNCEMENT.href === undefined ? null : (
        <span aria-hidden="true"> →</span>
      )}
    </>
  );

  return (
    <section
      aria-label="Announcement"
      className="bg-brand-amber-deep text-text-on-amber-deep"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-center px-4 py-2 text-center">
        {ANNOUNCEMENT.href === undefined ? (
          <p className="font-body text-body-sm">{content}</p>
        ) : (
          <a
            href={ANNOUNCEMENT.href}
            className={
              'inline-flex min-h-[var(--tmm-target-minimum)] items-center rounded-md px-2 ' +
              'font-body text-body-sm underline underline-offset-4 ' +
              'outline-none focus-visible:ring-2 focus-visible:ring-surface-page'
            }
          >
            {content}
          </a>
        )}
      </div>
    </section>
  );
}

import type { Metadata } from 'next';

import { PAGE_KINDS, robotsFor } from '@tmm/seo';
import { formatMoney } from '@tmm/ui/money';

import { buildShortlist, finderSteps, type FinderStep } from '@/lib/discovery/client.ts';
import { productPath } from '@/lib/url/routes.ts';

/**
 * `/gift-finder` — §13.2, and `/gift-finder?…` carries the answers.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE WHOLE FLOW IS QUERY PARAMETERS AND ONE GET FORM PER STEP
 *
 * No client component, no state machine in the browser, and that is a decision
 * rather than a shortcut:
 *
 *   - **It works before hydration.** §19 makes mobile the default and §29.2 budgets
 *     this page; a four-step wizard that needs JavaScript to advance is four steps
 *     nobody on a slow connection completes.
 *   - **The URL is the state**, so back and forward do what a customer expects,
 *     and a half-finished brief can be shared or reopened.
 *   - **The shortlist code is derived**, so `/gift-finder/s/{code}` renders from the
 *     code alone with no database row — which is what makes §13.2's "shareable"
 *     honest and cacheable.
 *
 * The server decides the next question (`nextStep`), so the storefront never
 * encodes the step order and cannot disagree with `@tmm/gift-finder` about which
 * question is optional.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const metadata: Metadata = {
  title: 'Gift finder',
  description:
    'Three questions — the occasion, who it is for, and what you would like to spend — and we will suggest something.',
  robots: robotsFor(PAGE_KINDS.STATIC),
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function GiftFinderPage({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<React.ReactElement> {
  const params = await searchParams;

  const answers: Record<string, string> = {};
  for (const step of ['occasion', 'recipient', 'budget', 'mood']) {
    const value = params[step];
    if (typeof value === 'string' && value !== '') answers[step] = value;
  }

  const [steps, answer] = await Promise.all([finderSteps(), buildShortlist(answers)]);

  if (steps.length === 0) {
    // The questions come from the server because they are §21.2 tag values; with
    // the backend unreachable there is nothing honest to render, so the page says
    // so and offers the alternative rather than showing an empty form.
    return (
      <div className="mx-auto max-w-2xl px-4 py-12">
        <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">Gift finder</h1>
        <p className="mt-4 text-body-md text-text-body">
          The gift finder is unavailable just now. Have a look at{' '}
          <a href="/search" className="text-brand-amber-deep underline">
            everything we make
          </a>{' '}
          in the meantime.
        </p>
      </div>
    );
  }

  const nextStep = answer?.next_step ?? steps[0]?.step ?? null;
  const shortlist = answer?.shortlist ?? null;
  const progress = answer?.progress ?? { answered: 0, required: 3 };

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">Find a gift</h1>

      <p className="mt-2 text-body-sm text-text-muted">
        {/*
          The bar counts REQUIRED steps only. Reading 3/4 when the customer is
          finished is a bar telling them they are not.
        */}
        Question {Math.min(progress.answered + 1, progress.required)} of {progress.required}
        {shortlist === null ? '' : ' — done'}
      </p>

      {/* Answers so far, each removable. A wizard with no way back is a dead end. */}
      <Chosen answers={answers} steps={steps} />

      {shortlist === null && nextStep !== null ? (
        <Question step={steps.find((step) => step.step === nextStep)} answers={answers} />
      ) : null}

      {/*
        §13.2's optional question, offered **beside** the shortlist rather than
        before it. That is what "optional" means as opposed to "last": the three
        required answers are enough to build a list, so the list is built, and the
        fourth question narrows a result the customer can already see.
        `canBuildShortlist` makes the same distinction on the server — this is it
        rendered, and it is why the finder cannot loop on a question nobody has to
        answer.
      */}
      {shortlist !== null && nextStep !== null && answers['mood'] === undefined ? (
        <Question step={steps.find((step) => step.step === nextStep)} answers={answers} optional />
      ) : null}

      {shortlist === null ? null : (
        <section className="mt-10" aria-labelledby="shortlist-heading">
          <h2 id="shortlist-heading" className="text-body-lg text-text-heading">
            Six we would suggest
          </h2>

          {/*
            §13.2 never widens a brief silently. Whatever the finder gave up is
            printed here, above the results, in its own words.
          */}
          {shortlist.relaxations.map((relaxation) => (
            <p
              key={relaxation.dropped}
              className="mt-3 rounded-md border border-border-subtle bg-surface-card p-3 text-body-sm text-text-muted"
            >
              {relaxation.explanation}
            </p>
          ))}

          {shortlist.entries.length === 0 ? (
            <p className="mt-4 text-body-md text-text-body">
              We do not have anything for that brief yet. That is useful to know — it goes
              straight into what we make next.
            </p>
          ) : (
            <ul className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
              {shortlist.entries.map((entry) => (
                <li key={entry.product_id} className="rounded-md border border-border-subtle p-4">
                  <a href={productPath(entry.handle)} className="text-body-md text-text-heading">
                    {entry.title}
                  </a>
                  <p className="mt-1 text-body-md text-text-body">
                    {formatMoney(entry.price_minor)}
                  </p>
                  {/*
                    The reasons are earned — `scoreCandidate` only produces one for
                    a match that actually happened, so nothing here claims a fit the
                    product does not have.
                  */}
                  <ul className="mt-2 space-y-1 text-body-sm text-text-muted">
                    {entry.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}

          <p className="mt-8 text-body-sm text-text-muted">
            Share this list:{' '}
            <code className="text-text-body">/gift-finder/s/{shortlist.code}</code>
          </p>
        </section>
      )}
    </div>
  );
}

function Chosen({
  answers,
  steps,
}: {
  answers: Readonly<Record<string, string>>;
  steps: readonly FinderStep[];
}): React.ReactElement | null {
  const entries = Object.entries(answers);
  if (entries.length === 0) return null;

  return (
    <ul className="mt-6 flex flex-wrap gap-2">
      {entries.map(([step, value]) => {
        const remaining = new URLSearchParams(
          Object.entries(answers).filter(([key]) => key !== step),
        );
        const label =
          steps
            .find((definition) => definition.step === step)
            ?.options.find((option) => option.value === value)?.label ?? value;

        return (
          <li key={step}>
            <a
              href={`/gift-finder?${remaining.toString()}`}
              className="inline-flex min-h-[var(--tmm-target-recommended)] items-center gap-2 rounded-full border border-border-subtle px-4 text-body-sm text-text-body hover:bg-border-subtle"
            >
              {label}
              <span aria-hidden="true">×</span>
              <span className="sr-only">— change this answer</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function Question({
  step,
  answers,
  optional = false,
}: {
  step: FinderStep | undefined;
  answers: Readonly<Record<string, string>>;
  optional?: boolean;
}): React.ReactElement | null {
  if (step === undefined) return null;

  return (
    <form action="/gift-finder" method="get" className="mt-8">
      {/* The answers already given, carried forward as hidden fields. */}
      {Object.entries(answers).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}

      <fieldset>
        <legend
          className={
            optional
              ? 'text-body-md text-text-muted'
              : 'text-body-lg text-text-heading'
          }
        >
          {step.question}
        </legend>

        <div className="mt-4 flex flex-wrap gap-2">
          {step.options.map((option) => (
            <button
              key={option.value}
              type="submit"
              name={step.step}
              value={option.value}
              className="min-h-[var(--tmm-target-recommended)] rounded-md border border-border-subtle px-4 text-body-md text-text-body hover:bg-border-subtle focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
            >
              {option.label}
            </button>
          ))}
        </div>

        {/*
          No "skip" control, deliberately. An optional question rendered beside a
          shortlist that already exists is skipped by simply not answering it — and
          a button whose only effect is to submit an empty value would put
          `mood=` in the URL, which reads as an answer nobody gave. §13.2's
          instrumentation records the skip server-side from the absent answer
          (`eventsFor`), so the distinction between "did not answer" and "never
          reached" survives without a control that can be mis-clicked.
        */}
      </fieldset>
    </form>
  );
}

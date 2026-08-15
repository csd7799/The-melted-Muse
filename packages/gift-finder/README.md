# `@tmm/gift-finder`

The **rule-based** gift finder from **Website Planning Document v6.0** §13.2, implemented as roadmap
epic **E9**.

Pure, zero-dependency, no clock, **no randomness**. Occasion → recipient → budget → optional mood,
in, and a scored, explained, shareable shortlist out.

## What it holds

| Area | § | Entry points |
|---|---|---|
| **The four questions and their order** | §13.2 | `STEP_DEFINITIONS`, `nextStep`, `canBuildShortlist`, `progress` |
| **Answer validation at the boundary** | §13.2 | `assertValidAnswers`, `isValidAnswer` |
| **Scoring, filtering, relaxation** | §13.2, §11.3 | `buildShortlist`, `scoreCandidate`, `WEIGHTS` |
| **The shareable shortlist code** | §13.2 | `shortlistCode`, `decodeShortlistCode` |
| **Per-step instrumentation and its funnel** | §13.2, §34.1 | `eventsFor`, `stepAnswered`, `stepSkipped`, `stepFunnel` |

## Why rule-based is not a compromise

The roadmap prints **rule-based** in bold and it is the right call. A launch catalogue has no
behavioural data, so a recommendation model would be trained on nothing and would produce a shuffled
bestsellers list with an order nobody can explain. The rules here are explainable to the owner,
tunable by the owner, testable at a boundary, and correct on day one with four products in the
catalogue.

Every weight is stated with its reason in the header of [`src/shortlist.ts`](src/shortlist.ts).

## Three properties worth protecting

1. **Determinism.** §13.2 asks for a *shareable* shortlist. A shortlist that depends on a clock, a
   random seed or the order rows came back in is one where the link shows the recipient something
   the sender never saw. Ties break on score, then price ascending, then handle.
2. **The code carries no identifier.** `/gift-finder/s/birthday-sibling-under-1000-warm` is derived
   from the answers — no customer, no session, no timestamp. It renders without a database row, is
   cacheable at the edge, and leaks nothing about who was shopping or when.
3. **Nothing is widened silently.** If the brief was too narrow, the shortlist carries `relaxations`
   and the page prints them. Occasion is never relaxed; budget is relaxed last, by exactly one band,
   because showing somebody something they said they could not afford is the change most likely to
   read as a bait.

## Parity with the catalogue and with search

[`src/catalogue-parity.test.ts`](src/catalogue-parity.test.ts) imports `@tmm/catalogue` and
`@tmm/search` **from source, by relative path** — a test-time dependency, exactly as
[`packages/rbac/src/lifecycle-parity.test.ts`](../rbac/src/lifecycle-parity.test.ts) does. It fails
if a finder option stops being a §21.2 tag value, or if a budget ceiling stops being a §13.1
price-band boundary. Both drifts are silent and both produce a page that looks entirely reasonable
while showing the wrong thing.

## Running the tests

```bash
node --test --experimental-strip-types packages/gift-finder/src/*.test.ts
```

# `@tmm/reviews`

The review engine from **Website Planning Document v6.0** §15.2, §16 and §30.3, implemented as
roadmap epic **E10**.

Scope is the roadmap's own parenthesis: *"display in Phase 1; automated request timing in Phase 2."*
Eligibility is decided and tested here; nothing is sent and nothing is scheduled. Phase 2's
scheduler calls `inviteEligibility` — the decision does not move when the sender arrives.

## What it holds

| Area | § | Entry points |
|---|---|---|
| **Verified-purchase invite eligibility** | §15.2 | `inviteEligibility`, `isInviteUsable`, `invitePrompt`, `SETTLING_DAYS` |
| **Automated screening (a flagger, not a judge)** | §30.4, §16 | `screen`, `FLAG_REASONS` |
| **The moderation state machine** | §15.2 | `canTransition`, `assertTransition`, `isDisplayable` |
| **Photo consent, separately from text** | §30.3 | `displayablePhotos` |
| **Aggregation and its display threshold** | §15.2, §25.2 | `aggregate`, `aggregateRatingSchema` |

## Four rules, each of which is somebody's bad experience

1. **Delivered, not shipped.** Asking about a parcel still in transit is the commonest way a store
   earns a one-star review about its courier.
2. **A settling period per capability.** A candle has to be burned before it can be judged; a teddy
   is judged the moment it is unwrapped. One global delay is wrong for one of them.
3. **Never after a cancellation, refund or remake.** A remake means QC failed (§36.3) — the invite
   arrives as an insult.
4. **A gift order asks a different question.** §8.1's gift flags mean the buyer often never saw the
   product. Asking them to rate the scent produces a guess; asking how the sending went produces
   something true. Both are verified purchases.

## Two things it deliberately does not do

**There is no profanity list.** A word list rejects "this candle is bloody lovely" and passes a
fluent, polite, entirely fabricated review — moderation theatre that catches the least harmful case
and becomes somebody's maintenance job forever. What is checked is *shape*: contact details, links,
markup, and text too short to carry information. Mechanical, almost no false positives, each one a
real abuse.

**Nothing auto-publishes.** A store with forty reviews cannot absorb one bad actor, and §15.2's
trust set is worth more than the hours saved. When volume makes that impractical the change is a
decision with a threshold, not a default nobody chose.

## The display threshold, and why it is a trust feature

A product with one five-star review renders as ★★★★★ 5.0 beside a product with forty reviews
averaging 4.6, and the first looks better. Below `MIN_REVIEWS_FOR_DISPLAY` the aggregate reports
`display: false`: the count and the reviews themselves are shown, the star average is not.
[`src/gift-finder-parity.test.ts`](src/gift-finder-parity.test.ts) fails if this threshold and
`@tmm/gift-finder`'s rating boost ever disagree — otherwise a shortlist cites a rating the PDP
declines to print, and the customer reads that as a broken shop.

## Running the tests

```bash
node --test --experimental-strip-types packages/reviews/src/*.test.ts
```

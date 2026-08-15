# ADR 0002 — Proof non-response: cancel and refund

**Status:** Accepted
**Ruled:** 2026-07-28
**Resolves:** contradiction C1 in `IMPLEMENTATION_ROADMAP.md` §2, assumption A6 in `TECHNICAL_ARCHITECTURE.md` §0

## Context

The planning document gives two opposite instructions for the same event, on the
money path:

- **§14.5** — after 72 hours, **auto-approve** and proceed on the last proof, recorded.
- **§43.3** — after the chase cut-off, transition to **`cancelled_no_response`** and refund. "Never guess and produce."

This cannot be built ambiguously. It is a transition guard in code and a published
policy on the site.

## Decision

**Follow §43.3: cancel and refund.**

When a proof reaches the chase cut-off with no customer response, the order line
transitions to `cancelled_no_response` and a refund is issued. The system never
produces a personalised item the customer has not confirmed.

## Consequences

- `order-state`: `awaiting_proof` gains a timed edge to `cancelled_no_response`. It is a guarded transition like any other — no screen writes the column.
- The chase sequence before the cut-off must be real, because the outcome is now destructive: proof sent → reminder → final notice → cancel. Email is the guaranteed channel; WhatsApp was additive and was never permitted to be the only attempt (risk R4).
  - **Amended 2026-08-07 by D15:** WhatsApp is deferred out of Phase 1, so **email is the only automated attempt**. This ADR's logic is unchanged — the additive channel was never load-bearing — but its margin for error is gone. Both chases remain mandatory (`REQUIRED_CHASE_ATTEMPTS = 2`), and an authenticated, warmed sending domain becomes a precondition of this decision rather than a detail of it: a proof that lands in spam now produces a cancellation and a refund with the customer never having seen it. Tracked as risk **R14**.
- A refund path is required on this edge, which means the compliance module's credit-note mechanism is needed in Phase 1, not Phase 2.
- A policy page must state this in the customer's words before launch. §6.6's microcopy tone applies.
- Carries no liability for a misspelled gift on a product that cannot be resold.
- Revenue cost: some orders that would have shipped are refunded instead. Measure the non-response rate from the first pilot orders — if it is materially above a few percent, the problem is the proof message, not the policy.

## What would reverse this

Evidence after launch that non-response is common *and* that the un-responded
proofs are overwhelmingly ones the customer never disputed. That would be an
argument for §14.5's reading — but it needs data, and the data does not exist yet.

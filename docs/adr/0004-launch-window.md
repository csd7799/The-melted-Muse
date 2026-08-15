# ADR 0004 — Launch window: no fixed date

**Status:** Accepted
**Ruled:** 2026-07-28
**Related:** [0001](0001-commerce-engine.md)

## Context

`IMPLEMENTATION_ROADMAP.md` §10 item 5 asks for a launch date and whether it
targets a festive season, because that single fact can overturn the engine choice:
a festive target under 12 weeks away forces Shopify.

## Decision

**No fixed launch date.** The 14-week plan in §7 stands as written, and
[ADR 0001](0001-commerce-engine.md) holds.

## Consequences

- The Medusa recommendation is safe. No engine reconsideration is pending.
- Sprints are sized by work, not compressed to hit a date — which is the condition under which the §32 physical-sample gate and the §32.1 pre-launch checklist actually get honoured rather than waived.
- **The binding constraints are now external, not developmental.** Three of the seven dependency chains in §7 start outside the development team, and with no date pressure they become the schedule:
  - Product photography — §41.1 names it the most common cause of a delayed launch, and it gates the E2 publish rule (five mandatory shots per product).
  - ~~WhatsApp template approval — days to weeks at the BSP, on the proof-loop critical path. Submit in Sprint 0 regardless of launch date.~~ **Removed 2026-08-07 by D15** — WhatsApp is out of Phase 1 and email carries the proof loop, so this chain no longer exists. What replaces it is our own work on our own schedule: SPF/DKIM/DMARC and sending-domain warm-up. **Two external chains remain, both owner work.**
  - Brand story and product copy — E10 cannot ship without them. A build cannot launch a brand that has not been written (risk R12).
- Print and embroidery font licensing (G4) and identifying a digitising supplier (R2) are purchases with lead times. Start both in Sprint 0.

## What would reverse this

Committing to a festive window. If that happens **and** the window is under 12
weeks out, [ADR 0001](0001-commerce-engine.md) must be re-opened before Sprint 3 —
after Sprint 3 an engine change is a restart, not a refactor.

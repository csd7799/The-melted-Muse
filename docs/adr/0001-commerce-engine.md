# ADR 0001 — Commerce engine: Medusa v2, self-hosted

**Status:** Accepted
**Ruled:** 2026-07-28
**Supersedes:** the open question D1 in `IMPLEMENTATION_ROADMAP.md` §1, assumption A1 in `TECHNICAL_ARCHITECTURE.md` §0
**Related:** [0003](0003-hosting-platform.md), [0004](0004-launch-window.md)

## Context

The planning document (§26.2) chose Path B — a headless commerce backend — but
§26.4 did not name the engine, which left every estimate in the project ungrounded.

Two candidates were compared in `IMPLEMENTATION_ROADMAP.md` §1 D1. The comparison
turned on one fact: four of this specification's non-negotiables live *inside*
checkout, not before it.

- Capacity-gated delivery dates (§21.4, §38.2)
- COD rules by value and pincode (§18.2, §20.1) — the RTO problem named as a top-three margin risk
- The hide-invoice flag (§8.1, §12.2)
- Server-computed personalisation pricing (§27.2)

Shopify's hosted checkout makes each of these an app, a workaround, or a Plus upgrade.

## Decision

**Medusa v2, self-hosted, TypeScript, with Razorpay hosted fields.**

Custom domains — personalisation, proofing, production, delivery promise,
compliance, notification — are first-class Medusa modules in the same runtime,
not plugins around the edges.

## Consequences

- Full control of the checkout surface; the four mechanisms above are native work, not workarounds.
- We are not writing checkout, payment retries, tax handling or fraud screening from scratch — Medusa is a proven engine for those, which is what §26.1 warns against rebuilding.
- PCI scope stays at SAQ-A either way, because Razorpay's hosted fields carry the card data in both options.
- We own uptime, backups and scaling. [ADR 0003](0003-hosting-platform.md) is the mitigation: a managed platform absorbs most of that burden for a single operator.
- No revenue share, no platform lock-in; we own the database.
- Time to launch sits at the longer end of the 10–14 week reference range.

## What would reverse this

A festive launch target under 12 weeks away, or the end of any ongoing developer
relationship (§26.3's condition). [ADR 0004](0004-launch-window.md) confirms neither
applies today.

**A change after Sprint 3 is a restart, not a refactor** (risk R1).

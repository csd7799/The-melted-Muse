# `@tmm/messaging`

The notification policy layer from **Website Planning Document v6.0** §23.1, §23.2 and §30.3, and
[`TECHNICAL_ARCHITECTURE.md`](../../docs/architecture/TECHNICAL_ARCHITECTURE.md) §12–§13, implemented as roadmap epic
**E11**. Shaped by [**D15**](../../docs/architecture/DECISIONS.md) — WhatsApp is deferred; email is the sole automated
channel at launch.

Pure, zero-dependency, no clock, no provider. The Resend adapter and the outbox dispatcher in
[`apps/backend`](../../apps/backend) hold no policy: they call `decideDispatch`, then send or record a
suppression.

## What it holds

| Area | § | Entry points |
|---|---|---|
| **The channel registry** | §23.1, D15 | `CHANNEL_REGISTRY`, `guaranteedChannel`, `assertChannelEnabled` |
| **Three independent consents, as history** | §30.3 | `consentAt`, `currentConsents`, `recordConsentChange`, `withdrawableTypes` |
| **The template catalogue** | §12, §23.1 | `TEMPLATES`, `templateFor`, `missingVariables` |
| **The central dispatch decision** | §23.2 | `decideDispatch`, `SUPPRESSION_REASONS` |

## D15, implemented as a row rather than a branch

D15 defers the channel and names the expensive mistake: *"letting the notification layer harden
around a single channel in the meantime."* So `Channel` still has two members and one of them is
switched off, with the ruling, the reversal path and the calendar cost attached to it in
[`src/channels.ts`](src/channels.ts). Every signature carries the channel dimension and
`notification_log` records it, so reinstating WhatsApp is `enabled: true` plus an adapter.

Per D15, `consent_record` keeps **all three** §30.3 consents including WhatsApp marketing — the
column is free today and a migration later is not — and
[`src/consent.test.ts`](src/consent.test.ts) asserts the three stay independent.

## The three policies, enforced in one place

§23.2 asks for them *"centrally, not per flow"*, so there is one function. A cap implemented in the
marketing sender and forgotten in the low-stock alerter is not a cap.

The check order **is** the policy, and it is documented in the header of
[`src/dispatch.ts`](src/dispatch.ts): channel enabled → hard suppression → consent → duplicate →
frequency cap → renderability.

Three consequences worth knowing before changing it:

- **The proof email needs no opt-in.** §12 and §23.2 define transactional as *not marketing* and
  forbid it from carrying promotions; a proof somebody must approve before their gift is made is part
  of the purchase. `requiresOptIn` encodes that once.
- **A hard bounce outranks even the proof — and escalates.** With WhatsApp deferred, an undeliverable
  proof is roadmap **R14**'s silent failure. The decision returns `escalate: true` so a person phones
  the customer instead of a C1 cancellation arriving unexplained.
- **Cap exemption is per template, not per class.** A review invite is transactional and entirely
  skippable; a proof chase is transactional and load-bearing. Deriving the exemption from the class
  would quietly exempt the first.

## Running the tests

```bash
node --test --experimental-strip-types packages/messaging/src/*.test.ts
```

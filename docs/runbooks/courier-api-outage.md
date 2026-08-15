# Runbook — courier API outage

Shiprocket is unreachable or erroring. Unlike a payment outage, this one is **survivable without
stopping sales** — but only if the delivery promise stays honest while it happens.

---

## 1. Am I in the right runbook?

One or more of these is failing:

- **Rate lookups** — used by the Delivery Promise on the PDP and in the cart.
- **Label generation / pickup** — outbound parcels cannot be manifested.
- **Tracking webhooks** — orders stop advancing to `shipped` / `delivered`.

They fail independently. Establish which before acting: tracking webhooks failing while rates work
is an entirely different day from rates failing.

---

## 2. What is happening to customers right now?

| Failing | Customer sees | Risk |
|---|---|---|
| Rates | A PDP or cart with no delivery date, or a stale one | **A wrong promise is worse than no promise** |
| Labels / pickup | Nothing yet | Orders quietly age; the promise erodes silently |
| Tracking | An order stuck at "shipped" | Support contacts, no revenue impact |

**The first row is the one with a rule attached.** §6.1 forbids manufactured urgency, and the same
principle forbids a manufactured *promise*. A dated delivery commitment shown while the rate service
is down is a guess presented as a fact, and the customer paid for it.

---

## 3. Procedure

### 3.1 Rates down — degrade the promise, do not invent one

The Delivery Promise engine composes capacity, cut-offs and transit time
([`packages/delivery-promise/`](../../packages/delivery-promise/)). Only the transit component
depends on the courier.

1. Fall back to the **conservative** cached transit estimate per zone, not the optimistic one.
2. Widen the promise. A range that is honest beats a date that is wrong.
3. If no cached estimate exists for a pincode, **show no date** — and say why in plain language.
   "We'll confirm your delivery date by email within a few hours" is a sentence a customer can act
   on. A blank space is not, and a guess is worse than both.

⚠️ **Never let a cached rate become a silent permanent default.** Set a reminder to re-check. The
failure mode is not the outage; it is the fallback surviving it by three weeks because nothing
alerted.

### 3.2 Labels and pickup down — keep producing

Production is not blocked by the courier. Orders continue through proofing and production; only
dispatch stalls.

1. Keep producing. Stopping the workshop turns a two-hour API outage into a two-day backlog.
2. Hold packed parcels; do not manifest by hand into a system that will re-manifest them on
   recovery.
3. **Watch the promise dates on orders in the queue.** Any order whose committed date is now at risk
   needs the customer told *today*, not on the day it was due. A late parcel a customer knew about
   is an inconvenience; a late parcel they discover themselves is a refund request.

### 3.3 Tracking webhooks down — do not backfill by hand

Webhooks are idempotent and signature-verified, and they replay. Let them.

Manually advancing orders through the lifecycle to "fix" the display creates states the machine did
not author, and the replayed webhooks then arrive against orders already moved. The guards in
[`packages/order-lifecycle/`](../../packages/order-lifecycle/) will reject the invalid ones, which
is correct behaviour and also a queue of failures somebody has to read.

Check dead-letter depth (§31.3) once recovered, and confirm it drains.

---

## 4. How do I know it is over?

- Rates returning for a spread of pincodes, not just the one you tested.
- **Every fallback removed.** Grep for the cached-estimate switch and confirm it is off.
- Manifested backlog cleared and picked up.
- Dead-letter queue at zero; every stalled order at its true state.
- Every customer whose promise date slipped has been told, by a person.

---

## 5. The part that is not technical

An outage here spends the promise, which is the product. §36's dated delivery commitment is what
differentiates this store from a marketplace listing, and it is a commitment made in public at the
moment of purchase.

So the standing instruction for this runbook is: **when in doubt, tell the customer early and
widen the estimate.** The cost of a conservative date is a slightly worse conversion rate. The cost
of a missed one is a gift that arrived after the birthday.

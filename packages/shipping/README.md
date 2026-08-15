# `@tmm/shipping`

The courier domain from **Website Planning Document v6.0** §26.4, §27.2 and §36.1, implemented as
roadmap epic **E11**. Shiprocket is the provider (§3.4); a `CourierProvider` port keeps
Delhivery-direct available later, which is why the only provider-specific thing in the package is one
status table that says so.

Pure, no clock, no network, no environment. `node:crypto` is a built-in, not a dependency.

## What it holds

| Area | § | Entry points |
|---|---|---|
| **Billable weight** | §26.4 | `billableWeightGrams`, `volumetricWeightGrams` |
| **Rate selection against the promised date** | §12.2, §16.1 | `chooseRate` |
| **The provider status map and monotonic tracking** | §27.2, §36.1 | `mapProviderStatus`, `applyTrackingEvent`, `reduceTrackingFeed` |
| **Webhook verification and idempotency** | §27.2, §43.4 | `verifyWebhookCredential`, `webhookIdempotencyKey` |

## Four decisions worth reading first

1. **The promised date outranks the freight cost.** §12.2 shows the customer *a date* and §16.1 names
   deadline risk as the top conversion barrier. A courier that is ₹18 cheaper and one day slower is
   not a saving — it is a broken promise costing ₹18. If nothing can hit the date, `chooseRate`
   returns the fastest option **and flags the compromise** for §36.1's exception queue rather than
   booking quietly.
2. **Volumetric weight is not an edge case here.** A gift hamper is a large, light box, which is
   exactly where actual and volumetric weight diverge. Quoting on actual weight under-quotes every
   hamper — a margin leak nobody can locate, because each order looks fine on its own.
3. **Tracking is monotonic.** Webhooks arrive out of order and replay is normal (§27.2). Without the
   rule, a replayed `in_transit` un-delivers a delivered order — and D4 makes `lifecycle_state` the
   operational truth, so that re-opens a closed order.
4. **An unknown status code is not a state.** `mapProviderStatus` returns `null` and the shipment
   keeps what it had, instead of a `default:` arm quietly mapping a new provider code to `in_transit`.

## Shiprocket authenticates more weakly than Razorpay, and that changes the design

Razorpay signs the body (HMAC-SHA256), so a valid signature proves the body is intact. Shiprocket
uses a **static shared token** in a header, which proves only that the caller knows the token. Both
schemes are supported, both compare in constant time, and because a token says nothing about the
body, `webhookIdempotencyKey` **refuses** a payload with no provider event id rather than falling
back to a hash of the body — a body hash accepts a replay as new and rejects two genuine updates as
duplicates, which is the opposite of what it is for. The reasoning is in the header of
[`src/webhook.ts`](src/webhook.ts).

## It names lifecycle events; it never writes them

`applyTrackingEvent` returns `lifecycle_event: 'mark_shipped' | 'mark_delivered' | null`. D4 makes
`/admin/orders/:id/transition` the only writer of `lifecycle_state`, and
[`@tmm/order-lifecycle`](../order-lifecycle) sets the precedent by naming effects it never performs.

## Running the tests

```bash
node --test --experimental-strip-types packages/shipping/src/*.test.ts
```

# E7 — cart, checkout and payments

**Status: ◐ CODE LANDED, GOAL NOT DEMONSTRATED.** An order can now be priced, reserved, created at
`pending_payment`, paid for by a signature-verified webhook, invoiced against a gapless statutory
series, released by a TTL sweeper if payment never confirms, and recovered from a failed payment
without losing the cart or its personalisation. **None of it has been run.** No migration has been
applied, no Razorpay sandbox call has been made, and no HTTP request has reached any of the six new
routes.

**The reason is infrastructure, not scheduling, and it is two facts rather than one.** There is no
database — `docker` is not on `PATH` on the development machine and nothing is listening on 5433 or
6379 — and there are no Razorpay sandbox credentials. §5 now partitions its thirteen items by which
of the two blocks each, because the two are procurable separately. What was written instead of a run
is the integration suite and the CI job that runs it, so the moment a `DATABASE_URL` exists R11's
load test executes without further authoring. §7 records the environment fault, and a separate
`node_modules` corruption that produced failures which look like code faults and are not.

§7.1's rule is that an epic is done when its goal demonstrably holds, not when its tasks are ticked.
§5 is the list.

**Roadmap task:** `IMPLEMENTATION_ROADMAP.md` E7 — *"Cart with personalisation thumbnail + summary +
edit-returns-to-studio (§18.1); cross-device persistence; free-shipping progress; pincode estimate in
cart; guest checkout, single scrollable page (§18.2); Razorpay: UPI intent + QR, cards, net banking,
wallets, EMI; **COD rules** by value, pincode, and custom-item flag; optional partial advance (§18.2,
§20.1); gift note, gift wrap upgrade, **hide-invoice flag** (§8.1, §12.2); atomic stock reservation
with TTL and release (§27.2, §43.3); idempotent, signature-verified payment webhooks (§43.4, I4);
failure handling that never loses cart or personalisation; recovery link by email + WhatsApp; GST
invoice with HSN, place-of-supply, gapless sequence (G7)."*
**Gaps:** G2 — the cart↔design contract. G7 — GST invoice numbering. G15 — COD/RTO risk inputs.
**Risks:** R7 — client-supplied price. R11 — invoice sequence gaps under concurrency.
**Decision ruled:** **D16** — displayed prices are GST-inclusive.
**Sprint:** S3–S4.

---

## 1. What was actually missing

Three separate holes, and only the first is the one anybody would have guessed.

### The webhook that nothing could produce

`@tmm/order-lifecycle` has carried this since Sprint 0, in `context.ts`:

> *"Razorpay webhook signature verification result (§43.4). A payment event without a verified
> signature is not a payment event."*

and a guard that enforces it — `guardPaymentSignatureVerified` — refusing `payment_confirmed` unless
the boolean is true. **Nothing in the codebase set that boolean.** Every caller passed `false`,
including the admin transition endpoint, correctly and deliberately: §43.4 says money confirmations
arrive from Razorpay, never from a person clicking a button.

The consequence is recorded in [`e0-10-sandbox-order.md`](e0-10-sandbox-order.md), which marks the
§43.6 lifecycle walk **PARTIAL** because the harness *cannot get an order out of
`pending_payment`*. The state machine had a door with a lock and no key.

### The reservation TTL was a column nobody read

§43.3's first row reserves stock "with a TTL that releases itself if payment never confirms", and
`stock_reservation.expires_at` has existed since E2 to hold it. Nothing ever read it.

That failure is invisible, which is what makes it expensive. A reservation past its expiry still
counts against availability, so **one abandoned checkout on the last unit of a product takes it off
sale permanently** — no error, no alert, no log line. The product page says "out of stock" for an
item sitting on a shelf. During a festive rush, dozens do.

### The invoice series did not exist, and `count(*) + 1` was the obvious answer

G7 states the requirement and names the trap:

> *"sequential per financial year, non-reusable … a naive `count(*)+1` breaks under concurrency.
> Needs a dedicated sequence with a gapless allocator."*

Two checkouts completing in the same millisecond both read 46 and both issue 47. A duplicate and a
gap are the *same* Rule 46 violation seen from opposite sides, and both put the burden of explanation
on the business rather than on the assessing officer.

---

## 2. Where the rules live now

Three pure packages, matching the arrangement `@tmm/catalogue` and `@tmm/delivery-promise` already
have: zero dependencies, no clock, no environment, runnable under `node --test` with nothing
installed and nothing built.

| Package | § | Holds |
|---|---|---|
| [`@tmm/checkout`](../../packages/checkout/) | §18.1, §18.2, §20.1, §27.2, §23.1 | Cart totalling, COD eligibility, the reservation TTL, payment recovery |
| [`@tmm/tax-invoice`](../../packages/tax-invoice/) | §30.4, G7 | GST split, place of supply, HSN summary, the gapless serial, credit notes |
| [`@tmm/payments`](../../packages/payments/) | §30.2, §43.4 | Razorpay signature verification, webhook classification, amount reconciliation |

And the persistence, in two modules:

| Table | Module | § | Why the engine cannot hold it |
|---|---|---|---|
| [`invoice_sequence`](../../apps/backend/src/modules/compliance/models/invoice-sequence.ts) | compliance | G7 | One row per (series, FY). That row **is** the lock |
| [`invoice`](../../apps/backend/src/modules/compliance/models/invoice.ts) | compliance | §30.4 | Append-only by trigger; a filed document has no lifecycle |
| [`cod_risk_rule`](../../apps/backend/src/modules/payments/models/cod-risk-rule.ts) | payments | §5.4, §20.1 | The only COD input that *learns* |
| [`payment_attempt`](../../apps/backend/src/modules/payments/models/payment-attempt.ts) | payments | E7 | The correspondence a signed webhook must resolve, plus the amount frozen at session creation |
| [`recovery_link`](../../apps/backend/src/modules/payments/models/recovery-link.ts) | payments | §18.2, §23.1 | A single-purpose expiring bearer credential; the hash is stored, never the token |

`invoice` stays in **compliance** and the other three go to a new **payments** module, and the split
is argued rather than filed alphabetically. Compliance holds what the business must be able to
*prove* — its tables are append-only evidence, and a tax document with a statutory series belongs
there. A COD blocklist is edited, an attempt moves through statuses, and a recovery link is consumed.
Putting those three in compliance would turn its append-only rule into a rule with three exceptions,
which is the shape a rule stops being enforced in.

---

## 3. Decisions worth knowing

### Prices are GST-inclusive, and the two invariants fight

**Ruled as D16**, because it is effectively locked at the first real invoice. ₹1,299 on the product
page is ₹1,299 at the payment screen; tax is **extracted**, never added. An Indian checkout that adds
18% at the last step loses the cart, and §18.2 says so.

Two invariants follow and they conflict on roughly half of all amounts:

1. **taxable + tax must equal what was charged.** A rupee that reaches Razorpay but not the invoice
   is a §11.3 reconciliation discrepancy every night with no order attached to it.
2. **CGST must equal SGST.** They are two halves of one rate; an invoice printing ₹58.51 and ₹58.50
   is visibly wrong to anyone who reads it and wrong on the return.

An odd number of paise of tax cannot satisfy both. **Resolution: move one paisa out of tax and into
the taxable value**, so the tax is even and halves cleanly. The inclusive total is untouched, the
halves are equal, and the paisa lands where it understates nothing. Asserted for every amount from 0
to 2,000 paise at all five legal rates in both supply types — 20 range assertions rather than a
handful of hand-picked points, because the boundary is where this breaks.

### A missing GST rate or HSN code refuses checkout

`checkout-cart.ts` throws rather than defaulting to 18%. This is the most important decision in that
file after R7, and the reasoning is that the failure is otherwise **symptomless**: prices are
inclusive, so the total does not move; the invoice looks correct; the tax filed against that HSN code
is wrong until somebody notices at a return, retroactively, on every order of that product. Refusing
is loud, immediate and fixable in the admin in thirty seconds.

The same argument governs `TMM_SELLER_GST_STATE_CODE`, which has **no default**. Karnataka is the
tempting one, because that is where the workshop is. A wrong seller state files every intra-state
supply as inter-state, and GSTR-1 reports the two separately.

### The gapless sequence is a row lock, and deliberately not a Postgres `SEQUENCE`

A `SEQUENCE` is faster and is the obvious answer. It is the wrong one, for a reason that only appears
in production: **`nextval` does not roll back.** A checkout that allocates 47 and then fails — a
payment that does not capture, an exception in the same transaction — leaves 47 consumed and never
issued. That is a gap, in the one series where a gap is a statutory problem, produced by the
mechanism chosen to prevent gaps.

`allocateDocumentNumber` is therefore an `INSERT … ON CONFLICT DO NOTHING` to open the financial year,
then a single `UPDATE … RETURNING` that takes a row lock for its own duration. Written as one
statement rather than the textbook `SELECT … FOR UPDATE` then `UPDATE`, because the two-statement
form is where this gets subtly wrong: drop the `FOR UPDATE` and the code looks identical, passes every
non-concurrent test, and issues duplicates under load. One statement has nowhere to put that mistake.

`@InjectTransactionManager` is what makes the guarantee real — the increment joins the caller's
transaction, so a rolled-back checkout releases the ordinal instead of consuming it.

### The reservation comes before the order

The intuitive ordering is the reverse — you have an order id to reserve against — and it creates an
order for a cart whose stock has already gone, which then has to be cancelled and refunded if the
customer pays in the meantime. Reserving first turns an oversell into a clean 409 with **nothing
written**.

The cost is that the hold needs an owner id before the order has one, so checkout mints a `chk_…` id
and `reassignReservations` re-points the rows once `createOrderWorkflow` returns. That indirection is
the price of the guarantee. The ledger rows are deliberately *not* rewritten: `stock_ledger` is
append-only, and its `reference_id` being the checkout id is correct — that is what the movement
referred to when it happened.

### The Razorpay session comes last

It is the only step that leaves our database. Everything before it can be rolled back or swept; a
Razorpay order cannot be un-created. Opening it last means the only possible orphan is a Razorpay
session with no order behind it — which costs nothing, expires on its own and is invisible to the
customer. The opposite ordering leaves a paid customer with no order.

### The webhook dedupe key is not the event id

`payment.captured` and `order.paid` are **two events, with two event ids, describing one payment**,
and both mean "confirmed". Keyed on the event id alone the second one is a fresh request confirming
an already-confirmed order, and the compare-and-swap in `applyTransition` refuses it as an illegal
transition — so a perfectly normal payment logs an error on *every single order*.

So a confirmation is keyed on the thing it is about, the Razorpay order; a refund on the refund id,
because two refunds against one payment are two separate obligations that must not collapse into one.
The event id is the fallback for payloads carrying no identity to key on, which is exactly when there
is nothing to double-apply.

### The webhook answers 200 for almost everything

A non-2xx makes Razorpay retry, which is right for a transient fault on our side and wrong for
everything else. An unknown Razorpay order will still be unknown in ten minutes. The only non-2xx
answers are **401** for a signature that did not verify (do not retry — fix the dashboard) and **500**
for verification that could not be *attempted*.

That 500 is the interesting one. An unset `RAZORPAY_WEBHOOK_SECRET` must **not** be reported as a bad
signature: it would look identical to a forged request, and every real payment would be refused while
the logs read "bad signature". A 500 makes Razorpay retry, so once the secret is deployed no payment
is lost.

**An amount mismatch answers 200.** Signature valid, money wrong — almost certainly ours, a cart
mutated in a second tab between session creation and payment. The order does **not** move to `paid`
(that fulfils a short-paid order) and does **not** move to `failed` (that tells a charged customer
their payment failed). It is audited, escalated, and left for a human, because retrying cannot fix it.

### A failed invoice must not un-pay an order

Invoice issuance runs *after* the transition and its failure is swallowed to a log line — the
opposite of the posture everywhere else on that route, so it is argued rather than assumed. The money
has arrived and the order has moved. Paid-but-uninvoiced is a recoverable state a human finishes in an
afternoon; there is no recoverable state on the other side of a 500 there.

### COD is invoiced at placement, because no webhook will ever arrive

§11.2: COD is an order property, not a payment method. There is no Razorpay session, so the route
that invoices a prepaid order never fires. Without the block in `POST /store/checkout`, **every COD
order would be uninvoiced** and the series would silently contain only the prepaid half of the
business — a G7 gap arrived at by omission rather than by a race.

Issuing at placement rather than at collection is a deliberate reading: a tax invoice must accompany
the goods, and for COD the goods leave before the money arrives. A refused parcel is reversed by a
credit note, which is why `buildCreditNote` exists.

### The invoice is built from a snapshot frozen at checkout

`invoice_basis` on the order's metadata: lines with HSN and rate, charges, discount, the amount
charged, the ship-to state. §28.2's snapshot rule, applied to tax.

Re-deriving it when the webhook lands would read the world as it is *then* — a cart the customer has
since edited, a GST rate the owner corrected this morning, a template that changed — and produce an
invoice that does not match what was charged. The amount charged is the one number that cannot be
revised.

`buildInvoice` also runs **before** an ordinal is consumed, with a provisional ordinal of 1, purely so
that a basis which does not add up is refused *without burning a number*. Allocating first and then
discovering the arithmetic fails would leave a gap.

### A client-supplied price is refused, not ignored

R7's mitigation says "request-body prices ignored". The line-item endpoint goes further and rejects
them, and the reason is operational rather than theoretical: an ignored field produces a 200, so the
attacker learns nothing and **neither do we**. A 422 with a named code lands in the logs, so a probe
against §27.2's "single most commonly exploited weakness in custom e-commerce builds" is something
somebody can see.

It is implemented as an allow-list of three keys rather than a check for `price`, so `unit_price`,
`amount`, `total` and whatever the next attempt is called are all refused by the same line.

The deeper guarantee is structural. `loadPricedCart` takes a **cart id and no prices**;
`computeCartTotals` takes no price either. There is no parameter an attacker can aim at, which is
stronger than any amount of validation on one. That is also why add-to-cart calls
`addToCartWorkflow` rather than `cartModule.addLineItems` — the module method's type *requires*
`unit_price`, and the only price this route could reach for is the one on the request. The type error
was the design saying so.

### The TTL sweeper waits ninety seconds past expiry

Not slack. A payment at T+29:58 produces a webhook that may land at T+30:03, after expiry — and
releasing on the stroke of the TTL releases the stock of a **paid** order, which sells the same unit
twice. The webhook still wins on its own merits (the sweeper only touches orders still in
`pending_payment`), so the grace is a second line of defence on the one race that is unrecoverable.

The sweeper also marks the attempt `abandoned`, **not** `failed`. Nothing went wrong; the customer
left. A wave of abandonment is a checkout problem and a wave of failures is a gateway problem, and
§31.3 should be able to tell them apart.

### The recovery link is POST, and returns the cart

POST because it **consumes** the token. A GET would be spent by an email client's link prefetcher, a
corporate scanner or a chat app's preview fetch, and the customer would arrive at a link somebody
else's robot had already used — a failure that is silent, unreproducible, and reads as "the link you
sent me doesn't work".

It returns the **cart**, not the order. The order stays in `payment_failed` — it is the record of what
happened and §43.3 defines no path out of that state. The cart still holds every line and every
`design_id`, which is §18.2's actual promise: *the cart and the personalisation are never lost.*

All three refusal reasons answer **410**, including "unknown". A distinct status for a token that does
not exist turns the endpoint into an oracle for enumeration. With 256 bits that enumeration is
hopeless anyway, but the uniform answer costs nothing.

### D15 reached this epic

WhatsApp is deferred out of Phase 1, so the recovery schedule is email-only at launch. The **policy
default still lists WhatsApp** and the deferral is expressed through `RecoveryReachability` instead —
a channel outage belongs in reachability, not in a constant that would then need un-editing. A test
asserts both halves, so reversing D15 is one caller rather than an archaeology exercise.

---

## 4. What is deliberately not done

**Invoice PDF rendering.** The `invoice` row is written inside the payment transaction and `pdf_key`
is nullable, which is the ordering rather than an omission: the *number* carries the statutory
deadline, and the PDF is a rendering of a row that already exists. A renderer being down must never
stop an invoice being numbered. The row is complete — lines, HSN summary, place of supply, every
amount — so rendering is a worker reading one row.

**Refunds.** `buildCreditNote` exists, is tested, and nothing calls it. §8's manager refund cap is
still unset (**OQ20**, deferred to E7 by the owner and *not* closed here), and `@tmm/rbac` refuses
rather than treating an unset cap as unlimited — so nothing can leak while it stays unanswered. Three
sub-questions remain owed before the first refund is issuable.

**A COD policy table.** `LAUNCH_COD_POLICY` is a named constant, not a settings row, and the same is
true of the shipping rate, the free-shipping threshold and the gift-wrap price. §42.1 lists all of
them as outstanding **owner** decisions; a one-row config table would imply somebody had configured
them. They are visible as unanswered on purpose.

**A cart thumbnail.** `ProductImage` requires `width`/`height` because a thumbnail without reserved
space spends §29.1's CLS budget, and the cart is a column of thumbnails. The payload carries
`product.thumbnail`, which is a URL and nothing else. Supplying invented dimensions to satisfy the
type would spend the budget the type exists to protect; the real fix is to send the `product_shot`
row, which already holds the pixels.

**A written personalisation summary.** §18.1 wants "Name: Ananya · Serif · Amber foil". The cart
payload carries the design id and the surcharge, not the values, so the line says `Personalised`.
Inventing a placeholder that *looks* like a summary would be worse than stating plainly what is known.

**Moderation is not a gate on add-to-cart**, and that is **C3**. The automated pre-screen flags; a
human decides. Blocking add-to-cart on `moderation_status = passed` would put a customer's own
photograph of their child behind a machine's opinion — and §30.3 notes those uploads are frequently of
children, the category the pre-screen produces false positives on. The gate that matters is on
production, not on the cart.

---

## 5. What must be executed before this is ✅

Thirteen items, and they are blocked by **two** things rather than by one, which is worth stating
because the two are procurable independently and by different people:

| Blocker | Unblocks | What it actually is |
|---|---|---|
| A `DATABASE_URL` reaching a real Postgres | 1, 2, 5, 6, 10, 13 | Any Postgres. Docker locally, a Neon branch, or a Supabase project — the connection string is the whole dependency, and it decides nothing about production (D1 and ADR 0003 govern that; [ADR 0005](../adr/0005-supabase-evaluated.md) rules on Supabase as a platform and is untouched by using one as a dev database) |
| Razorpay sandbox credentials | 3, 4, 7, 8, 9, 11, 12 | The account exists (owner, 2026-08-07). The key pair and the **separately issued** webhook signing secret are what remain |

Item 13 is the one worth pulling forward: it is the only item a manual walk cannot substitute for, and
it needs the first blocker only.

1. **Apply the two migrations** against a real Postgres —
   `Migration20260808090000` (compliance: `invoice_sequence`, `invoice`) and
   `Migration20260808093000` (payments: three tables). Both create their tables by hand with
   `IF NOT EXISTS` rather than via `medusa db:generate`, which is a stated departure from this
   folder's convention — see the header of the compliance migration. **Confirm the next
   `db:generate compliance` proposes nothing**; if it proposes recreating either table, a column has
   drifted from its model and must be reconciled rather than dropped.
2. **Set `TMM_SELLER_GST_STATE_CODE`.** Until it is set, orders are paid and left uninvoiced by
   design. `29` for Karnataka.
3. **Obtain the Razorpay sandbox key pair** and set `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`. The
   account exists (owner, 2026-08-07); the keys are what remain.
4. **Create a webhook endpoint in the Razorpay dashboard**, subscribe `payment.captured`,
   `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`, and set
   `RAZORPAY_WEBHOOK_SECRET` to the signing secret it issues. This is a **different** secret from the
   key secret and the two are routinely confused.
5. **Seed a variant with `hsn_code` and `gst_rate_bps` in its metadata.** Checkout refuses a variant
   without them, so nothing can be bought until at least one product carries both.
6. **Confirm an INR region exists.** OQ19 records the development database still being Medusa's
   starter store, which priced E0.10's order in EUR; `loadPricedCart` now refuses a non-INR cart
   outright.
7. **Walk the prepaid path end to end**: add a line, read the cart, `POST /store/checkout`, complete
   the sandbox payment, and confirm the webhook moved the order to `paid` **and** that an
   `INV/…/000001` row exists whose `total_minor` equals what was charged.
8. **Walk it again with the same `Idempotency-Key`** and confirm the second request replays rather
   than creating a second order.
9. **Redeliver the same webhook from the dashboard** and confirm it answers the stored response and
   issues no second invoice.
10. **Walk the COD path** and confirm the order is confirmed, its reservation has `expires_at = null`,
    and an invoice was issued at placement.
11. **Abandon a prepaid checkout** and confirm the sweeper moves it to `payment_failed`, releases the
    stock, marks the attempt `abandoned`, and queues `trigger_payment_recovery`.
12. **Re-run the E0.10 harness.** Its §43.6 walk should pass `pending_payment` for the first time;
    [`e0-10-sandbox-order.md`](e0-10-sandbox-order.md) should then be updated from PARTIAL.
13. **Run the allocator load test** — R11 asks for "tested under load", and this is the one item on
    the list a manual walk cannot cover. **The test is now written**:
    [`invoice-sequence.integration.spec.ts`](../../apps/backend/src/modules/compliance/__tests__/invoice-sequence.integration.spec.ts)
    fires fifty concurrent allocations at one counter row and asserts the result is exactly 1..50
    with no duplicate and no gap, plus the narrower race where twenty requests open a brand-new
    financial year together. A new CI job, `backend-integration`, runs it against Postgres and Redis
    service containers. **It has never executed** — there is no database on the development machine
    (see §7), so this stays on the list until a run is observed. `npm run test:integration:modules
    --workspace @tmm/backend`, with `DATABASE_URL` set.

---

## 6. What was verified

Everything below was run. Nothing on the §5 list was.

Re-run in full on **2026-08-10**; the figures below are that run, not the first one.

| Gate | Result | Command |
|---|---|---|
| The three new packages | **188/188 pass** | `node --test --experimental-strip-types "packages/{checkout,tax-invoice,payments}/src/*.test.ts"` |
| Every pure package | **1484/1484 pass** | `node --test --experimental-strip-types "packages/**/*.test.ts"` |
| Contract parity | 9/9 pass | `node --test --experimental-strip-types packages/contracts/src/*.test.ts` |
| Spec → types drift | `✓ generated.ts matches openapi.yaml` | `node packages/contracts/scripts/check-drift.mjs` |
| Cited paths resolve | `Every cited path resolves.` | `node --experimental-strip-types scripts/check-references.ts` |
| Backend types | **0 errors in E7 files** (3 in the repo, all pre-existing — §7) | `tsc --noEmit -p apps/backend/tsconfig.json` |
| Storefront types | **0 errors in E7 files** (4 in the repo, all E4's — §7) | `tsc --noEmit -p apps/storefront/tsconfig.json` |
| Dual-format emit | ESM + CJS built for all three packages | `tsc -p tsconfig.build{,.cjs}.json` |
| No raw hex | clean | the §5.1 gate over the E7 files |
| Allocator under concurrency (R11) | **written, never run** — no database here | `npm run test:integration:modules --workspace @tmm/backend` |

Three CI steps were added to `domain-tests` rather than one, because each fails for a different
business reason and a single red "E7 tests" step tells the reader nothing about which.

---

## 7. Unrelated failures, and one environment fault

**There is no database, and no Docker, on the development machine.** `docker` is not on `PATH` and
nothing is listening on 5433 or 6379. That is the single reason every item in §5 is unexecuted — it
is not a scheduling decision. The integration suite and its CI job were written instead, so the
moment a `DATABASE_URL` exists the allocator's load test runs without further work.

**The local `node_modules` was corrupted during this work**, and it is worth recording because it
produced failures that look like code faults and are not.

`typescript` was missing seven `lib.*.d.ts` files including `lib.es2023.d.ts`, so `tsc --build`
reported 14 × TS6053 and checked nothing. `@medusajs/framework/dist` was missing most of its
subpaths, which made **committed** files fail — `Migration20260729120000.ts`, unchanged since E2,
reported 41 errors. `bullmq` was missing its entry point.

A first repair attempt failed with `ENOTEMPTY` on `node_modules/jest`. A later
`npm install --no-save` succeeded (`added 3 packages, changed 73`) and restored both TypeScript and
the framework. Typechecking before the repair is not evidence of anything; the figures in §6 are all
post-repair.

**Two test files fail for reasons unrelated to E7:**

- `apps/workers/src/config.test.ts` — `Cannot find package 'bullmq'`. The same corruption; CI does a
  clean `npm ci` and would not see it.
- `apps/storefront/lib/catalogue/from-store-api.test.ts` — fails inside the full root glob and
  **passes 26/26 standalone**.

**The type errors that are not ours, re-checked 2026-08-10.** A concurrent session was writing to
this repository throughout, so this list moved while the work was being done and is recorded as it
stands rather than as it was first seen. The errors previously named here in
`src/lib/asset-pipeline/__tests__/run.unit.spec.ts`, `src/api/store/reviews/route.ts`,
`src/modules/discovery/service.ts` and `src/lib/search/reindex.ts` **no longer reproduce** — that
session fixed them. What remains:

- **Backend, 3 errors, all pre-existing.** `src/lib/__tests__/rate-limit.unit.spec.ts` lines 66–70 —
  a `const verdicts = []` at line 64 inferring `never[]`. This epic's diff on that file is purely
  additive and begins at line 141, so the fault is untouched by it and is left to the epic that owns
  it rather than fixed in passing under an E7 commit.
- **Storefront, 4 errors, all E4's.** `lib/studio/studio-view.test.ts` lines 170–204 — fixtures
  setting optional properties to `undefined` under `exactOptionalPropertyTypes`.

**Zero in E7 files, on both projects.**

**Two environment variables are undocumented and are not ours:**
`NEXT_PUBLIC_MEDUSA_BACKEND_URL` and `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY`, read by
`features/studio/studio.tsx`. `npm run check:env` reports them; the three Razorpay variables and
`TMM_SELLER_GST_STATE_CODE` added here are documented and pass.

---

## 8. Two contract corrections

§43.4 makes `openapi.yaml` the source rather than a description written afterwards, so both of these
are corrections to the spec rather than workarounds in the client.

**`CheckoutResult`** carried `payment: { provider, session_id }`. That is not enough to open hosted
checkout — the browser needs the publishable key and the amount — and it had no way to express
§18.2's partial COD advance. It now distinguishes the two flows by the **presence** of
`payment_session` rather than by a `provider: cod` value, because a COD order opens no session at all
and an absent object is harder to misread than an empty one a client might try to open.

**`Cart`** wrapped every amount in the `Money` envelope and carried only a `subtotal`, which could
express none of §18.1's free-shipping progress, the itemised personalisation share, or §26.2's tax
disclosure. Amounts are now bare integers suffixed `_minor`: one currency, declared once at the top,
rather than `"currency": "INR"` repeated fourteen times with every client arithmetic check reaching
through a wrapper.

The storefront's `getCart` predicted this epic would call "Medusa's own `GET /store/carts/:id`". It
calls **ours**, at the same path — the engine's cart endpoint cannot compute a surcharge from
`personalisation_area.price_delta_minor`, cannot re-validate a design against a template that may
have changed, and cannot state free-shipping progress. All three are why D1 chose a headless engine
over a hosted checkout. Its prediction that "the body of `getCart` changes and no component does"
did hold: every change is inside that file and the new `from-store-api.ts` mapper.

---

## 9. Open questions

**Raised:** **OQ28** — §43.3 reserves stock "with a TTL" and never says how long. 30 minutes plus 90
seconds of release grace is this codebase's judgement. Both ends are expensive and the figure that
would settle it is measurable rather than arguable: p95 from session open to `payment.captured` over
the first hundred orders. Worth measuring before the first festive week rather than after it.

**Not closed:** **OQ20** — the manager refund cap. Deferred to E7 by the owner and still unanswered;
refunds are consequently not built (§4). **OQ19** — the development database's region. `loadPricedCart`
now refuses a non-INR cart, which turns that question from a silent mispricing into a startup-time
refusal, but does not answer it.

---

## 10. Files

```
new  packages/checkout/                     (types, totals, cod, ttl, recovery + 4 test files)
new  packages/tax-invoice/                  (money, place-of-supply, gst, sequence, invoice + 5 test files)
new  packages/payments/                     (signature, webhook + 2 test files)

new  apps/backend/src/modules/payments/      (3 models, service, index, migration)
new  apps/backend/src/modules/compliance/models/invoice.ts
new  apps/backend/src/modules/compliance/models/invoice-sequence.ts
new  apps/backend/src/modules/compliance/migrations/Migration20260808090000.ts
new  apps/backend/src/api/store/checkout/route.ts
new  apps/backend/src/api/store/checkout/recover/route.ts
new  apps/backend/src/api/store/carts/[id]/route.ts
new  apps/backend/src/api/store/carts/[id]/line-items/route.ts
new  apps/backend/src/api/store/carts/[id]/line-items/[line_id]/route.ts
new  apps/backend/src/api/hooks/razorpay/route.ts
new  apps/backend/src/jobs/reservation-ttl-sweeper.ts
new  apps/backend/src/lib/checkout-cart.ts
new  apps/backend/src/lib/cart-view.ts
new  apps/backend/src/lib/issue-invoice.ts
new  apps/backend/src/lib/razorpay-orders.ts
new  apps/backend/src/lib/reservation-inputs.ts
new  apps/backend/src/modules/compliance/__tests__/invoice-sequence.integration.spec.ts
new  apps/storefront/lib/commerce/from-store-api.ts
new  docs/archive/e7-cart-checkout-payments.md

mod  apps/backend/src/modules/compliance/service.ts    allocateDocumentNumber, listIssuedOrdinals,
                                                       issueInvoice, two append-only refusals
mod  apps/backend/src/modules/catalogue/service.ts     reassignReservations
mod  apps/backend/src/modules/compliance/index.ts      the two new models
mod  apps/backend/src/api/middlewares.ts               preserveRawBody for the webhook
mod  apps/backend/src/lib/rate-limit.ts                five new route rules
mod  apps/backend/src/lib/__tests__/rate-limit.unit.spec.ts   checkout closed, recover the named exception
mod  apps/backend/medusa-config.ts                     the payments module
mod  apps/backend/.env.example                         3 Razorpay vars + TMM_SELLER_GST_STATE_CODE
mod  apps/storefront/lib/commerce/get-cart.ts          wired to the real endpoint through the mapper
mod  packages/contracts/openapi.yaml                   Cart, CheckoutResult, 2 new paths
mod  packages/contracts/src/generated.ts               regenerated
mod  .github/workflows/ci.yml                          three domain-test steps + backend-integration job
mod  tsconfig.json / package.json                      the three packages in the build graph
mod  DECISIONS.md                                      D16, and the change-log entry
mod  docs/archive/OPEN_QUESTIONS.md                            OQ28
```

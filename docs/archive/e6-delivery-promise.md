# E6 — the Delivery Promise, wired

**Status: ✅ S3'S SPRINT GOAL DEMONSTRATED — 2026-08-15.** *"A dated delivery promise appears on the
PDP and survives into the cart"* was executed end to end against a real PostgreSQL 16: migration
applied, seed run three times, `GET /store/delivery-estimate` served, the §27.4 cache proven to hit
and to survive Redis being killed, the festive cut-off and the capacity gate proven against seeded
rows, and a mixed basket walked in a browser. §7 is now a list of what was observed rather than a
list of what to do.

**E6's own scope is not complete**: §12.2 asks for the date on PDP, cart **and checkout**, and
checkout is still not surfaced — `features/checkout/` renders no promise. That is E7's page and two
imports, and it is the one row in §3 of `IMPLEMENTATION_ROADMAP.md` that this run did not move.

**Running it found seven defects, and all seven were invisible to review** — four of them stopped
the application dead and had nothing to do with the delivery promise. §8 is the substance of this
update; the arithmetic was never the problem, exactly as G3 predicted, and neither was the wiring.

**Roadmap task:** `IMPLEMENTATION_ROADMAP.md` E6 — *"Pincode serviceability and courier transit
lookup; stock state, personalisation lead time, proof-turnaround allowance; daily production
capacity per capability; festive cut-off calendar; daily dispatch cut-off (§36.1). Output: a **date**,
not a duration (§12.2) — surfaced on PDP, cart, and checkout."*
**Gap:** G3 — *"It is a real service with real caching. Unowned."*
**Improvement:** I8 — the same coverage class as pricing.
**Sprint:** S3, Track A.

---

## 1. What was actually missing

`@tmm/delivery-promise` has existed since Sprint 0: pure, zero-dependency, no clock, 47 tests. G3's
complaint was never about the arithmetic. It was that **nothing owned the inputs**.

Before this work, the numbers that decided a customer's delivery date lived in
`apps/storefront/lib/delivery/get-promise.ts`, as three constants marked `PROVISIONAL`:

| Input | What it was | What is wrong with that |
|---|---|---|
| Serviceability | A six-entry map keyed by **three-digit prefix** | 400001 and 400097 are both "Mumbai" and are not the same lane |
| Capacity | `capacity: []` with `capability: null` | The engine reads that as "packing, not production" — the promise ignored the workshop entirely |
| Dispatch cut-off | `const DISPATCH_CUTOFF_MINUTES = 14 * 60` | §38.3's warning is that this is exactly the number somebody changes in a hurry during a festive week — and changing it meant a deploy |

All three sat in a **client-deployable artefact**. Nobody could see what a value had been, and
nobody could change one without a release.

There was a second copy of the problem in the cart. `features/cart/pincode-estimate.tsx` called the
single-line estimate with `productionLeadDays: 0` and a comment admitting it:

> *"PROVISIONAL. The cart's real lead time is the longest across its lines … Zero means 'stocked,
> packing only', which is optimistic for a basket containing a personalised item."*

Optimistic in the worst available direction: a basket holding a candle and an embroidered teddy
arrives on the teddy's date.

---

## 2. Where the inputs live now

A new backend module, `apps/backend/src/modules/delivery/`, registered in `medusa-config.ts`.
One migration, `Migration20260807090000`, five tables.

| Table | § | Answers |
|---|---|---|
| [`pincode_serviceability`](../../apps/backend/src/modules/delivery/models/pincode-serviceability.ts) | §5.4 | Can the courier reach it? Is COD on? |
| [`courier_transit`](../../apps/backend/src/modules/delivery/models/courier-transit.ts) | E6 | How many days from dispatch to doorstep, per courier per zone |
| [`production_capacity`](../../apps/backend/src/modules/delivery/models/production-capacity.ts) | §5.3, §21.4 | Can the workshop make it that day? |
| [`delivery_cutoff`](../../apps/backend/src/modules/delivery/models/delivery-cutoff.ts) | §5.4, §36.1, §38.2 | Closures, cut-off overrides, and the festive dates customers buy *for* |
| [`delivery_setting`](../../apps/backend/src/modules/delivery/models/delivery-setting.ts) | §36.1, §37.1 | Weekly offs, default cut-off, proof allowance, search horizon |

### Four decisions in the schema worth knowing

**Diwali is two rows, not one.** `delivery_cutoff.kind` discriminates `closure` (the workshop is
shut) from `festive` (the date the customer is buying for) from `cutoff_override` (open, but the van
leaves early). Conflating the first two is the easy mistake — both are "Diwali" in a calendar — and
it either stops the storefront warning about a missed festival or closes the studio on a day it is
meant to be working.

**Date columns are `text`, not `date` or `timestamptz`.** Postgres normalises a timestamp to UTC,
and 2026-11-08 shop-local (Asia/Kolkata) is 2026-11-07T18:30Z — so every row read back naively is
the day before, on every row, forever. `@tmm/delivery-promise` works in shop-local ISO date strings
for the same reason; matching it end to end means no timezone conversion sits between the planner's
calendar and the date a customer is shown. A `CHECK` pins the format so an import cannot drift it to
`08/11/2026`.

**Overbooking is a database-level impossibility.**
`CHECK (slots_used >= 0 AND slots_used <= slots_total)`. §21.4's decrement runs from the lifecycle
transition to `in_production` — a different module, on a different code path from the promise that
reserved the slot. That is exactly the arrangement in which an off-by-one lives for a season, and a
day that has taken on more work than it has capacity for is a workshop that misses dates it already
promised.

**An absent row means "no", not "probably fine".** A pincode with no row is not serviceable; a day
with no capacity row is closed. Both are the same rule the engine already applies internally, and
both are the opposite of the default that lets a festive week quietly over-promise (§38.3). The cost
is real and accepted: when the capacity calendar runs out, the estimate **stops promising** rather
than over-promising. The seed prints how far it is planned.

### `production_capacity` is filed as E5.10, and lives here

The roadmap puts capacity inside the proofing and production pipeline, and its dependency graph
reads `E5.10 capacity ──► E6 delivery promise`. E5 is not built; E6 is. A table owned only by its
future writer is a table the promise cannot read — and the promise is what the table exists for.

So the rows live in the delivery module, and E5's pipeline will decrement them through this module's
service when the `in_production` transition lands. That crossing is a service call, not a foreign
key (§4.2), and the `CHECK` above holds regardless of which module gets the arithmetic wrong.

---

## 3. The service holds no rules

[`DeliveryModuleService`](../../apps/backend/src/modules/delivery/service.ts) reads rows, shapes them
into `DeliveryPromiseInput`, and calls the pure package. It decides exactly one thing: **how wide a
window to read** — `maxSearchDays` plus a 30-day margin, because the engine walks forward from a
dispatch date that is itself after the proof allowance and any weekend.

This is the arrangement `CatalogueModuleService` has with `@tmm/catalogue`, and for the reason §21.4
gives: the date on the product page must be the date enforced at checkout, and the only structural
guarantee of that is that there is **one implementation**. A second one added here — "just a small
adjustment for festive weeks" — drifts within a sprint, and the first anyone hears of it is a
customer whose gift arrived after the birthday.

`promiseFor` takes `placedOn` and `placedAtMinutes` rather than reading a clock, exactly as the
package does. A service that read the clock could not be tested against a Diwali cut-off.

**Settings are parsed and refused, never defaulted.** An absent row takes a documented default; a row
that exists and will not parse **throws**. A cut-off that silently reverts to 14:00 because somebody
typed `"1400"` into the wrong field is wrong for a week before anyone notices, and every promise made
in that week is wrong with it.

---

## 4. The endpoint

[`GET /store/delivery-estimate`](../../apps/backend/src/api/store/delivery-estimate/route.ts). The
contract has published this since Sprint 0 and `RATE_LIMITS` reserved a bucket for it
(60/min, fail-open). Nothing served it until now.

**The stock state selects between two different calculations**, and this is the substance of E6's
"stock state" input rather than a display detail:

- **In stock** → `productionLeadDays: 0`, `capability: null`. Packed and dispatched. No pool
  consumed — handing the engine a capability here would gate packing on the embroidery calendar.
- **Made to order** → the product's `lead_time_days` and `production_capability` from metadata,
  scheduled day by day against `production_capacity`.

**A personalised line is made to order whatever its stock says (§21.3).** This was a bug found while
wiring, and it is the case that looks stocked and is not: the engine's inventory for the candle
counts *blank* candles, and there are forty of them — but nobody ships one with a name on the label
without pouring, curing and labelling it first. Reading the stock level and concluding "packing
only" promises a date that skips the entire workshop, on precisely the lines where the workshop is
the constraint. `toAvailability` in the storefront already applies this rule to the *badge*; the
route now applies it to the *date*.

**Our data errors are 503, not 422.** A missing courier lane or an unparseable setting is our
failure. A 422 would tell the storefront the customer's pincode was invalid, sending them to correct
something that was never wrong and burying the real fault.

### The cache (§27.4)

[`lib/delivery-cache.ts`](../../apps/backend/src/lib/delivery-cache.ts). Three rules, each with a
failure behind it:

1. **The key never contains a product id.** `deliveryCacheKey` builds it from pincode + lead-time
   class + capability, because every product sharing those produces the same answer. Keying by
   product gives one entry per product per pincode and a hit rate near zero on the day it matters
   most.
2. **The key contains the shop-local date**, and the TTL is 60s. An entry written at 13:00 is wrong
   at 14:01 and catastrophically wrong tomorrow. The two mechanisms disagree in the safe direction —
   a key that outlives its day is simply never read again.
3. **A cache failure is a miss, never an error.** The opposite of the rate limiter's fail-closed
   stance on `/store/uploads/sign`, and deliberately so: there, failing open lets an attacker
   through; here, failing closed would take the delivery estimate off every product page during a
   Redis blip.

### One contract change

`DeliveryEstimate` required `promised_date`. That cannot be honoured — an unserviceable pincode has
no date, and a contract demanding one obliges the implementation to invent it, which is the single
worst thing this endpoint can do. §12.2 asks for a date rather than a duration *because* a date is a
promise, and a promise produced by a required field is not one anybody made.

`serviceable` is now the discriminator, mirroring the union in `@tmm/delivery-promise`, and `reason`
is published so the storefront can write the right sentence: a pincode we cannot reach is fixed by a
different address; a full schedule is ours to fix, and sending the customer to edit an address would
be a wasted instruction (§33.2).

`contracts:check` passes. It was **already failing before this work** — `generated.ts` predated the
upload endpoints — and regenerating from the spec closed both.

---

## 5. A basket is not a line

E6 requires the date on the PDP, the cart **and** checkout. A cart is a candle that ships tomorrow
beside an embroidered cushion that needs a proof approved and four working days of stitching, and it
arrives on the slowest of them.

[`computeOrderPromise`](../../packages/delivery-promise/src/order.ts) is the fold, and it is in the
domain package rather than in a cart component. "Take the maximum date" is exactly the kind of rule
that looks too small to test and is required by §21.4 to have one implementation.

**Every fold is pessimistic.** Date: the latest. COD: only if every line allows it (§20.1 — one
custom line withdraws it from the basket, and finding that out at the payment step is a checkout
abandoned at the last screen). Capacity-constrained: if any line was. Missed festive date: the
*earliest* festival any line misses, because that is the deadline the customer is closest to losing.

That asymmetry is deliberate. §16.1 names deadline risk the #1 conversion barrier, and the cost of a
date one day later than necessary is a conversation, while the cost of a date one day earlier than
possible is the occasion.

**One unserviceable line blocks the order**, and `blockingLines` names which — §18.2's checkout is a
single scrollable page with one delivery date on it, and an order that is partly undeliverable has
no such date. Naming the lines is what makes it recoverable: remove the cushion and the order becomes
promisable.

**The panel names the slow line.** A customer left with a Friday and no idea why also has no idea
that removing one item would make it Tuesday. A date the customer cannot act on is half an answer.

### One request per lead-time class, not per line

`getOrderDeliveryPromise` deduplicates on `(variant_id, personalised)`. §27.4's cache key was shaped
for exactly this: a ten-line cart usually holds two or three distinct classes, and they are the same
requests the PDP already warmed.

**A line whose estimate errored fails the whole thing** rather than being folded in as a pessimistic
line. Treating "we could not ask" as "it will be late" would quietly turn an outage into a slipped
promise on every basket containing that item.

---

## 6. Where it is surfaced

| Surface | File | Was |
|---|---|---|
| PDP zone 5 | [`features/product/zones/delivery-estimate.tsx`](../../apps/storefront/features/product/zones/delivery-estimate.tsx) | Computed locally from three `PROVISIONAL` constants |
| Cart | [`features/cart/pincode-estimate.tsx`](../../apps/storefront/features/cart/pincode-estimate.tsx) | `productionLeadDays: 0` for the whole basket |
| Checkout | — | **Not surfaced. `features/checkout/` does not exist (E7).** |

The wording lives once, in
[`components/delivery-promise-notice.tsx`](../../apps/storefront/components/delivery-promise-notice.tsx).
It is in `components/` rather than a feature because §4.1 forbids `features/a` importing from
`features/b`, and three features need it. One engine, one endpoint, one surface is what makes §21.4
structural rather than a matter of discipline — the package makes the *number* the same; that file
makes the *sentence* the same.

The PDP zone is handed a **variant id** rather than a lead time, because a product-level number
cannot tell a stocked candle from a made-to-order one. `ProductView.headlineVariantId` carries it,
and it deliberately follows the same variant the page is priced from — two different choices there
is a page quoting one variant's price beside another's date.

---

## 7. The seven items, executed

All seven were run on **2026-08-15**. Each entry is what was observed, not what was intended.

**The environment first, because this machine had none.** There is no Docker, no WSL and no
PostgreSQL on the development machine, so `npm run infra:up` cannot run at all — which is the real
reason every epic since S2 has said "nothing has been run". PostgreSQL **16.14** was stood up from
the `@embedded-postgres/windows-x64` npm package into a scratch directory, on port 5433 with user
`medusa` and database `medusa` — the same contract `docker-compose.yml` describes, so nothing in the
repository had to be told about it. Redis **5.0.14.1** (the tporadowski Windows build) served
§27.4's cache; the compose file pins `redis:7-alpine`, and the difference is recorded rather than
hidden, because `GET`/`SET`/`EX` is the whole of what the cache uses. Node **24.13.0**, per §7.1's
note that the suites need 22.6+.

**1. Migration applied; every constraint proven to bite.** `Migration20260807090000` created all
five tables and all thirteen indexes, each partial on `deleted_at IS NULL`. The constraints were
tested by trying to violate them inside a transaction and rolling back — **11 of 11**, including the
two this list named:

| Attempted | Refused by |
|---|---|
| `slots_used = 6` against `slots_total = 5` | `production_capacity_not_oversold` |
| `slots_used = 5` against `slots_total = 5` | *accepted* — the boundary is legal, and asserting it is what stops the check being vacuous |
| `slots_used = -1` | `production_capacity_not_oversold` |
| `date = '01/12/2026'` | `production_capacity_date_format` — §2's import-drift guard |
| `cutoff_override` with a null time | `delivery_cutoff_minutes_by_kind` |
| `closure` **with** a time | `delivery_cutoff_minutes_by_kind` — the same rule the other way round |
| `cutoff_override` at 1440 (24:00) | `delivery_cutoff_minutes_by_kind` |
| a five-digit pincode, and one with a leading zero | `pincode_serviceability_format` |
| `delivery_setting.key = 'dispatch_cutoff'` | `delivery_setting_known_key` |
| `courier_transit.days = 31` | `courier_transit_days_range` |

**2. Seed run three times; idempotent, and now says so.** First run wrote 4 settings, 6 courier
lanes, 18 pincodes, 360 capacity rows (120 days × 3 capabilities) and 5 calendar rows. **The second
run reported `+` for all five and should have reported `=`** — see defect 5 in §8. After the fix the
third run reports `=` for every delivery step, the row counts are unchanged, and a `slots_used = 3`
set by hand on `2026-08-15` embroidery **survived the re-seed**, which is the half of this item that
matters.

**3. The endpoint served.** Nine requests, all as specified:

```
411001 + candle                    200  {"serviceable":true,"promised_date":"2026-08-19", …}
411001 + candle&personalised=true  200  {"promised_date":"2026-08-20", proof_turnaround_days:2}
411001 + teddy                     200  {"promised_date":"2026-08-21", production_lead_days:4}
411001 + teddy&personalised=true   200  {"promised_date":"2026-08-22"}
999999 + candle                    200  {"serviceable":false,"reason":"pincode_not_serviceable"}
41100 / abcdef / 011001            422  invalid_pincode
no variant_id                      422  invalid_variant
```

`&personalised=true` moves the date out by exactly the seeded two-day proof allowance, and the
unserviceable pincode is a **200 with `serviceable: false`**, not a 404 — the discriminator §4
argued for, doing its job.

**4. The cache proven, in both directions.** Three identical requests: `miss` at 304.7ms, then
`hit` at 39.4ms and 39.5ms, same date each time. The keys in Redis carry no product id, exactly as
§27.4 requires:

```
dp:v1:2026-08-15:411001|p2t0|pour|s
dp:v1:2026-08-15:411001|p4t2|embroidery|p
```

Redis was then **killed**. The endpoint kept answering `200` with the same correct date, every
response reporting `miss`, at 724–1037ms instead of 39ms. Slower, not broken — which is the whole of
rule 3 in §4's cache section, and the one that cannot be proven by a unit test.

**5. The cut-off proven, with a control.** Driven through `DeliveryModuleService.promiseFor`, which
takes `placedOn` and `placedAtMinutes` rather than reading a clock — the seam its own header says
exists so it can be tested against a Diwali cut-off. The HTTP route stamps the shop clock itself and
correctly cannot be told a date.

| Placed | Dispatches | Why |
|---|---|---|
| 2026-11-06 at 10:00 | **2026-11-06** | inside the seeded 11:00 early-van override |
| 2026-11-06 at 12:00 | **2026-11-07** | past it — Saturday, because the studio works Saturdays |
| 2026-11-05 at 12:00 | **2026-11-05** | **the control**: same stamp, ordinary day, inside the 14:00 default |
| 2026-11-07 at 15:00 | **2026-11-09** | the 8th is both a closure and a Sunday |

The control is the assertion that matters. Without it the first two rows also pass on a build where
every order dispatches tomorrow.

**6. The capacity gate proven, and shown to be per pool.** Baseline embroidery promise
`2026-08-21`, `capacity_constrained: false`. Filling `slots_used = slots_total` across ten days
through the module's own service — the path E5's pipeline will use — moved it to **`2026-09-01`**
with `capacity_constrained: true`. The `pour` pool was unaffected in the same state, which is what
makes it a per-capability calendar rather than a global one. **8 of 8** checks across items 5 and 6.

**7. The PDP and the cart walked in a browser.** Chromium via Playwright, **8 of 8**:

- The PDP shows a **date** for a pincode — *"Arrives Thursday, 20 August"*.
- A stocked line is sooner than a made-to-order one — teddy 18 August, candle 20 August.
- Both lines appear in the cart, under **one** date: *"Your order arrives Wednesday, 19 August"* —
  the candle's date, not the stocked teddy's.
- The cart **names the line that sets it**: *"Amber & Oud Soy Candle is what sets that date —
  everything else is ready sooner."*

That last sentence is §5's claim about a basket, rendered by the real component from a real fold over
two real backend responses. It is the sprint goal.

**Two fixtures were needed to walk item 7, and both are defects rather than test scaffolding** —
defects 6 and 7 in §8. The lines were added over `POST /store/carts/{id}/line-items` and the cart
cookie set directly, because the PDP's "Add to cart" button is inert.

---

## 8. Seven defects found by running it

None of these are delivery-promise bugs. Four of them stopped the whole application, and every one
was invisible to review because each file is correct on its own — the failure is in the pair.

### 1. A GraphQL enum cannot start with a digit, and it stopped every migration

`content/models/redirect.ts` declared `status: model.enum(['301', '302'])`. Medusa projects every
model into a GraphQL schema, and `301` is not a valid GraphQL `Name`, so the schema failed to parse
and **`medusa db:migrate` aborted before running a single migration, for every module**:

```
error: Syntax Error: Expected Name, found Int "301".
```

Fixed by deleting the model — it was also defect 2 — so the surviving `redirect` table stores the
status as an integer with a `CHECK (status_code IN (301, 302))`.

### 2. Two `redirect` tables, both named `redirect`

E3 built `redirect` in the catalogue module; E9/E10 built a second one, different columns, same
table name, in `content`. Both said `create table if not exists`, so whichever module migrated first
would win silently and the second module's `ALTER TABLE … ADD CONSTRAINT` would fail on a column
that did not exist.

The E3 record had already caught the duplicated *resolver* and resolved it in `@tmm/seo`'s favour —
and described the two as sitting *"on opposite sides of one table"*. There were two. Nothing could
say so until a migration ran.

The catalogue's copy survives: it is the one with a consumer
([`GET /store/redirects`](../../apps/backend/src/api/store/redirects/route.ts), read by the storefront's
middleware) and the stricter constraints. The content copy had **no reader and no writer** — its
`allRedirects()` and `countRedirectHit()` were called by nothing. Its `hit_count` and `last_hit_at`
are a real loss and are now an open question rather than a silent deletion. Its `down()` also
dropped `redirect`, which would have taken the catalogue's table with it on a content rollback.

### 3. Five module migrations, two timestamps, ten tables silently absent

**The worst of the seven.** Medusa tracks every module's migrations in **one** `mikro_orm_migrations`
table keyed on the class name alone — there is no module column. Three modules had a
`Migration20260808120000` (compliance, catalogue, proofing) and two had a `Migration20260808130000`
(personalisation, logistics). Modules migrate in `medusa-config.ts` order, so the first recorded the
name and **the rest were treated as already applied and skipped in silence.**

`medusa db:migrate` printed `Migrations completed` and exited 0. Ten tables did not exist:

| Module | Missing |
|---|---|
| catalogue | `redirect` |
| proofing | `proof`, `proof_token`, `proof_escalation`, `production_artefact`, `digitising_task`, `qc_record`, `artefact_download` |
| logistics | `shipment`, `shipment_tracking_event` |

That is most of E5 and half of E11, absent from a database that reported a successful migration.
Fixed by renaming the three skipped migrations to unique timestamps — `Migration20260808120100`,
`Migration20260808120200`, `Migration20260808130100` — and each file now carries a note saying why
the name is load-bearing. **A migration's class name is global to the application, not to its
module**, and nothing in this repository said so.

### 4. Every product page was a 500 in a browser

The seed writes its §7.1 shots against `placeholder.themeltedmuse.local`, a host that deliberately
does not resolve because there is no photography yet. `next/image` **throws** on an unlisted remote
host rather than degrading, so one unlisted host meant the entire page was a 500 rather than a page
with a broken image.

S1's record says the PDP *"renders on a real PDP"* and verified it against
`GET /store/product-page/:handle` returning 200 — which it does. **The API was fine and the page was
not**, and only a browser could tell the difference. Fixed with a development-only
`images.remotePatterns` entry, paired with `DEV_IMAGE_ORIGINS` in
[`csp.ts`](../../apps/storefront/lib/security/csp.ts) so the two halves of that decision stay together —
which is an invariant [`csp.test.ts`](../../apps/storefront/lib/security/csp.test.ts) already asserted,
and which caught the first attempt at this fix. A new case now pins the placeholder host **out** of
the production policy.

### 5. The seed reported `+` where it meant `=`

Every delivery step guards its write with `if (existing.length === 0)`, so a second run writes
nothing — but the caller reported all five with `created()` regardless. A seed that prints
`+ 360 capacity rows` when it wrote none reads exactly like a seed that has just reset a
`slots_used` somebody set deliberately. It had not. Every other section of the script already
distinguished the two; §6 was the one that did not.

### 6. `manage_inventory: false` was read as sold out, so no made-to-order line could be bought

[`stockedQuantities`](../../apps/backend/src/lib/reservation-inputs.ts) sums inventory levels and never
asked whether the variant manages inventory. A made-to-order variant has no level, so the sum is 0
and `checkReservationFeasible` refused the line:

```
409 insufficient_stock — requested 1, available 0
```

On a store whose proposition is made-to-order gifts. The rule it was violating is stated in this
epic's own route: *"A variant that does not manage inventory is made to order by definition (§21.4
tracks those by daily capacity rather than by unit stock)."* Unit reservation and capacity gating are
two mechanisms for two kinds of scarcity; a poured-to-order candle is not scarce in units, it is
scarce in workshop days, and that is `production_capacity` — which E6 enforces, and which is why
granting an unlimited unit count does not grant an unlimited promise.

The seed also marks made-to-order products `manage_inventory: true` with no stock, which is the
other half of the same confusion.

### 7. Every custom cart route was shadowed, so E7's R7 gate was dead code

Medusa registers its own store cart routes at `/store/carts/:id`. Our routes lived under
`[cartId]`, which registers `/store/carts/:cartId` — **a different path**, so both were registered
and the core route, registered first, answered every request.

Nothing failed loudly. `GET /store/carts/:id` returned Medusa's native `{ cart: … }` envelope
instead of `cartView`, so the storefront's `cartFromStoreApi` read `payload.items` on a body whose
items were at `payload.cart.items`, and **the cart page 500'd**. Worse: the R7 gate in
`line-items/route.ts` — *"a request-body price is refused, not ignored"*, which
`IMPLEMENTATION_ROADMAP.md` marks ✅ — **was never running**. Medusa's own validator happened to
reject `unit_price` too, so the outcome looked right and the named, logged refusal this repository
wrote had never executed once.

Fixed by renaming the folders to `[id]` and `[line_id]`, matching the paths Medusa actually
registers. `openapi.yaml` moved with them and `contracts:check` passes.

**An eighth thing was found and is not a defect**: `createProductsWorkflow` accepts
`variants[].metadata` and does not persist it, while the product's own `metadata` survives. So §30.4's
`hsn_code` and `gst_rate_bps` were never written, and `cartView` correctly refused every line — *"this
order could be paid for and then not be invoiceable"*. The seed now writes them explicitly, and
backfills a database seeded before the fix.

---

## 9. What was verified

- **`npm test` — 1737 of 1737 pass**, 417 suites, after every change above.
- **`npm run typecheck:packages` — clean.** Storefront typecheck — clean. Backend typecheck — one
  pre-existing error in [`listing/route.ts`](../../apps/backend/src/api/store/listing/route.ts) (a
  `RemoteQueryFilters` narrowing in E9's work), in a file this run did not touch.
- **`npm run contracts:check` — `✓ src/generated.ts matches openapi.yaml`**, after the cart path
  rename.
- `check-references` resolves every citation — it caught six stale ones created by the renames above,
  which is the gate behaving exactly as designed.
- **The delivery constraint suite — 11 of 11.** **Items 5–6 — 8 of 8.** **The browser walk — 8 of 8.**

---

## 10. What is still not true

Stated plainly, because §7 turning green is the loudest thing in this file and these sit under it.

- **Checkout does not show the date.** §12.2 asks for PDP, cart *and* checkout. `features/checkout/`
  renders no promise; it is two imports once E7's page is walked.
- **The PDP cannot add to a cart.** [`add-to-cart.tsx`](../../apps/storefront/features/product/zones/add-to-cart.tsx)
  renders a `<Button>` with no `onClick`, no enclosing `<form>` and no server action, and
  [`features/cart/actions.ts`](../../apps/storefront/features/cart/actions.ts) has an adjust and a
  remove action but no add. The button is inert markup. Item 7's basket was built over HTTP for that
  reason, so *"survives into the cart"* is proven for the cart page and **not** for the journey into
  it.
- **The seeded catalogue is not buyable without a fixture.** E0.9 creates inventory *items* and no
  *levels*, and Medusa refuses to add a `manage_inventory` variant to a cart without a level at a
  location linked to the cart's sales channel. [`e6-stock-fixture.ts`](../../apps/backend/src/scripts/e6-stock-fixture.ts)
  is a temporary script that gives the teddy and the print stock at the studio and marks the candle
  made to order. It belongs in E0.9's seed or in E2.
- **The publishable key was linked to the wrong sales channel.** Medusa's starter key is bound to
  its own "Default Sales Channel"; the seed's three products live in "The Melted Muse Storefront", so
  a cart built with the storefront's key could never price them. Linked by hand for this run — the
  seed should do it.
- **`production_capacity` is still planned to 2026-12-12 only.** After that every day is closed
  rather than unlimited, which is the safe direction and still means the estimate stops promising.
- **The pincode footprint is 18 rows.** E11's Shiprocket sync is what makes that table true.

---

## 11. Open questions this work did not close

**OQ7 — do couriers deliver on our non-working days?** Still open, and the schema is shaped so its
resolution is a column addition rather than a rewrite. `courier_transit.days` is a calendar-day count
and is named in that file as the fallback rather than the answer; OQ7's re-scoped resolution is to
stop counting days and read the courier's own `etd`, which already carries that courier's calendar.

**The festive calendar is deliberately two rows.** Only Diwali 2026 (which this repository already
treats as 2026-11-08) and Christmas. The rest of the Hindu festive calendar moves year to year with
the panchang, and a seed that guessed would put a wrong *"that is after Raksha Bandhan"* on a product
page. Confirming each season's dates is an owner decision, not a default (§38.3).

**The pincode footprint is 18 rows.** India has roughly nineteen thousand delivery pincodes. E11's
Shiprocket serviceability sync is what makes this table true; until then, most of the country is
correctly reported as not serviceable rather than incorrectly promised a date.

**OQ48 raised — where does a redirect's usage counter live?** Defect 2 removed `hit_count` and
`last_hit_at` along with the duplicate table, and they were the mechanism for *"what makes a dead
rule identifiable as dead"*. A redirect table two years old is unmaintainable without one: nobody
can tell which rules are load-bearing and which were a typo corrected the same afternoon, so nothing
is ever removed and every request pays for the tail. They belong on the catalogue's table when E10's
redirect admin screen lands, which is the code that would read them.

**OQ49 raised — is `manage_inventory: false` the catalogue's model for made to order?** Defect 6 was
fixed on the assumption that it is, because the delivery route already says so in as many words and
nothing contradicted it. But the seed sets `manage_inventory: true` on the same products, so the
repository currently holds both answers. The question is not cosmetic: it decides whether a
made-to-order line can be oversold on units, and whether `stock_ledger` sees it at all.

**OQ50 raised — how does a custom store route avoid being shadowed by a core one?** Defect 7 was one
parameter name, it disabled an entire epic's read model and one of R7's two enforcement points, and
it failed silently in a way that looked like it worked. Nothing in this repository states the rule,
and `/store/carts` is unlikely to be the only place it applies. A test that walks
`src/api/store/**` and asserts each path either matches a Medusa core path exactly or collides with
none would turn this from knowledge into a gate.

---

## 12. Files

**New**

```
apps/backend/src/modules/delivery/            index.ts, service.ts, models/×5, migrations/×1
apps/backend/src/api/store/delivery-estimate/ route.ts
apps/backend/src/lib/delivery-cache.ts
apps/storefront/lib/delivery/get-order-promise.ts
apps/storefront/components/delivery-promise-notice.tsx
packages/delivery-promise/src/order.ts        + order.test.ts
packages/delivery-promise/tsconfig.build.json + .cjs.json
```

**Changed**

```
apps/backend/medusa-config.ts                 register the delivery module
apps/backend/src/scripts/seed.ts              §6 delivery inputs; lead time + capability per product
apps/storefront/lib/delivery/get-promise.ts   rewritten — fetches, computes nothing
apps/storefront/features/product/zones/delivery-estimate.tsx
apps/storefront/features/cart/pincode-estimate.tsx
apps/storefront/lib/catalogue/{product-view,from-store-api}.ts   headlineVariantId
apps/storefront/lib/commerce/cart-view.ts     CartLine.variantId
packages/contracts/openapi.yaml + src/generated.ts
packages/delivery-promise/{package.json,README.md,src/index.ts}
package.json                                  build:packages
```

**The 2026-08-15 run — everything below is a defect fix from §8, not delivery-promise code**

```
new     apps/backend/src/scripts/e6-verify.ts        items 5 and 6, against the real database
new     apps/backend/src/scripts/e6-stock-fixture.ts TEMPORARY — see §10

renamed, defect 3 — three migration classes given unique names, the tracking table being global:
        apps/backend/src/modules/catalogue/migrations/Migration20260808120100.ts   was …120000
        apps/backend/src/modules/proofing/migrations/Migration20260808120200.ts    was …120000
        apps/backend/src/modules/logistics/migrations/Migration20260808130100.ts   was …130000

renamed, defect 7 — the cart route folders, to the parameter names Medusa registers:
        apps/backend/src/api/store/carts/[id]/route.ts                        was [cartId]
        apps/backend/src/api/store/carts/[id]/line-items/route.ts             was [cartId]
        apps/backend/src/api/store/carts/[id]/line-items/[line_id]/route.ts   was [cartId]/[lineId]

deleted, defects 1 and 2 — the duplicate redirect model, its table, and its two unread methods.
        The content module's models/redirect.ts is gone, along with its block in that module's
        Migration20260808110000.ts; the removals show in these two files:
        apps/backend/src/modules/content/index.ts
        apps/backend/src/modules/content/service.ts

        apps/backend/src/lib/reservation-inputs.ts   manage_inventory honoured                (defect 6)
        apps/backend/src/scripts/seed.ts             `=` on re-run; variant tax metadata       (defect 5)
        apps/storefront/next.config.ts               dev-only remotePatterns                   (defect 4)
        apps/storefront/lib/security/csp.ts          DEV_IMAGE_ORIGINS                         (defect 4)
        apps/storefront/lib/security/csp.test.ts     + the production-policy case              (defect 4)
        packages/contracts/openapi.yaml + src/generated.ts   the cart path parameter           (defect 7)
        docs/{e3-storefront-pages,e7-cart-checkout-payments,e9-e11-discovery-content-messaging}.md
```

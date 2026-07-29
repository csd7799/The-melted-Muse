# `@tmm/catalogue`

The catalogue rules from **Website Planning Document v6.0** §7.1, §11.2, §11.3, §21.2, §21.3 and
§21.4, implemented as roadmap epic **E2**.

Pure, zero-dependency, no clock, no database. Every catalogue *decision* lives here; the Medusa
module at [`apps/backend/src/modules/catalogue`](../../apps/backend/src/modules/catalogue) reads
rows, calls this, and writes what it is told. That is the same division `@tmm/order-lifecycle` and
the order-lifecycle module already use, for the same reason: a rule with two implementations has two
behaviours, and the second one is discovered in production.

## What it holds

| Area | §  | Entry points |
|---|---|---|
| **The five-shot publish gate** | §7.1 | `evaluatePublishGate`, `MANDATORY_SHOTS` |
| **The tag vocabulary, closed** | §21.2 | `TAG_VOCABULARY`, `assertKnownTag`, `hasTag` |
| **Automatic collection rules** | §11.2 | `evaluateCollectionRule`, `membersOf`, `rankBestsellers`, `LAUNCH_COLLECTIONS` |
| **Default merchandising sort** | §11.3 | `defaultCollectionSort` |
| **Bundle derivation** | §21.3 | `deriveBundleAvailability`, `bundleLeadTimeDays`, `bundleOmitsHero` |
| **Reservation planning** | §21.4, §27.2 | `planReservation`, `checkReservationFeasible`, `ledgerEntriesForReservation` |

## The three sentences this package is built around

1. **§7.1** — *"No product goes live without the first five. This is a gate."* Not a checklist. The
   admin route refuses, and it returns every blocker at once with a problem **and** a remedy (§33.2),
   because a gate that reveals one problem per attempt is a gate that acquires an override.
2. **§21.3** — *"When a component runs out the bundle is automatically marked unavailable — this must
   be automatic, because it will not be caught manually during a festive rush."* So bundle
   availability is **derived on read, never stored**. The ERD says the same thing in the schema.
3. **§27.2** — *"Stock is reserved atomically."* Atomicity is a property of a database statement, not
   of a function, so this package does not attempt it. It does the part that gets subtly wrong
   without a database and oversells when it does: expanding bundles into components and **merging the
   same variant across several lines into one claim**. Three lines each asking "is there one left?"
   against the same unit all answer yes.

## What it will not do

- **It does not read the clock.** `asOf` is a parameter everywhere. "New arrivals" is entirely a
  boundary condition, and a boundary you cannot pin is a boundary you cannot test. Dates are parsed
  at UTC midnight so the answer does not depend on where CI runs.
- **It does not touch a database.** Every rule takes a small projection — `CatalogueProduct`,
  `BundleComponent`, `StockLevel` — rather than an ORM entity. A rule that needs a database to run
  needs a database to test, and §32 asks for the opposite.
- **It performs no writes.** The reservation functions *return* the ledger rows §21.4 requires;
  appending them is the workflow's job, in the same transaction as the stock claim.
- **It imports nothing.** Not even a test library — the tests run on Node's built-in runner.

## Two readings recorded rather than assumed

- **The 2000px floor applies to all five shots.** §7.1 prints it against shot 1 only. The alternative
  reading permits a 900px texture macro, which is the one shot where resolution is the entire point.
  Tracked as **OQ17**; if the owner rules the other way, `MIN_SHORT_EDGE_PX` becomes a per-shot field
  on `MANDATORY_SHOTS`, which the gate already reads per shot.
- **A reservation is ledgered as `sale`, released as `reservation_release`.** The `stock_ledger` enum
  from I10 carries `reservation_release` and no `reservation_created`, and that asymmetry is the enum
  telling us where the movement happens: stock leaves the sellable pool when it is reserved, which is
  the entire point of reserving. The alternative leaves the ledger and the sellable count disagreeing
  by however many carts are mid-checkout, every night, in §18's reconciliation report. The reasoning
  is written out at length in [`src/reservation.ts`](src/reservation.ts).

## Running it

```bash
node --test --experimental-strip-types packages/catalogue/src/*.test.ts
```

No build step, no install. CI runs exactly this line.

The Medusa backend cannot strip types, so it consumes `dist/`. `dist/` is gitignored — run
`npm run build:packages` from the repository root after a clean checkout, before starting the
backend.

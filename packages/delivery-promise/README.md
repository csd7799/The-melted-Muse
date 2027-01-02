# `@tmm/delivery-promise`

Roadmap **E6**, gap **G3**, improvement **I8**.

Pincode serviceability × stock state × personalisation lead time × proof turnaround × daily
production capacity × courier transit × dispatch cut-off × festive calendar → **a date**.

## Why it is a module and not a helper function

§27.1 lists nine components and this is not one of them — yet §12.2, §18.2, §21.4, §36.1 and §38.2
all depend on it. G3's finding was blunt: *"It is a real service with real caching. Unowned."*

I8 gives it the same coverage class as pricing, because it sits behind the document's **#1
conversion barrier** (§16.1, "deadline risk") and its **#1 seasonal failure mode** (§38.3). Every
input is a number someone will change in a hurry during a festive week.

**One implementation serves the PDP, the cart and checkout.** §21.4 requires the date shown on the
product page to be the date enforced at checkout. Two implementations drift within a sprint, and the
first anyone hears of it is a customer whose gift arrived after the birthday.

## Three decisions worth knowing

**A day with no capacity row is closed, not unlimited.** Capacity is planned for the days someone
thought about; the days nobody thought about are exactly the ones that must not accept work. The
opposite default is how a festive week quietly over-promises (§38.3).

**The proof allowance is in calendar days; production is in working days.** Customers reply at
weekends and §37.1's SLA clock does not pause on a Sunday — but the workshop does.

**A missed festive date is stated, not hidden.** If the promise lands after a festival the customer
may be buying for, `basis.missesFestiveDate` says so, so the storefront can too (§38.2).

## Time is an input, never read

No `Date.now()`, no argless `new Date()`, no timezone library. The caller passes the shop-local date
and time it wants the promise computed against. A function that reads the clock cannot be tested
against a Diwali cut-off — and §38.3 says the festive window is exactly where this breaks.

`Date` appears only inside `calendar.ts`, used as a calendar calculator through `Date.UTC`. Local-time
date arithmetic is the classic way an order placed at 23:50 gets promised a day early, and it only
ever reproduces at 23:50.

## Caching is the caller's business

This package is pure and holds no cache. `deliveryCacheKey()` builds §27.4's key — **pincode +
lead-time class**, never pincode + product. Keying by product gives one entry per product per
pincode and a hit rate near zero on the day it matters most.

## Where the inputs come from

Every input above is a row in the backend's **delivery module** (`apps/backend/src/modules/delivery`):
`pincode_serviceability`, `courier_transit`, `production_capacity`, `delivery_cutoff` and
`delivery_setting`. `GET /store/delivery-estimate` assembles them and calls `computeDeliveryPromise`;
the storefront's PDP zone and cart both go through that one endpoint.

They are rows rather than constants because §38.3's warning is that these are exactly the numbers
somebody changes in a hurry during a festive week — and until E6's data landed they lived as
`PROVISIONAL` constants in a storefront file, where changing one meant a deploy and nobody could see
what it had been.

## Usage

```ts
const promise = computeDeliveryPromise({
  placedOn: '2026-11-02',
  placedAtMinutes: 10 * 60,
  dispatchCutoffMinutes: 14 * 60,
  serviceability: { serviceable: true, transitDays: 3, codAvailable: true },
  calendar: { weeklyOffDays: [0], holidays: ['2026-11-12'] },
  productionLeadDays: 2,
  proofTurnaroundDays: 2,
  capability: 'embroidery',
  capacity: rowsFromProductionCapacityTable,
  festiveDates: [{ date: '2026-11-08', name: 'Diwali' }],
})

if (promise.serviceable) {
  show(promise.promisedDate)              // a date — §12.2
  if (promise.basis.missesFestiveDate) warnPlainly(promise.basis.missesFestiveDate)
}
```

`basis` exists so staff can answer *"why that date?"* without reading code, and so a customer dispute
has an audit trail rather than a shrug.

### A basket, not a line

§18.1's cart and §18.2's checkout do not show a line's date; they show the **order's**. A cart is a
candle that ships tomorrow beside an embroidered cushion that needs a proof approved and four
working days of stitching, and it arrives on the slowest of them.

```ts
const order = computeOrderPromise([
  { lineId: 'l1', label: 'Amber & Oud Candle',  promise: candlePromise },
  { lineId: 'l2', label: 'Embroidered Cushion', promise: cushionPromise },
])

if (order.serviceable) {
  show(order.promisedDate)          // the latest of the two
  blame(order.slowestLine.label)    // "the cushion is what makes it Friday"
}
```

**Every fold is pessimistic, and that asymmetry is the point.** Date: the latest. COD: only if every
line allows it (§20.1). Capacity-constrained: if any line was. Missed festive date: the *earliest*
festival any line misses, because that is the deadline the customer is closest to losing. A date one
day later than necessary costs a conversation; one day earlier than possible costs the occasion.

**One unserviceable line blocks the order**, and `blockingLines` names which — §33.2 wants a remedy,
and "remove the cushion" is one. This is aggregation, not a second engine: nothing here recomputes a
date, consults a calendar or knows what a cut-off is.

### The lead-time class

`leadTimeClass({ productionLeadDays, proofTurnaroundDays })` builds the §27.4 cache key's other half,
so no caller invents its own spelling of the class and halves the hit rate by accident. It is also
what makes an order-level promise affordable: a ten-line cart usually holds two or three distinct
classes, so it is two or three lookups rather than ten.

## Running

```bash
node --test --experimental-strip-types packages/delivery-promise/src/*.test.ts
```

## Open question

**OQ7** — transit days are counted as calendar days (couriers deliver on Saturdays and our holidays
are not theirs), while dispatch and production respect our working calendar. See
[`docs/archive/OPEN_QUESTIONS.md`](../../docs/archive/OPEN_QUESTIONS.md).

# Admin extensions

`DECISIONS.md` **D5**: the engine's admin is extended **in place**, not replaced. These screens run
inside the Medusa dashboard and inherit its authentication, layout and design system.

Roadmap **E8**. Five screens and one widget:

| Path | What it is | Spec |
|---|---|---|
| `routes/dashboard/` | The morning briefing | §34.4 |
| `routes/order-lifecycle/` | The order queue | §43.3, D4 |
| `routes/proofing/` | The proofing queue | §37.1, §38.3 |
| `routes/exceptions/` | Everything that will not progress without a person | §36.1 |
| `routes/reports/` | Bestsellers, revenue by category, repeat rate, abandoned carts, attach rate | §34.3 |
| `widgets/order-lifecycle-widget.tsx` | State, legal actions and history, on the order page | D4 |

## The rule this directory holds itself to

**Nothing here decides anything.**

Severity, tone, tile order, queue order and which actions are legal all arrive from the server,
computed by [`@tmm/operations`](../../../../packages/operations/) and
[`@tmm/order-lifecycle`](../../../../packages/order-lifecycle/). This tier turns those answers into
strings and colour names.

§8 says it directly: *"the UI hides what a role cannot do as a courtesy, never as the control."* A
second copy of the capability grid in a browser bundle is a copy that disagrees with the server the
first time either changes — and the copy that disagrees is the one the person can see.

The line erodes through convenience, so it is worth naming the specific shape it takes: an
`if (hours > 24) return 'red'` added here for a quick fix is a second copy of §36.1's threshold that
nothing tests, and it will disagree with the queue it sits next to within a sprint.

## D4 — there is no status dropdown

`widgets/order-lifecycle-widget.tsx` is the file that rule is about.

There is no `<Select>` of states. There is a list of **events**, sent by the server, computed by
`legalEventsFrom` — the same pure function, over the same table, that
`POST /admin/orders/:id/transition` will consult again when the button is pressed. So the screen
cannot offer an action the server will refuse, cannot hide one it would allow, and **has nowhere to
put a target state**. Not "there is a check" — there is no field.

The refused events are shown too, each with the machine's own reason, because §33.2 asks a failure
state to name the problem and the remedy, and the guard people most need explained is the one that
stops them doing what they came to do.

The filter on `routes/order-lifecycle/` *is* a dropdown of states, and that is a different thing: it
narrows a query. What is absent is a control that sets one.

## Two distinctions the screens are obliged to preserve

**An empty queue and a failed load must not look alike.** "Nothing needs you" is the single most
dangerous thing an operations screen can say when it is wrong.
[`components/screen.tsx`](components/screen.tsx) is where that is enforced, once, rather than in five
catch blocks that each say "Something went wrong".

**Unknown is not zero.** A rate with no denominator renders as `—`, never `0%`; a count that could
not be read renders as `—` and an amber tile, never a quiet zero. "Repeat rate: 0%" is a business
emergency and "no identified customers this period" is a Tuesday; "low stock: 0" is a well-stocked
shop and "we could not reach inventory" is a shop about to oversell.

## Adding a screen

1. `routes/<path>/page.tsx`, default-exporting the component and exporting
   `config = defineRouteConfig({ label, icon })`.
2. Fetch through [`lib/sdk.ts`](lib/sdk.ts) — one client, one session, one error path.
3. Wrap it in [`components/screen.tsx`](components/screen.tsx) so the loading, error and empty states
   are the ones above rather than three new ones.
4. Format through [`lib/present.ts`](lib/present.ts). If you find yourself needing a threshold, it
   belongs in `@tmm/operations` and should arrive over the wire.

**No raw colour values.** §5.1 is enforced repository-wide by a CI gate that greps for hex literals;
use `@medusajs/ui` components and their semantic colour names.

## Widgets

A widget is a React component injected into an existing page. `defineWidgetConfig({ zone })` places
it — the lifecycle panel uses `order.details.before`, because the operational state is the first
thing anybody opening an order wants.

> Medusa's own documentation on admin extensions:
> <https://docs.medusajs.com/learn/fundamentals/admin>

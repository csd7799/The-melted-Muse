# E8 — order management and admin

**Status: CODE LANDED, GOAL NOT YET DEMONSTRATED.** The rules are pure and tested, the seven admin
endpoints exist, the six screens are built and the capability gate refuses and audits. What has
**not** happened is the run: no admin user has ever been granted a role, `POST /admin/users/:id/role`
has never been called, `npm run role:grant` has never been executed against a database, and no
browser has ever loaded any of these screens. Two of the endpoints read Medusa entities this
codebase has not queried before (`inventory_item`, `cart`) and those shapes are unverified. §7.1's
rule is that an epic is done when its goal demonstrably holds, not when its tasks are ticked — see §7
for what must be executed.

**Roadmap task:** `IMPLEMENTATION_ROADMAP.md` E8 — *"Custom admin: orders, proofing queue, inventory
alerts, founder dashboard (D5, §34.4); Engine-native admin configured for products, inventory,
discounts, customers, shipping, taxes; Order lifecycle screens driven **only** by state-machine
transitions (D4) — no status dropdown that writes the column; Packing slips, invoices, exception
queue (§36.1); Roles and least privilege, 2FA enforced (§21.5, §30.1); Reports: bestsellers, revenue
by category, repeat rate, abandoned carts, personalisation attach rate."*
**Decisions:** D4 (state ownership), D5 (extend the admin in place), D6 (role claims on the identity).
**Sprint:** S4–S5, Track A.

---

## 1. What was actually missing

Three things, and only the first is the one the roadmap bullet describes.

**§8's grid had no enforcement point.** `@tmm/rbac` has existed since E0.11 — fourteen capabilities,
four roles, fifty-six explicit answers, its own test suite. Nothing imported it. The root
`package.json` even said so:

> *"`@tmm/rbac` is listed before it has a consumer on purpose. The day a route handler imports it,
> the alternative is a module-resolution failure that reads as a missing package rather than a
> missing build step."*

So the matrix was correct and inert. Every admin route was reachable by any authenticated admin, and
§8's sentence — *"every capability check writes a denial to the audit log, because repeated denials
are a signal"* — described a mechanism that did not exist.

**There was no way to set a role.** OQ12 recorded this as a default, not a gap: an admin with no
claim resolves to `staff`, which is least privilege arrived at by accident. What it did not say is
that there was no *other* outcome available. `actorRoleOf` read a claim nothing wrote, so `owner`,
`manager` and `production` were unreachable states of the system, and the four-role matrix was in
practice a one-role matrix.

**The second factor was documented and unenforced.** `docs/secrets.md` said *"Status: not
enforced"*, `AUTH_MFA_ENCRYPTION_KEY` sat in `.env.example`, and `TECHNICAL_ARCHITECTURE.md` §7 said
staff authenticate with *"email + password **plus mandatory TOTP 2FA**"*. Nothing checked it. An
admin token was an admin token.

---

## 2. The rules are a package, not route code

[`packages/operations`](../../packages/operations/) — pure, zero-dependency, no clock, no I/O.
102 tests.

| Module | Decides | § |
|---|---|---|
| [`exceptions.ts`](../../packages/operations/src/exceptions.ts) | Which orders are stuck, why, how loudly | §36.1 |
| [`proof-queue.ts`](../../packages/operations/src/proof-queue.ts) | What a reviewer works first, and how late it is | §37.1, §38.3 |
| [`reports.ts`](../../packages/operations/src/reports.ts) | The five reports | §34.3 |
| [`dashboard.ts`](../../packages/operations/src/dashboard.ts) | Tile order, tone, and which tiles also alert | §34.4 |
| [`packing-slip.ts`](../../packages/operations/src/packing-slip.ts) | What goes in the box, and what must not | §8.1, §12.2, §36.4 |

**The argument for a package rather than five route handlers is that every one of these fails
silently.** A queue that stops surfacing overdue proofs still renders. A repeat rate computed over
the guest-checkout minority still shows a number. A packing slip that lost its hide-invoice check
still prints. The failure appears weeks later as a customer complaint, in the festive week §38.3 says
is the one that breaks things — which is exactly the week nobody is reading code. A pure function
that says *"this order is 31 hours past its proof SLA"* can be tested against that week in
milliseconds.

### Three rules the package holds itself to

**An exception is derived, never stored.** §43.3 already models every legal position an order can be
in, and none of them means "stuck": an order sits in `awaiting_proof` legitimately for an hour and
catastrophically for four days, with an identical state column. What separates them is elapsed time
against an obligation, and time is not a state. The obvious alternative — an `is_exception` flag — is
wrong twice: it needs a job to set it and a job to clear it, so an order somebody else fixed still
reads as handled while a fresh problem on the same order does not show at all.

**A rate that cannot be computed is `null`, never `0`.** Zero and unknown look identical on a tile
and mean opposite things. *"Repeat rate: 0%"* is a business emergency; *"no identified customers this
period"* is a Tuesday. Every proportion is a `Ratio` whose `basisPoints` is `null` when the
denominator is zero, so the caller is obliged to decide what to render. The same rule extends to
counts — `DashboardTile.value` is nullable, because *"low stock: 0"* is a well-stocked shop and *"we
could not reach the inventory service"* is a shop about to oversell.

**The money on a hidden-invoice packing slip is absent, not nulled.** §8.1 and §12.2 give an order a
hide-invoice flag, and every failure of it is identical — somebody adds a price column to a print
template. It cannot be caught by reviewing the template, because the template looks fine. So
`lines[].unitPriceMinor` does not exist when the flag is set, and
[`packing-slip.test.ts`](../../packages/operations/src/packing-slip.test.ts) walks the entire structure
asserting no amount survived. A renderer cannot print a field it was never given.

### It names §43.3 states and does not depend on `@tmm/order-lifecycle`

An admin screen should not have to load the order state machine to count a queue, so `package.json`
stays at zero dependencies — the posture `@tmm/rbac` already takes.

The safety that would otherwise come from importing the union comes from
[`lifecycle-parity.test.ts`](../../packages/operations/src/lifecycle-parity.test.ts), which imports the
machine from source by relative path and asserts four things: every state named here exists there,
every stall allowance is keyed on a real state, the set of states with *no* rule is exactly
`{ cancelled }`, and §37.3's three proof rounds and §43.3's two chases are not restated with
different numbers.

The failure it guards is quiet in a specific way. A renamed state does not break the exception queue
— it **empties** it. And an empty operations queue says *"nothing needs you"*, which is the single
most dangerous thing a screen of this kind can say when it is wrong.

---

## 3. §8's enforcement point

[`admin-guard.ts`](../../apps/backend/src/lib/admin-guard.ts). Every custom admin route opens with it,
and it returns `null` rather than throwing:

```ts
const actor = await requireCapability(req, res, CAPABILITIES.VIEW_ORDERS)
if (actor === null) return          // already refused, already audited
```

**Throwing would have been correct and invisible.** Medusa's error middleware converts a thrown
error into a response, and it knows nothing about writing an audit row — so the refusal would land
with the right status and no record. The `null` return makes the early exit explicit at the call
site, and an author who forgets it gets a type error on `actor.role` rather than a silently
unauthorised handler.

### Three answers to "who is this", and they are not the same

| Claim | Answer | Why |
|---|---|---|
| Absent, or an explicit `null` | `staff` | OQ12's ruling. An account whose claim has not been provisioned should be able to look at an order while somebody fixes it. `null` is grouped with absent because the two are indistinguishable after one JSON round-trip, and a lockout caused by a serialiser is not a policy |
| Present, not one of the four | **Refused**, claim recorded as presented | A malformed claim must not inherit whatever `staff` happens to hold |
| Recognised | That role, §8 decides | — |

`@tmm/rbac` already draws this line — `adminRoleFromClaim` downgrades, `canClaim` refuses — and this
file is the reason both exist.

### The second factor is checked before the capability

A single-factor session is told it is single-factor whatever it was asking for. Telling it *"you may
not do that"* instead sends an admin looking for a permissions problem they do not have.

**Only a literal `true` satisfies it.** A provider writing the string `"false"` into the claim would
otherwise pass, because every non-empty string is truthy — and the absence of the marker is a
refusal, not a pass, which is the entire value of enforcing it here rather than trusting the login
screen. A token minted by a path that skipped the second factor is exactly the token this check
exists to stop.

`ADMIN_2FA_ENFORCED` **defaults to on in production and off elsewhere**, and unset is not "off". The
asymmetry is the one `src/api/middlewares.ts` already applies to the rate limiter, for the same
reason: a developer with no identity provider issuing MFA claims should get a working admin, and a
deployed instance silently accepting single-factor sessions because one variable was never set is
precisely the failure §30.1 exists to prevent.

### A denial writes a row; a withheld section does not

§8's sentence is about *refused requests*. A staff member opening an order screen has not been
refused anything — the history panel simply is not there — so
[`orders/[id]/lifecycle/route.ts`](../../apps/backend/src/api/admin/orders/[id]/lifecycle/route.ts) uses
`can()` for that check rather than `requireCapability()`. Auditing it would write a denial row on
every order view by every staff member, which drowns the signal the rule exists to produce.

The audit row also survives a claim it cannot represent. `audit_log.actor_role` is an enum of six
§21.5 actors, and a denial whose role is `unknown` has no member — so it is recorded under the least
privileged role with the claim as presented in `after`. Losing the row to a constraint violation
would be the worst possible outcome for the one write §8 says must always happen.

---

## 4. Granting a role, and why there is a script

[`admin-roles.ts`](../../apps/backend/src/lib/admin-roles.ts) is the **only** writer of the claim. Two
doors reach it and neither reimplements it:

```bash
npm run role:grant --workspace @tmm/backend -- --list
npm run role:grant --workspace @tmm/backend -- --email owner@themeltedmuse.com --role owner
```

```
POST /admin/users/:id/role          # owner only
```

One writer matters more than it looks. The write is three things at once — locate the identity,
change the claim, record who did it — and a second copy gets the third one wrong first. §30.1 lists
role changes among the events that must be audited, and an unaudited privilege grant is the hardest
thing to reconstruct after an incident.

**The script exists because of the bootstrap.** `MANAGE_USERS_AND_ROLES` is granted to `owner`
alone — `matrix.ts` says why in one line, *"it is what stops any other role granting itself the rest
of this table"* — which means the **first** owner cannot be granted over HTTP, because nobody holds
the capability yet. The two ways out were an environment variable naming a bootstrap superuser, or a
script requiring database access. The first is a permanent backdoor in the request path for a
one-time need, still there in year three. The second requires deploy credentials, which is a much
better proxy for *"is allowed to do this"*, and leaves the same audit row.

**Self-demotion is refused.** §21.5 describes exactly one owner; an owner who demotes themselves has
nobody left who can grant it back, and the recovery is database access. The refusal costs one extra
step in a rare case; the alternative costs an admin.

**Finding the identity is a list-and-filter, and that is stated rather than hidden.**
`user_id` lives inside `app_metadata`, a JSON column, so it is not a first-class filter. The scan is
capped at 500 and the cap **throws with an instruction** rather than silently truncating — the
assumption being made is that staff accounts are single figures (§21.5), and the error is what turns
"that stopped being true" into a clear message rather than a slow page.

---

## 5. D4, expressed as an API shape

The roadmap bullet is *"no status dropdown that writes the column"*. Every read endpoint returns
`available_events`, computed by `legalEventsFrom` in `@tmm/order-lifecycle` — the same pure function,
over the same table, that `POST /admin/orders/:id/transition` consults when the button is pressed.

Three consequences, and each is the point:

1. The screen cannot offer an action the server will refuse.
2. The screen cannot hide one the server would allow.
3. **There is nowhere to put a target state.** Not "there is a check" — there is no field. A list of
   values invites a `PATCH` that sets one; a list of events cannot be used that way.

[`orders/[id]/lifecycle`](../../apps/backend/src/api/admin/orders/[id]/lifecycle/route.ts) additionally
returns `refused_events`, each with the machine's own reason, and that is not decoration. Without it,
an order in `awaiting_proof` simply has no "start production" button and the person looking at it
cannot tell whether that is a permission they lack, a guard not yet satisfied, or a state that must
come first. §43.3's guard is called *"the single most valuable line of code in the system"*, and it is
precisely the one people need explained, because it is the one that stops them doing what they came
to do. The reasons come from the machine rather than a lookup table in the UI: a refusal message
written twice disagrees with itself the first time a guard changes.

The exception queue follows from the same rule. **There is no way to dismiss an exception**, because
there is nothing to dismiss — the row leaves when the order moves, and moving it is a transition with
a reason code, so the override appears in the data.

### The endpoints

| Endpoint | Capability | Note |
|---|---|---|
| `GET /admin/order-lifecycle` | `VIEW_ORDERS` | The queue. Oldest first — a list sorted newest-first has a tail nobody works |
| `GET /admin/orders/:id/lifecycle` | `VIEW_ORDERS` | State, legal and refused actions, history |
| `GET /admin/orders/:id/packing-slip` | `VIEW_ORDERS` | §36.4 |
| `GET /admin/proofs/queue` | `REVIEW_PROOF` | §38.3 ranking and batch selection |
| `GET /admin/exceptions` | `VIEW_ORDERS` | §36.1 |
| `GET /admin/dashboard` | `VIEW_ORDERS` | §34.4 |
| `GET /admin/reports/:report` | `VIEW_ORDERS` | §34.3; money gated separately |
| `POST /admin/users/:id/role` | `MANAGE_USERS_AND_ROLES` | Owner only |

**§8's production scope narrows the query, never the response.** A filtered response is one `curl`
away from being unfiltered. A production account asking for `shipped` gets an empty page rather than
the production queue it did not ask for — quietly substituting a different filter is how a screen
shows one thing and claims another. And `production_scoped: true` is published, because a screen
showing a subset while looking like the whole book is how somebody concludes there are four orders
today.

**A single order outside that scope is 404, not 403**, and deliberately the same response an absent
order gets. A 403 confirms the order exists, which turns an id guess into an inventory of the order
book.

**The queues are ranked whole, then paged.** §38.3's rule is about the *whole* queue: rank a page of
fifty first and the most urgent order in the shop sits on page two permanently, because it was
entered late. The scan cap is real and therefore published as `truncated` — a silent cap on an
operations queue reads as *"that is all the work there is"*.

**Two rules end up at one switch on the packing slip.** §8.1 hides the invoice for a gift; §8 denies
money to `staff` and `production`. The route ORs them, and `hidden_because` distinguishes the two,
because a packer needs to know which: the first is a fact about the parcel, the second about them.

---

## 6. The screens decide nothing

Six of them, under [`apps/backend/src/admin/`](../../apps/backend/src/admin/) — Medusa admin extensions
per D5, so they inherit the dashboard's session, layout and design system.

§8: *"the UI hides what a role cannot do as a courtesy, never as the control."* Severity, tone, tile
order, queue order and action lists all arrive from the server. There is no permissions logic in
`src/admin/`, and there should never be — a second copy of §8's grid in a browser bundle is one that
disagrees with the server the first time either changes, and the copy that disagrees is the one the
person can see.

The line erodes through convenience, so [`admin/README.md`](../../apps/backend/src/admin/README.md)
names the exact shape it takes: an `if (hours > 24) return 'red'` added for a quick fix is a second
copy of §36.1's threshold, in a browser bundle, that nothing tests.

**Two distinctions the screens are obliged to preserve.**
[`components/screen.tsx`](../../apps/backend/src/admin/components/screen.tsx) exists so that *an empty
queue and a failed load do not look alike* — five screens each writing their own catch block produce
five wordings, four of which say "Something went wrong". And a rate with no denominator renders `—`,
never `0%`.

The dashboard marks each tile `alerts` or `display only`. §34.4 — *"nobody watches a dashboard at
11pm"* — and `TECHNICAL_ARCHITECTURE.md` §13 turns it into a rule: operational signals are *"alerting,
not display"*. A tile without an alerting path is one this screen is the only copy of, and knowing
which those are is the point of the mark.

---

## 7. What must be executed before this is ✅

1. **`npm ci && npm run build:packages`.** `@tmm/rbac` and `@tmm/operations` both resolve through
   `dist/`, which is gitignored. The backend will not compile without this.
2. **Sign in as an admin at least once**, then `npm run role:grant --workspace @tmm/backend -- --list`.
   The claim lives on the auth identity and the identity is created by the first sign-in, so a user
   who has never signed in cannot be granted anything. This is the first execution of
   `listAuthIdentities` in this codebase — confirm the `app_metadata.user_id` shape is what
   `findAuthIdentity` expects.
3. **Grant the first owner** with `--email … --role owner`, and confirm an `admin_role_granted` row
   landed in `audit_log`.
4. **Verify the role actually reaches a request.** Sign out, sign in, and call
   `GET /admin/order-lifecycle`. The claim is written to the auth identity; whether Medusa 2.18 puts
   `app_metadata` on the admin JWT for a *custom* route is the assumption most likely to be wrong,
   and if it is, every account silently stays `staff` and nothing here fails loudly.
5. **Load each of the six screens.** `/app/dashboard`, `/app/order-lifecycle`, `/app/proofing`,
   `/app/exceptions`, `/app/reports`, and an order page for the widget.
6. **Confirm the two unverified queries.** `GET /admin/dashboard` reads `inventory_item` with
   `location_levels.*`, and `GET /admin/reports/abandoned-carts` reads `cart` with a
   `created_at: { $gte }` filter. Neither entity has been queried in this codebase before. The
   dashboard degrades to an amber *"not available"* tile if the first fails; the report does not
   degrade and will surface the error.
7. **Set `ADMIN_2FA_ENFORCED=true` in staging and confirm it locks the routes**, then wire the auth
   provider to set `app_metadata.mfa_verified` on a verified TOTP session and confirm it unlocks
   them. Until that second half exists, enforcement is a door with no key — which is the correct
   direction to fail, and is why the flag exists rather than a hard-coded constant.
8. **Print a packing slip for a real gift order** with `metadata.hide_invoice`, and check the paper.

---

## 8. What was verified

Everything that does not need a database.

```
packages/operations       102/102 pass
packages/rbac              32/32  pass
packages/order-lifecycle   37/37  pass
packages/contracts          9/9   pass
apps/backend unit         114/114 pass   (21 of them admin-guard)
```

```bash
npm run test:operations
node --test --experimental-strip-types packages/contracts/src/*.test.ts
npm run test:unit --workspace @tmm/backend
npm run contracts:check          # ✓ generated.ts matches openapi.yaml
node scripts/check-references.ts # ✓ every cited path resolves
```

`tsc --noEmit` is clean on `packages/operations`, on `apps/backend`, and on `apps/backend/src/admin`
(11 files). `eslint` reports **0 errors** across every file this work touched.

**One caveat on `contracts:check`.** It passed twice — before and after the E8 paths and schemas were
added — and `generated.ts` demonstrably carries the new surface (`listOrderLifecycle`,
`getProofQueue`, `getExceptionQueue`, `getDashboard`, `grantAdminRole`, and thirteen references to the
five new schemas). It is **not re-runnable at the time of writing**: a concurrent `npm install` left
`node_modules/@redocly/openapi-core` half-written, so the generator cannot start. Re-run it once the
install settles; nothing about the spec or the committed types changed after the last green run.

**What the 114 backend tests do not cover:** the seven route handlers have no unit tests. The guard
they all open with does, exhaustively, and the arithmetic behind them does — but the query assembly
in `admin-orders.ts` is untested, because a fake of `query.graph` would assert the shape this work is
guessing at rather than the shape Medusa returns. That is what item 6 above is for.

### One fix that was not part of E8

`contract-parity.test.ts` anchored its assertions on `\n`-delimited strings, and `core.autocrlf=true`
checks `openapi.yaml` out with CRLF endings on Windows — so four of its cases failed on any Windows
machine and passed in CI. That is the same shape as the failure `apps/backend/package.json`'s
`test:unit` comment already describes, and it has the same cost: it trains whoever hits it to stop
believing the suite. The spec is now normalised on read, verified against both line endings.

The D4 assertion in that file was also anchored on the first *textual* occurrence of
`/admin/orders/{orderId}/transition`, which this work moved by naming the endpoint in a tag
description. It now anchors on the path item. A test that can be pointed at the wrong block by a
comment is a test that passes for the wrong reason.

---

## 9. What is deliberately not done

**Invoices.** The roadmap bullet reads *"Packing slips, invoices, exception queue"*. E7 owns the GST
invoice, its HSN codes, its place-of-supply and its gapless sequence (G7) — there is no invoice
document for an admin screen to print yet. The packing slip is here and already honours the flag that
suppresses the invoice from the parcel.

**Proof review actions.** `/admin/proofs/queue` ranks and batches. Approve, correct and reject are
E5.5–E5.7 and are not in this work.

**The promised dispatch date is read from order metadata.** E6 computes the Delivery Promise and
§12.2 requires the customer be shown a date; nothing persists it against the order yet. Every screen
degrades honestly rather than inventing a deadline — the proofing queue reports `rankedOnAgeOnly` and
the UI says so, because a queue where half the rows are ranked by a different rule is one whose
ordering cannot be explained, and an unexplainable ordering is one people override.

**Session revocation on a role change.** OQ27, 🟠. §7 says sessions are revoked immediately on role
removal; changing the claim changes what the *next* token carries. Both fixes — a denylist, or
short-lived tokens with a refresh check — are infrastructure decisions rather than code ones, and
picking one without the owner is picking an operational posture. The grant response and the CLI output
both say so out loud rather than implying immediacy.

**Per-variant reorder points.** §21.4's low-stock signal is currently one threshold across the whole
catalogue, which is wrong for a candle selling thirty a week beside a hamper selling two. Filed with
the rest of OQ26.

**"Engine-native admin configured for products, inventory, discounts, customers, shipping, taxes."**
That bullet is configuration in a running dashboard, not code, and it belongs with the seeded staging
environment (E0.9).

---

## 10. Open questions

**Closed.** [OQ12](OPEN_QUESTIONS.md) — admin users had no role claim. There is now a single writer,
a single reader, and a line between an absent claim and a malformed one that the original default did
not draw.

**Raised.**

- **[OQ26](OPEN_QUESTIONS.md)** 🟡 — §36.1 asks for an exception queue and names none of its
  thresholds. Twelve numbers are this codebase's judgement, each a named export with its reasoning at
  its definition, each taken as an argument by its consumer so that replacing them is configuration
  rather than a code change.
- **[OQ27](OPEN_QUESTIONS.md)** 🟠 — a role change does not revoke a session.

**Untouched but now load-bearing.** [OQ20](OPEN_QUESTIONS.md) — §8 caps a manager's refund and names
no figure. `@tmm/rbac` still refuses rather than defaulting, and E8 added no refund surface, so
nothing can leak. It becomes real the first time a manager needs to issue one.

---

## 11. Files

**New**

```
packages/operations/                      package.json, README.md, three tsconfigs
  src/types.ts                            the projection, the clock rule, the state names
  src/exceptions.ts       + test          §36.1
  src/proof-queue.ts      + test          §37.1, §38.3
  src/reports.ts          + test          §34.3
  src/dashboard.ts        + test          §34.4
  src/packing-slip.ts     + test          §8.1, §12.2, §36.4
  src/lifecycle-parity.test.ts            the drift gate against @tmm/order-lifecycle
  src/index.ts

apps/backend/src/lib/
  admin-guard.ts                          §8 + §30.1 enforcement, and the denial audit
  admin-roles.ts                          the single writer of the role claim
  admin-orders.ts                         the one place that builds an OrderSnapshot
  __tests__/admin-guard.unit.spec.ts      21 tests

apps/backend/src/api/admin/
  order-lifecycle/route.ts
  exceptions/route.ts
  dashboard/route.ts
  reports/[report]/route.ts
  proofs/queue/route.ts
  users/[id]/role/route.ts
  orders/[id]/lifecycle/route.ts
  orders/[id]/packing-slip/route.ts

apps/backend/src/admin/
  lib/sdk.ts, lib/present.ts
  components/screen.tsx
  routes/dashboard|order-lifecycle|proofing|exceptions|reports/page.tsx
  widgets/order-lifecycle-widget.tsx

apps/backend/src/scripts/grant-admin-role.ts
docs/archive/e8-order-management-admin.md         this file
```

**Changed**

```
packages/contracts/openapi.yaml           the E8 surface, two tags, six schemas
packages/contracts/src/generated.ts       regenerated
packages/contracts/src/contract-parity.test.ts   CRLF fix + a stronger D4 anchor
apps/backend/package.json                 @tmm/rbac, @tmm/operations, icons, js-sdk, role:grant
apps/backend/.env.example                 ADMIN_2FA_ENFORCED
apps/backend/src/admin/README.md          replaced the Medusa boilerplate
package.json                              build:packages, test:operations
tsconfig.json                             the operations project reference
.github/workflows/ci.yml                  the operations test step
IMPLEMENTATION_ROADMAP.md                 E8 status
docs/archive/OPEN_QUESTIONS.md                    OQ12 closed, OQ26 + OQ27 raised
docs/secrets.md                           2FA enforcement, and the Roles section
```

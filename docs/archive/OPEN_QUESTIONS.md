# Open questions raised by implementation

Questions the source document does not answer, discovered by building rather than by reading.
Each one is **already handled in code** by a conservative default so that nothing is blocked — this
file records what that default is, what it costs to change, and when the answer is needed.

This is deliberately separate from [`DECISIONS.md`](../architecture/DECISIONS.md), which records questions that are
**settled**. An item moves from here to there when the owner rules on it.

| Status key | |
|---|---|
| 🟡 **Defaulted** | Code proceeds on a stated assumption; changing it later is cheap |
| 🟠 **Defaulted, costly to change** | Proceeding, but the reversal touches schema or a live policy |
| 🔴 **Blocked** | Nothing sensible can be defaulted; work stops until answered |

---

## OQ1 — How does an order leave `remake`? 🟡

**Where it bit:** `packages/order-lifecycle/src/transitions.ts`

§43.3 routes a QC failure to `remake` ("Never returns to the customer. Cost and cause recorded — this
is the remake rate in §0.5") and then never says how the order leaves that state. Taken literally,
`remake` is a dead end: a QC failure would make the order unshippable forever.

**Default in code:** one added edge, `remake --remake_production_started--> in_production`, marked
`beyondSpec` in the table and covered by a test.

**The alternative worth considering:** a distinct `remake_in_production` state instead of returning to
`in_production`. It costs one state and one edge, and it buys a cleaner §0.5 remake-rate metric —
with the current model, "how many units did we produce twice?" has to be answered from the audit log
rather than from the state. If §0.5's remake rate is a number the owner wants on the founder
dashboard (§34.4), take the extra state.

**Needed by:** Sprint 4 (E5, production module). **Cost to change then:** one state, one edge, one
migration — small.

---

## OQ2 — Can a **non-personalised** order be cancelled once it is in production? ✅ RESOLVED 2026-07-29

**Where it bit:** `packages/order-lifecycle/src/transitions.ts` (`REFUSAL_RULES`)

§43.3 gives two cancellation rows:

- *Any state before `in_production`* → `cancelled`, full refund
- *`in_production` or later, **on a personalised item*** → refused, because personalised goods cannot
  be resold (§30.4)

It is silent on a **non-personalised** order at or after `in_production` — which is a real case: a
plain candle that has been poured but not yet packed.

**Default in code:** refused, with its own code (`cancellation_window_closed`) so it is
distinguishable in the data from the §30.4 refusal, and so the count of customers who wanted this is
measurable before the policy is written.

**Why refusing is the conservative default:** it never gives money away that the policy might not
intend. The opposite default — allowing it — is the one that cannot be quietly reversed once
customers have experienced it.

**This is a policy decision, not a technical one.** The realistic options were: (a) refuse, as the
default did; (b) allow cancellation up to `packed` with restocking; (c) allow up to `shipped` and
treat it as a return.

**Ruled (b)** by the owner on 2026-07-29, recorded as **[C7](../architecture/DECISIONS.md)**. Cancellation closes
at **handover to the courier**, not at production start:

| From | Non-personalised | Personalised |
|---|---|---|
| `in_production` | cancelled — `refund_payment`, `restock_unit` | refused, `personalised_goods_not_cancellable` (§30.4) |
| `remake` | cancelled — `refund_payment` only | refused, same |
| `packed` | cancelled — `refund_payment`, `unpack_order`, `restock_unit` | refused, same |
| `shipped` | refused, `cancellation_window_closed` | refused, same |

**Two things the implementation forced that the options list did not mention.** The first is that
`remake` must not restock: the unit sitting in `remake` is the one that failed QC, and returning it
to sellable stock would put an object nobody may ship into the inventory count. The second is
structural — the personalised refusal had to move onto the new transition rows as a guard rather than
stay in `REFUSAL_RULES`, because `machine.ts` consults the transition table first and would otherwise
have answered `illegal_transition` and never reached §30.4's reason. The refusal a customer sees is
the one they are owed.

**Still owed:** the published cancellation policy (§9.2) and the checkout wording must state the
handover cut-off. The code is not the policy; it only stops the code from being the policy by default.

---

## OQ3 — What exactly is "the chase cut-off"? 🟡

**Where it bit:** `packages/order-lifecycle/src/context.ts` (`REQUIRED_CHASE_ATTEMPTS`)

§43.3 says: *"No response by the chase cut-off … Chased at 24 and 72 hours, then refunded."* It names
two chase times but never names the hour at which the cut-off itself falls. §14.5 separately used 72h
for its (now overruled — see `DECISIONS.md` C1) auto-approve.

**Default in code:** the machine refuses to cancel until **both** chases are recorded. The cut-off
hour lives in scheduler configuration, not in the domain, with a proposed default of **96h from
`proof_sent`** — 24 hours after the second chase, so the last message has a day to be read.

**Why it is not hard-coded here:** it is a business timing that will change with the festive calendar
(§38.3 — a 96h wait in Diwali week can miss the delivery date entirely). Configuration, not domain
logic.

**Needed by:** Sprint 5 (E5.8) and the published policy. **Cost to change:** a config value.

---

## OQ4 — Does a proof round reset the response clock? 🟡

**Where it bit:** the same guard as OQ3.

When a customer requests a change and a second proof is sent, the SLA clock plainly restarts. What
§43.3 does not say is whether the **chase counter** restarts with it. If it does not, a customer who
engaged twice and then went quiet gets fewer chases than one who was silent from the start — which
is backwards.

**Default in code:** `chaseAttemptsMade` is per-proof and is expected to be reset by the caller when
a new proof is sent. The machine reads it; it does not own it. This is written down here because it
is exactly the kind of assumption that is true in Sprint 5 and quietly false in Sprint 9.

**Needed by:** Sprint 5 (E5.8). **Cost to change:** one line in the proofing module.

---

## OQ5 — Which roles may record an approval *on the customer's behalf*? 🟡

**Where it bit:** `packages/order-lifecycle/src/transitions.ts` (`allowedActors`)

Approvals arrive by WhatsApp and by phone, not only through the signed link. Someone has to be able
to record "she approved it on the call" — and §43.3 makes that record *"the evidence in any later
dispute"*, so who may create it matters.

**Default in code:** `customer`, `owner` and `manager` may record a proof approval; `staff` may not.
Every such transition carries an actor and an optional reason code into `audit_log`, so a
staff-recorded approval is always distinguishable from a customer-clicked one.

**Recommendation if this is reopened:** keep it narrow, and consider a separate
`proof_approved_offline` event so the two kinds of evidence are distinguishable in the data rather
than only in the actor column.

**Needed by:** Sprint 5. **Cost to change:** one array.

---

## OQ6 — `lib/tokens/` moved into `packages/design-tokens/` ✅ RESOLVED 2026-07-28

**Where it bit:** repository layout.

The design tokens (roadmap E0.7) already existed and were good — including the §5.5 contrast
corrections. Roadmap improvement **I2** puts them in a workspace package `@tmm/design-tokens` so the
Tailwind theme, the storefront, the admin and the email templates all consume one copy.

**Resolved** on owner instruction. Nine source files and the `tsconfig.json` moved to
`packages/design-tokens/`, which now carries a `package.json` exporting `@tmm/design-tokens`. The
root `tsconfig.json` reference and the `README` were updated; `npm run typecheck` and all 136 tests
pass.

**One thing the estimate missed:** it was not purely a `git mv`. `globals.css` is a committed build
artefact whose banner records the path it was generated from, so the move made it stale and had to be
regenerated — otherwise `globals.css.test.ts`'s drift check fails. Four display-only path strings
were updated too. Every *functional* path already resolved through `import.meta.url` and needed no
change, which is why nothing broke.

**Left behind deliberately:** `lib/tokens/tsconfig.tsbuildinfo`, a gitignored build artefact, and the
now-empty `lib/` directory. Neither is tracked; removing them is a housekeeping call, not a code one.

---

## OQ7 — Do couriers deliver on our non-working days? 🟠 *taken to Shiprocket 2026-07-29*

**Where it bit:** `packages/delivery-promise/src/promise.ts`

The delivery promise counts **production and dispatch in working days** (our calendar: Sundays off,
plus studio holidays) and **transit in calendar days**. §36.1 gives a dispatch cut-off and §38.2 a
festive calendar, but neither says whether the *courier's* transit estimate already accounts for its
own non-working days.

**Default in code:** transit is calendar days. Couriers in India commonly deliver on Saturdays, and
our holidays are not theirs — treating transit as working days would systematically over-promise the
lead time and lose sales to a date that is later than the truth.

**How to settle it properly:** this is a question for Shiprocket's rate API, not for us. If its
`transit_days` is already a calendar-day estimate, the current default is right and should be
written down. If it is a business-day estimate, the promise is currently **optimistic by roughly a
day per week of transit** — which is the wrong direction to be wrong in.

### Taken to Shiprocket, 2026-07-29 — what came back

**Shiprocket's public documentation does not define it.** The serviceability / rate endpoint's own
docs list the fields without stating the calendar behind them, and the FAQ says only that "estimated
delivery timelines on Shiprocket depend on the courier partner, destination pincode, and service
type". The question cannot be closed from documentation, and asking support for a single number would
get an answer that is wrong for half the courier list anyway.

**The premise of the default turns out to be half wrong.** It rested on "couriers in India commonly
deliver on Saturdays". Saturdays, yes — Sundays and public holidays, largely no:

| Courier | Delivers Sat | Delivers Sun | Public holidays |
|---|---|---|---|
| Blue Dart | Yes | **No** — Mon–Sat operation | **No** |
| Delhivery | Yes | Sometimes, pincode-dependent, not guaranteed | **No** |

So transit is neither calendar days nor working days. It is a **per-courier calendar**, roughly a
six-day week minus public holidays, and it differs between the couriers Shiprocket will route us
across. A single `transitDays` integer cannot be right for all of them, whichever way we read it.

**The answer is therefore to stop converting a count at all.** Shiprocket returns `etd` — an absolute
date (`'2020-12-06'`) — alongside the day count. An absolute date already has the courier's own
non-working days baked in by the courier that is actually going to carry the parcel. E6 should read
`etd` and derive `transitDays` from it as `etd − dispatchDate`, rather than take a day count and apply
a calendar of our choosing to it. That makes the calendar-vs-working question disappear instead of
answering it, and it survives Shiprocket switching couriers on us mid-season.

**What is still open**, and needs the sandbox account (E0.13) rather than more reading:

1. Does `etd` move when the pickup date is a Saturday — i.e. does it skip the Sunday, or not?
2. Is `etd` measured from pickup or from order creation? Our `dispatchDate` is a pickup date.
3. What does the response carry when the courier returns no `etd`? That is the degraded path (§27.2)
   and it is the only case where we still need a day count and a calendar assumption of our own.

**Verification, once the sandbox key exists:** query serviceability for the same origin/destination
pair on a Thursday, a Friday and a Saturday pickup, for a metro and a non-metro pincode, and compare
`etd` against `pickup + estimated_delivery_days`. If they diverge across the weekend, `etd` carries
the courier calendar and the day count does not — which settles it.

**Until then the current default stands**, and it is now known to be optimistic rather than assumed to
be safe: a shipment whose transit spans a Sunday or a public holiday is promised **about a day early**.
`promise.ts` says so at the line in question. This is the wrong direction to be wrong in, so it should
not survive Sprint 3.

**Needed by:** Sprint 3 (E6 integrates with the real rate card). **Cost to change:** reading `etd`
instead of a count — one field in `Serviceability`, one line in `promise.ts`, and a re-run of the test
fixtures.

---

## OQ8 — Is the dispatch cut-off minute inclusive? 🟡

**Where it bit:** the same file.

§36.1 gives a daily dispatch cut-off but does not say whether an order placed *at* 14:00:00 makes
that day's dispatch.

**Default in code:** it does not — `placedAtMinutes >= dispatchCutoffMinutes` starts tomorrow. The
conservative reading is the one that never promises a dispatch the workshop may already have closed
for.

**Needed by:** launch, and it should match whatever the packing SOP actually says. **Cost to
change:** one comparison operator.

---

## OQ9 — The repository holds two Reacts, and pays for it with `legacy-peer-deps` 🟠

**Where it bit:** `package.json`, `.npmrc`, `apps/storefront/next.config.ts`

The Medusa admin dashboard is React 18 and the storefront is React 19 (`TECHNICAL_ARCHITECTURE.md`
§3.1). Because `DECISIONS.md` **D5** extends the admin in place rather than building a separate app,
Medusa's dashboard is our dependency — so both Reacts live in one npm workspace tree.

`next` hoists to the repository root, which means **whatever React sits at the root is the React the
storefront renders with**. So React 19 has to win the root. At that point
`@medusajs/medusa@2.18`'s `react-dom@18` peer range is unsatisfiable there, and npm's strict peer
resolution refuses the entire tree.

**Default in code:** React 19 declared at the root so it hoists; the backend's `^18.3.1` nests under
`apps/backend`; `legacy-peer-deps=true` in `.npmrc` so npm stops enforcing peer ranges repo-wide.

**What that costs:** a genuinely incompatible peer will now install quietly instead of failing
loudly. What protects us instead is `npm run typecheck` across every workspace, the domain test
suite, and `next build` in CI — a peer mismatch that matters becomes a type error or a build failure.

**Two things learned the hard way, recorded so nobody re-learns them:**

1. **Do not alias `react` in `next.config.ts`.** It looks like the obvious fix and it is not: a
   bundler alias is global, so it captures Next's own internal imports, and Next's server bundle
   must resolve React to its vendored `react-server` build. Aliasing produces
   `Cannot read properties of null (reading 'useContext')` at prerender, pointing at Next's devtools
   rather than at the alias. Fix hoisting, not resolution.
2. **React must be pinned to 19.0.x for Next 15.5.** On 19.2.x the app renders against a React newer
   than the one Next's compiled runtime was built against, and the same null-dispatcher failure
   appears. Both `package.json` files pin `19.0.8` exactly.

**How this resolves properly:** when Medusa's admin dashboard moves to React 19, both apps share one
copy, `legacy-peer-deps` comes out of `.npmrc`, and strict peer resolution returns. **Needed by:**
nothing blocks on it today. **Cost to change:** one line, once upstream moves.

---

## OQ10 — 16 high advisories ship with the stack and cannot be fixed by us 🟠

**Where it bit:** `.github/workflows/ci.yml` (`dependency-scan`)

Installing Medusa 2.18 and Next 15.5 brings 102 advisories, of which **31 reach production
dependencies: 0 critical, 16 high**. Every one is transitive — `@medusajs/*`, `next`, and through
them `lodash`, `postcss`, `sharp`, `@graphql-codegen/*`.

**They are not fixable at our level.** npm's proposed remedies are `@medusajs/framework@0.0.1` and
`next@9.3.3` — downgrades to ancient majors. `npm audit fix --force` would destroy the stack to
silence a report.

**Default in code:** the CI gate fails on **critical** (currently zero) and reports **high** without
failing, scoped with `--omit=dev` to what actually ships. Dev-only advisories are reported
separately.

**Why not fail on high:** it would make the pipeline permanently red with no action attached, and a
permanently red pipeline is one nobody reads. §30.1 asks for a dependency scan, not for a broken
build. What keeps it honest: the full high list prints on every run, so a *new* high is visible
against a known baseline, and §32's third-party penetration test before launch covers what a scanner
cannot.

**The judgement the owner may want to revisit:** `sharp`'s libvips CVEs are the one group worth a
second look, because sharp processes **customer-uploaded images** (§14.4) — the exact place a
malicious file arrives. Mitigations already in the design: uploads are malware-scanned before
processing (§14.4 step 3), and processing happens in a worker isolated from the web tier
(TECHNICAL_ARCHITECTURE.md §2.2), so a crash there cannot take checkout with it.

**Needed by:** launch (§32's security checklist). **Cost to change:** one threshold, once upstream
ships a clean release.

---

## OQ11 — The transition endpoint returns effects it does not perform 🟡 MOSTLY RESOLVED 2026-07-29

**Where it bit:** `apps/backend/src/api/admin/orders/[id]/transition/route.ts`

The state machine names the side effects a transition causes — `refund_payment`, `lock_print_file`,
`reserve_stock_with_ttl`, `consume_production_capacity` — and deliberately performs none of them
(§43.4 requires them to be replayable, retryable and idempotent, which a pure function cannot be).

**The endpoint returned them to the caller and recorded them in the audit row, and nothing executed
them.** An effect the system owed existed only as a value in a response body somebody may or may not
have read.

**Resolved** by building improvement **I4**'s transactional outbox:

- `outbox` table in the **compliance** module (`models/outbox.ts`, `Migration20260729150000`),
  matching `docs/architecture/erd.md` §6 plus a `last_error` column — a `dead` row without a reason is
  unactionable.
- `ComplianceModuleService.recordTransition()` writes the audit row and the effect rows **in one
  transaction**. Either both land or neither does.
- `src/jobs/outbox-dispatcher.ts` drains it every minute: `FOR UPDATE SKIP LOCKED` claim,
  exponential backoff from 60s capped at 1h, dead-letter after 8 attempts.
- The response gained `queued_effects` alongside `effects`, so a caller can distinguish "the machine
  said this" from "a row exists that guarantees it happens". `packages/contracts/openapi.yaml`
  updated to match.

**The outbox lives in `compliance`, not its own module,** because it must share a transaction with
`audit_log` and a transaction does not cross a module boundary. `compliance/index.ts` had already
said this is where it would go.

**The handler registry is deliberately empty.** No effect has an implementation yet —
`refund_payment` needs E7's Razorpay integration, `lock_print_file` needs E5's artefact store. An
effect with no handler is **never claimed**: it keeps `attempts: 0`, never backs off, never drifts
toward the dead-letter threshold, and is reported by name and count on every dispatcher run. The
guarantee is now "recorded and pending", not "dropped".

### What is NOT resolved 🟠

**The `order_lifecycle` row cannot join that transaction.** It lives in a different module and
therefore on a different entity manager; §4.2's boundary is exactly what D2 accepts as the price of a
modular monolith. Three rows change per transition and only two of them commit atomically.

The route now orders the writes so the surviving failure mode is the safe one: **state first, then
audit + outbox**. A process that dies between them leaves an order that moved with no audit row and
no queued effects — recoverable, and detectable as a lifecycle row whose `updated_at` has no matching
`audit_log` entry. The opposite order fails by dispatching a refund for a transition that never
happened, and money moving without a state change is the outcome worth ordering the write path
around.

**How this resolves properly:** either the lifecycle state moves into the compliance transaction
boundary, or the write path becomes a Medusa workflow with compensation. Both are larger than this
change and neither is needed before a handler exists that moves money. **Needed by:** Sprint 4 (E7),
alongside the first real handler.

**Also still open, discovered while fixing this:** the endpoint has **no idempotency key**.
`proof_rounds_used` is a read-modify-write across two calls with no lock, so a double-click or a
client retry double-increments the counter that bounds §37.3's three-round loop. `idempotency_key` is
specified in `docs/architecture/erd.md` and unbuilt. Tracked as OQ14.

---

## OQ14 — The transition endpoint is not idempotent ✅ RESOLVED 2026-07-29

**Where it bit:** `apps/backend/src/api/admin/orders/[id]/transition/route.ts`

The row was read at the top of the handler and `proof_rounds_used` written as `record.value + 1`
further down, with no row lock and no request-level idempotency key. Two concurrent requests — or one
request retried by a client that did not see the response — both read the same value and both wrote
the same increment, so two proof rounds were recorded as one. §37.3 bounds that loop at three rounds,
and a counter that undercounts is a bound that does not hold.

**The most useful thing found here was not the bug.** `packages/contracts/openapi.yaml` had declared
`Idempotency-Key` as `required: true`, 16–128 characters, since the contract was written —
*"mandatory on anything that moves money or stock (§43.4). A replay returns the original response."*
The endpoint accepted anything and deduplicated nothing. **The contract was right and the
implementation was the part out of step**, which makes this a conformance fix rather than a new
policy, and is why the header could be made mandatory without it being a breaking change to make.

**Resolved** with two mechanisms, because the problem is two problems:

| | Deduplicates | Mechanism |
|---|---|---|
| `idempotency_key` table | the **same** request, retried | `INSERT … ON CONFLICT DO NOTHING` on a unique `(scope, key)` |
| `applyTransition` CAS | **different** requests racing | `UPDATE … WHERE lifecycle_state = <state the decision was made under>` |

Neither substitutes for the other, and the endpoint now does both.

- `models/idempotency-key.ts` + `Migration20260729074028`, per `docs/architecture/erd.md` §6.
- **In-flight is encoded as a null `original_response`.** One column, two states, no status enum to
  keep in step. A duplicate arriving mid-flight is refused `request_in_progress` rather than run in
  parallel.
- **The stored value is the whole envelope, `{status, body}`, not just the body.** A replayed refusal
  must come back as its original 409 with its original refusal code — if only the body were kept, a
  replay would return 200 and the caller would read "it worked" from a request that was refused.
- **A 120s reclaim window**, because in-flight-as-null means a request that dies between claiming and
  completing would otherwise block its own retry forever. Set well above the endpoint's worst
  realistic duration, so a claim still held after two minutes means the process died rather than that
  it is slow. An unexpected exception releases the claim immediately (`abandonIdempotent`) — a 500
  that cannot be retried for two minutes is worse than the 500.
- **The counter is incremented by the database** (`proof_rounds_used + 1`), never by a value read
  earlier in the request, so it stays correct even under a retry that read a stale row.
- A lost race returns `409 state_changed_concurrently` and **writes nothing** — no state change, no
  audit row, no queued effect.

**One judgement worth recording:** a lost race is stored as the key's completed answer, so retrying
under the *same* key replays the 409 rather than re-deciding. That is what idempotency means — the
same key gives the same answer — and a caller that genuinely wants a fresh attempt issues a fresh
key. The alternative (releasing the claim so a retry re-decides) would make the key's guarantee
conditional on which failure occurred, which is worse than a slightly surprising 409.

**Verified against Postgres:** duplicate claim inserts nothing; a fresh claim is not reclaimable but
a stale one is; a completed key is never reclaimable; the replay preserves status 409; the CAS
increments 1→2 on a win, writes nothing on a stale expected-state, and lets only one of two
same-read requests through (2→3, not 2→4).

**Left for E7:** the same treatment on the checkout and refund paths, which is where §43.3's "two
most expensive failures" actually live. The table is scoped (`order_transition`, `checkout`,
`refund`, `webhook:razorpay`, …) precisely so those reuse it rather than reinvent it.

---

## OQ12 — Admin users have no role claim, so everyone is `staff` ✅ RESOLVED 2026-08-08

**Resolved by E8** — [`e8-order-management-admin.md`](e8-order-management-admin.md). There is now a
way to set the claim and a single place that reads it.

- `apps/backend/src/lib/admin-roles.ts` is the **only** writer. Both doors — `POST
  /admin/users/:id/role` (owner only) and `npm run role:grant --workspace @tmm/backend` — go through
  it, so the `admin_role_granted` audit row §30.1 requires cannot be the thing the second copy forgot.
- `apps/backend/src/lib/admin-guard.ts` is the only reader, and it draws a line the original default
  did not: **absent is a downgrade, malformed is a refusal.** A claim that is missing (or an explicit
  `null`, which is the same thing after one JSON round-trip) still resolves to `staff`, exactly as
  below. A claim that is *present* and is not one of the four — `'superuser'`, `['owner']`, `42` — is
  denied and the value recorded as presented, because a malformed claim must not inherit whatever
  `staff` happens to hold.
- The command-line path exists because `MANAGE_USERS_AND_ROLES` is owner-only, so the **first** owner
  cannot be granted over HTTP. The alternative — an environment variable naming a bootstrap superuser
  — is a permanent backdoor in the request path for a one-time need.

**What the resolution did not cover, and is now OQ27:** a token already issued keeps its old claim
until it expires, so §7's "sessions are revoked immediately on role removal" is not yet true.

The original entry follows, because the default it describes is still the behaviour for an
unclaimed account and the reasoning is still the reason.

---

**Where it bit:** `apps/backend/src/api/admin/orders/[id]/transition/route.ts` (`actorRoleOf`)

`DECISIONS.md` **D6** puts §30.1's four roles — owner, manager, staff, production — on the identity
provider as claims. Medusa's admin users do not carry one yet; E8 wires it.

**Default in code:** an admin user with no role claim is treated as **`staff`**, the least privileged
role. The failure mode of the opposite default is a junior account starting production runs, and the
failure mode of this one is a senior account being told "no" until the claim is added — recoverable,
and visible immediately.

Verified in practice: with no claims configured, `production_started` and `proof_approved` are both
refused `403 not_authorised`, while `proof_sent` and `proof_change_requested` succeed. That is
exactly §30.1's least-privilege intent, arrived at by default rather than by configuration.

**Needed by:** Sprint 4–5 (E8), before production staff need to move real orders. **Cost to change:**
the claim source, not the code — `actorRoleOf` already reads it.

---

## OQ13 — A redundant model file was left in place 🟡

**Where it bit:** `apps/backend/src/modules/order-lifecycle/models/lifecycle-audit-log.ts`

Written before noticing that the `compliance` module already owns an `audit_log` — append-only,
enforced by a database trigger, exactly as `docs/architecture/erd.md` §5 requires. The transition endpoint writes
there instead, which is right: one audit table makes "who changed this order" a single query rather
than a union across modules, and a second one is a second place for history to disagree with itself.

**The file is not registered in the module's service and creates no table.** It is dead code and
should be removed; it is left in place only because deleting files is the owner's call. Say the word
and it goes.

---

## OQ15 — Outbox dispatch has two declared owners 🟡

**Where it bit:** `apps/backend/src/jobs/outbox-dispatcher.ts` and
`apps/workers/src/processors/registry.ts`

`TECHNICAL_ARCHITECTURE.md` §2 puts outbox dispatch in the worker tier, alongside rendering,
messaging and index sync. It is currently a Medusa scheduled job inside the backend, built when
OQ11 was resolved — and that was the right call at the time, because an outbox drain that runs
in-process needs no new deployable and no new dependency.

The worker tier now declares the same job (`outbox.dispatch`), as a stub that deliberately does
**not** run. Two processes claiming the same `outbox` rows is a race with money on one end of it.

**The question:** when does it move? The honest answer is "when the effect handlers exist and their
throughput justifies a separate process" — dispatching a refund is I/O the web tier should not be
doing under load, but today there are zero handlers, so the backend job is strictly simpler.

**Proposed:** revisit at E7, when the first Razorpay handler lands. Until then the backend job is
the single owner and the worker entry stays a stub. Whoever moves it must remove the backend
schedule in the same commit, not before and not after.

---

## OQ16 — The worker tier has no durable queue ✅ RESOLVED 2026-07-29

**Where it bit:** `apps/workers/src/queue/driver.ts`

§3 specifies BullMQ on Redis, and Redis is already running in `docker-compose.yml`. The dependency
is not installed, because installing one is an approved decision here rather than something a
scaffold does quietly. So the only working driver is in-memory, which loses every pending job on
restart.

This is contained rather than hidden: `createQueue('bullmq')` throws a message naming what it
needs, and `loadConfig` refuses `QUEUE_DRIVER=memory` under `NODE_ENV=production`. The worker
tier therefore cannot be deployed at all yet, which is the correct failure — the alternative is a
deployment that silently holds queued work in a process's heap.

**Needs a ruling:** approve `bullmq` and `ioredis`. The adapter is one file implementing the
five-method port in `src/queue/port.ts`; nothing else in the app changes.

---

## OQ17 — Does §7.1's 2000px floor apply to all five shots, or only the hero? 🟡

**Where it bit:** `packages/catalogue/src/publish-gate.ts` — `MIN_SHORT_EDGE_PX`

§7.1's table prints **"4:5, min 2000px on the short edge"** against shot 1 (hero lifestyle). Shots
2–5 carry a ratio and a composition note — "1:1, centred, consistent margin", "1:1, macro" — but no
pixel figure. Two readings are available:

- **(a)** The floor is a hero-only requirement; the other four are governed by ratio alone.
- **(b)** It is the studio standard, stated once on the first row and inherited by the rest.

**Defaulted to (b).** Reading (a) permits a 900px texture close-up, and the texture close-up is
§7.1's own "proof of quality — the wax surface, the embroidery stitch, the print edge", which
§12.1's PDP zooms. It is the one shot where resolution *is* the content. Applying the floor to all
five costs nothing at shoot time — no camera worth hiring produces less — and prevents a launch
gallery where exactly one image is visibly soft.

**Cost to change:** one constant becomes a per-shot field on `MANDATORY_SHOTS`. The gate already
reads it per shot, so nothing else moves. Cheap now; expensive after a shoot has been delivered
against the wrong standard, which is why it is written down before the first one.

**Needs answering by:** the first product photography shoot.

---

## OQ18 — The stock ledger has no `reservation_created` reason ✅ RESOLVED 2026-07-29

**Where it bit:** `packages/catalogue/src/reservation.ts`, and the `reason` enum in
`apps/backend/src/modules/compliance/models/stock-ledger.ts`

I10's `stock_ledger` enum carries `reservation_release` but no matching `reservation_created`. §21.4
lists the movements it expects — "sale, return, adjustment, production, damage" — and does not
mention reservation at all, so the asymmetry is inherited from the specification rather than
introduced by the schema.

**Defaulted:** a reservation is ledgered as **`sale`** with the order as its `reference_id`, and
`reservation_release` is its compensating positive. The reasoning is that stock leaves the sellable
pool the moment it is reserved — that is the *point* of reserving under §27.2 — so that is when the
negative movement is true. The alternative (ledger nothing until payment settles) leaves the ledger
and the sellable count disagreeing by however many carts are mid-checkout, and §18's nightly
reconciliation would report that gap as a discrepancy every single night. A reconciliation report
with a permanent false positive is a report nobody reads.

**What it costs if the owner wants them distinguishable.** A new enum value, a migration, and a
CHECK constraint amendment on an **append-only** table — the existing rows cannot be re-labelled,
because the trigger from I10 refuses an `UPDATE` and refusing is correct. So the history would
split at the migration date: rows before it say `sale` for both cases, rows after distinguish them.
That is survivable but permanent, which is why this is 🟠 and not 🟡.

**The question to put to the owner:** in the stock report, do you need "reserved but not yet paid"
as its own line, or is "sold" enough until fulfilment? If the former, raise it before the first real
order — the split is much cheaper at zero rows.

**Ruled 2026-07-29 — keep `sale`.** "Sold" is enough until fulfilment. The default stands and no
migration is taken, which also means no permanent split in the ledger's history.

**What this closes off, stated so it is not rediscovered as a bug:** the stock report cannot
distinguish a reserved unit from a paid one. If that distinction is ever wanted, it is a new enum
value plus a migration, and the history splits at that date — rows before it say `sale` for both
cases and cannot be relabelled, because I10's append-only trigger refuses `UPDATE` and refusing is
correct. The cost of reopening rises with every order, so the moment to change one's mind is before
the first real one.

---

## OQ19 — The development database is still Medusa's starter store ✅ MOSTLY RESOLVED 2026-07-29

**Where it bit:** `apps/backend/src/scripts/e0-10-sandbox-order.ts` (E0.10)

The first end-to-end sandbox order came out priced in **EUR**, against the starter region, in a
catalogue of t-shirts, sweatshirts, sweatpants and shorts. Nothing in this business is any of those
things.

It did not stop E0.10 — the run exercises the order lifecycle, the audit log and the outbox, none of
which care what the money is called. But it means the run is a rehearsal of the **plumbing**, not of
the store, and it will quietly stay that way unless someone changes it. The failure mode is a
delivery-promise or COD rule (§18.2, §20.1) that is developed and demoed against a currency and a
lead-time profile the business will never have.

**Default in code:** the script takes the first region it finds, whatever it is, and prints the
currency it used so a reader cannot miss it.

**What was actually needed:** a seed with an **INR region**, real pincodes, and a handful of genuine
products — one personalisable, one not, one bundle — so that every subsequent demo is a demo of this
store. (The path named here in the original entry, `src/migration-scripts/initial-data-seed.ts`, never
existed in any commit; the same phantom path was quoted in E0.10's own error message.)

**Built 2026-07-29** as `apps/backend/src/scripts/seed.ts` — roadmap E0.9's "local seeded". India/INR
region, sales channel, Bengaluru stock location, §11's three categories, and three products (one
personalisable, one made-to-order, one plain) each carrying all five §7.1 shots and tags across all
four §21.2 dimensions. It is idempotent, and it calls `evaluatePublishGate` on its own fixtures so a
seeded product that could not legally be published fails the seed rather than creating a local
environment where the gate looks inapplicable.

**Two things remain, which is why this is "mostly":**

1. **No bundle.** §21.3's component-stock and longest-inherited-lead-time behaviour therefore has no
   local fixture, and it is the case most likely to be got wrong. Worth adding with E2.
2. **The starter store is still there.** The seed adds; it does not remove. Four t-shirt-family
   products, a EUR region and a second sales channel remain alongside ours, so `listRegions({},
   {take: 1})` can still return the wrong one. Deleting them is the owner's call.

**Cost to finish:** a bundle fixture, and a decision on the starter rows.

---

## OQ20 — §8 caps a manager's refund and never says at what 🟠

**Where it bit:** `packages/rbac/src/matrix.ts`, the `ISSUE_REFUND` row (E0.11)

TECHNICAL_ARCHITECTURE.md §8 grants the manager role `⚠️ capped` on **Issue refund**, and adds
*"Refunds are capped by amount for managers and fully audit-logged (§30.2)."* No figure appears
there, in §30.2, or anywhere in the planning document. Every other cell of that fourteen-row grid is
answerable from the text; this one is not.

It matters more than the other qualifiers because of how it fails. "Production-relevant orders only"
implemented as "all orders" is a data-minimisation lapse someone notices in a screen. A refund cap
implemented as "no cap" is indistinguishable from the intended behaviour until the day it is not, and
the loss is exactly the amount nobody set a limit on.

**Default in code:** none, deliberately. `@tmm/rbac` holds no number. `can(manager, ISSUE_REFUND)`
returns `allow_within(CAPPED_BY_AMOUNT)` carrying the instruction *"Refuse the refund if no cap is
configured; do not treat an unset cap as unlimited."* Shipping with the question open is safe; the
only unsafe move was picking a figure to make the type look finished.

**What is actually needed, from the owner:**

1. A cap, in ₹, per refund — and whether it is per refund or per order. A ₹2,000 cap applied per
   refund is not a cap at all if a manager may issue five.
2. Whether a manager may refund **above** the cap with owner approval, or not at all. §43.3's
   "exceptions are transitions with reason codes so they appear in the data" suggests the first.
3. Whether the cap is absolute or a share of order value. A fixed cap behaves very differently on a
   ₹499 candle and a ₹12,000 corporate bundle.

**Deferred to E7 by the owner on 2026-07-29.** The refusal stands as the default: `can(manager,
ISSUE_REFUND)` returns `allow_within(CAPPED_BY_AMOUNT)` and the instruction not to treat an unset
cap as unlimited. Nothing can leak while no figure is configured, which is what makes deferring safe
rather than merely convenient. The three sub-questions above still need answering before the first
refund is issuable.

**Needed by:** Sprint 4 (E7 payments and refunds) — the first sprint in which a refund can actually
be issued. Nothing is blocked before then.
**Cost to change:** one configuration value, provided the check reads it rather than hard-coding it,
which is what the missing figure currently guarantees.

---

## OQ21 — The contract omits HEIC, which is the iPhone default ✅ RESOLVED 2026-07-29

**Where it bit:** `packages/personalisation-core/src/upload.ts` — `ACCEPTED_MIME_TYPES`

§14.4 step 2 lists the upload allow-list as **"JPEG, PNG, HEIC, WEBP"**. The published contract
(`openapi.yaml`, `/store/uploads/sign`) enumerates `[image/jpeg, image/png, image/webp]` — HEIC is
absent. §43.4 makes the contract the source, so the code follows the contract; but this is the
contract disagreeing with the planning document, which §43.4's rule does not cover.

**Why it is 🟠 and not 🟡.** HEIC has been the iPhone camera default since iOS 11. A meaningful
share of this catalogue's customers will photograph a gift on an iPhone and hit a refusal on the
single interaction that sells the product (§19, §41.1). This is not an edge case; it is a segment.

**What the code does today.** The sniffer *recognises* HEIC by its ISO-BMFF brand and refuses it
with a remedy the customer can act on in thirty seconds — "Settings → Camera → Formats → Most
Compatible, or share the photo to yourself first, which converts it to JPEG". That is materially
better than "unsupported file", and it is the best available answer while this is open.

**What accepting it actually costs**, because it is not a one-word change:

- No browser outside Safari renders HEIC, so the studio's live preview (E4.5) and the staff proofing
  queue (§14.5) would both show an empty box.
- Accepting the format therefore means **transcoding it in step 6**, which is a codec dependency
  (`libheif`/`sharp` with HEIF support) and a licensing question — HEVC is patent-encumbered.
- The alternative is client-side conversion before upload, which moves the cost to the phone and
  works, but adds a WASM payload to §29.2's studio budget.

**The question:** accept HEIC with server-side transcoding, convert in the browser before upload, or
keep refusing with the current guidance? A ruling either updates `openapi.yaml` (and the allow-list
follows it) or closes this as intended.

**Needed by:** E4.3's pipeline work, before the studio ships.

---

## OQ22 — Public endpoints are not rate-limited ✅ RESOLVED 2026-07-29

**Where it bit:** `apps/backend/src/api/store/uploads/sign/route.ts`

The contract marks `/store/uploads/sign`, `/store/personalisation/preview` and
`/store/gift-finder` "Public, rate-limited" and publishes a `429`. §30.1 requires it.
**No rate limiter exists in this repository**, so those endpoints answer without a limit and the
published 429 is unreachable.

`/store/uploads/sign` is the sharpest case on the current surface: it is unauthenticated, and every
call costs a `design_asset` row and a storage signature **whether or not a file follows**. A loop
against it fills a table and mints signed write URLs; the 15 MB cap bounds each object, not the
number of them.

**Why nothing is defaulted in code.** A limiter needs shared state across processes — Redis, which
is already in `docker-compose.yml` but whose client is not installed, and installing one is an
approved decision (`DECISIONS.md`). An in-memory limiter would be worse than none: it would read as
enforced while resetting on every deploy and counting per-process once there is more than one.

**Contained meanwhile by:** the signer port refusing until a storage provider is approved, so the
endpoint currently answers 503 before it can create anything. That containment disappears the moment
the provider is bound, which is what makes this urgent rather than theoretical.

**Needed by:** the same commit that binds an upload signer. Whoever approves the storage dependency
should approve the limiter in the same breath.

**Resolved 2026-07-29.** `ioredis` approved; `apps/backend/src/lib/rate-limit.ts` and
`apps/backend/src/api/middlewares.ts` built. Fixed-window `INCR`+`EXPIRE`, keyed on the **first**
`x-forwarded-for` hop — Cloudflare and Render both append, and taking the last would give every
caller the same proxy address and turn a per-caller limit into a site-wide one. The published
`429` is now reachable and carries `RateLimit-*` plus `Retry-After`.

**Three decisions inside it worth knowing:**

1. **Fail-closed on routes that write, fail-open on those that do not.** A Redis outage is precisely
   when an attacker would rather the limiter were absent, so `/store/uploads/sign` refuses; a
   read-only estimate would rather serve than protect capacity, so it allows. A unit test asserts
   the classification, so adding a writing endpoint with `failOpen: true` fails the build.
2. **A missing `REDIS_URL` is a 503 in production and a pass in development.** A deployed instance
   silently serving unlimited public endpoints because one variable was unset is the exact failure
   §30.1 exists to prevent; a developer without `docker compose up` should still get a working store.
3. **Offline queueing is left ON**, which was found by testing rather than reasoned about. Turning it
   off looked right — "a limiter must not queue" — but ioredis connects asynchronously, so every
   request between process start and connection-ready failed with "Stream isn't writeable", which on
   `/store/uploads/sign` is fail-closed: a burst of refused uploads on every deploy. `commandTimeout:
   500` bounds the genuine-outage case instead.

**Known limit of a fixed window:** a caller can spend a full window at 11:59:59 and another at
12:00:00, so the worst case is 2× the limit across two seconds. Acceptable because these limits stop
loops rather than meter a paid API. If a limit is ever attached to billing, revisit — the interface
does not change.

---

## OQ23 — HEIC is accepted but nothing can transcode it yet 🟠

**Where it bit:** `packages/personalisation-core/src/upload.ts` — `TRANSCODE_REQUIRED_TYPES`

Raised by resolving OQ21. Accepting HEIC was the right call — it is the iPhone camera default and
omitting it refused a segment of customers — but acceptance carries an obligation the allow-list
cannot discharge on its own.

**No browser outside Safari renders HEIC.** A HEIC stored as uploaded makes the studio's live
preview (E4.5) and the staff proofing queue (§14.5) both show an empty box, and a staff member
looking at one cannot tell a broken image from a badly-taken photograph. So §14.4 step 6 **must**
transcode HEIC to JPEG before any derivative is generated.

**Two things are missing:**

1. **The codec.** `libheif`, or `sharp` built with HEIF support. The artefact pipeline has neither,
   and adding one is an approved dependency decision.
2. **A licensing answer.** **HEVC is patent-encumbered.** Decoding HEIC commercially may require a
   licence depending on the build and the jurisdiction, and this is a question for a person, not for
   a `package.json`. Worth settling before launch rather than after — it is the kind of thing that
   surfaces as a letter.

**Contained meanwhile:** `requiresTranscode(mimeType)` exists and is asserted by tests, so the
obligation is stated in code where the allow-list can be read next to it. The pipeline must consult
it and refuse rather than store bytes nobody can see. Nothing is broken today because the upload
pipeline itself is E4.3 and not yet built — but the two must land together.

**Needed by:** E4.3, before the studio ships. **Cost:** a codec dependency, and a licensing decision.

---

## OQ24 — §12.1's PDP asks for rooms and seasons; §21.2's tagging layer has neither 🟡

**Where it bit:** `apps/storefront/lib/catalogue/product-view.ts` — `ProductView.tags`

§12.1's zone row is titled **"Mood and room tags"** and its body reads *"Relaxing, romantic, cosy,
fresh — plus the rooms and seasons it suits. Tappable, leading to the matching collection
(§11.2)."*

§21.2's table — the tagging layer the admin actually maintains — defines four dimensions, and
neither *room* nor *season* is among them:

| Dimension | Values |
|---|---|
| Occasion | birthday, anniversary, wedding, diwali, raksha-bandhan, valentines, housewarming, thank-you, congratulations, just-because |
| Recipient | partner, mother, father, friend, sibling, colleague, couple, self |
| Mood / scent character | calming, fresh, warm, sweet, floral, woody, festive |
| Attribute | personalisable, bundle, bestseller, new, made-to-order, limited-edition, corporate-suitable |

`@tmm/catalogue` implements exactly those four as a **closed** vocabulary, deliberately: *"adding a
value here is a merchandising decision — it creates a facet, a potential landing page and an email
segment."*

**What the storefront does today.** It follows §21.2 and renders mood, occasion, recipient and
attribute. An earlier draft of the PDP followed §12.1's sentence instead and shipped `Room:
Bedroom, Living room` and `Season: Winter` — groups no product could ever carry, whose links pointed
at collections §11.2 cannot generate.

**Why this is the owner's call and not a developer's.** Adding two dimensions is not a schema change
with a UI attached. Each new value creates a facet, an indexable landing page and an email segment,
and §21.2 makes that a reviewed decision on purpose. Rooms and seasons are also genuinely good
merchandising for a candle catalogue — "bedroom" and "winter" are how people shop scent — so this is
a real question, not a documentation slip to be tidied away.

**The options:**

- **(a) §21.2 wins.** Rooms and seasons are not tags. §12.1's sentence is aspirational copy, and the
  zone keeps its four real dimensions. Costs nothing; loses two useful browse axes.
- **(b) Extend the vocabulary.** Add `room` and `season` as fifth and sixth dimensions with closed
  value lists, and the collection pages that go with them. The honest reading of §12.1, and the
  larger piece of work — it is new facets, new landing pages and new SEO surface (§25).
- **(c) Fold them into `mood`.** "Cosy" and "festive" already carry some of this. Cheapest, and it
  muddies a dimension whose values are currently all scent character.

**Needed by:** E2's collection rules, and before the PDP's tag zone is considered finished. Nothing
is blocked meanwhile — the zone renders the four dimensions that exist.

---

## OQ25 — §14.4's upload pipeline runs in the backend, and §2 puts it in the worker tier 🟡

**Where it bit:** `apps/backend/src/jobs/asset-pipeline.ts`, and the two stubs it displaces in
`apps/workers/src/processors/registry.ts`

§2 gives the worker tier "rendering, print artefact, messaging, index sync, reports, retention
purge, outbox dispatch", and `apps/workers/src/jobs/names.ts` already declares `upload.scan` and
`upload.moderate` as job names. E4.3 built §14.4's eight-step pipeline and drives it from a Medusa
scheduled job in the backend instead.

**The reason is concrete rather than a preference: `apps/workers` has no database access.** It is a
queue, a policy table, payload contracts and a shutdown path — all real and all tested — and nothing
that can read a `design_asset` row. Giving it one means:

1. an ORM connection and a second consumer of the migration history;
2. a decision about whether the worker owns Medusa modules directly or talks to the backend over
   HTTP — which is the actual architectural question, and it applies to every other job in that
   registry too.

That is a design decision, not a side effect of shipping a pipeline.

**This is the same trade as OQ15**, which deferred outbox dispatch for the same reason, and it has
the same exit. `advanceAsset` takes narrow structural types — an object with `updateDesignAssets`,
an object with `recordTransition`, and the four ports — rather than a `MedusaContainer`. When the
worker tier gains persistence it moves unchanged, and its unit spec moves with it.

**Contained meanwhile:** exactly one process drives the pipeline. The worker entries stay registered
as stubs that name where the work actually happens, so nobody wires a second driver and has two
processes claim the same assets — which would matter, because step 6 costs money per image.

**Needed by:** whenever the worker tier gains persistence — likely alongside OQ15. **Cost:** nothing
today; a move, not a rewrite.

---

## OQ26 — §36.1 asks for an exception queue and names none of its thresholds 🟡

**Raised by:** [`e8-order-management-admin.md`](e8-order-management-admin.md)

**Where it bit:** `packages/operations/src/exceptions.ts` (`DEFAULT_EXCEPTION_THRESHOLDS`),
`packages/operations/src/proof-queue.ts` (`DEFAULT_PROOF_QUEUE_CONFIG`),
`packages/operations/src/reports.ts` (`DEFAULT_CART_IDLE_HOURS`),
`packages/operations/src/dashboard.ts` (`PENDING_EFFECTS_URGENT_AT`)

E8's exception queue has to answer "how long is too long", and §36.1 does not say. Two of the numbers
it needs *are* in the planning document — §37.3's three proof rounds and §43.3's chases at 24 and 72
hours — and `lifecycle-parity.test.ts` asserts those against `@tmm/order-lifecycle` rather than
restating them. Every other number is ours:

| Number | Default | Why that one |
|---|---|---|
| Proof owed before it is late | 24h | One working day; the shortest window in which "we are behind" is still recoverable inside the promised date rather than after it |
| Silence before the cut-off is due | 96h | A day past §43.3's second chase — the first moment silence is a decision rather than a delay |
| `proof_approved` idle | 12h | The most expensive idle state in the system: the customer has done their part and the promise clock is running |
| `in_production` idle | 72h | Longer than a run; a run that has not finished in three days has a problem or a missing QC record |
| `ready_to_pack` idle | 12h | Half a working day |
| `packed` idle | 24h | Packed and not handed over means it missed a dispatch cut-off (§36.1) |
| `shipped` idle | 168h | A week with no delivery confirmation is a courier exception, not a slow parcel |
| `paid` idle | 6h | The router runs on the transition, so any dwell at all is a symptom |
| Unpaid reservation | 2h | Longer than the TTL sweeper's own window, so a row here means the sweeper did not run |
| Cart idle before abandoned | 6h | A cart built in the morning and paid for at lunchtime is not abandoned; one built last night and never returned to is |
| Queued effects before urgent | 20 | Above what a dispatcher tick leaves behind, below what a festive day produces |
| Low stock | ≤ 5 units | A placeholder. §21.4's **per-variant reorder point is not modelled at all**, and one number across the catalogue is wrong for a candle that sells thirty a week and a hamper that sells two |

**Why this is not merely "pick a number".** These are the thresholds that decide what the owner sees
when they open the admin, and every one of them is wrong in a specific direction: too tight and the
queue is permanently amber, which is a queue nobody sorts by; too loose and the first time it fires
is after a customer has already complained.

**Contained meanwhile:** every one is a named export with its reasoning at its definition, and every
consumer takes them as an argument rather than reaching for a constant — so replacing them is
configuration, not a code change. None of them is duplicated in a route handler or in the admin UI;
`src/admin/lib/present.ts` states that rule and says why.

**Needed by:** the first month of real trading, when the owner has an actual working rhythm to
measure them against. **Cost to change:** one object.

---

## OQ27 — A role change does not revoke a session 🟠

**Raised by:** [`e8-order-management-admin.md`](e8-order-management-admin.md)

**Where it bit:** `apps/backend/src/lib/admin-roles.ts`, `apps/backend/src/api/admin/users/[id]/role/route.ts`

`TECHNICAL_ARCHITECTURE.md` §7 says, of every one of the four identities, that "sessions are revoked
immediately on password change or role removal". E8 delivers the role change; it does not deliver the
revocation.

Changing the claim changes what the **next** token carries. A JWT already in a browser keeps the old
role until it expires — so demoting an account, or removing one, leaves a window in which the old
privileges still work. For `owner` → anything, that window contains every capability in §8.

**Why it was not closed here.** Both fixes are infrastructure decisions rather than code:

1. a **denylist** — a store of revoked token ids checked on every admin request, which adds a
   dependency on that store to the authentication path (and therefore a decision about what happens
   when it is unavailable, which is the same fail-open/fail-closed argument OQ22 had to settle for
   the rate limiter);
2. **short-lived access tokens with a refresh check**, which is a change to how the engine's auth
   module issues tokens rather than to anything in this repository.

Picking one without the owner is picking an operational posture.

**Contained meanwhile:** the grant response and the CLI output both **say so out loud** rather than
implying immediacy, so nobody demotes an account and walks away believing it took effect. §30.1's
second gate — Cloudflare Access in front of `/admin` — is the other half of the answer for a departing
staff member, because removing them there ends the session regardless of the token.

**Needed by:** before the first non-owner account exists in a deployed environment, which is the same
gate `docs/secrets.md` puts on 2FA enforcement. **Cost:** the store, or the token policy.

---

## OQ28 — §43.3 reserves stock "with a TTL" and never says how long 🟠

**Raised:** 2026-08-08, while building E7's checkout path.
**Owner input needed.** Thirty minutes is this codebase's judgement, not the document's.

§43.3's first row reserves stock at checkout "with a TTL that releases itself if payment never
confirms", and §27.2 explains why: *"overselling during a festive rush is a customer-service
disaster and a brand risk."* Neither states a duration.

**Both ends of the trade are expensive, which is why this is 🟠 rather than 🟡:**

| Too short | Too long |
|---|---|
| A customer switching to their banking app to approve a UPI mandate comes back to a released reservation and — if somebody else took the unit — an order that cannot be fulfilled **after they have paid**. That is a refund and an apology. | The last unit of a bestseller is unsellable for the length of the window because somebody opened the checkout page and closed the tab. During a festive evening, dozens are. |

**The default, and the reasoning behind it** — `DEFAULT_TTL_POLICY` in
[`packages/checkout/src/ttl.ts`](../../packages/checkout/src/ttl.ts):

- **30 minutes.** Chosen against the slowest legitimate path we can name: UPI intent on a phone,
  where the customer leaves the browser for their banking app, fails a PIN, and retries.
- **90 seconds of grace** before the sweeper acts. This is *not* slack in the TTL — it is a defence
  against one specific race. A payment at T+29:58 produces a webhook that may land at T+30:03, after
  expiry, and releasing on the stroke of the TTL releases the stock of a **paid** order. The webhook
  still wins on its own merits (the sweeper only touches orders still in `pending_payment`), so the
  grace is a second line of defence on the one race that sells a unit twice.

**Nothing is hard-coded.** Both figures are one exported object, taken as an argument by
`reservationExpiry`, `isReleasable` and `ordersDueForRelease`, and read by
[`apps/backend/src/jobs/reservation-ttl-sweeper.ts`](../../apps/backend/src/jobs/reservation-ttl-sweeper.ts).
Changing them is an edit to one constant, and the sweep window moves with the reservation window
automatically.

**What would change the answer:** real UPI completion times from the first hundred orders. If the p95
time from session open to `payment.captured` is under ten minutes, the window is generously long and
could come down; if there is a long tail past thirty minutes, it costs paid orders and must go up.
Worth measuring before the first festive week rather than after it.

**Not a question:** COD gets **no** TTL at all, and that is settled rather than defaulted. A COD order
is confirmed the moment it is placed, so there is no payment to wait for and nothing to time out;
`reservationExpiry` returns `null` and a test asserts it.

---

## OQ40 — E5.2's auto-flag thresholds are four numbers §14.5 does not give 🟡

**Raised:** 2026-08-08, while building E5.2. **Owner input needed.**

§14.5 asks for "auto-flagging of borderline resolution / character count / contrast" and names not one
threshold. Four numbers are therefore this codebase's judgement, each a named export in
`packages/proofing/src/flags.ts` with its reasoning attached:

| Constant | Default | Why that value |
|---|---|---|
| `RESOLUTION_BORDERLINE_FACTOR` | `1.15` | A file at exactly the required DPI has no margin for the 3–5% layout loses to rotation and scaling |
| `CHARACTER_COUNT_BORDERLINE_RATIO` | `0.9` | The limit is set so the longest permitted string still sets legibly; at 90% of it §14.6's own reasoning starts to fail |
| `CONTRAST_BORDERLINE_RATIO` / `CONTRAST_REFUSAL_RATIO` | `4.5` / `2.0` | **WCAG 2.2 ratios, borrowed deliberately.** WCAG is a *screen* standard: print has dot gain and no sub-pixel antialiasing, so borrowing it errs toward flagging things that would have printed acceptably — the correct direction for a check whose output is "a person should look" |
| `MIN_EMBROIDERY_CAP_HEIGHT_MM` | `5` | The figure digitising suppliers state for satin stitch on a plush surface; below it the counters merge. Catching it here is what stops us **paying** to digitise artwork that cannot be stitched (D3) |

**Why it is safe to default:** a flag is advisory unless it makes the file unprintable, and a wrong
threshold costs a reviewer a glance. The one that is not merely advisory is the embroidery height,
and it is blocking because the alternative is a supplier invoice for unusable work.

**Needed by:** the first festive week, when the flag list is what decides where attention goes.
**Cost to change:** four constants. Nothing persists a threshold — `proof.flags` stores the flags as
taken, so re-tuning does not rewrite what a reviewer was warned about.

---

## OQ41 — How big is a review grid, and how long does an escalation have? 🟡

**Raised:** 2026-08-08, while building E5.5 and E5.7. **Owner input needed.**

§38.3 forces batch review into Phase 1 — *"one-at-a-time does not survive Diwali"* — and does not say
how many proofs a person can usefully review at once. §37.3 says a fourth change request "escalates to
a call" and does not say within what time.

**Defaults in code:** `MAX_GRID_SIZE = 12` and `ESCALATION_SLA_HOURS = 24`.

Twelve because a grid is only faster than a list while the eye compares neighbours, and past a dozen a
reviewer is *scanning* — which is the failure batch was adopted to avoid. Twenty-four hours because an
escalated order has already spent three rounds of the delivery promise, so every further hour comes out
of production time rather than out of slack.

**Both are owner-facing rather than technical.** The right way to settle the grid size is to watch one
festive week and ask how many the owner actually compares before losing the thread.

**Needed by:** S5. **Cost to change:** one constant each; both are parameters at every call site.

---

## OQ42 — §5.3 has no table for §37.3's "escalates to a call" 🟡

**Raised:** 2026-08-08, while building E5.7.

§37.3: *"Bounded: after three rounds it escalates **to a call** rather than a fourth proof."* §5.3 lists
seven proofing tables and none of them can hold that. `@tmm/order-lifecycle`'s
`guardProofRoundsRemaining` implements the *bound* correctly and, on its own, produces the outcome
§43.3 was trying to avoid: the order stalls in `proof_sent` with a refusal code in the audit log,
nobody picks it up, and **C1's cut-off cancels and refunds it** four days later.

**Default in code:** a `proof_escalation` table — proof, order, rounds used, the customer's own words,
`raised_at`, `due_at`, an owner and an outcome. Marked beyond-spec in the model's own header.

**The distinction being drawn:** a refusal is a log line; a row with a deadline is *work*. That is the
whole reason the table exists, and it is why `due_at` is not nullable.

**Owner input needed on two things:** who owns the call, and whether the outcome may be a
hand-produced fourth proof (which the machine would refuse) or only a cancellation by agreement.

**Needed by:** S5. **Cost to change:** the table is additive; a ruling changes the `status` vocabulary.

---

## OQ43 — I6's publish gate is enforced twice, and the two copies are compared by nothing 🟠

**Raised:** 2026-08-08, while building E5.11.

§5.2 states the invariant as an absolute: a template *"**cannot** reach `published` without a row in
`template_sample_verification`"*. An invariant stated only in application code is a promise, so
`Migration20260808130000` enforces it with a trigger as well — and the interesting half is that a
verification is bound to the **print specification it was taken against**, so editing the geometry
voids it. Requiring *a* sample is trivially satisfiable and worth almost nothing.

That binding is a fingerprint, and it is now computed in **two places**:

- `printSpecFingerprint` in `packages/proofing/src/sample-gate.ts` — canonical JSON, sorted keys;
- `tmm_template_spec_fingerprint(text)` in SQL — the same object, built by hand with
  `jsonb_build_object` in the same sorted order.

**They must produce byte-identical strings and nothing currently asserts that.** If they drift, the
trigger and the application disagree about whether a sample is still valid — and the failure is silent
in the dangerous direction: the route says "publish refused, take a new sample" while the trigger says
nothing, or worse, the reverse.

**What is needed:** an integration test in `apps/backend/integration-tests` that inserts a template
with areas, computes the fingerprint both ways and asserts equality — including a one-decimal
millimetre and a rotated area, which are the two places number formatting could differ.

**Why it is 🟠 rather than 🟡:** every other gate in this system has one enforcement point or two that
are compared by a test. This is the only one with two that are not.
**Cost to fix:** one integration test. **Cost of not fixing:** a gate that looks doubly-enforced and is
conditionally enforced.

---

## OQ44 — E5's CPU-bound jobs cannot run in the tier that owns them 🟠

**Raised:** 2026-08-08, while building E5.2 and E5.3. Same trade as **OQ15** and **OQ34**, third
occurrence.

`JOB_NAMES.PROOF_RENDER` and `JOB_NAMES.ARTEFACT_GENERATE` are registered in `apps/workers` with real
policies, real payload contracts and stub processors. They cannot be implemented there:

- **The tier has no database.** `apps/workers/package.json` declares `bullmq` and `ioredis` and
  nothing else. Both jobs must read a `proof` row, hash its frozen snapshot and write back a status, a
  render key and a flag set.
- **E5.2 also needs a rasteriser and an ICC engine** — `sharp`, or a headless renderer — which is a
  second dependency decision and the one that actually gates the work.

**What runs instead:** `E5.8`'s chase schedule, as `apps/backend/src/jobs/proof-chase.ts`, on the
precedent OQ15 set for the outbox and OQ34 set for the asset pipeline. It decides and records; the
*send* stays registered in the worker tier for when `MESSAGING_SEND` exists.

**Why this is now worth deciding rather than deferring again:** three separate pieces of work have hit
the same wall. The question is no longer "should this job move" but "does the worker tier get a data
layer at all, or does it become a pure queue consumer that calls the backend over HTTP". That is a
design decision, and doing it once is much cheaper than the fourth occurrence.

**Cost to change:** `advanceAsset` and the E5 decision functions all take narrow structural types
rather than a Medusa container, so the processors relocate unchanged once the tier can read a row.

---

## OQ45 — The batch review endpoint cannot rank by the rule that governs the queue 🟡

**Raised:** 2026-08-08, while building E5.5.

§38.3's ordering rule is *work the order whose promise is closest to breaking*, and it lives in
`@tmm/operations` because ranking needs the **order** rows — the promised dispatch date above all.
`GET /admin/proofs/batch` has `proof` rows: it can group them for comparability (`buildGrids` keys on
template and round) and it cannot rank them by a date it cannot see.

**Default in code:** the endpoint returns grids in render-time order and **says so in the response**
(`ordering: 'render_time_ascending'`, plus a note pointing at `/admin/proofs/queue`). Ranking on
`generated_at` and calling it done was the alternative, and it was rejected for a specific reason: it
would *look* like §38.3 being applied while doing something else, which is worse than not applying it.

**The fix is a screen concern, not a rule concern:** the review UI calls both endpoints and intersects
— the ranked order from one, the grid grouping from the other. Worth settling before the UI is built,
because the alternative shape is a cross-module read on the hot path of a festive-week screen.

**Needed by:** the E5.5 admin screen. **Cost to change:** one join, or one extra fetch in the UI.

---

## OQ46 — The artefact download route logs the access and cannot yet sign the URL 🟡

**Raised:** 2026-08-08, while building E5.9.

`POST /admin/artefacts/:id/download` does the part §27.3 actually requires — it checks
`DOWNLOAD_PRODUCTION_ARTEFACT`, refuses a superseded version unless asked for deliberately, refuses an
unaccepted digitised file, and **writes the `artefact_download` row before returning anything**. Two
things are stubbed and both are stated in the route rather than left to be found:

1. **It returns the storage key, not a signed URL.** Signing needs the storage client that
   `upload-signer.ts` holds for writes. One call away; not written blind.
2. **`orderClosed` is always passed `false`.** The pure function has the guard — artwork for a
   cancelled order is not ours to hand out — and this call site never triggers it, because the order
   read it needs crosses a module boundary this route does not yet make. **A guard present in the
   decision function and always passed the passing value is a guard that looks enforced and is not**,
   which is why this is recorded rather than quietly omitted.

**Needed by:** the first real production run. **Cost to fix:** the signer call, and one order read.

---

## OQ47 — §11.2's mood collections are Phase 2, so the homepage links at a page that disclaims itself 🟡

**Raised:** 2026-08-08, while building E3's homepage.

§10.1's section 5 is *"shop by mood or scent. Calming, cosy, fresh, romantic. Serves the self-buyer,
who browses by feeling rather than by need."* Every other entry grid on the site points at a real
page with its own copy. This one cannot.

§11.2's three mood rows — **Self-care edit**, **Cosy & warm**, **Fresh & light** — are all Phase 2,
and none maps one-to-one onto a §21.2 value: "Cosy & warm" is `mood ∈ {warm, gourmand, woody}`. So
there is no `/collections/warm` to link to, and inventing one would be creating a merchandising
decision from a homepage tile — §21.2 is explicit that adding a value "creates a facet, a potential
landing page and an email segment".

**Default in code:** the tiles link to `/shop?mood=warm`. It works, and §25.1 canonicalises a
filtered view to its base page, so the homepage is spending eleven internal links on pages that
declare themselves duplicates of `/shop`. That is a real SEO cost on the site's highest-authority
page, paid to avoid inventing collections nobody decided to create.

**The question is a merchandising one, not an engineering one:** publish §11.2's three mood
collections in Phase 1 — each is "a curated selection of products that already exist, plus a
photograph and a paragraph" (§11) — or accept the canonical loss until Phase 2. If the answer is
publish, the tiles become three rather than seven, which is also the more honest grid: §11.2 grouped
those values deliberately, and seven single-value tiles is our schema showing through.

**Needed by:** launch, because it is the homepage. **Cost to change:** one constant in
`app/(marketing)/page.tsx`, plus three collection rows.

---

## Change log

| Date | Change |
|---|---|
| 2026-07-28 | Created. OQ1–OQ6 raised during Sprint 0 implementation of E0.6. |
| 2026-07-28 | OQ7–OQ8 raised while building the Delivery Promise engine (E6). |
| 2026-07-28 | OQ9 raised while scaffolding the Medusa backend and the Next.js storefront. |
| 2026-07-28 | OQ10 raised when the scaffolded stack brought 16 unfixable high advisories. |
| 2026-07-29 | OQ11–OQ13 raised while wiring the transition endpoint into the running backend (D4). |
| 2026-07-29 | **OQ2 resolved** — owner ruled option (b); recorded as **C7** in `DECISIONS.md`. |
| 2026-07-29 | **OQ7 taken to Shiprocket** — undefined in their docs; the per-courier calendar makes a day count the wrong input. Re-scoped to "read `etd`", raised to 🟠, verification procedure written for the sandbox. |
| 2026-07-29 | **OQ11 mostly resolved** — I4's transactional outbox built in the compliance module; audit row and effect rows now commit together, dispatcher drains every minute. Residual gap recorded: the lifecycle row cannot join that transaction, so the write order carries the guarantee instead. |
| 2026-07-29 | **OQ14 raised** while fixing OQ11 — the transition endpoint has no idempotency key, so a retried request double-increments `proof_rounds_used`. |
| 2026-07-29 | **OQ14 resolved** — `idempotency_key` table built and the header made mandatory, which the published contract had required all along; plus a compare-and-swap on `lifecycle_state` for the racing-requests half the key cannot cover. |
| 2026-07-29 | OQ15–OQ16 raised while scaffolding the worker tier (E0.9) — outbox dispatch has two declared owners, and BullMQ is specified but not installed. |
| 2026-07-29 | OQ17–OQ18 raised while building the catalogue (E2) — §7.1 states its resolution floor on one row of five, and the stock ledger can record a reservation's release but not its creation. |
| 2026-07-29 | **OQ19 raised** during the first E0.10 sandbox run — the development database is still Medusa's starter store, so the order priced in EUR. See [`e0-10-sandbox-order.md`](e0-10-sandbox-order.md). |
| 2026-07-29 | **OQ20 raised** while turning §8's capability grid into `@tmm/rbac` (E0.11) — thirteen of fourteen rows are answerable from the document; the manager refund cap names no figure, and the package deliberately ships without one. |
| 2026-07-29 | OQ21–OQ22 raised while implementing §14.4's upload path (E4.3 step 1) — the contract's allow-list omits HEIC, which is the iPhone default, and no public endpoint is rate-limited despite the contract publishing a 429. |
| 2026-07-29 | **Priority sweep — the owner ruled on every 🟠 that was not externally blocked.** |
| 2026-07-29 | **OQ16 resolved** — `bullmq` + `ioredis` approved; `queue/bullmq.ts` implements the same five-method port, so nothing outside `queue/` changed to gain durability. Verified against a live Redis: dedupe, the retry ladder and graceful shutdown. |
| 2026-07-29 | **OQ22 resolved** — Redis-backed fixed-window limiter on the four public store routes. Fail-closed on the two that write, fail-open on the two that do not; the classification is asserted by a test. |
| 2026-07-29 | **OQ21 resolved** — HEIC and HEIF accepted, `openapi.yaml` updated to match §14.4, and the transcode obligation stated in code as `TRANSCODE_REQUIRED_TYPES`. **OQ23 raised** by that resolution: the codec is not installed and HEVC licensing is unanswered. |
| 2026-07-29 | **OQ18 resolved** — keep `sale`; no migration, so no permanent split in the ledger's history. The cost of reopening rises with every order. |
| 2026-07-29 | **OQ20 deferred to E7** — the refusal-by-default stands, so nothing can leak while no cap is configured. |
| 2026-07-29 | **OQ24 raised** while wiring the PDP to the real catalogue (E3) — §12.1's tag zone asks for rooms and seasons; §21.2's closed vocabulary has neither, so the first draft shipped two groups no product could carry. |
| 2026-08-07 | **OQ25 raised** while building §14.4's eight-step upload pipeline (E4.3, E4.4/I5) — the pipeline runs as a backend scheduled job because `apps/workers` has no database access; §2 puts it in the worker tier. Same trade as OQ15, same exit. **OQ23 is now load-bearing rather than theoretical**: HEIC uploads reach step 7 and halt there with a customer-facing remedy, so the codec and the licensing answer are what stand between an iPhone photograph and a printable file. |
| 2026-08-08 | **E4.5 found a gap in §28.2 rather than an open question** — `personalisation_template` had a `base_image_id` and a print specification in millimetres, and nothing saying *where on that photograph the print appears*. Two coordinate systems, no arithmetic between them: it is a fact about the shoot. Closed by five placement columns and a CHECK that refuses a partial measurement. Recorded here because the next template someone builds needs the measurement taken, and nothing in the schema previously asked for it. See [`e4-personalisation-studio.md`](e4-personalisation-studio.md) §3. |
| 2026-08-08 | **OQ12 resolved** by E8 — `admin-roles.ts` is the single writer of the role claim, reachable from an owner-only route and from a CLI script for the bootstrap; `admin-guard.ts` is the single reader and now distinguishes an absent claim (downgrade to `staff`) from a malformed one (refuse, and record what was presented). |
| 2026-08-08 | **OQ26 raised** while building E8's exception and proofing queues — §36.1 asks for the queue and names none of its thresholds, so twelve numbers are this codebase's judgement rather than the document's. Every one is a named export with its reasoning, and every consumer takes it as an argument. |
| 2026-08-08 | **OQ27 raised** by OQ12's resolution — granting a role now works, but §7's "sessions are revoked immediately on role removal" does not: a token already issued keeps its old claim until it expires. Both fixes are infrastructure decisions, so the grant response says so out loud rather than implying immediacy. |
| 2026-08-08 | **OQ28 raised** while building E7's checkout path — §43.3 reserves stock "with a TTL" and states no duration, so 30 minutes plus 90 seconds of release grace is this codebase's judgement. Both figures live in one exported policy object that every consumer takes as an argument, and the answer that would settle it is measured rather than argued: p95 time from session open to `payment.captured` over the first hundred orders. |
| 2026-08-08 | **OQ40–OQ46 raised by E5** (proofing and production). Two are worth reading before the others: **OQ43** — I6's publish gate is now enforced in application code *and* in a Postgres trigger, and the fingerprint the two compare is computed twice with nothing asserting they agree; and **OQ44** — E5.2 and E5.3 join the outbox (OQ15) and the asset pipeline (OQ34) as work that cannot run in the tier that owns it, which makes "does `apps/workers` get a data layer" a decision worth taking once rather than a fourth time. The rest are numbers the planning document does not give: four auto-flag thresholds (OQ40), the grid size and escalation SLA (OQ41), a table §5.3 has no row for (OQ42), and two stubs stated out loud in the download route (OQ46). |
| 2026-08-08 | **OQ20 still not closed**, and now visibly blocking: E7's refund path is built as far as `buildCreditNote` (pure, tested) and stops there, because §8's manager refund cap has no figure and `@tmm/rbac` refuses rather than treating an unset cap as unlimited. Nothing can leak, and nothing can be refunded. The three sub-questions — per refund or per order; whether owner approval may exceed it; fixed amount or share of order value — are owed before the first refund is issuable, which is now a launch dependency rather than a tidy-up. |
| 2026-08-08 | **E3 landed the storefront's remaining pages, and found a duplicated rule rather than an open question.** E3 and E9 built a redirect resolver each — one in the storefront, one in `packages/seo/src/redirects.ts` — sitting on opposite sides of one table: the admin validates a rule at write time with `assertStorable`, the middleware serves it at read time, and different loop detection means the admin can store a rule the middleware refuses to follow. Consolidated onto the package (better rules: it takes the *weakest* status in a chain, so collapsing `301 → 302` never makes a reversible decision irreversible), with `withQuery` and case-insensitive matching folded in and the migration's `to_path` CHECK narrowed to agree with `assertStorable`. **OQ47 raised** by the same epic: §11.2's mood collections are Phase 2, so the homepage's mood tiles point at a filtered `/shop` that canonicalises away from itself. See [`e3-storefront-pages.md`](e3-storefront-pages.md) §4 and §9. |
| 2026-08-08 | **E9-E11 landed and raised no new numbered question, which is worth stating rather than assuming.** Three things it did do: **(1)** `search-index-sync` and `search-index-reconcile` join the outbox (**OQ15**), the asset pipeline (**OQ34**) and E5.2/E5.3 (**OQ44**) as the *fifth* subsystem running in the backend because `apps/workers` has no data layer - the worker registry now names its owner instead of carrying a stub, and "does the worker tier get persistence" is a decision deferred five times rather than four. **(2)** Section 23.2's frequency cap gives an example and no ceiling, so **two messages per seven days** is this codebase's judgement, stated beside the constant: it is the smallest value honouring *"three triggers in a week send one message, not three"* without inventing a stricter rule than the document states, and it wants a real week of traffic behind it. **(3)** E10 and E3 both built policy pages - a CMS-backed `/policies/{slug}` and the in-repo five - and the CMS route was **deleted** rather than kept, because `lib/content/policies.ts` argues the in-repo case better: the set is fixed, a test asserts which five, and those URLs are quoted in disputes and in Razorpay's onboarding. `content_document` now serves editorial content only, with no storefront consumer until the journal in Phase 2. See [`e9-e11-discovery-content-messaging.md`](e9-e11-discovery-content-messaging.md). |
| 2026-08-08 | **D15 deferred WhatsApp out of Phase 1**, and it closed no open question while changing the weight of one. **OQ3 — the chase cut-off hour — now matters more than when it was raised:** with a single automated channel, the 96h scheduler default is the entire margin between a proof email that went unread and a C1 cancel-and-refund, and nothing measures whether the first attempt arrived. The deferral was cheap only because §23.1, R4's mitigation and ADR 0002 had each already refused to let WhatsApp be load-bearing, and because **D6** put the proof link outside auth — the same signed token works in an email. **Risk R14 opened** in its place: email deliverability moved from E12 hygiene to E11 launch-critical. See [`d15-whatsapp-deferred.md`](d15-whatsapp-deferred.md). |
| 2026-08-08 | **Supabase evaluated as a backend platform and deferred** ([ADR 0005](../adr/0005-supabase-evaluated.md)) — raised by the owner, and the framing needed correcting before the question could be answered: Supabase is not a commerce engine, Medusa already is, so the real question was Postgres and storage beneath it. **The check it turned on was run: Neon has no India region and has announced none.** That makes ADR 0003's two accepted costs — ~40–60ms of latency and Singapore residency — **structural rather than temporary**, because no region change on the current provider resolves them. One consequence is owed now rather than at the revisit trigger: §9.2's privacy policy must be written for **Singapore**, and §30.3's upload class — photographs frequently of children — is the part of it a reader will actually scrutinise. |
| 2026-08-15 | **The five procurement blockers were collected onto one page** ([`procurement.md`](procurement.md)) and **no question was closed by it** — G11, I5, **OQ23** and R14 gained an owner, a lead time and a *done looks like* each, which is not the same as an answer. Three things were learned in the collecting, and every one was a correction to something the repository already said. **(1) E4's "four unbound adapters" over-counted the decisions.** Only three wait on an approval; `tmm_object_store` does not, because minio has stood in for S3 locally since E0.9 *with the real signing path intact*, and Cloudflare R2 is already the named production provider — so storage is an adapter to write rather than a meeting to hold. The ports are still four and still unbound; what changed is who is blocked. **(2) [`launch-checklist.md`](launch-checklist.md)'s third calendar dependency — email warm-up — claimed to be tracked in [`owner-track.md`](owner-track.md) and never was.** That page carries what the owner books, shoots, writes or buys, and a DNS record is none of those; it is **P2.5** now. **(3) OQ23 has two exits and only one of them is a purchase** — settle the HEVC licence and install the codec, *or* accept the step-7 halt and write the customer-facing remedy. The engineering is small either way, which means what has been outstanding since 2026-07-29 is the ruling and not the work. Four of the five items have no owner recorded anywhere in this repository; the register proposes one for each and marks every proposal unruled, because an unmarked name in an owner column is indistinguishable from a decision somebody took. |
| 2026-08-15 | **The evidence layer for §32.1 landed, and it found a defect in a runbook rather than in code** ([`e12-evidence-layer.md`](e12-evidence-layer.md)). Three procedures named a ledger reconciliation as a pass condition — including a **go/no-go on a destructive restore** — and delegated it to each other until the chain terminated in prose. **The prose was wrong.** `database-restore.md` §3.3 asked whether the ledger sum "matches on-hand", which reads as `ledger == stocked_quantity`; **OQ18** ledgers a reservation immediately as `sale`, so the ledger tracks *available* and the correct identity is `ledger == stocked − reserved`. Under the old wording a healthy database fails its restore gate the moment one cart is open. **No question was closed and none was raised.** What changed is that OQ18 now has a second consumer with a test suite pinning its consequence, so reversing it — a distinct `reservation_created` reason — costs the module and its 24 tests on top of the migration and the permanent split in ledger history already recorded there. |
| 2026-08-15 | **S3 was run end to end, and the sprint goal holds** ([`e6-delivery-promise.md`](e6-delivery-promise.md) §7). It was chosen because it was the cheapest goal in the plan — a database and nothing else, no vendor and no procurement — and it turned out to be the most informative. **Seven defects surfaced in the first hour of a real environment, four of them fatal, and not one was a delivery-promise bug.** The one worth reading first: Medusa keys **one** `mikro_orm_migrations` table on the migration class name with no module column, five module migrations shared two timestamps, and **ten tables across catalogue, proofing and logistics were never created while `db:migrate` printed `Migrations completed` and exited 0**. Most of E5 and half of E11, absent from a database that reported success. Two more were claims this repository already made: E3 described its duplicated redirect resolver as sitting *"on opposite sides of one table"* and there were **two** tables; and E7's R7 gate — *"a request-body price is refused, not ignored"*, marked ✅ — had **never executed**, because every custom cart route was shadowed by a core Medusa route over one parameter name, silently, with Medusa's own validator producing a similar-looking rejection. **OQ48–OQ50 raised**: where a redirect's usage counter lives now that the duplicate table is gone; whether `manage_inventory: false` is this catalogue's model for made-to-order (the delivery route says yes, the seed says no, and both ship); and how a custom store route is stopped from being shadowed by a core one, which wants a test rather than a note. |

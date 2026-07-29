# Open questions raised by implementation

Questions the source document does not answer, discovered by building rather than by reading.
Each one is **already handled in code** by a conservative default so that nothing is blocked — this
file records what that default is, what it costs to change, and when the answer is needed.

This is deliberately separate from [`DECISIONS.md`](../DECISIONS.md), which records questions that are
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

**Ruled (b)** by the owner on 2026-07-29, recorded as **[C7](../DECISIONS.md)**. Cancellation closes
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
  matching `docs/erd.md` §6 plus a `last_error` column — a `dead` row without a reason is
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
specified in `docs/erd.md` and unbuilt. Tracked as OQ14.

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

- `models/idempotency-key.ts` + `Migration20260729074028`, per `docs/erd.md` §6.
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

## OQ12 — Admin users have no role claim, so everyone is `staff` 🟡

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
enforced by a database trigger, exactly as `docs/erd.md` §5 requires. The transition endpoint writes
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

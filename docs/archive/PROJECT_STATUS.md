# Where the build has got to

**As of 2026-08-08.**

**All twelve epics have code. Two sprint goals out of seven have been demonstrated.** That sentence
is the whole status, and the gap between its two halves is deliberate rather than embarrassing:
`IMPLEMENTATION_ROADMAP.md` §7.1 rules that *"an epic is done when the goal it serves demonstrably
holds, not when its tasks are ticked"*, and almost nothing has been run against a real environment
since S1.

This page is an **index and a cross-cutting view**. It deliberately does not restate the per-epic
records — each one carries its own numbered list of what must be executed, and those lists are the
source of truth. What is here instead is the shape of the whole: what is genuinely finished, what is
blocked on a decision nobody has taken, and the handful of failures that belong to no single epic.

---

## 1. The one-line version, per epic

| Epic | State | Record |
|---|---|---|
| **E0** Sprint Zero foundations | ✅ **Complete** — §43.6's gate passed, verified end to end | [`e0-10-sandbox-order.md`](e0-10-sandbox-order.md) |
| **E1** Design system, component library | ◐ Thirteen components, Storybook, no authored values | [`e3-storefront-pages.md`](e3-storefront-pages.md) |
| **E2** Catalogue, tagging, bundles | ◐ Publish gate, append-only ledger, automatic collections | [`e3-storefront-pages.md`](e3-storefront-pages.md) |
| **E3** Storefront pages | ◐ 31 routes; PDP verified in S1, the rest are not | [`e3-storefront-pages.md`](e3-storefront-pages.md) |
| **E4** Personalisation studio | ◐ Eight-step pipeline, studio, snapshot — **all four adapters unbound**, three of them on an approval | [`e4-personalisation-studio.md`](e4-personalisation-studio.md) · [`procurement.md`](procurement.md) |
| **E5** Proofing and production | ◐ Built, two named exceptions | [`e5-proofing-production.md`](e5-proofing-production.md) |
| **E6** Delivery Promise | ◐ Every input from a row; migration never applied | [`e6-delivery-promise.md`](e6-delivery-promise.md) |
| **E7** Cart, checkout, payments | ◐ Thirteen unexecuted items, including every Razorpay call | [`e7-cart-checkout-payments.md`](e7-cart-checkout-payments.md) |
| **E8** Order management, admin | ◐ Read-only screens; the machine is the only writer (D4) | [`e8-order-management-admin.md`](e8-order-management-admin.md) |
| **E9–E11** Discovery, content, messaging | ◐ WhatsApp deferred by **D15** | [`e9-e11-discovery-content-messaging.md`](e9-e11-discovery-content-messaging.md) · [`d15-whatsapp-deferred.md`](d15-whatsapp-deferred.md) |
| **E12** Non-functional hardening | ◐ **The machinery, not the evidence.** The layer that records evidence now exists; none has been gathered | [`e12-evidence-layer.md`](e12-evidence-layer.md) · [`launch-checklist.md`](launch-checklist.md) · [`evidence/`](../evidence/README.md) |

`◐` throughout means the same thing and it is not a hedge: the code typechecks, its tests pass, and
**nobody has run it against Postgres, a browser, or a payment provider.**

---

## 2. What is actually finished

Three things have been demonstrated rather than asserted, and they are worth separating from the
rest because they are the only claims on this page backed by something somebody watched happen.

**S0's §43.6 gate.** ERD agreed, OpenAPI merged, the state machine tested, tokens in code, CI
enforcing budgets, and a sandbox order walked end to end through a real admin session against a real
database — [`e0-10-sandbox-order.md`](e0-10-sandbox-order.md) prints the transcript.

**S1's goal.** *"A product exists, renders on a real PDP, and every stock movement is ledgered."* A
seeded, published product with all five §7.1 shots; `GET /products/amber-oud-soy-candle` served 200
from the live catalogue and an unknown slug 404d; `stock_ledger` append-only by database trigger with
both invariants proven against the running database. §7.1 lists what was executed.

**The gates themselves.** CSP enforced rather than report-only, the append-only triggers, the
contract-drift check, the citation check, the no-authored-values rule, the zone-order gate, the
five runbooks. These are not evidence that the shop works; they are machinery that fails a build when
something regresses, and that machinery is real today.

---

## 3. What everything else is waiting on

Almost every ◐ above resolves to one of five things, and none of them is more code.

**A running environment.** 23 migrations exist and **none has been applied**. Nothing in E3–E11 has
served an HTTP request against Postgres. This is the single largest multiplier on the list: most of
the per-epic "must be executed" items are one afternoon's work once a database exists, and they are
all blocked on the same afternoon.

**Four unbound adapters, all in E4 — but only three of them are waiting on a decision.** No malware
scanner (**G11**), no image processor (**OQ23** — `sharp` with HEIF, and the HEVC licensing
question), no moderation vendor (**I5**): each is an approved-dependency decision rather than an
engineering task. The fourth, `tmm_object_store`, is not in that class — minio has stood in for S3
locally since E0.9 with the real signing path intact, and Cloudflare R2 is already the named
production provider, so it is an adapter to write rather than a meeting to hold. §14.4's pipeline is
implemented, tested and cannot execute either way. See
[`e4-personalisation-studio.md`](e4-personalisation-studio.md) §6 and the procurement register,
[`procurement.md`](procurement.md).

**A Razorpay sandbox call.** E7's entire payment path — UPI, cards, net banking, wallets, EMI — has
never touched the provider. The webhook is signature-verified and idempotent in code and has never
received an event.

**Photography, and one measurement taken from it.** §19's live preview needs a real product
photograph *and* the four percentages saying where the print sits on it. The schema now asks for
that measurement; nothing has supplied one, so the studio currently renders controls and no preview.
The same dependency gates §7.1's five mandatory shots per product.

**Things only a person can produce.** A booked penetration test, a timed restore drill, a load run,
a keyboard and screen-reader pass, and a parcel that arrived. §32.1's checklist is a document with
empty evidence cells for exactly this reason — no amount of code fills them. The four whose clock
runs outside the team — photography and its measurement, brand copy, the pen-test booking, and the
digitising and font purchases — are listed with their lead times in [`owner-track.md`](owner-track.md).

---

## 4. Cross-cutting failures — **all three cleared, 2026-08-08**

These belonged to no single epic and so fell between the records. All three are now green, and they
are kept here rather than deleted because *"this was red and is now green"* is the useful statement
and a silently edited list is not.

| Was | Now |
|---|---|
| **§43.4's contract-drift gate is red** — seven `$ref`s under `/admin/*` pointing at schemas E8 had not written | ✅ `contracts:check` → *"src/generated.ts matches openapi.yaml"* |
| **`next build` has never completed here** — a damaged `npm ci` | ✅ **The build passes.** The install was repaired, which exposed a real fault underneath it — see below |
| **`apps/workers` cannot load `bullmq`** — the same damaged install | ✅ **38/38 worker tests execute and pass** |

**Repairing the install exposed a genuine defect that the broken install had been hiding.**
`app/sitemaps/[segment]/route.ts` failed Next's route-type validator and **broke `next build` for
the entire repository**. A dynamic segment must be a directory whose *whole* name is `[param]`;
`sitemap-` + `[segment]` + `.xml` is a literal folder name, so `params` is `{}` and the handler's
declared `{ segment: string }` could not be satisfied. It compiled cleanly and failed type checking,
which is why review did not catch it.

Fixing it surfaced two more defects in the same file, both silent rather than loud, and both worse:

- The `pages` segment listed `/policies/privacy`, `/policies/terms` and three siblings. **Every one
  404s** — E3 publishes the policies at the top level (`/privacy`, `/terms`, `/refunds`, …) because
  §9.2 and the footer put them there. The file's own header states the cost: *"a sitemap listing a
  page that 404s is worse than one that omits it, because it teaches Google the file is
  unreliable."* It now derives the paths from `POLICIES` rather than from a retyped list.
- The `products` segment fetched `?per_page=60` and read `product.handle`. `GET /store/listing`
  takes `page_size` and returns `slug`. Both plausible, neither the contract — so the segment
  rendered as a valid, empty, entirely silent sitemap.

**The bundle-budget gate has now run for the first time**, and every one of the 32 mapped routes is
inside its §29.2 budget. Tightest headroom is the PDP at 136.5 KB against 190 KB; the listing pages
sit at 122.9 KB against 150 KB. That is one §29.4 gate moving from *"machinery exists"* to
*"measured"*.

---

## 5. What is verified, with numbers

```bash
npm test                                       # 1,736 pass, 0 fail, 417 suites
npm run test:unit --workspace @tmm/backend     # 131 pass, 6 suites
npm run contracts:check                        # generated.ts matches openapi.yaml
npm run build --workspace @tmm/storefront      # compiles; 37 routes
npm run check:budgets                          # every route inside its §29.2 budget
```

19 workspace packages · 11 backend modules · 23 migrations · 23 store routes · 15 admin routes ·
6 scheduled jobs · 31 storefront routes.

**What that number is not.** Every one of those tests runs against a pure function or a fake. They
prove that the rules are right — that an unscanned file cannot reach a cart, that a client-supplied
price is refused rather than ignored, that a template edited in November cannot change what a
customer approved in October. They prove nothing about whether the system runs.

That distinction is the reason this page exists and the reason §7.1 keeps five sprints at ◐ while
holding 1,736 green tests and a passing build. A build that compiles and a budget gate that passes
are real progress and they are still not the run: no migration has been applied, and no page has
been served to a browser.

---

## 6. Where to look next

- **Per-epic detail, including what must be executed** — the records linked in §1.
- **Sprint goals and why S2–S5 are ◐** — `IMPLEMENTATION_ROADMAP.md` §7.1.
- **Decisions already ruled** — `DECISIONS.md`. **Questions still open** —
  [`OPEN_QUESTIONS.md`](OPEN_QUESTIONS.md), whose change log is the project's memory of when things
  were learned.
- **What must be true before the shop opens** — [`launch-checklist.md`](launch-checklist.md), row by
  row, with an owner, a verifier, and an empty evidence cell.
- **What has to be booked, bought or shot, and by when** — [`owner-track.md`](owner-track.md).
- **Which vendors and credentials are holding engineering up** — [`procurement.md`](procurement.md).
  Five items, four of them an approval rather than a task, and every one with a lead time already
  running.

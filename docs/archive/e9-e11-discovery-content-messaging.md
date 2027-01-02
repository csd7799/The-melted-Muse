# E9, E10, E11 — discovery, content and messaging

**Status: ◐ CODE LANDED, GOAL NOT DEMONSTRATED.** The decisions behind all three epics are in six
pure packages with 383 tests, the schema is in four migrations, and seven store routes plus two
scheduled jobs are written. What has **not** happened is the run: **no migration has been applied to
Postgres, no HTTP request has reached any of the seven routes, Meilisearch has never been contacted,
no email has ever been sent, and no Shiprocket webhook has ever arrived.** §7.1's rule is that an
epic is done when its goal demonstrably holds, not when its tasks are ticked. §5 below lists what
must be executed.

**Roadmap tasks:**
- **E9** — *"Instant search, typo tolerance, curated synonyms, zero-result recovery, popular searches
  (§13.1). Facets per §13.1; index sync strategy (G8); fallback to DB queries when search is down
  (§27.2). `search_query_log` — zero-result queries are a product roadmap (§28.4). **Rule-based**
  gift finder: occasion → recipient → budget → optional mood; shareable shortlist URL; instrumented
  by step (§13.2)."*
- **E10** — *"CMS: policies, About, banners, canonical brand story (§3.4). Segmented sitemaps,
  robots.txt, canonicals, redirects from admin (§25.1). SEO fields with a documented precedence rule
  (G9). Launch-phase trust set … Review engine schema + verified-purchase invite mechanism (display
  in Phase 1; automated request timing in Phase 2). Dynamic OG images; automated internal linking
  (§25.3)."*
- **E11** — *"Shiprocket: rates, labels, pickup, tracking webhooks (idempotent, signature-verified).
  Transactional email + WhatsApp for order, proof, shipped, delivered (§23.1) — **not** marketing.
  Consent as data: three separate consents with timestamp and source (§30.3). Frequency cap set
  centrally (§23.2). Low-stock and proof-queue alerts to the owner (§21.4, §31.3)."*

**Gaps:** G8 — *"Search index sync … Stale index = out-of-stock products in search, which §27.2's
graceful-degradation rule does not cover."* G9 — *"SEO field ownership … Two editors, one `<title>`.
Needs a documented precedence rule."*
**Governed by:** **D15** — WhatsApp deferred; email is the sole automated channel at launch.
**Sprint:** S5, Track A.

---

## 1. What was actually missing

Not much of this existed to be wrong, which is its own problem: three epics' worth of behaviour was
specified in the planning document and implemented nowhere, so the gaps were invisible rather than
broken. Three places had said so explicitly and were still waiting.

**The redirect table had been promised by the code that needed it.**
[`apps/storefront/lib/url/routes.ts`](../../apps/storefront/lib/url/routes.ts) implements §9.3's URL
rules and closes with:

> *"Slug immutability (§9.3: 'once published, a slug never changes silently. Renaming creates a 301
> redirect, stored in the database') is the other half of this and is a backend concern — the
> redirect table is a later E3 task. This file is the read side."*

The read side had been there since Sprint 1. Nothing could write a redirect, so a renamed product
was a 404 and a lost ranking, with no mechanism to notice.

**The index sync jobs were registered as absent.**
[`apps/workers/src/processors/registry.ts`](../../apps/workers/src/processors/registry.ts) carried
`index.sync` and `index.reconcile` as declared stubs against *"G8 (search index sync)"*. That is the
honest state the registry is designed to express — but it meant a published product reached no index
at all, and G8's own note says why that is not merely a missing feature: *"Stale index =
out-of-stock products in search, which §27.2's graceful-degradation rule does not cover."*

**The PDP had a reviews zone with nothing behind it.** §7.1's Sprint 1 record lists what was carried
forward: *"built but not yet fed by real data, because nothing models it: reviews, 'why it costs what
it costs', care and safety, and the two merchandising rails."* Reviews were the first of those, and
§15.2 makes them part of the launch trust set rather than a nice-to-have.

And one thing was actively wrong in a way only the gift finder exposed: **nothing tied the finder's
questions to the tag vocabulary products are actually tagged with.** A finder option with no
corresponding `product_tag_assignment` value is a question that can only ever return an empty
shortlist — the most expensive empty state in the shop, because the customer answered three
questions to reach it.

---

## 2. Where it lives now

### The decisions — six pure packages, 383 tests

| Package | § | Holds |
|---|---|---|
| [`@tmm/search`](../../packages/search/) | §13.1, §14, §28.4, G8 | Query normalisation shared by search *and* the log, the curated synonym dictionary, facets and price bands, the index document plus its settings and sync triggers, the zero-result recovery ladder, `search_query_log`'s row builder and report |
| [`@tmm/gift-finder`](../../packages/gift-finder/) | §13.2 | The four questions, filter-then-score, the relaxation ladder, the derived shareable code, per-step instrumentation and its funnel |
| [`@tmm/seo`](../../packages/seo/) | §24, §25.1–§25.3, §9.3, G9 | The precedence rule, segmented sitemaps and robots, redirect resolution and write-time validation, internal linking, the OG image spec |
| [`@tmm/reviews`](../../packages/reviews/) | §15.2, §16, §30.3 | Invite eligibility, the screening pass, the moderation machine, photo consent, aggregation and its display threshold |
| [`@tmm/messaging`](../../packages/messaging/) | §23.1, §23.2, §30.3, D15 | The channel registry, the three consents as history, the template catalogue, one central dispatch decision |
| [`@tmm/shipping`](../../packages/shipping/) | §26.4, §27.2, §36.1 | Billable weight, rate selection, the provider status map, the monotonic tracking rule, webhook verification and idempotency |

### The schema — four migrations, ten tables

| Table | Module | § | Answers |
|---|---|---|---|
| [`search_query_log`](../../apps/backend/src/modules/discovery/models/search-query-log.ts) | `discovery` | §28.4 | What was searched, what it returned, and — grouped by session, not by row — what the catalogue is missing |
| [`gift_finder_shortlist`](../../apps/backend/src/modules/discovery/models/gift-finder-shortlist.ts) | `discovery` | §13.2 | Which briefs return a thin list, and which relaxations fire |
| [`content_document`](../../apps/backend/src/modules/content/models/content-document.ts) | `content` | §3.4 | Editorial content, with the version a consent record can cite |
| [`redirect`](../../apps/backend/src/modules/catalogue/models/redirect.ts) | `catalogue` ⚠️ | §9.3, §25.1 | Where a renamed slug went. **This epic built a second `redirect` table in `content`, duplicating E3's** — removed on 2026-08-15, when the first migration against a real Postgres could not complete. See §7 of [the E6 record](e6-delivery-promise.md) |
| [`review`](../../apps/backend/src/modules/content/models/review.ts) | `content` | §15.2, §30.3 | The words, the rating, the purchase behind it, and the photograph's separate permission |
| [`review_invite`](../../apps/backend/src/modules/content/models/review-invite.ts) | `content` | §15.2 | Who may post as a verified buyer, once, inside a window |
| [`consent_record`](../../apps/backend/src/modules/compliance/models/consent-record.ts) | `compliance` | §30.3, §5.5 | Was this person opted in **on the day we mailed them**, from where, to which wording |
| [`notification_log`](../../apps/backend/src/modules/compliance/models/notification-log.ts) | `compliance` | §5.5, §23.2 | Every send *and every suppression*, and the rows the frequency cap is computed from |
| [`shipment`](../../apps/backend/src/modules/logistics/models/shipment.ts) | `logistics` | §26.4, §12.2, §36.1 | The AWB, quoted versus billed freight, billable weight, and whether the booking missed the promised date |
| [`shipment_tracking_event`](../../apps/backend/src/modules/logistics/models/shipment-tracking-event.ts) | `logistics` | §27.2 | The whole courier feed, including the updates that were declined |

### The surface

| Route | § | Note |
|---|---|---|
| [`GET /store/search`](../../apps/backend/src/api/store/search/route.ts) | §13.1, §14 | Meilisearch, with the [Postgres trigram fallback](../../apps/backend/src/lib/search/fallback.ts) behind it |
| [`GET|POST /store/gift-finder`](../../apps/backend/src/api/store/gift-finder/route.ts) | §13.2 | Questions and shortlist from one endpoint |
| [`GET /store/content/{slug}`](../../apps/backend/src/api/store/content/[slug]/route.ts) | §9.2, G9 | Resolved metadata, with the winning layer named |
| [`GET|POST /store/reviews`](../../apps/backend/src/api/store/reviews/route.ts) | §15.2 | Answers `202`; nothing auto-publishes |
| [`POST /store/consent`](../../apps/backend/src/api/store/consent/route.ts) | §30.3 | Appends; refuses a transactional withdrawal |
| [`POST /hooks/shiprocket`](../../apps/backend/src/api/hooks/shiprocket/route.ts) | §6.4, §27.2 | Verifies, deduplicates, enqueues — writes no lifecycle state |
| [`GET /og`](../../apps/storefront/app/og/route.tsx) | §25.3 | Renders the brand card rather than failing |

Storefront — the three discovery pages live under the `(discovery)` route group, cited here without
links because a route group's parentheses break a markdown link target and `check-references.test.ts`
reads it as a path ending at the first `(`:
`app/(discovery)/search/page.tsx`, `app/(discovery)/gift-finder/page.tsx` and
`app/(discovery)/gift-finder/s/[code]/page.tsx`. Also
[`robots.txt`](../../apps/storefront/app/robots.ts),
[`sitemap_index.xml`](../../apps/storefront/app/sitemap_index.xml/route.ts) and the
[per-segment sitemaps](../../apps/storefront/app/sitemaps/[segment]/route.ts).

Jobs: [`search-index-sync`](../../apps/backend/src/jobs/search-index-sync.ts) every five minutes and
[`search-index-reconcile`](../../apps/backend/src/jobs/search-index-reconcile.ts) nightly, both calling
[`reindex.ts`](../../apps/backend/src/lib/search/reindex.ts).

---

## 3. Decisions worth knowing

**`search_query_log` has no `customer_id`, and will not get one.** On a personalisation store the
search box receives people's names — the recipient whose name goes on the teddy — and §30.3 notes
that this data frequently concerns children. The row carries a **salted session hash**, which exists
for exactly one purpose: telling "one visitor searching forty times" apart from "forty visitors".
That distinction is the whole analytical value of knowing anything about the searcher, and it is
available without knowing who they are. The salt is a secret; unsalted, a short identifier is
reversible by brute force and the table becomes joinable back to sessions.

**The synonym dictionary lives in the domain package, not in Meilisearch's settings.** A synonym
configured only in the index works right up until the index is unavailable — which is precisely when
search quality matters most. `expandTerms` gives the Postgres fallback the same "soft toy → teddy"
behaviour by hand, so §14's *"reduced quality, never an error page"* means reduced ranking rather
than a different product.

**Only a stock change that crosses zero reindexes.** The index stores a boolean, so `requiresReindex`
returns `none` for the forty units sold on a festive morning and `upsert` for the one that empties
the shelf. Without that line, a festive week's thousands of stock movements are thousands of index
writes, and the indexer becomes the reason the database is slow on the day it can least afford it.

**The nightly reconcile is the only pass that deletes.** An incremental pass sees a product
unpublished inside its window and removes it correctly; it cannot see one unpublished during an
outage, and it must not try — a partial pass that deleted everything it did not see would empty the
index on every run. The failure this closes is specific: a festive drop prepared eight weeks ahead
(§11.2) is unpublished after the campaign, the delete is missed, and the product stays searchable —
the same catalogue leak the PDP's 404-not-403 rule exists to prevent, arriving through another door.

**The gift finder filters on what it was told and *says* what it gave up.** Every answer still in the
brief is a hard filter; when that cannot fill six, constraints are dropped in a stated order — mood,
then recipient, then the budget by exactly one band — and every drop arrives in the response as copy
the page prints. Occasion is never relaxed. The alternative, scoring everything and filtering
nothing, produces the recommendation screen everybody distrusts: four questions asked, six products
shown, two of which plainly ignore an answer, with no indication which ones or why.

**The shortlist code is derived from the answers, so a shared link needs no row.**
`/gift-finder/s/birthday-sibling-under-1000-warm` decodes without a database read, caches at the
edge, survives a retention purge, and carries **no customer, no session and no timestamp**. A gift
shortlist is shared inside a family; a link that leaks who was shopping, or when, is a privacy
problem invented for no benefit. The page redirects into the canonical finder URL rather than
rendering a second copy of the results view — two renderers for one thing drift, and the drift is
invisible because each page looks fine alone.

**G9 resolves to CMS override → entity field → derived → template default, and reports which layer
won.** The order follows §27.1's own word — *override* — and the two properties that make a
four-layer stack safe for two editors are that an override must be **non-empty to count** (a field
somebody opened and closed cannot blank a product's title) and that `title_source` comes back with
the value. G9's real cost is not that the wrong layer wins; it is that nobody can tell which one did,
so the fix is applied in the wrong field and appears to do nothing.

**Nothing about a review auto-publishes, and the photograph is a second decision.** A store with
forty reviews cannot absorb one bad actor, and §15.2's trust set is worth more than the hours saved.
The automated pass **flags** and never rejects (§30.4), checking shape — contact details, links,
markup, text too short to carry information — with deliberately no word list: a word list rejects
"this candle is bloody lovely" and passes a fluent, polite, entirely fabricated review. Separately,
§30.3 makes customer photographs a distinct permission, so `displayablePhotos` returns nothing
without both approvals.

**A star average is withheld below five reviews.** A product with one five-star review renders as
★★★★★ 5.0 beside a product with forty averaging 4.6, and the first looks better. Printing that is a
statement about how carefully the shop presents numbers, made on the page where §15.2 is trying to
establish the opposite. The count and the reviews are still shown.
[`gift-finder-parity.test.ts`](../../packages/reviews/src/gift-finder-parity.test.ts) fails if this
threshold and the finder's rating boost drift apart — otherwise a shortlist cites a rating the PDP
declines to print, which reads as a broken shop.

**D15 is implemented as a disabled row, not a deleted concept.** D15's own warning is that the
expensive mistake would be *"letting the notification layer harden around a single channel in the
meantime"*. So `Channel` still has two members, `notification_log` still has a channel column, and
`CHANNEL_REGISTRY` carries the ruling, the reversal path and the calendar cost on the disabled one.
Reinstating WhatsApp is `enabled: true` plus an adapter. Per D15 all three §30.3 consents are kept
including `whatsapp_marketing` — the column is free today and a migration later is not.

**Cap exemption is a per-template decision, not a class rule.** A review invite is transactional and
entirely skippable; a proof chase is transactional and load-bearing. Deriving the exemption from the
message class would quietly exempt the first, and §23.2's cap would then never apply to anything
that mattered.

**A hard bounce outranks even the proof email — and escalates.** With WhatsApp deferred, email is the
only automated attempt, and roadmap **R14** names a spam-foldered proof as a silent failure that ends
in a C1 cancel-and-refund the customer never saw coming. `decideDispatch` returns `escalate: true` so
a person telephones them instead.

**The courier's promised-date miss is a row, not a log line.** `chooseRate` will not save ₹18 by
booking a courier that arrives a day after the date §12.2 showed the customer; when nothing can make
it, the fastest is booked, `promise_compromised` is set with a `shortfall_days`, and §36.1's
exception queue selects on it. §16.1 calls deadline risk the top conversion barrier on a gifting
site — a promise quietly missed at booking time is that barrier proven right.

**Tracking is monotonic, and an unknown status code is not a state.** Webhooks arrive out of order
and replay is normal (§27.2), so a replayed `in_transit` must never un-deliver a delivered shipment —
D4 makes `lifecycle_state` the operational truth, so that would re-open a closed order. A code this
build does not know returns `null` and the shipment keeps what it had, rather than a `default:` arm
mapping a new provider code onto `in_transit`.

**Shiprocket authenticates more weakly than Razorpay, and the design accounts for it.** Razorpay
signs the body; Shiprocket sends a static shared token, which proves the caller knows the token and
says nothing about the payload. Deduplication therefore stops being an efficiency measure and becomes
the second half of the defence — so `webhookIdempotencyKey` **refuses** a payload with no derivable
event identity rather than falling back to a body hash, which would accept a replay as new and reject
two genuine updates as duplicates.

**§9.2's five legal policies stay in-repo, and a CMS-backed route was deleted to keep it that way.**
[`lib/content/policies.ts`](../../apps/storefront/lib/content/policies.ts) argues it: the set is fixed,
a test asserts which five exist, and *these URLs are quoted* — the footer links them, Razorpay's
onboarding asks for them, a customer pastes them into a dispute. A `/policies/{slug}` route was
written during this work and then removed rather than left as a second implementation of the same
pages. `content_document` serves editorial content; its storefront consumer arrives with the journal
and occasion pages in Phase 2.

---

## 4. What is deliberately not done

**The Shiprocket outbound client.** `chooseRate`, `billableWeightGrams` and the status map are built
and tested; nothing calls Shiprocket's rate, label or pickup endpoints. The decisions are the part
that is expensive to get wrong and cheap to test without an account; the HTTP is neither. It lands
with the E7/E8 order screens that would consume a label.

**The React Email bodies.** The catalogue in `@tmm/messaging` holds every message's id, subject,
class, required variables and cap exemption — everything a *policy* needs — and §12 puts the body in
a version-controlled React Email component. `send.ts` takes the rendered output as a variable, so the
bodies are additive and the policy layer does not change when they land.

**The admin screens** for redirects and review moderation. Both APIs' decisions exist
(`assertStorable`, `assertTransition`); D5 extends the engine's admin in place, and those extensions
are E8.

**The alert schedulers** for low stock and proof-queue ageing. The templates, the cap exemptions and
the dispatch path exist; what does not is the job that decides *when* to fire, which reads
`production_capacity` and the proofing queue — E5.10 and E5.5.

**Automated review-request timing**, which E10's own parenthesis defers: *"display in Phase 1;
automated request timing in Phase 2."* `inviteEligibility` decides and `review_invite.eligible_at` is
stored and indexed for a cursor; Phase 2 adds the job that walks it.

**Facet counts in the fallback.** §14's degraded path returns hits without them, `served_by` says so,
and the page hides the rail rather than rendering it empty. Joining `product_tag_assignment` per
facet inside the emergency path is how a search outage becomes a database outage.

---

## 5. What must be executed before this is ✅

1. **Apply the four migrations** to a live Postgres — `Migration20260808100000` (discovery),
   `Migration20260808110000` (content), `Migration20260808120000` (compliance) and
   `Migration20260808130000` (logistics). Confirm the `consent_record` append-only trigger refuses an
   `UPDATE` from `psql`, the way I10's ledger trigger was proven.
2. **Set the two salts.** `CONSENT_SUBJECT_SALT` is required — `POST /store/consent` answers `503`
   without it, by design. `SEARCH_SESSION_SALT` is optional and its absence over-counts sessions in
   the report.
3. **Stand up Meilisearch**, set `MEILISEARCH_HOST` and `MEILISEARCH_API_KEY`, and let
   `search-index-reconcile` run once. Confirm the settings were applied — a title match must
   outrank a description match — and that the seeded candle is returned for `q=vanilla candle` on
   its *fragrance family* rather than its name (§6.4a).
4. **Stop Meilisearch and search again.** The response must be `200` with
   `served_by: "database_fallback"`, an empty `facets` array, and hits present. This is §27.2's
   degradation rule, and it is the one behaviour that cannot be proven by a unit test.
5. **Unpublish a product, wait for the reconcile, search for it.** It must be gone from the index.
6. **Run the gift finder end to end** — three answers, a shortlist, then the shared code in a fresh
   browser. The two must show the same six products in the same order.
7. **Search for something the catalogue does not sell**, twice from two sessions, and read
   `zeroResultReport`. Two sessions, not two searches.
8. **Post a review with and without an invite token**, and confirm the first is `verified_purchase`
   and the second is not — and that neither is visible until moderated.
9. **Send one real email** through Resend on a warmed sending domain, and confirm SPF, DKIM and DMARC
   all pass. R14 makes this launch-critical rather than hygiene.
10. **Replay a Shiprocket webhook** — the same payload twice — and confirm the second returns the
    first's response and writes no second `shipment_tracking_event`. Then send an out-of-order
    `in_transit` after a `delivered` and confirm the shipment does not move.
11. **Fetch `/robots.txt` from a preview deployment** and confirm it disallows everything. A
    crawlable staging build is a duplicate catalogue indexed under a hostname whose canonicals point
    elsewhere.

---

## 6. What was verified

Everything below was run on this working tree.

| Check | Command | Result |
|---|---|---|
| The six new packages | `node --test --experimental-strip-types 'packages/{search,gift-finder,seo,reviews,messaging,shipping}/src/*.test.ts'` | **383/383 pass** |
| Whole repository suite | `npm test` | **1736/1736 pass** |
| Package build graph | `npx tsc --build` | clean |
| Backend | `npm run typecheck --workspace @tmm/backend` | clean for every file in §9 |
| Storefront | `npm run typecheck --workspace @tmm/storefront` | clean for every file in §9 |
| Contract drift (§43.4) | `npm run contracts:check` | `✓ src/generated.ts matches openapi.yaml` |
| Environment docs (E0.11) | `node scripts/check-env-example.mjs` | every variable this work reads is documented |
| Citations | `node --test --experimental-strip-types 'scripts/*.test.ts'` | **13/13 pass** |

Three defects were found by the tests rather than by review, and each is recorded because each was
invisible in the code:

1. **`requiresReindex` emitted a `delete` on every save of an unpublished product.** A draft being
   edited was never in the index, so the correct answer is `none` — the version that shipped would
   have filled the indexer queue with no-ops during exactly the week a festive drop is prepared.
2. **Query normalisation folded `TEDDY\tBEAR` to `teddybear`.** A tab is a control character *and* a
   word separator, and stripping invisibles before collapsing whitespace deleted it. The row then
   grouped with nothing, which defeats the one property §28.4's report depends on.
3. **The gift finder's relaxation ladder was dead code.** Mood and recipient were scored but not
   filtered, so there was never anything to relax. Filtering on the brief and scoring against the
   *original* answers is what makes both the ladder and the "because…" line on each card real.

---

## 7. Unrelated failures, named

The repository was being worked on concurrently (E5/E7/E8, Sprints 3–4). Three failures exist in the
tree and none is in a file this work authored:

| Failure | Where | Evidence it is unrelated |
|---|---|---|
| `expect(…)` resolves to `never` | `apps/backend/src/lib/__tests__/rate-limit.unit.spec.ts` lines 66–70 | Pre-existing lines inside the `counting` suite; the two assertions this work added are lower in the file and typecheck |
| `exactOptionalPropertyTypes` violations | `apps/storefront/lib/studio/studio-view.test.ts` ×4 | The studio is E4; nothing in these epics imports it |
| `build:cjs` fails | `@tmm/payments`, `@tmm/tax-invoice` | Their `build:cjs` script contains a literal newline in its inline `node -e`; the six packages here use the same one-line form and build |

The last one blocks `npm run build:packages` as a whole, which is why `npm run typecheck:apps` cannot
be run green end to end today. Each workspace was typechecked individually instead, and both are
clean for the files listed in §9.

---

## 8. Open questions this did not close

**OQ15 is now load-bearing for two subsystems.** It deferred moving outbox dispatch to the worker
tier until throughput justified a second process. The index sync jobs are in the backend for exactly
that reason and the registry now says so. When either moves, they should move together — the
alternative is a worker tier that holds Meilisearch credentials but not database ones, or the
reverse.

**The frequency cap's ceiling is chosen, not derived.** §23.2 gives an example — *"three triggers in
a week send one message, not three"* — and no number. Two per seven days is the smallest value that
honours the example without inventing a stricter rule than the document states, and it is stated
beside the constant rather than buried. It wants a real week of traffic behind it.

**Nothing yet writes `content_document`.** The table, the endpoint and the resolved-metadata contract
exist; the admin form does not, and §9.2's policies deliberately live in the repository instead. The
first real writer will be the journal, in Phase 2.

---

## 9. Files

```
packages/search/                    §13.1, §14, §28.4, G8 — 95 tests
packages/gift-finder/               §13.2 — 57 tests
packages/seo/                       §24, §25.1–§25.3, G9 — 56 tests
packages/reviews/                   §15.2, §16, §30.3 — 46 tests
packages/messaging/                 §23.1, §23.2, §30.3, D15 — 86 tests
packages/shipping/                  §26.4, §27.2, §36.1 — 43 tests

apps/backend/src/modules/discovery/            search_query_log, gift_finder_shortlist
apps/backend/src/modules/content/              content_document, redirect, review, review_invite
apps/backend/src/modules/logistics/            shipment, shipment_tracking_event
apps/backend/src/modules/compliance/models/consent-record.ts
apps/backend/src/modules/compliance/models/notification-log.ts
apps/backend/src/modules/compliance/migrations/Migration20260808120000.ts

apps/backend/src/api/store/search/route.ts
apps/backend/src/api/store/gift-finder/route.ts
apps/backend/src/api/store/content/[slug]/route.ts
apps/backend/src/api/store/reviews/route.ts
apps/backend/src/api/store/consent/route.ts
apps/backend/src/api/hooks/shiprocket/route.ts

apps/backend/src/lib/search/meilisearch.ts     the adapter, `fetch` rather than a client (D7)
apps/backend/src/lib/search/fallback.ts        §14's degraded path
apps/backend/src/lib/search/reindex.ts         G8's projection
apps/backend/src/lib/gift-finder-candidates.ts
apps/backend/src/lib/messaging/send.ts         the §23.2 send path
apps/backend/src/jobs/search-index-sync.ts
apps/backend/src/jobs/search-index-reconcile.ts

apps/storefront/app/(discovery)/search/page.tsx
apps/storefront/app/(discovery)/gift-finder/page.tsx
apps/storefront/app/(discovery)/gift-finder/s/[code]/page.tsx
apps/storefront/app/robots.ts
apps/storefront/app/sitemap_index.xml/route.ts
apps/storefront/app/sitemaps/[segment]/route.ts
apps/storefront/app/og/route.tsx
apps/storefront/lib/discovery/client.ts

changed:
  packages/contracts/openapi.yaml              +7 paths, +4 schemas, +4 tags
  packages/contracts/src/generated.ts          regenerated
  apps/backend/medusa-config.ts                three modules registered
  apps/backend/src/lib/rate-limit.ts           five rules, with the writing/analytics distinction
  apps/backend/src/lib/__tests__/rate-limit.unit.spec.ts
  apps/backend/src/modules/compliance/service.ts, index.ts
  apps/workers/src/processors/registry.ts      G8 stubs now point at their owner
  apps/backend/.env.example, apps/storefront/.env.example
  tsconfig.json, package.json, README.md, IMPLEMENTATION_ROADMAP.md
```

---

## Correction — the segmented sitemap, 2026-08-08

Three defects in `app/sitemaps/[segment]/route.ts`, found when E3's work repaired the local
install and `next build` could run for the first time. They are recorded here rather than silently
fixed because the second and third are the more instructive pair.

**It broke the build for the whole repository.** The handler declared
`context: { params: Promise<{ segment: string }> }`. Next only treats a directory as a dynamic
segment when its *entire* name is `[param]`; `sitemap-` + `[segment]` + `.xml` is a literal folder
name, so `params` is `{}` and the route-type validator refused it. The file compiled and failed type
checking — which is exactly why review missed it, and why a build that cannot run is a gate that
cannot fail. The segment is now read from the request path, which keeps the URL shape §25.1 asks
for.

**The `pages` segment listed five URLs that 404.** It emitted `/policies/privacy`,
`/policies/terms`, `/policies/refunds-and-cancellations`, `/policies/shipping` and
`/policies/contact`. E3 publishes the policies at the top level — `/privacy`, `/terms`, `/refunds`,
`/shipping`, `/personalisation-policy` — because §9.2 and the footer put them there. This file's own
header states the cost of getting that wrong: *"a sitemap listing a page that 404s is worse than one
that omits it, because it teaches Google the file is unreliable."* The list is now derived from
`POLICIES` in `lib/content/policies.ts`, so a sixth policy appears by existing rather than by
somebody remembering.

**The `products` segment silently returned nothing.** It fetched `?per_page=60` and read
`product.handle`. `GET /store/listing` takes `page_size` and returns `slug`. Both guesses are
plausible and neither is the contract, so the segment rendered as a valid, empty, well-formed
sitemap — the failure mode this whole file was written to avoid, arrived at from the other
direction.

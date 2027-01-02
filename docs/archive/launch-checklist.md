# §32.1 — The pre-launch checklist

**This gate is not complete, and every evidence cell below is still empty.**

**Re-checked 2026-08-08.** Four rows used to be blocked on software that did not exist. It exists
now — checkout, the studio, proofing, sitemaps, redirects and the policy pages all landed — so those
rows are struck through and rewritten rather than deleted, because *"blocked because it is not
built"* and *"blocked because it has never been run"* are different problems with different fixes,
and quietly replacing one with the other hides the fact that the project moved. The gate is no
closer to passing: not one item has evidence, and evidence is the only thing that moves a row here.

§32.1 lists eight items. Not one of them is code that can be written and merged; every one is
evidence that something was *done* — a real payment taken and refunded, a message read on a phone,
a restore timed with a stopwatch, a physical parcel shipped. That is why the checklist lives in the
repository as a table with empty evidence cells rather than in someone's head as a list of
intentions.

## How to use this file

An item moves to ✅ when the **evidence** column names something a second person could go and look
at — a PR number, an order number, a dated file, a screenshot in the shared drive. "Tested" is not
evidence. "Order TMM-1043, refunded 2026-11-04, Razorpay ref pay_xxxx" is.

Nothing here is signed off by the person who did the work alone. Each row has an **owner** who
performs it and a **verifier** who confirms it, and they are different people. That rule is worth
more than the rest of this document: the whole failure mode §32.1 guards against is a launch where
everything was checked by whoever was most confident it already worked.

**Status key:** ✅ done and evidenced · ◐ partly done · ⬜ not started · ⛔ blocked on something
that does not exist yet

---

## The eight items

### 1. Full purchase path tested with real money in production, including a real refund, for every payment method

| | |
|---|---|
| **Status** | ⛔ Blocked |
| **Blocked on** | ~~E7 — there is no cart, no checkout and no payment integration.~~ **The blocker changed shape on 2026-08-08:** E7 landed, so the cart, the single-page checkout, COD rules, the idempotent webhook and the GST invoice all exist as code. What does not exist is a Razorpay sandbox call, an applied migration, or a paisa moving. See §5 of [the E7 record](e7-cart-checkout-payments.md) for the thirteen items. |
| **Owner** | Engineering |
| **Verifier** | Owner |
| **Method** | One real order per method — UPI intent, UPI QR, card, net banking, wallet, COD — placed on the production site with the team's own money, then refunded in full through the admin. Refunds are role-restricted and amount-capped (§30.2), so this also exercises the permission path, not just the payment path. |
| **Evidence** | *(order numbers, payment references, refund references, dates)* |

**Why "real money in production" and not the sandbox.** Sandbox credentials succeed against a
sandbox. The things that only break in production are the ones that matter: live keys in the wrong
environment group, a webhook signature secret that differs between environments, a settlement
account that is not activated, COD availability rules that read a pincode service that is only
provisioned live. Every one of those passes every test in [`§32`'s eight
layers](../architecture/TECHNICAL_ARCHITECTURE.md) and fails on the first customer.

**COD is a payment method for this row.** §26 treats it as one, its rules are conditional
(serviceability, order value, personalisation), and "refund" for a COD order means something
different — which is exactly why it needs walking rather than assuming.

---

### 2. Every transactional message (order, proof, shipped, delivered) reviewed on a phone for content, timing, and links

| | |
|---|---|
| **Status** | ⛔ Blocked |
| **Blocked on** | E11 — transactional email and WhatsApp, Sprint 5. |
| **Owner** | Owner |
| **Verifier** | Engineering |
| **Method** | Trigger each message from a real order and read it on an actual phone — not in a desktop email client, and not in the template preview. Check: the subject line as truncated by the phone's list view, the sender name, every link resolving to https on the production domain, the order number matching, and the timing relative to the event. |
| **Evidence** | *(screenshots per message, per channel, dated)* |

**On a phone, specifically.** §19 makes mobile the default and this is where it bites: a
transactional email that reads correctly at 1200px can arrive with the order number below the fold
of the preview pane, and a WhatsApp template that looks fine in the BSP console can wrap its
tracking link across two lines. Both are only visible on the device.

**The one to check hardest is the proof message.** It is the only message in the set that asks the
customer to *do* something, and [ADR 0002](../adr/0002-proof-non-response.md) records what the system
does when they do not. A proof email whose approval link is wrong does not degrade the experience —
it stalls the order in `awaiting_proof` until someone notices.

---

### 3. Every policy page written, reviewed, and linked from checkout

| | |
|---|---|
| **Status** | ⛔ Blocked |
| **Blocked on** | ~~E10 for the pages, E7 for the links.~~ **Both landed.** E3 published five policy pages — shipping, cancellations and refunds, privacy, terms, personalisation — each with stable section anchors, and DECISIONS.md **C7**'s cancellation ruling appears in the published text with a test asserting it stays there. E7's payment step links to `/refunds`. What remains is the half a repository cannot do: **a person reading them and a lawyer reviewing them.** The copy is this codebase's drafting, not counsel's. |
| **Owner** | Owner |
| **Verifier** | Engineering |
| **Method** | Shipping, returns and refunds, cancellation, privacy, terms, and the personalisation-specific policy on what can and cannot be remade. Each written, each reachable from the checkout page, each rendering with the same URL a customer would be sent in a dispute. |
| **Evidence** | *(URLs, review date, reviewer)* |

**The personalisation policy is the one that is easy to leave until last and the one that decides
disputes.** A personalised item cannot be resold, so the returns position on it differs from the
rest of the catalogue — and the customer's expectation is set by whatever they read before paying,
not by what the policy says afterwards. §6.1's honesty principle applies to the policy pages as
much as to the product copy.

---

### 4. Search Console and analytics verified and receiving data

| | |
|---|---|
| **Status** | ⬜ Not started |
| **Blocked on** | Nothing structural — but GA4 and Clarity are `enabled: false` in [the CSP third-party registry](../../apps/storefront/lib/security/csp.ts) because no analytics layer is built. Turning them on is the first half of this row. |
| **Owner** | Engineering |
| **Verifier** | Owner |
| **Method** | Property verified on the production domain; sitemap submitted and read without errors; a test purchase appearing as a server-side `purchase` event with the correct value and currency (§34.2). |
| **Evidence** | *(property IDs, sitemap submission date, screenshot of the first real purchase event)* |

**"Receiving data" means the purchase event specifically.** Pageviews arrive the moment the tag is
installed and prove almost nothing. §34.2 makes purchases server-side truth precisely because the
browser-side event is the one that silently stops — an ad blocker, a consent decline, a redirect on
the confirmation page — and a revenue number that is quietly 30% low is worse than no number,
because decisions get made on it.

**Money in analytics follows §43.4's rule like everywhere else:** integer minor units, explicit
currency, never a float.

---

### 5. Redirects in place for any existing URLs; sitemap submitted; robots.txt correct

| | |
|---|---|
| **Status** | ⛔ Blocked |
| **Blocked on** | ~~E10 — segmented sitemaps, robots.txt and admin-managed redirects.~~ **All three landed.** E9 built `sitemap_index.xml` with per-segment children and a `robots.txt` that blocks everything on a non-production origin; E3 built the `redirect` table, its CHECK constraints, the store endpoint and the middleware that applies it. None has been run: the migration has not touched Postgres, no redirect has been followed, and nothing has been submitted to Search Console. **The pre-existing-URL half is still genuinely open** — it needs the owner's list of URLs already published anywhere, which no code can discover. |
| **Owner** | Engineering |
| **Verifier** | Owner |
| **Method** | Every URL that exists on the current site resolves — 200 or 301, never 404. `robots.txt` allows the catalogue and disallows the admin, the cart and any signed URL. Sitemap segmented per §25.1 and submitted. |
| **Evidence** | *(redirect map, crawl of the old URL list showing no 404, submission date)* |

**§9.3 calls URLs "permanent contracts with Google", and this is the row where that gets paid.**
The storefront already enforces the hard part in code — a product URL never contains its category,
so re-categorising a product cannot break an inbound link, asserted in
[`routes.test.ts`](../../apps/storefront/lib/url/routes.test.ts). What this row covers is the
*existing* site's URLs, which no test can know about.

---

### 6. Admin roles configured, two-factor enforced, and the owner trained on the three core screens

| | |
|---|---|
| **Status** | ◐ Partly done |
| **Done** | §8's capability matrix is in code and cross-checked against the lifecycle state machine — see [`packages/rbac/`](../../packages/rbac/). A transition that hands a role a new event fails the test suite. |
| **Outstanding** | Roles assigned to real accounts; 2FA enforced in the identity provider; owner training. All three are configuration and people, not code. |
| **Owner** | Owner |
| **Verifier** | Engineering |
| **Method** | Every admin account mapped to the least-privileged role that lets them work ([`LEAST_PRIVILEGED_ROLE`](../../packages/rbac/src/roles.ts) is the default for a reason); 2FA enforced rather than available; the owner independently completes one proof approval, one refund and one stock correction with nobody else touching the keyboard. |
| **Evidence** | *(account/role list, 2FA policy screenshot, date of the unaided run-through)* |

**"Trained" means unaided.** The three core screens are orders, the proofing queue and inventory
alerts (D-decision in [DECISIONS.md](../architecture/DECISIONS.md)). Watching someone demonstrate a screen and
being able to operate it at 9pm with a customer waiting are different states, and only the second
one is a launch gate. Phase 1's exit criteria say "owner operates admin unaided" — this is where
that is established, not assumed.

---

### 7. Backup restore tested; rollback tested; monitoring alerts firing to a phone somebody actually carries

| | |
|---|---|
| **Status** | ◐ Runbooks written, drills not run |
| **Done** | The five §31.4 runbooks exist and are written in advance rather than during an incident — see [`docs/runbooks/`](../runbooks/). The restore drill has a written, timed procedure with a pass condition. |
| **Outstanding** | Running them. A restore drill needs a provisioned Neon project and a scratch environment; neither exists. |
| **Owner** | Engineering |
| **Verifier** | Owner |
| **Method** | [The restore drill](../runbooks/database-restore.md), timed end to end against RTO < 4h and RPO < 1h. [Rollback](../runbooks/bad-deployment.md) exercised by deliberately deploying a known-bad build and reverting it. Alerts proven by triggering each one and confirming it reaches a phone — not a dashboard, not an inbox nobody reads. |
| **Evidence** | **[`evidence/restore-drill.md`](../evidence/restore-drill.md)** — the log, with rows for the drill, the rollback and each alert. Empty. |

**The drill's go/no-go step is no longer prose.** §3.3's ledger reconciliation is
[`reconcile-stock.ts`](../../apps/backend/src/scripts/reconcile-stock.ts), read-only and non-zero on
divergence. Writing it corrected the runbook: the identity is `ledger == stocked − reserved`, not
`ledger == stocked`, because OQ18 ledgers a reservation immediately as `sale`. A person running the
old wording by hand would have compared the wrong two numbers.

**§31.4: "An untested backup is an assumption, not a backup."** [ADR
0003](../adr/0003-hosting-platform.md) commits to Neon PITR for RPO < 1h, and that commitment is
currently an unverified property of a vendor's marketing page. The drill is what converts it into a
measured number, and the number is allowed to be disappointing — that is the point of measuring it
before launch rather than during an incident.

**"A phone somebody actually carries" is quoted from §31.4 and is the strictest word in the row.**
§34.4's note that "nobody watches a dashboard at 11pm" is the same observation. An alert that fires
into a Slack channel at 2am has not fired.

---

### 8. A real personalised order placed, proofed, produced, and shipped end to end before the store opens to the public

| | |
|---|---|
| **Status** | ⛔ Blocked |
| **Blocked on** | ~~Everything.~~ **Almost every piece of software this needs now exists** — E4's studio, E5's proofing queue and approval loop, E7's checkout, E8's admin screens, E11's shipping and messaging. Three things still stand in the way. **(a) The artefact generator does not run** (`OQ44`): the *rules* for `print_raster` and `print_vector` are written and tested, but `apps/workers` has no data layer and no rasteriser, so the "produced from the generated print artefact" step below has nothing to generate one. An embroidered line *can* complete, because D3 makes that file a human upload and `POST /admin/digitising-tasks/:id` accepts it — so **the first end-to-end order should be a teddy**, which is a genuinely useful thing to know before booking a workshop day. **(b) Nothing has been run against a real environment.** **(c) The four things that were never software**: a physical workshop, a real courier pickup, a real recipient, and the photography E2's publish gate refuses to go live without. **This row is the whole project's acceptance test, and it is the last one to move.** |
| **Owner** | Owner and Studio |
| **Verifier** | Engineering |
| **Method** | A member of the team orders a personalised item as a customer, at full price, through the public site. It is proofed through the real proofing queue, approved through the real approval link, produced from the real production artefact, packed, picked up by the real courier, and delivered to a real address. Nothing is done by hand at any step and no step is skipped because "we know it works". **Read "the real production artefact" precisely**: for an embroidered line that is a stitch file uploaded and accepted through `digitising_task`, which is D3's ruling and not a shortcut; for a printed line it is a rendered file, and that renderer does not exist yet (see *Blocked on*). |
| **Evidence** | *(order number, proof approval timestamp, print artefact filename, AWB number, delivery date, photograph of the received item)* |

**This is the single most important row in the document, and it is last because it can only be done
last.** §32's own note says the test that matters most is print-output verification: *"A design that
looks perfect in the browser and prints 4mm off-centre, or renders a name in a font the embroidery
machine cannot reproduce, produces a remake, a refund, and an unhappy customer holding a birthday
gift that arrived wrong."*

Every other row on this list can be satisfied by a system that produces a beautiful, wrong parcel.
This is the only one that opens the box.

**It is also not a substitute for §32's per-template rule.** §32 requires a physical sample from
*every* template before that template is sold; this row requires one complete round trip before the
*store* opens. Passing this one does not discharge the other, and the engineering-side gate is
already written into the definition of done: *"for anything touching personalisation, a physical
sample produced from the template"*.

---

## What is not on §32.1 but gates launch anyway

§32.1 is the business's checklist. E12 adds four engineering gates that must also be green, and
they are tracked here so there is one launch document rather than two.

| Gate | §  | Status |
|---|---|---|
| Performance budgets met on all five page types | §29.2 | ⛔ Two of five gated. studio and checkout have no route; category has one but needs a seeded backend a CI runner does not have. [`page-budgets.mjs`](../../scripts/page-budgets.mjs) records which is which — "not built" and "built but not measurable" are different gaps and only one is closed by writing a page. |
| WCAG 2.2 AA on the purchase path — axe, keyboard, screen reader | §33.3 | ⛔ The purchase path is missing its studio and checkout. The [manual pass procedure](accessibility-pass.md) is written and states which WCAG 2.2 criteria axe cannot see; the automated half runs on what renders. **A partial keyboard pass is runnable today** on home and PDP — and it covers 2.4.11, the criterion most likely to fail here. Log: [`evidence/wcag-pass-log.md`](../evidence/wcag-pass-log.md). |
| CSP enforced, not report-only | §30.1 | ✅ Enforced. [`csp.ts`](../../apps/storefront/lib/security/csp.ts), asserted by [`csp.test.ts`](../../apps/storefront/lib/security/csp.test.ts). **One outstanding step:** a report-only soak on staging before the first real customer — see below. |
| Third-party penetration test, payment/upload/admin surfaces | §32 | ⛔ Not scheduled. Vendor engagement, lead time measured in weeks. **This has a calendar dependency outside the team and should be booked before the surfaces it tests are finished.** |
| Load test at 3× expected peak | §31.4 | ◐ [The k6 scenario](../../load-tests/README.md) is written and its peak assumption is documented. **One of its two blockers cleared on 2026-08-08** — E7's checkout landed, so only the staging environment remains. Its stock-invariant pass condition is now a command rather than a pointer to prose. Log: [`evidence/load-run.md`](../evidence/load-run.md). |

### The CSP's one remaining step

The policy is enforced today, which is the correct default and what E12 asks for. But it has never
met a production build of a page with a payment iframe on it, because no such page exists.

Before the first real customer, and *after* E7 lands: deploy to staging with the policy duplicated
onto `Content-Security-Policy-Report-Only`, run the full purchase path, and read
[`/api/csp-report`](../../apps/storefront/app/api/csp-report/route.ts)'s output. A violation there is a
directive to fix in the registry with a reviewed diff. A violation discovered in production is a
customer who could not pay.

This is a soak *in addition to* enforcement, never instead of it. The failure mode this ordering
avoids is the common one: ship report-only, plan to enforce later, and never flip it.

---

## Owner-side calendar dependencies

Three things on this list cannot be compressed by working harder, and all three should be started
before the code that needs them is finished. Items 1 and 2 are tracked, with the two purchases that
sit outside this checklist, in [`owner-track.md`](owner-track.md); **item 3 is not on that page and
is not an oversight** — it is a credential and a DNS record rather than something the owner books or
writes, so it is tracked as **P2.5** in [`procurement.md`](procurement.md) with the four other vendor
items it sits beside:

1. **The penetration test** — a vendor with a booking lead time, scoping, and a remediation window
   after the report. Booking it late means launching on an untested surface or launching late.
2. **Photography and brand copy** — already the roadmap's remaining external chains, and gates on
   E2's publish rule and E10 respectively.
3. **Email domain warm-up, SPF/DKIM/DMARC** — days, and item 2 above depends on messages actually
   arriving in an inbox rather than a spam folder.

---

*Referenced by [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) E12. Update the status
column in the same PR as the work, never afterwards.*

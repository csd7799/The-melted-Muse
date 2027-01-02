# E4 — the personalisation studio

**Status: ◐ CODE LANDED, GOAL NOT DEMONSTRATED.** §14.4's eight steps are implemented as a machine
that cannot run them out of order, the studio renders a name on a real photograph, and a design is
frozen onto its order line at the moment the price is agreed. **The pipeline cannot execute** — all
four of its edges are unbound ports. Three of them wait on an approval nobody has given: no malware
scanner, no image processor, no moderation vendor. The fourth waits only on code — minio stands in
for the object store locally and Cloudflare R2 is the named production provider, so storage is an
adapter to write rather than a decision to take ([`procurement.md`](procurement.md)). Nothing has been run: no migration applied, no HTTP
request served, no browser has opened the studio. §7.1's rule is that an epic is done when its goal
demonstrably holds; §6 below lists what must be executed, and §5 lists what is deliberately absent.

**Roadmap tasks:** `IMPLEMENTATION_ROADMAP.md` E4.3–E4.10 —
*"E4.3 Upload pipeline, all eight steps of §14.4 … E4.4 **Automated pre-moderation** ahead of human
review (I5) … E4.5 Live preview composited over a real product photograph — **mobile-first** …
E4.7 Design persistence, cart attachment, **snapshot-on-order immutability** (§14.3) … E4.8
Accessibility per §33.2 … E4.9 Code-split so the studio never enters the PDP bundle (§29.2) …
E4.10 Analytics events."*
**Gaps:** G2 (cart↔design contract) · G11 (*"Malware scanner not chosen"*) · G4 (font licences)
**Improvements / decisions:** I3 (one engine, both sides) · I5 / C3 (pre-moderation) · C2 (15 MB)
**Sprints:** S2–S5, Track B — §41.1's *"most likely source of overrun in this project"*.

E4.1, E4.2 and E4.6 predate this work: the four tables, the constraint engine and `priceDesign` all
landed in Sprint 1.

---

## 1. What was actually missing

Not "the pipeline was unbuilt". Four specific things were wrong, and three of them were bugs in code
that read as finished.

**§14.4's ordering existed only as prose.** `decideUpload`, `sniffMimeType` and `storageKeyFor` were
all implemented and tested. Nothing sequenced them. The comment in `uploads/sign/route.ts` described
step 2's second half — *"the enforcement half happens after the bytes land"* — and there was no code
anywhere that ran it.

**The signed storage key was computed and thrown away.**

```ts
const [asset] = await personalisation.createDesignAssets([{ original_url: '', … }])
const key = storageKeyFor({ assetId: asset.id, … })
const signed = await signer.sign({ key, … })
```

`original_url` stayed `''`. The key is built from the row's id, so it cannot be known before the
insert — and it was never written after it. Nothing in the system could find the object a URL had
been signed for: not the seven remaining steps, not the retention sweep, not the question *"we
handed out a signature — did anything arrive?"*

**`storageKeyFor` produced `quarantine/<id>.undefined` for HEIC.** The extension map was a partial
object literal covering JPEG, PNG and WEBP. When OQ21 was ruled and HEIC joined
`ACCEPTED_MIME_TYPES`, the lookup returned `undefined` — silently, for the format the iPhone camera
defaults to.

**The link from an order to its artwork did not exist.** `design_id` lived on the *cart* line's
metadata (§5.1, G2) and `createOrderWorkflow` was called with title, quantity and price alone. The
association was dropped at exactly the moment it started to matter. Two consequences, both silent:

| | |
|---|---|
| `proof.order_line_item_id` had nothing to resolve | `takeSnapshot` in `@tmm/proofing` is fully built and tested and **nothing in the repository called it** |
| No design ever reached `ordered` | `design_frozen_once_ordered` has been in the schema since E4.1 and could never fire — §14.3's freeze was inert, and an ordered design stayed visible to the §30.3 purge and addable to a second cart |

And one thing was **missing from the schema rather than from the code**: §19 requires the preview to
be composited over a real product photograph, and nothing said *where on that photograph the print
appears*. See §3.

---

## 2. Where it lives now

### The rules, pure

| File | § | What it decides |
|---|---|---|
| [`pipeline.ts`](../../packages/personalisation-core/src/pipeline.ts) | §14.4, §10 | The eight steps, as an ordered machine with one fact per step |
| [`moderation.ts`](../../packages/personalisation-core/src/moderation.ts) | I5, C3, §30.3 | Scores → `passed` / `flagged` / `rejected`, and the one escalation |
| [`preview-geometry.ts`](../../packages/personalisation-core/src/preview-geometry.ts) | §19, §14.3 | Area-within-print × print-on-photograph → a box in percentages |

### The edges, unbound

[`lib/asset-pipeline/ports.ts`](../../apps/backend/src/lib/asset-pipeline/ports.ts) declares four ports
and names, per port, the decision that has not been taken. Nothing is bound; the drainer logs one
line and does nothing. The precedent is `upload-signer.ts` and `apps/workers/src/queue`.

| Port | Waiting on |
|---|---|
| `tmm_object_store` | Nothing procurable — minio locally (E0.9), Cloudflare R2 in production. The adapter and the real `UploadSigner` are unwritten, which is the same gap `upload-signer.ts` refuses on |
| `tmm_malware_scanner` | **G11**; §3.4 suggests ClamAV, §14.4 calls the scan non-negotiable |
| `tmm_image_processor` | `sharp`, with HEIF support for HEIC — **OQ23**, patent-encumbered |
| `tmm_moderation_classifier` | **I5** — a vendor, priced per image |

### The driver and the schema

| File / table | § | |
|---|---|---|
| [`lib/asset-pipeline/run.ts`](../../apps/backend/src/lib/asset-pipeline/run.ts) | §14.4 | Performs one step, writes, repeats. Decides nothing |
| [`lib/asset-pipeline/facts.ts`](../../apps/backend/src/lib/asset-pipeline/facts.ts) | — | Row ↔ facts. The pipeline's state **is** the row |
| [`jobs/asset-pipeline.ts`](../../apps/backend/src/jobs/asset-pipeline.ts) | §2, OQ25 | The every-minute drainer |
| [`Migration20260807120000`](../../apps/backend/src/modules/personalisation/migrations/Migration20260807120000.ts) | §14.4 | Twelve columns on `design_asset`, two partial indexes, one CHECK |
| [`Migration20260808150000`](../../apps/backend/src/modules/personalisation/migrations/Migration20260808150000.ts) | §19 | The print-area placement on `personalisation_template` |
| [`lib/design-snapshot.ts`](../../apps/backend/src/lib/design-snapshot.ts) | §14.3, §28.2 | Freezes a design at checkout; reads it back for E5.2 |

### The studio

| File | § | |
|---|---|---|
| [`app/personalise/[slug]/page.tsx`](../apps/storefront/app/personalise/%5Bslug%5D/page.tsx) | E4.9, §29.2 | Its own route. This is the whole code-split mechanism |
| [`features/studio/studio.tsx`](../../apps/storefront/features/studio/studio.tsx) | §19, I3 | Preview above, controls below, `validateDesign` in the browser |
| [`features/studio/preview.tsx`](../../apps/storefront/features/studio/preview.tsx) | §19 | Positioned DOM over the photograph — **not** a canvas |
| [`features/studio/summary.ts`](../../apps/storefront/features/studio/summary.ts) | E4.8, §33.2 | The live text summary, as a pure function |
| [`features/studio/analytics.ts`](../../apps/storefront/features/studio/analytics.ts) | E4.10, §34.1 | Four events, carrying shape and never content |
| [`lib/studio/upload-client.ts`](../../apps/storefront/lib/studio/upload-client.ts) | §14.4 | Sign → PUT → report → poll |
| [`api/store/personalisation/studio/[handle]`](../apps/backend/src/api/store/personalisation/studio/%5Bhandle%5D/route.ts) | §19, I3 | One request: product, template, photograph, placement |

---

## 3. The gap in the schema, and what closed it

§28.2's `personalisation_template` carries a print specification in millimetres and a
`base_image_id`. `personalisation_area` places each area within the print, also in millimetres.
Together they say exactly what gets printed and where.

**Nothing said where on the photograph the print appears.** Those are two different coordinate
systems — one is a physical object, the other is a picture of it taken at some angle from some
distance — and no arithmetic derives one from the other. A candle's 60 × 40 mm label occupies the
middle third of one shot and the left quarter of the next. It is a fact about the shoot.

Without it the preview has three options and all three are bad: guess a position, render the artwork
beside the photograph rather than on it, or show nothing. §19 exists because the third loses the sale
and the first produces a proofing queue of surprises.

So the template gained five columns — `preview_left_pct`, `preview_top_pct`, `preview_width_pct`,
`preview_height_pct`, `preview_rotation_deg` — and
[`previewBoxFor`](../../packages/personalisation-core/src/preview-geometry.ts) composes the two systems.

**Percentages, not pixels**, because §7.3 archives the photographic masters separately and they get
re-derived; a pixel offset is silently wrong the first time somebody re-crops a shot, and wrong in a
way that looks like a rendering bug. **All four or none**, enforced by `num_nonnulls(…) IN (0, 4)` —
three-of-four is what a half-finished admin form produces, and it is the worst state available: a
null placement means "no preview", a partial one composes a box from three real numbers and one
guess and puts the customer's name confidently in the wrong place.

The arithmetic is in the pure package rather than in the component because the studio, the proof
render (§14.5) and the print artefact (E5.3) all need the same answer. A customer who approves a
proof has approved a **position**, and §14.3 requires that it keeps rendering exactly as it did.

---

## 4. Decisions worth knowing

**§14.4's ordering lives in data, not in a call stack.** The obvious implementation is eight function
calls in a row. It is wrong because these steps do not complete in one process: the scan is a ClamAV
round trip, moderation is a paid vendor call, derivative generation is CPU-bound, and each can fail
and resume hours later on a different worker after a deploy. The moment work resumes from persisted
state, *"in order"* stops being guaranteed by the code's shape and starts being guaranteed by
whoever wrote the resume logic — and the failure is silent, because a skipped scan and a passed scan
write to the same column. `nextStep` derives what is due from eight recorded facts and `recordStep`
refuses a result for any other step. There is no code path that stores a derivative for an unscanned
file because there is no way to record step 7 while step 3's fact is absent. The test suite asserts
this 8 × 7 times, from every position.

**A halt is an answer; a failure is a question asked too early.** They get different columns
(`halt_*` versus `pipeline_attempts` / `pipeline_error` / `pipeline_next_attempt_at`) and different
outcomes (a persisted terminal state versus a throw and a backoff). Sharing one column is how a
ClamAV outage tells a customer their photograph is dangerous, and how genuine malware is re-scanned
every minute forever. A scanner that cannot scan **must throw** — a port returning
`{ infected: false }` on a timeout converts an outage into a period during which §14.4 step 3 did not
happen, silently, on every upload, with no column that would later show it.

**Pre-moderation is asymmetric, and `minor_present` is not a signal.** C3 ruled that a human decides
(§30.4), so no category auto-rejects on its own score — a test asserts every `rejectAt` is `null`, so
adding one cannot arrive quietly. The single exception is sexual content *and* a child together,
below either category's own flag threshold, because looking at that material **is** the harm this
exists to prevent; it rejects without anyone opening it and raises a separate escalation obligation
that a column cannot discharge. And the product is personalised gifts: customers upload their
children constantly and are supposed to. `minor_present` has a flag threshold of `Infinity`, and
`explainVerdict` never puts it in front of a reviewer — surfacing "a child was detected" beside a
moderation alert invites exactly the misreading the whole file is arranged to prevent. An unavailable
classifier fails closed to `flagged`, never `passed`.

**The preview is positioned DOM, not a canvas.** A canvas is one opaque node: §33.2 already calls the
studio the hardest surface on the site for accessibility (risk **R10**), and a canvas hands a
screen-reader user nothing — no text, no structure, not even a selectable string. Canvas text also
needs its font loaded before it draws or it paints a fallback and never repaints, which looks like
"the preview shows the wrong font", happens only on a cold cache, and is invisible in development.
And a compositor costs text measurement and wrapping against §29.2's budget, which is risk **R8**.
The trade is real and the caption says so: this is an approximation, and §14.5's proof — rendered by
the pipeline that produces the artefact — is the guarantee.

**The photograph in the preview is the customer's own copy** (`URL.createObjectURL`). Serving the
processed derivative back would mean waiting out all eight steps before anything appears, would need
a signed-read endpoint on a bucket whose posture is "no read by anyone" until clean (§10), and would
cost a round trip for bytes the browser is already holding.

**E4.9 needed no bundler configuration.** The studio is its own route reached by a plain `<a href>`,
so `personalisation-entry.tsx` imports nothing from `features/studio/` and there is no import edge
for the code to travel along. A `dynamic()` boundary would split it today and be one careless
`import { Studio }` away from undoing it.

**The submit button is never disabled.** `Button`'s own note explains that a disabled control leaves
the tab order; the larger reason is that a disabled submit answers *"why can't I continue?"* with
silence. Pressing it and being told — in a live region, with the problem **and** the remedy per field
— is the interaction that helps.

**Analytics carry shape, never content.** `char_count` is a number; the string never leaves the
browser. §19's redaction list exists because people put private things in free-text fields, and an
analytics payload is the least controlled place in the system — it leaves our origin and is not
covered by the §30.3 purge. `_upload` reports the pipeline's halt code rather than a boolean, because
`transcode_unavailable` on a fifth of uploads is OQ23 costing sales while `content_refused` is people
renaming files, and `success: false` collapses both.

**The design snapshot is taken at checkout, not at proof generation.** §28.2 stores
`design_snapshot` on `proof` and still does. What E4.7 settles is *when the copy is made*. A proof is
rendered after payment confirms, by a queued job that is still a stub (OQ29); the window between the
money being agreed and that render running is unbounded and longest exactly when the queue is busiest
(§38.3). Taking the copy at render time reads the template *as it is then*, so an owner editing a
template inside that window changes what a paid order prints with nothing recording it. §14.3 is
about a **placed order**, so the specification is frozen at the same instant as the price — beside
`invoice_basis`, which the same route already freezes for the same reason.
[`frozenDesignOf`](../../apps/backend/src/lib/design-snapshot.ts) **throws** rather than re-deriving for
a line that names a design and carries no snapshot, because re-deriving is precisely the substitution
this prevents.

**Two halves, and neither is sufficient alone.** The trigger freezes the customer's *values*; the
snapshot copies the *specification* — geometry, fonts, DPI, colour profile — those values were
composed against. Values without their specification are not a design, and a specification whose
values can still change is not a record of anything.

**The freeze is ordered around the failure it would cause.** The snapshot is taken *before* the
order, because `freezeDesign` refuses when a design and its template have drifted, and discovering
that with nothing written and the card not charged beats discovering it in the proofing queue where
the remedy is a refund. The `attached → ordered` transition happens *after*, because the trigger is a
one-way door including for this route's own error paths — freezing first would leave a customer's
design permanently unusable after a failure that was ours. The status update does not throw: the
order exists and the customer is heading to a payment page, the snapshot is already frozen so what
prints is settled, and turning a bookkeeping failure into a 500 would abandon a paid-for order to
protect a flag. It is audited loudly instead.

---

## 5. What is deliberately not done

**The print master is written in sRGB, not the template's colour profile.** §14.4 step 7 says
"colour-converted", and at step 7 the template is not known — the asset is uploaded *before* the
design that references it exists, which is §14.4's own ordering. Inventing a profile would mean
guessing which product the customer is going to buy. The print master is full resolution, derived
from the EXIF-stripped original rather than the preview, stored separately; **E5.4** owns the
template-specific conversion — CMYK, ICC, bleed, safe margins — and runs when the template *is*
known. `PIPELINE_WORKING_PROFILE` names the choice at the call site.

**The pipeline runs in the backend, not the worker tier.** §2 puts it in `apps/workers`, which has no
database access. Recorded as **OQ25**, with the same trade and the same exit as OQ15; `advanceAsset`
takes narrow structural types rather than a `MedusaContainer`, so it relocates unchanged.

**Moderation is not a gate on add-to-cart.** C3 puts the decision with a human in the proofing queue,
and §30.3 notes these uploads are frequently of children — the category the pre-screen produces false
positives on. A `flagged` design reaches the queue with its flag attached. The existing behaviour in
`carts/[cartId]/line-items` is correct and was left alone.

**A font the design names and `font_asset` does not have is not an error.** `font_asset` is G4's
licence register, populated as licences are bought, and a template may legitimately allow a system
font. Refusing would make an unbought licence block a sale; the font list is recorded so **E5.4**
can refuse at production time, where the question is actually being asked.

**Nothing consumes the frozen snapshot yet.** `frozenDesignOf` exists and is tested; **E5.2** is the
caller, and it is blocked on OQ29. The note on
[`proof.ts`](../../apps/backend/src/modules/proofing/models/proof.ts) says so where that work will read
it.

---

## 6. What must be executed before this is ✅

1. **Approve a storage provider and write the `tmm_object_store` adapter**, plus the real
   `UploadSigner`. The signature must bind `Content-Type` **and** `Content-Length`, expire in
   `UPLOAD_URL_TTL_SECONDS`, and write into a `quarantine/` prefix that is not publicly readable.
2. **Close G11.** Provision ClamAV and bind `tmm_malware_scanner`. It must throw on failure, never
   return clean.
3. **Choose a moderation vendor (I5)** and bind `tmm_moderation_classifier`. It returns raw category
   scores and makes no decision; every threshold stays in `moderation.ts`.
4. **Approve `sharp`** and bind `tmm_image_processor`. Settle **OQ23** — the HEIF codec and the HEVC
   licensing question — or accept that HEIC uploads halt at step 7 with a customer-facing remedy.
5. **Apply the two migrations** against Postgres: `Migration20260807120000` (`design_asset`) and
   `Migration20260808150000` (the placement columns). Neither has ever been run.
6. **Measure a placement for at least one template** — the four percentages, by eye, against the
   actual shot — and set `base_image_id`. Until then the studio renders controls and no preview,
   which is honest but is not §19.
7. **Serve one upload end to end**: `POST /store/uploads/sign` → PUT → `POST …/complete` → poll
   `…/status` to `ready`, and confirm all eight facts on the row.
8. **Open the studio in a browser on a phone**, type a name, and see it on the photograph. This is
   S2's stated goal and nothing here demonstrates it.
9. **Run axe against `/personalise/[slug]`** and complete a keyboard-only pass. §33.2 names this the
   hardest surface on the site; E4.8's live summary is unit-tested but has never been heard.
10. **Place one order carrying a design** and confirm three things: the order line's metadata holds
    `design_id`, `design_snapshot` and `snapshot_hash`; the design's status is `ordered`; and a
    second `UPDATE` on that design is refused by the trigger.
11. **Regenerate the contract** once E8's dangling `$ref`s are resolved — see §8.
12. **Measure the studio route's bundle.** `/personalise/[slug]` is already mapped to §29.2's
    `studio` allowance of 300 KB in [`check-bundle-budgets.mjs`](../../scripts/check-bundle-budgets.mjs),
    paired with the `product` row so a regression leaking the editor into the PDP fails *that* budget
    instead. Nothing has been measured — the gate reads `.next` and `next build` has not completed on
    the development machine. E4.9's structural split is not the same claim as being inside the budget.

---

## 7. What was verified

```bash
npm test                                              # 1749 pass, 0 fail
npm run test:unit --workspace @tmm/backend            # 131 pass, 6 suites
node node_modules/typescript/bin/tsc --noEmit -p apps/backend/tsconfig.json
```

**110 new tests**, all passing:

| Suite | Tests | What it defends |
|---|---|---|
| [`pipeline.test.ts`](../../packages/personalisation-core/src/pipeline.test.ts) | 15 | Every step refuses every other step's result, from every position |
| [`moderation.test.ts`](../../packages/personalisation-core/src/moderation.test.ts) | 17 | Nothing auto-rejects alone; `minor_present` never flags and never reaches a reviewer |
| [`preview-geometry.test.ts`](../../packages/personalisation-core/src/preview-geometry.test.ts) | 10 | The composition, and that an overrunning area is shown rather than clamped |
| [`run.unit.spec.ts`](../../apps/backend/src/lib/asset-pipeline/__tests__/run.unit.spec.ts) | 19 | One write per step; resume; halt vs retry; the escalation raised once |
| [`design-snapshot.unit.spec.ts`](../../apps/backend/src/lib/__tests__/design-snapshot.unit.spec.ts) | 17 | Editing the template after the freeze does not move the snapshot |
| [`studio-view.test.ts`](../../apps/storefront/lib/studio/studio-view.test.ts) | 12 | The template stays a domain object the engine accepts directly (I3) |
| [`summary.test.ts`](../../apps/storefront/features/studio/summary.test.ts) | 20 | Empty areas stated; short names spelled out; problem **and** remedy |

`check-references.test.ts` passes at 13/13, so every citation above resolves.

**What this does not verify.** Every one of those tests runs against a fake. No migration has been
applied, no route has served a request, no file has been uploaded, and the studio has never been
rendered. The backend typecheck reports three pre-existing errors in
`src/lib/__tests__/rate-limit.unit.spec.ts` (`const verdicts = []` inferring `never[]`), untouched by
this work.

---

## 8. Unrelated failures, and one blocked gate

**`npm run contracts:check` cannot run**, and not because of this work. Seven `$ref`s under the
`/admin/*` paths point at schemas that do not exist yet — `DashboardTile`, `ProofQueueRow`,
`PackingSlip` and similar, from E8:

```
✘  Can't resolve $ref at #/paths/~1admin~1dashboard/get/responses/200/…/tiles/items
```

`StudioPayload`, `StudioArea` and `UploadStatus` all resolve. The consequence is that
`packages/contracts/src/generated.ts` **does not yet contain** the three new store paths, so §43.4's
divergence gate is currently red for a reason that predates this change. Regenerating is item 11 in
§6 and is a one-command job once E8's schemas land.

**`apps/workers/src/config.test.ts` failed once during a full-suite run and passes in isolation.** It
does not touch anything in this change; the most recent full run is 1749/1749.

**`node_modules` was rewritten twice mid-session** by a concurrent install — it dropped from 786
packages to 149, `typescript/lib` disappeared, and `npm install` failed with `ENOTEMPTY` on locked
directories. The storefront typecheck completed once, cleanly for every studio and personalise file,
before the tree changed underneath it; it has not been repeated.

---

## 9. Open questions

**Raised:** [**OQ25**](OPEN_QUESTIONS.md) — the upload pipeline runs as a backend scheduled job
because `apps/workers` has no database access, and §2 puts it in the worker tier. Same trade as
OQ15.

**Now load-bearing:** [**OQ23**](OPEN_QUESTIONS.md) — HEIC was theoretical when it was raised. It is
not now: a HEIC upload reaches step 7 and halts there with a customer-facing remedy, so the codec and
the HEVC licensing answer are what stand between an iPhone photograph and a printable file. HEIC has
been the iPhone camera default since iOS 11.

**Not closed:** **G11** (scanner), **I5** (moderation vendor), **G4** (font licences are recorded but
nothing enforces them — E5.4), **OQ29** (proof render, which is what will consume the snapshot).

---

## Files

```
new  packages/personalisation-core/src/pipeline.ts
new  packages/personalisation-core/src/pipeline.test.ts
new  packages/personalisation-core/src/moderation.ts
new  packages/personalisation-core/src/moderation.test.ts
new  packages/personalisation-core/src/preview-geometry.ts
new  packages/personalisation-core/src/preview-geometry.test.ts
mod  packages/personalisation-core/src/upload.ts          # EXTENSIONS map, derivativeKeyFor
mod  packages/personalisation-core/src/index.ts

new  apps/backend/src/lib/asset-pipeline/ports.ts
new  apps/backend/src/lib/asset-pipeline/facts.ts
new  apps/backend/src/lib/asset-pipeline/run.ts
new  apps/backend/src/lib/asset-pipeline/__tests__/run.unit.spec.ts
new  apps/backend/src/lib/design-snapshot.ts
new  apps/backend/src/lib/__tests__/design-snapshot.unit.spec.ts
new  apps/backend/src/jobs/asset-pipeline.ts
new  apps/backend/src/api/store/uploads/asset-status.ts
new  apps/backend/src/api/store/uploads/[id]/complete/route.ts
new  apps/backend/src/api/store/uploads/[id]/status/route.ts
new  apps/backend/src/api/store/personalisation/studio/[handle]/route.ts
new  apps/backend/src/modules/personalisation/migrations/Migration20260807120000.ts
new  apps/backend/src/modules/personalisation/migrations/Migration20260808150000.ts
mod  apps/backend/src/api/store/uploads/sign/route.ts     # writes the key back
mod  apps/backend/src/api/store/checkout/route.ts         # E4.7 freeze
mod  apps/backend/src/modules/personalisation/models/design-asset.ts
mod  apps/backend/src/modules/personalisation/models/personalisation-template.ts
mod  apps/backend/src/modules/proofing/models/proof.ts    # where the snapshot comes from
mod  apps/backend/src/lib/rate-limit.ts                   # three new store routes

new  apps/storefront/app/personalise/[slug]/page.tsx
new  apps/storefront/features/studio/studio.tsx
new  apps/storefront/features/studio/preview.tsx
new  apps/storefront/features/studio/text-control.tsx
new  apps/storefront/features/studio/image-control.tsx
new  apps/storefront/features/studio/summary.ts
new  apps/storefront/features/studio/summary.test.ts
new  apps/storefront/features/studio/analytics.ts
new  apps/storefront/lib/studio/studio-view.ts
new  apps/storefront/lib/studio/studio-view.test.ts
new  apps/storefront/lib/studio/get-studio.ts
new  apps/storefront/lib/studio/upload-client.ts

mod  packages/contracts/openapi.yaml                      # 3 paths, 3 schemas
mod  apps/workers/src/processors/registry.ts              # OQ25
mod  docs/archive/OPEN_QUESTIONS.md                               # OQ25
```

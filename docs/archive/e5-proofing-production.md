# E5 — the proofing and production pipeline

**Status: CODE LANDED, GOAL NOT YET DEMONSTRATED.** The rules are written and covered, the schema
exists with the constraints that make four separate rulings true at the database, and the customer and
staff paths are HTTP endpoints. What has **not** happened is the run: neither migration has been
applied to Postgres, no proof has ever been rendered, and no request has reached
`GET /store/proofs/{token}`. §43.5's rule is that an epic is done when its goal demonstrably holds,
not when its tasks are ticked — see §8 below for what must be executed, and §7 for two tasks that are
deliberately incomplete.

**Roadmap:** `IMPLEMENTATION_ROADMAP.md` E5, all eleven tasks.
**Rulings implemented:** **D3** (typed artefacts, manual embroidery digitising), **C1** (proof
non-response), **I6**/**G13** (physical-sample gate), **G4**/**R5** (font licensing), **G5** (the
embroidery artefact path), **D15** (email is the sole channel).

---

## 1. The shape of the epic, and why it is shaped that way

E5 is what stands between *the customer paid* and *we made the thing*. §43.3 puts one rule over all of
it and calls the guard that enforces it "the single most valuable line of code in the system":

> For an order containing a personalised line, the only path into `in_production` is through
> `proof_approved`.

That guard is `guardProofApprovedBeforeProduction` in `@tmm/order-lifecycle` and it was written in
Sprint 0. **E5 is everything that happens along the edge it guards** — and none of it belongs in the
machine, because the machine answers "may this order move" and E5 answers "what is this artwork, is it
right, has the customer seen it, and what do we make from it".

So the work splits three ways, and the split is the main design decision in the epic:

| Layer | Where | What it owns |
|---|---|---|
| **Rules** | `packages/proofing` | Every judgement. Pure, no clock, no I/O, no crypto |
| **Persistence** | `apps/backend/src/modules/proofing` | Rows, plus the two things a pure package cannot have |
| **Surface** | `apps/backend/src/api/{store,admin}` | Reads rows, calls the rules, writes what it is told |

`@tmm/proofing` has **zero dependencies**, and that is not stylistic. The `domain-tests` CI job runs
every pure package with *nothing installed* — `node --test` straight from a checkout — so a
`@tmm/personalisation-core` import would fail to resolve in the one job that runs on every commit. The
five names E5 borrows from three siblings are therefore re-declared, and
[`parity.test.ts`](../../packages/proofing/src/parity.test.ts) imports those siblings **from source by
relative path** and asserts the declarations agree. Same posture as `@tmm/rbac` and `@tmm/operations`.

That test earns its place because every way the borrowings can drift is silent:

- a fourth artefact type added to the constraint engine and not here → a product line with no
  capacity pool, no permitted format and no production path;
- `MAX_PROOF_ROUNDS` changed in the machine → the batch screen holds at a different round than §37.3
  escalates at, so it either holds work that was fine or sends the proof that needed a phone call;
- `REQUIRED_CHASE_ATTEMPTS` changed → `buildChaseSchedule` books a count the guard will not accept,
  and **every** non-responding order wedges in `proof_sent` with nothing retrying it;
- a capability added to the delivery promise → capacity consumed against a pool no date is computed
  from, which is §21.4 quietly failing;
- a field added to `Design` or `PersonalisationArea` → the snapshot silently stops being a complete
  copy, which is the one thing it exists to be.

---

## 2. The eleven tasks

| Task | File | The idea that carries it |
|---|---|---|
| **E5.1** `design_snapshot` | [`snapshot.ts`](../../packages/proofing/src/snapshot.ts) | A frozen copy, never a reference (§28.2). It **refuses rather than repairs**: a value for an area the template does not define is not a stale key to drop — it is evidence the template changed under a design, and dropping it prints a gift with a line missing. `contentHash` excludes `takenAt`, so a retry after a crash produces the same key instead of a second file |
| **E5.2** auto-flagging | [`flags.ts`](../../packages/proofing/src/flags.ts) | The line against `validateDesign`: that one asks *is this legal* and refuses; this asks *is this legal and still going to disappoint*. A 1210px photograph in a 1200px area passes validation and prints visibly soft |
| **E5.3** typed artefacts | [`artefact.ts`](../../packages/proofing/src/artefact.ts) | `planArtefact` returns a render job **or a task for a human**. There is no code path that asks a renderer for a stitch file, which is D3 made structural |
| **E5.4** colour management | [`print-spec.ts`](../../packages/proofing/src/print-spec.ts) | The profile is *data* on the template, copied into the snapshot, stated on the artefact — three copies deliberately: the specification, what was approved, what was made. Embedding and embroidery are separately granted rights (G4) |
| **E5.5** batch review | [`queue.ts`](../../packages/proofing/src/queue.ts) | `planBatch` **partitions, never filters** — "38 sent, 2 held, here's why". A filter returns a shorter list and the two that vanished are noticed a week later by a customer |
| **E5.6** approval token | [`tokens.ts`](../../packages/proofing/src/tokens.ts) | The digest is checked **first**, before expiry, consumption or status. Everything a wrong token can learn is the word `token_invalid` |
| **E5.7** three rounds | [`rounds.ts`](../../packages/proofing/src/rounds.ts) | A bound implemented as a refusal alone produces the outcome §43.3 was avoiding. A refusal is a log line; a row with a deadline is work |
| **E5.8** non-response | [`non-response.ts`](../../packages/proofing/src/non-response.ts) | A due chase always beats a due cut-off — see §4 |
| **E5.9** print-file download | [`download.ts`](../../packages/proofing/src/download.ts) | Returns the audit row **inside** the success case. "Allowed but unlogged" is not representable |
| **E5.10** capacity | [`capacity.ts`](../../packages/proofing/src/capacity.ts) | A candle books `pour` **and** `print` — its label is a print artefact but the pour is the scarce thing. All-or-nothing across pools |
| **E5.11** sample gate | [`sample-gate.ts`](../../packages/proofing/src/sample-gate.ts) | `spec_fingerprint`. Requiring *a* sample is trivially satisfiable; binding it to the specification it proves is the half that bites |

---

## 3. Where the rows live, and the one table that is elsewhere

`Migration20260808120000` creates six of §5.3's seven tables in a new **proofing** module, plus
`proof_escalation` which §5.3 has no row for (OQ42).

`production_capacity` is in the **delivery** module and always was. E6 shipped before E5 and the
promise engine is what the rows are *for* — a table owned only by its future writer is a table the
promise cannot read. That module's own comment said E5 would "decrement them through this module's
service when the transition to `in_production` lands", and
[`DeliveryModuleService.consumeCapacity`](../../apps/backend/src/modules/delivery/service.ts) is now that.
A service call across the boundary, not a foreign key (§4.2).

`template_sample_verification` and `font_asset` are §5.2 tables and sit with the **templates**
(`Migration20260808130000`), because both are properties of a template and are read before any order
exists.

### Four constraints that encode a decision rather than a data shape

Each prevents a failure that is otherwise silent:

- **`production_artefact_origin_matches_type`** — a stitch file may not have `origin = 'render'`, and a
  raster or vector may not have `origin = 'upload'`. **This is D3 as a database constraint.** One is
  impossible; the other has no provable relationship to what the customer approved. A query for
  uploaded rasters should return nothing forever, and this is what makes that checkable.
- **`proof_round_bounded`** — `round BETWEEN 1 AND 3`. §37.3 at the layer nothing routes around. A
  round-4 proof would sit in the queue looking legitimate.
- **`qc_record_failures_match_passed`** — a pass with failures listed, or a failure with none, corrupts
  §34's remake-rate attribution rather than breaking anything visibly.
- **`digitising_task_accepted_has_output`** — an accepted task with no artefact is a line the production
  board believes is ready and cannot make.

### Two triggers

- **`artefact_download_append_only`** reuses I10's `tmm_refuse_mutation`, so §27.3's access log joins
  `audit_log`, `stock_ledger` and `invoice`. A log that can be edited is not a log.
- **`proof_snapshot_frozen`** refuses any UPDATE that changes `design_snapshot` or `snapshot_hash`, and
  is deliberately **narrower** than append-only: the row's other columns must stay mutable, because a
  proof legitimately moves `pending_render → awaiting_review → sent` and collects a `responded_at`. It
  is the snapshot that is frozen, which is the whole reason the table copies rather than references.
- **`template_published_requires_sample`** enforces §5.2's stated invariant. It **recomputes** the
  fingerprint from the template's own columns rather than trusting a stored one — because an UPDATE
  that changed the geometry and a stored fingerprint together would otherwise pass.

---

## 4. C1, and how its guarantee is actually obtained

§14.5 said auto-approve after 72 hours of silence. §43.3 said chase, then cancel and refund. **C1
rules for §43.3** — *"Never guess and produce"* — because auto-approval means producing a personalised
gift on the strength of an unread email, and §30.4 says that item cannot be resold. The business would
eat a unit, its materials, a slot in a capacity-constrained day, and a customer who received something
wrong. Cancelling costs a refund.

The interesting part is not the schedule. It is that **the guarantee is structural rather than
arithmetic**, and it comes from one ordering decision in
[`nextNonResponseAction`](../../packages/proofing/src/non-response.ts):

> A due chase always beats a due cut-off.

A chase that failed to send stays due forever. So the scheduler keeps answering `chase` and **can never
reach `cut_off`** — however late it is — until the message has actually gone out. An order whose
messaging is broken is therefore retried and visible, instead of quietly refunded over our own outage.
`nextNonResponseAction` returns a single discriminated action rather than answering "should I chase" and
"should I cut off" separately, because a scheduler answering those two questions independently cancels
an order it was about to chase.

`buildChaseSchedule` refuses a cut-off at or below the last chase, and the refusal is the point: that
configuration would fire the cut-off before the required chases were sent, `guardChasesCompleted` would
correctly refuse the cancellation, and **nothing would retry it**. The two halves of C1 would disagree,
quietly, forever. `compressSchedule` is the safe way to shorten for a festive week (§38.3) — it scales
the whole shape under a floor *and a ceiling*, so the result always fits the window it was given.

The cut-off hour itself is not in §43.3. `PROOF_CUT_OFF_HOURS` defaults to 96 — a day after the second
chase — and remains an owner input (OQ3).

---

## 5. The customer path

`GET /store/proofs/{token}` and `POST /store/proofs/{token}/respond`. **No session, no account, no
login** — D6 puts the link outside authentication and the token carries the authorisation.

That is not a convenience. §14.2 lets a guest buy without an account, and C1 cancels and refunds an
unanswered proof: a login wall between the customer and the approve button *is a refund*, and a
password reset at 11pm before Diwali is how an order everybody wanted fulfilled ends up cancelled.
Under **D15** there is one channel and no second attempt (**R14**), which makes the argument stronger
rather than weaker.

The endpoints were already published in `openapi.yaml` from Sprint 0, so §43.4's contract-is-source
rule decided their names: the implementation was renamed to `/respond` with `response` and
`change_request_text`, not the reverse. One thing in the contract *was* changed — its 200 body promised
an `OrderLifecycleState` this endpoint must not write. **D4** keeps
`POST /admin/orders/{orderId}/transition` the only writer of that column, and an unauthenticated route
is the last place that rule should bend, so the response now carries proof status and **owes** the
lifecycle event through the outbox (I4). Returning a state this endpoint had not written is the same
class of untruth OQ11 was raised about.

### The three-step order in `/respond` is load-bearing

1. **Burn the token** (conditional on `consumed_at IS NULL`)
2. **Move the proof** (conditional on its current status)
3. **Audit, and owe the lifecycle event**

Step 1 first, because it is the only genuinely racy gate in practice: a customer double-clicking
Approve fires two requests that both *verify*, since verification is a read. Exactly one wins the
conditional UPDATE. Die between 1 and 2 and the surviving state is a burnt token on an undecided proof
— the customer is told the link was used and support can resend. The opposite order fails worse: a
decided proof with a live token, which a forwarded email can then decide *again*, differently.

A **refused** change request — empty, or over the limit — is validated *before* the token is burnt, so
it does not cost the customer their link.

---

## 6. The staff path

| Endpoint | Task | Note |
|---|---|---|
| `GET/POST /admin/proofs/batch` | E5.5 | Grids grouped by `(template, round)`; send partitions into `sent` / `held` / `failed` / `not_found` |
| `POST /admin/artefacts/{id}/download` | E5.9 | A POST because it **writes**. A GET that writes is one a browser prefetches and a link-checker triggers, each putting a row in the access log for a copy nobody took |
| `GET/POST /admin/templates/{id}/sample-verification` | E5.11 | The only writer of the row the publish trigger looks for |
| `POST /admin/digitising-tasks/{id}` | E5.3 | The whole production path for one of the three artefact types |

Two of these deserve a note.

**The sample-verification route is what makes the gate passable.** The trigger refuses to publish
without a passed verification matching the current specification; without a writer for that row, every
template would be permanently unpublishable. It is deliberately *not* a field on the template editor —
§32 calls the physical sample "the test that matters most", and a field on an edit form is a field
filled in from a desk. A separate, capability-gated, audited act with a **required photograph** is what
distinguishes "somebody made one and looked at it" from "somebody ticked a box". The fingerprint is
computed server-side and never accepted from the body: a caller-supplied one would let a verification
claim to prove a specification it was never produced against, which is the whole gate defeated by one
field.

**The digitising route is D3's consequence made operable.** Resubmission is unbounded, unlike §37.3's
three customer rounds — a supplier we are paying is not in the customer's position, and capping their
attempts would leave the order with no production path rather than with a difficult conversation.
Acceptance is the only check between a digitised file and a stitched teddy nobody approved, because the
teddy proof is a *rendered simulation* and there is no file-to-file comparison available.

---

## 7. Two tasks that are deliberately incomplete

**E5.2's renderer and E5.3's generator do not run — OQ44.** Their queue registration, retry policies
and payload contracts are real and tested. The processors are stubs, because `apps/workers` declares
`bullmq` and `ioredis` and nothing that can read a `proof` row — and E5.2 additionally needs a
rasteriser and an ICC engine, which is the dependency decision that actually gates it. This is the
**third** occurrence of the same wall (OQ15 for the outbox, OQ34 for the asset pipeline), which is why
the question is no longer "should this job move" but "does the worker tier get a data layer at all".
E5.8's chase runs in the backend on that precedent.

**E5.9 returns the storage key, not a signed URL — OQ46.** The access record is written and the
authorisation is checked; signing needs the storage client that `upload-signer.ts` holds for writes.
Its `orderClosed` guard is also passed `false` at the only call site, and that is stated in the route
rather than hidden: **a guard present in the decision function and always passed the passing value is a
guard that looks enforced and is not.**

---

## 8. What must be executed before this is ✅

1. `npm run infra:up`, then apply both migrations. Neither has touched Postgres.
2. Verify the two triggers by hand: an UPDATE to `proof.design_snapshot` must be refused, and a
   template must refuse to publish without a matching passed verification.
3. **Close OQ43** — the integration test asserting `printSpecFingerprint` and
   `tmm_template_spec_fingerprint` produce byte-identical strings, including a one-decimal millimetre
   and a rotated area. Until it exists, the gate is enforced twice by two implementations compared by
   nothing.
4. Record a sample verification, publish a template, place an order, render a proof by hand, send a
   batch, and follow the emailed link through to approval.
5. Set `PROOF_TOKEN_SECRET` in every environment. The service refuses rather than falling back to an
   unkeyed hash, so this is not optional.
6. Decide OQ44, and move the render and artefact processors.

---

## 9. What was verified

- **256 tests** in `packages/proofing`, including the parity suite. Run in CI as its own step.
- `tsc --build` clean across the whole package graph; the backend typechecks clean for every E5 file.
- `contracts:check` ✓ — `generated.ts` regenerated and matching `openapi.yaml`.
- `check-references` ✓ for every path this epic cites.
- `check-env-example` ✓ for `PROOF_TOKEN_SECRET` and `PROOF_CUT_OFF_HOURS`.

Nothing has been run against a database, a renderer, or a mail provider. See §8.

---

## 10. Open questions this work raised

**OQ40** flag thresholds · **OQ41** grid size and escalation SLA · **OQ42** `proof_escalation` beyond
§5.3 · **OQ43** the gate enforced twice, compared by nothing 🟠 · **OQ44** the worker tier has no data
layer 🟠 · **OQ45** the batch endpoint cannot rank by §38.3's rule · **OQ46** download signing.

**OQ43 and OQ44 are the two worth reading.** The first is the only gate in this system with two
enforcement points that no test compares. The second is a design decision three pieces of work have now
deferred.

---

## 11. Files

**Rules** — [`packages/proofing/`](../../packages/proofing/): `types.ts`, `snapshot.ts`, `flags.ts`,
`artefact.ts`, `print-spec.ts`, `queue.ts`, `tokens.ts`, `rounds.ts`, `non-response.ts`, `download.ts`,
`capacity.ts`, `sample-gate.ts`, `index.ts`, plus twelve test files.

**Schema** — [`apps/backend/src/modules/proofing/`](../../apps/backend/src/modules/proofing/) (seven
models, `service.ts`, `index.ts`, `Migration20260808120000`);
[`personalisation/models/template-sample-verification.ts`](../../apps/backend/src/modules/personalisation/models/template-sample-verification.ts),
[`font-asset.ts`](../../apps/backend/src/modules/personalisation/models/font-asset.ts),
`Migration20260808130000`.

**Surface** — [`store/proofs/[token]/`](../../apps/backend/src/api/store/proofs/),
[`admin/proofs/batch/`](../../apps/backend/src/api/admin/proofs/batch/),
[`admin/artefacts/[id]/download/`](../../apps/backend/src/api/admin/artefacts/),
[`admin/templates/[id]/sample-verification/`](../../apps/backend/src/api/admin/templates/),
[`admin/digitising-tasks/[id]/`](../../apps/backend/src/api/admin/digitising-tasks/).

**Scheduling and support** — [`jobs/proof-chase.ts`](../../apps/backend/src/jobs/proof-chase.ts),
[`lib/template-spec.ts`](../../apps/backend/src/lib/template-spec.ts).

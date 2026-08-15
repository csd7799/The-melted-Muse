# Entity–Relationship Diagram

**Roadmap task E0.4.** §43.2 asks for §28's data model to exist as an artefact in the repository
rather than as prose in a document; §43.6 makes "the ERD is agreed" one of the eight conditions for
the starting line.

**Additions beyond §28**, each one a roadmap gap that §28 did not carry: `audit_log`,
`stock_ledger`, `idempotency_key`, `outbox` (G6), `invoice_sequence` (G7), `production_artefact` +
`digitising_task` (D3/G5), `template_sample_verification` (I6/G13), `font_asset` (G4),
`retention_job_run` (G14), `pincode_serviceability` / `cod_risk_rule` / `delivery_cutoff` (G3/G15).

**One database, one migration history, schema per module** (`DECISIONS.md` D2). The schema prefixes
below are the module boundaries — a foreign key that crosses one is a deliberate, reviewed event, and
there are only four of them (marked ✳ in §7).

---

## 1. Cross-cutting rules

These apply to every table below and are not repeated per diagram.

| Rule | Detail |
|---|---|
| **Primary keys** | UUID, everywhere |
| **Timestamps** | Every table carries `created_at` and `updated_at` |
| **Money** | Integer in **minor units (paise)** with an explicit currency — no floating point at any layer, including analytics payloads (§43.4) |
| **Deletion** | Soft delete wherever an order may reference the row; hard delete only through the retention job (§30.3) |
| **Append-only tables** | `audit_log`, `stock_ledger`, `artefact_download` — `UPDATE` and `DELETE` are **revoked at the database role level**, not merely avoided by convention |
| **Enumerations** | Enforced by `CHECK` constraints that mirror the TypeScript unions. `order.lifecycle_state`'s constraint mirrors `packages/order-lifecycle/src/states.ts` exactly, and a test asserts the two lists match |
| **Migrations** | Forward-only, versioned, reviewed, applied by the pipeline — never by hand, in any environment (§31.2) |

---

## 2. Commerce — mostly provided by the engine

Medusa owns these. They are drawn because our modules reference them, **not** because we build them
— rebuilding what the engine provides is, per §26.2, the most common way a headless build wastes a
month. Our additions are the columns marked `+`.

```mermaid
erDiagram
    product ||--o{ product_variant : "has"
    product ||--o{ product_option : "has"
    product_option ||--o{ product_option_value : "has"
    product }o--o{ product_category : "in"
    product }o--o{ product_collection : "in"
    product }o--o{ product_tag : "tagged"
    product ||--o{ media : "shows"
    product_variant ||--|| inventory_item : "stocked as"
    inventory_item ||--o{ inventory_level : "per location"
    inventory_item ||--o{ reservation_item : "reserved by"

    cart ||--o{ line_item : "contains"
    customer ||--o{ cart : "owns"
    customer ||--o{ customer_address : "has"
    customer ||--o{ order : "places"
    order ||--o{ order_line_item : "contains"
    order ||--o{ payment : "settled by"
    order ||--o{ fulfillment : "shipped by"

    bundle ||--o{ bundle_component : "composed of"
    bundle_component }o--|| product_variant : "draws stock from"

    product {
        uuid id PK
        string title
        string handle "immutable — §9.3"
        int lead_time_days "+ §21.3"
        string hsn_code "+ §30.4 GST"
        bool personalisable "+ §21.2"
        string seo_title "+ precedence rule — G9"
        string seo_description "+"
    }
    media {
        uuid id PK
        uuid product_id FK
        string url
        string alt_text "NOT NULL — §33.1"
        string shot_type "§7.1 publish gate: 5 mandatory shots"
        string aspect_ratio
    }
    line_item {
        uuid id PK
        uuid cart_id FK
        uuid variant_id FK
        uuid design_id "+ ✳ crosses into personalisation"
        int personalisation_price_minor "+ server-computed, never from the request body"
    }
    order {
        uuid id PK
        string lifecycle_state "+ §43.3 — OUR machine, ops truth"
        string payment_status "engine — money truth"
        string fulfilment_status "engine — shipment truth"
        bool hide_invoice "+ §8.1 gifting"
        date requested_delivery_date "+ §21.4"
        text gift_note "+"
        bool has_personalised_line "+ drives the §43.3 routing branch"
    }
    bundle {
        uuid id PK
        uuid product_id FK
        string availability "DERIVED, never stored — §21.3"
    }
```

> **Why `order.has_personalised_line` is a stored column and not a join.** §43.3 says state is stored,
> never derived. The same reasoning applies to the fact the routing branch depends on: a design
> deleted or expired later must never silently turn a personalised order into an ordinary one and let
> it skip the proofing branch.

---

## 3. Personalisation

```mermaid
erDiagram
    product ||--o{ personalisation_template : "personalised by"
    personalisation_template ||--o{ personalisation_area : "has"
    personalisation_template ||--o{ template_sample_verification : "gated by"
    personalisation_template ||--o{ design : "instantiated as"
    design ||--o{ design_asset : "uploads"
    customer |o--o{ design : "owns (nullable — guests, §14.2)"
    personalisation_area }o--o{ font_asset : "permits"

    personalisation_template {
        uuid id PK
        uuid product_id FK
        uuid base_image_id FK
        int print_width_mm
        int print_height_mm
        int required_dpi
        string colour_profile
        int bleed_mm
        int safe_margin_mm
        string artefact_type "print_raster | print_vector | embroidery_stitch — D3"
        string status "draft | sample_pending | published | retired"
    }
    template_sample_verification {
        uuid id PK
        uuid template_id FK
        uuid verified_by FK
        timestamp verified_at
        string photo_url
        text notes
    }
    personalisation_area {
        uuid id PK
        uuid template_id FK
        string type "text | image"
        int x
        int y
        int width
        int height
        int rotation
        int max_characters
        string allowed_charset "emoji excluded at charset level — §14.6"
        jsonb allowed_fonts
        jsonb allowed_colours
        int min_resolution_px
        int price_delta_minor "paise"
    }
    design {
        uuid id PK
        uuid customer_id FK "nullable"
        uuid template_id FK
        jsonb values
        string preview_url
        string status "draft | attached | ordered | expired"
        timestamp expires_at "drives the 30-day purge — §30.3"
    }
    design_asset {
        uuid id PK
        uuid design_id FK
        string original_key "NEVER overwritten — §43.5"
        string processed_key
        string print_master_key
        int width_px
        int height_px
        int dpi_at_print_size
        string scan_status "pending | clean | infected"
        string moderation_status "pending | passed | flagged | rejected — C3/I5"
        bool exif_stripped
    }
    font_asset {
        uuid id PK
        string family
        string weight
        string file_key
        string licence_type
        date licence_expires_at
        bool permits_embedding
        bool permits_embroidery
    }
```

**The three invariants this schema enforces rather than documents:**

1. `personalisation_template.status` **cannot reach `published`** without a row in
   `template_sample_verification` — improvement I6, turning §32's "the test that matters most" from
   a checklist item into something the database refuses to skip.
2. `design_asset` may not attach to a cart until `scan_status = 'clean'` (§14.4 step 3) **and**
   `moderation_status ∈ (passed, flagged)` — `flagged` still reaches a human, `rejected` does not
   reach the cart (C3).
3. `design_asset.original_key` is never overwritten. §43.5: *"a remake never depends on a derived
   asset."*

---

## 4. Proofing and production

```mermaid
erDiagram
    order_line_item ||--o{ proof : "proofed by"
    proof ||--o{ proof_token : "approved via"
    order_line_item ||--o{ production_artefact : "produced from"
    order_line_item ||--o| digitising_task : "digitised by"
    digitising_task |o--|| proof : "sources"
    digitising_task |o--|| production_artefact : "outputs"
    production_artefact ||--o{ artefact_download : "downloaded"
    order_line_item ||--o{ qc_record : "checked by"
    production_capacity ||--o{ order_line_item : "gates"

    proof {
        uuid id PK
        uuid order_line_item_id FK
        jsonb design_snapshot "FROZEN COPY, never a reference — §28.2"
        string render_key
        string status
        int round "<= 3, then escalation — §37.3"
        timestamp generated_at
        timestamp sent_at
        timestamp responded_at
        uuid responded_by
        int chase_attempts_made "§43.3 — 24h and 72h"
        text staff_notes
        text change_request_text
    }
    proof_token {
        uuid id PK
        uuid proof_id FK
        string token_hash "hash stored, never the token"
        string purpose "single-purpose — §43.4"
        timestamp expires_at
        timestamp consumed_at
    }
    production_artefact {
        uuid id PK
        uuid order_line_item_id FK
        string type "print_raster | print_vector | embroidery_stitch — D3"
        string storage_key
        string format "PNG/TIFF | PDF/SVG | DST/PES/EXP"
        int dpi
        string colour_profile
        string generated_by "renderer | staff_upload"
        timestamp generated_at
        int version
    }
    digitising_task {
        uuid id PK
        uuid order_line_item_id FK
        uuid assigned_to FK
        string status
        uuid source_proof_id FK
        uuid output_artefact_id FK
        timestamp due_at
    }
    artefact_download {
        uuid id PK
        uuid artefact_id FK
        uuid actor_id
        timestamp downloaded_at
        inet ip
    }
    production_capacity {
        uuid id PK
        date capacity_date
        string capability "pour | embroidery | print"
        int slots_total
        int slots_used
    }
    qc_record {
        uuid id PK
        uuid order_line_item_id FK
        string checklist_version
        bool passed
        jsonb failed_checks
        uuid actor_id
    }
```

> **`proof.design_snapshot` is a JSONB copy, not a foreign key to `design`.** §28.2 gives the reason:
> editing a template must never rewrite history. A customer approved *that* proof, with *those*
> values, in *that* font — and that is the evidence in any later dispute (§43.3).

> **D3 is a column, and it is now also a CHECK.** An embroidery machine consumes a stitch file no
> renderer can produce, and `digitising_task` is the manual step §14.3 assumed away. The design above
> put that distinction in `generated_by`; the built schema splits it into `origin ∈ render | upload`
> with a constraint — `production_artefact_origin_matches_type` — that refuses a rendered stitch file
> and an uploaded raster with equal firmness. One is impossible; the other has no provable
> relationship to what the customer approved.

### 4a. Built by E5 — what the tables gained on the way

**Status:** every table above exists, in `apps/backend/src/modules/proofing/` plus
`production_capacity` in the delivery module (see §6 and the note there — E6 shipped first and the
promise engine is what the rows are *for*). `Migration20260808120000` creates them.

The differences between the design above and what was built are all additions, and each closes a
question the design left open:

| Change | Why |
|---|---|
| `proof.order_id` alongside `order_line_item_id` | The queue reads "proofs for orders in this state" and the chase scheduler reads "proofs for this order". Both would otherwise cross a module boundary to resolve a parent that never changes |
| `proof.snapshot_hash` | `contentHash(snapshot)`, excluding the timestamp. Lets the artefact job ask "have I already made this exact file?" with an indexed read, and makes a retry after a crash produce the same key rather than a second file |
| `proof.flags` (jsonb) | E5.2's auto-flags, **stored as taken**. Recomputing them on every queue render would silently change what a reviewer was warned about *after* they acted on it |
| `proof_token.consumed_from_ip` | §43.3 calls an approval "the evidence in any later dispute". An approval with no origin is weaker evidence than one with |
| `production_artefact.proof_id`, not null | An artefact with no proof behind it is a file nobody approved. §43.3's most valuable guard exists to make that unreachable |
| `production_artefact.accepted` | `true` on write for a render — it was composed *from* the snapshot. `false` for an upload, because D3's consequence is that a digitised file's relationship to the proof is a human judgement |
| `digitising_task.rejection_reason`, `brief` | A rejection is the instruction for attempt two. Without it, a supplier is told to guess again |
| `artefact_download.purpose`, `artefact_version`, `historical` | A closed purpose list rather than a note, because §34's remake rate needs a cause that can be *counted*. The version is copied rather than joined: the log has to say which bytes went out, not which version the row holds now |
| `qc_record.attempt`, `proof_id`, `photo_url` | §34's remake rate counts *units*, not inspections. And for an embroidered line this row is the only record of the §36.2 step-8 comparison, since D3 makes the proof a rendered simulation |
| **`proof_escalation`** — a new table | §37.3's "escalates to a call" has no row in §5.3. Implemented as a refusal alone, the bound produces the outcome §43.3 was avoiding: the order stalls, nobody picks it up, and C1 cancels and refunds it. A refusal is a log line; a row with a deadline is work. Recorded as **OQ42** |

**Four constraints here encode a decision rather than a data shape**, because each prevents a failure
that is otherwise silent:

- `proof_round_bounded` — `round BETWEEN 1 AND 3`. §37.3 at the one layer no code path goes around.
- `production_artefact_origin_matches_type` — D3, above.
- `qc_record_failures_match_passed` — a pass with failures listed, or a failure with none, corrupts
  §34's attribution rather than breaking anything visibly.
- `digitising_task_accepted_has_output` — an accepted task with no artefact is a line the production
  board believes is ready and cannot make.

**Two triggers:**

- `artefact_download_append_only` reuses I10's `tmm_refuse_mutation`, so §27.3's access log joins
  `audit_log`, `stock_ledger` and `invoice`. A log that can be edited is not a log.
- `proof_snapshot_frozen` refuses any UPDATE that changes `design_snapshot` or `snapshot_hash`.
  Deliberately narrower than append-only: the row's other columns *must* stay mutable, because a
  proof legitimately moves `pending_render → awaiting_review → sent` and collects a `responded_at`.
  It is the snapshot that is frozen, which is the whole reason the table copies rather than references.

### 4b. E5.11 and E5.4's tables live with the templates

`template_sample_verification` and `font_asset` are §5.2 tables and sit in the **personalisation**
module (`Migration20260808130000`), because both are properties of a *template* and are read before
any order exists.

`template_sample_verification` carries one column the design did not name and the gate is worthless
without it: **`spec_fingerprint`**. Requiring *a* sample is trivially satisfiable — a template verified
in March and edited in June has a sample proving something it no longer is. Binding the verification to
the print specification it was produced against is the half of I6 that actually bites, and
`template_published_requires_sample` enforces §5.2's stated invariant with a trigger that **recomputes**
the fingerprint from the template's own columns rather than trusting a stored one.

That correspondence — a TypeScript function and a SQL function that must agree byte for byte — is
asserted by nothing today, and is raised as **OQ43**.

---

## 5. Integrity, money and compliance

The tables §28 does not have and the system cannot be correct without.

```mermaid
erDiagram
    order ||--o{ invoice : "billed by"
    invoice_sequence ||--o{ invoice : "allocates"
    invoice ||--o| invoice : "credit_note_of"
    customer ||--o{ consent_record : "grants"
    order ||--o{ notification_log : "notifies"
    product_variant ||--o{ stock_ledger : "moves"

    audit_log {
        uuid id PK
        uuid actor_id
        string actor_role "owner | manager | staff | production | customer | system"
        string action
        string entity_type
        uuid entity_id
        jsonb before
        jsonb after
        inet ip
        timestamp occurred_at
    }
    stock_ledger {
        uuid id PK
        uuid variant_id FK
        int delta
        string reason
        uuid reference_id
        timestamp created_at
    }
    idempotency_key {
        uuid id PK
        string scope "checkout | refund | stock_adjust | webhook:razorpay | webhook:shiprocket"
        string key
        jsonb original_response
        timestamp created_at
    }
    outbox {
        uuid id PK
        string topic
        jsonb payload
        string status "pending | dispatched | dead"
        int attempts
        timestamp available_at
        timestamp dispatched_at
    }
    invoice_sequence {
        uuid id PK
        string financial_year "e.g. 2026-27"
        bigint next_number "allocated under a row lock — gapless"
    }
    invoice {
        uuid id PK
        uuid order_id FK
        string number "gapless per FY, non-reusable — §30.4"
        string financial_year
        jsonb hsn_lines
        string place_of_supply "derived from ship-to state"
        int cgst_minor
        int sgst_minor
        int igst_minor
        string pdf_key
        uuid credit_note_of FK
    }
    consent_record {
        uuid id PK
        uuid customer_id FK
        string kind "transactional | marketing_email | whatsapp_marketing"
        bool granted
        string source
        string policy_version
        timestamp granted_at
        timestamp withdrawn_at
    }
    notification_log {
        uuid id PK
        uuid order_id FK
        string channel "email | whatsapp"
        string template
        string recipient_hash
        string status
        string provider_message_id
        int retries
    }
    retention_job_run {
        uuid id PK
        string job
        bool dry_run
        int rows_affected
        timestamp ran_at
    }
```

**Why each of these exists:**

| Table | Without it |
|---|---|
| `audit_log` | §43.3's "every transition is audited" is a promise with no storage. Retrofitting it leaves a period of history that cannot be explained (I10) |
| `stock_ledger` | Stock becomes a number nobody can reconcile after the first festive week |
| `idempotency_key` | §43.4 mandates idempotency on money and stock. A retried payment webhook charges twice — §43.3 names this one of the two most expensive failures in this business |
| `outbox` | "The database write and the message send both happened" is otherwise a hope. I4 makes it one transaction |
| `invoice_sequence` | `count(*) + 1` breaks under concurrency, and an invoice-number gap is a statutory problem, not a bug (G7) |
| `consent_record` | §30.3 requires three independent consents with timestamp and source. A boolean cannot be withdrawn, versioned or evidenced |
| `retention_job_run` | §30.3: purges are "enforced by an automated job, not by intention" — and the dry-run column is how the first purge is observed before it deletes anything (G14) |

---

## 6. Discovery, delivery promise and content

```mermaid
erDiagram
    pincode_serviceability ||--o{ delivery_quote_cache : "feeds"
    delivery_cutoff ||--o{ delivery_quote_cache : "bounds"
    production_capacity ||--o{ delivery_quote_cache : "gates"
    product_variant ||--o{ waitlist_entry : "awaited"
    product_collection ||--o{ collection_rule : "populated by"

    pincode_serviceability {
        string pincode PK
        bool serviceable
        int transit_days
        bool cod_available
        string courier
    }
    cod_risk_rule {
        uuid id PK
        string kind "value_ceiling | pincode | blocklist | custom_item"
        jsonb params
        bool active
    }
    delivery_cutoff {
        uuid id PK
        time daily_dispatch_cutoff
        date festive_date
        string note
    }
    delivery_quote_cache {
        string cache_key PK "pincode + lead_time_class — §27.4"
        date promised_date "a DATE, not a duration — §12.2"
        timestamp computed_at
        timestamp expires_at
    }
    collection_rule {
        uuid id PK
        uuid collection_id FK
        string rule_type "price_band | bestseller | new_arrival | personalisable | bundle"
        jsonb params
    }
    search_query_log {
        uuid id PK
        string query
        int result_count "zero-result queries are a product roadmap — §28.4"
        uuid customer_id
        timestamp searched_at
    }
    waitlist_entry {
        uuid id PK
        uuid variant_id FK
        string email
        timestamp notified_at
    }
    redirect {
        uuid id PK
        string from_path
        string to_path
        int status_code "301"
    }
```

---

## 7. The four foreign keys that cross a module boundary ✳

D2 keeps modules in one database with hard boundaries. These are the only places a boundary is
crossed, each one reviewed and each one deliberate:

| # | From | To | Why it is allowed |
|---|---|---|---|
| 1 | `commerce.line_item.design_id` | `personalisation.design` | The cart↔design contract (G2). This is the single most security-sensitive relationship in the schema — the **price is recomputed server-side from `personalisation_area.price_delta_minor`, never taken from the request body** (§27.2, risk R7) |
| 2 | `proofing.proof.order_line_item_id` | `commerce.order_line_item` | A proof is *of* a line item. The `design_snapshot` deliberately does **not** carry a foreign key back to `design` |
| 3 | `production.production_artefact.order_line_item_id` | `commerce.order_line_item` | The artefact is what gets made for that line |
| 4 | `compliance.invoice.order_id` | `commerce.order` | Statutory. A GST invoice belongs to exactly one order |

Everything else crosses through a typed in-process module interface, not a join. That is what keeps
the extraction path in D2 open: if personalisation ever becomes its own service, only relationship #1
has to become an API call.

---

## 8. Indexes that exist for a stated reason

An index without a named query is a guess. Each of these has one:

| Index | The query it serves |
|---|---|
| `order(lifecycle_state, placed_at)` | The proofing queue and the dispatch view — the two screens the owner lives in (§21.5) |
| `proof(status, sent_at)` | The proof-ageing alert (§31.3) and the chase scheduler |
| `design(status, expires_at)` | The 30-day retention purge (§30.3) |
| `stock_ledger(variant_id, created_at)` | Stock reconciliation |
| `outbox(status) WHERE status = 'pending'` | The dispatcher's drain loop — partial, because dispatched rows are the overwhelming majority |
| `idempotency_key(scope, key)` UNIQUE | The replay check on every money and stock write |
| `invoice(financial_year, number)` UNIQUE | Statutory gapless-sequence verification |
| `search_query_log(result_count) WHERE result_count = 0` | §28.4's "cheapest merchandising insight available" |

---

## Change log

| Date | Change |
|---|---|
| 2026-07-28 | Created. §28 rendered as an ERD, with the roadmap's G6/G7/G14/D3/I6 additions carried in. |

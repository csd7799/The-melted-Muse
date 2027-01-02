# Sequence diagrams

**Roadmap task E0.14.** §43.2 names these as the companion artefacts to the ERD: the five flows where
the failure modes live. Each one below is drawn to the point where it *can go wrong*, because a
happy-path diagram is a picture of the case nobody needed a diagram for.

---

## 1. Checkout and payment

The two most expensive failures in this business are an item produced without an approved proof and
an order charged twice (§43.3). This diagram is about the second one.

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant SF as Storefront
    participant API as Backend
    participant DB as PostgreSQL
    participant RP as Razorpay

    C->>SF: Place order
    SF->>API: POST /store/checkout (Idempotency-Key)
    API->>DB: Look up idempotency_key (scope=checkout)

    alt Key already seen
        DB-->>API: Original response
        API-->>SF: 201 — the SAME order, not a second one
    else First time
        API->>API: Recompute EVERY price server-side (§27.2)
        Note over API: A price in the request body is not read.<br/>Personalisation surcharge comes from<br/>personalisation_area.price_delta_minor.
        API->>API: COD eligibility: value × pincode × custom-item flag (§18.2)
        API->>API: Delivery Promise: is the requested date still achievable?
        API->>DB: BEGIN
        API->>DB: Reserve stock with TTL + stock_ledger row
        API->>DB: INSERT order (lifecycle_state = pending_payment)
        API->>DB: INSERT audit_log, idempotency_key, outbox
        API->>DB: COMMIT
        API->>RP: Create payment session
        API-->>SF: 201 { order_id, payment.session_id, reservation_expires_at }
    end

    C->>RP: Pay (hosted fields — card data never touches us, SAQ-A)

    alt Payment succeeds
        RP->>API: POST /hooks/razorpay
        API->>API: Verify signature — an unverified webhook is not a payment (§43.4)
        API->>DB: Dedupe by provider event id
        API->>API: transition(pending_payment, payment_confirmed) → paid
        API->>API: transition(paid, route_after_payment)
        alt Order has a personalised line
            API->>DB: lifecycle_state = awaiting_proof + enqueue proof generation
            Note over API,DB: Production must not begin. §43.3.
        else No personalised line
            API->>DB: lifecycle_state = ready_to_pack
        end
        API->>DB: outbox → order confirmation (email — D15)
    else Payment fails or times out
        RP->>API: Failure webhook, or the TTL sweeper fires
        API->>API: transition(pending_payment, payment_failed)
        API->>DB: Release reservation + stock_ledger reversal
        API->>DB: outbox → recovery link (§23.1) — the cart and the design are never lost
    end
```

**The three things this diagram is drawn to make unmissable:**

1. The idempotency check happens **before** anything is created, and the replay returns the original
   response — not a second order and not an error.
2. Prices are recomputed inside the transaction, from the database, every time.
3. `paid` is not the end. The routing branch decides whether the order can go anywhere near
   production, and it is a machine transition, not an `if` in a controller.

---

## 2. Personalisation upload

§14.4's eight steps, with the moderation gate added by ruling C3 / improvement I5.

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant ST as Studio (client)
    participant API as Backend
    participant S3 as Object store
    participant W as Worker
    participant MOD as Moderation vendor

    C->>ST: Choose a photo
    ST->>ST: Validate type + size client-side (15 MB — C2)
    ST->>API: POST /store/uploads/sign
    API-->>ST: Signed URL (short-lived), asset_id
    ST->>S3: PUT file directly
    Note over ST,S3: The file never passes through the API.

    ST->>API: Notify upload complete
    API->>W: Enqueue processing

    W->>W: 1. Verify type and size BY CONTENT, not by extension
    W->>W: 2. Malware scan — §14.4 calls this non-negotiable
    alt Infected
        W->>API: scan_status = infected
        API-->>ST: Rejected, with the remedy stated (§33.2)
    else Clean
        W->>W: 3. Strip EXIF (§30.3 — location data in a customer photo)
        W->>MOD: 4. Automated pre-moderation (I5)
        MOD-->>W: passed | flagged | rejected
        W->>W: 5. Resolution vs required print DPI at final size
        W->>W: 6. Generate derivatives — the ORIGINAL is never overwritten (§43.5)
        W->>W: 7. Set expires_at → the 30-day purge (§30.3)
        W->>API: scan_status = clean, moderation_status = …
    end

    ST->>API: POST /store/personalisation/validate
    Note over ST,API: The SAME Zod schema ran in the browser.<br/>Validating again here is structural, not disciplinary (I3).
    API-->>ST: valid | violations[{ problem, remedy }]
```

**Why moderation is automated *and* human.** §30.3 notes uploads frequently show children. Automated
pre-screening ahead of the human queue is a duty-of-care matter for staff, not only a UX one — but a
human still decides (§30.4). `rejected` never reaches a cart; `flagged` reaches a person.

---

## 3. Proofing and approval

The pipeline the whole business depends on, and the flow ruling **C1** changed.

```mermaid
sequenceDiagram
    autonumber
    participant API as Backend
    participant Q as Proofing queue (admin)
    actor S as Staff
    actor C as Customer
    participant MSG as Email (D15 — WhatsApp deferred)
    participant SCH as Scheduler

    API->>Q: Order enters awaiting_proof
    S->>Q: Batch review (§38.3 — one-at-a-time does not survive Diwali)
    S->>API: Generate and send proof
    API->>API: Freeze design_snapshot into the proof — a COPY, never a reference (§28.2)
    API->>API: Mint signed, single-purpose, expiring token (hash stored, token never)
    API->>MSG: Proof link
    API->>API: transition(awaiting_proof, proof_sent) — SLA clock starts (§37.1)

    alt Customer approves
        C->>API: POST /store/proofs/{token}/respond { approve }
        API->>API: transition(proof_sent, proof_approved)
        Note over API: Timestamped. This record is the evidence<br/>in any later dispute (§43.3).
    else Customer requests a change
        C->>API: POST /store/proofs/{token}/respond { request_change }
        alt Fewer than three rounds used
            API->>API: transition(proof_sent, proof_change_requested) → awaiting_proof
            API->>Q: Back into the queue, round + 1
        else Three rounds used
            API-->>C: 409 proof_rounds_exhausted
            API->>Q: Escalate to a call — never a fourth proof (§37.3)
        end
    else No response
        SCH->>MSG: Chase at 24h
        SCH->>MSG: Chase at 72h
        SCH->>API: Cut-off reached
        API->>API: Guard: both chases sent? If not, refuse.
        API->>API: transition(proof_sent, proof_response_cut_off_reached)
        API->>API: → cancelled_no_response + refund
        Note over API: DECISIONS.md C1 — §43.3 over §14.5.<br/>"Never guess and produce."
    end
```

---

## 4. Production, including the embroidery path

Decision **D3**, drawn — the path §14.3 assumed away.

```mermaid
sequenceDiagram
    autonumber
    participant API as Backend
    participant W as Render worker
    actor P as Production
    actor DG as Digitiser
    participant DB as PostgreSQL

    API->>API: transition(proof_approved, production_started)
    Note over API: THE guard. For a personalised order this is<br/>the only edge into in_production (§43.3).
    API->>DB: Lock print file · freeze design · consume production_capacity

    alt artefact_type = print_raster or print_vector
        API->>W: Generate artefact
        W->>W: ICC profile · CMYK · bleed · safe margins · LICENSED embedded fonts (G4)
        W->>DB: production_artefact (generated_by = renderer)
    else artefact_type = embroidery_stitch
        API->>DB: Create digitising_task (D3)
        Note over API,DB: No renderer can produce a DST/PES/EXP.<br/>Digitising is a licensed, partly manual craft step.
        DG->>DG: Digitise from the approved proof
        DG->>API: Upload stitch file
        API->>DB: production_artefact (generated_by = staff_upload), versioned against the proof
    end

    P->>API: Download artefact
    API->>DB: artefact_download row — actor, time, ip (§27.3)
    P->>P: Produce
    P->>API: QC against the §36.3 checklist

    alt QC passes
        API->>API: transition(in_production, qc_passed) → ready_to_pack
    else QC fails
        API->>API: transition(in_production, qc_failed) → remake
        API->>DB: qc_record with failed_checks — the §0.5 remake rate gets a CAUSE
        Note over API: How an order leaves `remake` is not in §43.3.<br/>See docs/archive/OPEN_QUESTIONS.md OQ1.
    end
```

**For a teddy, the proof is a rendered simulation, and QC compares the physical stitch-out to the
approved proof — not to a file.** That sentence is the whole of D3's operational consequence.

---

## 5. Shipment and delivery

```mermaid
sequenceDiagram
    autonumber
    actor S as Staff
    participant API as Backend
    participant SR as Shiprocket
    participant MSG as Email (D15 — WhatsApp deferred)
    actor C as Customer

    S->>API: transition(ready_to_pack, packed)
    Note over S,API: Packing standard §36.4.<br/>If hide_invoice is set, the invoice does NOT travel with the parcel (§8.1).
    S->>API: Request label
    API->>SR: Create shipment
    SR-->>API: AWB + label
    S->>API: transition(packed, handed_to_courier) → shipped
    API->>MSG: Tracking

    SR->>API: POST /hooks/shiprocket (delivery)
    API->>API: Verify signature · dedupe by provider event id · safe to replay (§27.2)
    API->>API: transition(shipped, delivery_confirmed) → delivered
    API->>API: Schedule review request (§23.1)
    API->>MSG: Review invite — verified purchase only
    MSG->>C: "How was it?"
```

---

## What every one of these has in common

- **No screen writes `lifecycle_state`.** Every state change above is a call into
  `@tmm/order-lifecycle`, and the API surface for it is one endpoint that takes an *event*
  (`POST /admin/orders/{id}/transition`).
- **Every transition writes `audit_log`** — including the refusals, and including the ones performed
  by the system rather than a person (§43.3).
- **Every inbound webhook is signature-verified and deduplicated** by provider event id before it is
  allowed to mean anything (§27.2, §43.4).
- **Every long-running step is a queued job**, never work done inside a web request (§27.2).

---

## Change log

| Date | Change |
|---|---|
| 2026-07-28 | Created. The five flows §43.2 asks for, with the C1, C3, D3 and D4 rulings drawn in. |

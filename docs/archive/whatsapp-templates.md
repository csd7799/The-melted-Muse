# WhatsApp message templates — draft for BSP submission

**Task:** roadmap `E0.12` · **Gap:** `G10` · **Risk:** `R4` · **Improvement:** `I12`

> ## ⏸️ DEFERRED — do not submit
>
> **WhatsApp is out of Phase 1** by owner ruling **D15** (2026-08-07): *"skip whatsapp for now."*
> Email is the sole automated channel at launch. **Nothing below is submitted to a BSP, and no
> launch flow may depend on a WhatsApp send.**
>
> **These drafts are kept, not deleted.** They are finished, they follow Meta's mechanical rules,
> and the day WhatsApp is wanted the only remaining work is owner review and submission — which is
> exactly the position improvement **I12** existed to reach. Deleting them would throw away the one
> thing that shortens a lead time nothing else can shorten.
>
> **Reversing takes calendar, not code.** Approval runs days to weeks at the BSP. If WhatsApp is
> wanted for launch, submission must start before **S5**, not when the build is finished.
>
> **Click-to-chat is unaffected.** A published `wa.me` link and the number in §15.2's trust set need
> no BSP, no template and no API. What is deferred is the automated Cloud API send.

**Why this was drafted in Sprint 0 anyway:** approval takes days to weeks and is outside our
control. Roadmap §7 put it in Sprint 0 for that reason, regardless of where the code had got to —
and that sequencing is what makes deferral a cheap decision now rather than an expensive one later.

---

## Rules these drafts already follow

Meta rejects templates for mechanical reasons far more often than for content. Each of these has
been applied to every draft below, so a rejection should mean a content judgement, not a formatting
slip:

| Rule | Applied |
|---|---|
| **Category** | All **UTILITY**. Every one is triggered by a transaction the customer initiated. None contains an offer, a discount, or a cross-sell — §23.2: *"a promotional WhatsApp broadcast is how a brand gets blocked"* |
| No variable at the very start or end of the body | Every body opens and closes with literal text |
| No two variables adjacent | Checked — all separated by literal text |
| Variables numbered from `{{1}}`, in order, no gaps | Checked |
| No newline, tab or 4+ consecutive spaces inside a variable | Sample values are single-line |
| Body ≤ 1024 chars · header ≤ 60 · footer ≤ 60 | All well inside |
| Sample values required at submission | Given for every variable |
| URL button dynamic suffix is a single `{{1}}` | Used for the signed proof token |
| Template name: lowercase, digits, underscores | Checked |

**Language:** `en` submitted first. Hindi (`hi`) is a Phase 2 addition, not a launch blocker —
but note that a template approved in `en` does **not** carry its approval to `hi`; each locale is
reviewed separately, so budget the same lead time again if Hindi is wanted.

**The 24-hour window rule** is why these exist at all: outside an open customer-service window we
may only send an approved template. Every message below is sent to a customer who may have been
silent for days, so none of them can be free-form.

**Email is the guaranteed channel** (architecture §13). If any template here is rejected or a
send fails, the flow must still complete over email. **No pipeline step may depend on a single BSP
approval** — that is risk R4's whole mitigation.

---

## 1. `order_confirmed` — UTILITY

Sent on transition to `paid` (sequence diagram, checkout §58).

**Header** (text): `Order confirmed`

**Body**
```
Hi {{1}}, thank you — we have your order {{2}} and payment is confirmed.

Total paid: {{3}}
Estimated delivery: {{4}}

We will message you at each step. If anything looks wrong, reply to this message and a human will read it.
```

**Footer:** `The Melted Muse`
**Buttons:** URL — `View order` → `https://themeltedmuse.com/order/{{1}}`

| Var | Sample |
|---|---|
| `{{1}}` | `Ananya` |
| `{{2}}` | `TMM-10428` |
| `{{3}}` | `₹2,450` |
| `{{4}}` | `Tuesday, 12 August` |
| Button `{{1}}` | `a3f9c2e1` |

> **Delivery date, not duration** (§12.2). The Delivery Promise engine produces a date; this message
> must show that date and not "5–7 days".

---

## 2. `proof_ready` — UTILITY

**The most important template in the system.** Sent on transition to `proof_sent`; the SLA clock
starts here (§37.1). If this one is rejected, the pipeline stalls — which is why the fallback to
email is not optional.

**Header** (text): `Your design is ready to check`

**Body**
```
Hi {{1}}, we have prepared the design for your order {{2}} and we need your approval before we make it.

Please check the spelling, and the photo if you sent one. Once you approve, we start production — and personalised items cannot be changed after that.

If something is not right, tap the same link and tell us what to change.
```

**Footer:** `The Melted Muse`
**Buttons:** URL — `Check my design` → `https://themeltedmuse.com/proof/{{1}}`

| Var | Sample |
|---|---|
| `{{1}}` | `Ananya` |
| `{{2}}` | `TMM-10428` |
| Button `{{1}}` | `8f2b91d4c7a03e5b` |

> **No login** (§14.5, D6). The button carries a signed, single-purpose, expiring token — never a
> guessable order id (§30.1). Requiring a login here would collapse the approval rate and lengthen
> every lead time in the business.
>
> **Spelling is named explicitly** because a misspelled name is the single most common cause of a
> remake, and the customer is the only person who can catch it.

---

## 3. `proof_reminder_first` — UTILITY

Chase 1, sent 24h after `proof_sent` (§43.3).

**Body**
```
Hi {{1}}, just a reminder — your design for order {{2}} is waiting for your approval.

We cannot start making it until you have checked it. It takes about a minute.
```

**Footer:** `The Melted Muse`
**Buttons:** URL — `Check my design` → `https://themeltedmuse.com/proof/{{1}}`

| Var | Sample |
|---|---|
| `{{1}}` | `Ananya` · `{{2}}` `TMM-10428` · Button `8f2b91d4c7a03e5b` |

---

## 4. `proof_reminder_final` — UTILITY

Chase 2, sent 72h after `proof_sent`. **This message must state the consequence**, because the
consequence is now a cancellation and a refund ([ADR 0002](../adr/0002-proof-non-response.md), C1).
A customer who loses an order after two vague reminders has a fair complaint.

**Header** (text): `Last reminder about your order`

**Body**
```
Hi {{1}}, we still have not heard from you about the design for order {{2}}.

We will never make a personalised item you have not approved. So if we do not hear from you by {{3}}, we will cancel this order and refund you in full.

If you still want it, just tap below and approve — that is all it takes.
```

**Footer:** `The Melted Muse`
**Buttons:** URL — `Approve my design` → `https://themeltedmuse.com/proof/{{1}}`

| Var | Sample |
|---|---|
| `{{1}}` | `Ananya` |
| `{{2}}` | `TMM-10428` |
| `{{3}}` | `Thursday, 7 August, 6pm` |
| Button `{{1}}` | `8f2b91d4c7a03e5b` |

> `{{3}}` is the cut-off, currently defaulted to **96h from `proof_sent`** and configurable —
> see [OQ3](OPEN_QUESTIONS.md). It must be a real date and time the customer can act before, and
> during a festive week it will be shorter (§38.3).

---

## 5. `proof_updated` — UTILITY

Sent when a revised proof goes out after a change request. Rounds are capped at three, then the
order escalates to a human (§43.3, E5.7).

**Body**
```
Hi {{1}}, we have made the change you asked for on order {{2}}. Here is the updated design.

Please have one more look and approve it if it is right.
```

**Footer:** `The Melted Muse`
**Buttons:** URL — `Check the update` → `https://themeltedmuse.com/proof/{{1}}`

---

## 6. `order_cancelled_no_response` — UTILITY

Sent on transition to `cancelled_no_response`. This is the message that follows a customer losing
their order — the tone matters, and it must state the refund without being asked.

**Body**
```
Hi {{1}}, we have cancelled order {{2}} because we did not hear back about the design, and we will not make a personalised item without your approval.

Your full refund of {{3}} is on its way and should reach your account within {{4}}.

If this was a mistake, message us — we would be glad to make it for you.
```

**Footer:** `The Melted Muse`

| Var | Sample |
|---|---|
| `{{1}}` | `Ananya` · `{{2}}` `TMM-10428` · `{{3}}` `₹2,450` · `{{4}}` `5–7 working days` |

---

## 7. `order_shipped` — UTILITY

**Body**
```
Hi {{1}}, your order {{2}} is on its way.

Courier: {{3}}
Tracking number: {{4}}
Expected delivery: {{5}}
```

**Footer:** `The Melted Muse`
**Buttons:** URL — `Track my order` → `https://themeltedmuse.com/order/{{1}}`

---

## 8. `order_delivered` — UTILITY

**Body**
```
Hi {{1}}, your order {{2}} has been delivered.

We hope it is exactly what you pictured. If anything is not right, reply here and we will sort it out.
```

**Footer:** `The Melted Muse`

> **No review request in this template.** The review invite is a separate, later message to
> verified purchasers only (sequence diagram §246), and bundling it here would turn a UTILITY
> template into something Meta can read as marketing.

---

## 9. `payment_recovery` — UTILITY

Sent on `payment_failed`. §18.2: the cart and the personalisation are never lost.

**Body**
```
Hi {{1}}, your payment for order {{2}} did not go through, so we have not taken any money.

Your design and everything in your basket are saved. You can finish the payment whenever you are ready.
```

**Footer:** `The Melted Muse`
**Buttons:** URL — `Complete my payment` → `https://themeltedmuse.com/checkout/{{1}}`

---

## Submission checklist

**Frozen by D15 — none of this runs in Phase 1.** Kept as the reversal procedure: this is the list
to work through if WhatsApp is reinstated, and it is why reinstating it is measured in weeks.

- [ ] Owner reviews wording — **tone must match §6.6's microcopy**, not this draft's default voice
- [ ] Meta Business Manager verified; WhatsApp Business Account created (E0.13)
- [ ] Display name and brand approved — note this is gated on **E0.2 brand-name clearance**
- [ ] All nine submitted in `en`, category **UTILITY**
- [ ] `proof_ready`, `proof_reminder_final` and `order_cancelled_no_response` submitted **first** — they are the pipeline-critical three
- [ ] Rejections logged with Meta's stated reason before resubmitting; a second rejection on the same template restarts the clock
- [ ] Email equivalents built in parallel so no flow depends on approval landing (risk R4)

## Consent

Every send is checked at dispatch against `consent_record` (architecture §5.5, §13). These are all
**transactional** — they run on the transactional consent captured at checkout, not on marketing
consent, and they must never carry a promotion. WhatsApp *marketing* consent is a separate,
independently withdrawable record and none of the templates here may use it.

## Change log

| Date | Change |
|---|---|
| 2026-07-28 | Drafted. Nine UTILITY templates covering order, proof and payment flows. Not yet submitted. |
| 2026-08-07 | **Deferred out of Phase 1** by owner ruling **D15**. Not submitted, and no launch flow depends on a send. Drafts retained unchanged as the reversal path; email carries every §23.1 message at launch. |

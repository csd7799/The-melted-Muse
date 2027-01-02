# D15 — WhatsApp deferred, and the two dependencies that went with it

**Status: ✅ COMPLETE as a ruling; the consequences it creates are ⬜ unstarted.** The decision is
made, propagated to every document that asserted the opposite, and — since `@tmm/messaging` landed —
**enforced in code by a registry and a test** rather than only written down. What has *not* happened
is the work the ruling creates: email is now the only automated channel, and nothing has yet been
done about the sending domain that makes it reliable. See §6.

**Ruling:** [`DECISIONS.md`](../architecture/DECISIONS.md) **D15** — *"WhatsApp Cloud API is out of Phase 1.
Email is the sole automated channel at launch."*
**Owner instruction:** *"skip whatsapp for now"* — 2026-08-07.
**Roadmap tasks re-scoped:** `E0.12` (deferred), `E0.13` (partially satisfied), `E5.6`, `E7`, `E10`, `E11`.
**Risks:** **R4** closed · **R14** opened.
**Related:** [ADR 0002](../adr/0002-proof-non-response.md), [ADR 0005](../adr/0005-supabase-evaluated.md),
[`docs/archive/whatsapp-templates.md`](whatsapp-templates.md).

---

## 1. What was actually being asserted, and was no longer true

Nine files across the repository stated, in the present tense, that WhatsApp approval was pending
and that the proof loop was waiting on it. That claim had a calendar attached to it, which is what
made it dangerous to leave standing:

| Where | What it said |
|---|---|
| [`README.md`](../../README.md) | *"the one Sprint 0 task with a calendar dependency outside the team… it should start this week"* |
| [`docs/archive/whatsapp-templates.md`](whatsapp-templates.md) | *"Status: Drafted, not submitted. Owner review then submit to the BSP."* |
| [`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md) §7 | A seven-line dependency spine whose seventh line was *"WhatsApp template approval (BSP, external) ──► E11 ──► proof loop"* |
| [`docs/secrets.md`](../secrets.md) | *"E0.12 templates are already drafted and awaiting approval"* |
| [ADR 0004](../adr/0004-launch-window.md) | *"Submit in Sprint 0 regardless of launch date"* |

The risk register had **R4** open against template *rejection*, and **G10** open against the
approval *lead time*. Both described a dependency the project had decided not to take.

**The failure this record exists to prevent** is the quiet one: a repository that still names an
external blocker after the blocker has been removed teaches every future reader to plan around it.
Somebody schedules Sprint 5 around a BSP that was never contacted.

---

## 2. Why the deferral was cheap, and why that was not luck

The architecture had already refused to let WhatsApp become load-bearing, in three separate places
written by three different concerns:

| Where | What it had already committed to |
|---|---|
| §23.1 / [architecture](../architecture/TECHNICAL_ARCHITECTURE.md) | Email is the **guaranteed** channel; WhatsApp is **additive** |
| Risk **R4**'s mitigation | *"keep email as the guaranteed proof channel so the pipeline never depends on a single BSP approval"* |
| [ADR 0002](../adr/0002-proof-non-response.md) | The chase sequence *"must never be the only attempt"* on WhatsApp |
| **D6** | The proof link carries **no session** — signed, expiring, single-purpose |

So deferring WhatsApp removed **a channel, not a mechanism**. D6 is the load-bearing one: because a
proof link was never allowed to depend on being opened on a logged-in phone, the same token works
identically in an email. Had proof approval been built on a WhatsApp session, this ruling would have
been a rewrite instead of a configuration.

**This is what a mitigation written in Sprint 0 is worth.** R4's mitigation was a sentence nobody had
to act on for months. It is the reason the answer to *"can we skip WhatsApp?"* was a day of
documentation rather than a re-planned sprint.

---

## 3. Where the ruling lives now

### In code — the part that will still be true when this file is forgotten

[`packages/messaging/src/channels.ts`](../../packages/messaging/src/channels.ts) holds a
`CHANNEL_REGISTRY` in which **WhatsApp is a disabled row, not a deleted concept**:

- `enabled: false`, with a `deferral` string naming D15, what reverses it, whose lead time it is,
  and that click-to-chat is unaffected.
- `assertChannelEnabled()` throws that text rather than *"channel not supported"* — because the
  person who hits it in six months needs to learn it was a decision, not a gap.
- `guaranteedChannel()` **throws unless exactly one enabled channel is guaranteed.** Two guaranteed
  channels is the failure where each flow assumes the other covers it and neither does.

`channels.test.ts` asserts all of it, including that the deferral text still matches `/D15/`.

### In the documents

| File | Change |
|---|---|
| [`DECISIONS.md`](../architecture/DECISIONS.md) | **D15** in full, with reversal cost; **I12** struck as superseded; two change-log rows |
| [`docs/archive/whatsapp-templates.md`](whatsapp-templates.md) | ⏸️ **DEFERRED — do not submit** banner; submission checklist frozen as the reversal procedure |
| [`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md) | E0.12, E0.13, E5.6, E7, E10, E11; **G10** closed; **R4** closed; **R14** opened; dependency spine rewritten |
| [`TECHNICAL_ARCHITECTURE.md`](../architecture/TECHNICAL_ARCHITECTURE.md) | Stack table, notification-channel table, and a note making the `NotificationChannel` port explicitly load-bearing |
| [`docs/secrets.md`](../secrets.md) | WhatsApp BSP struck; a **Resend** row added carrying SPF/DKIM/DMARC |
| [ADR 0002](../adr/0002-proof-non-response.md), [ADR 0004](../adr/0004-launch-window.md) | Amended in place with dated notes, not rewritten |
| [`docs/architecture/sequence-diagrams.md`](../architecture/sequence-diagrams.md) | Three channel labels |
| [`packages/checkout/src/recovery.ts`](../../packages/checkout/src/recovery.ts) | Contract note on `has_whatsapp` — **no behaviour change** |

---

## 4. Decisions worth knowing

**The templates are kept, not deleted.** Improvement I12 existed to make BSP approval a calendar item
rather than a Sprint 4 surprise. A finished draft sitting ready is that purpose honoured — deleting
the drafts would throw away the only thing that shortens a lead time nothing else shortens.

**`has_whatsapp` in `planRecovery()` was documented rather than defaulted off.** The temptation was
to edit `DEFAULT_RECOVERY_POLICY` and drop WhatsApp from `first_attempt_channels`. That was refused:
a temporary channel outage belongs in *reachability*, not in a policy constant somebody then has to
un-edit. What was added is the contract — **`has_whatsapp` means "we can send on WhatsApp", not "we
have a phone number"** — because reading it the other way schedules a send into a channel with no
adapter, which is the exact dead-letter that type was written to prevent, reached from the other
direction. E7's caller does not exist yet, so this had to be stated before it does.

**Click-to-chat was explicitly carved out.** §15.2's trust set publishes a WhatsApp number. A `wa.me`
link needs no BSP, no template and no API. Deferring the Cloud API is not deferring WhatsApp as a way
for a customer to reach a human, and the distinction is stated in four files because it is exactly the
kind of thing that gets over-applied by a careful reader.

**R4 was closed and R14 opened rather than R4 being edited.** The risk did not shrink; it changed
identity. *"A BSP might reject a template"* and *"a spam-foldered proof email ends in a C1 cancel-and-
refund the customer never saw"* are different failures with different owners and different
mitigations. Editing R4 in place would have hidden that a new one was created.

---

## 5. What is deliberately not done

- **The nine templates are not withdrawn or deleted.** See above.
- **`consent_record` keeps all three §30.3 consents**, including WhatsApp marketing. The column is
  free today; a migration later is not.
- **The `Channel` type keeps its WhatsApp member.** Removing it would delete the channel *dimension*
  from the type system and make reinstatement a schema change rather than a flag.
- **No adapter was written, and no port was collapsed to email.** The `NotificationChannel` port is
  now doing real work with a single channel behind it, which is the moment it is cheapest to hold and
  easiest to lose.

---

## 6. What must be executed before the email-only pipeline is trustworthy

None of this is code. All of it is now on the critical path, because there is no second channel.

1. **Provision the Resend account** and add the API key to each environment group (E0.13, still open).
2. **Publish SPF, DKIM and DMARC** for the sending domain. Until these exist, transactional mail from
   a new domain is a coin flip.
3. **Warm the sending domain** before the first real order, not during launch week.
4. **Send every §23.1 message to a real inbox on a real phone** and confirm none lands in spam —
   Gmail and at least one other provider. This is §32.1 item 2, and [`launch-checklist.md`](launch-checklist.md)
   already tracks it as ⛔ blocked on E11.
5. **Instrument bounce and open rate on `proof_ready` specifically.** It is the one message that asks
   the customer to act, and the only one whose non-delivery ends in a refund.
6. **Publish the WhatsApp number** as click-to-chat in the §15.2 trust set, so a customer who cannot
   find their proof email has a human path that does not require a BSP.

Items 2–4 are the substance of risk **R14** and should be treated as E11 scope, not E12 polish.

---

## 7. What was verified, and what could not be

**Verified by reading:** every file that asserted a pending BSP submission now states the deferral,
and a repository-wide search for *"awaiting approval"*, *"submit for BSP"* and *"calendar dependency"*
returns only the change-log entries that record the deferral itself.

**Verified against the live web, 2026-08-08** (for [ADR 0005](../adr/0005-supabase-evaluated.md), §8
below): Neon's supported-region list and Supabase's.

**Verified by running, 2026-08-08:**

| Check | Result |
|---|---|
| `check-references` — every cited path resolves | **13/13 pass.** This is the gate that would have caught the new record's links |
| Full pure-domain suite across `packages/**`, `apps/workers`, the storefront's rules and `scripts/` | **1,736 of 1,736 pass**, 417 suites, ~13.6s |
| `apps/workers` alone | **38 of 38 pass** — including the BullMQ-backed queue |
| `tsc --build` across every project | **Clean**, exit 0 |

That includes `packages/messaging/src/channels.test.ts`, which is the part of D15 that enforces
anything: WhatsApp disabled with a deferral string still matching `/D15/`, and `guaranteedChannel()`
throwing unless exactly one enabled channel is guaranteed.

### The tooling fault recorded elsewhere is misdiagnosed

§7.1's re-check table and §7 of [the E7 record](e7-cart-checkout-payments.md) both record
`apps/workers` as unable to load `bullmq`, attribute it to *"a broken local install"*, and prescribe
*"a local `npm ci` is the fix"*. **That diagnosis does not hold.**

`node_modules` is present and intact. The actual fault is that the shell's default Node is
**20.20.2**, and the suites require **22.6+** for `--experimental-strip-types`. On Node 20 the runtime
rejects the flag before a single test loads — `node: bad option` — so *nothing* runs, and the failure
presents as whichever workspace was being looked at. Under the Node **24.13.0** already installed on
this machine, with no reinstall of anything, all four checks above are green.

**The fix is `nvm use 24`, not `npm ci`.** This is worth correcting rather than leaving, because the
prescribed remedy is a twenty-minute reinstall that would not have worked, and a suite that appears
broken for a reason nobody can reproduce is how a team stops believing it.

---

## 8. Two dependencies re-scoped alongside it

**Razorpay account exists** (owner, 2026-08-07). E0.13 is partially satisfied and the KYC lead time
is off the S4 critical path. **The account is not the integration:** `guardPaymentSignatureVerified`
refuses without the **webhook signing secret**, so sandbox keys and that secret are still owed before
E7's goal can be demonstrated.

**Supabase evaluated and deferred** — [ADR 0005](../adr/0005-supabase-evaluated.md). Raised as a backend
option; the framing needed correcting first, because **Supabase is not a commerce engine** and Medusa
is already the backend. The real question was Postgres and storage under Medusa, replacing Neon and
R2. Deferred, not rejected.

The check that ADR 0005 turned on was run: **Neon has no India region** and has not announced one —
its nearest is the Singapore region already in use. Supabase does have `ap-south-1` (Mumbai). So
[ADR 0003](../adr/0003-hosting-platform.md)'s two accepted costs — ~40–60ms latency and weaker residency
— are **structural, not temporary**: they cannot be resolved by changing a region on the current
provider. One consequence is actionable now rather than at the trigger: **§9.2's privacy policy must
be written for Singapore** (E10 scope), not drafted for Mumbai and corrected later.

---

## 9. Open questions this did not close

- **OQ3 — the chase cut-off hour** is unchanged and now matters more: with one channel, the 96h
  scheduler default is the entire margin between a missed email and a refund.
- **§42.1 #2 — launch date.** If a festive window is committed, WhatsApp's BSP lead time becomes a
  reason to reinstate it early rather than late; D15's *"submit before S5"* is the boundary.
- **Whether WhatsApp returns at all** is a post-launch measurement, not a plan. The trigger is proof
  approval rate, and nothing currently measures it because no proof has ever been sent.

---

## 10. Files

**New**
```
docs/adr/0005-supabase-evaluated.md
docs/archive/d15-whatsapp-deferred.md
```

**Changed**
```
DECISIONS.md                        D15, I12 struck, two change-log rows
IMPLEMENTATION_ROADMAP.md           E0.12, E0.13, E5.6, E7, E10, E11, G10, I12, R4, R14, spine
README.md                           Sprint 0 table, WhatsApp paragraph
TECHNICAL_ARCHITECTURE.md           stack table, channel table, NotificationChannel port note
docs/archive/whatsapp-templates.md          deferral banner, frozen checklist, change-log row
docs/secrets.md                     WhatsApp struck, Resend row added
docs/architecture/sequence-diagrams.md           three channel labels
docs/adr/0002-proof-non-response.md dated amendment
docs/adr/0003-hosting-platform.md   Neon-has-no-Mumbai finding, ADR 0005 cross-reference
docs/adr/0004-launch-window.md      dependency chain struck
docs/adr/README.md                  ADR 0005 index row
packages/checkout/src/recovery.ts   has_whatsapp contract note (comment only)
```

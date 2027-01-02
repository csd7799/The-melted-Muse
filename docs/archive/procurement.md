# P2 — procurement: five things that are account actions, not engineering

**Opened 2026-08-15.** P2 is second in the *build* queue and, like [P4](owner-track.md), it starts on
the calendar rather than on the board. **Nothing on this page is code.** Every item has a lead time
that is already running, which is why all five start in parallel today — against code that is not
ready for them — rather than on the day the code is.

Each one is already recorded somewhere: in [`secrets.md`](../secrets.md), in the E4 and E7 records, in
the roadmap's risk register, in `TECHNICAL_ARCHITECTURE.md`'s stack table. What has been missing is
the list itself. **A dependency written down in five documents is a dependency nobody is holding.**

**It does not own any status.** The per-epic records keep the engineering detail and their own
"what must be executed" lists stay the source of truth; [`launch-checklist.md`](launch-checklist.md)
keeps the evidence cells. This is the procurement view of the same facts.

One rule carries over from `IMPLEMENTATION_ROADMAP.md` §7.1, and it is why every section below ends
the way it does: **an account existing is not the same claim as the thing working.** *"Razorpay
account created"* was true on 2026-08-07 and unblocked nothing.

---

## The five, in one table

| # | Item | Owner | Blocks | Lead time | State |
|---|---|---|---|---|---|
| **P2.1** | **Razorpay sandbox credentials** — key pair + the separately issued webhook signing secret | Owner † | 7 of E7's 13 items; **S4's goal** | None. The account exists; this is a dashboard visit | ◐ Account ✅, credentials ⬜ |
| **P2.2** | **Malware scanner** (**G11**) — provision ClamAV | Tech lead † | E4 §6 step 2, and every upload past §14.4 step 3 | A worker service, its image, and a signature-refresh path | ⬜ Unchosen |
| **P2.3** | **Image processor** (**OQ23**) — `sharp` + HEIF, and the **HEVC licensing** answer | Tech lead, owner signs † | E4 §6 step 4; every HEIC upload | The licensing answer, which is not ours to write | 🟠 Open since 2026-07-29 |
| **P2.4** | **Moderation vendor** (**I5**) | Owner signs the price † | E4.4 | Vendor selection and a per-image price | ⬜ Unchosen |
| **P2.5** | **SPF/DKIM/DMARC + a warmed sending domain** (**R14**) | Tech lead | E11 §6 step 9; **the whole proof loop** | **Reputation.** DNS is an afternoon; the warm-up is days ([`launch-checklist.md`](launch-checklist.md)) | ⬜ Not started |

**† Proposed, not ruled.** Only **P2.5's** owner is written down anywhere: `IMPLEMENTATION_ROADMAP.md`'s
R14 row names the tech lead. The other four are this page's suggestion and are marked as such, because
an unmarked name in an owner column is indistinguishable from a decision somebody took — and this
register exists to stop a dependency being one nobody is holding, not to invent a holder for it.
Confirm them and the daggers come off.

**P2.5 goes first**, and for a reason unlike the others' — the other four are done when somebody
finishes them, and a sending domain's reputation is done when enough calendar has passed. It cannot
be compressed later by caring more.

---

## P2.1 — Razorpay sandbox credentials

**Not work. An account action.** [`secrets.md`](../secrets.md) records the account as existing since
2026-08-07, so KYC is off the critical path. What remains is the key pair and — separately — the
**webhook signing secret**, which Razorpay issues *per webhook endpoint* in their dashboard rather
than per account. That is precisely why creating the account did not produce it.

Three variables, all already documented in
[`apps/backend/.env.example`](../../apps/backend/.env.example) and none of them set: `RAZORPAY_KEY_ID`
(publishable by design — hosted fields are what keep PCI scope at SAQ-A, §30.2),
`RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`.

**It blocks items 3, 4, 7, 8, 9, 11 and 12** of
[`e7-cart-checkout-payments.md`](e7-cart-checkout-payments.md) §5 — seven of thirteen — and with them
S4's goal. The other six are blocked on a `DATABASE_URL` instead, which is a different person's
afternoon; that record already partitions them, *"because the two are procurable independently and by
different people."*

The third variable is the one that matters and the one most likely to be treated as an optional
extra: §43.4 makes an unverified webhook **not a payment event**, and `guardPaymentSignatureVerified`
refuses without it. A key pair with no signing secret buys a checkout that opens and a payment that
is never confirmed.

**Done looks like:** a sandbox `payment.captured` that arrived, verified, and was then redelivered
from the dashboard to confirm it replays the stored response rather than acting twice.

---

## P2.2 — Malware scanner (G11)

§14.4 step 3, which the specification itself calls **non-negotiable**. The technology is not the open
question — `TECHNICAL_ARCHITECTURE.md` §3 names **ClamAV in a Render background worker on the upload
queue**. The provisioned instance is. The port
[`tmm_malware_scanner`](../../apps/backend/src/lib/asset-pipeline/ports.ts) is declared and unbound.

It blocks more than its own step. §14.4's ordering is enforced from persisted facts, so there is no
path that records step 4 while step 3's fact is absent: **an unprovisioned scanner halts every
upload**, not just dangerous ones.

**One property the provisioned thing must have**, and it is worth handing to whoever provisions it
because it is a deployment property rather than a code one: the adapter **must throw when it cannot
scan, and never return clean.**
[`e4-personalisation-studio.md`](e4-personalisation-studio.md) §4 states the failure exactly — a port
returning `{ infected: false }` on a timeout *"converts an outage into a period during which §14.4
step 3 did not happen, silently, on every upload, with no column that would later show it."* A
scanner behind a health check that fails open is worse than no scanner, because the row will say it
passed.

**Done looks like:** an EICAR test file uploaded and halted at step 3, and a clean file placed beside
it reaching step 4.

---

## P2.3 — Image processor (OQ23)

`sharp` with HEIF support, and the **HEVC licensing question** underneath it. Raised 2026-07-29 by
resolving OQ21, and **load-bearing since 2026-08-07** rather than theoretical: HEIC has been the
iPhone camera default since iOS 11, so a HEIC upload today reaches step 7 and halts there.

**Two answers unblock this and only one is a purchase.** Settle the licence and install the codec;
*or* accept that HEIC halts at step 7 and write the customer-facing remedy. What cannot continue is
the present state, where the halt exists, the remedy is unwritten, and nobody has ruled which of the
two is the plan. The engineering is small either way — **the decision is the lead-time item**, which
is why it sits here and not on a sprint board.

The cost of getting it wrong is already instrumented rather than argued: the studio's `_upload` event
reports the pipeline's halt code rather than a boolean, precisely so `transcode_unavailable` **on a
fifth of uploads** is distinguishable from people renaming files.

**Done looks like:** a photograph taken on an iPhone, unedited, reaching `ready` — or a ruled
decision, a written remedy, and OQ23 closed against it.

---

## P2.4 — Moderation vendor (I5)

Automated pre-moderation ahead of human review, priced per image. §30.3's reason is **duty of care**
rather than UX: these uploads are frequently of children, and the point is that staff are not the
first to see illegal content. **C3 keeps the decision with a human** (§30.4) — so what is being
bought is a screen, not a judge.

**The port constrains what can be bought**, and this is the sentence to take to a vendor call: it
returns **raw category scores and makes no decision**. Every threshold lives in
[`moderation.ts`](../../packages/personalisation-core/src/moderation.ts), including the deliberate
asymmetries — nothing auto-rejects on its own score, `minor_present` never flags and never reaches a
reviewer, and the single exception escalates. **A vendor that returns a verdict rather than scores
does not fit the port**, and reshaping one to look like scores would move this project's most
carefully reasoned file into somebody else's pricing tier.

The absence is not a security hole today: an unavailable classifier fails closed to `flagged`. But
*everything flagged* carries the same information as no classifier at all, with the staff exposure
§30.3 wanted to prevent still fully in place.

**Done looks like:** a known-benign image scoring and passing, and a flag in the proofing queue that
came from a score rather than from the fail-closed default.

---

## P2.5 — SPF, DKIM, DMARC, and a warmed sending domain (R14)

**Launch-critical, not hygiene**, and the roadmap says so in as many words. **D15** deferred WhatsApp
out of Phase 1, which made email *the only automated channel*; **R14** is what that costs. A
spam-foldered proof is a silent failure that ends in a **C1 cancel-and-refund the customer never saw
coming** — not a missed notification, but a cancelled order and a returned payment, caused by a DNS
record.

The DNS half is an afternoon and is not secret; [`secrets.md`](../secrets.md) tracks it beside the
Resend key anyway, because the two gate the same thing. **The warm-up is the part with real lead
time** — [`launch-checklist.md`](launch-checklist.md) puts it at **days**, and that figure is its
own rather than this page's. It is why this goes first regardless of the number: sending volume ramps
against a reputation that accrues by the calendar, and it cannot begin retroactively once the orders
are real.

The code half of R14 is already closed and waits on none of this — a hard bounce **outranks even the
proof email and escalates**, so a person telephones the customer rather than a cancellation arriving
unexplained. That covers a bounce. **It does not cover a spam folder**, which produces no bounce and
no signal at all. The DNS records *are* the mitigation; the escalation is only the backstop.

**Done looks like:** one real email sent through Resend on the warmed domain with SPF, DKIM and DMARC
all passing — [`e9-e11-discovery-content-messaging.md`](e9-e11-discovery-content-messaging.md) §6
step 9.

---

## Why storage is not a sixth row

**minio covers the object store locally.** [`docker-compose.yml`](../../docker-compose.yml) has run a
minio service since E0.9, and it is there deliberately as a stand-in for S3 rather than a local
filesystem driver — *"so the upload pipeline is exercised properly rather than bypassed with a local
filesystem driver that hides the signing step."* Signed URLs behave the same way. Separately,
**Cloudflare R2 is already the named production provider** (`TECHNICAL_ARCHITECTURE.md` §3, and the
provisioning table in [`secrets.md`](../secrets.md)).

So `tmm_object_store` is **not waiting on an approval** the way G11, OQ23 and I5 are. There is a
decision, a production vendor, and a local environment that exercises the real signing path. **E4's
four unbound edges are three procurement items and one engineering task** — which is the whole reason
this page has five rows and not six.

**What that does not make it is done.** The R2 access key, secret and bucket names are unprovisioned;
the adapter and the real `UploadSigner` are unwritten; and the signature must still bind
`Content-Type` **and** `Content-Length`, expire in `UPLOAD_URL_TTL_SECONDS`, and write into a
`quarantine/` prefix that is not publicly readable. That is E4 §6 item 1 either way. The distinction
drawn here is only about **who is blocked** — and for storage, nobody is waiting for a meeting.

---

## Two purchases that are on P4 instead

[`owner-track.md`](owner-track.md) **P4.4** carries the digitising supplier (**R2**) and the font
licences (**R5**). Both are procurement in the plain sense and neither belongs here: their clock is
the owner's calendar rather than a vendor queue, their deadline is S4 rather than the upload
pipeline, and R2's supplier **is the runtime** for the embroidery artefact path rather than an
adapter behind a port. They are named here so that *"where is the procurement list"* has one answer
and not two.

---

## What this page is not

It is not a claim that any of these is in progress. Every section ends in a *done looks like* and not
one of them is *"an account was created"* — because that sentence was already true of Razorpay on
2026-08-07, while seven of E7's thirteen items stayed blocked for the eight days after it.

---

*Referenced by [`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md) §10 and its E7 status
line, [`PROJECT_STATUS.md`](PROJECT_STATUS.md) §1, §3 and §6,
[`e4-personalisation-studio.md`](e4-personalisation-studio.md), and
[`launch-checklist.md`](launch-checklist.md)'s third calendar dependency. Sibling page:
[`owner-track.md`](owner-track.md) — P4, the four items whose clock runs outside the team. Gap **G11**,
improvement **I5**, question **OQ23** and risk **R14** are the register entries these five items
discharge; the dated line in [`OPEN_QUESTIONS.md`](OPEN_QUESTIONS.md) records what collecting them
corrected. **Update the State column in the same PR as the credential, never afterwards.**

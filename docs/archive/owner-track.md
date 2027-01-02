# P4 — the owner track: four things whose clock runs outside the team

**Opened 2026-08-15.** P4 is fourth in the *build* queue and first on the *calendar*. Nothing on this
page is code, none of it can be compressed by working harder, and every item has a lead time that is
already running whether or not anyone has started it.

The decision is not new. `DECISIONS.md` **S5** already ruled that the §42.2 parallel owner track
*"is starting now, not in Sprint 5"*, and [ADR 0004](../adr/0004-launch-window.md) asked for two of the
purchases below in Sprint 0. What has been missing is the list itself — one page naming what to
book, what to buy, what to shoot, and what each one unblocks. This is that page.

**It does not own any status.** [`launch-checklist.md`](launch-checklist.md) keeps the evidence cells
and stays the source of truth; the per-epic records keep the engineering detail. This is the calendar
view of the same facts.

**It is not the only page of its kind.** [`procurement.md`](procurement.md) — P2 — carries the five
vendor and credential items that block engineering rather than the calendar. The split is by whose
queue the item sits in, not by how much it costs: **P4.4 below is a purchase and stays here**,
because its deadline is S4 and its supplier is the runtime for the embroidery path.

**None of the four has a log in [`docs/evidence/`](../evidence/), and that is correct rather than an
omission.** That directory holds append-only logs for procedures *we* perform — the restore drill,
the load run, the keyboard and screen-reader pass. P4's outputs are a delivered shoot, an owner's
written text, a vendor's report and a licence file: artefacts produced elsewhere and *named* in the
launch checklist's evidence cells, not runs with a row per attempt.

---

## The four, in one table

| # | Item | Owner | Blocks | Lead time | State |
|---|---|---|---|---|---|
| **P4.1** | **Product photography** — five shots per product, *plus a measurement taken off the shot* | Owner + photographer | §7.1's publish gate → every product going live; **S2's goal** | Weeks. §41.1 names it the most common cause of a delayed launch | ⬜ Not started |
| **P4.2** | **Brand story and product copy** (R12, Critical) | Owner | E10, the launch trust set, the About page | Owner's own writing time — unschedulable by anyone else | ⬜ Not started |
| **P4.3** | **Book the penetration test** | Owner | §32's launch gate; **S6's goal** | Vendor booking + scoping + the report + **a remediation window** | ⛔ Not scheduled |
| **P4.4** | **Digitising supplier (R2) and font licences (R5)** | Tech lead / designer, owner signs | The embroidery artefact path; commercial print + stitch output. Needed **before S4** | Two purchases, each with a procurement cycle | ⬜ No record in this repository |

**P4.1 goes first** — it is the only one of the four that another item waits on. P4.2's alt text is
written against delivered shots, and §7.1's gate holds every product back until the five exist.

**P4.3 is the one that gets started last and should not be.** The other three announce themselves
by blocking something visible; an unbooked penetration test blocks nothing at all until the week it
is needed, and then it blocks the launch.

---

## P4.1 — Photography, and the four percentages

Photography is on this page twice over, because the shoot produces **two** deliverables and only one
of them is what a photographer thinks they were hired for.

### The shots

[`publish-gate.ts`](../../packages/catalogue/src/publish-gate.ts) refuses to publish a product without
all five. This is the brief, and it is machine-checked rather than reviewed by eye:

| # | Shot | Ratio | What it is for |
|---|---|---|---|
| 1 | Hero lifestyle | 4:5 | the image that sells the feeling — styled in a real setting, lit as if at the time of day the product belongs to |
| 2 | Clean product | 1:1 | detail and honesty — cream or neutral background, **not stark white**, which breaks the palette |
| 3 | Scale reference | 4:5 | answers *"how big is it"* — the most common pre-purchase question and a major returns driver |
| 4 | Texture close-up | 1:1 | proof of quality — the wax surface, the embroidery stitch, the print edge |
| 5 | Packaging / gift | 4:5 | answers *"will it look like a gift when it arrives"* (§8) |

Resolution floor: **2000px on the short edge**, currently applied to all five
(`MIN_SHORT_EDGE_PX`). §7.1 prints that figure against shot 1 only, and
[`OQ17`](OPEN_QUESTIONS.md) records the reading and why it defaulted to *all five*. **That question
is due before the first shoot, not after it** — it costs one constant to change today and a reshoot
to change once a set has been delivered against the wrong standard.

Alt text is part of the gate too (`ALT_TEXT_MISSING`), and nobody writes it at the shoot. It belongs
with P4.2's copy.

### The measurement — the deliverable nobody books

§19's live preview composites a name onto a real product photograph. The template already carries the
print specification in millimetres and each area's position within the print. **Nothing in either
says where on the photograph the print appears** — those are two coordinate systems, one a physical
object and one a picture of it taken at some angle, and no arithmetic derives one from the other.
[`preview-geometry.ts`](../../packages/personalisation-core/src/preview-geometry.ts) says it plainly:
*"it is a fact about the shoot."*

So each personalisable template needs four numbers, measured **against the actual delivered shot**:

| Column | Meaning |
|---|---|
| `preview_left_pct`, `preview_top_pct` | the printable rectangle's top-left corner, as a percentage of the photograph's own width and height |
| `preview_width_pct`, `preview_height_pct` | its width and height, same percentages |
| `preview_rotation_deg` | degrees clockwise, for a label photographed slightly off-square. Defaults to `0` |

Percentages rather than pixels, because §7.3 archives the masters separately and re-derives the web
images — the same four numbers then hold at every rendered size.

All four are **nullable by design**, and the studio route treats a partial placement as no placement
at all: `GET /store/personalisation/studio/:handle` returns `placement: null` and the studio renders
its controls with **no preview**. That is the current live behaviour and it is correct — a preview
composed from a guessed position is worse than none, because the customer approves a *position*
(§14.3) and the printed artefact must match what they approved.

The shoot must therefore also **decide which frame is the studio's base image**
(`base_image_id`). That is a decision made while the lights are still up, not one recovered from a
delivered folder afterwards.

**Done looks like:** five shots per launch product, at ratio and above the floor, passing
`publish-gate` against a real catalogue row; and, for every personalisable template, four
percentages in the database with a preview that renders on a phone. The second half is
[S2's goal](IMPLEMENTATION_ROADMAP.md) verbatim: *"a customer can type a name and see it on a real
photograph, on a phone."*

---

## P4.2 — Brand story and copy (R12)

R12 is one of the register's two Criticals and the mitigation is a sentence, not a mechanism: *"a
build cannot launch a brand that has not been written."*

The pages exist. E3 and E10 shipped About, contact, FAQ and the five policy routes; the CMS carries
policies, About, banners and the canonical brand story (§3.4). **What they lack is the owner's
words**, and the roadmap is explicit that this is deliberate: nothing renders a placeholder
biography, because *"a manufactured founder is §6.1's manufactured urgency with a face on it."*

What is owed:

- The **canonical brand story** (§3.4) — one text, reused rather than rewritten per surface.
- The **founder story** for the launch-phase trust set (§15.2), alongside workshop photography, the
  guarantee, and a published contact number.
- **Product copy** for every product on the launch list (§42.1 #6), including the alt text the
  publish gate demands.

**Done looks like:** the CMS entries populated, the About and trust surfaces rendering the owner's
own text, and no route on the launch list still showing an empty content slot.

---

## P4.3 — Book the penetration test

[`launch-checklist.md`](launch-checklist.md) records the status as *"⛔ Not scheduled. Vendor
engagement, lead time measured in weeks"* and adds the instruction that matters: **book it before the
surfaces it tests are finished.**

Scope is payment, upload and admin. Two things are worth stating because they are what makes this
slip:

- **The remediation window is part of the lead time.** A report with findings is not a pass. The
  calendar needs booking → scoping → test → report → fix → retest, and only the first of those is in
  the vendor's diary.
- **The test needs something running.** Booking is possible today; testing is not, because no
  migration has been applied and nothing serves HTTP against Postgres
  ([`PROJECT_STATUS.md`](PROJECT_STATUS.md) §3). Book against a staging date, and treat that date as
  a commitment the environment work has to meet.

**Done looks like:** a signed engagement with dates, then a clean retest report — the §32 row in
[`launch-checklist.md`](launch-checklist.md)'s engineering-gate table, with the report named in its
evidence cell. The report itself is the artefact; there is no drill log for it in
[`docs/evidence/`](../evidence/) because nobody here performs the run.

---

## P4.4 — Digitising supplier (R2) and font licences (R5)

Two purchases, both due **before S4**, and neither has a record anywhere in this repository. ADR 0004
asked for both in Sprint 0.

**The digitising supplier.** D3 rules that the embroidery artefact is a *human upload* rather than a
generated file: the teddy proof shows a rendered simulation, and §36.2's step-8 QC compares the
physical stitch-out to the approved proof, not to a file. `POST /admin/digitising-tasks/:id` accepts
the upload — so the supplier **is the runtime** for that path. R2's mitigation names the deadline
directly: *"digitising supplier identified before S4."* This is also why the checklist argues the
first end-to-end order should be a teddy: the embroidered line can complete today, because a person
supplies the file the artefact generator cannot yet produce (`OQ44`).

**Font licences.** R5's mitigation is the whole point: *"commercial-output rights are a purchase, not
a download."* The grant has to cover the **output** — physical goods carrying the typeface, printed
and embroidered — not just a designer's workstation. Desktop, web and commercial-product rights are
routinely sold separately, and the one that is missing is usually the third.

**Done looks like:** a named supplier with a turnaround time and a test stitch-out; and a licence
file per typeface, with the commercial-output clause quoted, stored where a second person can read it.

---

## Why this page does not have a status column that turns green

Every item here ends in evidence somebody else can go and look at, and
[`launch-checklist.md`](launch-checklist.md)'s rule holds: *"tested" is not evidence*, and the person
who did the work is not the person who signs it off. This page names the four things and their
deadlines. The rows that go green are over there.

---

*Referenced by [`PROJECT_STATUS.md`](PROJECT_STATUS.md) §3 and §6,
[`launch-checklist.md`](launch-checklist.md) and
[`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md) §10. Sibling page:
[`procurement.md`](procurement.md) — P2, the five vendor and credential items that block engineering
rather than the calendar. Where the runs get logged: [`docs/evidence/`](../evidence/). Risks R2, R5 and
R12 in §9 of the roadmap are the register entries these four items discharge.*

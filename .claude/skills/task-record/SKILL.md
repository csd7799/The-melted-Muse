---
name: task-record
description: >-
  Write the durable record of a completed piece of work into this repository —
  a docs/ record, the roadmap status, and any decision or open-question index it
  touches. Use when a roadmap task or epic is finished, when the user says
  "update what you did", "log this", "record this", "write it up", or after
  delivering any substantial change a future reader would otherwise have to
  reverse-engineer from a diff. Encodes this repository's own conventions,
  including its rule that code landing is not the same claim as a goal holding.
---

# task-record — write down what was built, and what was not

This repository already documents itself unusually well. The job here is to keep
that true, in the house style, without inflating what was actually achieved.

**Read `docs/archive/e6-delivery-promise.md` and `docs/archive/e0-10-sandbox-order.md` before
writing.** They are the two worked examples of this format. Match their voice:
declarative, specific, willing to name the failure a decision was avoiding.

---

## The rule that governs everything else

`IMPLEMENTATION_ROADMAP.md` §7.1 states it:

> *An epic is "done" when the goal it serves demonstrably holds, not when its
> tasks are ticked.*

So every record separates two claims that are constantly confused:

| Claim | What backs it |
|---|---|
| **Code landed** | It typechecks, it lints, its unit tests pass |
| **Goal demonstrated** | Somebody ran it against a real environment and can list what they observed |

If you did not run the migration, execute the seed, or make the HTTP request,
**say so in the status line**, and write a numbered "what must be executed"
section listing the things somebody must do. A record that reads as finished
when it is not is worse than no record — it is the mechanism by which a sprint
is believed complete.

Statuses in use: `✅ Complete`, `◐ Code landed, goal not demonstrated`,
`PARTIAL`, `❌`. Pick honestly. `◐` is the common and correct answer.

---

## Step 1 — the record file

`docs/<ref>-<slug>.md`, where `<ref>` is the roadmap reference in lower case:
`e6-delivery-promise.md`, `e0-10-sandbox-order.md`. Work with no roadmap ref
takes a plain descriptive slug.

Open with a status block, then sections numbered `## 1.`, `## 2.`, …

```markdown
# E6 — the Delivery Promise, wired

**Status: CODE LANDED, GOAL NOT YET DEMONSTRATED.** <two or three sentences:
what is true now, and what specifically has never been run.>

**Roadmap task:** `IMPLEMENTATION_ROADMAP.md` E6 — *"<quote the task verbatim>"*
**Gap:** G3 — *"<quote it>"*
**Sprint:** S3, Track A.
```

Sections that earn their place, roughly in this order. Drop any that would be
padding; a short honest record beats a long shaped one.

1. **What was actually missing.** Not what was built — what was *wrong*. Quote
   the `PROVISIONAL` comment, the hardcoded constant, the TODO. This is the
   section a future reader needs most, and it is the one that becomes
   unrecoverable once the offending code is deleted.
2. **Where it lives now.** A table of files or tables with a `§` column.
3. **Decisions worth knowing**, each as a bolded claim followed by the failure
   it avoids. *"Date columns are `text`, not `timestamptz`"* → because Postgres
   normalises to UTC and 2026-11-08 IST reads back as the 7th, forever.
4. **What is deliberately not done**, and why it is a decision rather than an
   omission.
5. **What must be executed before this is ✅** — numbered, each item something a
   person can actually do, in order.
6. **What was verified** — with real numbers (`47/47 pass`), and the commands.
7. **Unrelated failures**, named, with evidence they are unrelated. Never let an
   unexplained red test sit next to a claim of success.
8. **Open questions this did not close.**
9. **Files** — new and changed, as a code block.

### Link with relative paths

`../apps/backend/src/modules/delivery/service.ts` from inside `docs/`.
`check-references.test.ts` fails the build on a citation pointing at a file that
does not exist, so a broken link is a red suite, not a cosmetic slip.

---

## Step 2 — the indexes

Update every index the work touches. Skip the ones it does not.

**`IMPLEMENTATION_ROADMAP.md`** — always.
- Add a `**Status:**` line under the epic's bullet list in §6, linking the
  record, followed by a `✅ / ❌ / ⚠️` table of what does and does not hold.
- If a sprint's goal changed state, update §7.1's table and its prose.

**`DECISIONS.md`** — when a decision was made that is expensive to reverse. It
is the register: one row, with reversal cost and a *locked after* sprint.

**`docs/adr/`** — when the decision needed more than a table row. New file
`NNNN-slug.md` in context → decision → consequences → what would reverse it
form, plus a row in `docs/adr/README.md`. The register wins on *what*; an ADR
wins on *why*.

**`docs/archive/OPEN_QUESTIONS.md`** — when a question was raised, resolved, or
re-scoped. Add the dated line to the log table at the bottom; that table is the
project's memory of when things were learned.

**`TECHNICAL_ARCHITECTURE.md`** — only when the schema or the API surface
genuinely changed. It describes the system, not the work.

---

## Step 3 — check it

```bash
npm test                    # check-references.test.ts catches broken citations
npm run contracts:check     # if openapi.yaml was touched
```

**Node 22.6+ is required** — the suites run on `--experimental-strip-types`, and
an older runtime fails with `bad option` rather than with a test failure. If
`npm run` cannot find `tsc` or `jest`, `node_modules/.bin` was not linked; invoke
them as `node node_modules/typescript/bin/tsc` and
`node node_modules/jest/bin/jest.js`.

Windows also runs a repository with `core.autocrlf=true`, so the working tree
holds CRLF while git stores LF. Anything that reads a repository file **as text**
and matches on `\n` will fail here and pass in CI — the worst shape a check can
have, because it trains whoever hits it to stop believing the suite.
`contract-parity.test.ts` had exactly that bug and now normalises on read. If a
new check of that kind is written, normalise; do not report the failure as
pre-existing.

---

## What not to do

- **Do not restate the planning document.** It is the source of truth; the
  record explains what was built against it and why the shape is what it is.
- **Do not write a changelog.** "Added X, updated Y" is recoverable from git.
  The reasoning is not, and that is the whole reason the file exists.
- **Do not mark a sprint ✅ without the list.** §7.1 shows how S1 earned it: a
  numbered list of things that were executed, not asserted.
- **Do not quietly drop a failure.** If something is broken, unrun or unfinished,
  it goes in the record. The status line is where a reader decides how much to
  trust the rest of the file.

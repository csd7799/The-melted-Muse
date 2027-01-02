# Runbooks

§31.4 asks for five, by name: **payment provider outage, courier API outage, site down, database
restore, and a bad deployment.** All five are here.

The section's own justification is the reason they are written now, in Sprint 1, rather than in
Sprint 6 alongside the rest of E12: *"Written in advance and kept somewhere reachable when the site
is down."* A runbook drafted during the incident it describes is a set of guesses with a deadline.

## What these are, and what they are not

Each file answers four questions in the same order, because that is the order they get asked at
2am:

1. **Am I in the right runbook?** — the symptom, as it actually presents.
2. **What is happening to customers right now?** — before any fix, because it decides whether to
   communicate first or repair first.
3. **What do I do?** — numbered, in order, with the destructive steps marked.
4. **How do I know it is over?** — an explicit exit condition, so recovery is a decision rather
   than a feeling.

They are deliberately **not** exhaustive diagnostics. A runbook that branches twelve ways is one
nobody can follow under pressure; each of these commits to the most likely cause and says where to
go when that is not it.

## The honest status of every one of them

**None of these has been executed.** They are written against the architecture as designed
([TECHNICAL_ARCHITECTURE.md](../architecture/TECHNICAL_ARCHITECTURE.md) §17–§18) and against
[ADR 0003](../adr/0003-hosting-platform.md)'s hosting decisions, not against a system anyone has
operated — because the production environment does not exist yet.

That matters most for [database-restore.md](database-restore.md). Its timings are targets from
§31.4, not measurements. §32.1 item 7 is what replaces them with real numbers, and until that drill
is run and timed, RPO < 1h and RTO < 4h are commitments rather than facts.

Every runbook ends with a **"what this drill has not proven"** note for the same reason.

## Where these live when the site is down

Somewhere that is not the site. A runbook stored only in a repository whose CI, hosting and
dashboards share a provider with the thing that is broken is a runbook you cannot read during the
incident that needs it.

Keeping them in Git is correct — they are reviewed, versioned and diffed alongside the code they
describe. It is not sufficient. §32.1 item 7's evidence must include an offline copy in a place
reachable from a phone with no laptop and no VPN.

## The five

| Runbook | Trigger |
|---|---|
| [payment-provider-outage.md](payment-provider-outage.md) | Razorpay degraded or down; payments failing at the gateway |
| [courier-api-outage.md](courier-api-outage.md) | Shiprocket unreachable; rates, labels or tracking failing |
| [site-down.md](site-down.md) | The storefront is not serving, or is serving errors |
| [database-restore.md](database-restore.md) | Data loss or corruption requiring point-in-time recovery |
| [bad-deployment.md](bad-deployment.md) | A release has broken something; roll it back |

## Before any of them

**Who is called, and who tells customers.** §30.3 requires a written response plan naming both —
*"written before it is needed"*. That plan is a person's name and a phone number, so it does not
belong in a public repository; it belongs in the same offline place as the copies above. Each
runbook below assumes it exists and points at it. **If it does not exist yet, that is the first gap
to close**, and it is cheaper than every other item on this list.

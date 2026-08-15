# ADR 0003 — Hosting: Render + Neon (Singapore), not AWS Mumbai

**Status:** Accepted
**Ruled:** 2026-07-28
**Supersedes:** assumption A7 in `TECHNICAL_ARCHITECTURE.md` §0; changes §3.3 and §17.2
**Related:** [0001](0001-commerce-engine.md), [0005](0005-supabase-evaluated.md) — Supabase evaluated against this ADR's latency and residency costs, and deferred pending the measurement below

## Context

`TECHNICAL_ARCHITECTURE.md` §17.2 offered two paths and made the choice conditional
on one fact — team size:

> "If the team is genuinely one person, take the lighter path and say so — an
> architecture nobody can operate is not an architecture."

The team is one person. That settles it.

## Decision

**Backend and workers on Render (Singapore region). PostgreSQL on Neon.**
Storefront stays on Vercel. The rest of the stack is unchanged.

| Layer | Was (A7) | Now |
|---|---|---|
| Backend / workers | AWS ECS Fargate, ap-south-1 | **Render**, Singapore |
| Database | RDS PostgreSQL 16 Multi-AZ, PITR | **Neon** Postgres 16 — PITR + branching |
| Cache / queue / locks | ElastiCache Redis | **Render Key Value** or Upstash |
| Object storage | S3 ap-south-1 | **Cloudflare R2** — S3-compatible API, no egress fees |
| Malware scan | ClamAV in a Lambda | ClamAV in a **Render background worker** on the same queue |
| Secrets | AWS Secrets Manager | **Render environment groups** |
| IaC | Terraform | **`render.yaml` blueprint** + Neon/Cloudflare via Terraform providers |
| Edge / WAF | Cloudflare | Unchanged |

Storefront (Vercel), Razorpay, Shiprocket, Meilisearch, Sanity, Cloudinary,
Resend, WhatsApp, Sentry, GA4, Clarity and GrowthBook are all unaffected.

## Consequences

**Gained**

- Roughly a week less setup, and materially less to operate day to day — the actual reason for the decision.
- **G12 gets easier, not harder.** Per-PR preview environments for the backend were an open problem the roadmap flagged as possibly unaffordable (risk R9). Neon's database branching is exactly the mechanism §31.1 needed. A branch per PR is cheap and instant. The honest downgrade to a shared dev backend is no longer necessary — R9 can be closed.
- Cloudflare R2 removes egress cost on media, which matters because the media pipeline serves derivatives continuously.
- RPO < 1 hour still holds: Neon provides point-in-time restore. The quarterly timed restore drill (§20.3) is unchanged and still mandatory — an untested backup is an assumption.

**Given up**

- **Latency: ~40–60ms worse for Indian customers.** Real, and it lands on server-rendered responses. Mitigations: aggressive ISR and edge caching at Cloudflare (§15 already requires this), and the storefront staying on Vercel's edge. Measure p75 TTFB from India in RUM from the first week — if it eats the LCP budget (§29.1), that is the signal to revisit.
- **Data residency is weaker.** Customer data sits in Singapore, not India. DPDP does not prohibit cross-border transfer to non-restricted countries, but the clean "it never leaves India" story is gone. The privacy policy must state where data is processed. **Customer-uploaded photographs — frequently of children (§30.3) — are the sensitive class here;** R2 buckets can be region-pinned and that should be done deliberately, not by default.
- Less control at the infrastructure layer than ECS gives. Accepted; that is the trade being made.

## What would reverse this

The team growing past one operator *and* measured latency or residency becoming a
real constraint. The migration path is genuine but not free: containers are
portable, Neon is standard Postgres (`pg_dump`), R2 speaks the S3 API. Budget a
sprint, not a rewrite.

**Revisit at:** the first festive peak load test (§31.4), or the first DPDP question
from a customer or partner — whichever comes first.

**Candidate on revisit:** Supabase Postgres in **Mumbai (ap-south-1)**, which addresses
both costs given up above. Evaluated 2026-08-08 and deferred — see
[ADR 0005](0005-supabase-evaluated.md) for why, and for what it would cost (Neon
branching, and with it risk R9).

**Confirmed 2026-08-08: Neon has no India region** and has not announced one — its
nearest is the Singapore region chosen above. So the two costs recorded under *Given
up* are **structural, not temporary**. They cannot be resolved by a region change on
the current provider; resolving them means leaving Neon. Plan on that basis — in
particular, the privacy policy's statement of where data is processed (§9.2, E10)
should be written for **Singapore**, not drafted in anticipation of Mumbai.

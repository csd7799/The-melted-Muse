# ADR 0005 — Supabase evaluated as the backend platform, and deferred

**Status:** Accepted — *deferred with a measurement trigger, not rejected*
**Ruled:** 2026-08-08
**Supersedes:** nothing. [0001](0001-commerce-engine.md) and [0003](0003-hosting-platform.md) both stand
**Related:** [0001](0001-commerce-engine.md), [0003](0003-hosting-platform.md)

## Context

The owner asked whether Supabase could be the backend, on the reasoning that this
is a new e-commerce brand and Supabase is the common starting point for one.

That reasoning is sound in general and does not apply here, for one reason worth
writing down rather than re-deriving: **Supabase is not a commerce engine.** It is
Postgres, plus auth, storage, edge functions and realtime. Medusa is the backend —
already built, with four custom modules and twelve migrations behind it as of
Sprint 1. The two are not alternatives to each other, so "Supabase instead of the
backend" is not a choice that exists in the form it was asked.

What *does* exist is a narrower question: **Supabase as the Postgres and object
storage under Medusa**, replacing Neon and Cloudflare R2 from [ADR 0003](0003-hosting-platform.md).
That question is real, and it has one strong argument behind it.

### What Supabase would and would not replace

| Layer | Today (ADR 0003) | Under Supabase |
|---|---|---|
| Commerce engine | Medusa v2 | **Unchanged** — Supabase has no concept of a cart, an order or a price list |
| Node process hosting | Render | **Unchanged** — Medusa needs a long-lived Node process; Edge Functions are short-lived Deno |
| Postgres | Neon | ✅ Supabase Postgres |
| Object storage | Cloudflare R2 | ✅ Supabase Storage |
| Redis — queues (D13), rate limits (D14) | Render KV / Upstash | **Unchanged** — Supabase has no Redis |
| Auth | Medusa engine identity (**D6**) | ❌ Unusable without re-opening D6 |

Two boxes swap. A vendor is added. The Render bill does not go away.

## Decision

**Stay on Neon and R2 for now. Do not migrate to Supabase in Phase 1.**

This is a deferral with a written trigger, not a rejection. Supabase remains the
leading candidate the day the trigger fires — see *What would reverse this*.

## Consequences

### Why not now

- **The gain is real but unmeasured.** Supabase has a **Mumbai (ap-south-1)** region.
  ADR 0003 accepted two costs explicitly to take Neon: *"~40–60ms worse for Indian
  customers"* and *"data residency is weaker"* — with customer-uploaded photographs,
  frequently of children (§30.3), named as the sensitive class. Mumbai addresses
  both. But ADR 0003 also wrote the condition for acting on it: **measure p75 TTFB
  from India in RUM**. No such measurement exists yet, because the storefront has no
  RUM until E12. Migrating on a guess spends a real cost to buy an unquantified one.
- **It would cost the R9 win.** ADR 0003 counts Neon's database branching as the
  mechanism that closed risk **R9** — per-PR preview backends, which §31.1 wanted and
  the roadmap had flagged as possibly unaffordable. Supabase branching is a paid
  feature and heavier. Trading a closed risk for an unmeasured latency improvement is
  the wrong direction.
- **Pooling is a known sharp edge, not a theoretical one.** Medusa v2 runs MikroORM
  with long-lived connections and its own migration runner. Supabase's transaction-mode
  pooler (Supavisor) is awkward for both; the direct connection is required for
  migrations. Solvable, and it is unpaid work with no feature at the end of it.
- **Most of the platform would go unused.** Supabase Auth conflicts with **D6**, which
  rules engine identity for both surfaces. Row-level security fights an ORM that owns
  its own schema and connects with broad privilege. PostgREST duplicates an API that
  already exists and is contract-tested (**D11**). The adoption would be of a database,
  while paying the coordination cost of a platform.

### Why rebuilding *on* Supabase was refused outright

Distinct from the above, and a harder no. Building commerce directly on Supabase
would discard four Medusa modules, twelve migrations, the atomic stock reservation
workflow (§21.4), the product-page route, the seed and the E0.10 sandbox harness —
then require hand-writing carts, line items, price lists, tax, promotions, inventory,
the order model, a payment-provider abstraction and fulfilment. **D5** would collapse
with it: the admin panel is currently obtained by extending Medusa's in place, and
the replacement would be a table editor, which is not an operations surface for a
founder during a festive peak.

That is not a sprint. It is most of Phase 1 re-run, to arrive at what **D1** chose
Medusa to avoid.

### What this deferral costs

Little, and that is the point. **The Postgres host is not D1 and carries none of its
lock.** ADR 0003 already records the exit: *"Neon is standard Postgres (`pg_dump`),
R2 speaks the S3 API. Budget a sprint, not a rewrite."* Deciding later is cheap
precisely because this layer was chosen to be replaceable. Nothing is foreclosed by
waiting for the number that decides it.

### The cheap alternative was checked, and does not exist

**Checked 2026-08-08: Neon has no Mumbai region.** Its AWS regions are `us-east-1`,
`us-east-2`, `us-west-2`, `eu-central-1`, `eu-west-2`, `ap-southeast-1` (Singapore),
`ap-southeast-2` and `sa-east-1`. The nearest to India is Singapore — which is what
ADR 0003 already chose, and its Azure options are deprecated. A Mumbai region has
been requested by the community for roughly two years with no announcement, so it
should be treated as absent rather than imminent.

**Supabase does have it:** `ap-south-1`, listed as *South Asia (Mumbai)*.

This matters more than it first appears. The hoped-for shortcut — same provider,
change a region setting, keep branching — **is not available**. When the trigger
below fires, the choice is therefore binary: stay in Singapore, or migrate the
database off Neon. There is no cheap middle.

It also widens the candidate set rather than narrowing it to Supabase. Mumbai
Postgres is available from AWS RDS `ap-south-1` — which is precisely the **"Was (A7)"**
column ADR 0003 superseded — as well as from Aiven, Azure (Central India) and Google
Cloud SQL. If residency or latency becomes binding, the decision to make is *"leave
Neon for India"*, and Supabase is one candidate for it, not the only one. Its
advantage over those alternatives is that it also absorbs R2 (object storage); its
disadvantage against RDS is that ADR 0003 rejected RDS for operational weight, and
that reasoning — one operator — has not changed.

## What would reverse this

Any one of these, at which point Supabase (Mumbai) is the first candidate:

- **Measured p75 TTFB from India eats the §29.1 LCP budget** — ADR 0003's own stated
  signal, checkable from the first week of RUM.
- **A DPDP question from a customer or partner** that the Singapore answer does not
  satisfy — also ADR 0003's trigger, and the likelier of the two given §30.3's upload
  class.
- **Neon proving operationally unsatisfactory** on cost, branching or restore drills
  (§20.3), independently of latency.

**Revisit at:** the first RUM report with Indian traffic (E12), or the first festive
peak load test (§31.4) — whichever comes first. Not before, and not on instinct;
the number is what decides it.

**One thing to do earlier than that.** ADR 0003 requires the privacy policy to state
where data is processed, and §9.2's policy pages are E10 work. Since the answer is
"Singapore" and will stay so through Phase 1, **write it that way now** rather than
drafting for Mumbai and correcting later. The §30.3 upload class — photographs
frequently of children — is the part a reader will care about, and it is the part
most likely to prompt the DPDP question that triggers this ADR.

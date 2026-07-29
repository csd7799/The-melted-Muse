# `infra/` — the environments, as declarations

Roadmap **E0.9**: *"Environments (§31.1): local seeded, preview, staging with
sandbox Razorpay + Shiprocket; production skeleton."*

§31.1 names four environments. Here is where each one stands.

| Environment | Status | Where it lives |
|---|---|---|
| **Local** | ✅ Built and running | `docker-compose.yml` + `npm run seed --workspace @tmm/backend` |
| **Preview** | 📄 Declared, not applied | `previews:` in [`render.yaml`](render.yaml) + Neon branching (Terraform, not written) |
| **Staging** | 📄 Declared, not applied | The same blueprint, second Render environment |
| **Production** | 📄 Declared, not applied | [`render.yaml`](render.yaml) |

**Nothing here has been applied.** No Render, Neon or Cloudflare account exists —
that is E0.13. This is a declaration of shape, and the values that need an
account are marked `sync: false`, which is Render's way of saying a human sets it
in the dashboard and it never enters git.

## Why declare it before there is an account

§31.2 requires that production is *"a deliberate one-click promotion of that
exact build — never a rebuild"*. Whether that is true is a function of how the
services are declared. Retrofitting it onto services somebody created by hand in
a dashboard is how the promise quietly becomes "we redeploy and hope".

The same argument covers the preview environments: G12 recorded them as hard for
a container backend, R9 flagged them as possibly unaffordable, and ADR 0003
closed both by choosing Neon — whose database branching is exactly the mechanism
§31.1 asked for. Writing `previews: generation: automatic` now is what keeps that
resolution from being re-argued later.

## What is not here, and why

**The storefront.** §17.2 puts it on Vercel — edge plus Node functions, with
Speed Insights supplying the RUM that §29.1's p75 LCP budget is measured against.
A second Render web service would cost both, and neither is replaceable by a
container in Singapore.

**Neon and Cloudflare — Terraform, not written yet.** §17.2 specifies Terraform
for these. Neon because per-PR branching is the entire reason it was chosen and
a Render blueprint cannot express a database it does not host; Cloudflare because
the WAF (G16), the region-pinned R2 buckets (§30.3) and the cache rules (§29.3)
are one zone configuration. This is the largest remaining gap in E0.9 and it is
blocked on the same accounts.

**A separate staging block.** Staging is this blueprint applied to a second
Render environment, not a duplicated set of definitions. §31.1's "full-fidelity
rehearsal" means the same declaration with different values, and a second copy
would be the first place the two environments drift.

## Two things to know before the first apply

**The workers service needs `REDIS_URL`.** The BullMQ driver was built on
2026-07-29 (OQ16), so this service can now boot — but `QUEUE_DRIVER=bullmq`
throws without a Redis to reach, and `NODE_ENV=production` with
`QUEUE_DRIVER=memory` is refused by `loadConfig`. Both refusals are the design
working: an in-memory queue in a deployed environment loses every pending job on
restart, including undispatched outbox rows. Do not resolve either by setting the
driver to `memory`.

**The retention cron is commented out.** G14 wants it scheduled and §30.3 wants
it automated, so it is written out in full — but `retention.purge` is a stub
until E9, and a cron that fails nightly from its first apply teaches everyone to
ignore the channel it reports on. The schedule (02:00 IST) and the dry-run
default are already decided in the comment so they need not be re-argued.

## Order of operations, when the accounts exist

1. **E0.13** — provision Render, Neon, Cloudflare, Razorpay, Shiprocket.
2. **E0.11** — secret manager, so the `sync: false` values have a home.
3. Write the Terraform for Neon and Cloudflare.
4. Apply this blueprint to a **staging** environment first. Never production
   first: §31.1 calls staging the full-fidelity rehearsal, and a production
   environment that has never been rehearsed against is not a skeleton, it is a
   guess.
5. **E0.10** — re-run the sandbox order script against staging with
   `TMM_BASE_URL` pointed at it. It already exits non-zero on the first
   deviation, so it doubles as the environment's acceptance test.

# Backend to production

Roadmap **E0.13** (accounts) and the deployment half of **E7**. Written 2026-08-22
against `da5aabd`.

The storefront is deployed to Vercel and has nothing behind it. This is the path
from that to a customer placing a real order.

A presentation copy of this document is published at
<https://claude.ai/code/artifact/cbd58b91-e9b7-497f-9684-a7f35da8cbcc>. **This
file is canonical** — if the two disagree, this one is right.

## Where things stand

| Piece | State | Meaning |
|---|---|---|
| Storefront preview | Partial | Home and `/cart` render. `/products/[slug]` is a **500** — it calls `http://localhost:9000`, which from Vercel is nothing. |
| Backend | Builds, never run | `medusa build` completes as of `da5aabd`. Never deployed. Cannot yet take an order. |
| Production site | Unaccounted for | Serving a 4-day-old build **not in this branch** — it has a cart page and reads `TMM_STATIC_CATALOGUE`, a variable absent from the source. |
| Database | Local only | Postgres 16 in `docker-compose.yml`. Nothing hosted. |
| Payments | COD works, Razorpay does not | `pp_system_default` is registered by default (see B2). Manual/COD payment needs no code change. Razorpay is a build, not a setting — R1. |

## The gate: five things in the code

These come before any account is opened. Every one is a change to
`apps/backend`, none needs a vendor, and infra spend is wasted until they are
done.

### B1 — The backend build ✅ fixed

`medusa build` failed on `rate-limit.unit.spec.ts` — an empty array literal
widening to `never[]`. It hid because `medusa build` type-checks everything under
`src/` under a stricter config than `tsc --noEmit` uses, so `npm run typecheck`
and `npm run test:unit` both stayed green while the only command that mattered
for deployment failed.

Fixed in `da5aabd`. 72 backend unit tests still pass.

### B2 — ~~No payment provider is registered~~ ✅ withdrawn, not a blocker

**This entry was wrong in the first draft of this document and is kept here so
the correction is on the record rather than silently deleted.**

The reasoning was that `medusa-config.ts` lists four of our own modules and no
payment module, so no provider would be registered. That is not how the config
resolves. `resolveModules` in
`@medusajs/utils/dist/common/define-config.js` merges the user's `modules` array
with a built-in `sharedModules` list, and `Modules.PAYMENT` is on it — the array
in `medusa-config.ts` *adds to* the defaults, it does not replace them.

The payment module's provider loader then registers the system provider
unconditionally, before it looks at any options at all:

```js
// @medusajs/payment/dist/loaders/providers.js
await registrationFn(providers.SystemPaymentProvider, container, { id: "default" })
```

So `pp_system_default` exists today with no configuration, and a COD order can be
placed against the current code. **No change is needed for launch-on-COD.**

What remains is Razorpay specifically, which is R1 below and not a config entry.

**How this was missed:** inferred from the absence of a payment module in
`medusa-config.ts` without reading how that array is merged. The empirical check
— `GET /store/payment-providers?region_id=…` against a running backend — was not
available because Docker is not installed on this machine, so the local stack
cannot be started. That check is still the one worth running first in P1.

### B3 — No publishable API key is seeded ⛔ blocks every store call

The storefront sends `x-publishable-api-key` on every request — that is what
scopes a cart to a sales channel. `seed.ts` creates the region, sales channel,
stock location, shipping profile and products, but never creates a key, so there
is no value to put in `MEDUSA_PUBLISHABLE_KEY`.

**Written, not yet run.** `seed.ts` now has a step 8 that creates a publishable
key via `createApiKeysWorkflow`, links it to the sales channel with
`linkSalesChannelsToApiKeyWorkflow`, and prints the token as a
`MEDUSA_PUBLISHABLE_KEY=` line ready to paste. It is idempotent on the key title,
like every other step.

The link is the part worth not skipping: without it the key authenticates fine,
every `/store` call returns 200, and every product list comes back empty because
the key is scoped to no channel.

It typechecks and `medusa build` passes, but **it has never executed** — there is
no Postgres on the machine it was written on (no Docker, no local install). Treat
it as unverified until someone runs it.

**Verify:** re-running the seed prints the same token twice, and
`GET /store/regions` with the header returns the INR region.

### B4 — Redis is provisioned but not used ⚠ correctness under load

`REDIS_URL` is in the environment and `render.yaml` provisions a Key Value store,
but nothing points Medusa at it. The defaults resolve to the *in-memory* variants
of cache, event bus, workflow engine and locking. On one instance that mostly
works, right up to a restart, which drops in-flight workflow state.

Worth knowing, because it is a trap: `define-config.js` **does** auto-wire the
Redis modules when `REDIS_URL` is set — but only for `cloudModules`, the Medusa
Cloud path. Self-hosted on Render takes `defaultModules`, which is in-memory
regardless of `REDIS_URL`. Setting the variable and assuming it took effect is
the failure mode here.

That matters more here than in a generic shop: atomic stock reservation (§21.4)
and the gapless invoice sequence (G7) both want a distributed lock.

```ts
{ resolve: '@medusajs/medusa/workflow-engine-redis',
  options: { redis: { url: process.env.REDIS_URL } } }
```

…alongside `cache-redis` and `event-bus-redis`.

**Verify:** restart the backend mid-checkout and confirm the cart survives.

### B5 — Uploads have nowhere durable to go ⚠ blocks personalisation

The default file provider is `@medusajs/medusa/file-local`, so uploads land on
the container's own disk. On Render that disk is ephemeral — every deploy
silently deletes customer artwork.

R2 is S3-compatible, so `@medusajs/medusa/file-s3` pointed at the R2 endpoint is
the whole change. Not on the critical path for a plain candle order, so it can
land with the studio rather than before first deploy.

§30.3 requires the bucket be region-pinned, because these uploads frequently show
children. Pin it at creation; it is not changeable later.

## Sequence

Dependency order — each phase needs the one before it.

### P1 — Close the gate locally · 1–2 days, no spend

B3 against the Docker stack — B2 is withdrawn, so this is smaller than first
estimated. Nothing here needs an account, and skipping ahead means debugging the
seed through a deploy log instead of a local terminal.

**Note:** Docker is not installed on the machine this was written from, so none
of it has been run. Installing Docker Desktop is step zero, and the first command
after `npm run infra:up` should be the payment-provider check that would have
caught the B2 error.

**Exit test:** an order row exists in local Postgres, created through the UI
rather than a script.

### P2 — Open the accounts (E0.13) · 1 day of work, then waiting

Start Razorpay first and in parallel — it is the only item with a queue in front
of it.

- **Neon** — Postgres, for per-PR branching (ADR 0003)
- **Render** — backend, workers, Key Value; Singapore
- **Cloudflare R2** — region-pinned bucket
- **Razorpay** — sandbox keys are immediate; **live keys need business KYC**,
  measured in weeks

**Exit test:** every `sync: false` value in `render.yaml` has somewhere real to
come from.

### P3 — Apply the blueprint and connect · 1 day

`infra/render.yaml` is written and has never been applied. It pins `branch: main`,
so merge before applying or change the branch deliberately.

- Apply the blueprint; fill secrets in the dashboard, never in git
- Run migrations, then the seed, against Neon. Keep the printed key
- Set `STORE_CORS` to the Vercel origin — a wildcard is a permission nobody meant
  to grant
- Set `MEDUSA_BACKEND_URL`, `MEDUSA_PUBLISHABLE_KEY` and `NEXT_PUBLIC_SITE_ORIGIN`
  on the Vercel project, then redeploy

**Exit test:** the preview PDP returns 200 instead of 500.

### P4 — Reconcile production, then promote · half a day

Production is serving code that is not in this branch. Promoting over it without
knowing what it is trades a working site for an unknown regression.

- Establish what the 4-day-old production build was made from
- Delete `TMM_STATIC_CATALOGUE` — nothing in the source reads it
- Promote with `vercel deploy --prod` only once the preview PDP and a full
  checkout both pass

**Exit test:** a real order placed on the production URL appears in the Medusa
admin.

## R1 — Medusa v2 has no official Razorpay provider

The roadmap treats Razorpay as configuration. For Medusa v2 it is closer to a
build: either a community-maintained provider whose v2 support needs verifying
against 2.18, or writing a provider against Medusa's payment interface.

It wants a spike before it is scheduled — the estimate differs by roughly a week
between those two answers. Nothing else here depends on the outcome, so the spike
can run alongside P1.

**Mitigation:** the system provider from B2 means COD works without Razorpay.
Launching on COD and adding online payment behind it also matches §20.1, which
treats COD as the primary Indian tender rather than a concession.

## Open decisions

1. **Launch on COD only, or wait for Razorpay?** Recommend COD first — it removes
   a weeks-long KYC dependency from the critical path.
2. **What is running on production right now?** It has a cart page that does not
   exist in this branch.
3. **Neon, or Render's own Postgres?** Recommend Neon, as ADR 0003 already
   decided. Flagged only because it is a second account and a second bill.

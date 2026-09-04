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
| Production site | Ahead of this repo, source unknown | `dpl_7wciwnoq...`, 2026-08-18, 107 build outputs, no git metadata. Serves `/shop`, `/about`, `/contact`, `/faq`, `/personalisation`, `/gifts` — **none of which exist in this branch** — from a codebase that is not in this git history. See P4. |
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

**Written, not yet run.** `medusa-config.ts` now registers `cache-redis`,
`event-bus-redis`, `workflow-engine-redis` and `locking-redis` whenever
`REDIS_URL` is set, and **refuses to boot** under `NODE_ENV=production` when it
is not — the same refusal `loadConfig` already makes in `@tmm/workers` for
`QUEUE_DRIVER=memory`, for the same reason. Locally, with no `REDIS_URL`, Medusa's
in-memory defaults apply and nothing is named twice.

**Verify:** restart the backend mid-checkout and confirm the cart survives.

### B5 — Uploads have nowhere durable to go ⚠ blocks personalisation

The default file provider is `@medusajs/medusa/file-local`, so uploads land on
the container's own disk. On Render that disk is ephemeral — every deploy
silently deletes customer artwork.

**Written, not yet run.** `medusa-config.ts` now registers `file-s3` against the
R2 endpoint whenever the four `R2_*` variables are present, and Medusa's own
default applies when they are not.

It also **refuses to boot** under `NODE_ENV=production` without them. That is a
change from this document's first draft, which said B5 "can land with the studio
rather than before first deploy" — on reflection that was wrong. Uploads that
vanish on the next deploy produce no error and no trace, so the failure is
invisible until someone goes looking for a file that is already gone. Refusing to
start is the lesser harm, and it means **R2 must exist before the first
production deploy**, not after.

§30.3 requires the bucket be region-pinned, because these uploads frequently show
children. Pin it at creation; it is not changeable later.

Five `R2_*` variables are now documented in `apps/backend/.env.example`, blank,
which is the correct local value. `R2_PUBLIC_URL` is the public read URL, not the
S3 API endpoint — confusing the two gives working uploads and 403 downloads.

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

**Investigated 2026-08-25. The answer is worse than "unknown", and it changes
the order of this phase.**

Production is `dpl_7wciwnoq4S7qEPhbnqBrFDLbDng2`, created 2026-08-18, aliased to
`the-melted-muse-three.vercel.app`. `vercel inspect` reports **107 build outputs**
and shows **no git source metadata**, which is what a CLI `vercel deploy` looks
like rather than a Git-integration build.

It is not this branch, and it is not behind this branch — on storefront coverage
it is well ahead of it:

| Route | Production | This branch |
|---|---|---|
| `/` | 200 | yes |
| `/products/[slug]` | 200 | yes |
| `/shop` | 200 | **no** |
| `/about` | 200 | **no** |
| `/contact` | 200 | **no** |
| `/faq` | 200 | **no** |
| `/personalisation` | 200 | **no** |
| `/gifts` | 200 | **no** |
| `/cart` | 200 | added this sprint |
| `/checkout` | 200 | added this sprint |
| `/candles`, `/corporate`, `/craft`, `/journal`, `/collections/*` | 404 | no |

Its cart is not the one in this repo. Same title, different copy throughout —
production says "Nothing in here yet" and "Browse personalised candles" where
this branch says "Your cart is empty" and "Browse candles", and none of this
branch's distinctive strings ("Calculated at checkout", "Inclusive of all
taxes") appear in it at all.

It runs without a backend, on `TMM_STATIC_CATALOGUE` — an environment variable
set on the Vercel project that **no file in this repository reads**.

**So the open question is not "what is deployed" but "where is its source".**
Six or more finished pages are serving customers from a build whose code is not
in this git history. Until that is located, promoting anything over it destroys
work, and this repository cannot be described as the source of truth for the
site.

Revised order for this phase:

1. **Find the source of `dpl_7wciwnoq...`** — another working directory, another
   branch, another repo, or a v0/Lovable-style export. Check the Vercel
   dashboard's deployment detail for a creator and source, which the CLI does not
   print.
2. Decide what survives: those pages, or this branch's.
3. Only then delete `TMM_STATIC_CATALOGUE`, which is misleading either way — it
   configures nothing in this codebase.
4. Promote with `vercel deploy --prod` once the preview PDP and a full checkout
   both pass.

**Exit test:** a real order placed on the production URL appears in the Medusa
admin — and every page that is live today is still live afterwards.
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

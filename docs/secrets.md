# Secrets and environment

Roadmap task **E0.11** — *"Secret manager, 2FA on all admin accounts, RBAC roles defined (§30.1)"*.
The third of those is built ([`packages/rbac/`](../packages/rbac/)); this document covers the first
two, which are provisioning work rather than code, plus the one part of them that does live in the
repository: the record of **which** variables exist.

> §30.1 / §27.2: *"Secrets live in Render environment groups, rotated on staff departure, never in
> the repository or client code."*

---

## The rule, and the gap it leaves

Keeping secrets out of the repository is straightforward. Keeping the *knowledge of what the system
needs* out of the repository is a mistake, and the two get conflated — a clone with no record of its
own configuration cannot be run without asking someone, which means the answer lives in one person's
memory and in a Slack thread.

So: **values are never committed; names always are.** The committed record is
[`apps/backend/.env.example`](../apps/backend/.env.example) and
[`apps/storefront/.env.example`](../apps/storefront/.env.example).

`.gitignore` excludes `.env` and `.env.*` with a single negation for `!.env.example`, which is what
makes those two files the only environment files that can be committed. There is no path by which a
real `.env` reaches the remote by accident.

### The gate

```bash
npm run check:env
```

Fails if the source reads a variable no `.env.example` documents, and if anything in `packages/`
reads the environment at all. It runs in CI as part of the `types` job.

The check is deliberately **one-directional**. A variable the source reads and the example omits is a
deploy that starts, serves traffic, and is missing one setting whose absence surfaces on the checkout
path. A variable the example documents and our source never reads costs a line in a file — and is
usually correct anyway, because dependencies read the environment too: `REDIS_URL` and
`AUTH_MFA_ENCRYPTION_KEY` are consumed by Medusa's own modules, not by anything we wrote. A symmetric
check would need an allowlist that grows every time a dependency adds a variable, and an allowlist
nobody prunes is a check nobody trusts.

The second half of the check — `packages/` may not read the environment — is §1 principle 2 made
enforceable. A domain rule that reads a flag out of `process.env` behaves differently in a test than
in production, which is the exact property those packages exist not to have. Pass the value in as an
argument.

---

## Inventory

### Present today

| Variable | Where | Sensitivity | Notes |
|---|---|---|---|
| `DATABASE_URL` | backend | **Secret** | Neon in every deployed environment; per-PR branch on preview (§17.2) |
| `REDIS_URL` | backend | **Secret** | Render Key Value. Read by Medusa, not by our source |
| `JWT_SECRET` | backend | **Secret** | Must differ from `COOKIE_SECRET` — a shared value means a leaked cookie key also forges tokens |
| `COOKIE_SECRET` | backend | **Secret** | " |
| `AUTH_MFA_ENCRYPTION_KEY` | backend | **Secret** | Encrypts stored TOTP seeds. See *2FA* below |
| `STORE_CORS`, `ADMIN_CORS`, `AUTH_CORS` | backend | Config | Not secret, but a mistake here is a permission grant |
| `MEDUSA_ADMIN_ONBOARDING_TYPE` | backend | Config | Local convenience only |
| `TMM_BASE_URL`, `E0_10_EMAIL`, `E0_10_PASSWORD` | backend | Config | E0.10 harness; defaults work locally |
| `MEDUSA_BACKEND_URL` | storefront | Config | Read at call time, never at module scope — Next inlines module-scope reads into the build |
| `MEDUSA_PUBLISHABLE_KEY` | storefront | Config | Scopes store requests to a sales channel; grants nothing a browser could not already ask for |
| `NEXT_PUBLIC_SITE_ORIGIN` | storefront | Public | Compiled into the bundle. See below |
| `TMM_PDP_FIXTURE` | storefront | Config | Design-work escape hatch; never set in a deployed environment |

**Nothing in the storefront column is a credential, and nothing that is a credential may be added to
it.** §3's tier table: the storefront *"holds no secrets, makes no privileged unauthenticated calls
(§27.1)"*. Anything prefixed `NEXT_PUBLIC_` is compiled into the JavaScript bundle and readable by
anyone with the page open — a `NEXT_PUBLIC_` secret is a published secret, and §43.4 forbids any
credential being readable by browser JavaScript.

### Arriving with E0.13 and later sprints

Named here so the provisioning list is complete, **without inventing variable names** for code that
does not exist — each arrives with the sprint that integrates it, and the gate above will require it
to be documented the moment anything reads it.

| Vendor | Sprint | What is held | Note |
|---|---|---|---|
| Razorpay | S4 (E7) | Key id, key secret, **webhook signing secret** | The signing secret is the one that matters: §43.4 makes an unverified webhook not a payment event, and `guardPaymentSignatureVerified` already refuses without it |
| Shiprocket | S5 (E9) | API credentials | Sandbox in every non-production environment (§17.1) |
| WhatsApp BSP | S3 (E5) | API token, template ids | E0.12 templates are already drafted and awaiting approval |
| Cloudflare R2 | S2 (E4) | Access key, secret, bucket names | Separate private buckets; uploads served from a storage domain, never the application origin (§30.1) |
| Sanity | S2 (E3) | Project id, dataset, read token | |
| Meilisearch | S3 | Host, admin key, **search key** | The search key is public by design; the admin key never reaches a browser |
| Sentry | S0–S6 | DSN, auth token for source maps | DSN is public; the auth token is not |
| GA4 | S6 | Measurement id | Public |

---

## The secret manager

**Render environment groups** (§30.1, §17.2), one group per environment, with Terraform declaring
Neon and Cloudflare (§17.2). Local development is the only environment where a value may be readable
by a person.

Rules, all from §30.1 and §27.2:

1. **Rotated on staff departure.** Every secret, not the ones that feel important.
2. **Never in the repository or in client code.** The gate above and CI secret-scanning both check
   this; neither is a substitute for the other.
3. **Never reuse a value across environments,** and never paste a staging value into a local `.env`
   to reproduce a bug — that is how a deployed secret ends up in a shell history and a crash report.
4. **Sandbox credentials everywhere except production** (§17.1). A live Razorpay key in staging is a
   real charge on a rehearsal.

### Still owner-owned

Provisioning the groups, populating them, and setting a rotation date. Nothing in code is blocked by
it — local development runs on `.env.example` values — but **staging cannot exist without it**, which
is what keeps E0.9 and E0.10 open.

---

## 2FA

§30.1 makes TOTP **mandatory on every admin account**, with optional WebAuthn, and §17.1 lists 2FA
enforcement as a property of the production environment. Medusa's auth module encrypts stored TOTP
seeds with `AUTH_MFA_ENCRYPTION_KEY`, which is therefore the key protecting the second factor: losing
it locks every admin out of their own authenticator, and leaking it makes the second factor
ornamental. It belongs in the secret manager alongside `JWT_SECRET`, and it must be backed up
somewhere the same incident cannot destroy.

§30.1 also puts **Cloudflare Access in front of `/admin`** as a second, network-layer gate, so a
credential leak alone is insufficient.

**Status: not enforced.** No admin account exists in a deployed environment yet, because no deployed
environment exists yet (E0.9). Enforcement has to be switched on *before* the first non-owner account
is created — retrofitting 2FA onto accounts already in use means a coordinated enrolment across
everyone at once, which is how it gets postponed indefinitely.

---

## Related

- [`packages/rbac/`](../packages/rbac/) — what each role may do once authenticated (§8, D12)
- [`DECISIONS.md`](../DECISIONS.md) D12 — the RBAC ruling
- [`docs/OPEN_QUESTIONS.md`](OPEN_QUESTIONS.md) OQ12 — admin users carry no role claim yet, so
  everyone resolves to `staff`

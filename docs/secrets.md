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
| `PROOF_TOKEN_SECRET` | backend | **Secret** | **E5.6.** HMAC key behind every proof approval link. Read in exactly one place — `ProofingModuleService.digestFor` — which refuses rather than falling back to an unkeyed hash if it is absent or under 32 characters. This is the only credential in the system that stands between a guessed URL and an approved order: the proof endpoints are deliberately unauthenticated (D6), so there is no session behind it. Rotating it invalidates every link already in a customer's inbox, which under D15 means every outstanding proof — so rotate by re-sending, not by editing |
| `PROOF_CUT_OFF_HOURS` | backend | Config | **C1's cut-off, and an owner input (OQ3).** Defaults to 96h. Not a secret and still worth listing: it decides when an unanswered order is cancelled and refunded. `buildChaseSchedule` refuses a value at or below the last chase, so a typo cannot wedge orders in `proof_sent` — but it can shorten a customer's window, which is a business decision made by editing an environment variable |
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
| Razorpay | S4 (E7) | Key id, key secret, **webhook signing secret** | **Account exists (owner, 2026-08-07)** — KYC lead time is off the critical path. The signing secret is still the one that matters: §43.4 makes an unverified webhook not a payment event, and `guardPaymentSignatureVerified` already refuses without it. An account without that secret is not an integration |
| Shiprocket | S5 (E9) | API credentials | Sandbox in every non-production environment (§17.1) |
| ~~WhatsApp BSP~~ | ~~S3 (E5)~~ | ~~API token, template ids~~ | **Not provisioned — deferred out of Phase 1 by D15.** No WhatsApp secret exists in any environment, and nothing reads one. Reinstating means an account, submission and BSP approval before a token exists at all |
| Resend (email) | S4 (E11) | API key, **sending-domain DNS: SPF, DKIM, DMARC** | **Promoted to launch-critical by D15** — with WhatsApp deferred this is the only automated channel, and the proof loop rides on it (risk R14). The DNS records are not secrets but they gate delivery, so they are tracked here with the key |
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

### The enforcement point exists — E8

`apps/backend/src/lib/admin-guard.ts` refuses any custom admin route whose identity does not carry a
verified second factor. Three properties are worth stating, because each is a decision:

- **It is checked before the capability.** A single-factor session is told it is single-factor
  whatever it was asking for. Telling it "you may not do that" instead sends an admin looking for a
  permissions problem they do not have.
- **The absence of the claim is a refusal, not a pass.** That is the whole value of enforcing it here
  rather than trusting the login screen: a token minted by a path that skipped the second factor is
  exactly the token this check exists to stop, and treating "no marker" as "probably fine" lets it
  through. Only a literal `true` satisfies it — a provider writing the string `"false"` would
  otherwise pass, because every non-empty string is truthy.
- **`ADMIN_2FA_ENFORCED` defaults to on in production and off elsewhere.** Unset is not "off". The
  asymmetry is the one `src/api/middlewares.ts` already applies to the rate limiter, and for the same
  reason: a developer with no identity provider issuing MFA claims should get a working admin, and a
  deployed instance silently accepting single-factor sessions because one variable was never set is
  the failure this section exists to prevent.

### Still owner-owned: making the claim true

The guard reads `app_metadata.mfa_verified`. **Wiring the auth provider to set it once TOTP has been
verified is configuration, not code**, and it belongs with the same provisioning work as the secret
manager itself. Until it is done, setting `ADMIN_2FA_ENFORCED=true` locks the custom admin routes for
everybody — which is the correct direction to fail, and is why the flag exists rather than a hard-coded
constant.

**Status: enforced in code, not yet satisfiable in any environment.** No admin account exists in a
deployed environment yet, because no deployed environment exists yet (E0.9). Enforcement has to be
switched on *before* the first non-owner account is created — retrofitting 2FA onto accounts already in
use means a coordinated enrolment across everyone at once, which is how it gets postponed indefinitely.

---

## Roles

§30.1's four roles — `owner`, `manager`, `staff`, `production` — live on the identity as a claim
(`DECISIONS.md` D6), and E8 gives them a writer:

```bash
npm run role:grant --workspace @tmm/backend -- --list
npm run role:grant --workspace @tmm/backend -- --email owner@themeltedmuse.com --role owner
```

`POST /admin/users/:id/role` does the same thing from the admin, owner only. Both go through
`apps/backend/src/lib/admin-roles.ts`, so the `admin_role_granted` audit row §30.1 requires cannot be
the thing a second copy forgot.

**The script exists because of the bootstrap.** `MANAGE_USERS_AND_ROLES` is granted to `owner` alone —
that is the row holding §8's whole table up — which means the *first* owner cannot be granted over
HTTP. The alternative was an environment variable naming a bootstrap superuser: a permanent backdoor
in the request path, for a one-time need, still there in year three. Deploy credentials are a better
proxy for "is allowed to do this", and they leave the same audit row.

**A user must have signed in at least once** before a role can be granted: the claim lives on the auth
identity, and the identity is created by the first sign-in.

**What a grant does not yet do is end an existing session** — see `docs/archive/OPEN_QUESTIONS.md` **OQ27**.
Cloudflare Access is the other half of that answer for a departing staff member, because removing them
there ends the session regardless of the token.

---

## Related

- [`packages/rbac/`](../packages/rbac/) — what each role may do once authenticated (§8, D12)
- [`DECISIONS.md`](architecture/DECISIONS.md) D12 — the RBAC ruling
- [`apps/backend/src/lib/admin-guard.ts`](../apps/backend/src/lib/admin-guard.ts) — where the claim
  and the second factor are read, and every denial audited (§8, §30.1)
- [`apps/backend/src/lib/admin-roles.ts`](../apps/backend/src/lib/admin-roles.ts) — the single writer
  of the role claim
- [`docs/archive/OPEN_QUESTIONS.md`](archive/OPEN_QUESTIONS.md) OQ12 — resolved by E8; an account with no claim still
  resolves to `staff`, and a malformed one is now refused rather than downgraded
- [`docs/archive/OPEN_QUESTIONS.md`](archive/OPEN_QUESTIONS.md) OQ27 — a role change does not yet revoke an open
  session
- [`docs/archive/e8-order-management-admin.md`](archive/e8-order-management-admin.md) — the record of the work that
  built both, including what has never been run

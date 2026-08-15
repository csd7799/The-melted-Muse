# Runbook — site down

The storefront is not serving, or is serving errors. **RTO target: under 4 hours** (§31.4) — but the
realistic target here is minutes, because unlike a restore this is usually a rollback or a restart.

---

## 1. Am I in the right runbook?

- Uptime check failing, or the site unreachable from a phone on mobile data (not just your network).
- 5xx across pages rather than on one route.
- Sentry error volume vertical.

**If one route is broken and the rest serve, this is not "site down"** — it is a bug, and probably
[bad-deployment.md](bad-deployment.md).

---

## 2. What is happening to customers right now?

Everything is stopped: browsing, checkout, and the proof-approval links in every email already sent.
That last one is easy to forget and it is the one with a deadline attached — a customer clicking an
approval link during the outage sees a dead site, and [ADR
0002](../adr/0002-proof-non-response.md)'s non-response handling cannot distinguish "did not
approve" from "could not".

**Communicate early.** A status message costs nothing and is the difference between an outage and a
mystery.

---

## 3. Procedure

Work outside-in. Most of these take under a minute and eliminate whole categories.

### 3.1 Is it us?

1. **DNS and certificate.** §31.3 alerts 30 days before expiry, so an expired certificate here means
   the alert was missed rather than absent — check it anyway, because it presents as total outage
   and takes minutes to fix.
2. **Cloudflare.** Is traffic reaching the origin at all? An edge misconfiguration looks identical
   to a dead application from the outside.
3. **Provider status.** Render and Neon. If it is theirs, your job changes from repair to
   communication.

### 3.2 Did anything change?

The overwhelmingly likely cause.

- A deploy in the last hour → [bad-deployment.md](bad-deployment.md), roll back now.
- An environment variable edited → check against
  [`check-env-example.mjs`](../../scripts/check-env-example.mjs)'s inventory. A missing variable
  starts the process successfully and fails on the path that reads it, which is why this gate exists.
- A secret rotated → [`docs/secrets.md`](../secrets.md).

### 3.3 Is it the database?

Storefront up, every page erroring, is usually below the application.

- Connection limit exhausted — the most common cause under load, and it presents as total failure
  rather than slowness.
- Neon suspended or at capacity.
- A long-running migration holding locks.

**If the database is unreachable but intact, do not reach for
[database-restore.md](database-restore.md).** A restore because a connection pool was exhausted is
an unforced catastrophe.

### 3.4 Is it saturation?

Traffic spike, bot, or a scraper. §16's rate limiting is Cloudflare's job at the edge; if it is not
holding, tighten it there rather than in the application, where the request has already cost you.

If this is genuine traffic — a post went viral, a festive spike — that is the case §31.4's 3× peak
load test exists to have already answered. See [`load-tests/`](../../load-tests/README.md).

### 3.5 Still nothing

Restart the service. It is not a diagnosis and it resolves a real class of failures.

Then escalate per the response plan — a named person, not a group chat.

---

## 4. How do I know it is over?

- Storefront serving from **outside** your network. Test on mobile data.
- The full purchase path walked once by hand, not just the homepage returning 200.
- Checkout health recovering toward trailing average (§31.3).
- Outbox and dead-letter queues draining.
- **Proof approval links tested.** They were dead for the duration, and any customer who clicked one
  needs the deadline treated as not having run.

---

## 5. What this runbook does not do

It does not diagnose slow. A site serving every page in nine seconds is not down, will not trip an
uptime check, and is losing more money than a short outage — §29.1's budgets and RUM by device class
are what catch it, and there is no runbook for it because the response is not an incident. It is a
performance regression, and the gate is [`lighthouserc.json`](../../lighthouserc.json).

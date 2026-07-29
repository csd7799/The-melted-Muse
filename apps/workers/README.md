# `@tmm/workers` — the worker tier

Roadmap **E0.9**. A separate deployable, per `TECHNICAL_ARCHITECTURE.md` A2:

> Rendering is CPU-bound and bursty; it must be scaled and restarted
> independently of the web tier, and a rendering crash must never take checkout
> with it.

## What is real today

| Piece | State |
|---|---|
| Job catalogue (`src/jobs/names.ts`) | Complete — the 11 jobs §2 names, plus §14.4's scan and I5's moderation |
| Retry / backoff / dead-letter policy (`src/jobs/policies.ts`) | Complete and tested, one table for the whole system |
| Payload contracts (`src/jobs/payloads.ts`) | Complete — identifiers only, and no payload can carry a price (R7) |
| Queue port (`src/queue/port.ts`) | Complete — §3's "queue contract is an internal port" |
| In-memory driver (`src/queue/memory.ts`) | Complete — real policy, injected clock, deterministic tests |
| Config validation and graceful shutdown | Complete |
| **BullMQ driver** | Built (OQ16, 2026-07-29) — verified against a live Redis |
| The processors themselves | Declared stubs, each carrying the roadmap item that fills it in |

Every processor throwing `JobNotImplementedError` is the honest Sprint 0 state.
It is preferable to leaving them unregistered: an unregistered job dead-letters
with "no processor", which reads like an infrastructure fault, whereas this
reads like the truth and names the sprint that fixes it.

## The two drivers

`TECHNICAL_ARCHITECTURE.md` §3 specifies **BullMQ on Redis**. That driver is
built as of 2026-07-29 (OQ16) — `bullmq` and `ioredis` were approved, and
`src/queue/bullmq.ts` implements the same five-method port, so **nothing outside
`src/queue/` changed to gain durability**. That was what the port was for.

`memory` remains for development and tests: it applies the real policy table
with an injected clock, so the whole job layer is testable in milliseconds
without Redis.

**The rule the driver selector exists to enforce is that a misconfiguration
fails rather than degrades.** `bullmq` without a `REDIS_URL` throws; `memory`
under `NODE_ENV=production` is refused by `loadConfig`. A driver name that
quietly became the in-memory queue is how a deployment ends up holding the
outbox in a process's heap, and nobody finds out until a restart.

**One queue per job name**, not one queue with named jobs. BullMQ applies
concurrency and worker lifecycle per *queue*, so sharing one would let a burst
of cheap preview renders occupy every slot while an `outbox.dispatch` carrying a
refund waited behind them. Separating them is what makes `policies.ts` real
rather than declarative.

## Running it

```bash
npm run dev --workspace @tmm/workers     # boots on the in-memory driver
npm run test --workspace @tmm/workers    # 37 tests, no Redis, no wall-clock waits
```

Boot prints the driver, whether it is durable, and how many processors are still
stubs — so `npm run dev` states how much of this tier exists rather than
implying all of it does.

## Environment

| Variable | Default | Notes |
|---|---|---|
| `QUEUE_DRIVER` | `memory` | `bullmq` throws until it is built |
| `NODE_ENV` | `development` | `production` + `memory` is refused |
| `REDIS_URL` | — | Unused by the memory driver; required by BullMQ when it lands |
| `SHUTDOWN_GRACE_MS` | `25000` | Must stay under Render's 30s SIGTERM window |

## Why the tests do not need Redis

`MemoryQueue` is not a mock. It applies the real policy table — real attempt
counts, real exponential backoff arithmetic, real dedupe, a real dead-letter
list — with the clock injected and jobs run on an explicit `drain()`. A test
that exercises "fails twice, succeeds on the third attempt, then a fourth job
dead-letters" finishes in under a millisecond and cannot flake.

The consequence worth having: the retry posture of the entire system is under
test in CI on a runner with no services attached.

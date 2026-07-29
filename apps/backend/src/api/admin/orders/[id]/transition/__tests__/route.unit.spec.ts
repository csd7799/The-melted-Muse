import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ORDER_EVENTS, ORDER_LIFECYCLE_STATES as S } from '@tmm/order-lifecycle'

import { POST } from '../route'
import { COMPLIANCE_MODULE } from '../../../../../../modules/compliance'
import { ORDER_LIFECYCLE_MODULE } from '../../../../../../modules/order-lifecycle'

/**
 * `POST /admin/orders/:id/transition` — the only legal writer of
 * `lifecycle_state` (DECISIONS.md D4).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IS AND IS NOT UNDER TEST HERE
 *
 * The state machine is not. It lives in `@tmm/order-lifecycle`, has no
 * dependencies, and is exhausted over every (state, event, role) triple by its
 * own suite. Re-asserting its rulings through an HTTP handler would produce
 * slower tests that fail in two places for one cause.
 *
 * What is under test is everything the route decides *around* the machine, and
 * every one of those is a place where a correct machine still produces a wrong
 * system:
 *
 *   - the body carries an event and cannot carry a target state (§43.3's
 *     closing bullet — the rule the machine cannot enforce, because a route
 *     that accepted `state` would simply never consult it)
 *   - an unrecognised role falls to `staff`, the least privileged (OQ12)
 *   - a refusal is audited (§43.3 — the attempt is the evidence)
 *   - a refusal writes no state
 *   - the guard counters the machine reads are persisted after it rules
 *
 * All of it runs against fakes. The route resolves two services from the
 * container and calls four methods between them; standing up Postgres to
 * observe those four calls would test MikroORM, not this file.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see apps/backend/src/api/admin/orders/[id]/transition/route.ts
 * @see packages/order-lifecycle/src/machine.test.ts — the machine's own suite
 */

interface LifecycleRecord {
  id: string
  order_id: string
  lifecycle_state: string
  has_personalised_line: boolean
  proof_rounds_used: number
  chase_attempts_made: number
}

/** A record in whatever state the case needs, with the rest at sane defaults. */
function recordAt(overrides: Partial<LifecycleRecord> = {}): LifecycleRecord {
  return {
    id: 'olc_1',
    order_id: 'order_1',
    lifecycle_state: S.AWAITING_PROOF,
    has_personalised_line: true,
    proof_rounds_used: 0,
    chase_attempts_made: 0,
    ...overrides,
  }
}

interface Harness {
  req: AuthenticatedMedusaRequest<{ event?: unknown; reason?: unknown }>
  res: MedusaResponse
  /** What the handler sent. `status` is undefined until it responds. */
  sent: { status?: number; body?: Record<string, unknown> }
  /** Every audit row written, in order. Should never be empty after a call. */
  auditRows: Record<string, unknown>[]
  /** The outbox entries written alongside each audit row. Empty on a refusal. */
  queuedEffects: Record<string, unknown>[][]
  /** Every lifecycle write. Should be empty on a refusal. */
  updates: Record<string, unknown>[]
  /** Responses handed to `completeIdempotent`, i.e. what a retry would replay. */
  remembered: { status: number; body: Record<string, unknown> }[]
  /** One entry per `abandonIdempotent` call — the key released for retry. */
  abandoned: true[]
}

/**
 * What `beginIdempotent` returns (§43.4).
 *
 * `claimed` is the ordinary path — this key is new, proceed. The other two are
 * the whole point of the header and are exercised by their own tests below.
 */
type ClaimOutcome =
  | { outcome: 'claimed' }
  | { outcome: 'in_flight' }
  | { outcome: 'replay'; response: { status: number; body: Record<string, unknown> } }

/** A valid key. 16–128 characters — anything shorter is rejected by the route. */
const VALID_IDEMPOTENCY_KEY = '11111111-2222-3333-4444-555555555555'

function harness(options: {
  event?: unknown
  reason?: unknown
  /** `null` means the order has no lifecycle row at all. */
  record?: LifecycleRecord | null
  /** The `role` claim on the admin user. Omit to simulate a user with none. */
  role?: unknown
  orderId?: string
  extraBody?: Record<string, unknown>
  /**
   * The `Idempotency-Key` header. Defaults to a valid one so the ordinary tests
   * are not all about idempotency; pass `null` to omit the header entirely.
   */
  idempotencyKey?: string | null
  /** What the store says about this key. Defaults to `claimed`. */
  claim?: ClaimOutcome
  /** Make the compare-and-set lose: the row moved between read and write. */
  lostRace?: boolean
}): Harness {
  const record = options.record === undefined ? recordAt() : options.record
  const auditRows: Record<string, unknown>[] = []
  const queuedEffects: Record<string, unknown>[][] = []
  const updates: Record<string, unknown>[] = []
  const sent: { status?: number; body?: Record<string, unknown> } = {}

  const res = {
    status(code: number) {
      sent.status = code
      return res
    },
    json(body: Record<string, unknown>) {
      sent.body = body
      return res
    },
  }

  /*
   * `applyTransition` is a compare-and-set, not an update: it takes the state
   * the machine's answer was computed against and writes only if the row is
   * still in it, returning `null` when it is not. Faked at that level rather
   * than as a plain write, because the `expectedState` argument is the entire
   * concurrency guarantee — a fake that ignored it could not tell a correct
   * route from one that clobbers a concurrent change.
   */
  const lifecycleService = {
    listOrderLifecycles: async () => (record === null ? [] : [record]),
    applyTransition: async (input: Record<string, unknown>) => {
      updates.push(input)
      return options.lostRace === true ? null : { ...record, ...input }
    },
  }

  /*
   * `recordTransition` is one call on purpose: the audit row and the outbox rows
   * commit together (improvement I4). Faking it as one call rather than as
   * `createAuditLogs` + `createOutboxes` keeps that atomicity visible here — a
   * test that could observe an audit row without its effects would be asserting
   * a state the real service cannot produce.
   */
  const remembered: { status: number; body: Record<string, unknown> }[] = []
  const abandoned: true[] = []

  const compliance = {
    recordTransition: async (input: {
      audit: Record<string, unknown>
      effects: Record<string, unknown>[]
    }) => {
      auditRows.push(input.audit)
      queuedEffects.push(input.effects)
    },
    beginIdempotent: async (): Promise<ClaimOutcome> => options.claim ?? { outcome: 'claimed' },
    completeIdempotent: async (input: {
      response: { status: number; body: Record<string, unknown> }
    }) => {
      remembered.push(input.response)
    },
    /*
     * Called when the request throws. The key is released so the caller can
     * retry — a 500 that is locked out for the reclaim window is worse than the
     * 500 itself. A refusal is NOT this path; refusals complete normally.
     */
    abandonIdempotent: async () => {
      abandoned.push(true)
    },
  }

  const req = {
    params: { id: options.orderId ?? 'order_1' },
    body: {
      ...(options.event === undefined ? {} : { event: options.event }),
      ...(options.reason === undefined ? {} : { reason: options.reason }),
      ...options.extraBody,
    },
    auth_context: {
      actor_id: 'user_admin',
      app_metadata: options.role === undefined ? {} : { role: options.role },
    },
    headers: {
      'x-forwarded-for': '203.0.113.7',
      ...(options.idempotencyKey === null
        ? {}
        : { 'idempotency-key': options.idempotencyKey ?? VALID_IDEMPOTENCY_KEY }),
    },
    socket: { remoteAddress: '10.0.0.1' },
    requestId: 'req_test',
    scope: {
      resolve: (key: string) => {
        if (key === ORDER_LIFECYCLE_MODULE) return lifecycleService
        if (key === COMPLIANCE_MODULE) return compliance
        throw new Error(`Unexpected resolve('${key}') — the route should touch two modules.`)
      },
    },
  }

  return {
    req: req as unknown as Harness['req'],
    res: res as unknown as MedusaResponse,
    sent,
    auditRows,
    queuedEffects,
    updates,
    remembered,
    abandoned,
  }
}

describe('POST /admin/orders/:id/transition', () => {
  /* ── §43.3: the body carries an event, never a target state ─────────────── */

  describe('the request cannot express a target state (§43.3, D4)', () => {
    it.each([
      ['a target state instead of an event', undefined, { state: S.SHIPPED }],
      ['a target state alongside a valid event', ORDER_EVENTS.PROOF_SENT, { state: S.SHIPPED }],
    ])('ignores or rejects %s', async (_label, event, extraBody) => {
      const h = harness({ ...(event === undefined ? {} : { event }), extraBody })

      if (event === undefined) {
        await expect(POST(h.req, h.res)).rejects.toThrow(/`event` must be one of/)
        return
      }

      /*
       * With a valid event present the request succeeds — and the point is that
       * the smuggled `state` changed nothing. `proof_sent` from `awaiting_proof`
       * goes to `proof_sent`, not to the `shipped` the caller asked for. A route
       * that honoured it would let one click jump an order to shipped and, as
       * §43.3 puts it, "destroy the reliability of every operational metric in
       * §34".
       */
      await POST(h.req, h.res)
      expect(h.sent.body?.['to']).toBe(S.PROOF_SENT)
      expect(h.updates[0]?.['nextState']).toBe(S.PROOF_SENT)
    })

    it.each([
      ['an unknown event', 'shipped_now'],
      ['a non-string event', 42],
      ['an absent event', undefined],
      // `checkout_submitted` CREATES an order; it is not a transition, and
      // exposing it here would let the admin mint orders through the state route.
      ['checkout_submitted', ORDER_EVENTS.CHECKOUT_SUBMITTED],
    ])('refuses %s', async (_label, event) => {
      const h = harness(event === undefined ? {} : { event })
      await expect(POST(h.req, h.res)).rejects.toThrow(/`event` must be one of/)
      expect(h.updates).toHaveLength(0)
    })

    it('refuses a non-string reason', async () => {
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT, reason: { note: 'x' } })
      await expect(POST(h.req, h.res)).rejects.toThrow(/`reason` must be a string/)
    })
  })

  /* ── §43.4 idempotency ──────────────────────────────────────────────────── */

  describe('idempotency (§43.4, OQ14)', () => {
    it.each([
      ['absent', null],
      ['too short', 'abc123'],
      ['whitespace only', '                    '],
      ['over 128 characters', 'x'.repeat(129)],
    ])('refuses a request whose Idempotency-Key is %s', async (_label, key) => {
      /*
       * `packages/contracts/openapi.yaml` declares this header required, so a
       * route that accepted the request without it was promising callers replay
       * protection it never provided. Rejecting is the only reading that keeps
       * the published contract true.
       */
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT, idempotencyKey: key })
      await expect(POST(h.req, h.res)).rejects.toThrow(/Idempotency-Key/)
      expect(h.updates).toHaveLength(0)
      expect(h.auditRows).toHaveLength(0)
    })

    it('replays the original response byte for byte, without re-running anything', async () => {
      /*
       * The retry must not transition the order a second time. Nothing is
       * written and nothing is audited — the replay is a recording, and the
       * audit row belonging to this key was written by the original request.
       */
      const h = harness({
        event: ORDER_EVENTS.PROOF_SENT,
        claim: {
          outcome: 'replay',
          response: { status: 200, body: { from: S.AWAITING_PROOF, to: S.PROOF_SENT } },
        },
      })
      await POST(h.req, h.res)

      expect(h.sent.status).toBe(200)
      expect(h.sent.body).toEqual({ from: S.AWAITING_PROOF, to: S.PROOF_SENT })
      expect(h.updates).toHaveLength(0)
      expect(h.auditRows).toHaveLength(0)
    })

    it('replays a refusal as a refusal, not as a success', async () => {
      /*
       * The status is replayed alongside the body. Returning 200 with a refusal
       * body would tell a retrying client the order moved when it did not — and
       * a client that retries is precisely one that has already lost track.
       */
      const h = harness({
        event: ORDER_EVENTS.PRODUCTION_STARTED,
        claim: {
          outcome: 'replay',
          response: { status: 403, body: { code: 'not_authorised' } },
        },
      })
      await POST(h.req, h.res)

      expect(h.sent.status).toBe(403)
      expect(h.sent.body).toEqual({ code: 'not_authorised' })
    })

    it('answers 409 while an identical request is still running', async () => {
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT, claim: { outcome: 'in_flight' } })
      await POST(h.req, h.res)

      expect(h.sent.status).toBe(409)
      expect(h.sent.body?.['code']).toBe('request_in_progress')
      expect(h.updates).toHaveLength(0)
    })

    it('remembers a success so the next retry has something to replay', async () => {
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT })
      await POST(h.req, h.res)

      expect(h.remembered).toHaveLength(1)
      expect(h.remembered[0]?.status).toBe(200)
      expect(h.remembered[0]?.body).toEqual(h.sent.body)
    })

    it('releases the key when the request throws, so a 500 stays retryable', async () => {
      /*
       * The distinction that matters: a *refusal* completes and is remembered,
       * a *failure* abandons and is not. Holding the key after a crash would
       * lock the caller out for the whole reclaim window on the one occasion
       * they most need to retry — and the header exists to make retrying safe.
       */
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT, record: null })
      await expect(POST(h.req, h.res)).rejects.toThrow(/has no lifecycle record/)

      expect(h.abandoned).toHaveLength(1)
      expect(h.remembered).toHaveLength(0)
    })

    it('remembers a refusal too — a completed request is a completed request', async () => {
      /*
       * Retrying a refusal would only re-refuse it, and the first "no" is the
       * one carrying the evidential timestamp §43.3 wants. If refusals were not
       * recorded, every retry would write a second audit row for one decision.
       */
      const h = harness({
        event: ORDER_EVENTS.PRODUCTION_STARTED,
        record: recordAt({ lifecycle_state: S.PROOF_APPROVED }),
      })
      await POST(h.req, h.res)

      expect(h.remembered).toHaveLength(1)
      expect(h.remembered[0]?.status).toBe(403)
    })
  })

  /* ── OQ12: least privilege by default ───────────────────────────────────── */

  describe('actor role (§30.1 least privilege, OQ12)', () => {
    it('falls back to staff when the user carries no role claim', async () => {
      /*
       * The security-relevant half of this test is which way the default falls.
       * D6 puts role claims on the identity provider and E8 has not wired them,
       * so every admin user today is unclaimed — meaning this default is not an
       * edge case, it is the live behaviour for all of them. Defaulting to
       * `owner` would read as "trust the admin session" and would let a junior
       * account start production runs.
       */
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT })
      await POST(h.req, h.res)
      expect(h.auditRows[0]?.['actor_role']).toBe('staff')
    })

    it('falls back to staff when the role claim is not a known role', async () => {
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT, role: 'superadmin' })
      await POST(h.req, h.res)
      expect(h.auditRows[0]?.['actor_role']).toBe('staff')
    })

    it('falls back to staff when the claim is not a string', async () => {
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT, role: ['owner'] })
      await POST(h.req, h.res)
      expect(h.auditRows[0]?.['actor_role']).toBe('staff')
    })

    it('honours a recognised role claim', async () => {
      const h = harness({
        event: ORDER_EVENTS.PRODUCTION_STARTED,
        role: 'production',
        record: recordAt({ lifecycle_state: S.PROOF_APPROVED }),
      })
      await POST(h.req, h.res)
      expect(h.auditRows[0]?.['actor_role']).toBe('production')
      expect(h.sent.status).toBe(200)
    })
  })

  /* ── §43.3: every attempt is audited, including the refused ones ────────── */

  describe('auditing', () => {
    it('audits a successful transition with before and after', async () => {
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT, reason: 'first proof' })
      await POST(h.req, h.res)

      expect(h.auditRows).toHaveLength(1)
      const row = h.auditRows[0]!
      expect(row['action']).toBe('order_transitioned')
      expect(row['entity_type']).toBe('order')
      expect(row['entity_id']).toBe('order_1')
      expect(row['actor_id']).toBe('user_admin')
      expect(row['reason']).toBe('first proof')
      expect(row['before']).toEqual({ lifecycle_state: S.AWAITING_PROOF })
      expect((row['after'] as Record<string, unknown>)['lifecycle_state']).toBe(S.PROOF_SENT)
    })

    it('audits a refusal too, with the refusal code', async () => {
      /*
       * "Three weeks later, when a customer asks why they could not cancel" —
       * an unaudited refusal makes that unanswerable. This is the assertion that
       * keeps the audit write above the early return rather than below it, which
       * is a one-line mistake with no other symptom.
       */
      const h = harness({
        event: ORDER_EVENTS.PRODUCTION_STARTED,
        record: recordAt({ lifecycle_state: S.PROOF_APPROVED }),
        // staff by default, and production_started is production-and-above
      })
      await POST(h.req, h.res)

      expect(h.auditRows).toHaveLength(1)
      const after = h.auditRows[0]!['after'] as Record<string, unknown>
      expect(h.auditRows[0]!['action']).toBe('order_transition_refused')
      expect(after['refused']).toBe(true)
      expect(after['refusal_code']).toBe('not_authorised')
      // Nothing moved, so the audited state is unchanged on both sides.
      expect(after['lifecycle_state']).toBe(S.PROOF_APPROVED)
    })

    it('records the forwarded client IP in preference to the socket address', async () => {
      // Behind Render's proxy the socket address is the proxy. §28.3 wants the
      // actor's IP, which only `x-forwarded-for` carries.
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT })
      await POST(h.req, h.res)
      expect(h.auditRows[0]?.['ip']).toBe('203.0.113.7')
    })

    it('omits `reason` entirely when none was given', async () => {
      // Not `reason: undefined` — an absent column and a column set to undefined
      // are different writes, and the model's optionality is the contract.
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT })
      await POST(h.req, h.res)
      expect('reason' in h.auditRows[0]!).toBe(false)
    })
  })

  /* ── A refusal must not move the order ──────────────────────────────────── */

  describe('refusals', () => {
    it('writes no lifecycle state', async () => {
      const h = harness({
        event: ORDER_EVENTS.PRODUCTION_STARTED,
        record: recordAt({ lifecycle_state: S.PROOF_APPROVED }),
      })
      await POST(h.req, h.res)
      expect(h.updates).toHaveLength(0)
    })

    it('answers 403 for an authorisation refusal and 409 for a guard refusal', async () => {
      const unauthorised = harness({
        event: ORDER_EVENTS.PRODUCTION_STARTED,
        record: recordAt({ lifecycle_state: S.PROOF_APPROVED }),
      })
      await POST(unauthorised.req, unauthorised.res)
      expect(unauthorised.sent.status).toBe(403)
      expect(unauthorised.sent.body?.['code']).toBe('not_authorised')

      /*
       * A guard that said no is not an authorisation failure — the caller was
       * entitled to ask, the order simply was not in a position to answer yes.
       * 409 tells a client to show the reason; 403 tells it to hide the button.
       */
      const exhausted = harness({
        event: ORDER_EVENTS.PROOF_CHANGE_REQUESTED,
        record: recordAt({ lifecycle_state: S.PROOF_SENT, proof_rounds_used: 3 }),
      })
      await POST(exhausted.req, exhausted.res)
      expect(exhausted.sent.status).toBe(409)
      expect(exhausted.sent.body?.['code']).toBe('proof_rounds_exhausted')
    })

    describe('payment_confirmed — money is confirmed by webhook, never by a button', () => {
      it.each(['owner', 'manager', 'staff', 'production'])(
        'refuses a %s who asks for it (the transition is system-only)',
        async (role) => {
          const h = harness({
            event: ORDER_EVENTS.PAYMENT_CONFIRMED,
            role,
            record: recordAt({ lifecycle_state: S.PENDING_PAYMENT }),
          })
          await POST(h.req, h.res)
          expect(h.sent.status).toBe(403)
          expect(h.sent.body?.['code']).toBe('not_authorised')
          expect(h.updates).toHaveLength(0)
        },
      )

      it('still refuses a user whose role claim says "system"', async () => {
        /*
         * `system` is a real `ActorRole`, so a claim carrying it passes the
         * authorisation gate — the role list alone does not separate the
         * Razorpay webhook from a person who can edit their own claims. The
         * signature guard is what does, and the route hard-codes
         * `paymentSignatureVerified: false` because an admin click carries no
         * signature (§43.4).
         *
         * This is the second layer, and it is the one that matters: if
         * `paymentSignatureVerified` ever becomes caller-supplied, this test
         * fails and the exposure it describes is an admin marking an unpaid
         * order paid.
         */
        const h = harness({
          event: ORDER_EVENTS.PAYMENT_CONFIRMED,
          role: 'system',
          record: recordAt({ lifecycle_state: S.PENDING_PAYMENT }),
        })
        await POST(h.req, h.res)
        expect(h.sent.status).toBe(409)
        expect(h.sent.body?.['code']).toBe('payment_signature_not_verified')
        expect(h.updates).toHaveLength(0)
      })
    })
  })

  /* ── The counters the guards read on the next request ───────────────────── */

  describe('guard counters', () => {
    it('increments proof_rounds_used when the machine says increment_proof_round', async () => {
      /*
       * The counter is what bounds proofing at three rounds (§37.3). If the
       * route drops the increment, the guard reads 0 forever and the bound
       * silently stops existing — with no error anywhere.
       */
      const h = harness({
        event: ORDER_EVENTS.PROOF_CHANGE_REQUESTED,
        record: recordAt({ lifecycle_state: S.PROOF_SENT, proof_rounds_used: 1 }),
      })
      await POST(h.req, h.res)
      /* The route no longer computes `proof_rounds_used + 1` — it asks the
         service to increment, so the read-modify-write cannot race. Asserting
         the instruction rather than the arithmetic is the stronger test: it is
         what the route is now responsible for. */
      expect(h.updates[0]).toMatchObject({
        id: 'olc_1',
        expectedState: S.PROOF_SENT,
        nextState: S.AWAITING_PROOF,
        incrementProofRound: true,
      })
    })

    it('passes the state the machine ruled on, so a concurrent move cannot be clobbered', async () => {
      /*
       * `expectedState` is the whole concurrency guarantee. The machine's answer
       * is an answer *about* the state that was read; if the row has moved since,
       * applying it would overwrite whatever happened in between. Passing
       * `outcome.from` rather than, say, the record's current value is what makes
       * the write conditional on the read still being true.
       */
      const h = harness({
        event: ORDER_EVENTS.PROOF_SENT,
        record: recordAt({ lifecycle_state: S.AWAITING_PROOF }),
      })
      await POST(h.req, h.res)
      expect(h.updates[0]?.['expectedState']).toBe(S.AWAITING_PROOF)
    })

    it('answers 409 and writes nothing when it loses the race', async () => {
      /*
       * Nothing at all: no state, no audit row, no queued effect. An audit row
       * here would record a transition that did not happen, and a queued effect
       * would dispatch a refund for it.
       */
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT, lostRace: true })
      await POST(h.req, h.res)

      expect(h.sent.status).toBe(409)
      expect(h.sent.body?.['code']).toBe('state_changed_concurrently')
      expect(h.auditRows).toHaveLength(0)
      expect(h.queuedEffects).toHaveLength(0)
    })

    it('remembers the lost race under the idempotency key', async () => {
      /*
       * A retry under the same key must not produce a different answer — that is
       * what the key means. A caller who genuinely wants a fresh attempt against
       * the moved order issues a fresh key, having re-read it.
       */
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT, lostRace: true })
      await POST(h.req, h.res)
      expect(h.remembered[0]?.status).toBe(409)
    })

    it('resets chase_attempts_made on proof_sent (OQ4)', async () => {
      // A new proof starts a new response window, so chases belong to the proof
      // rather than to the order. §43.3 is silent; this is the recorded reading.
      const h = harness({
        event: ORDER_EVENTS.PROOF_SENT,
        record: recordAt({ lifecycle_state: S.AWAITING_PROOF, chase_attempts_made: 2 }),
      })
      await POST(h.req, h.res)
      expect(h.updates[0]).toMatchObject({ resetChaseAttempts: true })
    })

    it('leaves counters untouched on a transition that names neither', async () => {
      const h = harness({
        event: ORDER_EVENTS.PROOF_APPROVED,
        role: 'manager',
        record: recordAt({ lifecycle_state: S.PROOF_SENT, proof_rounds_used: 2 }),
      })
      await POST(h.req, h.res)
      expect(h.updates[0]).toMatchObject({
        incrementProofRound: false,
        resetChaseAttempts: false,
      })
    })
  })

  /* ── Preconditions ──────────────────────────────────────────────────────── */

  describe('preconditions', () => {
    it('404s an order with no lifecycle row, and audits nothing', async () => {
      /*
       * Audits nothing because nothing was attempted against a real order — and
       * because the alternative is an audit row pointing at an entity that does
       * not exist, which is worse than no row.
       */
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT, record: null })
      await expect(POST(h.req, h.res)).rejects.toThrow(/has no lifecycle record/)
      expect(h.auditRows).toHaveLength(0)
      expect(h.updates).toHaveLength(0)
    })

    it('404s before resolving anything, when the order id is missing from the path', async () => {
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT })
      // Medusa always populates `:id`, but the route guards it rather than
      // asserting it — an undefined id would otherwise be audited as the string
      // "undefined" against a real audit table.
      ;(h.req as unknown as { params: Record<string, unknown> }).params = {}
      await expect(POST(h.req, h.res)).rejects.toThrow(/Order id is required/)
    })
  })

  /* ── The outbox (improvement I4) ────────────────────────────────────────── */

  describe('effects are owed, not merely reported', () => {
    it('queues every effect the route does not perform itself', async () => {
      /*
       * A route that returned `lock_print_file` without queueing it would look
       * identical, in the response, to one that guaranteed it. The outbox row is
       * the difference between "the machine said this" and "this will happen".
       */
      const h = harness({
        event: ORDER_EVENTS.PRODUCTION_STARTED,
        role: 'production',
        record: recordAt({ lifecycle_state: S.PROOF_APPROVED }),
      })
      await POST(h.req, h.res)

      const topics = h.queuedEffects[0]!.map((entry) => entry['topic'])
      expect(topics).toEqual(expect.arrayContaining(['lock_print_file', 'freeze_design']))
      expect(h.sent.body?.['queued_effects']).toEqual(topics)
    })

    it('does not queue increment_proof_round — it is performed inline', async () => {
      /*
       * The counter is read by a guard on the very next request, so routing it
       * through the dispatcher would make §37.3's three-round bound lag by up to
       * a tick. Queueing it as well as writing it would double-count.
       */
      const h = harness({
        event: ORDER_EVENTS.PROOF_CHANGE_REQUESTED,
        record: recordAt({ lifecycle_state: S.PROOF_SENT, proof_rounds_used: 1 }),
      })
      await POST(h.req, h.res)

      const topics = h.queuedEffects[0]!.map((entry) => entry['topic'])
      expect(topics).not.toContain('increment_proof_round')
      // ...but it was instructed, in the same request.
      expect(h.updates[0]).toMatchObject({ incrementProofRound: true })
    })

    it('gives each effect a self-contained payload, not a reference to the order', async () => {
      /*
       * The dispatcher runs later. If the payload were `{ order_id }` alone, the
       * handler would re-read an order that may have moved on again, and would
       * act on a transition that is no longer the current one.
       */
      const h = harness({
        event: ORDER_EVENTS.PRODUCTION_STARTED,
        role: 'production',
        reason: 'rush job',
        record: recordAt({ lifecycle_state: S.PROOF_APPROVED }),
      })
      await POST(h.req, h.res)

      expect(h.queuedEffects[0]![0]!['payload']).toMatchObject({
        order_id: 'order_1',
        from: S.PROOF_APPROVED,
        to: S.IN_PRODUCTION,
        event: ORDER_EVENTS.PRODUCTION_STARTED,
        actor_role: 'production',
        actor_id: 'user_admin',
        reason: 'rush job',
      })
    })

    it('queues nothing at all on a refusal', async () => {
      /*
       * The failure this rules out is a refund dispatched for a cancellation the
       * machine declined. Money moving on a transition that did not happen is
       * the worst outcome in the file, so it gets its own assertion rather than
       * relying on the early return staying above the queueing code.
       */
      const h = harness({
        event: ORDER_EVENTS.PRODUCTION_STARTED,
        record: recordAt({ lifecycle_state: S.PROOF_APPROVED }),
      })
      await POST(h.req, h.res)

      expect(h.auditRows).toHaveLength(1)
      expect(h.queuedEffects[0]).toEqual([])
    })

    it('writes the lifecycle state before the audit and outbox (OQ11)', async () => {
      /*
       * The two writes cannot share a transaction — §4.2 draws a module boundary
       * between them and D2 accepts that. So the crash window has to fall on the
       * survivable side: an order that moved with no audit row is recoverable;
       * effects dispatched for a transition that never happened are not.
       */
      const order: string[] = []
      const h = harness({ event: ORDER_EVENTS.PROOF_SENT })
      const lifecycle = h.req.scope.resolve(ORDER_LIFECYCLE_MODULE) as unknown as {
        applyTransition: (d: unknown) => Promise<unknown>
      }
      const compliance = h.req.scope.resolve(COMPLIANCE_MODULE) as unknown as {
        recordTransition: (i: unknown) => Promise<void>
      }
      const originalUpdate = lifecycle.applyTransition.bind(lifecycle)
      const originalRecord = compliance.recordTransition.bind(compliance)
      lifecycle.applyTransition = async (d) => {
        order.push('lifecycle')
        return originalUpdate(d)
      }
      compliance.recordTransition = async (i) => {
        order.push('compliance')
        return originalRecord(i)
      }

      await POST(h.req, h.res)
      expect(order).toEqual(['lifecycle', 'compliance'])
    })
  })
})

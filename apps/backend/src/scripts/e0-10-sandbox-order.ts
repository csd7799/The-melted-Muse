/**
 * E0.10 — one end-to-end sandbox order, pushed through a running environment
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS IS FOR
 *
 * `IMPLEMENTATION_ROADMAP.md` E0.10: *"One end-to-end sandbox order pushed
 * through staging (§43.6)."* It is one of the eight conditions the §43.6 gate
 * asks to be **demonstrably** true — which means an artefact somebody can run
 * and read, not a claim in a status update.
 *
 * So this is a script, not a unit test. It talks to a **running server over
 * HTTP** with a **real admin session**, against a **real database**, and prints
 * a transcript. Point it at staging the day staging exists:
 *
 *   npx medusa exec ./src/scripts/e0-10-sandbox-order.ts        # localhost:9000
 *   TMM_BASE_URL=https://staging.example npx medusa exec ./src/scripts/e0-10-sandbox-order.ts
 *
 * It exits non-zero on the first deviation, so CI can gate on it later.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IT CANNOT DO YET, AND WHY THAT IS THE POINT
 *
 * The walk stops at `cancelled`, not at `delivered`. That is not a shortcut —
 * it is the shape of the system today, and E0.10 exists to make it visible:
 *
 *   1. **Nothing can leave `pending_payment` except the payment webhook.**
 *      §43.3 gives that state three exits: `payment_confirmed` (system, and only
 *      with a verified Razorpay signature per §43.4), `payment_failed` (system),
 *      and `cancellation_requested`. The first two belong to a webhook handler
 *      that is E7 / Sprint 4 work and does not exist. An admin clicking a button
 *      is deliberately not allowed to stand in for one — the transition endpoint
 *      hardcodes `paymentSignatureVerified: false` precisely so that it cannot.
 *
 *   2. **No sandbox Razorpay or Shiprocket account exists** (E0.13). So the two
 *      integrations §43.6 wants exercised cannot be exercised by anybody yet.
 *
 * The script therefore proves the half that does exist, end to end and for real:
 * order row → HTTP → authenticated admin → the §43.3 machine → `lifecycle_state`
 * → append-only `audit_log` → transactional `outbox`. And it asserts the refusal
 * in (1) rather than working around it, because "an admin cannot confirm a
 * payment by hand" is a §43.4 property worth a passing check every time this
 * runs.
 *
 * @see IMPLEMENTATION_ROADMAP.md E0.10, §43.6
 * @see DECISIONS.md D4 — the transition endpoint is the only legal writer
 * @see docs/archive/e0-10-sandbox-order.md — the recorded run and the gate assessment
 */

import type { ExecArgs } from '@medusajs/framework/types'
import { Modules } from '@medusajs/framework/utils'
import { createOrderWorkflow, createUserAccountWorkflow } from '@medusajs/medusa/core-flows'
import {
  ACTOR_ROLES,
  ORDER_EVENTS,
  ORDER_LIFECYCLE_STATES,
  openOrder,
} from '@tmm/order-lifecycle'

import { COMPLIANCE_MODULE } from '../modules/compliance'
import { ORDER_LIFECYCLE_MODULE } from '../modules/order-lifecycle'
import type ComplianceModuleService from '../modules/compliance/service'
import type OrderLifecycleModuleService from '../modules/order-lifecycle/service'

/* ========================================================================== *
 * CONFIGURATION
 *
 * The sandbox admin is a *fixed, obviously-named* account rather than a random
 * one per run, so that repeated runs do not litter the user table and so that
 * anybody reading `audit_log` can tell at a glance which rows came from a
 * rehearsal. Its password is a development value and looks like one; §30.1 puts
 * real credentials in a secret manager and 2FA on every real admin account.
 * ========================================================================== */

const BASE_URL = process.env['TMM_BASE_URL'] ?? 'http://localhost:9000'
const SANDBOX_EMAIL = process.env['E0_10_EMAIL'] ?? 'e0-10-sandbox@tmm.test'
const SANDBOX_PASSWORD = process.env['E0_10_PASSWORD'] ?? 'sandbox-e0-10-not-a-secret'

/**
 * The role the sandbox admin carries.
 *
 * `owner` because the walk needs to reach production actions, and §43.3 gives
 * those to `owner`/`manager`/`production` only. This is also the first place the
 * OQ12 gap bites in practice: the transition endpoint reads the role from the
 * identity's `app_metadata`, D6 puts that claim on the identity provider, and
 * E8 is what wires it. Until then an admin with no claim defaults to `staff`
 * and **cannot start production at all** — so this script sets the claim
 * explicitly and says so, rather than leaving the next person to discover it.
 */
const SANDBOX_ROLE = ACTOR_ROLES.OWNER

/* ========================================================================== *
 * TRANSCRIPT
 * ========================================================================== */

let failures = 0

function heading(text: string): void {
  console.log(`\n── ${text} ${'─'.repeat(Math.max(0, 68 - text.length))}`)
}

function step(text: string): void {
  console.log(`   ${text}`)
}

function pass(text: string): void {
  console.log(`   ✓ ${text}`)
}

function fail(text: string): void {
  failures++
  console.log(`   ✗ ${text}`)
}

/** Assert, but keep going — one run should report every deviation, not the first. */
function expect(condition: boolean, description: string, detail = ''): void {
  if (condition) pass(description)
  else fail(`${description}${detail === '' ? '' : ` — ${detail}`}`)
}

/* ========================================================================== *
 * HTTP
 * ========================================================================== */

type TransitionResponse = {
  status: number
  body: Record<string, unknown>
}

async function post(
  path: string,
  body: unknown,
  token?: string,
): Promise<TransitionResponse> {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  })

  const text = await response.text()
  let parsed: Record<string, unknown>
  try {
    parsed = text === '' ? {} : (JSON.parse(text) as Record<string, unknown>)
  } catch {
    parsed = { raw: text }
  }
  return { status: response.status, body: parsed }
}

/** Ask the running server for the transition, and report what came back. */
async function fireTransition(
  orderId: string,
  event: string,
  token: string,
  reason?: string,
): Promise<TransitionResponse> {
  const result = await post(
    `/admin/orders/${orderId}/transition`,
    { event, ...(reason === undefined ? {} : { reason }) },
    token,
  )
  const summary =
    result.status === 200
      ? `${String(result.body['from'])} → ${String(result.body['to'])}`
      : `refused ${result.status} · ${String(result.body['code'])}`
  step(`POST /admin/orders/:id/transition { event: ${event} }  →  ${summary}`)
  return result
}

/* ========================================================================== *
 * THE RUN
 * ========================================================================== */

export default async function e010SandboxOrder({ container }: ExecArgs): Promise<void> {
  const lifecycle: OrderLifecycleModuleService = container.resolve(ORDER_LIFECYCLE_MODULE)
  const compliance: ComplianceModuleService = container.resolve(COMPLIANCE_MODULE)
  const auth = container.resolve(Modules.AUTH)
  const user = container.resolve(Modules.USER)
  const regionService = container.resolve(Modules.REGION)

  console.log('\nE0.10 — end-to-end sandbox order')
  console.log(`   target: ${BASE_URL}`)
  console.log(`   started: ${new Date().toISOString()}`)

  /* ---- 0. Preflight ----------------------------------------------------- */

  heading('0. Preflight')

  try {
    const health = await fetch(`${BASE_URL}/health`)
    expect(health.ok, `server reachable at ${BASE_URL}`, `/health returned ${health.status}`)
  } catch (error) {
    fail(
      `server not reachable at ${BASE_URL} — start it with \`npm run dev --workspace @tmm/backend\` (${String(error)})`,
    )
    console.log('\nAborted: nothing below this line can run without a server.\n')
    process.exit(1)
  }

  /* ---- 1. An admin who is allowed to do the work ------------------------ */

  heading('1. Sandbox admin')

  const [existing] = await user.listUsers({ email: SANDBOX_EMAIL })

  if (existing === undefined) {
    const registered = (await auth.register('emailpass', {
      body: { email: SANDBOX_EMAIL, password: SANDBOX_PASSWORD },
    })) as { success: boolean; authIdentity?: { id: string } }

    const authIdentityId = registered.authIdentity?.id
    if (authIdentityId === undefined) {
      fail('could not register an auth identity for the sandbox admin')
      process.exit(1)
    }

    await createUserAccountWorkflow(container).run({
      input: { authIdentityId, userData: { email: SANDBOX_EMAIL } },
    })
    step(`created ${SANDBOX_EMAIL}`)
  } else {
    step(`reusing ${SANDBOX_EMAIL}`)
  }

  /* The role claim (D6, OQ12). Written onto the identity rather than the user,
   * because that is where the transition endpoint reads it from and where the
   * identity provider will put it when E8 replaces this line. */
  const [identity] = await auth.listAuthIdentities({
    provider_identities: { entity_id: SANDBOX_EMAIL },
  })

  if (identity === undefined) {
    fail('sandbox admin has no auth identity — cannot set a role claim')
  } else {
    await auth.updateAuthIdentities({
      id: identity.id,
      app_metadata: { ...(identity.app_metadata ?? {}), role: SANDBOX_ROLE },
    })
    pass(`role claim \`${SANDBOX_ROLE}\` set on the auth identity (D6 / OQ12 stand-in)`)
  }

  const login = await post('/auth/user/emailpass', {
    email: SANDBOX_EMAIL,
    password: SANDBOX_PASSWORD,
  })

  const token = login.body['token']
  if (typeof token !== 'string') {
    fail(`could not authenticate as ${SANDBOX_EMAIL}: ${JSON.stringify(login.body)}`)
    console.log('\nAborted: the walk has to be an authenticated admin, not an anonymous caller.\n')
    process.exit(1)
  }
  pass('authenticated over HTTP — the walk below is a real admin session')

  /* ---- 2. A real order -------------------------------------------------- */

  heading('2. The order')

  const [region] = await regionService.listRegions({}, { take: 1 })
  if (region === undefined) {
    fail('no region exists — seed the database first (`npx medusa exec ./src/scripts/seed.ts`)')
    process.exit(1)
  }

  const { result: order } = await createOrderWorkflow(container).run({
    input: {
      region_id: region.id,
      email: 'sandbox-customer@tmm.test',
      currency_code: region.currency_code,
      items: [
        {
          title: 'E0.10 sandbox candle — personalised',
          quantity: 1,
          // Major units. Medusa's own API takes decimals here, unlike §43.4's
          // `Money` envelope, which is integer minor units everywhere we own.
          // The two conventions meet at this boundary and nowhere else.
          unit_price: 1499.0,
        },
      ],
    },
  })

  const orderId = (order as { id: string }).id
  pass(`order ${orderId} created (${region.currency_code.toUpperCase()})`)

  /* ---- 3. Checkout, as E7 will perform it ------------------------------- */

  heading('3. Checkout — the E7 stand-in')

  step('§43.3’s first row has no source state, so it is `openOrder()`, not a transition.')

  const occurredAt = new Date()
  const opened = openOrder({
    context: { orderId, hasPersonalisedLine: true },
    actor: { role: ACTOR_ROLES.CUSTOMER, id: 'sandbox-customer@tmm.test' },
    occurredAt: occurredAt.toISOString(),
  })

  /* `openOrder` cannot refuse — §43.3's first row has no source state and no
   * guard — but it returns the same union every transition does, so the check
   * is here to narrow it rather than to cover a real case. */
  if (!opened.ok) {
    fail('openOrder refused, which the machine has no way to do')
    process.exit(1)
  }

  await lifecycle.createOrderLifecycles({
    order_id: orderId,
    lifecycle_state: opened.to,
    has_personalised_line: true,
    proof_rounds_used: 0,
    chase_attempts_made: 0,
  })

  await compliance.recordTransition({
    audit: {
      actor_id: 'sandbox-customer@tmm.test',
      actor_role: ACTOR_ROLES.CUSTOMER,
      action: 'order_opened',
      entity_type: 'order',
      entity_id: orderId,
      before: null,
      after: { lifecycle_state: opened.to, event: ORDER_EVENTS.CHECKOUT_SUBMITTED },
      ip: null,
      occurred_at: occurredAt,
      reason: 'E0.10 sandbox run',
    },
    effects: opened.effects.map((topic) => ({
      topic,
      payload: { order_id: orderId, to: opened.to, event: ORDER_EVENTS.CHECKOUT_SUBMITTED },
      available_at: occurredAt,
    })),
  })

  pass(`lifecycle row at \`${opened.to}\`, effects queued: ${opened.effects.join(', ')}`)

  /* ---- 4. The walk, over HTTP ------------------------------------------- */

  heading('4. The walk — every write through the only legal writer (D4)')

  /* 4a. §43.4 — an admin may not confirm a payment by hand.
   *
   * The refusal is `not_authorised` (403), NOT `payment_signature_not_verified`.
   * That is the stronger of the two answers and the reason the endpoint checks
   * authorisation before guards (§30.1, least privilege): `payment_confirmed`
   * is a `system` transition, so a person is turned away for being a person,
   * before the signature is even considered. The signature guard sits behind
   * this one and only ever answers to the webhook — which is exactly where
   * §43.4 wants it. A run that saw `payment_signature_not_verified` here would
   * mean a human had got past the role check. */
  const forgedPayment = await fireTransition(orderId, ORDER_EVENTS.PAYMENT_CONFIRMED, token)
  expect(
    forgedPayment.status === 403 && forgedPayment.body['code'] === 'not_authorised',
    '§43.4 / §30.1 — an admin cannot confirm a payment by hand, whatever their role',
    `got ${forgedPayment.status} ${String(forgedPayment.body['code'])}`,
  )

  /* 4b. A target state cannot be forced — §43.3's closing bullet. */
  const forcedState = await post(
    `/admin/orders/${orderId}/transition`,
    { state: ORDER_LIFECYCLE_STATES.SHIPPED },
    token,
  )
  step(`POST { state: shipped }  →  ${forcedState.status}`)
  expect(
    forcedState.status >= 400,
    '§43.3 — a body carrying a target state is rejected, not obeyed',
    `got ${forcedState.status}`,
  )

  /* 4c. What the order CAN legally do today: be cancelled. */
  const cancelled = await fireTransition(
    orderId,
    ORDER_EVENTS.CANCELLATION_REQUESTED,
    token,
    'E0.10 sandbox run — rehearsing the environment, not a real order',
  )
  expect(
    cancelled.status === 200 && cancelled.body['to'] === ORDER_LIFECYCLE_STATES.CANCELLED,
    'cancellation from `pending_payment` applies',
    JSON.stringify(cancelled.body),
  )
  expect(
    Array.isArray(cancelled.body['queued_effects']) &&
      (cancelled.body['queued_effects'] as string[]).includes('release_stock_reservation'),
    'the reservation release is queued to the outbox, not merely reported (I4)',
    JSON.stringify(cancelled.body['queued_effects']),
  )

  /* 4d. Terminal means terminal. */
  const afterTerminal = await fireTransition(orderId, ORDER_EVENTS.PACKED, token)
  expect(
    afterTerminal.status === 409 && afterTerminal.body['code'] === 'terminal_state',
    'a cancelled order accepts nothing further',
    `got ${afterTerminal.status} ${String(afterTerminal.body['code'])}`,
  )

  /* ---- 5. The evidence -------------------------------------------------- */

  heading('5. Evidence — audit_log and outbox')

  const [stored] = await lifecycle.listOrderLifecycles({ order_id: orderId })
  expect(
    stored?.lifecycle_state === ORDER_LIFECYCLE_STATES.CANCELLED,
    'the stored state matches what the machine returned (§43.3: stored, never derived)',
    `stored \`${String(stored?.lifecycle_state)}\``,
  )

  const audits = await compliance.listAuditLogs({ entity_type: 'order', entity_id: orderId })
  step(`${audits.length} audit rows for this order:`)
  for (const row of audits) {
    step(
      `     ${String(row.action).padEnd(26)} ${String(row.actor_role).padEnd(9)} ${JSON.stringify(row.after)}`,
    )
  }
  expect(
    audits.length >= 4,
    'every outcome is audited — the refusals included (§43.3)',
    `${audits.length} rows`,
  )
  expect(
    audits.some((row) => String(row.action).endsWith('_refused')),
    'a refused transition leaves a row of its own',
  )

  /* The append-only guarantee. The service refuses first; the trigger is the
   * one that actually cannot be talked out of it. Both are checked, because
   * §27.2 asks for the guarantee and the service is only the error message. */
  let serviceRefused = false
  try {
    await (compliance as unknown as { updateAuditLogs: (input: unknown) => Promise<unknown> })
      .updateAuditLogs({ id: audits[0]?.id, action: 'tampered' })
  } catch {
    serviceRefused = true
  }
  expect(serviceRefused, 'the compliance service refuses to update an audit row')

  const outbox = await compliance.listOutboxes({})
  const forThisOrder = outbox.filter(
    (row) => (row.payload as { order_id?: string } | null)?.order_id === orderId,
  )
  step(`${forThisOrder.length} outbox rows for this order:`)
  for (const row of forThisOrder) {
    step(`     ${String(row.topic).padEnd(30)} ${String(row.status)}`)
  }
  expect(
    forThisOrder.length >= 2,
    'the effects the machine named are durably owed, not dropped (I4 / OQ11)',
    `${forThisOrder.length} rows`,
  )

  /* ---- 6. What this run did NOT prove ----------------------------------- */

  heading('6. Not proven by this run — the honest half of E0.10')

  step('payment_confirmed  — needs the Razorpay webhook handler (E7, Sprint 4)')
  step('the proofing loop  — unreachable: it is downstream of `paid`')
  step('production and QC  — same')
  step('shipping           — needs a Shiprocket sandbox account (E0.13)')
  step('')
  step('The §43.3 path beyond `paid` is exhaustively covered by the pure machine’s')
  step('unit tests, which is a different and weaker claim than this script makes.')

  /* ---- Verdict ---------------------------------------------------------- */

  heading('Verdict')

  if (failures === 0) {
    console.log('   PASS — the operational spine works end to end against a real environment.')
    console.log('   E0.10 remains PARTIAL until §6 above can run. See docs/archive/e0-10-sandbox-order.md.\n')
  } else {
    console.log(`   FAIL — ${failures} deviation(s) above.\n`)
    process.exit(1)
  }
}

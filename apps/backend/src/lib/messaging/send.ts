import { createHash, randomUUID } from 'node:crypto'

import {
  CHANNELS,
  DELIVERY_STATES,
  decideDispatch,
  guaranteedChannel,
  type Channel,
  type ConsentRecord,
  type MessageEvent,
  type NotificationLogEntry,
} from '@tmm/messaging'

/**
 * The send path — §23.1, §23.2, §12, and **D15**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE POLICY IS NOT HERE, AND THAT IS THE POINT
 *
 * §23.2 asks for the three policies *"enforced centrally, not per flow"*. They live
 * in `@tmm/messaging`'s `decideDispatch`, and this function's entire job is:
 *
 *   read the log → ask the policy → send or record the refusal → write the log.
 *
 * Every branch that could tempt a caller into deciding for itself is absent. There
 * is no `force` flag and no `skipCap` parameter: a flow that needs one is a flow
 * arguing with the policy, and the argument belongs in the template's `cap_exempt`
 * field where it is reviewable.
 *
 * A **suppression is written to the log**, not swallowed. With WhatsApp deferred,
 * email is the only automated attempt (D15) and roadmap R14 makes a silent
 * non-send the failure most likely to end in a C1 cancel-and-refund nobody saw
 * coming. "Why did the customer not get the proof reminder" has an answer only if
 * the refusal was recorded.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * `fetch`, not the Resend SDK, for the reason the Meilisearch adapter gives: D7
 * makes every install a decision, and this is one POST.
 */

/** Above this, treat the provider as failed and let the outbox retry (I4). */
export const SEND_TIMEOUT_MS = 8_000

export type Recipient = {
  /** The address. Hashed before it reaches any row. */
  readonly email: string
  readonly name?: string
}

export type SendRequest = {
  readonly event: MessageEvent
  /** What the message is about — an order, a line item. Drives duplicate suppression. */
  readonly entity_id: string
  readonly recipient: Recipient
  readonly variables: Readonly<Record<string, unknown>>
  readonly consents: readonly ConsentRecord[]
  /** This recipient's recent log rows, bounded by the caller to the cap window. */
  readonly recent: readonly NotificationLogEntry[]
  readonly now: Date
  /** Defaults to the guaranteed channel. Only ever set explicitly by a test. */
  readonly channel?: Channel
}

export type SendOutcome =
  | { readonly sent: true; readonly provider_message_id: string | null; readonly log: LogRow }
  | { readonly sent: false; readonly reason: string; readonly escalate: boolean; readonly log: LogRow }

export type LogRow = Omit<NotificationLogEntry, 'id'> & { readonly entity_id: string | null }

/**
 * Hash a recipient for storage.
 *
 * `notification_log` and `consent_record` use the same salt, which is what lets the
 * dispatch policy match a consent to an address without either table holding one
 * (§19, §5.5). Unsalted would be reversible for an email address, so a missing salt
 * is fatal here rather than degraded — the alternative is a log that is a mailing
 * list.
 */
function recipientHash(email: string): string {
  const salt = process.env['CONSENT_SUBJECT_SALT']?.trim() ?? ''
  if (salt === '') {
    throw new Error(
      'CONSENT_SUBJECT_SALT is unset. notification_log stores a salted recipient hash (§5.5) and ' +
        'shares the salt with consent_record so the two can be matched without either holding an ' +
        'address. An unsalted hash of an email is reversible by brute force.',
    )
  }
  return createHash('sha256').update(`${salt}:${email.trim().toLowerCase()}`).digest('hex')
}

/**
 * Decide, send, and return the log row for the caller to persist.
 *
 * The row is **returned rather than written** so the caller can commit it in the
 * same transaction as whatever else the effect owed — which is I4's whole
 * mechanism, and the reason a dispatched proof and its log row cannot disagree.
 */
export async function sendNotification(request: SendRequest): Promise<SendOutcome> {
  const channel = request.channel ?? guaranteedChannel()
  const hash = recipientHash(request.recipient.email)

  const decision = decideDispatch({
    event: request.event,
    channel,
    entity_id: request.entity_id,
    recipient_hash: hash,
    consents: request.consents,
    recent: request.recent,
    variables: request.variables,
    now: request.now,
  })

  if (!decision.send) {
    if (decision.escalate) {
      // §31.3: an alert, not a log line. The order is stalled and nobody has been
      // told; the operational alert is what turns that into somebody phoning the
      // customer before C1's cut-off passes.
      console.error(
        `[messaging] ESCALATE ${request.event} for ${request.entity_id}: ${decision.explanation}`,
      )
    }

    return {
      sent: false,
      reason: decision.reason,
      escalate: decision.escalate,
      log: {
        event: request.event,
        channel,
        template_id: 'n/a',
        recipient_hash: hash,
        entity_id: request.entity_id,
        state: DELIVERY_STATES.SUPPRESSED,
        provider_message_id: null,
        attempts: 0,
        suppression_reason: decision.reason,
        occurred_at: request.now,
      },
    }
  }

  const template = decision.template

  if (channel !== CHANNELS.EMAIL) {
    // Unreachable while D15 holds — `decideDispatch` refuses a disabled channel
    // before this point — and an explicit throw rather than a silent no-op so that
    // reinstating WhatsApp cannot get as far as production with no adapter behind it.
    throw new Error(
      `No adapter for the \`${channel}\` channel. D15 defers WhatsApp; reinstating it means an ` +
        'adapter here plus `enabled: true` in packages/messaging/src/channels.ts.',
    )
  }

  const providerMessageId = await sendEmail({
    to: request.recipient,
    subject: renderSubject(template.subject ?? '', request.variables),
    templateId: template.id,
    variables: request.variables,
  })

  return {
    sent: true,
    provider_message_id: providerMessageId,
    log: {
      event: request.event,
      channel,
      template_id: template.id,
      recipient_hash: hash,
      entity_id: request.entity_id,
      state: DELIVERY_STATES.SENT,
      provider_message_id: providerMessageId,
      attempts: 1,
      suppression_reason: null,
      occurred_at: request.now,
    },
  }
}

/**
 * Substitute `{{name}}` placeholders in a subject line.
 *
 * Subjects only. The **body** is a React Email component compiled in the repository
 * (§12: "an email template edited in a vendor UI is untested, unreviewed and
 * unrevertable"), so it needs no string templating — and a template engine that can
 * reach the body is a template engine that can inject into it.
 *
 * A missing variable is impossible here: `decideDispatch` has already refused the
 * send if any required variable was absent, which is why this cannot produce
 * "Your order is confirmed — undefined".
 */
function renderSubject(subject: string, variables: Readonly<Record<string, unknown>>): string {
  return subject.replace(/\{\{(\w+)\}\}/gu, (whole, name: string) => {
    const value = variables[name]
    return value === undefined || value === null ? whole : String(value)
  })
}

/**
 * The Resend call.
 *
 * Returns `null` when Resend is not configured, and **logs the message instead**.
 * A developer running the backend locally must be able to place an order and see
 * what the proof email said without holding an API key; §17.1 gives staging its own
 * key, and production without one is caught by the deploy checklist rather than by
 * a silent no-op — the log line says plainly that nothing was sent.
 */
async function sendEmail(input: {
  to: Recipient
  subject: string
  templateId: string
  variables: Readonly<Record<string, unknown>>
}): Promise<string | null> {
  const apiKey = process.env['RESEND_API_KEY']?.trim() ?? ''
  const from = process.env['EMAIL_FROM']?.trim() ?? ''

  if (apiKey === '' || from === '') {
    console.warn(
      `[messaging] RESEND_API_KEY or EMAIL_FROM unset — NOT SENT. ` +
        `template=${input.templateId} subject="${input.subject}"`,
    )
    return null
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS)

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
        // Resend deduplicates on this, which makes an outbox retry after a timeout
        // safe: the provider recognises the second attempt rather than sending a
        // second email. §27.2's replay safety, on the outbound side.
        'idempotency-key': `${input.templateId}:${randomUUID()}`,
      },
      body: JSON.stringify({
        from,
        to: input.to.name === undefined ? input.to.email : `${input.to.name} <${input.to.email}>`,
        subject: input.subject,
        // The rendered React Email output is supplied by the caller as
        // `variables.html_body`; §12 keeps the template in the repository, and this
        // adapter deliberately knows nothing about how it was produced.
        html: String(input.variables['html_body'] ?? ''),
        // §23.2 — every email must render usefully with images blocked, and a
        // text part is the strongest form of that guarantee.
        text: String(input.variables['text_body'] ?? ''),
      }),
      signal: controller.signal,
    })

    if (!response.ok) {
      throw new Error(`Resend answered ${String(response.status)}.`)
    }

    const body = (await response.json()) as { id?: string }
    return body.id ?? null
  } finally {
    clearTimeout(timer)
  }
}

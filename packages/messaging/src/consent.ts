/**
 * §30.3 — "three separate consents with timestamp and source. Consent is data,
 * not a boolean."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE THREE THINGS A BOOLEAN CANNOT ANSWER
 *
 *   1. **"Was this customer opted in on 4 October?"** A column holds only the
 *      current value. Answering a complaint about a mail sent three months ago
 *      needs the history, which is why {@link consentAt} takes a date and why
 *      records are append-only — a withdrawal is a new row, never an update.
 *   2. **"Where did they opt in?"** `source` is what distinguishes a checkbox at
 *      checkout from a row somebody imported from a spreadsheet. The second is
 *      not consent, and the only way to tell later is to have recorded it.
 *   3. **"What did they agree to?"** `policy_version` pins the wording. A policy
 *      rewritten in March does not retroactively describe what a customer
 *      accepted in January.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THE RULE THAT KEEPS THE PROOF EMAIL SENDABLE
 *
 * Transactional messages do not require an opt-in, and that is not a loophole —
 * §12 and §23.2 both define transactional as *not marketing* and forbid it from
 * carrying promotions. A proof somebody must approve before their gift is made
 * is part of the purchase. {@link requiresOptIn} is where that distinction is
 * encoded once, so no flow can decide it locally.
 *
 * What *does* stop a transactional message is a **hard bounce or a complaint**.
 * That is a deliverability fact rather than a consent one, and it is handled in
 * `dispatch.ts` — continuing to mail an address that reported us as spam damages
 * the domain that every proof email depends on (roadmap R14).
 */

import {
  CONSENT_TYPES,
  MESSAGE_CLASSES,
  type ConsentRecord,
  type ConsentType,
  type MessageClass,
} from './types.ts'

/** Does a message of this class need a recorded opt-in before it may be sent? */
export function requiresOptIn(messageClass: MessageClass): boolean {
  switch (messageClass) {
    case MESSAGE_CLASSES.MARKETING:
      return true
    case MESSAGE_CLASSES.TRANSACTIONAL:
    case MESSAGE_CLASSES.OPERATIONAL:
      return false
  }
}

/**
 * The state of one consent as of a given instant.
 *
 * Latest record wins, by `occurred_at`. Ties break toward **not granted**: two
 * rows with the same timestamp is a data problem, and the safe reading of a data
 * problem about consent is the one that sends nothing.
 */
export function consentAt(
  records: readonly ConsentRecord[],
  type: ConsentType,
  at: Date,
): { readonly granted: boolean; readonly record: ConsentRecord | null } {
  const relevant = records
    .filter((record) => record.type === type)
    .filter((record) => record.occurred_at.getTime() <= at.getTime())
    .sort(
      (a, b) =>
        a.occurred_at.getTime() - b.occurred_at.getTime() ||
        // Same instant: a withdrawal sorts last, so it wins.
        Number(b.granted) - Number(a.granted),
    )

  const latest = relevant.at(-1) ?? null
  return { granted: latest?.granted ?? false, record: latest }
}

/** Current state, as the account screen renders it. */
export function currentConsents(
  records: readonly ConsentRecord[],
  at: Date,
): Readonly<Record<ConsentType, boolean>> {
  return Object.freeze({
    [CONSENT_TYPES.TRANSACTIONAL]: consentAt(records, CONSENT_TYPES.TRANSACTIONAL, at).granted,
    [CONSENT_TYPES.MARKETING_EMAIL]: consentAt(records, CONSENT_TYPES.MARKETING_EMAIL, at).granted,
    [CONSENT_TYPES.WHATSAPP_MARKETING]: consentAt(records, CONSENT_TYPES.WHATSAPP_MARKETING, at)
      .granted,
  })
}

/**
 * Build the rows for a consent submission.
 *
 * Takes the **full set** of three answers rather than a partial update, because
 * a partial update is how "I unticked marketing" silently becomes "I said
 * nothing about WhatsApp" and the old value survives. Each answer produces a row
 * only if it *changes* the current state — otherwise every page save writes three
 * rows and the history becomes unreadable.
 *
 * §30.3's independence is the property under test here: unticking marketing email
 * must not touch the WhatsApp consent, even though D15 has the channel switched
 * off and nothing is reading it today.
 */
export function recordConsentChange(input: {
  readonly existing: readonly ConsentRecord[]
  readonly answers: Readonly<Partial<Record<ConsentType, boolean>>>
  readonly customer_id: string | null
  readonly subject_hash: string
  readonly source: string
  readonly policy_version: string
  readonly occurred_at: Date
}): readonly Omit<ConsentRecord, 'id'>[] {
  const current = currentConsents(input.existing, input.occurred_at)

  return (Object.keys(input.answers) as ConsentType[])
    .filter((type) => {
      const answer = input.answers[type]
      return answer !== undefined && answer !== current[type]
    })
    .map((type) => ({
      customer_id: input.customer_id,
      subject_hash: input.subject_hash,
      type,
      granted: input.answers[type] === true,
      source: input.source,
      policy_version: input.policy_version,
      occurred_at: input.occurred_at,
    }))
}

/**
 * A withdrawal, as the one-click unsubscribe link produces it.
 *
 * Marketing consents only. There is no "unsubscribe from your own order
 * confirmation" — asking for that in an unsubscribe flow produces a customer who
 * has silently opted out of the proof approval their order cannot complete
 * without, and then a C1 cancellation nobody can explain.
 */
export function withdrawableTypes(): readonly ConsentType[] {
  return Object.freeze([CONSENT_TYPES.MARKETING_EMAIL, CONSENT_TYPES.WHATSAPP_MARKETING])
}

export function isWithdrawable(type: ConsentType): boolean {
  return withdrawableTypes().includes(type)
}

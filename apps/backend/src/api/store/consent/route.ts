import { createHmac, randomUUID } from 'node:crypto'

import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import {
  CONSENT_TYPES,
  currentConsents,
  isWithdrawable,
  recordConsentChange,
  type ConsentRecord,
  type ConsentType,
} from '@tmm/messaging'

import { COMPLIANCE_MODULE } from '../../../modules/compliance'
import type ComplianceModuleService from '../../../modules/compliance/service'

/**
 * `POST /store/consent` — §30.3's three consents, recorded as data.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE THREE THINGS THIS ENDPOINT REFUSES TO DO
 *
 *   1. **Store the address.** The body carries an email; the row carries a salted
 *      hash of it. A consent table keyed on plaintext is a marketing list with
 *      extra steps, and `notification_log` uses the same hash — so the two join
 *      without either holding an address (§19, §5.5).
 *   2. **Accept a transactional withdrawal.** `isWithdrawable` says no, and the
 *      reason is concrete: a customer who "unsubscribes from everything" would
 *      silently opt out of the proof approval their personalised order cannot
 *      complete without, and C1 would then cancel and refund it. That is an
 *      unsubscribe link ending a sale.
 *   3. **Update anything.** A withdrawal is a new row. The database trigger
 *      enforces it; `recordConsentChange` produces the rows; and a row is written
 *      only when the answer actually differs, so a page save does not add three
 *      identical entries to a history somebody has to read later.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const SUBJECT_SALT_VAR = 'CONSENT_SUBJECT_SALT'

/**
 * Hash the subject.
 *
 * **Refused rather than degraded when the salt is missing.** Unlike the search
 * log's session hash — where a null simply loses a distinction in a report — an
 * unsalted consent hash would be brute-forceable back to an email address, and the
 * table would become the thing it exists to avoid being. Consent that cannot be
 * recorded safely is not recorded.
 */
function subjectHash(subject: string): string {
  const salt = process.env[SUBJECT_SALT_VAR]?.trim() ?? ''
  if (salt === '') {
    throw new Error(
      `${SUBJECT_SALT_VAR} is unset. Consent subjects are stored as salted hashes (§19, §30.3); ` +
        'an unsalted hash of an email address is reversible by brute force, so there is no safe ' +
        'default to fall back to.',
    )
  }
  return createHmac('sha256', salt).update(subject.trim().toLowerCase()).digest('hex')
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const body = (req.body ?? {}) as {
    email?: string
    source?: string
    policy_version?: string
    consents?: Partial<Record<ConsentType, boolean>>
    customer_id?: string | null
  }

  const email = body.email?.trim() ?? ''
  const source = body.source?.trim() ?? ''
  const policyVersion = body.policy_version?.trim() ?? ''
  const answers = body.consents ?? {}

  if (email === '' || !email.includes('@')) {
    res.status(400).json({ code: 'invalid_consent_subject', message: 'An email address is required.' })
    return
  }
  if (source === '' || policyVersion === '') {
    res.status(400).json({
      code: 'invalid_consent_provenance',
      message:
        '`source` and `policy_version` are required. §30.3 asks for timestamp and source, and a ' +
        'consent with neither is a row rather than evidence.',
    })
    return
  }

  for (const type of Object.keys(answers) as ConsentType[]) {
    if (!(Object.values(CONSENT_TYPES) as readonly string[]).includes(type)) {
      res.status(400).json({
        code: 'unknown_consent_type',
        message: `\`${type}\` is not one of §30.3's three consents.`,
      })
      return
    }
    if (answers[type] === false && !isWithdrawable(type)) {
      res.status(400).json({
        code: 'consent_not_withdrawable',
        message:
          `\`${type}\` cannot be withdrawn here. A transactional message is part of the purchase ` +
          '(§12, §23.2) — withdrawing it would opt the customer out of the proof approval their ' +
          'order cannot complete without, and C1 would cancel and refund it.',
      })
      return
    }
  }

  let hash: string
  try {
    hash = subjectHash(email)
  } catch (error) {
    // A deployment fault, not a client fault. 503 rather than 500 so the caller
    // retries after it is fixed rather than treating it as a rejected submission.
    console.error(`[consent] ${error instanceof Error ? error.message : String(error)}`)
    res.status(503).json({
      code: 'consent_unavailable',
      message: 'Consent cannot be recorded right now.',
    })
    return
  }

  const compliance = req.scope.resolve<ComplianceModuleService>(COMPLIANCE_MODULE)
  const now = new Date()

  const existing = (await compliance.listConsentRecords({ subject_hash: hash })) as ConsentRecord[]

  const rows = recordConsentChange({
    existing,
    answers,
    customer_id: body.customer_id ?? null,
    subject_hash: hash,
    source,
    policy_version: policyVersion,
    occurred_at: now,
  })

  if (rows.length > 0) {
    await compliance.createConsentRecords(
      rows.map((row) => ({ id: `consent_${randomUUID()}`, ...row })),
    )
  }

  res.json({
    /** Zero is a normal answer: nothing changed, so nothing was written. */
    recorded: rows.length,
    consents: currentConsents([...existing, ...rows.map((row) => ({ id: 'pending', ...row }))], now),
  })
}

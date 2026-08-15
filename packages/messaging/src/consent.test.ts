import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  consentAt,
  currentConsents,
  isWithdrawable,
  recordConsentChange,
  requiresOptIn,
} from './consent.ts'
import {
  CONSENT_TYPES,
  MESSAGE_CLASSES,
  type ConsentRecord,
  type ConsentType,
} from './types.ts'

function record(
  type: ConsentType,
  granted: boolean,
  at: string,
  overrides: Partial<ConsentRecord> = {},
): ConsentRecord {
  return {
    id: `consent_${at}_${type}`,
    customer_id: 'cust_1',
    subject_hash: 'hash_1',
    type,
    granted,
    source: 'checkout',
    policy_version: '2026-07-01',
    occurred_at: new Date(at),
    ...overrides,
  }
}

describe('requiresOptIn — the rule that keeps the proof email sendable', () => {
  it('needs an opt-in for marketing and for nothing else', () => {
    assert.equal(requiresOptIn(MESSAGE_CLASSES.MARKETING), true)
    assert.equal(requiresOptIn(MESSAGE_CLASSES.TRANSACTIONAL), false)
    assert.equal(requiresOptIn(MESSAGE_CLASSES.OPERATIONAL), false)
  })
})

describe('consentAt — the history is the point', () => {
  const history = [
    record(CONSENT_TYPES.MARKETING_EMAIL, true, '2026-06-01T00:00:00.000Z'),
    record(CONSENT_TYPES.MARKETING_EMAIL, false, '2026-08-01T00:00:00.000Z'),
  ]

  it('answers "were they opted in on 4 July" correctly', () => {
    assert.equal(
      consentAt(history, CONSENT_TYPES.MARKETING_EMAIL, new Date('2026-07-04T00:00:00.000Z')).granted,
      true,
    )
  })

  it('answers the same question for today correctly', () => {
    assert.equal(
      consentAt(history, CONSENT_TYPES.MARKETING_EMAIL, new Date('2026-08-08T00:00:00.000Z')).granted,
      false,
    )
  })

  it('treats no record as not granted', () => {
    assert.equal(consentAt([], CONSENT_TYPES.MARKETING_EMAIL, new Date()).granted, false)
  })

  it('resolves a same-instant tie toward not granted', () => {
    const tied = [
      record(CONSENT_TYPES.MARKETING_EMAIL, true, '2026-07-01T00:00:00.000Z'),
      record(CONSENT_TYPES.MARKETING_EMAIL, false, '2026-07-01T00:00:00.000Z'),
    ]

    assert.equal(
      consentAt(tied, CONSENT_TYPES.MARKETING_EMAIL, new Date('2026-07-02T00:00:00.000Z')).granted,
      false,
    )
  })

  it('returns the winning record, so the source and policy version are auditable', () => {
    const { record: winner } = consentAt(
      history,
      CONSENT_TYPES.MARKETING_EMAIL,
      new Date('2026-07-04T00:00:00.000Z'),
    )

    assert.equal(winner?.source, 'checkout')
    assert.equal(winner?.policy_version, '2026-07-01')
  })
})

describe('the three consents are independent (§30.3)', () => {
  it('does not let a marketing withdrawal touch the WhatsApp consent', () => {
    const history = [
      record(CONSENT_TYPES.MARKETING_EMAIL, true, '2026-06-01T00:00:00.000Z'),
      record(CONSENT_TYPES.WHATSAPP_MARKETING, true, '2026-06-01T00:00:00.000Z'),
      record(CONSENT_TYPES.MARKETING_EMAIL, false, '2026-07-01T00:00:00.000Z'),
    ]

    const current = currentConsents(history, new Date('2026-08-01T00:00:00.000Z'))

    assert.equal(current.marketing_email, false)
    assert.equal(current.whatsapp_marketing, true, 'independence is the whole point of three rows')
  })

  it('keeps the WhatsApp consent even though D15 has the channel off', () => {
    const current = currentConsents([], new Date())
    assert.ok('whatsapp_marketing' in current)
  })
})

describe('recordConsentChange — a row only when something actually changed', () => {
  const existing = [record(CONSENT_TYPES.MARKETING_EMAIL, true, '2026-06-01T00:00:00.000Z')]
  const now = new Date('2026-08-08T00:00:00.000Z')

  it('writes nothing when the answers match the current state', () => {
    const rows = recordConsentChange({
      existing,
      answers: { marketing_email: true },
      customer_id: 'cust_1',
      subject_hash: 'hash_1',
      source: 'account_settings',
      policy_version: '2026-07-01',
      occurred_at: now,
    })

    assert.deepEqual(rows, [])
  })

  it('writes a withdrawal row rather than updating the grant', () => {
    const rows = recordConsentChange({
      existing,
      answers: { marketing_email: false },
      customer_id: 'cust_1',
      subject_hash: 'hash_1',
      source: 'unsubscribe_link',
      policy_version: '2026-07-01',
      occurred_at: now,
    })

    assert.equal(rows.length, 1)
    assert.equal(rows[0]?.granted, false)
    assert.equal(rows[0]?.source, 'unsubscribe_link')
    assert.equal(existing.length, 1, 'the original row is untouched — append-only')
  })

  it('records where the consent came from, so an import is distinguishable from a checkbox', () => {
    const rows = recordConsentChange({
      existing: [],
      answers: { marketing_email: true },
      customer_id: null,
      subject_hash: 'hash_guest',
      source: 'import',
      policy_version: '2026-07-01',
      occurred_at: now,
    })

    assert.equal(rows[0]?.source, 'import')
    assert.equal(rows[0]?.customer_id, null, 'a guest consent has no customer')
  })

  it('handles all three answers at once without touching the untouched ones', () => {
    const rows = recordConsentChange({
      existing,
      answers: { marketing_email: true, whatsapp_marketing: true },
      customer_id: 'cust_1',
      subject_hash: 'hash_1',
      source: 'account_settings',
      policy_version: '2026-07-01',
      occurred_at: now,
    })

    assert.deepEqual(
      rows.map((row) => row.type),
      ['whatsapp_marketing'],
    )
  })
})

describe('withdrawable types', () => {
  it('never offers to unsubscribe from a transactional message', () => {
    assert.equal(isWithdrawable(CONSENT_TYPES.TRANSACTIONAL), false)
  })

  it('offers both marketing consents', () => {
    assert.equal(isWithdrawable(CONSENT_TYPES.MARKETING_EMAIL), true)
    assert.equal(isWithdrawable(CONSENT_TYPES.WHATSAPP_MARKETING), true)
  })
})

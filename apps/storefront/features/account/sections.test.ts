/**
 * §18.3's account rows and their phases.
 *
 * The assertion worth the file is the last one: §18.3 marks saved payment
 * methods "—" and says "not stored by us under any circumstances". A phase table
 * that quietly gave that row a Phase 3 would turn a prohibition into a backlog
 * item, and backlog items eventually get built.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ACCOUNT_ROWS, PHASE_1_ACCOUNT_ROWS } from './sections.ts'

describe('§18.3 — the Phase 1 rows', () => {
  it('ships exactly the four rows §18.3 marks Phase 1', () => {
    assert.deepEqual(
      PHASE_1_ACCOUNT_ROWS.map((row) => row.id),
      ['orders', 'proofs', 'addresses', 'designs'],
    )
  })

  it('gives every Phase 1 row a route, and no later row one', () => {
    for (const row of ACCOUNT_ROWS) {
      if (row.phase === 1) {
        assert.ok(row.href !== undefined, `${row.id} is Phase 1 with no page`)
      } else {
        assert.equal(row.href, undefined, `${row.id} is not Phase 1 but has a page`)
      }
    }
  })

  it('puts proofs second, because §14.5 makes the account the primary approval surface', () => {
    // An account whose proof queue is the fourth item in a sidebar has demoted
    // the one action the production pipeline waits on.
    assert.equal(PHASE_1_ACCOUNT_ROWS[1]?.id, 'proofs')
  })
})

describe('§18.3 — the rows that are not being built', () => {
  it('keeps the deferred rows rather than deleting them', () => {
    const deferred = ACCOUNT_ROWS.filter((row) => row.phase === 2)
    assert.ok(deferred.some((row) => row.id === 'wishlist'))
    assert.ok(deferred.some((row) => row.id === 'reminders'))
  })

  it('records saved payment methods as a prohibition, not as a later phase', () => {
    // THE ASSERTION THIS FILE EXISTS FOR. §18.3: "not stored by us under any
    // circumstances. This is the payment gateway's responsibility, via
    // tokenisation (§30)." A phase number here would make it a backlog item.
    const row = ACCOUNT_ROWS.find((candidate) => candidate.id === 'payment-methods')
    assert.ok(row !== undefined)
    assert.equal(row.phase, null)
    assert.equal(row.href, undefined)
    assert.match(row.note, /never|not stored/iu)
  })
})

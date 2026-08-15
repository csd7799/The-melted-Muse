import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { toLogEntry, zeroResultReport, type SearchQueryLogEntry } from './query-log.ts'
import { SEARCH_INDEXES } from './types.ts'

const AT = new Date('2026-08-01T10:00:00.000Z')

function entry(overrides: Partial<SearchQueryLogEntry> = {}): SearchQueryLogEntry {
  return {
    index: SEARCH_INDEXES.PRODUCTS,
    raw: 'brass lamp',
    normalised: 'brass lamp',
    synonym_classes: [],
    facets: {},
    result_count: 0,
    served_by: 'index',
    clicked_position: null,
    session_hash: 'sess_a',
    occurred_at: AT,
    ...overrides,
  }
}

describe('toLogEntry', () => {
  it('normalises so three spellings become one reportable row', () => {
    const rows = ['Teddy Bear', 'teddy  bear', 'TEDDY BEAR'].map((raw) =>
      toLogEntry({
        index: SEARCH_INDEXES.PRODUCTS,
        raw,
        facets: {},
        result_count: 0,
        served_by: 'index',
        session_hash: null,
        occurred_at: AT,
      }),
    )

    assert.deepEqual(new Set(rows.map((row) => row?.normalised)).size, 1)
  })

  it('keeps the raw input alongside the normalised form', () => {
    const row = toLogEntry({
      index: SEARCH_INDEXES.PRODUCTS,
      raw: '  Teddy Bear ',
      facets: {},
      result_count: 3,
      served_by: 'index',
      session_hash: 'sess_a',
      occurred_at: AT,
    })

    assert.equal(row?.raw, '  Teddy Bear ')
    assert.equal(row?.normalised, 'teddy bear')
  })

  it('records the synonym class, so the report can group a level higher', () => {
    const row = toLogEntry({
      index: SEARCH_INDEXES.PRODUCTS,
      raw: 'soft toy',
      facets: {},
      result_count: 0,
      served_by: 'index',
      session_hash: null,
      occurred_at: AT,
    })

    assert.deepEqual(row?.synonym_classes, ['teddy'])
  })

  it('writes nothing for a browse query — an instant-search field is mostly those', () => {
    const row = toLogEntry({
      index: SEARCH_INDEXES.PRODUCTS,
      raw: '  ',
      facets: {},
      result_count: 0,
      served_by: 'index',
      session_hash: null,
      occurred_at: AT,
    })

    assert.equal(row, null)
  })

  it('carries a session hash and no customer identifier at all', () => {
    const row = toLogEntry({
      index: SEARCH_INDEXES.PRODUCTS,
      raw: 'anaya',
      facets: {},
      result_count: 0,
      served_by: 'index',
      session_hash: 'hash_of_session',
      occurred_at: AT,
    })

    assert.equal(row?.session_hash, 'hash_of_session')
    assert.ok(!Object.keys(row ?? {}).includes('customer_id'))
  })
})

describe('zeroResultReport — a product roadmap, not a list of strings', () => {
  it('excludes queries that returned something', () => {
    const report = zeroResultReport([entry({ result_count: 4 })], { limit: 10 })
    assert.deepEqual(report, [])
  })

  it('excludes rows served by the fallback — an outage is not a catalogue gap', () => {
    const report = zeroResultReport([entry({ served_by: 'database_fallback' })], { limit: 10 })
    assert.deepEqual(report, [])
  })

  it('ranks eight visitors above one visitor retrying eight times', () => {
    const oneFrustratedVisitor = Array.from({ length: 8 }, () =>
      entry({ normalised: 'brass lamp', session_hash: 'sess_same' }),
    )
    const eightVisitors = Array.from({ length: 4 }, (_, index) =>
      entry({ normalised: 'gift for boss', session_hash: `sess_${String(index)}` }),
    )

    const report = zeroResultReport([...oneFrustratedVisitor, ...eightVisitors], { limit: 10 })

    assert.equal(report[0]?.normalised, 'gift for boss')
    assert.equal(report[0]?.sessions, 4)
    assert.equal(report[1]?.normalised, 'brass lamp')
    assert.equal(report[1]?.sessions, 1)
    assert.equal(report[1]?.searches, 8)
  })

  it('counts an anonymous searcher as their own visitor rather than dropping them', () => {
    const report = zeroResultReport(
      [entry({ session_hash: null }), entry({ session_hash: null })],
      { limit: 10 },
    )

    assert.equal(report[0]?.sessions, 2)
  })

  it('carries the synonym classes so the owner sees the class, not the spelling', () => {
    const report = zeroResultReport(
      [entry({ normalised: 'soft toy with name', synonym_classes: ['teddy'] })],
      { limit: 10 },
    )

    assert.deepEqual(report[0]?.synonym_classes, ['teddy'])
  })

  it('honours the limit', () => {
    const rows = Array.from({ length: 20 }, (_, index) =>
      entry({ normalised: `query ${String(index)}`, session_hash: `sess_${String(index)}` }),
    )
    assert.equal(zeroResultReport(rows, { limit: 5 }).length, 5)
  })
})

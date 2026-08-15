import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  RECOVERY_STRATEGIES,
  SEED_POPULAR_SEARCHES,
  planRecovery,
  popularSearches,
} from './recovery.ts'
import { SEARCH_INDEXES, SEARCH_SORTS, type SearchQuery } from './types.ts'

function query(overrides: Partial<SearchQuery> = {}): SearchQuery {
  return {
    index: SEARCH_INDEXES.PRODUCTS,
    text: 'soft toy',
    facets: {},
    page: 1,
    per_page: 24,
    sort: SEARCH_SORTS.RELEVANCE,
    ...overrides,
  }
}

describe('planRecovery — a ladder, in order, ending somewhere that is never empty', () => {
  it('always ends with the fallback rung, which runs no query at all', () => {
    const plan = planRecovery(query())
    assert.equal(plan.at(-1)?.strategy, RECOVERY_STRATEGIES.FALLBACK_CONTENT)
  })

  it('tries dropping the filters first — four filters, not a bad query', () => {
    const plan = planRecovery(query({ facets: { occasion: ['birthday'], in_stock: ['true'] } }))

    assert.equal(plan[0]?.strategy, RECOVERY_STRATEGIES.DROP_FACETS)
    assert.deepEqual(plan[0]?.facets, {})
    assert.equal(plan[0]?.text, 'soft toy')
  })

  it('skips the filter rung when there were no filters', () => {
    const plan = planRecovery(query())
    assert.notEqual(plan[0]?.strategy, RECOVERY_STRATEGIES.DROP_FACETS)
  })

  it('expands synonyms before dropping a word', () => {
    const plan = planRecovery(query({ text: 'soft toy for sister' }))
    const strategies = plan.map((attempt) => attempt.strategy)

    assert.ok(
      strategies.indexOf(RECOVERY_STRATEGIES.EXPAND_SYNONYMS) <
        strategies.indexOf(RECOVERY_STRATEGIES.DROP_LAST_TERM),
    )
    assert.equal(
      plan.find((attempt) => attempt.strategy === RECOVERY_STRATEGIES.EXPAND_SYNONYMS)?.text,
      'teddy for sister',
    )
  })

  it('drops the last term, keeping the first word the customer typed', () => {
    const plan = planRecovery(query({ text: 'brass lamp holder' }))
    const shortened = plan.find(
      (attempt) => attempt.strategy === RECOVERY_STRATEGIES.DROP_LAST_TERM,
    )

    assert.equal(shortened?.text, 'brass lamp')
  })

  it('does not offer to drop a term from a single-word query', () => {
    const plan = planRecovery(query({ text: 'lamp' }))
    assert.ok(
      !plan.some((attempt) => attempt.strategy === RECOVERY_STRATEGIES.DROP_LAST_TERM),
    )
  })

  it('never substitutes silently — every rung carries copy naming what it did', () => {
    for (const attempt of planRecovery(query({ text: 'soft toy for sister' }))) {
      assert.ok(attempt.explanation.length > 0)
    }

    const expansion = planRecovery(query({ text: 'soft toy' })).find(
      (attempt) => attempt.strategy === RECOVERY_STRATEGIES.EXPAND_SYNONYMS,
    )
    assert.match(expansion?.explanation ?? '', /Showing results for/)
  })

  it('handles the filtered browse case, where there are no words to relax', () => {
    const plan = planRecovery(query({ text: '', facets: { occasion: ['birthday'] } }))

    assert.equal(plan[0]?.strategy, RECOVERY_STRATEGIES.DROP_FACETS)
    assert.match(plan[0]?.explanation ?? '', /every filter/)
    assert.equal(plan.length, 2)
  })
})

describe('popularSearches — never suggest a search that fails', () => {
  const rows = [
    { normalised: 'teddy bear', search_count: 120, zero_result_count: 0 },
    { normalised: 'brass lamp', search_count: 90, zero_result_count: 90 },
    { normalised: 'photo mug', search_count: 40, zero_result_count: 2 },
    { normalised: 'obscure thing', search_count: 2, zero_result_count: 0 },
  ]

  it('excludes a query that always returns nothing, however popular', () => {
    assert.ok(!popularSearches(rows, { limit: 10, minimum_count: 5 }).includes('brass lamp'))
  })

  it('excludes a two-person coincidence', () => {
    assert.ok(!popularSearches(rows, { limit: 10, minimum_count: 5 }).includes('obscure thing'))
  })

  it('orders by volume and honours the limit', () => {
    assert.deepEqual(popularSearches(rows, { limit: 1, minimum_count: 5 }), ['teddy bear'])
  })

  it('breaks a tie deterministically, so the rail does not shuffle on reload', () => {
    const tied = [
      { normalised: 'zeta', search_count: 10, zero_result_count: 0 },
      { normalised: 'alpha', search_count: 10, zero_result_count: 0 },
    ]
    assert.deepEqual(popularSearches(tied, { limit: 2, minimum_count: 1 }), ['alpha', 'zeta'])
  })

  it('has a seed list, because launch day has no query history', () => {
    assert.ok(SEED_POPULAR_SEARCHES.length > 0)
    assert.deepEqual(popularSearches([], { limit: 6, minimum_count: 5 }), [])
  })
})

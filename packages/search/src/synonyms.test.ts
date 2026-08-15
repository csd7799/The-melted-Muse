import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { SYNONYM_SETS, expandTerms, meilisearchSynonyms, synonymClasses } from './synonyms.ts'

describe('meilisearchSynonyms — symmetric by construction', () => {
  const map = meilisearchSynonyms()

  it('maps §13.1’s two stated examples in both directions', () => {
    assert.ok(map['soft toy']?.includes('teddy'))
    assert.ok(map['teddy']?.includes('soft toy'))
    assert.ok(map['smell']?.includes('scent'))
    assert.ok(map['scent']?.includes('smell'))
  })

  it('never maps a word to itself', () => {
    for (const [word, replacements] of Object.entries(map)) {
      assert.ok(!replacements.includes(word), `${word} maps to itself`)
    }
  })

  it('accumulates rather than overwrites when a word sits in two sets', () => {
    // `bundle` is a hamper to a customer and an `attribute` tag to the catalogue.
    const bundle = map['bundle'] ?? []
    assert.ok(bundle.includes('gift box'))
  })

  it('covers every member of every set', () => {
    for (const set of SYNONYM_SETS) {
      for (const member of set.members) {
        assert.ok(map[member] !== undefined, `${member} is missing from the map`)
      }
    }
  })
})

describe('expandTerms — the fallback’s substitute for a synonym engine', () => {
  it('returns the original query first, so the caller can try it unchanged', () => {
    assert.equal(expandTerms('soft toy')[0], 'soft toy')
  })

  it('rescues the common phrase case', () => {
    assert.ok(expandTerms('soft toy for sister').includes('teddy for sister'))
  })

  it('never expands half a phrase — "soft cotton" must not become a teddy query', () => {
    const expansions = expandTerms('soft cotton t-shirt')
    assert.ok(
      expansions.every((alternative) => !alternative.includes('teddy')),
      `"soft" alone expanded: ${expansions.join(' | ')}`,
    )
  })

  it('respects word boundaries — "cup" must not match inside "cupboard"', () => {
    assert.deepEqual(expandTerms('cupboard'), ['cupboard'])
  })

  it('substitutes one phrase per alternative, bounding the fan-out', () => {
    // Two synonym-bearing words; a combinatorial expansion would multiply them.
    const expansions = expandTerms('teddy candle')
    const both = expansions.filter(
      (alternative) => alternative.includes('soft toy') && alternative.includes('jar candle'),
    )
    assert.deepEqual(both, [])
  })

  it('returns nothing for an empty query', () => {
    assert.deepEqual(expandTerms(''), [])
  })

  it('handles a member containing a regex metacharacter without changing meaning', () => {
    // "valentine's" carries an apostrophe; a constructed RegExp would be fine
    // here but a member with a `(` would not, and the guarantee must be general.
    assert.ok(expandTerms("valentine's gift").includes('valentines gift'))
  })
})

describe('synonymClasses — what the merchandising report groups by', () => {
  it('names the canonical class rather than the spelling used', () => {
    assert.deepEqual(synonymClasses('soft toy'), ['teddy'])
    assert.deepEqual(synonymClasses('rakhi'), ['raksha-bandhan'])
  })

  it('reports every class a multi-word query touches, sorted', () => {
    assert.deepEqual(synonymClasses('personalised teddy'), ['personalised', 'teddy'])
  })

  it('returns nothing for a query outside the dictionary', () => {
    assert.deepEqual(synonymClasses('brass lamp'), [])
  })
})

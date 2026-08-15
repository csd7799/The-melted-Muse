import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { MAX_INTERNAL_LINKS, chooseInternalLinks, orphanTargets, type LinkTarget } from './linking.ts'

const TARGETS: readonly LinkTarget[] = [
  { path: '/gifts/diwali', title: 'Diwali gifts', topics: ['diwali'], corpus_frequency: 6 },
  { path: '/gifts/for/mother', title: 'Gifts for mother', topics: ['mother'], corpus_frequency: 9 },
  {
    path: '/collections/personalisable',
    title: 'Personalisable',
    topics: ['personalisable'],
    corpus_frequency: 38,
  },
  { path: '/candles', title: 'Candles', topics: ['candles'], corpus_frequency: 12 },
  { path: '/journal/how-we-pour', title: 'How we pour', topics: ['candles', 'diwali'], corpus_frequency: 3 },
]

const PAGE = {
  path: '/products/amber-oud',
  topics: ['diwali', 'mother', 'personalisable', 'candles'],
}

describe('chooseInternalLinks — capped, earned, deterministic', () => {
  const links = chooseInternalLinks(PAGE, TARGETS, { corpus_size: 40 })

  it('never exceeds the cap', () => {
    assert.ok(links.length <= MAX_INTERNAL_LINKS)
  })

  it('drops a topic almost everything carries — that is a tautology, not a link', () => {
    assert.ok(!links.some((link) => link.path === '/collections/personalisable'))
  })

  it('prefers the narrower topic', () => {
    // `/journal/how-we-pour` shares two topics and is rarer than either landing page.
    assert.equal(links[0]?.path, '/journal/how-we-pour')
  })

  it('never links a page to itself', () => {
    const withSelf = chooseInternalLinks(PAGE, [
      ...TARGETS,
      { path: PAGE.path, title: 'Itself', topics: ['diwali'], corpus_frequency: 1 },
    ], { corpus_size: 40 })

    assert.ok(!withSelf.some((link) => link.path === PAGE.path))
  })

  it('is deterministic — the same inputs give the same block, in the same order', () => {
    assert.deepEqual(
      chooseInternalLinks(PAGE, TARGETS, { corpus_size: 40 }),
      chooseInternalLinks(PAGE, [...TARGETS].reverse(), { corpus_size: 40 }),
    )
  })

  it('links nothing when nothing overlaps, rather than filling the block', () => {
    assert.deepEqual(
      chooseInternalLinks({ path: '/products/x', topics: ['wedding'] }, TARGETS, {
        corpus_size: 40,
      }),
      [],
    )
  })

  it('reports which topics earned each link, so the block can be reviewed', () => {
    assert.deepEqual(links[0]?.shared_topics.slice().sort(), ['candles', 'diwali'])
  })

  it('honours an explicit lower limit', () => {
    assert.equal(chooseInternalLinks(PAGE, TARGETS, { corpus_size: 40, limit: 1 }).length, 1)
  })
})

describe('orphanTargets — the half of §25.3 that gets forgotten', () => {
  it('names the pages nothing links to', () => {
    assert.deepEqual(orphanTargets(TARGETS, ['/gifts/diwali', '/candles']), [
      '/collections/personalisable',
      '/gifts/for/mother',
      '/journal/how-we-pour',
    ])
  })

  it('is empty when everything is reachable', () => {
    assert.deepEqual(
      orphanTargets(TARGETS, TARGETS.map((target) => target.path)),
      [],
    )
  })
})

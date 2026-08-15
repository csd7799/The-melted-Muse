import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  METADATA_SOURCES,
  PAGE_KINDS,
  deriveDescription,
  deriveProductTitle,
  metadataWarnings,
  resolveMetadata,
  robotsFor,
} from './metadata.ts'
import { SeoInputError } from './types.ts'

const DEFAULTS = {
  title: { template_default: 'The Melted Muse' },
  description: { template_default: 'Hand-poured candles and personalised gifts, made in India.' },
}

describe('G9 — the documented precedence rule', () => {
  it('lets the CMS override win, because §27.1 calls it an override', () => {
    const resolved = resolveMetadata({
      title: {
        cms_override: 'Diwali Candles — Free Delivery',
        entity_field: 'Amber Oud Candle',
        derived: 'Amber Oud Candle — Candles',
        template_default: 'The Melted Muse',
      },
      description: DEFAULTS.description,
    })

    assert.equal(resolved.title, 'Diwali Candles — Free Delivery')
    assert.equal(resolved.title_source, METADATA_SOURCES.CMS_OVERRIDE)
  })

  it('falls to the entity field when no override exists', () => {
    const resolved = resolveMetadata({
      title: {
        entity_field: 'Amber Oud Candle',
        derived: 'Amber Oud Candle — Candles',
        template_default: 'The Melted Muse',
      },
      description: DEFAULTS.description,
    })

    assert.equal(resolved.title_source, METADATA_SOURCES.ENTITY_FIELD)
  })

  it('treats whitespace as no override — an opened-and-closed field blanks nothing', () => {
    const resolved = resolveMetadata({
      title: {
        cms_override: '   ',
        entity_field: 'Amber Oud Candle',
        template_default: 'The Melted Muse',
      },
      description: DEFAULTS.description,
    })

    assert.equal(resolved.title, 'Amber Oud Candle')
    assert.equal(resolved.title_source, METADATA_SOURCES.ENTITY_FIELD)
  })

  it('treats an explicit null the same way', () => {
    const resolved = resolveMetadata({
      title: { cms_override: null, entity_field: null, derived: null, template_default: 'The Melted Muse' },
      description: DEFAULTS.description,
    })

    assert.equal(resolved.title_source, METADATA_SOURCES.TEMPLATE_DEFAULT)
  })

  it('does not evaluate the derivation when a higher layer already won', () => {
    let evaluated = 0

    resolveMetadata({
      title: {
        cms_override: 'Diwali Candles',
        derived: () => {
          evaluated += 1
          return 'expensive'
        },
        template_default: 'The Melted Muse',
      },
      description: DEFAULTS.description,
    })

    assert.equal(evaluated, 0)
  })

  it('refuses a stack with nothing in it at all', () => {
    assert.throws(
      () =>
        resolveMetadata({
          title: { template_default: '  ' },
          description: DEFAULTS.description,
        }),
      SeoInputError,
    )
  })
})

describe('metadataWarnings — advice, never a silent truncation', () => {
  it('flags a long title but leaves it exactly as written', () => {
    const resolved = resolveMetadata({
      title: { template_default: 'A'.repeat(80) },
      description: DEFAULTS.description,
    })

    assert.equal(resolved.title.length, 80)
    assert.ok(metadataWarnings(resolved).some((warning) => /truncates/.test(warning)))
  })

  it('flags a description that is too thin to survive', () => {
    const resolved = resolveMetadata({
      title: DEFAULTS.title,
      description: { template_default: 'Candles.' },
    })

    assert.ok(metadataWarnings(resolved).some((warning) => /write its own/.test(warning)))
  })

  it('says nothing about a well-sized pair', () => {
    const resolved = resolveMetadata({
      title: { template_default: 'Amber Oud Soy Candle — Candles | The Melted Muse' },
      description: {
        template_default:
          'A warm, woody hand-poured soy candle with amber and oud, made to order in India and ready to personalise with a name.',
      },
    })

    assert.deepEqual(metadataWarnings(resolved), [])
  })
})

describe('derivations', () => {
  it('puts the category word in the title, because that is what has search volume', () => {
    assert.equal(
      deriveProductTitle({ name: 'Amber Oud', category: 'Candles', brand: 'The Melted Muse' }),
      'Amber Oud — Candles | The Melted Muse',
    )
  })

  it('omits the category cleanly when there is none', () => {
    assert.equal(
      deriveProductTitle({ name: 'Amber Oud', category: null, brand: 'The Melted Muse' }),
      'Amber Oud | The Melted Muse',
    )
  })

  it('keeps whole sentences while they fit inside the advisory length', () => {
    const derived = deriveDescription(
      'A warm, woody pour. It carries amber and oud over a soy base. Hand-poured in Pune.',
    )

    assert.equal(
      derived,
      'A warm, woody pour. It carries amber and oud over a soy base. Hand-poured in Pune.',
    )
  })

  it('stops at the last sentence boundary that fits, never mid-clause', () => {
    const derived = deriveDescription(
      'A warm, woody pour. It carries amber and oud over a soy base with a long tail of vanilla. ' +
        'Hand-poured in small batches in Pune, and personalised with a name if you want one.',
    )

    assert.equal(
      derived,
      'A warm, woody pour. It carries amber and oud over a soy base with a long tail of vanilla.',
    )
    assert.ok(derived !== null && derived.endsWith('.'))
  })

  it('returns the first sentence whole even when it is already long', () => {
    const long = `${'word '.repeat(60).trim()}.`
    assert.equal(deriveDescription(long), long)
  })

  it('returns null rather than an empty string for no body', () => {
    assert.equal(deriveDescription(null), null)
    assert.equal(deriveDescription('   '), null)
  })
})

describe('robotsFor — a property of the page kind, not an editor field', () => {
  it('keeps search results and shortlists out of the index but follows their links', () => {
    assert.deepEqual(robotsFor(PAGE_KINDS.SEARCH_RESULTS), { index: false, follow: true })
    assert.deepEqual(robotsFor(PAGE_KINDS.GIFT_FINDER_SHORTLIST), { index: false, follow: true })
  })

  it('keeps crawlers out of the cart and account entirely', () => {
    assert.deepEqual(robotsFor(PAGE_KINDS.CART_OR_ACCOUNT), { index: false, follow: false })
  })

  it('indexes the pages that exist to be found', () => {
    for (const kind of [
      PAGE_KINDS.PRODUCT,
      PAGE_KINDS.CATEGORY,
      PAGE_KINDS.COLLECTION,
      PAGE_KINDS.OCCASION,
      PAGE_KINDS.JOURNAL,
      PAGE_KINDS.POLICY,
    ] as const) {
      assert.deepEqual(robotsFor(kind), { index: true, follow: true }, kind)
    }
  })

  it('keeps a filtered listing out of the index — §9.3 canonicalises it away', () => {
    assert.deepEqual(robotsFor(PAGE_KINDS.FILTERED_LISTING), { index: false, follow: true })
  })
})

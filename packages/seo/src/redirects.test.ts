import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { MAX_REDIRECT_HOPS, assertStorable, flatten, resolveRedirect, withQuery } from './redirects.ts'
import { SeoInputError, type Redirect } from './types.ts'

const RENAME: Redirect = { from: '/products/vanila-rose', to: '/products/vanilla-rose', status: 301 }

describe('resolveRedirect', () => {
  it('says nothing for a path with no rule', () => {
    assert.deepEqual(resolveRedirect('/products/amber-oud', [RENAME]), { kind: 'none' })
  })

  it('resolves a single rename', () => {
    assert.deepEqual(resolveRedirect('/products/vanila-rose', [RENAME]), {
      kind: 'redirect',
      to: '/products/vanilla-rose',
      status: 301,
      hops: 1,
    })
  })

  it('collapses a chain into one hop for the browser but reports its length', () => {
    const chain: Redirect[] = [
      { from: '/a', to: '/b', status: 301 },
      { from: '/b', to: '/c', status: 301 },
    ]

    assert.deepEqual(resolveRedirect('/a', chain), {
      kind: 'redirect',
      to: '/c',
      status: 301,
      hops: 2,
    })
  })

  it('takes the weakest status in a chain — a temporary hop is not made permanent', () => {
    const chain: Redirect[] = [
      { from: '/a', to: '/b', status: 301 },
      { from: '/b', to: '/c', status: 302 },
    ]

    const resolution = resolveRedirect('/a', chain)

    assert.equal(resolution.kind, 'redirect')
    assert.ok(resolution.kind === 'redirect')
    assert.equal(resolution.status, 302)
  })

  it('detects a loop instead of serving ERR_TOO_MANY_REDIRECTS', () => {
    const loop: Redirect[] = [
      { from: '/a', to: '/b', status: 301 },
      { from: '/b', to: '/a', status: 301 },
    ]

    const resolution = resolveRedirect('/a', loop)
    assert.equal(resolution.kind, 'loop')
  })

  it('treats a chain longer than the hop limit as a loop, because a crawler cannot tell them apart', () => {
    const long: Redirect[] = Array.from({ length: MAX_REDIRECT_HOPS + 2 }, (_, index) => ({
      from: `/p${String(index)}`,
      to: `/p${String(index + 1)}`,
      status: 301 as const,
    }))

    assert.equal(resolveRedirect('/p0', long).kind, 'loop')
  })

  it('ignores the trailing slash and the query string', () => {
    assert.equal(
      resolveRedirect('/products/vanila-rose/?utm_source=whatsapp', [RENAME]).kind,
      'redirect',
    )
  })
})

describe('assertStorable — refuse at write time, when the author is still there', () => {
  it('accepts an ordinary rename', () => {
    assert.doesNotThrow(() => assertStorable(RENAME, []))
  })

  it('refuses a self-redirect', () => {
    assert.throws(() => assertStorable({ from: '/a', to: '/a', status: 301 }, []), SeoInputError)
  })

  it('refuses a second rule for a path that already has one', () => {
    assert.throws(
      () => assertStorable({ from: '/products/vanila-rose', to: '/x', status: 301 }, [RENAME]),
      (error: unknown) => error instanceof SeoInputError && /coin flip/.test(error.message),
    )
  })

  it('refuses a rule that would close a loop, naming the loop', () => {
    const existing: Redirect[] = [{ from: '/a', to: '/b', status: 301 }]

    assert.throws(
      () => assertStorable({ from: '/b', to: '/a', status: 301 }, existing),
      (error: unknown) => error instanceof SeoInputError && /redirect loop/.test(error.message),
    )
  })

  it('refuses an absolute URL, which would send customers off-site', () => {
    assert.throws(
      () => assertStorable({ from: '/a', to: 'https://elsewhere.example/a', status: 301 }, []),
      SeoInputError,
    )
  })
})

describe('flatten — collapse chains, leave loops alone', () => {
  it('points every rule at the final destination', () => {
    const chain: Redirect[] = [
      { from: '/a', to: '/b', status: 301 },
      { from: '/b', to: '/c', status: 301 },
    ]

    const { flattened, loops } = flatten(chain)

    assert.deepEqual(loops, [])
    assert.deepEqual(flattened[0], { from: '/a', to: '/c', status: 301 })
    assert.deepEqual(flattened[1], { from: '/b', to: '/c', status: 301 })
  })

  it('reports a loop and changes nothing about it', () => {
    const loop: Redirect[] = [
      { from: '/a', to: '/b', status: 301 },
      { from: '/b', to: '/a', status: 301 },
    ]

    const { flattened, loops } = flatten(loop)

    assert.equal(loops.length, 2)
    assert.deepEqual([...flattened], loop)
  })

  it('leaves an already-flat table untouched', () => {
    const flat: Redirect[] = [RENAME]
    assert.deepEqual([...flatten(flat).flattened], flat)
  })
})

describe('§9.3 — matching is case-insensitive, because a request is not a row', () => {
  it('matches a stored lower-case rule against a path typed in any case', () => {
    // The `redirect` table CHECKs `from_path = lower(from_path)`, so every row is
    // lower-case. A request is whatever was typed or pasted, and
    // `/Products/Vanilla-Rose` is the same dead URL as its lower-case twin —
    // redirecting one and 404ing the other is a bug that only ever shows up in
    // somebody else's email client.
    const rules: readonly Redirect[] = [
      { from: '/products/vanilla-rose', to: '/products/vanilla-rose-soy-candle', status: 301 },
    ]
    for (const path of [
      '/products/vanilla-rose',
      '/Products/Vanilla-Rose',
      '/PRODUCTS/VANILLA-ROSE/',
    ]) {
      const resolution = resolveRedirect(path, rules)
      assert.equal(resolution.kind, 'redirect', path)
      assert.equal(
        resolution.kind === 'redirect' ? resolution.to : undefined,
        '/products/vanilla-rose-soy-candle',
        path,
      )
    }
  })
})

describe('the query string survives the redirect', () => {
  it('carries campaign parameters onto the destination', () => {
    // The parameters on an inbound link are the reason that link is worth
    // redirecting at all. Dropping them loses the attribution for every link
    // already sent out.
    assert.equal(withQuery('/new-slug', '?utm_source=whatsapp'), '/new-slug?utm_source=whatsapp')
    assert.equal(withQuery('/new-slug', 'utm_source=whatsapp'), '/new-slug?utm_source=whatsapp')
  })

  it('appends rather than replacing when the destination has its own query', () => {
    assert.equal(
      withQuery('/shop?occasion=birthday', '?utm_source=email'),
      '/shop?occasion=birthday&utm_source=email',
    )
  })

  it('leaves the destination alone when the request had no query', () => {
    assert.equal(withQuery('/new-slug', ''), '/new-slug')
    assert.equal(withQuery('/new-slug', '?'), '/new-slug')
  })
})

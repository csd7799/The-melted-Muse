import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SECURITY_HEADERS } from './headers.ts';

/**
 * §16's static header row.
 *
 * Short, because most of these are a single correct string and a test that
 * repeats the string proves only that it was typed twice. The cases here are the
 * ones where a plausible edit is a regression.
 */

const header = (key: string): string | undefined =>
  SECURITY_HEADERS.find((h) => h.key.toLowerCase() === key.toLowerCase())?.value;

describe('§16 — headers on every response', () => {
  it('sets HSTS long enough to be preload-eligible', () => {
    const hsts = header('Strict-Transport-Security');
    assert.ok(hsts);
    assert.ok(hsts.includes('includeSubDomains'));
    assert.ok(hsts.includes('preload'));

    // The preload list's minimum is one year. A shorter max-age is silently
    // rejected at submission — the header looks right and the domain never
    // makes the list.
    const maxAge = Number(/max-age=(\d+)/.exec(hsts)?.[1]);
    assert.ok(maxAge >= 31_536_000, `max-age=${maxAge} is below the preload minimum`);
  });

  it('does not set X-Frame-Options alongside frame-ancestors', () => {
    // Two headers expressing one policy is a bug waiting for someone to relax
    // framing for a legitimate embed and edit only one of them. `frame-ancestors`
    // in the CSP is the single source; see ./csp.ts.
    assert.equal(header('X-Frame-Options'), undefined);
  });

  it('allows popups to keep their opener', () => {
    // Not a weakened default. A strict `same-origin` severs window.opener, and
    // the flow that depends on it is a bank or UPI app returning control after
    // payment. Losing that callback strands a customer on a blank tab with their
    // money already moved (§26.4).
    assert.equal(header('Cross-Origin-Opener-Policy'), 'same-origin-allow-popups');
  });

  it('omits COEP deliberately', () => {
    // `require-corp` needs an explicit CORP header on every cross-origin
    // subresource. Razorpay's iframe sends none, so enabling it would break
    // checkout to buy cross-origin isolation nothing here uses.
    assert.equal(header('Cross-Origin-Embedder-Policy'), undefined);
  });

  it('denies the sensor and payment permissions the site does not use', () => {
    const permissions = header('Permissions-Policy');
    assert.ok(permissions);
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'browsing-topics']) {
      assert.match(permissions, new RegExp(`${feature}=\\(\\)`));
    }
  });

  it('declares each header once', () => {
    // A duplicate key produces two header lines, and which one applies is
    // browser-dependent for some of these. Cheap to assert, invisible in review.
    const keys = SECURITY_HEADERS.map((h) => h.key.toLowerCase());
    assert.equal(new Set(keys).size, keys.length);
  });

  it('carries no Content-Security-Policy', () => {
    // The CSP is per-request because it carries a nonce. If it ever appears in
    // this list it will be a static policy, which means either a constant nonce
    // (worthless) or no nonce at all (`'unsafe-inline'` to compensate).
    assert.equal(header('Content-Security-Policy'), undefined);
    assert.equal(header('Content-Security-Policy-Report-Only'), undefined);
  });
});

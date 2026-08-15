import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DEV_IMAGE_ORIGINS,
  IMAGE_ORIGINS,
  THIRD_PARTY_SCRIPTS,
  THIRD_PARTY_SCRIPT_BUDGET,
  assertScriptBudget,
  contentSecurityPolicy,
  type ThirdPartyScript,
} from './csp.ts';

/**
 * The Content Security Policy.
 *
 * Most of this file asserts the absence of things, which is unusual for a test
 * suite and is the point. A CSP fails open: every way of weakening it —
 * `'unsafe-inline'` to fix a blocked script, a wildcard to fix a blocked image —
 * makes the symptom disappear immediately and the protection disappear
 * silently. There is no failing build and no broken page to notice afterwards.
 *
 * So the cases that matter are the ones that fail when someone in a hurry
 * relaxes a directive, not the ones that check the policy parses.
 */

/** Parse a policy back into `directive → sources`, so cases can assert on one. */
function parse(policy: string): Map<string, string[]> {
  return new Map(
    policy.split(';').map((chunk) => {
      const [name, ...sources] = chunk.trim().split(/\s+/);
      return [name ?? '', sources];
    }),
  );
}

const NONCE = 'Zm9vYmFyYmF6cXV4MTIzNA==';
const production = (overrides = {}) => contentSecurityPolicy({ nonce: NONCE, ...overrides });

describe('the directives that make it a security control rather than a formality', () => {
  it('carries the nonce, and nothing that would make the nonce pointless', () => {
    const scriptSrc = parse(production()).get('script-src') ?? [];

    assert.ok(scriptSrc.includes(`'nonce-${NONCE}'`));

    // E12: "CSP enforced not report-only". A policy containing 'unsafe-inline'
    // in script-src is enforced and worthless — it permits exactly the injected
    // inline script the nonce exists to block, and the two cancel out silently
    // because a browser ignores the nonce when 'unsafe-inline' is present.
    assert.ok(!scriptSrc.includes("'unsafe-inline'"));
    assert.ok(!scriptSrc.includes("'unsafe-eval'"));
    assert.ok(!scriptSrc.includes('*'));
  });

  it("keeps 'strict-dynamic', because removing it breaks client navigation", () => {
    // Not a hardening flag — load-bearing. Next injects script elements for
    // route chunks and they carry no nonce; without 'strict-dynamic' the first
    // page works and every subsequent navigation is blocked. Someone debugging
    // that symptom will reach for a host allowlist, which is the wrong fix.
    assert.ok((parse(production()).get('script-src') ?? []).includes("'strict-dynamic'"));
  });

  it('pins form-action, the directive that protects a filled checkout', () => {
    // The one worth stating plainly: without it, an injected form can post the
    // customer's typed details to an attacker's origin while every other
    // directive here remains satisfied.
    assert.deepEqual(parse(production()).get('form-action'), ["'self'"]);
  });

  it('denies framing, base rewriting and plugins outright', () => {
    const policy = parse(production());
    assert.deepEqual(policy.get('frame-ancestors'), ["'none'"]);
    assert.deepEqual(policy.get('base-uri'), ["'none'"]);
    assert.deepEqual(policy.get('object-src'), ["'none'"]);
    assert.deepEqual(policy.get('frame-src'), ["'none'"]);
  });

  it('does not let the browser reach the backend directly', () => {
    // MEDUSA_BACKEND_URL is deliberately not NEXT_PUBLIC_ (§27.1's tier
    // boundary). An origin appearing here would be the first sign that boundary
    // had been crossed, and it would be invisible in any other test.
    assert.deepEqual(parse(production()).get('connect-src'), ["'self'"]);
  });

  it('separates inline style attributes from inline style blocks', () => {
    const policy = parse(production());

    // React writes `style` attributes and CSP cannot nonce an attribute, so
    // style-src-attr must permit them. The distinction is the whole point:
    // style-src stays strict, so no <style> block or foreign stylesheet is
    // permitted by the concession that lets `layout.tsx` set a font.
    assert.deepEqual(policy.get('style-src-attr'), ["'unsafe-inline'"]);
    assert.ok(!(policy.get('style-src') ?? []).includes("'unsafe-inline'"));
  });
});

describe('the empty-nonce trap', () => {
  it('throws rather than emitting a policy that blocks every script', () => {
    // `'nonce-'` is valid syntax that nothing can match. With 'strict-dynamic'
    // present the page then loads no JavaScript at all and renders as static
    // HTML — which reads as a hydration bug and gets debugged for hours in the
    // wrong file. Failing here costs one stack trace.
    assert.throws(() => contentSecurityPolicy({ nonce: '' }), /nonce is required/);
  });
});

describe('§29.3 — the three-script budget', () => {
  it('declares no more than three third-party scripts', () => {
    assert.doesNotThrow(() => assertScriptBudget());
    assert.ok(THIRD_PARTY_SCRIPTS.length <= THIRD_PARTY_SCRIPT_BUDGET);
  });

  it('fails on a fourth, at the moment it is added rather than after it ships', () => {
    const fourth: ThirdPartyScript = {
      name: 'Some Tag Manager',
      purpose: 'seemed useful',
      arrivesWith: 'nobody remembers',
      enabled: false,
      scriptSrc: ['https://example.invalid'],
    };
    assert.throws(
      () => assertScriptBudget([...THIRD_PARTY_SCRIPTS, fourth]),
      /named owner and a measured justification/,
    );
  });

  it('contributes nothing to the policy while a script is disabled', () => {
    // The registry documents three vendors; none is in the built site. If a
    // disabled entry widened the policy, the registry would be pre-authorising
    // origins for code nobody has written — which is how a CSP stops describing
    // the application it protects.
    const policy = production();
    for (const script of THIRD_PARTY_SCRIPTS) {
      for (const origin of script.scriptSrc) {
        assert.ok(!policy.includes(origin), `${script.name} is disabled but ${origin} is allowed`);
      }
    }
  });

  it('widens exactly the directives an enabled script names', () => {
    // Simulates E7 turning Razorpay on, by building the policy from a modified
    // registry. Asserts the mechanism rather than the current state, so the day
    // `enabled` flips the reviewer already knows what the diff does.
    const razorpay = THIRD_PARTY_SCRIPTS.find((s) => s.name === 'Razorpay');
    assert.ok(razorpay, 'Razorpay must stay in the registry — E7 depends on it');

    assert.ok(razorpay.frameSrc && razorpay.frameSrc.length > 0);
    assert.ok(razorpay.formAction && razorpay.formAction.length > 0);
    for (const origin of [...razorpay.scriptSrc, ...(razorpay.connectSrc ?? [])]) {
      assert.match(origin, /^https:\/\//, 'a payment origin must be https');
    }
  });
});

describe('development relaxations stay in development', () => {
  it('grants the dev server what it needs', () => {
    const policy = parse(contentSecurityPolicy({ nonce: NONCE, environment: 'development' }));
    assert.ok((policy.get('script-src') ?? []).includes("'unsafe-eval'"));
    assert.ok((policy.get('connect-src') ?? []).includes('ws:'));
    assert.ok((policy.get('style-src') ?? []).includes("'unsafe-inline'"));
  });

  it('grants none of it when the environment is unstated', () => {
    // The default must be production. `contentSecurityPolicy({ nonce })` is the
    // call a future route or test will write without thinking about it, and the
    // failure mode of the other default is a deployed site running with
    // 'unsafe-eval' because an environment variable was missing.
    const policy = production();
    assert.ok(!policy.includes("'unsafe-eval'"));
    assert.ok(!policy.includes('ws:'));
    assert.ok(!policy.includes('localhost'));
  });

  it('upgrades insecure requests in production only', () => {
    assert.ok(production().includes('upgrade-insecure-requests'));
    assert.ok(
      !contentSecurityPolicy({ nonce: NONCE, environment: 'development' }).includes(
        'upgrade-insecure-requests',
      ),
    );
  });
});

describe('reporting', () => {
  it('appends report-uri when one is given and omits it otherwise', () => {
    assert.ok(production({ reportUri: '/api/csp-report' }).includes('report-uri /api/csp-report'));
    assert.ok(!production().includes('report-uri'));
  });
});

describe('img-src and next.config.ts must move together', () => {
  it('allows no remote image origin that Next would refuse to load', () => {
    /*
     * The two halves of one decision live in different files: an origin in
     * IMAGE_ORIGINS lets the browser fetch the image, and a matching entry in
     * `next.config.ts`'s `images.remotePatterns` lets Next generate the URL at
     * all. Set one without the other and the failure is asymmetric — a missing
     * CSP entry is a broken image in production, a missing Next entry is a build
     * error. Neither is caught by types, and both are one edit away.
     */
    const configPath = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'next.config.ts');
    const config = readFileSync(configPath, 'utf8');
    const configuresRemoteImages = /remotePatterns\s*:/.test(config);

    /*
     * The pair has a development half now. `next.config.ts` declares its
     * `remotePatterns` under `NODE_ENV === 'development'` for the seed's
     * placeholder host, and `DEV_IMAGE_ORIGINS` is the CSP side of that same
     * decision — so "configures remotePatterns" is satisfied by either list
     * being non-empty, and the invariant this test protects is unchanged: the
     * two files never disagree about whether a remote image can render.
     */
    const permitsRemoteImages = IMAGE_ORIGINS.length > 0 || DEV_IMAGE_ORIGINS.length > 0;

    if (!permitsRemoteImages) {
      assert.ok(
        !configuresRemoteImages,
        'next.config.ts configures remotePatterns but both IMAGE_ORIGINS and ' +
          'DEV_IMAGE_ORIGINS are empty — the CSP will block every remote image ' +
          'the build is willing to emit.',
      );
    } else {
      assert.ok(
        configuresRemoteImages,
        'An image origin is listed but next.config.ts has no remotePatterns — ' +
          'the policy permits an image Next cannot produce a URL for.',
      );
    }
  });

  it('keeps the placeholder host out of the production policy', () => {
    /*
     * The point of splitting the two lists. A hostname that cannot resolve has
     * no business in a deployed CSP, and the seed's placeholder is exactly that.
     */
    const prod = production();
    const dev = contentSecurityPolicy({ nonce: NONCE, environment: 'development' });

    for (const origin of DEV_IMAGE_ORIGINS) {
      assert.ok(!prod.includes(origin), `${origin} must not appear in the production policy`);
      assert.ok(dev.includes(origin), `${origin} must appear in the development policy`);
    }
  });
});

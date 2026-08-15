/**
 * The published policies (§9.2, §30.4).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ASSERTION THIS FILE EXISTS FOR IS THE C7 ONE
 *
 * DECISIONS.md C7 ruled that a non-personalised order can be cancelled up to
 * handover — from `in_production`, `remake` and `packed` — and is refused from
 * `shipped`. Three transition rows in `@tmm/order-lifecycle` enforce it. The
 * ruling closes with: *"This must appear in the published cancellation policy
 * (§9.2) and at checkout."*
 *
 * A state machine and a published policy that disagree is worse than either
 * being wrong alone: the customer relies on the policy and the system obeys the
 * code, so the gap is only discovered by a customer who has been refused
 * something the site promised them. This test is the cheapest possible guard —
 * it cannot check that the words are *correct*, but it can check that somebody
 * deleting the clause has to notice they are deleting it.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { POLICIES, policyBySlug } from './policies.ts';

describe('§9.2 — the policy pages exist', () => {
  it('publishes the five §9.2 names', () => {
    // "Shipping, returns, privacy, terms, personalisation policy." Returns live
    // inside the cancellation-and-refunds document rather than in one of their
    // own, because a customer asking "can I send this back" and one asking "can
    // I cancel" are the same customer at two moments.
    assert.deepEqual(
      POLICIES.map((policy) => policy.slug),
      ['shipping', 'refunds', 'privacy', 'terms', 'personalisation-policy'],
    );
  });

  it('dates every policy, so a change is visible', () => {
    for (const policy of POLICIES) {
      assert.match(policy.lastUpdated, /^\d{4}-\d{2}-\d{2}$/u, `${policy.slug} has no date`);
      assert.ok(policy.summary.length > 30, `${policy.slug} has no summary`);
      assert.ok(policy.sections.length > 0, `${policy.slug} has no sections`);
    }
  });

  it('gives every section a stable anchor and real content', () => {
    // Anchors are quoted in support messages ("see /refunds#personalised"), so
    // they are part of the contract rather than a rendering detail.
    for (const policy of POLICIES) {
      const ids = new Set<string>();
      for (const section of policy.sections) {
        assert.match(section.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/u, `${policy.slug}/${section.id}`);
        assert.equal(ids.has(section.id), false, `duplicate anchor ${section.id}`);
        ids.add(section.id);
        assert.ok(section.paragraphs.length > 0, `${policy.slug}/${section.id} is empty`);
        assert.ok(section.heading.length > 0);
      }
    }
  });
});

describe('DECISIONS.md C7 — the cancellation ruling is published', () => {
  const refunds = policyBySlug('refunds');

  it('has a cancellation policy at all', () => {
    assert.ok(refunds !== undefined, 'the /refunds policy has gone missing');
  });

  it('states that a stock item can be cancelled until handover to the courier', () => {
    // C7: "cancellation closes at handover, not at production start. A
    // non-personalised order may be cancelled from in_production, remake and
    // packed ... From shipped it is refused."
    const text = (refunds?.sections ?? []).flatMap((section) => section.paragraphs).join(' ');
    assert.match(text, /handed to the courier/iu, 'the handover line is not published');
    assert.match(text, /full/iu, 'the refund terms are not published');
  });

  it('states the personalised exception, with its reason', () => {
    // §30.4 requires the reason, not only the refusal. "It cannot be sold to
    // anyone else" is the fact the rule rests on, and a policy that states the
    // rule without it reads as a preference.
    const text = (refunds?.sections ?? []).flatMap((section) => section.paragraphs).join(' ');
    assert.match(text, /personalised item is different|personalised item cannot/iu);
    assert.match(text, /cannot be sold to anyone else/iu, 'the reason is not published');
  });

  it('keeps the ruling in a section with a stable anchor', () => {
    // Support links to it, and the checkout links to this policy. An anchor that
    // moves breaks both silently.
    assert.ok(refunds?.sections.some((section) => section.id === 'handover'));
  });
});

describe('§30.3 — consent is described as three independent things', () => {
  it('says order updates are not marketing', () => {
    // A privacy policy saying "we may contact you" describes a blanket
    // permission the system deliberately does not have: three separate consent
    // records, each withdrawable on its own.
    const privacy = policyBySlug('privacy');
    const text = (privacy?.sections ?? []).flatMap((section) => section.paragraphs).join(' ');
    assert.match(text, /separate opt-ins|two separate/iu);
    assert.match(text, /withdraw/iu);
  });
});

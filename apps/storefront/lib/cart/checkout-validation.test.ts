import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

/*
 * A relative import, not the `@/` alias — the same rule `primary-nav.test.ts`
 * states. `@/*` is a tsconfig path that Next resolves through its bundler and
 * `node --test` does not, so a file covered by a test must import relatively.
 */
import {
  normalisePhone,
  parseQuantity,
  validateCheckout,
} from './checkout-validation.ts';

/**
 * §27.2's server-side validation, tested where it is cheap.
 *
 * These run under `node --test` with no DOM, no bundler and no services — the
 * repository's standard for a pure module. Which is the argument for the module
 * existing: the same rules run inside the server action, so what is proved here
 * is what the server actually enforces, not a client-side approximation of it.
 */

const VALID = {
  email: 'asha@example.com',
  firstName: 'Asha',
  lastName: 'Menon',
  line1: '12 Rose Lane',
  line2: '',
  city: 'Bengaluru',
  province: 'Karnataka',
  postalCode: '560001',
  phone: '9876543210',
};

describe('validateCheckout', () => {
  it('accepts a complete Indian address', () => {
    const result = validateCheckout(VALID);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.details.postalCode, '560001');
    assert.equal(result.details.phone, '9876543210');
  });

  it('reports every failing field at once, not just the first', () => {
    // The whole point of the design: a form that reveals one error per submit
    // turns a single correction into four round trips on the screen where
    // customers are most likely to leave.
    const result = validateCheckout({ ...VALID, email: '', postalCode: '', phone: '' });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.ok(result.errors['email']);
    assert.ok(result.errors['postalCode']);
    assert.ok(result.errors['phone']);
  });

  it('rejects a pincode that starts with zero', () => {
    // Not a length check. 012345 is six digits and is not an Indian pincode.
    const result = validateCheckout({ ...VALID, postalCode: '012345' });
    assert.equal(result.ok, false);
  });

  it('rejects a pincode that is not six digits', () => {
    for (const postalCode of ['5600', '5600011', '56o001']) {
      assert.equal(validateCheckout({ ...VALID, postalCode }).ok, false, postalCode);
    }
  });

  it('rejects a mobile number outside the 6–9 range', () => {
    // 1111111111 is the shape a customer types when they do not want to give a
    // number, and it becomes a failed delivery — §20.1's RTO cost.
    for (const phone of ['1111111111', '5876543210', '987654321']) {
      assert.equal(validateCheckout({ ...VALID, phone }).ok, false, phone);
    }
  });

  it('accepts a mobile number written the way people write their own', () => {
    for (const phone of ['+91 98765 43210', '098765-43210', '+919876543210']) {
      const result = validateCheckout({ ...VALID, phone });
      assert.equal(result.ok, true, phone);
      if (!result.ok) continue;
      assert.equal(result.details.phone, '9876543210');
    }
  });

  it('accepts an email a stricter pattern would wrongly reject', () => {
    // Rejecting a working address at the last step of a purchase costs more
    // than accepting a typo, which the confirmation screen catches anyway.
    for (const email of ['a+tag@example.co.in', 'x@y.photography']) {
      assert.equal(validateCheckout({ ...VALID, email }).ok, true, email);
    }
  });

  it('treats a whitespace-only name as missing', () => {
    const result = validateCheckout({ ...VALID, firstName: '   ' });
    assert.equal(result.ok, false);
  });

  it('collapses pasted whitespace rather than rejecting it', () => {
    const result = validateCheckout({ ...VALID, line1: '  12   Rose  Lane ' });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.details.line1, '12 Rose Lane');
  });

  it('omits an empty second address line rather than sending an empty string', () => {
    const result = validateCheckout({ ...VALID, line2: '  ' });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.details.line2, undefined);
  });

  it('states a remedy in every message', () => {
    // §33.2 — "errors state the problem and the remedy". A message that only
    // names the problem ("Invalid pincode") is the failure this guards.
    const result = validateCheckout({
      email: '',
      firstName: '',
      lastName: '',
      line1: '',
      city: '',
      province: '',
      postalCode: '',
      phone: '',
    });
    assert.equal(result.ok, false);
    if (result.ok) return;

    for (const [field, message] of Object.entries(result.errors)) {
      assert.ok(
        /enter|check|contact/i.test(message),
        `\`${field}\` says "${message}", which names a problem without an action.`,
      );
    }
  });
});

describe('normalisePhone', () => {
  it('strips the country code, a leading zero, spaces and punctuation', () => {
    assert.equal(normalisePhone('+91 98765-43210'), '9876543210');
    assert.equal(normalisePhone('09876543210'), '9876543210');
    assert.equal(normalisePhone('(987) 654 3210'), '9876543210');
  });

  it('leaves a plain ten-digit number alone', () => {
    assert.equal(normalisePhone('9876543210'), '9876543210');
  });

  it('does not strip a leading 91 that is part of the number itself', () => {
    // 9123456789 is a valid ten-digit mobile starting 91. Stripping it because
    // it "looks like" a country code would turn a real number into eight digits.
    assert.equal(normalisePhone('9123456789'), '9123456789');
  });
});

describe('parseQuantity', () => {
  it('accepts integers within range', () => {
    assert.equal(parseQuantity('1'), 1);
    assert.equal(parseQuantity('99'), 99);
  });

  it('rejects what `Number()` would silently accept', () => {
    // Each of these reaches Medusa as a line quantity if unguarded: '' is 0,
    // '3abc' is NaN, '2.5' is a fractional candle.
    for (const raw of ['', '0', '-1', '100', '2.5', '3abc', ' ']) {
      assert.equal(parseQuantity(raw), undefined, JSON.stringify(raw));
    }
  });

  it('returns undefined for an absent field rather than defaulting to one', () => {
    // A missing quantity is a malformed request, not an implied single item.
    assert.equal(parseQuantity(undefined), undefined);
  });

  it('honours a caller-supplied limit', () => {
    assert.equal(parseQuantity('11', 10), undefined);
    assert.equal(parseQuantity('10', 10), 10);
  });
});

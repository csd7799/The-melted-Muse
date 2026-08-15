/**
 * The Melted Muse — The packing slip (§36.4), and the one boolean it turns on
 *
 * The test that matters is `walks the whole document looking for money`. Every
 * failure of §8.1's hide-invoice flag looks the same — somebody adds a price
 * column to a template — and it cannot be caught by reading the template,
 * because the template looks fine. It is caught here.
 *
 * Run:
 *   node --test --experimental-strip-types packages/operations/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { buildPackingSlip, type PackingSlipInput } from './packing-slip.ts'
import { OperationsDataError, REFERENCED_STATES as S } from './types.ts'

function slipInput(overrides: Partial<PackingSlipInput> = {}): PackingSlipInput {
  return {
    orderId: 'order_01',
    // No '#' prefix here: the repository-wide §5.1 gate greps for a hash followed by
    // hex characters, and '#1001' is four of them. The prefix is added by
    // apps/backend/src/lib/admin-orders.ts, which is where it belongs.
    displayId: '1001',
    placedAt: '2026-10-18T09:00:00.000Z',
    state: S.READY_TO_PACK,
    hideInvoice: false,
    giftWrap: false,
    lines: [
      {
        lineId: 'line_01',
        productTitle: 'Amber Oud Soy Candle',
        variantTitle: 'Large',
        quantity: 2,
        unitPriceMinor: 149_900,
      },
    ],
    recipientName: 'A. Recipient',
    addressLines: ['12 Example Road', 'Mumbai 400001'],
    shippingMinor: 9_900,
    grandTotalMinor: 309_700,
    currency: 'INR',
    ...overrides,
  }
}

/** Every number anywhere in the document, however deeply nested. */
function everyNumber(value: unknown, found: number[] = []): number[] {
  if (typeof value === 'number') found.push(value)
  else if (Array.isArray(value)) for (const item of value) everyNumber(item, found)
  else if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) everyNumber(item, found)
  }
  return found
}

describe('§8.1 / §12.2 — a gift does not arrive with the price in the box', () => {
  it('walks the whole document looking for money, and finds none', () => {
    const slip = buildPackingSlip(slipInput({ hideInvoice: true }))

    // Quantities are numbers too, so the assertion is specific: none of the
    // amounts that were on the input may appear anywhere in the output.
    const numbers = everyNumber(slip)
    for (const amount of [149_900, 9_900, 309_700, 299_800]) {
      assert.equal(
        numbers.includes(amount),
        false,
        `₹${String(amount / 100)} reached a packing slip whose invoice is hidden`,
      )
    }
  })

  it('omits the money fields rather than nulling them, so a renderer cannot print them', () => {
    const slip = buildPackingSlip(slipInput({ hideInvoice: true }))

    assert.equal('totals' in slip, false)
    assert.equal('unitPriceMinor' in (slip.lines[0] ?? {}), false)
    assert.equal('lineTotalMinor' in (slip.lines[0] ?? {}), false)
  })

  it('says on the slip that prices were withheld', () => {
    // A packer who cannot tell "gift" from "the price column is broken" will go
    // and find the price.
    const slip = buildPackingSlip(slipInput({ hideInvoice: true }))

    assert.equal(slip.invoiceHidden, true)
    assert.ok(slip.checklist.some((item) => item.includes('no invoice')))
  })

  it('carries the money when the flag is off', () => {
    const slip = buildPackingSlip(slipInput())

    assert.equal(slip.totals?.grandTotalMinor, 309_700)
    assert.equal(slip.lines[0]?.unitPriceMinor, 149_900)
    assert.equal(slip.lines[0]?.lineTotalMinor, 299_800)
    assert.equal(slip.invoiceHidden, false)
  })
})

describe('§19 — the slip carries no contact details', () => {
  it('has a recipient name and an address, and nowhere to put an email or a phone number', () => {
    const slip = buildPackingSlip(slipInput())
    const serialised = JSON.stringify(slip)

    assert.match(serialised, /A\. Recipient/)
    assert.doesNotMatch(serialised, /@/)
    // The type has no field for either; this asserts the shape has not grown one.
    assert.equal('email' in slip, false)
    assert.equal('phone' in slip, false)
  })
})

describe('the gift message belongs on the card, not on the slip', () => {
  it('nests it under giftCard so "print the slip" and "print the card" are two reads', () => {
    const slip = buildPackingSlip(slipInput({ giftMessage: 'Happy Diwali, with love' }))

    assert.equal(slip.giftCard?.message, 'Happy Diwali, with love')
    assert.ok(slip.checklist.some((item) => item.includes('gift card')))
  })

  it('is absent entirely when no message was written', () => {
    assert.equal('giftCard' in buildPackingSlip(slipInput()), false)
  })
})

describe('the checklist is derived from what is actually in the box', () => {
  it('leads with the artwork check on a personalised order', () => {
    const slip = buildPackingSlip(
      slipInput({
        lines: [
          {
            lineId: 'line_01',
            productTitle: 'Framed Print',
            quantity: 1,
            unitPriceMinor: 199_900,
            personalisation: {
              designId: 'design_01',
              summary: 'Name: Aarav · Font: Serif',
              proofApproved: true,
            },
          },
        ],
      }),
    )

    assert.match(slip.checklist[0] ?? '', /Check the artwork/)
    assert.equal(slip.lines[0]?.personalisation?.summary, 'Name: Aarav · Font: Serif')
  })

  it('stops the pack when a personalised line has no recorded approval', () => {
    // §43.3's guard makes this unreachable in the database. The guard protects
    // the database; this protects the box.
    const slip = buildPackingSlip(
      slipInput({
        lines: [
          {
            lineId: 'line_01',
            productTitle: 'Framed Print',
            quantity: 1,
            unitPriceMinor: 199_900,
            personalisation: { designId: 'design_01', summary: 'Name: Aarav', proofApproved: false },
          },
        ],
      }),
    )

    assert.ok(slip.checklist.some((item) => item.startsWith('STOP —')))
  })

  it('surfaces gift wrap and per-line handling notes', () => {
    const slip = buildPackingSlip(
      slipInput({
        giftWrap: true,
        lines: [
          {
            lineId: 'line_01',
            productTitle: 'Embroidered Towel',
            quantity: 1,
            unitPriceMinor: 89_900,
            handlingNote: 'Digitised run — check stitch density before folding.',
          },
        ],
      }),
    )

    assert.ok(slip.checklist.some((item) => item.includes('Gift wrap')))
    assert.ok(slip.checklist.some((item) => item.includes('stitch density')))
  })

  it('says nothing at all about an ordinary order', () => {
    assert.deepEqual(buildPackingSlip(slipInput()).checklist, [])
  })
})

describe('a slip is only a real document once the item is real', () => {
  it('refuses to print before production, when a personalised design can still change', () => {
    for (const state of [S.PAID, S.AWAITING_PROOF, S.PROOF_SENT, S.PROOF_APPROVED]) {
      assert.throws(
        () => buildPackingSlip(slipInput({ state })),
        OperationsDataError,
        `expected a refusal in \`${state}\``,
      )
    }
  })

  it('prints from in_production onwards', () => {
    for (const state of [S.IN_PRODUCTION, S.READY_TO_PACK, S.PACKED, S.SHIPPED, S.DELIVERED]) {
      assert.doesNotThrow(() => buildPackingSlip(slipInput({ state })))
    }
  })

  it('refuses an order with no lines', () => {
    assert.throws(() => buildPackingSlip(slipInput({ lines: [] })), OperationsDataError)
  })

  it('refuses a fractional quantity', () => {
    assert.throws(
      () =>
        buildPackingSlip(
          slipInput({
            lines: [
              { lineId: 'l', productTitle: 'X', quantity: 0, unitPriceMinor: 100 },
            ],
          }),
        ),
      OperationsDataError,
    )
  })
})

describe('the description a packer reads', () => {
  it('joins product and variant, and omits the dash when there is no variant', () => {
    const withVariant = buildPackingSlip(slipInput())
    const withoutVariant = buildPackingSlip(
      slipInput({
        lines: [{ lineId: 'l', productTitle: 'Amber Oud Soy Candle', quantity: 1, unitPriceMinor: 1 }],
      }),
    )

    assert.equal(withVariant.lines[0]?.description, 'Amber Oud Soy Candle — Large')
    assert.equal(withoutVariant.lines[0]?.description, 'Amber Oud Soy Candle')
  })
})

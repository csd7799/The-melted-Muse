/**
 * §30.4 — place of supply, and the CGST/SGST vs IGST decision that hangs off it.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE FACT DECIDES THE SHAPE OF EVERY TAX LINE ON THE INVOICE
 *
 * Under the IGST Act, a supply of goods is taxed where it is *delivered*. If the
 * place of supply is the same state the seller is registered in, the tax splits
 * into **CGST + SGST**, half each. If it is a different state, the whole rate is
 * charged as a single **IGST** line.
 *
 * The rate is identical either way — 18% is 9+9 or 18 — so getting this wrong
 * does not change what the customer pays by a single paisa, which is exactly why
 * it survives testing and surfaces months later in GSTR-1. The return files
 * intra-state and inter-state supplies separately, and a year of invoices with
 * the wrong split is a year of amendments.
 *
 * `TECHNICAL_ARCHITECTURE.md` §5.5 is explicit: *"Place of supply derived from
 * ship-to state."* Derived, not stored from a form field, and never taken from
 * the billing address — a Delhi customer sending a gift to their mother in Kerala
 * is an inter-state supply, and the parcel's destination is what says so.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §30.4 GST invoicing
 * @see docs/architecture/erd.md — `invoice.place_of_supply`
 */

/**
 * Thrown when the data cannot support a lawful invoice — an unknown state code,
 * a missing seller registration.
 *
 * An exception rather than a fallback. There is no safe default here: guessing
 * intra-state understates IGST, guessing inter-state understates CGST/SGST, and
 * both are wrong on a statutory document. Refusing to issue the invoice is
 * recoverable; issuing a wrong one is not.
 */
export class TaxDataError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TaxDataError'
  }
}

/**
 * The GST state codes, as published for GSTIN's first two digits.
 *
 * Held as data rather than derived from a pincode because the mapping from
 * pincode to state has genuine edge cases (Chandigarh, the NCR boundary, the
 * newer union territories) and getting one wrong silently mis-splits every
 * invoice to that address. The shipping address carries a state; this table
 * turns it into the code the invoice must print.
 *
 * Codes are strings, not numbers. `07` is Delhi and `7` is nothing — a leading
 * zero dropped by a numeric type is a GSTIN that fails validation.
 */
export const GST_STATE_CODES = {
  JAMMU_AND_KASHMIR: '01',
  HIMACHAL_PRADESH: '02',
  PUNJAB: '03',
  CHANDIGARH: '04',
  UTTARAKHAND: '05',
  HARYANA: '06',
  DELHI: '07',
  RAJASTHAN: '08',
  UTTAR_PRADESH: '09',
  BIHAR: '10',
  SIKKIM: '11',
  ARUNACHAL_PRADESH: '12',
  NAGALAND: '13',
  MANIPUR: '14',
  MIZORAM: '15',
  TRIPURA: '16',
  MEGHALAYA: '17',
  ASSAM: '18',
  WEST_BENGAL: '19',
  JHARKHAND: '20',
  ODISHA: '21',
  CHHATTISGARH: '22',
  MADHYA_PRADESH: '23',
  GUJARAT: '24',
  DADRA_NAGAR_HAVELI_AND_DAMAN_AND_DIU: '26',
  MAHARASHTRA: '27',
  KARNATAKA: '29',
  GOA: '30',
  LAKSHADWEEP: '31',
  KERALA: '32',
  TAMIL_NADU: '33',
  PUDUCHERRY: '34',
  ANDAMAN_AND_NICOBAR_ISLANDS: '35',
  TELANGANA: '36',
  ANDHRA_PRADESH: '37',
  LADAKH: '38',
  OTHER_TERRITORY: '97',
} as const

export type GstStateCode = (typeof GST_STATE_CODES)[keyof typeof GST_STATE_CODES]

const ALL_STATE_CODES: ReadonlySet<string> = new Set(Object.values(GST_STATE_CODES))

export function isGstStateCode(value: string): value is GstStateCode {
  return ALL_STATE_CODES.has(value)
}

export function assertGstStateCode(value: string, what: string): GstStateCode {
  if (!isGstStateCode(value)) {
    throw new TaxDataError(
      `${what} is \`${value}\`, which is not a GST state code. Codes are two-character strings ` +
        'including the leading zero — `07` is Delhi, `7` is nothing. An invoice cannot be issued ' +
        'against an address whose state we cannot name.',
    )
  }
  return value
}

/** §30.4's two shapes. Nothing else is a legal split for a domestic supply. */
export const SUPPLY_TYPES = {
  /** Place of supply is the seller's own state. CGST + SGST, half the rate each. */
  INTRA_STATE: 'intra_state',
  /** Place of supply is another state. One IGST line at the full rate. */
  INTER_STATE: 'inter_state',
} as const

export type SupplyType = (typeof SUPPLY_TYPES)[keyof typeof SUPPLY_TYPES]

/**
 * Where the supply takes place, and therefore how it is taxed.
 *
 * `ship_to_state_code` — the **destination**, not the billing address. §30.4 is
 * unambiguous for goods, and the gifting case makes the difference routine
 * rather than exotic: this business exists to send parcels to somebody other
 * than the person paying.
 */
export function determinePlaceOfSupply(input: {
  readonly seller_state_code: string
  readonly ship_to_state_code: string
}): { readonly place_of_supply: GstStateCode; readonly supply_type: SupplyType } {
  const seller = assertGstStateCode(input.seller_state_code, "The seller's registered state")
  const shipTo = assertGstStateCode(input.ship_to_state_code, 'The ship-to state')

  return {
    place_of_supply: shipTo,
    supply_type: seller === shipTo ? SUPPLY_TYPES.INTRA_STATE : SUPPLY_TYPES.INTER_STATE,
  }
}

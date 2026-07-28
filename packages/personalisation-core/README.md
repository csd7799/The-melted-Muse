# `@tmm/personalisation-core`

The constraint engine (**E4.2**) and server-side surcharge pricing (**E4.6**). Pure, zero
dependencies, no I/O, no clock — the same code runs in the studio as the customer types and on the
server on every add-to-cart.

## Why one implementation, not two

§27.2 requires the server to *"validate again"*. Improvement **I3** makes that structurally true
rather than a matter of discipline: there is one implementation, so browser and server cannot drift,
and a client that skips validation entirely reaches exactly the same verdict.

It also closes half of gap **G2**. A template can change while a design sits in a browser tab — a
font retired, a limit tightened. `validateDesign` takes the template as an argument and re-checks
against it, so a stale design is caught at add-to-cart rather than at the printer.

## `pricing.ts` is risk R7

R7's mitigation reads: *"Server recomputes always; request-body prices ignored (§43.4); explicit test
suite for this attack."*

The defence here is **an absence, not a check**. No function in this package takes a price as an
input. `priceDesign(template, design)` can only reach `personalisation_area.price_delta_minor`
values loaded from our own database — there is no parameter an attacker could aim at, which is a
stronger guarantee than any amount of validation on one. `Design` has no `price` field, so the
compiler enforces it at every call site, forever.

`pricing.test.ts` contains the attack suite: prices smuggled onto the design, onto an area value,
invented cheap areas, and a design priced against a template it was not built on (which throws).

## Decisions this package implements

| | |
|---|---|
| **C2** | 15 MB upload cap — `MAX_UPLOAD_BYTES`, the single source for client, server and bucket policy |
| **C3 / I5** | `rejected` never reaches the cart; **`flagged` does** — it goes to a human in the proofing queue (§30.4) |
| **I6** | A design on a template that is not `published` is refused — the physical-sample gate, enforced |
| **§14.6** | Emoji are excluded **at the charset level**, never filtered out. A filter silently changes what the customer typed and prints something they did not approve |
| **§33.2** | Every violation carries a `problem` **and** a `remedy`. A test asserts neither is ever empty |
| **§43.4** | Money is an integer in paise. Fractional or negative surcharges throw rather than round |

## Two details worth knowing

**Character limits count graphemes, not code units.** `'मी'` is one character to a customer and more
than one to `String.length`. Counting by code unit would reject Devanagari names that fit — a bug
that only appears after launch, and only for some customers.

**Bad template data throws; bad customer input does not.** A constraint violation is something a
customer did and can fix, so it comes back as data. A negative surcharge in our own database is
something *we* did, so it stops the request rather than quietly producing a price nobody meant.

## Running

```bash
node --test --experimental-strip-types packages/personalisation-core/src/*.test.ts
```

## Not here yet

- **Preview rendering** (E4.5) — a worker concern, and CPU-bound; it never blocks a web request
- **The upload pipeline itself** (E4.3) — signed URLs, malware scan, EXIF strip, derivatives. This
  package validates the *result* of that pipeline; it does not run it
- **Zod schemas** (I3's second half) — needs an install, which needs approval

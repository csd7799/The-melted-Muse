/**
 * The security headers that do not vary per request.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THESE ARE HERE AND THE CSP IS IN `middleware.ts`
 *
 * The Content Security Policy carries a per-request nonce, so it can only be
 * built where a request exists. Everything in this file is the same on every
 * response, and `next.config.ts` applies it to *all* of them — including the
 * static assets under `/_next/static`, which the middleware matcher skips.
 *
 * The split is therefore not stylistic. Put these in the middleware and every
 * script, font and image would be served without `nosniff`.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see TECHNICAL_ARCHITECTURE.md §16 — the §30.1 control table
 * @see ./csp.ts — the per-request half
 */

export interface HttpHeader {
  readonly key: string;
  readonly value: string;
}

export const SECURITY_HEADERS: readonly HttpHeader[] = [
  /*
   * §16: "HTTPS everywhere, HSTS with preload."
   *
   * Two years, because that is the minimum the preload list accepts. `preload`
   * is a real commitment and worth understanding before it ships: submitting the
   * domain means browsers refuse plain http to it and every subdomain, with no
   * way to reach a host that has not got TLS working. Removal from the list
   * takes months. §32.1 gates the submission on every subdomain being live on
   * https first, which is the mistake this header makes expensive.
   */
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },

  /*
   * Stops a browser guessing that an uploaded file is HTML because its bytes
   * look like HTML. §10's pipeline serves uploads from a separate storage
   * domain, so this is the second layer rather than the first.
   */
  { key: 'X-Content-Type-Options', value: 'nosniff' },

  /*
   * Matches `referrer` in `app/layout.tsx`'s metadata. Both are set because they
   * cover different things — the metadata tag governs navigations the document
   * initiates, this header governs the response itself — and if they ever
   * disagree, the disagreement is the bug.
   *
   * Cross-origin referrers are trimmed to the origin, which keeps a
   * personalisation preview URL or a signed proof link out of a third party's
   * logs (§30.3).
   */
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },

  /*
   * Deny by default. The list is short on purpose — a feature not named here is
   * already denied by the trailing entries, and naming a feature we do not use
   * is a line nobody will delete later.
   *
   * `camera=()` is safe alongside the studio's photo upload (§10): a file input
   * with `capture` opens the OS camera app, which this does not govern. What it
   * blocks is `getUserMedia`, which nothing in this application calls.
   *
   * `payment=()` will need revisiting with E7. Razorpay's hosted fields run in
   * an iframe, and if the Payment Request API is used for cards this must grant
   * their origin. It is denied today because there is no checkout, and a
   * permission granted before the code that needs it is a permission nobody
   * re-examines.
   */
  {
    key: 'Permissions-Policy',
    value: [
      'accelerometer=()',
      'camera=()',
      'geolocation=()',
      'gyroscope=()',
      'magnetometer=()',
      'microphone=()',
      'payment=()',
      'usb=()',
      /* Opts the site out of Topics-based ad targeting (§30.3's posture). */
      'browsing-topics=()',
    ].join(', '),
  },

  /*
   * `same-origin-allow-popups` rather than `same-origin`, and the difference
   * matters at exactly one point in the site. A strict `same-origin` severs
   * `window.opener` for popups, which breaks payment flows that hand control to
   * a bank or UPI app and expect to report back to the page that opened them.
   * Losing that callback strands a customer on a blank tab after their money has
   * moved — the worst failure mode in the system (§26.4).
   */
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },

  /*
   * Stops another origin embedding our responses as a resource. Not
   * `Cross-Origin-Embedder-Policy`, which is deliberately absent: `require-corp`
   * demands an explicit CORP header on every cross-origin subresource, and
   * Razorpay's iframe does not send one. Enabling it would buy cross-origin
   * isolation the site has no use for and break checkout to get it.
   */
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
];

/*
 * DELIBERATELY NOT SET: `X-Frame-Options`.
 *
 * `frame-ancestors 'none'` in the CSP supersedes it in every browser this site
 * supports. Setting both invites the failure where someone relaxes framing for a
 * legitimate embed, edits one of the two, and gets a policy whose behaviour
 * depends on which header the browser prefers.
 */

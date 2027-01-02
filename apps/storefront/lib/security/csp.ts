/**
 * The Content Security Policy, as data.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §30.1 ASKS FOR "CSP ENFORCED, NOT REPORT-ONLY, BEFORE LAUNCH"
 *
 * The word doing the work is *enforced*. A report-only policy is a monitoring
 * tool wearing a security control's name: it observes an injected script running
 * and files a report about it. Roadmap E12 lists the transition as a launch
 * gate, and risk R8's shape applies here too — a policy written in Sprint 6
 * against a finished site is a policy written around whatever the site already
 * does, which is the opposite of a constraint.
 *
 * So the policy is enforced from the commit that introduces it, while there are
 * two routes and three third-party scripts still unbuilt. Every future widening
 * is then a reviewable one-line diff against a strict baseline, rather than an
 * archaeology exercise against a permissive one.
 *
 * WHY A REGISTRY RATHER THAN A STRING
 *
 * §29.3 caps third-party browser scripts at three, and TECHNICAL_ARCHITECTURE.md
 * §14 names them: GA4, Clarity, Razorpay. Those are the only origins that will
 * ever need `script-src`, and each arrives in a different sprint. Written as one
 * long template literal, turning GA4 on is an edit to a string nobody can review
 * — the diff shows two origins appearing and says nothing about which script
 * asked for them or who approved it.
 *
 * Written as a registry, the same change is a single `enabled: false` becoming
 * `true`, next to the section that authorises the script and the epic that
 * builds it. The budget then also becomes checkable rather than remembered:
 * `assertScriptBudget` fails the test suite at four, which is what §29.3 says
 * should require "a named owner and a measured justification".
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see TECHNICAL_ARCHITECTURE.md §16 — the control table this implements
 * @see IMPLEMENTATION_ROADMAP.md E12 — "CSP enforced not report-only"
 * @see docs/archive/launch-checklist.md — the §32.1 gate that verifies it in staging
 */

/**
 * §29.3's cap on third-party browser scripts.
 *
 * Not a style preference. It is the reason a strict CSP is practical here at
 * all: every additional vendor script is another origin in `script-src`, and a
 * `script-src` with a dozen hosts in it protects against nothing.
 */
export const THIRD_PARTY_SCRIPT_BUDGET = 3;

/**
 * A third-party script and the exact directives it needs.
 *
 * `enabled` tracks whether the script is *in the built site today* — not whether
 * it is planned. A policy that pre-authorises origins for code nobody has
 * written yet is a policy that has stopped describing the application.
 */
export interface ThirdPartyScript {
  /** Vendor name as §14's stack table writes it. */
  readonly name: string;
  /** Why it is one of the three, in one line. */
  readonly purpose: string;
  /** The roadmap epic that turns it on. */
  readonly arrivesWith: string;
  /** Present in the built site today. */
  readonly enabled: boolean;
  /** Origins the script is fetched from. */
  readonly scriptSrc: readonly string[];
  /** Origins it opens XHR/beacon connections to. */
  readonly connectSrc?: readonly string[];
  /** Origins it embeds in an iframe. */
  readonly frameSrc?: readonly string[];
  /** Origins a `<form>` may post to. */
  readonly formAction?: readonly string[];
}

/**
 * The three scripts §29.3 budgets for, and nothing else.
 *
 * All three are `enabled: false` today because none of them is in the built
 * site: there is no checkout to open Razorpay from (E7, Sprint 4) and no
 * analytics layer to load GA4 or Clarity into (E12's own tracking-plan bullet).
 * The entries exist anyway so that switching one on is a diff a reviewer can
 * evaluate, and so the origins are decided once — in advance, with a citation —
 * rather than at the moment someone is debugging a blocked script and reaching
 * for a wildcard.
 */
export const THIRD_PARTY_SCRIPTS: readonly ThirdPartyScript[] = [
  {
    name: 'Razorpay',
    purpose: 'Hosted payment fields — card data never touches our origin (§30.2, SAQ-A)',
    arrivesWith: 'E7 — checkout, Sprint 4',
    enabled: false,
    scriptSrc: ['https://checkout.razorpay.com'],
    connectSrc: ['https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
    frameSrc: ['https://api.razorpay.com', 'https://checkout.razorpay.com'],
    formAction: ['https://api.razorpay.com'],
  },
  {
    name: 'GA4',
    purpose: 'Product analytics (§34.2 — purchases are server-side truth, this is behaviour only)',
    arrivesWith: 'E12 — analytics tracking plan',
    enabled: false,
    scriptSrc: ['https://www.googletagmanager.com'],
    connectSrc: ['https://www.google-analytics.com', 'https://analytics.google.com'],
  },
  {
    name: 'Microsoft Clarity',
    purpose: 'Session replay for launch traffic (§35.2)',
    arrivesWith: 'E12 — analytics tracking plan',
    enabled: false,
    scriptSrc: ['https://www.clarity.ms'],
    connectSrc: ['https://www.clarity.ms', 'https://c.clarity.ms'],
  },
];

/**
 * Where customer-uploaded and catalogue imagery is served from.
 *
 * §30.1 requires uploads to be "served from a separate storage domain, never the
 * application origin". That separation is what makes this entry necessary — and
 * it is also why it is `img-src` only. Cloudinary serves images to this site; it
 * never serves it a script.
 *
 * Empty today because `next.config.ts` declares no PRODUCTION
 * `images.remotePatterns`, so no remote image can render even if the policy
 * allowed one. The two must move together: an origin here that Next will not
 * load is a policy describing a site that does not exist, and an origin in Next
 * that is missing here is a broken image in production.
 */
export const IMAGE_ORIGINS: readonly string[] = [];

/**
 * Image origins permitted in DEVELOPMENT only, matching `next.config.ts`'s
 * development-only `images.remotePatterns`.
 *
 * E0.9's seed writes its §7.1 shots against `placeholder.themeltedmuse.local`,
 * a host that deliberately does not resolve because there is no photography
 * yet. `next/image` throws on an unlisted host rather than degrading, so
 * without the pair every seeded product page is a 500 in a browser.
 *
 * Kept apart from `IMAGE_ORIGINS` rather than folded into it, because the two
 * lists answer different questions. This one exists so a developer can see the
 * page; that one is the production policy, and a placeholder hostname in a
 * production CSP is a line nobody can explain a year later.
 */
export const DEV_IMAGE_ORIGINS: readonly string[] = ['https://placeholder.themeltedmuse.local'];

export interface CspOptions {
  /**
   * The per-request nonce, base64. Generated in `middleware.ts` — never reused
   * between requests, which is the entire security property of a nonce.
   */
  readonly nonce: string;
  /**
   * `development` relaxes exactly three things, each documented at its line —
   * the two below plus `DEV_IMAGE_ORIGINS` in `img-src`. The default is
   * production, so forgetting to pass this fails closed.
   */
  readonly environment?: 'production' | 'development';
  /** Where violation reports are posted. Omit to send no reporting directives. */
  readonly reportUri?: string;
}

/**
 * Build the policy for one request.
 *
 * Returns the header *value*. Whether it lands on `Content-Security-Policy` or
 * `Content-Security-Policy-Report-Only` is the caller's decision, and
 * `middleware.ts` makes it exactly once.
 */
export function contentSecurityPolicy(options: CspOptions): string {
  const { nonce, environment = 'production', reportUri } = options;

  if (!nonce) {
    /*
     * Failing loudly matters more here than almost anywhere else in the app. An
     * empty nonce produces the syntactically valid source `'nonce-'`, which no
     * script can ever match — so with `'strict-dynamic'` present the page loads
     * zero JavaScript and renders as static HTML. That looks like a hydration
     * bug, a bundler problem, or a broken deploy, and the one thing it does not
     * look like is a missing nonce.
     */
    throw new Error(
      'contentSecurityPolicy: a nonce is required. An empty nonce produces a policy ' +
        'that blocks every script on the page and reports itself as a hydration failure.',
    );
  }

  const enabled = THIRD_PARTY_SCRIPTS.filter((script) => script.enabled);
  const collect = (pick: (s: ThirdPartyScript) => readonly string[] | undefined): string[] =>
    enabled.flatMap((script) => pick(script) ?? []);

  const directives: Array<[string, readonly string[]]> = [
    /*
     * The floor every unlisted directive falls back to. `'self'` rather than
     * `'none'` because a `default-src 'none'` site has to re-grant `'self'` in
     * six directives, and the one that gets forgotten fails in production.
     */
    ['default-src', ["'self'"]],

    /*
     * `'strict-dynamic'` is what makes a nonce workable with Next. Next's
     * runtime loads route chunks by injecting script elements, and those
     * injected scripts carry no nonce of their own — under a plain nonce policy
     * every navigation after the first would be blocked. `'strict-dynamic'`
     * propagates trust from the nonced loader to what it loads.
     *
     * Its side effect is the reason the third-party registry above is not
     * simply a host allowlist: under `'strict-dynamic'` a CSP3 browser IGNORES
     * host sources in `script-src` entirely. A vendor script is therefore
     * trusted because our own nonced code loaded it, and the origins listed in
     * the registry are what CSP2-only browsers fall back to. Both are stated so
     * that neither is mistaken for the whole mechanism.
     */
    [
      'script-src',
      ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...collect((s) => s.scriptSrc)],
    ],

    /*
     * Stylesheets are files, so `'self'` covers them: Tailwind compiles to a
     * linked stylesheet and the token layer is generated CSS on disk.
     *
     * `style-src-attr` is separated deliberately, and its `'unsafe-inline'` is
     * narrower than it looks. React writes `style` ATTRIBUTES — `layout.tsx`
     * sets `fontFamily` on `<body>` — and CSP has no nonce mechanism for an
     * attribute, so the only alternatives are this or removing every inline
     * style in the app. What it permits is setting properties on an element
     * React already rendered. What it does not permit is introducing a `<style>`
     * block or loading a stylesheet, both of which stay under `style-src`.
     */
    ['style-src', ["'self'", `'nonce-${nonce}'`]],
    ['style-src-attr', ["'unsafe-inline'"]],

    /*
     * `data:` covers Next's blurred image placeholders, which are inlined data
     * URIs. `blob:` covers the studio's live preview (E4.5) — a canvas rendered
     * client-side to a blob URL, which is same-origin by construction and never
     * leaves the browser.
     */
    [
      'img-src',
      [
        "'self'",
        'data:',
        'blob:',
        ...IMAGE_ORIGINS,
        // The seed's placeholder host, and only where `next.config.ts` is
        // willing to emit a URL for it. See `DEV_IMAGE_ORIGINS`.
        ...(environment === 'development' ? DEV_IMAGE_ORIGINS : []),
      ],
    ],

    /* §29.3: variable fonts, self-hosted and subset. No Google Fonts origin. */
    ['font-src', ["'self'"]],

    /*
     * `MEDUSA_BACKEND_URL` is deliberately not `NEXT_PUBLIC_`, so the backend is
     * reached from the server during render and never from the browser. That is
     * why `'self'` is the whole list: adding the backend origin here would
     * quietly authorise a client-side call that §27.1's tier boundary forbids.
     */
    ['connect-src', ["'self'", ...collect((s) => s.connectSrc)]],

    /* No plugins, no Flash, no `<object>`. Nothing in this stack uses them. */
    ['object-src', ["'none'"]],

    /*
     * Clickjacking, and the reason `X-Frame-Options` is not also set: this
     * supersedes it, and two headers disagreeing is a bug waiting to be
     * introduced by whichever one someone edits.
     */
    ['frame-ancestors', ["'none'"]],
    ['frame-src', enabled.length > 0 ? collect((s) => s.frameSrc) : ["'none'"]],

    /*
     * The directive that matters for a store. Without it, an injected form can
     * post a filled checkout — including everything the customer typed — to an
     * attacker's origin, and every other directive here stays satisfied while
     * it happens.
     */
    ['form-action', ["'self'", ...collect((s) => s.formAction)]],

    /* An injected `<base>` re-points every relative URL on the page. */
    ['base-uri', ["'none'"]],
  ];

  if (environment === 'production') {
    /*
     * Development is excluded for one reason: the dev server is http on
     * localhost, and upgrading those requests to https breaks it outright.
     */
    directives.push(['upgrade-insecure-requests', []]);
  }

  if (environment === 'development') {
    /*
     * The two relaxations, both dev-server mechanics rather than application
     * behaviour, and both scoped so they cannot reach a deployed environment:
     *
     *   'unsafe-eval'   — the dev bundler evaluates modules through eval to
     *                     support fast refresh.
     *   ws: / http:     — the hot-reload socket and the dev asset server.
     *
     * `style-src` also gains 'unsafe-inline': the dev server injects stylesheets
     * as inline blocks that carry no nonce. In a production build the same CSS
     * is a linked file, which is why the strict directive above is the one that
     * ships.
     */
    for (const directive of directives) {
      if (directive[0] === 'script-src') {
        directive[1] = [...directive[1], "'unsafe-eval'"];
      }
      if (directive[0] === 'style-src') {
        directive[1] = [...directive[1], "'unsafe-inline'"];
      }
      if (directive[0] === 'connect-src') {
        directive[1] = [...directive[1], 'ws:', 'http://localhost:*'];
      }
    }
  }

  if (reportUri) {
    directives.push(['report-uri', [reportUri]]);
  }

  return directives
    .map(([name, sources]) => (sources.length > 0 ? `${name} ${sources.join(' ')}` : name))
    .join('; ');
}

/**
 * §29.3's cap, enforced rather than remembered.
 *
 * Called from the test suite. The check is on *declared* scripts, not enabled
 * ones — a fourth vendor added to the registry is the moment the decision is
 * being made, and after it ships is too late for "a named owner and a measured
 * justification" to change anything.
 */
export function assertScriptBudget(scripts: readonly ThirdPartyScript[] = THIRD_PARTY_SCRIPTS): void {
  if (scripts.length > THIRD_PARTY_SCRIPT_BUDGET) {
    const names = scripts.map((s) => s.name).join(', ');
    throw new Error(
      `§29.3 caps third-party browser scripts at ${THIRD_PARTY_SCRIPT_BUDGET}; ` +
        `${scripts.length} are declared (${names}). A fourth needs a named owner and a ` +
        `measured justification — see TECHNICAL_ARCHITECTURE.md §14.`,
    );
  }
}

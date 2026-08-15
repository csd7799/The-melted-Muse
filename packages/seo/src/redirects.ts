/**
 * §9.3 and §25.1 — redirects, stored and admin-managed.
 *
 * > "Once published, a slug never changes silently. Renaming creates a 301
 * >  redirect, stored in the database."
 *
 * The storefront's `lib/url/routes.ts` is the read side of that rule; this is
 * the resolution side. Three failures are what this file exists to prevent, and
 * all three are things an admin can create in a form without noticing:
 *
 *   1. **A loop.** `/a → /b → /a`. Served naively this is an infinite redirect
 *      and the browser gives up with `ERR_TOO_MANY_REDIRECTS` — on a page that
 *      used to rank.
 *   2. **A chain.** `/a → /b → /c`. Every hop costs a round trip and dilutes
 *      the signal Google passes along; the fix is to collapse it at write time
 *      rather than to walk it at read time.
 *   3. **A redirect to a page that is itself redirected away**, created weeks
 *      apart by two different edits, which is how chains actually appear.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * 301 IS THE DEFAULT AND 302 NEEDS A REASON
 *
 * A 301 is cached by browsers, sometimes permanently, and that is the point: it
 * moves the ranking. It is also close to irreversible for anyone who has already
 * seen it, which is why the admin has to choose 302 deliberately for the cases
 * that genuinely are temporary — a seasonal collection pointed at a landing page
 * for six weeks, say. Defaulting to 302 "to be safe" is the more common mistake
 * and the more expensive one: it passes no signal, so a renamed product starts
 * from nothing.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { SeoInputError, type Redirect } from './types.ts'

/** How many hops a lookup will follow before it declares a chain. */
export const MAX_REDIRECT_HOPS = 5

export type RedirectResolution =
  | { readonly kind: 'none' }
  | { readonly kind: 'redirect'; readonly to: string; readonly status: 301 | 302; readonly hops: number }
  | { readonly kind: 'loop'; readonly path: readonly string[] }

/**
 * Where should this path go?
 *
 * Follows chains so an old link still works the day after a second rename, but
 * returns the **final** destination and the hop count — the caller serves one
 * redirect, not three, and the hop count is what the admin's health check reads
 * to say "these four redirects should be flattened".
 *
 * The status of a chain is the *weakest* link: `301 → 302` resolves as 302,
 * because the second hop is temporary and collapsing it into a permanent
 * redirect would make a reversible decision irreversible.
 */
export function resolveRedirect(
  path: string,
  redirects: readonly Redirect[],
): RedirectResolution {
  const index = new Map(redirects.map((redirect) => [normalisePath(redirect.from), redirect]))

  let current = normalisePath(path)
  const seen: string[] = [current]
  let status: 301 | 302 = 301
  let hops = 0

  for (;;) {
    const next = index.get(current)
    if (next === undefined) break

    const destination = normalisePath(next.to)
    if (next.status === 302) status = 302
    hops += 1

    if (seen.includes(destination)) {
      return { kind: 'loop', path: [...seen, destination] }
    }
    if (hops > MAX_REDIRECT_HOPS) {
      // A chain this long is indistinguishable from a loop in its effect on a
      // crawler, and treating it as one is what gets it noticed and fixed.
      return { kind: 'loop', path: [...seen, destination] }
    }

    seen.push(destination)
    current = destination
  }

  return hops === 0 ? { kind: 'none' } : { kind: 'redirect', to: current, status, hops }
}

/**
 * Validate a redirect **before** it is stored.
 *
 * The admin form calls this. Refusing at write time is the whole strategy: a
 * loop that exists in the table has already broken a URL, and the person who
 * created it has left the screen.
 */
export function assertStorable(candidate: Redirect, existing: readonly Redirect[]): void {
  const from = normalisePath(candidate.from)
  const to = normalisePath(candidate.to)

  if (!from.startsWith('/') || !to.startsWith('/')) {
    throw new SeoInputError(
      'Both sides of a redirect are site-relative paths beginning with `/`. ' +
        'An absolute URL here would send customers off-site from a form built to move them within it.',
    )
  }

  if (from === to) {
    throw new SeoInputError(`\`${from}\` cannot redirect to itself.`)
  }

  if (existing.some((redirect) => normalisePath(redirect.from) === from)) {
    throw new SeoInputError(
      `\`${from}\` already redirects somewhere. Edit that rule rather than adding a second one — ` +
        'two rules for one path is a coin flip decided by row order.',
    )
  }

  const resolution = resolveRedirect(to, [...existing, candidate])
  if (resolution.kind === 'loop') {
    throw new SeoInputError(
      `This would create a redirect loop: ${resolution.path.join(' → ')}. ` +
        'Point the new rule at the final destination instead.',
    )
  }
}

/**
 * Collapse chains so every stored rule points at a final destination.
 *
 * Run after a bulk import or a rename cascade. Rules that resolve into a loop
 * are **left exactly as they are** and reported: rewriting them would silently
 * pick one of two equally arbitrary destinations, and the person who made the
 * loop is the one who knows which was meant.
 */
export function flatten(redirects: readonly Redirect[]): {
  readonly flattened: readonly Redirect[]
  readonly loops: readonly (readonly string[])[]
} {
  const flattened: Redirect[] = []
  const loops: (readonly string[])[] = []

  for (const redirect of redirects) {
    const resolution = resolveRedirect(redirect.to, redirects)

    if (resolution.kind === 'loop') {
      loops.push(resolution.path)
      flattened.push(redirect)
      continue
    }

    flattened.push(
      resolution.kind === 'none'
        ? redirect
        : { from: redirect.from, to: resolution.to, status: resolution.status },
    )
  }

  return { flattened, loops }
}

/**
 * Carry the request's query string onto the destination.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE PARAMETERS ARE THE REASON THE LINK IS WORTH REDIRECTING
 *
 * `normalisePath` drops the query when *matching*, and it must: a table keyed on
 * query parameters is a table that has to enumerate them. But dropping it when
 * *serving* is a different act with a different cost. `/old-slug?utm_source=whatsapp`
 * landing on a bare `/new-slug` loses the campaign attribution for every link
 * already sent out — and inbound links from a campaign are precisely the traffic
 * a redirect exists to protect.
 *
 * A destination that already carries its own query keeps it and the request's is
 * appended. A rule pointing at `/shop?occasion=birthday` means that, and naively
 * concatenating would produce two `?`.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function withQuery(destination: string, requestQuery: string): string {
  if (requestQuery === '' || requestQuery === '?') return destination
  const query = requestQuery.startsWith('?') ? requestQuery.slice(1) : requestQuery
  return destination.includes('?') ? `${destination}&${query}` : `${destination}?${query}`
}

/**
 * One spelling per path.
 *
 * Trailing slash removed to match `trailingSlash: false` in the storefront's
 * `next.config.ts`, and the query string dropped — a redirect table keyed on
 * query parameters is a table that has to enumerate them, and §9.3 already
 * treats a filtered view as the same page.
 *
 * **Lower-cased**, and that is about the request rather than the row. §9.3's
 * slugs are lower-case by rule and the `redirect` table enforces it with a
 * `CHECK ("from_path" = lower("from_path"))` — but a request arrives with
 * whatever case was typed or pasted, and `/Products/Vanilla-Rose` is the same
 * dead URL as `/products/vanilla-rose`. Matching case-sensitively would redirect
 * one and 404 the other, which is the shape of bug that only ever appears in
 * somebody else's email client.
 */
function normalisePath(path: string): string {
  const withoutQuery = path.split('?')[0] ?? path
  const withoutHash = withoutQuery.split('#')[0] ?? withoutQuery
  const trimmed = withoutHash.replace(/\/+$/u, '').toLowerCase()
  return trimmed === '' ? '/' : trimmed
}

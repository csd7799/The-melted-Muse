/**
 * The one door between the storefront and Medusa's store API (roadmap E7).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS EXISTS RATHER THAN A `fetch` IN EACH CALLER
 *
 * `lib/catalogue/get-product.ts` grew its own `backend()` when it was the only
 * caller, and that was fine while it was. The cart is eleven more calls across
 * five files, and three rules have to hold for every one of them:
 *
 *   1. **The publishable key goes on every request.** It is what scopes a store
 *      request to the sales channel. Forget it on one call and that call
 *      resolves an empty catalogue — a cart that silently refuses a variant it
 *      can see on the page.
 *   2. **`process.env` is read at call time, never at module scope.** Next
 *      inlines module-scope reads into the build, which bakes a build-machine
 *      URL into the artefact and makes one build undeployable to two
 *      environments. This is the same note `get-product.ts` carries, and the
 *      reason it is a function there too.
 *   3. **A failure throws with the status in it.** Medusa answers a refused
 *      cart operation with a 400 and a message worth reading — "Variant does
 *      not have the required inventory", say. Swallowing that into `undefined`
 *      turns a stock problem into a blank page.
 *
 * NOTHING HERE RUNS IN THE BROWSER
 *
 * `MEDUSA_BACKEND_URL` and `MEDUSA_PUBLISHABLE_KEY` are unprefixed, so they do
 * not exist in the client bundle — deliberately, per `.env.example`: the
 * storefront "holds no secrets, makes no privileged unauthenticated calls
 * (§27.1)". Every cart mutation therefore runs in a server action, and the cart
 * id lives in an httpOnly cookie the browser cannot read. That is not caution
 * for its own sake — it is what stops a price arriving from the client, which
 * §27.2 calls "the single most commonly exploited weakness".
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §27.1 the storefront holds no secrets · §27.2 server recomputes always
 * @see IMPLEMENTATION_ROADMAP.md E7 — cart, checkout, payments
 */

/*
 * No `import 'server-only'`, though this is exactly the file that wants one.
 *
 * That marker is a package, and the root package.json states the rule: "Adding a
 * dependency is an explicit, approved decision — see DECISIONS.md." The guard it
 * would give is a build-time error if a client component imported this module;
 * what enforces the same thing today is that every consumer is a server
 * component or a `'use server'` action, and that `MEDUSA_PUBLISHABLE_KEY` is
 * unprefixed — a client import would compile and then read `undefined`, which
 * fails loudly on the first request rather than silently shipping a key.
 */

/** A store API call that came back with a status we did not ask for. */
export class StoreApiError extends Error {
  override readonly name = 'StoreApiError';
  readonly status: number;
  readonly path: string;

  constructor(input: { status: number; path: string; detail: string }) {
    super(`Medusa store API ${input.path} failed: ${String(input.status)} — ${input.detail}`);
    this.status = input.status;
    this.path = input.path;
  }
}

/**
 * Where the backend lives, and the key that gets past its store guard.
 *
 * The defaults match `get-product.ts` exactly, so the two agree about which
 * backend "no configuration" means.
 */
export function backend(): { readonly url: string; readonly key: string | undefined } {
  return {
    url: process.env['MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000',
    key: process.env['MEDUSA_PUBLISHABLE_KEY'],
  };
}

export interface StoreRequest {
  /** Path below the origin, leading slash included: `/store/carts`. */
  readonly path: string;
  readonly method?: 'GET' | 'POST' | 'DELETE';
  readonly body?: unknown;
  /**
   * Caching, for reads only.
   *
   * Every mutation passes `cache: 'no-store'` by way of the default below. A
   * cached POST to `/store/carts/:id/line-items` is a line item that appears to
   * be added and is not, which is the worst shape a cart bug can take.
   */
  readonly next?: { readonly revalidate?: number; readonly tags?: readonly string[] };
}

function headers(key: string | undefined, hasBody: boolean): Record<string, string> {
  const result: Record<string, string> = {};
  if (key !== undefined) result['x-publishable-api-key'] = key;
  if (hasBody) result['content-type'] = 'application/json';
  return result;
}

/**
 * Read Medusa's error message out of a failed response.
 *
 * Medusa answers `{ message, type, code }`. The message is the useful half and
 * is written for a developer, so it goes into the thrown error and never onto
 * the page — `lib/cart/actions.ts` maps a failure to customer-facing copy.
 */
async function detailOf(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { message?: unknown };
    return typeof payload.message === 'string' ? payload.message : response.statusText;
  } catch {
    // A non-JSON body — a proxy's HTML error page, most likely. The status line
    // is all there is, and it is better than an exception inside the error path.
    return response.statusText;
  }
}

/**
 * Call the store API and parse the result.
 *
 * Throws `StoreApiError` on any non-2xx. Callers that have a meaningful answer
 * for a 404 use `storeFetchOrNull` instead — there are exactly two, and making
 * them ask for it means no other caller can mistake "gone" for "empty".
 */
export async function storeFetch<T>(request: StoreRequest): Promise<T> {
  const { url, key } = backend();
  const method = request.method ?? 'GET';
  const hasBody = request.body !== undefined;

  const response = await fetch(`${url}${request.path}`, {
    method,
    headers: headers(key, hasBody),
    ...(hasBody ? { body: JSON.stringify(request.body) } : {}),
    /*
     * A read may be cached when the caller asks; a write never is. `no-store` is
     * also the right default for a cart *read*: the cart is per-visitor state,
     * and a shared cache entry for `/store/carts/:id` would be one customer's
     * basket served to the next request that guessed the id.
     */
    ...(request.next === undefined
      ? { cache: 'no-store' as const }
      : {
          /*
           * Each key is added only when it is present. `exactOptionalPropertyTypes`
           * is on, so `{ tags: undefined }` is not the same as `{}` — the first
           * is a type error against `RequestInit`, and spelling it this way is
           * also the difference between "no tags" and "a tag list that is
           * undefined", which Next's cache treats differently.
           */
          next: {
            ...(request.next.revalidate === undefined
              ? {}
              : { revalidate: request.next.revalidate }),
            ...(request.next.tags === undefined ? {} : { tags: [...request.next.tags] }),
          },
        }),
  });

  if (!response.ok) {
    throw new StoreApiError({
      status: response.status,
      path: request.path,
      detail: await detailOf(response),
    });
  }

  // 204, which `DELETE /store/carts/:id/line-items/:id` does not return but a
  // future endpoint might. `json()` on an empty body throws, and the caller of a
  // 204 has nothing to read anyway.
  if (response.status === 204) return undefined as T;

  return (await response.json()) as T;
}

/** As `storeFetch`, but a 404 is an answer rather than a failure. */
export async function storeFetchOrNull<T>(request: StoreRequest): Promise<T | undefined> {
  try {
    return await storeFetch<T>(request);
  } catch (error) {
    if (error instanceof StoreApiError && error.status === 404) return undefined;
    throw error;
  }
}

import { toStudioView, type StoreStudioPayload, type StudioView } from './studio-view.ts';

/**
 * The studio's data source — `GET /store/personalisation/studio/:handle`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * NOT CACHED, AND THAT IS THE OPPOSITE OF WHAT THE PDP DOES
 *
 * `getProduct` uses `revalidate: 60`, which is right for a product page: a price
 * or a stock level is a fact about the shop, and sixty seconds of staleness on a
 * shared page costs nothing.
 *
 * This payload is different in kind. It carries the **constraints the browser
 * will validate against** (I3) — character limits, charsets, allowed fonts, the
 * resolution floor — and it carries the template id that the design is written
 * against. A stale copy of those is not a cosmetic problem: a customer designs
 * for sixty seconds against constraints that no longer exist and the save is
 * refused with violations they cannot see the cause of, or worse, they design
 * against a template that has since been retired (§14.3 makes a retired template
 * unusable for new designs, deliberately).
 *
 * The cost is a request per studio visit, which is the correct place to spend
 * one: the studio is a deliberate navigation, not a browse.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * A 404 IS "NOT PERSONALISABLE", AND IT MEANS TWO THINGS AT ONCE. Either the
 * product does not exist, or it has no *published* template — a draft one is
 * indistinguishable from none, because a studio rendered against a template that
 * has not passed its physical-sample gate (I6) is ten minutes of a customer's
 * effort that will be refused on save. The caller 404s; it does not fall back to
 * an empty studio.
 */

function backend(): { readonly url: string; readonly key: string | undefined } {
  // Read at call time, not at module load: Next inlines module-scope
  // `process.env` into the build, which bakes a build-machine URL into a
  // production bundle and makes one artefact undeployable to two environments.
  return {
    url: process.env['MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000',
    key: process.env['MEDUSA_PUBLISHABLE_KEY'],
  };
}

export async function getStudio(handle: string): Promise<StudioView | undefined> {
  const { url, key } = backend();

  const response = await fetch(
    `${url}/store/personalisation/studio/${encodeURIComponent(handle)}`,
    {
      headers: key === undefined ? {} : { 'x-publishable-api-key': key },
      // See the header. The constraints in this payload are validated against.
      cache: 'no-store',
    },
  );

  if (response.status === 404) return undefined;

  if (!response.ok) {
    /*
     * Thrown, not swallowed. Rendering a studio without its constraints would
     * be a form with no character limit and no resolution floor — the customer
     * fills it in, and every field is refused on save by a server that knows the
     * rules this page did not. A 500 is the honest outcome.
     */
    throw new Error(
      `Studio request for \`${handle}\` failed: ${response.status} ${response.statusText}`,
    );
  }

  return toStudioView((await response.json()) as StoreStudioPayload);
}

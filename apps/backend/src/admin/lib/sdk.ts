import Medusa from '@medusajs/js-sdk'

/**
 * The admin's HTTP client — roadmap **E8**, `DECISIONS.md` **D5**.
 *
 * D5 rules that the engine's admin is extended in place rather than replaced, so
 * these screens run inside the dashboard and inherit its session. One client,
 * created once, so that every custom screen authenticates the same way as every
 * built-in one.
 *
 * `baseUrl` is empty on purpose: the admin is served from the same origin as the
 * API (`ADMIN_CORS` in `.env.example` lists 9000 for exactly this), so a relative
 * request carries the session cookie without any CORS involvement. Pointing it
 * at an absolute URL is what breaks the cookie, and it is the first thing
 * somebody does when a request 401s.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THE CLIENT DOES NOT DO: DECIDE ANYTHING
 *
 * §8: "the UI hides what a role cannot do as a courtesy, never as the control."
 * Every screen behind this client renders what the server sent — the action
 * lists come from `@tmm/order-lifecycle` via the API, the tones and the tile
 * order come from `@tmm/operations`, and a 403 is displayed rather than
 * pre-empted. There is no permissions logic in `src/admin/`, and there should
 * never be: a second copy of §8's grid in a browser bundle is a copy that
 * disagrees with the server the first time either changes.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const sdk = new Medusa({
  baseUrl: '',
  auth: { type: 'session' },
})

/**
 * A typed `GET` against a custom admin route.
 *
 * Thin on purpose. It exists so that every screen's error path is the same one —
 * §33.2 asks that a failure state name the problem, and a screen that catches
 * its own fetch invents its own wording.
 */
export async function adminGet<T>(path: string): Promise<T> {
  return sdk.client.fetch<T>(path, { method: 'GET' })
}

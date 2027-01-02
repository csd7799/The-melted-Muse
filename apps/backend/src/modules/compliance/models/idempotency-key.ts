import { model } from "@medusajs/framework/utils"

/**
 * Replay protection for writes that must not happen twice — `docs/architecture/erd.md` §6,
 * open question **OQ14**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS IS FOR, AND WHAT IT IS NOT FOR
 *
 * §43.4 mandates idempotency on money and stock. The ERD is blunt about why:
 * *"A retried payment webhook charges twice — §43.3 names this one of the two
 * most expensive failures in this business."*
 *
 * A retry is not an edge case. Razorpay retries webhooks on any non-2xx. A
 * browser retries on a dropped connection. An operator retries by clicking the
 * button again because the first click appeared to do nothing. In every one of
 * those cases the *second* request is indistinguishable from a legitimate new
 * one — unless the caller names it, which is what the key is.
 *
 * This table answers "have I already done this exact request, and what did I
 * say last time". It does **not** protect against two *different* requests
 * racing on the same row; that is a compare-and-swap on the row itself, and for
 * the order lifecycle it lives in `OrderLifecycleModuleService.applyTransition`.
 * The two mechanisms solve different halves and neither substitutes for the
 * other.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * **In-flight is encoded as a null `original_response`.** A request claims its
 * key by inserting a row before doing any work; the unique index on
 * `(scope, key)` means a concurrent duplicate loses that insert and can be told
 * "already in progress" rather than being allowed to run in parallel. The
 * response is written back on completion. One column, two states, no separate
 * status enum to keep in step.
 *
 * The cost of that encoding is a request that dies mid-flight, which leaves a
 * claimed key with no response and would block its own retry forever. Hence
 * `claimed_at` and the reclaim window in the service — see `beginIdempotent`.
 */
export const IdempotencyKey = model
  .define("idempotency_key", {
    id: model.id().primaryKey(),

    /**
     * What kind of operation the key belongs to — `order_transition`,
     * `checkout`, `refund`, `webhook:razorpay`, `webhook:shiprocket`.
     *
     * Scoped rather than global because the key is chosen by the caller, and
     * two callers are entitled to pick the same string for unrelated work.
     * Without the scope, a storefront's checkout key could silently suppress an
     * admin's transition.
     *
     * Deliberately not an enum: the ERD lists examples, not a closed set, and
     * every sprint that adds a money path adds a scope. A CHECK constraint here
     * would make that a migration for no safety gained — an unknown scope is
     * harmless, whereas a *missing* key is the failure worth guarding.
     */
    scope: model.text(),

    /** The caller's key. Opaque to us; unique only within its scope. */
    key: model.text(),

    /**
     * The full response envelope — `{ status, body }`, not just the body.
     *
     * Storing the status matters more than it looks. A refused transition
     * replays as its original 409 with its original refusal code; if only the
     * body were kept, a replayed refusal would come back as a 200 and the
     * caller would read "it worked" from a request that was refused. A replay
     * must be indistinguishable from the original, including its failure.
     *
     * **Null means in flight.** See the header.
     */
    original_response: model.json().nullable(),

    /**
     * When the key was claimed. Distinct from `created_at` only in intent, and
     * kept separate because `created_at` is Medusa's and this one is the reclaim
     * window's input — a claim older than the window is treated as abandoned.
     */
    claimed_at: model.dateTime(),
  })
  /**
   * The replay check on every money and stock write (`docs/architecture/erd.md` §8). Unique,
   * because the uniqueness *is* the mechanism: the insert that fails is how a
   * duplicate request finds out it is one.
   */
  .indexes([{ on: ["scope", "key"], unique: true }])

export default IdempotencyKey

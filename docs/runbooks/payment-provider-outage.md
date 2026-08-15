# Runbook — payment provider outage

**The rule for this page: never let the customer's money and the customer's order disagree
silently.** Everything below serves that.

---

## 1. Am I in the right runbook?

Razorpay is degraded or down. It presents as one of:

- §31.3's payment-failure alert — above 15% for any method over an hour.
- Checkout-health alert: orders/hour down against trailing average, with traffic normal.
- Razorpay's own status page, or webhooks arriving late or not at all.

**Check one thing before assuming an outage:** is it *every* method or *one*? A single method
failing — UPI intent while cards succeed — is usually upstream of Razorpay at a bank or PSP, and the
response is different: disable that method, leave the rest.

---

## 2. What is happening to customers right now?

Three groups, and the middle one is the dangerous one:

| Group | State | Priority |
|---|---|---|
| Not yet paid | Failing at the payment step, visibly | Communicate |
| **Paid, no order** | Money left their account; our system has no record | **Highest** |
| Paid, order created, no confirmation | Order exists; the message did not send | Low — the outbox will retry |

**The middle group is created by exactly one thing: a webhook that did not arrive.** §26's design
anticipates this — payment confirmation is idempotent and webhook-driven — but "the webhook is
delayed" and "the payment failed" look identical from the customer's side, and only one of them is
true.

---

## 3. Procedure

### 3.1 Confirm the scope

Razorpay status page, plus our own numbers. If our failure rate is elevated and their status is
green, suspect our side — a rotated key, an expired certificate, a webhook secret that differs
between environments. Those are configuration failures that present as provider outages, and the
first place to look is [`docs/secrets.md`](../secrets.md).

### 3.2 Decide: degrade or stop

**Do not leave a broken payment method enabled.** A customer who fails at payment three times does
not come back later; they buy elsewhere.

| Situation | Action |
|---|---|
| One method failing | Disable that method. The others continue. |
| All online methods failing, COD available for this cart | Fall back to COD where §26's rules permit it. |
| All methods failing | Maintenance notice on checkout. Browsing stays up. |

⚠️ **Do not extend COD to personalised orders as an outage workaround.** COD on a made-to-order
personalised item means producing an item nobody can resell against a payment that may never
arrive. That rule exists for a business reason, not a technical one, and an outage is not new
information about it.

### 3.3 Protect the paid-but-no-order group

This is the work that actually matters here.

1. Pull Razorpay's list of successful payments for the window.
2. Match against `payment` rows. §26's daily reconciliation job does this — run it manually.
3. For every unmatched payment: create the order, or refund. **Never leave it in neither state.**
4. Contact each of those customers directly. They have paid and have no confirmation, and the
   longer that lasts the more likely they raise a chargeback — which costs more than the order.

Every action here is audit-logged (§30.2). Refunds stay role-restricted and amount-capped during an
incident; the temptation to bypass the cap to move faster is the temptation to remove the control
that makes bulk refunds safe.

### 3.4 When the provider recovers

Re-enable methods **one at a time**, watching the failure rate between each. Then replay: late
webhooks will arrive for payments already reconciled by hand, and idempotency is what stops that
double-creating orders. Confirm the dedupe held rather than assuming it.

---

## 4. How do I know it is over?

- Failure rate below §31.3's 15% threshold for a full hour.
- Every method re-enabled and each has taken a real payment.
- Reconciliation clean: no successful Razorpay payment without an order or a refund.
- Every customer in the paid-but-no-order group contacted, by a named person.
- Dead-letter queue drained.

---

## 5. What this runbook cannot cover

**PayU as a fallback provider is Phase 2** — the architecture puts both behind one payment port so
switching is possible, but there is nothing to switch to today. Until that exists, a total Razorpay
outage means the store cannot take online payment, and the honest response is a maintenance notice
rather than a workaround invented under pressure.

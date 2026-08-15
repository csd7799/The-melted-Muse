import { defineRouteConfig } from '@medusajs/admin-sdk'
import { Buildings } from '@medusajs/icons'
import { Badge, Select, Table, Text } from '@medusajs/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Screen } from '../../components/screen'
import { adminGet } from '../../lib/sdk'
import { eventLabel, formatHours, stateLabel } from '../../lib/present'

/**
 * The order queue — roadmap **E8**, `DECISIONS.md` **D4**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THERE IS NO STATUS DROPDOWN ON THIS PAGE, AND THERE NEVER WILL BE
 *
 * D4: "Order lifecycle screens driven **only** by state-machine transitions — no
 * status dropdown that writes the column."
 *
 * The filter at the top of this screen *is* a dropdown of states, and that is a
 * different thing: it narrows a query. What is absent is a control that **sets**
 * one. Each row instead shows the events that are currently legal for the
 * signed-in user, computed by `legalEventsFrom` in `@tmm/order-lifecycle` and
 * sent by the API — the same function, over the same table, that
 * `POST /admin/orders/:id/transition` consults when the button is pressed.
 *
 * §43.3's reasoning, which is worth repeating wherever this could be undone:
 * "A button that silently jumps an order to shipped destroys the reliability of
 * every operational metric in §34."
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const config = defineRouteConfig({
  label: 'Order lifecycle',
  icon: Buildings,
})

interface OrderRow {
  order_id: string
  display_id: string
  lifecycle_state: string
  has_personalised_line: boolean
  proof_rounds_used: number
  chase_attempts_made: number
  state_entered_at: string
  created_at: string
  promised_dispatch_date: string | null
  available_events: string[]
}

interface OrderQueueResponse {
  orders: OrderRow[]
  count: number
  limit: number
  offset: number
  production_scoped: boolean
}

/**
 * The states offered in the filter.
 *
 * Hard-coded here rather than fetched, because a filter list is presentation and
 * the API refuses an unknown state anyway — so the worst a stale entry can do is
 * produce a clear error rather than a wrong result. The full §43.3 set, in the
 * document's own order.
 */
const STATES = [
  'pending_payment',
  'paid',
  'payment_failed',
  'awaiting_proof',
  'proof_sent',
  'proof_approved',
  'cancelled_no_response',
  'in_production',
  'remake',
  'ready_to_pack',
  'packed',
  'shipped',
  'delivered',
  'cancelled',
] as const

const ALL = 'all'

function hoursSince(iso: string): number {
  const elapsed = Date.now() - Date.parse(iso)
  return elapsed <= 0 ? 0 : Math.floor(elapsed / 3_600_000)
}

const OrderLifecyclePage = () => {
  const [state, setState] = useState<string>(ALL)

  const { data, isLoading, error } = useQuery({
    queryKey: ['tmm', 'order-lifecycle', state],
    queryFn: () =>
      adminGet<OrderQueueResponse>(
        state === ALL ? '/admin/order-lifecycle' : `/admin/order-lifecycle?state=${state}`,
      ),
  })

  return (
    <Screen
      title="Order lifecycle"
      description="§43.3's operational state, stored and never derived. Actions come from the state machine; nothing on this page writes a state directly."
      isLoading={isLoading}
      error={error}
      isEmpty={data !== undefined && data.orders.length === 0}
      emptyMessage={
        state === ALL
          ? 'No orders have a lifecycle record yet. Orders acquire one at checkout.'
          : `No orders are in ${stateLabel(state)}.`
      }
      actions={
        <Select value={state} onValueChange={setState}>
          <Select.Trigger className="w-56">
            <Select.Value placeholder="Every state" />
          </Select.Trigger>
          <Select.Content>
            <Select.Item value={ALL}>Every state</Select.Item>
            {STATES.map((candidate) => (
              <Select.Item key={candidate} value={candidate}>
                {stateLabel(candidate)}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      }
    >
      {data?.production_scoped === true && (
        /*
          §8 grants `production` view access "(production-relevant only)". Saying
          so is what stops somebody concluding there are four orders today.
        */
        <Text size="small" className="text-ui-fg-subtle mb-3">
          Showing production-relevant orders only — that is what your role sees (§8). This is not the
          whole order book.
        </Text>
      )}

      <Table>
        <Table.Header>
          <Table.Row>
            <Table.HeaderCell>Order</Table.HeaderCell>
            <Table.HeaderCell>State</Table.HeaderCell>
            <Table.HeaderCell>In state</Table.HeaderCell>
            <Table.HeaderCell>Promised</Table.HeaderCell>
            <Table.HeaderCell>Proofs</Table.HeaderCell>
            <Table.HeaderCell>Legal next steps</Table.HeaderCell>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {(data?.orders ?? []).map((order) => (
            <Table.Row key={order.order_id}>
              <Table.Cell>
                <a href={`/app/orders/${order.order_id}`} className="text-ui-fg-interactive">
                  {order.display_id}
                </a>
                {order.has_personalised_line && (
                  <Badge color="purple" size="2xsmall" className="ml-2">
                    personalised
                  </Badge>
                )}
              </Table.Cell>

              <Table.Cell>
                <Badge size="2xsmall">{stateLabel(order.lifecycle_state)}</Badge>
              </Table.Cell>

              <Table.Cell>{formatHours(hoursSince(order.state_entered_at))}</Table.Cell>

              <Table.Cell>
                {order.promised_dispatch_date ?? (
                  <Text size="small" className="text-ui-fg-subtle">
                    —
                  </Text>
                )}
              </Table.Cell>

              <Table.Cell>
                {order.has_personalised_line ? `${String(order.proof_rounds_used)} of 3` : '—'}
              </Table.Cell>

              <Table.Cell>
                {order.available_events.length === 0 ? (
                  <Text size="small" className="text-ui-fg-subtle">
                    None available to you
                  </Text>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {order.available_events.map((event) => (
                      <Badge key={event} color="grey" size="2xsmall">
                        {eventLabel(event)}
                      </Badge>
                    ))}
                  </div>
                )}
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>

      <Text size="small" className="text-ui-fg-subtle mt-4">
        {/*
          The events are shown as labels rather than as buttons here on purpose:
          a transition needs a reason code and an Idempotency-Key (§43.4), and
          those belong on the order's own screen where there is room to ask for
          them. This list answers "what could happen next"; the order page is
          where it happens.
        */}
        Showing {data?.orders.length ?? 0} of {data?.count ?? 0}. Open an order to act on it — a
        transition carries a reason code, which is what makes an exception appear in the data (§43.3).
      </Text>
    </Screen>
  )
}
export default OrderLifecyclePage

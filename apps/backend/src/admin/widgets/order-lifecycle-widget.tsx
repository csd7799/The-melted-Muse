import { defineWidgetConfig } from '@medusajs/admin-sdk'
import type { DetailWidgetProps } from '@medusajs/framework/types'
import { Badge, Button, Container, Heading, Input, Text, Tooltip, toast } from '@medusajs/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { adminGet, sdk } from '../lib/sdk'
import { eventLabel, formatHours, stateLabel } from '../lib/present'

/**
 * The order screen's lifecycle panel — `DECISIONS.md` **D4**, roadmap **E8**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS IS THE FILE D4 IS ABOUT
 *
 * "Order lifecycle screens driven **only** by state-machine transitions — no
 * status dropdown that writes the column."
 *
 * So: there is no `<Select>` of states here. There is a list of **events**, and
 * the list came from the server, and the server computed it with the same pure
 * function that will be consulted again when the button is pressed. Three
 * consequences follow, and each is the point:
 *
 *   1. The screen cannot offer an action the server will refuse.
 *   2. The screen cannot hide an action the server would allow.
 *   3. There is no request this component can build that names a target state.
 *      Not "there is a check" — there is no field. §43.3's closing bullet is
 *      enforced by the shape of the body, which is why the contract parity test
 *      asserts that shape rather than trusting this file.
 *
 * The refused events are shown too, each with the machine's own reason. §33.2
 * asks that a failure state name the problem and the remedy — and the guard
 * people most need explained is precisely the one that stops them doing what
 * they came to do ("the only path into `in_production` for a personalised line
 * is through `proof_approved`").
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const config = defineWidgetConfig({
  zone: 'order.details.before',
})

interface RefusedEvent {
  event: string
  code: string
  reason: string
}

interface LifecycleResponse {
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
  refused_events: RefusedEvent[]
  history: HistoryRow[] | null
  history_readable: boolean
}

interface HistoryRow {
  id: string
  actor_role: string
  action: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  occurred_at: string
}

function hoursSince(iso: string): number {
  const elapsed = Date.now() - Date.parse(iso)
  return elapsed <= 0 ? 0 : Math.floor(elapsed / 3_600_000)
}

const OrderLifecycleWidget = ({ data }: DetailWidgetProps<{ id: string }>) => {
  const orderId = data.id
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')

  const { data: lifecycle, isLoading, error } = useQuery({
    queryKey: ['tmm', 'order-lifecycle', orderId],
    queryFn: () => adminGet<LifecycleResponse>(`/admin/orders/${orderId}/lifecycle`),
    // A 404 is the ordinary answer for an order that predates the lifecycle
    // table, so it is not worth retrying into.
    retry: false,
  })

  const transition = useMutation({
    mutationFn: async (event: string) =>
      sdk.client.fetch(`/admin/orders/${orderId}/transition`, {
        method: 'POST',
        headers: {
          /*
           * §43.4 makes this mandatory on the transition endpoint, and the
           * contract has said so since Sprint 0. A NEW key per intent: reusing
           * one would replay the previous answer, and generating one per render
           * would make a double-click two transitions.
           */
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: {
          event,
          ...(reason.trim() === '' ? {} : { reason: reason.trim() }),
        },
      }),
    onSuccess: async () => {
      setReason('')
      await queryClient.invalidateQueries({ queryKey: ['tmm', 'order-lifecycle', orderId] })
      toast.success('Order moved.')
    },
    onError: (mutationError: unknown) => {
      // The server's message, not ours. A refusal from the machine explains
      // itself; rewriting it here would produce a second, worse explanation.
      toast.error(mutationError instanceof Error ? mutationError.message : 'The transition was refused.')
    },
  })

  if (isLoading) {
    return (
      <Container className="p-6">
        <Text size="small" className="text-ui-fg-subtle">
          Loading lifecycle…
        </Text>
      </Container>
    )
  }

  if (error !== null || lifecycle === undefined) {
    return (
      <Container className="p-6">
        <Heading level="h2">Order lifecycle</Heading>
        <Text size="small" className="text-ui-fg-subtle mt-2">
          {/*
            Honest about which of the two this is. An order with no lifecycle row
            was not created through the checkout path — that is a fact worth
            knowing, and it is not the same as the API being down.
          */}
          No §43.3 lifecycle record for this order, or it could not be read. Orders acquire one at
          checkout; one that lacks it was not created through the checkout path.
        </Text>
      </Container>
    )
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <div className="flex items-center gap-3">
          <Heading level="h2">Order lifecycle</Heading>
          <Badge size="small">{stateLabel(lifecycle.lifecycle_state)}</Badge>
          <Text size="small" className="text-ui-fg-subtle">
            for {formatHours(hoursSince(lifecycle.state_entered_at))}
          </Text>
        </div>

        <div className="flex items-center gap-2">
          {lifecycle.has_personalised_line && (
            <Badge color="purple" size="2xsmall">
              personalised · round {lifecycle.proof_rounds_used} of 3
            </Badge>
          )}
          {lifecycle.promised_dispatch_date !== null && (
            <Badge color="blue" size="2xsmall">
              promised {lifecycle.promised_dispatch_date}
            </Badge>
          )}
          <a
            href={`/admin/orders/${orderId}/packing-slip`}
            target="_blank"
            rel="noreferrer"
            className="text-ui-fg-interactive txt-small"
          >
            Packing slip
          </a>
        </div>
      </div>

      {/* ── The actions. Events, never states. ─────────────────────────────── */}

      <div className="px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">
          A reason code is what makes an exception appear in the data (§43.3). Optional for routine
          movements; write one whenever the answer to "why did this happen" would not be obvious in a
          month.
        </Text>

        <Input
          className="mt-2"
          placeholder="Reason (optional)"
          value={reason}
          onChange={(changed) => setReason(changed.target.value)}
          aria-label="Reason for this transition"
        />

        <div className="mt-3 flex flex-wrap gap-2">
          {lifecycle.available_events.length === 0 ? (
            <Text size="small" className="text-ui-fg-subtle">
              No transition is available to you from {stateLabel(lifecycle.lifecycle_state)}.
            </Text>
          ) : (
            lifecycle.available_events.map((event) => (
              <Button
                key={event}
                size="small"
                variant="secondary"
                isLoading={transition.isPending && transition.variables === event}
                disabled={transition.isPending}
                onClick={() => transition.mutate(event)}
              >
                {eventLabel(event)}
              </Button>
            ))
          )}
        </div>
      </div>

      {/* ── Why the other buttons are not there ────────────────────────────── */}

      {lifecycle.refused_events.length > 0 && (
        <div className="px-6 py-4">
          <Text size="small" weight="plus">
            Not available from here
          </Text>
          <div className="mt-2 flex flex-wrap gap-2">
            {lifecycle.refused_events.map((refused) => (
              <Tooltip key={refused.event} content={refused.reason}>
                <Badge color="grey" size="2xsmall">
                  {eventLabel(refused.event)} · {refused.code.replace(/_/g, ' ')}
                </Badge>
              </Tooltip>
            ))}
          </div>
        </div>
      )}

      {/* ── History, for the roles §8 lets read it ─────────────────────────── */}

      <div className="px-6 py-4">
        <Text size="small" weight="plus">
          History
        </Text>

        {!lifecycle.history_readable ? (
          /*
            "You may not read this" and "there is nothing" are different facts.
            Rendering both as an empty panel would tell a reader that an
            append-only log which records every transition has recorded none.
          */
          <Text size="small" className="text-ui-fg-subtle mt-1">
            The audit log is readable by `owner` and `manager` (§8). Your role does not include it.
          </Text>
        ) : (lifecycle.history ?? []).length === 0 ? (
          <Text size="small" className="text-ui-fg-subtle mt-1">
            No recorded changes yet.
          </Text>
        ) : (
          <ul className="mt-2 flex flex-col gap-1">
            {(lifecycle.history ?? []).map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-2">
                <Text size="small" className="text-ui-fg-subtle">
                  {new Date(row.occurred_at).toLocaleString()}
                </Text>
                <Badge size="2xsmall">{row.actor_role}</Badge>
                <Text size="small">{row.action.replace(/_/g, ' ')}</Text>
                <Text size="small" className="text-ui-fg-subtle">
                  {String(row.before?.['lifecycle_state'] ?? '—')} →{' '}
                  {String(row.after?.['lifecycle_state'] ?? '—')}
                </Text>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Container>
  )
}
export default OrderLifecycleWidget

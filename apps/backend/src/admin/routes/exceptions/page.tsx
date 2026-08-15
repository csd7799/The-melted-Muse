import { defineRouteConfig } from '@medusajs/admin-sdk'
import { ExclamationCircle } from '@medusajs/icons'
import { Badge, Text } from '@medusajs/ui'
import { useQuery } from '@tanstack/react-query'

import { Screen } from '../../components/screen'
import { adminGet } from '../../lib/sdk'
import { eventLabel, formatHours, severityColour, stateLabel } from '../../lib/present'

/**
 * The exception queue — §36.1, roadmap **E8**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THERE IS NO "DISMISS" BUTTON, AND THAT IS DELIBERATE
 *
 * An exception here is **derived**, not stored: it is a fact about elapsed time
 * against an obligation, recomputed every time this page loads. So there is
 * nothing to acknowledge and nothing to clear — the row disappears when the
 * underlying fact changes, which happens through a transition like any other
 * movement.
 *
 * The obvious alternative, a "mark as handled" flag, is wrong twice: it needs
 * something to clear it, and an order that somebody else fixed still reads as
 * handled while a *fresh* problem on the same order does not show at all.
 *
 * §43.3: "If an exception is genuinely needed, it is a transition with a reason
 * code, so it appears in the data."
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const config = defineRouteConfig({
  label: 'Exceptions',
  icon: ExclamationCircle,
})

interface ExceptionRow {
  code: string
  severity: string
  hours_in_state: number
  allowed_hours: number | null
  summary: string
}

interface ExceptionEntry {
  order_id: string
  display_id: string
  lifecycle_state: string
  severity: string
  state_entered_at: string
  promised_dispatch_date: string | null
  exceptions: ExceptionRow[]
  available_events: string[]
}

interface ExceptionsResponse {
  entries: ExceptionEntry[]
  summary: { critical: number; high: number; normal: number; total: number }
  count: number
  generated_at: string
  production_scoped: boolean
  truncated: boolean
  orders_scanned: number
}

const ExceptionsPage = () => {
  const { data, isLoading, error } = useQuery({
    queryKey: ['tmm', 'exceptions'],
    queryFn: () => adminGet<ExceptionsResponse>('/admin/exceptions'),
    refetchInterval: 60_000,
  })

  return (
    <Screen
      title="Exceptions"
      description="Orders that will not progress without a person. Derived on every load — there is nothing to dismiss, and a row leaves when the order moves."
      isLoading={isLoading}
      error={error}
      isEmpty={data !== undefined && data.entries.length === 0}
      emptyMessage="Nothing is stuck. Every order is inside its allowance."
      actions={
        data !== undefined && data.summary.total > 0 ? (
          <div className="flex gap-2">
            {data.summary.critical > 0 && (
              <Badge color="red" size="small">
                {data.summary.critical} critical
              </Badge>
            )}
            {data.summary.high > 0 && (
              <Badge color="orange" size="small">
                {data.summary.high} high
              </Badge>
            )}
            {data.summary.normal > 0 && (
              <Badge color="grey" size="small">
                {data.summary.normal} normal
              </Badge>
            )}
          </div>
        ) : undefined
      }
    >
      {data?.production_scoped === true && (
        <Text size="small" className="text-ui-fg-subtle mb-3">
          Showing production-relevant orders only — that is what your role sees (§8).
        </Text>
      )}

      <div className="flex flex-col gap-3">
        {(data?.entries ?? []).map((entry) => (
          <div key={entry.order_id} className="border-ui-border-base rounded-lg border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge color={severityColour(entry.severity)} size="small">
                {entry.severity}
              </Badge>
              <a href={`/app/orders/${entry.order_id}`} className="text-ui-fg-interactive">
                {entry.display_id}
              </a>
              <Badge size="2xsmall">{stateLabel(entry.lifecycle_state)}</Badge>
              <Text size="small" className="text-ui-fg-subtle">
                {formatHours(
                  Math.max(0, Math.floor((Date.now() - Date.parse(entry.state_entered_at)) / 3_600_000)),
                )}{' '}
                in state
              </Text>
              {entry.promised_dispatch_date !== null && (
                <Text size="small" className="text-ui-fg-subtle">
                  promised {entry.promised_dispatch_date}
                </Text>
              )}
            </div>

            {/*
              Every applicable exception, not just the worst one. An order can be
              both past its promise and out of proof rounds, and those are two
              conversations with two different people — collapsing them to the
              higher severity loses the one that is actually actionable.
            */}
            <ul className="mt-3 flex flex-col gap-2">
              {entry.exceptions.map((exception) => (
                <li key={exception.code} className="flex items-start gap-2">
                  <Badge color={severityColour(exception.severity)} size="2xsmall">
                    {exception.code.replace(/_/g, ' ')}
                  </Badge>
                  <Text size="small">
                    {exception.summary}
                    {exception.allowed_hours !== null && (
                      <span className="text-ui-fg-subtle">
                        {' '}
                        (allowance {formatHours(exception.allowed_hours)})
                      </span>
                    )}
                  </Text>
                </li>
              ))}
            </ul>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Text size="small" className="text-ui-fg-subtle">
                Resolves by:
              </Text>
              {entry.available_events.length === 0 ? (
                <Text size="small" className="text-ui-fg-subtle">
                  no transition available to your role — this one needs somebody else
                </Text>
              ) : (
                entry.available_events.map((event) => (
                  <Badge key={event} color="grey" size="2xsmall">
                    {eventLabel(event)}
                  </Badge>
                ))
              )}
            </div>
          </div>
        ))}
      </div>

      {data?.truncated === true && (
        <Text size="small" className="text-ui-fg-subtle mt-4">
          Classified over the {data.orders_scanned} most recently changed orders, not the whole book.
        </Text>
      )}
    </Screen>
  )
}
export default ExceptionsPage

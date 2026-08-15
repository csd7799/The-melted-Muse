import { defineRouteConfig } from '@medusajs/admin-sdk'
import { Photo } from '@medusajs/icons'
import { Badge, Table, Text } from '@medusajs/ui'
import { useQuery } from '@tanstack/react-query'

import { Screen } from '../../components/screen'
import { adminGet } from '../../lib/sdk'
import { formatHours, slaColour, stateLabel } from '../../lib/present'

/**
 * The proofing queue — §38.3, roadmap **E8** (the review actions themselves are
 * E5.5–E5.7).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE TWO HALVES OF THE LOOP ARE NEVER ADDED TOGETHER
 *
 * `awaiting_proof` is **our** backlog. `proof_sent` is the customer's. A single
 * "proofing: 40" figure tells the workshop it has forty items of work when
 * thirty-five of them are sitting in somebody else's inbox — and on the week
 * §38.3 warns about, that is the difference between a plan and a panic.
 *
 * So the summary counts them separately, the table is sorted with our side
 * first, and the two are visually distinct. `@tmm/operations` makes the same
 * split; this screen is only obliged not to undo it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * The ordering — closest promise first, not earliest arrival — is the server's,
 * and the `ranked on age` badge is how a row admits it had no promise to be
 * ranked against. A queue whose ordering cannot be explained is one people
 * override.
 */

export const config = defineRouteConfig({
  label: 'Proofing queue',
  icon: Photo,
})

interface ProofRow {
  order_id: string
  display_id: string
  lifecycle_state: string
  waiting_on: 'us' | 'customer'
  hours_waiting: number
  sla: string
  promised_dispatch_date: string | null
  ranked_on_age_only: boolean
  proof_rounds_used: number
  chase_attempts_made: number
  chases_due: number
}

interface ProofQueueResponse {
  rows: ProofRow[]
  summary: {
    awaiting_us: number
    awaiting_customer: number
    breached: number
    due_soon: number
    chases_overdue: number
    ranked_on_age_only: number
  }
  count: number
  generated_at: string
  truncated: boolean
  total_in_proofing_states: number
}

const ProofingPage = () => {
  const { data, isLoading, error } = useQuery({
    queryKey: ['tmm', 'proof-queue'],
    queryFn: () => adminGet<ProofQueueResponse>('/admin/proofs/queue'),
    refetchInterval: 60_000,
  })

  const summary = data?.summary

  return (
    <Screen
      title="Proofing queue"
      description="Ranked by the promise closest to breaking, not by arrival (§38.3). Our backlog first; proofs waiting on a customer are reminders, not tasks."
      isLoading={isLoading}
      error={error}
      isEmpty={data !== undefined && data.rows.length === 0}
      emptyMessage="No orders are in the proofing loop. Nothing is owed and nothing is waiting."
    >
      {summary !== undefined && (
        <div className="mb-4 flex flex-wrap gap-2">
          <Badge color={summary.awaiting_us > 0 ? 'orange' : 'green'} size="small">
            {summary.awaiting_us} to send
          </Badge>
          <Badge color="grey" size="small">
            {summary.awaiting_customer} awaiting customer
          </Badge>
          {summary.breached > 0 && (
            <Badge color="red" size="small">
              {summary.breached} past SLA
            </Badge>
          )}
          {summary.due_soon > 0 && (
            <Badge color="orange" size="small">
              {summary.due_soon} due soon
            </Badge>
          )}
          {summary.chases_overdue > 0 && (
            <Badge color="orange" size="small">
              {summary.chases_overdue} chase overdue
            </Badge>
          )}
        </div>
      )}

      {summary !== undefined && summary.ranked_on_age_only > 0 && (
        <Text size="small" className="text-ui-fg-subtle mb-3">
          {/*
            Half a queue ranked by one rule and half by another is a queue whose
            ordering cannot be explained. Saying which rows fell back is what
            keeps it explainable.
          */}
          {summary.ranked_on_age_only} of these have no promised dispatch date, so they are ranked by
          age instead. They are marked below.
        </Text>
      )}

      <Table>
        <Table.Header>
          <Table.Row>
            <Table.HeaderCell>Order</Table.HeaderCell>
            <Table.HeaderCell>Waiting on</Table.HeaderCell>
            <Table.HeaderCell>Waiting</Table.HeaderCell>
            <Table.HeaderCell>Promised</Table.HeaderCell>
            <Table.HeaderCell>Round</Table.HeaderCell>
            <Table.HeaderCell>Chases</Table.HeaderCell>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {(data?.rows ?? []).map((row) => (
            <Table.Row key={row.order_id}>
              <Table.Cell>
                <a href={`/app/orders/${row.order_id}`} className="text-ui-fg-interactive">
                  {row.display_id}
                </a>
                <Text size="small" className="text-ui-fg-subtle">
                  {stateLabel(row.lifecycle_state)}
                </Text>
              </Table.Cell>

              <Table.Cell>
                <Badge color={row.waiting_on === 'us' ? 'orange' : 'grey'} size="2xsmall">
                  {row.waiting_on === 'us' ? 'us' : 'customer'}
                </Badge>
              </Table.Cell>

              <Table.Cell>
                <div className="flex items-center gap-2">
                  {formatHours(row.hours_waiting)}
                  {row.sla !== 'on_time' && (
                    <Badge color={slaColour(row.sla)} size="2xsmall">
                      {row.sla === 'breached' ? 'past SLA' : 'due soon'}
                    </Badge>
                  )}
                </div>
              </Table.Cell>

              <Table.Cell>
                {row.promised_dispatch_date ?? (
                  <Badge color="blue" size="2xsmall">
                    ranked on age
                  </Badge>
                )}
              </Table.Cell>

              <Table.Cell>
                {row.proof_rounds_used} of 3
                {row.proof_rounds_used >= 3 && (
                  <Badge color="red" size="2xsmall" className="ml-2">
                    call, not a fourth proof
                  </Badge>
                )}
              </Table.Cell>

              <Table.Cell>
                {row.waiting_on === 'customer' ? (
                  <div className="flex items-center gap-2">
                    {row.chase_attempts_made} sent
                    {row.chases_due > row.chase_attempts_made && (
                      <Badge color="orange" size="2xsmall">
                        {row.chases_due - row.chase_attempts_made} overdue
                      </Badge>
                    )}
                  </div>
                ) : (
                  <Text size="small" className="text-ui-fg-subtle">
                    —
                  </Text>
                )}
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>

      {data?.truncated === true && (
        <Text size="small" className="text-ui-fg-subtle mt-4">
          More than {data.rows.length} orders are in a proofing state; this ranking covers the ones
          read. It is not the whole queue.
        </Text>
      )}
    </Screen>
  )
}
export default ProofingPage

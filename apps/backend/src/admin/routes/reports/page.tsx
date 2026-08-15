import { defineRouteConfig } from '@medusajs/admin-sdk'
import { CurrencyDollar } from '@medusajs/icons'
import { Alert, Badge, Select, Table, Text } from '@medusajs/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Screen } from '../../components/screen'
import { adminGet } from '../../lib/sdk'
import { formatBasisPoints, formatMinor } from '../../lib/present'

/**
 * Reports — §34.3, roadmap **E8**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A RATE THAT COULD NOT BE COMPUTED IS A DASH, NEVER A ZERO
 *
 * `@tmm/operations` returns `null` basis points when a denominator was zero, and
 * this screen renders that as `—`. The distinction is the whole reason the type
 * carries a null: "repeat rate: 0%" is a business emergency and "no identified
 * customers in this window" is a Tuesday, and a tile that shows the second as
 * the first will be acted on.
 *
 * The repeat rate additionally publishes its **coverage**, because §18.2 keeps
 * guest checkout first-class: a rate computed over the identified minority while
 * presenting itself as the whole book is the most misleading number in this
 * epic, and the only defence is showing the denominator next to it.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const config = defineRouteConfig({
  label: 'Reports',
  icon: CurrencyDollar,
})

const REPORTS = [
  { value: 'bestsellers', label: 'Bestsellers' },
  { value: 'revenue-by-category', label: 'Revenue by category' },
  { value: 'repeat-rate', label: 'Repeat rate' },
  { value: 'abandoned-carts', label: 'Abandoned carts' },
  { value: 'personalisation-attach-rate', label: 'Personalisation attach rate' },
] as const

const WINDOWS = ['7', '30', '90', '365'] as const

/** Every report shares this envelope; the body differs per report. */
interface ReportResponse {
  report: string
  window_days: number
  since: string
  generated_at: string
  money_withheld: boolean
  [key: string]: unknown
}

function asNumber(value: unknown): number {
  return typeof value === 'number' ? value : 0
}

function asBasisPoints(value: unknown): number | null {
  return typeof value === 'number' ? value : null
}

const ReportsPage = () => {
  const [report, setReport] = useState<string>('bestsellers')
  const [days, setDays] = useState<string>('30')

  const { data, isLoading, error } = useQuery({
    queryKey: ['tmm', 'reports', report, days],
    queryFn: () => adminGet<ReportResponse>(`/admin/reports/${report}?days=${days}`),
  })

  return (
    <Screen
      title="Reports"
      description="Computed on read from the same rows every other screen uses. Every window is explicit — a rate is only defined within the period it was measured over."
      isLoading={isLoading}
      error={error}
      actions={
        <>
          <Select value={report} onValueChange={setReport}>
            <Select.Trigger className="w-64">
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              {REPORTS.map((entry) => (
                <Select.Item key={entry.value} value={entry.value}>
                  {entry.label}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>

          <Select value={days} onValueChange={setDays}>
            <Select.Trigger className="w-36">
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              {WINDOWS.map((window) => (
                <Select.Item key={window} value={window}>
                  Last {window} days
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
        </>
      }
    >
      {data?.money_withheld === true && (
        <Alert variant="info" className="mb-4">
          Revenue columns are withheld: §8 grants money to `owner` and `manager`. The counts below are
          complete; only the amounts are missing.
        </Alert>
      )}

      {data !== undefined && <ReportBody data={data} />}

      {data !== undefined && (
        <Text size="small" className="text-ui-fg-subtle mt-4">
          {data.window_days} days from {new Date(data.since).toLocaleDateString()}. A rate is defined
          within this window — a customer who bought before it is not counted as a repeat.
        </Text>
      )}
    </Screen>
  )
}
export default ReportsPage

function ReportBody({ data }: { data: ReportResponse }) {
  if (data.report === 'bestsellers' || data.report === 'revenue-by-category') {
    const rows = Array.isArray(data['rows']) ? (data['rows'] as Record<string, unknown>[]) : []

    if (rows.length === 0) {
      return (
        <Text size="small" className="text-ui-fg-subtle">
          Nothing sold in this window.
        </Text>
      )
    }

    return (
      <Table>
        <Table.Header>
          <Table.Row>
            <Table.HeaderCell>
              {data.report === 'bestsellers' ? 'Product' : 'Category'}
            </Table.HeaderCell>
            <Table.HeaderCell>Units</Table.HeaderCell>
            {data.report === 'bestsellers' && <Table.HeaderCell>Personalised</Table.HeaderCell>}
            {data.report === 'revenue-by-category' && <Table.HeaderCell>Orders</Table.HeaderCell>}
            {data.money_withheld !== true && <Table.HeaderCell>Revenue</Table.HeaderCell>}
            {data.report === 'revenue-by-category' && <Table.HeaderCell>Share</Table.HeaderCell>}
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {rows.map((row, index) => (
            <Table.Row key={String(row['product_id'] ?? row['category_id'] ?? index)}>
              <Table.Cell>{String(row['product_title'] ?? row['category_title'] ?? '—')}</Table.Cell>
              <Table.Cell>{asNumber(row['units_sold'])}</Table.Cell>
              {data.report === 'bestsellers' && (
                <Table.Cell>{asNumber(row['personalised_units'])}</Table.Cell>
              )}
              {data.report === 'revenue-by-category' && (
                <Table.Cell>{asNumber(row['order_count'])}</Table.Cell>
              )}
              {data.money_withheld !== true && (
                <Table.Cell>{formatMinor(asNumber(row['net_revenue_minor']))}</Table.Cell>
              )}
              {data.report === 'revenue-by-category' && (
                <Table.Cell>{formatBasisPoints(asBasisPoints(row['share_basis_points']))}</Table.Cell>
              )}
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
    )
  }

  if (data.report === 'repeat-rate') {
    return (
      <div className="flex flex-col gap-3">
        <Figure label="Repeat rate" value={formatBasisPoints(asBasisPoints(data['repeat_rate_basis_points']))} />
        <Text size="small">
          {asNumber(data['repeat_customers'])} of {asNumber(data['identified_customers'])} identified
          customers ordered more than once.
        </Text>

        {/*
          The number that keeps the one above honest. Guest checkout is
          first-class (§18.2), so a large guest share is expected — and a repeat
          rate presented without it describes a minority as if it were everyone.
        */}
        <Alert variant="warning">
          <Text weight="plus">
            This rate can only see {formatBasisPoints(asBasisPoints(data['coverage_basis_points']))} of
            the period.
          </Text>
          <Text size="small" className="mt-1">
            {asNumber(data['guest_orders'])} of {asNumber(data['total_orders'])} orders were guest
            checkouts and carry no customer identity, so they cannot be counted as a repeat either way.
          </Text>
        </Alert>
      </div>
    )
  }

  if (data.report === 'abandoned-carts') {
    return (
      <div className="flex flex-col gap-3">
        <Figure
          label="Abandonment rate"
          value={formatBasisPoints(asBasisPoints(data['abandonment_rate_basis_points']))}
        />
        <Text size="small">
          {asNumber(data['abandoned_carts'])} of {asNumber(data['carts_with_lines'])} carts with items
          were untouched for {asNumber(data['idle_hours'])} hours or more.
        </Text>
        <Text size="small">
          {asNumber(data['abandoned_with_personalisation'])} of them carried a design — the customer had
          already done the work of personalising.
        </Text>
        {data.money_withheld !== true && (
          <Text size="small">
            Value sitting in them: {formatMinor(asNumber(data['abandoned_value_minor']))}.
          </Text>
        )}
      </div>
    )
  }

  /* personalisation-attach-rate */
  return (
    <div className="flex flex-col gap-4">
      {/*
        Three numbers because they answer three questions and diverge sharply:
        how many customers wanted it, how much of the workshop's load it is, and
        what it is worth. §41.1 calls the studio the likeliest source of overrun
        in the project — the case for that spend is the third, and the capacity
        planning it implies is the second.
      */}
      <Figure
        label="Of orders"
        value={formatBasisPoints(asBasisPoints(data['order_attach_rate_basis_points']))}
        detail={`${String(asNumber(data['orders_with_personalisation']))} of ${String(asNumber(data['total_orders']))} orders`}
      />
      <Figure
        label="Of units"
        value={formatBasisPoints(asBasisPoints(data['unit_attach_rate_basis_points']))}
        detail={`${String(asNumber(data['personalised_units']))} of ${String(asNumber(data['total_units']))} units — this is the workshop's load`}
      />
      {data.money_withheld !== true && (
        <Figure
          label="Of revenue"
          value={formatBasisPoints(asBasisPoints(data['revenue_attach_rate_basis_points']))}
          detail={`${formatMinor(asNumber(data['personalised_revenue_minor']))} of ${formatMinor(asNumber(data['total_revenue_minor']))}`}
        />
      )}
    </div>
  )
}

function Figure({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div>
      <Text size="small" className="text-ui-fg-subtle">
        {label}
      </Text>
      <div className="flex items-baseline gap-2">
        <Text size="xlarge" weight="plus">
          {value}
        </Text>
        {value === '—' && (
          <Badge color="grey" size="2xsmall">
            not computable in this window
          </Badge>
        )}
      </div>
      {detail !== undefined && (
        <Text size="small" className="text-ui-fg-subtle">
          {detail}
        </Text>
      )}
    </div>
  )
}

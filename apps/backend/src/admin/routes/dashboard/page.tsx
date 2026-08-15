import { defineRouteConfig } from '@medusajs/admin-sdk'
import { ChartBar } from '@medusajs/icons'
import { Badge, Container, Text, Tooltip } from '@medusajs/ui'
import { useQuery } from '@tanstack/react-query'

import { Screen } from '../../components/screen'
import { adminGet } from '../../lib/sdk'
import { formatCount, formatMinor, toneColour } from '../../lib/present'

/**
 * The founder dashboard — §34.4, roadmap **E8**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §34.4: "NOBODY WATCHES A DASHBOARD AT 11PM"
 *
 * TECHNICAL_ARCHITECTURE.md §13 turns that into a rule: operational signals are
 * "alerting, not display". This screen honours it in the one way a screen can —
 * by saying which of its tiles have an alerting path behind them and which do
 * not.
 *
 * The little "alerts" mark on a tile is therefore not decoration. It is the
 * difference between a number that will find you and a number you have to come
 * looking for, and the tiles without it are the ones this screen is genuinely
 * the only copy of.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Nothing here decides anything: the tiles, their order, their tone and their
 * wording all arrive from `GET /admin/dashboard`, computed by
 * `@tmm/operations`. See `src/admin/lib/present.ts` for why that line is drawn
 * so hard.
 */

export const config = defineRouteConfig({
  label: 'Dashboard',
  icon: ChartBar,
})

interface Tile {
  id: string
  label: string
  value: number | null
  tone: string
  detail: string
  also_alerts: boolean
  href: string
}

interface DashboardResponse {
  generated_at: string
  needs_attention: boolean
  tiles: Tile[]
  truncated: boolean
  orders_scanned: number
}

/** The one tile whose value is money rather than a count. */
const MONEY_TILE = 'revenue_today'

const DashboardPage = () => {
  const { data, isLoading, error } = useQuery({
    queryKey: ['tmm', 'dashboard'],
    queryFn: () => adminGet<DashboardResponse>('/admin/dashboard'),
    // Sixty seconds. The numbers are derived on read rather than rolled up, so
    // refetching is cheap and staleness is the only way this screen can lie.
    refetchInterval: 60_000,
  })

  return (
    <Screen
      title="Today"
      description="What needs doing, what is late, and what is leaving. Recomputed on every load — there is no rollup to go stale."
      isLoading={isLoading}
      error={error}
      actions={
        data?.needs_attention === true ? (
          <Badge color="red" size="small">
            Needs attention
          </Badge>
        ) : undefined
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(data?.tiles ?? []).map((tile) => (
          <a key={tile.id} href={`/app${tile.href}`} className="block">
            <Container className="hover:bg-ui-bg-base-hover h-full p-4 transition-colors">
              <div className="flex items-start justify-between gap-2">
                <Text size="small" className="text-ui-fg-subtle">
                  {tile.label}
                </Text>

                {/*
                  §34.4's rule, made visible. A tile without this mark is one
                  nothing will tell you about — you have to open this page.
                */}
                <Tooltip
                  content={
                    tile.also_alerts
                      ? 'This signal also alerts (§31.3) — you will hear about it without opening this page.'
                      : 'Display only. Nothing alerts on this one; it is seen here or not at all.'
                  }
                >
                  <Badge color={tile.also_alerts ? 'grey' : 'blue'} size="2xsmall">
                    {tile.also_alerts ? 'alerts' : 'display only'}
                  </Badge>
                </Tooltip>
              </div>

              <div className="mt-2 flex items-baseline gap-2">
                <Text size="xlarge" weight="plus">
                  {tile.id === MONEY_TILE && tile.value !== null
                    ? formatMinor(tile.value)
                    : formatCount(tile.value)}
                </Text>
                {tile.tone !== 'ok' && (
                  <Badge color={toneColour(tile.tone)} size="2xsmall">
                    {tile.tone}
                  </Badge>
                )}
              </div>

              {tile.detail !== '' && (
                <Text size="small" className="text-ui-fg-subtle mt-1">
                  {tile.detail}
                </Text>
              )}
            </Container>
          </a>
        ))}
      </div>

      {data?.truncated === true && (
        <Text size="small" className="text-ui-fg-subtle mt-4">
          {/*
            The scan cap, said out loud. A silent cap on an operations screen
            reads as "that is all the work there is".
          */}
          These numbers were computed over the {data.orders_scanned} most recently changed orders, not
          the whole book — there are more.
        </Text>
      )}

      {data !== undefined && (
        <Text size="small" className="text-ui-fg-subtle mt-4">
          Generated {new Date(data.generated_at).toLocaleString()}.
        </Text>
      )}
    </Screen>
  )
}
export default DashboardPage

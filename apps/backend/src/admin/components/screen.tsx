import { Alert, Container, Heading, Text } from '@medusajs/ui'
import type { ReactNode } from 'react'

/**
 * The frame every E8 screen sits in — and, more usefully, the three states it
 * can be in besides "here is the data".
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A COMPONENT AND NOT A PATTERN EACH SCREEN REPEATS
 *
 * §33.2 asks that a failure state name the problem *and* the remedy. Five
 * screens each writing their own catch block produce five different wordings,
 * four of which say "Something went wrong" — and on an operations screen that is
 * worse than an unhandled error, because the person cannot tell whether the
 * queue is empty or broken.
 *
 * The distinction this file exists to preserve, and the one that matters most in
 * this epic: **an empty queue and a failed load must not look alike.** "Nothing
 * needs you" is the single most dangerous thing an operations screen can say
 * when it is wrong.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface ScreenProps {
  readonly title: string
  readonly description?: string
  /** Rendered to the right of the heading — filters, a refresh, a batch size. */
  readonly actions?: ReactNode
  readonly isLoading: boolean
  readonly error: unknown
  /** True when the request succeeded and returned nothing. */
  readonly isEmpty?: boolean
  /** What to say when there is genuinely nothing. Never "no results". */
  readonly emptyMessage?: string
  readonly children: ReactNode
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

export function Screen(props: ScreenProps) {
  return (
    <Container className="divide-y p-0">
      <div className="flex items-start justify-between gap-4 px-6 py-4">
        <div>
          <Heading level="h1">{props.title}</Heading>
          {props.description !== undefined && (
            <Text size="small" className="text-ui-fg-subtle mt-1">
              {props.description}
            </Text>
          )}
        </div>
        {props.actions !== undefined && <div className="flex items-center gap-2">{props.actions}</div>}
      </div>

      <div className="px-6 py-4">
        {props.isLoading && (
          <Text size="small" className="text-ui-fg-subtle">
            Loading…
          </Text>
        )}

        {!props.isLoading && props.error !== null && props.error !== undefined && (
          /*
           * The failed load. Deliberately loud, and deliberately NOT the empty
           * state: a screen that renders an error as "nothing to do" is a screen
           * that tells the workshop it has no work on the day the API is down.
           */
          <Alert variant="error">
            <Text weight="plus">This screen could not be loaded, so it is not showing you your work.</Text>
            <Text size="small" className="mt-1">
              {messageOf(props.error)}
            </Text>
            <Text size="small" className="mt-2">
              Do not read this as an empty queue. Reload; if it persists, the API is the place to look.
            </Text>
          </Alert>
        )}

        {!props.isLoading &&
          (props.error === null || props.error === undefined) &&
          props.isEmpty === true && (
            <Text size="small" className="text-ui-fg-subtle">
              {props.emptyMessage ?? 'Nothing here.'}
            </Text>
          )}

        {!props.isLoading &&
          (props.error === null || props.error === undefined) &&
          props.isEmpty !== true &&
          props.children}
      </div>
    </Container>
  )
}

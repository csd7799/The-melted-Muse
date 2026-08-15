/**
 * `@tmm/messaging` — public surface.
 *
 * Roadmap **E11**, §23.1, §23.2, §30.3, and **D15**. Pure, zero dependencies, no
 * clock, no provider.
 *
 * The Resend adapter and the outbox dispatcher in `apps/backend` hold no policy.
 * They call `decideDispatch`, and send or record a suppression. That is the
 * §23.2 instruction taken literally — *"three policies enforced centrally, not
 * per flow"* — because a cap implemented in one sender and forgotten in another
 * is not a cap.
 */

export {
  CHANNEL_REGISTRY,
  assertChannelEnabled,
  enabledChannels,
  guaranteedChannel,
  isChannelEnabled,
  type ChannelStatus,
} from './channels.ts'

export {
  consentAt,
  currentConsents,
  isWithdrawable,
  recordConsentChange,
  requiresOptIn,
  withdrawableTypes,
} from './consent.ts'

export {
  TEMPLATES,
  missingVariables,
  templateFor,
  templatesFor,
  type MessageTemplate,
} from './templates.ts'

export {
  CAP_MAX_MESSAGES,
  CAP_WINDOW_DAYS,
  DUPLICATE_WINDOW_HOURS,
  SUPPRESSION_REASONS,
  consentTypeFor,
  decideDispatch,
  type DispatchDecision,
  type DispatchRequest,
  type SuppressionReason,
} from './dispatch.ts'

export {
  CHANNELS,
  CONSENT_TYPES,
  DELIVERY_STATES,
  MESSAGE_CLASSES,
  MESSAGE_EVENTS,
  MessagingPolicyError,
  type Channel,
  type ConsentRecord,
  type ConsentType,
  type DeliveryState,
  type MessageClass,
  type MessageEvent,
  type NotificationLogEntry,
} from './types.ts'

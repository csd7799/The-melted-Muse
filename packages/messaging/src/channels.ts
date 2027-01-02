/**
 * The channel registry — **D15's "a row rather than a branch"**, implemented
 * literally.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A DISABLED CHANNEL IS BETTER THAN AN ABSENT ONE
 *
 * D15 defers WhatsApp and says the expensive mistake would be *"letting the
 * notification layer harden around a single channel in the meantime"*. There are
 * two ways to write a one-channel system:
 *
 *   - delete the concept — every function takes no channel, the log has no
 *     channel column, the templates have no channel key. Reinstating WhatsApp is
 *     then a rewrite, and D15's whole point was to keep it an adapter.
 *   - keep the concept and turn one row off. Every signature carries the
 *     dimension, the log records it, and the day the BSP approves, the change is
 *     `enabled: true` plus an adapter.
 *
 * This is the second. `CHANNEL_REGISTRY` is where the deferral lives, with the
 * ruling that caused it and the condition that reverses it — so the next reader
 * finds a decision rather than an absence.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { CHANNELS, MessagingPolicyError, type Channel } from './types.ts'

export type ChannelStatus = {
  readonly channel: Channel
  readonly enabled: boolean
  /**
   * §23.1's distinction. Email is *guaranteed*; WhatsApp was always *additive*,
   * which is precisely why D15 could remove it without removing a mechanism.
   */
  readonly guaranteed: boolean
  /** Why it is off, and what turns it on. Empty for an enabled channel. */
  readonly deferral: string | null
}

export const CHANNEL_REGISTRY: Readonly<Record<Channel, ChannelStatus>> = Object.freeze({
  [CHANNELS.EMAIL]: Object.freeze({
    channel: CHANNELS.EMAIL,
    enabled: true,
    guaranteed: true,
    deferral: null,
  }),
  [CHANNELS.WHATSAPP]: Object.freeze({
    channel: CHANNELS.WHATSAPP,
    enabled: false,
    guaranteed: false,
    deferral:
      'Deferred out of Phase 1 by DECISIONS.md D15 (owner instruction, 2026-08-07). No BSP ' +
      'submission, no WhatsApp Business Account, and no launch flow depends on a WhatsApp send. ' +
      'Reversal is `enabled: true` plus an adapter behind the existing outbox, and the nine ' +
      'drafts in docs/archive/whatsapp-templates.md are kept current for exactly that. The lead time is ' +
      'the BSP’s, not ours: submit before S5 if it is wanted for launch. ' +
      'Click-to-chat is unaffected — a wa.me link is a phone number on a page, not a template.',
  }),
})

/** Channels that may actually be dispatched to today. */
export function enabledChannels(): readonly Channel[] {
  return Object.values(CHANNEL_REGISTRY)
    .filter((status) => status.enabled)
    .map((status) => status.channel)
}

/**
 * The channel that must not be allowed to fail.
 *
 * Exactly one, and a test asserts it stays exactly one: §23.1's guarantee is
 * meaningless if two channels are both "guaranteed" and each assumes the other
 * will cover it. R14 in the roadmap is this risk written down — with WhatsApp
 * gone, a spam-foldered proof email is a silent failure that ends in a C1
 * cancel-and-refund.
 */
export function guaranteedChannel(): Channel {
  const guaranteed = Object.values(CHANNEL_REGISTRY).filter(
    (status) => status.enabled && status.guaranteed,
  )

  if (guaranteed.length !== 1) {
    throw new MessagingPolicyError(
      `Exactly one enabled channel must be guaranteed; found ${String(guaranteed.length)}. ` +
        '§23.1 names email the guaranteed channel and everything else additive. Two guaranteed ' +
        'channels means each flow can assume the other will cover it, and neither does.',
    )
  }

  return guaranteed[0]?.channel as Channel
}

export function isChannelEnabled(channel: Channel): boolean {
  return CHANNEL_REGISTRY[channel].enabled
}

/**
 * Refuse a send on a disabled channel, with the ruling that disabled it.
 *
 * The error text matters more than usual here. Somebody will wire a WhatsApp
 * send in six months and hit this; the message needs to tell them it was a
 * decision, where the decision is recorded, and what reversing it costs — not
 * "channel not supported".
 */
export function assertChannelEnabled(channel: Channel): void {
  const status = CHANNEL_REGISTRY[channel]
  if (status.enabled) return

  throw new MessagingPolicyError(
    `The \`${channel}\` channel is disabled. ${status.deferral ?? ''}`,
  )
}

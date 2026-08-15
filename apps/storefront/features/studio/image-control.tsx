'use client';

import { useId, useRef, useState } from 'react';

import { buttonClasses } from '@tmm/ui/button';
import { formatMoney } from '@tmm/ui/money';
import { ACCEPTED_MIME_TYPES, type ConstraintViolation, type ImageArea, type ImageValue } from '@tmm/personalisation-core';

import type { Currency } from '@tmm/ui/money';
import { uploadForArea, UploadTransportError, type UploadProgress } from '@/lib/studio/upload-client.ts';

/**
 * One image area — the file picker and §14.4's eight steps, made visible.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A REAL `<input type="file">`, WITH A REAL LABEL
 *
 * Not a styled div with a drop handler. §33.2 requires every action to be
 * available through form controls, and the file input is the one control on this
 * page a customer might reach with an assistive technology that does nothing
 * else — a switch device, a voice command, the keyboard alone. It is also the
 * only way the operating system's own photo picker appears on a phone, which is
 * where §19 says this interaction happens.
 *
 * The input is visually hidden and the label is styled as the button, so the
 * appearance is ours and the behaviour is the platform's. Drag-and-drop is
 * absent rather than added on top: on a phone it is meaningless, and on a
 * desktop it is a second path that would need its own error handling for the
 * same eight steps.
 *
 * THE PROGRESS BAR IS DETERMINATE, AND THAT IS THE POINT
 *
 * §14.4's pipeline is eight steps and can take real seconds — a ClamAV round
 * trip, a moderation call. A spinner says "something is happening" and answers
 * none of the questions a customer on a slow connection is actually asking. A
 * bar over eight known steps says how far, and the step name says what.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * EVERY FAILURE STATES THE PROBLEM AND THE REMEDY (§33.2), AND THE TWO KINDS OF
 * FAILURE ARE NOT SHOWN IN THE SAME VOICE. A refusal is a fact about their file
 * and carries something they can do. A transport error is ours, and carries an
 * apology and a retry — telling somebody their photograph is unsuitable because
 * our storage returned a 503 is both wrong and unfixable from their side.
 */

export interface ImageControlProps {
  readonly area: ImageArea;
  readonly value: ImageValue | undefined;
  readonly violations: readonly ConstraintViolation[];
  readonly currency: Currency;
  readonly onUploaded: (value: ImageValue, objectUrl: string) => void;
  readonly onOutcome: (outcome: { readonly result: string; readonly durationMs: number }) => void;
}

type Phase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'working'; readonly progress: UploadProgress }
  | { readonly kind: 'refused'; readonly problem: string; readonly remedy: string }
  | { readonly kind: 'ours'; readonly message: string };

export function ImageControl({
  area,
  value,
  violations,
  currency,
  onUploaded,
  onOutcome,
}: ImageControlProps) {
  const inputId = useId();
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const startedAt = useRef<number>(0);

  const violation = violations[0];

  async function handleFile(file: File): Promise<void> {
    startedAt.current = Date.now();
    setPhase({
      kind: 'working',
      progress: {
        assetId: '',
        state: 'processing',
        stepsCompleted: 0,
        stepsTotal: 8,
        problem: null,
        remedy: null,
        widthPx: null,
        heightPx: null,
      },
    });

    try {
      const outcome = await uploadForArea({
        file,
        onProgress: (progress) => {
          setPhase({ kind: 'working', progress });
        },
      });

      if (outcome.kind === 'refused') {
        setPhase({
          kind: 'refused',
          problem: outcome.refusal.problem,
          remedy: outcome.refusal.remedy,
        });
        onOutcome({ result: outcome.refusal.code, durationMs: Date.now() - startedAt.current });
        return;
      }

      const { progress, objectUrl } = outcome;

      if (progress.state === 'blocked') {
        setPhase({
          kind: 'refused',
          problem: progress.problem ?? 'We could not use this photograph.',
          remedy: progress.remedy ?? 'Please try a different one.',
        });
        onOutcome({ result: 'blocked', durationMs: Date.now() - startedAt.current });
        return;
      }

      setPhase({ kind: 'idle' });
      onOutcome({
        result: progress.state,
        durationMs: Date.now() - startedAt.current,
      });

      /*
       * The value handed up carries what the SERVER measured, never what the
       * browser could have read from the file.
       *
       * `widthPx`/`heightPx` decide `resolution_too_low`, and §27.2's rule is
       * that the server owns every number that decides an outcome. The browser
       * has the file and could measure it in a line; doing so would put an
       * attacker-controlled number into the check that says whether a photograph
       * can be printed.
       *
       * `scanStatus`/`moderationStatus` are set to what `state: 'ready'` means
       * and nothing more — the API deliberately does not return the moderation
       * status (a `flagged` shown to a customer is an accusation on a
       * classifier's guess), and the server reads the real values from
       * `design_asset` on every validate anyway.
       */
      onUploaded(
        {
          type: 'image',
          assetId: progress.assetId,
          widthPx: progress.widthPx ?? 0,
          heightPx: progress.heightPx ?? 0,
          byteSize: file.size,
          scanStatus: 'clean',
          moderationStatus: 'passed',
        },
        objectUrl,
      );
    } catch (error) {
      const message =
        error instanceof UploadTransportError
          ? error.message
          : 'Something went wrong on our side while saving your photograph.';
      setPhase({ kind: 'ours', message });
      onOutcome({ result: 'transport_error', durationMs: Date.now() - startedAt.current });
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-body text-body-md text-text-body">{area.name}</span>
        {area.priceDeltaMinor > 0 ? (
          <span className="font-body text-body-sm text-text-muted">
            + {formatMoney(area.priceDeltaMinor, currency)}
          </span>
        ) : null}
      </div>

      <p className="font-body text-body-sm text-text-muted" id={`${inputId}-help`}>
        {/*
          The resolution floor stated as a requirement the customer can check,
          before they choose — not as an error afterwards. §14.4 step 5 derives
          it from the print size and the DPI, so it is a real number rather than
          a round one.
        */}
        A photograph at least {area.minResolutionPx.width} × {area.minResolutionPx.height} pixels.
        Most phone photos are well above this. Send the original rather than a copy shared
        through a chat app — those are shrunk on the way.
      </p>

      <label
        htmlFor={inputId}
        className={buttonClasses('secondary', 'md', 'self-start cursor-pointer')}
      >
        {value === undefined ? 'Choose a photograph' : 'Choose a different photograph'}
      </label>

      <input
        id={inputId}
        type="file"
        // The allow-list, from the domain. The picker filters on it, and §14.4
        // step 2 re-decides from the bytes — this only spares the customer from
        // choosing something that was never going to work.
        accept={ACCEPTED_MIME_TYPES.join(',')}
        aria-describedby={`${inputId}-help`}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file !== undefined) void handleFile(file);
        }}
      />

      {phase.kind === 'working' ? (
        <div
          role="status"
          // Polite, so it does not interrupt a customer who has moved on to
          // typing the name below while the upload runs.
          aria-live="polite"
          className="flex flex-col gap-1"
        >
          <progress
            className="w-full"
            value={phase.progress.stepsCompleted}
            max={phase.progress.stepsTotal}
          />
          <span className="font-body text-body-sm text-text-muted">
            Checking your photograph — step {phase.progress.stepsCompleted} of{' '}
            {phase.progress.stepsTotal}. You can carry on filling in the rest.
          </span>
        </div>
      ) : null}

      {phase.kind === 'refused' ? (
        <p role="alert" className="font-body text-body-sm text-text-body">
          <strong>{phase.problem}</strong> {phase.remedy}
        </p>
      ) : null}

      {phase.kind === 'ours' ? (
        <p role="alert" className="font-body text-body-sm text-text-body">
          <strong>{phase.message}</strong> Nothing is wrong with your photograph — please try
          again, and tell us if it keeps happening.
        </p>
      ) : null}

      {phase.kind === 'idle' && value !== undefined ? (
        <p className="font-body text-body-sm text-text-muted">
          Photograph added — {value.widthPx} × {value.heightPx} pixels.
        </p>
      ) : null}

      {violation !== undefined ? (
        <p role="alert" className="font-body text-body-sm text-text-body">
          <strong>{violation.problem}</strong> {violation.remedy}
        </p>
      ) : null}
    </div>
  );
}

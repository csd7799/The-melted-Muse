import { useState } from 'react';

import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from './button.tsx';
import { Toast, ToastProvider, type ToastTone } from './toast.tsx';

/**
 * §5.4: "Added to cart, saved, error. Announced politely to assistive
 * technology."
 *
 * All three below. Note the deliberate departure: an ERROR is announced
 * assertively, not politely. "Payment failed" announced politely can sit unread
 * while the customer waits for a confirmation that is never coming.
 *
 * Each tone also carries its meaning as a word in the accessible name — "Error:
 * Payment failed" — so nothing depends on the border colour (§5.5).
 */
const meta = {
  title: '§5.4/Toast',
  component: Toast,
  /* Each story mounts its own controlled `Demo`; these satisfy the required
     props at the meta level. */
  args: { open: false, onOpenChange: () => undefined, title: 'Notice' },
} satisfies Meta<typeof Toast>;

export default meta;

type Story = StoryObj<typeof meta>;

function Demo({
  tone,
  title,
  description,
  action,
}: {
  readonly tone: ToastTone;
  readonly title: string;
  readonly description?: string;
  readonly action?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <ToastProvider>
      <Button
        onClick={() => {
          /* Re-raise so the story can be triggered repeatedly. */
          setOpen(false);
          window.setTimeout(() => setOpen(true), 0);
        }}
      >
        Raise toast
      </Button>
      <Toast
        open={open}
        onOpenChange={setOpen}
        tone={tone}
        title={title}
        {...(description === undefined ? {} : { description })}
        {...(action === undefined ? {} : { action })}
      />
    </ToastProvider>
  );
}

export const AddedToCart: Story = {
  render: () => (
    <Demo
      tone="success"
      title="Added to cart"
      description="Sandalwood & Amber, quantity 1"
      action={<Button variant="text">View cart</Button>}
    />
  ),
};

export const Saved: Story = {
  render: () => <Demo tone="info" title="Saved to your wishlist" />,
};

/**
 * Errors do not auto-dismiss. A timeout here would be a guess at how long bad
 * news takes to read, and the customer may be looking at their phone rather than
 * the screen when it arrives.
 */
export const Error: Story = {
  render: () => (
    <Demo
      tone="error"
      title="Payment failed"
      description="Your card was declined. No money has left your account."
    />
  ),
};

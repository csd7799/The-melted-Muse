import { useState } from 'react';

import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from './button.tsx';
import { Modal } from './modal.tsx';

/**
 * §5.4: "Cart drawer, size guide, image lightbox, quick view. Focus trapped,
 * closes on Escape."
 *
 * Both clauses are behaviours, not appearances, so review them by using the
 * thing: open a story, press Tab repeatedly and confirm focus never escapes to
 * the page behind, then press Escape and confirm focus returns to the button
 * that opened it. §33 puts the cart drawer on the purchase path — a dialog that
 * loses focus fails silently, for the customers least able to recover from it.
 */
const meta = {
  title: '§5.4/Modal & drawer',
  component: Modal,
  /* Each story mounts its own controlled `Demo`; these satisfy the required
     props at the meta level. */
  args: {
    open: false,
    onOpenChange: () => undefined,
    title: 'Dialog',
    children: null,
  },
} satisfies Meta<typeof Modal>;

export default meta;

type Story = StoryObj<typeof meta>;

function Demo({
  presentation,
  title,
  description,
  titleVisible = true,
  children,
}: {
  readonly presentation: 'centre' | 'drawer';
  readonly title: string;
  readonly description?: string;
  readonly titleVisible?: boolean;
  readonly children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button onClick={() => setOpen(true)}>Open {presentation}</Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        presentation={presentation}
        title={title}
        titleVisible={titleVisible}
        {...(description === undefined ? {} : { description })}
      >
        {children}
      </Modal>
    </>
  );
}

/** The cart drawer shape — full height on the trailing edge. */
export const CartDrawer: Story = {
  render: () => (
    <Demo presentation="drawer" title="Your cart" description="2 items">
      <p className="font-body text-body-md text-text-body">Cart contents go here.</p>
    </Demo>
  ),
};

export const SizeGuide: Story = {
  render: () => (
    <Demo presentation="centre" title="Size guide" description="Measurements in centimetres">
      <p className="font-body text-body-md text-text-body">A sizing table goes here.</p>
    </Demo>
  ),
};

/**
 * A lightbox draws no heading, but the dialog still HAS one — `titleVisible`
 * hides it visually while keeping the accessible name. A dialog without a name
 * is announced as "dialog" and nothing else.
 */
export const ImageLightbox: Story = {
  render: () => (
    <Demo presentation="centre" title="Sandalwood & Amber, full size" titleVisible={false}>
      <div className="aspect-gallery-primary w-full bg-border-subtle" />
    </Demo>
  ),
};

export const QuickView: Story = {
  render: () => (
    <Demo presentation="centre" title="Sandalwood & Amber" description="₹1,490">
      <p className="font-body text-body-md text-text-body">A condensed product view.</p>
    </Demo>
  ),
};

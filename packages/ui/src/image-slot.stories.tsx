import type { Meta, StoryObj } from '@storybook/react-vite';

import { ImageSlot } from './image-slot.tsx';

/**
 * §5.6: "Every image slot in every component has a fixed aspect ratio and a
 * defined role, so that swapping a photograph never changes a layout."
 *
 * The stories below are the two halves of that sentence. `FiveRatios` shows the
 * defined roles; `WrongRatioSource` and `Empty` show the swapping — the same
 * slot given a photograph of the wrong shape, and given none at all, occupying
 * exactly the same box in both cases.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * NO PHOTOGRAPH SHIPS IN THIS PACKAGE
 *
 * The placeholder below is a generated SVG, not a design asset: `packages/ui`
 * has no images and should acquire none, since every real photograph belongs to
 * the catalogue (§7.1) or the CMS. It draws its own dimensions across itself so
 * that a crop is visible as a crop — a plain grey rectangle would look identical
 * whether `object-cover` worked or not, which is the one thing these stories
 * need to show.
 *
 * Its colour is not a design decision and not a token: it is `currentColor`
 * inside a data URI, which resolves to the browser default and never reaches a
 * customer. §5.1 governs the design system, and this is a test fixture.
 * ─────────────────────────────────────────────────────────────────────────────
 */
const meta = {
  title: '§5.6/Image slot',
  component: ImageSlot,
  parameters: { layout: 'padded' },
  args: { ratio: 'productCard' },
} satisfies Meta<typeof ImageSlot>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A stand-in photograph of a stated shape.
 *
 * Deliberately NOT square: a placeholder that matches every slot proves nothing
 * about a slot's ability to hold one that does not.
 */
function placeholder(width: number, height: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="currentColor" opacity="0.12"/>
    <path d="M0 0 L${width} ${height} M${width} 0 L0 ${height}" stroke="currentColor" stroke-width="0.04" opacity="0.4"/>
    <text x="${width / 2}" y="${height / 2}" font-size="${Math.min(width, height) / 6}"
      text-anchor="middle" dominant-baseline="middle" fill="currentColor">${width}:${height}</text>
  </svg>`;

  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function Photo({ width, height }: { readonly width: number; readonly height: number }) {
  return <img src={placeholder(width, height)} alt="" />;
}

/** §5.6's five roles, each holding a source of its own correct shape. */
export const FiveRatios: Story = {
  render: () => (
    <div className="grid w-full max-w-4xl grid-cols-1 gap-6 sm:grid-cols-2">
      <figure className="flex flex-col gap-2">
        <ImageSlot ratio="productCard">
          <Photo width={4} height={5} />
        </ImageSlot>
        <figcaption className="font-body text-body-sm text-text-muted">
          productCard — 4:5
        </figcaption>
      </figure>

      <figure className="flex flex-col gap-2">
        <ImageSlot ratio="galleryPrimary">
          <Photo width={4} height={5} />
        </ImageSlot>
        <figcaption className="font-body text-body-sm text-text-muted">
          galleryPrimary — 4:5
        </figcaption>
      </figure>

      <figure className="flex flex-col gap-2">
        <ImageSlot ratio="gallerySecondary">
          <Photo width={1} height={1} />
        </ImageSlot>
        <figcaption className="font-body text-body-sm text-text-muted">
          gallerySecondary — 1:1
        </figcaption>
      </figure>

      <figure className="flex flex-col gap-2">
        <ImageSlot ratio="collectionBanner">
          <Photo width={16} height={9} />
        </ImageSlot>
        <figcaption className="font-body text-body-sm text-text-muted">
          collectionBanner — 16:9
        </figcaption>
      </figure>

      <figure className="flex flex-col gap-2 sm:col-span-2">
        <ImageSlot ratio="editorialHero">
          <Photo width={3} height={2} />
        </ImageSlot>
        <figcaption className="font-body text-body-sm text-text-muted">
          editorialHero — 3:2
        </figcaption>
      </figure>
    </div>
  ),
};

/**
 * The state §5.6 exists for.
 *
 * Three 4:5 slots holding sources of three different shapes. Every box is
 * identical; only the crop differs. This is the promise that "swapping a
 * photograph never changes a layout" — and without `object-cover` on the child,
 * the middle and right boxes would overflow or letterbox instead.
 */
export const WrongRatioSource: Story = {
  render: () => (
    <div className="grid w-full max-w-3xl grid-cols-3 gap-4">
      <ImageSlot ratio="productCard">
        <Photo width={4} height={5} />
      </ImageSlot>
      <ImageSlot ratio="productCard">
        <Photo width={16} height={9} />
      </ImageSlot>
      <ImageSlot ratio="productCard">
        <Photo width={1} height={2} />
      </ImageSlot>
    </div>
  ),
};

/**
 * No photograph at all — §5.6's fallback rule.
 *
 * "A product without a lifestyle shot must still render correctly rather than
 * collapsing the card." Risk R12 names photography as the most common cause of a
 * delayed launch, so this is not a rare state during the build: it is the normal
 * state of a catalogue that is still being shot.
 *
 * The middle card is the one to look at. Its box is exactly the height of its
 * neighbours', so the row does not reflow when its photograph finally arrives.
 */
export const Empty: Story = {
  render: () => (
    <div className="grid w-full max-w-3xl grid-cols-3 gap-4">
      <ImageSlot ratio="productCard">
        <Photo width={4} height={5} />
      </ImageSlot>
      <ImageSlot ratio="productCard" />
      <ImageSlot ratio="productCard">
        <Photo width={4} height={5} />
      </ImageSlot>
    </div>
  ),
};

/**
 * A fallback with something in it.
 *
 * The bare toned box is right for a grid, where a label on every un-photographed
 * product would be noise. A single hero with nothing in it is the case that
 * wants a message — so the choice is the caller's, not the component's.
 */
export const FallbackContent: Story = {
  render: () => (
    <div className="w-full max-w-2xl">
      <ImageSlot
        ratio="editorialHero"
        fallback={
          <div className="flex h-full w-full items-center justify-center">
            <span className="font-body text-body-sm text-text-muted">Photography to come</span>
          </div>
        }
      />
    </div>
  ),
};

/**
 * An overlay: a layer inside the same box, above the image.
 *
 * It sits outside the fill rule deliberately — it is not a photograph and must
 * not be stretched and cropped like one. A scrim, a badge, or the lifestyle shot
 * a product card reveals on hover all arrive this way.
 */
export const WithOverlay: Story = {
  render: () => (
    <div className="w-full max-w-2xl">
      <ImageSlot
        ratio="collectionBanner"
        overlay={
          <div className="flex h-full w-full items-end p-6">
            <span className="font-display text-heading-sm text-text-heading">
              Diwali collection
            </span>
          </div>
        }
      >
        <Photo width={16} height={9} />
      </ImageSlot>
    </div>
  ),
};

/**
 * Radius.
 *
 * `lg` is the default because `radius.lg` is documented as being for images. The
 * card's own slot uses `md`, and is right to — it sits inside a `rounded-md`
 * card, where a larger radius on the inner box would read as a mistake.
 */
export const Radius: Story = {
  render: () => (
    <div className="grid w-full max-w-3xl grid-cols-4 gap-4">
      <ImageSlot ratio="gallerySecondary" radius="none">
        <Photo width={1} height={1} />
      </ImageSlot>
      <ImageSlot ratio="gallerySecondary" radius="sm">
        <Photo width={1} height={1} />
      </ImageSlot>
      <ImageSlot ratio="gallerySecondary" radius="md">
        <Photo width={1} height={1} />
      </ImageSlot>
      <ImageSlot ratio="gallerySecondary" radius="lg">
        <Photo width={1} height={1} />
      </ImageSlot>
    </div>
  ),
};

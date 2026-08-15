import { ImageSlot } from '@tmm/ui/image-slot';

/**
 * A grid of ways in — occasions, moods, recipients, categories.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §11.2: "RECIPIENT AND OCCASION NAVIGATION BELONGS IN THE MAIN MENU. NOT BURIED
 * IN A FILTER."
 *
 * This is the component that makes that true on a page rather than in a menu.
 * §10.1a spends two of the homepage's eleven Phase 1 sections on exactly this
 * shape — "Shop by occasion" and "Shop by mood or scent" — and §9.2's gift hub
 * pages are the same grid at full size. One component, because a tile that
 * behaves differently on the homepage than on `/gifts` is a tile the customer
 * has to learn twice.
 *
 * EVERY TILE IS A LINK TO A REAL PAGE, NOT A FILTER
 *
 * The distinction §9.3 draws and §25.3 depends on: an occasion has a URL, a
 * title, a paragraph of original copy and accumulated authority. A facet has a
 * canonical tag pointing somewhere else. These tiles go to the first kind.
 *
 * NO IMAGE IS NOT A BROKEN TILE
 *
 * `ImageSlot` reserves the box at a fixed ratio (§5.6) and draws a toned
 * fallback when there is nothing in it, so a grid where photography has not
 * landed yet is a grid of readable labels rather than a column of collapsed
 * boxes — and the layout does not move when the photographs arrive (§29.1).
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface EntryTile {
  readonly label: string;
  readonly href: string;
  /** One short line. Optional — a tile with no copy is a tile, not a defect. */
  readonly caption?: string;
  readonly image?: React.ReactNode;
}

export interface EntryGridProps {
  readonly tiles: readonly EntryTile[];
  /** The accessible name for the list. Never omitted; see `ProductGrid`. */
  readonly label: string;
  readonly columns?: 3 | 4;
}

const TILE =
  'group flex flex-col gap-2 rounded-md ' +
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page';

export function EntryGrid({ tiles, label, columns = 4 }: EntryGridProps) {
  return (
    <ul
      aria-label={label}
      className={
        'grid grid-cols-2 gap-4 ' +
        (columns === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-3 lg:grid-cols-4')
      }
    >
      {tiles.map((tile) => (
        <li key={tile.href}>
          <a href={tile.href} className={TILE}>
            <ImageSlot ratio="productCard" radius="md">
              {tile.image}
            </ImageSlot>
            <span className="font-display text-heading-sm text-text-heading group-hover:underline group-hover:underline-offset-4">
              {tile.label}
            </span>
            {tile.caption === undefined ? null : (
              <span className="font-body text-body-sm text-text-muted">{tile.caption}</span>
            )}
          </a>
        </li>
      ))}
    </ul>
  );
}

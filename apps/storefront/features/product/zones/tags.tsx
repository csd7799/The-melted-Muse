import { Badge } from '@tmm/ui/badge';

import type { TagLink } from '@/lib/catalogue/product-view.ts';

import { ZoneSection } from './zone-section.tsx';

/**
 * Zone 8 — Mood and room tags (§12.1).
 *
 * "Relaxing, romantic, cosy, fresh — plus the rooms and seasons it suits.
 *  Tappable, leading to the matching collection (§11.2). Cheap to build, and it
 *  answers the 'how will this feel' question directly."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE TAGS ARE LINKS, WHICH IS THE ENTIRE VALUE OF THE ZONE
 *
 * §12.1 says tappable and §11.2 defines what they tap through to — the automatic
 * collections. Rendered as inert chips this zone becomes decoration: it still
 * answers "how will this feel", but it stops being the browse path that §17.2
 * wants for a visitor who likes the mood and not this particular candle.
 *
 * So each tag is an `<a>` wrapping a `Badge`, and the badge is presentational.
 * The alternative — a click handler pushing a route — loses new-tab, middle
 * click, and the crawler that §25.1 depends on for discovering collection pages.
 *
 * THE GROUPS ARE §21.2's, NOT THE ZONE TITLE'S
 *
 * §12.1 calls this row "Mood and room tags" and says "plus the rooms and seasons
 * it suits". §21.2's table defines the dimensions that actually exist —
 * **occasion, recipient, mood, attribute** — and `@tmm/catalogue` implements
 * them as a closed vocabulary. There is no room and no season, so a `Room` group
 * here would head a list that is empty for every product in the catalogue, and
 * its links would point at collections §11.2 cannot generate.
 *
 * Recipient is rendered although the zone title does not name it: it is the
 * dimension with the clearest intent in a gifting store ("for mother"), and
 * §11.2 builds a collection from it like any other.
 *
 * ATTRIBUTE IS RENDERED SEPARATELY, AND LAST
 *
 * `personalisable`, `bestseller`, `new` are editorial claims about the product
 * rather than answers to "how will this feel". Mixed into the same row they
 * dilute the mood tags, which are the ones §12.1 says answer that question
 * directly. They keep their own labelled group at the end.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface TagsProps {
  readonly mood: readonly TagLink[];
  readonly occasion: readonly TagLink[];
  readonly recipient: readonly TagLink[];
  readonly attribute: readonly TagLink[];
}

interface TagGroupProps {
  readonly label: string;
  readonly tags: readonly TagLink[];
}

function TagGroup({ label, tags }: TagGroupProps) {
  if (tags.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/*
        A real label rather than a visually-hidden one. "Relaxing" and "Bedroom"
        are indistinguishable as bare chips, and the grouping is what makes the
        row scannable instead of a bag of words.
      */}
      <span className="font-body text-body-sm text-text-muted">{label}</span>
      <ul className="flex flex-wrap gap-2">
        {tags.map((tag) => (
          <li key={tag.href}>
            <a
              href={tag.href}
              /* The 44px floor (C4) applies to a chip. It is a link on a phone,
                 not a label. */
              className="inline-flex min-h-[var(--tmm-target-recommended)] items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page"
            >
              <Badge tone="neutral">{tag.label}</Badge>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Tags({ mood, occasion, recipient, attribute }: TagsProps) {
  if ([mood, occasion, recipient, attribute].every((group) => group.length === 0)) {
    return null;
  }

  return (
    <ZoneSection id="mood-and-room-tags" heading="The mood it suits">
      <div className="flex flex-col gap-3">
        {/* Mood first — §12.1's "how will this feel" question. */}
        <TagGroup label="Mood" tags={mood} />
        <TagGroup label="Good for" tags={occasion} />
        <TagGroup label="Gift for" tags={recipient} />
        <TagGroup label="Also" tags={attribute} />
      </div>
    </ZoneSection>
  );
}

import { ImageResponse } from 'next/og';

import { brandColour } from '@tmm/design-tokens';
import { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH, OG_SAFE_AREA, SeoInputError, parseOgImageParams } from '@tmm/seo';
import { formatMoney } from '@tmm/ui/money';

/**
 * `GET /og?…` — §25.3's dynamic Open Graph images.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS CARD IS THE FIRST THING MOST VISITORS SEE OF THE BRAND
 *
 * A gifting catalogue is shared by link constantly (§22) — into a family WhatsApp
 * group, into a chat with whoever is paying half. The preview that appears in that
 * conversation is rendered before any page loads, and for a large share of arrivals
 * it is the only brand impression that precedes the product.
 *
 * TWO PROPERTIES THE ENDPOINT HAS TO HAVE, AND WHY
 *
 *   1. **It cannot be pointed at arbitrary content.** Every parameter is
 *      enumerated, length-bounded and validated by `parseOgImageParams` before a
 *      pixel is drawn, and images are addressed by **media key rather than URL** —
 *      a URL parameter would make this a free image host on the brand's own
 *      domain, served under the brand's Open Graph tags.
 *   2. **It cannot fail visibly.** A crawler that gets a 500 caches the absence,
 *      and platforms re-fetch on their own schedule — sometimes days. A bad request
 *      therefore renders the **brand card** rather than an error: a plain, correct
 *      preview is a far better outcome than a grey box that stays grey until
 *      somebody notices.
 *
 * Everything legible sits inside `OG_SAFE_AREA` — the centred square that survives
 * both the 1.91:1 crop and the square crop different messaging apps apply. Anything
 * outside it is decoration that may be cut without losing meaning.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * No external font fetch: `next/og` embeds a default, and §16's CSP plus the
 * three-script budget make a runtime font request the wrong trade for a card.
 */

export const runtime = 'nodejs';

/**
 * Immutable once rendered for a given query string.
 *
 * The parameters fully determine the image, so a change to a product's title
 * produces a different URL rather than a stale cache — which is the only cache
 * story that works against platforms that will not re-fetch on request.
 */
const CACHE_CONTROL = 'public, immutable, no-transform, max-age=31536000';

export function GET(request: Request): Response {
  const url = new URL(request.url);
  const raw: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) raw[key] = value;

  let params: ReturnType<typeof parseOgImageParams>;
  try {
    params = parseOgImageParams(raw);
  } catch (error) {
    if (!(error instanceof SeoInputError)) throw error;

    // The brand card, not a 500. See the header — a refused request that renders
    // nothing leaves a grey box in a chat thread for as long as the platform caches
    // it, which is worse than a correct generic preview.
    params = {
      template: 'default',
      title: 'The Muse Studio',
      price_minor: null,
      image_key: null,
    };
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: OG_IMAGE_WIDTH,
          height: OG_IMAGE_HEIGHT,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: brandColour.cream,
          color: brandColour.espresso,
        }}
      >
        {/*
          The safe area, drawn as a real box rather than as padding, so the
          constraint is visible in the markup and a future change cannot quietly
          push the title into the region a square crop removes.
        */}
        <div
          style={{
            width: OG_SAFE_AREA.width,
            height: OG_SAFE_AREA.height,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 24,
            padding: 48,
          }}
        >
          <div style={{ fontSize: 28, letterSpacing: 2, textTransform: 'uppercase' }}>
            The Muse Studio
          </div>

          <div style={{ fontSize: 64, lineHeight: 1.1, fontWeight: 600 }}>{params.title}</div>

          {params.price_minor === null ? null : (
            <div style={{ fontSize: 40 }}>{formatMoney(params.price_minor)}</div>
          )}

          <div style={{ fontSize: 26, color: brandColour.amberDeep }}>
            {params.template === 'product'
              ? 'Made to order in India'
              : 'Hand-poured candles, crochet and gift hampers'}
          </div>
        </div>
      </div>
    ),
    {
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT,
      headers: { 'cache-control': CACHE_CONTROL },
    },
  );
}

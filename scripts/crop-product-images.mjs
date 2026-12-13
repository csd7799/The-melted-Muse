/**
 * Lifts the product photograph out of each catalogue card.
 *
 * The cards are 1080x1920 marketing posts: a photograph plus the brand mark, the
 * product name, a description and a red price badge. Only the photograph is
 * usable on a product page — the burnt-in price would contradict the real one
 * the moment it changed, and the text is a second copy of what the page already
 * says in selectable, translatable, screen-readable HTML.
 *
 * The regions are per-card because the layout is not consistent: some cards run
 * the photo full-bleed at the top, some at the bottom, some inset it in a box,
 * some put it in a side panel. A single crop box would take a slab of background
 * marble from half of them. Each region below was read off the card it names.
 *
 * Coordinates are pixels in the 1080x1920 original: [left, top, width, height].
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const SRC = 'E:/The mellted musk/Product Image';
const OUT = process.argv[2] ?? './out';

/** Output geometry: 4:5 portrait, the aspect the PDP and the listing card share. */
const OUT_W = 1200;
const OUT_H = 1500;

/**
 * Several regions are tighter than the photograph they sit in. That is
 * deliberate: the red price roundel is composited ON the photo on eight of these
 * cards, so the crop has to retreat from whichever edge it occupies. Losing a
 * strip of photo is the cheaper mistake — a burnt-in "₹99/-" on the product
 * image outranks the real price the page renders, and goes stale the first time
 * the price moves.
 */
const CARDS = [
  { file: 'post 7.jpg',  handle: 'motichoor-candle',                region: [0, 1130, 680, 790] },
  { file: 'post 13.jpg', handle: 'modak-candle',                    region: [0, 0, 1080, 950] },
  { file: 'post 15.jpg', handle: 'scented-wax-sachets',             region: [175, 150, 890, 865] },
  { file: 'post 5.jpg',  handle: 'cubid-bubble-candle',             region: [0, 0, 1080, 930] },
  { file: 'post 2.jpg',  handle: 'teddy-bear-candle',               region: [190, 388, 684, 855] },
  { file: 'post 16.jpg', handle: 'heart-bubble-candle',             region: [40, 778, 768, 960] },
  { file: 'post 4.jpg',  handle: 'flower-embedded-candle-pair',     region: [130, 1000, 736, 920] },
  { file: 'post 8.jpg',  handle: 'blind-lady-sculptured-candle',    region: [260, 152, 692, 865] },
  { file: 'post 11.jpg', handle: 'daisy-and-pearl-scented-candle',  region: [105, 1080, 870, 840] },
  { file: 'post 14.jpg', handle: 'heart-jar-candle',                region: [510, 0, 570, 1130] },
  { file: 'post 6.jpg',  handle: 'wish-candle-pair',                region: [420, 0, 660, 830] },
  { file: 'post 10.jpg', handle: 'lotus-pond-jar-candle',           region: [105, 385, 845, 865] },
  { file: 'post 12.jpg', handle: 'tulip-jar-candle',                region: [0, 1090, 1080, 830] },
  { file: 'post 9.jpg',  handle: 'heart-shaped-jar-candle',         region: [40, 775, 768, 960] },
  { file: 'POST 17.jpg', handle: 'customised-heart-candle',         region: [105, 385, 895, 860] },
  { file: 'post 3.jpg',  handle: 'heart-filled-glass-candle-pair',  region: [105, 1100, 815, 820] },
];

mkdirSync(OUT, { recursive: true });

for (const { file, handle, region } of CARDS) {
  const [left, top, width, height] = region;
  await sharp(`${SRC}/${file}`)
    .extract({ left, top, width, height })
    .resize(OUT_W, OUT_H, { fit: 'cover', position: 'centre' })
    .jpeg({ quality: 86, mozjpeg: true })
    .toFile(`${OUT}/${handle}.jpg`);
  console.log(`${handle}.jpg  <-  ${file} [${region.join(',')}]`);
}

console.log(`\n${CARDS.length} product images written to ${OUT}`);

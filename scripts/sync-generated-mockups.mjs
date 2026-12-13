/**
 * Syncs and 4:5-crops generated product mockup images into
 * `apps/storefront/public/products/<target>.png` (1200x1500).
 *
 * Usage:
 *   node scripts/sync-generated-mockups.mjs
 */
import sharp from 'sharp';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(ROOT, 'apps/storefront/public/products');

const OUT_W = 1200;
const OUT_H = 1500;

const GENERATED_MOCKUPS = [
  // Batch 1
  {
    target: 'modak-candle-platter.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/2bfbe521-7605-42cd-b80c-b521bdeae39f/modak_candle_platter_1797141557195.jpg',
  },
  {
    target: 'scented-wax-sachets-lifestyle.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/1d1ad361-349c-4727-8b2a-757847a13b35/scented_wax_sachets_lifestyle_v2_1797113826777.jpg',
  },
  {
    target: 'cubid-bubble-candle-detail.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/2bfbe521-7605-42cd-b80c-b521bdeae39f/cubid_bubble_candle_detail_1797141568993.jpg',
  },

  // Batch 2
  {
    target: 'teddy-bear-candle-lifestyle.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5eb34ba7-9982-4543-90fb-0cdde168a5fd/teddy_bear_candle_lifestyle_1797141534638.jpg',
  },
  {
    target: 'teddy-bear-candle-detail.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5eb34ba7-9982-4543-90fb-0cdde168a5fd/teddy_bear_candle_detail_1797141551046.jpg',
  },
  {
    target: 'heart-bubble-candle-lifestyle.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5eb34ba7-9982-4543-90fb-0cdde168a5fd/heart_bubble_candle_lifestyle_1797141534305.jpg',
  },
  {
    target: 'heart-bubble-candle-detail.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5eb34ba7-9982-4543-90fb-0cdde168a5fd/heart_bubble_candle_detail_1797141544522.jpg',
  },
  {
    target: 'flower-embedded-candle-pair-lifestyle.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5eb34ba7-9982-4543-90fb-0cdde168a5fd/flower_embedded_candle_pair_lifestyle_1797114308402.jpg',
  },
  {
    target: 'flower-embedded-candle-pair-detail.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5eb34ba7-9982-4543-90fb-0cdde168a5fd/flower_embedded_candle_pair_detail_1797141540249.jpg',
  },
  {
    target: 'flower-embedded-candle-pair-platter.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5eb34ba7-9982-4543-90fb-0cdde168a5fd/flower_embedded_candle_pair_platter_1797141563975.jpg',
  },
  {
    target: 'blind-lady-sculptured-candle-lifestyle.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5eb34ba7-9982-4543-90fb-0cdde168a5fd/blind_lady_sculptured_candle_lifestyle_1797141534893.jpg',
  },

  // Batch 3
  {
    target: 'daisy-and-pearl-scented-candle-lifestyle.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/8b9abdf9-c216-4a73-93aa-da06d939b3fb/daisy_and_pearl_scented_candle_lifestyle_1797114281153.jpg',
  },
  {
    target: 'daisy-and-pearl-scented-candle-detail.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/8b9abdf9-c216-4a73-93aa-da06d939b3fb/daisy_and_pearl_scented_candle_detail_1797114298001.jpg',
  },
  {
    target: 'daisy-and-pearl-scented-candle-platter.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/8b9abdf9-c216-4a73-93aa-da06d939b3fb/daisy_and_pearl_scented_candle_platter_1797114285999.jpg',
  },
  {
    target: 'heart-jar-candle-lifestyle.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/8b9abdf9-c216-4a73-93aa-da06d939b3fb/heart_jar_candle_lifestyle_1797114298734.jpg',
  },
  {
    target: 'heart-jar-candle-platter.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/8b9abdf9-c216-4a73-93aa-da06d939b3fb/heart_jar_candle_platter_1797141565013.jpg',
  },

  // Batch 4
  {
    target: 'tulip-jar-candle-lifestyle.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5d1b1398-f745-4e70-a837-a6f44ad25ed0/tulip_jar_candle_lifestyle_1797114283442.jpg',
  },
  {
    target: 'tulip-jar-candle-detail.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5d1b1398-f745-4e70-a837-a6f44ad25ed0/tulip_jar_candle_detail_1797114298635.jpg',
  },
  {
    target: 'tulip-jar-candle-platter.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5d1b1398-f745-4e70-a837-a6f44ad25ed0/tulip_jar_candle_platter_1797141548988.jpg',
  },
  {
    target: 'heart-shaped-jar-candle-lifestyle.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5d1b1398-f745-4e70-a837-a6f44ad25ed0/heart_shaped_jar_candle_lifestyle_1797114286321.jpg',
  },
  {
    target: 'heart-shaped-jar-candle-detail.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5d1b1398-f745-4e70-a837-a6f44ad25ed0/heart_shaped_jar_candle_detail_1797114306790.jpg',
  },
  {
    target: 'heart-shaped-jar-candle-platter.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5d1b1398-f745-4e70-a837-a6f44ad25ed0/heart_shaped_jar_candle_platter_1797141548746.jpg',
  },
  {
    target: 'customised-heart-candle-lifestyle.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5d1b1398-f745-4e70-a837-a6f44ad25ed0/customised_heart_candle_lifestyle_1797114286458.jpg',
  },
  {
    target: 'customised-heart-candle-detail.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5d1b1398-f745-4e70-a837-a6f44ad25ed0/customised_heart_candle_detail_1797141564456.jpg',
  },
  {
    target: 'heart-filled-glass-candle-pair-lifestyle.png',
    source:
      'C:/Users/ASUS/.gemini/antigravity/brain/5d1b1398-f745-4e70-a837-a6f44ad25ed0/heart_filled_glass_candle_pair_lifestyle_1797114300806.jpg',
  },
];

mkdirSync(OUT_DIR, { recursive: true });

let written = 0;
let missing = 0;

for (const { target, source } of GENERATED_MOCKUPS) {
  if (!existsSync(source)) {
    console.warn(`SKIP (missing source): ${source}`);
    missing += 1;
    continue;
  }

  const dest = resolve(OUT_DIR, target);
  await sharp(source)
    .resize(OUT_W, OUT_H, { fit: 'cover', position: 'centre' })
    .png({ compressionLevel: 9 })
    .toFile(dest);
  console.log(`OK: ${target}`);
  written += 1;
}

console.log(`\nSynced ${written} mockup(s) to ${OUT_DIR}; ${missing} missing.`);

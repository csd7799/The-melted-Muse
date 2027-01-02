# Instagram calendar: @thee_muse_studio

Six weeks, 4 January to 14 February 2027. Three posts a week, leading to Valentine's Day.
Suggested time: 7:30 pm IST. Adjust once Instagram Insights shows when followers are online.

**To schedule everything in one sitting:** open [Meta Business Suite](https://business.facebook.com/latest/planner),
choose Planner, then Create post. Upload the file, paste the caption and pick the date. Meta publishes
it, so no laptop needs to be on. The Instagram account must be a professional (business or creator) account.

**Before the first post, the owner should confirm:** the prices, the last Valentine's order date, and that
the pictures look like what customers receive. Many of the photos are AI-styled versions of the real
products, so turn on Instagram's "AI info" label when posting them. The owner's own phone videos will
usually do better than these; use these to fill the gaps between them.

## Profile setup (once)

- Website link: `https://themeltedmuse.vercel.app` (change it when the new domain is ready)
- Highlight covers: `highlights/`
- The profile picture is already right. `profile/` holds a large copy for print and packaging.

## Posts

| Date | File | Caption |
|---|---|---|
| Mon 4 Jan | `posts/01-new-name.jpg` (pin it) | The Melted Muse is now The Muse Studio 🤍 Same love for handmade, with more to choose from: hand-poured candles, handmade crochet and gift hampers. Thank you for being here. What should we make next? |
| Wed 6 Jan | `reels/01-meet-the-muse-studio.mp4` | Made by hand, chosen by heart 🕯️ Which one is going on your table? DM to order. |
| Sat 9 Jan | `posts/07-tulip-jar-candle.jpg` | Tulips that never wilt 🌷 Tulip Jar Candle, ₹279. Made to order, DM us yours. |
| Mon 11 Jan | `posts/09-daisy-and-pearl-scented-candle.jpg` | A little field of daisies, with pearls 🌼 Daisy and Pearl Scented Candle, ₹199. You choose the scent. |
| Thu 14 Jan | `posts/12-cubid-bubble-candle.jpg` | Pink, purple or blue? Tell us in the comments 👇 Cubid Bubble Candle, ₹99. |
| Sat 16 Jan | `posts/06-teddy-bear-candle.jpg` | A bear made of tiny roses, holding a heart 🧸 Teddy Bear Candle, ₹119. |
| Mon 18 Jan | `posts/08-lotus-pond-jar-candle.jpg` | A lotus pond for your shelf 🪷 Lotus Pond Jar Candle, ₹249. |
| Thu 21 Jan | `reels/02-valentines.mp4` | Valentine's, made by hand ❤️ Every piece is made to order, so message us early. |
| Sat 23 Jan | `posts/02-heart-shaped-jar-candle.jpg` | A rose they can keep 🌹 Heart Shaped Jar Candle, ₹289. DM to order for Valentine's. |
| Tue 26 Jan | `posts/10-scented-wax-sachets.jpg` | Not a candle! Hang one in your wardrobe and open the door to something lovely 🌸 Scented Wax Sachets, ₹79. |
| Fri 29 Jan | `posts/03-customised-heart-candle.jpg` | Your words, set in wax 💌 Customised Heart Candle, ₹299. What would yours say? |
| Mon 1 Feb | `posts/05-heart-bubble-candle.jpg` | Hearts on hearts on hearts 💗 Heart Bubble Candle, ₹119. |
| Thu 4 Feb | `posts/04-heart-filled-glass-candle-pair.jpg` | One for you, one for them ❤️ Pair of Heart Filled Glass Candles, ₹399. |
| Sat 6 Feb | `posts/11-blind-lady-sculptured-candle.jpg` | Is it a candle or a sculpture? Yes. Blind Lady Sculptured Candle, ₹199. |
| By 7 Feb | Owner's own packing video | Last call for Valentine's orders 💌 *(add the real cut-off date)* |
| Sun 14 Feb | Owner's or a customer's photo, with permission | Happy Valentine's Day from The Muse Studio 🤍 |

**Hashtags (pick five):** #TheMuseStudio #HandmadeCandles #CandlesOfInstagram #MumbaiSmallBusiness
#HandmadeInIndia #CrochetIndia #GiftHampersIndia #ValentinesGiftIdeas

## Stories

| Date | File | Sticker to add |
|---|---|---|
| Fri 8 Jan | `stories/04-too-pretty.jpg` | Poll: "Burn it" or "Keep it" |
| Fri 15 Jan | `stories/03-pink-or-blue.jpg` | Poll: "Pink" or "Blue" |
| Fri 22 Jan | `stories/01-customised.jpg` | Question: "What should yours say?" |
| Fri 29 Jan | `stories/02-valentine.jpg` | Link to the website |

## Needed from the owner

There is no crochet or hamper content here because we have no photos of them yet. Five phone photos of
each, in daylight on a plain cloth, are enough to add both to this calendar and to the website.

## Regenerating the pictures

Prices come from the website catalogue. After a price change, run this from the repository root, then
update the captions above:

    python marketing/scripts/brand.py
    python marketing/scripts/instagram.py

The videos are silent. Add a track from Instagram's own music library when posting.

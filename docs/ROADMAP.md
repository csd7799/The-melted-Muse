# Roadmap

The single list of current and future work for The Muse Studio (formerly The Melted Muse).
Updated 2 January 2027.

## How the shop works today

The website shows sixteen candles and takes an order, then asks the customer to **send** that order by
email. The owner replies with UPI details. There is no payment gateway and no order database.
Everything is made at home and ordered online; there is no shop to visit.
Crochet, hampers, custom and bulk orders are quoted by Instagram message.

## Current: needs the owner or the account holder

| # | Task | Why it matters |
|---|---|---|
| 1 | Set up order emails: a Resend account, then `RESEND_API_KEY` and `RESEND_FROM_EMAIL` in Vercel | Without it, an order that the customer does not send themselves is **lost** |
| 2 | Add the shop's WhatsApp number as `NEXT_PUBLIC_WHATSAPP_NUMBER` in Vercel | Turns on the WhatsApp order button, which is already built |
| 3 | Confirm a shop email address; the site shows a personal Gmail address | `lib/content/contact-channels.ts` |
| 4 | Photos, names and prices for the pieces seen on Instagram but not sold on the site: crochet puppy, rose bouquet and cherry charm; gift hampers; flower candles in patterned tins; loose daisies; carved pillars; red lotus; lady bust with hair flowers; couple candle; teddy colours | Instagram feed checked 2 January 2027. They are on the site by enquiry only until then |
| 5 | Confirm the sixteen candle prices are still right | They come from the August 2026 catalogue cards |
| 6 | If the business registers for GST later, put GST back on the site | Not registered as of 2 January 2027, so the site no longer shows or claims GST |
| 7 | Buy a domain for the new name | The address still says "themeltedmuse" |
| 8 | Schedule the posts in `marketing/instagram/CALENDAR.md` | Needs the brand's own Instagram login |

## Next

- Crochet and hampers as real product pages, once item 4 arrives
- Product photos replaced by the owner's own where the AI-styled ones differ from what ships
- Shipping and personalisation policies checked line by line against what the owner really does
- Customer reviews, collected with permission from the Instagram highlight

## Later

- Online payment (Razorpay)
- The commerce backend in `apps/backend`: stock, accounts, order history. Built, never deployed
- Instagram shop tagging

## Background checks

| Runs where | What | When |
|---|---|---|
| GitHub Actions | `.github/workflows/site-check.yml` checks that the live pages, video and search settings work | Daily |
| GitHub Actions | `.github/workflows/ci.yml` runs the tests | On push |
| Meta Business Suite | Publishes scheduled Instagram posts | On the calendar dates |

# Atlas Rent

A demo car rental agency. The customer chooses two dates, sees the total price of every free car and sends a request. The owner sees a planning board, confirms or refuses, and blocks days for phone bookings or repairs. French, English and Arabic, light and dark, made for phones first.

Live demo: https://atlas-rent.ilyass-bd.workers.dev

![Screens](screenshots/overview.png)

## How booking works

- A request blocks nothing. The days become unavailable only when the owner confirms.
- The server refuses to confirm two rentals of the same car on the same day.
- The car is free again on the return day.
- There is no online payment. Requests older than 180 days are deleted.

## Adapt it for a real client

Everything about the agency is in `site.config.json`: name, contacts, address, pick-up places, rental conditions, cars and daily prices. Put photos in `public/photos/`. Colours and fonts are in `src/tokens.css`.

## Run it

```
npm install
npm test
npm start
```

The owner screen is at `/#/owner`. Locally its password comes from a `.dev.vars` file with `OWNER_KEY=...`, which is never committed.

## Put it online (free, Cloudflare)

```
npx wrangler d1 create atlas-rent
```

Copy the printed id into `wrangler.jsonc`, then:

```
npx wrangler d1 execute atlas-rent --remote --file=schema.sql
npm run deploy
npx wrangler secret put OWNER_KEY
```

## Credits

Photos from Unsplash (free licence). Some show real makes; the car names, prices and agency are invented. Fonts: Bricolage Grotesque, Manrope and Readex Pro (SIL Open Font License).

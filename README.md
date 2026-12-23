# Rain Date

When a wedding has to move, Rain Date asks each supplier's own website for free dates, then
holds one date with **all of them or none of them**.

An entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/).
Every business, date and price is invented. The no-key demo works without an AI provider.

## Five separate sites

| Folder | What it is |
|---|---|
| `rain-date/` | The couple's site. `mover.js` runs the holds; `trust.js` checks everything suppliers send. |
| `kit/` | The supplier kit: page, assistant, hold window, and a small server with one calendar. |
| `suppliers/` | One settings file for each supplier: venue, caterer, band and photographer. |
| `shared/` | Files copied into every site. |
| `tests/` | Rules, dishonest suppliers, 200 simulated moves, and a browser run of the demo. |
| `skills/`, `conformance/`, `docs/` | Copied from the [official repository](https://github.com/cognizant-ai-labs/agentic-web). |

`site/` still holds the original pizza example and is not part of Rain Date.

## How the hold works

1. Rain Date makes a secret release key for each supplier and saves it before asking.
2. The couple confirms in each supplier's own window. Each hold starts at 15 minutes.
3. When all four agree, each hold is lengthened to 48 hours and checked again. Only then does the page say "held".
4. If anyone refuses, changes the fee or goes silent, every supplier is released, including one whose answer was lost.
5. A release that arrives before its hold blocks that hold.

**What this can't promise.** Four separate servers can't act at the same instant. If a supplier
never answers a release, or the tab is closed for good, some holds stay until they end by
themselves: 15 minutes, or 48 hours once lengthened. The page never calls such a date held.

The AI assistant can read the page, question a supplier after a consent card, and propose a
date the couple confirms. It has no tool to hold, release or change the couple's limits.

## Run it

Node.js 22 or newer. No packages to install.

```shell
npm run dev        # builds and serves http://localhost:8800 (suppliers on 8801 to 8804)
npm test           # rules, dishonest suppliers and 200 simulated moves
npm run simulate   # rewrites the results shown on the site
npm run check      # the official check, while npm run dev is running
```

`tests/browser/story.mjs` also needs `playwright-core` and Microsoft Edge.

## Add your own supplier

Copy a file in `suppliers/`, change its name, dates and fees, and add its id to the list in
`tools/build.mjs`. The sample calendar in `kit/server/calendar.mjs` is for demos: a real
business would read its own calendar there and check who is asking before it holds a date.

## Deploy

```shell
node tools/build.mjs --cloud <your workers.dev subdomain>
npx wrangler deploy -c dist/venue.wrangler.json   # then caterer, band, photographer, planner
```

## License

Apache-2.0. Includes material from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web); see `NOTICE`.

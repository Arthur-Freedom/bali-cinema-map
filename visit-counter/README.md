# Visit counter

A small Cloudflare Worker that counts the site's visitors without cookies. It runs on the account's **Workers Free** plan, separate from the owner sign-in Worker, so a fault here cannot affect sign-in or alerts. Started 17 December 2026.

## What it counts

- After the page has loaded, `app.js` sends one beacon: a random id for this page view, the view it opened on (map or Compare), and the site the visitor came from (host name only).
- When the person leaves (the tab is hidden, or the page is closed or replaced), it sends "end" for that id.
- **Only views that ended are counted.** Crawlers that run the page's script never send "end"; on chessinbali.com such crawlers made up 78% of apparent visitors. Views that never ended are reported separately as "not counted".
- Clients that say they are automated (Googlebot, HeadlessChrome, curl and similar) are not recorded at all.
- The owner's devices with a saved sign-in are not counted. Visits from localhost are refused.
- The Worker adds the device type (phone, tablet or desktop, from the browser string) and the country (from Cloudflare).

**Visitors** are counted per Bali day. A visitor is a code computed from the network address and browser, with a random salt made for that day and deleted two days later. So one person is one visitor per day, the same person on two days cannot be linked, and no address or browser string is stored. Over a period the report gives **visitor-days**: a person who comes on three days counts three times.

Limits: a browser that blocks beacons is not counted, and a person whose phone changes network during the day may count twice.

## Reading the numbers

```sh
node visit-counter/report.mjs        # last 30 days
node visit-counter/report.mjs 7      # last 7 days (1–400)
```

It reads the report key from `visit-counter/.local/report-key` (ignored by Git) or `VISIT_REPORT_KEY`. The raw JSON: `GET https://bali-cinema-visits.honeymooninbali.workers.dev/report?days=30` with `Authorization: Bearer <key>`.

To remove a test visit, use the id its page sent: `DELETE /view?id=<id>` with the same key.

## Deploying

Tests: `node --test visit-counter/runtime.test.mjs` (CI runs it in the real Workers runtime, using Miniflare installed by `owner-service`).

```sh
cd visit-counter
npx wrangler@4 deploy
npx wrangler@4 secret put REPORT_KEY < .local/report-key   # through stdin, never on the command line
```

A new report key: write 32 random bytes, base64url, to `.local/report-key`, then put it again. Wrangler needs `CLOUDFLARE_API_TOKEN` with Workers Scripts edit rights, or `wrangler login`.

Free-plan limits (Durable Objects: 100,000 requests a day, shared by the account) fail closed: beacons are then refused and the site itself is unaffected.

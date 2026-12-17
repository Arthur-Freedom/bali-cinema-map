# Visitor analytics

The site's visitor numbers come from [Counterscale](https://github.com/benvinegar/counterscale), an open-source (MIT) web analytics tracker and dashboard that runs on Cloudflare. It is self-hosted on the account's **Workers Free** plan as the Worker `counterscale`:

- Dashboard (password-protected): https://counterscale.honeymooninbali.workers.dev
- Tracker: `https://counterscale.honeymooninbali.workers.dev/tracker.js`, site id `bali-cinema-map`

We use an established open-source project rather than code of our own. Counterscale was chosen because it runs on the Cloudflare Workers Free account the site already uses, at no cost. Umami, Plausible, Matomo and Rybbit each need their own server and database.

## How the site uses it

`app.js` adds the tracker only after the page has loaded, so it never competes with the page. It is not added on the owner's devices with a saved sign-in. The tracker itself ignores localhost. No cookies are set.

## What it records, and its limits

- **Views** are page loads. **Visitors** are counted per day without cookies: the tracker asks the Worker for a small cached file, and the browser's `If-Modified-Since` header shows whether this browser has already been seen that day.
- It stores the path, the referrer, the country (from Cloudflare), the browser and device type, and the raw user-agent string. It does not store the network address.
- **Crawlers are counted** if they run the page's script (for example search engines that render JavaScript). Counterscale has no bot filter for collected hits.
- Cloudflare Analytics Engine keeps **90 days**. Counterscale's long-term storage in R2 is off (`CF_STORAGE_ENABLED=false`) because R2 is not enabled on the account. Enabling R2 needs a payment method in the Cloudflare dashboard; it is free under 10 GB.

## Reading the numbers

Open the dashboard, or, without it:

```sh
node analytics/report.mjs        # last 7 days
node analytics/report.mjs 30     # 1–90 days
```

The script queries Analytics Engine directly and needs `CLOUDFLARE_API_TOKEN` with Account Analytics read access. Its counts follow the dashboard's: views are all hits, visitors are hits marked as a new visitor. `ANALYTICS_SITE=<id>` reads another site id, such as a test site.

## The dashboard's token

The dashboard's charts need the Worker secret `CF_BEARER_TOKEN`: a Cloudflare API token with **only** "Account Analytics: Read". The token on the owner's PC is deliberately not used here, because it can also deploy Workers. To add one:

1. Open the pre-filled form: <https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22account_analytics%22%2C%22type%22%3A%22read%22%7D%5D&accountId=%2A&zoneId=all&name=counterscale-dashboard-read> ([Cloudflare's template URLs](https://developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template/)).
2. Check that the only permission is **Account → Account Analytics → Read**, then choose **Continue to summary → Create Token**.
3. In `analytics/`, run `node set-dashboard-token.mjs` and paste the token when asked (it shows `*`). The script checks that Cloudflare accepts the token, that it can read Analytics Engine and that it cannot manage Workers, then stores it with `wrangler secret put CF_BEARER_TOKEN`.

Until then the dashboard signs in but cannot show data; collection works regardless.

## Deploying and upgrading

The Counterscale version is pinned in `package.json` (`@counterscale/server` 3.4.1) and `wrangler.json` deploys that package as published on npm.

```sh
cd analytics
npm ci
npx wrangler deploy --var VERSION:3.4.1
```

Secrets are entered through stdin with `npx wrangler secret put NAME`, never on the command line:

- `CF_AUTH_ENABLED`: `true`
- `CF_PASSWORD_HASH`: a bcrypt hash (cost 12) of the dashboard password. The password itself is kept in `analytics/.local/dashboard-password`, which Git ignores.
- `CF_JWT_SECRET`: 64 random bytes, hex.
- `CF_BEARER_TOKEN`: optional, see above.

To upgrade, change the version in `package.json` and in the `VERSION` value, run `npm install`, then deploy again. Data carries forward. Wrangler needs `CLOUDFLARE_API_TOKEN` with Workers Scripts edit rights, or `wrangler login`.

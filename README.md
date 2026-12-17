# Bali Cinema Map

Find the cinemas closest to home on a light, interactive map of Bali.

**Live map: [arthur-freedom.github.io/bali-cinema-map](https://arthur-freedom.github.io/bali-cinema-map/)**

Inspired by the [Australia 462 work map](https://github.com/Arthur-Freedom/au-462-work-map).

## Use

- On phones, the map and cinema list form one continuous page. The **Cinemas & map / Compare movies** switch stays available while scrolling. Use two fingers to move the map; one finger scrolls the page.
- **Settings** beside the title opens one menu for movie alerts, owner sign-in and refresh, pricing and studio-format explanations, and about information. These controls stay out of the comparison results.
- Every disclosure on the site (Settings sections, notices) uses the same brand chevron, pointing down when open. Every link that leaves the site opens a new tab and ends with ↗. Buttons come in three looks only: primary (green fill) for a section's main action, secondary (white with a border), and text links.
- If the cinema list cannot load, the list and Compare both say so, link to JadwalNonton's Bali listing and offer **Try again**. A mistyped address on the site shows a small 404 page with a button back to the map.
- The design is light only: the page asks Android Chrome not to darken it automatically (`color-scheme: only light`), because the map would stay light inside a dark page. The shared scale (colours, text sizes, radii, control height, focus ring, spacing) is the `:root` block at the top of `style.css`.

- Choose a starting point on the map, or use your current location, to sort cinemas nearest first.
- Location can use an approximate position supplied by the browser. If the device's Location setting is off or access is blocked, the page explains how to enable it and offers a retry; choosing a point on the map remains available.
- Distances are straight-line estimates in kilometres. **Google Maps** opens the cinema’s place page, not a route.
- Search by cinema name, chain or area. Cinema icons use chain colors; hover or focus a pin to see its name on the map. Select a pin or list row to keep the name visible and open details.
- Your starting point has a distinct dot labelled **You**.
- Selecting a cinema lists the films it shows for the schedule's date: next session, lowest price and formats, with sessions that have started greyed out. Tap a film to compare it across cinemas. **Google Maps** opens the cinema’s place page, and the JadwalNonton source listing stays linked; without the saved schedule the popup falls back to **Movies & prices** on JadwalNonton. After midnight in Bali, until the 07:17 WITA refresh, the list is headed **Yesterday** with its sessions greyed out, and a one-line note says when today’s listings arrive. On phones an open popup hides the map’s **All cinemas** and zoom buttons (pinch still zooms).
- Selecting a cinema positions the whole popup inside the map, with room for its action buttons. On phones, the map scrolls into view. Click the map background to close the popup.
- Your starting point stays in your browser's local storage; it is not included in this public repository.
- Open **Compare movies**, pick a film, and see venues, studio formats, listed ticket prices and showtimes together. Results are grouped by cinema: each venue appears once with its formats, prices and showtimes, ordered by the chosen sort. Before a film is picked, Compare lists the films with language, venue count, lowest price and next showtime; tap one to compare it.
- **Sort** (lowest price, soonest showtime, nearest, cinema name) sits above the results once a film is picked. **Nearest to me** needs a starting point: picking it before one is set offers **Use my location** or **Choose on map**, and the sort switches to Nearest as soon as a point is set.
- If a format or language filter has no listings for the picked film, the film stays picked, the link keeps `?movie=`, and the results offer **Show all formats** or **Show any language**.
- Choose **Soonest showtime** to put the next upcoming screening first in Bali time (WITA). The next session is highlighted; started sessions are muted and cinemas with no remaining sessions appear last. Once every session has started, Compare says so and when new listings usually arrive (around 07:17 WITA); past sessions stay one tap away. Ordering refreshes while this view is open and uses the snapshot’s date, so old schedules never masquerade as upcoming sessions.
- **Today · Tomorrow** beside the date line under the movie picker appears when the next day already has listings for at least one film. Ahead of the day JadwalNonton lists only films already on presale, so tomorrow’s view carries the caption “Early listings: films already on presale. More films are usually added on the day.” Filters, sort and grouped results work the same; tomorrow’s showtimes are plain times, never marked started or next. Once today’s sessions are over, the notice also offers **See tomorrow’s early listings (N films)**. The early listings download only when asked for (about 1 kB), so opening Compare costs the same as before. The map popup, cinema list and new-movie alerts always use today’s snapshot, and a film picked in the popup opens Compare on today.
- The **Cinema format** dropdown above the movie picker filters both movies and venue listings. Choose Premiere, VIP, IMAX, **Regular or Deluxe**, Executive, or the combined Premiere/VIP/IMAX option. Regular and Denpasar Cineplex's standard Deluxe seats are compared together; Executive remains separate. **Any format** shows everything. Each venue still displays its exact studio label, such as IMAX 2D. Settings includes the seating guide with direct links to official VIP and Executive photos; photos are not embedded in the menu.
- The **Spoken language** dropdown lists verified languages present in the current movies, including Japanese and Mandarin when available; it is not limited to English, Indonesian and Korean. **Unknown** appears only when a current film lacks verified language metadata. It works together with Cinema format and sorting; films with multiple reported languages match each of them. The selected film links to its language source. This is film-level information: individual screenings may have different dubbing or subtitles.
- Open **Settings → Premiere, VIP, Executive or IMAX?** for the format guide and source descriptions. Premiere (Cinema XXI) and VIP (Cinépolis) focus on comfort and service; IMAX focuses on the screen, projection and sound.
- Press the compact trailer poster beside the movie title to play the same YouTube video linked by JadwalNonton. YouTube's player loads only when you press it; until then the page shows the video's poster image, so opening a movie does not download the player (0.3–1.2 MB). It stops when switching films or returning to the map. On narrow screens it sits below the title at a smaller size and widens when played. There is no separate external YouTube link.
- Trailers use the standard `youtube.com` player so YouTube can recognize an existing Premium sign-in when browser cookie settings allow it. Premium viewers need to be signed in to YouTube in the same browser; [YouTube’s embedded-player troubleshooting](https://support.google.com/youtube/answer/7437519?hl=en) explains cookie and account requirements.
- **Show on map** opens that cinema’s pin; **Check listing** opens its source schedule. Movie selections can be shared with the `?movie=YEAR/SLUG` URL parameter. The `experience`, `language` and `sort` parameters preserve the cinema-format filter, spoken language and sorting choice; `day=tomorrow` opens the early listings (or today’s, when they are gone).

## Data

**New-movie alerts:** the banner shows today's discoveries first, with earlier unseen films folded away and grouped by the date first found in Bali (WITA), newest first. Today's arrivals stay available even after **Mark as seen**. Each film shows its verified spoken language or **Language unknown**. The banner covers all languages; phone alerts use your saved alert-language preferences. A first visit does not create an older unseen backlog. Personal phone alerts are available under **New-movie alerts** after owner sign-in. On Android, allow notifications in Chrome, then use **Send test** to verify delivery. Alerts are grouped after successful refreshes, continue with the site closed, and can be disabled per device. The private push subscription is stored in Cloudflare KV Free, never in the public repository. Public listings include discovery timestamps and verified language metadata; the full tracking archive remains excluded. See [notification setup](owner-service/README.md#personal-movie-notifications).

Code pushes may publish interface changes using the last valid saved snapshot when the source has not yet updated its schedule (for example, just after midnight). Its original date is preserved and the site shows the existing stale-date warning. These runs archive the source diagnostics and check notification configuration without sending movie alerts. Manual and scheduled refreshes still fail without publication when any source is invalid or outdated.

The 12 theaters in [JadwalNonton's Bali listing](https://jadwalnonton.com/bioskop/di-bali/), checked 5 October 2026. This is a location snapshot and may omit independent screening venues.

Movie comparisons load `showtimes.json`, a dated snapshot of those cinema schedules. Each studio format keeps its own price and showtimes. JadwalNonton warns that listed prices may follow the first showtime, and later sessions may differ; they are not a guaranteed final booking total. An absent listing is not proof that a film is unavailable.

**Tomorrow’s early listings:** after today’s files are saved, the scraper asks each cinema for the next Bali (WITA) day with `?date=YYYYMMDD`, one request at a time, the same parser and a 20-second timeout (2 minutes for the whole step): 12 more requests per refresh. It writes `showtimes-next.json` (`date`, `refreshedAt`, `movies`, `screenings`). Its movies carry only id, title and URL, plus the trailer and verified language already known for the same film. A cinema that publishes only the current day (Denpasar Cineplex) is skipped quietly, a failed request leaves that cinema out, and any failure in this step leaves today’s snapshot exactly as saved. When nothing is listed, the file has empty lists and the page offers no switch. `showtimes.json` carries a small `next` summary (date, film ids, listing count) so the page can offer tomorrow without downloading it; `tracking/latest.json` records each cinema’s outcome under `nextDay`. The tracked `showtimes-next.json` starts as an empty seed; the archive job commits the real file together with the snapshot that announces it.

Language metadata comes from explicit JadwalNonton fields when available, otherwise from Indonesia's [LSF film guide](https://lsf.go.id/en/film). The optional lookup matches full normalized titles (or reviewed aliases) and release years, checking runtime when available (within 10 minutes). A record that lists only the year before is accepted when it is the sole search result and its runtime is within 2 minutes, for films certified late in the year. A single-word search fallback handles punctuation differences; reviewed rerelease exceptions are restricted to an exact source record and runtime. `scripts/reviewed_languages.json` supplies independently checked distributor metadata when the normal guide has no match, retaining the original verification date and evidence. It never guesses from titles, country, cast or subtitles. Verified results are reused for seven days; unknown results are retried after a day. Source failures retain previous verified observations or mark the language unavailable without blocking schedule publication. Public `languageInfo` records retain codes, the reported label, source URL and observation time. `python scripts/movie_languages.py --retry-unknown` enriches unresolved entries immediately without changing the snapshot's schedule date or refresh timestamp. No API key or paid service is required.

The scraper also checks each movie’s source page for its trailer, with at most three requests in parallel. It saves only validated YouTube video IDs, never embedded HTML. Missing or unavailable trailers do not block schedule updates. Saved offline movie pages can be placed under `DIRECTORY/movies/YEAR--SLUG.html` when using `--source-dir`.

GitHub Actions refreshes all 12 schedules and publishes the site on pushes and twice daily (scheduled for 07:17 and 13:17 WITA; runs can be delayed). Every source must have the current Bali date and a valid schedule before publication. A failed refresh leaves the previously published site in place. The UI warns when the snapshot is from another day. After successful publication, the workflow commits the actual `showtimes.json` snapshot back to `main`. These regular data updates maintain repository activity, preventing GitHub's 60-day inactivity shutdown while refreshes are succeeding, and keep the local-development backup current. Only the final archive job has Contents write permission; it writes only the snapshot, the next-day listings that snapshot announces, and the three tracking JSON files, skips newer commits/data, and never force-pushes. Its built-in `GITHUB_TOKEN` does not trigger another push workflow, so there is no refresh loop. The small transfer artifact expires after one day. Browsing movie data needs no API key or backend.

Extra observations are stored only in [tracking/](tracking/README.md), outside the Pages package: runtime, age rating, genre, source-reported release date, explicit language/subtitle fields (otherwise unknown), movie and cinema/format first/last observations, availability counts, price changes, and source-check outcomes. Git retains their history. A failed scrape archives diagnostics without changing the last successful snapshot or treating missing data as a movie's disappearance. This adds no website controls and no new requests beyond the movie pages already fetched for trailers.

For a manual refresh, use **Refresh movie data → Sign in with GitHub** on the site, then **Refresh movie data**. The new snapshot loads automatically when the run finishes. The workflow permits manual refresh builds only when the actor is the repository owner. You can also open **About this map → run a refresh on GitHub** and choose **Run workflow** on `main`; reload the website afterward. Reloading the page alone does not rebuild the data. Movies are added and removed according to that day's source listings, with no fixed expiry in the app.

Optional onsite owner controls are implemented in `owner-refresh.js`, with a small Cloudflare Workers Free service under `owner-service/`. Once configured, **Refresh movie data** offers remembered GitHub owner sign-in, progress, and automatic loading of the published snapshot while preserving movie selection and sorting. Sign-in survives site updates and browser restarts, renews privately on the server, and can be ended with Sign out. Temporary connection failures offer Retry connection without discarding the saved sign-in. GitHub revocation, cleared browser data, or about six months of inactivity can require signing in again. The controls stay hidden until `owner-refresh-config.json` has a service URL. See [service setup and security](owner-service/README.md); credentials must never be published in the static site.

**Visitor numbers:** visits are counted with [Counterscale](https://github.com/benvinegar/counterscale) (open source, MIT), self-hosted on the account's Cloudflare Workers Free plan. Its password-protected dashboard is at [counterscale.honeymooninbali.workers.dev](https://counterscale.honeymooninbali.workers.dev). The tracker loads only after the page has loaded and sets no cookies. The owner's signed-in devices and localhost are not counted. Cloudflare Analytics Engine keeps the last 90 days; long-term storage in R2 is off because R2 is not enabled on the account. See [analytics](analytics/README.md).

Pins use OpenStreetMap cinema nodes or mall centroids; each record in `cinemas.json` links its location source. Sidewalk Jimbaran's pin is approximate and labelled accordingly. Location data © OpenStreetMap contributors, licensed under ODbL.

MapLibre GL JS displays OpenFreeMap's Positron basemap with attribution. No API key, backend or build step is required. The MapLibre script loads from jsDelivr after the page's own scripts. Its stylesheet (`vendor/maplibre-gl-VERSION.css`, updated together with the script) and the Space Grotesk heading font (`fonts/`, SIL Open Font License) are served from this site.

If the vector map fails or takes over 12 seconds to load, the page switches to OpenStreetMap's standard raster tiles, with visible attribution and normal browser caching. It only loads the visible map; there is no offline tile cache or bulk download. This avoids a missing font request leaving Android's map blank. A retry button appears if the backup also cannot connect.

The push test reports **Test reached this browser** only after its service worker receives the message and creates the notification. This cannot prove an OS banner appeared: Windows may disable Chrome notifications, and Android's Chrome site channel may have banners off. The status includes instructions for those settings. Each test uses a unique tag so another test doesn't silently replace the first.

## Develop and publish

Serve this directory with a static server, for example `python -m http.server 8000`.

GitHub Pages uses the **GitHub Actions** publishing source and `.github/workflows/pages.yml`. Update `cinemas.json` to edit locations; coordinates are `[longitude, latitude]`. Keep each source and the checked date current.

To refresh listings locally, install `beautifulsoup4==4.13.3` and run `python scripts/refresh_showtimes.py`. Run parser checks with `python -m unittest discover -s scripts -p 'test_*.py'` and time/format/language checks with `node --test scripts/test_showtime_utils.cjs`. `node --test scripts/test_page_loading.cjs` checks the page's loading order and that every file the page requests is in the published package (see Page speed). For saved source verification, the refresh script also accepts `--source-dir DIRECTORY --date YYYY-MM-DD`; saved next-day pages go in `DIRECTORY/next/`, and without that folder the tomorrow step is skipped. `node --test scripts/test_ux_*.cjs` checks Compare, including the early listings.

### Page speed

Phones on mobile data are the main audience, so the page shows the cinema list and the Compare table first and loads the map alongside:

- `index.html` starts the `cinemas.json` and `showtimes.json` downloads in `<head>`, before the stylesheets and scripts.
- `app.js` runs before the MapLibre script (171 kB), so the list and Compare table never wait for the map library. The map starts once MapLibre has arrived.
- The map opens already fitted to the cinemas. Starting at a fixed zoom and fitting after loading downloaded a second set of tiles.
- A Compare link (`?movie=…`) does not build the hidden map; it starts the first time the map is shown.
- Stylesheets and the heading font come from this site, so first paint does not wait for another host. The font is deliberately not preloaded: on a slow phone a font preload held first paint back by about 0.4 s.
- The trailer is a poster image until pressed (see Use).

`scripts/test_page_loading.cjs` runs in the publishing workflow. It fails if any of these regress, if the vendored MapLibre stylesheet's version differs from the script's, or if a file the page requests is missing from the Pages package.

Measured 17 December 2026 on identical local copies served over HTTP/2 (median of five cold loads, interleaved; phone = 4× slower CPU, 150 ms latency, 1.6 Mbps):

| | Before | After |
|---|---|---|
| Phone · cinema list shown | 1.96 s | 0.74 s |
| Phone · map fully drawn | 5.56 s | 4.09 s |
| Phone · Compare table shown (`?movie=` link) | 2.16 s | 0.88 s |
| Phone · Compare page downloaded | 1,139 kB, 33 requests | 252 kB, 15 requests |
| Phone · first paint | 0.72 s | 0.71 s |
| Desktop · Compare table shown | 0.55 s | 0.21 s |
| Desktop · map fully drawn | 1.96 s | 1.21 s |

Repeat visits after GitHub Pages' 10-minute cache keep the same first paint. The heading font is ready about 0.15 s later than Google Fonts' year-long cache allowed, so the fallback font shows briefly before it. To measure again, install Playwright (`npm install --no-save playwright && npx playwright install chromium`) and run `node scripts/measure_page_speed.cjs URL[,URL] [labels] [runs]`; it opens no browser window.

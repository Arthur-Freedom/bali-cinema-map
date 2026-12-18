'use strict';
// Deploy step: a still from each listed movie's trailer, saved into the PACKAGED site as stills/<trailer id>.jpg.
// The page shows these on the movie rail and as the trailer's poster, so it never asks YouTube for an image: no
// third-party request on the first screen, nothing for Google to log on a page view, and the site's own cache.
// A still that cannot be fetched is simply missing (the card keeps its sea colour); this step never fails a deploy.
//
//   node scripts/fetch_stills.cjs _site
const fs = require('node:fs');
const path = require('node:path');

const TRAILER_ID = /^[A-Za-z0-9_-]{11}$/;
const LISTINGS = ['showtimes.json', 'showtimes-next.json'];
const MIN_BYTES = 2000; // YouTube's grey "no thumbnail" placeholder is about 1 kB
const MAX_BYTES = 150 * 1024;
const TIMEOUT_MS = 10000;
const stillUrl = id => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

// The trailer of every movie in today's and tomorrow's listings, each once.
function trailerIds(dir) {
  const ids = new Set();
  for (const name of LISTINGS) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) continue;
    const listing = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const movie of listing.movies || []) if (TRAILER_ID.test(movie.trailerYouTubeId || '')) ids.add(movie.trailerYouTubeId);
  }
  return [...ids];
}
async function fetchStill(id, fetchImpl) {
  const response = await fetchImpl(stillUrl(id), {signal:AbortSignal.timeout(TIMEOUT_MS)});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (!/^image\/jpe?g\b/i.test(response.headers.get('content-type') || '')) throw new Error(`not a JPEG (${response.headers.get('content-type')})`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < MIN_BYTES || bytes.length > MAX_BYTES) throw new Error(`unexpected size ${bytes.length} bytes`);
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('not a JPEG');
  return bytes;
}
async function fetchStills(dir, {fetchImpl = fetch, log = console.log} = {}) {
  const folder = path.join(dir, 'stills');
  fs.mkdirSync(folder, {recursive:true});
  const ids = trailerIds(dir), saved = [];
  for (const id of ids) {
    try {
      fs.writeFileSync(path.join(folder, `${id}.jpg`), await fetchStill(id, fetchImpl));
      saved.push(id);
    } catch (error) {
      log(`still ${id}: ${error.message}; that movie's card shows no image`);
    }
  }
  log(`trailer stills: ${saved.length} of ${ids.length} saved`);
  return saved;
}

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: node scripts/fetch_stills.cjs <packaged site folder>'); process.exit(2); }
  fetchStills(path.resolve(dir)).catch(error => { console.error('trailer stills skipped:', error); });
}

module.exports = {fetchStills, trailerIds, stillUrl, MIN_BYTES, MAX_BYTES};

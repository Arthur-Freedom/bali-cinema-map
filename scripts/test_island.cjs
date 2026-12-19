'use strict';
// The Island redesign (owner chose concept 3, 18 Dec 2026): the map is the first screen and the list is its legend,
// "Showing from" defaults to now in Bali, Soonest is the default sort and a chosen sort is remembered, the basemap is
// sea and sand with pins that step aside, and trailer stills come from the site itself, never from YouTube.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const K = require('./island_kit.cjs');
const M = require('../island-map.js');
const {fetchStills, trailerIds, stillUrl} = require('./fetch_stills.cjs');

const DUNE = '2026/dune-messiah';
const NOW = K.at('2026-12-18', '14:05');
const headline = p => K.squash(K.byId(p.view(), 'view-title'));
const sortButtons = p => K.findAll(K.find(p.view(), node => node.props['aria-label'] === 'Sort cinemas'), node => node.tag === 'button');
const pressedSort = p => K.squash(sortButtons(p).find(K.pressed));

// ---------- the clock ----------
test('"Showing from" defaults to now in Bali, 24-hour, and says it is live', () => {
  const clock = K.S.clockFor(null, '2026-12-18', NOW);
  assert.deepEqual([clock.label, clock.live, clock.set, clock.isToday], ['14:05', true, false, true]);
  assert.equal(headline(K.page('')), 'What’s on from 14:05');
  // 23:05 UTC is 07:05 the next day in Bali: the clock follows Asia/Makassar, not the computer.
  assert.equal(K.S.baliNow(Date.parse('2026-12-17T23:05:00Z')).date, '2026-12-18');
  assert.equal(K.S.clockFor(null, '2026-12-18', Date.parse('2026-12-17T23:05:00Z')).label, '07:05');
});

test('a set time later than now shows from then, keeps started sessions marked past, and offers Back to now', () => {
  const clock = K.S.clockFor(K.S.parseClock('19:30'), '2026-12-18', NOW);
  assert.deepEqual([clock.label, clock.live, clock.set], ['19:30', false, true]);
  const p = K.page('?at=19:30');
  assert.equal(headline(p), 'What’s on from 19:30');
  const html = K.read('index.html'), app = K.read('app.js');
  assert.match(html, /<button id="clock-now"[^>]*hidden>Back to now<\/button>/);
  assert.match(app, /\$\('clock-now'\)\.hidden = !m\.clock\.set;/, 'Back to now shows only while a time is set');
  assert.match(app, /\$\('clock-now'\)\.addEventListener\('click', \(\) => \{ preview = null; store\.go\(\{at:null\}\);/);
  p.act.set({at:null});
  assert.equal(p.state.at, null);
  assert.doesNotMatch(p.location.href, /at=/, 'back to now drops the time from the link');
  assert.equal(headline(p), 'What’s on from 14:05');
});

test('a set time earlier than now counts as now: the page never shows sessions that already started as still to come', () => {
  const p = K.page('?at=12:00');
  assert.equal(headline(p), 'What’s on from 14:05');
  const clock = K.S.clockFor(K.S.parseClock('12:00'), '2026-12-18', NOW);
  assert.deepEqual([clock.label, clock.live], ['14:05', true]);
});

test('when nothing is left today, the page says so plainly and offers Tomorrow', () => {
  const late = K.page('', {now:K.at('2026-12-18', '23:50')});
  assert.equal(headline(late), 'Done today');
  assert.ok(K.rows(late.view()).every(row => !K.squash(row).includes('Done today')));
  assert.match(K.squash(K.byClass(late.view(), 'list-heading')[0]), /Earlier shows/);
  for (const row of K.rows(late.view())) {
    const earlier = late.data.today.screenings.filter(s => s.cinemaId === row.props['data-cinema']).flatMap(s => s.times);
    assert.equal(parseInt(K.squash(K.byClass(row, 'earlier-count')[0]), 10), earlier.length);
  }
  const offer = K.byKey(late.view(), 'see-next');
  assert.match(K.squash(offer), /Tomorrow · 4 movies/);
  assert.equal(offer.props['aria-label'], 'See tomorrow’s early listings (4 movies)');
  late.press('see-next');
  assert.deepEqual(late.effects.at(-1), ['day', 'tomorrow']);
  const set = K.page('?at=23:45');
  assert.equal(headline(set), 'Nothing left after 23:45');
  assert.equal(K.squash(K.byKey(set.view(), 'back-now')), 'Back to now');
  assert.ok(K.byKey(set.view(), 'see-next'), 'tomorrow is offered with a set time too');
});

// ---------- the sort ----------
test('Soonest is the default sort, and orders a movie\'s cinemas by their next start', () => {
  assert.equal(K.S.DEFAULT_SORT, 'time');
  const p = K.page(`?movie=${DUNE}`);
  assert.equal(pressedSort(p), 'Soonest');
  const firsts = K.rows(p.view()).map(row => K.byClass(row, 't').map(chip => K.squash(chip).match(/\d\d:\d\d/)?.[0]).filter(Boolean).sort()[0]).filter(Boolean);
  assert.ok(firsts.length > 3);
  assert.deepEqual(firsts, [...firsts].sort(), 'earliest next start first');
});

test('a chosen sort is remembered for the next visit; a sort in the link always wins, also after a filter', () => {
  const storage = K.memoryStorage();
  const first = K.page(`?movie=${DUNE}`, {storage});
  first.press('sort:price');
  assert.equal(storage.getItem('bali-cinema-sort'), 'price');
  const later = K.page(`?movie=${DUNE}`, {storage});
  assert.equal(pressedSort(later), 'Cheapest', 'no sort in the link: the remembered one');
  const linked = K.page(`?movie=${DUNE}&sort=time`, {storage});
  assert.equal(pressedSort(linked), 'Soonest', 'the link wins');
  linked.press('seat:regular');
  assert.match(linked.location.href, /sort=time/, 'a filter keeps the linked sort in the address');
  assert.equal(pressedSort(K.page(linked.location.href, {storage})), 'Soonest', 'so a reload still shows it');
  assert.equal(storage.getItem('bali-cinema-sort'), 'price', 'a sort that came with a link is not remembered');
  const broken = {getItem() { throw new Error('private mode'); }, setItem() { throw new Error('private mode'); }, removeItem() {}};
  const privateMode = K.page(`?movie=${DUNE}`, {storage:broken});
  privateMode.press('sort:price');
  assert.equal(pressedSort(privateMode), 'Cheapest', 'storage that refuses still sorts for this visit');
});

// ---------- the map ----------
test('the basemap is sea and sand with no sprite, boundaries or road shields', () => {
  const positron = K.json('vendor/positron.json');
  const style = M.restyle(positron);
  assert.equal(style.sprite, undefined, 'no sprite download');
  assert.ok(!style.layers.some(layer => /^(boundary|highway-shield|road_shield|railway)/.test(layer.id)));
  const paint = id => style.layers.find(layer => layer.id === id).paint;
  assert.equal(paint('water')['fill-color'], '#0f3a45');
  assert.equal(paint('background')['background-color'], '#f1e4c8');
  assert.ok(positron.sprite && positron.layers.some(layer => /^boundary/.test(layer.id)), 'the vendored style is left untouched');
});

test('crowded pins step aside so none covers another, each staying near its true spot', () => {
  // Kuta: six cinemas within a few pixels of each other at island zoom.
  const points = [[200, 300], [203, 302], [198, 305], [210, 298], [205, 310], [196, 296], [400, 120]].map(([x, y], i) => ({id:`claude-test-${i}`, x, y}));
  const spots = M.spreadPins(points);
  for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
    assert.ok(Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y) >= M.PIN - 1, `${i} and ${j} overlap`);
  }
  spots.forEach((spot, i) => assert.ok(Math.hypot(spot.x - points[i].x, spot.y - points[i].y) < M.PIN * 2.5, `${i} strayed`));
  assert.deepEqual(spots[6], points[6], 'a pin with room stays exactly on its cinema');
  assert.match(K.read('island-map.js'), /hairline|leaders/, 'a moved pin keeps a hairline to its true spot');
});

test('pin labels never cover a pin or another label; one with no room is hidden, never drawn over', () => {
  const spots = [{id:'a', x:100, y:100}, {id:'b', x:140, y:100}, {id:'c', x:100, y:140}, {id:'d', x:380, y:100}];
  const sizes = new Map(spots.map(spot => [spot.id, {w:80, h:24}]));
  const tags = M.placeTags(spots, sizes, {width:400, top:0, bottom:400});
  const boxes = [...tags.values()].filter(Boolean);
  const pins = spots.map(spot => ({id:spot.id, x:spot.x - M.PIN / 2, y:spot.y - M.PIN / 2, w:M.PIN, h:M.PIN}));
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const [id, box] of tags) {
    if (!box) continue;
    assert.ok(box.x >= 4 && box.x + box.w <= 396, `${id} stays on the map`);
    assert.ok(!pins.some(pin => pin.id !== id && overlap(pin, box)), `${id} covers a pin`);
    assert.ok(!boxes.some(other => other !== box && overlap(other, box)), `${id} covers a label`);
  }
  assert.ok(tags.get('d'), 'the pin at the right edge still gets its label, on its left');
});

test('pin labels give the next start time; with a movie open, its price; a pin\'s spoken name says it all', () => {
  const home = K.page('').pins();
  const icon = home.get('icon-bali-xxi');
  assert.match(icon.time, /^\d\d:\d\d$/);
  assert.match(icon.label, /^\d+, Icon Bali XXI: .+ next at \d\d:\d\d$/);
  const movie = K.page(`?movie=${DUNE}`).pins();
  const on = [...movie.values()].filter(pin => pin.on);
  assert.ok(on.length > 0 && on.every(pin => /^Rp/.test(pin.sub) || pin.done), 'a movie\'s pins carry its price');
  assert.ok([...movie.values()].some(pin => !pin.on && /: not showing Dune: Part Three$/.test(pin.label)), 'others say it is not showing there');
});

test('the listings render without the map: the view, the pins and the footer need no map library', () => {
  const p = K.page('');
  assert.ok(K.rows(p.view()).length >= 12, 'every cinema is listed');
  assert.ok(p.pins().size >= 12);
  assert.match(K.squash(p.footer()), /\S/);
  assert.equal(typeof globalThis.maplibregl, 'undefined');
});

// ---------- trailer stills ----------
test('trailer stills come from the site after the page has loaded, and a missing one leaves the card as it was', () => {
  const p = K.page('?movie=' + DUNE);
  const images = () => K.findAll(p.view(), node => node.tag === 'img');
  assert.equal(images().length, 0, 'no image on the first paint');
  p.store.setUi({stills:true});
  assert.equal(images().length, 1);
  for (const image of images()) {
    assert.match(image.props.src, /^\.\/stills\/[A-Za-z0-9_-]{11}\.jpg$/, 'the site\'s own copy');
    assert.equal(image.props.loading, 'lazy');
    assert.equal(image.props.alt, '', 'decorative: the title is beside it');
    const removed = [];
    image.props.onerror({currentTarget:{remove:() => removed.push(true)}});
    assert.equal(removed.length, 1, 'a still that fails to load is removed');
  }
  const app = K.read('app.js');
  assert.match(app, /await loadMovies\(\);\s*showStills\(\);\s*requestMap\(\);/, 'after the listings have rendered, and asked for before the map library');
  assert.match(app, /function showStills\(\) \{\s*requestAnimationFrame\(\(\) => setTimeout\(\(\) => store\.setUi\(\{stills:true\}\)\)\);/, 'after the next paint, never on the first one');
  assert.match(K.read('.gitignore'), /^stills\/$/m, 'stills are fetched at deploy, never committed');
  assert.match(K.read('.github/workflows/pages.yml'), /node scripts\/fetch_stills\.cjs _site\s*\n\s*#[^\n]*\n\s*node scripts\/minify_site\.cjs _site/);
});

function jpeg(size) { const bytes = Buffer.alloc(size, 7); bytes[0] = 0xff; bytes[1] = 0xd8; return bytes; }
function response(bytes, {status = 200, type = 'image/jpeg'} = {}) {
  return {ok:status < 400, status, headers:{get:() => type}, arrayBuffer:async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)};
}
test('the deploy saves one still per listed trailer, and skips anything that is not a real still without failing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bcm-stills-'));
  try {
    const movie = (id, trailerYouTubeId) => ({id:`claude-test/${id}`, title:`CLAUDE-TEST-DELETE-ME ${id}`, trailerYouTubeId});
    fs.writeFileSync(path.join(dir, 'showtimes.json'), JSON.stringify({movies:[movie('ok', 'AAAAAAAAAAA'), movie('tiny', 'BBBBBBBBBBB'), movie('html', 'CCCCCCCCCCC'),
      movie('down', 'DDDDDDDDDDD'), movie('bad-id', 'not an id'), movie('none')]}));
    fs.writeFileSync(path.join(dir, 'showtimes-next.json'), JSON.stringify({movies:[movie('again', 'AAAAAAAAAAA'), movie('throws', 'EEEEEEEEEEE')]}));
    assert.deepEqual(trailerIds(dir), ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC', 'DDDDDDDDDDD', 'EEEEEEEEEEE'], 'each valid trailer once');
    const asked = [];
    const fetchImpl = async url => {
      asked.push(url);
      const id = url.split('/')[4];
      if (id === 'AAAAAAAAAAA') return response(jpeg(9000));
      if (id === 'BBBBBBBBBBB') return response(jpeg(900)); // YouTube's grey placeholder
      if (id === 'CCCCCCCCCCC') return response(Buffer.from('<html>'.repeat(900)), {type:'text/html'});
      if (id === 'DDDDDDDDDDD') return response(jpeg(9000), {status:404});
      throw new Error('network down');
    };
    const logs = [];
    const saved = await fetchStills(dir, {fetchImpl, log:line => logs.push(line)});
    assert.deepEqual(saved, ['AAAAAAAAAAA']);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'stills')), ['AAAAAAAAAAA.jpg']);
    assert.equal(asked[0], stillUrl('AAAAAAAAAAA'));
    assert.match(stillUrl('AAAAAAAAAAA'), /^https:\/\/i\.ytimg\.com\/vi\/AAAAAAAAAAA\/mqdefault\.jpg$/, '320×180, the rail\'s size');
    assert.equal(logs.at(-1), 'trailer stills: 1 of 5 saved');
  } finally {
    fs.rmSync(dir, {recursive:true, force:true});
  }
});

// ---------- the first screen ----------
test('the first screen is the map with the island\'s list as its legend: numbered rows by area, pins after the list', () => {
  const html = K.read('index.html');
  assert.ok(html.indexOf('id="sheet"') < html.indexOf('id="stage"'), 'the list comes before the map in reading order');
  assert.match(html, /<a class="skip" href="#view">Skip to listings<\/a>/, 'a skip link jumps past the header to the listings');
  const p = K.page('');
  const numbers = K.rows(p.view()).map(row => Number(K.squash(K.byClass(row, 'badge')[0])));
  assert.deepEqual([...numbers].sort((a, b) => a - b), K.json('cinemas.json').cinemas.map(cinema => cinema.number).sort((a, b) => a - b), 'each pin number once');
  const areas = K.byClass(p.view(), 'meta').map(K.squash);
  assert.deepEqual([...new Set(areas)].slice(0, 2), ['Kuta', 'Sunset Road']);
});

test('no Book or Buy link anywhere: the page shows listings, never ticket availability', () => {
  const words = ['', `?movie=${DUNE}`, '?cinema=beachwalk-xxi', '?day=tomorrow'].map(query => K.squash(K.page(query).view())).join(' ')
    + K.read('index.html').replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(words, /\b(?:Book|Buy)(?: now| tickets?)?\b/);
  assert.doesNotMatch(words, /\b(?:seats? left|sold out|available seats?)\b/i);
});

test('a damaged listing can never put a script address in a link: outside links are https only', () => {
  const today = K.json('showtimes.json');
  const data = K.realData({today:{...today, movies:today.movies.map(movie => (movie.id === DUNE ? {...movie, url:'javascript:alert(1)//'} : movie))}});
  const view = K.page(`?movie=${DUNE}`, {data}).view();
  assert.deepEqual(K.findAll(view, node => node.tag === 'a' && !/^(?:https:\/\/|\?|https:\/\/arthur-freedom)/.test(node.props.href || '')).map(node => node.props.href), []);
  assert.match(K.squash(K.byClass(view, 'lang-line')[0]), /Listing ↗$/, 'the words stay, as plain text');
});

// ---------- polish after the first live look (18 Dec 2026) ----------
test('an outside link keeps its ↗ on the same line as its last word', () => {
  // Seen live at 1440 px: "JadwalNonton listing" ended one line and its ↗ sat alone on the next.
  // The movie page links its language source and JadwalNonton; the cinema page links Check listing.
  for (const [query, count] of [[`?movie=${DUNE}`, 2], ['?cinema=icon-bali-xxi', 1]]) {
    const links = K.findAll(K.page(query).view(), node => node.tag === 'a' && K.text(node).endsWith('↗'));
    assert.ok(links.length >= count, `${query} shows its outside links`);
    for (const link of links) assert.match(K.text(link), /\S\u00a0↗$/, `"${K.text(link)}" joins its ↗ with a no-break space`);
  }
});

// The few PNG bits these icons use: 8-bit RGB, RGBA or palette, every row filter.
function decodePng(file) {
  const zlib = require('node:zlib');
  const buf = fs.readFileSync(file), idat = [];
  let pos = 8, width = 0, height = 0, colorType = -1, palette = null;
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); assert.equal(data[8], 8, 'an 8-bit PNG'); colorType = data[9]; }
    if (type === 'PLTE') palette = data;
    if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const bpp = {2:3, 3:1, 6:4}[colorType];
  assert.ok(bpp, `PNG colour type ${colorType} is RGB, palette or RGBA`);
  const stride = width * bpp, raw = zlib.inflateSync(Buffer.concat(idat)), out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= bpp && y ? out[(y - 1) * stride + x - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      out[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]) & 255;
    }
  }
  const pixel = (x, y) => colorType === 3 ? [...palette.subarray(out[y * stride + x] * 3, out[y * stride + x] * 3 + 3)] : [...out.subarray(y * stride + x * bpp, y * stride + x * bpp + 3)];
  return {width, height, pixel};
}
const near = (rgb, hex) => rgb.every((v, i) => Math.abs(v - parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)) <= 8);

test('the home-screen and share icons wear the Island colours, not the old green', () => {
  for (const size of [192, 512]) {
    const icon = decodePng(path.join(__dirname, '..', 'icons', `icon-${size}.png`));
    assert.deepEqual([icon.width, icon.height], [size, size]);
    // Full bleed for "maskable": sea-teal to the corners, the amber disc inside the safe zone.
    assert.ok(near(icon.pixel(0, 0), '#0f3a45'), `icon-${size} corner is sea-teal, got rgb(${icon.pixel(0, 0)})`);
    assert.ok(near(icon.pixel(size / 2, Math.round(size * 9 / 32)), '#ffb547'), `icon-${size} disc is projector amber, got rgb(${icon.pixel(size / 2, Math.round(size * 9 / 32))})`);
  }
  assert.doesNotMatch(K.read('index.html'), /og:image:alt" content="[^"]*green/i, 'the share image text no longer says green');
});

// ---------- the way back (owner, 18 Dec 2026, on the Dune page: "how do i go back to all movies or all cinemas etc?!") ----------
const cssBlock = (css, selector) => (css.match(new RegExp(`(^|\\n)${selector.replace(/[.#]/g, '\\$&')} \\{([^}]*)\\}`)) || [])[2] || '';

test('a movie or cinema page opens with its way back first, drawn as a button, not as a line of text', () => {
  for (const [query, label] of [[`?movie=${DUNE}`, '← All movies'], ['?cinema=icon-bali-xxi', '← All cinemas'], [`?movie=${DUNE}&cinema=icon-bali-xxi`, '← Dune: Part Three']]) {
    const first = K.page(query).view().children.find(node => node && typeof node === 'object');
    assert.ok(K.hasClass(first, 'view-nav'), `${query}: the view starts with its way back`);
    const back = K.findAll(first, node => node.tag === 'a' && K.hasClass(node, 'back'));
    assert.equal(back.length, 1);
    assert.equal(K.squash(back[0]), label);
  }
  assert.equal(K.byClass(K.page('').view(), 'view-nav').length, 0, 'the home view has nowhere to go back to');
  const back = cssBlock(K.read('style.css'), '.back');
  assert.match(back, /border: 1px solid/, 'the way back has a button outline');
  assert.match(back, /background: var\(--/, 'the way back has a button fill');
  assert.match(back, /border-radius: 999px/, 'the way back is a pill like the other buttons');
});

test('on a wide screen the way back stays at the top of the panel while you scroll the list', () => {
  const css = K.read('style.css'), wide = css.slice(css.indexOf('@media (min-width: 960px)'));
  const nav = cssBlock(wide.replace(/\n  /g, '\n'), '.view-nav');
  assert.match(nav, /position: sticky;/);
  assert.match(nav, /top: calc\(var\(--topbar-h\) - var\(--sheet-top-pad\)\);/, 'it sticks just under the title bar, never behind it (the offset counts from inside the panel padding)');
  assert.match(wide, /padding: var\(--sheet-top-pad\) 18px 24px;/, 'the panel padding and the sticky offset use the same number');
  assert.match(nav, /background: var\(--paper\)/, 'rows scrolling under it stay hidden');
});

test('on a phone the bar under the small map has the same way back, so it is never a scroll away', () => {
  assert.match(K.read('index.html'), /<div id="context-bar"[^>]*><button id="context-back" type="button" tabindex="-1" hidden aria-label="Back">←<\/button><strong id="context-what">/);
  const app = K.read('app.js');
  assert.match(app, /\$\('context-back'\)\.addEventListener\('click', \(\) => \$\('view'\)\.querySelector\('a\.back'\)\?\.click\(\)\);/, 'it does exactly what the page\'s own way back does');
  assert.match(app, /\$\('context-back'\)\.hidden = !back;/, 'hidden on the home view');
  assert.match(app, /\$\('context-back'\)\.setAttribute\('aria-label', back\.textContent\.replace\(\/\^←\\s\*\/, ''\)\)/, 'it is named for where it goes');
  assert.match(K.read('island-map.js'), /\$\('context-back'\)\.tabIndex = porthole \? 0 : -1;/, 'reachable by keyboard only while the bar shows');
});

// ---------- polish review (owner, 18 Dec 2026: "do u think its polished and finished?", the timeline "very confusing",
// "i do hold issue with some of the fonts/sizes", "people can't filter anymore by the official labels like IMAX?") ----------
const LATE = K.at('2026-12-18', '23:50');
const css = () => K.read('style.css');
const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const token = name => css().match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))[1];

test('a cinema page lists its movies and times, with no timeline chart to decode', () => {
  for (const now of [NOW, LATE]) assert.equal(K.byClass(K.page('?cinema=icon-bali-xxi', {now}).view(), 'timeline').length, 0);
  assert.doesNotMatch(css(), /\.timeline|\.tl-/, 'no leftover timeline styles');
});

test('one plain sans-serif font: no serif, no italics, no tracked capitals', () => {
  assert.doesNotMatch(css() + K.read('index.html') + K.read('404.html'), /Fraunces/, 'no page asks for the removed serif font');
  assert.deepEqual(fs.readdirSync(path.join(__dirname, '..', 'fonts')).filter(name => /fraunces/i.test(name)), []);
  assert.doesNotMatch(css(), /italic/, 'nothing is set in italics');
  assert.doesNotMatch(css(), /text-transform: uppercase/, 'labels are sentence case');
  assert.doesNotMatch(K.read('index.html'), /<em>/, 'no italic words in the title');
  assert.match(K.read('index.html'), /<span id="clock-live" class="live" hidden>Now<\/span>/, 'the live badge is written in sentence case, not left lower-case');
  assert.doesNotMatch(K.read('island-views.js'), /h\('em'/, 'no italic words in the views');
});

test('text is big enough and dark enough to read: nothing under 12 px, reading text at 13 px or more, secondary text 6.5:1', () => {
  const sizes = [...css().matchAll(/font(?:-size)?:\s*(?:\d{3} )?([\d.]+)(px|rem)|font(?:-size)?:\s*(?:\d{3} )?var\(--(label|title)\)/g)]
    .map(([, size, unit, name]) => name ? parseFloat(css().split('--' + name + ':')[1]) * 16 : Number(size) * (unit === 'rem' ? 16 : 1));
  assert.ok(sizes.length > 40, 'the stylesheet was read');
  assert.deepEqual(sizes.filter(size => size < 12), [], 'no text under 12 px');
  assert.match(css(), /--label:\s*\.875rem/);
  assert.match(css(), /\.meta,[^{}]+\{[^}]*font-size:\s*var\(--label\)/);
  assert.match(cssBlock(css(), '.t'), /font:\s*\d+ 1rem/);
  assert.ok(contrast(token('muted'), token('paper')) >= 6.5, `secondary text contrast ${contrast(token('muted'), token('paper')).toFixed(2)}:1`);
});

test('a finished show reads "Done today" everywhere, once, and a done cinema\'s pin carries no label', () => {
  for (const query of ['', `?movie=${DUNE}`, '?cinema=icon-bali-xxi']) {
    const text = K.squash(K.page(query, {now:LATE}).view());
    assert.doesNotMatch(text, /No more today|none later/, `${query || 'home'} uses one wording`);
    assert.match(text, /Done today/, `${query || 'home'} says Done today`);
  }
  assert.equal(K.byClass(K.page('?movie=' + DUNE, {now:LATE}).view(), 'next').length, 0);
  const pins = [...K.page('', {now:LATE}).pins().values()];
  assert.ok(pins.some(pin => pin.done), 'late at night some cinemas are done');
  for (const pin of pins.filter(pin => pin.done)) assert.equal(pin.on, false, 'a done cinema\'s pin is quiet, with no label');
  assert.doesNotMatch(K.read('island-map.js'), /Done today/, 'the map never writes a Done today label');
});

test('pin labels on a wide screen name the movie in full short form, never cut mid-word', () => {
  const subs = [...K.page('').pins(true).values()].map(pin => pin.sub).filter(Boolean);
  assert.ok(subs.includes('Avengers'), `"Avengers: Doomsday" is labelled "Avengers", got ${JSON.stringify(subs)}`);
  for (const sub of subs) assert.doesNotMatch(sub, /…$/, `"${sub}" is not cut short`);
});

test('each cinema shows the remaining count and one next time, then opens its full schedule', () => {
  const p = K.page('?at=16:00');
  for (const row of K.rows(p.view())) {
    const link = K.find(row, node => node.tag === 'a');
    const id = new URL(link.props.href, K.BASE).searchParams.get('cinema');
    const starts = p.data.today.screenings.filter(s => s.cinemaId === id).flatMap(s => s.times).filter(t => t >= '16:00').sort();
    assert.equal(Number(K.squash(K.byClass(row, 'count')[0])), starts.length, id);
    assert.ok(K.squash(row).includes(starts[0] || 'Done today'));
    p.press(link.props['data-key']);
    assert.equal(K.byClass(p.view(), 't').filter(t => /\d\d:\d\d/.test(K.squash(t))).length, starts.length);
    p.history.back();
  }
});

test('the Big screen chip names IMAX, so people looking for IMAX find it', () => {
  const chip = K.find(K.page('').view(), node => node.tag === 'button' && /^seat:imax$/.test(node.props['data-key'] || ''));
  assert.ok(chip, 'there is a Big screen chip');
  assert.equal(K.squash(chip), 'IMAX');
  assert.match(chip.props['aria-label'], /^Big screen · IMAX, \d+ (movies?|cinemas?)$/);
});

test('cinema addresses read cleanly: no stray " ," and no wrong city tacked on the end', () => {
  for (const cinema of JSON.parse(K.read('cinemas.json')).cinemas) {
    assert.doesNotMatch(cinema.address || '', / ,|\. ,|,,/, `${cinema.id}: ${cinema.address}`);
    if (cinema.area !== 'Denpasar' && cinema.area !== 'Renon') assert.doesNotMatch(cinema.address || '', /, Denpasar$/, `${cinema.id} is not in Denpasar`);
  }
});

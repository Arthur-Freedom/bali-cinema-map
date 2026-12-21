'use strict';
// "should we be able to sort, filter that table too? ... filter on Format similar to Seats & screen so it's
// consistent and linked?" (owner, 18 Dec 2026). One vocabulary for rooms everywhere, one control for each choice.
// Island (18 Dec 2026): rows replace the comparison table at every width; the chips are still the only Seats & screen
// control and the Soonest / Cheapest / Nearest switch is the only sort.
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('./island_kit.cjs');

const utils = K.U;
const html = K.read('index.html');
const css = K.read('style.css');
const app = K.read('app.js');
const rule = selector => { const at = css.indexOf(`\n${selector} {`); assert.ok(at >= 0, selector); return css.slice(at, css.indexOf('}', at)); };
const today = K.realData().today;
const DUNE = '2026/dune-messiah';

// Every format string published in the 143 saved versions of showtimes.json up to 18 Dec 2026 (15 strings),
// plus whatever today's files list.
const HISTORY = ['VIP 2D', 'Regular 2D', 'Deluxe', 'Executive', 'Reguler 2D', 'Premiere 2D', 'IMAX 2D', 'Regular 3D', 'Premiere',
  'Regular - (Magnify8) 2D', 'Regular 2D,3D,Atmos', 'IMAX 3D Film', 'Special Film', 'Regular 2D,Atmos,', 'Regular 2D,Atmos'];
const savedFormats = () => {
  const formats = new Set(HISTORY);
  for (const file of ['showtimes.json', 'showtimes-next.json']) K.json(file).screenings.forEach(s => formats.add(s.format));
  return [...formats];
};
// Today's listings with Dune's screenings replaced by invented ones (CLAUDE-TEST prices end in 1, so no real row matches).
const screening = (cinemaId, format, price = 50001, movieId = DUNE) => ({movieId, cinemaId, format, price, times:['20:00', '22:00']});
function invented(screenings, {others = true} = {}) {
  const kept = others ? today.screenings.filter(s => s.movieId !== DUNE) : [];
  return K.realData({today:{...today, screenings:[...kept, ...screenings]}});
}
// "Doomsday" as it was listed on 18 Dec: three cinemas, big seats at two of them.
const DOOMSDAY = [screening('level-21-xxi', 'Premiere 2D', 100001), screening('level-21-xxi', 'Reguler 2D', 45001), screening('denpasar-cineplex', 'Executive', 30001),
  screening('denpasar-cineplex', 'Deluxe', 25001), screening('cinemaxx-lippo-mall-kuta', 'Regular 2D', 40001), screening('cinemaxx-lippo-mall-kuta', 'Regular 3D', 55001)];
const moviePage = (query = '', screenings = DOOMSDAY) => K.page(`?movie=${DUNE}${query}&at=19:00`, {data:invented(screenings)});

test('"Regular seats" includes XXI\'s regular rooms, which the source spells "Reguler"', () => {
  // 13 of today's 21 Avengers: Doomsday listings at 7 XXI cinemas were missing from "Regular seats".
  assert.equal(utils.matchesMovieType('Reguler 2D', 'regular'), true);
  assert.equal(utils.matchesMovieType('Reguler 2D', 'big-seats'), false);
});

test('every room ever listed gets exactly one plain kind; a room the site cannot name is "Other rooms", never lost', () => {
  const kinds = Object.keys(utils.SEAT_KINDS);
  assert.deepEqual(Object.values(utils.SEAT_KINDS), ['Big seats', 'Big screen', 'Regular seats', 'Other rooms']);
  for (const format of savedFormats()) {
    const matching = kinds.filter(kind => utils.matchesMovieType(format, kind));
    assert.equal(matching.length, 1, `${format} → ${matching.join(', ') || 'no kind'}`);
    assert.equal(matching[0], utils.roomKind(format).kind, `${format}: the filter and the row label agree`);
  }
  assert.equal(utils.roomKind('Special Film').kind, 'other');
  assert.equal(utils.roomKind('IMAX 3D Film').kind, 'imax');
  assert.equal(utils.roomKind('Executive').kind, 'big-seats');
});

test('Magnify8 is named for what it is: Cinépolis regular seats that vibrate', () => {
  assert.deepEqual(utils.roomKind('Regular - (Magnify8) 2D'), {kind: 'regular', room: 'magnify8', name: 'Magnify8 2D', note: 'seats vibrate', threeD: false});
  assert.equal(utils.roomKind('Reguler 2D').name, 'Regular 2D', 'the room name is spelled in English');
  assert.equal(utils.roomKind('Regular 3D').threeD, true);
});

test('show the actual room names in price order with one explanation per room', () => {
  const view = moviePage('&sort=price').view();
  const names = K.rows(view).map(row => K.byClass(row, 'room-name').map(K.squash));
  assert.deepEqual(names, [['Deluxe', 'Executive'], ['Regular 2D', 'Regular 3D'], ['Regular 2D', 'Premiere 2D']]);
  assert.equal(K.byClass(view, 'room-label').length, 6);
});

test('three unselected chips mean all seats, with counts by cinema and unavailable choices disabled', () => {
  const p = moviePage();
  const chips = K.byClass(p.view(), 'chip-kind');
  assert.deepEqual(chips.map(K.squash), ['Big seats', 'IMAX', 'Regular']);
  assert.deepEqual(chips.map(node => node.props['aria-label']), ['Big seats, 2 cinemas', 'Big screen · IMAX, 0 cinemas', 'Regular seats, 3 cinemas']);
  assert.ok(!chips.some(K.pressed));
  assert.equal(chips[1].props['aria-disabled'], 'true');
  p.press('seat:imax');
  assert.equal(p.state.experience, '');
  assert.equal(K.rows(p.view()).length, 3);
});

test('combining rooms is a union, survives sharing and clears with the last toggle', () => {
  const p = moviePage();
  p.press('seat:big-seats');
  assert.equal(K.byClass(p.view(), 'room-label').length, 2);
  p.press('seat:regular');
  assert.equal(K.byClass(p.view(), 'room-label').length, 6);
  const shared = K.page(p.location.href, {data:p.data});
  assert.deepEqual(K.byClass(shared.view(), 'chip-kind').filter(K.pressed).map(K.squash), ['Big seats', 'Regular']);
  shared.press('seat:big-seats');
  assert.equal(K.byClass(shared.view(), 'room-label').length, 4);
  shared.press('seat:regular');
  assert.equal(new URL(shared.location.href).searchParams.has('experience'), false);
});

test('chain menu narrows only Big seats, retaining regular screenings', () => {
  const p = moviePage('&experience=regular');
  assert.equal(K.byKey(p.view(), 'chains'), null);
  p.press('seat:big-seats');
  assert.ok(K.pressed(K.byKey(p.view(), 'all-chains')));
  assert.equal(K.byKey(p.view(), 'seat:vip').props.disabled, true);
  p.press('seat:premiere');
  assert.equal(K.byClass(p.view(), 'room-label').length, 5);
  assert.ok(K.pressed(K.byKey(p.view(), 'seat:big-seats')));
  assert.ok(K.pressed(K.byKey(p.view(), 'seat:premiere')));
  p.press('all-chains');
  assert.equal(K.byClass(p.view(), 'room-label').length, 6);
  p.press('seat:big-seats');
  assert.equal(p.state.experience, 'regular');
});

test('all archived and current labels resolve to a single room guide entry', () => {
  const titles = [...html.matchAll(/<summary><span>([^<]+)<\/span>/g)].map(m => m[1]);
  for (const format of savedFormats()) {
    assert.equal(titles.filter(title => title === utils.roomKind(format).name).length, 1, format);
  }
  assert.match(html, /Leather armchairs · Denpasar Cineplex/);
  assert.match(html, /leather armchairs with cupholders/);
  assert.equal(K.S.EXPERIENCES.executive, 'Denpasar Cineplex Executive');
  assert.doesNotMatch(html, /sofa|not recliners|no served food/i);
});

test('a room explanation reuses the guide and links to exact matches across Bali', () => {
  const p = moviePage('', [screening('cinemaxx-sidewalk-jimbaran', 'Regular - (Magnify8) 2D')]);
  p.data.rooms = new Map([['Magnify8 2D', {description:'Test guide entry', photos:new Map([[undefined, {href:'https://example.org/claude-test.jpg', label:'Photo example'}]])}]]);
  const room = K.byClass(p.view(), 'room-label')[0];
  assert.match(K.squash(room), /Magnify8 2DSeats vibrate/);
  p.press(room.props['data-key']);
  const definition = K.byClass(p.view(), 'room-definition')[0];
  assert.match(K.squash(definition), /Test guide entry/);
  const photo = K.find(definition, node => node.props?.href === 'https://example.org/claude-test.jpg');
  assert.equal(K.squash(photo), 'Photo example');
  const href = K.find(definition, node => node.tag === 'a').props.href;
  const results = K.page(href, {data:p.data});
  assert.equal(results.state.format, 'Magnify8 2D');
  assert.equal(results.state.movie, '');
  assert.ok(K.rows(results.view()).length > 0);
  assert.ok(K.rows(results.view()).every(row => /Cinépolis/.test(K.rowName(row))));
  results.press('remove-format');
  assert.equal(results.state.format, '');
});

test('previously unseen rooms stay visible and filterable', () => {
  const p = moviePage('', [...DOOMSDAY, screening('level-21-xxi', 'Mystery theatre')]);
  p.press('seat:other');
  assert.deepEqual(K.byClass(p.view(), 'room-name').map(K.squash), ['Mystery theatre']);
});

test('time order keeps every session, including same-time starts, and survives a reload', () => {
  const p = moviePage();
  p.act.open({cinema:'level-21-xxi', movie:''});
  const starts = page => K.byClass(page.view(), 't').map(n => K.squash(n).match(/\d\d:\d\d/)?.[0]).filter(Boolean);
  const times = starts(p);
  assert.ok(times.length >= 4);
  p.press('view-order');
  assert.equal(new URL(p.location.href).searchParams.get('by'), 'time');
  assert.deepEqual(starts(p), times.slice().sort());
  assert.deepEqual(starts(K.page(p.location.href, {data:p.data})), starts(p));
  p.press('view-order');
  assert.deepEqual(starts(p), times);
});

test('the chips are the only Seats & screen control: no select, at any width or state', () => {
  assert.doesNotMatch(html, /id="movie-type"|for="movie-type"|id="movie-select"/, 'no seats select and no movie select');
  for (const query of ['', `?movie=${DUNE}`, `?movie=${DUNE}&experience=big-seats`]) {
    const view = K.page(query).view();
    assert.equal(K.findAll(view, node => K.squash(node) === 'Seats & screen' && node.tag !== 'div').length, 1, query || 'home');
    assert.deepEqual(K.findAll(view, node => node.tag === 'select').map(node => node.props['data-key']), ['language'], 'the only select is the spoken language');
  }
});

function tapHeight(selector) {
  const drawn = Number((rule(selector).match(/min-height: (\d+)px/) || [])[1] || 0);
  const at = css.indexOf(`\n${selector}::after {`);
  const ring = at < 0 ? 0 : (css.slice(at, css.indexOf('}', at)).match(/inset: -(\d+)px/) || [])[1];
  return drawn + 2 * Number(ring || 0);
}
test('chips and the sort switch are full-size controls (44 px tap boxes)', () => {
  assert.ok(tapHeight('.chip') >= 44, `.chip: ${tapHeight('.chip')}`);
  assert.ok(tapHeight('.seg button') >= 44, `.seg button: ${tapHeight('.seg button')}`);
});

test('after a chip or Sort change, the chips and the first results stay on screen; the page never jumps to the top', () => {
  const source = app.slice(app.indexOf('function keepResultsInView('), app.indexOf('function closeMapIfOpen('));
  const run = (controlsTop, firstTop, isWide = false) => {
    const scrolled = [];
    const controls = {getBoundingClientRect:() => ({top:controlsTop}), scrollIntoView:options => scrolled.push(options)};
    const first = {getBoundingClientRect:() => ({top:firstTop})};
    const document = {querySelector:selector => (selector.startsWith('#view .controls') ? controls : first)};
    const $ = () => ({getBoundingClientRect:() => ({top:0, bottom:900})});
    new Function('document', '$', 'wide', 'innerHeight', 'PORTHOLE_COVER', 'RESULT_PEEK', 'behavior', `${source}\nreturn keepResultsInView;`)(
      document, $, () => isWide, 844, 172, 96, () => 'instant')();
    return scrolled;
  };
  assert.deepEqual(run(300, 500), [], 'already in view: nothing moves');
  assert.deepEqual(run(700, 882), [{block:'start', behavior:'instant'}], 'the first result fell below the phone screen');
  assert.deepEqual(run(40, 300), [{block:'start', behavior:'instant'}], 'the chips went under the porthole');
  assert.match(app, /settled:keepResultsInView/, 'every filter, chip and sort change runs it');
  assert.match(rule('.controls'), /scroll-margin-top: calc\(var\(--porthole\) \+ 52px\);/, 'phones stop it under the porthole and context bar');
});

test('area labels use the source records and leave out the street address', () => {
  for (const cinema of K.realData().cinemas) {
    const page = K.page('?cinema=' + cinema.id);
    const title = K.squash(K.byId(page.view(), 'view-title'));
    assert.ok(title.endsWith(' · ' + cinema.area), title);
    assert.equal(title.split(cinema.area).length, 2);
    if (cinema.address) assert.ok(!K.squash(page.view()).includes(cinema.address));
  }
});

test('source and refresh details stay in the info disclosure on all three pages', () => {
  for (const query of ['', '?movie=' + DUNE, '?cinema=icon-bali-xxi']) {
    const p = K.page(query);
    assert.ok(K.find(p.view(), n => n.props.popovertarget === 'honest'));
    assert.doesNotMatch(K.squash(p.view()), /schedules checked|live seat availability/);
    assert.match(K.squash(p.footer()), /Source: JadwalNonton .*schedules checked .*refreshed/);
    assert.match(K.squash(p.footer()), /live seat availability/);
  }
});

test('every matching movie has a visible showtimes link, without an expansion step', () => {
  for (const query of ['', '?day=tomorrow']) {
    const p = K.page(query);
    const movies = K.V.model(p.ctx()).listing.movies;
    const rail = K.byClass(p.view(), 'rail')[0];
    assert.equal(K.byKey(rail, 'more-movies'), null);
    assert.equal(rail.children.length, movies.length);
    for (const movie of movies) {
      const row = rail.children.find(item => K.byKey(item, 'movie:' + movie.id));
      assert.ok(row && !row.props.hidden, movie.title);
      const link = K.byKey(row, 'movie:' + movie.id);
      assert.equal(link.tag, 'a');
      assert.equal(new URL(link.props.href, K.BASE).searchParams.get('movie'), movie.id);
    }
    p.press('movie:' + movies.at(-1).id);
    assert.equal(p.state.movie, movies.at(-1).id);
  }
});

test('home previews use local images, open the corresponding trailer only on play and keep the schedule', () => {
  const p = K.page();
  const offsite = view => K.findAll(view, node => node.tag === 'iframe');
  assert.equal(K.findAll(p.view(), n => n.tag === 'img').length, 0);
  p.store.setUi({stills:true});
  const rail = K.byClass(p.view(), 'rail')[0];
  assert.equal(offsite(rail).length, 0);
  for (const movie of p.data.today.movies) {
    const play = K.byKey(rail, 'preview:' + movie.id);
    assert.equal(play?.tag, 'button', movie.title);
    assert.equal(play.props['aria-label'], 'Play trailer: ' + movie.title);
    assert.equal(K.find(play, n => n.tag === 'img').props.src, './stills/' + movie.trailerYouTubeId + '.jpg');
    let video;
    p.act.preview = (title, player) => { assert.equal(title, movie.title); video = player; };
    p.press('preview:' + movie.id);
    assert.ok(offsite(video)[0].props.src.startsWith('https://www.youtube.com/embed/' + movie.trailerYouTubeId + '?'));
    assert.equal(p.state.movie, '');
  }
});

test('a missing or invalid trailer never hides the movie or adds a broken play button', () => {
  const data = K.realData();
  const movies = data.today.movies.map((m,i) => ({...m, trailerYouTubeId:i ? null : '../invalid'}));
  const p = K.page('', {data:{...data,today:{...data.today,movies}}});
  p.store.setUi({stills:true});
  const rail = K.byClass(p.view(), 'rail')[0];
  assert.equal(K.findAll(rail, n => ['button','img','iframe'].includes(n.tag)).length, 0);
  assert.equal(K.findAll(rail,n => n.tag === 'a').length, movies.length);
});

test('the packaged schedules always reconcile the show counts with their source times', () => {
  for (const file of ['showtimes.json', 'showtimes-next.json']) {
    const listing = K.json(file);
    if (!listing.screenings.length) continue;
    const data = K.realData({today:listing, nextDay:null});
    const p = K.page('', {data, now:K.at(listing.date, '09:00')});
    for (const row of K.rows(p.view())) {
      const cinema = row.props['data-cinema'];
      const starts = listing.screenings.filter(s => s.cinemaId === cinema).flatMap(s => s.times);
      assert.equal(Number(K.squash(K.byClass(row, 'count')[0])), starts.filter(t => t > '09:00').length, cinema + ' at the live clock');
    }
  }
});

test('the compact map clips at its rendered height and updates when a cinema opens', () => {
  const source = K.read('island-map.js');
  assert.match(source, /stageHeight = \(\) => \$\('map'\)\.offsetHeight/);
  assert.match(source, /\.observe\(\$\('map'\)\)/);
  assert.match(css, /body:has\(\.place-head\) \{\s*--stage-h:/);
});

test('a cinema with one price and language shows each just once', () => {
  const data = invented([screening('level-21-xxi', 'Regular 2D'), screening('level-21-xxi', 'IMAX 2D')], {others:false});
  const view = K.page('?cinema=level-21-xxi', {data}).view();
  assert.match(K.squash(K.byClass(view, 'schedule-heading')[0]), /4 shows · English · Rp50\.001/);
  assert.equal(K.byClass(view, 'price').length, 0);
  assert.equal(K.byClass(view, 'film-language').length, 0);
});

test('cinema controls stay visible before, during and after seat filtering, even for zero matches', () => {
  const p = K.page('?cinema=icon-bali-xxi');
  const labels = () => K.byClass(p.view(), 'chip-kind').map(K.squash);
  const expected = ['Big seats','IMAX','Regular'];
  assert.deepEqual(labels(), expected);
  p.press('seat:imax');
  assert.deepEqual(labels(), expected);
  p.press('seat:imax');
  assert.equal(p.state.experience, '');
  assert.deepEqual(labels(), expected);
  p.choose('language','zz');
  assert.deepEqual(labels(), expected);
  assert.ok(K.byKey(p.view(),'language'));
});

test('every seats filter row opens the same searchable Room guide, including empty results', () => {
  for (const query of ['', '?cinema=icon-bali-xxi', '?movie=' + DUNE, '?experience=other']) {
    const strip = K.byClass(K.page(query).view(), 'filter-strip');
    assert.equal(strip.length, 1, query);
    const guide = K.byKey(strip[0], 'guide');
    assert.equal(guide.tag, 'button');
    assert.equal(guide.props.popovertarget, 'settings-menu');
    assert.equal(guide.props['aria-label'], 'Room guide');
    assert.equal(K.squash(guide), 'Room guide');
    assert.ok(K.byKey(strip[0], 'language'));
    assert.ok(K.byKey(strip[0], 'seat:imax'));
  }
  assert.equal((html.match(/id="room-guide"/g) || []).length, 1);
  assert.equal((html.match(/id="room-search"/g) || []).length, 1);
  assert.match(rule('.filter-strip'), /white-space:\s*nowrap/);
  assert.doesNotMatch(rule('.seats'), /flex-wrap:\s*wrap/);
  assert.match(rule('.chip-kind, .select-wrap'), /min-height:\s*var\(--touch\)/);
  assert.match(rule('.chip-kind::after'), /content:\s*none/, 'no protruding tap area to trigger a scrollbar');
  assert.doesNotMatch(rule('.select-wrap'), /\bborder:/, 'the native select fits the full wrapper height');
});

test('every guide entry offers an HTTPS photo or a clearly labelled gallery without downloading on load', () => {
  const guide = html.split('id="room-list"')[1].split('id="no-room"')[0];
  const entries = [...guide.matchAll(/<details[^>]*>[\s\S]*?<span>([^<]+)<\/span>([\s\S]*?)<\/details>/g)];
  const cinemas = K.realData().byId;
  assert.equal(entries.length, 12);
  assert.doesNotMatch(guide, /<img\b/);
  for (const [,name,entry] of entries) {
    const links = entry.match(/<a\b[^>]*>[^<]*<\/a>/g) || [];
    assert.ok(links.length, name);
    assert.match(entry, /photo/i, name);
    const ids = new Set();
    for (const link of links) {
      assert.match(link, /href="https:\/\/[^"]+" target="_blank" rel="noopener" referrerpolicy="no-referrer">[^<]*↗<\/a>/, name);
      const id = link.match(/data-cinema="([^"]+)"/)?.[1];
      if (id) assert.ok(cinemas.has(id), id);
      else assert.match(link, /example/i, name);
      assert.ok(!ids.has(id), 'ambiguous photo for ' + name + ' at ' + id);
      ids.add(id);
    }
    if (name === 'Special Film' || name.includes('Atmos')) assert.match(entry, /example/i, name);
  }
});

const premiereBranches = ['beachwalk-xxi', 'icon-bali-xxi', 'level-21-xxi', 'living-world-denpasar-xxi', 'tsm-xxi'];
function guideLinks(room) {
  const section = html.split('<span>' + room + '</span>')[1].split('</details>')[0];
  return [...section.matchAll(/<a\b([^>]+)>([^<]+)<\/a>/g)].map(([,attrs,label]) => ({
    id:attrs.match(/data-cinema="([^"]+)"/)?.[1], href:attrs.match(/href="([^"]+)"/)?.[1], label,
  }));
}

test('all five Premiere cinemas and all eleven standard rooms have separate, named photos', () => {
  const regular = [...premiereBranches, 'galeria-xxi', 'park-23-xxi', 'cinemaxx-lippo-mall-kuta',
    'lippo-plaza-sunset', 'cinemaxx-plaza-renon', 'cinemaxx-sidewalk-jimbaran'];
  const urls = new Set();
  for (const [room, branches] of [['Premiere 2D', premiereBranches], ['Regular 2D', regular]]) {
    const photos = guideLinks(room);
    for (const id of branches) {
      const matches = photos.filter(a => a.id === id);
      assert.equal(matches.length, 1, room + ' at ' + id);
      assert.match(matches[0].label, new RegExp(id.replace('cinemaxx-', '').split('-')[0], 'i'));
      assert.ok(!urls.has(matches[0].href), 'different rooms must not share a photo');
      urls.add(matches[0].href);
    }
  }
});

test('movie, cinema and time views use the venue of the actual screening, including Premiere aliases', () => {
  const id = 'level-21-xxi';
  const data = invented([screening(id, 'Premiere')], {others:false});
  const photos = new Map(premiereBranches.map(branch => [branch, {label:branch, href:'https://example.org/claude-test-' + branch}]));
  data.rooms = new Map([['Premiere 2D', {photos}]]);
  for (const query of ['?movie=' + DUNE, '?cinema=' + id, '?cinema=' + id + '&by=time']) {
    const p = K.page(query, {data});
    p.press(K.byClass(p.view(), 'room-label')[0].props['data-key']);
    const definition = K.byClass(p.view(), 'room-definition')[0];
    const photo = K.find(definition, node => node.props?.target === '_blank');
    assert.equal(photo?.props.href, photos.get(id).href, query);
    assert.equal(photo.props.referrerpolicy, 'no-referrer');
    assert.match(K.squash(photo), /level-21-xxi/);
  }
  photos.delete(id);
  const p = K.page('?movie=' + DUNE, {data});
  p.press(K.byClass(p.view(), 'room-label')[0].props['data-key']);
  const definition = () => K.byClass(p.view(), 'room-definition')[0];
  assert.ok(!K.find(definition(), node => node.props?.target === '_blank'), 'never silently use another cinema');
  photos.set(undefined, {label:'Example photo · CLAUDE-TEST',href:'https://example.org/claude-test-example'});
  assert.match(K.squash(definition()), /Example photo/);
});

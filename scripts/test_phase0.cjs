'use strict';
// Phase-0 promises from the makeover review (18 Dec 2026), kept through the island redesign (concept 3):
// 1. Back works: opening a movie or a cinema is a history step; Back restores it, with its filters and sort.
// 2. A link's sort=distance is kept: Nearest stays chosen and in the address, rows come soonest first until a
//    starting point exists, and one compact card offers your location, the map or an area centre (nine areas).
// 3. Started sessions are struck through as well as muted, wherever they show, the unfolded "N earlier" included.
// 4. Settings & help shows visitors Help only; the owner panels appear for the owner, reached by one small
//    "Owner sign-in" link. About says "Language not listed"; the footer says when listings refreshed.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const K = require('./island_kit.cjs');

const app = K.read('app.js'), html = K.read('index.html'), css = K.read('style.css');
const AVENGERS = '2026/avengers-doomsday', DUNE = '2026/dune-messiah';
const ruleBody = selector => {
  const at = css.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `style.css should have ${selector}`);
  return css.slice(at, css.indexOf('}', at));
};
function functionSource(name) {
  const at = app.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `app.js should define ${name}`);
  let depth = 0;
  for (let i = app.indexOf('{', at); i < app.length; i++) {
    if (app[i] === '{') depth++;
    if (app[i] === '}' && --depth === 0) return app.slice(at, i + 1);
  }
  throw new Error('unbalanced braces');
}
const param = (p, name) => new URL(p.location.href).searchParams.get(name);

// 1. History.
test('1. opening a movie and then a cinema are history steps; Back returns to the same movie, filters and sort', () => {
  const p = K.page('?at=15:00');
  p.press(`movie:${AVENGERS}`); // a card on the movie rail
  assert.equal(p.history.length, 2, 'opening a movie adds a history entry');
  p.press('seat:big-seats');
  p.press('sort:price');
  assert.equal(p.history.length, 2, 'Seats & screen and the sort only replace the entry');
  p.press('cinema:icon-bali-xxi'); // a row: the cinema's place page
  assert.equal(p.history.length, 3, 'opening a cinema adds a history entry');
  assert.equal(param(p, 'cinema'), 'icon-bali-xxi');
  p.history.back();
  assert.equal(p.state.cinema, '', 'Back leaves the cinema');
  assert.equal(p.state.movie, AVENGERS, 'and lands on the same movie');
  assert.equal(p.state.experience, 'big-seats', 'with the same seats');
  assert.equal(p.state.sort, 'price', 'and the same sort');
  assert.equal(K.squash(K.byId(p.view(), 'view-title')), 'Avengers: Doomsday');
  p.history.back();
  assert.equal(p.state.movie, '', 'Back again is the island');
  assert.equal(new URL(p.location.href).search, '?at=15:00', 'with its own address');
});

test('1. opening the same view twice does not stack a duplicate entry', () => {
  const p = K.page('');
  p.act.open({movie:DUNE});
  p.act.open({movie:DUNE});
  assert.equal(p.history.length, 2);
});

test('1. what changes the view pushes; filters, sort, the clock and the day replace', () => {
  const p = K.page(`?movie=${DUNE}`);
  for (const press of [() => p.press('seat:imax'), () => p.press('sort:price'), () => p.choose('language', 'en'), () => p.act.set({at:20 * 60}), () => p.act.day('tomorrow')]) {
    press();
    assert.equal(p.history.length, 1, 'only the entry is replaced');
  }
  p.press('back'); // "← All movies"
  assert.equal(p.history.length, 2, 'the back link is a view: it pushes');
  // Map pins open a cinema through the same action as a row.
  assert.match(app, /onSelect:id => act\.open\(\{cinema:id\}\)/);
  assert.match(app, /window\.addEventListener\('cinema:choose-movie',[\s\S]{0,300}?act\.open\(/, 'a movie from the new-movies notice pushes');
});

test('1. Back and Forward restore movie, filters, sort, clock and day from the address without pushing', () => {
  assert.match(app, /window\.addEventListener\('popstate', \(\) => \{[\s\S]{0,80}store\.restore\(\);/);
  const p = K.page('');
  p.act.open({movie:DUNE, experience:'imax', sort:'price', language:'en', at:19 * 60});
  p.history.back();
  assert.equal(p.state.movie, '');
  p.history.forward();
  assert.deepEqual([p.state.movie, p.state.experience, p.state.sort, p.state.language, p.state.at], [DUNE, 'imax', 'price', 'en', 19 * 60]);
  assert.equal(p.history.length, 2, 'restoring never pushes');
  const odd = K.page(`?movie=${DUNE}&day=tomorrow&language=<b>&sort=name`);
  assert.equal(odd.state.language, '', 'an invalid language is dropped');
  assert.equal(odd.state.day, 'tomorrow');
  assert.equal(odd.state.sort, 'time', 'a sort the page no longer offers falls back to Soonest');
});

// 2. Nearest without a starting point.
test('2. a link with sort=distance keeps Nearest chosen; rows come soonest first until a point is set', () => {
  const p = K.page(`?movie=${DUNE}&sort=distance`);
  const view = p.view();
  assert.ok(K.pressed(K.byKey(view, 'sort:distance')), 'Nearest stays pressed');
  assert.equal(param(p, 'sort'), 'distance', 'and stays in the address');
  const soonest = K.page(`?movie=${DUNE}&sort=time`);
  assert.deepEqual(K.rows(view).map(K.rowName), K.rows(soonest.view()).map(K.rowName), 'until then the rows are in Soonest order');
  assert.match(K.squash(K.byClass(view, 'order')[0]), /^\d+ shows · Soonest first until you pick a starting point$/);
});

test('2. one compact card asks "Nearest from where?" with your location, the map and nine area centres', () => {
  const card = K.find(K.page(`?movie=${DUNE}&sort=distance`).view(), node => K.hasClass(node, 'where'));
  assert.ok(card, 'the card is shown');
  assert.equal(K.findAll(card, node => node.tag === 'h3').length, 1);
  assert.equal(K.squash(K.find(card, node => node.tag === 'h3')), 'Nearest from where?');
  const buttons = K.findAll(card, node => node.tag === 'button').map(K.squash);
  assert.deepEqual(buttons, ['Use my location', 'Tap the map', 'Canggu', 'Seminyak', 'Kuta', 'Jimbaran', 'Nusa Dua', 'Uluwatu', 'Sanur', 'Denpasar', 'Ubud']);
  assert.deepEqual(K.S.AREAS.map(area => [area.name, area.lat, area.lng]), [['Canggu', -8.6478, 115.1385], ['Seminyak', -8.6913, 115.1682], ['Kuta', -8.7180, 115.1710],
    ['Jimbaran', -8.7900, 115.1600], ['Nusa Dua', -8.8000, 115.2300], ['Uluwatu', -8.8150, 115.0880], ['Sanur', -8.6880, 115.2620], ['Denpasar', -8.6560, 115.2160],
    ['Ubud', -8.5069, 115.2625]], 'each area keeps its centre; Uluwatu is added');
  // 44 px targets that do not overlap: 40 px chips, 4 px apart, each with a 2 px invisible margin.
  assert.match(ruleBody('.chip'), /min-height: 40px/);
  assert.match(css, /\n\.chip::after \{[^}]*inset: -3px -2px/);
  assert.match(ruleBody('.where-chips'), /gap: 4px/);
  assert.doesNotMatch(ruleBody('.where .chip'), /min-height|height:/, 'the card does not shrink its chips');
});

test('2. an area sets the starting point; rows go nearest first and say "straight line from the centre of" it', () => {
  const p = K.page(`?movie=${DUNE}&sort=distance`);
  p.press('area:kuta');
  assert.deepEqual([p.state.origin.kind, p.state.origin.name], ['area', 'Kuta']);
  assert.equal(param(p, 'from'), 'kuta', 'an area travels with the link');
  assert.equal(p.storage.getItem('bali-cinema-starting-area'), 'Kuta', 'and is remembered with its point');
  assert.deepEqual(JSON.parse(p.storage.getItem('bali-cinema-starting-point')), [115.171, -8.718]);
  const view = p.view();
  assert.equal(K.find(view, node => K.hasClass(node, 'where')), null, 'the card has done its job');
  assert.match(K.squash(K.byClass(view, 'order')[0]), /nearest first/);
  assert.match(K.squash(K.byClass(view, 'origin-line')[0]), /From Kuta \(area centre\) · straight lines/);
  const km = K.rows(view).map(row => Number(K.squash(K.find(row, node => K.hasClass(node, 'meta'))).match(/([\d.]+) km/)[1]));
  assert.deepEqual(km, [...km].sort((a, b) => a - b), 'rows in distance order, each with its distance');
  p.act.point(115.2, -8.7, 'your point on the map'); // a point from the map or your location
  assert.match(K.squash(K.byClass(p.view(), 'origin-line')[0]), /your point on the map · straight lines/);
  assert.equal(param(p, 'from'), null, 'a point never goes in the link');
  assert.equal(p.storage.getItem('bali-cinema-starting-area'), null);
});

test('2. the card never repeats itself: no idle sentence under it, and a location answer once', () => {
  const p = K.page(`?movie=${DUNE}&sort=distance`);
  const card = () => K.find(p.view(), node => K.hasClass(node, 'where'));
  assert.doesNotMatch(K.squash(card()), /Set a starting point|Until then/, 'the order line already says what happens until then');
  p.store.setUi({whereStatus:'Location access is off or blocked.'});
  assert.equal(K.squash(card()).match(/Location access is off or blocked\./g).length, 1);
  assert.equal(K.find(card(), node => node.props.role === 'status') !== null, true, 'said politely to screen readers');
});

// 3. Started sessions.
test('3. a showtime before now is struck through and muted, also inside the unfolded "N earlier"; the next one is lit', () => {
  const p = K.page(`?movie=${AVENGERS}`, {now:K.at('2026-12-18', '19:30')});
  const fold = K.findAll(p.view(), node => K.hasClass(node, 'fold'))[0];
  assert.match(K.squash(fold), /^\d+ earlier$/);
  assert.equal(fold.props['aria-expanded'], 'false');
  p.press(fold.props['data-key']);
  const opened = K.byKey(p.view(), fold.props['data-key']);
  assert.equal(opened.props['aria-expanded'], 'true');
  const times = K.find(p.view(), node => K.hasClass(node, 'times') && K.findAll(node, item => item === opened || item.props?.['data-key'] === fold.props['data-key']).length);
  const past = K.byClass(times, 'past');
  assert.ok(past.length > 0, 'the unfolded times are there');
  for (const chip of past) {
    assert.equal(chip.props.title, 'Already started');
    assert.match(K.squash(chip), /^\d\d:\d\d \(started\)$/, 'screen readers hear it too');
  }
  assert.equal(K.byClass(times, 'next').length, 1, 'the next showtime stays lit');
  const rule = ruleBody('.t.past');
  assert.match(rule, /text-decoration: line-through/, 'struck through');
  assert.match(rule, /color: var\(--muted\)/, 'and muted');
});

test('3. past means started by the real clock: a "Showing from" time later than now never hides started sessions as future', () => {
  const p = K.page(`?cinema=icon-bali-xxi&at=21:00`, {now:K.at('2026-12-18', '19:30')});
  const view = p.view();
  for (const chip of K.byClass(view, 't').filter(node => !K.hasClass(node, 'fold') && !K.hasClass(node, 'none'))) {
    const time = K.squash(chip).replace(/^Next: /, '').slice(0, 5);
    assert.ok(time >= '21:00', `${time} is folded under "N earlier" unless it starts from 21:00`);
  }
});

// 4. Settings & help.
const settings = html.slice(html.indexOf('id="settings-menu"'));
test('4. About says "Language not listed", never Unknown, and no longer points visitors at an owner button', () => {
  const about = settings.slice(settings.indexOf('<summary>About this map</summary>'));
  assert.doesNotMatch(about.slice(0, about.indexOf('</details>')), /Unknown/);
  assert.match(about, /Language not listed/);
  assert.doesNotMatch(about, /Sign in with GitHub” above/);
});

test('4. alerts start hidden; the footer has the listings time and one small Owner sign-in link', () => {
  assert.match(settings, /<details id="push-controls" class="push-controls" hidden>/, 'no flash of the owner alerts for visitors');
  assert.match(settings, /<details id="owner-controls" class="owner-controls" hidden>/);
  assert.equal((settings.match(/>Owner sign-in<\/a>/g) || []).length, 1, 'one Owner sign-in link');
  assert.match(settings, /Locations checked · 5 Oct 2026[\s\S]{0,80}<span id="listings-refreshed"/, 'the listings time sits next to Locations checked');
  const text = new Function(`${functionSource('listingsRefreshedText')}\nreturn listingsRefreshedText;`)();
  assert.equal(text('2026-12-18T03:35:00Z'), 'Listings refreshed 18\u00a0Dec,\u00a011:35\u00a0WITA', 'the time stays on one line');
  assert.match(app.slice(app.indexOf('async function loadMovies('), app.indexOf('window.CinemaData =')), /\$\('listings-refreshed'\)\.textContent = ` · \$\{listingsRefreshedText\(json\.refreshedAt\)\}`/);
});

// owner-refresh.js, booted as in scripts/test_owner_refresh.cjs.
const ownerSource = K.read('owner-refresh.js');
const settle = () => new Promise(resolve => setImmediate(resolve));
function storage(values = new Map()) { return {values, getItem: k => values.get(k) || null, setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k)}; }
async function bootOwner({local = storage()} = {}) {
  const elements = new Map(), site = 'https://arthur-freedom.github.io/bali-cinema-map/';
  const element = id => {
    if (!elements.has(id)) elements.set(id, {hidden: id === 'owner-controls' || id === 'push-controls' || id === 'owner-entry', disabled: false, textContent: '', handlers: {}, addEventListener(type, fn) { this.handlers[type] = fn; }});
    return elements.get(id);
  };
  const location = new URL(site);
  const window = {location, history: {replaceState() {}}, addEventListener() {}, dispatchEvent() {}};
  const fetch = async url => {
    if (url === './owner-refresh-config.json') return Response.json({serviceUrl: 'https://bali-cinema-owner-refresh.honeymooninbali.workers.dev'});
    if (url.endsWith('/api/session')) return Response.json({login: 'Arthur-Freedom', persistent: true});
    throw Error('Unexpected request');
  };
  vm.runInNewContext(ownerSource, {window, document: {getElementById: element}, location, localStorage: local, sessionStorage: storage(), URL, URLSearchParams, fetch, AbortSignal, Event, setTimeout, Date});
  await settle();
  return {window, elements};
}

test('4. a visitor sees no owner panel, only the small Owner sign-in link to GitHub sign-in', async () => {
  const visitor = await bootOwner();
  assert.equal(visitor.elements.get('owner-controls').hidden, true, 'Refresh movie data is hidden');
  assert.equal(visitor.window.CinemaOwner.present, false);
  const entry = visitor.elements.get('owner-entry');
  assert.equal(entry.hidden, false, 'Owner sign-in is shown');
  assert.match(entry.href, /^https:\/\/bali-cinema-owner-refresh\.honeymooninbali\.workers\.dev\/auth\/login/);
  entry.handlers.click();
  assert.equal(new URL(entry.href).searchParams.get('return'), 'https://arthur-freedom.github.io/bali-cinema-map/', 'sign-in returns to this page');
});

test('4. the owner, signed in on this device, sees Refresh movie data and no Owner sign-in link', async () => {
  const owner = await bootOwner({local: storage(new Map([['bali-cinema-owner-session', 'remembered.' + 'a'.repeat(43)]]))});
  assert.equal(owner.window.CinemaOwner.signedIn, true);
  assert.equal(owner.window.CinemaOwner.present, true);
  assert.equal(owner.elements.get('owner-controls').hidden, false);
  assert.equal(owner.elements.get('owner-entry').hidden, true);
});

// push-notifications.js, booted as in scripts/test_push_preferences.cjs.
async function bootAlerts(owner) {
  const elements = new Map();
  const make = () => ({hidden: false, disabled: false, checked: false, textContent: '', value: '', children: [], handlers: {}, attrs: {},
    addEventListener(type, fn) { this.handlers[type] = fn; }, replaceChildren(...nodes) { this.children = nodes; }, append(...nodes) { this.children.push(...nodes); },
    setAttribute(key, value) { this.attrs[key] = value; }, focus() {}});
  const element = id => { if (!elements.has(id)) elements.set(id, make()); return elements.get(id); };
  element('push-controls').hidden = Boolean(owner.present); // start opposite to the answer, so the script must set it
  const window = {CinemaShowtimes: require('../showtime-utils.js'), addEventListener() {},
    CinemaOwner: {...owner, async api() { return {publicKey: 'test', selectedLanguages: [], languages: ['en']}; }}};
  vm.runInNewContext(K.read('push-notifications.js'), {window, document: {getElementById: element, addEventListener() {}, createElement: make, createTextNode: text => ({textContent: text})},
    navigator: {userAgent: 'Test', platform: 'Test'}, matchMedia: () => ({matches: false}), localStorage: {getItem: () => null}, setTimeout, clearTimeout});
  await settle();
  return elements;
}

test('4. New-movie alerts show only for the owner', async () => {
  assert.equal((await bootAlerts({signedIn: false, present: false})).get('push-controls').hidden, true, 'hidden for a visitor');
  assert.equal((await bootAlerts({signedIn: false, present: true})).get('push-controls').hidden, false, 'shown while the owner is on this device');
  assert.equal((await bootAlerts({signedIn: true, present: true})).get('push-controls').hidden, false, 'shown when signed in');
});

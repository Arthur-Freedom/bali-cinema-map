'use strict';
// Phase-0 fixes from the makeover review (18 Dec 2026), each proven to fail on the code before it:
// 1. Back works: changing view, picking a movie and "Show on map" are history steps; Back restores them.
// 2. A link's sort=distance is kept: Nearest stays chosen and in the address, results show soonest first
//    until a starting point exists, and one line offers location, the map or an area centre.
// 3. Today's started sessions are struck through as well as muted.
// 4. Settings & help shows visitors Help only; the owner panels appear for the owner, reached by one
//    small "Owner sign-in" link. About says "Language not listed"; the footer says when listings refreshed.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('app.js'), html = read('index.html'), css = read('style.css');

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
function listenerSource(target, event) {
  const call = `${target}.addEventListener('${event}',`;
  const at = app.indexOf(call);
  assert.ok(at >= 0, `app.js should listen for ${event} on ${target}`);
  let depth = 0;
  for (let i = app.indexOf('{', at + call.length); i < app.length; i++) {
    if (app[i] === '{') depth++;
    if (app[i] === '}' && --depth === 0) return app.slice(at + call.length, i + 1);
  }
  throw new Error('unbalanced braces');
}
const ruleBody = selector => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `style.css should have ${selector}`);
  return css.slice(at, css.indexOf('}', at));
};

// A browser history: a list of entries and a pointer, as Back and Forward move it.
function fakeHistory(href) {
  const entries = [{url: href, state: null}];
  let at = 0;
  const location = {get href() { return entries[at].url; }};
  const history = {
    get state() { return entries[at].state; },
    get length() { return entries.length; },
    pushState(state, _title, url) { entries.splice(at + 1); entries.push({url: new URL(url, location.href).href, state}); at++; },
    replaceState(state, _title, url) { entries[at] = {url: new URL(url, location.href).href, state}; },
    back() { at--; return entries[at]; },
  };
  return {location, history};
}

// The real setView and updateMovieUrl, with the map and Compare panels as plain objects.
function viewHarness(href) {
  const {location, history} = fakeHistory(href);
  const panels = {};
  const element = id => (panels[id] ||= {hidden: false, attrs: {}, setAttribute(name, value) { this.attrs[name] = value; }});
  const movieSelect = {value: ''}, priceSort = {value: 'price'}, movieLanguage = {value: ''};
  const scope = {
    window: {location, history, clearTimeout() {}}, document: {getElementById: element},
    app: {classList: {toggle() {}}}, listing: {movies: []}, movieSelect, priceSort, movieLanguage, compareDay: 'today',
    updateTrailer() {}, setChoosing() {}, requestMap() {}, renderMapLabel() {}, map: null, movieExperience: () => '',
  };
  const body = `let comparing = false, returnToCompare = false, hovered = null, focused = null, labelPopup = null, labelExitTimer = null;
    ${functionSource('setView')}\n${functionSource('updateMovieUrl')}
    return {setView, updateMovieUrl, comparing: () => comparing};`;
  const fns = new Function(...Object.keys(scope), body)(...Object.values(scope));
  return {...fns, history, location, movieSelect, priceSort, panels};
}

test('1. Compare, picking a movie and Show on map are history steps; Back returns to the same comparison', () => {
  const page = viewHarness('https://example.test/bali-cinema-map/');
  page.setView('movies', true); // Compare movies
  assert.equal(page.history.length, 2, 'switching to Compare adds a history entry');
  page.movieSelect.value = 'test/claude-test-movie';
  page.updateMovieUrl(true); // a movie picked
  assert.equal(page.history.length, 3, 'picking a movie adds a history entry');
  page.priceSort.value = 'time';
  page.updateMovieUrl(); // Sort, chips and filters only replace
  assert.equal(page.history.length, 3, 'a sort change does not add an entry');
  page.setView('map', true); // Show on map from a Compare row
  assert.equal(page.history.length, 4, 'Show on map adds a history entry');
  assert.equal(new URL(page.location.href).search, '', 'the map view has a plain address');
  const back = page.history.back();
  assert.deepEqual(back.state, {view: 'movies'}, 'Back lands on Compare');
  assert.equal(new URL(back.url).searchParams.get('movie'), 'test/claude-test-movie', 'with the same movie');
  assert.equal(new URL(back.url).searchParams.get('sort'), 'time', 'and the same sort');
  // Back from the map hides it while a pin still has focus: its blur runs after the label popup was removed.
  assert.doesNotMatch(app, /labelPopup\?\.getElement\(\)\.contains/, 'a removed popup has no element; the blur must not throw');
});

test('1. pushing the same view and address twice does not stack a duplicate entry', () => {
  const page = viewHarness('https://example.test/bali-cinema-map/');
  page.setView('movies', true);
  page.setView('movies', true);
  assert.equal(page.history.length, 2);
});

test('1. the controls that change what you look at push; filters and sort replace', () => {
  assert.match(functionSource('switchView'), /setView\(view, true\)/, 'the Cinemas & map / Compare movies switch pushes');
  assert.match(listenerSource('movieSelect', 'change'), /updateMovieUrl\(true\)/, 'picking a movie in the picker pushes');
  assert.match(functionSource('renderFilmOverview'), /updateMovieUrl\(true\)/, 'picking a movie in the movie list pushes');
  assert.match(functionSource('venueCell'), /setView\('map', true\)/, 'Show on map pushes');
  assert.match(app, /addEventListener\('cinema:choose-movie',[\s\S]{0,400}?setView\('movies', true\)/, 'a film tapped in a cinema popup pushes');
  for (const [target, event] of [['movieLanguage', 'change'], ['priceSort', 'change']]) {
    assert.doesNotMatch(listenerSource(target, event), /updateMovieUrl\(true\)|setView\([^)]*true\)/, `${target} ${event} only replaces`);
  }
  assert.doesNotMatch(functionSource('chooseExperience'), /updateMovieUrl\(true\)/, 'Seats & screen chips only replace');
});

test('1. Back and Forward restore view, movie, filters, sort and day from the address without pushing', async () => {
  assert.match(app, /window\.addEventListener\('popstate', event => restoreFromHistory\(event\.state\)\)/);
  const run = async (href, state) => {
    const calls = [];
    const priceSort = {value: 'price'};
    const scope = {
      window: {location: {href}}, priceSort, showtimes: {}, SORTS: ['price', 'time', 'distance', 'name'], LANGUAGE_PARAM: /^(?:[a-z]{2,3}|unknown)$/,
      setMovieExperience: value => calls.push(['experience', value]),
      resolveDay: async day => ({day, problem: ''}),
      showDay: (...args) => calls.push(['showDay', ...args]),
      renderComparison: () => calls.push(['render']),
      setView: (...args) => calls.push(['setView', ...args]),
    };
    const restore = new Function(...Object.keys(scope), `let dayTicket = 0;\nasync ${functionSource('restoreFromHistory')}\nreturn restoreFromHistory;`)(...Object.values(scope));
    await restore(state);
    return {calls, sort: priceSort.value};
  };
  const compare = await run('https://example.test/?movie=test%2Fclaude-test-movie&sort=time&language=en&experience=big-seats', {view: 'movies'});
  assert.equal(compare.sort, 'time');
  assert.deepEqual(compare.calls, [['experience', 'big-seats'], ['showDay', 'today', '', 'test/claude-test-movie', 'en'], ['render'], ['setView', 'movies']],
    'restores the comparison, then shows it, without a push flag');
  const map = await run('https://example.test/', {view: 'map'});
  assert.deepEqual(map.calls.at(-1), ['setView', 'map']);
  assert.equal(map.sort, 'price', 'a plain address resets Sort');
  const oldLink = await run('https://example.test/?movie=test%2Fclaude-test-movie&day=tomorrow&language=<b>', null);
  assert.deepEqual(oldLink.calls.find(call => call[0] === 'showDay'), ['showDay', 'tomorrow', '', 'test/claude-test-movie', ''], 'an invalid language is dropped');
  assert.deepEqual(oldLink.calls.at(-1), ['setView', 'movies'], 'an entry with no saved view but link settings opens Compare');
});

// 2. Nearest without a starting point.
function sortChoice({origin = null, sort = 'distance'} = {}) {
  const elements = {};
  const element = id => (elements[id] ||= {hidden: false, textContent: ''});
  const option = {textContent: 'Nearest to me'};
  const priceSort = {value: sort, querySelector: () => option};
  const scope = {origin, priceSort, document: {getElementById: element}, renderSortHeads() {}, comparing: true, updateMovieUrl() {}};
  const extra = app.includes('function effectiveSort(') ? functionSource('effectiveSort') : 'function effectiveSort() { return priceSort.value; }';
  const fns = new Function(...Object.keys(scope), `let wantsNearest = false, lastSort = 'price';\n${extra}\n${functionSource('renderSortChoice')}\nreturn {renderSortChoice, effectiveSort};`)(...Object.values(scope));
  fns.renderSortChoice();
  return {priceSort, option, elements, effectiveSort: fns.effectiveSort};
}

test('2. a link with sort=distance keeps Nearest chosen; results show soonest first until a point is set', () => {
  const waiting = sortChoice();
  assert.equal(waiting.priceSort.value, 'distance', 'Sort still shows Nearest to me, so the address keeps sort=distance');
  assert.equal(waiting.option.textContent, 'Nearest to me', 'the option says what it is, without a note in brackets');
  assert.equal(waiting.elements['sort-hint'].hidden, false, 'the hint offers ways to set a starting point');
  assert.equal(waiting.effectiveSort(), 'time', 'until then the results are ordered soonest first');
  const set = sortChoice({origin: [115.171, -8.718]});
  assert.equal(set.effectiveSort(), 'distance', 'a starting point sorts by distance at once');
  assert.equal(set.elements['sort-hint'].hidden, true);
  assert.match(functionSource('renderComparison'), /groupOffersByCinema\(offers, effectiveSort\(\), distance\)/, 'results group by the effective order');
});

const AREAS = [['Canggu', -8.6478, 115.1385], ['Seminyak', -8.6913, 115.1682], ['Kuta', -8.7180, 115.1710], ['Jimbaran', -8.7900, 115.1600],
  ['Nusa Dua', -8.8000, 115.2300], ['Sanur', -8.6880, 115.2620], ['Denpasar', -8.6560, 115.2160], ['Ubud', -8.5069, 115.2625]];

test('2. the hint is one sentence with location, map and eight area-centre buttons', () => {
  const hint = html.match(/<div id="sort-hint"[\s\S]*?<\/div>\s*<\/div>/)?.[0] || html.match(/<p id="sort-hint"[\s\S]*?<\/p>/)[0];
  assert.equal(hint.match(/starting point/g).length, 1, 'one sentence about the starting point');
  assert.match(hint, /Nearest needs a starting point\./);
  assert.match(hint, /id="sort-use-location"[\s\S]*id="sort-choose-point"/);
  const buttons = [...hint.matchAll(/<button type="button" data-area="([^"]+)" data-lat="([^"]+)" data-lng="([^"]+)">([^<]+)<\/button>/g)]
    .map(([, area, lat, lng, text]) => [area, Number(lat), Number(lng), text]);
  assert.deepEqual(buttons.map(([area, lat, lng]) => [area, lat, lng]), AREAS, 'eight areas with their centre coordinates, in order');
  assert.ok(buttons.every(([area, , , text]) => area === text), 'each button says its area');
  assert.match(ruleBody('.sort-hint button'), /min-height: var\(--control-h\)/, 'hint buttons, area ones included, keep the 44 px touch target');
  assert.doesNotMatch(ruleBody('.sort-hint .sort-areas button'), /min-height|height:/, 'the quieter area buttons do not shrink it');
});

test('2. an area button sets the starting point and the results say "straight line from the centre of" it', () => {
  assert.match(app, /sortAreas\.addEventListener\('click'/);
  assert.match(listenerSource('sortAreas', 'click'), /setOrigin\(\[Number\(button\.dataset\.lng\), Number\(button\.dataset\.lat\)\], button\.dataset\.area\)/);
  const store = new Map();
  const calls = [];
  const sortHint = {hidden: false, contains: () => false};
  const scope = {
    localStorage: {setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k)},
    setChoosing() {}, renderOrigin: () => calls.push('renderOrigin'), ready: false, fit() {}, matched: () => [], cinemas: [],
    comparing: true, priceSort: {focus() {}}, returnFromChoosing() {},
    document: {activeElement: null, getElementById: () => sortHint},
  };
  const fns = new Function(...Object.keys(scope), `let origin = null, originArea = '';
    ${functionSource('setOrigin')}\n${functionSource('originLabel')}
    return {setOrigin, originLabel, state: () => ({origin, originArea})};`)(...Object.values(scope));
  fns.setOrigin([115.171, -8.718], 'Kuta');
  assert.deepEqual(fns.state(), {origin: [115.171, -8.718], originArea: 'Kuta'});
  assert.equal(store.get('bali-cinema-starting-area'), 'Kuta', 'the area is remembered with the point');
  assert.equal(fns.originLabel(), 'straight line from the centre of Kuta');
  fns.setOrigin([115.2, -8.7]); // a point from the map or location
  assert.equal(fns.originLabel(), 'straight line from your starting point');
  assert.equal(store.has('bali-cinema-starting-area'), false);
  assert.match(functionSource('renderComparison'), /nearest first, \$\{originLabel\(\)\}/, 'the summary line names the starting point');
});

test('2. the hint never repeats the idle "Set a starting point" sentence under itself', () => {
  const sortHintStatus = {textContent: ''};
  const pointStatus = {textContent: 'Set a starting point to sort cinemas by distance.'};
  const scope = {sortHintStatus, pointStatus, document: {getElementById: () => ({hidden: false})}, NO_POINT: 'Set a starting point to sort cinemas by distance.'};
  const mirror = new Function(...Object.keys(scope), `${functionSource('mirrorPointStatus')}\nreturn mirrorPointStatus;`)(...Object.values(scope));
  mirror();
  assert.equal(sortHintStatus.textContent, '', 'the idle sentence is not copied');
  pointStatus.textContent = 'Location access is off or blocked.';
  mirror();
  assert.equal(sortHintStatus.textContent, 'Location access is off or blocked.', 'a location answer is');
});

// 3. Started sessions.
test('3. a showtime before now renders as past: struck through and muted, and the Next pill stays', () => {
  const mark = (time, next, now) => {
    const span = {textContent: '', className: '', title: ''};
    new Function('compareDay', 'listing', `${functionSource('markSession')}\nreturn markSession;`)('today', {date: '2026-12-18'})(span, time, next, now);
    return span;
  };
  const now = Date.parse('2026-12-18T19:30:00+08:00'); // the clock the tests inject
  assert.equal(mark('14:00', {time: '21:00'}, now).className, 'past-showtime');
  assert.deepEqual([mark('21:00', {time: '21:00'}, now).className, mark('21:00', {time: '21:00'}, now).textContent], ['next-showtime', 'Next · 21:00']);
  const rule = ruleBody('.showtimes .past-showtime');
  assert.match(rule, /text-decoration: line-through/, 'struck through');
  assert.match(rule, /color: var\(--muted\)/, 'and muted');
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
  assert.match(app.slice(app.indexOf('async function loadMovies('), app.indexOf('window.CinemaData =')), /listingsRefreshed\.textContent = ` · \$\{listingsRefreshedText\(data\.refreshedAt\)\}`/);
});

// owner-refresh.js, booted as in scripts/test_owner_refresh.cjs.
const ownerSource = read('owner-refresh.js');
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
  vm.runInNewContext(read('push-notifications.js'), {window, document: {getElementById: element, addEventListener() {}, createElement: make, createTextNode: text => ({textContent: text})},
    navigator: {userAgent: 'Test', platform: 'Test'}, matchMedia: () => ({matches: false}), localStorage: {getItem: () => null}, setTimeout, clearTimeout});
  await settle();
  return elements;
}

test('4. New-movie alerts show only for the owner', async () => {
  assert.equal((await bootAlerts({signedIn: false, present: false})).get('push-controls').hidden, true, 'hidden for a visitor');
  assert.equal((await bootAlerts({signedIn: false, present: true})).get('push-controls').hidden, false, 'shown while the owner is on this device');
  assert.equal((await bootAlerts({signedIn: true, present: true})).get('push-controls').hidden, false, 'shown when signed in');
});

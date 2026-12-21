'use strict';
// The map and a cinema's page (Island, 18 Dec 2026). The old map popup became the cinema's own page, so its
// promises now hold there: the saved day is named honestly, past sessions look past, the copy says movie, and the
// map's controls follow the site's type and tap-target rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('./island_kit.cjs');

const css = K.read('style.css');
const today = K.json('showtimes.json');
const savedOn = date => K.realData({today:{...today, date, next:null}, nextDay:null});
const cinemaPage = (date, now) => K.page('?cinema=beachwalk-xxi', {data:savedOn(date), now});
const eyebrow = p => K.squash(K.byClass(p.view(), 'listing-day')[0]);

// CSS: one rule block for a selector, as Prettier writes it (one declaration per line).
function rule(selector) {
  const at = css.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `style.css should have a rule for ${selector}`);
  return css.slice(at, css.indexOf('}', at));
}

test('after midnight in Bali a cinema page calls the saved day Yesterday and says when today arrives', () => {
  const p = cinemaPage('2026-12-17', K.at('2026-12-18', '00:30'));
  assert.match(eyebrow(p), /^Yesterday · 17 Dec/);
  assert.match(K.squash(p.view()), /These are yesterday’s listings \(17 Dec\)\. Today’s usually arrive around 07:17 WITA\./);
  const shown = K.byClass(p.view(), 't').filter(node => node.tag === 'span' && !K.hasClass(node, 'none'));
  const folded = K.byClass(p.view(), 'fold');
  assert.ok(shown.every(node => K.hasClass(node, 'past')) && folded.length, 'yesterday\'s sessions are all marked as past (or folded away as earlier)');
  for (const fold of folded) p.press(fold.props['data-key']);
  const opened = K.byClass(p.view(), 't').filter(node => node.tag === 'span' && !K.hasClass(node, 'none'));
  assert.ok(opened.length > 0 && opened.every(node => K.hasClass(node, 'past')), 'opened, the earlier sessions still look past');
});

test('an older saved schedule is labelled as saved listings, never as today', () => {
  const p = cinemaPage('2026-12-15', K.at('2026-12-18', '10:00'));
  assert.match(eyebrow(p), /^Saved listings · 15 Dec/);
  assert.match(K.squash(p.view()), /These are saved listings for 15 Dec, not today’s\./);
});

test('the current day keeps the Today heading', () => {
  assert.equal(eyebrow(cinemaPage('2026-12-18', K.at('2026-12-18', '14:05'))), 'Today · 18 Dec · WITA');
});

test('page copy says movie, not film', () => {
  for (const query of ['', '?cinema=beachwalk-xxi', '?movie=2026/dune-messiah']) {
    assert.doesNotMatch(K.squash(K.page(query).view()), /\bfilms?\b/i);
  }
});

test('the map attribution uses the site font, not MapLibre\'s Helvetica', () => {
  assert.match(rule('.stage .maplibregl-map'), /font-family: var\(--font-body\)/);
});

// A wider invisible tap ring was tried (18 Dec 2026): where pins cluster on a phone it sent more taps on a
// drawn pin to the pin beside it (219 → 293 of 864 tap points). 34 px passes WCAG 2.2's 24 px minimum,
// so a tap lands only on the pin it touches.
test('map pins take taps only where they are drawn, so a tap never opens the neighbouring cinema', () => {
  assert.match(rule('.pin'), /width: 34px;\s*height: 34px;/);
  assert.doesNotMatch(css, /\.pin::(?:before|after) \{[^}]*inset: -/);
  assert.equal(require('../island-map.js').PIN, 34, 'the spreading maths uses the same size');
});

test('tapping a pin opens that cinema\'s page, and Back returns to the island', () => {
  assert.match(K.read('island-map.js'), /leaveMap\(\(\) => options\.onSelect\(cinema\.id\)\)/);
  assert.match(K.read('app.js'), /onSelect:id => act\.open\(\{cinema:id\}\)/);
  const p = K.page('?at=15:00');
  p.act.open({cinema:'galeria-xxi'});
  assert.equal(K.squash(K.byId(p.view(), 'view-title')), 'XXI Galeria · Kuta');
  p.history.back();
  assert.equal(p.state.cinema, '');
  assert.match(K.squash(K.byId(p.view(), 'view-title')), /What’s on from 15:00/);
});

test('map controls and page buttons are full tap targets (44 px)', () => {
  assert.match(css, /--touch: 44px;/);
  for (const selector of ['.pill-btn', '.btn', '.link-btn', '.back']) assert.match(rule(selector), /min-height: var\(--touch\)/, selector);
  assert.match(rule('.chip'), /min-height: 40px/);
  assert.match(rule('.chip::after'), /inset: -3px -2px/, 'a 40 px chip reaches 44 px with its tap ring');
  assert.match(rule('.t.fold'), /min-height: var\(--touch\)/);
});

test('Explore map gives the map the whole screen; nothing half-covers its controls', () => {
  assert.match(css, /\.map-open \.topbar,\s*\.map-open \.context-bar \{\s*visibility: hidden;/);
  assert.match(rule('.map-open .stage'), /clip-path: none;/);
});

test('section labels share one style', () => {
  assert.match(css, /\.place-head \.headline, \.movie-head \.headline \{[^}]*font-size:\s*var\(--title\)/);
  assert.doesNotMatch(css, /\n\.(?:headline|sub) \{[^}]*text-transform: uppercase/);
});

// One name for the same link and the same state across the page (18 Dec 2026 review).
test('the source schedule link is called Check listing, and alerts say a language is not listed', () => {
  const p = cinemaPage('2026-12-18', K.at('2026-12-18', '14:05'));
  const listing = K.find(p.view(), node => node.tag === 'a' && K.squash(node) === 'Check listing ↗');
  assert.equal(listing.props.href, K.json('cinemas.json').cinemas.find(cinema => cinema.id === 'beachwalk-xxi').scheduleUrl);
  assert.doesNotMatch(K.read('island-views.js'), /Source listing|JadwalNonton ↗/);
  const alerts = K.read('movie-alerts.js');
  assert.match(alerts, /'Language not listed'/);
  assert.doesNotMatch(alerts, /Language unknown/);
});

test('Explore consumes one history entry before selecting a cinema or returning to the sheet', () => {
  const source = K.read('island-map.js');
  const section = source.slice(source.indexOf('let afterClose;'), source.indexOf('root.CinemaMap ='));
  const entries = [{island:1, scroll:228}];
  let index = 0, open = false;
  const history = {
    get state() { return entries[index]; },
    pushState(state) { entries.splice(++index, Infinity, state); },
    back() { index--; },
  };
  const body = {classList:{add:name => {if (name === 'map-open') open = true;},
    remove:name => {if (name === 'map-open') open = false;}}};
  const api = new Function('history', 'body', 'location', '$',
    'const wide=()=>false, isOpen=()=>body.classList.open(), onScroll=()=>{};\n' +
    section + '\nreturn {openMap, closeMap, handleHistory, leaveMap};')(
    history, body, {href:K.BASE}, () => ({focus(){}}));
  body.classList.open = () => open;
  api.openMap();
  api.openMap();
  assert.equal(index, 1);
  history.back();
  assert.equal(api.handleHistory(), true);
  assert.equal(open, false);
  assert.equal(history.state.scroll, 228);
  index++;
  api.handleHistory();
  assert.equal(open, true);
  let selected = false;
  api.leaveMap(() => {selected = !open && index === 0;});
  assert.equal(selected, false);
  api.handleHistory();
  assert.equal(selected, true);
  api.openMap();
  api.closeMap();
  api.handleHistory();
  assert.equal(index, 0);
  assert.equal(api.handleHistory(), false);
});

test('touches on a pin and the map share the MapLibre gesture surface', () => {
  const source = K.read('island-map.js');
  assert.match(source, /map\.getCanvasContainer\(\)\.append\(\$\('pins'\)\)/);
  assert.doesNotMatch(source, /dragPan\.disable|touchZoomRotate\.disable\(/);
});

function resizeHarness() {
  const source = K.read('island-map.js');
  const start = source.indexOf('new ResizeObserver(');
  const observer = source.slice(start, source.indexOf(".observe($('map'));", start) + ".observe($('map'));".length);
  const calls = [];
  let resize;
  // ResizeObserver runs after animation callbacks, just before paint. A deferred redraw is too late.
  const env = {
    ResizeObserver: class { constructor(fn) { resize = fn; } observe() {} },
    $: id => id, wide: () => true, isOpen: () => false,
    wheelMode() {}, onScroll() {}, syncScroll() {}, frame:0, wasWide:true,
    update() { calls.push('labels'); }, setCredits() { calls.push('credits'); },
    camera(force, animate) { calls.push(['fit', force, animate]); env.frame = 1; },
    map: {resize() { calls.push('clear'); }, redraw() { calls.push('paint'); }},
    placeOverlay() { calls.push('pins'); }, cancelAnimationFrame() {},
  };
  const flush = source.slice(source.indexOf('function flushOverlay('), source.indexOf('function placeOverlay('));
  require('node:vm').runInNewContext(flush + observer, env);
  return {calls, resize, env};
}

test('a resize repaints before the browser can show a cleared canvas', () => {
  const {calls, resize} = resizeHarness();
  for (let i = 0; i < 3; i++) {
    calls.length = 0;
    resize();
    assert.deepEqual(calls, ['clear', ['fit', true, false], 'paint', 'pins']);
  }
});

test('MapLibre does not run a competing resize observer', () => {
  assert.match(K.read('island-map.js'), /new maplibregl\.Map\(\{[^;]*trackResize:\s*false/);
});

test('switching layouts refreshes the pin text and map credits once per crossing', () => {
  const {calls, resize, env} = resizeHarness();
  for (const desktop of [true, false, false, true, true]) {
    env.wide = () => desktop;
    resize();
  }
  for (const part of ['labels', 'credits']) assert.equal(calls.filter(value => value === part).length, 2, part);
});

test('the map clip and controls follow the stage even when the canvas height stays clamped', () => {
  const source = K.read('island-map.js');
  assert.doesNotMatch(source, /innerHeight - visible/);
  assert.match(rule('.stage'), /--clip: calc\(100% - /);
  assert.match(rule('.stage'), /clip-path: inset\(0 0 var\(--clip\)/);
  assert.match(rule('.stage-ui'), /bottom: var\(--clip\)/);
});

test('a user move survives same-layout resizing but the next cinema selection still frames its destination', () => {
  const source = K.read('island-map.js');
  const camera = source.slice(source.indexOf('function camera('), source.indexOf('// ---------- phones'));
  const fits = [];
  const env = {ready:true, savedView:null, map:{fitBounds:ids => fits.push(ids.join())}, lastCamera:'', porthole:false,
    options:{cameraIds:() => ['a','b'], origin:() => null}, wide:() => true, isOpen:() => false,
    reduceMotion:() => false, bounds:ids => ids, padding:() => ({})};
  require('node:vm').runInNewContext(camera, env);
  env.camera(true, false);
  env.manual = true;
  env.camera(true, false);
  assert.deepEqual(fits, ['a,b']);
  env.options.cameraIds = () => ['b'];
  env.camera(false);
  env.camera(true, false);
  assert.deepEqual(fits, ['a,b', 'b', 'b']);
  assert.match(source, /if \(event\.originalEvent\) manual = true/);
});

test('the mobile credit control starts folded when it replaces desktop credits', () => {
  const source = K.read('island-map.js');
  const install = source.slice(source.indexOf('function setCredits('), source.indexOf('function wheelMode('));
  const ctrl = {open:true, classList:new Set(['maplibregl-compact-show'])};
  ctrl.classList.remove = ctrl.classList.delete;
  const calls = [];
  const env = {
    map:{removeControl() { calls.push('remove'); }, addControl(_, corner) { calls.push(corner); }},
    credits:{}, wide:() => false, maplibregl:{AttributionControl:class {}},
    document:{querySelector:() => ctrl},
  };
  require('node:vm').runInNewContext(install, env);
  env.setCredits();
  assert.deepEqual(calls, ['remove','bottom-left']);
  assert.equal(ctrl.open, false);
  assert.equal(ctrl.classList.has('maplibregl-compact-show'), false);
});

test('a map render flushes the pending pin positions before paint and only once', () => {
  const source = K.read('island-map.js');
  const env = {frame:0, requestAnimationFrame:() => 3, cancelAnimationFrame:id => assert.equal(id, 3)};
  let paints = 0;
  env.placeOverlay = () => { paints++; env.frame = 0; };
  const helpers = source.slice(source.indexOf('function queueOverlay('), source.indexOf('function placeOverlay('));
  require('node:vm').runInNewContext(helpers, env);
  env.queueOverlay();
  assert.match(source, /map\.on\('render', flushOverlay\)/);
  env.flushOverlay();
  env.flushOverlay();
  assert.equal(paints, 1);
  assert.doesNotMatch(rule('.tag'), /transition: opacity/, 'hidden labels cannot linger at stale coordinates');
});

test('scrolling past controls does not zoom to a distant row, and returning restores a manually adjusted view', () => {
  const source = K.read('island-map.js');
  const camera = source.slice(source.indexOf('function camera('), source.indexOf('// ---------- phones'));
  const calls = [];
  const env = {
    ready:true, lastCamera:'', manual:false, savedView:null, porthole:false, focusId:null,
    document:{querySelector:() => ({dataset:{cinema:'a'}})}, PORTHOLE:128, stageHeight:() => 360,
    map:{fitBounds() { calls.push('fit'); }, easeTo:o => calls.push(o.zoom), getZoom:() => 11.25, getCenter:() => [115,-8]},
    options:{cameraIds:() => ['a','b'], origin:() => null, selected:() => null, cinema:() => ({coordinates:[115,-8]})},
    wide:() => false, isOpen:() => false, reduceMotion:() => false, bounds:ids => ids, padding:() => ({}),
  };
  require('node:vm').runInNewContext(camera, env);
  env.camera(true, false);
  env.manual = true;
  env.porthole = true;
  env.camera(false);
  assert.deepEqual(calls, ['fit'], 'no cinema in reading position');
  env.focusId = 'a';
  env.camera(false);
  env.porthole = false;
  env.camera(false);
  assert.deepEqual(calls, ['fit', 13.4, 11.25]);
  env.camera(true, false);
  assert.equal(calls.length, 3, 'restored zoom still survives a resize');
  env.options.cameraIds = () => ['b'];
  env.camera(false);
  assert.equal(calls.at(-1), 'fit', 'never restore a manual view for another destination');
});

test('the phone follows only a cinema in reading position once the list settles', () => {
  const source = K.read('island-map.js');
  const scroll = source.slice(source.indexOf('let ticking ='), source.indexOf('function setPorthole'));
  const rows = [ {dataset:{cinema:'past'}, getBoundingClientRect:() => ({top:50, bottom:170})} ];
  let nextTop = 500;
  rows.push({dataset:{cinema:'next'}, getBoundingClientRect:() => ({top:nextTop, bottom:nextTop+80})});
  let settle;
  const targets = [];
  const env = {wide:() => false, isOpen:() => false, body:{classList:{contains:() => false}},
    $:() => ({style:{setProperty(){}}}), document:{querySelectorAll:() => rows},
    stageHeight:() => 363, PORTHOLE:128, scrollY:236, innerHeight:844, focusId:null,
    setPorthole:on => {env.porthole=on;}, setTimeout:fn => {settle=fn;}, clearTimeout(){},
    setFocus:id => targets.push(id), camera(){}, queueOverlay(){}};
  require('node:vm').runInNewContext(scroll, env);
  env.syncScroll();
  settle();
  assert.deepEqual(targets, []);
  env.scrollY += 200;
  nextTop -= 200;
  env.syncScroll();
  assert.deepEqual(targets, [], 'no camera change while scrolling');
  settle();
  assert.deepEqual(targets, ['next']);
});

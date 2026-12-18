'use strict';
// Map view polish (18 Dec 2026): the popup names the saved day honestly, like Compare, and the map's
// own controls follow the site's type, tap-target and overlay rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {cinemaFilms, dayLabel, roomKind, SEAT_KINDS} = require('../showtime-utils.js');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');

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

// Just enough DOM for cinemaFilmList: elements keep text, classes and children.
function element(tag) {
  const classes = new Set();
  return {
    tag, children: [], textContent: '', title: '', className: '',
    classList: {add: name => classes.add(name), contains: name => classes.has(name)},
    append(...nodes) { this.children.push(...nodes); },
    addEventListener() {},
  };
}
const schedule = date => ({
  date,
  movies: [{id: 'm/dune', title: 'Dune: Part Three'}, {id: 'm/pok', title: 'POK AME AME'}],
  screenings: [
    {movieId: 'm/dune', cinemaId: 'claude-test', format: 'Reguler 2D', price: 40000, times: ['12:00']},
    {movieId: 'm/pok', cinemaId: 'claude-test', format: 'Reguler 2D', price: 35000, times: ['13:00']},
  ],
});
function popupFor(showtimes, today) {
  const scope = {
    showtimes, cinemaFilms, dayLabel, roomKind, SEAT_KINDS, baliToday: () => today,
    rupiah: price => `Rp${price}`, expandedFilms: null, FILMS_SHOWN: 3,
    renderMapLabel() {}, labelPopup: null, document: {createElement: element}, window: {dispatchEvent() {}},
  };
  const build = new Function(...Object.keys(scope), `${functionSource('cinemaFilmList')}\nreturn cinemaFilmList;`);
  const section = build(...Object.values(scope))({id: 'claude-test'});
  const [heading, ...rest] = section.children;
  const note = rest.find(node => node.className === 'films-note');
  const rows = rest.find(node => node.className === 'film-list').children.map(item => item.children[0]);
  return {heading: heading.textContent, note: note?.textContent || '', rows};
}

test('after midnight in Bali the popup calls the saved day Yesterday and says when today arrives', () => {
  const popup = popupFor(schedule('2026-12-17'), '2026-12-18');
  assert.equal(popup.heading, 'Yesterday · 17 Dec');
  assert.equal(popup.note, 'Today’s listings usually arrive around 07:17 WITA.', 'the same words as Compare');
  assert.ok(popup.rows.every(row => row.classList.contains('is-past')), 'yesterday\'s sessions are greyed out, as in Compare');
});

test('an older saved schedule is labelled as saved listings, never as today', () => {
  const popup = popupFor(schedule('2026-12-15'), '2026-12-18');
  assert.equal(popup.heading, 'Saved listings · 15 Dec');
});

test('the current day keeps the Today heading', () => {
  const popup = popupFor(schedule('2026-12-18'), '2026-12-18');
  assert.equal(popup.heading, 'Today · 18 Dec');
});

test('popup copy says movie, not film', () => {
  const source = functionSource('cinemaFilmList') + functionSource('cinemaActions');
  assert.doesNotMatch(source.replace(/\/\/.*$/gm, ''), /'films?'|No films|this film|Films &/);
});

// CSS: one rule block for a selector, as Prettier writes it (one declaration per line).
function rule(selector) {
  const at = css.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `style.css should have a rule for ${selector}`);
  return css.slice(at, css.indexOf('}', at));
}

test('the popup and map attribution use the site font, not MapLibre\'s Helvetica', () => {
  assert.match(rule('.maplibregl-map'), /font-family: var\(--font-body\)/);
});

// A wider invisible tap ring was tried (18 Dec 2026): where pins cluster on a phone it sent more taps on a
// drawn pin to the pin beside it (219 → 293 of 864 tap points). 34 px passes WCAG 2.2's 24 px minimum,
// so a tap lands only on the pin it touches.
test('map pins take taps only where they are drawn, so a tap never opens the neighbouring cinema', () => {
  assert.match(rule('.map-pin'), /width: 34px/);
  assert.doesNotMatch(css, /\.map-pin::before \{[^}]*inset: -/);
});

test('map controls and popup links use the shared control height (44 px on touch)', () => {
  for (const selector of ['.map-home', '.actions a', '.point-actions button', '.point-heading button', '.new-movies summary']) {
    assert.match(rule(selector), /min-height: var\(--control-h\)/, selector);
  }
  assert.match(rule('.maplibregl-ctrl-group button'), /height: var\(--control-h\)/);
});

test('on phones an open popup hides the half-covered map buttons', () => {
  assert.match(css, /\.map-wrap:has\(\.cinema-label\) \.map-home,\s*\.map-wrap:has\(\.cinema-label\) \.maplibregl-ctrl-top-right \{\s*visibility: hidden;/);
});

test('map view section labels share one style', () => {
  assert.match(css, /\.finder > label,\s*\.point-heading h2,\s*\.list-head h2 \{/);
  assert.doesNotMatch(css, /\.(point-heading|list-head) h2 \{[^}]*text-transform: uppercase/);
});

// One name for the same link and the same state across the page (18 Dec 2026 review).
test('the popup names the JadwalNonton link as Compare does, and alerts say a language is not listed', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const alerts = fs.readFileSync(path.join(__dirname, '..', 'movie-alerts.js'), 'utf8');
  // The popup is narrow: the full 'JadwalNonton listing ↗' was cut off beside the Google Maps button at 390 px.
  assert.match(app, /\[place,\['JadwalNonton ↗',c\.scheduleUrl\]\]/);
  assert.match(rule('.cinema-label .actions'), /flex-wrap: wrap;/, 'a long label wraps rather than being cut off');
  assert.doesNotMatch(app, /Source listing/);
  assert.match(alerts, /'Language not listed'/);
  assert.doesNotMatch(alerts, /Language unknown/);
});

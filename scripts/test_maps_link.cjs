'use strict';
// A cinema's Google Maps button opens that cinema's place page, never a route (owner, 18 Dec 2026).
// Google Maps URLs (documented): /maps/search/?api=1&query=…&query_place_id=… opens one place.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const {cinemas} = JSON.parse(fs.readFileSync(path.join(root, 'cinemas.json'), 'utf8'));
const PLACE_ID = /^ChIJ[A-Za-z0-9_-]{23}$/;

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
// Just enough DOM for cinemaActions: elements that keep their text, attributes and children.
const fakeDocument = {
  createElement: tag => ({
    tag, children: [], attributes: {},
    append(...nodes) { this.children.push(...nodes); },
    setAttribute(name, value) { this.attributes[name] = value; },
  }),
};
function linksFor(cinema, {showtimes, origin}) {
  const build = new Function('document', 'showtimes', 'origin', `${functionSource('cinemaActions')}\nreturn cinemaActions;`);
  return build(fakeDocument, showtimes, origin)(cinema).children;
}

test('every cinema has a Google place ID, and no two share one', () => {
  for (const cinema of cinemas) assert.match(cinema.googlePlaceId || '', PLACE_ID, `${cinema.name} needs a googlePlaceId`);
  assert.equal(new Set(cinemas.map(cinema => cinema.googlePlaceId)).size, cinemas.length);
});

for (const state of [
  {label: 'with the saved schedule and a starting point', showtimes: {movies: []}, origin: [115.17, -8.72]},
  {label: 'without the schedule or a starting point', showtimes: null, origin: null},
]) {
  test(`the Google Maps button opens the cinema's place, not a route (${state.label})`, () => {
    for (const cinema of cinemas) {
      const maps = linksFor(cinema, state).filter(link => /google\./.test(link.href));
      assert.equal(maps.length, 1, `${cinema.name}: one Google Maps link`);
      const [link] = maps;
      assert.equal(link.textContent, 'Google Maps');
      const url = new URL(link.href);
      assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/search/');
      assert.equal(url.searchParams.get('api'), '1');
      assert.equal(url.searchParams.get('query'), cinema.name);
      assert.equal(url.searchParams.get('query_place_id'), cinema.googlePlaceId);
      for (const routeParam of ['origin', 'destination', 'travelmode']) assert.equal(url.searchParams.has(routeParam), false, routeParam);
      assert.equal(link.target, '_blank');
    }
  });
}

test('a cinema list cached from before the place IDs still opens a place search, with no broken ID', () => {
  const {googlePlaceId, ...older} = cinemas[0];
  const [link] = linksFor(older, {showtimes: null, origin: null}).filter(item => /google\./.test(item.href));
  const url = new URL(link.href);
  assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/search/');
  assert.equal(url.searchParams.get('query'), older.name);
  assert.equal(url.searchParams.has('query_place_id'), false);
});

test('no page text offers Directions any more', () => {
  assert.doesNotMatch(app, /maps\/dir|destination=/, 'app.js must not build route links');
  assert.doesNotMatch(app.replace(/\/\/.*$/gm, ''), /Directions/, 'app.js text');
  assert.doesNotMatch(html, /Directions/, 'index.html text');
});

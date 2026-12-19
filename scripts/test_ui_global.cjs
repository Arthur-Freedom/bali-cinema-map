'use strict';
// The global layer is consistent: page metadata, Settings copy and links, disclosures, focus, and the
// state shown when the cinema list cannot load (UI review, 18 Dec 2026).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('index.html');
const css = read('style.css');
const app = read('app.js');
const settings = html.slice(html.indexOf('id="settings-menu"'));
const textOf = markup => markup.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

test('the tab title, home-screen name and share preview use the same name as the page heading', () => {
  const heading = textOf(html.match(/<h1>([^]*?)<\/h1>/)[1]);
  assert.equal(textOf(html.match(/<title>([^]*?)<\/title>/)[1]), heading);
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.name, heading);
  assert.match(html, new RegExp(`<meta property="og:title" content="${heading}">`));
  const image = html.match(/<meta property="og:image" content="([^"]+)">/);
  assert.ok(image, 'share previews need an image');
  const url = new URL(image[1]);
  assert.equal(url.protocol, 'https:');
  assert.ok(fs.existsSync(path.join(root, url.pathname.replace(/^\/bali-cinema-map\//, ''))), `${url.pathname} must be deployed`);
  assert.match(html, /<meta property="og:description" content="[^"]{40,}">/);
  assert.match(html, /<meta name="twitter:card" content="summary">/);
});

test('the page opts out of forced dark mode, which would leave the map light inside a dark page', () => {
  assert.match(html, /<meta name="color-scheme" content="only light">/);
  assert.match(css, /:root\s*\{[^}]*color-scheme:\s*only light/, "the stylesheet must not undo the meta tag: a root light would allow forced dark again");
});

test('the home-screen icon declares any and maskable separately, on the phone page colour', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  for (const icon of manifest.icons) assert.notEqual(icon.purpose, 'any maskable', `${icon.src}: one purpose per entry`);
  for (const purpose of ['any', 'maskable']) assert.ok(manifest.icons.some(icon => icon.purpose === purpose), purpose);
  // The launch screen is the page's own paper colour (Island, 18 Dec 2026), so opening the app never flashes white.
  const paper = read('style.css').match(/--paper:\s*(#[0-9a-f]{6})/i)[1];
  assert.match(read('style.css'), /html \{\s*background: var\(--paper\);/, 'the page itself is paper');
  assert.equal(manifest.background_color.toLowerCase(), paper.toLowerCase());
});

test('every link that leaves the site opens a new tab safely and says so with ↗', () => {
  const external = [...html.matchAll(/<a\b([^>]*)>([^]*?)<\/a>/g)].filter(([, attrs]) => /target="_blank"/.test(attrs));
  assert.ok(external.length >= 8);
  for (const [, attrs, inner] of external) {
    assert.match(attrs, /rel="noopener"/, textOf(inner));
    assert.match(textOf(inner), /↗$/, `"${textOf(inner)}" should end with ↗`);
  }
});

test('Settings speaks of movies and cinemas, never films, venues or booking', () => {
  const words = textOf(settings).replace(/Special Film|IMAX 3D Film/g, ''); // Published format names
  for (const word of [/\bfilms?\b/i, /\bvenues?\b/i, /\bbook(ing)?\b/i]) assert.doesNotMatch(words, word);
  assert.doesNotMatch(words, /\b\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}/, 'dates read "5 Oct 2026"');
});

test('every disclosure on the site uses the same designed chevron, not the browser triangle', () => {
  assert.match(css, /summary\s*\{[^}]*list-style:\s*none/);
  assert.match(css, /summary::-webkit-details-marker\s*\{[^}]*display:\s*none/);
  assert.match(css, /summary::after\s*\{[^}]*content:\s*"\\203A"/);
  assert.match(css, /details\[open\]\s*>\s*summary::after\s*\{[^}]*rotate\(90deg\)/);
  // Reduced motion must reach pseudo-elements too: "*" alone does not match ::after.
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\*,\s*\*::before,\s*\*::after\s*\{/);
});

test('one focus ring for every control, drawn from the shared tokens', () => {
  const base = css.match(/button:focus-visible,\s*a:focus-visible,\s*summary:focus-visible,\s*select:focus-visible,\s*input:focus-visible\s*\{([^}]*)\}/);
  assert.ok(base, 'base focus rule covers buttons, links, disclosures, selects and inputs');
  assert.match(base[1], /outline:\s*var\(--focus-ring\)/);
  assert.match(base[1], /outline-offset:\s*var\(--focus-offset\)/);
});

test('links without their own colour use the brand colour, not browser blue', () => {
  assert.match(css, /(^|\n)a\s*\{[^}]*color:\s*var\(--brand\)/);
});

test('a missing page shows an on-brand 404 that leads back to the map, with nothing loaded from elsewhere', () => {
  const page = read('404.html');
  assert.match(page, /<html lang="en">/);
  assert.match(page, /<title>Page not found · Bali cinema map<\/title>/);
  assert.match(page, /href="\/bali-cinema-map\/"/);
  assert.doesNotMatch(page, /<(script|link|img)\b[^>]*(src|href)="https?:/i);
  assert.match(page, /<meta name="viewport"/);
});

// Island (18 Dec 2026): one view replaces the list and Compare, so the failure is one view too.
test('when the cinema list cannot load, the page says so and offers a retry, instead of loading forever', () => {
  const K = require('./island_kit.cjs');
  const p = K.page('?movie=2026/dune-messiah');
  const view = {tag:'view', props:{}, children:K.V.renderFailure(p.ctx())};
  const alert = K.find(view, node => node.props.role === 'alert');
  assert.match(K.squash(alert), /Cinema data could not load/);
  assert.doesNotMatch(K.squash(view), /Loading/);
  const links = K.findAll(alert, node => node.tag === 'a');
  assert.equal(links.length, 1);
  assert.equal(links[0].props.target, '_blank');
  assert.equal(links[0].props.rel, 'noopener');
  assert.match(K.squash(links[0]), /↗$/);
  const retry = K.byKey(view, 'retry-data');
  assert.equal(K.squash(retry), 'Try again');
  retry.props.onclick();
  assert.deepEqual(p.effects.at(-1), ['reload'], 'Try again asks for the data again');
});

test('the cinema data request hands every failure to the failure view, the map stops saying Loading, and Try again starts over', () => {
  const load = app.slice(app.indexOf('async function loadCinemas('), app.indexOf('async function loadMovies('));
  assert.match(load, /takeEarlyRequest\('cinemas'/);
  assert.match(load, /catch \(error\) \{[^}]*failed = true;\s*return false;/);
  assert.match(app, /if \(!\(await loadCinemas\(\)\)\) \{ loaded = true; render\(\); return; \}/);
  assert.match(app, /patch\(\$\('view'\), failed \? V\.renderFailure\(c\) : V\.renderView\(c\)\)/);
  assert.match(app, /if \(failed\) \{ \$\('when'\)\.hidden = true; \$\('map-notice'\)\.textContent = 'The map needs the cinema list\.'; return; \}/);
  assert.match(app, /reload:retry,/);
  assert.match(app, /async function retry\(\) \{\s*if \(failed\) \{ await start\(\); return; \}/);
});

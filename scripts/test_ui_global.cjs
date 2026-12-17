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
  assert.equal(manifest.background_color.toLowerCase(), '#ffffff');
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
  const words = textOf(settings);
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

// Just enough DOM for the failure state: elements keep their text, children, attributes and listeners.
function element(tag) {
  return {
    tag, children: [], attributes: {}, listeners: {}, textContent: '', disabled: false,
    append(...nodes) { this.children.push(...nodes.map(node => typeof node === 'string' ? {tag: '#text', textContent: node} : node)); },
    replaceChildren(...nodes) { this.children = []; this.textContent = ''; this.append(...nodes); },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(type, listener) { this.listeners[type] = listener; },
  };
}
const text = node => node.children?.length ? node.children.map(text).join("") : node.textContent;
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

test('when the cinema list cannot load, both views say so and offer a retry, instead of loading forever', () => {
  const scope = {
    document: {createElement: element},
    location: {reloaded: 0, reload() { this.reloaded++; }},
    Option: function (label, value) { return {tag: 'option', textContent: label, value}; },
    list: element('ul'), count: element('span'), notice: element('p'), home: element('button'),
    movieSelect: element('select'), movieDataStatus: element('p'),
  };
  scope.movieDataStatus.textContent = 'Loading the latest saved listings…';
  const run = new Function(...Object.keys(scope), `${functionSource('sourceListingLink')}\n${functionSource('showDataFailure')}\nshowDataFailure();`);
  run(...Object.values(scope));

  assert.match(scope.count.textContent, /Unable to load/);
  assert.match(scope.notice.textContent, /could not load/);
  assert.equal(scope.home.disabled, true);
  const [item] = scope.list.children;
  assert.match(text(item), /Cinema data could not load/);
  const links = item.children.filter(child => child.tag === 'a');
  assert.equal(links.length, 1);
  assert.equal(links[0].target, '_blank');
  assert.equal(links[0].rel, 'noopener');
  assert.match(links[0].textContent, /↗$/);
  const retry = item.children.find(child => child.tag === 'button');
  assert.equal(retry.textContent, 'Try again');
  retry.listeners.click();
  assert.equal(scope.location.reloaded, 1, 'Try again reloads the page');

  // Compare no longer claims it is loading.
  assert.doesNotMatch(text(scope.movieDataStatus), /Loading/);
  assert.match(text(scope.movieDataStatus), /could not load/);
  assert.equal(scope.movieSelect.children[0].textContent, 'Movies unavailable');
  assert.equal(scope.movieSelect.disabled, true);
});

test('the cinema data request hands every failure to showDataFailure', () => {
  assert.match(app, /takeEarlyRequest\('cinemas'[^]*?\.catch\(showDataFailure\)/);
});

'use strict';
// Shared by the island tests: the real listings, a page at an address and a moment, and ways to read and press
// what the views draw. Nothing here is kinder than the browser: the store writes the same history entries,
// the views get the same data, and a press runs the same handler a tap runs.
const fs = require('node:fs');
const path = require('node:path');
const S = require('../island-state.js');
const V = require('../island-views.js');
const U = require('../showtime-utils.js');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const json = file => JSON.parse(read(file));
const BASE = 'https://arthur-freedom.github.io/bali-cinema-map/';
const at = (date, time) => Date.parse(`${date}T${time}:00+08:00`);

// Fixed Bali dates for clock, fold and presale cases. Snapshots from 7535719.
function realData({today = json('scripts/fixtures/island-today.json'), nextDay = json('scripts/fixtures/island-next.json'), cinemas = json('cinemas.json').cinemas} = {}) {
  return {today, nextDay, cinemas, byId:new Map(cinemas.map(cinema => [cinema.id, cinema]))};
}
function memoryStorage(items = {}) {
  const map = new Map(Object.entries(items));
  return {getItem:key => (map.has(key) ? map.get(key) : null), setItem:(key, value) => map.set(key, String(value)), removeItem:key => map.delete(key), map};
}
// A browser history: pushState adds an entry after the current one, back() moves and fires popstate.
function memoryHistory(location) {
  const entries = [location.href];
  let index = 0, onPop = () => {};
  return {
    entries, get index() { return index; }, get length() { return entries.length; },
    pushState(state, title, href) { entries.splice(index + 1); entries.push(href); index++; location.href = href; },
    replaceState(state, title, href) { entries[index] = href; location.href = href; },
    back() { index--; location.href = entries[index]; onPop(); },
    forward() { index++; location.href = entries[index]; onPop(); },
    onPopstate(fn) { onPop = fn; },
  };
}

// A page at an address and a moment (Bali time). Effects the browser would run are recorded in `effects`.
function page(query = '', {now = at('2026-12-18', '14:05'), storage = memoryStorage(), data = realData(), env = {}} = {}) {
  const location = {href:new URL(query, BASE).href.replace(/%2F/g, '/')};
  const history = memoryHistory(location);
  const effects = [];
  let renders = 0;
  const store = S.createStore({location, history, storage, onChange:() => { renders++; }});
  const record = name => (...args) => effects.push([name, ...args]);
  const act = S.createActions(store, {opened:record('opened'), settled:record('settled'), originSet:record('originSet'), originCleared:record('originCleared'),
    locate:record('locate'), pick:record('pick'), trailerStarted:record('trailerStarted'), guide:record('guide'), reload:record('reload'),
    day:day => { effects.push(['day', day]); store.go({day}); }, ...env});
  history.onPopstate(() => store.restore());
  const self = {
    store, act, location, history, effects, storage, data,
    get renders() { return renders; },
    get state() { return store.state; },
    ctx:() => ({state:store.state, ui:{dayProblem:'', ...store.ui}, data, now, act, hrefFor:state => S.writeHref(location.href, state)}),
    view:() => ({tag:'view', props:{}, children:V.renderView(self.ctx())}),
    footer:() => ({tag:'footer', props:{}, children:V.renderFooter(self.ctx())}),
    title:() => V.pageTitle(self.ctx()),
    pins:(wide = false) => V.pinModel(self.ctx(), {wide}),
    camera:() => V.cameraIds(self.ctx()),
    context:() => V.contextLine(self.ctx()),
    // Press what a person would: the element with this data-key, or the first match of a test.
    press(target) {
      const node = typeof target === 'string' ? byKey(self.view(), target) : find(self.view(), target);
      if (!node) throw new Error(`nothing to press: ${typeof target === 'string' ? target : target.toString()}`);
      const handler = node.props.onclick || node.props.onchange;
      if (!handler) throw new Error(`${node.tag} has no handler`);
      if (node.props.disabled) throw new Error(`${text(node)} is disabled`);
      handler({preventDefault() {}, button:0, currentTarget:{value:node.props.value, getAttribute:name => node.props[name]}});
      return node;
    },
    choose(key, value) {
      const node = byKey(self.view(), key);
      if (!node) throw new Error(`no control ${key}`);
      node.props.onchange({currentTarget:{value}});
    },
  };
  return self;
}

// ---------- reading the tree ----------
const kids = node => (node && typeof node === 'object' ? node.children : []);
function text(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string') return node;
  return node.children.map(text).join('');
}
const squash = node => text(node).replace(/\s+/g, ' ').trim();
function findAll(node, test, found = []) {
  if (!node || typeof node !== 'object') return found;
  if (test(node)) found.push(node);
  kids(node).forEach(child => findAll(child, test, found));
  return found;
}
const find = (node, test) => findAll(node, test)[0] || null;
const byKey = (node, key) => find(node, item => item.props['data-key'] === key);
const byId = (node, id) => find(node, item => item.props.id === id);
const hasClass = (node, name) => typeof node === 'object' && String(node.props.class || '').split(/\s+/).includes(name);
const byClass = (node, name) => findAll(node, item => hasClass(item, name));
const rows = view => findAll(view, item => item.tag === 'li' && hasClass(item, 'cine'));
const rowName = row => squash(byClass(row, 'cine-head')[0]);
const chips = view => findAll(view, item => hasClass(item, 'chip'));
const chip = (view, label) => chips(view).find(item => squash(item).replace(/\s*\d+$/, '') === label) || null;
const pressed = node => node?.props['aria-pressed'] === 'true';

module.exports = {S, V, U, read, json, BASE, at, realData, memoryStorage, page, text, squash, find, findAll, byKey, byId, hasClass, byClass,
  rows, rowName, chips, chip, pressed};

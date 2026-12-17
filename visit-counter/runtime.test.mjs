// Runs the counter in the real Workers runtime with a real SQLite Durable Object.
// Miniflare comes from owner-service, whose CI step already installs it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';

const {Miniflare, convertV4MiniflareOptions} = createRequire(new URL('../owner-service/package.json', import.meta.url))('miniflare');
const SITE = 'https://arthur-freedom.github.io';
const REPORT_KEY = 'synthetic-report-key-'.padEnd(43, 'x');
const PHONE = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HEADLESS = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36';
const IP = '203.0.113.7';
let next = 0;
const newId = () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`;

async function withCounter(run, {reportKey = REPORT_KEY} = {}) {
  const persist = await mkdtemp(join(tmpdir(), 'cinema-visits-test-'));
  const mf = new Miniflare(convertV4MiniflareOptions({
    name: 'visit-counter-runtime', modules: true, scriptPath: fileURLToPath(new URL('./worker.mjs', import.meta.url)),
    compatibilityDate: '2026-10-06', bindings: {SITE_ORIGIN: SITE, REPORT_KEY: reportKey},
    durableObjects: {COUNTER: {className: 'VisitCounter', useSQLite: true}},
    resourcePersistencePath: persist, isolatedResourcePersistencePath: persist,
  }));
  const send = (path, body, {origin = SITE, agent = PHONE, ip = IP, country = 'ID'} = {}) => mf.dispatchFetch(`https://counter.test${path}`, {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), cf: {country},
    headers: {'Content-Type': 'text/plain;charset=UTF-8', Origin: origin, 'User-Agent': agent, 'CF-Connecting-IP': ip},
  });
  const visit = async (options = {}, view = 'map', ref = '') => {
    const id = newId();
    assert.equal((await send('/view', {id, view, ref}, options)).status, 204);
    assert.equal((await send('/end', {id}, options)).status, 204);
    return id;
  };
  const report = async (key = REPORT_KEY) => {
    const response = await mf.dispatchFetch('https://counter.test/report?days=7', {headers: {Authorization: `Bearer ${key}`}});
    return response.status === 200 ? response.json() : response.status;
  };
  const remove = async (id, key = REPORT_KEY) => {
    const response = await mf.dispatchFetch(`https://counter.test/view?id=${id}`, {method: 'DELETE', headers: {Authorization: `Bearer ${key}`}});
    return response.status === 200 ? response.json() : response.status;
  };
  try {
    await run({send, visit, report, remove});
  } finally {
    await mf.dispose();
  }
  return persist;
}

async function storedRows(persist) {
  const files = (await readdir(persist, {recursive: true})).filter(name => name.endsWith('.sqlite'));
  assert.ok(files.length > 0, 'the Durable Object wrote a SQLite file');
  const rows = files.flatMap(name => {
    const db = new DatabaseSync(join(persist, name), {readOnly: true});
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('views', 'salts')").all();
    const found = tables.flatMap(({name: table}) => db.prepare(`SELECT * FROM ${table}`).all());
    db.close();
    return found;
  });
  await rm(persist, {recursive: true, force: true});
  return rows;
}

test('a person who opens and leaves the page is counted once a day, with device, country and source', async () => {
  const persist = await withCounter(async ({visit, report}) => {
    await visit({}, 'compare', 'www.google.com');
    await visit({}, 'map');
    await visit({agent: DESKTOP, ip: '198.51.100.9', country: 'AU'}, 'map');
    const result = await report();
    assert.equal(result.total.visitorDays, 2, 'same browser and network on one day is one visitor');
    assert.equal(result.total.views, 3);
    assert.equal(result.perDay.length, 1);
    assert.deepEqual(result.perDay[0].visitors, 2);
    assert.deepEqual(result.device, [{name: 'desktop', visitors: 1}, {name: 'phone', visitors: 1}]);
    assert.deepEqual(result.country, [{name: 'AU', visitors: 1}, {name: 'ID', visitors: 1}]);
    assert.deepEqual(result.ref.find(row => row.name === 'google.com'), {name: 'google.com', visitors: 1});
    assert.equal(result.notCounted, 0);
  });
  const rows = await storedRows(persist);
  assert.equal(rows.filter(row => 'visitor' in row).length, 3, 'the three views were stored');
  assert.equal(rows.filter(row => 'salt' in row).length, 1, "one salt, today's");
  const serialized = JSON.stringify(rows);
  assert.ok(!serialized.includes(IP) && !serialized.includes('198.51.100.9'), 'no network address is stored');
  assert.ok(!serialized.includes('Chrome/131'), 'no browser string is stored');
});

test('views that never end are not counted, and automated browsers are not recorded at all', async () => {
  await withCounter(async ({send, report}) => {
    assert.equal((await send('/view', {id: newId(), view: 'map', ref: ''})).status, 204);
    const robot = newId();
    assert.equal((await send('/view', {id: robot, view: 'map', ref: ''}, {agent: HEADLESS})).status, 204);
    assert.equal((await send('/end', {id: robot}, {agent: HEADLESS})).status, 204);
    const result = await report();
    assert.equal(result.total.visitorDays, 0);
    assert.equal(result.notCounted, 1, 'only the view without an end; the headless one was never stored');
  });
});

test('messages from other sites or in the wrong shape are refused and leave nothing behind', async () => {
  await withCounter(async ({send, report}) => {
    const id = newId();
    assert.equal((await send('/view', {id, view: 'map', ref: ''}, {origin: 'https://example.com'})).status, 403);
    assert.equal((await send('/view', {id: 'not-an-id', view: 'map', ref: ''})).status, 400);
    assert.equal((await send('/view', {id, view: 'admin', ref: ''})).status, 400);
    assert.equal((await send('/view', 'not json')).status, 400);
    assert.equal((await send('/view', {id, view: 'map', ref: 'x'.repeat(700)})).status, 400);
    const result = await report();
    assert.equal(result.total.views, 0);
    assert.equal(result.notCounted, 0);
  });
});

test('the report and removing a view need the report key, and a missing or short key refuses everyone', async () => {
  await withCounter(async ({visit, report, remove}) => {
    assert.equal(await report('wrong-key-'.padEnd(43, 'y')), 401);
    const id = await visit();
    assert.equal(await remove(id, 'wrong-key-'.padEnd(43, 'y')), 401);
    assert.equal(await remove('not-an-id'), 400);
    assert.equal((await report()).total.views, 1);
    assert.deepEqual(await remove(id), {removed: 1});
    assert.equal((await report()).total.views, 0, 'the removed test visit no longer counts');
  });
  await withCounter(async ({report}) => {
    assert.equal(await report('short'), 401);
  }, {reportKey: 'short'});
});

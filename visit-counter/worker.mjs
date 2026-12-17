// Cookieless visit counter for the Bali cinema map. See README.md in this folder.
import {DurableObject} from 'cloudflare:workers';

const MAX_BODY_BYTES = 600;
const MAX_REPORT_DAYS = 400;
const DEFAULT_REPORT_DAYS = 30;
const MIN_REPORT_KEY_LENGTH = 32;
const TOP_ROWS = 10;
const DAY_MS = 86400e3;
const BALI_OFFSET_MS = 8 * 3600e3; // WITA, UTC+8: days follow the site's own calendar
const VIEWS = new Set(['map', 'compare']);
const VIEW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HOST_NAME = /^[a-z0-9.-]{1,100}$/;
const COUNTRY = /^[A-Z][A-Z0-9]$/;
// Automated clients that say what they are. Crawlers that pretend to be browsers are caught
// later instead: they never send the "end" message a real browser sends when a person leaves.
const AUTOMATED = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|externalhit|inspectiontool|python|curl|wget|httpclient|java\/|go-http|node|axios|okhttp/i;
const BREAKDOWNS = ['ref', 'country', 'device', 'view'];

export const baliDay = time => new Date(time + BALI_OFFSET_MS).toISOString().slice(0, 10);

export function deviceOf(userAgent) {
  if (/iPad|Tablet/i.test(userAgent)) return 'tablet';
  if (/Mobi|iPhone/i.test(userAgent)) return 'phone';
  if (/Android/i.test(userAgent)) return 'tablet';
  return 'desktop';
}

const reply = status => new Response(null, {status});

async function readMessage(request) {
  if (Number(request.headers.get('content-length') || 0) > MAX_BODY_BYTES) return null;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return null;
  try {
    const message = JSON.parse(text);
    return message && typeof message === 'object' && VIEW_ID.test(message.id) ? message : null;
  } catch {
    return null;
  }
}

async function digest(text) {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
}

async function isReportKey(header, key) {
  if (typeof key !== 'string' || key.length < MIN_REPORT_KEY_LENGTH) return false;
  const [given, expected] = await Promise.all([digest(header || ''), digest(`Bearer ${key}`)]);
  return crypto.subtle.timingSafeEqual(given, expected);
}

function referrerOf(value) {
  if (typeof value !== 'string' || !HOST_NAME.test(value)) return '';
  return value.replace(/^www\./, '');
}

async function recordView(request, env, message) {
  if (!VIEWS.has(message.view)) return reply(400);
  const now = Date.now();
  const country = request.cf?.country || request.headers.get('cf-ipcountry') || '';
  await counterOf(env).addView({
    id: message.id, now, day: baliDay(now), view: message.view, ref: referrerOf(message.ref),
    device: deviceOf(request.headers.get('user-agent')), country: COUNTRY.test(country) ? country : '',
    // Used only to compute today's visitor code; neither is stored.
    ip: request.headers.get('cf-connecting-ip') || '', userAgent: request.headers.get('user-agent'),
  });
  return reply(204);
}

async function handleBeacon(request, env, path) {
  if (request.headers.get('origin') !== env.SITE_ORIGIN) return reply(403);
  const message = await readMessage(request);
  if (!message) return reply(400);
  const userAgent = request.headers.get('user-agent') || '';
  if (!userAgent || AUTOMATED.test(userAgent)) return reply(204);
  if (path === '/end') {
    await counterOf(env).endView(message.id, Date.now());
    return reply(204);
  }
  return recordView(request, env, message);
}

async function handleReport(request, env, url) {
  if (!await isReportKey(request.headers.get('authorization'), env.REPORT_KEY)) return reply(401);
  const asked = Math.floor(Number(url.searchParams.get('days')) || DEFAULT_REPORT_DAYS);
  const days = Math.min(Math.max(asked, 1), MAX_REPORT_DAYS);
  const report = await counterOf(env).report(baliDay(Date.now() - (days - 1) * DAY_MS));
  return Response.json({days, ...report}, {headers: {'Cache-Control': 'no-store'}});
}

// Removes one view, such as a test visit, by the id its page sent.
async function handleRemove(request, env, url) {
  if (!await isReportKey(request.headers.get('authorization'), env.REPORT_KEY)) return reply(401);
  const id = url.searchParams.get('id') || '';
  if (!VIEW_ID.test(id)) return reply(400);
  return Response.json({removed: await counterOf(env).removeView(id)});
}

const counterOf = env => env.COUNTER.get(env.COUNTER.idFromName('all'));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'POST' && (url.pathname === '/view' || url.pathname === '/end')) {
      return handleBeacon(request, env, url.pathname);
    }
    if (request.method === 'GET' && url.pathname === '/report') return handleReport(request, env, url);
    if (request.method === 'DELETE' && url.pathname === '/view') return handleRemove(request, env, url);
    return reply(404);
  },
};

// One SQLite store holds every view. A visitor is a code that changes every day: a hash of the
// network address and browser with a random salt made for that day and deleted two days later,
// so no visitor can be followed from one day to the next, and no address or browser is stored.
export class VisitCounter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS views (id TEXT PRIMARY KEY, day TEXT NOT NULL,
      visitor TEXT NOT NULL, view TEXT NOT NULL, ref TEXT NOT NULL, device TEXT NOT NULL,
      country TEXT NOT NULL, started INTEGER NOT NULL, ended INTEGER)`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS views_by_day ON views (day)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL)');
  }

  saltFor(day) {
    const saved = this.sql.exec('SELECT salt FROM salts WHERE day = ?', day).toArray()[0];
    if (saved) return saved.salt;
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const salt = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
    this.sql.exec('INSERT INTO salts (day, salt) VALUES (?, ?)', day, salt);
    // Yesterday's salt stays one more day for views that began just before midnight.
    const yesterday = new Date(Date.parse(day) - DAY_MS).toISOString().slice(0, 10);
    this.sql.exec('DELETE FROM salts WHERE day < ?', yesterday);
    return salt;
  }

  async addView(view) {
    const hash = await digest(`${this.saltFor(view.day)}|${view.ip}|${view.userAgent}`);
    const visitor = [...new Uint8Array(hash).slice(0, 12)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    this.sql.exec(`INSERT OR IGNORE INTO views (id, day, visitor, view, ref, device, country, started)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, view.id, view.day, visitor, view.view, view.ref, view.device, view.country, view.now);
  }

  endView(id, now) {
    this.sql.exec('UPDATE views SET ended = ? WHERE id = ? AND ended IS NULL', now, id);
  }

  removeView(id) {
    return this.sql.exec('DELETE FROM views WHERE id = ?', id).rowsWritten;
  }

  // Counts only views that ended: a person left the page. Views that never ended are reported
  // separately, as crawlers and browsers that were closed abruptly.
  report(since) {
    const rows = (query, ...values) => this.sql.exec(query, ...values).toArray();
    const counted = 'day >= ? AND ended IS NOT NULL';
    const top = column => rows(`SELECT ${column} AS name, COUNT(DISTINCT day || visitor) AS visitors
      FROM views WHERE ${counted} GROUP BY ${column} ORDER BY visitors DESC, name LIMIT ${TOP_ROWS}`, since);
    return {
      since,
      perDay: rows(`SELECT day, COUNT(DISTINCT visitor) AS visitors, COUNT(*) AS views
        FROM views WHERE ${counted} GROUP BY day ORDER BY day`, since),
      total: rows(`SELECT COUNT(DISTINCT day || visitor) AS visitorDays, COUNT(*) AS views
        FROM views WHERE ${counted}`, since)[0],
      notCounted: rows('SELECT COUNT(*) AS views FROM views WHERE day >= ? AND ended IS NULL', since)[0].views,
      ...Object.fromEntries(BREAKDOWNS.map(column => [column, top(column)])),
    };
  }
}

// Prints visitor numbers from Counterscale's data, without its dashboard.
// usage: node analytics/report.mjs [days]   (default 7, max 90: Analytics Engine keeps 90 days)
// Needs CLOUDFLARE_API_TOKEN with Account Analytics read access. ANALYTICS_SITE=<id> reads another site id.
// Counts follow Counterscale's dashboard: views = every hit, visitors = hits marked as a new visitor (double1).
const ACCOUNT = '94cabf810cae12652da86b210cad8009';
const SITE = process.env.ANALYTICS_SITE || 'bali-cinema-map';
const MAX_DAYS = 90;
const TOP_ROWS = 10;
const TIMEZONE = 'Asia/Makassar'; // Bali, the site's own calendar

const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) {
  console.error('Set CLOUDFLARE_API_TOKEN (Account Analytics read access) to read the numbers.');
  process.exit(1);
}
if (!/^[A-Za-z0-9._-]{1,100}$/.test(SITE)) {
  console.error('ANALYTICS_SITE may contain only letters, digits, dot, dash and underscore.');
  process.exit(1);
}
const days = Math.min(Math.max(Math.floor(Number(process.argv[2]) || 7), 1), MAX_DAYS);

async function query(sql) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/analytics_engine/sql`, {
    method: 'POST', headers: {Authorization: `Bearer ${token}`}, body: sql,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Analytics Engine answered ${response.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text).data;
}

const where = `blob8 = '${SITE}' AND timestamp > NOW() - INTERVAL '${days}' DAY`;
const counts = 'SUM(_sample_interval * double1) AS visitors, SUM(_sample_interval) AS views';
const top = column => query(`SELECT ${column} AS name, ${counts} FROM metricsDataset WHERE ${where}
  GROUP BY name ORDER BY views DESC LIMIT ${TOP_ROWS} FORMAT JSON`);

const [perDay, [total], referrers, countries, devices, paths] = await Promise.all([
  query(`SELECT formatDateTime(toStartOfInterval(timestamp, INTERVAL '1' DAY, '${TIMEZONE}'), '%Y-%m-%d') AS day, ${counts}
    FROM metricsDataset WHERE ${where} GROUP BY day ORDER BY day FORMAT JSON`),
  query(`SELECT ${counts} FROM metricsDataset WHERE ${where} FORMAT JSON`),
  top('blob5'), top('blob4'), top('blob10'), top('blob3'),
]);

const number = value => String(Math.round(Number(value) || 0)).padStart(5);
const list = rows => rows.map(row => `${row.name || '(direct)'} ${Math.round(Number(row.views) || 0)}`).join(', ') || '—';
console.log(`Site ${SITE}, last ${days} day(s), Bali dates:`);
for (const row of perDay) console.log(`  ${row.day} ${number(row.visitors)} visitors ${number(row.views)} views`);
console.log(`Total: ${Math.round(Number(total?.visitors) || 0)} visitors, ${Math.round(Number(total?.views) || 0)} views.`);
console.log(`Views by source: ${list(referrers)}`);
console.log(`Views by country: ${list(countries)}`);
console.log(`Views by device: ${list(devices)}`);
console.log(`Views by page: ${list(paths)}`);

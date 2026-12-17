// Prints the visit report: node visit-counter/report.mjs [days]   (default 30, max 400)
// The report key is read from visit-counter/.local/report-key (ignored by Git) or VISIT_REPORT_KEY.
import {readFileSync} from 'node:fs';

const COUNTER = 'https://bali-cinema-visits.honeymooninbali.workers.dev';
const days = Number(process.argv[2] || 30);
const keyFile = new URL('./.local/report-key', import.meta.url);
let key = process.env.VISIT_REPORT_KEY || '';
if (!key) {
  try { key = readFileSync(keyFile, 'utf8').trim(); } catch {
    console.error(`No report key: put it in ${keyFile.pathname} or VISIT_REPORT_KEY.`);
    process.exit(1);
  }
}

const response = await fetch(`${COUNTER}/report?days=${days}`, {headers: {Authorization: `Bearer ${key}`}});
if (!response.ok) {
  console.error(`The counter answered ${response.status}${response.status === 401 ? ' (wrong report key)' : ''}.`);
  process.exit(1);
}
const report = await response.json();
const list = rows => rows.map(row => `${row.name || '(none)'} ${row.visitors}`).join(', ') || '—';

console.log(`Visitors since ${report.since} (Bali dates), counting only visits that ended:`);
for (const row of report.perDay) console.log(`  ${row.day}  ${String(row.visitors).padStart(4)} visitors  ${String(row.views).padStart(4)} views`);
console.log(`Total: ${report.total.visitorDays} visitor-days, ${report.total.views} views.`);
console.log(`Not counted (never ended: crawlers, or a browser closed abruptly): ${report.notCounted} views.`);
console.log(`Came from: ${list(report.ref)}`);
console.log(`Countries: ${list(report.country)}`);
console.log(`Devices: ${list(report.device)}`);
console.log(`Opened on: ${list(report.view)}`);

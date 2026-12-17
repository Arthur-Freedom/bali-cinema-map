// Stores the read-only Cloudflare token the Counterscale dashboard needs for its charts.
// Run in this folder:  node set-dashboard-token.mjs   then paste the token: it shows only *.
// The token is refused unless it can read analytics and can NOT manage Workers, so a token
// with more rights than the dashboard needs is never stored in the Worker.
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const ACCOUNT = '94cabf810cae12652da86b210cad8009';
const API = 'https://api.cloudflare.com/client/v4';
const WRANGLER = fileURLToPath(new URL('./node_modules/wrangler/bin/wrangler.js', import.meta.url));

function askHidden(question) {
  process.stdout.write(question);
  if (!process.stdin.isTTY) {
    return new Promise(resolve => {
      let text = '';
      process.stdin.on('data', chunk => { text += chunk; });
      process.stdin.on('end', () => { process.stdout.write('\n'); resolve(text.trim()); });
    });
  }
  return new Promise(resolve => {
    let text = '';
    process.stdin.setRawMode(true);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', function onKey(keys) {
      for (const key of keys) {
        if (key === '\u0003') { process.stdout.write('\n'); process.exit(1); }
        if (key === '\r' || key === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.off('data', onKey);
          process.stdin.pause();
          process.stdout.write('\n');
          return resolve(text.trim());
        }
        if (key === '\u0008' || key === '\u007f') {
          if (text) { text = text.slice(0, -1); process.stdout.write('\b \b'); }
        } else if (key >= ' ') {
          text += key;
          process.stdout.write('*');
        }
      }
    });
    process.stdin.resume();
  });
}

async function problemWith(token) {
  const call = (path, init = {}) => fetch(API + path, {...init, headers: {Authorization: `Bearer ${token}`}});
  const verified = await Promise.all([call('/user/tokens/verify'), call(`/accounts/${ACCOUNT}/tokens/verify`)]);
  const active = await Promise.all(verified.map(async reply => (await reply.json().catch(() => ({})))?.result?.status === 'active'));
  if (!active.includes(true)) return 'Cloudflare does not accept this token. Copy it again in full.';
  const analytics = await call(`/accounts/${ACCOUNT}/analytics_engine/sql`, {method: 'POST', body: 'SHOW TABLES'});
  if (!analytics.ok) return 'This token cannot read analytics. Give it Account · Account Analytics · Read.';
  // A token without Workers rights may still get a 2xx with an empty list, so count what it sees.
  const workers = await call(`/accounts/${ACCOUNT}/workers/scripts`);
  const listed = workers.ok ? (await workers.json().catch(() => ({})))?.result : null;
  const seen = Array.isArray(listed) ? listed.length : 0;
  if (seen > 0) return `This token can also see the account's ${seen} Workers, so it can manage them. Create one with ONLY Account · Account Analytics · Read.`;
  return '';
}

function storeSecret(token) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [WRANGLER, 'secret', 'put', 'CF_BEARER_TOKEN'], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      env: {...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false'},
      stdio: ['pipe', 'inherit', 'inherit'],
    });
    child.on('error', reject);
    child.on('close', code => (code === 0 ? resolve() : reject(new Error(`wrangler exited with ${code}`))));
    child.stdin.end(token);
  });
}

const token = await askHidden('Paste the read-only Cloudflare token, then press Enter: ');
if (!token) {
  console.error('Nothing was pasted. Nothing was stored.');
  process.exit(1);
}
const problem = await problemWith(token);
if (problem) {
  console.error(`${problem} Nothing was stored.`);
  process.exit(1);
}
console.log('Token checked: reads analytics, cannot manage Workers. Storing it in the dashboard Worker...');
await storeSecret(token);
console.log('Done. Open https://counterscale.honeymooninbali.workers.dev and sign in.');

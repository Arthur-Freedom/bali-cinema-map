'use strict';
// Deploy step: minifies the site's own scripts and stylesheet in the PACKAGED folder (_site), never the sources,
// which stay readable and are what the tests read. On 18 Dec 2026 this cut the first visit from 45.6 to 31.5 kB
// compressed, below the 36.4 kB of the morning, and won back the ~60 ms a slow-4G phone lost to that day's UI work.
//
//   node scripts/minify_site.cjs _site
// Env: ESBUILD_BIN=path/to/esbuild/bin/esbuild uses a local copy instead of downloading the pinned version.
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ESBUILD = 'esbuild@0.28.0'; // pinned: a new minifier version is a deliberate change, not a surprise at deploy
const FILES = ['app.js', 'showtime-utils.js', 'island-state.js', 'island-views.js', 'island-map.js', 'owner-refresh.js', 'movie-alerts.js', 'push-notifications.js', 'sw.js', 'style.css'];

function minifySite(dir) {
  const files = FILES.map(name => path.join(dir, name));
  const missing = files.filter(file => !fs.existsSync(file));
  if (missing.length) throw new Error(`minify_site: not in the package: ${missing.join(', ')}`);
  // Serve only the layers the map actually draws. The source checkout uses the same
  // transform at runtime, but esbuild drops it (and the palette) from the public script.
  const vendor = path.join(dir, 'vendor');
  fs.mkdirSync(vendor, {recursive:true});
  const style = require('../island-map.js').restyle(require('../vendor/positron.json'));
  fs.writeFileSync(path.join(vendor, 'island.json'), JSON.stringify(style));
  // --charset=utf8 keeps "Cinépolis" and "·" as text instead of \u escapes (smaller; the files are served as UTF-8).
  // Packages run only in the browser. Let esbuild discard the Node test exports and require fallbacks.
  const args = [...files, '--minify', '--define:ISLAND_STYLE_BUILT=true', '--define:module=undefined', '--define:require=undefined', '--charset=utf8', '--allow-overwrite', `--outdir=${dir}`, '--log-level=warning'];
  const local = process.env.ESBUILD_BIN;
  if (local) execFileSync(process.execPath, [local, ...args], {stdio: 'inherit'});
  else execFileSync('npx', ['--yes', ESBUILD, ...args], {stdio: 'inherit', shell: process.platform === 'win32'});
}

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: node scripts/minify_site.cjs <packaged site folder>'); process.exit(2); }
  minifySite(path.resolve(dir));
}

module.exports = {minifySite, FILES, ESBUILD};

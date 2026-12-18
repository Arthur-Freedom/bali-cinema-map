// Guards the page's loading order (measured 17 Dec 2026, see README "Page speed"):
// first paint must not wait on another host, the cinema list must not wait on MapLibre,
// the YouTube player must not load before someone presses play, the visitor analytics must
// wait for the page to load, and every file the page asks for must be in the published package.
// PAGE_ROOT=<dir> runs the same checks against another copy of the site.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=process.env.PAGE_ROOT || path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const html=read('index.html'), app=read('app.js'), css=read('style.css');
const head=html.slice(0,html.indexOf('</head>'));
const tags=(source,name)=>[...source.matchAll(new RegExp(`<${name}\\b([^>]*)>`,'gi'))].map(match=>({attrs:match[1],index:match.index}));
const attr=(attrs,name)=>(attrs.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`,'i')) || [])[1];
const stylesheets=tags(head,'link').filter(tag=>/\brel\s*=\s*"stylesheet"/i.test(tag.attrs));
const scripts=tags(head,'script').map(tag=>({...tag,src:attr(tag.attrs,'src') || ''}));
const external=url=>/^(?:[a-z]+:)?\/\//i.test(url);

test('first paint waits on this site only: no stylesheet or font from another host',()=>{
  assert.ok(stylesheets.length,'index.html should link its stylesheets');
  for (const sheet of stylesheets) assert.ok(!external(attr(sheet.attrs,'href')),`render-blocking stylesheet from another host: ${attr(sheet.attrs,'href')}`);
  assert.doesNotMatch(css,/@import|url\(\s*['"]?(?:https?:)?\/\//i,'style.css must not import CSS or fonts from another host');
  assert.doesNotMatch(html,/fonts\.(?:googleapis|gstatic)\.com/,'Space Grotesk is self-hosted under fonts/');
  // Measured over HTTP/2 on a slow phone: a font preload held first paint back by about 400 ms.
  assert.doesNotMatch(head,/rel="preload"[^>]*as="font"|as="font"[^>]*rel="preload"/,'do not preload the heading font: it delays first paint');
});

test('cinema and schedule downloads start in <head>, before any stylesheet can delay them',()=>{
  const firstSheet=Math.min(...stylesheets.map(sheet=>sheet.index));
  const early=scripts.find(script=>!script.src && script.index<firstSheet);
  assert.ok(early,'an inline script before the first stylesheet starts the data downloads');
  const body=head.slice(early.index,head.indexOf('</script>',early.index));
  assert.match(body,/fetch\('\.\/cinemas\.json'\)/);
  assert.match(body,/fetch\('\.\/showtimes\.json',\{cache:'no-store'\}\)/,'listings stay uncached (no-store) as before');
  assert.match(app,/window\.cinemaRequests/,'app.js uses the early downloads instead of starting new ones');
});

// Island (18 Dec 2026): the map is the first screen, but the listings still come first. MapLibre and its stylesheet
// are not in <head> at all: app.js asks for them once the listings have rendered.
test('MapLibre loads after the listings render, so the cinema list never waits for the map library',()=>{
  assert.ok(!scripts.some(script=>/maplibre-gl/.test(script.src)),'no MapLibre script in <head>');
  assert.ok(!stylesheets.some(sheet=>/maplibre-gl/.test(attr(sheet.attrs,'href'))),'no MapLibre stylesheet in <head>: it would block first paint');
  const order=['showtime-utils.js','island-state.js','island-views.js','island-map.js','app.js'].map(name=>scripts.findIndex(script=>script.src.startsWith(`${name}?`) || script.src===name));
  assert.ok(order.every(index=>index>=0),'the island scripts are in <head>');
  assert.deepEqual([...order].sort((x,y)=>x-y),order,'utils, state, views and map come before app.js');
  for (const index of order) assert.match(scripts[index].attrs,/\bdefer\b/,`${scripts[index].src} must be deferred`);
  const start=app.slice(app.indexOf('async function start('),app.indexOf('function requestMap('));
  assert.match(start,/await loadMovies\(\);\s*showStills\(\);\s*requestMap\(\);/,'the map is asked for only after the listings (and then the stills) have rendered');
  const request=app.slice(app.indexOf('function requestMap('),app.indexOf('function load('));
  assert.match(request,/requestAnimationFrame\(\(\) => setTimeout\(/,'and only after the next paint');
  assert.match(request,/\.catch\(error => \{[^}]*window\.CinemaMap\.fail\(\);/,'a library that cannot load leaves the text fallback');
});

test('the vendored MapLibre stylesheet is the same version as the MapLibre script',()=>{
  const scriptVersion=(app.match(/const MAPLIBRE = 'https:\/\/cdn\.jsdelivr\.net\/npm\/maplibre-gl@([\d.]+)\/dist\/maplibre-gl\.js';/) || [])[1];
  const sheetVersion=(app.match(/const MAPLIBRE_CSS = '\.\/vendor\/maplibre-gl-([\d.]+)\.css';/) || [])[1];
  assert.ok(scriptVersion && sheetVersion,'app.js names the MapLibre script and vendor/maplibre-gl-VERSION.css');
  assert.equal(sheetVersion,scriptVersion,'update vendor/maplibre-gl-VERSION.css together with the MapLibre script');
  assert.ok(fs.existsSync(path.join(root,`vendor/maplibre-gl-${sheetVersion}.css`)));
  // MapLibre's stylesheet goes before the site's, so the site's map rules win (its .maplibregl-map once hid the desktop map).
  assert.match(app,/load\('link', \{rel:'stylesheet', href:MAPLIBRE_CSS\}, document\.querySelector\('link\[rel="stylesheet"\]'\)\)/);
});

test('the map opens fitted to the cinemas instead of loading tiles at a fixed zoom first',()=>{
  const map=read('island-map.js');
  const options=(map.match(/new maplibregl\.Map\(\{([^]*?)\}\);/) || [])[1] || '';
  assert.ok(options,'found the Map constructor');
  assert.match(options,/\bbounds:/,'Map is constructed with the cinemas\' bounds');
  assert.doesNotMatch(options,/\b(?:zoom|center):/,'a fixed start camera loads a second set of tiles');
});

test('the YouTube player is created only when someone presses play, and no image comes from YouTube',()=>{
  const K=require('./island_kit.cjs');
  const p=K.page('?movie=2026/dune-messiah');
  const iframes=()=>K.findAll(p.view(),node=>node.tag==='iframe');
  assert.equal(iframes().length,0,'no player before play');
  p.press('trailer');
  assert.equal(iframes().length,1,'pressing Trailer creates the player');
  assert.match(iframes()[0].props.src,/^https:\/\/www\.youtube\.com\/embed\/Gx322uzgYSM\?/);
  const code=['app.js','island-views.js','island-map.js','index.html'].map(read).join('\n');
  assert.doesNotMatch(code,/ytimg|img\.youtube/,'stills are saved with the site (scripts/fetch_stills.cjs), never asked of YouTube');
});

test('the visitor analytics (Counterscale) load only after the page has loaded, set no cookie and skip the owner',()=>{
  const host='counterscale.honeymooninbali.workers.dev';
  assert.ok(app.includes(host),'app.js loads the Counterscale tracker');
  assert.ok(!html.includes(host),'no tag in index.html loads anything from Counterscale');
  assert.match(app,/if \(document\.readyState === 'complete'\) startAnalytics\(\); else window\.addEventListener\('load', startAnalytics, \{once: true\}\);/,
    'the tracker is added only after the load event');
  assert.equal([...app.matchAll(/startAnalytics\(/g)].length,2,'startAnalytics is defined once and called only from that load check');
  const loader=app.slice(app.indexOf('function startAnalytics('),app.indexOf("if (document.readyState === 'complete') startAnalytics"));
  assert.match(loader,/CinemaOwner\?\.hasSavedSignIn\) return;/,'the owner\'s signed-in devices are not counted');
  assert.match(loader,/script\.id = 'counterscale-script';/,'the tracker finds its settings through this id');
  assert.match(loader,/script\.dataset\.siteId = 'bali-cinema-map';/,'visits are reported under this site id');
  assert.match(loader,/\/tracker\.js`/,'the tracker script comes from the Counterscale Worker');
  assert.doesNotMatch(app,/document\.cookie/,'no cookie');
});

test('every local file the page requests is in the published Pages package',()=>{
  const workflow=fs.readFileSync(path.join(root,'.github/workflows/pages.yml'),'utf8');
  const packaged=workflow.split('\n').filter(line=>/^\s*cp\b/.test(line))
    .flatMap(line=>line.trim().split(/\s+/).slice(1)).filter(word=>!word.startsWith('-') && !/^_site\/?$/.test(word));
  const included=file=>packaged.some(entry=>file===entry || file.startsWith(entry.replace(/\/?$/,'/')));
  const scriptSources=[html,...fs.readdirSync(root).filter(file=>file.endsWith('.js')).map(read)].join('\n');
  const local=[...tags(html,'link'),...tags(html,'script')].map(tag=>attr(tag.attrs,'href') || attr(tag.attrs,'src'))
    .concat([...css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map(match=>match[1]))
    .concat([...scriptSources.matchAll(/(?:fetch|register)\(\s*['"`](\.\/[^'"`?$]+)/g)].map(match=>match[1]))
    .filter(url=>url && !external(url) && !url.startsWith('data:') && !url.startsWith('#'))
    .map(url=>url.replace(/^\.\//,'').replace(/[?#].*$/,''));
  assert.ok(local.length>5,'found the page\'s local files');
  for (const file of new Set(local)) {
    assert.ok(fs.existsSync(path.join(root,file)),`missing file: ${file}`);
    assert.ok(included(file),`${file} is requested by the page but not copied into _site by pages.yml`);
  }
});

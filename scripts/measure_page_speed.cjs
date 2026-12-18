// Measures cold page loads in headless Chromium (no window opens), as a phone on slow 4G
// (4x slower CPU, 150 ms latency, 1.6 Mbps, as Lighthouse's mobile profile) and as a desktop.
// Several sites are loaded in turn, so a before/after comparison shares the same conditions.
//
//   npm install --no-save playwright && npx playwright install chromium
//   node scripts/measure_page_speed.cjs https://arthur-freedom.github.io/bali-cinema-map/ [label] [runs]
//   node scripts/measure_page_speed.cjs URL_A,URL_B before,after 5
// Env: PROFILES=phone,desktop  VIEWS=map,compare  MOVIE=YEAR/SLUG (the Compare deep link)
//
// Columns (milliseconds from navigation, median of the runs): fcp first paint · lcp largest paint ·
// list cinema list filled · compare Compare table filled · mapLoad/mapIdle basemap loaded/fully drawn ·
// font Space Grotesk ready · kB transferred (Web Worker tiles included) · requests.
const {chromium}=require('playwright');
const [urlsArg,labelsArg,runsArg]=process.argv.slice(2);
if (!urlsArg) { console.error('usage: node scripts/measure_page_speed.cjs URL[,URL…] [label,…] [runs]'); process.exit(2); }
const urls=urlsArg.split(','), labels=(labelsArg || urls.map((_,i)=>`site${i+1}`).join(',')).split(',');
const runs=Number(runsArg || 3), movie=process.env.MOVIE || '';
const profiles={
  phone:{viewport:{width:390,height:844},deviceScaleFactor:2.625,isMobile:true,hasTouch:true,cpu:4,latency:150,down:1.6e6/8,up:750e3/8},
  desktop:{viewport:{width:1440,height:900},deviceScaleFactor:1,isMobile:false,hasTouch:false,cpu:1,latency:40,down:10e6/8,up:5e6/8},
};
const columns=['fcp','lcp','list','compare','mapLoad','mapIdle','font','kB','requests'];

// Runs before the site's scripts: records milestones from the page's own DOM and its MapLibre map.
const clocks=`(() => { if (window.top !== window) return;
  const t = window.__t = {}, mark = k => { if (t[k] == null) t[k] = performance.now(); };
  new PerformanceObserver(l => { for (const e of l.getEntries()) t.lcp = e.startTime; }).observe({type:'largest-contentful-paint', buffered:true});
  document.fonts.addEventListener('loadingdone', () => mark('font'));
  let library;
  Object.defineProperty(window, 'maplibregl', {configurable:true, get: () => library, set(value) {
    library = value;
    const Map = value.Map;
    Object.defineProperty(value, 'Map', {configurable:true, writable:true, value: class extends Map {
      constructor(options) { super(options); this.once('load', () => mark('mapLoad')); this.once('idle', () => mark('mapIdle')); } }});
  }});
  new MutationObserver(() => {
    const q = id => document.getElementById(id);
    // The old layout fills #count; the island fills #cinema-rows. Both are measured the same way.
    if ((q('count')?.textContent && q('count').textContent !== 'Loading…') || q('cinema-rows')?.querySelector('li.cine')) mark('list');
    if (q('comparison-rows')?.children.length) mark('compare');
  }).observe(document, {childList:true, subtree:true, characterData:true});
})();`;

async function load(browser, url, profile) {
  const p=profiles[profile];
  const context=await browser.newContext({viewport:p.viewport,deviceScaleFactor:p.deviceScaleFactor,isMobile:p.isMobile,hasTouch:p.hasTouch,ignoreHTTPSErrors:true});
  await context.addInitScript({content:clocks});
  const page=await context.newPage();
  const cdp=await context.newCDPSession(page);
  // Counterscale counts headless browsers too: block its tracker so measuring never adds visits
  // (blocked through CDP, not page.route(), which would change how the page loads).
  await cdp.send('Network.enable');
  await cdp.send('Network.setBlockedURLs',{urls:['*counterscale.honeymooninbali.workers.dev*']});
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:p.latency,downloadThroughput:p.down,uploadThroughput:p.up});
  if (p.cpu>1) await cdp.send('Emulation.setCPUThrottlingRate',{rate:p.cpu});
  const sizes=[];
  context.on('requestfinished',request=>sizes.push(request.sizes().then(s=>s.responseBodySize+s.responseHeadersSize).catch(()=>0)));
  await page.goto(url,{waitUntil:'load',timeout:90000});
  const compare=url.includes('movie=');
  await page.waitForFunction(compare ? 'window.__t.compare' : 'window.__t.mapIdle',null,{timeout:60000,polling:100}).catch(()=>{});
  await page.waitForTimeout(compare ? 6000 : 3000); // late requests (fonts, tiles, trailer) still count
  const result=await page.evaluate(()=>({fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,...window.__t}));
  const bytes=await Promise.all(sizes);
  await context.close();
  return {...result,kB:bytes.reduce((a,b)=>a+b,0)/1024,requests:bytes.length};
}

function median(values) {
  const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);
  return sorted.length ? String(Math.round(sorted[Math.floor((sorted.length-1)/2)])) : '—';
}

(async()=>{
  const browser=await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const wanted=(process.env.VIEWS || 'map,compare').split(','), views={};
  if (wanted.includes('map')) views.map='';
  if (wanted.includes('compare')) views.compare=`?movie=${movie || await firstMovie(browser,urls[0])}`;
  const rows=new Map();
  for (let run=0; run<runs; run++) for (const profile of (process.env.PROFILES || 'phone,desktop').split(','))
    for (const view of Object.keys(views)) for (const [i,url] of urls.entries()) {
      const key=`${labels[i]} ${profile}/${view}`;
      if (!rows.has(key)) rows.set(key,[]);
      rows.get(key).push(await load(browser,url+views[view],profile));
      process.stderr.write('.');
    }
  await browser.close();
  console.log(`\nmedian of ${runs} cold loads (sites interleaved)\n${''.padEnd(26)}${columns.map(c=>c.padStart(9)).join('')}`);
  for (const [key,results] of rows) console.log(key.padEnd(26)+columns.map(c=>median(results.map(r=>r[c])).padStart(9)).join(''));
})().catch(error=>{ console.error(error); process.exit(1); });

// The Compare view is measured on the busiest movie in that site's current listings.
async function firstMovie(browser, url) {
  const page=await browser.newPage({ignoreHTTPSErrors:true});
  const data=await (await page.request.get(new URL('showtimes.json',url).href)).json();
  await page.close();
  const counts=new Map();
  data.screenings.forEach(s=>counts.set(s.movieId,(counts.get(s.movieId) || 0)+1));
  return [...counts].sort((a,b)=>b[1]-a[1])[0][0];
}

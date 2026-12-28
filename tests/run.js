// HomeCashbacks site tests.  Run from the repo root:  npm test
// One-time setup on your computer:  cd tests && npm install && npx playwright install chromium
//
// What it does: builds the site, serves dist/ locally, then checks every page and every feature in a
// real browser (phone-sized screen). Exit code is non-zero if anything fails.
const fs = require('fs'), path = require('path'), http = require('http'), { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PRICING = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'pricing.json'), 'utf8'));   // buyerFee / sellerFee
const BUYER = PRICING.buyerFee, SELLER = PRICING.sellerFee;
const usd = n => '$' + n.toLocaleString('en-US');

function loadPlaywright() {
  const tries = [path.join(__dirname, 'node_modules/playwright'), process.env.PLAYWRIGHT_PATH, '/opt/node-tools/node_modules/playwright', 'playwright'].filter(Boolean);
  for (const t of tries) { try { return require(t); } catch (e) { /* next */ } }
  console.error('Playwright not found. Run: cd tests && npm install && npx playwright install chromium'); process.exit(2);
}

let pass = 0, fail = 0; const failures = [], warnings = [];
const ok = (cond, msg) => { if (cond) pass++; else { fail++; failures.push(msg); console.log('  FAIL', msg); } };
const section = (t) => console.log('\n== ' + t);

// ---- static server for dist/ (serves "/foo" as foo.html like Netlify does)
function serve() {
  const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.xml': 'application/xml', '.txt': 'text/plain', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.ico': 'image/x-icon', '.json': 'application/json' };
  return new Promise(resolve => {
    const s = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
      if (p === '/') p = '/Index.html';
      let f = path.join(DIST, p);
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = f + '.html';
      if (!f.startsWith(DIST) || !fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
    }).listen(0, () => resolve({ s, base: 'http://localhost:' + s.address().port }));
  });
}

(async () => {
  // ---------------------------------------------------------------- build
  section('Build');
  let buildLog = '';
  try { buildLog = execSync('node build.js', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); ok(true, 'build'); }
  catch (e) { ok(false, 'build failed: ' + (e.stderr || e.message).split('\n')[0]); process.exit(1); }
  const htmlFiles = fs.readdirSync(DIST).filter(f => f.endsWith('.html'));
  const read = f => fs.readFileSync(path.join(DIST, f), 'utf8');
  const isNoindex = f => /<meta[^>]+name="robots"[^>]+noindex/i.test(read(f));
  const indexable = htmlFiles.filter(f => f !== '404.html' && !isNoindex(f));
  console.log('  pages built:', htmlFiles.length, '| indexable:', indexable.length);

  // ---------------------------------------------------------------- static checks
  section('Sitemap, canonical and share image');
  const sm = read('sitemap.xml');
  const locs = [...sm.matchAll(/<loc>([^<]*)<\/loc>/g)].map(m => m[1]);
  ok(/^<\?xml/.test(sm) && sm.includes('</urlset>'), 'sitemap is well-formed');
  ok(new Set(locs).size === locs.length, 'sitemap has no duplicate URLs');
  const want = indexable.map(f => 'https://homecashbacks.ca/' + (f === 'Index.html' ? '' : f));
  ok(want.every(u => locs.includes(u)), 'every indexable page is in the sitemap ' + want.filter(u => !locs.includes(u)).join(','));
  ok(locs.every(u => want.includes(u)), 'sitemap lists only real, indexable pages ' + locs.filter(u => !want.includes(u)).join(','));
  ok(fs.existsSync(path.join(DIST, 'og-image.png')), 'og-image.png is published');
  indexable.forEach(f => {
    const h = read(f);
    ok(/<link rel="canonical"/.test(h), f + ': has canonical');
    ok(/property="og:image"/.test(h), f + ': has og:image');
    ok((h.match(/<title>/g) || []).length === 1, f + ': exactly one <title>');
  });
  ok(/\*\.avif/.test(fs.readFileSync(path.join(ROOT, '_headers'), 'utf8')), '_headers caches .avif');

  // ---------------------------------------------------------------- browser
  const pw = loadPlaywright();
  const { s: server, base } = await serve();
  let browser;
  try { browser = await pw.chromium.launch(); } catch (e) { browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium' }); }
  const open = async (w = 390, init, dev = false, consent = true) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
    if (consent) await ctx.addInitScript('try{localStorage.setItem("hc_consent","accepted")}catch(e){}');   // keep the cookie notice out of the way of other tests
    if (!dev) await ctx.addInitScript('window.HC_FORCE_PROD = true;');   // exercise the live-site code path (HubSpot, analytics)
    if (init) await ctx.addInitScript(init);
    const p = await ctx.newPage();
    await p.route(u => !u.href.startsWith(base) && !u.href.includes('api.hsforms.com'), r => r.abort());   // no external sites
    await p.route('**/api.hsforms.com/**', r => r.fulfill({ status: 200, body: '{}' }));
    p._ctx = ctx; return p;
  };

  section('Every page on a phone-sized screen');
  const allowedMissing = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, 'known-issues.json'), 'utf8')).allowedFailedRequests);
  for (const f of htmlFiles) {
    const p = await open(390); const errs = [], fails = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('response', r => { if (r.url().startsWith(base) && r.status() >= 400) fails.push(f + ':' + r.url().replace(base, '')); });
    try {
      await p.goto(base + '/' + f, { waitUntil: 'load' }); await p.waitForTimeout(120);
      ok(!errs.length, f + ': no script errors ' + errs.join(' | '));
      const newFails = fails.filter(x => !allowedMissing.has(x)); ok(!newFails.length, f + ': no missing local files ' + newFails.join(','));
      ok((await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1, f + ': no sideways scrolling @390px');
      if (f !== '404.html') ok((await p.locator('h1').count()) === 1, f + ': exactly one H1');
      ok(await p.evaluate(() => { try { openModal(); const o = document.getElementById('modal').classList.contains('open'); closeModal(); return o; } catch (e) { return false; } }), f + ': booking pop-up opens');
    } catch (e) { ok(false, f + ': test error ' + e.message.split('\n')[0]); }
    await p._ctx.close();
  }

  section('Every page on the smallest phones (320px)');
  for (const f of htmlFiles) {
    if (f === '404.html') continue;
    const p = await open(320);
    try {
      await p.goto(base + '/' + f, { waitUntil: 'load' }); await p.waitForTimeout(120);
      ok((await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, f + ': no sideways scrolling @320px');
      ok(await p.evaluate(() => { const b = document.querySelector('.top-btn.light'), ph = document.querySelector('.top-bar-phone'); if (!b || !ph) return false; const r = b.getBoundingClientRect(), q = ph.getBoundingClientRect(); return r.right <= innerWidth && q.left >= 0 && r.bottom <= document.querySelector('.top-bar').getBoundingClientRect().bottom; }), f + ': top-bar phone and Book button fit on screen @320px');
    } catch (e) { ok(false, f + ': test error @320 ' + e.message.split('\n')[0]); }
    await p._ctx.close();
  }

  section('Internal links (warnings only)');
  const exists = u => { const clean = u.split('#')[0].split('?')[0]; if (!clean || clean === '/') return true; const rel = clean.replace(/^\//, ''); return fs.existsSync(path.join(DIST, rel)) || fs.existsSync(path.join(DIST, rel + '.html')) || redirects.has('/' + rel.replace(/\.html$/, '')); };
  const redirects = new Set((fs.readFileSync(path.join(ROOT, '_redirects'), 'utf8').match(/^\/\S+/gm) || []).map(x => x.replace(/\.html$/, '')));
  const broken = new Set();
  htmlFiles.forEach(f => [...read(f).matchAll(/<a [^>]*href="(\/[^"#?]*)/g)].forEach(m => { if (!exists(m[1])) broken.add(f + ' -> ' + m[1]); }));
  if (broken.size) { warnings.push(broken.size + ' broken internal link(s)'); console.log('  WARN broken internal links:'); [...broken].slice(0, 25).forEach(x => console.log('    ' + x)); } else console.log('  none');

  section('Legal page');
  let p = await open(); await p.goto(base + '/cashback-legal-ontario.html');
  const t = await p.title(); const h1 = await p.textContent('h1');
  ok(/Cash Back Realtor/i.test(t) && /Cashback/i.test(t), 'title has both spellings: ' + t);
  ok(/Cash Back Realtor/i.test(h1) && /Cashback/i.test(h1), 'H1 has both spellings');
  ok(/cash back realtor/i.test(await p.getAttribute('meta[name=description]', 'content')), 'meta description targets "cash back realtor"');
  ok((await p.$$eval('script[type="application/ld+json"]', els => els.every(e => { try { JSON.parse(e.textContent); return true; } catch (x) { return false; } }))), 'JSON-LD valid');
  await p._ctx.close();

  section('Toronto city page');
  p = await open(); await p.goto(base + '/toronto-cashback-realtor.html');
  ok(/^Cash back realtor Toronto/.test((await p.textContent('h1')).trim()), 'H1 is "Cash back realtor Toronto"');
  const rows = await p.$$eval('#local-facts tbody tr', r => r.map(x => x.innerText.replace(/\s+/g, ' ')));
  ok(rows.length === 4, 'local-facts table has 4 rows');
  const calc = pr => Math.round((pr * 0.025 - BUYER) / 100) * 100;      // 2.5% commission less the flat buyer fee
  ok(rows[0].includes('$' + calc(600000).toLocaleString('en-US')) && rows[3].includes('$' + calc(1700000).toLocaleString('en-US')), 'table amounts match the cashback formula');
  const hrefs = await p.$$eval('#local-facts a', a => a.map(x => x.getAttribute('href'))); ok(hrefs.every(h => fs.existsSync(path.join(DIST, h))), 'table links point to real pages');
  ok((await p.locator('#local-facts p:has-text("Recent deals")').count()) === 0, 'no empty "Recent deals" line (fill localFacts.comps in data/cities.json to show it)');
  await p._ctx.close();
  p = await open(); await p.goto(base + '/brampton-cashback-realtor.html');
  ok(/Buy in Brampton/.test(await p.textContent('h1')) && (await p.locator('#local-facts').count()) === 0, 'other cities keep the old H1 and no local-facts block');
  await p._ctx.close();
  p = await open(); await p.goto(base + '/mississauga-cashback-realtor.html');
  ok(/Cash back realtor Mississauga/.test(await p.textContent('h1')) && (await p.locator('#local-facts').count()) === 1, 'Mississauga page targets "cash back realtor Mississauga" and shows the local-facts block');
  await p._ctx.close();

  section('Homepage hero');
  for (const w of [390, 1280]) {
    p = await open(w); await p.goto(base + '/Index.html'); await p.waitForTimeout(300);
    const img = await p.evaluate(() => { const i = document.querySelector('.hero-bg img'); return { src: i.currentSrc.split('/').pop(), nw: i.naturalWidth, fp: i.getAttribute('fetchpriority'), lazy: i.getAttribute('loading') }; });
    ok(img.nw > 0 && img.fp === 'high' && img.lazy === null, 'hero image loads, high priority, not lazy @' + w);
    ok(img.src === (w === 390 ? 'hero-home-800.avif' : 'hero-home.avif'), 'hero picks the right size @' + w + ' (' + img.src + ')');
    await p._ctx.close();
  }

  section('Booking pop-up: form, tracking, A/B test');
  for (const v of ['A', 'B']) {
    p = await open(390, `localStorage.setItem('hc_ab_vs-traditional-cta','${v}')`);
    const posts = [], hs = []; p.on('request', r => { if (r.method() === 'POST') { if (r.url().startsWith(base)) posts.push(r.postData()); if (r.url().includes('hsforms')) hs.push(JSON.parse(r.postData())); } });
    await p.goto(base + '/cashback-realtor-vs-traditional.html'); await p.waitForTimeout(250);
    const btn = (await p.textContent('[data-ab-cta]')).trim();
    ok(v === 'A' ? btn === 'Book a Free Consultation →' : btn === "See How Much Cashback You'd Get →", 'variant ' + v + ' shows its own button text');
    await p.click('[data-ab-cta]');
    await p.click('#f-submit'); ok((await p.textContent('#err-name')).length > 0 && (await p.textContent('#err-contact')).length > 0, v + ': empty form shows errors'); ok(posts.length === 0 && hs.length === 0, v + ': empty form sends nothing');
    await p.fill('#f-name', 'Mohammad Reza'); await p.fill('#f-lastname', 'Ali Akbari'); await p.fill('#f-email', 'bad'); await p.fill('#f-phone', '4165551234'); await p.click('#f-submit');
    ok(/valid email/.test(await p.textContent('#err-contact')), v + ': bad email rejected');
    await p.fill('#f-email', 'qa+test@example.com'); await p.fill('#f-phone', '123'); await p.click('#f-submit'); ok(/10 digits/.test(await p.textContent('#err-contact')), v + ': short phone rejected');
    await p.fill('#f-phone', '416-555-1234'); await p.check('#f-optin'); await p.fill('#f-note', 'Looking for a $1M condo'); await p.click('#f-submit'); await p.waitForTimeout(600);
    ok(await p.isVisible('#form-success'), v + ': success message shown');
    ok(await p.evaluate(() => document.activeElement && document.activeElement.id === 'form-success'), v + ': focus moves to the success message');
    ok(posts.length === 1 && /firstname=Mohammad\+Reza/.test(posts[0]) && /lastname=Ali\+Akbari/.test(posts[0]) && /marketing_updates=yes/.test(posts[0]), v + ': Netlify form gets separate first/last name and opt-in');
    const f = Object.fromEntries((hs[0]?.fields || []).map(x => [x.name, x.value]));
    ok(f.firstname === 'Mohammad Reza' && f.lastname === 'Ali Akbari' && f.market_updates_optin === 'true' && /buyer \| \/cashback-realtor-vs-traditional/.test(f.lead_source) && hs[0].legalConsentOptions.consent.communications[0].value === true, v + ': HubSpot payload correct');
    const evs = await p.evaluate(() => (window.dataLayer || []).filter(a => a[0] === 'event').map(a => ({ n: a[1], v: a[2] && a[2].ab_variant })));
    ['ab_exposure', 'modal_open', 'qualify_lead'].forEach(n => ok(evs.some(e => e.n === n && e.v === 'vs-traditional-cta:' + v), v + ': ' + n + ' carries the variant'));
    ok(evs.filter(e => e.n === 'ab_exposure').length === 1, v + ': ab_exposure fires once');
    await p._ctx.close();
  }
  p = await open(); const hs2 = []; p.on('request', r => { if (r.url().includes('hsforms')) hs2.push(JSON.parse(r.postData())); });
  await p.goto(base + '/Index.html'); await p.evaluate(() => openModal()); await p.fill('#f-name', 'A'); await p.fill('#f-lastname', 'B'); await p.fill('#f-email', 'a@b.co'); await p.fill('#f-phone', '4165551234'); await p.click('#f-submit'); await p.waitForTimeout(500);
  ok(hs2[0]?.legalConsentOptions.consent.communications[0].value === false && Object.fromEntries(hs2[0].fields.map(x => [x.name, x.value])).market_updates_optin === 'false', 'unticked opt-in is sent as false'); await p._ctx.close();
  p = await open(); const ev3 = []; await p.exposeFunction('__e', n => ev3.push(n)); await p.addInitScript(() => { const d = window.dataLayer = window.dataLayer || []; const o = d.push.bind(d); d.push = function (a) { try { window.__e(a[1]); } catch (e) {} return o(a); }; });
  await p.goto(base + '/guides.html'); await p.waitForTimeout(200); ok(!ev3.includes('ab_exposure'), 'A/B test is off on other pages'); await p._ctx.close();

  section('Pop-up accessibility');
  p = await open(); await p.goto(base + '/guides.html'); await p.waitForTimeout(150);
  const opener = p.locator('.foot-cta-btn, .btn-primary, .top-btn').first(); await opener.focus(); await p.evaluate(() => { window.__op = document.activeElement; openModal(); });
  ok(await p.evaluate(() => { const d = document.querySelector('#modal .modal'); return d.getAttribute('role') === 'dialog' && d.getAttribute('aria-modal') === 'true' && !!d.getAttribute('aria-labelledby'); }), 'dialog has role, aria-modal and a label');
  ok(await p.evaluate(() => !!document.querySelector('#modal .modal').contains(document.activeElement)), 'focus moves into the dialog on open');
  ok((await p.getAttribute('.modal-close', 'aria-label')) === 'Close dialog', 'close button has an accessible name');
  let stayed = true; for (let i = 0; i < 14; i++) { await p.keyboard.press('Tab'); stayed = stayed && await p.evaluate(() => document.querySelector('#modal .modal').contains(document.activeElement)); } ok(stayed, 'Tab key stays inside the dialog');
  stayed = true; for (let i = 0; i < 14; i++) { await p.keyboard.press('Shift+Tab'); stayed = stayed && await p.evaluate(() => document.querySelector('#modal .modal').contains(document.activeElement)); } ok(stayed, 'Shift+Tab stays inside the dialog');
  await p.click('#f-submit'); ok(await p.evaluate(() => document.getElementById('f-name').getAttribute('aria-invalid') === 'true' && document.activeElement.id === 'f-name'), 'invalid fields are flagged and the first one gets focus');
  await p.keyboard.press('Escape'); ok(await p.evaluate(() => !document.getElementById('modal').classList.contains('open')), 'Escape closes it');
  ok(await p.evaluate(() => document.activeElement === window.__op), 'focus returns to the button that opened it');
  await p._ctx.close();

  section('Moved shared styles (guide pages)');
  for (const f of ['choose-cashback-realtor-toronto', 'fsbo-vs-flat-fee-realtor', 'home-repairs-before-selling', 'home-staging-tips-toronto', 'low-commission-realtor-toronto', 'pricing-strategy-toronto']) ok(read(f + '.html').includes('guide-pillar.css'), f + ' loads guide-pillar.css');
  p = await open(); await p.goto(base + '/pricing-strategy-toronto.html'); ok((await p.evaluate(() => getComputedStyle(document.querySelector('.guide-hero')).backgroundColor)) !== 'rgba(0, 0, 0, 0)', 'guide hero is styled from the shared file'); await p._ctx.close();

  section('Homepage and guide wording (SEO)');
  p = await open(); await p.goto(base + '/Index.html');
  const hTitle = await p.title(), hMeta = await p.getAttribute('meta[name=description]', 'content'), hH1 = (await p.textContent('h1')).replace(/\s+/g, ' ').trim();
  ok(/^Cash Back Realtor Toronto/.test(hTitle) && hTitle.length <= 62, 'homepage title starts with "Cash Back Realtor Toronto" and fits Google: ' + hTitle + ' (' + hTitle.length + ')');
  ok(/cash back realtor/i.test(hMeta) && hMeta.length <= 160, 'homepage meta description has "cash back realtor" and fits (' + hMeta.length + ')');
  ok(/^Toronto Cash Back Realtor/.test(hH1), 'homepage H1 starts "Toronto Cash Back Realtor": ' + hH1);
  ok((await p.getAttribute('meta[property="og:title"]', 'content')) === hTitle && (await p.getAttribute('meta[property="og:description"]', 'content')) === hMeta && (await p.getAttribute('meta[name="twitter:title"]', 'content')) === hTitle, 'homepage share tags match the title and description');
  const homeLinks = await p.$$eval('a', a => a.map(x => x.getAttribute('href')));
  ['/how-cashback-works-ontario.html', '/flat-fee-realtor-toronto.html', '/low-commission-realtor-toronto.html', '/cashback-realtor-vs-cashback-mortgage.html'].forEach(h => ok(homeLinks.includes(h) && fs.existsSync(path.join(DIST, h)), 'homepage links to ' + h));
  await p._ctx.close();
  p = await open(); await p.goto(base + '/how-cashback-works-ontario.html');
  ok(/Cash Back Real Estate/.test(await p.title()) && /Cash Back Real Estate/.test(await p.textContent('h1')), 'how-cashback-works-ontario: title and H1 use "cash back real estate"');
  ok(/cash back real estate/i.test(await p.textContent('.page-hero-sub')), 'how-cashback-works-ontario: intro paragraph uses "cash back real estate"');
  await p._ctx.close();
  p = await open(); await p.goto(base + '/cashback-legal-ontario.html');
  const faqVisible = await p.textContent('#faq'); const faqLd = await p.$$eval('script[type="application/ld+json"]', els => els.map(e => JSON.parse(e.textContent)).find(j => j['@type'] === 'FAQPage'));
  ok(/Can real estate cashback in Canada help with my home purchase\?/.test(faqVisible), 'legal page shows the new FAQ question');
  ok(faqLd.mainEntity.some(q => /Can real estate cashback in Canada/.test(q.name)), 'legal page FAQ schema includes the new question');
  ok(faqLd.mainEntity.every(q => faqVisible.includes(q.name)), 'every FAQ schema question is also visible on the page (' + faqLd.mainEntity.length + ')');
  ok(!faqLd.mainEntity.some(q => /   /.test(q.acceptedAnswer.text)), 'FAQ answers have no stray gaps');
  await p._ctx.close();
  const mortgageLinkers = htmlFiles.filter(f => read(f).includes('href="/cashback-realtor-vs-cashback-mortgage.html"') && f !== 'cashback-realtor-vs-cashback-mortgage.html');
  ok(mortgageLinkers.length >= 6, 'cashback-vs-mortgage page is linked from ' + mortgageLinkers.length + ' pages (need 6+)');

  section('Market data (TRREB November 2026)');
  const cityFiles = htmlFiles.filter(f => /-cashback-realtor\.html$/.test(f) && f !== 'toronto-listing-agent.html');
  const staleMonth = [], badCashback = [];
  cityFiles.forEach(f => { const h = read(f);
    if (!/November 2026/.test(h) || /September 2026|October 2026|August 2026|July 2026/.test(h.replace(/<script[\s\S]*?<\/script>/g, ''))) staleMonth.push(f);
    const m = /average sale price (?:in|across)[^$]*\$([\d,]+)/.exec(h.replace(/<[^>]+>/g, ' ')); const c = /Average cashback[^$]*\$([\d,]+)|\$([\d,]+)<\/[^>]*>\s*<[^>]*>[^<]*(?:avg|average) cashback/i.exec(h);
    if (m) { const exp = Math.round(parseInt(m[1].replace(/,/g, ''), 10) * 0.025 - BUYER).toLocaleString('en-US'); if (!h.includes('$' + exp)) badCashback.push(f + ' expects $' + exp); } });
  ok(cityFiles.length >= 20 && staleMonth.length === 0, cityFiles.length + ' city pages all cite November 2026 and none still cite an older month: ' + staleMonth.slice(0, 4).join(', '));
  ok(badCashback.length === 0, 'each city page shows the cashback worked out from its own average price (avg x 2.5% - the buyer fee): ' + badCashback.slice(0, 3).join(' | '));
  ok(/November 2026/.test(read('toronto-market-trends.html')) && !/September 2026|August 2026/.test(read('toronto-market-trends.html')) && /\$991,853/.test(read('toronto-market-trends.html')), 'market trends page shows November 2026 and the GTA average $991,853');

  const nbrData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'neighbourhoods.json'), 'utf8'));
  const nbrBad = [];
  nbrData.neighbourhoods.forEach(n => { const h = read(n.slug + '.html'); const avg = '$' + n.district.avg.toLocaleString('en-CA');
    if (!/November 2026/.test(h) || /September 2026|October 2026|July 2026|August 2026/.test(h) || !h.includes('District ' + n.district.code) || !h.includes(avg) || !/across <strong>\d+<\/strong> sales/.test(h) || !/Typical price ranges/.test(h)) nbrBad.push(n.slug); });
  ok(nbrData.neighbourhoods.length === 12 && nbrBad.length === 0, 'all 12 neighbourhood pages show the TRREB November 2026 district figures and label the price ranges as estimates: ' + nbrBad.join(', '));

  section('Brokerage name');
  ok(!htmlFiles.some(f => /Realty Plus/i.test(read(f))) && !/Realty Plus/i.test(fs.readFileSync(path.join(DIST, 'llms.txt'), 'utf8')), 'the brokerage is always named Smart Brokerages (no "Realty Plus" anywhere)');

  section('Recent deals page');
  const dealsHtml = read('recent-deals.html');
  const dealsNoindex = /<meta[^>]+name="robots"[^>]+noindex/i.test(dealsHtml);
  ok(dealsNoindex || !/\[(Neighbourhood|Beds|Baths)\]/.test(dealsHtml), 'recent-deals.html has no [placeholders] left unless it is still noindex');
  ok(!/Northcliffe|Dunsmore|Terra R/i.test(dealsHtml.split('<section class="rd-body">')[1] || ''), 'recent-deals.html shows no house street addresses (condo addresses are allowed)');

  const dealsData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'deals.json'), 'utf8')).deals;
  ok(!dealsData.some(d => d.illustration) || /some images are illustrations/i.test(dealsHtml), 'recent-deals.html says so in plain view when any image is an AI illustration');
  const homeHtml = read('Index.html');
  ok(!/\{\{HOME_DEALS|\[Neighbourhood\]/.test(homeHtml) && (homeHtml.match(/class="deal-card"/g) || []).length >= 3, 'homepage shows the recent deals strip (3+ cards, no placeholders)');
  ok(!/href="\/recent-deals\.html"/.test(homeHtml) || !/\[(Neighbourhood|Beds|Baths)\]/.test(dealsHtml), 'the homepage only links to the deals page once that page has no [placeholders]');

  section('Pricing (buyer ' + usd(BUYER) + ' + HST, seller ' + usd(SELLER) + ' + HST)');
  // Shared bits that legitimately show both fees on every page: the footer fee line and the business "priceRange".
  const withoutShared = f => read(f).replace(/<p class="foot-fees">[^<]*<\/p>/, '').replace(/"priceRange": "[^"]*"/g, '');
  // Pages about selling (or buying and selling), where the seller fee may appear.
  const sellerPages = ['toronto-listing-agent', 'flat-fee-realtor-toronto', 'selling-guides', 'selling-a-condo-toronto', 'home-selling-guide-toronto', 'fsbo-vs-flat-fee-realtor', 'low-commission-realtor-toronto', 'downsizing-to-a-condo-toronto', 'toronto-market-trends', 'calculators', 'recent-deals'].map(x => x + '.html');
  const oldFeeLeaks = htmlFiles.filter(f => !sellerPages.includes(f) && withoutShared(f).includes(usd(SELLER)));
  ok(oldFeeLeaks.length === 0, 'no buyer page still shows the seller fee ' + usd(SELLER) + ': ' + oldFeeLeaks.slice(0, 6).join(', '));
  ok(!htmlFiles.some(f => /\{\{[A-Z]/.test(read(f))) && !/\{\{[A-Z]/.test(fs.readFileSync(path.join(DIST, 'llms.txt'), 'utf8')), 'no unreplaced {{pricing tokens}} on any page or in llms.txt');
  ok((read('toronto-listing-agent.html').match(/\$4,999/g) || []).length >= 8 && read('toronto-listing-agent.html').includes('<h1>Full Service.<br><em>Flat ' + usd(SELLER) + '.</em></h1>'), 'the seller page keeps its ' + usd(SELLER) + ' listing fee in the headline and body')
  p = await open(); await p.goto(base + '/Index.html'); await p.waitForTimeout(300);
  ok((await p.textContent('#calc-cashback')).trim() === usd(Math.round(900000 * 0.025 - BUYER)), 'homepage calculator starts at $900,000 x 2.5% less the buyer fee');
  await p.fill('#price-text', '1,000,000'); await p.dispatchEvent('#price-text', 'input'); await p.waitForTimeout(200);
  ok((await p.textContent('#calc-cashback')).trim() === usd(Math.round(1000000 * 0.025 - BUYER)), 'homepage calculator: $1,000,000 gives ' + usd(Math.round(1000000 * 0.025 - BUYER)));
  p = await open(); await p.goto(base + '/calculators.html'); await p.waitForTimeout(300);
  await p.evaluate(() => { document.getElementById('cb-price').value = 1000000; document.getElementById('cb-comm').value = 2.5; cbSetMode('buy'); });
  ok((await p.textContent('#cb-result')).replace(/\s/g, '') === usd(Math.round(1000000 * 0.025 - BUYER)), 'calculators page, buying: $1,000,000 gives the cashback less the buyer fee');
  await p.evaluate(() => cbSetMode('sell'));
  ok((await p.textContent('#cb-fee')).includes(SELLER.toLocaleString('en-US')), 'calculators page, selling: the fee shown is the seller fee ' + usd(SELLER));
  const dealsRaw = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'deals.json'), 'utf8'));
  ok(dealsRaw.fee === 4999 && /fee in place when each deal closed/.test(read('recent-deals.html')) && read('recent-deals.html').includes(usd(BUYER) + ' + HST'), 'recent deals are worked out at the fee they closed at ($4,999) and the page says so');

  section('Showing fee ($40 + HST, no free first showing)');
  const stale = [], bareFee = [];
  htmlFiles.forEach(f => { const t = read(f).replace(/<script[^>]*src[^>]*>/g, '');
    if (/first showing (is |always |with us is )?free|free (first )?showing|first free|still free|showing[^.<]{0,30}\\bfree\\b|\$30 (each|per)|\(\$30|after the first (free )?one|first one -- typically/i.test(t)) stale.push(f);
    (t.match(/\$40(?![,\dK])[^<]{0,14}/g) || []).forEach(m => { if (!/^\$40\s*(\+ HST|each|per showing|CAD plus HST)/.test(m)) bareFee.push(f + ': ' + m); }); });
  ok(stale.length === 0, 'no page still says the first showing is free or $30: ' + stale.slice(0, 5).join(', '));
  ok(bareFee.length === 0, 'every $40 is clearly a per-showing fee ("each", "per showing" or "+ HST"): ' + bareFee.slice(0, 3).join(' | '));
  ok(htmlFiles.every(f => /Showings \$40 \+ HST each/.test(read(f))), 'every page footer states "Showings $40 + HST each"');
  ok(htmlFiles.every(f => read(f).includes('Flat fee ' + usd(BUYER) + ' + HST to buy, ' + usd(SELLER) + ' + HST to sell. Showings $40 + HST each.')), 'every page footer has the visible fee line (buy fee, sell fee and $40 + HST)');
  ok(read('Index.html').includes(usd(BUYER) + ' + HST') && read('how-cashback-works.html').includes(usd(BUYER) + ' + HST fee'), 'homepage and how-it-works FAQs say the buyer fee is plus HST');
  ok(read('Index.html').includes('"priceRange": "' + usd(SELLER) + ' to ' + usd(BUYER) + ' + HST flat fee"') && fs.readFileSync(path.join(DIST, 'llms.txt'), 'utf8').includes('Flat buyer fee: ' + usd(BUYER) + ' + HST'), 'structured data and llms.txt state the buyer and seller fee plus HST');
  p = await open(); await p.goto(base + '/Index.html');
  const faqFirst = await p.textContent('#faq-service .faq-q');
  ok(/How much do showings cost\?/.test(faqFirst), 'homepage FAQ: "How much do showings cost?" is the first question: ' + faqFirst.trim().slice(0, 40));
  ok(/\$40 \+ HST per showing/.test(await p.textContent('.how-steps-desktop')) && /\$40 \+ HST per showing/.test(await p.textContent('.how-steps-mobile, .how-steps-mob, .how-section')), 'homepage "Book a showing" step states $40 + HST per showing');
  await p._ctx.close();
  ok(!/\$40/.test(read('Index.html').match(/id="modal-sub"[^>]*>[^<]*/)[0]) && !/success-fee/.test(read('Index.html')) && !/\$40/.test(read('our-story.html').match(/id="form-success"[\s\S]*?<\/div>\s*<\/div>/)[0]), 'booking pop-up and confirmation message do not mention the showing fee');
  ok(/\$40 CAD plus HST/.test(fs.readFileSync(path.join(DIST, 'llms.txt'), 'utf8')) && !/\$30 each|First showing is free/.test(fs.readFileSync(path.join(DIST, 'llms.txt'), 'utf8')), 'llms.txt states the new showing fee');
  ok(/Showings are \$40 \+ HST each/.test(read('Index.html')) && /\$40 \+ HST/.test(read('how-cashback-works.html')) && /\$40 \+ HST/.test(read('toronto-cashback-realtor.html')), 'homepage, how-it-works and city pages state the fee');
  section('Farsi page');
  p = await open(); await p.goto(base + '/farsi-speaking-realtor-toronto.html');
  ok(await p.evaluate(() => { const w = document.querySelector('.fa-page'); return !!w && w.getAttribute('lang') === 'fa' && w.getAttribute('dir') === 'rtl'; }), 'Farsi page content is marked lang="fa" dir="rtl"');
  ok((await p.$$('h1')).length === 1 && /[\u0600-\u06FF]/.test(await p.textContent('h1')), 'Farsi page has one H1, written in Farsi');
  const faText = await p.textContent('.fa-page');
  ok(/Smart Brokerages/.test(faText) && /RECO/.test(faText), 'Farsi page names Smart Brokerages and RECO');
  const fa = n => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]).replace(/,/g, '٬');
  ok(faText.includes(fa(BUYER.toLocaleString('en-US'))) && faText.includes(fa(Math.round(1000000 * 0.025 - BUYER).toLocaleString('en-US'))) && /۲٫۵٪/.test(faText) && !/\d/.test(faText.replace(/\(437\) 443-7556/, '')), 'Farsi page states the fee, cashback and 2.5% assumption in Persian digits (only the phone number keeps Latin digits)');
  ok(/ریلتور/.test(await p.title()) && /ریلتور/.test(await p.textContent('h1')) && /مشاور املاک/.test(faText), 'Farsi page uses both "ریلتور" (realtor) and "مشاور املاک" in the title and H1/body');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.guide-eyebrow')).letterSpacing === 'normal' || getComputedStyle(document.querySelector('.guide-eyebrow')).letterSpacing === '0px'), 'Farsi page has no letter-spacing (it breaks Persian letters)');
  ok(await p.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px "Vazirmatn NL"', '\u0641\u0627\u0631\u0633\u06cc'); }), 'Farsi page: the Vazirmatn font loads and is used for Persian text');
  const faLd = await p.$$eval('script[type="application/ld+json"]', els => els.map(e => JSON.parse(e.textContent)).find(j => j['@type'] === 'FAQPage'));
  const faQs = await p.$$eval('details.fa-faq summary', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
  ok(faQs.length === 8 && !!faLd && faLd.mainEntity.length === faQs.length && faLd.mainEntity.every(q => faQs.includes(q.name.replace(/\s+/g, ' ').trim())), 'Farsi FAQ: ' + faQs.length + ' questions, each also in the FAQPage markup');
  await p.click('details.fa-faq summary'); ok(await p.evaluate(() => document.querySelector('details.fa-faq').open && document.querySelector('details.fa-faq p').offsetHeight > 0), 'Farsi FAQ: a question opens and shows its answer');
  ok(/۴۰ دلار/.test(faQs.join(' ') + await p.textContent('.fa-faq-list')) && !/\$30|رایگان بود/.test(await p.textContent('.fa-faq-list')), 'Farsi FAQ states the showing fee and no free first showing');
  ok(await p.evaluate(() => { const c = document.querySelector('.fa-trust'); const i = c && c.querySelector('img'); return !!c && !!i && i.complete && i.naturalWidth > 0 && /لاله موسوی/.test(c.textContent) && /RECO/.test(c.textContent) && !!c.querySelector('a[href*="share.google"]') && !!c.querySelector('button'); }), 'Farsi page: trust card near the top (photo, name, licence and membership, Google rating, booking button)');
  await p.evaluate(() => openModal()); ok(await p.isVisible('#f-name'), 'Farsi page: booking pop-up opens');
  await p._ctx.close();
  const faLinkers = htmlFiles.filter(f => read(f).includes('href="/farsi-speaking-realtor-toronto.html"'));
  ok(faLinkers.length === htmlFiles.length, 'Farsi page is linked from every page through the footer (' + faLinkers.length + ' of ' + htmlFiles.length + ')');
  ok(/farsi-speaking-realtor-toronto\.html/.test(read('our-story.html')), 'Our Story links to the Farsi page');
  ok(/farsi-speaking-realtor-toronto\.html/.test(fs.readFileSync(path.join(DIST, 'sitemap.xml'), 'utf8')), 'Farsi page is in the sitemap');

  section('Dev site stays out of analytics and HubSpot');
  const hcRe = /window\.HC_PROD = (\/.*?\/)\.test\(location\.hostname\)/.exec(read('Index.html'));
  ok(!!hcRe, 'live-site detector is present in every page head');
  if (hcRe) { const re = eval(hcRe[1]); ok(['homecashbacks.ca', 'www.homecashbacks.ca'].every(h => re.test(h)) && ['homecashbacksdev.netlify.app', 'deploy-preview-1--homecashbacksdev.netlify.app', 'localhost', 'homecashbacks.ca.evil.com', 'evilhomecashbacks.ca'].every(h => !re.test(h)), 'only homecashbacks.ca and www.homecashbacks.ca count as the live site'); }
  p = await open(390, null, true); const devReqs = [];
  p.on('request', r => devReqs.push(r.method() + ' ' + r.url()));
  await p.goto(base + '/Index.html'); await p.waitForTimeout(300); await p.evaluate(() => openModal());
  await p.fill('#f-name', 'Dev'); await p.fill('#f-lastname', 'Tester'); await p.fill('#f-email', 'dev+test@example.com'); await p.fill('#f-phone', '416-555-1234'); await p.click('#f-submit'); await p.waitForTimeout(600);
  ok(await p.evaluate(() => window.HC_PROD === false), 'non-live host: window.HC_PROD is false');
  ok(!devReqs.some(u => /hsforms|hs-scripts|hubspot|clarity\.ms|googletagmanager|google-analytics/.test(u)), 'non-live host: no requests to HubSpot, Clarity or Google Analytics');
  ok(devReqs.some(u => u.startsWith('POST ' + base)) && await p.isVisible('#form-success'), 'non-live host: form still posts to Netlify Forms and shows success');
  await p._ctx.close();


  section('Cookie settings (opt-out, no pop-up)');
  {
    const trackers = p => p.evaluate(() => ({ ga: !!document.querySelector('script[src*="googletagmanager.com"]'), hs: !!document.querySelector('script[src*="hs-scripts.com"]'), cl: !!document.querySelector('script[src*="clarity.ms"]') }));
    p = await open(390, null, false, false); await p.goto(base + '/Index.html'); await p.waitForTimeout(500);
    const t1 = await trackers(p);
    ok(!(await p.locator('#hc-consent').count()) && t1.ga && t1.hs && t1.cl, 'first visit: no pop-up, and tracking runs by default (implied consent)');
    await p.evaluate(() => document.querySelector('.foot-cookie-btn').click()); await p.waitForTimeout(200);
    const btnH = await p.locator('.hc-consent-btn').evaluateAll(b => b.map(x => Math.round(x.getBoundingClientRect().height)));
    ok(await p.locator('#hc-consent').isVisible() && btnH.length === 2 && btnH.every(h => h >= 44), 'footer "Cookie settings" opens the notice with Decline and Accept (44px+)');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'cookie notice causes no sideways scrolling at 390px');
    await p.click('.hc-consent-btn[data-c="declined"]'); await p.waitForTimeout(200);
    ok(!(await p.locator('#hc-consent').count()) && (await p.evaluate(() => localStorage.getItem('hc_consent'))) === 'declined' && (await p.evaluate(() => window['ga-disable-G-068EB5V10X'])) === true, 'Decline hides the notice, saves the choice and switches Google Analytics off');
    await p.reload(); await p.waitForTimeout(400);
    const t2 = await trackers(p);
    ok(!t2.ga && !t2.hs && !t2.cl && !(await p.locator('#hc-consent').count()), 'after declining, Google Analytics, HubSpot tracking and Clarity do not load and the notice stays away');
    await p.evaluate(() => document.querySelector('.foot-cookie-btn').click()); await p.waitForTimeout(200);
    await p.evaluate(() => document.querySelector('.foot-cookie-btn').click()); await p.waitForTimeout(200);
    ok(await p.locator('#hc-consent').isVisible(), 'Cookie settings reopens the notice after declining');
    await p.click('.hc-consent-btn[data-c="accepted"]'); await p.reload(); await p.waitForTimeout(400);
    const t3 = await trackers(p);
    ok(t3.ga && t3.hs && t3.cl && !(await p.locator('#hc-consent').count()), 'Accept after declining turns tracking back on from the next page');
    await p._ctx.close();
    p = await open(1280, null, false, false); await p.goto(base + '/Index.html'); await p.waitForTimeout(400);
    ok(!(await p.locator('#hc-consent').count()) && (await p.locator('.foot-cookie-btn').count()) === 1, 'desktop: no pop-up, and the footer has Cookie settings');
    await p._ctx.close();
  }
  section('Privacy policy');
  p = await open(); await p.goto(base + '/privacy.html'); ok(/test different wording on buttons/.test(await p.textContent('body')), 'discloses the button test'); await p._ctx.close();

  await browser.close(); server.close();
  console.log('\n' + '='.repeat(50) + `\nRESULT: ${pass} passed, ${fail} failed` + (warnings.length ? ` | warnings: ${warnings.join('; ')}` : ''));
  process.exit(fail ? 1 : 0);
})();

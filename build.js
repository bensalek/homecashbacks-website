// HomeCashbacks Build Script
// node build.js — Netlify runs this on every push
const fs = require('fs');
const path = require('path');
const CleanCSS = require('clean-css');

const COMPONENTS_DIR = './components';
const PAGES_DIR = './pages';
const ASSETS_DIR = './assets';
const DIST_DIR = './dist';

// ── PRICING TOKENS ──────────────────────────────────────────────────────────
// The flat fees live in data/pricing.json. Pages, templates, data files and llms.txt use tokens;
// they are replaced in every built .html file and llms.txt (see applyPricingTokens below).
//   {{BUYER_FEE}} -> $5,999    {{BUYER_FEE_NUM}} -> 5999    {{BUYER_FEE_FA}} -> ۵٬۹۹۹    {{SELLER_FEE}} -> $4,999
//   {{CB:1000000}}      cashback on a $1,000,000 purchase (commission % x price - buyer fee), exact, e.g. $19,001
//   {{CB:1000000:2}}    same with a 2% commission
//   {{CBR:1000000}}     same, rounded to the nearest $500    {{CBF:1000000}} rounded down to the nearest $500
//   {{CBFA:..}} {{CBRFA:..}} {{CBFFA:..}}  the same figures in Persian digits without the $ sign (Farsi page)
//   {{CBD:1000000:50}}  how much more the flat fee returns than a plan that gives back 50% of the commission (nearest $500)
//   {{X:50}}            home price above which the flat fee returns more than a plan that gives back 50% of the commission
const PRICING = JSON.parse(fs.readFileSync('./data/pricing.json', 'utf8'));
function moneyEn(n) { return '$' + Math.round(n).toLocaleString('en-CA'); }
function toFa(str) {
  return String(str).replace(/\d/g, function(d) { return '۰۱۲۳۴۵۶۷۸۹'[d]; }).replace(/,/g, '٬');
}
function cashbackAt(price, pct) { return Math.round(price * (pct === undefined ? PRICING.commissionPct : pct) / 100 - PRICING.buyerFee); }
function applyPricingTokens(text) {
  return text
    .replace(/\{\{BUYER_FEE_NUM\}\}/g, String(PRICING.buyerFee))
    .replace(/\{\{BUYER_FEE_FA\}\}/g, toFa(PRICING.buyerFee.toLocaleString('en-CA')))
    .replace(/\{\{BUYER_FEE\}\}/g, moneyEn(PRICING.buyerFee))
    .replace(/\{\{SELLER_FEE_NUM\}\}/g, String(PRICING.sellerFee))
    .replace(/\{\{SELLER_FEE\}\}/g, moneyEn(PRICING.sellerFee))
    .replace(/\{\{(CB|CBR|CBF)(FA)?:(\d+)(?::([\d.]+))?\}\}/g, function(m, kind, fa, price, pct) {
      var v = cashbackAt(Number(price), pct === undefined ? undefined : Number(pct));
      if (kind === 'CBR') v = Math.round(v / 500) * 500;
      if (kind === 'CBF') v = Math.floor(v / 500) * 500;
      var out = moneyEn(v);
      return fa ? toFa(out.slice(1)) : out;   // Persian digits, no $ sign (the Farsi page writes "دلار")
    })
    .replace(/\{\{CBD(FA)?:(\d+):(\d+)\}\}/g, function(m, fa, price, share) {
      // how much more the flat fee returns than a plan that gives back `share`% of the commission, rounded to the nearest $500
      var v = Math.round((cashbackAt(Number(price)) - Number(price) * PRICING.commissionPct / 100 * Number(share) / 100) / 500) * 500;
      var out = moneyEn(v);
      return fa ? toFa(out.slice(1)) : out;   // Persian digits, no $ sign (the Farsi page writes "دلار")
    })
    .replace(/\{\{X:(\d+)(FA)?\}\}/g, function(m, share, fa) {
      var p = PRICING.buyerFee / (PRICING.commissionPct / 100 * (1 - Number(share) / 100));
      var out = moneyEn(Math.round(p / 10000) * 10000);
      return fa ? toFa(out.slice(1)) : out;   // Persian digits, no $ sign (the Farsi page writes "دلار")
    });
}

// Read shared components
const head = fs.readFileSync(path.join(COMPONENTS_DIR, 'head.html'), 'utf8');
const nav = fs.readFileSync(path.join(COMPONENTS_DIR, 'nav.html'), 'utf8');
const modal = fs.readFileSync(path.join(COMPONENTS_DIR, 'modal.html'), 'utf8');
const footer = fs.readFileSync(path.join(COMPONENTS_DIR, 'footer.html'), 'utf8');
const sharedJs = fs.readFileSync(path.join(ASSETS_DIR, 'shared.js'), 'utf8');

// Netlify form detection — off-screen, never visible
// Field names must match components/modal.html, or Netlify drops those values.
const NETLIFY_FORM = '<div aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden"><form name="contact" data-netlify="true" netlify-honeypot="bot-field"><input type="text" name="firstname" tabindex="-1"/><input type="text" name="lastname" tabindex="-1"/><input type="text" name="email" tabindex="-1"/><input type="tel" name="phone" tabindex="-1"/><input type="hidden" name="source" tabindex="-1"/><textarea name="note" tabindex="-1"></textarea><input type="checkbox" name="marketing_updates" value="yes" tabindex="-1"/></form></div>';


// Prepare /dist
if (fs.existsSync(DIST_DIR)) fs.rmSync(DIST_DIR, { recursive: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

// Copy assets to /dist/assets/ — minify CSS files
var distAssets = path.join(DIST_DIR, 'assets');
fs.mkdirSync(distAssets, { recursive: true });
var cssMinifier = new CleanCSS({ level: 2 });
fs.readdirSync(ASSETS_DIR).forEach(function(file) {
  var srcPath = path.join(ASSETS_DIR, file);
  if (fs.statSync(srcPath).isDirectory()) return;
  var destPath = path.join(distAssets, file);
  if (file.endsWith('.css')) {
    var original = fs.readFileSync(srcPath, 'utf8');
    var minified = cssMinifier.minify(original).styles;
    fs.writeFileSync(destPath, minified, 'utf8');
    var saving = Math.round((1 - minified.length / original.length) * 100);
    console.log('  minified: assets/' + file + ' (-' + saving + '%)');
  } else {
    fs.copyFileSync(srcPath, destPath);
    console.log('  copied: assets/' + file);
  }
});

// Copy fonts subfolder to /dist/assets/fonts/
var distFonts = path.join(distAssets, 'fonts');
fs.mkdirSync(distFonts, { recursive: true });
var fontsDir = path.join(ASSETS_DIR, 'fonts');
if (fs.existsSync(fontsDir)) {
  fs.readdirSync(fontsDir).forEach(function(file) {
    fs.copyFileSync(path.join(fontsDir, file), path.join(distFonts, file));
    console.log('  copied: assets/fonts/' + file);
  });
}

// Copy logos subfolder to /dist/assets/logos/
var distLogos = path.join(distAssets, 'logos');
fs.mkdirSync(distLogos, { recursive: true });
var logosDir = path.join(ASSETS_DIR, 'logos');
if (fs.existsSync(logosDir)) {
  fs.readdirSync(logosDir).forEach(function(file) {
    fs.copyFileSync(path.join(logosDir, file), path.join(distLogos, file));
    console.log('  copied: assets/logos/' + file);
  });
}

// Copy deals subfolder to /dist/assets/deals/
var distDeals = path.join(distAssets, 'deals');
fs.mkdirSync(distDeals, { recursive: true });
var dealsDir = path.join(ASSETS_DIR, 'deals');
if (fs.existsSync(dealsDir)) {
  fs.readdirSync(dealsDir).forEach(function(file) {
    fs.copyFileSync(path.join(dealsDir, file), path.join(distDeals, file));
    console.log('  copied: assets/deals/' + file);
  });
}

// Copy root-level files to /dist
['favicon.ico','favicon.svg','favicon-32.png','apple-touch-icon.png','sitemap.xml','_redirects','robots.txt','llms.txt','083dafa7dee34db2a1e46a7adce57fe5.txt','og-image.png'].forEach(function(file) {
  if (fs.existsSync(file)) {
    fs.copyFileSync(file, path.join(DIST_DIR, file));
    console.log('  copied: ' + file);
  }
});

// Assemble each page
var pages = fs.readdirSync(PAGES_DIR).filter(function(f) {
  return f.endsWith('.html') && !f.startsWith('_');
});

// Copy _headers and _redirects to dist
['_headers','_redirects'].forEach(function(f){
  if (fs.existsSync(f)) fs.copyFileSync(f, path.join(DIST_DIR, f));
});

pages.forEach(function(filename) {
  var page = fs.readFileSync(path.join(PAGES_DIR, filename), 'utf8');

  // Recent deals: cards come from data/deals.json (page + homepage strip)
  var dealsFile = JSON.parse(fs.readFileSync('./data/deals.json', 'utf8'));
  var dealsAll = dealsFile.deals;
  var dealsFee = dealsFile.fee; // the buyer fee when these deals closed (not today's fee)
  var dealsEsc = function(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var dealPrice = function(d) { return d.price ? ' &middot; $' + Number(d.price).toLocaleString('en-CA') : ''; };
  var dealOutcome = function(d) {
    if (d.amount) return { lead: d.lead, amount: d.amount, tail: d.tail };
    return { lead: 'Buyer received about', amount: '$' + (Math.round((d.price * (d.commission || 0.025) - dealsFee) / 100) * 100).toLocaleString('en-CA'), tail: 'in cashback' };
  };
  var dealsHavePlaceholders = dealsAll.some(function(d) { return JSON.stringify(d).indexOf('[') !== -1; });
  if (page.indexOf('{{HOME_DEALS}}') !== -1) {
    // Homepage strip: the buyer deals with the biggest cashback (worked out at the fee they closed at), best first
    var dealAmount = function(d) { return d.amount ? Number(String(d.amount).replace(/[^\d]/g, '')) : d.price * (d.commission || 0.025) - dealsFee; };
    var homeDeals = dealsAll.filter(function(d) { return d.image && !d.illustration && d.type !== 'Seller' && d.neighbourhood.indexOf('[') === -1; })   // real photos only on the homepage
      .sort(function(a, b) { return dealAmount(b) - dealAmount(a); }).slice(0, 3);
    var homeCards = homeDeals.map(function(d) {
      var o = dealOutcome(d);
      return '      <div class="deal-card">\n' +
        '        <div class="deal-photo"><img src="' + dealsEsc(d.image) + '" alt="' + dealsEsc(d.neighbourhood + ', ' + d.city) + '" class="deal-thumb" width="400" height="210" loading="lazy"/>' + (d.illustration ? '<span class="deal-badge">Illustration</span>' : '') + '</div>\n' +
        '        <div class="deal-info">\n' +
        '          <span class="deal-tag">' + dealsEsc(d.type) + '</span>\n' +
        '          <div class="deal-location">' + dealsEsc(d.neighbourhood) + ', ' + dealsEsc(d.city) + '</div>\n' +
        '          <p class="deal-desc">' + dealsEsc(d.property) + dealPrice(d) + '</p>\n' +
        '          <div class="deal-out"><span class="deal-lead">' + dealsEsc(o.lead) + '</span><span class="deal-amt">' + dealsEsc(o.amount) + '</span><span class="deal-tail">' + dealsEsc(o.tail) + '</span></div>\n' +
        '        </div>\n' +
        '      </div>';
    }).join('\n');
    var homeDots = homeDeals.map(function(d, i) { return '      <button class="deals-dot' + (i === 0 ? ' active' : '') + '" aria-label="Deal ' + (i + 1) + '" onclick="dealsGoTo(' + i + ')"></button>'; }).join('\n');
    // the link to the full page stays hidden while that page still has [placeholders]
    // no note under the strip; it only appears if an AI illustration ever gets onto the homepage
    var homeNote = homeDeals.some(function(d) { return d.illustration; }) ? '    <p class="deals-note">Some images are illustrations, not photos of the actual homes.</p>' : '';
    var homeLink = homeNote + (dealsHavePlaceholders ? '' : (homeNote ? '\n' : '') + '    <p class="deals-more"><a href="/recent-deals.html">See all recent deals &rarr;</a></p>');
    page = page.replace('{{HOME_DEALS}}', homeCards).replace('{{HOME_DEALS_DOTS}}', homeDots).replace('{{HOME_DEALS_LINK}}', homeLink);
  }

  // Recent deals page: cards come from data/deals.json
  if (page.indexOf('{{DEALS_GRID}}') !== -1) {
    var esc = dealsEsc;
    var icon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/></svg>';
    var iconCondo = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M11 21v-3h2v3"/></svg>';
    var dealsGrid = dealsAll.map(function(d) {
      var o = dealOutcome(d), lead = o.lead, amount = o.amount, tail = o.tail;
      var spec = esc(d.property) + dealPrice(d);
      var photo = d.image
        ? '<img src="' + esc(d.image) + '" alt="' + esc(d.neighbourhood + ', ' + d.city) + '" width="400" height="210" loading="lazy"/>'
        : '<div class="rd-tile">' + (/condo/i.test(d.property) ? iconCondo : icon) + '<span class="rd-tile-city">' + esc(d.city) + '</span><span class="rd-tile-type">' + esc(d.property) + '</span></div>';
      return '    <div class="rd-card" data-type="' + esc(d.type) + '">\n' +
        '      <div class="rd-photo">' + photo + '' + '</div>\n' +
        '      <div class="rd-info">\n' +
        '        <span class="rd-tag">' + esc(d.type) + '</span>\n' +
        '        <div class="rd-loc">' + esc(d.neighbourhood) + ', ' + esc(d.city) + '</div>\n' +
        '        <div class="rd-spec">' + spec + '</div>\n' +
        '        <div class="rd-out"><span class="rd-lead">' + esc(lead) + '</span><span class="rd-amt">' + esc(amount) + '</span><span class="rd-tail">' + esc(tail) + '</span></div>\n' +
        '      </div>\n' +
        '    </div>';
    }).join('\n');
    page = page.replace('{{DEALS_GRID}}', dealsGrid);
  }

  // ── Extract head content ────────────────────────────────────────────────
  var headMatch = page.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
  var fullHead = headMatch ? headMatch[1] : '';

  // Page-specific styles (keep as-is)
  var pageStyles = (fullHead.match(/<style[^>]*>[\s\S]*?<\/style>/gi) || []).join('\n');

  // Page-specific CSS links (e.g. index.css, listing.css etc — NOT styles.css which comes from head.html)
  var pageCssLinks = (fullHead.match(/<link rel="stylesheet" href="\/assets\/(?!styles)[^"]*\.css"[^>]*>/gi) || []).join('\n');

  // Page meta: title, description, canonical, og tags only
  var pageMeta = fullHead
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<meta charset[^>]*>/gi, '')
    .replace(/<meta name="viewport"[^>]*>/gi, '')
    .replace(/<link rel="icon"[^>]*>/gi, '')
    .replace(/<link rel="apple-touch-icon"[^>]*>/gi, '')
    .replace(/<link rel="preconnect"[^>]*>/gi, '')
    .replace(/<link href="https:\/\/fonts\.googleapis[^>]*>/gi, '')
    .replace(/<script async src="https:\/\/www\.googletagmanager[^>]*><\/script>/gi, '')
    .replace(/<script>[\s\S]*?gtag[\s\S]*?<\/script>/gi, '')
    .replace(/<link rel="stylesheet" href="\/assets\/styles[^>]*>/gi, '')
    .replace(/<link rel="stylesheet" href="\/assets\/(?!styles)[^"]*\.css"[^>]*>/gi, '')
    .replace(/<!-- Google tag[^>]*-->/gi, '')
    .trim();

  // ── Extract body content ────────────────────────────────────────────────
  var bodyMatch = page.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  var rawBody = bodyMatch ? bodyMatch[1] : '';

  // Remove any leftover shared structural elements (safety net)
  var bodyClean = rawBody
    .replace(/<div class="modal-overlay"[\s\S]*?<\/div>\s*\n<\/div>\s*\n?/g, '')
    .replace(/<div class="top-bar">[\s\S]*?<\/nav>\s*\n?/g, '')
    .replace(/<footer>[\s\S]*?<\/footer>\s*\n?/g, '')
    .replace(/<!-- (MODAL|NAV|TOP BAR|FOOTER) -->\s*\n?/g, '');

  // Extract page-specific inline scripts
  var pageScripts = (bodyClean.match(/<script(?![^>]*src)[^>]*>[\s\S]*?<\/script>/gi) || []).join('\n');

  // Clean body HTML — remove styles and scripts
  bodyClean = bodyClean
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/src="headshot\.webp"/g, 'src="/assets/headshot.webp"')
    .trim();

  // ── Assemble final page ─────────────────────────────────────────────────
  var assembled =
    '<!DOCTYPE html>\n' +
    '<html lang="en">\n' +
    '<head>\n' +
    '<meta charset="UTF-8"/>\n' +
    '<meta name="viewport" content="width=device-width,initial-scale=1.0"/>\n' +
    pageMeta + '\n' +
    head + '\n' +
    pageCssLinks + '\n' +
    pageStyles + '\n' +
    '</head>\n' +
    '<body>\n' +
    NETLIFY_FORM + '\n' +
    modal + '\n\n' +
    nav + '\n\n' +
    bodyClean + '\n\n' +
    footer + '\n\n' +
    pageScripts + '\n' +
    '<script>\n' + sharedJs + '\n</script>\n' +
    '</body>\n' +
    '</html>';

  // Seller page overrides — replace shared component text in built HTML
  if (filename === 'toronto-listing-agent.html') {
    assembled = assembled
      .replace(/(<button class="foot-cta-btn"[^>]*>)[^<]*/, '$1Get My Home Value')
      .replace(/(<span class="foot-cta-sub">)[^<]*/, '$1No upfront fees. Due at closing only.')
      .replace(/(<div class="modal-tag" id="modal-tag">)[^<]*/, '$1Get My Home Value')
      .replace(/(<div class="modal-title" id="modal-title">)[^<]*/, '$1Tell us about your home')
      .replace(/(<div class="modal-sub"[^>]*>)[^<]*/, '$1We will walk through your home, review the market, and give you an honest price estimate. No commitment required.')
      .replace(/>Claim My Free Showing<\/button>/, '>Request My Home Value</button>')
      .replace(/(<input type="hidden" id="f-source"[^>]*value=")[^"]*"/, '$1seller"');
  }

  fs.writeFileSync(path.join(DIST_DIR, filename), assembled, 'utf8');
  console.log('  built: ' + filename);
});

console.log('\n✓ Build complete — ' + pages.length + ' pages assembled into /dist');

// ── CITY PAGE GENERATOR ────────────────────────────────────────────────────
(function generateCityPages() {
  var citiesData = JSON.parse(fs.readFileSync('./data/cities.json', 'utf8'));
  var template = fs.readFileSync('./templates/city-template.html', 'utf8');

  // Also inject shared components (same as regular pages)
  function assembleCityPage(html, city) {
    var headMatch = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
    var fullHead = headMatch ? headMatch[1] : '';
    var pageStyles = (fullHead.match(/<style[^>]*>[\s\S]*?<\/style>/gi) || []).join('\n');
    var pageMeta = fullHead
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<meta charset[^>]*>/gi, '')
      .replace(/<meta name="viewport"[^>]*>/gi, '')
      .replace(/<link rel="icon"[^>]*>/gi, '')
      .trim();

    var bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    var rawBody = bodyMatch ? bodyMatch[1] : '';
    var pageScripts = (rawBody.match(/<script(?![^>]*src)[^>]*>[\s\S]*?<\/script>/gi) || []).join('\n');
    var bodyClean = rawBody.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '').trim();

    return '<!DOCTYPE html>\n<html lang="en">\n<head>\n' +
      '<meta charset="UTF-8"/>\n<meta name="viewport" content="width=device-width,initial-scale=1.0"/>\n' +
      pageMeta + '\n' + head + '\n' + pageStyles + '\n</head>\n<body>\n' +
      NETLIFY_FORM + '\n' + modal + '\n\n' + nav + '\n\n' +
      bodyClean + '\n\n' + footer + '\n\n' +
      pageScripts + '\n<script>\n' + sharedJs + '\n</script>\n' +
      '</body>\n</html>';
  }

  citiesData.cities.forEach(function(city) {
    var html = template;

    // Basic tokens
    html = html.replace(/{{PAGE_TITLE}}/g,
      city.pageTitle || ('Cashback Realtor ' + city.name + ' | Flat {{BUYER_FEE}} Fee | Home Cashbacks'));
    html = html.replace(/{{META_DESC}}/g, city.metaDesc);
    html = html.replace(/{{NAME}}/g, city.name);
    html = html.replace(/{{SLUG}}/g, city.slug);
    html = html.replace(/{{CASHBACK}}/g, city.cashback);
    html = html.replace(/{{HERO_SUB}}/g, city.heroSub);

    // H1: optional per-city override (e.g. Toronto targets "Cash back realtor Toronto")
    var h1Html = city.h1
      ? city.h1 + (city.h1Tagline ? '<br>' + city.h1Tagline : '')
      : 'Buy in ' + city.name + '.<br><em>Keep the commission.</em>';
    html = html.replace('{{H1_HTML}}', h1Html);

    // Local facts block (optional): neighbourhood examples + recent comps
    var localHtml = '';
    if (city.localFacts) {
      var lf = city.localFacts;
      var rows = (lf.examples || []).map(function(e) {
        var area = e.link ? '<a href="' + e.link + '">' + e.area + '</a>' : e.area;
        return '<tr><td>' + area + '</td><td>' + e.price + '</td><td>' + e.cashback + '</td></tr>';
      }).join('');
      var compsHtml = lf.comps
        ? '<p class="miss-body"><strong>Recent deals:</strong> ' + lf.comps + '</p>'
        : '';
      localHtml =
        '<section class="miss-section" style="background:var(--bg)" id="local-facts">' +
        '<div class="miss-inner">' +
        '<div class="miss-eyebrow-sm">' + city.name + ' examples</div>' +
        '<h2 class="miss-h2">' + lf.title + '</h2>' +
        '<p class="miss-body">' + lf.intro + '</p>' +
        '<div style="overflow-x:auto"><table class="local-facts-table">' +
        '<thead><tr><th>Area</th><th>Typical price</th><th>Cash back</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table></div>' +
        compsHtml +
        '</div></section>';
    }
    html = html.replace('{{LOCAL_FACTS}}', localHtml);
    html = html.replace(/{{MARKET_DATE}}/g, city.marketDate);
    html = html.replace(/{{MARKET_TITLE}}/g, city.marketTitle);
    html = html.replace(/{{MARKET_TEXT}}/g, city.marketText);
    html = html.replace(/{{LALEH_QUOTE}}/g, city.laleh);
    html = html.replace(/{{SOURCE_SLUG}}/g, city.sourceSlug);
    html = html.replace(/{{CALC_DEFAULT}}/g, city.calcDefault);
    html = html.replace(/{{GEO_LAT}}/g, city.geo.lat);
    html = html.replace(/{{GEO_LNG}}/g, city.geo.lng);
    html = html.replace(/{{DATA_DATE_ISO}}/g, '2026-10-24');

    // Formatted calc default
    html = html.replace(/{{CALC_DEFAULT_FMT}}/g,
      Math.round(city.calcDefault).toLocaleString('en-CA'));

    // Market note (optional)
    var marketNoteHtml = city.marketNote
      ? '<p class="miss-body">' + city.marketNote + '</p>'
      : '';
    html = html.replace('{{MARKET_NOTE}}', marketNoteHtml);

    // Stat boxes
    var statBoxes = city.stats.map(function(s) {
      return '<div class="stat-box' + (s.highlight ? ' highlight' : '') + '">' +
        '<div class="stat-box-val">' + s.val + '</div>' +
        '<div class="stat-box-label">' + s.label + '</div>' +
        '</div>';
    }).join('\n');
    html = html.replace('{{STAT_BOXES}}', statBoxes);

    // Hood cards — first 6 visible, rest hidden with show-more
    function renderHoodCard(h) {
      var linked = !!h.link;
      var classes = 'hood-card' + (linked ? ' hood-card--linked' : ' hood-card--unlinked');
      var tagOpen = linked
        ? '<a href="' + h.link + '" class="' + classes + '">'
        : '<div class="' + classes + '">';
      var tagClose = linked ? '</a>' : '</div>';
      var linkCue = linked
        ? '<div class="hood-link-cue">Schools, commute &amp; cashback \u2192</div>'
        : '';
      return tagOpen +
        '<div class="hood-type">' + h.type + '</div>' +
        '<div class="hood-name">' + h.name + '</div>' +
        '<div class="hood-desc">' + h.desc + '</div>' +
        '<div class="hood-price">' + h.price + '</div>' +
        linkCue +
        tagClose;
    }
    var visibleHoods = city.hoods.slice(0, 6);
    var hiddenHoods = city.hoods.slice(6);
    var visibleCards = visibleHoods.map(renderHoodCard).join('\n');
    var hiddenCount = hiddenHoods.length;
    var hiddenCards = hiddenHoods.map(renderHoodCard).join('\n');
    var showMoreBtn = hiddenCount > 0
      ? '<div class="hood-show-more-wrap">' +
          '<button class="hood-show-more-btn" onclick="toggleHoods(this)">' +
            'Show more neighbourhoods <span class="hood-arrow">↓</span>' +
          '</button>' +
        '</div>'
      : '';
    var hoodHtml =
      '<div class="hood-grid" id="hoods-visible">' + visibleCards + '</div>' +
      (hiddenCount > 0
        ? '<div class="hood-grid hood-grid--hidden" id="hoods-hidden">' + hiddenCards + '</div>'
        : '') +
      showMoreBtn;
    html = html.replace('{{HOOD_CARDS}}', hoodHtml);

    // FAQ items
    var faqItems = city.faqCity.filter(Boolean).map(function(f) {
      return '<div class="miss-faq-item">' +
        '<div class="miss-faq-q"><span class="miss-faq-q-text">' + f.q + '</span>' +
        '<span class="miss-faq-icon">+</span></div>' +
        '<div class="miss-faq-a">' + f.a + '</div>' +
        '</div>';
    }).join('\n');
    html = html.replace('{{FAQ_ITEMS}}', faqItems);

    // FAQ schema
    var faqSchema = JSON.stringify(city.faqCity.filter(Boolean).map(function(f) {
      return {"@type":"Question","name":f.q,"acceptedAnswer":{"@type":"Answer","text":f.a}};
    }));
    html = html.replace('{{FAQ_SCHEMA}}', faqSchema);

    // Also serving chips
    var alsoChips = city.alsoServing.map(function(s) {
      return '<a href="/' + s.slug + '-cashback-realtor.html" class="chip">' + s.name + '</a>';
    }).join('\n');
    html = html.replace('{{ALSO_SERVING_CHIPS}}', alsoChips);

    // Assemble with shared components and write to dist
    var assembled = assembleCityPage(html, city);
    var filename = city.slug + '-cashback-realtor.html';
    fs.writeFileSync(path.join(DIST_DIR, filename), assembled, 'utf8');
    console.log('  generated city: ' + filename);
  });

  console.log('\n✓ City pages generated: ' + citiesData.cities.length);
})();

// ── NEIGHBOURHOOD PAGE GENERATOR ───────────────────────────────────────────
(function generateNeighbourhoodPages() {
  var data = JSON.parse(fs.readFileSync('./data/neighbourhoods.json', 'utf8'));
  var template = fs.readFileSync('./templates/neighbourhood-template.html', 'utf8');

  function assemblePage(html) {
    var headMatch = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
    var fullHead = headMatch ? headMatch[1] : '';
    var pageStyles = (fullHead.match(/<style[^>]*>[\s\S]*?<\/style>/gi) || []).join('\n');
    var pageMeta = fullHead
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<meta charset[^>]*>/gi, '')
      .replace(/<meta name="viewport"[^>]*>/gi, '')
      .replace(/<link rel="icon"[^>]*>/gi, '')
      .trim();
    var bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    var rawBody = bodyMatch ? bodyMatch[1] : '';
    var pageScripts = (rawBody.match(/<script(?![^>]*src)[^>]*>[\s\S]*?<\/script>/gi) || []).join('\n');
    var bodyClean = rawBody.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '').trim();

    return '<!DOCTYPE html>\n<html lang="en">\n<head>\n' +
      '<meta charset="UTF-8"/>\n<meta name="viewport" content="width=device-width,initial-scale=1.0"/>\n' +
      pageMeta + '\n' + head + '\n' + pageStyles + '\n</head>\n<body>\n' +
      NETLIFY_FORM + '\n' + modal + '\n\n' + nav + '\n\n' +
      bodyClean + '\n\n' + footer + '\n\n' +
      pageScripts + '\n<script>\n' + sharedJs + '\n</script>\n' +
      '</body>\n</html>';
  }

  data.neighbourhoods.forEach(function(nbr) {
    var html = template;

    // Basic tokens
    html = html.replace(/{{META_DESC}}/g, nbr.metaDesc || '');
    html = html.replace(/{{NAME}}/g, nbr.name);
    html = html.replace(/{{SLUG}}/g, nbr.slug);
    html = html.replace(/{{CITY_NAME}}/g, nbr.cityName);
    html = html.replace(/{{CITY_SLUG}}/g, nbr.citySlug);
    html = html.replace(/{{HERO_SUB}}/g, nbr.heroSub);
    html = html.replace(/{{OVERVIEW}}/g, nbr.overview);
    html = html.replace(/{{WALK_SCORE}}/g, nbr.walkScore);
    html = html.replace(/{{TRANSIT_SCORE}}/g, nbr.transitScore);
    html = html.replace(/{{COMMUTE_TIME}}/g, nbr.commuteTime);
    html = html.replace(/{{CONDOS_FROM}}/g, nbr.condosFrom);
    html = html.replace(/{{MARKET_DATE}}/g, nbr.marketDate);
    // TRREB district strip (real figures; types only shown when based on 10+ sales)
    var dist = nbr.district;
    var money = function(v) { return '$' + Math.round(v).toLocaleString('en-CA'); };
    var districtStrip = '<div class="district-strip">' +
      '<div class="district-strip-title">TRREB ' + nbr.marketDate + ' &middot; District ' + dist.code + '</div>' +
      '<div class="district-strip-main"><strong>' + money(dist.avg) + '</strong> average price across <strong>' + dist.sales + '</strong> sales</div>' +
      (dist.types.length ? '<div class="district-strip-types">' + dist.types.map(function(t) { return '<span>' + t.type + ' <strong>' + money(t.avg) + '</strong> (' + t.sales + ' sales)</span>'; }).join('') + '</div>' : '') +
      '<div class="district-strip-note">TRREB reports by district, so these figures cover the whole district, not only ' + nbr.name + '. Source: TRREB Market Watch.</div>' +
      '</div>';
    html = html.replace('{{DISTRICT_STRIP}}', districtStrip);
    html = html.replace(/{{LALEH}}/g, nbr.laleh);
    html = html.replace(/{{DATA_DATE_ISO}}/g, '2026-10-24');
    html = html.replace(/{{CALC_DEFAULT}}/g, nbr.calcDefault);
    html = html.replace(/{{CALC_DEFAULT_FMT}}/g,
      Math.round(nbr.calcDefault).toLocaleString('en-CA'));

    // Price cards
    var priceCards = nbr.prices.map(function(p) {
      return '<div class="price-card">' +
        '<div class="price-card-type">' + p.type + '</div>' +
        '<div class="price-card-val">' + p.val + '</div>' +
        '<div class="price-card-note">' + p.note + '</div>' +
        '</div>';
    }).join('\n');
    html = html.replace('{{PRICE_CARDS}}', priceCards);

    // Schools
    var schoolItems = nbr.schools.map(function(s) {
      return '<div class="school-item">' +
        '<div><div class="school-name">' + s.name + '</div>' +
        '<div class="school-meta">' + s.meta + '</div></div>' +
        '<div class="school-type">' + s.type + '</div>' +
        '</div>';
    }).join('\n');
    html = html.replace('{{SCHOOL_ITEMS}}', schoolItems);

    // Commutes
    var commuteItems = nbr.commutes.map(function(c) {
      return '<div class="commute-item">' +
        '<div><div class="commute-route">' + c.route + '</div>' +
        '<div class="commute-mode">' + c.mode + '</div></div>' +
        '<div class="commute-time">' + c.time + '</div>' +
        '</div>';
    }).join('\n');
    html = html.replace('{{COMMUTE_ITEMS}}', commuteItems);

    // Who it's for
    var whoCards = nbr.whoFor.map(function(w) {
      return '<div class="for-card">' +
        '<div class="for-card-label">' + w.label + '</div>' +
        '<div class="for-card-text">' + w.text + '</div>' +
        '</div>';
    }).join('\n');
    html = html.replace('{{WHO_CARDS}}', whoCards);

    // FAQ items
    var faqItems = nbr.faqs.map(function(f) {
      return '<div class="faq-item">' +
        '<div class="faq-q"><span class="faq-q-text">' + f.q + '</span>' +
        '<span class="faq-icon">+</span></div>' +
        '<div class="faq-a">' + f.a + '</div>' +
        '</div>';
    }).join('\n');
    html = html.replace('{{FAQ_ITEMS}}', faqItems);

    // FAQ schema
    var faqSchema = JSON.stringify(nbr.faqs.map(function(f) {
      return {"@type":"Question","name":f.q,"acceptedAnswer":{"@type":"Answer","text":f.a}};
    }));
    html = html.replace('{{FAQ_SCHEMA}}', faqSchema);

    // Related cards
    var relatedCards = nbr.related.map(function(r) {
      return '<a href="' + r.href + '" class="nbr-related-card">' +
        '<span class="nbr-related-card-label">' + r.label + '</span>' +
        '<span class="nbr-related-card-title">' + r.title + '</span>' +
        '</a>';
    }).join('\n');
    html = html.replace('{{RELATED_CARDS}}', relatedCards);

    var assembled = assemblePage(html);
    var filename = nbr.slug + '.html';
    fs.writeFileSync(path.join(DIST_DIR, filename), assembled, 'utf8');
    console.log('  generated neighbourhood: ' + filename);
  });

  console.log('\n✓ Neighbourhood pages generated: ' + data.neighbourhoods.length);
})();

// ── PRICING TOKENS: replace in every built page and in llms.txt ─────────────────
(function applyPricingEverywhere() {
  var left = [];
  fs.readdirSync(DIST_DIR).filter(function(f) { return f.endsWith('.html') || f === 'llms.txt'; }).forEach(function(f) {
    var file = path.join(DIST_DIR, f);
    var before = fs.readFileSync(file, 'utf8');
    var after = applyPricingTokens(before);
    if (/\{\{(BUYER_FEE|SELLER_FEE|CB|CBR|CBF|X)[A-Z_]*[:}]/.test(after)) left.push(f);
    if (after !== before) fs.writeFileSync(file, after, 'utf8');
  });
  if (left.length) { console.error('Unreplaced pricing tokens in: ' + left.join(', ')); process.exit(1); }
  console.log('✓ Pricing tokens applied (buyer fee $' + PRICING.buyerFee + ', seller fee $' + PRICING.sellerFee + ')');
})();

// ── SITEMAP GENERATOR ──────────────────────────────────────────────────────
// Builds dist/sitemap.xml from the pages that actually exist, so new pages are never forgotten
// and noindex pages are never listed. The root sitemap.xml is only used as a "seed": any page
// already in it keeps its lastmod / changefreq / priority. New pages are added without a lastmod
// (an invented date is worse than none).
(function generateSitemap() {
  var SITE = 'https://homecashbacks.ca/';
  var seed = {};
  if (fs.existsSync('./sitemap.xml')) {
    var seedXml = fs.readFileSync('./sitemap.xml', 'utf8');
    (seedXml.match(/<url>[\s\S]*?<\/url>/g) || []).forEach(function(block) {
      var loc = (block.match(/<loc>([^<]*)<\/loc>/) || [])[1];
      if (!loc) return;
      var pick = function(tag) { var m = block.match(new RegExp('<' + tag + '>([^<]*)</' + tag + '>')); return m ? m[1] : null; };
      seed[loc] = { lastmod: pick('lastmod'), changefreq: pick('changefreq'), priority: pick('priority') };
    });
  }

  var files = fs.readdirSync(DIST_DIR).filter(function(f) { return f.endsWith('.html') && f !== '404.html'; });
  var entries = [];
  files.forEach(function(f) {
    var html = fs.readFileSync(path.join(DIST_DIR, f), 'utf8');
    if (/<meta[^>]+name="robots"[^>]+noindex/i.test(html)) return;   // never list noindex pages
    var loc = SITE + (f === 'Index.html' ? '' : f);
    var s = seed[loc] || {};
    var isCity = /-cashback-realtor\.html$/.test(f);
    var isHood = /-toronto\.html$/.test(f) && fs.existsSync('./data/neighbourhoods.json') &&
      JSON.parse(fs.readFileSync('./data/neighbourhoods.json', 'utf8')).neighbourhoods.some(function(n) { return n.slug + '-toronto.html' === f; });
    entries.push({
      loc: loc,
      lastmod: s.lastmod || null,
      changefreq: s.changefreq || 'monthly',
      priority: s.priority || (f === 'Index.html' ? '1.0' : isCity ? '0.7' : isHood ? '0.6' : '0.7'),
      isNew: !seed[loc]
    });
  });

  // Keep the seed's order for known pages; new pages go at the end, alphabetically.
  var order = Object.keys(seed);
  entries.sort(function(a, b) {
    var ia = order.indexOf(a.loc), ib = order.indexOf(b.loc);
    if (ia === -1 && ib === -1) return a.loc < b.loc ? -1 : 1;
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  var xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    entries.map(function(e) {
      return '  <url><loc>' + e.loc + '</loc>' + (e.lastmod ? '<lastmod>' + e.lastmod + '</lastmod>' : '') +
        '<changefreq>' + e.changefreq + '</changefreq><priority>' + e.priority + '</priority></url>';
    }).join('\n') + '\n</urlset>\n';
  fs.writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), xml, 'utf8');

  var dropped = Object.keys(seed).filter(function(l) { return !entries.some(function(e) { return e.loc === l; }); });
  console.log('\n✓ Sitemap generated — ' + entries.length + ' URLs' +
    (entries.some(function(e) { return e.isNew; }) ? ' | new: ' + entries.filter(function(e) { return e.isNew; }).map(function(e) { return e.loc.replace(SITE, '') || '/'; }).join(', ') : '') +
    (dropped.length ? ' | dropped (no page / noindex): ' + dropped.map(function(l) { return l.replace(SITE, '') || '/'; }).join(', ') : ''));
})();

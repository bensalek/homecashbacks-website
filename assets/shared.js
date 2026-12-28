// HomeCashbacks — Shared JS

// ── GA4 helper ──────────────────────────────────────────────────────────────
function fireEvent(name, params) {
  if (typeof gtag === 'function') gtag('event', name, params);
}

// ── CTA A/B test ────────────────────────────────────────────────────────────
// Buttons with data-ab-cta="<test-name>" and data-ab-text-b="<variant B copy>"
// are split 50/50 per visitor (remembered in localStorage). The variant is sent
// to GA4 as ab_variant on ab_exposure, modal_open and qualify_lead, so the test
// can be read in GA4 by comparing variant A vs B on qualify_lead.
var hcAbVariant = null;
(function () {
  function init() {
    var els = document.querySelectorAll('[data-ab-cta]');
    if (!els.length) return;
    var test = els[0].getAttribute('data-ab-cta');
    var key = 'hc_ab_' + test;
    var v = null;
    try { v = localStorage.getItem(key); } catch (e) {}
    if (v !== 'A' && v !== 'B') {
      v = Math.random() < 0.5 ? 'A' : 'B';
      if (!window.HC_DECLINED) { try { localStorage.setItem(key, v); } catch (e) {} }
    }
    hcAbVariant = test + ':' + v;
    if (v === 'B') {
      els.forEach(function (el) {
        var t = el.getAttribute('data-ab-text-b');
        if (t) el.textContent = t;
      });
    }
    fireEvent('ab_exposure', { event_category: 'experiment', ab_variant: hcAbVariant, page_path: window.location.pathname });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

// ── Modal ───────────────────────────────────────────────────────────────────
var hcModalOpener = null;
function openModal() {
  hcModalOpener = document.activeElement;
  document.getElementById('modal').classList.add('open');
  document.body.style.overflow = 'hidden';
  // Move focus into the dialog (the dialog itself, so phones don't pop the keyboard open).
  var dlg = document.querySelector('#modal .modal');
  if (dlg) dlg.focus();
  var sourceEl = document.getElementById('f-source');
  var src = sourceEl ? sourceEl.value : 'unknown';
  fireEvent('modal_open', {
    event_category: 'engagement',
    event_label: src,
    ab_variant: hcAbVariant || undefined,
    page_path: window.location.pathname
  });
  // Note: modal_open is engagement only, not a key event
}
function closeModal() {
  document.getElementById('modal').classList.remove('open');
  document.body.style.overflow = '';
  // Give focus back to the button that opened the dialog.
  if (hcModalOpener && typeof hcModalOpener.focus === 'function') { try { hcModalOpener.focus(); } catch (e) {} }
  hcModalOpener = null;
}
document.addEventListener('DOMContentLoaded', function () {
  // ── Phone click tracking (all tel: links) ──
  document.querySelectorAll('a[href^="tel:"]').forEach(function (el) {
    el.addEventListener('click', function () {
      fireEvent('close_convert_lead', {
        event_category: 'lead',
        event_label: 'phone',
        page_path: window.location.pathname
      });
    });
  });

  // ── WhatsApp click tracking (all wa.me links) ──
  document.querySelectorAll('a[href*="wa.me"]').forEach(function (el) {
    el.addEventListener('click', function () {
      fireEvent('close_convert_lead', {
        event_category: 'lead',
        event_label: 'whatsapp',
        page_path: window.location.pathname
      });
    });
  });
});
document.addEventListener('keydown', function (e) {
  var overlay = document.getElementById('modal');
  var isOpen = overlay && overlay.classList.contains('open');
  if (e.key === 'Escape' && isOpen) closeModal();
  // Keep Tab / Shift+Tab inside the dialog while it is open.
  if (e.key === 'Tab' && isOpen) {
    var items = Array.prototype.filter.call(
      overlay.querySelectorAll('button, [href], input:not([type=hidden]), textarea, select, [tabindex]:not([tabindex="-1"])'),
      function (el) { return !el.disabled && el.offsetParent !== null; }
    );
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (e.shiftKey && (active === first || active === overlay.querySelector('.modal'))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }
});

// ── Nav ─────────────────────────────────────────────────────────────────────
function toggleMobMenu() {
  document.getElementById('nav-links').classList.toggle('open');
  document.getElementById('hamburger').classList.toggle('open');
}
function closeMobMenu() {
  document.getElementById('nav-links').classList.remove('open');
  document.getElementById('hamburger').classList.remove('open');
}

// ── Validation helpers ──────────────────────────────────────────────────────
function isValidEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v); }
function isValidPhone(v) { return v.replace(/\D/g, '').length >= 10; }

// ── HubSpot ─────────────────────────────────────────────────────────────────
// Sends each booking-form lead to the "Contact Us" form in HubSpot, alongside
// Netlify Forms. The consent text below must match the wording in the HubSpot
// form and in components/modal.html, since HubSpot stores it as the record of
// what the person agreed to.
var HC_HUBSPOT = {
  portalId: '343715542',
  formId: '236d40c0-aa1b-4819-86d7-398fc51cd30d',
  marketingSubscriptionId: 3708911144,
  // Custom contact property (hidden field on the HubSpot form) that records
  // which page and form button the lead came from, e.g. "buyer-our-story | /our-story.html"
  leadSourceProperty: 'lead_source',
  // Custom single-checkbox contact property (hidden field on the HubSpot form)
  // set to true/false from the market updates checkbox, for easy filtering.
  optinProperty: 'market_updates_optin',
  processText: 'By submitting, you agree to be contacted by Home Cashbacks about your inquiry.',
  optinText: 'Yes, email me occasional GTA market updates and home buying tips from Home Cashbacks. You can unsubscribe at any time.'
};

function sendToHubSpot(lead) {
  // Only the real site sends leads to HubSpot. The dev site and previews still post to Netlify Forms, so forms can be tested there.
  if (!window.HC_PROD) { console.info('HubSpot submission skipped (not the live site).'); return Promise.resolve(); }
  try {
    var fields = [
      { objectTypeId: '0-1', name: 'firstname', value: lead.firstname },
      { objectTypeId: '0-1', name: 'lastname', value: lead.lastname },
      { objectTypeId: '0-1', name: 'email', value: lead.email },
      { objectTypeId: '0-1', name: 'phone', value: lead.phone }
    ];
    if (lead.note) fields.push({ objectTypeId: '0-1', name: 'message', value: lead.note });
    if (lead.source) fields.push({ objectTypeId: '0-1', name: HC_HUBSPOT.leadSourceProperty, value: lead.source });
    if (!lead.basicOnly) fields.push({ objectTypeId: '0-1', name: HC_HUBSPOT.optinProperty, value: lead.optin ? 'true' : 'false' });

    // hubspotutk is the HubSpot tracking cookie; passing it links the visitor's
    // earlier page views to the new contact.
    var context = { pageUri: window.location.href, pageName: document.title };
    var cookie = document.cookie.match(/(?:^|;\s*)hubspotutk=([^;]+)/);
    if (cookie) context.hutk = cookie[1];

    var body = {
      submittedAt: String(Date.now()),
      fields: fields,
      context: context,
      legalConsentOptions: {
        consent: {
          consentToProcess: true,
          text: HC_HUBSPOT.processText,
          communications: [{
            value: !!lead.optin,
            subscriptionTypeId: HC_HUBSPOT.marketingSubscriptionId,
            text: HC_HUBSPOT.optinText
          }]
        }
      }
    };

    var url = 'https://api.hsforms.com/submissions/v3/integration/submit/' +
      HC_HUBSPOT.portalId + '/' + HC_HUBSPOT.formId;

    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (t) {
          console.warn('HubSpot submission failed:', res.status, t);
          // If a custom property (lead source or opt-in) is missing or rejected,
          // retry once without the custom fields so the contact is still created.
          if (!lead.basicOnly) {
            var retry = Object.assign({}, lead, { source: '', basicOnly: true });
            return sendToHubSpot(retry);
          }
        });
      }
    }).catch(function (err) {
      console.warn('HubSpot submission error:', err);
    });
  } catch (err) {
    console.warn('HubSpot submission error:', err);
    return Promise.resolve();
  }
}

// ── Form submission ─────────────────────────────────────────────────────────
function hcHandleFormSubmit(formName) {
  var form = document.getElementById('form-showing');
  if (!form) return;
  var firstEl = document.getElementById('f-name');
  var lastEl = document.getElementById('f-lastname');
  var emailEl = document.getElementById('f-email');
  var phoneEl = document.getElementById('f-phone');
  var noteEl = document.getElementById('f-note');
  var optinEl = document.getElementById('f-optin');
  var errNameEl = document.getElementById('err-name');
  var errContactEl = document.getElementById('err-contact');
  var firstname = firstEl ? firstEl.value.trim() : '';
  var lastname = lastEl ? lastEl.value.trim() : '';
  var email = emailEl ? emailEl.value.trim() : '';
  var phone = phoneEl ? phoneEl.value.trim() : '';
  var ok = true;

  document.querySelectorAll('.f-error').forEach(function (el) { el.classList.remove('show'); el.textContent = ''; });
  document.querySelectorAll('.f-input').forEach(function (el) { el.classList.remove('err'); el.style.borderColor = ''; el.removeAttribute('aria-invalid'); });

  if (!firstname || !lastname) {
    if (errNameEl) { errNameEl.textContent = 'Please enter your first and last name.'; errNameEl.classList.add('show'); }
    if (firstEl && !firstname) firstEl.classList.add('err');
    if (lastEl && !lastname) lastEl.classList.add('err');
    ok = false;
  }
  if (!email || !phone) {
    if (errContactEl) { errContactEl.textContent = 'Please enter both your email and phone number.'; errContactEl.classList.add('show'); }
    if (emailEl && !email) emailEl.classList.add('err');
    if (phoneEl && !phone) phoneEl.classList.add('err');
    ok = false;
  }
  if (email && !isValidEmail(email)) {
    if (errContactEl) { errContactEl.textContent = 'Please enter a valid email address.'; errContactEl.classList.add('show'); }
    if (emailEl) emailEl.classList.add('err');
    ok = false;
  }
  if (phone && !isValidPhone(phone)) {
    if (errContactEl) { errContactEl.textContent = 'Phone number must be at least 10 digits.'; errContactEl.classList.add('show'); }
    if (phoneEl) phoneEl.classList.add('err');
    ok = false;
  }
  if (!ok) {
    // Tell assistive tech which fields are wrong and put the cursor on the first one.
    var bad = document.querySelectorAll('#form-showing .f-input.err');
    bad.forEach(function (el) { el.setAttribute('aria-invalid', 'true'); });
    if (bad[0]) bad[0].focus();
    return;
  }

  var sourceEl = document.getElementById('f-source');
  var leadSource = sourceEl ? sourceEl.value : 'buyer';
  var leadPage = window.location.pathname;

  // HubSpot runs in parallel with Netlify; a HubSpot failure never blocks the lead.
  sendToHubSpot({
    firstname: firstname,
    lastname: lastname,
    email: email,
    phone: phone,
    note: noteEl ? noteEl.value.trim() : '',
    optin: optinEl ? optinEl.checked : false,
    source: leadSource + ' | ' + leadPage
  });

  function showSuccess() {
    document.getElementById('modal-form-wrap').style.display = 'none';
    var successEl = document.getElementById('form-success');
    successEl.style.display = 'block';
    successEl.setAttribute('tabindex', '-1');
    successEl.focus();   // the submit button just disappeared, so keep keyboard focus somewhere sensible
    fireEvent('qualify_lead', {
      event_category: 'lead',
      event_label: leadSource,
      ab_variant: hcAbVariant || undefined,
      page_path: leadPage
    });
  }

  var fd = new FormData(form);
  fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fd).toString() })
    .then(showSuccess)
    .catch(showSuccess);
}

// Some pages (homepage, our-story) still define their own older
// handleFormSubmit inline. Point the global back to this version once the
// page has loaded, so every page sends leads the same way.
function handleFormSubmit(formName) { return hcHandleFormSubmit(formName); }
(function () {
  function useSharedSubmit() { window.handleFormSubmit = hcHandleFormSubmit; }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', useSharedSubmit);
  } else {
    useSharedSubmit();
  }
  window.addEventListener('load', useSharedSubmit);
})();

// ── Visible breadcrumb trail, built from each page's own BreadcrumbList schema ──
(function () {
  function renderBreadcrumb() {
    var scripts = document.querySelectorAll('script[type="application/ld+json"]');
    var crumbs = null;
    for (var i = 0; i < scripts.length; i++) {
      try {
        var data = JSON.parse(scripts[i].textContent);
        var candidates = Array.isArray(data['@graph']) ? data['@graph'] : [data];
        for (var j = 0; j < candidates.length; j++) {
          var node = candidates[j];
          if (node && node['@type'] === 'BreadcrumbList' && Array.isArray(node.itemListElement)) {
            crumbs = node.itemListElement.slice().sort(function (a, b) { return a.position - b.position; });
            break;
          }
        }
        if (crumbs) break;
      } catch (e) { /* skip malformed blocks */ }
    }
    if (!crumbs || crumbs.length < 2) return;

    var topBar = document.querySelector('.top-bar');
    if (!topBar) return;

    var html = '<nav class="bc-trail" aria-label="Breadcrumb"><div class="bc-trail-inner">';
    crumbs.forEach(function (c, idx) {
      var isLast = idx === crumbs.length - 1;
      var path = '';
      try { path = new URL(c.item).pathname; } catch (e) { path = c.item; }
      if (isLast) {
        html += '<span class="bc-current" aria-current="page">' + c.name + '</span>';
      } else {
        html += '<a href="' + path + '">' + c.name + '</a><span class="bc-sep">/</span>';
      }
    });
    html += '</div></nav>';

    topBar.insertAdjacentHTML('afterend', html);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderBreadcrumb);
  } else {
    renderBreadcrumb();
  }
})();

// ── Dynamic city placeholder for the note field on city pages ───────────────
(function () {
  function setCityPlaceholder() {
    var noteField = document.getElementById('f-note');
    if (!noteField) return;
    var slug = window.location.pathname.split('/').pop().replace('.html', '');
    var match = slug.match(/^(.+)-cashback-realtor$/);
    if (!match) return;
    var cityName = match[1].split('-').map(function (w) {
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ');
    noteField.placeholder = "I'm looking for a $1M house in " + cityName;
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setCityPlaceholder);
  } else {
    setCityPlaceholder();
  }
})();

// ── FAQ expansion tracking (site-wide, works on any page with .faq-q) ───────
// Uses event delegation so it doesn't require editing individual pages,
// and doesn't interfere with each page's own existing toggle-open logic.
document.addEventListener('click', function (e) {
  var q = e.target.closest('.faq-q');
  if (!q) return;
  var textEl = q.querySelector('.faq-q-text');
  var text = textEl ? textEl.textContent.trim() : (q.textContent || '').trim().slice(0, 80);
  fireEvent('faq_expand', {
    event_category: 'engagement',
    faq_question: text,
    page_path: window.location.pathname
  });
});

// ── Calculator engagement tracking (any slider on any calculator variant) ───
// Fires once per page load on first interaction, not on every slider tick,
// so it signals genuine engagement rather than flooding GA4 with noise.
(function () {
  var calcTracked = false;
  document.addEventListener('input', function (e) {
    if (calcTracked) return;
    var el = e.target;
    if (el.tagName === 'INPUT' && el.type === 'range') {
      calcTracked = true;
      fireEvent('calculator_interact', {
        event_category: 'engagement',
        page_path: window.location.pathname
      });
    }
  });
})();

// ── Wide tables scroll inside their own box ─────────────────────────────────
// Only a table that is wider than the space it sits in gets wrapped (in .table-scroll), so tables that
// already fit are left exactly as they were, and a wide table never makes the whole page scroll sideways.
(function () {
  function wrapWideTables() {
    document.querySelectorAll('table').forEach(function (t) {
      if (t.closest('.table-scroll')) return;
      var p = t.parentElement;
      if (!p || t.offsetWidth <= p.clientWidth + 1) return;
      var box = document.createElement('div');
      box.className = 'table-scroll';
      p.insertBefore(box, t);
      box.appendChild(t);
    });
  }
  var timer;
  function later() { clearTimeout(timer); timer = setTimeout(wrapWideTables, 150); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wrapWideTables);
  else wrapWideTables();
  window.addEventListener('load', wrapWideTables);
  window.addEventListener('resize', later);
})();

// Footer "Common questions": open on desktop, collapsed (tap to open) on phones
(function () {
  function setFooterQa() {
    var d = document.getElementById('foot-qa');
    if (d && window.matchMedia && window.matchMedia('(min-width:769px)').matches) d.open = true;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setFooterQa); else setFooterQa();
})();

// ── Cookie notice ─────────────────────────────────────────────────────────
// Tracking (Google Analytics, Microsoft Clarity, HubSpot tracking) runs by default; the notice lets a visitor
// decline. The choice is kept in this browser (localStorage "hc_consent": "accepted" or "declined").
// Declining stops the trackers on this page right away and keeps them from loading on later pages (see head.html).
(function () {
  var KEY = 'hc_consent';
  function get() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function set(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }
  function clearTrackingCookies() {
    var host = location.hostname.split('.'), domains = [location.hostname, '.' + location.hostname];
    if (host.length > 2) domains.push('.' + host.slice(-2).join('.'));
    document.cookie.split(';').forEach(function (c) {
      var n = c.split('=')[0].trim();
      if (/^(_ga|_gid|_gat|_clck|_clsk|CLID|MUID|ANONCHK|SM|__hs|hubspotutk|messagesUtk)/.test(n)) {
        domains.forEach(function (d) { document.cookie = n + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=' + d; });
        document.cookie = n + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
      }
    });
  }
  function stopTrackers() {
    window.HC_DECLINED = true;
    window['ga-disable-G-068EB5V10X'] = true;
    try { if (typeof window.clarity === 'function') { window.clarity('consent', false); window.clarity('stop'); } } catch (e) {}
    try { window._hsq = window._hsq || []; window._hsq.push(['doNotTrack']); } catch (e) {}
    clearTrackingCookies();
  }
  function hide() { var b = document.getElementById('hc-consent'); if (b) b.parentNode.removeChild(b); }
  function show() {
    if (document.getElementById('hc-consent')) return;
    var b = document.createElement('div');
    b.id = 'hc-consent'; b.className = 'hc-consent'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', 'Cookie notice');
    b.innerHTML =
      '<p class="hc-consent-title">Cookies and site analytics</p>' +
      '<p class="hc-consent-text">We use Google Analytics, Microsoft Clarity and HubSpot to see which pages are used and what is clicked, so we can improve the site. ' +
      'These tools set cookies in your browser. If you decline, they stop and the site works the same. You can change your answer any time under Cookie settings in the footer. ' +
      '<a href="/privacy.html#cookies">Privacy &amp; cookies</a></p>' +
      '<div class="hc-consent-btns"><button type="button" class="hc-consent-btn" data-c="declined">Decline</button>' +
      '<button type="button" class="hc-consent-btn" data-c="accepted">Accept</button></div>';
    b.addEventListener('click', function (e) {
      var c = e.target && e.target.getAttribute && e.target.getAttribute('data-c');
      if (!c) return;
      set(c);
      if (c === 'declined') stopTrackers();
      hide();
    });
    document.body.appendChild(b);
    var first = b.querySelector('.hc-consent-btn'); if (first && window.matchMedia && window.matchMedia('(pointer:fine)').matches) { try { first.focus({ preventScroll: true }); } catch (e) {} }
  }
  window.hcOpenConsent = function () { hide(); show(); };
  function init() { if (get() !== 'accepted' && get() !== 'declined') show(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

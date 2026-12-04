/* BC Rides — menu toggle + multi-step pre-approval form */
(function () {
  var t = document.querySelector('.menu-toggle'), nav = document.getElementById('nav');
  if (t && nav) t.addEventListener('click', function () {
    var open = nav.classList.toggle('open');
    t.setAttribute('aria-expanded', open ? 'true' : 'false');
  });

  var form = document.getElementById('preapproval');
  if (!form) return;
  var steps = [].slice.call(form.querySelectorAll('fieldset[data-step]'));
  var bars = [].slice.call(document.querySelectorAll('.progress span'));
  var err = form.querySelector('.form-error');
  var i = 0;

  // Pre-fill from links like /get-pre-approved/?vehicle=truck&city=Kitimat
  var q = new URLSearchParams(location.search);
  ['vehicle', 'city'].forEach(function (k) {
    var v = q.get(k); if (!v) return;
    var el = form.querySelector('[name="' + k + '"][value="' + v + '"]') || form.querySelector('select[name="' + k + '"]');
    if (el && el.type === 'radio') el.checked = true;
    else if (el && el.tagName === 'SELECT') el.value = v;
  });
  ['utm_source', 'utm_medium', 'utm_campaign', 'gclid', 'fbclid'].forEach(function (k) {
    var h = form.querySelector('input[name="' + k + '"]'); if (h && q.get(k)) h.value = q.get(k);
  });
  var ref = form.querySelector('input[name="referrer"]'); if (ref) ref.value = document.referrer || '';

  function show(n, quiet) {
    steps.forEach(function (s, j) { s.hidden = j !== n; });
    bars.forEach(function (b, j) { b.classList.toggle('on', j <= n); });
    i = n; err.textContent = '';
    var first = steps[n].querySelector('input, select'); if (first && n > 0) first.focus({ preventScroll: true });
    if (quiet) return;
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (window.gtag) gtag('event', 'preapproval_step', { step: n + 1 });
  }
  function valid(s) {
    var fields = [].slice.call(s.querySelectorAll('input, select, textarea'));
    for (var k = 0; k < fields.length; k++) {
      if (!fields[k].checkValidity()) { fields[k].reportValidity(); return false; }
    }
    return true;
  }
  form.addEventListener('click', function (e) {
    if (e.target.matches('[data-next]')) { e.preventDefault(); if (valid(steps[i])) show(i + 1); }
    if (e.target.matches('[data-back]')) { e.preventDefault(); show(i - 1); }
  });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!valid(steps[i])) return;
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Sending…';
    fetch('/api/lead', { method: 'POST', body: new FormData(form) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (!res.ok) throw new Error(res.j && res.j.error || 'error');
        // Let GA4 send generate_lead before leaving the page (beacon + callback, 1.2 s fallback).
        var done = false, go = function () { if (!done) { done = true; location.href = '/thank-you/'; } };
        if (window.gtag) {
          gtag('event', 'generate_lead', { form: 'preapproval', transport_type: 'beacon', event_callback: go });
          setTimeout(go, 1200);
        } else go();
      })
      .catch(function (x) {
        btn.disabled = false; btn.textContent = 'Submit my pre-approval';
        err.textContent = x.message === 'turnstile'
          ? 'Please complete the security check above and try again.'
          : 'Something went wrong sending your application. Please call 250-635-7187 and we will take it by phone.';
      });
  });
  show(0, true);
})();

/* BC Rides — sell-your-vehicle offer form */
(function () {
  var form = document.getElementById('sellform');
  if (!form) return;
  var err = form.querySelector('.form-error');
  var photos = [];
  var q = new URLSearchParams(location.search);
  ['utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) {
    var h = form.querySelector('input[name="' + k + '"]'); if (h && q.get(k)) h.value = q.get(k);
  });
  var ref = form.querySelector('input[name="referrer"]'); if (ref) ref.value = document.referrer || '';

  // Show loan questions only when there's a loan.
  var loan = form.querySelector('.loan-fields');
  function syncLoan() {
    var v = (form.querySelector('[name=owe]:checked') || {}).value;
    var on = v === 'Yes' || v === 'Not sure';
    loan.hidden = !on;
    loan.querySelectorAll('[data-req]').forEach(function (el) { el.required = on; });
  }
  form.querySelectorAll('[name=owe]').forEach(function (r) { r.addEventListener('change', syncLoan); });
  syncLoan();

  // Resize photos in the browser so the email stays small.
  var input = form.querySelector('#photos'), list = form.querySelector('.photo-list');
  function resize(file) {
    return new Promise(function (ok) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var max = 1600, w = img.width, h = img.height, s = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = function () { URL.revokeObjectURL(url); ok(null); };
      img.src = url;
    });
  }
  if (input) input.addEventListener('change', function () {
    var files = [].slice.call(input.files || []).slice(0, 4);
    Promise.all(files.map(resize)).then(function (out) {
      photos = out.filter(Boolean);
      list.textContent = photos.length ? photos.length + ' photo' + (photos.length > 1 ? 's' : '') + ' ready' + ((input.files.length > 4) ? ' (first 4 kept)' : '') : '';
    });
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!form.reportValidity()) return;
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Sending…'; err.textContent = '';
    var fd = new FormData(form); fd.delete('photos_input');
    photos.forEach(function (p) { fd.append('photo', p); });
    fetch('/api/sell', { method: 'POST', body: fd })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (!res.ok) throw new Error(res.j && res.j.error || 'error');
        var done = false, go = function () { if (!done) { done = true; location.href = '/sell-my-car-bc/thank-you/'; } };
        if (window.gtag) {
          gtag('event', 'generate_lead', { form: 'sell_vehicle', transport_type: 'beacon', event_callback: go });
          setTimeout(go, 1200);
        } else go();
      })
      .catch(function (x) {
        btn.disabled = false; btn.textContent = 'Get my offer';
        err.textContent = x.message === 'turnstile'
          ? 'Please complete the security check and try again.'
          : 'Something went wrong sending your details. Please call 250-635-7187 and ask for Stuart.';
      });
  });
})();

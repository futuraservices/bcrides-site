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

// Sends the inquiry forms to Web3Forms (which emails Margaret) instead of
// Webflow's servers. Runs before Webflow's own form handler and stops it.
(function () {
  var cfg = window.TWOLIPS_FORMS || {};

  // ---------- spam checks ----------
  // These stop bots that fill in the page. They cannot stop a bot that posts
  // straight to Web3Forms with our (public) key: only a captcha switched on in
  // the Web3Forms dashboard can do that.
  var loadedAt = Date.now();
  var MIN_SECONDS = 4; // nobody fills in five or more required fields faster
  var LINK = /https?:|www\.|\[url|<a\s/i;
  var NO_LINKS = ['Sender-full-name', 'Recipient-s-full-name', 'Couple-s-names', 'Sender-phone-number'];

  // Names used by known spammers (lower case). Matches anywhere in a name field.
  var BLOCKED_NAMES = ['doonajep'];
  var NAME_FIELDS = ['Sender-full-name', 'Recipient-s-full-name', 'Couple-s-names'];

  // A checkbox people never see; bots that tick everything tick it too.
  Array.prototype.forEach.call(document.querySelectorAll('.w-form form'), function (form) {
    var trap = document.createElement('input');
    trap.type = 'checkbox';
    trap.name = 'botcheck';
    trap.tabIndex = -1;
    trap.autocomplete = 'off';
    trap.setAttribute('aria-hidden', 'true');
    trap.style.display = 'none';
    form.appendChild(trap);
  });

  function looksLikeSpam(form) {
    if (form.elements.botcheck && form.elements.botcheck.checked) return true;
    if (Date.now() - loadedAt < MIN_SECONDS * 1000) return true;
    if (NAME_FIELDS.some(function (name) {
      var el = form.elements[name];
      return el && BLOCKED_NAMES.some(function (bad) { return el.value.toLowerCase().indexOf(bad) !== -1; });
    })) return true;
    return NO_LINKS.some(function (name) {
      var el = form.elements[name];
      return el && LINK.test(el.value);
    });
  }

  window.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || !form.closest || !form.closest('.w-form')) return;
    e.preventDefault();
    e.stopImmediatePropagation();

    var wrap = form.closest('.w-form');
    var done = wrap.querySelector('.w-form-done');
    var fail = wrap.querySelector('.w-form-fail');
    var button = form.querySelector('[type="submit"]');
    var formName = form.getAttribute('data-name') || 'Website inquiry';

    function show(el) { form.style.display = 'none'; if (el) el.style.display = 'block'; }
    function showFail(msg) {
      if (fail) {
        if (msg) fail.firstElementChild.innerHTML = msg;
        fail.style.display = 'block';
      }
      if (button) { button.disabled = false; button.value = button.getAttribute('data-original') || 'Submit'; }
    }

    if (!cfg.accessKey) {
      showFail('Our inquiry form is being updated. Please email <a href="mailto:' + cfg.email + '">' + cfg.email + '</a> and we will get right back to you.');
      return;
    }

    // Say so rather than pretend it was sent, so a real customer is never lost.
    if (looksLikeSpam(form)) {
      showFail('Sorry, that did not go through. Please wait a few seconds and try again, or email <a href="mailto:' + cfg.email + '">' + cfg.email + '</a>.');
      return;
    }

    var payload = {
      access_key: cfg.accessKey,
      subject: 'New ' + formName + ' inquiry',
      from_name: 'Two Lips Floral website',
      'Form': formName
    };
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || el.type === 'submit' || el.name === 'botcheck') return;
      var label = el.getAttribute('data-name') || el.name;
      if (el.type === 'checkbox') { if (el.checked) payload[label] = 'Yes'; return; }
      if (el.value) payload[label] = el.value;
      if (el.type === 'email' && el.value) payload.replyto = el.value;
    });

    if (button) { button.setAttribute('data-original', button.value); button.value = button.getAttribute('data-wait') || 'Please wait...'; button.disabled = true; }
    if (fail) fail.style.display = 'none';

    fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (r) { return r.json(); })
      .then(function (res) { if (res && res.success) show(done); else showFail(); })
      .catch(function () { showFail(); });
  }, true);
})();

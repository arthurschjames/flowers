// Sends the inquiry forms to Web3Forms (which emails Margaret) instead of
// Webflow's servers. Runs before Webflow's own form handler and stops it.
(function () {
  var cfg = window.TWOLIPS_FORMS || {};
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

    var payload = {
      access_key: cfg.accessKey,
      subject: 'New ' + formName + ' inquiry',
      from_name: 'Two Lips Floral website',
      'Form': formName
    };
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || el.type === 'submit') return;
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

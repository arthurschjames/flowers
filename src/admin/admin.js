// Site editor (/admin). Plain JavaScript, no build step.
//
// What it does:
//   1. signs in with the editor password (/api/login)
//   2. shows the photos, words and away notice from the repo (/api/gallery)
//   3. lets you change them, all in the browser
//   4. on Publish, uploads new photos one by one (/api/upload) and then saves
//      what changed in one step (/api/publish). The site rebuilds itself.
(function () {
  'use strict';

  var MAX_UPLOAD_BYTES = 2900000; // keeps each upload under Vercel's 4.5 MB request limit
  var SHRINK_STEPS = [[2400, 0.88], [2400, 0.8], [2000, 0.8], [1600, 0.78]]; // [longest side in px, JPEG quality]

  var $ = function (id) { return document.getElementById(id); };
  var views = ['view-loading', 'view-setup', 'view-sign-in', 'view-editor'];
  var grid = $('grid');
  var items = [];      // the photos on screen, in order
  var original = [];   // [{ file, alt }] as last published
  var thumbs = {};     // file -> small preview made by the site build
  var rawBase = '';    // where to load a photo the build has not made a preview for yet
  var nextId = 1;
  var fields = [];     // the words: [{ id, before, input }]
  var main = {};       // the main photo: { url, next: { jpeg, name, thumb, uploaded } }
  var away = {};       // the away notice as last published
  var AWAY_INPUTS = { text: 'away-text', from: 'away-from', until: 'away-until' };
  var busy = false;
  var justPublished = false; // the "Published" message is showing

  function show(view) {
    views.forEach(function (id) { $(id).hidden = id !== view; });
    $('sign-out').hidden = view !== 'view-editor';
  }

  function notice(html) {
    var box = $('notice');
    box.hidden = !html;
    box.innerHTML = html || '';
  }

  // The bar at the bottom grows with its message; keep the end of the page clear of it.
  if (window.ResizeObserver) {
    var bar = document.querySelector('.bar');
    new ResizeObserver(function () { document.body.style.paddingBottom = bar.offsetHeight + 24 + 'px'; }).observe(bar);
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  // ---------- talking to the server ----------

  function api(path, options) {
    options = options || {};
    return fetch(path, {
      method: options.method || 'GET',
      headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
      credentials: 'same-origin'
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (response.status === 401 && path !== '/api/login') {
          show('view-sign-in');
          throw new Error(data.error || 'Please sign in again.');
        }
        if (!response.ok) throw new Error(data.error || 'Something went wrong. Try again.');
        return data;
      });
    });
  }

  // ---------- start ----------

  function start() {
    api('/api/login').then(function (state) {
      if (!state.configured) return show('view-setup');
      if (!state.signedIn) return show('view-sign-in');
      return loadEditor();
    }).catch(function () {
      show('view-sign-in');
    });
  }

  $('sign-in-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var error = $('sign-in-error');
    var button = this.querySelector('button');
    error.hidden = true;
    button.disabled = true;
    api('/api/login', { method: 'POST', body: { password: $('password').value } }).then(function () {
      $('password').value = '';
      return loadEditor();
    }).catch(function (problem) {
      error.textContent = problem.message;
      error.hidden = false;
    }).then(function () {
      button.disabled = false;
    });
  });

  $('sign-out').addEventListener('click', function () {
    if (changes().any && !window.confirm('You have changes that are not published. Sign out and lose them?')) return;
    try { localStorage.removeItem(DRAFT); } catch (e) { /* none */ }
    api('/api/login', { method: 'DELETE' }).then(function () {
      items = []; original = [];
      grid.innerHTML = '';
      show('view-sign-in');
    });
  });

  function loadEditor() {
    show('view-loading');
    var previews = fetch('/admin/thumbs.json').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    return Promise.all([api('/api/gallery'), previews]).then(function (results) {
      var gallery = results[0];
      thumbs = results[1] || {};
      rawBase = gallery.rawBase || '';
      original = gallery.photos.map(function (photo) { return { file: photo.file, alt: photo.alt || '' }; });
      items = original.map(function (photo) {
        return { id: nextId++, file: photo.file, alt: photo.alt, isNew: false, removed: false, thumb: previewFor(photo.file) };
      });
      grid.innerHTML = '';
      items.forEach(function (item) { grid.appendChild(card(item)); });
      main = { url: gallery.mainPhoto.url, next: null };
      showMain();
      buildWords(gallery.sections);
      setAway(gallery.notice);
      notice('');
      restoreDraft();
      refresh();
      show('view-editor');
    });
  }

  function previewFor(file) {
    return thumbs[file] || (rawBase + encodeURIComponent(file));
  }

  // ---------- tabs ----------

  var tabs = document.querySelectorAll('.tabs button');
  Array.prototype.forEach.call(tabs, function (tab) {
    tab.addEventListener('click', function () {
      Array.prototype.forEach.call(tabs, function (other) {
        other.setAttribute('aria-pressed', String(other === tab));
        $('tab-' + other.dataset.tab).hidden = other !== tab;
      });
      fields.forEach(function (field) { fit(field.input); }); // heights are only known once visible
      window.scrollTo(0, 0);
    });
  });

  // ---------- the words ----------

  function buildWords(sections) {
    var box = $('tab-words');
    box.innerHTML = '<p class="muted">Tap a section to open it.</p>';
    fields = [];
    sections.forEach(function (section) {
      var group = document.createElement('details'); // closed, so the list fits on a phone
      var title = document.createElement('summary');
      title.textContent = section.title;
      group.appendChild(title);
      group.addEventListener('toggle', function () { fields.forEach(function (field) { fit(field.input); }); });
      box.appendChild(group);
      if (section.note) {
        var note = document.createElement('p');
        note.className = 'muted';
        note.textContent = section.note;
        group.appendChild(note);
      }
      section.fields.forEach(function (field) {
        var label = document.createElement('label');
        label.textContent = field.label;
        label.htmlFor = 'field-' + field.id;
        var input = document.createElement(field.long ? 'textarea' : 'input');
        if (!field.long) input.type = 'text';
        input.id = label.htmlFor;
        input.maxLength = field.long ? 3000 : 200;
        input.value = field.text;
        var entry = { id: field.id, before: field.text, input: input };
        input.addEventListener('input', function () { fit(input); refresh(); saveDraft(); });
        fields.push(entry);
        group.appendChild(label);
        group.appendChild(input);
      });
    });
  }

  function fit(input) { // makes a text box as tall as its words
    if (input.tagName !== 'TEXTAREA' || !input.offsetParent) return;
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 2 + 'px';
  }

  function changedWords() {
    return fields.filter(function (field) { return field.input.value.trim() !== field.before; });
  }

  // ---------- the away notice ----------

  function setAway(published) {
    away = {};
    Object.keys(AWAY_INPUTS).forEach(function (key) {
      away[key] = (published && published[key]) || '';
      $(AWAY_INPUTS[key]).value = away[key];
    });
  }

  function readAway() {
    var now = {};
    Object.keys(AWAY_INPUTS).forEach(function (key) { now[key] = $(AWAY_INPUTS[key]).value.trim(); });
    if (!now.text) now.from = now.until = ''; // dates mean nothing without a message
    return now;
  }

  function awayChanged() {
    var now = readAway();
    return Object.keys(now).some(function (key) { return now[key] !== away[key]; });
  }

  Object.keys(AWAY_INPUTS).forEach(function (key) {
    $(AWAY_INPUTS[key]).addEventListener('input', function () { refresh(); saveDraft(); });
  });

  // ---------- drafts ----------
  // Phones close background tabs without warning, so words and the away notice
  // are kept on this device until they are published. Photos are not.

  var DRAFT = 'two-lips-editor-draft';

  function saveDraft() {
    var draft = { text: {}, away: awayChanged() ? { before: away, now: readAway() } : null };
    changedWords().forEach(function (field) { draft.text[field.id] = { before: field.before, now: field.input.value }; });
    try {
      if (draft.away || Object.keys(draft.text).length) localStorage.setItem(DRAFT, JSON.stringify(draft));
      else localStorage.removeItem(DRAFT);
    } catch (e) { /* private browsing: no drafts */ }
  }

  function restoreDraft() {
    var draft = null;
    try { draft = JSON.parse(localStorage.getItem(DRAFT)); } catch (e) { /* none */ }
    if (!draft) return;
    // Skip anything that was published from somewhere else in the meantime.
    fields.forEach(function (field) {
      var kept = draft.text && draft.text[field.id];
      if (kept && kept.before === field.before) field.input.value = kept.now;
    });
    if (draft.away && JSON.stringify(draft.away.before) === JSON.stringify(away)) {
      Object.keys(AWAY_INPUTS).forEach(function (key) { $(AWAY_INPUTS[key]).value = draft.away.now[key]; });
    }
    saveDraft();
    if (!changedWords().length && !awayChanged()) return;
    notice('Your unpublished changes from last time are back. <button id="discard" class="link" type="button">Discard them</button>');
    $('discard').addEventListener('click', function () {
      fields.forEach(function (field) { field.input.value = field.before; fit(field.input); });
      setAway(away);
      saveDraft();
      notice('');
      refresh();
    });
  }

  // ---------- the main photo ----------

  function showMain() {
    $('main-image').src = main.next ? main.next.thumb : main.url;
    $('main-undo').hidden = !main.next;
  }

  $('main-file').addEventListener('change', function () {
    var file = this.files && this.files[0];
    this.value = '';
    if (!file || busy) return;
    busy = true; refresh();
    notice('Preparing the photo…');
    shrink(file).then(function (jpeg) {
      main.next = { jpeg: jpeg, name: file.name, thumb: URL.createObjectURL(jpeg) };
      showMain();
      notice('');
    }).catch(function () {
      notice('Could not read ' + escapeHtml(file.name) + '. Try a JPG or PNG photo.');
    }).then(function () { busy = false; refresh(); });
  });

  $('main-undo').addEventListener('click', function () {
    if (busy) return;
    main.next = null;
    showMain();
    refresh();
  });

  // ---------- one photo card ----------

  function card(item) {
    var node = $('card-template').content.firstElementChild.cloneNode(true);
    node.dataset.id = item.id;
    var image = node.querySelector('img');
    image.addEventListener('error', function () { node.classList.add('no-preview'); }); // no small copy yet
    image.src = item.thumb;
    node.querySelector('.badge').hidden = !item.isNew;
    var alt = node.querySelector('.alt');
    alt.value = item.alt;
    alt.addEventListener('input', function () { item.alt = alt.value; refresh(); });
    node.querySelector('.to-top').addEventListener('click', function () { moveToTop(item, node); });
    node.querySelector('.remove').addEventListener('click', function () { remove(item, node); });
    node.querySelector('.undo').addEventListener('click', function () { setRemoved(item, node, false); });
    return node;
  }

  function moveToTop(item, node) {
    if (busy) return;
    items.splice(items.indexOf(item), 1);
    items.unshift(item);
    grid.insertBefore(node, grid.firstChild);
    refresh();
    grid.scrollIntoView({ behavior: 'smooth' });
  }

  function remove(item, node) {
    if (busy) return;
    if (item.isNew) { // never published: just take it away
      items.splice(items.indexOf(item), 1);
      URL.revokeObjectURL(item.thumb);
      node.remove();
      refresh();
    } else {
      setRemoved(item, node, true);
    }
  }

  function setRemoved(item, node, removed) {
    if (busy) return;
    item.removed = removed;
    node.classList.toggle('removed', removed);
    node.querySelector('.remove').hidden = removed;
    node.querySelector('.to-top').hidden = removed;
    node.querySelector('.undo').hidden = !removed;
    node.querySelector('.alt').disabled = removed;
    refresh();
  }

  // ---------- what has changed ----------

  function changes() {
    var kept = items.filter(function (item) { return !item.removed; });
    var added = kept.filter(function (item) { return item.isNew; }).length;
    var removed = items.filter(function (item) { return item.removed; }).length;
    var keptOld = kept.filter(function (item) { return !item.isNew; });
    var oldOrder = original.filter(function (photo) {
      return keptOld.some(function (item) { return item.file === photo.file; });
    });
    var moved = keptOld.some(function (item, i) { return oldOrder[i].file !== item.file; });
    var altBefore = {};
    original.forEach(function (photo) { altBefore[photo.file] = photo.alt; });
    var described = keptOld.filter(function (item) { return (item.alt || '').trim() !== (altBefore[item.file] || '').trim(); }).length;
    var gallery = Boolean(added || removed || moved || described);
    var words = changedWords().length;
    var mainPhoto = Boolean(main.next);
    var notice = awayChanged();
    return { added: added, removed: removed, moved: moved, described: described, gallery: gallery, words: words, mainPhoto: mainPhoto, notice: notice, any: gallery || words > 0 || mainPhoto || notice };
  }

  function refresh() {
    var c = changes();
    if (justPublished && c.any) { justPublished = false; notice(''); }
    var parts = [];
    if (c.mainPhoto) parts.push('main photo');
    if (c.words) parts.push(c.words + (c.words === 1 ? ' text' : ' texts') + ' changed');
    if (c.notice) parts.push('away notice');
    if (c.added) parts.push(c.added + ' new');
    if (c.removed) parts.push(c.removed + ' removed');
    if (c.moved) parts.push('order changed');
    if (c.described) parts.push(c.described + (c.described === 1 ? ' description' : ' descriptions') + ' changed');
    $('summary').textContent = parts.length ? parts.join(', ') : 'No changes';
    $('publish').disabled = busy || !c.any;
    var count = items.filter(function (item) { return !item.removed; }).length;
    $('photo-count').textContent = count + (count === 1 ? ' photo.' : ' photos.');
    fields.forEach(function (field) { field.input.classList.toggle('changed', field.input.value.trim() !== field.before); });
  }

  window.addEventListener('beforeunload', function (event) {
    if (changes().any) { event.preventDefault(); event.returnValue = ''; }
  });

  // ---------- drag to reorder ----------

  window.Sortable.create(grid, {
    animation: 150,
    delay: 220,               // on a phone: hold briefly, so scrolling still works
    delayOnTouchOnly: true,
    touchStartThreshold: 5,
    filter: '.alt, .remove, .undo, .to-top',
    preventOnFilter: false,
    ghostClass: 'ghost',
    chosenClass: 'chosen',
    onEnd: function () {
      var byId = {};
      items.forEach(function (item) { byId[item.id] = item; });
      items = Array.prototype.map.call(grid.children, function (node) { return byId[node.dataset.id]; });
      refresh();
    }
  });

  // ---------- adding photos ----------

  $('add-photos').addEventListener('change', function () {
    var files = Array.prototype.slice.call(this.files || []);
    this.value = '';
    if (!files.length || busy) return;
    busy = true; refresh();
    var failed = [];
    var fresh = [];
    var chain = Promise.resolve();
    files.forEach(function (file, index) {
      chain = chain.then(function () {
        notice('Preparing photo ' + (index + 1) + ' of ' + files.length + '…');
        return shrink(file).then(function (jpeg) {
          fresh.push({ id: nextId++, file: null, name: file.name, alt: '', isNew: true, removed: false, jpeg: jpeg, thumb: URL.createObjectURL(jpeg) });
        }).catch(function () { failed.push(file.name); });
      });
    });
    chain.then(function () {
      // New photos go to the top, in the order they were picked.
      for (var i = fresh.length - 1; i >= 0; i--) {
        items.unshift(fresh[i]);
        grid.insertBefore(card(fresh[i]), grid.firstChild);
      }
      busy = false;
      notice(failed.length ? 'Could not read ' + failed.map(escapeHtml).join(', ') + '. Try a JPG or PNG photo.' : '');
      refresh();
      if (fresh.length) window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  // Makes a photo small enough to upload: at most 2400 px on its longest side,
  // saved as a JPEG. The site build makes the web sizes from this.
  function shrink(file) {
    return loadImage(file).then(function (image) {
      var attempt = function (step) {
        var limit = SHRINK_STEPS[step][0], quality = SHRINK_STEPS[step][1];
        var scale = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight));
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(image.naturalWidth * scale);
        canvas.height = Math.round(image.naturalHeight * scale);
        var context = canvas.getContext('2d');
        context.fillStyle = '#fff'; // a see-through PNG gets a white background
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return new Promise(function (resolve, reject) {
          canvas.toBlob(function (blob) {
            if (!blob) return reject(new Error('This photo could not be saved as a JPEG.'));
            if (blob.size > MAX_UPLOAD_BYTES && step + 1 < SHRINK_STEPS.length) return resolve(attempt(step + 1));
            if (blob.size > MAX_UPLOAD_BYTES) return reject(new Error('This photo is too large.'));
            resolve(blob);
          }, 'image/jpeg', quality);
        });
      };
      return attempt(0);
    });
  }

  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var image = new Image();
      image.onload = function () { URL.revokeObjectURL(url); image.naturalWidth ? resolve(image) : reject(new Error('Empty image.')); };
      image.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Not an image the browser can read.')); };
      image.src = url;
    });
  }

  function toBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result).split(',')[1]); };
      reader.onerror = function () { reject(new Error('Could not read the photo.')); };
      reader.readAsDataURL(blob);
    });
  }

  // ---------- publish ----------

  $('publish').addEventListener('click', function () {
    var c = changes();
    if (busy || !c.any) return;
    busy = true; refresh();
    lock(true);
    var kept = items.filter(function (item) { return !item.removed; });
    var toUpload = kept.filter(function (item) { return item.isNew && !item.uploaded; });
    if (main.next && !main.next.uploaded) toUpload.unshift(main.next);
    var chain = Promise.resolve();
    toUpload.forEach(function (item, index) {
      chain = chain.then(function () {
        notice('Uploading photo ' + (index + 1) + ' of ' + toUpload.length + '…');
        return toBase64(item.jpeg).then(function (data) {
          return api('/api/upload', { method: 'POST', body: { name: item.name, data: data } });
        }).then(function (stored) {
          item.uploaded = stored; // { file, blob }: kept, so a retry does not upload twice
        });
      });
    });
    chain.then(function () {
      notice('Publishing…');
      var body = {}; // only what changed, so nobody else's edits are overwritten
      if (c.gallery) {
        body.photos = kept.map(function (item) {
          return item.isNew
            ? { file: item.uploaded.file, alt: item.alt, blob: item.uploaded.blob }
            : { file: item.file, alt: item.alt };
        });
      }
      if (c.words) {
        body.text = {};
        changedWords().forEach(function (field) { body.text[field.id] = field.input.value; });
      }
      if (c.mainPhoto) body.mainPhoto = { file: main.next.uploaded.file, blob: main.next.uploaded.blob, alt: '' };
      if (c.notice) body.notice = readAway();
      return api('/api/publish', { method: 'POST', body: body });
    }).then(function (result) {
      // What is on screen is now what is published.
      items.filter(function (item) { return item.removed; }).forEach(function (item) {
        var node = grid.querySelector('[data-id="' + item.id + '"]');
        if (node) node.remove();
      });
      items = kept;
      items.forEach(function (item) {
        if (item.isNew) {
          item.file = item.uploaded.file;
          item.isNew = false;
          delete item.jpeg;
          var node = grid.querySelector('[data-id="' + item.id + '"]');
          if (node) node.querySelector('.badge').hidden = true;
        }
        item.alt = (item.alt || '').replace(/\s+/g, ' ').trim();
      });
      if (c.gallery) original = result.photos.map(function (photo) { return { file: photo.file, alt: photo.alt || '' }; });
      if (main.next) main = { url: main.next.thumb, next: null };
      showMain();
      var saved = {};
      result.sections.forEach(function (section) { section.fields.forEach(function (field) { saved[field.id] = field.text; }); });
      fields.forEach(function (field) { field.before = field.input.value = saved[field.id]; fit(field.input); });
      setAway(result.notice);
      saveDraft();
      lock(false);
      busy = false;
      notice(result.changed
        ? 'Published. The site shows the change in about two minutes. <a href="/" target="_blank" rel="noopener">Open the site</a>'
        : 'Nothing needed saving.');
      justPublished = true;
      refresh();
    }).catch(function (problem) {
      lock(false);
      busy = false;
      notice(escapeHtml(problem.message) + ' Your changes are still here.');
      refresh();
    });
  });

  // No typing while a publish is being saved, so nothing typed then is lost.
  function lock(on) {
    Array.prototype.forEach.call(document.querySelectorAll('#view-editor input, #view-editor textarea'), function (input) { input.disabled = on; });
    if (!on) items.forEach(function (item) { // removed photos stay greyed out
      var node = item.removed && grid.querySelector('[data-id="' + item.id + '"] .alt');
      if (node) node.disabled = true;
    });
  }

  start();
})();

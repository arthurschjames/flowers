// Gallery editor (/admin). Plain JavaScript, no build step.
//
// What it does:
//   1. signs in with the editor password (/api/login)
//   2. shows the gallery list from the repo (/api/gallery)
//   3. lets you add, describe, reorder and remove photos, all in the browser
//   4. on Publish, uploads new photos one by one (/api/upload) and then saves
//      the whole list in one step (/api/publish). The site rebuilds itself.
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
  var busy = false;

  function show(view) {
    views.forEach(function (id) { $(id).hidden = id !== view; });
    $('sign-out').hidden = view !== 'view-editor';
  }

  function notice(html) {
    var box = $('notice');
    box.hidden = !html;
    box.innerHTML = html || '';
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
      notice('');
      refresh();
      show('view-editor');
    });
  }

  function previewFor(file) {
    return thumbs[file] || (rawBase + encodeURIComponent(file));
  }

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
    node.querySelector('.remove').addEventListener('click', function () { remove(item, node); });
    node.querySelector('.undo').addEventListener('click', function () { setRemoved(item, node, false); });
    return node;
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
    return { added: added, removed: removed, moved: moved, described: described, any: Boolean(added || removed || moved || described) };
  }

  function refresh() {
    var c = changes();
    var parts = [];
    if (c.added) parts.push(c.added + ' new');
    if (c.removed) parts.push(c.removed + ' removed');
    if (c.moved) parts.push('order changed');
    if (c.described) parts.push(c.described + (c.described === 1 ? ' description' : ' descriptions') + ' changed');
    $('summary').textContent = parts.length ? parts.join(', ') : 'No changes';
    $('publish').disabled = busy || !c.any;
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
    filter: '.alt, .remove, .undo',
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
    if (busy || !changes().any) return;
    busy = true; refresh();
    var kept = items.filter(function (item) { return !item.removed; });
    var toUpload = kept.filter(function (item) { return item.isNew && !item.uploaded; });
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
      return api('/api/publish', {
        method: 'POST',
        body: {
          photos: kept.map(function (item) {
            return item.isNew
              ? { file: item.uploaded.file, alt: item.alt, blob: item.uploaded.blob }
              : { file: item.file, alt: item.alt };
          })
        }
      });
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
      original = result.photos.map(function (photo) { return { file: photo.file, alt: photo.alt || '' }; });
      busy = false;
      notice(result.changed
        ? 'Published. The site shows the change in about two minutes. <a href="/" target="_blank" rel="noopener">Open the site</a>'
        : 'Nothing needed saving.');
      refresh();
    }).catch(function (problem) {
      busy = false;
      notice(escapeHtml(problem.message) + ' Your changes are still here.');
      refresh();
    });
  });

  start();
})();

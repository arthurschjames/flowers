// POST /api/publish -> one commit on the live branch. Send only what changed:
//   photos:    [{ file, alt, blob? }]  the whole gallery, in order
//                - `blob` marks a new photo (its bytes came from /api/upload)
//                - a photo that was in the gallery and is missing here is removed
//   text:      { "about.text": "new words", ... }  fields of content/text.json
//   mainPhoto: { file, blob, alt }  a new main photo
//   notice:    { text, from, until }  the away notice; empty text turns it off
// It can change content/{gallery,text,home}.json, photos/gallery/ and photos/main/ only.
import { BRANCH, GALLERY_JSON, HOME_JSON, MAIN_DIR, PHOTO_DIR, TEXT_JSON, fail, github, guard, readContent } from './_lib.js';

const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._ ()-]{0,120}$/;
const SHA = /^[0-9a-f]{40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const LIMIT = { short: 200, long: 3000 };

class Problem extends Error {} // something the person can fix; shown to them as is

const oneLine = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const manyLines = (value) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const jsonFile = (path, data) => ({ path, mode: '100644', type: 'blob', content: JSON.stringify(data, null, 2) + '\n' });
const validName = (file) => FILE_NAME.test(file) && !file.includes('..');

function changeGallery(wanted, gallery) {
  if (!Array.isArray(wanted) || wanted.length > 500) throw new Problem('The photo list is missing.');
  const old = gallery.photos || [];
  const before = new Map(old.map((photo) => [photo.file, photo]));
  const seen = new Set();
  const photos = [];
  const added = [];
  for (const item of wanted) {
    const file = String(item?.file || '');
    if (!validName(file) || seen.has(file)) throw new Problem(`"${file}" is not a usable photo name.`);
    seen.add(file);
    if (item.blob !== undefined) {
      if (!SHA.test(String(item.blob)) || before.has(file)) throw new Problem(`"${file}" could not be added.`);
      added.push({ path: `${PHOTO_DIR}/${file}`, mode: '100644', type: 'blob', sha: item.blob });
    } else if (!before.has(file)) {
      throw new Problem(`"${file}" is not in the gallery. Reload the page and try again.`);
    }
    photos.push({ file, alt: oneLine(item.alt).slice(0, 300) });
  }

  const removed = [...before.keys()].filter((file) => !seen.has(file));
  const sameOrder = photos.length === old.length && photos.every((photo, i) => old[i].file === photo.file);
  const sameAlt = photos.every((photo) => (before.get(photo.file)?.alt || '') === photo.alt);
  const parts = [];
  if (added.length) parts.push(`${added.length} added`);
  if (removed.length) parts.push(`${removed.length} removed`);
  if (!sameOrder && !parts.length) parts.push('order changed');
  if (!sameAlt && !parts.length) parts.push('descriptions changed');
  return {
    photos,
    parts: parts.map((part) => `photos ${part}`),
    tree: parts.length
      ? [jsonFile(GALLERY_JSON, { ...gallery, photos }), ...added, ...removed.map((file) => ({ path: `${PHOTO_DIR}/${file}`, mode: '100644', type: 'blob', sha: null }))]
      : [],
  };
}

function changeText(wanted, text) {
  if (!wanted || typeof wanted !== 'object' || Array.isArray(wanted)) throw new Problem('The words are missing.');
  const fields = new Map(text.sections.flatMap((section) => section.fields).map((field) => [field.id, field]));
  const changed = [];
  for (const [id, value] of Object.entries(wanted)) {
    const field = fields.get(id);
    if (!field || typeof value !== 'string') throw new Problem('The site changed while you were editing. Reload the page and try again.');
    const next = field.long ? manyLines(value) : oneLine(value);
    if (!next && !field.optional) throw new Problem(`"${field.label}" cannot be empty.`);
    if (next.length > (field.long ? LIMIT.long : LIMIT.short)) throw new Problem(`"${field.label}" is too long.`);
    if (next === field.text) continue;
    field.text = next;
    changed.push(field.label);
  }
  return {
    parts: changed.length ? [`words changed (${changed.length})`] : [],
    tree: changed.length ? [jsonFile(TEXT_JSON, text)] : [],
  };
}

function changeHome(mainPhoto, notice, home) {
  const parts = [];
  const tree = [];
  if (mainPhoto !== undefined) {
    const file = String(mainPhoto?.file || '');
    if (!validName(file) || !SHA.test(String(mainPhoto?.blob))) throw new Problem('The main photo could not be added.');
    // The old main photo stays in photos/main/, so it can be put back.
    home.mainPhoto = { file, alt: oneLine(mainPhoto.alt).slice(0, 300) };
    tree.push({ path: `${MAIN_DIR}/${file}`, mode: '100644', type: 'blob', sha: mainPhoto.blob });
    parts.push('main photo changed');
  }
  if (notice !== undefined) {
    const text = manyLines(notice?.text);
    const from = text ? String(notice?.from || '') : '';
    const until = text ? String(notice?.until || '') : '';
    if (text.length > 500) throw new Problem('The away notice is too long.');
    if ((from && !DATE.test(from)) || (until && !DATE.test(until))) throw new Problem('The away notice dates are not valid.');
    if (from && until && until < from) throw new Problem('The away notice ends before it starts.');
    const old = home.notice || {};
    if (text !== (old.text || '') || from !== (old.from || '') || until !== (old.until || '')) {
      home.notice = { text, from, until };
      parts.push(text ? 'away notice set' : 'away notice removed');
    }
  }
  if (parts.length) tree.push(jsonFile(HOME_JSON, home));
  return { parts, tree };
}

export default async function handler(req, res) {
  if (!guard(req, res, 'POST')) return;
  const body = req.body || {};

  try {
    const { head, gallery, text, home } = await readContent();
    const results = [];
    let photos = gallery.photos || [];
    if (body.photos !== undefined) {
      const result = changeGallery(body.photos, gallery);
      photos = result.photos;
      results.push(result);
    }
    if (body.text !== undefined) results.push(changeText(body.text, text));
    results.push(changeHome(body.mainPhoto, body.notice, home));

    const current = { photos, sections: text.sections, mainPhoto: home.mainPhoto, notice: home.notice };
    const tree = results.flatMap((result) => result.tree);
    const summary = results.flatMap((result) => result.parts).join(', ');
    if (!tree.length) return res.status(200).json({ changed: false, head, ...current });

    const parent = await github(`/git/commits/${head}`);
    const newTree = await github('/git/trees', { method: 'POST', body: { base_tree: parent.tree.sha, tree } });
    const commit = await github('/git/commits', { method: 'POST', body: { message: `Site editor: ${summary}`, tree: newTree.sha, parents: [head] } });
    await github(`/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: { sha: commit.sha } });

    res.status(200).json({ changed: true, head: commit.sha, summary, ...current });
  } catch (error) {
    if (error instanceof Problem) return res.status(400).json({ error: error.message });
    if (error.status === 422 || error.status === 409) {
      return res.status(409).json({ error: 'The site changed while you were editing. Reload the page and try again.' });
    }
    fail(res, error);
  }
}

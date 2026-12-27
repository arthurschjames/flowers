// POST /api/publish { photos: [{ file, alt, blob? }] } -> one commit on the
// live branch that sets the gallery to exactly this list, in this order.
//   - a photo with `blob` is new (its bytes came from /api/upload)
//   - a photo that was in the gallery and is missing from the list is removed
// The functions can change content/gallery.json and photos/gallery/ only.
import { BRANCH, GALLERY_JSON, PHOTO_DIR, fail, github, guard, readGallery } from './_lib.js';

const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._ ()-]{0,120}$/;
const SHA = /^[0-9a-f]{40}$/;

export default async function handler(req, res) {
  if (!guard(req, res, 'POST')) return;

  const wanted = req.body?.photos;
  if (!Array.isArray(wanted) || wanted.length > 500) return res.status(400).json({ error: 'The photo list is missing.' });

  try {
    const { head, gallery } = await readGallery();
    const before = new Map((gallery.photos || []).map((photo) => [photo.file, photo]));

    const seen = new Set();
    const photos = [];
    const added = [];
    for (const item of wanted) {
      const file = String(item?.file || '');
      if (!FILE_NAME.test(file) || file.includes('..') || seen.has(file)) {
        return res.status(400).json({ error: `"${file}" is not a usable photo name.` });
      }
      seen.add(file);
      const alt = String(item?.alt || '').replace(/\s+/g, ' ').trim().slice(0, 300);
      if (item.blob !== undefined) {
        if (!SHA.test(String(item.blob)) || before.has(file)) return res.status(400).json({ error: `"${file}" could not be added.` });
        added.push({ path: `${PHOTO_DIR}/${file}`, mode: '100644', type: 'blob', sha: item.blob });
      } else if (!before.has(file)) {
        return res.status(400).json({ error: `"${file}" is not in the gallery. Reload the page and try again.` });
      }
      photos.push({ file, alt });
    }

    const removed = [...before.keys()].filter((file) => !seen.has(file));
    const sameOrder = photos.length === before.size && photos.every((photo, i) => (gallery.photos[i].file === photo.file));
    const sameText = photos.every((photo) => before.has(photo.file) && (before.get(photo.file).alt || '') === photo.alt);
    if (!added.length && !removed.length && sameOrder && sameText) {
      return res.status(200).json({ changed: false, head, photos });
    }

    const nextGallery = { ...gallery, photos };
    const tree = [
      { path: GALLERY_JSON, mode: '100644', type: 'blob', content: JSON.stringify(nextGallery, null, 2) + '\n' },
      ...added,
      ...removed.map((file) => ({ path: `${PHOTO_DIR}/${file}`, mode: '100644', type: 'blob', sha: null })),
    ];

    const parts = [];
    if (added.length) parts.push(`${added.length} added`);
    if (removed.length) parts.push(`${removed.length} removed`);
    if (!sameOrder && !added.length && !removed.length) parts.push('order changed');
    if (!parts.length) parts.push('descriptions changed');
    const message = `Gallery update from the site editor: ${parts.join(', ')}`;

    const parent = await github(`/git/commits/${head}`);
    const newTree = await github('/git/trees', { method: 'POST', body: { base_tree: parent.tree.sha, tree } });
    const commit = await github('/git/commits', { method: 'POST', body: { message, tree: newTree.sha, parents: [head] } });
    await github(`/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: { sha: commit.sha } });

    res.status(200).json({ changed: true, head: commit.sha, photos, summary: parts.join(', ') });
  } catch (error) {
    if (error.status === 422 || error.status === 409) {
      return res.status(409).json({ error: 'The site changed while you were editing. Reload the page and try again.' });
    }
    fail(res, error);
  }
}

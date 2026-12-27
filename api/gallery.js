// GET /api/gallery -> the gallery list as it is in the repo right now
// (newer than the built site when a publish is still deploying).
import { PHOTO_DIR, REPO, fail, guard, readGallery } from './_lib.js';

export default async function handler(req, res) {
  if (!guard(req, res, 'GET')) return;
  try {
    const { head, gallery } = await readGallery();
    res.status(200).json({
      head,
      photos: gallery.photos || [],
      // Where the page can load a photo that the site build has no preview for yet.
      rawBase: `https://raw.githubusercontent.com/${REPO}/${head}/${PHOTO_DIR}/`,
    });
  } catch (error) {
    fail(res, error);
  }
}

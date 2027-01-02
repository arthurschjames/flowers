// GET /api/gallery -> what the editor can change, as it is in the repo right now
// (newer than the built site when a publish is still deploying).
import { MAIN_DIR, PHOTO_DIR, REPO, fail, guard, readContent } from './_lib.js';

export default async function handler(req, res) {
  if (!guard(req, res, 'GET')) return;
  try {
    const { head, gallery, text, home } = await readContent();
    const raw = `https://raw.githubusercontent.com/${REPO}/${head}`;
    res.status(200).json({
      head,
      photos: gallery.photos || [],
      // Where the page can load a photo that the site build has no preview for yet.
      rawBase: `${raw}/${PHOTO_DIR}/`,
      mainPhoto: { ...home.mainPhoto, url: `${raw}/${MAIN_DIR}/${encodeURIComponent(home.mainPhoto.file)}` },
      notice: home.notice,
      sections: text.sections,
    });
  } catch (error) {
    fail(res, error);
  }
}

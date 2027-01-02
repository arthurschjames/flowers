// POST /api/upload { name, data } -> stores one photo's bytes in GitHub.
// `data` is the JPEG as base64; the /admin page shrinks each photo first so it
// fits under Vercel's 4.5 MB request limit. Used for gallery photos and the
// main photo. It is not on the site until /api/publish lists it.
import { fail, github, guard, safePhotoName } from './_lib.js';

const MAX_BASE64 = 4_200_000; // about 3.1 MB of image

export default async function handler(req, res) {
  if (!guard(req, res, 'POST')) return;
  const { name, data } = req.body || {};
  if (typeof data !== 'string' || !data.length) return res.status(400).json({ error: 'No photo was sent.' });
  if (data.length > MAX_BASE64) return res.status(413).json({ error: 'That photo is too large to upload.' });
  // JPEG files start with the bytes FF D8 FF, which is "/9j/" in base64.
  if (!data.startsWith('/9j/') || /[^A-Za-z0-9+/=]/.test(data)) return res.status(400).json({ error: 'That file is not a JPEG photo.' });

  try {
    const blob = await github('/git/blobs', { method: 'POST', body: { content: data, encoding: 'base64' } });
    res.status(200).json({ file: safePhotoName(name), blob: blob.sha });
  } catch (error) {
    fail(res, error);
  }
}

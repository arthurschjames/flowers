// Shared helpers for the site editor's server functions (the /admin page).
// Files that start with "_" are not web addresses; only the others are.
//
// Two settings must exist in Vercel (Project > Settings > Environment Variables):
//   ADMIN_PASSWORD  the password Margaret types on /admin
//   GITHUB_TOKEN    a GitHub token that may read and write this repo's contents
import { createHmac, timingSafeEqual } from 'node:crypto';

export const REPO = process.env.EDITOR_REPO || 'arthurschjames/flowers';
export const BRANCH = process.env.EDITOR_BRANCH || 'main';
export const GALLERY_JSON = 'content/gallery.json';
export const PHOTO_DIR = 'photos/gallery';
export const TEXT_JSON = 'content/text.json';
export const HOME_JSON = 'content/home.json';
export const MAIN_DIR = 'photos/main';

const COOKIE = 'tlf_editor';
const SESSION_DAYS = 30;

export function configured() {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.GITHUB_TOKEN);
}

// ---------- sign-in ----------

function sessionKey() {
  // Changing the password or the token signs everyone out.
  return createHmac('sha256', 'two-lips-editor').update(`${process.env.ADMIN_PASSWORD}\n${process.env.GITHUB_TOKEN}`).digest();
}

function sign(expires) {
  return createHmac('sha256', sessionKey()).update(String(expires)).digest('hex');
}

function sameText(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function passwordMatches(given) {
  if (!configured() || typeof given !== 'string') return false;
  // Compare digests so the comparison takes the same time for any length.
  const digest = (s) => createHmac('sha256', 'two-lips-password').update(s).digest('hex');
  return sameText(digest(given), digest(process.env.ADMIN_PASSWORD));
}

export function sessionCookie() {
  const expires = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  return `${COOKIE}=${expires}.${sign(expires)}; Path=/; Max-Age=${SESSION_DAYS * 24 * 60 * 60}; HttpOnly; Secure; SameSite=Strict`;
}

export function clearCookie() {
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

export function signedIn(req) {
  if (!configured()) return false;
  const match = /(?:^|;\s*)tlf_editor=(\d+)\.([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie || '');
  if (!match) return false;
  const [, expires, signature] = match;
  return Number(expires) > Date.now() && sameText(signature, sign(expires));
}

// Only this site's own pages may call the editor. Browsers send an Origin
// header with every POST; a missing one means the call did not come from a page.
export function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

// Every function that reads or changes the gallery calls this first.
export function guard(req, res, method) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== method) {
    res.status(405).json({ error: `Use ${method}.` });
    return false;
  }
  if (!configured()) {
    res.status(503).json({ error: 'The editor is not set up yet: ADMIN_PASSWORD and GITHUB_TOKEN are missing in Vercel.' });
    return false;
  }
  if (!sameOrigin(req)) {
    res.status(403).json({ error: 'Wrong origin.' });
    return false;
  }
  if (!signedIn(req)) {
    res.status(401).json({ error: 'Please sign in again.' });
    return false;
  }
  return true;
}

// ---------- GitHub ----------

export async function github(path, { method = 'GET', body } = {}) {
  const response = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'two-lips-site-editor',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!response.ok) {
    const error = new Error(`GitHub ${method} ${path} failed: ${response.status} ${data?.message || text.slice(0, 200)}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

// The newest commit on the live branch, and everything the editor can change in it.
export async function readContent() {
  const ref = await github(`/git/ref/heads/${BRANCH}`);
  const head = ref.object.sha;
  const [gallery, text, home] = await Promise.all([GALLERY_JSON, TEXT_JSON, HOME_JSON].map(async (path) => {
    const file = await github(`/contents/${path}?ref=${head}`);
    return JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
  }));
  return { head, gallery, text, home };
}

// A photo file name the site can use: plain letters, digits and dashes, always .jpg.
export function safePhotoName(name) {
  const base = String(name || 'photo')
    .replace(/\.[^.]*$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'photo';
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const random = Math.random().toString(36).slice(2, 7);
  return `${stamp}-${base}-${random}.jpg`;
}

export function fail(res, error) {
  console.error(error);
  res.status(error.status === 401 || error.status === 403 ? 502 : 500).json({
    error: error.status === 401 || error.status === 403
      ? 'GitHub refused the editor\'s key. Ask Arthur to check GITHUB_TOKEN in Vercel.'
      : 'Something went wrong while talking to GitHub. Nothing was changed. Try again.',
  });
}

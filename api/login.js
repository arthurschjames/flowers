// GET    /api/login  -> is this browser signed in to the editor?
// POST   /api/login  -> sign in with the password
// DELETE /api/login  -> sign out
import { clearCookie, configured, passwordMatches, sameOrigin, sessionCookie, signedIn } from './_lib.js';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    return res.status(200).json({ signedIn: signedIn(req), configured: configured() });
  }

  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', clearCookie());
    return res.status(200).json({ signedIn: false });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Use GET, POST or DELETE.' });

  if (!configured()) {
    return res.status(503).json({ error: 'The editor is not set up yet: ADMIN_PASSWORD and GITHUB_TOKEN are missing in Vercel.' });
  }
  if (!sameOrigin(req)) return res.status(403).json({ error: 'Wrong origin.' });

  if (!passwordMatches(req.body?.password)) {
    await pause(1200); // slows down password guessing
    return res.status(401).json({ error: 'That password is not right.' });
  }
  res.setHeader('Set-Cookie', sessionCookie());
  return res.status(200).json({ signedIn: true });
}

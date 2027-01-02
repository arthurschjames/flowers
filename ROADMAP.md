# Two Lips Floral site: ROADMAP

## Now

**First real use of the site editor (`/admin`).** It is switched on (2027-01-02).
Sign in, make one small change, publish, and check the site about two minutes
later. The GitHub token expires: note the date and renew it before then.

## Next up

- If form spam continues: switch on hCaptcha for the form in the Web3Forms
  dashboard and add its widget to the three forms (the only fix for bots that
  post straight to Web3Forms with the public key).
- Editor: add new size or price options (today they can be reworded or removed).
- Absolute `og:image` URL now that the domain is live (link previews).
- Turn off the old Webflow forms: they still accept and email spam (seen
  2026-12-30). Then cancel the Webflow plan once nothing depends on it.
- Optional: connect Margaret's AI (Meta Muse) for natural-language edits. The
  editor's server functions are the natural base for a small connector.

## Backlog

- Move remaining Webflow `two-lips.js` interactions to plain JS (drops ~200 KB).
- A second sign-in factor or a rate limit for `/admin` if the password is ever
  shared more widely.

## Shipped

- 2027-01-02: Site editor also changes the words and prices, the main photo and
  an away notice, and is built for phones first. Fixed the logo and main photo not loading on phones, and form
  emails naming old prices (Classic was $250 in emails, $215 on the site).
- 2026-12-29: Spam checks on the inquiry forms (`src/js/forms.js`): hidden trap
  checkbox, 4-second minimum, no links in name or phone fields, blocked names.
- 2026-12-27: Gallery editor at `/admin`: add, describe, reorder and remove
  photos from a phone, publishing straight to the live site.
- 2026-12-27: Live on `www.twolipsfloral.com`. `twolipsfloral.com`,
  `twolipsfloral.co` and `www.twolipsfloral.co` redirect to it.
- 2026-12-26: Inquiry forms send through Web3Forms (key in `content/site.json`).
- 2026-11-30: Rebuilt from the Webflow export as a static site: gallery driven
  by `content/gallery.json` with build-time image resizing; jQuery and
  sketch.js self-hosted; lightbox images served locally instead of Webflow's
  CDN; inquiry forms rewired to Web3Forms (fallback message until a key is set).

## Session log

- 2026-12-27: Domain cutover done. Built the gallery editor (`src/admin/`,
  `api/`); tested end to end against a stand-in for GitHub, not yet against
  the real one. Pending: the two Vercel settings, then a real test.
- 2026-12-26: Web3Forms key added; all three forms tested on the live site.
- 2026-11-30: Initial import and rebuild from Webflow export (175 files).
  Staged on Vercel. Pending: forms key, domain cutover, Muse connection.

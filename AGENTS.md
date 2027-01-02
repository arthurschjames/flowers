# Two Lips Floral website: instructions for AI assistants

This repo is the public website for Two Lips Floral (twolipsfloral.com), a
floral design studio in New York City run by Margaret. Margaret edits it by
asking an AI assistant in plain language ("add these photos to the gallery",
"change the wedding prices"). You are that assistant. Keep changes small,
safe and exactly what she asked for.

## How the site works

- It is one static page. `src/index.html` is the page itself (exported from
  Webflow, so it has long generated class names: leave those alone).
- `npm run build` runs `scripts/build.mjs`, which writes the finished site to
  `dist/`. Vercel runs this automatically on every push.
- Every pull request gets a Vercel preview link. Merging to `main` publishes
  to the live site in ~1–2 minutes.
- Margaret can also change the site herself at `/admin` (the site editor):
  gallery photos, the main photo, the words and prices, and an away notice. It
  publishes straight to `main`, and can change `content/gallery.json`,
  `content/text.json`, `content/home.json`, `photos/gallery/` and
  `photos/main/` only. Its page is `src/admin/`; its server functions are
  `api/`. So `main` can move without a pull request: always start from the
  latest `main`.

## Common requests and where to make them

| Request | Edit |
|---|---|
| Add gallery photos | Put the image files in `photos/gallery/`, then add an entry for each to `content/gallery.json` (top of the list = top of the gallery, unless she says otherwise). Write a short `alt` description of what is in each photo. |
| Remove or reorder gallery photos | Edit the order/entries in `content/gallery.json`. Delete the file from `photos/gallery/` only if she asks to remove it for good. |
| Change wording or prices (headline, About, delivery note, subscriptions, form options, thank-you messages) | Edit the `text` of the matching field in `content/text.json`. `src/index.html` only says where each goes (`{{about.text}}`). A field marked `optional` disappears from the page if its text is empty. Wording that is not in that file (menu links, basic form labels) is in `src/index.html`. |
| Change the main photo | Put the file in `photos/main/` and name it in `content/home.json`. |
| Put up or take down an away notice | `notice` in `content/home.json`: `text`, and optional `from` / `until` dates (`YYYY-MM-DD`, New York time). Empty `text` means no notice. |
| Change the inquiry email address | `inquiryEmail` in `content/site.json`, and the `mailto:` links in `src/index.html`. |

Photos: any common format (JPG, PNG, HEIC is not supported, ask for JPG).
Do not resize them yourself; the build makes web-sized copies automatically.
Use plain file names without spaces if you rename, e.g. `wedding-june-1.jpg`.

## Rules

1. Always work on a new branch and open a pull request. Never push to `main`.
   Tell Margaret the preview link so she can check it on her phone.
2. Change only what was asked. Do not touch `src/css/`, `src/js/`,
   `src/admin/`, `api/`, `scripts/`, `vercel.json` or `package.json` unless she explicitly asks
   for a design or technical change, and say so in the PR if you do.
3. Before opening the PR, run `npm install && npm run build` if you can, and
   confirm it prints `Built N gallery photos`.
4. If a request is ambiguous (which photo? which price?), ask her before
   editing.
5. Never add tracking, ads, new third-party scripts, or anyone's personal
   details beyond what is already on the site.

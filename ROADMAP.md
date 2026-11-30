# Two Lips Floral site: ROADMAP

## Now

**Go live on twolipsfloral.com.** Site is staged on Vercel. Before DNS moves:
1. Get a Web3Forms access key for margaret@twolipsfloral.com (web3forms.com,
   free, emailed to her) and put it in `content/site.json` → `formsAccessKey`.
   Test all three forms on the preview.
2. Add the domain to the Vercel project; at the registrar set the apex A
   record and `www` CNAME to the values Vercel shows. Change records only,
   not nameservers (keep email/MX intact). Lower TTL a day ahead.
3. Keep Webflow live until the new site is verified; then cancel its plan.

## Next up

- Connect Margaret's AI (Meta Muse) for natural-language edits: test the
  built-in GitHub connector; if it cannot commit/open PRs, build a small MCP
  connector on this Vercel project with narrow tools (add photos, edit text,
  list content).
- Private photo-upload page so she can add photos from her phone without git.
- Absolute `og:image` URL once the domain is live (link previews).

## Backlog

- Pull form prices/options into `content/site.json` so they are data, not HTML.
- Move remaining Webflow `two-lips.js` interactions to plain JS (drops ~200 KB).

## Shipped

- 2026-11-30: Rebuilt from the Webflow export as a static site: gallery driven
  by `content/gallery.json` with build-time image resizing; jQuery and
  sketch.js self-hosted; lightbox images served locally instead of Webflow's
  CDN; inquiry forms rewired to Web3Forms (fallback message until a key is set).

## Session log

- 2026-11-30: Initial import and rebuild from Webflow export (175 files).
  Staged on Vercel. Pending: forms key, domain cutover, Muse connection.

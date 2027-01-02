// Builds the site into dist/:
//  - copies src/ (the page, styles, fonts, scripts, fixed images)
//  - resizes every photo listed in content/gallery.json into web sizes
//  - writes the words from content/text.json into index.html
//  - makes the main photo and logo sizes, and adds the away notice (content/home.json)
//  - writes the gallery and forms settings into index.html
//  - writes admin/thumbs.json so the /admin editor can show small previews
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dist = path.join(root, 'dist');
const WIDTHS = [500, 1000, 1600];

const readJson = (p) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const slug = (f) => path.parse(f).name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

rmSync(dist, { recursive: true, force: true });
cpSync(path.join(root, 'src'), dist, { recursive: true });
mkdirSync(path.join(dist, 'images/gallery'), { recursive: true });

const { photos } = readJson('content/gallery.json');
const site = readJson('content/site.json');
const home = readJson('content/home.json');

// The main photo is cropped to the shape the top of the page is designed for.
const MAIN_SHAPE = 1536 / 1100;
{
  const file = path.join(root, 'photos/main', home.mainPhoto.file);
  if (!existsSync(file)) throw new Error(`content/home.json names "${home.mainPhoto.file}" but photos/main/${home.mainPhoto.file} does not exist`);
  const upright = await sharp(file).rotate().toBuffer({ resolveWithObject: true });
  const full = Math.round(Math.min(1600, upright.info.width, upright.info.height * MAIN_SHAPE));
  for (const [w, out] of [[Math.min(500, full), 'main-500'], [Math.min(1000, full), 'main-1000'], [full, 'main']]) {
    await sharp(upright.data).resize({ width: w, height: Math.round(w / MAIN_SHAPE), fit: 'cover' })
      .jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(dist, `images/${out}.jpg`));
  }
  const logo = path.join(root, 'src/images/Logo-small---transparent-copy.png');
  for (const w of [500, 1000]) await sharp(logo).resize({ width: w }).png().toFile(path.join(dist, `images/logo-${w}.png`));
}

const seen = new Set();
const cards = [];
const thumbs = {};
for (const photo of photos) {
  const file = path.join(root, 'photos/gallery', photo.file);
  if (!existsSync(file)) throw new Error(`content/gallery.json lists "${photo.file}" but photos/gallery/${photo.file} does not exist`);
  let name = slug(photo.file);
  while (seen.has(name)) name += '-x';
  seen.add(name);

  const img = sharp(file).rotate(); // .rotate() applies the phone's orientation
  const meta = await img.metadata();
  const swap = (meta.orientation ?? 1) >= 5;
  const w0 = swap ? meta.height : meta.width;
  const h0 = swap ? meta.width : meta.height;

  const variants = [];
  for (const w of WIDTHS.filter((w) => w < w0).concat(w0 <= 1600 ? [w0] : [])) {
    const out = `images/gallery/${name}-${w}.jpg`;
    await sharp(file).rotate().resize({ width: w }).jpeg({ quality: 80, mozjpeg: true }).toFile(path.join(dist, out));
    variants.push({ w, out });
  }
  const big = variants[variants.length - 1];
  thumbs[photo.file] = '/' + variants[0].out;
  const small = variants.find((v) => v.w >= 1000) ?? big;
  const h = Math.round((h0 * big.w) / w0);
  const lightbox = JSON.stringify({ items: [{ url: big.out, type: 'image', width: big.w, height: h, fileName: path.basename(big.out) }], group: 'gallery' });

  cards.push(
    `      <a href="#" class="lightbox w-inline-block w-lightbox"><img src="${small.out}" srcset="${variants.map((v) => `${v.out} ${v.w}w`).join(', ')}" sizes="(max-width: 600px) 100vw, (max-width: 900px) 50vw, 33vw" width="${big.w}" height="${h}" loading="lazy" alt="${esc(photo.alt ?? '')}" class="image">\n` +
      `        <script type="application/json" class="w-json">${lightbox}</script>\n      </a>`
  );
}

// Plain words to HTML: line breaks kept, the inquiry email address made a link.
function richText(text) {
  const email = esc(site.inquiryEmail);
  return esc(text).replaceAll(email, `<a href="mailto:${email}" class="link">${email}</a>`).replace(/\n/g, '<br>');
}

// Puts the words from content/text.json where src/index.html says {{their.id}}.
function fillText(page) {
  const fields = new Map(readJson('content/text.json').sections.flatMap((s) => s.fields).map((f) => [f.id, f]));
  // An optional line with no words disappears, along with its <label> or <p>.
  for (const f of fields.values()) {
    if (f.text || !f.optional) continue;
    const mark = `\\{\\{${f.id.replace(/\./g, '\\.')}\\}\\}`;
    page = page.replace(new RegExp(`<(label|p)\\b(?:(?!</\\1>)[\\s\\S])*?${mark}[\\s\\S]*?</\\1>`), '');
  }

  const used = new Set();
  page = page.replace(/(=")?\{\{([a-z0-9.]+)\}\}/g, (_, attribute, id) => {
    const f = fields.get(id);
    if (!f) throw new Error(`src/index.html uses {{${id}}} but content/text.json has no "${id}"`);
    if (!f.text) throw new Error(`"${id}" in content/text.json is empty`);
    used.add(id);
    if (attribute) return attribute + esc(f.text).replace(/\s+/g, ' ');
    return richText(f.text);
  });
  for (const f of fields.values()) {
    if (f.text && !used.has(f.id)) throw new Error(`content/text.json has "${f.id}" but src/index.html does not use it`);
  }
  return page;
}

let html = readFileSync(path.join(dist, 'index.html'), 'utf8');
html = html.replace('{{MAIN_ALT}}', () => esc(home.mainPhoto.alt || ''));
html = fillText(html);
const { text: noticeText, from = '', until = '' } = home.notice;
const noticeHtml = noticeText ? `<div class="site-notice" data-from="${esc(from)}" data-until="${esc(until)}" hidden>${richText(noticeText)}</div>` : '';
html = html.replace(/<!-- NOTICE -->/g, () => noticeHtml);
html = html.replace(/<!-- GALLERY:[^>]*-->/, () => cards.join('\n'));
html = html.replace(
  '<!-- FORMS_CONFIG -->',
  () => `<script>window.TWOLIPS_FORMS = ${JSON.stringify({ accessKey: site.formsAccessKey || '', email: site.inquiryEmail })};</script>`
);
writeFileSync(path.join(dist, 'index.html'), html);
mkdirSync(path.join(dist, 'admin'), { recursive: true });
writeFileSync(path.join(dist, 'admin/thumbs.json'), JSON.stringify(thumbs));
console.log(`Built ${cards.length} gallery photos into dist/`);

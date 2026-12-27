// Builds the site into dist/:
//  - copies src/ (the page, styles, fonts, scripts, fixed images)
//  - resizes every photo listed in content/gallery.json into web sizes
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

let html = readFileSync(path.join(dist, 'index.html'), 'utf8');
html = html.replace(/<!-- GALLERY:[^>]*-->/, cards.join('\n'));
html = html.replace(
  '<!-- FORMS_CONFIG -->',
  `<script>window.TWOLIPS_FORMS = ${JSON.stringify({ accessKey: site.formsAccessKey || '', email: site.inquiryEmail })};</script>`
);
writeFileSync(path.join(dist, 'index.html'), html);
mkdirSync(path.join(dist, 'admin'), { recursive: true });
writeFileSync(path.join(dist, 'admin/thumbs.json'), JSON.stringify(thumbs));
console.log(`Built ${cards.length} gallery photos into dist/`);

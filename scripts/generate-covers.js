import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createCanvas, loadImage, registerFont } from 'canvas';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configPath = path.join(__dirname, '..', 'public', 'config.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));

const { CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN } = process.env;
const { model, size } = config.imageGeneration;

function parseSize(sizeStr) {
  const [width, height] = sizeStr.split('x').map(Number);
  if (!width || !height) {
    throw new Error(`Invalid image size in config: ${sizeStr}`);
  }
  return { width, height };
}

const { width: COVER_WIDTH, height: COVER_HEIGHT } = parseSize(size);
const BORDER_RADIUS = 32;
const BORDER_WIDTH = 16;
const PADDING = 48;

function sanitizeFilename(str) {
  return str.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-');
}

function getBooksNeedingCovers() {
  const booksPath = path.join(__dirname, '..', 'public', 'books.json');

  if (!fs.existsSync(booksPath)) {
    console.error('Error: books.json not found at', booksPath);
    process.exit(1);
  }

  const booksData = fs.readFileSync(booksPath, 'utf-8');
  const allBooks = JSON.parse(booksData);

  const booksNeedingCovers = allBooks
    .filter(book => !book.coverUrl || book.coverUrl === '')
    .map(book => ({
      slug: sanitizeFilename(book.title),
      title: book.title,
      author: book.author
    }));

  return booksNeedingCovers;
}

const books = getBooksNeedingCovers();

async function requestBackgroundArt(prompt) {
  const accountId = encodeURIComponent(CLOUDFLARE_ACCOUNT_ID.trim());
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${CLOUDFLARE_API_TOKEN.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prompt }),
    signal: AbortSignal.timeout(120_000),
  });

  const data = await response.json().catch(() => null);
  if (!response.ok || data?.success === false) {
    const message = data?.errors?.[0]?.message ?? response.statusText;
    throw new Error(`Cloudflare Workers AI returned HTTP ${response.status}: ${message}`);
  }

  const image = data?.result?.image;
  if (typeof image !== 'string' || !image) {
    throw new Error('Cloudflare Workers AI returned no image data');
  }

  return Buffer.from(image, 'base64');
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    const m = ctx.measureText(test);
    if (m.width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function getCoverFont() {
  const fontDir = path.join(__dirname, 'fonts');
  const fontPath = path.join(fontDir, 'SpaceMono-Bold.ttf');
  if (fs.existsSync(fontPath)) {
    try {
      registerFont(fontPath, { family: 'Space Mono' });
      return 'bold 56px "Space Mono"';
    } catch (e) {
      console.warn('Could not register font, using fallback:', e.message);
    }
  }
  return 'bold 56px sans-serif';
}

async function generateBackgroundArt(book, index, total) {
  const { backgroundStyleString } = config.coverStyle;
  const prompt = `Abstract background art only for a book cover. NO text, NO words, NO letters, NO typography.

Style: ${backgroundStyleString}

Theme: This book is "${book.title}" by ${book.author}. The image should suggest the book's subject through atmosphere, shapes, and color only—no written text.

Requirements:
- Flat 2D graphic style, face-on. No 3D, no mockups.
- Richer colors and geometric or digital textures that would sit behind title text.
- Must be suitable for a dark-themed, cyberpunk-style catalogue.`;

  console.log(`\n[${index + 1}/${total}] Generating background art: ${book.title}...`);

  return requestBackgroundArt(prompt);
}

async function compositeCover(book, backgroundArt) {
  const canvas = createCanvas(COVER_WIDTH, COVER_HEIGHT);
  const ctx = canvas.getContext('2d');

  const img = await loadImage(backgroundArt);
  const x = 0, y = 0, w = COVER_WIDTH, h = COVER_HEIGHT;

  ctx.save();
  roundRect(ctx, x, y, w, h, BORDER_RADIUS);
  ctx.clip();
  const scale = Math.max(w / img.width, h / img.height);
  const imageWidth = img.width * scale;
  const imageHeight = img.height * scale;
  ctx.drawImage(img, (w - imageWidth) / 2, (h - imageHeight) / 2, imageWidth, imageHeight);
  ctx.restore();

  ctx.strokeStyle = '#000000';
  ctx.lineWidth = BORDER_WIDTH;
  roundRect(ctx, x, y, w, h, BORDER_RADIUS);
  ctx.stroke();

  const titleFont = getCoverFont();
  const authorFont = 'bold 28px sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const maxTextWidth = w - 2 * PADDING;
  ctx.font = titleFont;
  const titleLines = wrapText(ctx, book.title, maxTextWidth);
  const titleLineHeight = 68;
  const titleBlockHeight = titleLines.length * titleLineHeight;
  let titleY = h / 2 - titleBlockHeight / 2 - 20;

  for (const line of titleLines) {
    ctx.fillText(line, w / 2, titleY + titleLineHeight / 2);
    titleY += titleLineHeight;
  }

  ctx.font = authorFont;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText(book.author, w / 2, titleY + 20 + 18);
  ctx.fillStyle = '#ffffff';

  const filename = `${book.slug}.png`;
  const coversDir = path.join(__dirname, '..', 'public', 'covers', config.coverStyle.folderName);
  const filepath = path.join(coversDir, filename);
  fs.mkdirSync(coversDir, { recursive: true });
  const buf = canvas.toBuffer('image/png');
  fs.writeFileSync(filepath, buf);

  return filepath;
}

async function generateCover(book, index, total) {
  const { folderName } = config.coverStyle;

  try {
    const backgroundArt = await generateBackgroundArt(book, index, total);
    await compositeCover(book, backgroundArt);

    const filename = `${book.slug}.png`;
    console.log(`✓ Composite: ${folderName}/${filename}`);

    return {
      title: book.title,
      slug: book.slug,
      filename,
      path: `/covers/${folderName}/${filename}`
    };
  } catch (error) {
    console.error(`✗ Error for "${book.title}":`, error.message);
    return null;
  }
}

async function main() {
  if (books.length === 0) {
    console.log('No books need covers generated.');
    console.log('All books in books.json already have coverUrl values.');
    return;
  }

  if (!CLOUDFLARE_ACCOUNT_ID?.trim() || !CLOUDFLARE_API_TOKEN?.trim()) {
    throw new Error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to generate covers.');
  }

  console.log('Starting book cover generation (hybrid: background art + programmatic frame & text)...');
  console.log(`Found ${books.length} book(s) needing covers:`);
  books.forEach(book => {
    console.log(`  - ${book.slug}: "${book.title}" by ${book.author}`);
  });
  console.log(`\nSave folder: ${config.coverStyle.folderName}`);
  console.log(`Model: ${model}, cover size: ${size}\n`);

  const results = [];

  for (let i = 0; i < books.length; i++) {
    const result = await generateCover(books[i], i, books.length);
    if (result) results.push(result);

    if (i < books.length - 1) {
      console.log('Waiting 5 seconds before next generation...');
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
  }

  console.log('\n=== GENERATION COMPLETE ===');
  console.log(`Successfully generated: ${results.length}/${books.length} covers`);

  if (results.length === 0) {
    process.exitCode = 1;
  } else {
    console.log('\nGenerated covers:');
    results.forEach(r => {
      console.log(`  - ${r.title}: ${r.path}`);
    });
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

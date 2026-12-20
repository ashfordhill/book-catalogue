import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createCanvas, loadImage } from 'canvas';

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

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 5000;

async function requestBackgroundArtOnce(prompt) {
  const accountId = encodeURIComponent(CLOUDFLARE_ACCOUNT_ID.trim());
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`;
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CLOUDFLARE_API_TOKEN.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prompt }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (error) {
    // Network failures and timeouts can clear up on their own.
    error.retryable = true;
    throw error;
  }

  const data = await response.json().catch(() => null);
  if (!response.ok || data?.success === false) {
    const message = data?.errors?.[0]?.message ?? response.statusText;
    const error = new Error(`Cloudflare Workers AI returned HTTP ${response.status}: ${message}`);
    // Rate limits and server errors are transient. Other 4xx errors (bad token, bad request) are not.
    error.retryable = response.status === 429 || response.status >= 500;
    throw error;
  }

  const image = data?.result?.image;
  if (typeof image !== 'string' || !image) {
    throw new Error('Cloudflare Workers AI returned no image data');
  }

  return Buffer.from(image, 'base64');
}

async function requestBackgroundArt(prompt) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await requestBackgroundArtOnce(prompt);
    } catch (error) {
      if (!error.retryable || attempt === MAX_ATTEMPTS) throw error;

      const delay = RETRY_DELAY_MS * attempt;
      console.warn(`  Attempt ${attempt}/${MAX_ATTEMPTS} failed: ${error.message}`);
      console.warn(`  Retrying in ${delay / 1000} seconds...`);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

async function generateBackgroundArt(book, index, total) {
  const { backgroundStyleString } = config.coverStyle;
  const prompt = `A vertical, edge-to-edge illustration for a book catalogue.

Art direction: ${backgroundStyleString}

Subject cue: ${book.title}. Interpret the subject with visual symbols, atmosphere, shapes, and color.

Draw a flat, face-on illustration that fills the full canvas. Use artwork only. No text, title, author name, letters, numbers, labels, logos, signatures, or watermarks. No border, frame, or book mockup.`;

  console.log(`\n[${index + 1}/${total}] Generating background art: ${book.title}...`);

  return requestBackgroundArt(prompt);
}

async function saveCover(book, backgroundArt) {
  const canvas = createCanvas(COVER_WIDTH, COVER_HEIGHT);
  const ctx = canvas.getContext('2d');
  const image = await loadImage(backgroundArt);
  const scale = Math.max(COVER_WIDTH / image.width, COVER_HEIGHT / image.height);
  const width = image.width * scale;
  const height = image.height * scale;

  ctx.drawImage(image, (COVER_WIDTH - width) / 2, (COVER_HEIGHT - height) / 2, width, height);

  const coversDir = path.join(__dirname, '..', 'public', 'covers', config.coverStyle.folderName);
  fs.mkdirSync(coversDir, { recursive: true });
  fs.writeFileSync(path.join(coversDir, `${book.slug}.png`), canvas.toBuffer('image/png'));
}

async function generateCover(book, index, total) {
  const { folderName } = config.coverStyle;

  try {
    const backgroundArt = await generateBackgroundArt(book, index, total);
    await saveCover(book, backgroundArt);

    const filename = `${book.slug}.png`;
    console.log(`✓ Saved cover: ${folderName}/${filename}`);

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

  console.log('Generating artwork-only book covers...');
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

import { readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, parse, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const DEFAULT_MODEL = 'gemini-nano-banana-3';
const IMAGE_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
};
const IMAGE_EXTENSIONS = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/heic': '.heic',
  'image/heif': '.heif',
};
const MAX_REQUEST_BYTES = 20_000_000;

const HELP = `Generate a game asset using Gemini.

Usage:
  node --env-file-if-exists=.env tools/generate-asset.mjs \\
    --prompt "Your prompt" --image "reference.png" --out "asset.png"

Options:
  --prompt TEXT       Prompt describing the asset
  --prompt-file PATH  Read the prompt from a UTF-8 file instead
  --image PATH        Reference image; repeat for multiple images
  --out PATH          Output image path (existing files are never overwritten)
  --model NAME        Gemini image model (default: ${DEFAULT_MODEL})
  --help              Show this help

Run from the repository root to load its .env. Set GEMINI_API_KEY or
GOOGLE_API_KEY there or in the environment. PNG, JPEG, WebP, HEIC and HEIF
references are supported. The output extension follows the returned image type.`;

function imageType(path) {
  const type = IMAGE_TYPES[extname(path).toLowerCase()];
  if (!type) throw new Error(`Unsupported image extension: ${path}`);
  return type;
}

async function ensureAvailable(path) {
  try {
    await stat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error(`Output already exists: ${path}`);
}

/**
 * Generate and save images. The caller must supply an API key; no environment
 * file is loaded by this function.
 */
export async function generateAsset({
  prompt,
  images = [],
  out,
  model = DEFAULT_MODEL,
  apiKey,
  fetchImpl = fetch,
}) {
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('A non-empty prompt is required.');
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('Set GEMINI_API_KEY or GOOGLE_API_KEY.');
  if (typeof out !== 'string' || !out.trim()) throw new Error('An output path is required.');
  if (!Array.isArray(images)) throw new Error('Images must be an array of file paths.');
  if (typeof model !== 'string' || !model.trim()) throw new Error('A model name is required.');

  imageType(out);
  await stat(dirname(resolve(out)));
  await ensureAvailable(out);

  const input = [{ type: 'text', text: prompt }];
  let encodedSize = Buffer.byteLength(prompt);
  for (const image of images) {
    const mimeType = imageType(image);
    const info = await stat(image);
    if (!info.isFile()) throw new Error(`Not a regular file: ${image}`);
    encodedSize += Math.ceil(info.size / 3) * 4;
    if (encodedSize > MAX_REQUEST_BYTES) {
      throw new Error('Request exceeds the 20 MB inline image limit. Use smaller reference images.');
    }
    const data = await readFile(image);
    input.push({ type: 'image', mime_type: mimeType, data: data.toString('base64') });
  }

  const body = JSON.stringify({ model, input, store: false });
  if (Buffer.byteLength(body) > MAX_REQUEST_BYTES) {
    throw new Error('Request exceeds the 20 MB inline image limit. Use smaller reference images.');
  }

  const response = await fetchImpl('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': apiKey,
      'api-revision': '2026-05-20',
    },
    body,
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Gemini returned a non-JSON response (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    const message = typeof result?.error?.message === 'string'
      ? result.error.message.replaceAll(apiKey, '[redacted]')
      : 'No error details provided.';
    throw new Error(`Gemini request failed (HTTP ${response.status}): ${message}`);
  }
  if (result.status !== 'completed') {
    throw new Error(`Gemini interaction did not complete (status: ${result.status ?? 'unknown'}).`);
  }

  const content = (result.steps ?? [])
    .filter(step => step.type === 'model_output')
    .flatMap(step => step.content ?? []);
  const generated = content.filter(part => part.type === 'image' && typeof part.data === 'string' && part.data);
  if (!generated.length) {
    const explanation = content.filter(part => part.type === 'text').map(part => part.text).join(' ');
    throw new Error(`Gemini returned no image.${explanation ? ` ${explanation}` : ''}`);
  }
  const unsupported = generated.find(image => !IMAGE_EXTENSIONS[image.mime_type]);
  if (unsupported) {
    throw new Error(`Gemini returned an unsupported image type: ${unsupported.mime_type ?? 'unknown'}.`);
  }

  const parsed = parse(out);
  const paths = generated.map((image, index) => {
    const extension = IMAGE_TYPES[parsed.ext.toLowerCase()] === image.mime_type
      ? parsed.ext
      : IMAGE_EXTENSIONS[image.mime_type];
    if (index === 0 && extension === parsed.ext) return out;
    const suffix = index === 0 ? '' : `-${index + 1}`;
    return resolve(parsed.dir || '.', `${parsed.name}${suffix}${extension}`);
  });
  for (const path of paths) await ensureAvailable(path);
  for (let index = 0; index < generated.length; index++) {
    const data = generated[index].data;
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data)) {
      throw new Error('Gemini returned invalid base64 image data.');
    }
  }
  for (let index = 0; index < generated.length; index++) {
    await writeFile(paths[index], Buffer.from(generated[index].data, 'base64'), { flag: 'wx' });
  }
  return paths;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      prompt: { type: 'string' },
      'prompt-file': { type: 'string' },
      image: { type: 'string', multiple: true },
      out: { type: 'string' },
      model: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(HELP);
    return;
  }
  if (positionals.length) throw new Error(`Unexpected arguments: ${positionals.join(' ')}`);
  if (values.prompt !== undefined && values['prompt-file'] !== undefined) {
    throw new Error('Use either --prompt or --prompt-file, not both.');
  }
  const prompt = values['prompt-file'] === undefined
    ? values.prompt
    : await readFile(values['prompt-file'], 'utf8');
  const paths = await generateAsset({
    prompt,
    images: values.image,
    out: values.out,
    model: values.model,
    apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
  });
  for (const path of paths) console.log(`Saved ${path}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
  });
}

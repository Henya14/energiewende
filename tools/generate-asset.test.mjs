import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { generateAsset } from './generate-asset.mjs';

const execFileAsync = promisify(execFile);
const fakeKey = 'test-key-not-real';
const png = Buffer.from('fake image bytes');
const imagePart = { type: 'image', mime_type: 'image/png', data: png.toString('base64') };

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'energiewende-asset-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function response(content, overrides = {}) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ status: 'completed', steps: [{ type: 'model_output', content }] }),
    ...overrides,
  };
}

test('sends the prompt and multiple reference images, and saves all outputs', async t => {
  const dir = await fixture(t);
  const first = join(dir, 'reference.png');
  const second = join(dir, 'concept.jpg');
  const out = join(dir, 'asset.png');
  await writeFile(first, 'first reference');
  await writeFile(second, 'second reference');
  let calls = 0;
  const paths = await generateAsset({
    prompt: 'A wind turbine matching these references',
    images: [first, second],
    out,
    apiKey: fakeKey,
    fetchImpl: async (url, options) => {
      calls++;
      assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
      assert.equal(options.headers['x-goog-api-key'], fakeKey);
      assert.equal(options.headers['api-revision'], '2026-05-20');
      assert.deepEqual(JSON.parse(options.body), {
        model: 'gemini-nano-banana-3',
        store: false,
        input: [
          { type: 'text', text: 'A wind turbine matching these references' },
          { type: 'image', mime_type: 'image/png', data: Buffer.from('first reference').toString('base64') },
          { type: 'image', mime_type: 'image/jpeg', data: Buffer.from('second reference').toString('base64') },
        ],
      });
      return response([{ type: 'text', text: 'Here is the asset.' }, imagePart, imagePart]);
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(paths, [out, join(dir, 'asset-2.png')]);
  assert.deepEqual(await readFile(paths[0]), png);
  assert.deepEqual(await readFile(paths[1]), png);
});

test('supports prompt-only generation and custom model', async t => {
  const dir = await fixture(t);
  const paths = await generateAsset({
    prompt: 'A solar panel',
    out: join(dir, 'solar.png'),
    model: 'another-image-model',
    apiKey: fakeKey,
    fetchImpl: async (_, options) => {
      assert.equal(JSON.parse(options.body).model, 'another-image-model');
      assert.equal(JSON.parse(options.body).input.length, 1);
      return response([imagePart]);
    },
  });
  assert.deepEqual(await readFile(paths[0]), png);
});

test('rejects invalid requests and existing output before contacting Gemini', async t => {
  const dir = await fixture(t);
  const out = join(dir, 'asset.png');
  const fetchImpl = () => assert.fail('API should not be called');
  const base = { prompt: 'asset', out, apiKey: fakeKey, fetchImpl };
  await assert.rejects(generateAsset({ ...base, apiKey: '' }), /GEMINI_API_KEY/);
  await assert.rejects(generateAsset({ ...base, prompt: ' ' }), /prompt/);
  await assert.rejects(generateAsset({ ...base, images: [join(dir, 'file.txt')] }), /Unsupported image/);
  await assert.rejects(generateAsset({ ...base, prompt: 'x'.repeat(20_000_000) }), /20 MB/);
  await writeFile(out, 'keep this');
  await assert.rejects(generateAsset(base), /already exists/);
  assert.equal(await readFile(out, 'utf8'), 'keep this');
});

test('reports API errors and redacts the key', async t => {
  const dir = await fixture(t);
  await assert.rejects(generateAsset({
    prompt: 'asset',
    out: join(dir, 'asset.png'),
    apiKey: fakeKey,
    fetchImpl: async () => response([], {
      ok: false,
      status: 403,
      json: async () => ({ error: { message: `Invalid key ${fakeKey}` } }),
    }),
  }), error => {
    assert.match(error.message, /HTTP 403/);
    assert.match(error.message, /\[redacted\]/);
    assert.doesNotMatch(error.message, /test-key-not-real/);
    return true;
  });
});

test('reports empty, incomplete, malformed, and unsupported responses without saving files', async t => {
  const dir = await fixture(t);
  const out = join(dir, 'asset.png');
  const base = { prompt: 'asset', out, apiKey: fakeKey };
  const cases = [
    [response([{ type: 'text', text: 'Cannot generate this.' }]), /Cannot generate/],
    [response([], { json: async () => ({ status: 'failed' }) }), /did not complete/],
    [response([], { json: async () => { throw new Error('bad json'); } }), /non-JSON/],
    [response([{ ...imagePart, mime_type: 'image/unknown' }]), /unsupported image type/],
    [response([{ ...imagePart, data: 'not base64' }]), /invalid base64/],
  ];
  for (const [result, expected] of cases) {
    await assert.rejects(generateAsset({ ...base, fetchImpl: async () => result }), expected);
    await assert.rejects(readFile(out), { code: 'ENOENT' });
  }
});

test('saves the actual returned format and never overwrites it', async t => {
  const dir = await fixture(t);
  const out = join(dir, 'asset.png');
  const jpeg = join(dir, 'asset.jpg');
  const params = {
    prompt: 'asset',
    out,
    apiKey: fakeKey,
    fetchImpl: async () => response([{ ...imagePart, mime_type: 'image/jpeg' }]),
  };
  assert.deepEqual(await generateAsset(params), [jpeg]);
  assert.deepEqual(await readFile(jpeg), png);
  await assert.rejects(readFile(out), { code: 'ENOENT' });
  await assert.rejects(generateAsset(params), /already exists/);
  assert.deepEqual(await readFile(jpeg), png);
});

test('does not overwrite a later output in a multi-image response', async t => {
  const dir = await fixture(t);
  const out = join(dir, 'asset.png');
  const second = join(dir, 'asset-2.png');
  await writeFile(second, 'keep this');
  await assert.rejects(generateAsset({
    prompt: 'asset', out, apiKey: fakeKey, fetchImpl: async () => response([imagePart, imagePart]),
  }), /already exists/);
  await assert.rejects(readFile(out), { code: 'ENOENT' });
  assert.equal(await readFile(second, 'utf8'), 'keep this');
});

test('CLI provides help and rejects conflicting prompts', async () => {
  const script = resolve('tools/generate-asset.mjs');
  const help = await execFileAsync(process.execPath, [script, '--help']);
  assert.match(help.stdout, /--image PATH/);
  await assert.rejects(
    execFileAsync(process.execPath, [script, '--prompt', 'one', '--prompt-file', 'two']),
    error => {
      assert.match(error.stderr, /either --prompt or --prompt-file/);
      return true;
    },
  );
});

test('CLI loads a test environment file and sends the image and prompt', async t => {
  const dir = await fixture(t);
  const envFile = join(dir, 'test-variables');
  const reference = join(dir, 'reference.png');
  const promptFile = join(dir, 'prompt.txt');
  const out = join(dir, 'result.png');
  await writeFile(envFile, `GEMINI_API_KEY=${fakeKey}\n`);
  await writeFile(reference, 'reference');
  await writeFile(promptFile, 'A game asset');
  const mock = `
    globalThis.fetch = async (url, options) => {
      const request = JSON.parse(options.body);
      if (options.headers['x-goog-api-key'] !== 'test-key-not-real' ||
          request.input[0].text !== 'A game asset' ||
          request.input[1].data !== 'cmVmZXJlbmNl') {
        throw new Error('Unexpected request');
      }
      return {
        ok: true, status: 200,
        json: async () => ({
          status: 'completed',
          steps: [{ type: 'model_output', content: [{
            type: 'image', mime_type: 'image/png', data: 'aW1hZ2U='
          }] }]
        })
      };
    };
  `;
  const mockUrl = `data:text/javascript,${encodeURIComponent(mock)}`;
  const env = { ...process.env };
  delete env.GEMINI_API_KEY;
  delete env.GOOGLE_API_KEY;
  const result = await execFileAsync(process.execPath, [
    `--env-file=${envFile}`, '--import', mockUrl, resolve('tools/generate-asset.mjs'),
    '--prompt-file', promptFile, '--image', reference, '--out', out,
  ], { env });
  assert.match(result.stdout, /Saved/);
  assert.equal(await readFile(out, 'utf8'), 'image');
});

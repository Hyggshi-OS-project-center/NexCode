const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { afterEach, test } = require('node:test');

const { ThinkTagParser, extractThinkBlocks } = require('../dist/main/ai/streaming.js');
const { generateAiImage } = require('../dist/main/ai/imageGen.js');
const { AgentRunState, executeAgentTool } = require('../dist/main/ai/agentTools.js');
const { DEFAULT_SETTINGS } = require('../dist/shared/types.js');

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('ThinkTagParser splits <think> reasoning from text even across chunk boundaries', () => {
  const textChunks = [];
  const reasoningChunks = [];
  const parser = new ThinkTagParser(
    (t) => textChunks.push(t),
    (r) => reasoningChunks.push(r),
  );

  parser.push('Hello ');
  parser.push('<thi');
  parser.push('nk>step 1\n');
  parser.push('step 2</thi');
  parser.push('nk>World!');
  parser.flush();

  assert.equal(reasoningChunks.join(''), 'step 1\nstep 2');
  assert.equal(textChunks.join(''), 'Hello World!');
});

test('extractThinkBlocks extracts inline think blocks cleanly', () => {
  const res = extractThinkBlocks('<think>First thought</think>\nFinal answer');
  assert.equal(res.reasoning, 'First thought');
  assert.equal(res.text, 'Final answer');
});

test('generateAiImage supports Pollinations free image generation without API key', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexcode-pollinations-test-'));
  const fakeJpg = Buffer.from('fake-jpg-bytes');
  let requestedUrl = '';

  globalThis.fetch = async (url) => {
    requestedUrl = String(url);
    return new Response(fakeJpg, { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
  };

  const res = await generateAiImage({
    prompt: 'a cute cyber cat',
    aspectRatio: '16:9',
    workspacePath: tmpDir,
    settings: {
      ...DEFAULT_SETTINGS,
      geminiApiKey: '',
      openRouterApiKey: '',
      compatibleAiProviders: { ...DEFAULT_SETTINGS.compatibleAiProviders, openai: { apiKey: '', baseUrl: '', model: '' } },
      imageProvider: 'pollinations',
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.provider, 'pollinations');
  assert.match(requestedUrl, /^https:\/\/image\.pollinations\.ai\/prompt\//);
  assert.match(requestedUrl, /width=1280&height=720/);
  const saved = await fs.readFile(res.filePath);
  assert.equal(saved.toString(), 'fake-jpg-bytes');

  await fs.rm(tmpDir, { recursive: true, force: true });
});

test('generateAiImage returns clear error when keyed provider is selected without API key', async () => {
  const res = await generateAiImage({
    prompt: 'a blue robot',
    workspacePath: null,
    settings: { ...DEFAULT_SETTINGS, geminiApiKey: '', openRouterApiKey: '', compatibleAiProviders: {}, imageProvider: 'gemini' },
  });
  assert.equal(res.ok, false);
  assert.match(res.error, /No API key configured for the selected image provider/);
});

test('generateAiImage + executeAgentTool save generated image and record action', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexcode-img-test-'));
  const fakePngBase64 = Buffer.from('fake-png-bytes').toString('base64');

  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [{ inlineData: { mimeType: 'image/png', data: fakePngBase64 } }],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );

  const settings = { ...DEFAULT_SETTINGS, geminiApiKey: 'test-key' };
  const state = new AgentRunState(tmpDir, undefined, settings);
  const out = await executeAgentTool(
    'generate_image',
    { prompt: 'minimalist geometric logo', outputPath: 'assets/logo.png' },
    state,
  );

  assert.equal(out.error, undefined);
  assert.match(String(out.result), /Image generated via gemini/);
  assert.equal(state.actions.length, 1);
  assert.equal(state.actions[0].type, 'generate_image');
  assert.ok(state.actions[0].imageDataUrl.startsWith('data:image/png;base64,'));

  const saved = await fs.readFile(path.join(tmpDir, 'assets', 'logo.png'));
  assert.equal(saved.toString(), 'fake-png-bytes');

  await fs.rm(tmpDir, { recursive: true, force: true });
});

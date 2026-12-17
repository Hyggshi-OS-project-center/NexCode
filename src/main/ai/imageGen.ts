/**
 * AI Image Generation service for the AI Agent (`generate_image` tool).
 *
 * Supports Gemini native image generation, OpenAI Images API, and OpenRouter
 * image-capable models using the user's configured API keys in AppSettings.
 */
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import type { AppSettings } from '../../shared/types';

export interface GenerateImageOptions {
  prompt: string;
  aspectRatio?: string;
  outputPath?: string;
  workspacePath: string | null;
  settings: AppSettings;
}

export interface GenerateImageResult {
  ok: boolean;
  filePath?: string;
  mimeType?: string;
  dataUrl?: string;
  provider?: string;
  error?: string;
}

const IMAGE_TIMEOUT_MS = 45_000;

function slugifyPrompt(prompt: string): string {
  const slug = prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return slug || 'image';
}

function extFromMime(mimeType: string): string {
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return '.jpg';
  if (mimeType.includes('webp')) return '.webp';
  return '.png';
}

async function saveGeneratedImage(
  base64Data: string,
  mimeType: string,
  prompt: string,
  outputPath: string | undefined,
  workspacePath: string | null,
): Promise<string> {
  const ext = extFromMime(mimeType);
  let targetPath: string;
  if (outputPath && outputPath.trim()) {
    const trimmed = outputPath.trim();
    if (path.isAbsolute(trimmed)) {
      targetPath = path.normalize(trimmed);
    } else {
      const base = workspacePath ?? path.join(os.tmpdir(), 'nexcode-generated-images');
      targetPath = path.resolve(base, trimmed);
    }
    if (!path.extname(targetPath)) targetPath += ext;
  } else {
    const dir = workspacePath
      ? path.join(workspacePath, '.nexcode', 'generated-images')
      : path.join(os.tmpdir(), 'nexcode-generated-images');
    targetPath = path.join(dir, `${slugifyPrompt(prompt)}-${Date.now()}${ext}`);
  }

  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, Buffer.from(base64Data, 'base64'));
  return targetPath;
}

async function tryGeminiImageGen(
  apiKey: string,
  prompt: string,
  aspectRatio?: string,
): Promise<{ base64: string; mimeType: string } | { error: string }> {
  const models = ['gemini-2.5-flash-image', 'gemini-2.0-flash-preview-image-generation', 'gemini-2.0-flash-exp-image-generation'];
  const fullPrompt = aspectRatio ? `${prompt} (aspect ratio ${aspectRatio})` : prompt;
  let lastError = 'Gemini image generation failed.';

  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: fullPrompt }] }],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
        }),
        signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        lastError = `Gemini (${model}) HTTP ${res.status}: ${errText.slice(0, 200)}`;
        if (res.status === 404 || res.status === 400) continue;
        return { error: lastError };
      }
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }>;
          };
        }>;
      };
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (part.inlineData?.data) {
          return {
            base64: part.inlineData.data,
            mimeType: part.inlineData.mimeType || 'image/png',
          };
        }
      }
      lastError = `Gemini (${model}) returned no image data.`;
    } catch (err) {
      lastError = `Gemini (${model}) error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  return { error: lastError };
}

function mapAspectToOpenAiSize(aspectRatio?: string): string {
  switch (aspectRatio) {
    case '16:9':
    case '4:3':
    case '3:2':
    case '21:9':
      return '1536x1024';
    case '9:16':
    case '3:4':
    case '2:3':
      return '1024x1536';
    default:
      return '1024x1024';
  }
}

async function tryOpenAiImageGen(
  apiKey: string,
  prompt: string,
  aspectRatio?: string,
): Promise<{ base64: string; mimeType: string } | { error: string }> {
  const size = mapAspectToOpenAiSize(aspectRatio);
  try {
    const res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-image-1',
        prompt,
        n: 1,
        size,
      }),
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { error: `OpenAI Images HTTP ${res.status}: ${errText.slice(0, 200)}` };
    }
    const data = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
    const first = data.data?.[0];
    if (first?.b64_json) {
      return { base64: first.b64_json, mimeType: 'image/png' };
    }
    if (first?.url) {
      const imgRes = await fetch(first.url, { signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS) });
      const buf = Buffer.from(await imgRes.arrayBuffer());
      return { base64: buf.toString('base64'), mimeType: imgRes.headers.get('content-type') || 'image/png' };
    }
    return { error: 'OpenAI Images returned no image data.' };
  } catch (err) {
    return { error: `OpenAI Images error: ${err instanceof Error ? err.message : String(err)}` };
  }
}

async function tryOpenRouterImageGen(
  apiKey: string,
  prompt: string,
): Promise<{ base64: string; mimeType: string } | { error: string }> {
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash-image-preview',
        messages: [{ role: 'user', content: prompt }],
        modalities: ['image', 'text'],
      }),
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { error: `OpenRouter Image HTTP ${res.status}: ${errText.slice(0, 200)}` };
    }
    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          images?: Array<{ image_url?: { url?: string } }>;
        };
      }>;
    };
    const dataUrl = data.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    if (dataUrl) {
      const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
      if (match) {
        return { mimeType: match[1], base64: match[2] };
      }
    }
    return { error: 'OpenRouter returned no image data.' };
  } catch (err) {
    return { error: `OpenRouter Image error: ${err instanceof Error ? err.message : String(err)}` };
  }
}

function mapAspectToPollinationsSize(aspectRatio?: string): { width: number; height: number } {
  switch (aspectRatio) {
    case '16:9':
      return { width: 1280, height: 720 };
    case '9:16':
      return { width: 720, height: 1280 };
    case '4:3':
      return { width: 1152, height: 864 };
    case '3:4':
      return { width: 864, height: 1152 };
    case '3:2':
      return { width: 1200, height: 800 };
    case '2:3':
      return { width: 800, height: 1200 };
    case '21:9':
      return { width: 1344, height: 576 };
    default:
      return { width: 1024, height: 1024 };
  }
}

async function tryPollinationsImageGen(
  prompt: string,
  aspectRatio?: string,
  apiKey?: string,
): Promise<{ base64: string; mimeType: string } | { error: string }> {
  const { width, height } = mapAspectToPollinationsSize(aspectRatio);
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${width}&height=${height}&nologo=true&model=flux`;
  try {
    const headers: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { error: `Pollinations Image HTTP ${res.status}: ${errText.slice(0, 200)}` };
    }
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) {
      return { error: `Pollinations returned non-image content (${contentType}).` };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { base64: buf.toString('base64'), mimeType: contentType.split(';')[0] || 'image/jpeg' };
  } catch (err) {
    return { error: `Pollinations Image error: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function generateAiImage(options: GenerateImageOptions): Promise<GenerateImageResult> {
  const prompt = options.prompt.trim();
  if (!prompt) return { ok: false, error: 'Image prompt cannot be empty.' };

  const { settings } = options;
  const effectiveAspectRatio = options.aspectRatio?.trim() || settings.imageAspectRatio || '1:1';
  const geminiKey = settings.geminiApiKey?.trim();
  const openaiKey = settings.compatibleAiProviders?.openai?.apiKey?.trim();
  const openRouterKey = settings.openRouterApiKey?.trim();
  const pollinationsKey = settings.compatibleAiProviders?.pollinations?.apiKey?.trim();
  const preferred = settings.imageProvider ?? 'auto';

  const attempts: Array<{ name: string; run: () => Promise<{ base64: string; mimeType: string } | { error: string }> }> = [];
  const pushPollinations = () => {
    if (!attempts.some((a) => a.name === 'pollinations')) {
      attempts.push({ name: 'pollinations', run: () => tryPollinationsImageGen(prompt, effectiveAspectRatio, pollinationsKey) });
    }
  };
  const pushGemini = () => {
    if (geminiKey && !attempts.some((a) => a.name === 'gemini')) {
      attempts.push({ name: 'gemini', run: () => tryGeminiImageGen(geminiKey, prompt, effectiveAspectRatio) });
    }
  };
  const pushOpenAi = () => {
    if (openaiKey && !attempts.some((a) => a.name === 'openai')) {
      attempts.push({ name: 'openai', run: () => tryOpenAiImageGen(openaiKey, prompt, effectiveAspectRatio) });
    }
  };
  const pushOpenRouter = () => {
    if (openRouterKey && !attempts.some((a) => a.name === 'openrouter')) {
      attempts.push({ name: 'openrouter', run: () => tryOpenRouterImageGen(openRouterKey, prompt) });
    }
  };

  if (preferred === 'pollinations') {
    pushPollinations();
  } else if (preferred === 'gemini') {
    pushGemini();
  } else if (preferred === 'openai') {
    pushOpenAi();
  } else if (preferred === 'openrouter') {
    pushOpenRouter();
  } else {
    if (settings.aiProvider === 'pollinations') pushPollinations();
    if (settings.aiProvider === 'openai') pushOpenAi();
    if (settings.aiProvider === 'openrouter') pushOpenRouter();
    pushGemini();
    pushOpenAi();
    pushOpenRouter();
    pushPollinations();
  }

  if (attempts.length === 0) {
    return {
      ok: false,
      error:
        `No API key configured for the selected image provider (${preferred}). Add a key in Settings or switch Image Provider to Auto / Pollinations.`,
    };
  }

  const errors: string[] = [];
  for (const attempt of attempts) {
    const outcome = await attempt.run();
    if ('base64' in outcome) {
      const filePath = await saveGeneratedImage(
        outcome.base64,
        outcome.mimeType,
        prompt,
        options.outputPath,
        options.workspacePath,
      );
      return {
        ok: true,
        filePath,
        mimeType: outcome.mimeType,
        dataUrl: `data:${outcome.mimeType};base64,${outcome.base64}`,
        provider: attempt.name,
      };
    }
    errors.push(outcome.error);
  }

  return { ok: false, error: errors.join(' | ') };
}

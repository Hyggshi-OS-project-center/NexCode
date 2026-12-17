/**
 * Client-side image processing for Vision AI attachments.
 *
 * Resizes oversized screenshots/photos and compresses heavy payloads before
 * base64-encoding them into chat messages, preserving crisp detail for UI/code
 * while avoiding API payload limits.
 */
import type { AiChatAttachment } from '../../shared/types';

const MAX_DIMENSION = 1600;
const COMPRESS_THRESHOLD_BYTES = 900 * 1024;

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image'));
    reader.readAsDataURL(blob);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = src;
  });
}

function estimateBase64Bytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return dataUrl.length;
  const b64 = dataUrl.slice(comma + 1);
  return Math.floor((b64.length * 3) / 4);
}

export function formatImageSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function processImageForAi(file: Blob, name = 'image.png'): Promise<AiChatAttachment> {
  const rawDataUrl = await readBlobAsDataUrl(file);
  const rawMime = file.type || 'image/png';

  // Keep animated GIFs and SVGs untouched.
  if (rawMime === 'image/gif' || rawMime === 'image/svg+xml') {
    return {
      name,
      kind: 'image',
      mimeType: rawMime,
      dataUrl: rawDataUrl,
      sizeBytes: file.size || estimateBase64Bytes(rawDataUrl),
    };
  }

  let img: HTMLImageElement;
  try {
    img = await loadImage(rawDataUrl);
  } catch {
    return {
      name,
      kind: 'image',
      mimeType: rawMime,
      dataUrl: rawDataUrl,
      sizeBytes: file.size || estimateBase64Bytes(rawDataUrl),
    };
  }

  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  const needsResize = origW > MAX_DIMENSION || origH > MAX_DIMENSION;
  const needsCompress = file.size > COMPRESS_THRESHOLD_BYTES;

  if (!needsResize && !needsCompress) {
    return {
      name,
      kind: 'image',
      mimeType: rawMime,
      dataUrl: rawDataUrl,
      width: origW,
      height: origH,
      sizeBytes: file.size || estimateBase64Bytes(rawDataUrl),
    };
  }

  const scale = needsResize ? Math.min(MAX_DIMENSION / origW, MAX_DIMENSION / origH) : 1;
  const targetW = Math.max(1, Math.round(origW * scale));
  const targetH = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      name,
      kind: 'image',
      mimeType: rawMime,
      dataUrl: rawDataUrl,
      width: origW,
      height: origH,
      sizeBytes: file.size || estimateBase64Bytes(rawDataUrl),
    };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const outputMime = rawMime === 'image/png' ? 'image/webp' : 'image/jpeg';
  let processedUrl = canvas.toDataURL(outputMime, 0.86);
  if (!processedUrl.startsWith(`data:${outputMime}`)) {
    processedUrl = canvas.toDataURL('image/jpeg', 0.86);
  }

  const finalMime = processedUrl.slice(5, processedUrl.indexOf(';')) || outputMime;
  return {
    name,
    kind: 'image',
    mimeType: finalMime,
    dataUrl: processedUrl,
    width: targetW,
    height: targetH,
    sizeBytes: estimateBase64Bytes(processedUrl),
  };
}

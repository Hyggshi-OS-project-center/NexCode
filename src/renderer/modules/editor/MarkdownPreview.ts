/**
 * Markdown Preview panel — renders .md content in a full-width view.
 * Like VS Code: Preview replaces the editor area completely.
 * Uses a minimal built-in renderer (no external dependencies for core MD;
 * mermaid.js loaded lazily from CDN for ```mermaid blocks).
 *
 * Image enhancements (VS Code–style):
 *  - Ctrl + Scroll  → zoom in / out
 *  - Click          → open full image in new tab
 *  - Double-click   → reset zoom
 *  - Drag           → pan when zoom > 100 %
 *  - GIF / WebP / SVG supported natively (browser renders them)
 *
 * Mermaid:
 *  - ```mermaid fenced blocks are rendered as diagrams via mermaid.js@10 (CDN, lazy)
 *  - dark theme by default; falls back to error <pre> if load/parse fails
 *
 * Raw HTML blocks (GitHub-README style):
 *  - Block-level HTML (<div>, <p>, <table>, <h1>-<h6>, <center>, <section>,
 *    <details>, <summary>, <blockquote>, <ul>, <ol>, <picture>, <a>, <span>,
 *    <img>, <br>) starting at the beginning of a line is passed through as
 *    trusted local HTML instead of being escaped, so things like
 *    `<div align="center"><img ...></div>` and badge rows
 *    `[![label](badge-url)](link-url)` render exactly like on GitHub.
 *  - Markdown image/link syntax found *inside* an HTML block is still
 *    converted to <img>/<a> tags before the block is emitted.
 */

import { bytesToDataUrl, getImageMimeType } from '../../../shared/vsix';

export class MarkdownPreview {
  private container: HTMLElement;
  private editorSplitRoot: HTMLElement | null;
  private panel: HTMLElement;
  private bodyEl: HTMLElement;
  private titleEl: HTMLElement;
  private visible = false;
  private baseFilePath: string | null = null;
  private renderGeneration = 0;
  private onHideCallback?: () => void;

  /** document-level mouse listeners attached per image; cleared on each update() */
  private imageCleanups: Array<() => void> = [];

  /** Cached promise so mermaid.js is only fetched once */
  private mermaidLoader: Promise<MermaidInstance> | null = null;

  constructor(containerId: string) {
    this.container = document.getElementById(containerId)!;
    this.editorSplitRoot = document.getElementById('editor-split-root');
    const { panel, bodyEl, titleEl } = this.createPanel();
    this.panel = panel;
    this.bodyEl = bodyEl;
    this.titleEl = titleEl;
  }

  // ---------------------------------------------------------------------------
  // Panel construction
  // ---------------------------------------------------------------------------

  private createPanel(): { panel: HTMLElement; bodyEl: HTMLElement; titleEl: HTMLElement } {
    const panel = document.createElement('div');
    panel.id = 'md-preview-panel';
    panel.className = 'md-preview-panel hidden';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Markdown Preview');
    panel.innerHTML = `
      <div class="md-preview-header">
        <div class="md-preview-header-left">
          <svg class="md-preview-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M6.5 13.5h-4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1V7"/>
            <path d="M4 5.5h6M4 8h2.5M4 10.5h2"/>
            <circle cx="10.75" cy="10.75" r="2.75"/>
            <path d="M12.8 12.8l2 2"/>
          </svg>
          <span class="md-preview-title" id="md-preview-filename">PREVIEW</span>
        </div>
        <div class="md-preview-header-right">
          <button class="icon-btn icon-btn-labeled" id="btn-md-open-source" title="Open source file" aria-label="Open source">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style="margin-right:4px">
              <path fill="currentColor" d="M9.5 1h4a.5.5 0 0 1 .5.5v4a.5.5 0 0 1-1 0V2.707L8.354 7.354a.5.5 0 1 1-.708-.708L12.293 2H9.5a.5.5 0 0 1 0-1z"/>
              <path fill="currentColor" d="M2 3.5A1.5 1.5 0 0 1 3.5 2H6a.5.5 0 0 1 0 1H3.5a.5.5 0 0 0-.5.5v9a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5V10a.5.5 0 0 1 1 0v2.5A1.5 1.5 0 0 1 12.5 14h-9A1.5 1.5 0 0 1 2 12.5v-9z"/>
            </svg>Open Source
          </button>
          <button class="icon-btn" id="btn-md-preview-close" title="Close preview" aria-label="Close preview">x</button>
        </div>
      </div>
      <div class="md-preview-body" id="md-preview-body"></div>
    `;
    this.container.appendChild(panel);

    const bodyEl = panel.querySelector('#md-preview-body') as HTMLElement;
    const titleEl = panel.querySelector('#md-preview-filename') as HTMLElement;

    panel.querySelector('#btn-md-preview-close')?.addEventListener('click', () => {
      this.hide();
      this.onHideCallback?.();
    });
    panel.querySelector('#btn-md-open-source')?.addEventListener('click', () => {
      this.hide();
      this.onHideCallback?.();
    });

    return { panel, bodyEl, titleEl };
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Set callback to invoke when the user closes / leaves the preview. */
  onHide(cb: () => void): void {
    this.onHideCallback = cb;
  }

  /** Set the backing file path so relative images resolve against its folder. */
  setBaseFile(filePath: string | null): void {
    this.baseFilePath = filePath;
  }

  /** Render markdown text into the preview panel. */
  update(markdown: string, filePath?: string | null): void {
    if (filePath !== undefined) {
      this.baseFilePath = filePath;
    }
    const generation = ++this.renderGeneration;

    // Remove document-level listeners from previous render to avoid leaks
    this.imageCleanups.forEach(fn => fn());
    this.imageCleanups = [];

    this.bodyEl.innerHTML = renderMarkdown(markdown);
    this.initImages(generation);
    void this.renderMermaid();
  }

  /** Set the filename shown in the header. */
  setTitle(filename: string): void {
    this.titleEl.textContent = `Preview ${filename}`;
  }

  show(markdown?: string, filename?: string, filePath?: string | null): void {
    this.panel.classList.remove('hidden');
    this.visible = true;

    // Hide the Monaco editor split root — preview is full-width
    if (this.editorSplitRoot) this.editorSplitRoot.classList.add('hidden');
    this.container.classList.add('md-preview-active');

    if (filePath !== undefined) this.baseFilePath = filePath;
    if (filename) this.setTitle(filename);
    if (markdown !== undefined) this.update(markdown);
    // Scroll back to top on new file
    this.bodyEl.scrollTop = 0;

    // Sync the toolbar button state
    document.getElementById('btn-md-preview')?.classList.add('active');
  }

  hide(): void {
    this.panel.classList.add('hidden');
    this.visible = false;

    // Restore the Monaco editor split root
    if (this.editorSplitRoot) this.editorSplitRoot.classList.remove('hidden');
    this.container.classList.remove('md-preview-active');
    document.getElementById('btn-md-preview')?.classList.remove('active');
  }

  toggle(markdown?: string, filename?: string, filePath?: string | null): void {
    if (this.visible) this.hide();
    else this.show(markdown, filename, filePath);
  }

  isVisible(): boolean {
    return this.visible;
  }

  // ---------------------------------------------------------------------------
  // Image interactivity — zoom / pan / click-to-open
  // ---------------------------------------------------------------------------

  private initImages(generation: number): void {
    const imgs = this.bodyEl.querySelectorAll<HTMLImageElement>('img.md-img, .md-preview-body img');

    imgs.forEach(img => {
      // Don't double-wrap images that already sit inside a raw HTML block
      // (e.g. <div align="center"><img></div>) — only auto-wrap bare <img>
      // tags that came from markdown image syntax (class="md-img") or have
      // no special layout container yet.
      if (!img.parentElement?.classList.contains('md-img-container')) {
        const wrapper = document.createElement('span');
        wrapper.className = 'md-img-container';
        img.parentNode!.insertBefore(wrapper, img);
        wrapper.appendChild(img);
      }

      const container = img.parentElement as HTMLElement;
      const localSrc = img.getAttribute('data-md-local-src');

      const showBrokenFallback = (retryFn: () => void) => {
        if (container.classList.contains('md-img-error')) return;
        container.classList.add('md-img-error');

        const alt = img.alt || (localSrc ?? img.src).split('/').pop() || 'image';
        const fallback = document.createElement('span');
        fallback.className = 'md-img-fallback';
        fallback.innerHTML =
          `<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" style="flex-shrink:0">` +
          `<path d="M2 2a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H2zm.5 1h11a1.5 1.5 0 0 1 1.5 1.5V10L10.5 6.5l-3 3-2-2L2 10V4.5A1.5 1.5 0 0 1 2.5 3zm3 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/>` +
          `</svg>` +
          `<span class="md-img-fallback-alt">${escapeHtml(alt)}</span>` +
          `<button class="md-img-fallback-retry" title="Retry loading image">↺</button>`;

        fallback.querySelector('.md-img-fallback-retry')?.addEventListener('click', (e) => {
          e.stopPropagation();
          container.classList.remove('md-img-error');
          fallback.remove();
          img.style.display = '';
          retryFn();
        });

        img.style.display = 'none';
        container.appendChild(fallback);
      };

      const loadLocalImage = async () => {
        if (!localSrc) return;
        const resolved = resolveLocalMarkdownPath(this.baseFilePath, localSrc);
        if (!resolved || !window.electronAPI?.readFileBinary) {
          showBrokenFallback(() => void loadLocalImage());
          return;
        }
        try {
          const bytes = await window.electronAPI.readFileBinary(resolved);
          if (generation !== this.renderGeneration) return;
          const mime = getImageMimeType(resolved) ?? 'application/octet-stream';
          img.removeAttribute('crossorigin');
          img.src = bytesToDataUrl(bytes, mime);
        } catch {
          if (generation !== this.renderGeneration) return;
          showBrokenFallback(() => void loadLocalImage());
        }
      };

      // ── Broken-image fallback ────────────────────────────────────────────
      // If the image fails to load (CORS, CSP, network), replace it with a
      // styled chip that shows the alt text and a retry button.
      img.addEventListener('error', () => {
        if (localSrc && !img.getAttribute('src')) return;
        const currentSrc = img.src;
        showBrokenFallback(() => {
          if (localSrc) {
            void loadLocalImage();
          } else {
            img.src = currentSrc.includes('?') ? `${currentSrc}&_t=${Date.now()}` : `${currentSrc}?_t=${Date.now()}`;
          }
        });
      }, { once: false });

      if (localSrc) {
        void loadLocalImage();
      }

      // Per-image state
      let scale = 1;
      let tx = 0, ty = 0;
      let dragging = false;
      let startX = 0, startY = 0;
      let startTx = 0, startTy = 0;
      let didDrag = false;         // distinguishes click vs drag

      const applyTransform = () => {
        img.style.transform = `scale(${scale}) translate(${tx}px, ${ty}px)`;
        img.style.transformOrigin = 'center center';

        if (scale > 1) {
          container.style.cursor = dragging ? 'grabbing' : 'grab';
          container.setAttribute('data-zoomed', 'true');
        } else {
          container.style.cursor = 'zoom-in';
          container.removeAttribute('data-zoomed');
        }
      };

      // ── Ctrl + Wheel → zoom ─────────────────────────────────────────────
      container.addEventListener('wheel', (e: WheelEvent) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        e.stopPropagation();

        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        scale = Math.min(Math.max(scale * factor, 0.25), 16);

        // Snap back to 1× when close enough, and reset pan
        if (scale < 1.04) { scale = 1; tx = 0; ty = 0; }

        applyTransform();
      }, { passive: false });

      // ── Double-click → reset zoom ────────────────────────────────────────
      container.addEventListener('dblclick', () => {
        scale = 1; tx = 0; ty = 0;
        applyTransform();
      });

      // ── Click → open in new tab (only when no drag happened) ─────────────
      img.addEventListener('click', () => {
        if (didDrag) { didDrag = false; return; }
        window.open(img.src, '_blank', 'noopener noreferrer');
      });

      // ── Mousedown → start pan ────────────────────────────────────────────
      container.addEventListener('mousedown', (e: MouseEvent) => {
        if (scale <= 1) return;     // pan only when zoomed in
        dragging = true;
        didDrag = false;
        startX = e.clientX;
        startY = e.clientY;
        startTx = tx;
        startTy = ty;
        container.style.cursor = 'grabbing';
        e.preventDefault();         // prevent text selection while dragging
      });

      // document-level handlers so fast mouse moves don't escape the element
      const onMouseMove = (e: MouseEvent) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) didDrag = true;
        tx = startTx + dx / scale;
        ty = startTy + dy / scale;
        applyTransform();
      };

      const onMouseUp = () => {
        if (!dragging) return;
        dragging = false;
        applyTransform();
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);

      // Store cleanup so update() can remove them before replacing innerHTML
      this.imageCleanups.push(() => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
      });

      applyTransform();
    });
  }

  // ---------------------------------------------------------------------------
  // Mermaid rendering — lazy-loads mermaid.js@10 from CDN
  // ---------------------------------------------------------------------------

  private loadMermaid(): Promise<MermaidInstance> {
    if (this.mermaidLoader) return this.mermaidLoader;

    this.mermaidLoader = new Promise<MermaidInstance>((resolve, reject) => {
      // Already loaded (e.g. another instance or hot-reload)
      if ((window as unknown as Record<string, unknown>).mermaid) {
        resolve((window as unknown as Record<string, unknown>).mermaid as MermaidInstance);
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js';
      script.onload = () => {
        const m = (window as unknown as Record<string, unknown>).mermaid as MermaidInstance;
        m.initialize({ startOnLoad: false, theme: 'dark', securityLevel: 'loose' });
        resolve(m);
      };
      script.onerror = () => {
        this.mermaidLoader = null;   // allow retry on next call
        reject(new Error('Failed to load mermaid.js from CDN'));
      };
      document.head.appendChild(script);
    });

    return this.mermaidLoader;
  }

  private async renderMermaid(): Promise<void> {
    const blocks = this.bodyEl.querySelectorAll<HTMLElement>('.mermaid-block');
    if (!blocks.length) return;

    let mermaid: MermaidInstance;
    try {
      mermaid = await this.loadMermaid();
    } catch {
      blocks.forEach(el => {
        el.innerHTML = `<pre class="mermaid-error">⚠ Could not load mermaid.js — check your network connection.</pre>`;
      });
      return;
    }

    for (let i = 0; i < blocks.length; i++) {
      const el = blocks[i];
      const encoded = el.getAttribute('data-graph') ?? '';

      try {
        // Encoded as btoa(encodeURIComponent(source)) to handle Unicode safely
        const source = decodeURIComponent(atob(encoded));
        const id = `mermaid-svg-${Date.now()}-${i}`;
        const { svg } = await mermaid.render(id, source);
        el.innerHTML = svg;
        el.classList.add('mermaid-rendered');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        el.innerHTML = `<pre class="mermaid-error">⚠ Mermaid parse error: ${escapeHtml(msg)}</pre>`;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Minimal Mermaid type shim (avoids requiring @types/mermaid as a dep)
// ---------------------------------------------------------------------------

interface MermaidInstance {
  initialize(config: Record<string, unknown>): void;
  render(id: string, definition: string): Promise<{ svg: string }>;
}

// ---------------------------------------------------------------------------
// Lightweight built-in Markdown → HTML renderer
// ---------------------------------------------------------------------------

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Block-level tags we recognize when they open a line. Used to detect the
 * start of a "raw HTML block" (GitHub-flavored markdown behavior).
 */
const HTML_BLOCK_TAGS = new Set([
  'div', 'p', 'table', 'thead', 'tbody', 'tr', 'td', 'th',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'center', 'section', 'article', 'details', 'summary',
  'blockquote', 'ul', 'ol', 'li', 'figure', 'figcaption',
  'picture', 'span', 'a', 'img', 'br', 'hr', 'kbd', 'sub', 'sup',
]);

const VOID_TAGS = new Set(['img', 'br', 'hr']);

function isLocalImageSrc(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (/^(https?:|data:|blob:|mailto:|#)/i.test(trimmed)) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return false;
  return true;
}

function resolveLocalMarkdownPath(baseFilePath: string | null, rawSrc: string): string | null {
  if (!baseFilePath || baseFilePath.startsWith('untitled:')) return null;
  let cleaned = rawSrc.trim().split(/[?#]/)[0] ?? '';
  if (!cleaned) return null;
  try {
    cleaned = decodeURIComponent(cleaned);
  } catch {
    /* keep raw string if percent-encoding is malformed */
  }
  const normalizedBase = baseFilePath.replace(/\\/g, '/');
  const lastSlash = normalizedBase.lastIndexOf('/');
  const baseDir = lastSlash >= 0 ? normalizedBase.slice(0, lastSlash) : '';

  const isWinAbs = /^[a-zA-Z]:\//.test(cleaned.replace(/\\/g, '/'));
  const rel = cleaned.replace(/\\/g, '/');
  if (isWinAbs || rel.startsWith('/')) {
    return rel;
  }

  const baseParts = baseDir.split('/').filter((seg, idx) => seg !== '' || idx === 0);
  const relParts = rel.split('/');
  const combined = [...baseParts];
  for (const seg of relParts) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (combined.length > 1 || (combined.length === 1 && combined[0] !== '')) {
        combined.pop();
      }
    } else {
      combined.push(seg);
    }
  }
  const joined = combined.join('/');
  return normalizedBase.startsWith('/') && !joined.startsWith('/') ? `/${joined}` : joined;
}

function buildImgTag(rawUrl: string, alt: string, title: string | undefined, escapeFn: (s: string) => string): string {
  const titleAttr = title ? ` title="${escapeFn(title)}"` : '';
  if (isLocalImageSrc(rawUrl)) {
    return `<img data-md-local-src="${escapeFn(rawUrl)}" alt="${escapeFn(alt)}"${titleAttr} class="md-img" />`;
  }
  return (
    `<img src="${escapeFn(rawUrl.replace(/ /g, '%20'))}" alt="${escapeFn(alt)}"${titleAttr}` +
    ` class="md-img" referrerpolicy="no-referrer" crossorigin="anonymous" />`
  );
}

/**
 * Converts markdown image/link syntax that appears *inside* a raw HTML block
 * into HTML, without escaping the surrounding HTML itself. This lets things
 * like `[![label](badge.svg)](https://...)` badge rows work inside
 * `<div align="center">...</div>` exactly as on GitHub.
 */
function renderMarkdownInsideHtml(html: string): string {
  // Linked images: [![alt](imgUrl "title")](linkUrl)
  let result = html.replace(
    /\[!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)\]\(([^)]+)\)/g,
    (_m, alt: string, imgUrl: string, title: string | undefined, linkUrl: string) => {
      const img = buildImgTag(imgUrl, alt, title, escapeAttr);
      return `<a href="${escapeAttr(sanitizeUrl(linkUrl))}" target="_blank" rel="noopener">${img}</a>`;
    }
  );

  // Standalone images: ![alt](imgUrl "title")
  result = result.replace(
    /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g,
    (_m, alt: string, url: string, title: string | undefined) =>
      buildImgTag(url, alt, title, escapeAttr)
  );

  // Raw HTML <img src="./local.png" ...> — defer local images so they don't 404
  result = result.replace(
    /(<img\b[^>]*?)\bsrc=(["'])([^"']+)\2/gi,
    (fullMatch, beforeSrc: string, quote: string, rawSrc: string) => {
      if (!isLocalImageSrc(rawSrc)) return fullMatch;
      return `${beforeSrc}data-md-local-src=${quote}${rawSrc}${quote}`;
    }
  );

  // Plain links: [text](url)  (only outside already-built <a> tags above)
  result = result.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (_m, label: string, url: string) =>
      `<a href="${escapeAttr(sanitizeUrl(url))}" target="_blank" rel="noopener">${label}</a>`
  );

  // Bold / italic inside HTML text nodes (best-effort; HTML tags are left as-is)
  result = result
    .replace(/\*{2}([^*<>]+?)\*{2}/g, '<strong>$1</strong>')
    .replace(/\*([^*<>]+?)\*/g, '<em>$1</em>');

  return result;
}

function escapeAttr(text: string): string {
  return text.replace(/"/g, '&quot;');
}

/**
 * SECURITY: Whitelist-based URL sanitizer for href attributes.
 * Blocks javascript:, vbscript:, data:text/html, and any other scheme not
 * explicitly allowed — prevents XSS via markdown links such as
 * `[click me](javascript:...)` in opened .md files or fetched release notes.
 */
function sanitizeUrl(url: string): string {
  const trimmed = String(url ?? '').trim();
  if (!trimmed) return '#';
  if (/^(https?:\/\/|mailto:|#|\.\.?\/|[^:]*$)/i.test(trimmed)) {
    // Reject anything containing a colon before the first slash unless it's
    // one of the explicitly allowed schemes above (guards against schemes
    // like "javascript:" being smuggled through the relative-path branch).
    const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
    if (schemeMatch && !/^(https?|mailto)$/i.test(schemeMatch[1])) {
      return '#';
    }
    return trimmed;
  }
  return '#';
}

function renderInline(text: string): string {
  const placeholders: string[] = [];

  // 1. Inline code — protected from all further processing
  let result = text.replace(/`([^`]+)`/g, (_m: string, code: string) => {
    const idx = placeholders.length;
    placeholders.push(`<code>${escapeHtml(code)}</code>`);
    return `\x00P${idx}\x00`;
  });

  // 2. Images: ![alt](url) or ![alt](url "title")
  //    referrerpolicy="no-referrer" prevents Electron's file:// origin from
  //    being sent as a Referer header, which causes shields.io & GitHub to
  //    reject the request. crossorigin="anonymous" avoids credential leaks.
  result = result.replace(
    /!\[([^\]]*)\]\(([^)]+?)(?:\s+"([^"]*)")?\)/g,
    (_m: string, alt: string, url: string, title: string | undefined) => {
      const idx = placeholders.length;
      placeholders.push(buildImgTag(url, alt, title, escapeHtml));
      return `\x00IMG${idx}\x00`;
    }
  );

  // 3. Linked images: [![img]...](url)
  //    Resolve the \x00IMG{n}\x00 placeholder IMMEDIATELY here so the stored
  //    P-placeholder value contains real HTML, not another nested placeholder
  //    (which would survive escapeHtml() unharmed but never be resolved later).
  result = result.replace(
    /\[(\x00IMG(\d+)\x00)\]\(([^)]+)\)/g,
    (_m: string, _imgPh: string, imgIdx: string, linkUrl: string) => {
      const imgHtml = placeholders[parseInt(imgIdx)] ?? '';
      const idx = placeholders.length;
      placeholders.push(
        `<a href="${escapeHtml(sanitizeUrl(linkUrl))}" target="_blank" rel="noopener">${imgHtml}</a>`
      );
      return `\x00P${idx}\x00`;
    }
  );

  // 4. Standalone image URLs (png / jpg / jpeg / gif / webp / bmp / svg)
  result = result.replace(
    /(https?:\/\/[^\s<>)]+?\.(?:png|jpg|jpeg|gif|webp|bmp|svg)(?:\?[^\s<>)]*)?)/gi,
    (_m: string, url: string) => {
      const idx = placeholders.length;
      placeholders.push(
        `<img src="${escapeHtml(url)}" alt="Image" class="md-img"` +
        ` referrerpolicy="no-referrer" crossorigin="anonymous" />`
      );
      return `\x00P${idx}\x00`;
    }
  );

  // 5. Plain links: [text](url)
  result = result.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (_m: string, label: string, url: string) => {
      const idx = placeholders.length;
      placeholders.push(
        `<a href="${escapeHtml(sanitizeUrl(url))}" target="_blank" rel="noopener">${label}</a>`
      );
      return `\x00P${idx}\x00`;
    }
  );

  // 6. Auto-links: <url>
  result = result.replace(
    /<(https?:\/\/[^>]+)>/g,
    (_m: string, url: string) => {
      const idx = placeholders.length;
      placeholders.push(
        `<a href="${escapeHtml(sanitizeUrl(url))}" target="_blank" rel="noopener">${escapeHtml(url)}</a>`
      );
      return `\x00P${idx}\x00`;
    }
  );

  // 7. Escape remaining plain text
  result = escapeHtml(result);

  // 8. Bold / italic / strikethrough
  result = result
    .replace(/\*{3}(.+?)\*{3}/g, '<strong><em>$1</em></strong>')
    .replace(/\*{2}(.+?)\*{2}/g, '<strong>$1</strong>')
    .replace(/_{2}(.+?)_{2}/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/_(.+?)_/g, '<em>$1</em>')
    .replace(/~~(.+?)~~/g, '<del>$1</del>');

  // 9. Restore placeholders — IMG first, then P, then IMG again as a safety net
  //    (edge case: an IMG could be nested inside a P that was stored before step 3
  //    ran its early-resolution logic — the second IMG pass catches any remnants).
  const resolveImg = (_m: string, idx: string) => placeholders[parseInt(idx)] ?? '';
  result = result.replace(/\x00IMG(\d+)\x00/g, resolveImg);
  result = result.replace(/\x00P(\d+)\x00/g, (_m: string, idx: string) =>
    placeholders[parseInt(idx)] ?? ''
  );
  // Second IMG pass: resolve any \x00IMG\x00 that lived inside a P value
  result = result.replace(/\x00IMG(\d+)\x00/g, resolveImg);

  return result;
}

/**
 * Detects if `line` opens a recognized block-level HTML tag, e.g.
 * `<div align="center">` or `<details>`. Returns the tag name (lowercase)
 * if so, otherwise null. Comments (`<!--`) are ignored here.
 */
function openingHtmlBlockTag(line: string): string | null {
  const m = /^<([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>/.exec(line.trim());
  if (!m) return null;
  const tag = m[1].toLowerCase();
  return HTML_BLOCK_TAGS.has(tag) ? tag : null;
}

/**
 * Given the full line array and starting index `i` (where an HTML block tag
 * opens), consumes lines until the matching closing tag is found (tracking
 * nested open/close counts of the *same* tag name), and returns the raw HTML
 * source plus the next line index to resume parsing from.
 */
function consumeHtmlBlock(
  lines: string[],
  startIdx: number,
  tag: string
): { html: string; nextIdx: number } {
  if (VOID_TAGS.has(tag)) {
    // Self-contained on one line (e.g. a bare <img .../> or <br/>)
    return { html: lines[startIdx], nextIdx: startIdx + 1 };
  }

  const openRe = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
  const closeRe = new RegExp(`</${tag}>`, 'gi');

  const collected: string[] = [];
  let depth = 0;
  let i = startIdx;

  for (; i < lines.length; i++) {
    const line = lines[i];
    collected.push(line);

    const opens = (line.match(openRe) || []).length;
    const closes = (line.match(closeRe) || []).length;
    depth += opens - closes;

    if (depth <= 0) {
      i++; // move past this line
      break;
    }
  }

  return { html: collected.join('\n'), nextIdx: i };
}

// GitHub-style alerts: > [!NOTE], > [!TIP], > [!IMPORTANT], > [!WARNING], > [!CAUTION]
type AlertKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';

const alertIcon = (glyph: string): string =>
  `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">` +
  `<circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.5"/>` +
  `<text x="8" y="11.5" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor">${glyph}</text></svg>`;

const ALERT_META: Record<AlertKind, { label: string; icon: string }> = {
  note: { label: 'Note', icon: alertIcon('i') },
  tip: { label: 'Tip', icon: alertIcon('?') },
  important: { label: 'Important', icon: alertIcon('!') },
  warning: { label: 'Warning', icon: alertIcon('!') },
  caution: { label: 'Caution', icon: alertIcon('×') },
};

export function renderMarkdown(md: string): string {
  const lines = md.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  const peek = () => lines[i + 1] ?? '';

  while (i < lines.length) {
    const line = lines[i];

    // ── Raw HTML block (GitHub-README style: <div>, <h1>, <table>, <center>…) ─
    const htmlTag = openingHtmlBlockTag(line);
    if (htmlTag) {
      const { html, nextIdx } = consumeHtmlBlock(lines, i, htmlTag);
      out.push(renderMarkdownInsideHtml(html));
      i = nextIdx;
      continue;
    }

    // ── Fenced code block (including mermaid) ───────────────────────────────
    if (/^```/.test(line)) {
      const lang = line.slice(3).trim().toLowerCase();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // consume closing ```

      if (lang === 'mermaid') {
        // Encoded as btoa(encodeURIComponent(...)) so Unicode is preserved
        const source = codeLines.join('\n');
        const encoded = btoa(encodeURIComponent(source));
        out.push(
          `<div class="mermaid-block" data-graph="${encoded}" aria-label="Mermaid diagram">` +
          `<span class="mermaid-loading">⏳ Rendering diagram…</span></div>`
        );
      } else {
        const escaped = codeLines.map(l => escapeHtml(l)).join('\n');
        out.push(
          `<pre><code${lang ? ` class="language-${escapeHtml(lang)}"` : ''}>${escaped}</code></pre>`
        );
      }
      continue;
    }

    // ── ATX headings ────────────────────────────────────────────────────────
    const hMatch = /^(#{1,6})\s+(.*)/.exec(line);
    if (hMatch) {
      const level = hMatch[1].length;
      const id = hMatch[2].toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s+/g, '-');
      out.push(`<h${level} id="${escapeHtml(id)}">${renderInline(hMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    // ── Horizontal rule ─────────────────────────────────────────────────────
    if (/^[-*_]{3,}$/.test(line.trim())) {
      out.push('<hr />');
      i++;
      continue;
    }

    // ── Blockquote & GitHub Alerts ([!NOTE], [!TIP], [!IMPORTANT], …) ──────
    if (/^>\s?/.test(line)) {
      const bqLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        bqLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      const alertMatch = bqLines[0]?.trim().match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i);
      if (alertMatch) {
        const kind = alertMatch[1].toLowerCase() as AlertKind;
        const meta = ALERT_META[kind];
        const bodyMd = bqLines.slice(1).join('\n').trim();
        const bodyHtml = bodyMd ? `<div class="md-alert-body">${renderMarkdown(bodyMd)}</div>` : '';
        out.push(
          `<div class="md-alert md-alert-${kind}" role="note">` +
          `<div class="md-alert-title">${meta.icon}<span>${meta.label}</span></div>` +
          `${bodyHtml}</div>`
        );
      } else {
        out.push(`<blockquote>${renderMarkdown(bqLines.join('\n'))}</blockquote>`);
      }
      continue;
    }

    // ── Unordered list ──────────────────────────────────────────────────────
    if (/^[-*+]\s/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^[-*+]\s/, ''))}</li>`);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // ── Ordered list ────────────────────────────────────────────────────────
    if (/^\d+\.\s/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\d+\.\s/, ''))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // ── Table (GFM) ─────────────────────────────────────────────────────────
    if (/\|/.test(line) && /\|/.test(peek())) {
      const tableLines: string[] = [];
      while (i < lines.length && /\|/.test(lines[i])) {
        tableLines.push(lines[i]);
        i++;
      }
      if (tableLines.length >= 2) {
        const [header, , ...rows] = tableLines;
        const headers = (header ?? '').split('|').map(c => c.trim()).filter(Boolean);
        out.push('<table><thead><tr>');
        headers.forEach(h => out.push(`<th>${renderInline(h)}</th>`));
        out.push('</tr></thead><tbody>');
        rows.forEach(row => {
          const cells = row.split('|').map(c => c.trim()).filter(Boolean);
          out.push('<tr>');
          cells.forEach(c => out.push(`<td>${renderInline(c)}</td>`));
          out.push('</tr>');
        });
        out.push('</tbody></table>');
      }
      continue;
    }

    // ── Empty line ──────────────────────────────────────────────────────────
    if (!line.trim()) {
      i++;
      continue;
    }

    // ── Paragraph ───────────────────────────────────────────────────────────
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}|>|[-*+]|\d+\.|```|[-*_]{3,})/.test(lines[i]) &&
      !openingHtmlBlockTag(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    if (paraLines.length) {
      out.push(`<p>${renderInline(paraLines.join(' '))}</p>`);
    } else {
      i++;
    }
  }

  return out.join('\n');
}
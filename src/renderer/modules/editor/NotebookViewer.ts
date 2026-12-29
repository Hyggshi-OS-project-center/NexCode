/**
 * NotebookViewer — VS Code-style viewer for Jupyter Notebook (.ipynb) files.
 *
 * Parses nbformat JSON and renders markdown cells (via the built-in
 * renderMarkdown helper), code cells with execution counts and copy buttons,
 * and cell outputs (streams, text/plain, base64 images, and error tracebacks).
 * Includes a "Raw JSON" toggle to switch back to the Monaco text editor.
 */
import { renderMarkdown } from './MarkdownPreview';

interface NotebookCellOutput {
  output_type?: string;
  name?: string;
  text?: string | string[];
  data?: Record<string, string | string[]>;
  ename?: string;
  evalue?: string;
  traceback?: string[];
}

interface NotebookCell {
  cell_type?: string;
  source?: string | string[];
  execution_count?: number | null;
  outputs?: NotebookCellOutput[];
}

interface NotebookDocument {
  metadata?: {
    kernelspec?: { display_name?: string; language?: string; name?: string };
    language_info?: { name?: string; version?: string };
  };
  cells?: NotebookCell[];
}

function joinSource(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value.join('');
  return typeof value === 'string' ? value : '';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
}

export class NotebookViewer {
  private container: HTMLElement;
  private editorSplitRoot: HTMLElement | null;
  private panel: HTMLElement;
  private titleEl: HTMLElement;
  private metaEl: HTMLElement;
  private bodyEl: HTMLElement;
  private visible = false;
  private onViewRawCallback?: () => void;

  constructor(containerId: string) {
    this.container = document.getElementById(containerId)!;
    this.editorSplitRoot = document.getElementById('editor-split-root');

    const panel = document.createElement('div');
    panel.className = 'notebook-viewer hidden';
    panel.innerHTML = `
      <div class="notebook-toolbar">
        <div class="notebook-toolbar-left">
          <span class="notebook-badge">NOTEBOOK</span>
          <span class="notebook-title"></span>
          <span class="notebook-meta"></span>
        </div>
        <div class="notebook-toolbar-right">
          <button type="button" class="notebook-btn" id="notebook-btn-raw" title="View or edit raw .ipynb JSON">
            Raw JSON
          </button>
        </div>
      </div>
      <div class="notebook-scroll">
        <div class="notebook-cells"></div>
      </div>
    `;

    this.container.appendChild(panel);
    this.panel = panel;
    this.titleEl = panel.querySelector('.notebook-title')!;
    this.metaEl = panel.querySelector('.notebook-meta')!;
    this.bodyEl = panel.querySelector('.notebook-cells')!;

    panel.querySelector('#notebook-btn-raw')?.addEventListener('click', () => {
      this.hide();
      this.onViewRawCallback?.();
    });
  }

  onViewRaw(cb: () => void): void {
    this.onViewRawCallback = cb;
  }

  isVisible(): boolean {
    return this.visible;
  }

  show(rawJson: string, fileName: string): void {
    this.visible = true;
    this.titleEl.textContent = fileName;
    if (this.editorSplitRoot) this.editorSplitRoot.style.display = 'none';
    this.panel.classList.remove('hidden');
    this.render(rawJson);
  }

  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.panel.classList.add('hidden');
    if (this.editorSplitRoot) this.editorSplitRoot.style.display = '';
  }

  private render(rawJson: string): void {
    let doc: NotebookDocument;
    try {
      doc = JSON.parse(rawJson) as NotebookDocument;
    } catch (err) {
      this.metaEl.textContent = 'Invalid JSON';
      this.bodyEl.innerHTML = `
        <div class="notebook-error-banner">
          <strong>Could not parse notebook JSON.</strong>
          <div>${escapeHtml(err instanceof Error ? err.message : String(err))}</div>
          <p>Click <b>Raw JSON</b> above to inspect or fix the file.</p>
        </div>
      `;
      return;
    }

    const cells = Array.isArray(doc.cells) ? doc.cells : [];
    const kernel = doc.metadata?.kernelspec?.display_name
      || doc.metadata?.language_info?.name
      || 'python';
    const lang = doc.metadata?.language_info?.name
      || doc.metadata?.kernelspec?.language
      || 'python';
    const version = doc.metadata?.language_info?.version;

    this.metaEl.textContent = `${kernel}${version ? ` (${version})` : ''} · ${cells.length} cell${cells.length === 1 ? '' : 's'}`;

    if (cells.length === 0) {
      this.bodyEl.innerHTML = '<div class="notebook-empty">This notebook has no cells.</div>';
      return;
    }

    this.bodyEl.innerHTML = '';
    cells.forEach((cell, idx) => {
      const source = joinSource(cell.source);
      if (cell.cell_type === 'markdown') {
        const el = document.createElement('div');
        el.className = 'notebook-cell notebook-cell-markdown md-preview-body';
        el.innerHTML = renderMarkdown(source);
        this.bodyEl.appendChild(el);
        return;
      }

      if (cell.cell_type === 'code') {
        const el = document.createElement('div');
        el.className = 'notebook-cell notebook-cell-code';
        const execLabel = typeof cell.execution_count === 'number' ? `[${cell.execution_count}]` : '[ ]';

        const header = document.createElement('div');
        header.className = 'notebook-code-header';
        header.innerHTML = `
          <span class="notebook-exec-count">${escapeHtml(execLabel)}</span>
          <span class="notebook-cell-lang">${escapeHtml(lang)}</span>
          <button type="button" class="notebook-copy-btn" title="Copy cell code">Copy</button>
        `;
        header.querySelector('.notebook-copy-btn')?.addEventListener('click', (e) => {
          const btn = e.currentTarget as HTMLButtonElement;
          void navigator.clipboard.writeText(source).then(() => {
            btn.textContent = 'Copied';
            window.setTimeout(() => { btn.textContent = 'Copy'; }, 1200);
          });
        });

        const pre = document.createElement('pre');
        pre.className = 'notebook-code-source';
        const code = document.createElement('code');
        code.textContent = source;
        pre.appendChild(code);

        el.appendChild(header);
        el.appendChild(pre);

        const outputs = Array.isArray(cell.outputs) ? cell.outputs : [];
        if (outputs.length > 0) {
          const outWrap = document.createElement('div');
          outWrap.className = 'notebook-outputs';
          for (const out of outputs) {
            const outEl = this.renderOutput(out);
            if (outEl) outWrap.appendChild(outEl);
          }
          if (outWrap.children.length > 0) el.appendChild(outWrap);
        }

        this.bodyEl.appendChild(el);
        return;
      }

      // Raw cell fallback
      const rawEl = document.createElement('div');
      rawEl.className = 'notebook-cell notebook-cell-raw';
      rawEl.innerHTML = `<div class="notebook-cell-lang">raw #${idx + 1}</div><pre class="notebook-code-source">${escapeHtml(source)}</pre>`;
      this.bodyEl.appendChild(rawEl);
    });
  }

  private renderOutput(out: NotebookCellOutput): HTMLElement | null {
    if (out.output_type === 'stream') {
      const text = joinSource(out.text);
      if (!text) return null;
      const pre = document.createElement('pre');
      pre.className = `notebook-output-stream ${out.name === 'stderr' ? 'is-stderr' : ''}`;
      pre.textContent = stripAnsi(text);
      return pre;
    }

    if (out.output_type === 'error') {
      const pre = document.createElement('pre');
      pre.className = 'notebook-output-error';
      const lines = Array.isArray(out.traceback) && out.traceback.length > 0
        ? out.traceback.map(stripAnsi).join('\n')
        : `${out.ename ?? 'Error'}: ${out.evalue ?? ''}`;
      pre.textContent = lines;
      return pre;
    }

    if (out.data) {
      const wrap = document.createElement('div');
      wrap.className = 'notebook-output-data';

      for (const mime of ['image/png', 'image/jpeg', 'image/webp']) {
        const imgRaw = out.data[mime];
        if (imgRaw) {
          const b64 = joinSource(imgRaw).replace(/\s+/g, '');
          const img = document.createElement('img');
          img.className = 'notebook-output-image';
          img.src = `data:${mime};base64,${b64}`;
          img.alt = 'Notebook output';
          wrap.appendChild(img);
          return wrap;
        }
      }

      if (out.data['text/plain']) {
        const pre = document.createElement('pre');
        pre.className = 'notebook-output-stream';
        pre.textContent = stripAnsi(joinSource(out.data['text/plain']));
        wrap.appendChild(pre);
        return wrap;
      }
    }

    return null;
  }
}

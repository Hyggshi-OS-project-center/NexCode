import type { SearchOptions, SearchResult } from '../../../shared/types';

interface Host {
  root: () => string | null;
  hasUnsaved: () => boolean;
  open: (path: string, line: number, column: number) => void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag) as HTMLElement, props) as HTMLElementTagNameMap[K];

export class SearchPanel {
  private options: SearchOptions = { matchCase: false, wholeWord: false, regex: false };
  private query = el('input', { type: 'text', placeholder: 'Search' });
  private replacement = el('input', { type: 'text', placeholder: 'Replace' });
  private replaceAll = el('button', { type: 'button', textContent: 'Replace all', disabled: true });
  private summary = el('p');
  private results = el('div');
  private timer = 0;
  private token = 0;

  constructor(container: HTMLElement, private host: Host) {
    const root = el('div', { className: 'search-panel' });
    const toggles = el('div', { className: 'search-toggles' });
    for (const [key, text, title] of [['matchCase', 'Aa', 'Match case'], ['wholeWord', 'ab', 'Match whole word'], ['regex', '.*', 'Use regular expression']] as const) {
      const button = el('button', { type: 'button', textContent: text, title });
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => {
        this.options[key] = !this.options[key];
        button.setAttribute('aria-pressed', String(this.options[key]));
        void this.run();
      });
      toggles.append(button);
    }
    this.query.addEventListener('input', () => {
      window.clearTimeout(this.timer);
      this.replaceAll.disabled = true;
      this.timer = window.setTimeout(() => void this.run(), 300);
    });
    this.query.addEventListener('keydown', e => { if (e.key === 'Enter') void this.run(); });
    this.replacement.addEventListener('input', () => { this.replaceAll.textContent = 'Replace all'; });
    this.replaceAll.addEventListener('click', () => void this.replace());
    root.append(this.query, toggles, this.replacement, this.replaceAll, this.summary, this.results);
    container.replaceChildren(root);
  }

  focus(): void {
    this.query.focus();
    this.query.select();
  }

  private async run(): Promise<void> {
    window.clearTimeout(this.timer);
    const token = ++this.token;
    const root = this.host.root();
    const query = this.query.value;
    this.replaceAll.disabled = true;
    this.replaceAll.textContent = 'Replace all';
    this.results.replaceChildren();
    if (!root || !query) { this.summary.textContent = root ? '' : 'Open a folder to search.'; return; }
    this.summary.textContent = 'Searching…';
    let result: SearchResult;
    try {
      result = await window.electronAPI.searchWorkspace!(root, query, { ...this.options });
    } catch (error) {
      if (token === this.token) this.summary.textContent = error instanceof Error ? error.message : 'Search failed.';
      return;
    }
    if (token !== this.token) return;
    this.summary.textContent = `${result.total} results in ${result.files.length} files${result.truncated ? ' (first results only)' : ''}`;
    this.replaceAll.disabled = !result.total;
    for (const file of result.files) {
      const group = el('details', { open: result.total <= 300 });
      group.append(el('summary', { textContent: `${file.relative} (${file.matches.length})`, title: file.relative }));
      for (const m of file.matches) {
        const row = el('button', { type: 'button', className: 'search-hit', title: `Line ${m.line}` });
        row.append(m.before, el('mark', { textContent: m.match }), m.after);
        row.addEventListener('click', () => this.host.open(file.path, m.line, m.column));
        group.append(row);
      }
      this.results.append(group);
    }
  }

  private async replace(): Promise<void> {
    const root = this.host.root();
    if (!root) return;
    if (this.host.hasUnsaved()) { this.summary.textContent = 'Save your open files before replacing.'; return; }
    // second click confirms
    if (this.replaceAll.textContent === 'Replace all') { this.replaceAll.textContent = 'Confirm replace all'; return; }
    this.replaceAll.disabled = true;
    try {
      const changed = await window.electronAPI.replaceInWorkspace!(root, this.query.value, this.replacement.value, { ...this.options });
      await this.run();
      this.summary.textContent = `Replaced in ${changed} files. ${this.summary.textContent}`;
    } catch (error) {
      this.summary.textContent = error instanceof Error ? error.message : 'Replace failed.';
    }
  }
}

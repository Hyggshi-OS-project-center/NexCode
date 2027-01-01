import type { BinaryFileView } from '../../modules/editor/BinaryFileView';
import type { BrowserView } from '../../modules/editor/BrowserView';
import type { EditorManager } from '../../modules/editor/EditorManager';
import type { MarkdownPreview } from '../../modules/editor/MarkdownPreview';
import type { UntitledEditorHint } from '../../modules/editor/UntitledEditorHint';
import type { StatusBar } from '../../modules/statusbar/StatusBar';
import type { TabManager } from '../../modules/tabs/TabManager';
import { escapeHtml } from '../../utils/escapeHtml';
import { basename } from '../../utils/pathUtils';

export interface EditorPickerDeps {
  editor: EditorManager;
  tabs: TabManager;
  statusBar: StatusBar;
  mdPreview: MarkdownPreview;
  browserView: BrowserView;
  binaryView: BinaryFileView;
  untitledHint: UntitledEditorHint;
  dismissUntitledHint(path: string): void;
  openLanguagePicker(): void;
}

export class EditorPicker {
  constructor(private readonly deps: EditorPickerDeps) {}

  open(filePath: string | null = this.deps.tabs.getActivePath()): void {
    if (!filePath) return;
    const tab = this.deps.tabs.getTabs().find((t) => t.path === filePath);
    const displayName = tab?.name ?? basename(filePath);

    const editors: Array<{
      id: string;
      label: string;
      tag?: string;
      detail: string;
      action: () => void;
    }> = [
      {
        id: 'text',
        label: 'Text Editor',
        tag: this.deps.mdPreview.isVisible() ? 'Default' : 'Active and Default',
        detail: 'Built-in',
        action: () => {
          this.deps.dismissUntitledHint(filePath);
          this.deps.untitledHint.hide();
          this.deps.mdPreview.hide();
          this.deps.browserView.hide();
          this.deps.binaryView.hide();
          this.deps.editor.show();
          this.deps.editor.focus();
        },
      },
      {
        id: 'markdown',
        label: 'Markdown Preview',
        tag: this.deps.mdPreview.isVisible() ? 'Active' : undefined,
        detail: 'Built-in',
        action: () => {
          this.deps.dismissUntitledHint(filePath);
          this.deps.untitledHint.hide();
          this.deps.editor.setActiveLanguage('markdown');
          this.deps.statusBar.setLanguage('markdown');
          const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
          if (previewBtn) previewBtn.style.display = '';
          const content = this.deps.editor.getContent(filePath) ?? '';
          this.deps.mdPreview.show(content, displayName, filePath);
        },
      },
      {
        id: 'browser',
        label: 'HTML Browser Preview',
        detail: 'Built-in',
        action: () => {
          this.deps.dismissUntitledHint(filePath);
          this.deps.untitledHint.hide();
          this.deps.editor.setActiveLanguage('html');
          this.deps.statusBar.setLanguage('HTML');
          this.deps.mdPreview.hide();
          this.deps.editor.hide();
          void this.deps.browserView.show(filePath);
        },
      },
      {
        id: 'language',
        label: 'Select a Language…',
        detail: 'Change Language Mode (Ctrl+K M)',
        action: () => this.deps.openLanguagePicker(),
      },
    ];

    document.getElementById('editor-picker')?.remove();

    const overlay = document.createElement('div');
    overlay.id = 'editor-picker';
    overlay.className = 'command-palette editor-picker-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', `Select editor for '${displayName}'`);
    overlay.innerHTML = `
      <div class="command-palette-box editor-picker-box">
        <div class="command-palette-input-row editor-picker-input-row">
          <div class="editor-picker-input-wrap">
            <input type="text" id="editor-picker-input" placeholder="Select editor for '${escapeHtml(displayName)}'" spellcheck="false" autocomplete="off" aria-label="Editor search" />
          </div>
        </div>
        <div id="editor-picker-list" role="listbox"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const input = overlay.querySelector<HTMLInputElement>('#editor-picker-input')!;
    const list = overlay.querySelector<HTMLElement>('#editor-picker-list')!;
    let filtered = editors;
    let activeIdx = 0;

    const close = () => {
      overlay.remove();
    };

    const choose = (index: number) => {
      const selected = filtered[index];
      close();
      selected?.action();
    };

    const setActive = (idx: number) => {
      const items = list.querySelectorAll<HTMLElement>('.editor-picker-item');
      items.forEach((el, i) => el.classList.toggle('active', i === idx));
      activeIdx = idx;
      items[idx]?.scrollIntoView({ block: 'nearest' });
    };

    const renderList = (items: typeof editors) => {
      filtered = items;
      activeIdx = items.length > 0 ? 0 : -1;
      list.innerHTML = items.length === 0
        ? '<div class="command-palette-no-results">No editors match</div>'
        : items.map((item, i) => `
          <div class="editor-picker-item${i === 0 ? ' active' : ''}" data-index="${i}" role="option" aria-selected="${i === 0}">
            <div class="editor-picker-item-top">
              <span class="editor-picker-item-title">${escapeHtml(item.label)}</span>
              ${item.tag ? `<span class="editor-picker-item-tag">${escapeHtml(item.tag)}</span>` : ''}
            </div>
            <div class="editor-picker-item-detail">${escapeHtml(item.detail)}</div>
          </div>`).join('');

      list.querySelectorAll<HTMLElement>('.editor-picker-item').forEach((el) => {
        el.addEventListener('mouseenter', () => setActive(Number(el.dataset.index)));
        el.addEventListener('click', () => choose(Number(el.dataset.index)));
      });
    };

    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      renderList(
        q
          ? editors.filter((item) =>
              item.label.toLowerCase().includes(q) ||
              item.detail.toLowerCase().includes(q) ||
              (item.tag?.toLowerCase().includes(q) ?? false))
          : editors,
      );
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { close(); this.deps.editor.focus(); e.preventDefault(); return; }
      if (e.key === 'Enter') {
        if (activeIdx >= 0) choose(activeIdx);
        e.preventDefault();
        return;
      }
      if (e.key === 'ArrowDown') { setActive(Math.min(activeIdx + 1, filtered.length - 1)); e.preventDefault(); }
      if (e.key === 'ArrowUp') { setActive(Math.max(activeIdx - 1, 0)); e.preventDefault(); }
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        close();
        this.deps.editor.focus();
      }
    });

    renderList(editors);
    requestAnimationFrame(() => input.focus());
  }
}

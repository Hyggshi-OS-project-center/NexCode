import type { TabManager } from '../../modules/tabs/TabManager';
import { WELCOME_TAB_PATH } from '../../modules/welcome/WelcomeScreen';
import { escapeHtml } from '../../utils/escapeHtml';
import { renderFileIconTabHtml } from '../../utils/fileIcons';
import { basename } from '../../utils/pathUtils';

export interface QuickAccessDeps {
  tabs: TabManager;
  getWorkspacePath(): string | null;
  getRecentFiles(): Promise<string[]>;
  openFile(path: string): Promise<void>;
  pickFile(): Promise<void>;
  showCommands(): void;
  showPanel(panel: string): Promise<void>;
  openColorThemePicker(): void;
  startDebugging(): void;
  focusEditor(): void;
}

export class QuickAccess {
  constructor(private readonly deps: QuickAccessDeps) {}

  async open(): Promise<void> {
    document.getElementById('quick-access-dialog')?.remove();

    type QuickAccessItem = {
      kind: 'action' | 'file';
      label: string;
      hint?: string;
      keys?: string[];
      meta?: string;
      iconHtml?: string;
      searchText: string;
      action: () => void;
    };

    const actions: QuickAccessItem[] = [
      {
        kind: 'action',
        label: 'Go to File',
        keys: ['Ctrl', 'P'],
        searchText: 'go to file open quick access',
        action: () => void this.deps.pickFile(),
      },
      {
        kind: 'action',
        label: 'Show and Run Commands',
        hint: '>',
        keys: ['Ctrl', 'Shift', 'P'],
        searchText: 'show and run commands palette >',
        action: () => this.deps.showCommands(),
      },
      {
        kind: 'action',
        label: 'Search for Text',
        hint: '%',
        searchText: 'search for text find in workspace %',
        action: () => void this.deps.showPanel('search'),
      },
      {
        kind: 'action',
        label: 'Open Quick Chat',
        keys: ['Ctrl', 'Shift', 'Alt', 'L'],
        searchText: 'open quick chat ai assistant',
        action: () => void this.deps.showPanel('chat'),
      },
      {
        kind: 'action',
        label: 'Preferences: Color Theme',
        hint: 'theme',
        searchText: 'preferences color theme select theme catppuccin',
        action: () => this.deps.openColorThemePicker(),
      },
      {
        kind: 'action',
        label: 'Start Debugging',
        hint: 'debug',
        searchText: 'start debugging run debug f5',
        action: () => this.deps.startDebugging(),
      },
    ];

    const workspaceNorm = this.deps.getWorkspacePath()?.replace(/\\/g, '/').replace(/\/+$/, '') ?? '';
    const relLabel = (fullPath: string): string => {
      const norm = fullPath.replace(/\\/g, '/');
      if (workspaceNorm && norm.startsWith(`${workspaceNorm}/`)) {
        const rel = norm.slice(workspaceNorm.length + 1);
        const lastSlash = rel.lastIndexOf('/');
        return lastSlash >= 0 ? rel.slice(0, lastSlash) : '';
      }
      return '';
    };

    const seenPaths = new Set<string>();
    const recentItems: QuickAccessItem[] = [];

    // Open tabs first (matching VS Code's recently opened section)
    for (const tab of this.deps.tabs.getTabs()) {
      if (tab.path === WELCOME_TAB_PATH) continue;
      if (seenPaths.has(tab.path)) continue;
      seenPaths.add(tab.path);
      const folderHint = tab.path.startsWith('__nexcode_extension__/') || tab.path.startsWith('untitled:') || tab.path === '__nexcode_settings__'
        ? ''
        : relLabel(tab.path);
      recentItems.push({
        kind: 'file',
        label: tab.name,
        hint: folderHint,
        meta: recentItems.length === 0 ? 'recently opened' : undefined,
        iconHtml: renderFileIconTabHtml(tab.name),
        searchText: `${tab.name} ${tab.path}`,
        action: () => this.deps.tabs.setActive(tab.path),
      });
    }

    const recentPaths = await this.deps.getRecentFiles();
    for (const fullPath of recentPaths) {
      if (seenPaths.has(fullPath)) continue;
      seenPaths.add(fullPath);
      const name = basename(fullPath);
      recentItems.push({
        kind: 'file',
        label: name,
        hint: relLabel(fullPath),
        meta: recentItems.length === 0 ? 'recently opened' : undefined,
        iconHtml: renderFileIconTabHtml(name),
        searchText: `${name} ${fullPath}`,
        action: () => void this.deps.openFile(fullPath),
      });
    }

    const overlay = document.createElement('div');
    overlay.id = 'quick-access-dialog';
    overlay.className = 'quick-access-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Open Quick Access');
    overlay.innerHTML = `
      <div class="quick-access-box">
        <div class="quick-access-input-row">
          <input
            type="text"
            class="quick-access-input"
            placeholder="Search files by name (append : to go to line or @ to go to symbol), or paste a link"
            spellcheck="false"
            autocomplete="off"
            aria-label="Open Quick Access"
          />
        </div>
        <div class="quick-access-list" role="listbox"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const input = overlay.querySelector<HTMLInputElement>('.quick-access-input')!;
    const list = overlay.querySelector<HTMLElement>('.quick-access-list')!;
    let visibleItems: QuickAccessItem[] = [];
    let activeIdx = 0;

    const close = () => {
      overlay.remove();
    };

    const runItem = (index: number) => {
      const item = visibleItems[index];
      close();
      item?.action();
    };

    const setActive = (idx: number) => {
      const rows = list.querySelectorAll<HTMLElement>('.quick-access-item');
      rows.forEach((row, i) => row.classList.toggle('active', i === idx));
      activeIdx = idx;
      rows[idx]?.scrollIntoView({ block: 'nearest' });
    };

    const renderRow = (item: QuickAccessItem, idx: number): string => {
      const keysHtml = item.keys?.length
        ? `<span class="quick-access-keys">${item.keys
            .map((k) => `<kbd>${escapeHtml(k)}</kbd>`)
            .join('<span class="quick-access-key-sep">+</span>')}</span>`
        : '';
      const metaHtml = item.meta
        ? `<span class="quick-access-item-meta">${escapeHtml(item.meta)}</span>`
        : '';
      const iconHtml = item.iconHtml
        ? `<span class="quick-access-item-icon">${item.iconHtml}</span>`
        : '';
      const hintHtml = item.hint
        ? `<span class="quick-access-item-hint">${escapeHtml(item.hint)}</span>`
        : '';

      return `
        <div class="quick-access-item${idx === 0 ? ' active' : ''}" data-index="${idx}" role="option" aria-selected="${idx === 0}">
          <span class="quick-access-item-left">
            ${iconHtml}
            <span class="quick-access-item-label">${escapeHtml(item.label)}</span>
            ${hintHtml}
          </span>
          ${keysHtml}${metaHtml}
        </div>`;
    };

    const render = (rawQuery: string) => {
      const trimmed = rawQuery.trim();
      const q = trimmed.toLowerCase();

      const matchedActions = q
        ? actions.filter((item) => item.searchText.toLowerCase().includes(q) || item.label.toLowerCase().includes(q))
        : actions;
      const matchedFiles = q
        ? recentItems.filter((item) => item.searchText.toLowerCase().includes(q))
        : recentItems;

      visibleItems = [...matchedActions, ...matchedFiles];
      activeIdx = visibleItems.length > 0 ? 0 : -1;

      if (visibleItems.length === 0) {
        list.innerHTML = '<div class="quick-access-empty">No matching results</div>';
        return;
      }

      const parts: string[] = [];
      let idx = 0;
      for (const item of matchedActions) {
        parts.push(renderRow(item, idx++));
      }
      if (matchedActions.length > 0 && matchedFiles.length > 0) {
        parts.push('<div class="quick-access-separator" role="separator"></div>');
      }
      for (const item of matchedFiles) {
        parts.push(renderRow(item, idx++));
      }
      list.innerHTML = parts.join('');

      list.querySelectorAll<HTMLElement>('.quick-access-item').forEach((row) => {
        row.addEventListener('mouseenter', () => setActive(Number(row.dataset.index)));
        row.addEventListener('click', () => runItem(Number(row.dataset.index)));
      });
    };

    input.addEventListener('input', () => {
      const value = input.value;
      if (value === '>') {
        close();
        this.deps.showCommands();
        return;
      }
      if (value === '%') {
        close();
        void this.deps.showPanel('search');
        return;
      }
      render(value);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        this.deps.focusEditor();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const trimmed = input.value.trim().toLowerCase();
        if (trimmed === 'theme') {
          close();
          this.deps.openColorThemePicker();
          return;
        }
        if (trimmed === 'debug') {
          close();
          this.deps.startDebugging();
          return;
        }
        if (activeIdx >= 0) runItem(activeIdx);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive(Math.min(activeIdx + 1, visibleItems.length - 1));
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive(Math.max(activeIdx - 1, 0));
      }
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        close();
        this.deps.focusEditor();
      }
    });

    render('');
    requestAnimationFrame(() => input.focus());
  }
}

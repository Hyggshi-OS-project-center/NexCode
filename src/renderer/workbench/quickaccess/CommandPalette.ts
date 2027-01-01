import { escapeHtml } from '../../utils/escapeHtml';

export interface Command {
  label: string;
  shortcut?: string;
  action: () => void;
}

export interface CommandPaletteDeps {
  openQuickAccess(): void;
  openLanguagePicker(): void;
}

/** Ctrl+Shift+P palette. Also owns the global Ctrl+P and Ctrl+K M shortcuts. */
export class CommandPalette {
  private openPalette: () => void = () => {};

  constructor(private readonly commands: Command[], private readonly deps: CommandPaletteDeps) {}

  open(): void {
    this.openPalette();
  }

  /** Attaches the DOM listeners; call once. */
  bind(): void {
    const commands = this.commands;
    const overlay = document.getElementById('command-palette')!;
    const input = document.getElementById('command-palette-input') as HTMLInputElement;
    const list = document.getElementById('command-palette-list')!;

    if (!overlay || !input || !list) return;

    let activeIdx = -1;
    let filtered = commands;

    const close = () => {
      overlay.classList.add('hidden');
      input.value = '';
      activeIdx = -1;
    };

    const open = (this.openPalette = () => {
      overlay.classList.remove('hidden');
      input.value = '';
      activeIdx = -1;
      renderList(commands);
      requestAnimationFrame(() => input.focus());
    });

    const renderList = (items: typeof commands) => {
      filtered = items;
      activeIdx = items.length > 0 ? 0 : -1;
      list.innerHTML = items.length === 0
        ? '<div class="command-palette-no-results">No commands match</div>'
        : items.map((cmd, i) => `
          <div class="command-palette-item${i === 0 ? ' active' : ''}" data-index="${i}">
            <span class="command-palette-item-label">${escapeHtml(cmd.label)}</span>
            ${cmd.shortcut ? `<span class="command-palette-item-shortcut">${cmd.shortcut}</span>` : ''}
          </div>`).join('');

      list.querySelectorAll<HTMLElement>('.command-palette-item').forEach((el) => {
        el.addEventListener('mouseenter', () => {
          const idx = Number(el.dataset.index);
          setActive(idx);
        });
        el.addEventListener('click', () => {
          const idx = Number(el.dataset.index);
          close();
          filtered[idx]?.action();
        });
      });
    };

    const setActive = (idx: number) => {
      const items = list.querySelectorAll<HTMLElement>('.command-palette-item');
      items.forEach((el, i) => el.classList.toggle('active', i === idx));
      activeIdx = idx;
      const active = items[idx];
      active?.scrollIntoView({ block: 'nearest' });
    };

    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      const matches = q ? commands.filter((c) => c.label.toLowerCase().includes(q)) : commands;
      renderList(matches);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { close(); e.preventDefault(); return; }
      if (e.key === 'Enter') {
        if (activeIdx >= 0 && filtered[activeIdx]) {
          const action = filtered[activeIdx].action;
          close();
          action();
        }
        e.preventDefault();
        return;
      }
      if (e.key === 'ArrowDown') { setActive(Math.min(activeIdx + 1, filtered.length - 1)); e.preventDefault(); }
      if (e.key === 'ArrowUp') { setActive(Math.max(activeIdx - 1, 0)); e.preventDefault(); }
    });

    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    // Ctrl+Shift+P to open command palette; Ctrl+K M chord for language picker
    let waitingForChordK = false;
    let chordTimer: number | null = null;
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'P') {
        e.preventDefault();
        e.stopPropagation();
        overlay.classList.contains('hidden') ? open() : close();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        e.stopPropagation();
        this.deps.openQuickAccess();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        waitingForChordK = true;
        if (chordTimer !== null) window.clearTimeout(chordTimer);
        chordTimer = window.setTimeout(() => { waitingForChordK = false; }, 1500);
        return;
      }
      if (waitingForChordK && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'm') {
        waitingForChordK = false;
        if (chordTimer !== null) window.clearTimeout(chordTimer);
        e.preventDefault();
        e.stopPropagation();
        this.deps.openLanguagePicker();
        return;
      }
      if (waitingForChordK && e.key !== 'Control' && e.key !== 'Meta' && e.key !== 'Shift') {
        waitingForChordK = false;
        if (chordTimer !== null) window.clearTimeout(chordTimer);
      }
      if (e.key === 'Escape' && !overlay.classList.contains('hidden')) {
        close();
        e.preventDefault();
      }
    });
  }
}

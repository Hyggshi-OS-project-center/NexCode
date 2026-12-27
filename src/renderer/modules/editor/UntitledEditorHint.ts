/**
 * Centered VS Code-style quick-action overlay shown inside a brand-new empty
 * Untitled editor tab (Select a Language / Open in Markdown Editor / dismiss).
 */

const HIDE_FOREVER_KEY = 'nexcode.hideUntitledHint';

export interface UntitledEditorHintHandlers {
  onSelectLanguage: () => void;
  onOpenMarkdownEditor: () => void;
  onOpenWithAnotherEditor: () => void;
  onDismiss: () => void;
}

export class UntitledEditorHint {
  private container: HTMLElement;
  private overlay: HTMLElement;
  private menu: HTMLElement;
  private chevronBtn: HTMLButtonElement;
  private visible = false;
  private menuOpen = false;
  private handlers: UntitledEditorHintHandlers;

  constructor(containerId: string, handlers: UntitledEditorHintHandlers) {
    this.container = document.getElementById(containerId)!;
    this.handlers = handlers;
    this.overlay = this.createOverlay();
    this.menu = this.overlay.querySelector('.untitled-hint-menu')!;
    this.chevronBtn = this.overlay.querySelector('[data-action="more-editors"]')!;
    this.container.appendChild(this.overlay);

    document.addEventListener('mousedown', (event) => {
      if (!this.menuOpen) return;
      const target = event.target as Node | null;
      if (target && (this.menu.contains(target) || this.chevronBtn.contains(target))) return;
      this.closeMenu();
    });
    document.addEventListener('keydown', (event) => {
      if (this.menuOpen && event.key === 'Escape') {
        this.closeMenu();
      }
    });
  }

  private createOverlay(): HTMLElement {
    const el = document.createElement('div');
    el.id = 'untitled-editor-hint';
    el.className = 'untitled-hint hidden';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'New file actions');
    el.innerHTML = `
      <div class="untitled-hint-card">
        <button type="button" class="untitled-hint-row" data-action="language">
          <span class="untitled-hint-left">
            <svg class="untitled-hint-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M5.5 3.5c-1 0-1.5.5-1.5 1.5v1.7c0 .7-.3 1.1-.8 1.3.5.2.8.6.8 1.3V11c0 1 .5 1.5 1.5 1.5M10.5 3.5c1 0 1.5.5 1.5 1.5v1.7c0 .7.3 1.1.8 1.3-.5.2-.8.6-.8 1.3V11c0 1-.5 1.5-1.5 1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <span class="untitled-hint-label">Select a Language</span>
          </span>
          <span class="untitled-hint-keys" aria-hidden="true">
            <kbd>Ctrl</kbd><span class="untitled-hint-sep">+</span><kbd>K</kbd><kbd>M</kbd>
          </span>
        </button>

        <div class="untitled-hint-divider" aria-hidden="true"></div>

        <div class="untitled-hint-split">
          <button type="button" class="untitled-hint-row untitled-hint-split-main" data-action="markdown">
            <span class="untitled-hint-left">
              <svg class="untitled-hint-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M2 11.5v-7l2.5 3 2.5-3v7M11.5 4.5v7M9.5 9.5l2 2 2-2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              <span class="untitled-hint-label">Open in Markdown Editor</span>
            </span>
          </button>
          <button type="button" class="untitled-hint-split-chevron" data-action="more-editors" aria-label="More editors" aria-haspopup="menu" aria-expanded="false">
            <svg class="untitled-hint-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4.25 6.25L8 10l3.75-3.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
          <div class="untitled-hint-menu hidden" role="menu">
            <button type="button" class="untitled-hint-menu-item" role="menuitem" data-action="other-editor">
              Open With Another Editor...
            </button>
          </div>
        </div>

        <p class="untitled-hint-footer">
          Start typing to
          <button type="button" class="untitled-hint-link" data-action="dismiss">dismiss</button>
          <span class="untitled-hint-dot" aria-hidden="true">·</span>
          <button type="button" class="untitled-hint-link" data-action="dont-show">Don't Show Again</button>
        </p>
      </div>
    `;

    el.querySelector('[data-action="language"]')?.addEventListener('click', () => {
      this.closeMenu();
      this.handlers.onSelectLanguage();
    });
    el.querySelector('[data-action="markdown"]')?.addEventListener('click', () => {
      this.closeMenu();
      this.handlers.onOpenMarkdownEditor();
    });
    el.querySelector('[data-action="more-editors"]')?.addEventListener('click', (event) => {
      event.stopPropagation();
      this.toggleMenu();
    });
    el.querySelector('[data-action="other-editor"]')?.addEventListener('click', () => {
      this.closeMenu();
      this.handlers.onOpenWithAnotherEditor();
    });
    el.querySelector('[data-action="dismiss"]')?.addEventListener('click', () => {
      this.hide();
      this.handlers.onDismiss();
    });
    el.querySelector('[data-action="dont-show"]')?.addEventListener('click', () => {
      try {
        localStorage.setItem(HIDE_FOREVER_KEY, '1');
      } catch { /* ignore storage errors */ }
      this.hide();
      this.handlers.onDismiss();
    });

    return el;
  }

  private toggleMenu(): void {
    this.menuOpen = !this.menuOpen;
    this.menu.classList.toggle('hidden', !this.menuOpen);
    this.chevronBtn.setAttribute('aria-expanded', String(this.menuOpen));
    this.chevronBtn.classList.toggle('is-open', this.menuOpen);
  }

  private closeMenu(): void {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this.menu.classList.add('hidden');
    this.chevronBtn.setAttribute('aria-expanded', 'false');
    this.chevronBtn.classList.remove('is-open');
  }

  static isPermanentlyHidden(): boolean {
    try {
      return localStorage.getItem(HIDE_FOREVER_KEY) === '1';
    } catch {
      return false;
    }
  }

  show(): void {
    if (UntitledEditorHint.isPermanentlyHidden()) return;
    this.visible = true;
    this.overlay.classList.remove('hidden');
  }

  hide(): void {
    this.closeMenu();
    if (!this.visible) return;
    this.visible = false;
    this.overlay.classList.add('hidden');
  }

  isVisible(): boolean {
    return this.visible;
  }
}

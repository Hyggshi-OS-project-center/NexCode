import type { EditorManager } from '../../modules/editor/EditorManager';
import type { StatusBar } from '../../modules/statusbar/StatusBar';
import { escapeHtml } from '../../utils/escapeHtml';

export class LanguagePicker {
  constructor(private readonly deps: { editor: EditorManager; statusBar: StatusBar }) {}

  open(): void {
    const model = this.deps.editor.getActiveModel();
    if (!model) return;
    const activeLang = model.getLanguageId();
    const languages = this.deps.editor.getAvailableLanguages();

    let overlay = document.getElementById('language-picker');
    if (overlay) {
      overlay.remove();
    }

    overlay = document.createElement('div');
    overlay.id = 'language-picker';
    overlay.className = 'command-palette';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Select Language Mode');
    overlay.innerHTML = `
      <div class="command-palette-box">
        <div class="command-palette-input-row">
          <span class="command-palette-prefix">{}</span>
          <input type="text" id="language-picker-input" placeholder="Select language mode…" spellcheck="false" autocomplete="off" aria-label="Language search" />
        </div>
        <div id="language-picker-list" role="listbox"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const input = overlay.querySelector<HTMLInputElement>('#language-picker-input')!;
    const list = overlay.querySelector<HTMLElement>('#language-picker-list')!;
    let filtered = languages;
    let activeIdx = 0;

    const close = () => {
      overlay?.remove();
      this.deps.editor.focus();
    };

    const choose = (langId: string) => {
      this.deps.editor.setActiveLanguage(langId);
      this.deps.statusBar.setLanguage(langId);
      const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
      if (previewBtn && langId === 'markdown') previewBtn.style.display = '';
      close();
    };

    const setActive = (idx: number) => {
      const items = list.querySelectorAll<HTMLElement>('.command-palette-item');
      items.forEach((el, i) => el.classList.toggle('active', i === idx));
      activeIdx = idx;
      items[idx]?.scrollIntoView({ block: 'nearest' });
    };

    const renderList = (items: typeof languages) => {
      filtered = items;
      activeIdx = items.length > 0 ? 0 : -1;
      list.innerHTML = items.length === 0
        ? '<div class="command-palette-no-results">No languages match</div>'
        : items.map((lang, i) => `
          <div class="command-palette-item${i === 0 ? ' active' : ''}" data-index="${i}">
            <span class="command-palette-item-label">${escapeHtml(lang.label)}</span>
            <span class="command-palette-item-shortcut">${escapeHtml(lang.id === activeLang ? `${lang.id} (current)` : lang.id)}</span>
          </div>`).join('');

      list.querySelectorAll<HTMLElement>('.command-palette-item').forEach((el) => {
        el.addEventListener('mouseenter', () => setActive(Number(el.dataset.index)));
        el.addEventListener('click', () => {
          const lang = filtered[Number(el.dataset.index)];
          if (lang) choose(lang.id);
        });
      });
    };

    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      renderList(
        q
          ? languages.filter((l) => l.label.toLowerCase().includes(q) || l.id.toLowerCase().includes(q))
          : languages,
      );
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { close(); e.preventDefault(); return; }
      if (e.key === 'Enter') {
        const lang = filtered[activeIdx];
        if (lang) choose(lang.id);
        e.preventDefault();
        return;
      }
      if (e.key === 'ArrowDown') { setActive(Math.min(activeIdx + 1, filtered.length - 1)); e.preventDefault(); }
      if (e.key === 'ArrowUp') { setActive(Math.max(activeIdx - 1, 0)); e.preventDefault(); }
    });

    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    renderList(languages);
    requestAnimationFrame(() => input.focus());
  }
}

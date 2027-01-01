import { escapeHtml } from '../../utils/escapeHtml';

export interface ColorThemeOption {
  id: string;
  label: string;
  extensionId?: string;
}

export interface ColorThemePickerOptions {
  currentTheme: string;
  customThemes: ColorThemeOption[];
  filterExtensionId?: string;
  onPreview: (themeId: string) => void;
  onCommit: (themeId: string) => void;
  onClose?: () => void;
}

const BUILT_IN_THEMES: ColorThemeOption[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'cute', label: 'Cute Sakura' },
  { id: 'midnight', label: 'Midnight Neon' },
  { id: 'forest', label: 'Forest Mint' },
  { id: 'rose', label: 'Rose Latte' },
  { id: 'high-contrast-dark', label: 'High Contrast Dark' },
];

/** Open the quick-access color theme picker with live preview. */
export function openColorThemePicker(options: ColorThemePickerOptions): void {
  const { currentTheme, customThemes, filterExtensionId, onPreview, onCommit, onClose } = options;

  const prioritized = filterExtensionId
    ? [
        ...customThemes.filter((t) => t.extensionId === filterExtensionId),
        ...customThemes.filter((t) => t.extensionId !== filterExtensionId),
      ]
    : customThemes;
  const allThemes: ColorThemeOption[] = [...prioritized, ...BUILT_IN_THEMES];

  document.getElementById('color-theme-quick-access')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'color-theme-quick-access';
  overlay.className = 'quick-access-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Select Color Theme');
  overlay.innerHTML = `
    <div class="quick-access-box">
      <div class="quick-access-input-row">
        <input type="text" class="quick-access-input" placeholder="Select Color Theme" spellcheck="false" autocomplete="off" aria-label="Search color themes" />
      </div>
      <div class="quick-access-list" role="listbox"></div>
    </div>
  `;
  document.body.appendChild(overlay);

  const input = overlay.querySelector<HTMLInputElement>('.quick-access-input')!;
  const list = overlay.querySelector<HTMLElement>('.quick-access-list')!;
  let filtered = allThemes;
  let activeIdx = 0;
  let committed = false;

  const preview = (themeId: string | undefined) => {
    if (!themeId) return;
    onPreview(themeId);
  };

  const close = (revert: boolean) => {
    overlay.remove();
    if (revert && !committed) {
      onPreview(currentTheme);
    }
    onClose?.();
  };

  const commit = (idx: number) => {
    const selected = filtered[idx];
    if (!selected) return;
    committed = true;
    close(false);
    onCommit(selected.id);
  };

  const setActive = (idx: number) => {
    const items = list.querySelectorAll<HTMLElement>('.quick-access-item');
    items.forEach((el, i) => el.classList.toggle('active', i === idx));
    activeIdx = idx;
    items[idx]?.scrollIntoView({ block: 'nearest' });
    preview(filtered[idx]?.id);
  };

  const renderList = (items: ColorThemeOption[]) => {
    filtered = items;
    activeIdx = items.length > 0 ? 0 : -1;
    list.innerHTML = items.length === 0
      ? '<div class="quick-access-empty">No matching color themes</div>'
      : items
          .map((theme, i) => {
            const isCurrent = theme.id === currentTheme;
            return `
              <div class="quick-access-item${i === 0 ? ' active' : ''}" data-index="${i}" role="option" aria-selected="${i === 0}">
                <span class="quick-access-item-label">${escapeHtml(theme.label)}</span>
                ${isCurrent ? '<span class="quick-access-item-meta">current</span>' : ''}
              </div>`;
          })
          .join('');

    list.querySelectorAll<HTMLElement>('.quick-access-item').forEach((el) => {
      el.addEventListener('mouseenter', () => setActive(Number(el.dataset.index)));
      el.addEventListener('click', () => commit(Number(el.dataset.index)));
    });
  };

  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    renderList(
      q
        ? allThemes.filter((t) => t.label.toLowerCase().includes(q) || t.id.toLowerCase().includes(q))
        : allThemes,
    );
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      commit(activeIdx);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(Math.min(activeIdx + 1, filtered.length - 1));
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(Math.max(activeIdx - 1, 0));
    }
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close(true);
  });

  renderList(allThemes);
  if (filtered.length > 0 && filterExtensionId) {
    preview(filtered[0].id);
  }
  requestAnimationFrame(() => input.focus());
}

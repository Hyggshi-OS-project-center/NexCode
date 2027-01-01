import { RELEASE_NOTES_TAB_PATH } from '../../modules/releaseNotes/ReleaseNotesView';
import { WELCOME_TAB_PATH } from '../../modules/welcome/WelcomeScreen';

export function renderBreadcrumbs(filePath: string | null, workspacePath: string | null): void {
  const nav = document.getElementById('editor-breadcrumbs');
  if (!nav) return;

  if (
    !filePath ||
    filePath === WELCOME_TAB_PATH ||
    filePath.startsWith('untitled:') ||
    filePath.startsWith('__nexcode_') ||
    filePath === RELEASE_NOTES_TAB_PATH
  ) {
    nav.innerHTML = '';
    nav.classList.add('hidden');
    return;
  }

  const normalized = filePath.replace(/\\/g, '/');
  let display = normalized.replace(/^\/+/, '');
  if (workspacePath) {
    const ws = workspacePath.replace(/\\/g, '/').replace(/\/+$/, '');
    if (normalized.startsWith(`${ws}/`)) {
      display = normalized.slice(ws.length + 1);
    }
  }

  const segments = display.split('/').filter(Boolean);
  if (segments.length === 0) {
    nav.innerHTML = '';
    nav.classList.add('hidden');
    return;
  }

  nav.innerHTML = segments
    .map((seg, i) => {
      const sep = i > 0 ? '<span class="breadcrumb-sep" aria-hidden="true">›</span>' : '';
      const escaped = seg
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return `${sep}<span class="breadcrumb-segment">${escaped}</span>`;
    })
    .join('');
  nav.title = filePath;
  nav.classList.remove('hidden');
}

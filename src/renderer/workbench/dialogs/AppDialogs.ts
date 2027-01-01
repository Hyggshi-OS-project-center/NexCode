import { escapeHtml } from '../../utils/escapeHtml';

const ISSUE_URL = 'https://github.com/Hyggshi-OS-project-center/NexCode/issues/new';

/** Show the NexCode MIT license modal overlay. */
export function showLicenseModal(): void {
  const licenseText = [
    '─'.repeat(60),
    'NexCode IDE — License',
    '─'.repeat(60),
    'MIT License',
    '',
    'Copyright (c) 2026 Hyggshi OS major project center',
    '',
    'Permission is hereby granted, free of charge, to any person',
    'obtaining a copy of this software and associated documentation',
    'files (the "Software"), to deal in the Software without',
    'restriction, including without limitation the rights to use,',
    'copy, modify, merge, publish, distribute, sublicense, and/or',
    'sell copies of the Software, and to permit persons to whom the',
    'Software is furnished to do so, subject to the following',
    'conditions:',
    '',
    'The above copyright notice and this permission notice shall be',
    'included in all copies or substantial portions of the Software.',
    '',
    'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,',
    'EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES',
    'OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND',
    'NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT',
    'HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,',
    'WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING',
    'FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR',
    'OTHER DEALINGS IN THE SOFTWARE.',
    '─'.repeat(60),
  ].join('\n');

  const existing = document.getElementById('license-modal');
  if (existing) {
    existing.remove();
    return;
  }

  const modal = document.createElement('div');
  modal.id = 'license-modal';
  modal.className = 'license-modal';
  modal.innerHTML = `
    <div class="license-modal-box">
      <div class="license-modal-header">
        <span>NexCode IDE — License</span>
        <button id="btn-license-close" class="icon-btn" title="Close">×</button>
      </div>
      <pre class="license-modal-body">${escapeHtml(licenseText)}</pre>
    </div>
  `;
  document.body.appendChild(modal);
  document.getElementById('btn-license-close')?.addEventListener('click', () => modal.remove());
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.remove();
  });
}

/** Open the GitHub issue reporter URL. */
export async function openReportIssue(): Promise<void> {
  try {
    await window.electronAPI.openExternal(ISSUE_URL);
  } catch {
    window.alert(`Please report issues at: ${ISSUE_URL}`);
  }
}

/** Show About dialog — opens native BrowserWindow on desktop, or sleek modal on web. */
export async function showAboutModal(version: string): Promise<void> {
  const isDesktop = Boolean((window.electronAPI as any)?.isDesktop && !(window.electronAPI as any)?.isWeb);
  if (isDesktop && typeof window.electronAPI?.showAboutWindow === 'function') {
    try {
      window.electronAPI.showAboutWindow();
      return;
    } catch {
      /* fallback to in-app modal */
    }
  }

  const existing = document.getElementById('about-modal');
  if (existing) {
    existing.remove();
    return;
  }

  const edition = isDesktop ? 'Desktop' : 'Web Edition';
  const userAgent = navigator.userAgent;
  const metaText = [
    '© 2026 Hyggshi OS major project center',
    `Platform: ${edition}`,
    `Browser: ${navigator.appName || 'Web'}`,
    `User Agent: ${userAgent}`,
    'Hyggshi OS Engine 2.4.0',
  ].join('\n');

  const modal = document.createElement('div');
  modal.id = 'about-modal';
  modal.className = 'about-modal';
  modal.innerHTML = `
    <div class="about-modal-box">
      <div class="about-modal-logo" aria-hidden="true">
        <svg viewBox="0 0 48 48" width="56" height="56"><path fill="currentColor" d="M24 4l18 10.5v19L24 44 6 33.5v-19L24 4z"/></svg>
      </div>
      <h2 class="about-modal-title">NexCode IDE</h2>
      <p class="about-modal-tagline">A world-class code editor at its core, enhanced with integrated tools and AI-ready workflows.</p>
      <p class="about-modal-version">Version <code>${version} (${edition})</code></p>
      <pre class="about-modal-meta">${escapeHtml(metaText)}</pre>
      <div class="about-modal-actions">
        <button type="button" class="about-modal-btn" id="btn-about-copy">Copy</button>
        <button type="button" class="about-modal-btn primary" id="btn-about-ok">OK</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  const closeModal = () => modal.remove();
  document.getElementById('btn-about-ok')?.addEventListener('click', closeModal);
  document.getElementById('btn-about-copy')?.addEventListener('click', () => {
    const fullInfo = `NexCode IDE\nVersion: ${version} (${edition})\n${metaText}`;
    void navigator.clipboard.writeText(fullInfo).then(() => {
      const btn = document.getElementById('btn-about-copy');
      if (btn) {
        btn.textContent = 'Copied!';
        setTimeout(() => {
          if (btn) btn.textContent = 'Copy';
        }, 1500);
      }
    });
  });

  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      closeModal();
      window.removeEventListener('keydown', onKeyDown);
    }
  };
  window.addEventListener('keydown', onKeyDown);
}

/**
 * Shows a confirmation dialog asking the user whether to allow the AI agent
 * to run a shell command. Resolves to `{ allowed, remember }`.
 */
export function showCommandApprovalDialog(command: string): Promise<{ allowed: boolean; remember: boolean }> {
  return new Promise((resolve) => {
    const existing = document.getElementById('cmd-approval-dialog');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'cmd-approval-dialog';
    overlay.className = 'cmd-approval-overlay';
    overlay.innerHTML = `
      <div class="cmd-approval-dialog">
        <div class="cmd-approval-header">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M1.5 2.5h13v1H9.207l3.147 3.146-.708.708L8.5 4.207V13.5h-1V4.207L4.354 7.354l-.708-.708L6.793 3.5H1.5v-1z" fill="currentColor"/>
            <path d="M2 2h1v9.5a.5.5 0 0 0 .5.5H13a.5.5 0 0 0 .5-.5V2H14v9.5A1.5 1.5 0 0 1 12.5 13h-9A1.5 1.5 0 0 1 2 11.5V2z" fill="currentColor"/>
          </svg>
          <span>Allow command?</span>
        </div>
        <div class="cmd-approval-body">
          <p class="cmd-approval-desc">The AI agent wants to run this command:</p>
          <pre class="cmd-approval-code">${escapeHtml(command)}</pre>
        </div>
        <div class="cmd-approval-actions">
          <label class="cmd-approval-auto-label">
            <input type="checkbox" id="cmd-approval-remember" />
            <span>Always allow (this session)</span>
          </label>
          <div class="cmd-approval-btns">
            <button class="btn btn-cancel" data-action="deny">Deny</button>
            <button class="btn btn-save" data-action="allow">Allow</button>
          </div>
        </div>
      </div>
    `;

    const cleanup = () => overlay.remove();

    overlay.querySelector('[data-action="allow"]')?.addEventListener('click', () => {
      const remember = Boolean((overlay.querySelector('#cmd-approval-remember') as HTMLInputElement)?.checked);
      cleanup();
      resolve({ allowed: true, remember });
    });

    overlay.querySelector('[data-action="deny"]')?.addEventListener('click', () => {
      cleanup();
      resolve({ allowed: false, remember: false });
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        cleanup();
        resolve({ allowed: false, remember: false });
      }
    });

    document.body.appendChild(overlay);
    (overlay.querySelector('[data-action="allow"]') as HTMLElement)?.focus();
  });
}

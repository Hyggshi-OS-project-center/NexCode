import type { MarketplaceExtensionDetails, MarketplaceExtensionResult } from '../../../shared/types';
import { renderMarkdown } from '../../modules/editor/MarkdownPreview';
import type { VsixExtensionStore } from '../../modules/plugin/VsixExtensionStore';
import { escapeHtml } from '../../utils/escapeHtml';

export interface ExtensionDetailState {
  extension: MarketplaceExtensionResult;
  installed: boolean;
  activeTab?: 'details' | 'features' | 'changelog';
  docs?: MarketplaceExtensionDetails;
  loadingDocs?: boolean;
}

export interface ExtensionDetailsViewDeps {
  vsixStore: VsixExtensionStore;
  getActivePath: () => string | null;
  hideOtherViews: () => void;
  setIconTheme: (themeId: string) => void;
  openColorThemePicker: (extensionId: string) => void;
  installMarketplaceExtension: (extension: MarketplaceExtensionResult) => Promise<void>;
  setStatusBarExtension: (displayName: string) => void;
  updateRunButtonForActiveTab: () => void;
}

/** Manages the in-editor extension details tab, docs loading, and install actions. */
export class ExtensionDetailsView {
  private readonly details = new Map<string, ExtensionDetailState>();

  constructor(private readonly deps: ExtensionDetailsViewDeps) {}

  set(path: string, state: ExtensionDetailState): void {
    this.details.set(path, state);
  }

  get(path: string): ExtensionDetailState | undefined {
    return this.details.get(path);
  }

  delete(path: string): void {
    this.details.delete(path);
  }

  show(path: string): void {
    const detail = this.details.get(path);
    const view = document.getElementById('extension-detail-view');
    if (!detail || !view) return;

    this.deps.hideOtherViews();
    document.getElementById('settings-view')?.classList.add('hidden');
    document.getElementById('editor-split-root')!.style.display = 'none';
    view.classList.remove('hidden');

    const { extension, installed } = detail;
    const activeTab = detail.activeTab ?? 'details';
    const localExt = this.deps.vsixStore.getExtensions().find((e) => e.manifest.id === extension.identifier);
    const iconThemes = localExt?.iconThemes ?? [];
    const colorThemes = localExt?.colorThemes ?? [];

    const icon = extension.iconUrl
      ? `<img class="extension-detail-icon" src="${escapeHtml(extension.iconUrl)}" alt="">`
      : '<div class="extension-detail-icon extension-icon-fallback">◇</div>';
    const publisher = escapeHtml(extension.publisher || 'Unknown publisher');
    const version = escapeHtml(extension.version || 'Unknown');
    const downloads = extension.installs == null ? '—' : extension.installs.toLocaleString();
    const rating = extension.rating == null ? 'No ratings' : `★ ${extension.rating.toFixed(1)} (${extension.ratingCount ?? 0})`;
    const marketplaceUrl = `https://open-vsx.org/extension/${encodeURIComponent(extension.publisher)}/${encodeURIComponent(extension.name)}`;

    const renderBodyHtml = (): string => {
      if (activeTab === 'features') {
        const commands = localExt?.manifest.commands ?? [];
        const themeItems = iconThemes
          .map((t) => `<li><strong>${escapeHtml(t.label)}</strong> <code>${escapeHtml(t.id)}</code></li>`)
          .join('');
        const cmdItems = commands
          .map((c) => `<li><strong>${escapeHtml(c.title)}</strong> <code>${escapeHtml(c.id)}</code></li>`)
          .join('');
        if (!themeItems && !cmdItems) {
          return `<p class="extension-doc-muted">${installed ? 'No contributed commands or icon themes detected.' : 'Install this extension to inspect its contributed features.'}</p>`;
        }
        return [
          themeItems ? `<h2>File Icon Themes</h2><ul>${themeItems}</ul>` : '',
          cmdItems ? `<h2>Commands</h2><ul>${cmdItems}</ul>` : '',
        ].join('');
      }

      if (activeTab === 'changelog') {
        if (detail.loadingDocs && !detail.docs?.changelog) {
          return '<p class="extension-doc-muted">Loading changelog…</p>';
        }
        if (detail.docs?.changelog) {
          return renderMarkdown(detail.docs.changelog);
        }
        return '<p class="extension-doc-muted">No changelog is available for this extension.</p>';
      }

      if (detail.loadingDocs && !detail.docs?.readme) {
        return '<p class="extension-doc-muted">Loading README…</p>';
      }
      if (detail.docs?.readme) {
        return renderMarkdown(detail.docs.readme);
      }
      return `<h2>${escapeHtml(extension.displayName)}</h2><p>${escapeHtml(extension.description || 'No additional details are available for this extension.')}</p><p>Extension ID: <code>${escapeHtml(extension.identifier)}</code></p>`;
    };

    const categoriesHtml = detail.docs?.categories?.length
      ? `<h2>Categories</h2><div class="extension-categories">${detail.docs.categories
          .map((cat) => `<span class="extension-category-chip">${escapeHtml(cat)}</span>`)
          .join('')}</div>`
      : '';

    const setIconThemeBtn =
      installed && iconThemes.length > 0
        ? `<button type="button" class="extension-primary-action" data-action="set-icon-theme">Set File Icon Theme</button>`
        : '';

    const setColorThemeBtn =
      installed && colorThemes.length > 0
        ? `<button type="button" class="extension-primary-action" data-action="set-color-theme">Set Color Theme</button>`
        : '';

    const primaryInstallBtn = installed
      ? `<button type="button" disabled>Installed</button>`
      : `<button type="button" class="extension-primary-action" data-action="install">Install</button>`;

    const lastUpdated = detail.docs?.publishedDate
      ? new Date(detail.docs.publishedDate).toLocaleDateString()
      : null;

    view.innerHTML = `
      <div class="extension-detail-scroll">
        <header class="extension-detail-header">
          ${icon}
          <div class="extension-detail-heading">
            <h1>${escapeHtml(extension.displayName)}</h1>
            <div class="extension-detail-publisher">${publisher}</div>
            <div class="extension-detail-stats"><span>⇩ ${downloads}</span><span>${escapeHtml(rating)}</span></div>
          </div>
          <p class="extension-detail-description">${escapeHtml(extension.description || 'No description provided.')}</p>
          <div class="extension-detail-actions">
            ${setColorThemeBtn}
            ${setIconThemeBtn}
            ${primaryInstallBtn}
            <button type="button" data-action="open-marketplace">Open in Open VSX</button>
          </div>
        </header>
        <nav class="extension-detail-tabs" role="tablist">
          <button type="button" role="tab" data-tab="details" class="${activeTab === 'details' ? 'active' : ''}">DETAILS</button>
          <button type="button" role="tab" data-tab="features" class="${activeTab === 'features' ? 'active' : ''}">FEATURES</button>
          <button type="button" role="tab" data-tab="changelog" class="${activeTab === 'changelog' ? 'active' : ''}">CHANGELOG</button>
        </nav>
        <div class="extension-detail-content">
          <section class="extension-readme md-preview-body">${renderBodyHtml()}</section>
          <aside class="extension-installation-info">
            <h2>Installation</h2>
            <dl>
              <dt>Identifier</dt><dd>${escapeHtml(extension.identifier)}</dd>
              <dt>Version</dt><dd>${version}</dd>
              <dt>Downloads</dt><dd>${downloads}</dd>
              <dt>Rating</dt><dd>${escapeHtml(rating)}</dd>
              ${detail.docs?.license ? `<dt>License</dt><dd>${escapeHtml(detail.docs.license)}</dd>` : ''}
              ${lastUpdated ? `<dt>Updated</dt><dd>${escapeHtml(lastUpdated)}</dd>` : ''}
            </dl>
            <h2>Marketplace</h2>
            <a href="${escapeHtml(marketplaceUrl)}" data-action="open-marketplace-link">Open VSX</a>
            ${categoriesHtml}
          </aside>
        </div>
      </div>
    `;

    view.querySelector<HTMLImageElement>('.extension-detail-icon')?.addEventListener('error', (event) => {
      const img = event.currentTarget as HTMLImageElement;
      const fallback = document.createElement('div');
      fallback.className = 'extension-detail-icon extension-icon-fallback';
      fallback.textContent = '◇';
      img.replaceWith(fallback);
    }, { once: true });

    view.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        detail.activeTab = tabBtn.dataset.tab as 'details' | 'features' | 'changelog';
        this.details.set(path, detail);
        this.show(path);
      });
    });

    view.querySelector('[data-action="set-icon-theme"]')?.addEventListener('click', () => {
      const theme = iconThemes[0];
      if (!theme) return;
      this.deps.setIconTheme(theme.id);
    });

    view.querySelector('[data-action="set-color-theme"]')?.addEventListener('click', () => {
      this.deps.openColorThemePicker(extension.identifier);
    });

    view.querySelector('[data-action="open-marketplace"]')?.addEventListener('click', () => {
      void window.electronAPI.openExternal(marketplaceUrl);
    });
    view.querySelector('[data-action="open-marketplace-link"]')?.addEventListener('click', (event) => {
      event.preventDefault();
      void window.electronAPI.openExternal(marketplaceUrl);
    });

    view.querySelectorAll<HTMLAnchorElement>('.extension-readme a[href]').forEach((anchor) => {
      anchor.addEventListener('click', (event) => {
        const href = anchor.getAttribute('href') ?? '';
        if (/^https?:\/\//i.test(href)) {
          event.preventDefault();
          void window.electronAPI.openExternal(href);
        }
      });
    });

    view.querySelector<HTMLButtonElement>('[data-action="install"]')?.addEventListener('click', async (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      button.disabled = true;
      button.textContent = 'Installing…';
      try {
        await this.deps.installMarketplaceExtension(extension);
        this.details.set(path, { ...detail, extension, installed: true });
        this.show(path);
      } catch (error) {
        button.disabled = false;
        button.textContent = 'Retry';
        window.alert(`Failed to install extension:\n\n${error instanceof Error ? error.message : String(error)}`);
      }
    });

    this.deps.setStatusBarExtension(extension.displayName);
    this.deps.updateRunButtonForActiveTab();

    if (!detail.docs && !detail.loadingDocs) {
      detail.loadingDocs = true;
      this.details.set(path, detail);
      void this.loadDocs(path, extension, installed);
    }
  }

  private async loadDocs(
    path: string,
    extension: MarketplaceExtensionResult,
    installed: boolean,
  ): Promise<void> {
    let localDocs: { readme: string | null; changelog: string | null } = { readme: null, changelog: null };
    if (installed) {
      localDocs = await this.deps.vsixStore.getExtensionDocs(extension.identifier);
    }

    let remoteDocs: MarketplaceExtensionDetails = {
      readme: null,
      changelog: null,
      categories: [],
      tags: [],
      license: null,
      repository: null,
      homepage: null,
      publishedDate: null,
    };

    if ((!localDocs.readme || !localDocs.changelog) && extension.publisher && extension.name) {
      try {
        remoteDocs = await window.electronAPI.getMarketplaceExtensionDetails(
          extension.publisher,
          extension.name,
          extension.version,
        );
      } catch {
        /* ignore network errors; fall back to local docs or description */
      }
    }

    const current = this.details.get(path);
    if (!current) return;
    current.loadingDocs = false;
    current.docs = {
      readme: localDocs.readme ?? remoteDocs.readme,
      changelog: localDocs.changelog ?? remoteDocs.changelog,
      categories: remoteDocs.categories,
      tags: remoteDocs.tags,
      license: remoteDocs.license,
      repository: remoteDocs.repository,
      homepage: remoteDocs.homepage,
      publishedDate: remoteDocs.publishedDate,
    };
    this.details.set(path, current);

    if (this.deps.getActivePath() === path) {
      this.show(path);
    }
  }
}

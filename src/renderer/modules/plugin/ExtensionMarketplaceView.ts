import type { MarketplaceExtensionResult } from '../../../shared/types';
import type { InstalledVsixExtension } from './VsixExtensionStore';

export class ExtensionMarketplaceView {
  private root: HTMLElement;
  private installedList!: HTMLElement;
  private resultsList!: HTMLElement;
  private searchInput!: HTMLInputElement;
  private onInstallFile?: () => void;
  private onInstallMarketplace?: (extension: MarketplaceExtensionResult) => Promise<void>;
  private onSelectExtension?: (extension: MarketplaceExtensionResult, installed: boolean) => void;
  private installed = new Map<string, InstalledVsixExtension>();
  private searchGeneration = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    this.root.classList.add('extension-marketplace-view');
    this.root.innerHTML = `
      <form class="extension-search" role="search">
        <input type="search" placeholder="Search Extensions in Marketplace" aria-label="Search extensions in Open VSX">
        <button type="submit" title="Search extensions">⌕</button>
      </form>
      <p class="extension-registry-note">By default, NexCode uses <a href="https://open-vsx.org" target="_blank" rel="noreferrer">Open VSX</a> as its extension marketplace.</p>
      <div class="extension-install-local-row">
        <button type="button" data-action="install-file">Install from VSIX / HSIXET...</button>
      </div>
      <section class="extension-list-section">
        <h2>Installed <span data-count="installed">0</span></h2>
        <div data-list="installed"></div>
      </section>
      <section class="extension-list-section extension-results-section">
        <h2>Marketplace</h2>
        <div data-list="results"><p class="extension-empty">Search Open VSX to discover extensions.</p></div>
      </section>
    `;
    this.searchInput = this.root.querySelector('.extension-search input')!;
    this.installedList = this.root.querySelector('[data-list="installed"]')!;
    this.resultsList = this.root.querySelector('[data-list="results"]')!;
    this.root.querySelector('.extension-search')?.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.search(this.searchInput.value.trim());
    });
    this.root.querySelector('[data-action="install-file"]')?.addEventListener('click', () => this.onInstallFile?.());
    this.root.querySelector('.extension-registry-note a')?.addEventListener('click', (event) => {
      event.preventDefault();
      void window.electronAPI.openExternal('https://open-vsx.org');
    });
  }

  setInstallFileHandler(handler: () => void): void {
    this.onInstallFile = handler;
  }

  setMarketplaceInstallHandler(handler: (extension: MarketplaceExtensionResult) => Promise<void>): void {
    this.onInstallMarketplace = handler;
  }

  setSelectExtensionHandler(handler: (extension: MarketplaceExtensionResult, installed: boolean) => void): void {
    this.onSelectExtension = handler;
  }

  setInstalledExtensions(extensions: InstalledVsixExtension[]): void {
    this.installed = new Map(extensions.map((extension) => [extension.manifest.id, extension]));
    this.renderInstalled();
    this.renderResults();
  }

  private async search(query: string): Promise<void> {
    const generation = ++this.searchGeneration;
    if (!query) {
      this.resultsList.innerHTML = '<p class="extension-empty">Enter a name or keyword to search Open VSX.</p>';
      return;
    }
    this.resultsList.innerHTML = '<p class="extension-empty">Searching Open VSX…</p>';
    try {
      const extensions = await window.electronAPI.searchMarketplaceExtensions(query, 30);
      if (generation !== this.searchGeneration) return;
      this.resultsList.replaceChildren();
      if (extensions.length === 0) {
        this.resultsList.innerHTML = '<p class="extension-empty">No extensions found.</p>';
        return;
      }
      for (const extension of extensions) this.resultsList.append(this.createRow(extension, false));
    } catch (error) {
      if (generation !== this.searchGeneration) return;
      const message = error instanceof Error ? error.message : String(error);
      this.resultsList.textContent = `Open VSX search failed: ${message}`;
    }
  }

  private renderInstalled(): void {
    this.root.querySelector('[data-count="installed"]')!.textContent = String(this.installed.size);
    this.installedList.replaceChildren();
    if (!this.installed.size) {
      this.installedList.innerHTML = '<p class="extension-empty">No extensions installed.</p>';
      return;
    }
    for (const installed of this.installed.values()) {
      const manifest = installed.manifest;
      const namespace = manifest.id.includes('.') ? manifest.id.slice(0, manifest.id.indexOf('.')) : manifest.author ?? 'Unknown publisher';
      const extension: MarketplaceExtensionResult = {
        identifier: manifest.id,
        publisher: namespace,
        name: manifest.name,
        displayName: manifest.name,
        description: manifest.description ?? '',
        version: manifest.version,
        downloadUrl: '',
        iconUrl: installed.iconUrl ?? null,
        installs: null,
        rating: null,
        ratingCount: null,
      };
      this.installedList.append(this.createRow(extension, true));
    }
  }

  private renderResults(): void {
    this.resultsList.querySelectorAll<HTMLElement>('[data-extension-id]').forEach((row) => {
      const id = row.dataset.extensionId ?? '';
      const installed = this.installed.has(id);
      const button = row.querySelector<HTMLButtonElement>('[data-action="install"]');
      if (button && installed) {
        button.textContent = 'Installed';
        button.disabled = true;
      }
    });
  }

  private createRow(extension: MarketplaceExtensionResult, installed: boolean): HTMLElement {
    const row = document.createElement('article');
    row.className = 'extension-list-item';
    row.dataset.extensionId = extension.identifier;
    if (extension.iconUrl) {
      const image = document.createElement('img');
      image.className = 'extension-list-icon';
      image.src = extension.iconUrl;
      image.alt = '';
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => {
        const fallback = document.createElement('span');
        fallback.className = 'extension-list-icon extension-icon-fallback';
        fallback.textContent = '◇';
        image.replaceWith(fallback);
      }, { once: true });
      row.append(image);
    } else {
      const fallback = document.createElement('span');
      fallback.className = 'extension-list-icon extension-icon-fallback';
      fallback.textContent = '◇';
      row.append(fallback);
    }

    const details = document.createElement('button');
    details.type = 'button';
    details.className = 'extension-list-details';
    const name = document.createElement('strong');
    name.textContent = extension.displayName;
    const id = document.createElement('span');
    id.textContent = extension.identifier;
    const description = document.createElement('span');
    description.textContent = extension.description;
    const meta = document.createElement('span');
    meta.textContent = [
      extension.installs == null ? '' : `${extension.installs.toLocaleString()} downloads`,
      extension.rating == null ? '' : `★ ${extension.rating.toFixed(1)}`,
    ].filter(Boolean).join(' · ');
    details.append(name, id, description, meta);
    details.addEventListener('click', () => this.onSelectExtension?.(extension, installed));
    row.append(details);

    if (!installed && extension.downloadUrl) {
      const install = document.createElement('button');
      install.type = 'button';
      install.className = 'extension-install-button';
      install.dataset.action = 'install';
      install.textContent = this.installed.has(extension.identifier) ? 'Installed' : 'Install';
      install.disabled = this.installed.has(extension.identifier);
      install.addEventListener('click', async () => {
        install.disabled = true;
        install.textContent = 'Installing…';
        const trusted = window.confirm(
          `Install ${extension.identifier}?\n\nExtensions run code inside NexCode and can read or change files through the extension APIs. Only install extensions from publishers you trust.`,
        );
        if (!trusted) {
          install.disabled = false;
          install.textContent = 'Install';
          return;
        }
        try {
          await this.onInstallMarketplace?.(extension);
          install.textContent = 'Installed';
        } catch (error) {
          install.disabled = false;
          install.textContent = 'Retry';
          console.error('[Open VSX] Installation failed:', error);
        }
      });
      row.append(install);
    }
    return row;
  }
}

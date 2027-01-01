import type { AppSettings, MediaKind } from '../../../shared/types';
import type { BinaryFileView } from '../../modules/editor/BinaryFileView';
import type { BrowserView } from '../../modules/editor/BrowserView';
import type { EditorBanner } from '../../modules/editor/EditorBanner';
import type { EditorManager } from '../../modules/editor/EditorManager';
import type { MarkdownPreview } from '../../modules/editor/MarkdownPreview';
import type { NotebookViewer } from '../../modules/editor/NotebookViewer';
import type { UntitledEditorHint } from '../../modules/editor/UntitledEditorHint';
import { RELEASE_NOTES_STORAGE_KEY, RELEASE_NOTES_TAB_PATH, type ReleaseNotesView } from '../../modules/releaseNotes/ReleaseNotesView';
import type { StatusBar } from '../../modules/statusbar/StatusBar';
import type { TabManager } from '../../modules/tabs/TabManager';
import { WELCOME_TAB_PATH, type WelcomeScreen } from '../../modules/welcome/WelcomeScreen';
import type { DocumentStore } from '../../services/DocumentStore';
import { isUntitledFilePath, isVirtualUntitledPath } from '../../utils/documentPaths';
import { hasManyInvisibleCharacters } from '../../utils/textAnalysis';
import { renderBreadcrumbs } from './Breadcrumbs';

export interface EditorViewSwitcherDeps {
  editor: EditorManager;
  tabs: TabManager;
  statusBar: StatusBar;
  welcome: WelcomeScreen;
  binaryView: BinaryFileView;
  browserView: BrowserView;
  editorBanner: EditorBanner;
  untitledHint: UntitledEditorHint;
  mdPreview: MarkdownPreview;
  notebookViewer: NotebookViewer;
  releaseNotes: ReleaseNotesView;
  docs: DocumentStore;
  getSettings(): AppSettings;
  getWorkspacePath(): string | null;
  hideInactiveDiff(): void;
  showExtensionPage(path: string): void;
  refreshOutline(): Promise<void>;
  openAsText(path: string): Promise<void>;
  trackFileOnDisk(path: string): Promise<void>;
}

/** Decides which view fills the editor area for the active tab. */
export class EditorViewSwitcher {
  private readonly editor: EditorManager;
  private readonly tabs: TabManager;
  private readonly statusBar: StatusBar;
  private readonly welcome: WelcomeScreen;
  private readonly binaryView: BinaryFileView;
  private readonly browserView: BrowserView;
  private readonly editorBanner: EditorBanner;
  private readonly untitledHint: UntitledEditorHint;
  private readonly mdPreview: MarkdownPreview;
  private readonly notebookViewer: NotebookViewer;
  private readonly releaseNotes: ReleaseNotesView;
  private readonly docs: DocumentStore;
  private readonly notebookRawFiles = new Set<string>();
  private readonly dismissedUntitledHints = new Set<string>();
  private unicodeHighlightDisabled = false;

  constructor(private readonly deps: EditorViewSwitcherDeps) {
    this.editor = deps.editor;
    this.tabs = deps.tabs;
    this.statusBar = deps.statusBar;
    this.welcome = deps.welcome;
    this.binaryView = deps.binaryView;
    this.browserView = deps.browserView;
    this.editorBanner = deps.editorBanner;
    this.untitledHint = deps.untitledHint;
    this.mdPreview = deps.mdPreview;
    this.notebookViewer = deps.notebookViewer;
    this.releaseNotes = deps.releaseNotes;
    this.docs = deps.docs;
  }

  updateBreadcrumbs(filePath: string | null): void {
    renderBreadcrumbs(filePath, this.deps.getWorkspacePath());
  }

  dismissUntitledHint(path: string): void {
    this.dismissedUntitledHints.add(path);
  }

  /** Forgets per-tab view choices when a tab closes. */
  forget(path: string): void {
    this.dismissedUntitledHints.delete(path);
  }

  showNotebookSource(path: string): void {
    this.notebookRawFiles.add(path);
    this.editor.show();
  }

  async switchToFile(path: string): Promise<void> {
    if (path.startsWith('__nexcode_extension__/')) {
      this.deps.showExtensionPage(path);
      return;
    }
    document.getElementById('extension-detail-view')?.classList.add('hidden');
    const splitRoot = document.getElementById('editor-split-root');
    if (splitRoot) splitRoot.style.display = '';
    if (path.startsWith('__nexcode_browser__:')) {
      this.openUrlInBrowser(path.slice('__nexcode_browser__:'.length));
      return;
    }

    if (this.releaseNotes.isReleaseNotesPath(path)) {
      await this.openReleaseNotes();
      return;
    }

    if (path === WELCOME_TAB_PATH) {
      this.welcome.show();
      this.editor.hide();
      this.untitledHint.hide();
      this.binaryView.hide();
      this.editorBanner.hide();
      this.mdPreview.hide();
      this.notebookViewer.hide();
      this.releaseNotes.hide();
      this.browserView.hide();
      this.statusBar.setFile('Welcome');
      this.statusBar.setInternalPage('Welcome');
      this.updateBreadcrumbs(null);
      this.updateRunButtonForActiveTab();
      return;
    }

    if (this.docs.isBinaryView(path)) {
      this.showBinaryTab(path);
      this.statusBar.setFile(path);
      this.browserView.hide();
      return;
    }

    let content = this.editor.getContent(path);
    if (!content && !isVirtualUntitledPath(path)) {
      if (this.docs.forceTextOpen.has(path)) {
        content = await window.electronAPI.readFile(path);
      } else {
        const result = await window.electronAPI.readFileForEditor(path);
        if (result.isBinary) {
          this.docs.binaryMeta.set(path, result);
          this.showBinaryTab(path);
          this.statusBar.setFile(path);
          return;
        }
        content = result.content ?? '';
      }
    }
    await this.showTextTab(path, content);
    await this.deps.trackFileOnDisk(path);
  }

  updateViewState(): void {
    this.deps.hideInactiveDiff();
    if (this.tabs.hasTabs()) {
      const active = this.tabs.getActivePath();
      const isMarkdown = active ? /\.md$/i.test(active) : false;
      const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
      if (previewBtn) previewBtn.style.display = isMarkdown ? '' : 'none';

      if (active === WELCOME_TAB_PATH) {
        this.welcome.show();
        this.editor.hide();
        this.untitledHint.hide();
        this.binaryView.hide();
        this.editorBanner.hide();
        this.mdPreview.hide();
        this.notebookViewer.hide();
        this.releaseNotes.hide();
        this.browserView.hide();
        this.statusBar.setFile('Welcome');
        this.statusBar.setInternalPage('Welcome');
        this.updateRunButtonForActiveTab();
      } else if (active?.startsWith('__nexcode_extension__/')) {
        this.untitledHint.hide();
        this.deps.showExtensionPage(active);
      } else if (active?.startsWith('__nexcode_browser__:')) {
        this.openUrlInBrowser(active.slice('__nexcode_browser__:'.length));
      } else {
        this.welcome.hide();

        if (active && this.docs.isBinaryView(active)) {
          this.untitledHint.hide();
          this.showBinaryTab(active);
          this.mdPreview.hide();
          this.notebookViewer.hide();
          this.browserView.hide();
        } else if (this.releaseNotes.isReleaseNotesPath(active)) {
          this.untitledHint.hide();
          this.editor.hide();
          this.binaryView.hide();
          this.editorBanner.hide();
          this.mdPreview.hide();
          this.notebookViewer.hide();
          this.browserView.hide();
          void this.releaseNotes.show();
        } else {
          this.releaseNotes.hide();
          this.binaryView.hide();
          this.browserView.hide();
          this.editor.show();
          this.updateRunButtonForActiveTab();
          if (!isMarkdown) {
            this.mdPreview.hide();
          }
          const isNotebook = active ? /\.ipynb$/i.test(active) : false;
          if (!isNotebook || this.notebookRawFiles.has(active!)) {
            this.notebookViewer.hide();
          } else {
            const nbContent = this.editor.getContent(active!) ?? '';
            const nbName = active!.split(/[\/\\]/).pop() ?? active!;
            this.notebookViewer.show(nbContent, nbName);
          }
          this.updateUntitledHint(active ?? null);
          this.updateBreadcrumbs(active ?? null);
        }
      }
    } else {
      document.getElementById('extension-detail-view')?.classList.add('hidden');
      const splitRoot = document.getElementById('editor-split-root');
      if (splitRoot) splitRoot.style.display = '';
      this.welcome.show();
      this.editor.hide();
      this.untitledHint.hide();
      this.binaryView.hide();
      this.releaseNotes.hide();
      this.mdPreview.hide();
      this.notebookViewer.hide();
      this.browserView.hide();
      this.statusBar.setNoActiveFile();
      this.updateBreadcrumbs(null);
      const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
      if (previewBtn) previewBtn.style.display = 'none';
      this.updateRunButtonForActiveTab();
    }
    requestAnimationFrame(() => {
      this.editor.layout();
      void this.deps.refreshOutline();
    });
  }

  openWelcome(): void {
    this.tabs.openTab(WELCOME_TAB_PATH);
    document.getElementById('extension-detail-view')?.classList.add('hidden');
    document.getElementById('editor-split-root')!.style.display = '';
    this.welcome.show();
    this.editor.hide();
    this.binaryView.hide();
    this.editorBanner.hide();
    this.mdPreview.hide();
    this.notebookViewer.hide();
    this.releaseNotes.hide();
    this.statusBar.setFile('Welcome');
    this.statusBar.setInternalPage('Welcome');
    this.updateRunButtonForActiveTab();
  }

  async openReleaseNotes(markShown = false): Promise<void> {
    this.tabs.openTab(RELEASE_NOTES_TAB_PATH);
    document.getElementById('extension-detail-view')?.classList.add('hidden');
    document.getElementById('editor-split-root')!.style.display = '';
    this.welcome.hide();
    this.editor.hide();
    this.untitledHint.hide();
    this.binaryView.hide();
    this.editorBanner.hide();
    this.mdPreview.hide();
    this.notebookViewer.hide();
    await this.releaseNotes.show();
    this.statusBar.setFile("What's New");
    this.statusBar.setInternalPage('Release Notes');
    const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
    if (previewBtn) previewBtn.style.display = 'none';
    this.updateRunButtonForActiveTab();
    if (markShown) {
      try {
        localStorage.setItem(RELEASE_NOTES_STORAGE_KEY, await this.releaseNotes.getCurrentVersion());
      } catch {
        /* ignore localStorage failures */
      }
    }
  }

  openUrlInBrowser(url: string): void {
    const tabPath = `__nexcode_browser__:${url}`;
    this.tabs.openTab(tabPath);
    document.getElementById('extension-detail-view')?.classList.add('hidden');
    const splitRoot = document.getElementById('editor-split-root');
    if (splitRoot) splitRoot.style.display = '';
    this.editor.hide();
    this.untitledHint.hide();
    this.binaryView.hide();
    this.releaseNotes.hide();
    this.mdPreview.hide();
    this.notebookViewer.hide();
    this.welcome.hide();
    this.browserView.show(url);
    this.statusBar.setFile(url);
    this.statusBar.setLanguage('Browser');
    this.updateBreadcrumbs(null);
  }

  async showTextTab(path: string, content: string, checkUnicode = false): Promise<void> {
    if (this.tabs.getActivePath() !== path) return;
    this.welcome.hide();
    this.releaseNotes.hide();
    this.binaryView.hide();
    this.browserView.hide();
    this.statusBar.restoreTextEditor(this.deps.getSettings());
    this.statusBar.setEncoding('UTF-8');
    this.statusBar.setEol(content.includes('\r\n') ? 'CRLF' : 'LF');
    this.updateRunButtonForActiveTab();
    this.editor.show();
    await this.editor.openFile(path, content);
    this.statusBar.setFile(path);
    this.updateBreadcrumbs(path);
    void this.deps.refreshOutline();

    // Auto-update Markdown preview if it is open
    const isMarkdown = /\.md$/i.test(path);
    const isNotebook = /\.ipynb$/i.test(path);
    const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
    if (previewBtn) previewBtn.style.display = isMarkdown ? '' : 'none';
    if (isMarkdown && this.mdPreview.isVisible()) {
      const filename = path.split(/[\/\\]/).pop() ?? '';
      // editor.show() above revealed Monaco again; hide it so the minimap stays off the preview
      this.mdPreview.show(content, filename, path);
    } else if (!isMarkdown) {
      this.mdPreview.hide();
    }

    if (isNotebook && !this.notebookRawFiles.has(path)) {
      const filename = path.split(/[\/\\]/).pop() ?? path;
      this.notebookViewer.show(content, filename);
    } else {
      this.notebookViewer.hide();
    }

    if (checkUnicode && hasManyInvisibleCharacters(content) && !this.unicodeHighlightDisabled) {
      this.editor.setUnicodeHighlight(true);
      this.editorBanner.showInvisibleUnicodeWarning(() => {
        this.unicodeHighlightDisabled = true;
        this.editor.setUnicodeHighlight(false);
      });
    } else if (!checkUnicode || this.unicodeHighlightDisabled) {
      this.editorBanner.hide();
    }
    this.updateUntitledHint(path);
  }

  showBinaryTab(path: string): void {
    const meta = this.docs.binaryMeta.get(path);
    if (!meta) return;

    this.releaseNotes.hide();
    this.editor.hide();
    this.editorBanner.hide();
    this.binaryView.show({
      path,
      size: meta.size,
      mediaKind: meta.mediaKind,
      mediaUrl: meta.mediaUrl,
      dataBase64: meta.dataBase64,
      onOpenAnyway: () => {
        this.docs.forceTextOpen.add(path);
        void this.deps.openAsText(path);
      },
    });
    this.statusBar.setBinaryPreview(this.binaryStatusLabel(path, meta.mediaKind));
    this.updateRunButtonForActiveTab();
  }

  private binaryStatusLabel(path: string, mediaKind: MediaKind): string {
    if (mediaKind === 'image') return 'Image';
    if (mediaKind === 'video') return 'Video';
    if (mediaKind === 'audio') return 'Audio';
    if (mediaKind === 'pdf') return 'PDF';
    const ext = path.split('.').pop()?.toLowerCase() ?? '';
    if (ext) return ext.toUpperCase();
    return 'Binary';
  }

  updateRunButtonForActiveTab(): void {
    const path = this.tabs.getActivePath();
    const btn = document.getElementById('btn-run') as HTMLButtonElement | null;
    if (!btn) return;
    const isExtensionPage = Boolean(path?.startsWith('__nexcode_extension__/'));
    const isVirtual = isVirtualUntitledPath(path);
    const isInternal = this.releaseNotes.isReleaseNotesPath(path) || isExtensionPage || isVirtual;
    const isBinary = Boolean(path && this.docs.isBinaryView(path));
    btn.disabled = isInternal || isBinary;
    btn.classList.toggle('is-disabled', isInternal || isBinary);
    btn.title = isExtensionPage
      ? 'Cannot run extension details'
      : isVirtual
        ? 'Save this file before running'
        : isInternal
          ? 'Cannot run internal pages'
          : isBinary
            ? 'Cannot run binary files'
            : 'Run file (F5)';
  }

  updateUntitledHint(activePath: string | null = this.tabs.getActivePath()): void {
    if (
      !activePath ||
      !isUntitledFilePath(activePath) ||
      this.dismissedUntitledHints.has(activePath) ||
      this.mdPreview.isVisible() ||
      (this.editor.getContent(activePath) ?? '').length > 0
    ) {
      this.untitledHint.hide();
      return;
    }
    this.untitledHint.show();
  }

  openUntitledAsMarkdown(): void {
    const active = this.tabs.getActivePath();
    if (!active) return;
    this.dismissedUntitledHints.add(active);
    this.untitledHint.hide();
    this.editor.setActiveLanguage('markdown');
    this.statusBar.setLanguage('markdown');
    const previewBtn = document.getElementById('btn-md-preview') as HTMLButtonElement | null;
    if (previewBtn) previewBtn.style.display = '';
    const content = this.editor.getContent(active) ?? '';
    const name = active.split(/[/\\]/).pop() ?? 'Untitled';
    this.mdPreview.toggle(content, name, active);
  }
}

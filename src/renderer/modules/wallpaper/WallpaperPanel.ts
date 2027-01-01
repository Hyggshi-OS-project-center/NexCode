import type { WallpaperSettings } from '../../../shared/types';
import { deleteWallpaperFile, listWallpaperFiles, saveWallpaperFile, youtubeId } from './WallpaperEngine';
import { getExtensionWallpapers } from './extensionWallpapers';

const DEFAULTS: WallpaperSettings = { enabled: false, type: 'gradient', speed: 1, sound: false, focusMode: true, uiOpacity: 0.92 };
const BUILT_IN = [['gradient', 'Dynamic gradient'], ['particles', 'Particles'], ['rain', 'Neon rain']] as const;

export class WallpaperPanel {
  constructor(
    private host: HTMLElement,
    private read: () => WallpaperSettings | undefined,
    private write: (next: WallpaperSettings) => Promise<void>,
  ) {
    window.addEventListener('nx-wallpaper-file', () => void this.render());
  }

  private async set(patch: Partial<WallpaperSettings>): Promise<void> {
    await this.write({ ...DEFAULTS, ...this.read(), ...patch });
    await this.render();
  }

  async render(): Promise<void> {
    const files = await listWallpaperFiles().catch(() => []);
    const w = { ...DEFAULTS, ...this.read() };
    const root = document.createElement('div');
    root.className = 'wp-panel';

    const button = (text: string, run: () => void, className = 'wp-item') => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = className;
      el.textContent = text;
      el.addEventListener('click', run);
      return el;
    };
    const item = (label: string, patch: Partial<WallpaperSettings>, active: boolean) => {
      const el = button(label, () => void this.set({ ...patch, enabled: true }));
      el.setAttribute('aria-pressed', String(w.enabled && active));
      el.title = label;
      return el;
    };
    const heading = (text: string) => Object.assign(document.createElement('h4'), { textContent: text });

    const input = Object.assign(document.createElement('input'), {
      type: 'file', hidden: true, accept: 'video/mp4,video/webm,image/gif,image/png,image/jpeg,image/webp',
    });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file) void saveWallpaperFile(file).then(key => this.set({ type: 'media', source: key, enabled: true }));
    });
    root.append(
      button(w.enabled ? 'Turn wallpaper off' : 'Turn wallpaper on', () => void this.set({ enabled: !w.enabled }), 'wp-action'),
      button('Upload video or image', () => input.click(), 'wp-action'),
      input,
      heading('Your uploads'),
    );

    if (!files.length) root.append(Object.assign(document.createElement('p'), { textContent: 'Nothing uploaded yet. Uploads are kept here so you can use them again.' }));
    for (const { key, name } of files) {
      const source = key === 'file' ? undefined : key;
      const row = document.createElement('div');
      row.className = 'wp-row';
      const remove = button('Delete', () => {
        // click twice to delete
        if (remove.textContent === 'Delete') { remove.textContent = 'Confirm'; return; }
        void deleteWallpaperFile(key).then(() =>
          w.type === 'media' && w.source === source ? this.set({ type: 'gradient', source: undefined }) : this.render());
      }, 'wp-delete');
      row.append(item(name, { type: 'media', source }, w.type === 'media' && w.source === source), remove);
      root.append(row);
    }

    const links: string[] = JSON.parse(localStorage.getItem('nx-wallpaper-youtube') ?? '[]');
    const saveLinks = (next: string[]) => localStorage.setItem('nx-wallpaper-youtube', JSON.stringify(next));
    const link = Object.assign(document.createElement('input'), { type: 'url', placeholder: 'Paste a YouTube link' });
    const error = document.createElement('p');
    const add = () => {
      const id = youtubeId(link.value.trim());
      if (!id) { error.textContent = 'That is not a YouTube video link.'; return; }
      saveLinks([...new Set([id, ...links])]);
      void this.set({ type: 'youtube', source: id, enabled: true });
    };
    link.addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
    root.append(heading('YouTube'), link, button('Use link', add, 'wp-action'), error);
    for (const id of links) {
      const row = document.createElement('div');
      row.className = 'wp-row';
      row.append(
        item(`youtu.be/${id}`, { type: 'youtube', source: id }, w.type === 'youtube' && w.source === id),
        button('Delete', () => {
          saveLinks(links.filter(other => other !== id));
          void (w.type === 'youtube' && w.source === id ? this.set({ type: 'gradient', source: undefined }) : this.render());
        }, 'wp-delete'),
      );
      root.append(row);
    }

    root.append(heading('Built in'));
    for (const [type, label] of BUILT_IN) root.append(item(label, { type, source: undefined }, w.type === type));

    const extensions = getExtensionWallpapers();
    if (extensions.length) root.append(heading('From extensions'));
    for (const x of extensions) root.append(item(x.label, { type: 'media', source: x.id }, w.source === x.id));

    this.host.replaceChildren(root);
  }
}

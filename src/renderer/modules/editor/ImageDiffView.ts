/** Side-by-side comparison of two versions of an image, like VS Code. */
export class ImageDiffView {
  private el: HTMLElement | null = null;
  private path = '';

  show(path: string, before: string | null, after: string | null): void {
    this.hide();
    const root = document.createElement('div');
    root.style.cssText = 'position:absolute;inset:0;z-index:6;display:flex;background:var(--bg-editor);';
    for (const [label, src] of [['Original', before], ['Modified', after]] as const) {
      const pane = document.createElement('figure');
      pane.style.cssText = 'flex:1;min-width:0;min-height:0;margin:0;padding:12px;display:flex;flex-direction:column;gap:8px;border-right:1px solid rgba(128,128,128,.4);';
      const caption = document.createElement('figcaption');
      caption.textContent = label;
      pane.append(caption);
      if (src) {
        const img = document.createElement('img');
        img.src = src;
        img.alt = label;
        img.style.cssText = 'flex:1;min-height:0;width:100%;object-fit:contain;';
        img.addEventListener('load', () => { caption.textContent = `${label} · ${img.naturalWidth} × ${img.naturalHeight}`; });
        pane.append(img);
      } else {
        pane.append(Object.assign(document.createElement('p'), { textContent: 'No file in this version.' }));
      }
      root.append(pane);
    }
    document.getElementById('editor-container')!.append(root);
    this.el = root;
    this.path = path;
  }

  /** Remove the view when the active tab is not this image. */
  hideUnless(activePath: string | null): void {
    if (activePath !== this.path) this.hide();
  }

  hide(): void {
    this.el?.remove();
    this.el = null;
    this.path = '';
  }
}

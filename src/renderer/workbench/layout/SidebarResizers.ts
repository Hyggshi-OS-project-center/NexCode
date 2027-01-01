/** Drag handles for the primary and secondary sidebars. */
export class SidebarResizers {
  constructor(private readonly onResize: () => void) {}

  bind(): void {
    this.bindPrimary();
    this.bindSecondary();
    this.sync();
  }

  private getSidebarWidth(): number {
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (!shell) return 280;
    const raw = getComputedStyle(shell).getPropertyValue('--sidebar-width').trim();
    const parsed = Number.parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : 280;
  }

  private setSidebarWidth(width: number): void {
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (!shell) return;
    const clamped = Math.max(200, Math.min(width, 520));
    shell.style.setProperty('--sidebar-width', `${clamped}px`);
    requestAnimationFrame(() => this.onResize());
  }

  sync(): void {
    const shell = document.querySelector('.app-shell');
    const resizer = document.getElementById('sidebar-resizer');
    const collapsed = shell?.classList.contains('sidebar-collapsed') ?? false;
    resizer?.classList.toggle('hidden', collapsed);
  }

  private bindPrimary(): void {
    const resizer = document.getElementById('sidebar-resizer');
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (!resizer || !shell) return;

    let dragging = false;
    let lastX = 0;

    const stopDragging = (): void => {
      if (!dragging) return;
      dragging = false;
      resizer.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    resizer.addEventListener('mousedown', (e: MouseEvent) => {
      if (shell.classList.contains('sidebar-collapsed')) return;
      dragging = true;
      lastX = e.clientX;
      resizer.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      e.preventDefault();
    });

    document.addEventListener('mousemove', (e: MouseEvent) => {
      if (!dragging) return;
      const nextWidth = this.getSidebarWidth() + (e.clientX - lastX);
      lastX = e.clientX;
      this.setSidebarWidth(nextWidth);
    });

    document.addEventListener('mouseup', stopDragging);
    window.addEventListener('blur', stopDragging);
  }

  private getSecondarySidebarWidth(): number {
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (!shell) return 340;
    const raw = getComputedStyle(shell).getPropertyValue('--sidebar-secondary-width').trim();
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 340;
  }

  private setSecondarySidebarWidth(width: number): void {
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (!shell) return;
    const maxWidth = Math.max(400, Math.floor(window.innerWidth * 0.7));
    const clamped = Math.max(260, Math.min(maxWidth, Math.round(width)));
    shell.style.setProperty('--sidebar-secondary-width', `${clamped}px`);
    requestAnimationFrame(() => this.onResize());
  }

  private bindSecondary(): void {
    const resizer = document.getElementById('sidebar-secondary-resizer');
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (!resizer || !shell) return;

    let dragging = false;
    let lastX = 0;

    const stopDragging = (): void => {
      if (!dragging) return;
      dragging = false;
      resizer.classList.remove('dragging');
      shell.classList.remove('is-resizing-secondary');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    resizer.addEventListener('mousedown', (e: MouseEvent) => {
      if (!shell.classList.contains('sidebar-secondary-open')) return;
      dragging = true;
      lastX = e.clientX;
      resizer.classList.add('dragging');
      shell.classList.add('is-resizing-secondary');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      e.preventDefault();
    });

    document.addEventListener('mousemove', (e: MouseEvent) => {
      if (!dragging) return;
      // Moving mouse left increases the right sidebar width.
      const nextWidth = this.getSecondarySidebarWidth() + (lastX - e.clientX);
      lastX = e.clientX;
      this.setSecondarySidebarWidth(nextWidth);
    });

    document.addEventListener('mouseup', stopDragging);
    window.addEventListener('blur', stopDragging);
  }
}

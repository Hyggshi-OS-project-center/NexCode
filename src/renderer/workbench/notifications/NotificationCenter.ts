export class NotificationCenter {
  private items: Array<{ id: number; level: 'info' | 'warn' | 'error'; message: string; time: string }> = [];
  private seq = 1;

  push(message: string, level: 'info' | 'warn' | 'error' = 'info'): void {
    const clean = message.trim();
    if (!clean) return;
    const now = new Date();
    const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    this.items.unshift({ id: this.seq++, level, message: clean, time });
    if (this.items.length > 50) this.items.length = 50;
    this.render();
  }

  private render(): void {
    const badge = document.getElementById('status-notifications-badge');
    const btn = document.getElementById('status-notifications');
    const title = document.getElementById('notifications-title');
    const list = document.getElementById('notifications-list');
    const count = this.items.length;

    if (badge) {
      if (count > 0) {
        badge.textContent = count > 99 ? '99+' : String(count);
        badge.classList.remove('hidden');
      } else {
        badge.textContent = '';
        badge.classList.add('hidden');
      }
    }
    if (btn) {
      btn.title = count > 0 ? `${count} ${count === 1 ? 'Notification' : 'Notifications'}` : 'No Notifications';
    }
    if (title) {
      title.textContent = count > 0 ? `NOTIFICATIONS (${count})` : 'NO NEW NOTIFICATIONS';
    }
    if (!list) return;

    if (count === 0) {
      list.innerHTML = `<div class="notifications-empty">No new notifications.</div>`;
      return;
    }

    list.innerHTML = '';
    for (const item of this.items) {
      const row = document.createElement('div');
      row.className = `notification-item ${item.level}`;
      const dot = document.createElement('span');
      dot.className = 'notification-dot';
      const body = document.createElement('div');
      body.className = 'notification-body';
      const text = document.createElement('div');
      text.textContent = item.message;
      const meta = document.createElement('div');
      meta.className = 'notification-time';
      meta.textContent = item.time;
      body.appendChild(text);
      body.appendChild(meta);
      row.appendChild(dot);
      row.appendChild(body);
      list.appendChild(row);
    }
  }

  /** Wires the status bar bell and the notifications panel. */
  bind(): void {
    const bellBtn = document.getElementById('status-notifications');
    const panel = document.getElementById('notifications-panel');
    const clearBtn = document.getElementById('notifications-clear');
    const closeBtn = document.getElementById('notifications-close');

    this.render();

    bellBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      panel?.classList.toggle('hidden');
    });
    clearBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.items = [];
      this.render();
    });
    closeBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      panel?.classList.add('hidden');
    });
    document.addEventListener('mousedown', (e) => {
      if (!panel || panel.classList.contains('hidden')) return;
      const target = e.target as Node;
      if (panel.contains(target) || bellBtn?.contains(target)) return;
      panel.classList.add('hidden');
    });
  }
}

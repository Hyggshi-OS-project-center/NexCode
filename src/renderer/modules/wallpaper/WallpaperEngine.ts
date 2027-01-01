import type { WallpaperSettings } from '../../../shared/types';
import { getExtensionWallpaper } from './extensionWallpapers';

const DB = 'nexcode-wallpaper';
function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('media');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('media', mode);
      const req = run(tx.objectStore('media'));
      tx.oncomplete = () => { open.result.close(); resolve(req.result); };
      tx.onerror = () => reject(tx.error);
    };
  });
}
export async function saveWallpaperFile(file: File): Promise<string> {
  const key = `lib:${Date.now()}`;
  await store('readwrite', s => s.put(file, key));
  return key;
}
/** Extract the video id from youtube.com, youtu.be, shorts or live links. */
export const youtubeId = (link: string) =>
  /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})/.exec(link)?.[1];
export const deleteWallpaperFile = (key: string) => store('readwrite', s => s.delete(key));
export async function listWallpaperFiles(): Promise<{ key: string; name: string }[]> {
  const keys = (await store('readonly', s => s.getAllKeys())) as string[];
  return Promise.all(keys.map(async key => ({
    key, name: (await store<File>('readonly', s => s.get(key))).name,
  })));
}

/** Wallpaper layer that sits BELOW .app-shell, so menus and notifications are never covered. */
export class WallpaperEngine {
  private layer = document.createElement('div');
  private cfg?: WallpaperSettings;
  private raf = 0;
  private url = '';
  private typing = false;
  private token = 0;
  private busy = 0;

  constructor() {
    this.layer.id = 'nx-wallpaper';
    this.layer.setAttribute('aria-hidden', 'true');
    document.body.prepend(this.layer);
    const sync = () => this.sync();
    // Freeze while typing, scrolling or clicking; resume after 1.5 s idle
    for (const type of ['keydown', 'wheel', 'pointerdown']) {
      document.addEventListener(type, () => this.hold(), { capture: true, passive: true });
    }
    // Freeze while the main thread is busy (large files, project folder scans)
    if (PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      new PerformanceObserver(() => this.hold(3000)).observe({ entryTypes: ['longtask'] });
    }
    window.addEventListener('focus', sync);
    window.addEventListener('blur', sync);
    document.addEventListener('visibilitychange', sync);
    // Focus Mode: hide while typing code, restore when leaving the editor
    document.addEventListener('keydown', e => {
      if (!this.typing && (e.target as Element).closest?.('.monaco-editor')) { this.typing = true; this.sync(); }
    }, true);
    document.addEventListener('focusin', e => {
      if (this.typing && !(e.target as Element).closest?.('.monaco-editor')) { this.typing = false; this.sync(); }
    });
  }

  async apply(cfg: WallpaperSettings | undefined, reducedMotion = false, force = false): Promise<void> {
    const next = cfg && { ...cfg, speed: reducedMotion ? 0 : cfg.speed };
    if (!force && JSON.stringify(next) === JSON.stringify(this.cfg)) return;
    this.cfg = next;
    const token = ++this.token;
    cancelAnimationFrame(this.raf);
    this.layer.replaceChildren();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = '';
    const on = !!next?.enabled;
    document.body.classList.toggle('has-wallpaper', on);
    document.body.style.setProperty('--nx-ui-opacity', String(next?.uiOpacity ?? 0.92));
    if (!on || !next) return;
    this.layer.className = next.type;

    if (next.type === 'media') {
      const file: Blob | undefined = (next.source && getExtensionWallpaper(next.source)?.blob)
        || await store<File | undefined>('readonly', s => s.get(next.source ?? 'file')).catch(() => undefined);
      if (!file || token !== this.token) return;
      this.url = URL.createObjectURL(file);
      const video = file.type.startsWith('video/');
      const el = document.createElement(video ? 'video' : 'img');
      el.src = this.url;
      if (el instanceof HTMLVideoElement) { el.loop = true; el.muted = !next.sound; el.playsInline = true; }
      this.layer.append(el);
    } else if (next.type === 'youtube' && /^[\w-]{11}$/.test(next.source ?? '')) {
      const frame = document.createElement('iframe');
      const id = next.source!;
      frame.allow = 'autoplay; encrypted-media';
      frame.tabIndex = -1;
      frame.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=${next.sound ? 0 : 1}&loop=1&playlist=${id}&controls=0&playsinline=1&enablejsapi=1`;
      frame.addEventListener('load', () => this.sync());
      this.layer.append(frame);
    } else if (next.type === 'particles' || next.type === 'rain') {
      this.draw(next.type === 'rain', next.speed);
    }
    this.sync();
  }

  private hold(ms = 1500): void {
    if (!this.cfg?.enabled) return;
    const wasIdle = !this.busy;
    window.clearTimeout(this.busy);
    this.busy = window.setTimeout(() => { this.busy = 0; this.sync(); }, ms);
    if (wasIdle) this.sync();
  }

  private paused(): boolean {
    return !!this.busy || document.hidden || !document.hasFocus() || (!!this.cfg?.focusMode && this.typing);
  }

  private sync(): void {
    const paused = this.paused();
    this.layer.classList.toggle('paused', paused || this.cfg?.speed === 0);
    this.layer.classList.toggle('off', !!this.cfg?.focusMode && this.typing);
    // YouTube draws controls over a paused video, so pause only when hidden or in Focus Mode
    const frame = this.layer.querySelector('iframe');
    if (frame) {
      const stop = document.hidden || this.cfg?.speed === 0 || (!!this.cfg?.focusMode && this.typing);
      const send = (func: string, args: unknown[] = []) => frame.contentWindow?.postMessage(
        JSON.stringify({ event: 'command', func, args }), 'https://www.youtube-nocookie.com');
      send('setPlaybackRate', [this.cfg?.speed || 1]);
      send(stop ? 'pauseVideo' : 'playVideo');
      return;
    }
    const video = this.layer.querySelector('video');
    if (!video) return;
    video.playbackRate = this.cfg?.speed || 1;
    if (paused || this.cfg?.speed === 0) video.pause();
    else void video.play().catch(() => undefined);
  }

  private draw(rain: boolean, speed: number): void {
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d')!;
    this.layer.append(canvas);
    const dots = Array.from({ length: rain ? 140 : 70 }, () => [Math.random(), Math.random(), 0.4 + Math.random()]);
    let last = 0;
    let drawn = false;
    const frame = (t: number) => {
      this.raf = requestAnimationFrame(frame);
      const resized = canvas.width !== innerWidth || canvas.height !== innerHeight;
      // cap at about 24 FPS; stop completely while the IDE is inactive
      if (t - last < 41 || (drawn && !resized && (this.paused() || !speed))) return;
      last = t;
      drawn = true;
      if (resized) { canvas.width = innerWidth; canvas.height = innerHeight; }
      g.clearRect(0, 0, canvas.width, canvas.height);
      dots.forEach(([x, y, z], i) => {
        const px = x * canvas.width, py = y * canvas.height;
        g.fillStyle = i % 3 ? '#35e0ff' : '#ff4fd8';
        g.fillRect(px, py, rain ? 1.5 : z * 3, rain ? z * 22 : z * 3);
        dots[i][1] = (y + (rain ? 0.014 : -0.0012) * z * speed + 1) % 1;
      });
    };
    this.raf = requestAnimationFrame(frame);
  }
}

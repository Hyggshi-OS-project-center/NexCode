/**
 * Welcome screen shown as an internal editor tab.
 */
export const WELCOME_TAB_PATH = 'nexcode://welcome';

export interface WelcomeScreenHandlers {
  onShowCommands: () => void;
  onToggleTerminal: () => void;
  onStartDebugging: () => void;
  onNewFile: () => void;
}

export class WelcomeScreen {
  private container: HTMLElement;
  private onShowCommands: () => void;
  private onToggleTerminal: () => void;
  private onStartDebugging: () => void;
  private onNewFile: () => void;

  constructor(containerId: string, handlers: WelcomeScreenHandlers) {
    this.container = document.getElementById(containerId)!;
    this.onShowCommands = handlers.onShowCommands;
    this.onToggleTerminal = handlers.onToggleTerminal;
    this.onStartDebugging = handlers.onStartDebugging;
    this.onNewFile = handlers.onNewFile;
    this.render();
    this.container.addEventListener('dblclick', (event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.welcome-command-row')) return;
      this.onNewFile();
    });
  }

  private render(): void {
    this.container.innerHTML = `
      <div class="welcome-content">
        <div class="welcome-logo" aria-hidden="true">
          <svg viewBox="0 0 256 256" width="192" height="192" fill="none">
            <defs>
              <linearGradient id="nexcode-welcome-bg" x1="0" y1="0" x2="256" y2="256" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#1d3544"/>
                <stop offset="50%" stop-color="#282b47"/>
                <stop offset="100%" stop-color="#2b2042"/>
              </linearGradient>
              <linearGradient id="nexcode-welcome-outer" x1="72" y1="52" x2="184" y2="204" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#388bfd" stop-opacity="0.72"/>
                <stop offset="100%" stop-color="#2457a6" stop-opacity="0.62"/>
              </linearGradient>
              <linearGradient id="nexcode-welcome-inner" x1="92" y1="80" x2="164" y2="176" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#58a6ff" stop-opacity="0.58"/>
                <stop offset="100%" stop-color="#3b7cd4" stop-opacity="0.45"/>
              </linearGradient>
            </defs>
            <rect width="256" height="256" rx="54" fill="url(#nexcode-welcome-bg)"/>
            <path fill="url(#nexcode-welcome-outer)" d="M128 46 L194 128 L128 210 L62 128 Z"/>
            <path fill="url(#nexcode-welcome-inner)" d="M128 76 L166 128 L128 180 L90 128 Z"/>
          </svg>
        </div>

        <div class="welcome-command-list" role="list">
          <button type="button" class="welcome-command-row" data-action="commands">
            <span class="welcome-command-left">
              <svg class="welcome-command-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M2.5 4h11M2.5 8h8M2.5 12h6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
              </svg>
              <span class="welcome-command-label">Show All Commands</span>
            </span>
            <span class="welcome-command-keys" aria-hidden="true">
              <kbd>Ctrl</kbd><span class="welcome-key-sep">+</span><kbd>Shift</kbd><span class="welcome-key-sep">+</span><kbd>P</kbd>
            </span>
          </button>

          <button type="button" class="welcome-command-row" data-action="terminal">
            <span class="welcome-command-left">
              <svg class="welcome-command-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <rect x="2" y="2.75" width="12" height="10.5" rx="1.5" stroke="currentColor" stroke-width="1.25"/>
                <path d="M4.75 6.25L7 8l-2.25 1.75M8.25 9.75h2.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              <span class="welcome-command-label">Toggle Terminal</span>
            </span>
            <span class="welcome-command-keys" aria-hidden="true">
              <kbd>Ctrl</kbd><span class="welcome-key-sep">+</span><kbd>\`</kbd>
            </span>
          </button>

          <button type="button" class="welcome-command-row" data-action="debug">
            <span class="welcome-command-left">
              <svg class="welcome-command-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M5 3.4L12.2 8 5 12.6V3.4Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/>
              </svg>
              <span class="welcome-command-label">Start Debugging</span>
            </span>
            <span class="welcome-command-keys" aria-hidden="true">
              <kbd>F5</kbd>
            </span>
          </button>
        </div>
      </div>
    `;

    this.container.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        if (action === 'commands') this.onShowCommands();
        if (action === 'terminal') this.onToggleTerminal();
        if (action === 'debug') this.onStartDebugging();
      });
    });
  }

  show(): void {
    this.container.classList.remove('hidden');
  }

  hide(): void {
    this.container.classList.add('hidden');
  }
}

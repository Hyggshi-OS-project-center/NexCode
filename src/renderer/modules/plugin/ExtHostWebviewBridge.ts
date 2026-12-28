/**
 * ExtHostWebviewBridge — connects events from the Node.js Extension Host process
 * to sandboxed renderer iframes with an injected `acquireVsCodeApi()` shim.
 */
let initialized = false;
const webviewFrames = new Map<string, HTMLIFrameElement>();
const webviewHtmlCache = new Map<string, string>();
const registeredViews = new Set<string>();

function buildVsCodeThemeCss(): string {
  const cs = getComputedStyle(document.documentElement);
  const pick = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  const bgEditor = pick('--bg-editor', '#1e1e1e');
  const bgSidebar = pick('--bg-sidebar', '#252526');
  const bgPanel = pick('--bg-panel', bgSidebar);
  const bgInput = pick('--bg-input', '#3c3c3c');
  const bgHover = pick('--bg-hover', 'rgba(255,255,255,0.08)');
  const bgSelected = pick('--bg-selected', '#37373d');
  const fg = pick('--text-primary', '#cccccc');
  const fgMuted = pick('--text-secondary', '#969696');
  const border = pick('--border', '#3c3c3c');
  const accent = pick('--accent-primary', pick('--accent', '#0078d4'));
  const danger = pick('--danger', '#f14c4c');
  const warning = pick('--warning', '#cca700');
  const success = pick('--success', '#89d185');

  return `<style id="nexcode-vscode-theme-vars">
:root {
  --vscode-editor-background: ${bgEditor};
  --vscode-editor-foreground: ${fg};
  --vscode-sideBar-background: ${bgSidebar};
  --vscode-sideBar-foreground: ${fg};
  --vscode-panel-background: ${bgPanel};
  --vscode-foreground: ${fg};
  --vscode-descriptionForeground: ${fgMuted};
  --vscode-disabledForeground: ${fgMuted};
  --vscode-input-background: ${bgInput};
  --vscode-input-foreground: ${fg};
  --vscode-input-border: ${border};
  --vscode-input-placeholderForeground: ${fgMuted};
  --vscode-button-background: ${accent};
  --vscode-button-foreground: #ffffff;
  --vscode-widget-border: ${border};
  --vscode-panel-border: ${border};
  --vscode-focusBorder: ${accent};
  --vscode-list-hoverBackground: ${bgHover};
  --vscode-list-activeSelectionBackground: ${bgSelected};
  --vscode-list-activeSelectionForeground: ${fg};
  --vscode-errorForeground: ${danger};
  --vscode-editorWarning-foreground: ${warning};
  --vscode-testing-iconPassed: ${success};
  --vscode-textLink-foreground: ${accent};
  --vscode-font-family: var(--font-ui, "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif);
}
html, body {
  background-color: ${bgSidebar} !important;
  color: ${fg} !important;
  margin: 0;
  padding: 0;
  height: 100%;
  overflow: hidden;
}
</style>`;
}

function injectVsCodeApiShim(html: string, viewId: string): string {
  const themeStyle = buildVsCodeThemeCss();
  const shimScript = `${themeStyle}
<script>
(function() {
  const VIEW_ID = ${JSON.stringify(viewId)};
  let _state = undefined;
  window.acquireVsCodeApi = function() {
    return {
      postMessage: function(message) {
        window.parent.postMessage({ __nexcodeExtWebview: true, viewId: VIEW_ID, message: message }, '*');
      },
      getState: function() { return _state; },
      setState: function(next) { _state = next; return next; }
    };
  };
})();
</script>`;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (match) => `${match}\n${shimScript}`);
  }
  return `${shimScript}\n${html}`;
}

export function initExtHostEventBridge(
  onStatusMessage?: (text: string, timeoutMs?: number) => void,
): void {
  if (initialized) return;
  if (!window.electronAPI?.onExtHostEvent) return;
  initialized = true;

  // Forward postMessage calls from sandboxed extension webview iframes to Node Extension Host
  window.addEventListener('message', (event) => {
    const data = event.data as { __nexcodeExtWebview?: boolean; viewId?: string; message?: unknown } | null;
    if (!data || !data.__nexcodeExtWebview || typeof data.viewId !== 'string') return;
    void window.electronAPI.extHostWebviewMessage?.(data.viewId, data.message);
  });

  window.electronAPI.onExtHostEvent(({ event, payload }) => {
    const data = (payload ?? {}) as Record<string, unknown>;
    switch (event) {
      case 'log': {
        const level = data.level === 'error' ? 'error' : data.level === 'warn' ? 'warn' : 'info';
        const args = Array.isArray(data.args) ? data.args : [payload];
        console[level]('[ExtHost]', ...args);
        break;
      }
      case 'statusBar': {
        const text = typeof data.text === 'string' ? data.text : '';
        const timeoutMs = typeof data.timeoutMs === 'number' ? data.timeoutMs : 3000;
        if (text) onStatusMessage?.(text, timeoutMs);
        break;
      }
      case 'showMessage': {
        const message = typeof data.message === 'string' ? data.message : '';
        const level = typeof data.level === 'string' ? data.level : 'info';
        if (message) {
          console[level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'info'](`[ExtHost:${level}]`, message);
          onStatusMessage?.(message, 4000);
        }
        break;
      }
      case 'registerWebviewView': {
        const viewId = typeof data.viewId === 'string' ? data.viewId : '';
        if (viewId) registeredViews.add(viewId);
        break;
      }
      case 'webviewHtml': {
        const viewId = typeof data.viewId === 'string' ? data.viewId : '';
        const html = typeof data.html === 'string' ? data.html : '';
        if (!viewId) break;
        const wrapped = injectVsCodeApiShim(html, viewId);
        webviewHtmlCache.set(viewId, wrapped);
        const frame = webviewFrames.get(viewId);
        if (frame) {
          frame.srcdoc = wrapped;
        }
        break;
      }
      case 'webviewPostMessage': {
        const viewId = typeof data.viewId === 'string' ? data.viewId : '';
        const frame = webviewFrames.get(viewId);
        frame?.contentWindow?.postMessage(data.message, '*');
        break;
      }
      default:
        break;
    }
  });
}

export function getRegisteredExtHostWebviewViews(): string[] {
  return [...registeredViews];
}

export async function mountExtHostWebview(viewId: string, container: HTMLElement): Promise<HTMLIFrameElement> {
  let frame = webviewFrames.get(viewId);
  if (!frame) {
    frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups allow-same-origin allow-downloads');
    frame.setAttribute('allow', 'clipboard-read; clipboard-write');
    frame.style.width = '100%';
    frame.style.height = '100%';
    frame.style.border = 'none';
    frame.style.background = 'transparent';
    webviewFrames.set(viewId, frame);
  }
  container.innerHTML = '';
  container.appendChild(frame);

  const cached = webviewHtmlCache.get(viewId);
  if (cached) {
    frame.srcdoc = cached;
  } else if (window.electronAPI.extHostResolveWebviewView) {
    const res = await window.electronAPI.extHostResolveWebviewView(viewId);
    if (res?.html) {
      const wrapped = injectVsCodeApiShim(res.html, viewId);
      webviewHtmlCache.set(viewId, wrapped);
      frame.srcdoc = wrapped;
    }
  }
  return frame;
}

import { escapeHtml } from '../../utils/escapeHtml';

export interface ProblemMarkerLike {
  severity: number;
  message: string;
  source?: string;
  startLineNumber: number;
  startColumn: number;
  resource: {
    scheme: string;
    fsPath?: string;
    path?: string;
    toString(): string;
  };
}

export interface ProblemsPanelDeps {
  getAllMarkers: () => ProblemMarkerLike[];
  getActivePath: () => string | null;
  openFile: (filePath: string) => Promise<void>;
  revealLine: (line: number, col: number) => void;
}

/** Populate the PROBLEMS panel and status bar counts from Monaco's live model markers. */
export function refreshProblemsPanel(deps: ProblemsPanelDeps): void {
  const container = document.getElementById('problems-container');
  const allMarkers = deps.getAllMarkers();

  let errorCount = 0;
  let warningCount = 0;
  for (const m of allMarkers) {
    if (m.severity === 8) errorCount += 1;
    else if (m.severity === 4) warningCount += 1;
  }

  const total = allMarkers.length;
  const tabBtn = document.getElementById('tab-problems');
  if (tabBtn) {
    tabBtn.textContent = total > 0 ? `PROBLEMS (${total})` : 'PROBLEMS';
  }

  const statusProblemsBtn = document.getElementById('status-problems');
  const errSpan = document.getElementById('status-problems-errors');
  const warnSpan = document.getElementById('status-problems-warnings');
  if (errSpan) errSpan.textContent = `⊗ ${errorCount}`;
  if (warnSpan) warnSpan.textContent = `△ ${warningCount}`;
  if (statusProblemsBtn) {
    statusProblemsBtn.classList.toggle('has-errors', errorCount > 0);
    statusProblemsBtn.classList.toggle('has-warnings', warningCount > 0);
    statusProblemsBtn.title =
      total > 0 ? `${errorCount} Errors, ${warningCount} Warnings` : 'No Problems';
  }

  if (!container) return;
  if (total === 0) {
    container.innerHTML = '<div class="problems-empty">No problems detected in the workspace.</div>';
    return;
  }

  const byFile = new Map<string, ProblemMarkerLike[]>();
  for (const m of allMarkers) {
    const filePath = m.resource.scheme === 'file' ? m.resource.fsPath || m.resource.path || m.resource.toString() : m.resource.toString();
    if (!byFile.has(filePath)) byFile.set(filePath, []);
    byFile.get(filePath)!.push(m);
  }

  let html = '';
  byFile.forEach((markers, filePath) => {
    const filename = filePath.split(/[\\/]/).pop() ?? filePath;
    html += `<div class="problems-file-label" title="${escapeHtml(filePath)}"><span>${escapeHtml(filename)}</span><span class="problems-file-count">${markers.length}</span></div>`;
    for (const m of markers) {
      const severity = m.severity === 8 ? 'error' : m.severity === 4 ? 'warning' : 'info';
      const icon = severity === 'error' ? '✖' : severity === 'warning' ? '⚠' : 'ℹ';
      const source = m.source ? `<span class="problem-source">${escapeHtml(m.source)}</span>` : '';
      html += `<div class="problem-row" data-path="${escapeHtml(filePath)}" data-line="${m.startLineNumber}" data-col="${m.startColumn}">
        <span class="problem-icon ${severity}">${icon}</span>
        <span class="problem-message" title="${escapeHtml(m.message)}">${escapeHtml(m.message)}</span>
        ${source}
        <span class="problem-location">[${m.startLineNumber}, ${m.startColumn}]</span>
      </div>`;
    }
  });

  container.innerHTML = html;

  container.querySelectorAll<HTMLElement>('.problem-row').forEach((row) => {
    row.addEventListener('click', () => {
      const filePath = row.dataset.path ?? '';
      const line = Number(row.dataset.line ?? 1);
      const col = Number(row.dataset.col ?? 1);
      if (filePath && filePath !== deps.getActivePath() && !filePath.startsWith('untitled:')) {
        void deps.openFile(filePath).then(() => deps.revealLine(line, col));
      } else {
        deps.revealLine(line, col);
      }
    });
  });
}

/**
 * NexCode AI Agent — Full-featured chat interface
 *
 * Features:
 * - Chat with AI agent (Gemini / OpenRouter)
 * - Session management (create, switch, delete)
 * - Settings panel for provider, API keys, models
 * - Action log tracking agent file/command operations
 * - File & image attachment support
 * - Rich markdown rendering
 * - Keyboard shortcuts (Ctrl+Enter, Shift+Enter, Ctrl+N, Ctrl+,)
 * - Auto-resize textarea
 * - Welcome screen with suggestion chips
 * - Loading / thinking indicator
 */

// =============================================================================
// State
// =============================================================================
const COMPATIBLE_PROVIDERS = new Set(['openai', 'deepseek', 'groq', 'nvidia', 'pollinations', 'custom']);
const COMPATIBLE_DEFAULTS = {
    openai: { apiKey: '', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
    deepseek: { apiKey: '', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash' },
    groq: { apiKey: '', baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-20b' },
    nvidia: { apiKey: '', baseUrl: 'https://integrate.api.nvidia.com/v1', model: 'deepseek-ai/deepseek-v4-flash' },
    pollinations: { apiKey: '', baseUrl: 'https://text.pollinations.ai/openai', model: 'openai' },
    custom: { apiKey: '', baseUrl: 'https://api.openai.com/v1', model: '' },
};

const state = {
    sessions: [],
    currentSessionId: null,
    sessionHistory: [],
    sessionHistoryIndex: -1,
    sessionFilterActive: false,
    sessionSearchQuery: '',
    messages: [],
    actions: [],
    attachments: [],
    isLoading: false,
    abortController: null,
    activeRequestId: null,
    settings: {
        provider: 'gemini',
        geminiApiKey: '',
        geminiModel: 'gemini-2.5-flash',
        claudeApiKey: '',
        claudeModel: 'claude-sonnet-4-5',
        openRouterApiKey: '',
        openRouterModel: 'openai/gpt-4o-mini',
        localAiBaseUrl: 'http://localhost:11434/v1',
        localAiModel: '',
        compatibleAiProviders: { ...COMPATIBLE_DEFAULTS },
        thinkingLevel: 'medium',
        maxTurns: 25,
    },
    editorContext: null,
    workspacePath: null,
    providerStatus: 'idle', // idle | loading | success | error
};

// =============================================================================
// DOM References
// =============================================================================
const $ = (id) => document.getElementById(id);

const dom = {
    messages: $('chat-messages'),
    input: $('agent-input'),
    sendBtn: $('btn-send'),
    form: $('agent-form'), // we'll handle submit on sendBtn click
    newSession: $('btn-new-session'),
    settingsBtn: $('btn-agent-settings'),
    settingsOverlay: $('settings-overlay'),
    settingsClose: $('btn-settings-close'),
    settingsSave: $('btn-settings-save'),
    settingsReset: $('btn-settings-reset'),
    providerSelect: $('setting-provider'),
    geminiKey: $('setting-gemini-key'),
    geminiModel: $('setting-gemini-model'),
    claudeKey: $('setting-claude-key'),
    claudeModel: $('setting-claude-model'),
    openrouterKey: $('setting-openrouter-key'),
    openrouterModel: $('setting-openrouter-model'),
    localUrl: $('setting-local-url'),
    localModel: $('setting-local-model'),
    compatibleKey: $('setting-compatible-key'),
    compatibleUrl: $('setting-compatible-url'),
    compatibleModel: $('setting-compatible-model'),
    compatibleKeyLabel: $('label-compatible-key'),
    thinkingLevel: $('setting-thinking-level'),
    toggleGeminiVis: $('toggle-gemini-vis'),
    toggleOpenrouterVis: $('toggle-openrouter-vis'),
    groupGeminiKey: $('group-gemini-key'),
    groupGeminiModel: $('group-gemini-model'),
    groupClaudeKey: $('group-claude-key'),
    groupClaudeModel: $('group-claude-model'),
    groupOpenrouterKey: $('group-openrouter-key'),
    groupOpenrouterModel: $('group-openrouter-model'),
    groupLocalUrl: $('group-local-url'),
    groupLocalModel: $('group-local-model'),
    groupCompatibleKey: $('group-compatible-key'),
    groupCompatibleUrl: $('group-compatible-url'),
    groupCompatibleModel: $('group-compatible-model'),
    maxTurns: $('setting-max-turns'),
    sessionList: $('session-list'),
    providerName: $('provider-name'),
    providerModel: $('provider-model'),
    providerStatus: $('provider-status'),
    actionLogPanel: $('action-log-panel'),
    actionLogList: $('action-log-list'),
    actionCount: $('action-count'),
    toggleActions: $('btn-toggle-actions'),
    loadingIndicator: $('loading-indicator'),
    cancelBtn: $('btn-cancel-request'),
    attachFile: $('btn-attach-file'),
    attachImage: $('btn-attach-image'),
    addEditorContext: $('btn-add-editor-context'),
    clearChat: $('btn-clear-chat'),
    filePicker: $('file-picker'),
    imagePicker: $('image-picker'),
    attachmentPreview: $('attachment-preview-area'),
    attachmentList: $('attachment-list'),
    messageTemplate: $('message-template'),
    actionItemTemplate: $('action-item-template'),
    sessionItemTemplate: $('session-item-template'),
    // Window controls
    minimizeBtn: $('btn-agent-minimize'),
    maximizeBtn: $('btn-agent-maximize'),
    closeBtn: $('btn-agent-close'),
    layout: $('agent-layout'),
    toggleSidebar: $('btn-toggle-sidebar'),
    sessionBack: $('btn-session-back'),
    sessionForward: $('btn-session-forward'),
    runPrompt: $('btn-run-prompt'),
    toggleTerminal: $('btn-toggle-terminal'),
    sessionFilter: $('btn-session-filter'),
    sessionSearch: $('btn-session-search'),
    sessionSearchRow: $('session-search-row'),
    sessionSearchInput: $('session-search-input'),
    moreWorkspaces: $('btn-more-workspaces'),
    customizations: $('btn-customizations'),
    workspaceContext: $('btn-workspace-context'),
    workspaceContextName: $('workspace-context-name'),
    workspaceLabel: $('workspace-label'),
    modelContext: $('btn-model-context'),
    tabChanges: $('tab-changes'),
    tabFiles: $('tab-files'),
    filesEmpty: $('files-empty'),
    workspaceFileList: $('workspace-file-list'),
    actionLogBar: $('action-log-bar'),
    terminalPanel: $('agent-terminal'),
    terminalOutput: $('agent-terminal-output'),
    terminalInput: $('agent-terminal-input'),
    terminalCwd: $('agent-terminal-cwd'),
    terminalClear: $('btn-terminal-clear'),
    terminalClose: $('btn-terminal-close'),
};

function getElectronAPI() {
    return window.electronAPI || null;
}

async function syncAgentWindowControls() {
    if (!dom.maximizeBtn) return;
    const maxIcon = document.getElementById('agent-icon-maximize');
    const restoreIcon = document.getElementById('agent-icon-restore');
    const api = getElectronAPI();
    if (!api || !api.isMaximized) return;
    try {
        const isMax = await api.isMaximized();
        dom.maximizeBtn.classList.toggle('is-maximized', Boolean(isMax));
        dom.maximizeBtn.title = isMax ? 'Restore' : 'Maximize';
        if (maxIcon) maxIcon.style.display = isMax ? 'none' : 'block';
        if (restoreIcon) restoreIcon.style.display = isMax ? 'block' : 'none';
    } catch {
        dom.maximizeBtn.classList.remove('is-maximized');
        dom.maximizeBtn.title = 'Maximize';
        if (maxIcon) maxIcon.style.display = 'block';
        if (restoreIcon) restoreIcon.style.display = 'none';
    }
}

function isElement(value) {
    return value instanceof HTMLElement;
}

// =============================================================================
// Utility Functions
// =============================================================================
function formatTime(date) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatRelativeTime(date) {
    const value = date instanceof Date ? date : new Date(date);
    const diffMs = Date.now() - value.getTime();
    const minutes = Math.max(1, Math.round(diffMs / 60000));
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} hrs ago`;
    const days = Math.round(hours / 24);
    return `${days} days ago`;
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str ?? '';
    return div.innerHTML;
}

function sanitizeUrl(url) {
    if (!url) return '#';
    const trimmed = String(url).trim();
    if (/^(https?:\/\/|mailto:|file:\/\/|\/|\.\/|#)/i.test(trimmed)) {
        return escapeHtml(trimmed);
    }
    return '#';
}

function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function basename(filePath) {
    if (!filePath) return '';
    const normalized = String(filePath).replace(/[\\\/]+$/, '');
    const parts = normalized.split(/[\\\/]/);
    return parts[parts.length - 1] || normalized;
}

function updateWorkspaceUi() {
    const label = state.workspacePath ? basename(state.workspacePath) : 'Select folder';
    if (dom.workspaceContextName) dom.workspaceContextName.textContent = label;
    if (dom.workspaceLabel) dom.workspaceLabel.textContent = state.workspacePath ? label : 'No workspace';
    if (dom.workspaceContext) {
        dom.workspaceContext.title = state.workspacePath
            ? `Workspace: ${state.workspacePath}`
            : 'Select workspace folder';
        dom.workspaceContext.classList.toggle('needs-workspace', !state.workspacePath);
    }
}

async function refreshWorkspaceFiles() {
    const api = getElectronAPI();
    if (!dom.workspaceFileList || !dom.filesEmpty) return;
    if (!state.workspacePath || !api?.listWorkspaceFiles) {
        dom.workspaceFileList.classList.add('hidden');
        dom.filesEmpty.classList.remove('hidden');
        return;
    }
    try {
        const result = await api.listWorkspaceFiles(state.workspacePath);
        const files = result?.files || [];
        if (files.length === 0) {
            dom.workspaceFileList.classList.add('hidden');
            dom.filesEmpty.classList.remove('hidden');
            return;
        }
        dom.workspaceFileList.innerHTML = '';
        for (const relPath of files.slice(0, 300)) {
            const row = document.createElement('div');
            row.className = 'workspace-file-item';
            row.textContent = relPath;
            row.title = relPath;
            dom.workspaceFileList.appendChild(row);
        }
        if (dom.tabFiles?.classList.contains('active')) {
            dom.filesEmpty.classList.add('hidden');
            dom.workspaceFileList.classList.remove('hidden');
        }
    } catch {
        dom.workspaceFileList.classList.add('hidden');
        dom.filesEmpty.classList.remove('hidden');
    }
}

async function refreshWorkspaceContext() {
    const api = getElectronAPI();
    if (!api?.getWorkspacePath) {
        updateWorkspaceUi();
        return null;
    }
    try {
        state.workspacePath = await api.getWorkspacePath();
        updateWorkspaceUi();
        void refreshWorkspaceFiles();
        return state.workspacePath;
    } catch (error) {
        showToast(`Workspace context error: ${error.message || error}`);
        updateWorkspaceUi();
        return null;
    }
}

async function selectWorkspaceFolder() {
    const api = getElectronAPI();
    if (!api?.openFolder) {
        showToast('Folder picker is not available');
        return null;
    }
    const folder = await api.openFolder();
    if (!folder) return state.workspacePath;
    state.workspacePath = folder;
    if (api.setWorkspacePath) {
        try {
            await api.setWorkspacePath(folder);
        } catch {
            // The selected folder is still passed directly to aiChat in this window.
        }
    }
    updateWorkspaceUi();
    void refreshWorkspaceFiles();
    showToast(`Workspace selected: ${folder}`);
    return folder;
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function getCurrentSession() {
    return state.sessions.find((session) => session.id === state.currentSessionId) || null;
}

function openActionLog(expand = true) {
    if (!dom.actionLogPanel || !dom.toggleActions) return;
    dom.actionLogPanel.classList.toggle('hidden', !expand);
    dom.toggleActions.classList.toggle('expanded', expand);
    dom.actionLogPanel.style.maxHeight = expand ? `${Math.max(dom.actionLogPanel.scrollHeight, 120)}px` : '0';
}

function setInspectorTab(tab) {
    const showingChanges = tab === 'changes';
    dom.tabChanges?.classList.toggle('active', showingChanges);
    dom.tabFiles?.classList.toggle('active', !showingChanges);
    const hasFiles = Boolean(dom.workspaceFileList && dom.workspaceFileList.children.length > 0);
    if (dom.workspaceFileList) {
        dom.workspaceFileList.classList.toggle('hidden', showingChanges || !hasFiles);
    }
    if (dom.filesEmpty) {
        dom.filesEmpty.classList.toggle('hidden', !showingChanges && hasFiles);
        const p = dom.filesEmpty.querySelector('p');
        if (p) {
            p.textContent = showingChanges
                ? 'Code changes and action results will appear here.'
                : 'Folders and files will appear here.';
        }
    }
    openActionLog(showingChanges);
}

function navigateSessionHistory(direction) {
    const nextHistoryIndex = state.sessionHistoryIndex + direction;
    if (nextHistoryIndex < 0 || nextHistoryIndex >= state.sessionHistory.length) return;
    const nextSessionId = state.sessionHistory[nextHistoryIndex];
    if (!state.sessions.some((session) => session.id === nextSessionId)) return;
    state.sessionHistoryIndex = nextHistoryIndex;
    switchSession(nextSessionId, { trackHistory: false });
}

function updateNavigationButtons() {
    if (dom.sessionBack) dom.sessionBack.disabled = state.sessionHistoryIndex <= 0;
    if (dom.sessionForward) dom.sessionForward.disabled = state.sessionHistoryIndex >= state.sessionHistory.length - 1;
}

/**
 * Simple markdown to HTML renderer.
 * Handles: code blocks, inline code, bold, italic, links, lists, headers, blockquotes, tables.
 */
function renderMarkdown(text) {
    if (!text) return '';

    let html = escapeHtml(text);

    // Code blocks (must be before inline code)
    html = html.replace(/```(\w*)\n?([\s\S]*?)```/g, (match, lang, code) => {
        const langClass = lang ? ` class="language-${escapeHtml(lang)}"` : '';
        return `<pre><code${langClass}>${code.trim()}</code></pre>`;
    });

    // Inline code
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

    // Tables
    html = html.replace(/\|(.+)\|/g, (match, content) => {
        const cells = content.split('|').map((c) => c.trim());
        // Check if it's a separator row
        if (cells.every((c) => /^:?-+:?$/.test(c))) return '';
        const isHeader = match.includes('---') || false; // heuristic
        const tag = isHeader ? 'th' : 'td';
        return `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
    });

    // Headers
    html = html.replace(/^#### (.+)$/gm, '<h4>$1</h4>');
    html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
    html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');

    // Blockquotes
    html = html.replace(/^>\s?(.+)$/gm, '<blockquote>$1</blockquote>');

    // Bold and italic
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');

    // Links (sanitized to block javascript: and other dangerous schemes)
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, linkText, url) => {
        const safeUrl = sanitizeUrl(url);
        return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${linkText}</a>`;
    });

    // Unordered lists
    html = html.replace(/^[\*\-]\s(.+)$/gm, '<li>$1</li>');
    html = html.replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>');

    // Ordered lists
    html = html.replace(/^\d+\.\s(.+)$/gm, '<li>$1</li>');
    html = html.replace(/(<li>.*<\/li>\n?)+/g, (match) => {
        if (!match.startsWith('<ul>')) {
            return '<ol>' + match + '</ol>';
        }
        return match;
    });

    // Line breaks
    html = html.replace(/\n/g, '<br>');

    // Fix nested <br> inside block elements
    html = html.replace(/<\/h1><br>/g, '</h1>');
    html = html.replace(/<\/h2><br>/g, '</h2>');
    html = html.replace(/<\/h3><br>/g, '</h3>');
    html = html.replace(/<\/h4><br>/g, '</h4>');
    html = html.replace(/<\/li><br>/g, '</li>');
    html = html.replace(/<\/blockquote><br>/g, '</blockquote>');
    html = html.replace(/<\/pre><br>/g, '</pre>');
    html = html.replace(/<\/table><br>/g, '</table>');
    html = html.replace(/<br><ul>/g, '<ul>');
    html = html.replace(/<br><ol>/g, '<ol>');

    return html;
}

// =============================================================================
// Message Rendering
// =============================================================================
function renderWelcomeScreen() {
    if (!isElement(dom.messages)) return;
    dom.messages.innerHTML = '<div class="welcome-message" aria-hidden="true"></div>';
    document.getElementById('agent-main')?.classList.remove('has-messages');
}

function addMessage(role, text, options = {}) {
    if (!isElement(dom.messages) || !dom.messageTemplate) return null;
    const { actions, timestamp = new Date(), reasoning } = options;

    // Remove typing indicator if present
    removeTypingIndicator();

    // Remove welcome screen on first message
    const welcome = dom.messages.querySelector('.welcome-message');
    if (welcome) {
        welcome.remove();
    }
    document.getElementById('agent-main')?.classList.add('has-messages');

    const template = dom.messageTemplate.content.cloneNode(true);
    const messageEl = template.querySelector('.message');
    const avatar = template.querySelector('.message-avatar');
    const sender = template.querySelector('.message-sender');
    const timeEl = template.querySelector('.message-timestamp');
    const body = template.querySelector('.message-body');
    const copyBtn = template.querySelector('.msg-action-btn');

    messageEl.classList.add(role);

    if (role === 'user') {
        avatar.textContent = 'U';
        sender.textContent = 'You';
    } else if (role === 'agent') {
        avatar.textContent = 'N';
        sender.textContent = 'NexCode Agent';
    } else if (role === 'tool') {
        avatar.textContent = '>';
        sender.textContent = 'Action';
    } else {
        avatar.textContent = 'i';
        sender.textContent = 'System';
    }

    if (timeEl) {
        timeEl.textContent = formatTime(timestamp);
    }

    let currentText = text || '';
    if (role === 'agent') {
        body.innerHTML = renderAgentMessageHtml(currentText, reasoning, actions);
    } else {
        body.textContent = currentText;
    }

    // Copy handler
    copyBtn?.addEventListener('click', () => {
        const textToCopy = role === 'agent' ? (body.dataset.rawText || currentText) : body.textContent;
        navigator.clipboard.writeText(textToCopy).then(() => {
            showToast('Copied to clipboard');
        });
    });

    dom.messages.appendChild(messageEl);
    scrollToBottom();

    // Track actions if provided
    if (actions && actions.length > 0) {
        actions.forEach((action) => addAction(action));
    }

    return { messageEl, body };
}

function renderAgentMessageHtml(text, reasoning, actions) {
    const parts = [];
    if (reasoning && reasoning.trim()) {
        parts.push(
            `<details class="reasoning-block"><summary>Thinking</summary><div class="reasoning-content">${escapeHtml(reasoning.trim())}</div></details>`,
        );
    }
    if (text) {
        parts.push(renderMarkdown(text));
    }
    if (Array.isArray(actions)) {
        for (const action of actions) {
            if (action.type === 'generate_image' && action.imageDataUrl && String(action.imageDataUrl).startsWith('data:image/')) {
                parts.push(
                    `<div class="generated-image-preview"><img src="${escapeHtml(action.imageDataUrl)}" alt="${escapeHtml(action.imagePrompt || 'Generated image')}"></div>`,
                );
            }
        }
    }
    return parts.join('');
}

function addTypingIndicator() {
    if (!isElement(dom.messages)) return;
    removeTypingIndicator();
    const typingEl = document.createElement('div');
    typingEl.className = 'typing-indicator';
    typingEl.id = 'typing-indicator';
    typingEl.innerHTML = `
        <div class="typing-dot"></div>
        <div class="typing-dot"></div>
        <div class="typing-dot"></div>
    `;
    dom.messages.appendChild(typingEl);
    scrollToBottom();
}

function removeTypingIndicator() {
    const existing = document.getElementById('typing-indicator');
    if (existing) existing.remove();
}

/**
 * This window is a fully autonomous agent (no diff-review UI like the main
 * IDE window), so write_file / delete_file actions are applied to disk
 * immediately once the agent proposes them, then validated when possible.
 */
async function applyAgentActions(actions) {
    if (!actions || actions.length === 0) return;
    const api = window.electronAPI;

    for (const action of actions) {
        try {
            if (action.type === 'write_file' && action.path) {
                await api.writeFile(action.path, action.content ?? '');
                if (api.validateFile) {
                    const validation = await api.validateFile(action.path, state.workspacePath || null);
                    if (validation && !validation.ok) {
                        addSystemMessage(`Validation failed for ${action.path.split(/[/\\]/).pop()}: ${(validation.output || '').slice(0, 300)}`);
                    }
                }
            } else if (action.type === 'delete_file' && action.path && api.deleteFile) {
                await api.deleteFile(action.path);
            }
        } catch (err) {
            addSystemMessage(`Failed to apply "${action.label}": ${err.message || err}`);
        }
    }
}

function addAction(action) {
    if (!dom.actionItemTemplate || !isElement(dom.actionLogList) || !isElement(dom.actionCount)) return;
    const template = dom.actionItemTemplate.content.cloneNode(true);
    const item = template.querySelector('.action-item');
    const icon = template.querySelector('.action-icon');
    const label = template.querySelector('.action-label');
    const time = template.querySelector('.action-time');

    switch (action.type) {
        case 'write_file':
            icon.textContent = 'W';
            item.classList.add('action-success');
            break;
        case 'read_file':
            icon.textContent = 'R';
            item.classList.add('action-success');
            break;
        case 'delete_file':
            icon.textContent = 'D';
            item.classList.add('action-error');
            break;
        case 'list_directory':
            icon.textContent = 'L';
            item.classList.add('action-success');
            break;
        case 'search_files':
            icon.textContent = 'S';
            item.classList.add('action-success');
            break;
        case 'run_command':
            icon.textContent = '$';
            item.classList.add(action.command?.includes('failed') ? 'action-error' : 'action-success');
            break;
        case 'ai_search':
            icon.textContent = '?';
            item.classList.add('action-success');
            break;
        case 'fetch_url':
            icon.textContent = 'F';
            item.classList.add('action-success');
            break;
        case 'generate_image':
            icon.textContent = 'I';
            item.classList.add('action-success');
            break;
        default:
            icon.textContent = '*';
    }

    label.textContent = action.label || `${action.type}: ${action.path || action.command || ''}`;
    time.textContent = formatTime(new Date());

    dom.actionLogList.appendChild(item);
    state.actions.push(action);
    dom.actionCount.textContent = state.actions.length;
}

function addSystemMessage(text) {
    if (!isElement(dom.messages)) return;
    dom.messages.querySelector('.welcome-message')?.remove();
    document.getElementById('agent-main')?.classList.add('has-messages');
    const systemEl = document.createElement('div');
    systemEl.className = 'message system';
    systemEl.innerHTML = `<div class="message-body">${escapeHtml(text)}</div>`;
    dom.messages.appendChild(systemEl);
    scrollToBottom();
}

function scrollToBottom() {
    if (!isElement(dom.messages)) return;
    requestAnimationFrame(() => {
        dom.messages.scrollTop = dom.messages.scrollHeight;
    });
}

// =============================================================================
// Session Management
// =============================================================================
const SESSIONS_STORAGE_KEY = 'nexcode-agent-sessions';

function persistSessions() {
    try {
        const trimmed = state.sessions.slice(-20).map((session) => ({
            ...session,
            messages: (session.messages || []).slice(-40).map((msg) => ({
                role: msg.role,
                text: msg.text,
                reasoning: msg.reasoning,
                timestamp: msg.timestamp,
                actions: Array.isArray(msg.actions)
                    ? msg.actions.map((a) => ({ type: a.type, path: a.path, command: a.command, label: a.label }))
                    : undefined,
            })),
        }));
        localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
        // Ignore quota / storage errors
    }
}

function restoreSessions() {
    try {
        const raw = localStorage.getItem(SESSIONS_STORAGE_KEY);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed) || parsed.length === 0) return false;
        state.sessions = parsed.map((s) => ({
            id: s.id || generateId(),
            title: s.title || 'Session',
            messages: Array.isArray(s.messages) ? s.messages : [],
            createdAt: s.createdAt ? new Date(s.createdAt) : new Date(),
            updatedAt: s.updatedAt ? new Date(s.updatedAt) : new Date(),
        }));
        return true;
    } catch {
        return false;
    }
}

function createSession(title) {
    const session = {
        id: generateId(),
        title: title || `Session ${state.sessions.length + 1}`,
        messages: [],
        createdAt: new Date(),
        updatedAt: new Date(),
    };
    state.sessions.push(session);
    persistSessions();
    renderSessionList();
    switchSession(session.id);
    return session;
}

function switchSession(sessionId, options = {}) {
    if (!isElement(dom.messages) || !isElement(dom.actionLogList) || !isElement(dom.actionCount)) return;
    state.currentSessionId = sessionId;
    if (options.trackHistory !== false && state.sessionHistory[state.sessionHistoryIndex] !== sessionId) {
        state.sessionHistory = state.sessionHistory.slice(0, state.sessionHistoryIndex + 1);
        state.sessionHistory.push(sessionId);
        state.sessionHistoryIndex = state.sessionHistory.length - 1;
    }
    state.messages = [];
    state.actions = [];
    document.getElementById('agent-main')?.classList.remove('has-messages');

    // Clear chat and action log
    dom.messages.innerHTML = '';
    dom.actionLogList.innerHTML = '';
    dom.actionCount.textContent = '0';

    const session = state.sessions.find((s) => s.id === sessionId);
    if (session) {
        // Restore messages from session history
        session.messages.forEach((msg) => {
            addMessage(msg.role, msg.text, {
                actions: msg.actions,
                reasoning: msg.reasoning,
                timestamp: new Date(msg.timestamp),
            });
        });

        // Restore actions
        if (session.actions) {
            session.actions.forEach((action) => addAction(action));
        }
    }

    if (!session || session.messages.length === 0) {
        renderWelcomeScreen();
    }

    renderSessionList();
    updateProviderInfo();
    updateNavigationButtons();
}

function deleteSession(sessionId) {
    const index = state.sessions.findIndex((s) => s.id === sessionId);
    if (index === -1) return;

    state.sessions.splice(index, 1);
    state.sessionHistory = state.sessionHistory.filter((id) => id !== sessionId);
    state.sessionHistoryIndex = Math.min(state.sessionHistoryIndex, state.sessionHistory.length - 1);
    persistSessions();

    if (state.sessions.length === 0) {
        createSession();
    } else if (state.currentSessionId === sessionId) {
        switchSession(state.sessions[Math.min(index, state.sessions.length - 1)].id);
    } else {
        renderSessionList();
        updateNavigationButtons();
    }
}

function renderSessionList() {
    if (!isElement(dom.sessionList) || !dom.sessionItemTemplate) return;
    dom.sessionList.innerHTML = '';
    const query = state.sessionSearchQuery.trim().toLowerCase();
    state.sessions.forEach((session, index) => {
        if (state.sessionFilterActive && session.id !== state.currentSessionId) return;
        if (query && !session.title.toLowerCase().includes(query)) return;
        const template = dom.sessionItemTemplate.content.cloneNode(true);
        const item = template.querySelector('.session-item');
        const title = template.querySelector('.session-title');
        const meta = template.querySelector('.session-meta');
        const deleteBtn = template.querySelector('.session-delete');

        item.dataset.sessionId = session.id;
        title.textContent = index === 0 && session.title === 'New Chat' ? 'continue' : session.title;
        meta.textContent = formatRelativeTime(session.updatedAt || session.createdAt);

        if (session.id === state.currentSessionId) {
            item.classList.add('active');
        }

        item.addEventListener('click', () => {
            if (state.currentSessionId !== session.id) {
                switchSession(session.id);
            }
        });
        item.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                if (state.currentSessionId !== session.id) {
                    switchSession(session.id);
                }
            }
        });

        deleteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            deleteSession(session.id);
        });

        dom.sessionList.appendChild(item);
    });
}

// =============================================================================
// Settings
// =============================================================================
function toggleSettings() {
    if (!isElement(dom.settingsOverlay)) return;
    const isOpen = !dom.settingsOverlay.classList.contains('hidden');
    dom.settingsOverlay.classList.toggle('hidden');

    if (!isOpen) {
        // Populate settings from state
        if (dom.providerSelect) dom.providerSelect.value = state.settings.provider;
        if (dom.geminiKey) dom.geminiKey.value = state.settings.geminiApiKey;
        if (dom.geminiModel) dom.geminiModel.value = state.settings.geminiModel;
        if (dom.claudeKey) dom.claudeKey.value = state.settings.claudeApiKey || '';
        if (dom.claudeModel) dom.claudeModel.value = state.settings.claudeModel || '';
        if (dom.openrouterKey) dom.openrouterKey.value = state.settings.openRouterApiKey;
        if (dom.openrouterModel) dom.openrouterModel.value = state.settings.openRouterModel;
        if (dom.localUrl) dom.localUrl.value = state.settings.localAiBaseUrl || 'http://localhost:11434/v1';
        if (dom.localModel) dom.localModel.value = state.settings.localAiModel || '';
        populateCompatibleFields(state.settings.provider);
        if (dom.thinkingLevel) dom.thinkingLevel.value = state.settings.thinkingLevel || 'medium';
        if (dom.maxTurns) dom.maxTurns.value = state.settings.maxTurns;
        updateProviderFields();
    }
}

function populateCompatibleFields(provider) {
    if (!COMPATIBLE_PROVIDERS.has(provider)) return;
    const defaults = COMPATIBLE_DEFAULTS[provider] || COMPATIBLE_DEFAULTS.custom;
    const current = state.settings.compatibleAiProviders?.[provider] || defaults;
    if (dom.compatibleKey) {
        dom.compatibleKey.value = current.apiKey || '';
        dom.compatibleKey.placeholder = provider === 'pollinations' ? 'Optional for Pollinations AI' : 'Enter API key';
    }
    if (dom.compatibleUrl) dom.compatibleUrl.value = current.baseUrl || defaults.baseUrl;
    if (dom.compatibleModel) dom.compatibleModel.value = current.model || defaults.model;
    if (dom.compatibleKeyLabel) {
        dom.compatibleKeyLabel.textContent = provider === 'pollinations' ? 'API Key (Optional)' : 'API Key';
    }
}

function updateProviderFields() {
    if (!dom.providerSelect) return;
    const provider = dom.providerSelect.value;
    const isCompatible = COMPATIBLE_PROVIDERS.has(provider);
    dom.groupGeminiKey?.classList.toggle('hidden', provider !== 'gemini');
    dom.groupGeminiModel?.classList.toggle('hidden', provider !== 'gemini');
    dom.groupClaudeKey?.classList.toggle('hidden', provider !== 'claude');
    dom.groupClaudeModel?.classList.toggle('hidden', provider !== 'claude');
    dom.groupOpenrouterKey?.classList.toggle('hidden', provider !== 'openrouter');
    dom.groupOpenrouterModel?.classList.toggle('hidden', provider !== 'openrouter');
    dom.groupLocalUrl?.classList.toggle('hidden', provider !== 'local');
    dom.groupLocalModel?.classList.toggle('hidden', provider !== 'local');
    dom.groupCompatibleKey?.classList.toggle('hidden', !isCompatible);
    dom.groupCompatibleUrl?.classList.toggle('hidden', !isCompatible);
    dom.groupCompatibleModel?.classList.toggle('hidden', !isCompatible);
    if (isCompatible) populateCompatibleFields(provider);
}

async function saveSettings() {
    if (!dom.providerSelect || !isElement(dom.settingsOverlay)) return;
    const provider = dom.providerSelect.value;
    state.settings.provider = provider;
    if (dom.geminiKey) state.settings.geminiApiKey = dom.geminiKey.value.trim();
    if (dom.geminiModel) state.settings.geminiModel = dom.geminiModel.value;
    if (dom.claudeKey) state.settings.claudeApiKey = dom.claudeKey.value.trim();
    if (dom.claudeModel) state.settings.claudeModel = dom.claudeModel.value.trim();
    if (dom.openrouterKey) state.settings.openRouterApiKey = dom.openrouterKey.value.trim();
    if (dom.openrouterModel) state.settings.openRouterModel = dom.openrouterModel.value.trim();
    if (dom.localUrl) state.settings.localAiBaseUrl = dom.localUrl.value.trim();
    if (dom.localModel) state.settings.localAiModel = dom.localModel.value.trim();
    if (COMPATIBLE_PROVIDERS.has(provider)) {
        const defaults = COMPATIBLE_DEFAULTS[provider] || COMPATIBLE_DEFAULTS.custom;
        state.settings.compatibleAiProviders = {
            ...COMPATIBLE_DEFAULTS,
            ...(state.settings.compatibleAiProviders || {}),
            [provider]: {
                apiKey: dom.compatibleKey ? dom.compatibleKey.value.trim() : '',
                baseUrl: (dom.compatibleUrl ? dom.compatibleUrl.value.trim() : '') || defaults.baseUrl,
                model: (dom.compatibleModel ? dom.compatibleModel.value.trim() : '') || defaults.model,
            },
        };
    }
    if (dom.thinkingLevel) state.settings.thinkingLevel = dom.thinkingLevel.value;
    if (dom.maxTurns) state.settings.maxTurns = parseInt(dom.maxTurns.value, 10) || 25;

    // Persist to main IDE settings store so backend AI dispatcher uses the exact same config
    const api = getElectronAPI();
    if (api?.setSettings) {
        try {
            await api.setSettings({
                aiProvider: state.settings.provider,
                geminiApiKey: state.settings.geminiApiKey,
                geminiModel: state.settings.geminiModel,
                claudeApiKey: state.settings.claudeApiKey,
                claudeModel: state.settings.claudeModel,
                openRouterApiKey: state.settings.openRouterApiKey,
                openRouterModel: state.settings.openRouterModel,
                localAiBaseUrl: state.settings.localAiBaseUrl,
                localAiModel: state.settings.localAiModel,
                compatibleAiProviders: state.settings.compatibleAiProviders,
                thinkingLevel: state.settings.thinkingLevel,
            });
        } catch (err) {
            showToast(`Failed to sync settings: ${err.message || err}`);
        }
    }

    // Save locally as fallback
    try {
        localStorage.setItem('nexcode-agent-settings', JSON.stringify(state.settings));
    } catch (e) {
        // ignore
    }

    updateProviderInfo();
    dom.settingsOverlay.classList.add('hidden');
    showToast('Settings saved');
}

function resetSettings() {
    state.settings = {
        provider: 'gemini',
        geminiApiKey: '',
        geminiModel: 'gemini-2.5-flash',
        claudeApiKey: '',
        claudeModel: 'claude-sonnet-4-5',
        openRouterApiKey: '',
        openRouterModel: 'openai/gpt-4o-mini',
        localAiBaseUrl: 'http://localhost:11434/v1',
        localAiModel: '',
        compatibleAiProviders: { ...COMPATIBLE_DEFAULTS },
        thinkingLevel: 'medium',
        maxTurns: 25,
    };
    if (dom.providerSelect) dom.providerSelect.value = 'gemini';
    if (dom.geminiKey) dom.geminiKey.value = '';
    if (dom.geminiModel) dom.geminiModel.value = 'gemini-2.5-flash';
    if (dom.claudeKey) dom.claudeKey.value = '';
    if (dom.claudeModel) dom.claudeModel.value = 'claude-sonnet-4-5';
    if (dom.openrouterKey) dom.openrouterKey.value = '';
    if (dom.openrouterModel) dom.openrouterModel.value = 'openai/gpt-4o-mini';
    if (dom.localUrl) dom.localUrl.value = 'http://localhost:11434/v1';
    if (dom.localModel) dom.localModel.value = '';
    if (dom.thinkingLevel) dom.thinkingLevel.value = 'medium';
    if (dom.maxTurns) dom.maxTurns.value = '25';
    updateProviderFields();
    updateProviderInfo();
    showToast('Settings reset to defaults');
}

async function loadSettings() {
    try {
        const saved = localStorage.getItem('nexcode-agent-settings');
        if (saved) {
            const parsed = JSON.parse(saved);
            Object.assign(state.settings, parsed);
        }
    } catch (e) {
        // ignore
    }

    const api = getElectronAPI();
    if (api?.getSettings) {
        try {
            const mainSettings = await api.getSettings();
            if (mainSettings) {
                state.settings.provider = mainSettings.aiProvider || state.settings.provider;
                state.settings.geminiApiKey = mainSettings.geminiApiKey ?? state.settings.geminiApiKey;
                state.settings.geminiModel = mainSettings.geminiModel || state.settings.geminiModel;
                state.settings.claudeApiKey = mainSettings.claudeApiKey ?? state.settings.claudeApiKey;
                state.settings.claudeModel = mainSettings.claudeModel || state.settings.claudeModel;
                state.settings.openRouterApiKey = mainSettings.openRouterApiKey ?? state.settings.openRouterApiKey;
                state.settings.openRouterModel = mainSettings.openRouterModel || state.settings.openRouterModel;
                state.settings.localAiBaseUrl = mainSettings.localAiBaseUrl || state.settings.localAiBaseUrl;
                state.settings.localAiModel = mainSettings.localAiModel ?? state.settings.localAiModel;
                if (mainSettings.compatibleAiProviders) {
                    state.settings.compatibleAiProviders = {
                        ...COMPATIBLE_DEFAULTS,
                        ...mainSettings.compatibleAiProviders,
                    };
                }
                state.settings.thinkingLevel = mainSettings.thinkingLevel || state.settings.thinkingLevel;
            }
        } catch {
            // Fall back to localStorage copy
        }
    }
    updateProviderInfo();
}

function updateProviderInfo() {
    const providerNameMap = {
        gemini: 'Gemini',
        claude: 'Claude',
        openrouter: 'OpenRouter',
        local: 'Local AI',
        openai: 'OpenAI',
        deepseek: 'DeepSeek',
        groq: 'Groq',
        nvidia: 'NVIDIA NIM',
        pollinations: 'Pollinations AI',
        custom: 'Custom',
    };
    if (dom.providerName) {
        dom.providerName.textContent = providerNameMap[state.settings.provider] || state.settings.provider || 'Unknown';
    }

    if (dom.providerModel) {
        const p = state.settings.provider;
        if (p === 'gemini') dom.providerModel.textContent = state.settings.geminiModel || 'Not configured';
        else if (p === 'claude') dom.providerModel.textContent = state.settings.claudeModel || 'Not configured';
        else if (p === 'openrouter') dom.providerModel.textContent = state.settings.openRouterModel || 'Not configured';
        else if (p === 'local') dom.providerModel.textContent = state.settings.localAiModel || 'auto';
        else dom.providerModel.textContent = p;
    }

    updateProviderStatus(state.providerStatus);
}

function updateProviderStatus(status) {
    if (!dom.providerStatus) return;
    state.providerStatus = status;
    const dot = dom.providerStatus.querySelector('.status-dot');
    const text = dom.providerStatus.querySelector('span:last-child');
    if (!dot || !text) return;

    dot.className = 'status-dot';
    switch (status) {
        case 'loading':
            dot.classList.add('status-loading');
            text.textContent = 'Thinking...';
            break;
        case 'success':
            dot.classList.add('status-success');
            text.textContent = 'Ready';
            break;
        case 'error':
            dot.classList.add('status-error');
            text.textContent = 'Error';
            break;
        default:
            dot.classList.add('status-idle');
            text.textContent = 'Idle';
    }
}

// =============================================================================
// Attachment Handling
// =============================================================================
function handleFileAttach(files) {
    for (const file of files) {
        if (file.size > 10 * 1024 * 1024) {
            showToast(`File too large: ${file.name} (max 10MB)`);
            continue;
        }
        state.attachments.push({
            id: generateId(),
            name: file.name,
            kind: 'text',
            file: file,
            dataUrl: null,
        });
    }
    renderAttachments();
}

function handleImageAttach(files) {
    for (const file of files) {
        if (file.size > 20 * 1024 * 1024) {
            showToast(`Image too large: ${file.name} (max 20MB)`);
            continue;
        }
        const reader = new FileReader();
        reader.onload = (e) => {
            state.attachments.push({
                id: generateId(),
                name: file.name,
                kind: 'image',
                file: file,
                dataUrl: e.target.result,
            });
            renderAttachments();
        };
        reader.readAsDataURL(file);
    }
}

function removeAttachment(id) {
    state.attachments = state.attachments.filter((a) => a.id !== id);
    renderAttachments();
}

function renderAttachments() {
    if (!isElement(dom.attachmentList) || !isElement(dom.attachmentPreview)) return;
    dom.attachmentList.innerHTML = '';
    if (state.attachments.length === 0) {
        dom.attachmentPreview.classList.add('hidden');
        return;
    }

    dom.attachmentPreview.classList.remove('hidden');
    state.attachments.forEach((att) => {
        const chip = document.createElement('div');
        chip.className = 'attachment-chip';
        const isImg = att.kind === 'image' && att.dataUrl && att.dataUrl.startsWith('data:image/');
        chip.innerHTML = `
            ${isImg ? `<img src="${escapeHtml(att.dataUrl)}" class="attachment-thumb" alt="" />` : '<span>File</span>'}
            <span>${escapeHtml(att.name)}</span>
            <button class="remove-attachment" data-id="${escapeHtml(att.id)}">x</button>
        `;
        chip.querySelector('.remove-attachment').addEventListener('click', () => {
            removeAttachment(att.id);
        });
        dom.attachmentList.appendChild(chip);
    });
}

// =============================================================================
// AI Chat Integration
// =============================================================================
async function sendMessage() {
    const text = dom.input.value.trim();
    if (!text && state.attachments.length === 0) return;

    if (state.isLoading) return;

    // Add user message
    addMessage('user', text);

    // Build attachments for the AI
    const attachments = [];
    for (const att of state.attachments) {
        if (att.kind === 'image' && att.dataUrl) {
            attachments.push({
                name: att.name,
                kind: 'image',
                mimeType: att.file.type || 'image/png',
                dataUrl: att.dataUrl,
            });
        } else {
            // Read file content as text
            try {
                const content = await att.file.text();
                attachments.push({
                    name: att.name,
                    kind: 'text',
                    mimeType: 'text/plain',
                    content: content.slice(0, 50000), // limit to 50KB
                    truncated: content.length > 50000,
                });
            } catch (e) {
                attachments.push({
                    name: att.name,
                    kind: 'text',
                    mimeType: 'text/plain',
                    content: '[Could not read file content]',
                });
            }
        }
    }

    // Clear input and attachments
    dom.input.value = '';
    autoResizeTextarea();
    state.attachments = [];
    renderAttachments();

    // Show loading state
    setLoading(true);
    addTypingIndicator();
    updateProviderStatus('loading');
    const loadingText = dom.loadingIndicator?.querySelector('.loading-text');
    if (loadingText) loadingText.textContent = 'Agent is thinking...';

    // Cancel previous request if any
    if (state.activeRequestId && window.electronAPI?.aiChatCancel) {
        window.electronAPI.aiChatCancel(state.activeRequestId);
    }
    if (state.abortController) {
        state.abortController.abort();
    }
    state.abortController = new AbortController();
    const requestId = `agent-${generateId()}`;
    state.activeRequestId = requestId;

    let streamMsg = null;
    let streamedText = '';
    let streamedReasoning = '';
    let unsubDelta = null;
    let unsubStatus = null;

    const ensureStreamMsg = () => {
        if (!streamMsg) {
            streamMsg = addMessage('agent', '');
        }
        return streamMsg;
    };

    try {
        // Build message history for context
        const currentSession = state.sessions.find((s) => s.id === state.currentSessionId);
        const history = currentSession ? currentSession.messages.slice(-20) : [];

        const aiMessages = history.map((msg) => ({
            role: msg.role === 'agent' ? 'model' : msg.role,
            text: msg.text,
            attachments: msg.attachments || [],
        }));

        aiMessages.push({
            role: 'user',
            text: text,
            attachments: attachments.length > 0 ? attachments : undefined,
        });

        const api = getElectronAPI();
        const workspacePath = state.workspacePath || await refreshWorkspaceContext();
        let result;

        if (api?.aiChatStream && api.onAiChatDelta && api.onAiChatStatus) {
            unsubDelta = api.onAiChatDelta((delta) => {
                if (delta.requestId !== requestId) return;
                if (delta.reasoning) {
                    streamedReasoning += delta.reasoning;
                }
                if (delta.text) {
                    streamedText += delta.text;
                }
                const target = ensureStreamMsg();
                if (target?.body) {
                    target.body.dataset.rawText = streamedText;
                    target.body.innerHTML =
                        renderAgentMessageHtml(streamedText, streamedReasoning, null) +
                        '<span class="streaming-cursor" aria-hidden="true"></span>';
                    scrollToBottom();
                }
            });
            unsubStatus = api.onAiChatStatus((status) => {
                if (status.requestId !== requestId) return;
                if (loadingText && status.label) {
                    loadingText.textContent = status.label;
                }
            });
            result = await api.aiChatStream(requestId, aiMessages, workspacePath, state.editorContext);
        } else {
            result = await api.aiChat(aiMessages, workspacePath, state.editorContext);
        }

        if (result.cancelled) {
            updateProviderStatus('idle');
            if (streamMsg?.body) {
                streamMsg.body.innerHTML = renderAgentMessageHtml(streamedText || '*(Cancelled)*', streamedReasoning, null);
            }
            addSystemMessage('Request cancelled.');
        } else if (result.error) {
            if (streamMsg?.messageEl) streamMsg.messageEl.remove();
            addMessage('agent', `**Error:** ${result.error}`, { reasoning: result.reasoning || streamedReasoning });
            updateProviderStatus('error');
            addSystemMessage(`Error: ${result.error}`);
        } else {
            const actions = result.actions || [];
            await applyAgentActions(actions);
            const replyText = result.text || streamedText || '*(Agent completed the task without a text response.)*';
            const reasoning = result.reasoning || streamedReasoning || undefined;

            if (streamMsg?.body) {
                streamMsg.body.dataset.rawText = replyText;
                streamMsg.body.innerHTML = renderAgentMessageHtml(replyText, reasoning, actions);
                actions.forEach((action) => addAction(action));
            } else {
                addMessage('agent', replyText, { actions, reasoning });
            }
            updateProviderStatus('success');

            // Save to session history
            if (currentSession) {
                if (currentSession.messages.length === 0 && (currentSession.title === 'New Chat' || currentSession.title.startsWith('Session '))) {
                    currentSession.title = text.slice(0, 42) || 'New Chat';
                }
                currentSession.messages.push({
                    role: 'user',
                    text: text,
                    timestamp: new Date().toISOString(),
                    attachments: attachments.length > 0 ? attachments : undefined,
                });
                currentSession.messages.push({
                    role: 'agent',
                    text: replyText,
                    reasoning,
                    timestamp: new Date().toISOString(),
                    actions,
                });
                currentSession.updatedAt = new Date();
                persistSessions();
                renderSessionList();
            }
        }
    } catch (err) {
        if (err.name === 'AbortError') {
            addSystemMessage('Request cancelled.');
            updateProviderStatus('idle');
        } else {
            const errorMsg = err.message || String(err);
            addMessage('agent', `**Connection Error:** ${errorMsg}`);
            addSystemMessage(`Error: ${errorMsg}`);
            updateProviderStatus('error');
        }
    } finally {
        unsubDelta?.();
        unsubStatus?.();
        setLoading(false);
        removeTypingIndicator();
        state.abortController = null;
        if (state.activeRequestId === requestId) {
            state.activeRequestId = null;
        }
        if (state.providerStatus === 'loading') {
            updateProviderStatus('idle');
        }
    }
}

function setLoading(loading) {
    state.isLoading = loading;
    if (dom.loadingIndicator) dom.loadingIndicator.classList.toggle('hidden', !loading);
    if (dom.sendBtn) dom.sendBtn.disabled = loading;
    if (dom.input) dom.input.disabled = loading;
}

function cancelRequest() {
    const api = getElectronAPI();
    if (state.activeRequestId && api?.aiChatCancel) {
        api.aiChatCancel(state.activeRequestId);
        state.activeRequestId = null;
    }
    if (state.abortController) {
        state.abortController.abort();
        state.abortController = null;
    }
    setLoading(false);
    removeTypingIndicator();
    updateProviderStatus('idle');
    addSystemMessage('Request cancelled.');
}

// =============================================================================
// Toast Notification
// =============================================================================
function showToast(message, duration = 2000) {
    const existing = document.querySelector('.toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    document.body.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.3s';
        setTimeout(() => toast.remove(), 300);
    }, duration);
}

// =============================================================================
// Input Handler
// =============================================================================
function autoResizeTextarea() {
    if (!dom.input) return;
    dom.input.style.height = 'auto';
    dom.input.style.height = Math.min(dom.input.scrollHeight, 150) + 'px';
}

function handleInputKeydown(e) {
    if (e.key === 'Enter' && e.ctrlKey) {
        e.preventDefault();
        sendMessage();
    } else if (e.key === 'Enter' && e.shiftKey) {
        // Allow default (new line)
    } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
}

// =============================================================================
// Editor Context
// =============================================================================
async function fetchEditorContext() {
    try {
        // Try to get editor context from the main window
        // This uses IPC if available, or falls back gracefully
        if (window.electronAPI.getEditorContext) {
            const context = await window.electronAPI.getEditorContext();
            state.editorContext = context;
            if (context && context.activeFilePath) {
                addSystemMessage(`Editor context loaded: ${context.activeFilePath}`);
            } else {
                addSystemMessage('Editor context: No active file open.');
            }
        } else {
            // Fallback: try to get from the shared state
            addSystemMessage('Editor context: Not available in this window.');
        }
    } catch (e) {
        addSystemMessage(`Could not fetch editor context: ${e.message}`);
    }
}

// =============================================================================
// Keyboard Shortcuts
// =============================================================================
function setupKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
        // Ctrl+N for new session
        if (e.ctrlKey && e.key === 'n') {
            e.preventDefault();
            createSession();
        }
        // Ctrl+, for settings
        if (e.ctrlKey && e.key === ',') {
            e.preventDefault();
            if (navigator.platform.indexOf('Win') >= 0 || navigator.platform.indexOf('Linux') >= 0) {
                // Windows/Linux uses Ctrl+,
                toggleSettings();
            }
        }
        // Escape to close settings
        if (e.key === 'Escape') {
            if (!dom.settingsOverlay.classList.contains('hidden')) {
                dom.settingsOverlay.classList.add('hidden');
            }
        }
    });
}

// =============================================================================
// Clipboard / Copy
// =============================================================================
// Copy message functionality is handled per-message in addMessage()
// Additional: copy all messages (future feature)

function setupInterfaceControls() {
    dom.toggleSidebar?.addEventListener('click', () => {
        dom.layout?.classList.toggle('sidebar-collapsed');
        dom.toggleSidebar.classList.toggle('active');
    });

    dom.sessionBack?.addEventListener('click', () => navigateSessionHistory(-1));
    dom.sessionForward?.addEventListener('click', () => navigateSessionHistory(1));
    dom.runPrompt?.addEventListener('click', sendMessage);

    dom.toggleTerminal?.addEventListener('click', () => {
        if (!dom.terminalPanel) return;
        const isHidden = dom.terminalPanel.classList.toggle('hidden');
        dom.toggleTerminal.classList.toggle('active', !isHidden);
        if (dom.terminalCwd) {
            dom.terminalCwd.textContent = state.workspacePath || '';
        }
        if (!isHidden) {
            dom.terminalInput?.focus();
        }
    });

    dom.terminalClose?.addEventListener('click', () => {
        dom.terminalPanel?.classList.add('hidden');
        dom.toggleTerminal?.classList.remove('active');
    });

    dom.terminalClear?.addEventListener('click', () => {
        if (dom.terminalOutput) dom.terminalOutput.textContent = '';
    });

    const terminalHistory = [];
    let terminalHistoryIndex = -1;
    dom.terminalInput?.addEventListener('keydown', async (e) => {
        if (e.key === 'ArrowUp' && terminalHistory.length > 0) {
            e.preventDefault();
            terminalHistoryIndex = Math.min(terminalHistoryIndex + 1, terminalHistory.length - 1);
            dom.terminalInput.value = terminalHistory[terminalHistory.length - 1 - terminalHistoryIndex];
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            terminalHistoryIndex = Math.max(terminalHistoryIndex - 1, -1);
            dom.terminalInput.value = terminalHistoryIndex === -1
                ? ''
                : terminalHistory[terminalHistory.length - 1 - terminalHistoryIndex];
            return;
        }
        if (e.key !== 'Enter') return;
        const command = dom.terminalInput.value.trim();
        if (!command) return;
        dom.terminalInput.value = '';
        terminalHistory.push(command);
        terminalHistoryIndex = -1;

        const out = dom.terminalOutput;
        if (!out) return;
        const api = getElectronAPI();
        out.textContent += (out.textContent ? '\n\n' : '') + `$ ${command}\n`;
        out.scrollTop = out.scrollHeight;

        if (!api?.runCommand) {
            out.textContent += 'Terminal command runner is unavailable in this build.';
            return;
        }
        try {
            const result = await api.runCommand(command, state.workspacePath || null);
            const text = result?.output || (result?.code === 0 ? '(done)' : `(exit code ${result?.code})`);
            out.textContent += text;
            if (result?.code !== 0) {
                out.textContent += `\n[exit code ${result.code}]`;
            }
        } catch (err) {
            out.textContent += `Error: ${err.message || err}`;
        }
        out.scrollTop = out.scrollHeight;
    });

    dom.sessionFilter?.addEventListener('click', () => {
        state.sessionFilterActive = !state.sessionFilterActive;
        dom.sessionFilter.classList.toggle('active', state.sessionFilterActive);
        renderSessionList();
    });

    dom.sessionSearch?.addEventListener('click', () => {
        if (!dom.sessionSearchRow || !dom.sessionSearchInput) return;
        const isHidden = dom.sessionSearchRow.classList.toggle('hidden');
        dom.sessionSearch.classList.toggle('active', !isHidden);
        if (!isHidden) {
            dom.sessionSearchInput.focus();
            dom.sessionSearchInput.select();
        } else {
            state.sessionSearchQuery = '';
            dom.sessionSearchInput.value = '';
            renderSessionList();
        }
    });

    dom.sessionSearchInput?.addEventListener('input', () => {
        state.sessionSearchQuery = dom.sessionSearchInput.value;
        renderSessionList();
    });
    dom.sessionSearchInput?.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            dom.sessionSearchRow?.classList.add('hidden');
            dom.sessionSearch?.classList.remove('active');
            state.sessionSearchQuery = '';
            dom.sessionSearchInput.value = '';
            renderSessionList();
        }
    });

    dom.moreWorkspaces?.addEventListener('click', async () => {
        const api = getElectronAPI();
        if (api?.getWorkspacePath) {
            try {
                const workspacePath = await api.getWorkspacePath();
                showToast(workspacePath ? `Current workspace: ${workspacePath}` : 'No additional workspaces are available yet');
                return;
            } catch {
                // Fall through to the local message.
            }
        }
        showToast('No additional workspaces are available yet');
    });

    dom.customizations?.addEventListener('click', toggleSettings);
    dom.modelContext?.addEventListener('click', toggleSettings);

    dom.workspaceContext?.addEventListener('click', () => void selectWorkspaceFolder());

    dom.tabChanges?.addEventListener('click', () => setInspectorTab('changes'));
    dom.tabFiles?.addEventListener('click', () => setInspectorTab('files'));
}

// =============================================================================
// Initialization
// =============================================================================
function init() {
    // Load settings from main IDE store (with localStorage fallback)
    void loadSettings();

    // Restore saved sessions or create initial session
    if (restoreSessions() && state.sessions.length > 0) {
        renderSessionList();
        switchSession(state.sessions[state.sessions.length - 1].id);
    } else {
        createSession('New Chat');
    }
    setupInterfaceControls();
    void refreshWorkspaceContext();

    // Wire event listeners
    if (dom.sendBtn) dom.sendBtn.addEventListener('click', sendMessage);
    if (dom.input) {
        dom.input.addEventListener('input', autoResizeTextarea);
        dom.input.addEventListener('keydown', handleInputKeydown);
    }

    // New session
    if (dom.newSession) dom.newSession.addEventListener('click', () => createSession());

    // Window controls
    if (dom.minimizeBtn) {
        dom.minimizeBtn.addEventListener('click', () => {
            const api = getElectronAPI();
            if (api && api.minimizeWindow) {
                api.minimizeWindow();
            }
        });
    }
    if (dom.maximizeBtn) {
        dom.maximizeBtn.addEventListener('click', () => {
            const api = getElectronAPI();
            if (api && api.maximizeWindow) {
                api.maximizeWindow();
                window.setTimeout(() => void syncAgentWindowControls(), 40);
            }
        });
    }
    if (dom.closeBtn) {
        dom.closeBtn.addEventListener('click', () => {
            const api = getElectronAPI();
            if (api && api.closeWindow) {
                api.closeWindow();
            }
        });
    }
    const dragArea = document.querySelector('.titlebar-drag');
    dragArea?.addEventListener('dblclick', () => {
        const api = getElectronAPI();
        if (api && api.maximizeWindow) {
            api.maximizeWindow();
            window.setTimeout(() => void syncAgentWindowControls(), 40);
        }
    });
    window.addEventListener('resize', () => void syncAgentWindowControls());
    void syncAgentWindowControls();

    // Settings
    if (dom.settingsBtn) dom.settingsBtn.addEventListener('click', toggleSettings);
    if (dom.settingsClose && dom.settingsOverlay) {
        dom.settingsClose.addEventListener('click', () => dom.settingsOverlay.classList.add('hidden'));
    }
    if (dom.settingsSave) dom.settingsSave.addEventListener('click', saveSettings);
    if (dom.settingsReset) dom.settingsReset.addEventListener('click', resetSettings);
    if (dom.providerSelect) dom.providerSelect.addEventListener('change', updateProviderFields);

    // Toggle API key visibility
    if (dom.toggleGeminiVis && dom.geminiKey) {
        dom.toggleGeminiVis.addEventListener('click', () => {
            dom.geminiKey.type = dom.geminiKey.type === 'password' ? 'text' : 'password';
            dom.toggleGeminiVis.textContent = dom.geminiKey.type === 'password' ? 'Show' : 'Hide';
        });
    }
    if (dom.toggleOpenrouterVis && dom.openrouterKey) {
        dom.toggleOpenrouterVis.addEventListener('click', () => {
            dom.openrouterKey.type = dom.openrouterKey.type === 'password' ? 'text' : 'password';
            dom.toggleOpenrouterVis.textContent = dom.openrouterKey.type === 'password' ? 'Show' : 'Hide';
        });
    }

    // Cancel request
    if (dom.cancelBtn) dom.cancelBtn.addEventListener('click', cancelRequest);

    // Action log toggle
    dom.toggleActions?.addEventListener('click', () => {
        if (!dom.actionLogPanel || !dom.toggleActions) return;
        const isExpanded = dom.actionLogPanel.classList.contains('hidden');
        dom.actionLogPanel.classList.toggle('hidden');
        dom.toggleActions.classList.toggle('expanded');
        dom.actionLogPanel.style.maxHeight = isExpanded ? dom.actionLogPanel.scrollHeight + 'px' : '0';
    });

    // File attachment
    if (dom.attachFile && dom.filePicker) {
        dom.attachFile.addEventListener('click', () => dom.filePicker.click());
        dom.filePicker.addEventListener('change', () => {
            if (dom.filePicker.files.length > 0) {
                handleFileAttach(dom.filePicker.files);
                dom.filePicker.value = '';
            }
        });
    }

    // Image attachment
    if (dom.attachImage && dom.imagePicker) {
        dom.attachImage.addEventListener('click', () => dom.imagePicker.click());
        dom.imagePicker.addEventListener('change', () => {
            if (dom.imagePicker.files.length > 0) {
                handleImageAttach(dom.imagePicker.files);
                dom.imagePicker.value = '';
            }
        });
    }

    // Editor context
    if (dom.addEditorContext) dom.addEditorContext.addEventListener('click', fetchEditorContext);

    // Clear chat
    dom.clearChat?.addEventListener('click', () => {
        if (!isElement(dom.messages) || !isElement(dom.actionLogList) || !isElement(dom.actionCount)) return;
        dom.messages.innerHTML = '';
        dom.actionLogList.innerHTML = '';
        state.actions = [];
        dom.actionCount.textContent = '0';
        renderWelcomeScreen();

        // Clear current session messages
        const currentSession = state.sessions.find((s) => s.id === state.currentSessionId);
        if (currentSession) {
            currentSession.messages = [];
            currentSession.actions = [];
            renderSessionList();
        }
    });

    // Keyboard shortcuts
    setupKeyboardShortcuts();

    // Settings overlay click-outside
    dom.settingsOverlay?.addEventListener('click', (e) => {
        if (e.target === dom.settingsOverlay) {
            dom.settingsOverlay.classList.add('hidden');
        }
    });

    // Update provider info
    updateProviderInfo();

    console.log('[NexCode Agent] Initialized successfully');
}

// =============================================================================
// Auto-start
// =============================================================================
document.addEventListener('DOMContentLoaded', init);

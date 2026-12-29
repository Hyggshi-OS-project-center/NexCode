/**
 * Preload script for the NexCode AI Agent window.
 * Exposes a secure bridge between the renderer and main process via contextBridge.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    // ─── Agent Window Controls ────────────────────────────────────────────
    // These use agent-specific IPC channels that target agentWindow, NOT the main window
    minimizeWindow: () => ipcRenderer.send('agent-window:minimize'),
    maximizeWindow: () => ipcRenderer.send('agent-window:maximize'),
    closeWindow: () => ipcRenderer.send('agent-window:close'),
    isMaximized: () => ipcRenderer.invoke('agent-window:is-maximized'),

    // ─── AI Agent ─────────────────────────────────────────────────────────
    /**
     * Send a chat message to the AI agent and get a response.
     * @param {Array} messages - Array of { role: 'user'|'model', text, attachments? }
     * @param {string|null} workspacePath - Current workspace directory
     * @param {object|null} editorContext - Active file editor context
     * @returns {Promise<{ text?: string, error?: string, actions?: Array }>}
     */
    aiChat: (messages, workspacePath, editorContext) => {
        return ipcRenderer.invoke('ai:chat', messages, workspacePath, editorContext);
    },

    /**
     * Streaming chat counterpart to `aiChat`. Text and reasoning arrive via
     * `onAiChatDelta`, tool progress via `onAiChatStatus`.
     */
    aiChatStream: (requestId, messages, workspacePath, editorContext) => {
        return ipcRenderer.invoke('ai:chat-stream', requestId, messages, workspacePath, editorContext);
    },

    /** Cancel an in-flight streaming request by id. */
    aiChatCancel: (requestId) => {
        ipcRenderer.send('ai:chat-cancel', requestId);
    },

    /** Subscribe to streamed text and reasoning fragments. Returns unsubscribe fn. */
    onAiChatDelta: (callback) => {
        const handler = (_event, delta) => callback(delta);
        ipcRenderer.on('ai:chat-delta', handler);
        return () => ipcRenderer.removeListener('ai:chat-delta', handler);
    },

    /** Subscribe to live agent-loop tool/thinking status updates. Returns unsubscribe fn. */
    onAiChatStatus: (callback) => {
        const handler = (_event, status) => callback(status);
        ipcRenderer.on('ai:chat-status', handler);
        return () => ipcRenderer.removeListener('ai:chat-status', handler);
    },

    /** List relative files and folders in a workspace for the Files inspector tab. */
    listWorkspaceFiles: (workspacePath) => {
        return ipcRenderer.invoke('ai:listWorkspaceFiles', workspacePath);
    },

    /** Run a command safely in the workspace directory via execFile (no shell). */
    runCommand: (command, workspacePath) => {
        return ipcRenderer.invoke('agent:run-command', command, workspacePath || null);
    },

    /**
     * Write a file to disk. Used to apply write_file agent actions — this
     * window has no diff-review UI, so it is fully autonomous and applies
     * changes immediately.
     * @param {string} filePath
     * @param {string} content
     */
    writeFile: (filePath, content) => {
        return ipcRenderer.invoke('fs:writeFile', filePath, content);
    },

    /**
     * Delete a file from disk. Used to apply delete_file agent actions.
     * @param {string} filePath
     */
    deleteFile: (filePath) => {
        return ipcRenderer.invoke('fs:unlink', filePath);
    },

    /**
     * Run the local validation command (build/lint/typecheck) for a file
     * after it has been written, so the agent's changes are checked.
     * @param {string} filePath
     * @param {string|null} workspacePath
     */
    validateFile: (filePath, workspacePath) => {
        return ipcRenderer.invoke('ai:validate', filePath, workspacePath);
    },

    /**
     * Get the current editor context from the main IDE window.
     * @returns {Promise<{ activeFilePath: string|null, languageId: string|null, cursor?: object, selection?: object, selectedText?: string, content?: string }|null>}
     */
    getEditorContext: () => {
        return ipcRenderer.invoke('ai:get-editor-context');
    },

    /**
     * Get the current workspace path.
     * @returns {Promise<string|null>}
     */
    getWorkspacePath: () => {
        return ipcRenderer.invoke('ai:get-workspace-path');
    },

    /**
     * Open a folder picker so the agent can work in a local workspace.
     * @returns {Promise<string|null>}
     */
    openFolder: () => {
        return ipcRenderer.invoke('dialog:openFolder');
    },

    /**
     * Persist the selected workspace for future agent requests.
     * @param {string|null} workspacePath
     * @returns {Promise<void>}
     */
    setWorkspacePath: (workspacePath) => {
        return ipcRenderer.invoke('ai:set-workspace-path', workspacePath || null);
    },

    /**
     * Get the current app settings (includes API keys and model config).
     * @returns {Promise<object>}
     */
    getSettings: () => {
        return ipcRenderer.invoke('settings:get');
    },

    /**
     * Persist updated settings to the main IDE store so the backend AI dispatcher uses them.
     * @param {object} partial
     * @returns {Promise<object>}
     */
    setSettings: (partial) => {
        return ipcRenderer.invoke('settings:set', partial);
    },

    /**
     * Listen for shortcut triggers from the main window.
     * @param {function} callback
     * @returns {function} Cleanup function
     */
    onShortcut: (callback) => {
        const handler = (event, action) => callback(action);
        ipcRenderer.on('shortcut:trigger', handler);
        return () => ipcRenderer.removeListener('shortcut:trigger', handler);
    },
});

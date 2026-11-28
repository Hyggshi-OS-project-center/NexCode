# NexCode AI Agent — Project Instructions

## Project Overview
NexCode is an Electron-based IDE built with TypeScript, Vite, and Monaco Editor.
It features a fully autonomous AI Agent window and an in-editor chat sidebar,
both powered by the same backend services (Gemini, Claude, OpenRouter).

## Architecture
- `src/main/` — Electron main process (Node.js)
  - `src/main/ai/` — All AI services and agent tool engine
    - `agentTools.ts` — Shared tool definitions, converters, and `AgentRunState`
    - `agentWorkflow.ts` — Command execution (`runCommandCapture`, `validateWrittenFile`)
    - `geminiService.ts` — Gemini API agentic loop
    - `claudeService.ts` — Claude API agentic loop
    - `openRouterService.ts` — OpenRouter agentic loop
    - `localService.ts` — Local LLM support
    - `mcpService.ts` — MCP (Model Context Protocol) tool bridge
    - `streaming.ts` — SSE streaming helpers
  - `src/main/main.ts` — App entry point, IPC handlers, window management
- `src/renderer/` — Renderer process (browser context)
  - `src/renderer/modules/` — UI panels (chat, git, file explorer, terminal, settings…)
  - `src/renderer/utils/` — Shared utilities
  - `src/renderer/styles/` — All CSS per-component
- `src/agents/` — Standalone AI Agent window (separate frameless Electron window)
  - `src/agents/src/renderer/modules/agent.js` — Agent UI logic
- `src/shared/` — Types shared between main and renderer
- `build/` — Vite build output
- `dist/` — Electron-builder distribution output

## Key Conventions
- Use `execFile` (not `exec`) for all subprocess calls — no shell spawning.
- All file writes and deletes by the agent are staged and shown to the user before applying (in the main IDE chat sidebar). The standalone Agent window applies them immediately.
- Always run `list_directory` or `search_files` before editing — never guess paths.
- After `write_file`, auto-validation runs: TypeScript files trigger `npm run typecheck` or `npm run build:*`; `.js` files run `node --check`; `.py` files run `python -m py_compile`.
- `AGENT_WORKFLOW_INSTRUCTIONS` in `agentTools.ts` is the single source of truth for agent behavior — all three provider services import from it.

## Build & Dev Commands
```bash
npm run dev            # Start dev server (Vite + Electron)
npm run build          # Full production build
npm run build:main     # Compile src/main/ only (tsc)
npm run build:renderer # Compile src/renderer/ only (Vite)
npm run typecheck      # TypeScript type check (no emit)
npm run lint           # ESLint
npm run test           # Run test suite
```

## Code Style
- TypeScript strict mode is enabled.
- Use `async/await`; avoid raw Promise chains.
- Prefer `fs.promises` over `fs` callback API.
- Keep IPC handler names kebab-case (e.g. `ai:chat`, `fs:write-file`).
- Do not add `shell: true` to any `execFile` / `spawn` call.

## What NOT to Do
- Do not duplicate AI service logic — `agentTools.ts` is the single source of truth.
- Do not add `shell: true` anywhere (security policy).
- Do not write directly to `dist/` or `build/` — always edit source files and rebuild.
- Do not remove or bypass user-confirmation for destructive file actions in the main IDE window.

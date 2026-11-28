# NexCode IDE — Agent Instructions (CLAUDE.md / CODEX.md)

## Project
Electron IDE (TypeScript + Vite + Monaco). Main process in `src/main/`, renderer in `src/renderer/`.

## AI Layer — Where to Look
| File | Purpose |
|------|---------|
| `src/main/ai/agentTools.ts` | Tool definitions, `AgentRunState`, `AGENT_WORKFLOW_INSTRUCTIONS` |
| `src/main/ai/agentWorkflow.ts` | `runCommandCapture`, `validateWrittenFile` |
| `src/main/ai/geminiService.ts` | Gemini agentic loop |
| `src/main/ai/claudeService.ts` | Claude agentic loop |
| `src/main/ai/openRouterService.ts` | OpenRouter agentic loop |
| `src/main/ai/mcpService.ts` | MCP tool bridge |

## Agent Tools Available
- `write_file(filePath, content)` — Create or overwrite a file (full content, plain string)
- `read_file(filePath)` — Read a file
- `list_directory(dirPath, recursive?)` — List files/folders (max depth 4 when recursive)
- `search_files(query, filePattern?)` — Grep-style search across workspace
- `delete_file(filePath)` — Delete a file (staged for review)
- `run_command(command)` — Run a shell command in workspace (timeout 180s, no shell spawning)

## Workflow Rules
1. Always `list_directory` / `search_files` before editing — never guess paths.
2. When asked to create or modify files, call `write_file` — do not just paste code in chat.
3. `write_file` content must be a complete file text as ONE plain string.
4. After `write_file`, review validation output and fix errors before replying.
5. Use `delete_file` only when the user explicitly asks.
6. Use `run_command` for builds, tests, linting, type checks.

## Build Commands
```bash
npm run dev             # Dev mode
npm run build           # Full build
npm run build:main      # Compile main process only
npm run build:renderer  # Compile renderer only
npm run typecheck       # Type-check only (no emit)
npm run lint            # ESLint
npm run test            # Tests
```

## Code Rules
- TypeScript strict mode — no `any` unless unavoidable.
- Use `fs.promises`, not `fs` callbacks.
- Never use `shell: true` in subprocess calls (security policy).
- IPC channel names are kebab-case: e.g. `ai:chat`, `fs:write-file`.
- `agentTools.ts` is the single source of truth — do not duplicate AI logic.
- Do not write to `dist/` or `build/` directly; edit source and rebuild.

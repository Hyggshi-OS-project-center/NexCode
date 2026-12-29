/**
 * Persistent settings stored in userData directory.
 */
import { app } from 'electron';
import fs from 'fs/promises';
import path from 'path';
import {
  COMPATIBLE_AI_PROVIDER_DEFAULTS,
  DEFAULT_SETTINGS,
  type AppSettings,
  type CompatibleAiProvider,
} from '../../shared/types';
import { defaultTerminalShell } from '../terminal/shellConfig';

let cache: AppSettings = { ...DEFAULT_SETTINGS };

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await fs.readFile(settingsPath(), 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    cache = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      compatibleAiProviders: Object.fromEntries(
        (Object.keys(COMPATIBLE_AI_PROVIDER_DEFAULTS) as CompatibleAiProvider[]).map((provider) => [
          provider,
          {
            ...COMPATIBLE_AI_PROVIDER_DEFAULTS[provider],
            ...parsed.compatibleAiProviders?.[provider],
          },
        ]),
      ) as AppSettings['compatibleAiProviders'],
      terminalShell: parsed.terminalShell ?? defaultTerminalShell(),
    };
  } catch {
    cache = { ...DEFAULT_SETTINGS, terminalShell: defaultTerminalShell() };
  }
  return cache;
}

export function getSettings(): AppSettings {
  return { ...cache };
}

export async function setSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
  cache = { ...cache, ...partial };
  await fs.mkdir(path.dirname(settingsPath()), { recursive: true });
  await fs.writeFile(settingsPath(), JSON.stringify(cache, null, 2), 'utf-8');
  return { ...cache };
}

export function getUserSettingsPath(): string {
  return settingsPath();
}

export function getWorkspaceSettingsPath(workspacePath: string): string {
  return path.join(workspacePath, '.nexcode', 'settings.json');
}

export async function ensureSettingsJson(
  scope: 'user' | 'workspace',
  workspacePath?: string | null,
): Promise<string> {
  if (scope === 'workspace') {
    if (!workspacePath) {
      throw new Error('Open a workspace folder first to edit Workspace settings.json.');
    }
    const target = getWorkspaceSettingsPath(workspacePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    try {
      await fs.access(target);
    } catch {
      await fs.writeFile(target, '{\n}\n', 'utf-8');
    }
    return target;
  }

  const target = settingsPath();
  await fs.mkdir(path.dirname(target), { recursive: true });
  try {
    await fs.access(target);
  } catch {
    await fs.writeFile(target, JSON.stringify(cache, null, 2) + '\n', 'utf-8');
  }
  return target;
}

export async function loadWorkspaceSettings(workspacePath: string): Promise<Partial<AppSettings>> {
  try {
    const raw = await fs.readFile(getWorkspaceSettingsPath(workspacePath), 'utf-8');
    return JSON.parse(raw) as Partial<AppSettings>;
  } catch {
    return {};
  }
}

export async function saveWorkspaceSettings(
  workspacePath: string,
  partial: Partial<AppSettings>,
): Promise<Partial<AppSettings>> {
  const target = getWorkspaceSettingsPath(workspacePath);
  const existing = await loadWorkspaceSettings(workspacePath);
  const merged = { ...existing, ...partial };
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, JSON.stringify(merged, null, 2) + '\n', 'utf-8');
  return merged;
}

app.whenReady().then(() => loadSettings());

/**
 * Detects how this copy of NexCode was installed, at runtime.
 */
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

export interface InstallProbe {
  isPackaged: boolean;
  platform: string;
  execPath: string;
  env: Record<string, string | undefined>;
  readFile: (file: string) => string | null;
  ownedByRpm: (file: string) => boolean;
}

const PKG = 'nexcode-ide';

/** Env vars like SNAP are inherited by child processes, so also require our binary to live there. */
function isInside(file: string, dir: string | undefined): boolean {
  return !!dir && file.startsWith(dir.replace(/\/+$/, '') + '/');
}

export function detectInstallType(probe: InstallProbe): string {
  const { isPackaged, platform, execPath, env } = probe;
  if (!isPackaged) return 'Development';

  if (platform === 'win32') return env.PORTABLE_EXECUTABLE_FILE ? 'Portable' : 'Windows Setup';
  if (platform !== 'linux') return 'Packaged';

  if (isInside(execPath, env.SNAP)) return 'Snap';
  if (env.APPIMAGE && isInside(execPath, env.APPDIR)) return 'AppImage';

  if (isInside(execPath, '/opt')) {
    const files = probe.readFile(path.posix.join('/var/lib/dpkg/info', `${PKG}.list`))?.split('\n') ?? [];
    // The APT repo ships a launcher .deb (scripts/make-apt-stub.sh). Only it owns README.Debian.
    if (files.includes(`/usr/share/doc/${PKG}/README.Debian`)) return 'APT Repository Hyggshi OS';
    if (files.includes(execPath)) return '.deb';
    if (probe.ownedByRpm(execPath)) return '.rpm';
  }
  return 'Archive (tar.gz / zip)';
}

let cached: string | null = null;

export function getInstallType(isPackaged: boolean): string {
  cached ??= detectInstallType({
    isPackaged,
    platform: process.platform,
    execPath: process.execPath,
    env: process.env,
    readFile: (file) => {
      try {
        return fs.readFileSync(file, 'utf8');
      } catch {
        return null;
      }
    },
    ownedByRpm: (file) => {
      try {
        execFileSync('rpm', ['-qf', file], { stdio: 'ignore', timeout: 3000 });
        return true;
      } catch {
        return false;
      }
    },
  });
  return cached;
}

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const TSC_BIN = path.join(
  __dirname,
  '../../node_modules/.bin',
  process.platform === 'win32' ? 'tsc.cmd' : 'tsc',
);

function findEmittedFile(dir, fileName) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findEmittedFile(full, fileName);
      if (found) return found;
    } else if (entry.name === fileName) {
      return full;
    }
  }
  return null;
}

/**
 * Compiles a standalone TypeScript module to CommonJS in a temporary directory
 * using the repo's own `tsc` binary, then loads and returns its exports.
 */
function loadTsModule(relPath, customRequire) {
  const fullPath = path.resolve(__dirname, '../..', relPath);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexcode-ts-test-'));
  try {
    execFileSync(
      TSC_BIN,
      [
        fullPath,
        '--module', 'commonjs',
        '--target', 'es2022',
        '--moduleResolution', 'bundler',
        '--esModuleInterop',
        '--skipLibCheck',
        '--noEmitOnError', 'false',
        '--outDir', tmpDir,
      ],
      { stdio: 'pipe' },
    );
    const targetName = path.basename(fullPath).replace(/\.ts$/, '.js');
    const outFile = findEmittedFile(tmpDir, targetName);
    if (!outFile) {
      throw new Error(`Could not find emitted file ${targetName} in ${tmpDir}`);
    }
    const code = fs.readFileSync(outFile, 'utf8');
    const mod = { exports: {} };
    new Function('exports', 'require', 'module', code)(
      mod.exports,
      customRequire || require,
      mod,
    );
    return mod.exports;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

module.exports = { loadTsModule };

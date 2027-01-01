/**
 * afterPack hooks:
 * - win32:  Embed app icon into NexCode IDE.exe BEFORE NSIS/portable wrappers.
 * - linux:  Preserve chrome-sandbox so electron-builder's postinst can configure
 *           SUID (4755) or user-namespace (0755) permissions properly on install.
 */
const fs = require('fs');
const path = require('path');

module.exports = async function afterPack(context) {
  // ---- Windows: embed icon ----
  if (context.electronPlatformName === 'win32') {
    await embedIcon(context);
    return;
  }

  // ---- Linux: verify chrome-sandbox is preserved ----
  if (context.electronPlatformName === 'linux') {
    ensureNodePty(context);
    ensureChromeSandbox(context);
  }
};

/** Fail the build if the integrated terminal's native module was not packaged. */
function ensureNodePty(context) {
  const { Arch } = require('builder-util');
  const base = path.join(context.appOutDir, 'resources', 'app.asar.unpacked', 'node_modules', 'node-pty');
  const candidates = [
    path.join(base, 'build', 'Release', 'pty.node'),
    path.join(base, 'prebuilds', `linux-${Arch[context.arch]}`, 'pty.node'),
  ];
  if (!candidates.some((file) => fs.existsSync(file))) {
    throw new Error('[afterPack] node-pty has no Linux pty.node - run "npm rebuild node-pty" first');
  }
}

/** Embed icon into the Windows executable (rcedit). */
async function embedIcon(context) {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const iconPath = path.join(root, 'build', 'icon.ico');
  const exeName = `${pkg.build?.win?.executableName || pkg.productName || 'NexCode IDE'}.exe`;
  const exePath = path.join(context.appOutDir, exeName);

  if (!fs.existsSync(iconPath)) {
    console.warn('[afterPack] Missing build/icon.ico — run npm run icons');
    return;
  }
  if (!fs.existsSync(exePath)) {
    console.warn(`[afterPack] App exe not found: ${exePath}`);
    return;
  }

  const { rcedit } = await import('rcedit');
  await rcedit(exePath, {
    icon: iconPath,
    'file-version': pkg.version,
    'product-version': pkg.version,
    'version-string': {
      FileDescription: pkg.productName || pkg.name,
      ProductName: pkg.productName || pkg.name,
      InternalFilename: pkg.build?.win?.executableName || pkg.productName || 'NexCode IDE',
    },
  });
  console.log(`[afterPack] Embedded icon into ${exePath}`);
}

/**
 * Ensure chrome-sandbox is kept intact in Linux packages and is executable.
 * For .deb/.rpm installs, electron-builder's default postinst template
 * configures chmod 4755 (when user namespaces are unavailable) or 0755.
 */
function ensureChromeSandbox(context) {
  const sandboxPath = path.join(context.appOutDir, 'chrome-sandbox');
  if (!fs.existsSync(sandboxPath)) {
    console.warn(`[afterPack] WARNING: chrome-sandbox not found at ${sandboxPath}`);
    return;
  }
  try {
    const stat = fs.statSync(sandboxPath);
    if ((stat.mode & 0o755) !== 0o755) {
      fs.chmodSync(sandboxPath, 0o755);
    }
    console.log(`[afterPack] Verified chrome-sandbox: ${sandboxPath}`);
  } catch (err) {
    console.warn(`[afterPack] Could not verify chrome-sandbox permissions: ${err.message}`);
  }
}

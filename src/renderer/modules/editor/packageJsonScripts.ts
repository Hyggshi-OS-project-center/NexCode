/**
 * Registers a Monaco Hover provider for `package.json` files (VS Code-style):
 * hovering over a script name under `"scripts": { ... }` shows a clean
 * clickable "Run Script" link without cluttering every line with CodeLens.
 */
import * as monaco from 'monaco-editor';

let registered = false;

export function registerPackageJsonScriptCodeLens(
  onRunScript: (scriptName: string) => void,
): void {
  if (registered) return;
  registered = true;

  const commandId = 'nexcode.runPackageJsonScript';
  monaco.editor.registerCommand(commandId, (_accessor, scriptName: unknown) => {
    if (typeof scriptName === 'string' && scriptName.trim()) {
      onRunScript(scriptName.trim());
    }
  });

  monaco.languages.registerHoverProvider('json', {
    provideHover(model, position) {
      const uriPath = model.uri.path.replace(/\\/g, '/').toLowerCase();
      if (!uriPath.endsWith('/package.json') && uriPath !== 'package.json') {
        return null;
      }

      const lines = model.getLinesContent();
      let inScripts = false;
      let braceDepth = 0;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (!inScripts) {
          if (/"scripts"\s*:\s*\{/.test(line)) {
            inScripts = true;
            braceDepth = 1;
            const afterOpen = line.slice(line.indexOf('{') + 1);
            for (const ch of afterOpen) {
              if (ch === '{') braceDepth++;
              else if (ch === '}') braceDepth--;
            }
            if (braceDepth <= 0) inScripts = false;
          }
          continue;
        }

        if (i + 1 === position.lineNumber && braceDepth === 1) {
          const match = /^(\s*)"([^"]+)"(\s*:\s*)/.exec(line);
          if (match) {
            const scriptName = match[2];
            const startCol = match[1].length + 1;
            const endCol = startCol + scriptName.length + 2;
            if (position.column >= startCol && position.column <= endCol) {
              const args = encodeURIComponent(JSON.stringify([scriptName]));
              return {
                range: {
                  startLineNumber: position.lineNumber,
                  startColumn: startCol,
                  endLineNumber: position.lineNumber,
                  endColumn: endCol,
                },
                contents: [
                  {
                    isTrusted: { enabledCommands: [commandId] },
                    value: `[Run Script](command:${commandId}?${args} "Run npm run ${scriptName} in terminal")`,
                  },
                ],
              };
            }
          }
          return null;
        }

        for (const ch of line) {
          if (ch === '{') braceDepth++;
          else if (ch === '}') braceDepth--;
        }
        if (braceDepth <= 0) {
          inScripts = false;
        }
      }

      return null;
    },
  });
}

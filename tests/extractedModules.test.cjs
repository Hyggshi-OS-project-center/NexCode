const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/loadTs.cjs');

test('renderChatMarkdown escapes untrusted HTML and renders safe markdown', () => {
  const { renderChatMarkdown, escapeChatHtml, guessChatMimeType } = loadTsModule(
    'src/renderer/modules/chat/chatMarkdown.ts',
  );

  assert.equal(
    escapeChatHtml('<script>"x"</script>\nline2'),
    '&lt;script&gt;&quot;x&quot;&lt;/script&gt;<br>line2',
  );

  const md = renderChatMarkdown('# Title\n\n<img src=x onerror=alert(1)>\n\n**bold** and `code`\n\n```js\nconst a = 1 < 2;\n```');
  assert.match(md, /<h1 class="chat-md-h1">Title<\/h1>/);
  assert.doesNotMatch(md, /<img\s+src=x/);
  assert.match(md, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(md, /<strong>bold<\/strong>/);
  assert.match(md, /<code class="chat-inline-code">code<\/code>/);
  assert.match(md, /const a = 1 &lt; 2;/);

  assert.equal(guessChatMimeType('file.json'), 'application/json');
  assert.equal(guessChatMimeType('notes.md'), 'text/markdown');
  assert.equal(guessChatMimeType('data.bin'), 'text/plain');
});

test('RecentFilesService caches, skips virtual paths, clears, and shortens labels', async () => {
  const { RecentFilesService } = loadTsModule(
    'src/renderer/services/RecentFilesService.ts',
    (id) => {
      if (id === '../utils/pathUtils') {
        return { basename: (p) => p.split(/[/\\]/).pop() ?? p };
      }
      if (id === '../utils/documentPaths') {
        return { isVirtualUntitledPath: (p) => p.startsWith('untitled:') };
      }
      return require(id);
    },
  );

  let stored = ['/a/b/one.ts'];
  let getCalls = 0;
  const service = new RecentFilesService({
    getRecentFiles: async () => {
      getCalls += 1;
      return [...stored];
    },
    pushRecentFile: async (p) => {
      stored = [p, ...stored.filter((x) => x !== p)];
      return [...stored];
    },
    clearRecentFiles: async () => {
      stored = [];
    },
    shouldSkip: (p) => p === 'welcome',
  }, 60_000);

  assert.deepEqual(await service.refresh(), ['/a/b/one.ts']);
  assert.deepEqual(await service.getCached(), ['/a/b/one.ts']);
  assert.equal(getCalls, 1);

  await service.push('welcome');
  await service.push('untitled:1');
  await service.push('untitled-2.txt');
  assert.deepEqual(service.getSnapshot(), ['/a/b/one.ts']);

  await service.push('/c/d/two.ts');
  assert.deepEqual(service.getSnapshot(), ['/c/d/two.ts', '/a/b/one.ts']);

  await service.clear();
  assert.deepEqual(service.getSnapshot(), []);

  assert.equal(
    RecentFilesService.shortenLabel('/home/user/project/src/index.ts'),
    'index.ts  \u2014  /home/user/project/src',
  );
  const longPath = '/very/long/nested/directory/structure/that/exceeds/forty/chars/file.ts';
  const shortened = RecentFilesService.shortenLabel(longPath);
  assert.ok(shortened.startsWith('file.ts  \u2014  \u2026'));
});

/** Pure HTML escaping and markdown rendering helpers for ChatPanel. */

export function escapeChatHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '<br>');
}

export function escapeChatAttr(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeRawChatHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderChatMarkdown(text: string): string {
  // Step 1: extract fenced code blocks (preserved verbatim)
  const codeBlocks: string[] = [];
  let result = text.replace(
    /```(\w*)\n([\s\S]*?)```/g,
    (_match, lang: string, code: string) => {
      const token = `@@CHAT_CODE_BLOCK_${codeBlocks.length}@@`;
      const langLabel = escapeRawChatHtml(lang || 'code');
      const escapedCode = escapeRawChatHtml(code);
      codeBlocks.push(
        `<div class="chat-code-block"><div class="chat-code-header"><span class="chat-code-lang">${langLabel}</span><button type="button" class="chat-code-copy">Copy</button></div><pre><code>${escapedCode}</code></pre></div>`,
      );
      return token;
    },
  );

  // Step 2: process line-by-line for block elements
  const lines = result.split('\n');
  const output: string[] = [];
  let inList = false;
  let listTag = '';

  const flushList = () => {
    if (inList) {
      output.push(`</${listTag}>`);
      inList = false;
      listTag = '';
    }
  };

  for (const rawLine of lines) {
    if (/^---+$/.test(rawLine.trim())) {
      flushList();
      output.push('<hr style="border:none;border-top:1px solid var(--border-subtle);margin:8px 0;">');
      continue;
    }

    const headingMatch = rawLine.match(/^(#{1,3})\s+(.*)/);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      const content = escapeRawChatHtml(headingMatch[2]);
      output.push(`<h${level} class="chat-md-h${level}">${content}</h${level}>`);
      continue;
    }

    const ulMatch = rawLine.match(/^(\s*)[*-]\s+(.*)/);
    if (ulMatch) {
      if (!inList || listTag !== 'ul') {
        flushList();
        output.push('<ul class="chat-md-list">');
        inList = true;
        listTag = 'ul';
      }
      output.push(`<li>${escapeRawChatHtml(ulMatch[2])}</li>`);
      continue;
    }

    const olMatch = rawLine.match(/^(\s*)\d+\.\s+(.*)/);
    if (olMatch) {
      if (!inList || listTag !== 'ol') {
        flushList();
        output.push('<ol class="chat-md-list">');
        inList = true;
        listTag = 'ol';
      }
      output.push(`<li>${escapeRawChatHtml(olMatch[2])}</li>`);
      continue;
    }

    // Must escape untrusted model output before applying inline markdown patterns.
    flushList();
    output.push(escapeRawChatHtml(rawLine));
  }

  flushList();
  result = output.join('\n');

  // Step 3: inline styles
  result = result.replace(/!\[([^\]\n]*)\](?:<br>|\s)*\((https?:\/\/[^\s)<]+|data:image\/[^\s)<]+)\)/g, (_m, alt: string, url: string) => {
    const safeAlt = alt.trim() || 'Generated image';
    return `<div class="chat-md-image"><img class="chat-generated-img" src="${url}" alt="${safeAlt}" loading="lazy" /></div>`;
  });
  result = result.replace(/\[([^\]\n]+)\](?:<br>|\s)*\((https?:\/\/[^\s)<]+)\)/g, (_m, label: string, url: string) => {
    return `<a class="chat-md-link" href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  result = result.replace(/(^|[\s(>])(https?:\/\/[^\s<)"']+)/g, (_m, prefix: string, url: string) => {
    return `${prefix}<a class="chat-md-link" href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`;
  });
  result = result.replace(/~~(.+?)~~/g, '<del>$1</del>');
  result = result.replace(/`([^`\n]+)`/g, '<code class="chat-inline-code">$1</code>');
  result = result.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  result = result.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '<em>$1</em>');
  result = result.replace(/\n(?!<\/?(?:ul|ol|li|h[1-3]|hr))/g, '<br>');

  // Step 4: restore code blocks
  codeBlocks.forEach((block, index) => {
    result = result.replace(`@@CHAT_CODE_BLOCK_${index}@@`, block);
  });

  return result;
}

export function guessChatMimeType(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase();
  if (ext === 'json') return 'application/json';
  if (ext === 'html') return 'text/html';
  if (ext === 'css') return 'text/css';
  if (ext === 'md') return 'text/markdown';
  return 'text/plain';
}

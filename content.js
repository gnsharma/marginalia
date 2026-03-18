// ============================================================
// Marginalia — Content Script
// ============================================================

(function () {
  'use strict';
  const browser = globalThis.browser || globalThis.chrome;

  // --- SVG Icons ---
  const ICONS = {
    code: `<svg viewBox="0 0 16 16"><path d="M4.72 3.22a.75.75 0 011.06 1.06L2.06 8l3.72 3.72a.75.75 0 11-1.06 1.06L.47 8.53a.75.75 0 010-1.06l4.25-4.25zm6.56 0a.75.75 0 10-1.06 1.06L13.94 8l-3.72 3.72a.75.75 0 101.06 1.06l4.25-4.25a.75.75 0 000-1.06l-4.25-4.25z"/></svg>`,
    comment: `<svg viewBox="0 0 16 16"><path d="M1 2.75C1 1.784 1.784 1 2.75 1h10.5c.966 0 1.75.784 1.75 1.75v7.5A1.75 1.75 0 0113.25 12H9.06l-2.573 2.573A1.458 1.458 0 014 13.543V12H2.75A1.75 1.75 0 011 10.25v-7.5zm1.75-.25a.25.25 0 00-.25.25v7.5c0 .138.112.25.25.25h2a.75.75 0 01.75.75v2.19l2.72-2.72a.749.749 0 01.53-.22h4.5a.25.25 0 00.25-.25v-7.5a.25.25 0 00-.25-.25H2.75z"/></svg>`,
  };

  // --- State ---
  let settings = { ghToken: '', commentMode: 'both' };
  let diffDataCache = {}; // { filePath: { lines, lineMap } }

  // --- Helpers ---
  function toast(msg, type = 'info') {
    const el = document.createElement('div');
    el.className = `mdrc-toast ${type}`;
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function parsePRUrl() {
    const m = window.location.pathname.match(/^\/([^/]+)\/([^/]+)\/pull\/(\d+)/);
    if (!m) return null;
    return { owner: m[1], repo: m[2], prNumber: parseInt(m[3], 10) };
  }

  async function ghAPI(path, options = {}) {
    let res;
    try {
      res = await fetch(`https://api.github.com${path}`, {
        headers: {
          Authorization: `token ${settings.ghToken}`,
          Accept: 'application/vnd.github.v3+json',
          'Content-Type': 'application/json',
          ...options.headers,
        },
        ...options,
      });
    } catch (networkErr) {
      // Network error when token is set likely means missing host permission (Firefox)
      if (settings.ghToken) {
        toast('Grant api.github.com access in extension permissions to use inline commenting.', 'error');
      }
      throw networkErr;
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      // 403 with a valid token likely means missing host permission (Firefox)
      if (res.status === 403 && settings.ghToken && err.message?.includes('Resource not accessible')) {
        toast('Grant api.github.com access in extension permissions to use inline commenting.', 'error');
      }
      throw new Error(err.message || `GitHub API error: ${res.status}`);
    }
    return res.json();
  }

  // --- Diff Parsing ---

  // Fetch the diff for a specific file and build a line-number map
  async function fetchFileDiff(pr, filePath) {
    if (diffDataCache[filePath]) return diffDataCache[filePath];

    // Get the PR diff
    const files = await ghAPI(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.prNumber}/files?per_page=100`);
    const file = files.find(f => f.filename === filePath);
    if (!file || !file.patch) {
      throw new Error(`No diff found for ${filePath}`);
    }

    // Parse the unified diff patch to build a mapping:
    // For each line in the "new" file, record its position in the diff
    const lines = file.patch.split('\n');
    const lineMap = {}; // newLineNumber -> diffPosition
    let newLine = 0;
    let diffPosition = 0;

    for (const line of lines) {
      diffPosition++;
      const hunkMatch = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (hunkMatch) {
        newLine = parseInt(hunkMatch[1], 10) - 1; // will be incremented below
        continue;
      }
      if (line.startsWith('-')) {
        // Removed line — no new line number
        continue;
      }
      if (line.startsWith('+') || !line.startsWith('\\')) {
        // Added or context line
        newLine++;
        lineMap[newLine] = diffPosition;
      }
    }

    diffDataCache[filePath] = { patch: file.patch, lineMap, sha: file.sha };
    return diffDataCache[filePath];
  }

  // Fetch the raw file content from the PR head to match rendered blocks to line numbers
  async function fetchFileContent(pr, filePath) {
    const prData = await ghAPI(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.prNumber}`);
    const headRef = prData.head.sha;
    const fileData = await ghAPI(`/repos/${pr.owner}/${pr.repo}/contents/${filePath}?ref=${headRef}`);
    return atob(fileData.content.replace(/\n/g, ''));
  }

  // Given rendered text content, try to find the best matching line range in the source
  function findMatchingLines(sourceContent, blockText) {
    const sourceLines = sourceContent.split('\n');
    const normalizedBlock = blockText.trim().replace(/\s+/g, ' ').toLowerCase();

    if (!normalizedBlock) return null;

    let bestMatch = null;
    let bestScore = 0;

    // Try to find a contiguous range of lines that best matches the block text
    for (let start = 0; start < sourceLines.length; start++) {
      let accumulated = '';
      for (let end = start; end < Math.min(start + 30, sourceLines.length); end++) {
        const line = sourceLines[end]
          .replace(/^#{1,6}\s+/, '')  // strip heading markers
          .replace(/^[-*+]\s+/, '')    // strip list markers
          .replace(/^>\s+/, '')        // strip blockquote markers
          .replace(/\*\*|__|[*_`]/g, '') // strip inline formatting
          .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // strip links
          .trim();

        if (accumulated) accumulated += ' ';
        accumulated += line;

        const normalizedAcc = accumulated.replace(/\s+/g, ' ').toLowerCase();

        // Calculate overlap score
        if (normalizedAcc.length === 0) continue;

        // Check if the block text appears in the accumulated lines (or vice versa)
        let score = 0;
        if (normalizedAcc.includes(normalizedBlock)) {
          score = normalizedBlock.length / normalizedAcc.length;
        } else if (normalizedBlock.includes(normalizedAcc)) {
          score = normalizedAcc.length / normalizedBlock.length;
        } else {
          // Partial word overlap
          const blockWords = normalizedBlock.split(' ');
          const accWords = normalizedAcc.split(' ');
          const overlap = blockWords.filter(w => accWords.includes(w)).length;
          score = overlap / Math.max(blockWords.length, accWords.length);
        }

        if (score > bestScore && score > 0.4) {
          bestScore = score;
          bestMatch = { startLine: start + 1, endLine: end + 1 };
        }
      }
    }

    return bestMatch;
  }

  // --- UI Injection ---

  function getFileContainer(el) {
    return el.closest('[data-tagsearch-path]') || el.closest('.file');
  }

  function getFilePath(fileContainer) {
    return fileContainer?.getAttribute('data-tagsearch-path') ||
      fileContainer?.querySelector('.file-header [title]')?.getAttribute('title') ||
      fileContainer?.querySelector('.file-info a')?.textContent?.trim();
  }

  // Find all rich diff content blocks (paragraphs, headings, list items, etc.)
  function findRichDiffBlocks(fileContainer) {
    // GitHub renders rich diffs inside a .markdown-body element within the diff
    const richBody = fileContainer.querySelector('.markdown-body');
    if (!richBody) return [];

    // Select block-level elements that represent commentable content
    const selectors = [
      ':scope > p',
      ':scope > h1', ':scope > h2', ':scope > h3',
      ':scope > h4', ':scope > h5', ':scope > h6',
      ':scope > ul', ':scope > ol',
      ':scope > blockquote',
      ':scope > pre',
      ':scope > table',
      ':scope > .highlight',
    ];

    return Array.from(richBody.querySelectorAll(selectors.join(', ')))
      .filter(el => el.parentElement === richBody || el.parentElement.closest('.markdown-body') === richBody);
  }

  function switchToSourceDiff(fileContainer) {
    // GitHub has a button/menu to toggle between rich and source diff
    // Look for the "Display the source diff" button
    const toggleBtn = fileContainer.querySelector(
      'button[aria-label="Display the source diff"], ' +
      '.js-toggle-rich-diff, ' +
      '[data-toggle-rich-diff], ' +
      '.file-header details summary'
    );

    if (toggleBtn) {
      toggleBtn.click();
      toast('Switched to source diff — you can comment on lines now', 'success');
      return;
    }

    // Try the kebab menu approach
    const menu = fileContainer.querySelector('.file-header .dropdown-details, .file-header details.details-overlay');
    if (menu) {
      const summary = menu.querySelector('summary');
      if (summary) summary.click();
      setTimeout(() => {
        const sourceOption = Array.from(menu.querySelectorAll('button, a, [role="menuitem"]'))
          .find(el => el.textContent.includes('source') || el.textContent.includes('Source'));
        if (sourceOption) {
          sourceOption.click();
          toast('Switched to source diff', 'success');
        } else {
          // Close menu if we couldn't find the option
          if (summary) summary.click();
          toast('Could not find source diff toggle. Try the file menu manually.', 'error');
        }
      }, 100);
      return;
    }

    toast('Could not find diff toggle button', 'error');
  }

  async function submitInlineComment(pr, filePath, lineNumber, body) {
    const diffData = await fetchFileDiff(pr, filePath);
    const position = diffData.lineMap[lineNumber];

    if (!position) {
      // Fallback: try to find the closest mapped line
      const mappedLines = Object.keys(diffData.lineMap).map(Number).sort((a, b) => a - b);
      const closest = mappedLines.reduce((prev, curr) =>
        Math.abs(curr - lineNumber) < Math.abs(prev - lineNumber) ? curr : prev
      , mappedLines[0]);

      if (closest && Math.abs(closest - lineNumber) <= 5) {
        const fallbackPosition = diffData.lineMap[closest];
        return await ghAPI(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.prNumber}/comments`, {
          method: 'POST',
          body: JSON.stringify({
            body,
            commit_id: diffData.sha,
            path: filePath,
            position: fallbackPosition,
          }),
        });
      }

      // Use the newer line-based API as final fallback
      const prData = await ghAPI(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.prNumber}`);
      return await ghAPI(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.prNumber}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          body,
          commit_id: prData.head.sha,
          path: filePath,
          line: lineNumber,
          side: 'RIGHT',
        }),
      });
    }

    return await ghAPI(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.prNumber}/comments`, {
      method: 'POST',
      body: JSON.stringify({
        body,
        commit_id: diffData.sha,
        path: filePath,
        position,
      }),
    });
  }

  function createCommentForm(block, pr, filePath, lineMatch) {
    // Remove existing form if any
    const existing = block.parentElement.querySelector('.mdrc-comment-form');
    if (existing) { existing.remove(); return; }

    const form = document.createElement('div');
    form.className = 'mdrc-comment-form';

    const lineInfo = lineMatch
      ? `Commenting on line${lineMatch.startLine !== lineMatch.endLine ? `s ${lineMatch.startLine}-${lineMatch.endLine}` : ` ${lineMatch.startLine}`}`
      : 'Commenting on this block';

    form.innerHTML = `
      <textarea placeholder="${lineInfo}. Write your comment (Markdown supported)..." autofocus></textarea>
      <div class="mdrc-form-actions">
        <button class="mdrc-form-btn cancel">Cancel</button>
        <button class="mdrc-form-btn primary submit" disabled>Comment</button>
      </div>
    `;

    const textarea = form.querySelector('textarea');
    const submitBtn = form.querySelector('.submit');
    const cancelBtn = form.querySelector('.cancel');

    textarea.addEventListener('input', () => {
      submitBtn.disabled = !textarea.value.trim();
    });

    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { form.remove(); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && textarea.value.trim()) {
        submitBtn.click();
      }
    });

    cancelBtn.addEventListener('click', () => form.remove());

    submitBtn.addEventListener('click', async () => {
      const body = textarea.value.trim();
      if (!body) return;

      submitBtn.disabled = true;
      submitBtn.innerHTML = `<span class="mdrc-spinner"></span>`;

      try {
        const targetLine = lineMatch ? lineMatch.startLine : 1;
        await submitInlineComment(pr, filePath, targetLine, body);
        toast('Comment posted!', 'success');
        form.remove();
      } catch (err) {
        toast(`Failed: ${err.message}`, 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Comment';
      }
    });

    block.insertAdjacentElement('afterend', form);
    textarea.focus();
  }

  // --- Main Injection Logic ---

  async function processFile(fileContainer, pr) {
    const filePath = getFilePath(fileContainer);
    if (!filePath || !filePath.match(/\.(md|markdown|mdx|txt)$/i)) return;

    // Check if this is actually a rich diff (not source diff)
    const richBody = fileContainer.querySelector('.markdown-body');
    if (!richBody) return;

    // Avoid double-processing
    if (fileContainer.dataset.mdrcProcessed) return;
    fileContainer.dataset.mdrcProcessed = 'true';

    const blocks = findRichDiffBlocks(fileContainer);
    if (blocks.length === 0) return;

    // Pre-fetch file content for line matching (if inline mode is enabled)
    let sourceContent = null;
    if (settings.commentMode !== 'jump' && settings.ghToken) {
      try {
        sourceContent = await fetchFileContent(pr, filePath);
      } catch (e) {
        console.warn('[MDRC] Could not fetch file content:', e);
      }
    }

    blocks.forEach((block) => {
      block.classList.add('mdrc-block');

      const actions = document.createElement('div');
      actions.className = 'mdrc-actions';

      const showJump = settings.commentMode === 'both' || settings.commentMode === 'jump';
      const showInline = (settings.commentMode === 'both' || settings.commentMode === 'inline') && settings.ghToken;

      // Approach 1: Jump to source button
      if (showJump) {
        const jumpBtn = document.createElement('button');
        jumpBtn.className = 'mdrc-btn';
        jumpBtn.title = 'Switch to source diff to comment';
        jumpBtn.innerHTML = ICONS.code;
        jumpBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          switchToSourceDiff(fileContainer);
        });
        actions.appendChild(jumpBtn);
      }

      // Approach 2: Inline comment button
      if (showInline) {
        const commentBtn = document.createElement('button');
        commentBtn.className = 'mdrc-btn';
        commentBtn.title = 'Add inline comment';
        commentBtn.innerHTML = ICONS.comment;
        commentBtn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();

          let lineMatch = null;
          if (sourceContent) {
            const textContent = block.textContent || '';
            lineMatch = findMatchingLines(sourceContent, textContent);
          }

          createCommentForm(block, pr, filePath, lineMatch);
        });
        actions.appendChild(commentBtn);
      }

      if (actions.children.length > 0) {
        block.prepend(actions);
      }
    });

    if (blocks.length > 0) {
      const count = blocks.length;
      console.log(`[MDRC] Processed ${filePath}: ${count} commentable blocks`);
    }
  }

  // --- Initialization ---

  async function init() {
    const pr = parsePRUrl();
    if (!pr) return;

    // Load settings
    const data = await new Promise(resolve =>
      browser.storage.local.get(['ghToken', 'commentMode'], resolve)
    );
    settings.ghToken = data.ghToken || '';
    settings.commentMode = data.commentMode || 'both';

    if (!settings.ghToken && settings.commentMode !== 'jump') {
      console.log('[MDRC] No GitHub token set. Inline commenting disabled. Set token in extension popup.');
    }

    // Process existing files
    const fileContainers = document.querySelectorAll('[data-tagsearch-path], .file');
    fileContainers.forEach(fc => processFile(fc, pr));

    // Watch for dynamically loaded files (GitHub uses lazy loading)
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== 1) continue;
          const containers = node.matches?.('[data-tagsearch-path], .file')
            ? [node]
            : Array.from(node.querySelectorAll?.('[data-tagsearch-path], .file') || []);
          containers.forEach(fc => processFile(fc, pr));
        }
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });
  }

  // Handle GitHub's SPA navigation (turbo/pjax)
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Re-init on turbo navigation
  document.addEventListener('turbo:load', () => {
    diffDataCache = {};
    document.querySelectorAll('[data-mdrc-processed]').forEach(el => {
      delete el.dataset.mdrcProcessed;
    });
    init();
  });
})();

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
  let diffDataCache = {};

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

  // --- GitHub API ---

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
      if (settings.ghToken) {
        toast('Grant api.github.com access in extension permissions to use inline commenting.', 'error');
      }
      throw networkErr;
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      if (res.status === 403 && settings.ghToken && err.message?.includes('Resource not accessible')) {
        toast('Grant api.github.com access in extension permissions to use inline commenting.', 'error');
      }
      throw new Error(err.message || `GitHub API error: ${res.status}`);
    }
    return res.json();
  }

  // --- Diff Parsing ---

  async function fetchFileDiff(pr, filePath) {
    if (diffDataCache[filePath]) return diffDataCache[filePath];

    const files = await ghAPI(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.prNumber}/files?per_page=100`);
    const file = files.find(f => f.filename === filePath);
    if (!file || !file.patch) throw new Error(`No diff found for ${filePath}`);

    const lines = file.patch.split('\n');
    const lineMap = {};
    let newLine = 0;
    let diffPosition = 0;

    for (const line of lines) {
      diffPosition++;
      const hunkMatch = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (hunkMatch) { newLine = parseInt(hunkMatch[1], 10) - 1; continue; }
      if (line.startsWith('-')) continue;
      if (line.startsWith('+') || !line.startsWith('\\')) { newLine++; lineMap[newLine] = diffPosition; }
    }

    diffDataCache[filePath] = { patch: file.patch, lineMap, sha: file.sha };
    return diffDataCache[filePath];
  }

  async function fetchFileContent(pr, filePath) {
    const prData = await ghAPI(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.prNumber}`);
    const fileData = await ghAPI(`/repos/${pr.owner}/${pr.repo}/contents/${filePath}?ref=${prData.head.sha}`);
    return atob(fileData.content.replace(/\n/g, ''));
  }

  function findMatchingLines(sourceContent, blockText) {
    const sourceLines = sourceContent.split('\n');
    const normalizedBlock = blockText.trim().replace(/\s+/g, ' ').toLowerCase();
    if (!normalizedBlock) return null;

    let bestMatch = null;
    let bestScore = 0;

    for (let start = 0; start < sourceLines.length; start++) {
      let accumulated = '';
      for (let end = start; end < Math.min(start + 30, sourceLines.length); end++) {
        const line = sourceLines[end]
          .replace(/^#{1,6}\s+/, '').replace(/^[-*+]\s+/, '').replace(/^>\s+/, '')
          .replace(/\*\*|__|[*_`]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
        if (accumulated) accumulated += ' ';
        accumulated += line;

        const normalizedAcc = accumulated.replace(/\s+/g, ' ').toLowerCase();
        if (!normalizedAcc.length) continue;

        let score = 0;
        if (normalizedAcc.includes(normalizedBlock)) score = normalizedBlock.length / normalizedAcc.length;
        else if (normalizedBlock.includes(normalizedAcc)) score = normalizedAcc.length / normalizedBlock.length;
        else {
          const blockWords = normalizedBlock.split(' ');
          const accWords = normalizedAcc.split(' ');
          score = blockWords.filter(w => accWords.includes(w)).length / Math.max(blockWords.length, accWords.length);
        }

        if (score > bestScore && score > 0.4) { bestScore = score; bestMatch = { startLine: start + 1, endLine: end + 1 }; }
      }
    }
    return bestMatch;
  }

  // --- Inline Comment Submission ---

  async function submitInlineComment(pr, filePath, lineNumber, body) {
    const diffData = await fetchFileDiff(pr, filePath);
    const prData = await ghAPI(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.prNumber}`);
    const commitId = prData.head.sha;
    const position = diffData.lineMap[lineNumber];

    if (!position) {
      const mappedLines = Object.keys(diffData.lineMap).map(Number).sort((a, b) => a - b);
      const closest = mappedLines.reduce((prev, curr) =>
        Math.abs(curr - lineNumber) < Math.abs(prev - lineNumber) ? curr : prev, mappedLines[0]);

      if (closest && Math.abs(closest - lineNumber) <= 5) {
        return await ghAPI(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.prNumber}/comments`, {
          method: 'POST',
          body: JSON.stringify({ body, commit_id: commitId, path: filePath, position: diffData.lineMap[closest] }),
        });
      }

      return await ghAPI(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.prNumber}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body, commit_id: commitId, path: filePath, line: lineNumber, side: 'RIGHT' }),
      });
    }

    return await ghAPI(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.prNumber}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body, commit_id: commitId, path: filePath, position }),
    });
  }

  // --- Comment Form UI ---

  function createCommentForm(block, pr, filePath, lineMatch) {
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
        <button class="mdrc-form-btn cancel" style="text-decoration:none!important">Cancel</button>
        <button class="mdrc-form-btn primary submit" style="text-decoration:none!important" disabled>Comment</button>
      </div>`;

    const textarea = form.querySelector('textarea');
    const submitBtn = form.querySelector('.submit');

    textarea.addEventListener('input', () => { submitBtn.disabled = !textarea.value.trim(); });
    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { form.remove(); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && textarea.value.trim()) submitBtn.click();
    });
    form.querySelector('.cancel').addEventListener('click', () => form.remove());

    submitBtn.addEventListener('click', async () => {
      const body = textarea.value.trim();
      if (!body) return;
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<span class="mdrc-spinner"></span>`;
      try {
        await submitInlineComment(pr, filePath, lineMatch ? lineMatch.startLine : 1, body);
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

  // --- UI Injection ---

  function findRichDiffBlocks(richBody) {
    if (!richBody) return [];
    const contentTags = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'blockquote', 'pre', 'table'];
    return Array.from(richBody.querySelectorAll('.rich-diff-level-zero'))
      .filter(el => contentTags.includes(el.tagName.toLowerCase()) || el.classList.contains('highlight'));
  }

  function getFilePath(diffContainer) {
    return diffContainer?.querySelector('[data-file-path]')?.getAttribute('data-file-path') ||
      diffContainer?.querySelector('h3 a code')?.textContent?.replace(/\u200E/g, '').trim();
  }

  function switchToSourceDiff(diffContainer) {
    // New GitHub UI: segmented control with "File view" label
    const toggleBtn = diffContainer.querySelector('ul[aria-label="File view"] button[aria-current="false"]');
    if (toggleBtn) {
      toggleBtn.click();
      toast('Switched to source diff — you can comment on lines now', 'success');
      return;
    }
    toast('Could not find diff toggle button', 'error');
  }

  // --- Main Injection Logic ---

  async function processRichDiff(richBody, pr) {
    if (richBody.dataset.mdrcProcessed) return;
    richBody.dataset.mdrcProcessed = 'true';

    const blocks = findRichDiffBlocks(richBody);
    if (blocks.length === 0) return;

    // Walk up to the diff container that has the file header + toggle controls
    const diffContainer = richBody.closest('[id^="diff-"]') || richBody.closest('.prose-diff')?.parentElement?.parentElement;
    const filePath = getFilePath(diffContainer);

    // Pre-fetch file content for line matching
    let sourceContent = null;
    if (filePath && settings.commentMode !== 'jump' && settings.ghToken) {
      try { sourceContent = await fetchFileContent(pr, filePath); }
      catch (e) { console.warn('[MDRC] Could not fetch file content:', e); }
    }

    blocks.forEach((block) => {
      block.classList.add('mdrc-block');

      const actions = document.createElement('div');
      actions.className = 'mdrc-actions';

      const showJump = settings.commentMode === 'both' || settings.commentMode === 'jump';
      const showInline = (settings.commentMode === 'both' || settings.commentMode === 'inline') && settings.ghToken && filePath;

      if (showJump) {
        const jumpBtn = document.createElement('button');
        jumpBtn.className = 'mdrc-btn';
        jumpBtn.title = 'Switch to source diff to comment';
        jumpBtn.innerHTML = ICONS.code;
        jumpBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          switchToSourceDiff(diffContainer);
        });
        actions.appendChild(jumpBtn);
      }

      if (showInline) {
        const commentBtn = document.createElement('button');
        commentBtn.className = 'mdrc-btn';
        commentBtn.title = 'Add inline comment';
        commentBtn.innerHTML = ICONS.comment;
        commentBtn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          const lineMatch = sourceContent ? findMatchingLines(sourceContent, block.textContent || '') : null;
          createCommentForm(block, pr, filePath, lineMatch);
        });
        actions.appendChild(commentBtn);
      }

      if (actions.children.length > 0) block.prepend(actions);
    });

    console.log(`[MDRC] Processed ${filePath || '(unknown file)'}: ${blocks.length} commentable blocks`);
  }

  // --- Find and process all rich diffs on the page ---

  function processAllRichDiffs(pr) {
    document.querySelectorAll('.prose-diff .markdown-body').forEach(richBody => {
      if (richBody.dataset.mdrcProcessed) return;
      processRichDiff(richBody, pr);
    });
  }

  // --- Initialization ---

  async function init() {
    const pr = parsePRUrl();
    if (!pr) return;

    const data = await new Promise(resolve =>
      browser.storage.local.get(['ghToken', 'commentMode'], resolve)
    );
    settings.ghToken = data.ghToken || '';
    settings.commentMode = data.commentMode || 'both';

    if (!settings.ghToken && settings.commentMode !== 'jump') {
      console.log('[MDRC] No GitHub token set. Inline commenting disabled. Set token in extension popup.');
    }

    processAllRichDiffs(pr);

    const observer = new MutationObserver(() => processAllRichDiffs(pr));
    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  document.addEventListener('turbo:load', () => {
    diffDataCache = {};
    document.querySelectorAll('[data-mdrc-processed]').forEach(el => delete el.dataset.mdrcProcessed);
    document.querySelectorAll('.mdrc-block').forEach(el => el.classList.remove('mdrc-block'));
    document.querySelectorAll('.mdrc-actions').forEach(el => el.remove());
    init();
  });
})();

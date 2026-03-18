# Marginalia Rename & Cross-Browser Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rename the extension to "Marginalia" and add Firefox support via a zero-dependency runtime shim.

**Architecture:** Single codebase, no build tools. A one-line browser shim (`globalThis.browser || globalThis.chrome`) normalizes the `chrome.storage.local` API for Firefox. Unnecessary permissions are removed. A permission-detection heuristic in `ghAPI()` shows Firefox users a helpful message when host permissions aren't granted.

**Tech Stack:** Vanilla JS, Chrome/Firefox Manifest V3, GitHub REST API.

**Spec:** `docs/superpowers/specs/2026-03-19-rename-and-cross-browser-design.md`

---

## File Map

| File | Action | Responsibility |
|---|---|---|
| `manifest.json` | Modify | Rename, trim permissions, add gecko settings |
| `popup.html` | Modify | Rename heading and token link |
| `popup.js` | Modify | Add browser shim, replace `chrome.*` calls |
| `content.js` | Modify | Add browser shim, replace `chrome.*` call, add permission detection |
| `styles.css` | Modify | Rename banner comment |
| `README.md` | Modify | Rename, rewrite install section for both browsers |

No new files created. No files deleted.

---

### Task 1: Rename manifest.json and trim permissions

**Files:**
- Modify: `manifest.json`

- [ ] **Step 1: Update manifest.json**

Replace the entire file with:

```json
{
  "manifest_version": 3,
  "name": "Marginalia",
  "version": "1.0.0",
  "description": "Add review comments to GitHub's rich markdown diffs.",
  "permissions": [
    "storage"
  ],
  "host_permissions": [
    "https://api.github.com/*"
  ],
  "content_scripts": [
    {
      "matches": ["https://github.com/*/pull/*/files*"],
      "js": ["content.js"],
      "css": ["styles.css"],
      "run_at": "document_idle"
    }
  ],
  "action": {
    "default_popup": "popup.html",
    "default_title": "Marginalia"
  },
  "icons": {
    "48": "icons/icon48.png",
    "128": "icons/icon128.png"
  },
  "browser_specific_settings": {
    "gecko": {
      "strict_min_version": "109.0"
    }
  }
}
```

Changes from original:
- `name` → `"Marginalia"`
- `description` → `"Add review comments to GitHub's rich markdown diffs."`
- `default_title` → `"Marginalia"`
- Removed `"activeTab"` from `permissions`
- Removed `"https://github.com/*"` from `host_permissions`
- Added `browser_specific_settings.gecko`

- [ ] **Step 2: Verify JSON is valid**

Run: `python3 -c "import json; json.load(open('manifest.json'))"`
Expected: no output (valid JSON)

- [ ] **Step 3: Commit**

```bash
git add manifest.json
git commit -m "rename to Marginalia, trim permissions, add Firefox gecko settings"
```

---

### Task 2: Rename popup.html

**Files:**
- Modify: `popup.html:83,87`

- [ ] **Step 1: Update heading text**

On line 83, change:
```html
<h2>MD Rich Diff Commenter</h2>
```
to:
```html
<h2>Marginalia</h2>
```

- [ ] **Step 2: Update token-creation link query param**

On line 87, change:
```html
<a href="https://github.com/settings/tokens/new?scopes=repo&description=MD+Rich+Diff+Commenter" target="_blank">Create one →</a>
```
to:
```html
<a href="https://github.com/settings/tokens/new?scopes=repo&description=Marginalia" target="_blank">Create one →</a>
```

- [ ] **Step 3: Commit**

```bash
git add popup.html
git commit -m "rename popup heading and token link to Marginalia"
```

---

### Task 3: Add browser shim to popup.js

**Files:**
- Modify: `popup.js:1,8,36`

- [ ] **Step 1: Add shim at top of file**

Insert this line as the very first line of `popup.js` (before the `DOMContentLoaded` listener):

```js
const browser = globalThis.browser || globalThis.chrome;
```

- [ ] **Step 2: Replace chrome.storage.local.get**

On line 8 (now line 9 after shim insertion), change:
```js
  chrome.storage.local.get(['ghToken', 'commentMode'], (data) => {
```
to:
```js
  browser.storage.local.get(['ghToken', 'commentMode'], (data) => {
```

- [ ] **Step 3: Replace chrome.storage.local.set**

On line 36 (now line 37), change:
```js
    chrome.storage.local.set({ ghToken: token, commentMode: mode }, () => {
```
to:
```js
    browser.storage.local.set({ ghToken: token, commentMode: mode }, () => {
```

- [ ] **Step 4: Commit**

```bash
git add popup.js
git commit -m "add browser shim to popup.js for Firefox compatibility"
```

---

### Task 4: Add browser shim and permission detection to content.js

**Files:**
- Modify: `content.js:1-3,6,33-48,425-426`

- [ ] **Step 1: Rename banner comment**

On lines 1-3, change:
```js
// ============================================================
// GitHub MD Rich Diff Commenter — Content Script
// ============================================================
```
to:
```js
// ============================================================
// Marginalia — Content Script
// ============================================================
```

- [ ] **Step 2: Add browser shim**

On line 6 (after `'use strict';`), insert the shim so lines 6-7 read:

```js
  'use strict';
  const browser = globalThis.browser || globalThis.chrome;
```

- [ ] **Step 3: Add permission detection to ghAPI()**

Replace the current `ghAPI` function (lines 33-48) with this version that detects missing host permissions:

```js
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
```

Key differences from original:
- Wraps `fetch` in try/catch to detect network errors from missing host permissions
- Checks for 403 + token present as a permission-denied signal
- Shows a specific, actionable toast for Firefox users

- [ ] **Step 4: Replace chrome.storage.local.get in init()**

On lines 425-426, change:
```js
    const data = await new Promise(resolve =>
      chrome.storage.local.get(['ghToken', 'commentMode'], resolve)
    );
```
to:
```js
    const data = await new Promise(resolve =>
      browser.storage.local.get(['ghToken', 'commentMode'], resolve)
    );
```

- [ ] **Step 5: Commit**

```bash
git add content.js
git commit -m "add browser shim, permission detection, and rename banner in content.js"
```

---

### Task 5: Rename styles.css banner

**Files:**
- Modify: `styles.css:1-3`

- [ ] **Step 1: Update banner comment**

On lines 1-3, change:
```css
/* ============================================================
   GitHub MD Rich Diff Commenter — Injected Styles
   ============================================================ */
```
to:
```css
/* ============================================================
   Marginalia — Injected Styles
   ============================================================ */
```

- [ ] **Step 2: Commit**

```bash
git add styles.css
git commit -m "rename styles.css banner to Marginalia"
```

---

### Task 6: Rewrite README.md

**Files:**
- Modify: `README.md` (full rewrite)

- [ ] **Step 1: Replace README.md contents**

```markdown
# Marginalia

Add review comments to GitHub's rich markdown diffs.

A browser extension for Chrome and Firefox that lets you comment on markdown files in GitHub PR rich diff views — something GitHub doesn't natively support.

## Features

### Jump to Source Diff
Hover over any paragraph, heading, or block in the rich diff to see a `</>` button. Click it to switch the file to source diff mode, where GitHub's native inline commenting works.

### Inline Comment Overlay
Hover to see a comment button that opens a comment form right there in the rich diff. The extension maps the rendered block back to the source line number and posts a real PR review comment via the GitHub API.

Both approaches can be used together (default) or individually — configurable in the extension popup.

## Installation

### Chrome

1. Go to `chrome://extensions/`
2. Enable **Developer mode** (top right toggle)
3. Click **Load unpacked**
4. Select the project folder

### Firefox

1. Go to `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on**
3. Select `manifest.json` from the project folder
4. Go to `about:addons` → Marginalia → **Permissions**
5. Enable **Access data for api.github.com** — required for inline commenting (Chrome grants this automatically; Firefox requires manual opt-in)

## Setup

1. Click the extension icon in the toolbar
2. Paste a **GitHub Personal Access Token** with `repo` scope
   - [Create one here →](https://github.com/settings/tokens/new?scopes=repo&description=Marginalia)
3. Choose your preferred comment mode
4. Click **Save Settings**
5. Reload the PR files page

## Usage

1. Open any GitHub PR's "Files changed" tab
2. Find a markdown file (`.md`, `.markdown`, `.mdx`) that's showing the rich diff
3. Hover over any content block (paragraph, heading, list, code block, etc.)
4. Two buttons appear on the left:
   - **`</>`** — Switches to source diff for native commenting
   - **Comment icon** — Opens an inline comment form
5. Write your comment and hit **Comment** (or `Cmd/Ctrl + Enter`)

## How Line Mapping Works

The extension fetches the file's source content from the PR's head branch and uses a text-matching heuristic to find which source lines correspond to each rendered block. It then maps those to diff positions for the GitHub API. The mapping isn't perfect for heavily edited files, but works well for typical docs/README changes.

## Keyboard Shortcuts

- `Cmd/Ctrl + Enter` — Submit comment
- `Escape` — Cancel/close comment form

## Limitations

- Line mapping is heuristic-based and may occasionally target a nearby line instead of the exact one
- Very large diffs (100+ files) may hit API rate limits
- The extension only activates on PR "Files changed" pages
- Rich diff must be enabled for the markdown file (GitHub's default for `.md`)
- **Firefox:** inline commenting requires manually granting `api.github.com` host permission (see Installation)
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "rewrite README for Marginalia with Chrome + Firefox install instructions"
```

---

### Task 7: Manual smoke test

No code changes — verification only.

- [ ] **Step 1: Load in Chrome**

1. Go to `chrome://extensions/`, click "Load unpacked", select project folder
2. Verify extension name shows "Marginalia"
3. Click extension icon — popup should show "Marginalia" heading
4. Open any GitHub PR with a `.md` file change
5. Verify hover buttons appear on rich diff blocks

- [ ] **Step 2: Load in Firefox**

1. Go to `about:debugging#/runtime/this-firefox`, click "Load Temporary Add-on", select `manifest.json`
2. Verify extension name shows "Marginalia"
3. Click extension icon — popup should show "Marginalia" heading
4. Go to `about:addons` → Marginalia → Permissions → enable `api.github.com`
5. Open any GitHub PR with a `.md` file change
6. Verify hover buttons appear and inline commenting works

- [ ] **Step 3: Test Firefox without host permission**

1. In `about:addons` → Marginalia → Permissions, disable `api.github.com`
2. Open a PR, try to post an inline comment
3. Verify the toast says "Grant api.github.com access in extension permissions to use inline commenting."
4. Verify "Jump to Source" buttons still work (no API call needed)

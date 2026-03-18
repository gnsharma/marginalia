# Marginalia — Rename and Cross-Browser Support

## Goal

Three changes to the extension:

1. **Rename** from "GitHub MD Rich Diff Commenter" to "Marginalia" with the description "Add review comments to GitHub's rich markdown diffs."
2. **Confirm default comment mode** is "both" (already the case — no code change needed).
3. **Add Firefox support** alongside existing Chrome support, using a zero-dependency runtime shim.

## Approach: Runtime Shim (Approach A)

The extension uses exactly one browser-specific API: `chrome.storage.local`. Firefox exposes this under the `browser.*` namespace. A one-liner shim at the top of each JS file normalizes this:

```js
const browser = globalThis.browser || globalThis.chrome;
```

All `chrome.storage.local` calls then become `browser.storage.local`. No polyfill library, no build tools, no new files.

## Changes by File

### manifest.json

- `name`: `"GitHub MD Rich Diff Commenter"` → `"Marginalia"`
- `description`: → `"Add review comments to GitHub's rich markdown diffs."`
- `action.default_title`: `"MD Rich Diff Commenter"` → `"Marginalia"`
- Remove `activeTab` from `permissions` (unused — content script runs via `content_scripts` matching).
- Add `browser_specific_settings` for Firefox AMO compatibility:
  ```json
  "browser_specific_settings": {
    "gecko": {
      "id": "marginalia@example.com",
      "strict_min_version": "109.0"
    }
  }
  ```
  Chrome ignores this key, so one manifest works for both browsers.

### popup.html

- `<h2>` text: `"MD Rich Diff Commenter"` → `"Marginalia"`
- Token-creation link: update `description=MD+Rich+Diff+Commenter` query param → `description=Marginalia`

### content.js

- Rename banner comment: `"GitHub MD Rich Diff Commenter"` → `"Marginalia"`.
- Add `const browser = globalThis.browser || globalThis.chrome;` at the top of the IIFE (after `'use strict';`).
- Replace `chrome.storage.local.get` call in `init()` with `browser.storage.local.get`.

### popup.js

- Add `const browser = globalThis.browser || globalThis.chrome;` at the top (before `DOMContentLoaded` listener).
- Replace both `chrome.storage.local.get` and `chrome.storage.local.set` calls with `browser.storage.local.*`.

### styles.css

- Rename banner comment: `"GitHub MD Rich Diff Commenter"` → `"Marginalia"`.

### README.md

- Title: `"GitHub MD Rich Diff Commenter"` → `"Marginalia"`
- Intro: update description and remove "Chrome" qualifier (it's now cross-browser).
- Installation: add Firefox instructions alongside existing Chrome instructions.
- Token-creation link: update `description=MD+Rich+Diff+Commenter` query param → `description=Marginalia`.

## Files Unchanged

- `icons/` — same icons for both browsers.
- Internal CSS class prefixes (`mdrc-*`) and console log tags (`[MDRC]`) — not user-facing, no rename needed.

## Constraints

- Zero new dependencies.
- Zero build tools.
- Single set of files ships to both Chrome Web Store and Firefox AMO.
- Firefox 109+ required (Manifest V3 support).
- Remove unused `activeTab` permission — the extension runs via `content_scripts` matching, not `activeTab`. Removing it simplifies Firefox AMO review.

## Firefox Compatibility Notes

**`host_permissions` behavior:** Firefox MV3 treats `host_permissions` as optional by default — users must grant them explicitly. The `https://api.github.com/*` permission is needed for `fetch()` calls from the content script. On Firefox, the inline comment feature will prompt the user to grant this permission on first use. If denied, the "Jump to Source" mode still works (no API calls needed).

**Callback vs. Promise API:** Firefox's `browser.storage.local` natively returns Promises, but also accepts callback-style invocation for compatibility. The code uses callbacks in both `content.js` (wrapped in `new Promise`) and `popup.js` (direct callback). Both patterns work on Firefox — no changes needed, but future code should prefer the Promise-based API.

## Default Comment Mode

Already `"both"` in `content.js` (line 15), `popup.html` (line 91), and `popup.js` fallback (line 34). No change needed.

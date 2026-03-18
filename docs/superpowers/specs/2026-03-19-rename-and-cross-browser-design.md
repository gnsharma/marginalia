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

### content.js

- Add `const browser = globalThis.browser || globalThis.chrome;` at the top of the IIFE (after `'use strict';`).
- Replace `chrome.storage.local.get` call in `init()` with `browser.storage.local.get`.

### popup.js

- Add `const browser = globalThis.browser || globalThis.chrome;` at the top (before `DOMContentLoaded` listener).
- Replace both `chrome.storage.local.get` and `chrome.storage.local.set` calls with `browser.storage.local.*`.

## Files Unchanged

- `styles.css` — no browser-specific CSS.
- `icons/` — same icons for both browsers.
- Internal CSS class prefixes (`mdrc-*`) and console log tags (`[MDRC]`) — not user-facing, no rename needed.

## Constraints

- Zero new dependencies.
- Zero build tools.
- Single set of files ships to both Chrome Web Store and Firefox AMO.
- Firefox 109+ required (Manifest V3 support).

## Default Comment Mode

Already `"both"` in `content.js` (line 15), `popup.html` (line 91), and `popup.js` fallback (line 34). No change needed.

# Marginalia Demo

Add review comments to GitHub's rich markdown diffs.

## What it does

When reviewing pull requests on GitHub, markdown files (`.md`, `.mdx`) are shown as **rendered rich diffs** by default. This looks great for reading, but GitHub doesn't let you leave inline comments on the rendered view — you have to switch to the source diff first.

Marginalia fixes this by adding comment controls directly to the rich diff.

## Features

### Jump to Source
Hover over any block and click the `</>` button to instantly switch to the source diff view, where GitHub's native commenting works.

### Inline Comments
Hover and click the comment button to open a comment form right there in the rich diff. The extension maps the rendered content back to source line numbers and posts a real PR review comment.

## Installation

| Browser | Steps |
|---------|-------|
| Chrome  | Load unpacked from `chrome://extensions/` |
| Firefox | Load temporary add-on from `about:debugging` |

## Configuration

- **Both** (default) — show jump-to-source + inline comment buttons
- **Jump only** — just the source diff toggle
- **Inline only** — just the comment overlay

## Keyboard Shortcuts

- `Cmd/Ctrl + Enter` — Submit comment
- `Escape` — Cancel comment form

## Tech Stack

- Vanilla JavaScript (no dependencies, no build step)
- Chrome Manifest V3 + Firefox `browser_specific_settings`
- GitHub REST API for posting review comments

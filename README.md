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
4. Go to `about:addons` -> Marginalia -> **Permissions**
5. Enable **Access data for api.github.com** — required for inline commenting (Chrome grants this automatically; Firefox requires manual opt-in)

## Setup

1. Click the extension icon in the toolbar
2. Paste a **GitHub Personal Access Token** with `repo` scope
   - [Create one here ->](https://github.com/settings/tokens/new?scopes=repo&description=Marginalia)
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

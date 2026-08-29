# Writer

A tiny local-first scratchpad for getting ideas down without opening a full notes app.

Writer stays almost completely out of the way: no account, no backend, no renderer mode, and no permanent formatting toolbar. The page is the editor; everything else is behind keyboard shortcuts.

## Local development

```bash
pnpm install
pnpm dev
```

Writer runs at `http://localhost:7600`.

## Shortcuts

Press `⌘/` (`Ctrl+/`) inside Writer for the full shortcut sheet.

Core shortcuts:

- `⌘N` — new note
- `⌘P` — switch notes
- `⌘S` — save immediately
- `⌘⇧S` — export Markdown
- `⌘B` / `⌘I` / `⌘U` — bold / italic / underline
- `⌘E` — inline code
- `⌘⌥1` / `2` / `3` — heading 1 / 2 / 3
- `⌘⌥Q` — block quote
- `⌘⌥C` — code block
- `⌘⇧7` / `⌘⇧8` — numbered / bullet list

Markdown shortcuts also transform into real rich blocks while typing: `# `, `## `, `### `, `> `, triple backticks, `- `, and `1. `.

## Storage model

Notes are persisted locally in IndexedDB. `localStorage` only remembers the active note ID.

Each note stores:

- serialized Lexical editor state for exact rich-text restoration
- Markdown for portable export/fallback
- plain text for titles, searching, previews, and stats

Existing plain-text notes are migrated into the rich editor when opened.

There is no backend, account system, cloud sync, or analytics in the writing path.

## Performance model

The rich editor uses Lexical. Writer does not mirror the document into React component state.

On each edit, Writer keeps Lexical's immutable `EditorState` snapshot in a ref and updates the tiny status-bar stats directly. Markdown and JSON serialization are deferred until the debounced autosave runs, then pushed into `requestIdleCallback` when the browser supports it. Keystrokes therefore do not wait on IndexedDB or serialization work.

## Stack

- Next.js App Router
- React 19
- Tailwind CSS v4
- Lexical
- Geist Mono
- native browser IndexedDB

## Main files

- `src/components/writer.tsx` — note lifecycle, autosave, shortcuts, stats, dialogs
- `src/components/rich-editor.tsx` — Lexical editor, rich blocks, Markdown transforms
- `src/lib/db.ts` — IndexedDB storage and note metadata
- `src/app/page.tsx` — app entry
- `src/app/globals.css` — Tailwind import and minimal globals

## Planned deployment

Canonical domain: `writer.zohaibarsalan.me`.

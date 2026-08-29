# Writer

A tiny local-first scrapbook for ideas, fragments, notes, and things that are not worth opening a full notes app for.

Writer is deliberately quiet: one writing surface, a small status bar, and everything else behind the keyboard.

## Local development

```bash
pnpm install
pnpm dev
```

Writer runs at `http://localhost:7600`.

## Keyboard model

Writer uses browser-safe shortcuts rather than fighting Chrome/Safari over reserved keys such as `Cmd+N`.

On macOS the primary modifier is `Cmd`; on Windows/Linux it is `Ctrl`. The shortcut sheet renders platform-native keycaps using a handful of tree-shaken Lucide icons.

- `Mod+Enter` — new note
- `Mod+K` — toggle the note switcher
- `Mod+Backspace` — delete the selected note while the note switcher is open and search is empty
- `Mod+S` — force an immediate save
- `Mod+Shift+S` — export Markdown
- `Mod+/` — keyboard shortcut sheet
- `Mod+;` — About Writer
- `Mod+\` — cycle `system → dark → light`
- `Mod+B` / `Mod+I` / `Mod+U` — bold / italic / underline
- `Mod+E` — inline code
- `Mod+Alt+0` — paragraph
- `Mod+Alt+1/2/3` — H1 / H2 / H3
- `Mod+Alt+Q` — block quote
- `Mod+Alt+C` — code block
- `Mod+Shift+7/8` — numbered / bullet list
- `Tab` / `Shift+Tab` — indent / outdent list items, up to five visible levels

Unordered lists use a different marker at each supported depth: `•`, `◦`, `▪`, `▫`, `‣`.

## Deliberately limited Markdown

Writer is not a general Markdown editor. Only this syntax auto-transforms while typing:

- `# `, `## `, `### ` — H1–H3
- `> ` — block quote
- triple backticks — code block
- `- ` — bullet list
- `1. ` — numbered list
- `**bold**`
- `*italic*`
- inline backticks — inline code

For example, `#### ` is intentionally just text.

## Storage

Notes live entirely in IndexedDB. `localStorage` only remembers the active note ID and local UI preferences such as theme.

Each note stores:

- Lexical editor state for lossless rich formatting
- Markdown for export and migration
- plain text for titles/search/previews

Older textarea notes are migrated when opened.

There is no backend, account, analytics, or network dependency in the writing path.

## Performance model

The editor uses Lexical, but document contents are not mirrored into React state.

On each edit Writer only keeps the latest immutable editor-state snapshot in a ref and resets the autosave timer. Expensive work—plain-text extraction, word/character/block stats, Markdown export, JSON serialization, and IndexedDB writes—runs after a short idle pause rather than on every keystroke.

The footer reports the measured serialization + IndexedDB write time for successful saves. Once a save completes the dirty snapshot is cleared so opening panels or leaving the tab does not rewrite an unchanged note.

Pending edits are flushed when the page becomes hidden or is being left.

## Themes

Writer supports `system`, `dark`, and `light` modes. System mode follows operating-system theme changes live.

## Main files

- `src/components/writer.tsx` — note lifecycle, persistence scheduling, switcher, shortcuts, About, theme controls and status UI
- `src/components/rich-editor.tsx` — Lexical configuration, five-level list behavior and the intentionally restricted formatting surface
- `src/lib/db.ts` — IndexedDB note storage
- `src/lib/theme.ts` — tiny system/dark/light preference layer
- `src/app/globals.css` — Tailwind import plus global theme tokens and tiny reset/animations

## Planned deployment

Canonical domain: `writer.zohaibarsalan.me`.

# Writer

A tiny local-first scratchpad for getting ideas down without opening a full notes app.

The writing surface is deliberately boring: a native uncontrolled `<textarea>`, no toolbar, no renderer, no account, and no network dependency while writing.

## Local development

```bash
pnpm install
pnpm dev
```

Writer runs at `http://localhost:7600`.

## Shortcuts

- `⌘N` / `Ctrl+N` — create a new note
- `⌘P` / `Ctrl+P` — switch between local notes
- `⌘S` / `Ctrl+S` — force an immediate save
- `⌘⇧S` / `Ctrl+Shift+S` — export the current note as `.txt`

## Storage model

Notes are persisted locally in IndexedDB. `localStorage` is only used to remember the currently active note ID.

There is no backend, account system, cloud sync, or analytics in the writing path.

## Architecture

- Next.js App Router
- React 19
- Tailwind CSS v4
- Geist Mono
- native browser IndexedDB
- uncontrolled textarea for the text buffer

The editor does not mirror its contents into React state. Keystrokes stay in the DOM text buffer and saves are debounced into IndexedDB, keeping typing independent from React rendering.

## Main files

- `src/components/writer.tsx` — editor, autosave, shortcuts, hidden note switcher
- `src/lib/db.ts` — IndexedDB note storage
- `src/app/page.tsx` — app entry
- `src/app/globals.css` — Tailwind import and minimal global reset

## Planned deployment

Canonical domain: `writer.zohaibarsalan.me`.

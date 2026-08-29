"use client";

import { type EditorState, type LexicalEditor } from "lexical";
import {
  ArrowUp,
  Command,
  CornerDownLeft,
  Delete,
  Info,
  Monitor,
  Moon,
  Option,
  Sun,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  LOAD_NOTE_TAG,
  RichEditor,
  applyBlockFormat,
  applyListFormat,
  applyTextFormat,
  getEditorStats,
  loadNoteState,
  snapshotEditorState,
  type EditorStats,
} from "@/components/rich-editor";
import {
  createNoteRecord,
  deleteNote,
  deriveTitle,
  getNote,
  listNotes,
  saveNote,
  type NoteRecord,
} from "@/lib/db";
import { cycleThemeMode, getThemeMode, subscribeTheme, type ThemeMode } from "@/lib/theme";

const CURRENT_NOTE_KEY = "writer.current-note";
const WELCOME_NOTE = "Hey, welcome to writer.";
const SAVE_DELAY_MS = 320;

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

type Platform = "mac" | "other";
type ShortcutToken = "mod" | "alt" | "shift" | "enter" | "backspace" | string;
type ShortcutRow = readonly [string, readonly ShortcutToken[]];

const noteShortcutRows: readonly ShortcutRow[] = [
  ["New note", ["mod", "enter"]],
  ["Switch notes", ["mod", "K"]],
  ["Delete selected note", ["mod", "backspace"]],
  ["Save now", ["mod", "S"]],
  ["Export Markdown", ["mod", "shift", "S"]],
];

const textShortcutRows: readonly ShortcutRow[] = [
  ["Bold", ["mod", "B"]],
  ["Italic", ["mod", "I"]],
  ["Underline", ["mod", "U"]],
  ["Inline code", ["mod", "E"]],
];

const blockShortcutRows: readonly ShortcutRow[] = [
  ["Paragraph", ["mod", "alt", "0"]],
  ["Heading 1", ["mod", "alt", "1"]],
  ["Heading 2", ["mod", "alt", "2"]],
  ["Heading 3", ["mod", "alt", "3"]],
  ["Block quote", ["mod", "alt", "Q"]],
  ["Code block", ["mod", "alt", "C"]],
  ["Numbered list", ["mod", "shift", "7"]],
  ["Bullet list", ["mod", "shift", "8"]],
  ["Indent list item", ["Tab"]],
  ["Outdent list item", ["shift", "Tab"]],
];

const markdownRows = [
  ["# · ## · ###", "headings"],
  [">", "block quote"],
  ["```", "code block"],
  ["-", "bullet list"],
  ["1.", "numbered list"],
  ["**bold**", "bold"],
  ["*italic*", "italic"],
  ["`code`", "inline code"],
] as const;

function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "mac";
  return /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent) ? "mac" : "other";
}

function subscribePlatform() {
  return () => {};
}

function formatRelativeTime(timestamp: number): string {
  const delta = Date.now() - timestamp;
  const minute = 60_000;
  const hour = minute * 60;
  const day = hour * 24;

  if (delta < minute) return "now";
  if (delta < hour) return `${Math.floor(delta / minute)}m`;
  if (delta < day) return `${Math.floor(delta / hour)}h`;
  if (delta < day * 7) return `${Math.floor(delta / day)}d`;

  return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function notePreview(note: NoteRecord): string {
  const preview = (note.plainText ?? note.content).replace(/\s+/g, " ").trim();
  if (!preview) return "Empty note";
  return preview.length > 92 ? `${preview.slice(0, 89).trimEnd()}…` : preview;
}

function safeFilename(title: string): string {
  const filename = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return filename || "untitled";
}

function scheduleIdle(callback: () => void): number {
  const idleWindow = window as IdleWindow;
  return idleWindow.requestIdleCallback
    ? idleWindow.requestIdleCallback(callback, { timeout: 700 })
    : window.setTimeout(callback, 0);
}

function cancelIdle(handle: number | null) {
  if (handle === null) return;
  const idleWindow = window as IdleWindow;
  if (idleWindow.cancelIdleCallback) idleWindow.cancelIdleCallback(handle);
  else window.clearTimeout(handle);
}

function formatStats({ words, characters, blocks }: EditorStats) {
  return `${words} ${words === 1 ? "word" : "words"} · ${characters} chars · ${blocks} ${blocks === 1 ? "block" : "blocks"}`;
}

export function Writer() {
  const editorRef = useRef<LexicalEditor | null>(null);
  const pendingEditorStateRef = useRef<EditorState | null>(null);
  const currentNoteRef = useRef<NoteRecord | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const idleSaveRef = useRef<number | null>(null);
  const initializedRef = useRef(false);
  const saveStatusRef = useRef<HTMLSpanElement>(null);
  const statsStatusRef = useRef<HTMLSpanElement>(null);
  const switcherInputRef = useRef<HTMLInputElement>(null);

  const platform = useSyncExternalStore<Platform>(subscribePlatform, detectPlatform, () => "mac");
  const themeMode = useSyncExternalStore<ThemeMode>(subscribeTheme, getThemeMode, () => "system");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const appShortcutRows = useMemo<readonly ShortcutRow[]>(() => [
    ["About Writer", ["mod", ";"]],
    [`Cycle theme · ${themeMode}`, ["mod", "\\"]],
  ], [themeMode]);

  const filteredNotes = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return notes;
    return notes.filter((note) =>
      `${note.title} ${note.plainText ?? note.content}`.toLowerCase().includes(needle),
    );
  }, [notes, query]);

  const setSaveStatus = useCallback((status: "saved" | "saving" | "error", durationMs?: number) => {
    const element = saveStatusRef.current;
    if (!element) return;
    element.dataset.state = status;
    if (status === "saved") element.textContent = durationMs === undefined ? "saved locally" : `saved in ${durationMs}ms`;
    else element.textContent = status === "saving" ? "saving…" : "save failed";
  }, []);

  const updateStats = useCallback((stats: EditorStats) => {
    if (statsStatusRef.current) statsStatusRef.current.textContent = formatStats(stats);
  }, []);

  const cancelScheduledSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    cancelIdle(idleSaveRef.current);
    idleSaveRef.current = null;
  }, []);

  const persistCurrent = useCallback(async (force = false) => {
    cancelScheduledSave();
    const current = currentNoteRef.current;
    const editor = editorRef.current;
    const pending = pendingEditorStateRef.current;
    if (!current || !editor || (!pending && !force)) return;

    const startedAt = performance.now();
    try {
      const editorState = pending ?? editor.getEditorState();
      const snapshot = snapshotEditorState(editorState);
      const saved = await saveNote({
        ...current,
        content: snapshot.markdown,
        plainText: snapshot.plainText,
        editorState: snapshot.serialized,
      });
      currentNoteRef.current = saved;
      pendingEditorStateRef.current = null;
      localStorage.setItem(CURRENT_NOTE_KEY, saved.id);
      updateStats(snapshot.stats);
      setSaveStatus("saved", Math.max(1, Math.round(performance.now() - startedAt)));
    } catch {
      setSaveStatus("error");
    }
  }, [cancelScheduledSave, setSaveStatus, updateStats]);

  const scheduleSave = useCallback(() => {
    cancelScheduledSave();
    setSaveStatus("saving");
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      idleSaveRef.current = scheduleIdle(() => {
        idleSaveRef.current = null;
        void persistCurrent();
      });
    }, SAVE_DELAY_MS);
  }, [cancelScheduledSave, persistCurrent, setSaveStatus]);

  const loadNoteIntoEditor = useCallback((note: NoteRecord) => {
    const editor = editorRef.current;
    if (!editor) return;

    cancelScheduledSave();
    currentNoteRef.current = note;
    pendingEditorStateRef.current = null;
    localStorage.setItem(CURRENT_NOTE_KEY, note.id);
    loadNoteState(editor, note.editorState, note.content);
    setSaveStatus("saved");
    requestAnimationFrame(() => editor.focus(undefined, { defaultSelection: "rootEnd" }));
  }, [cancelScheduledSave, setSaveStatus]);

  const closeOverlays = useCallback(() => {
    setSwitcherOpen(false);
    setShortcutsOpen(false);
    setAboutOpen(false);
  }, []);

  const createNewNote = useCallback(async () => {
    await persistCurrent();
    const note = await saveNote(createNoteRecord());
    closeOverlays();
    loadNoteIntoEditor(note);
  }, [closeOverlays, loadNoteIntoEditor, persistCurrent]);

  const openSwitcher = useCallback(async () => {
    await persistCurrent();
    const allNotes = await listNotes();
    setNotes(allNotes);
    setQuery("");
    setSelectedIndex(0);
    setShortcutsOpen(false);
    setAboutOpen(false);
    setSwitcherOpen(true);
  }, [persistCurrent]);

  const closeSwitcher = useCallback(() => {
    setSwitcherOpen(false);
    requestAnimationFrame(() => editorRef.current?.focus());
  }, []);

  const switchToNote = useCallback((note: NoteRecord) => {
    setSwitcherOpen(false);
    loadNoteIntoEditor(note);
  }, [loadNoteIntoEditor]);

  const removeNote = useCallback(async (note: NoteRecord) => {
    await deleteNote(note.id);
    let remaining = await listNotes();

    if (currentNoteRef.current?.id === note.id) {
      let next = remaining[0];
      if (!next) {
        next = await saveNote(createNoteRecord());
        remaining = [next];
      }
      loadNoteIntoEditor(next);
    }

    setNotes(remaining);
    setSelectedIndex((current) => Math.max(0, Math.min(current, remaining.length - 1)));
  }, [loadNoteIntoEditor]);

  const exportCurrent = useCallback(() => {
    const current = currentNoteRef.current;
    const editor = editorRef.current;
    if (!current || !editor) return;

    const snapshot = snapshotEditorState(pendingEditorStateRef.current ?? editor.getEditorState());
    const blob = new Blob([snapshot.markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${safeFilename(deriveTitle(snapshot.plainText))}.md`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, []);

  const handleEditorReady = useCallback((editor: LexicalEditor) => {
    editorRef.current = editor;
    if (initializedRef.current) return;
    initializedRef.current = true;

    const initialize = async () => {
      const allNotes = await listNotes();
      const currentId = localStorage.getItem(CURRENT_NOTE_KEY);
      let note = currentId ? await getNote(currentId) : undefined;
      if (!note) note = allNotes[0];
      if (!note) note = await saveNote(createNoteRecord(WELCOME_NOTE));
      loadNoteIntoEditor(note);
    };

    void initialize();
  }, [loadNoteIntoEditor]);

  const handleEditorChange = useCallback((editorState: EditorState, tags: Set<string>) => {
    pendingEditorStateRef.current = editorState;
    if (tags.has(LOAD_NOTE_TAG)) {
      pendingEditorStateRef.current = null;
      updateStats(getEditorStats(editorState));
      setSaveStatus("saved");
      return;
    }
    scheduleSave();
  }, [scheduleSave, setSaveStatus, updateStats]);

  useEffect(() => {
    if (!switcherOpen) return;
    requestAnimationFrame(() => switcherInputRef.current?.focus());
  }, [switcherOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (aboutOpen || shortcutsOpen || switcherOpen) {
          event.preventDefault();
          closeOverlays();
          requestAnimationFrame(() => editorRef.current?.focus());
        }
        return;
      }

      const modifier = event.metaKey || event.ctrlKey;
      if (!modifier) return;

      const key = event.key.toLowerCase();
      if (event.key === "/" && !event.altKey) {
        event.preventDefault();
        setSwitcherOpen(false);
        setAboutOpen(false);
        setShortcutsOpen((open) => !open);
        return;
      }

      if (key === "k" && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        if (switcherOpen) closeSwitcher();
        else void openSwitcher();
        return;
      }

      if (event.key === "Enter" && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        void createNewNote();
        return;
      }

      if (event.key === ";" && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        setSwitcherOpen(false);
        setShortcutsOpen(false);
        setAboutOpen((open) => !open);
        return;
      }

      if (event.key === "\\" && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        cycleThemeMode();
        return;
      }

      if (key === "s" && !event.altKey) {
        event.preventDefault();
        if (event.shiftKey) exportCurrent();
        else void persistCurrent(true);
        return;
      }

      const editor = editorRef.current;
      const root = editor?.getRootElement();
      const editorFocused = Boolean(root && document.activeElement && root.contains(document.activeElement));
      if (!editor || !editorFocused) return;

      if (key === "e" && !event.altKey) {
        event.preventDefault();
        applyTextFormat(editor, "code");
        return;
      }
      if (event.altKey && event.code === "Digit0") {
        event.preventDefault();
        applyBlockFormat(editor, "paragraph");
        return;
      }
      if (event.altKey && event.code === "Digit1") {
        event.preventDefault();
        applyBlockFormat(editor, "h1");
        return;
      }
      if (event.altKey && event.code === "Digit2") {
        event.preventDefault();
        applyBlockFormat(editor, "h2");
        return;
      }
      if (event.altKey && event.code === "Digit3") {
        event.preventDefault();
        applyBlockFormat(editor, "h3");
        return;
      }
      if (event.altKey && key === "q") {
        event.preventDefault();
        applyBlockFormat(editor, "quote");
        return;
      }
      if (event.altKey && key === "c") {
        event.preventDefault();
        applyBlockFormat(editor, "code");
        return;
      }
      if (event.shiftKey && event.code === "Digit7") {
        event.preventDefault();
        applyListFormat(editor, true);
        return;
      }
      if (event.shiftKey && event.code === "Digit8") {
        event.preventDefault();
        applyListFormat(editor, false);
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [aboutOpen, closeOverlays, closeSwitcher, createNewNote, exportCurrent, openSwitcher, persistCurrent, shortcutsOpen, switcherOpen]);

  useEffect(() => {
    const flush = () => {
      if (pendingEditorStateRef.current) void persistCurrent();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };

    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [persistCurrent]);

  useEffect(() => () => cancelScheduledSave(), [cancelScheduledSave]);

  const handleSwitcherKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeSwitcher();
      return;
    }

    const modifier = event.metaKey || event.ctrlKey;
    if (modifier && !query && (event.key === "Backspace" || event.key === "Delete")) {
      event.preventDefault();
      const selected = filteredNotes[Math.min(selectedIndex, filteredNotes.length - 1)];
      if (selected) void removeNote(selected);
      return;
    }

    if (!filteredNotes.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((current) => (current + 1) % filteredNotes.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((current) => (current - 1 + filteredNotes.length) % filteredNotes.length);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const selected = filteredNotes[Math.min(selectedIndex, filteredNotes.length - 1)];
      if (selected) switchToNote(selected);
    }
  };

  const ThemeIcon = themeMode === "light" ? Sun : themeMode === "dark" ? Moon : Monitor;

  return (
    <main className="min-h-dvh bg-[var(--writer-bg)] text-[var(--writer-fg)] transition-colors duration-150">
      <div className="mx-auto min-h-dvh w-full max-w-[620px] px-6 pt-[126px] pb-16 sm:px-5">
        <RichEditor onReady={handleEditorReady} onChange={handleEditorChange} />
      </div>

      <footer className="fixed inset-x-0 bottom-0 z-20 flex h-9 items-center justify-between border-t border-[var(--writer-border)] bg-[var(--writer-footer)] px-3 font-mono text-[10px] tracking-[0.02em] text-[var(--writer-muted)] backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <span className="size-1.5 rounded-full bg-[var(--writer-save)]" aria-hidden="true" />
          <span ref={saveStatusRef} data-state="saved">saved locally</span>
        </div>
        <div className="flex items-center gap-3">
          <span ref={statsStatusRef}>0 words · 0 chars · 1 block</span>
          <button
            type="button"
            onClick={() => {
              setSwitcherOpen(false);
              setAboutOpen(false);
              setShortcutsOpen(true);
            }}
            className="text-[var(--writer-muted-2)] transition-colors hover:text-[var(--writer-fg-soft)]"
          >
            {platform === "mac" ? "⌘/ shortcuts" : "Ctrl+/ shortcuts"}
          </button>
        </div>
      </footer>

      {switcherOpen ? (
        <Overlay onDismiss={closeSwitcher} top="18vh">
          <section className="w-full max-w-[520px] border border-[var(--writer-border-strong)] bg-[var(--writer-surface)] shadow-2xl [animation:writer-pop-in_150ms_cubic-bezier(0.22,1,0.36,1)]" role="dialog" aria-modal="true" aria-label="Switch notes">
            <input
              ref={switcherInputRef}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSelectedIndex(0);
              }}
              onKeyDown={handleSwitcherKeyDown}
              placeholder="Find a note…"
              className="h-12 w-full border-0 border-b border-[var(--writer-border)] bg-transparent px-4 font-mono text-[13px] text-[var(--writer-fg-strong)] caret-[var(--writer-accent)] outline-none placeholder:text-[var(--writer-muted-2)]"
            />

            <div className="max-h-[360px] overflow-y-auto p-1">
              {filteredNotes.length ? filteredNotes.map((note, index) => {
                const selected = index === selectedIndex;
                return (
                  <div
                    key={note.id}
                    onMouseEnter={() => setSelectedIndex(index)}
                    className={`group flex items-stretch font-mono transition-colors ${selected ? "bg-[var(--writer-selected)] text-[var(--writer-fg-strong)]" : "text-[var(--writer-fg-soft)] hover:bg-[var(--writer-hover)]"}`}
                  >
                    <button type="button" onClick={() => switchToNote(note)} className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-4 px-3 py-2.5 text-left">
                      <span className="min-w-0">
                        <span className="block truncate text-[12px]">{note.title}</span>
                        <span className="mt-1 block truncate text-[10px] text-[var(--writer-muted)]">{notePreview(note)}</span>
                      </span>
                      <time className="pt-0.5 text-[9px] text-[var(--writer-muted-2)]" dateTime={new Date(note.updatedAt).toISOString()}>{formatRelativeTime(note.updatedAt)}</time>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${note.title}`}
                      title="Delete note"
                      onClick={() => void removeNote(note)}
                      className={`grid w-10 shrink-0 place-items-center border-l border-[var(--writer-border-soft)] text-[var(--writer-muted-2)] transition-[color,opacity,background-color] hover:bg-[var(--writer-hover)] hover:text-[var(--writer-fg-soft)] focus-visible:text-[var(--writer-fg-soft)] ${selected ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.45} />
                    </button>
                  </div>
                );
              }) : <p className="px-3 py-6 text-center font-mono text-[10px] text-[var(--writer-muted-2)]">No matching notes.</p>}
            </div>

            <div className="flex items-center justify-between border-t border-[var(--writer-border)] px-3 py-2 font-mono text-[9px] text-[var(--writer-muted-2)]">
              <span>↑↓ move · ↵ open</span>
              <span>{platform === "mac" ? "⌘K notes · ⌘↵ new · ⌘⌫ delete" : "Ctrl+K notes · Ctrl+Enter new · Ctrl+Backspace delete"} · esc close</span>
            </div>
          </section>
        </Overlay>
      ) : null}

      {shortcutsOpen ? (
        <Overlay onDismiss={() => { setShortcutsOpen(false); requestAnimationFrame(() => editorRef.current?.focus()); }} top="10vh">
          <section className="w-full max-w-[600px] border border-[var(--writer-border-strong)] bg-[var(--writer-surface)] shadow-2xl [animation:writer-pop-in_150ms_cubic-bezier(0.22,1,0.36,1)]" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
            <DialogHeader title="Keyboard shortcuts" onClose={() => { setShortcutsOpen(false); requestAnimationFrame(() => editorRef.current?.focus()); }} />
            <div className="grid max-h-[74dvh] grid-cols-1 gap-7 overflow-y-auto p-4 sm:grid-cols-2">
              <div className="space-y-6">
                <ShortcutGroup title="Notes" rows={noteShortcutRows} platform={platform} />
                <ShortcutGroup title="Text" rows={textShortcutRows} platform={platform} />
                <ShortcutGroup title="App" rows={appShortcutRows} platform={platform} />
              </div>
              <div className="space-y-6">
                <ShortcutGroup title="Blocks" rows={blockShortcutRows} platform={platform} />
                <div>
                  <h2 className="mb-2 font-mono text-[9px] tracking-[0.08em] text-[var(--writer-muted-2)] uppercase">Type Markdown</h2>
                  <div className="border-t border-[var(--writer-border-soft)]">
                    {markdownRows.map(([syntax, meaning]) => (
                      <div key={syntax} className="flex min-h-8 items-center justify-between border-b border-[var(--writer-border-soft)] font-mono text-[10px]">
                        <kbd className="text-[var(--writer-fg-soft)]">{syntax}</kbd>
                        <span className="text-[var(--writer-muted-2)]">{meaning}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            <footer className="border-t border-[var(--writer-border)] px-4 py-2.5 font-mono text-[9px] text-[var(--writer-muted-2)]">
              {platform === "mac" ? "⌘/" : "Ctrl+/"} toggles this sheet · only the Markdown syntax listed here transforms
            </footer>
          </section>
        </Overlay>
      ) : null}

      {aboutOpen ? (
        <Overlay onDismiss={() => { setAboutOpen(false); requestAnimationFrame(() => editorRef.current?.focus()); }} top="16vh">
          <section className="w-full max-w-[520px] border border-[var(--writer-border-strong)] bg-[var(--writer-surface)] shadow-2xl [animation:writer-pop-in_150ms_cubic-bezier(0.22,1,0.36,1)]" role="dialog" aria-modal="true" aria-label="About Writer">
            <DialogHeader title="About Writer" icon={<Info className="size-3.5" strokeWidth={1.5} />} onClose={() => { setAboutOpen(false); requestAnimationFrame(() => editorRef.current?.focus()); }} />
            <div className="space-y-5 p-4 font-mono text-[11px] leading-[1.75] text-[var(--writer-fg-soft)]">
              <p>Writer is a local-first scrapbook for ideas, fragments and notes. The writing surface stays quiet; everything else lives behind the keyboard.</p>
              <div className="grid border-y border-[var(--writer-border-soft)] text-[10px]">
                <AboutRow label="Storage" value="IndexedDB · this browser" />
                <AboutRow label="Network" value="none in the writing path" />
                <AboutRow label="Formatting" value="H1–H3 · quote · code · lists ×5 · inline" />
                <AboutRow label="Autosave" value="320ms debounce + idle write" />
              </div>
              <button type="button" onClick={() => cycleThemeMode()} className="flex w-full items-center justify-between border border-[var(--writer-border)] bg-[var(--writer-surface-2)] px-3 py-2 text-left transition-colors hover:bg-[var(--writer-hover)]">
                <span className="flex items-center gap-2 text-[var(--writer-fg)]"><ThemeIcon className="size-3.5" strokeWidth={1.45} /> Theme</span>
                <span className="text-[var(--writer-muted)]">{themeMode} · click to cycle</span>
              </button>
              <p className="text-[var(--writer-muted)]">No account. No backend. No analytics. Export Markdown whenever you want the file outside the browser.</p>
            </div>
          </section>
        </Overlay>
      ) : null}
    </main>
  );
}

function Overlay({ children, onDismiss, top }: { children: React.ReactNode; onDismiss: () => void; top: string }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 backdrop-blur-[2px] [animation:writer-fade-in_120ms_ease-out]"
      style={{ paddingTop: top }}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onDismiss(); }}
    >
      {children}
    </div>
  );
}

function DialogHeader({ title, icon, onClose }: { title: string; icon?: React.ReactNode; onClose: () => void }) {
  return (
    <header className="flex h-12 items-center justify-between border-b border-[var(--writer-border)] px-4 font-mono">
      <span className="flex items-center gap-2 text-[12px] text-[var(--writer-fg-strong)]">{icon}{title}</span>
      <button type="button" onClick={onClose} className="text-[10px] text-[var(--writer-muted-2)] transition-colors hover:text-[var(--writer-fg-soft)]">esc</button>
    </header>
  );
}

function AboutRow({ label, value }: { label: string; value: string }) {
  return <div className="flex min-h-8 items-center justify-between gap-4 border-b border-[var(--writer-border-soft)] last:border-b-0"><span className="text-[var(--writer-muted)]">{label}</span><span className="text-right text-[var(--writer-fg-soft)]">{value}</span></div>;
}

function ShortcutGroup({ title, rows, platform }: { title: string; rows: readonly ShortcutRow[]; platform: Platform }) {
  return (
    <div>
      <h2 className="mb-2 font-mono text-[9px] tracking-[0.08em] text-[var(--writer-muted-2)] uppercase">{title}</h2>
      <div className="border-t border-[var(--writer-border-soft)]">
        {rows.map(([label, shortcut]) => (
          <div key={label} className="flex min-h-9 items-center justify-between gap-4 border-b border-[var(--writer-border-soft)] font-mono text-[10px]">
            <span className="text-[var(--writer-muted)]">{label}</span>
            <ShortcutKeycaps platform={platform} tokens={shortcut} />
          </div>
        ))}
      </div>
    </div>
  );
}

function ShortcutKeycaps({ platform, tokens }: { platform: Platform; tokens: readonly ShortcutToken[] }) {
  return (
    <span className="flex items-center gap-0.5">
      {tokens.map((token, index) => <Keycap key={`${token}-${index}`} platform={platform} token={token} />)}
    </span>
  );
}

function Keycap({ platform, token }: { platform: Platform; token: ShortcutToken }) {
  const iconClass = "size-2.5";
  let content: React.ReactNode = token;
  if (token === "mod") content = platform === "mac" ? <Command className={iconClass} strokeWidth={1.55} /> : "Ctrl";
  else if (token === "alt") content = platform === "mac" ? <Option className={iconClass} strokeWidth={1.55} /> : "Alt";
  else if (token === "shift") content = <ArrowUp className={iconClass} strokeWidth={1.6} />;
  else if (token === "enter") content = <CornerDownLeft className={iconClass} strokeWidth={1.5} />;
  else if (token === "backspace") content = <Delete className={iconClass} strokeWidth={1.5} />;

  return (
    <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center border border-[var(--writer-border-strong)] bg-[var(--writer-surface-2)] px-1 text-[8px] leading-none text-[var(--writer-fg-soft)]">
      {content}
    </kbd>
  );
}

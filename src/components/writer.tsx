"use client";

import { $getRoot, type EditorState, type LexicalEditor } from "lexical";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LOAD_NOTE_TAG,
  RichEditor,
  applyBlockFormat,
  applyListFormat,
  applyTextFormat,
  loadNoteState,
  snapshotEditorState,
  type EditorStats,
} from "@/components/rich-editor";
import {
  createNoteRecord,
  deriveTitle,
  getNote,
  listNotes,
  saveNote,
  type NoteRecord,
} from "@/lib/db";

const CURRENT_NOTE_KEY = "writer.current-note";
const WELCOME_NOTE = "Hey, welcome to writer.";
const SAVE_DELAY_MS = 320;

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

const shortcutGroups = [
  {
    title: "Notes",
    rows: [
      ["New note", "⌘ N"],
      ["Switch notes", "⌘ P"],
      ["Save now", "⌘ S"],
      ["Export Markdown", "⌘ ⇧ S"],
    ],
  },
  {
    title: "Text",
    rows: [
      ["Bold", "⌘ B"],
      ["Italic", "⌘ I"],
      ["Underline", "⌘ U"],
      ["Inline code", "⌘ E"],
    ],
  },
  {
    title: "Blocks",
    rows: [
      ["Paragraph", "⌘ ⌥ 0"],
      ["Heading 1", "⌘ ⌥ 1"],
      ["Heading 2", "⌘ ⌥ 2"],
      ["Heading 3", "⌘ ⌥ 3"],
      ["Block quote", "⌘ ⌥ Q"],
      ["Code block", "⌘ ⌥ C"],
      ["Numbered list", "⌘ ⇧ 7"],
      ["Bullet list", "⌘ ⇧ 8"],
    ],
  },
] as const;

const markdownRows = [
  ["# · ## · ###", "headings"],
  [">", "block quote"],
  ["```", "code block"],
  ["-", "bullet list"],
  ["1.", "numbered list"],
] as const;

function formatRelativeTime(timestamp: number): string {
  const delta = Date.now() - timestamp;
  const minute = 60_000;
  const hour = minute * 60;
  const day = hour * 24;

  if (delta < minute) return "now";
  if (delta < hour) return `${Math.floor(delta / minute)}m`;
  if (delta < day) return `${Math.floor(delta / hour)}h`;
  if (delta < day * 7) return `${Math.floor(delta / day)}d`;

  return new Date(timestamp).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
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

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const filteredNotes = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return notes;
    return notes.filter((note) =>
      `${note.title} ${note.plainText ?? note.content}`.toLowerCase().includes(needle),
    );
  }, [notes, query]);

  const setSaveStatus = useCallback((status: "saved" | "saving" | "error") => {
    const element = saveStatusRef.current;
    if (!element) return;
    element.dataset.state = status;
    element.textContent = status === "saved" ? "saved locally" : status === "saving" ? "saving" : "save failed";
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

  const persistCurrent = useCallback(async () => {
    cancelScheduledSave();
    const current = currentNoteRef.current;
    const editor = editorRef.current;
    if (!current || !editor) return;

    try {
      const editorState = pendingEditorStateRef.current ?? editor.getEditorState();
      const snapshot = snapshotEditorState(editorState);
      const saved = await saveNote({
        ...current,
        content: snapshot.markdown,
        plainText: snapshot.plainText,
        editorState: snapshot.serialized,
      });
      currentNoteRef.current = saved;
      pendingEditorStateRef.current = editorState;
      localStorage.setItem(CURRENT_NOTE_KEY, saved.id);
      updateStats(snapshot.stats);
      setSaveStatus("saved");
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

  const createNewNote = useCallback(async () => {
    await persistCurrent();
    const note = await saveNote(createNoteRecord());
    setSwitcherOpen(false);
    setShortcutsOpen(false);
    loadNoteIntoEditor(note);
  }, [loadNoteIntoEditor, persistCurrent]);

  const openSwitcher = useCallback(async () => {
    await persistCurrent();
    const allNotes = await listNotes();
    setNotes(allNotes);
    setQuery("");
    setSelectedIndex(0);
    setShortcutsOpen(false);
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

  const handleEditorChange = useCallback((editorState: EditorState, stats: EditorStats, tags: Set<string>) => {
    pendingEditorStateRef.current = editorState;
    updateStats(stats);

    const current = currentNoteRef.current;
    if (current) {
      const plainText = editorState.read(() => $getRoot().getTextContent());
      currentNoteRef.current = { ...current, plainText };
    }

    if (tags.has(LOAD_NOTE_TAG)) {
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
        if (shortcutsOpen) {
          event.preventDefault();
          setShortcutsOpen(false);
          requestAnimationFrame(() => editorRef.current?.focus());
        } else if (switcherOpen) {
          event.preventDefault();
          closeSwitcher();
        }
        return;
      }

      const modifier = event.metaKey || event.ctrlKey;
      if (!modifier) return;

      if (event.key === "/") {
        event.preventDefault();
        setSwitcherOpen(false);
        setShortcutsOpen((open) => !open);
        return;
      }

      const key = event.key.toLowerCase();
      if (key === "n") {
        event.preventDefault();
        void createNewNote();
        return;
      }

      if (key === "p") {
        event.preventDefault();
        void openSwitcher();
        return;
      }

      if (key === "s") {
        event.preventDefault();
        if (event.shiftKey) exportCurrent();
        else void persistCurrent();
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

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeSwitcher, createNewNote, exportCurrent, openSwitcher, persistCurrent, shortcutsOpen, switcherOpen]);

  useEffect(() => () => cancelScheduledSave(), [cancelScheduledSave]);

  const handleSwitcherKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeSwitcher();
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

  return (
    <main className="min-h-dvh bg-[#1d1d1d] text-[#d8d8d8]">
      <div className="mx-auto min-h-dvh w-full max-w-[620px] px-6 pt-[126px] pb-16 sm:px-5">
        <RichEditor onReady={handleEditorReady} onChange={handleEditorChange} />
      </div>

      <footer className="fixed inset-x-0 bottom-0 z-20 flex h-9 items-center justify-between border-t border-[#333] bg-[#222]/95 px-3 font-mono text-[10px] tracking-[0.02em] text-[#767676] backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <span className="size-1.5 rounded-full bg-[#3d9d68]" aria-hidden="true" />
          <span ref={saveStatusRef} data-state="saved">saved locally</span>
        </div>
        <div className="flex items-center gap-3">
          <span ref={statsStatusRef}>0 words · 0 chars · 1 block</span>
          <button
            type="button"
            onClick={() => {
              setSwitcherOpen(false);
              setShortcutsOpen(true);
            }}
            className="text-[#686868] transition-colors hover:text-[#aaa]"
          >
            ⌘/ shortcuts
          </button>
        </div>
      </footer>

      {switcherOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[18vh] backdrop-blur-[2px] [animation:writer-fade-in_120ms_ease-out]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeSwitcher();
          }}
        >
          <section
            className="w-full max-w-[520px] border border-[#3a3a3a] bg-[#202020] shadow-2xl [animation:writer-pop-in_150ms_cubic-bezier(0.22,1,0.36,1)]"
            role="dialog"
            aria-modal="true"
            aria-label="Switch notes"
          >
            <input
              ref={switcherInputRef}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSelectedIndex(0);
              }}
              onKeyDown={handleSwitcherKeyDown}
              placeholder="Find a note…"
              className="h-12 w-full border-0 border-b border-[#333] bg-transparent px-4 font-mono text-[13px] text-[#e5e5e5] caret-[#22c7f6] outline-none placeholder:text-[#666]"
            />

            <div className="max-h-[360px] overflow-y-auto p-1">
              {filteredNotes.length ? (
                filteredNotes.map((note, index) => {
                  const selected = index === selectedIndex;
                  return (
                    <button
                      type="button"
                      key={note.id}
                      onMouseEnter={() => setSelectedIndex(index)}
                      onClick={() => switchToNote(note)}
                      className={`grid w-full grid-cols-[minmax(0,1fr)_auto] gap-4 px-3 py-2.5 text-left font-mono transition-colors ${selected ? "bg-[#2b2b2b] text-[#f0f0f0]" : "text-[#b5b5b5] hover:bg-[#272727]"}`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[12px]">{note.title}</span>
                        <span className="mt-1 block truncate text-[10px] text-[#707070]">{notePreview(note)}</span>
                      </span>
                      <time className="pt-0.5 text-[9px] text-[#666]" dateTime={new Date(note.updatedAt).toISOString()}>
                        {formatRelativeTime(note.updatedAt)}
                      </time>
                    </button>
                  );
                })
              ) : (
                <p className="px-3 py-6 text-center font-mono text-[10px] text-[#666]">No matching notes.</p>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[#333] px-3 py-2 font-mono text-[9px] text-[#666]">
              <span>↑↓ move · ↵ open</span>
              <span>⌘N new · esc close</span>
            </div>
          </section>
        </div>
      ) : null}

      {shortcutsOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[12vh] backdrop-blur-[2px] [animation:writer-fade-in_120ms_ease-out]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShortcutsOpen(false);
              requestAnimationFrame(() => editorRef.current?.focus());
            }
          }}
        >
          <section
            className="w-full max-w-[560px] border border-[#3a3a3a] bg-[#202020] shadow-2xl [animation:writer-pop-in_150ms_cubic-bezier(0.22,1,0.36,1)]"
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard shortcuts"
          >
            <header className="flex h-12 items-center justify-between border-b border-[#333] px-4 font-mono">
              <span className="text-[12px] text-[#ddd]">Keyboard shortcuts</span>
              <button
                type="button"
                onClick={() => {
                  setShortcutsOpen(false);
                  requestAnimationFrame(() => editorRef.current?.focus());
                }}
                className="text-[10px] text-[#666] transition-colors hover:text-[#aaa]"
              >
                esc
              </button>
            </header>

            <div className="grid max-h-[70dvh] grid-cols-1 gap-7 overflow-y-auto p-4 sm:grid-cols-2">
              <div className="space-y-6">
                {shortcutGroups.slice(0, 2).map((group) => (
                  <ShortcutGroup key={group.title} title={group.title} rows={group.rows} />
                ))}
              </div>
              <div className="space-y-6">
                <ShortcutGroup title={shortcutGroups[2].title} rows={shortcutGroups[2].rows} />
                <div>
                  <h2 className="mb-2 font-mono text-[9px] tracking-[0.08em] text-[#666] uppercase">Type Markdown</h2>
                  <div className="border-t border-[#303030]">
                    {markdownRows.map(([syntax, meaning]) => (
                      <div key={syntax} className="flex min-h-8 items-center justify-between border-b border-[#303030] font-mono text-[10px]">
                        <kbd className="text-[#bbb]">{syntax}</kbd>
                        <span className="text-[#696969]">{meaning}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <footer className="border-t border-[#333] px-4 py-2.5 font-mono text-[9px] text-[#666]">
              ⌘/ toggles this sheet · Markdown shortcuts transform as you type
            </footer>
          </section>
        </div>
      ) : null}
    </main>
  );
}

function ShortcutGroup({
  title,
  rows,
}: {
  title: string;
  rows: readonly (readonly [string, string])[];
}) {
  return (
    <div>
      <h2 className="mb-2 font-mono text-[9px] tracking-[0.08em] text-[#666] uppercase">{title}</h2>
      <div className="border-t border-[#303030]">
        {rows.map(([label, shortcut]) => (
          <div key={label} className="flex min-h-8 items-center justify-between border-b border-[#303030] font-mono text-[10px]">
            <span className="text-[#999]">{label}</span>
            <kbd className="text-[#c4c4c4]">{shortcut}</kbd>
          </div>
        ))}
      </div>
    </div>
  );
}

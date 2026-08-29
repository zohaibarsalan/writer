"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createNoteRecord,
  getNote,
  listNotes,
  saveNote,
  type NoteRecord,
} from "@/lib/db";

const CURRENT_NOTE_KEY = "writer.current-note";
const WELCOME_NOTE = "Hey, welcome to writer.";
const SAVE_DELAY_MS = 420;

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

function notePreview(content: string): string {
  const preview = content.replace(/\s+/g, " ").trim();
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

export function Writer() {
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const currentNoteRef = useRef<NoteRecord | null>(null);
  const saveStatusRef = useRef<HTMLSpanElement>(null);
  const cursorStatusRef = useRef<HTMLSpanElement>(null);
  const switcherInputRef = useRef<HTMLInputElement>(null);

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const filteredNotes = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return notes;
    return notes.filter((note) =>
      `${note.title} ${note.content}`.toLowerCase().includes(needle),
    );
  }, [notes, query]);

  const setSaveStatus = useCallback((status: "saved" | "saving" | "error") => {
    const element = saveStatusRef.current;
    if (!element) return;
    element.dataset.state = status;
    element.textContent = status === "saved" ? "saved locally" : status === "saving" ? "saving" : "save failed";
  }, []);

  const updateCursorStatus = useCallback(() => {
    const editor = editorRef.current;
    const status = cursorStatusRef.current;
    if (!editor || !status) return;

    const caret = editor.selectionStart ?? 0;
    const beforeCaret = editor.value.slice(0, caret);
    const lastBreak = beforeCaret.lastIndexOf("\n");
    const line = beforeCaret.split("\n").length;
    const column = caret - lastBreak;
    status.textContent = `Ln ${line}, Col ${column}`;
  }, []);

  const persistCurrent = useCallback(async () => {
    const current = currentNoteRef.current;
    const editor = editorRef.current;
    if (!current || !editor) return;

    try {
      const saved = await saveNote({ ...current, content: editor.value });
      currentNoteRef.current = saved;
      localStorage.setItem(CURRENT_NOTE_KEY, saved.id);
      setSaveStatus("saved");
    } catch {
      setSaveStatus("error");
    }
  }, [setSaveStatus]);

  const scheduleSave = useCallback(() => {
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    setSaveStatus("saving");
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void persistCurrent();
    }, SAVE_DELAY_MS);
  }, [persistCurrent, setSaveStatus]);

  const loadNoteIntoEditor = useCallback((note: NoteRecord) => {
    const editor = editorRef.current;
    if (!editor) return;

    currentNoteRef.current = note;
    editor.value = note.content;
    localStorage.setItem(CURRENT_NOTE_KEY, note.id);
    setSaveStatus("saved");
    requestAnimationFrame(() => {
      const position = editor.value.length;
      editor.focus();
      editor.setSelectionRange(position, position);
      updateCursorStatus();
    });
  }, [setSaveStatus, updateCursorStatus]);

  const createNewNote = useCallback(async () => {
    await persistCurrent();
    const note = await saveNote(createNoteRecord());
    loadNoteIntoEditor(note);
  }, [loadNoteIntoEditor, persistCurrent]);

  const openSwitcher = useCallback(async () => {
    await persistCurrent();
    const allNotes = await listNotes();
    setNotes(allNotes);
    setQuery("");
    setSelectedIndex(0);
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

    const blob = new Blob([editor.value], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${safeFilename(current.title)}.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const initialize = async () => {
      const allNotes = await listNotes();
      const currentId = localStorage.getItem(CURRENT_NOTE_KEY);
      let note = currentId ? await getNote(currentId) : undefined;

      if (!note) note = allNotes[0];
      if (!note) note = await saveNote(createNoteRecord(WELCOME_NOTE));
      if (cancelled) return;

      loadNoteIntoEditor(note);
    };

    void initialize();
    return () => {
      cancelled = true;
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, [loadNoteIntoEditor]);

  useEffect(() => {
    if (!switcherOpen) return;
    requestAnimationFrame(() => switcherInputRef.current?.focus());
  }, [switcherOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const modifier = event.metaKey || event.ctrlKey;
      if (!modifier) return;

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
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [createNewNote, exportCurrent, openSwitcher, persistCurrent]);

  const handleEditorInput = () => {
    const current = currentNoteRef.current;
    const editor = editorRef.current;
    if (current && editor) currentNoteRef.current = { ...current, content: editor.value };
    updateCursorStatus();
    scheduleSave();
  };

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
      <div className="mx-auto min-h-dvh w-full max-w-[560px] px-6 pt-[132px] pb-16 sm:px-4">
        <textarea
          ref={editorRef}
          aria-label="Writer"
          autoCapitalize="sentences"
          autoCorrect="on"
          spellCheck
          className="block min-h-[calc(100dvh-196px)] w-full resize-none overflow-y-auto border-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden bg-transparent p-0 font-mono text-[15px] leading-[1.8] font-normal tracking-[0.012em] text-[#dedede] caret-[#22c7f6] outline-none selection:bg-[#22c7f6]/20 placeholder:text-[#666]"
          defaultValue=""
          onInput={handleEditorInput}
          onSelect={updateCursorStatus}
          onClick={updateCursorStatus}
          onKeyUp={updateCursorStatus}
        />
      </div>

      <footer className="fixed inset-x-0 bottom-0 z-20 flex h-9 items-center justify-between border-t border-[#333] bg-[#222]/95 px-3 font-mono text-[10px] tracking-[0.02em] text-[#767676] backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <span className="size-1.5 rounded-full bg-[#3d9d68]" aria-hidden="true" />
          <span ref={saveStatusRef} data-state="saved">saved locally</span>
        </div>
        <span ref={cursorStatusRef}>Ln 1, Col 1</span>
      </footer>

      {switcherOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[18vh] backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeSwitcher();
          }}
        >
          <section
            className="w-full max-w-[520px] border border-[#3a3a3a] bg-[#202020] shadow-2xl"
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
                        <span className="mt-1 block truncate text-[10px] text-[#707070]">{notePreview(note.content)}</span>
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
    </main>
  );
}

"use client";

import { CodeHighlightNode, CodeNode, $createCodeNode } from "@lexical/code";
import { LinkNode } from "@lexical/link";
import {
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  ListItemNode,
  ListNode,
} from "@lexical/list";
import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  TRANSFORMERS,
} from "@lexical/markdown";
import { $setBlocksType } from "@lexical/selection";
import {
  $createHeadingNode,
  $createQuoteNode,
  HeadingNode,
  QuoteNode,
} from "@lexical/rich-text";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { LinkPlugin } from "@lexical/react/LexicalLinkPlugin";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { MarkdownShortcutPlugin } from "@lexical/react/LexicalMarkdownShortcutPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import {
  $createParagraphNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  FORMAT_TEXT_COMMAND,
  type EditorState,
  type LexicalEditor,
  type TextFormatType,
} from "lexical";
import { useEffect } from "react";

export const LOAD_NOTE_TAG = "writer-load-note";

export type EditorStats = {
  words: number;
  characters: number;
  blocks: number;
};

export type BlockFormat = "paragraph" | "h1" | "h2" | "h3" | "quote" | "code";

const editorTheme = {
  paragraph: "mb-[0.9em] min-h-[1.8em] text-[15.5px] leading-[1.85] tracking-[0.006em] text-[#dedede]",
  heading: {
    h1: "mt-[1.45em] mb-[0.55em] text-[26px] leading-[1.3] font-semibold tracking-[-0.025em] text-[#f1f1f1] first:mt-0",
    h2: "mt-[1.35em] mb-[0.5em] text-[21px] leading-[1.35] font-semibold tracking-[-0.02em] text-[#ededed] first:mt-0",
    h3: "mt-[1.25em] mb-[0.45em] text-[18px] leading-[1.4] font-medium tracking-[-0.015em] text-[#e9e9e9] first:mt-0",
  },
  quote: "my-[1.1em] border-l border-[#555] pl-4 text-[15.5px] leading-[1.8] text-[#aaa] italic",
  code: "my-[1.15em] block overflow-x-auto border border-[#343434] bg-[#181818] px-4 py-3 font-mono text-[13px] leading-[1.7] tracking-[0.01em] text-[#d4d4d4] [tab-size:2]",
  list: {
    ul: "my-[0.9em] list-disc space-y-1.5 pl-6 text-[15.5px] leading-[1.75] text-[#d8d8d8] marker:text-[#777]",
    ol: "my-[0.9em] list-decimal space-y-1.5 pl-6 text-[15.5px] leading-[1.75] text-[#d8d8d8] marker:text-[#777]",
    listitem: "pl-1",
    nested: { listitem: "list-none" },
  },
  link: "text-[#dcdcdc] underline decoration-[#666] underline-offset-4 hover:decoration-[#aaa]",
  text: {
    bold: "font-semibold text-[#f0f0f0]",
    italic: "italic",
    underline: "underline underline-offset-[3px]",
    strikethrough: "line-through decoration-[#888]",
    code: "border border-[#383838] bg-[#242424] px-1 py-0.5 font-mono text-[0.88em] text-[#ddd]",
  },
};

function EditorBridge({ onReady }: { onReady: (editor: LexicalEditor) => void }) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    onReady(editor);
  }, [editor, onReady]);

  return null;
}

function calculateStats(): EditorStats {
  const root = $getRoot();
  const text = root.getTextContent();
  const trimmed = text.trim();
  return {
    words: trimmed ? trimmed.split(/\s+/u).length : 0,
    characters: text.length,
    blocks: root.getChildrenSize(),
  };
}

export function RichEditor({
  onReady,
  onChange,
}: {
  onReady: (editor: LexicalEditor) => void;
  onChange: (editorState: EditorState, stats: EditorStats, tags: Set<string>) => void;
}) {
  const initialConfig = {
    namespace: "writer",
    nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode, CodeNode, CodeHighlightNode, LinkNode],
    theme: editorTheme,
    onError(error: Error) {
      throw error;
    },
  };

  return (
    <LexicalComposer initialConfig={initialConfig}>
      <div className="relative h-[calc(100dvh-190px)]">
        <RichTextPlugin
          contentEditable={
            <ContentEditable
              aria-label="Writer"
              spellCheck
              autoCapitalize="sentences"
              autoCorrect="on"
              className="h-full w-full cursor-text overflow-y-auto overflow-x-hidden pb-8 font-mono text-[#dedede] caret-[#22c7f6] outline-none [scrollbar-width:none] selection:bg-[#22c7f6]/20 [&::-webkit-scrollbar]:hidden"
            />
          }
          placeholder={
            <div className="pointer-events-none absolute top-0 left-0 font-mono text-[15.5px] leading-[1.85] text-[#666]">
              Start writing…
            </div>
          }
          ErrorBoundary={LexicalErrorBoundary}
        />
        <HistoryPlugin />
        <ListPlugin />
        <LinkPlugin />
        <MarkdownShortcutPlugin transformers={TRANSFORMERS} />
        <OnChangePlugin
          ignoreSelectionChange
          onChange={(editorState, _editor, tags) => {
            const stats = editorState.read(calculateStats);
            onChange(editorState, stats, tags);
          }}
        />
        <EditorBridge onReady={onReady} />
      </div>
    </LexicalComposer>
  );
}

export function loadNoteState(editor: LexicalEditor, serializedState: string | undefined, markdown: string) {
  if (serializedState) {
    try {
      const parsed = editor.parseEditorState(serializedState);
      editor.setEditorState(parsed, { tag: LOAD_NOTE_TAG });
      return;
    } catch {
      // Fall through to markdown migration for notes written before rich text support.
    }
  }

  editor.update(
    () => {
      const root = $getRoot();
      root.clear();
      if (markdown.trim()) $convertFromMarkdownString(markdown, TRANSFORMERS, root, true);
      if (root.getChildrenSize() === 0) root.append($createParagraphNode());
      root.selectEnd();
    },
    { tag: LOAD_NOTE_TAG },
  );
}

export function snapshotEditorState(editorState: EditorState) {
  return editorState.read(() => {
    const root = $getRoot();
    return {
      plainText: root.getTextContent(),
      markdown: $convertToMarkdownString(TRANSFORMERS, root, true),
      serialized: JSON.stringify(editorState.toJSON()),
      stats: calculateStats(),
    };
  });
}

export function applyBlockFormat(editor: LexicalEditor, format: BlockFormat) {
  editor.update(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) return;

    $setBlocksType(selection, () => {
      if (format === "h1") return $createHeadingNode("h1");
      if (format === "h2") return $createHeadingNode("h2");
      if (format === "h3") return $createHeadingNode("h3");
      if (format === "quote") return $createQuoteNode();
      if (format === "code") return $createCodeNode();
      return $createParagraphNode();
    });
  });
}

export function applyListFormat(editor: LexicalEditor, ordered: boolean) {
  editor.dispatchCommand(ordered ? INSERT_ORDERED_LIST_COMMAND : INSERT_UNORDERED_LIST_COMMAND, undefined);
}

export function applyTextFormat(editor: LexicalEditor, format: TextFormatType) {
  editor.dispatchCommand(FORMAT_TEXT_COMMAND, format);
}

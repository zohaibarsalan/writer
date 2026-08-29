"use client";

import { $createCodeNode, CodeHighlightNode, CodeNode } from "@lexical/code";
import {
  $isListItemNode,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  ListItemNode,
  ListNode,
} from "@lexical/list";
import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  BOLD_STAR,
  CODE,
  HEADING,
  INLINE_CODE,
  ITALIC_STAR,
  ORDERED_LIST,
  QUOTE,
  UNORDERED_LIST,
  type ElementTransformer,
  type Transformer,
} from "@lexical/markdown";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { MarkdownShortcutPlugin } from "@lexical/react/LexicalMarkdownShortcutPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import {
  $createHeadingNode,
  $createQuoteNode,
  HeadingNode,
  QuoteNode,
} from "@lexical/rich-text";
import { $setBlocksType } from "@lexical/selection";
import {
  $createParagraphNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_HIGH,
  FORMAT_TEXT_COMMAND,
  KEY_TAB_COMMAND,
  type EditorState,
  type LexicalEditor,
  type LexicalNode,
  type TextFormatType,
} from "lexical";
import { useEffect } from "react";

export const LOAD_NOTE_TAG = "writer-load-note";

const MAX_LIST_DEPTH = 5;

export type EditorStats = {
  words: number;
  characters: number;
  blocks: number;
};

export type BlockFormat = "paragraph" | "h1" | "h2" | "h3" | "quote" | "code";

const WRITER_HEADING: ElementTransformer = {
  ...HEADING,
  regExp: /^(#{1,3})\s/,
};

export const WRITER_TRANSFORMERS: Transformer[] = [
  WRITER_HEADING,
  QUOTE,
  UNORDERED_LIST,
  ORDERED_LIST,
  CODE,
  INLINE_CODE,
  BOLD_STAR,
  ITALIC_STAR,
];

const editorTheme = {
  paragraph: "mb-[0.9em] min-h-[1.8em] text-[15.5px] leading-[1.85] tracking-[0.006em] text-[var(--writer-fg)]",
  heading: {
    h1: "mt-[1.45em] mb-[0.55em] text-[26px] leading-[1.3] font-semibold tracking-[-0.025em] text-[var(--writer-fg-strong)] first:mt-0",
    h2: "mt-[1.35em] mb-[0.5em] text-[21px] leading-[1.35] font-semibold tracking-[-0.02em] text-[var(--writer-fg-strong)] first:mt-0",
    h3: "mt-[1.25em] mb-[0.45em] text-[18px] leading-[1.4] font-medium tracking-[-0.015em] text-[var(--writer-fg-strong)] first:mt-0",
  },
  quote: "my-[1.1em] border-l border-[var(--writer-border-strong)] pl-4 text-[15.5px] leading-[1.8] text-[var(--writer-quote)] italic",
  code: "my-[1.15em] block overflow-x-auto border border-[var(--writer-border)] bg-[var(--writer-code)] px-4 py-3 font-mono text-[13px] leading-[1.7] tracking-[0.01em] text-[var(--writer-fg)] [tab-size:2]",
  list: {
    ul: "my-[0.9em] list-none space-y-1.5 p-0 pr-1 text-[15.5px] leading-[1.75] text-[var(--writer-fg)]",
    ulDepth: [
      "[&>li:not(.writer-nested-list-item)::before]:content-['●'] [&>li:not(.writer-nested-list-item)::before]:top-[1px] [&>li:not(.writer-nested-list-item)::before]:text-[13px] [&>li:not(.writer-nested-list-item)::before]:leading-[1.75]",
      "[&>li:not(.writer-nested-list-item)::before]:content-['◦']",
      "[&>li:not(.writer-nested-list-item)::before]:content-['▪']",
      "[&>li:not(.writer-nested-list-item)::before]:content-['▫']",
      "[&>li:not(.writer-nested-list-item)::before]:content-['‣']",
    ],
    ol: "my-[0.9em] list-none space-y-1.5 p-0 pr-1 text-[15.5px] leading-[1.75] text-[var(--writer-fg)] [&>li:not(.writer-nested-list-item)::before]:content-[attr(value)'.']",
    listitem: "relative pl-10 before:absolute before:left-0 before:top-0 before:w-7 before:text-left before:text-[var(--writer-muted)] before:[font-variant-numeric:tabular-nums]",
    nested: { listitem: "writer-nested-list-item before:hidden" },
  },
  text: {
    bold: "font-semibold text-[var(--writer-fg-strong)]",
    italic: "italic",
    underline: "underline underline-offset-[3px]",
    code: "border border-[var(--writer-border-strong)] bg-[var(--writer-surface-2)] px-1 py-0.5 font-mono text-[0.88em] text-[var(--writer-fg)]",
  },
};

function EditorBridge({ onReady }: { onReady: (editor: LexicalEditor) => void }) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    onReady(editor);
  }, [editor, onReady]);

  return null;
}

function ListIndentationPlugin() {
  const [editor] = useLexicalComposerContext();

  useEffect(() =>
    editor.registerCommand(
      KEY_TAB_COMMAND,
      (event) => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return false;

        let node: LexicalNode | null = selection.anchor.getNode();
        while (node && !$isListItemNode(node)) {
          node = node.getParent();
        }

        if (!$isListItemNode(node)) return false;

        event.preventDefault();
        const indent = node.getIndent();

        if (event.shiftKey) {
          if (indent > 0) node.setIndent(indent - 1);
          return true;
        }

        if (indent < MAX_LIST_DEPTH - 1) {
          node.setIndent(indent + 1);
        }
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    ),
  [editor]);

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
  onChange: (editorState: EditorState, tags: Set<string>) => void;
}) {
  const initialConfig = {
    namespace: "writer",
    nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode, CodeNode, CodeHighlightNode],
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
              className="h-full w-full cursor-text overflow-y-auto overflow-x-auto pb-8 font-mono text-[var(--writer-fg)] caret-[var(--writer-accent)] outline-none [scrollbar-width:none] selection:bg-[var(--writer-selection)] [&::-webkit-scrollbar]:hidden"
            />
          }
          placeholder={
            <div className="pointer-events-none absolute top-0 left-0 font-mono text-[15.5px] leading-[1.85] text-[var(--writer-muted-2)]">
              Start writing…
            </div>
          }
          ErrorBoundary={LexicalErrorBoundary}
        />
        <HistoryPlugin />
        <ListPlugin hasStrictIndent />
        <ListIndentationPlugin />
        <MarkdownShortcutPlugin transformers={WRITER_TRANSFORMERS} />
        <OnChangePlugin
          ignoreSelectionChange
          onChange={(editorState, _editor, tags) => onChange(editorState, tags)}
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
      if (markdown.trim()) $convertFromMarkdownString(markdown, WRITER_TRANSFORMERS, root, true);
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
      markdown: $convertToMarkdownString(WRITER_TRANSFORMERS, root, true),
      serialized: JSON.stringify(editorState.toJSON()),
      stats: calculateStats(),
    };
  });
}

export function getEditorStats(editorState: EditorState): EditorStats {
  return editorState.read(calculateStats);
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

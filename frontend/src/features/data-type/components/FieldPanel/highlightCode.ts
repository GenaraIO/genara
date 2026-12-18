import { createLowlight } from "lowlight";
import python from "highlight.js/lib/languages/python";
import typescript from "highlight.js/lib/languages/typescript";

export type TokenKind = "keyword" | "name" | "literal" | "comment";
export type CodeToken = { text: string; kind?: TokenKind };

type HastNode = {
  type: string;
  value?: string;
  properties?: { className?: unknown };
  children?: HastNode[];
};

// Plugins render TypeScript (zod, class-validator, interfaces) or Python (pydantic); nothing else is loaded.
const lowlight = createLowlight({ python, typescript });
const LANGUAGES = ["typescript", "python"];

const KIND_BY_CLASS: Record<string, TokenKind> = {
  "hljs-keyword": "keyword",
  "hljs-literal": "keyword",
  "hljs-title": "name",
  "hljs-type": "name",
  "hljs-built_in": "name",
  "hljs-meta": "name",
  "hljs-string": "literal",
  "hljs-number": "literal",
  "hljs-regexp": "literal",
  "hljs-comment": "comment",
  "hljs-doctag": "comment",
};

const pickKind = (node: HastNode, inherited: TokenKind | undefined): TokenKind | undefined => {
  const classes = Array.isArray(node.properties?.className)
    ? (node.properties.className as string[])
    : [];
  return classes.map((name) => KIND_BY_CLASS[name]).find(Boolean) ?? inherited;
};

function collectTokens(node: HastNode, kind: TokenKind | undefined, tokens: CodeToken[]) {
  if (node.type === "text") {
    tokens.push({ text: node.value ?? "", kind });
    return;
  }
  const own = node.type === "element" ? pickKind(node, kind) : kind;
  for (const child of node.children ?? []) collectTokens(child, own, tokens);
}

/** The code split into lines of coloured tokens; a token spanning lines is cut at each line break. */
export function highlightLines(code: string): CodeToken[][] {
  const tokens: CodeToken[] = [];
  collectTokens(lowlight.highlightAuto(code, { subset: LANGUAGES }) as HastNode, undefined, tokens);

  const lines: CodeToken[][] = [[]];
  for (const token of tokens) {
    token.text.split("\n").forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1]!.push({ text: part, kind: token.kind });
    });
  }
  return lines;
}

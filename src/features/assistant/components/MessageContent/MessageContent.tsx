"use client";

import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./MessageContent.module.scss";

type Block =
  | { kind: "text"; content: string }
  | { kind: "heading"; content: string; level: number }
  | { kind: "quote"; content: string }
  | { kind: "list"; items: string[]; ordered: boolean }
  | { kind: "rule" }
  | { kind: "code"; content: string; language: string };

// No markdown library on purpose: answers are prose, lists and fences; a parser would dwarf the slice.
const FENCE = /```([a-zA-Z0-9+-]*)\n?([\s\S]*?)(?:```|$)/g;
const HEADING = /^(#{1,4})\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const RULE = /^\s*([-*_])\1{2,}\s*$/;

function toProseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.split("\n");
  let paragraph: string[] = [];

  const flush = () => {
    const content = paragraph.join("\n").trim();
    if (content) blocks.push({ kind: "text", content });
    paragraph = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const heading = HEADING.exec(line);
    const quote = QUOTE.exec(line);
    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);

    if (RULE.test(line)) {
      flush();
      blocks.push({ kind: "rule" });
      continue;
    }
    if (heading) {
      flush();
      blocks.push({ kind: "heading", content: heading[2], level: heading[1].length });
      continue;
    }
    if (quote) {
      flush();
      const quoted = [quote[1]];
      while (index + 1 < lines.length && QUOTE.test(lines[index + 1])) {
        quoted.push(QUOTE.exec(lines[(index += 1)])![1]);
      }
      blocks.push({ kind: "quote", content: quoted.join("\n").trim() });
      continue;
    }
    if (bullet || numbered) {
      flush();
      const ordered = !bullet;
      const pattern = ordered ? NUMBERED : BULLET;
      const items = [(bullet ?? numbered)![1]];
      while (index + 1 < lines.length && pattern.test(lines[index + 1])) {
        items.push(pattern.exec(lines[(index += 1)])![1]);
      }
      blocks.push({ kind: "list", items, ordered });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    paragraph.push(line);
  }

  flush();
  return blocks;
}

function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  FENCE.lastIndex = 0;
  while ((match = FENCE.exec(text)) !== null) {
    if (match.index > cursor) blocks.push(...toProseBlocks(text.slice(cursor, match.index)));
    blocks.push({ kind: "code", content: match[2] ?? "", language: match[1] ?? "" });
    cursor = FENCE.lastIndex;
  }

  if (cursor < text.length) blocks.push(...toProseBlocks(text.slice(cursor)));
  return blocks;
}

const INLINE = /(\*\*|__)(.+?)\1|(\*|_)(?!\s)(.+?)(?<!\s)\3|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;

// Bold, italic, inline code and links — the four things a model actually emits mid-sentence.
function inline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  INLINE.lastIndex = 0;
  while ((match = INLINE.exec(text)) !== null) {
    if (match.index > cursor) nodes.push(text.slice(cursor, match.index));
    const key = `${match.index}`;

    if (match[2] !== undefined) nodes.push(<strong key={key}>{match[2]}</strong>);
    else if (match[4] !== undefined) nodes.push(<em key={key}>{match[4]}</em>);
    else if (match[5] !== undefined) {
      nodes.push(
        <code key={key} className={styles.inlineCode}>
          {match[5]}
        </code>,
      );
    } else if (match[6] !== undefined) {
      nodes.push(
        <a key={key} href={match[7]} target="_blank" rel="noreferrer noopener">
          {match[6]}
        </a>,
      );
    }
    cursor = INLINE.lastIndex;
  }

  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

const CodeBlock = ({ content, language }: { content: string; language: string }) => {
  const t = useT("assistant");
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className={styles.code}>
      <div className={styles.codeHeader}>
        <span>{language || "code"}</span>
        <button type="button" onClick={() => void copy()} aria-label={t("copyCode")}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
        </button>
      </div>
      <pre className={styles.codeBody}>
        <code>{content}</code>
      </pre>
    </div>
  );
};

const renderBlock = (block: Block, index: number): ReactNode => {
  switch (block.kind) {
    case "code":
      return <CodeBlock key={index} content={block.content} language={block.language} />;
    case "rule":
      return <hr key={index} className={styles.rule} />;
    case "heading": {
      const Tag = `h${Math.min(block.level + 2, 6)}` as "h3" | "h4" | "h5" | "h6";
      return (
        <Tag key={index} className={styles.heading}>
          {inline(block.content)}
        </Tag>
      );
    }
    case "quote":
      return (
        <blockquote key={index} className={styles.quote}>
          {inline(block.content)}
        </blockquote>
      );
    case "list": {
      const items = block.items.map((item, position) => (
        <li key={position}>{inline(item)}</li>
      ));
      return block.ordered ? (
        <ol key={index} className={styles.list}>
          {items}
        </ol>
      ) : (
        <ul key={index} className={styles.list}>
          {items}
        </ul>
      );
    }
    default:
      return (
        <p key={index} className={styles.paragraph}>
          {inline(block.content)}
        </p>
      );
  }
};

export default function MessageContent({ text }: { text: string }) {
  return (
    <div className={styles.content}>
      {toBlocks(text).map((block, index) => (
        <Fragment key={index}>{renderBlock(block, index)}</Fragment>
      ))}
    </div>
  );
}

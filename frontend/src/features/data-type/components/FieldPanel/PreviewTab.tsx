"use client";

import { AlertTriangle, Check, Copy } from "lucide-react";
import type { DeclarationContributor } from "@genara-io/plugin-sdk/declaration";
import { errorText, useT } from "@/i18n";
import {
  generatePreview,
  missingStyleErrorCode,
  type DeclarationStyleState,
} from "../DataTypeModal/dataTypePreview";
import type { Field } from "../../types";
import { highlightLines, type TokenKind } from "./highlightCode";
import { findFieldLines } from "./previewLines";
import styles from "./FieldPanel.module.scss";

export type FieldPanelPreview = {
  name: string;
  declarationStyle: string;
  state: DeclarationStyleState;
  contributors: DeclarationContributor[];
  fields: Field[];
  copied: boolean;
  onCopy: () => void;
};

type PreviewTabProps = { preview: FieldPanelPreview; fieldName: string };

const TOKEN_CLASS: Record<TokenKind, string | undefined> = {
  keyword: styles.tokenKeyword,
  name: styles.tokenName,
  literal: styles.tokenLiteral,
  comment: styles.tokenComment,
};

const buildFileName = (name: string, fallback: string) => {
  const base = name.trim() || fallback;
  return `${base.charAt(0).toLowerCase()}${base.slice(1)}.ts`;
};

export default function PreviewTab({ preview, fieldName }: PreviewTabProps) {
  const t = useT("dataTypeFields");
  const { state } = preview;

  if (state.kind === "missing" || state.kind === "loading") {
    return (
      <div className={styles.preview}>
        <p className={styles.muted}>
          {state.kind === "loading" ? t("preview.checking") : t("preview.nothing")}
        </p>
        {state.kind === "missing" && (
          <div className={styles.previewUnavailable}>
            <AlertTriangle size={15} aria-hidden />
            <div>
              <code className={styles.previewMissingStyle}>{preview.declarationStyle}</code>
              <p>{errorText(missingStyleErrorCode(state.reason))}</p>
            </div>
          </div>
        )}
      </div>
    );
  }

  const code = generatePreview(preview.name, state, preview.fields, preview.contributors);
  const lines = code.split("\n");
  const highlighted = findFieldLines(lines, fieldName);
  const tokens = highlightLines(code);
  const styleLabel =
    state.kind === "plugin" ? state.contributed.pluginName : t("preview.typescript");

  return (
    <div className={styles.preview}>
      <div className={styles.previewHead}>
        <span
          className={styles.fileName}
          title={buildFileName(preview.name, t("preview.untitled"))}>
          {buildFileName(preview.name, t("preview.untitled"))}
        </span>
        <span className={styles.styleLabel}>{styleLabel}</span>
        <span className={styles.spacer} />
        <button type="button" className={styles.copyButton} onClick={preview.onCopy}>
          {preview.copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
          {preview.copied ? t("preview.copied") : t("preview.copy")}
        </button>
      </div>
      <pre className={styles.code} aria-label={t("preview.code")}>
        <code>
          {lines.map((line, index) => (
            <span
              key={index}
              className={`${styles.codeLine} ${highlighted.has(index) ? styles.codeLineSelected : ""}`}
              data-selected={highlighted.has(index) || undefined}>
              {line
                ? (tokens[index] ?? [{ text: line }]).map((token, position) => (
                    <span
                      key={position}
                      className={token.kind ? TOKEN_CLASS[token.kind] : undefined}>
                      {token.text}
                    </span>
                  ))
                : " "}
            </span>
          ))}
        </code>
      </pre>
      <p className={styles.muted}>{t("preview.hint")}</p>
    </div>
  );
}

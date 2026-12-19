"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { renderProjectEnum } from "@genara-io/plugin-sdk/declaration";
import { Select } from "@/components/ui";
import { highlightLines, type TokenKind } from "@/features/data-type";
import { useT } from "@/i18n";
import type { EnumBody } from "@core/schemas/enum";
import styles from "./EnumPreview.module.scss";

type Language = "typescript" | "python";

const LANGUAGES: { value: Language; label: string; extension: string }[] = [
  { value: "typescript", label: "TypeScript", extension: "ts" },
  { value: "python", label: "Python", extension: "py" },
];

const TOKEN_CLASS: Record<TokenKind, string> = {
  keyword: styles.tokenKeyword!,
  name: styles.tokenName!,
  literal: styles.tokenLiteral!,
  comment: styles.tokenComment!,
};

// Words of a name, for the file name: "OrderStatus" and "order status" both give order, status.
const WORD_SEAM = /([a-z0-9])([A-Z])|[^A-Za-z0-9]+/g;
// Runs of whitespace between the words.
const SPACES = /\s+/;

const buildFileName = (name: string, language: Language) => {
  const words = name.replace(WORD_SEAM, "$1 $2").trim().toLowerCase().split(SPACES).filter(Boolean);
  const base =
    words.length === 0 ? "enum" : language === "python" ? words.join("_") : words.join("-");
  return `${base}.${LANGUAGES.find((each) => each.value === language)!.extension}`;
};

/** The enum as code, rendered by the SDK's declaration renderer, so the preview and the generator agree. */
export default function EnumPreview({ definition }: { definition: EnumBody }) {
  const t = useT("enum");
  const [language, setLanguage] = useState<Language>("typescript");
  const [copied, setCopied] = useState(false);
  const code = renderProjectEnum(definition, language) ?? "";
  const tokens = highlightLines(code);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    await navigator.clipboard?.writeText(code);
    setCopied(true);
  };

  return (
    <div className={styles.preview}>
      <div className={styles.head}>
        <span className={styles.fileName}>{buildFileName(definition.name, language)}</span>
        <div className={styles.language}>
          <Select.Root>
            <Select.Input
              ariaLabel={t("preview.language")}
              value={language}
              options={LANGUAGES}
              onValueChange={(next) => setLanguage(next as Language)}
            />
          </Select.Root>
        </div>
        <span className={styles.spacer} />
        <button type="button" className={styles.copyButton} onClick={copy}>
          {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
          {copied ? t("preview.copied") : t("preview.copy")}
        </button>
      </div>
      <pre className={styles.code} aria-label={t("preview.code")}>
        <code>
          {code.split("\n").map((line, index) => (
            <span key={index} className={styles.codeLine}>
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
      <p className={styles.hint}>{t("preview.hint")}</p>
    </div>
  );
}

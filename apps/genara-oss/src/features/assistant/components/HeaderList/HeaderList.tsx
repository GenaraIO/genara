"use client";

import { Plus, Trash2 } from "lucide-react";
import { Textbox } from "@/components/ui";
import { useT } from "@/i18n";
import type { HttpHeader } from "../../types";
import styles from "./HeaderList.module.scss";

const AUTH_EXAMPLE: HttpHeader = { name: "Authorization", value: "Bearer " };

const isAuthorization = (name: string) => name.trim().toLowerCase() === "authorization";
const looksSecret = (name: string) => /auth|key|token|secret/i.test(name);
const hasScheme = (value: string) => /^\s*\S+\s+\S/.test(value);

interface HeaderListProps {
  label: string;
  headers: HttpHeader[];
  onChange: (headers: HttpHeader[]) => void;
  offerAuthorization?: boolean;
}

export default function HeaderList({
  label,
  headers,
  onChange,
  offerAuthorization = false,
}: HeaderListProps) {
  const t = useT("assistant");
  const set = (index: number, patch: Partial<HttpHeader>) =>
    onChange(headers.map((header, at) => (at === index ? { ...header, ...patch } : header)));
  const hasAuthorization = headers.some((header) => isAuthorization(header.name));

  return (
    <fieldset className={styles.list}>
      <legend className={styles.legend}>
        {label} <span className={styles.optional}>{t("headers.optional")}</span>
      </legend>

      {headers.map((header, index) => {
        const missingScheme =
          isAuthorization(header.name) && header.value.trim() !== "" && !hasScheme(header.value);
        return (
          <div key={index} className={styles.row}>
            <Textbox.Root>
              <Textbox.InputWrapper className="input-secondary">
                <Textbox.Input
                  aria-label={t("headers.name", { index: index + 1 })}
                  placeholder="Authorization"
                  value={header.name}
                  onChange={(event) => set(index, { name: event.target.value })}
                />
              </Textbox.InputWrapper>
            </Textbox.Root>
            <Textbox.Root>
              <Textbox.InputWrapper className="input-secondary">
                <Textbox.Input
                  aria-label={t("headers.value", { index: index + 1 })}
                  type={looksSecret(header.name) ? "password" : "text"}
                  placeholder={t("headers.valuePlaceholder")}
                  value={header.value}
                  onChange={(event) => set(index, { value: event.target.value })}
                />
              </Textbox.InputWrapper>
              {missingScheme && (
                <Textbox.Helper>{t("headers.scheme")}</Textbox.Helper>
              )}
            </Textbox.Root>
            <button
              type="button"
              className={styles.remove}
              onClick={() => onChange(headers.filter((_, at) => at !== index))}
              aria-label={t("headers.remove", { name: header.name || index + 1 })}>
              <Trash2 size={14} />
            </button>
          </div>
        );
      })}

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.add}
          onClick={() => onChange([...headers, { name: "", value: "" }])}>
          <Plus size={14} />
          {t("headers.add")}
        </button>
        {offerAuthorization && !hasAuthorization && (
          <button
            type="button"
            className={styles.add}
            onClick={() => onChange([...headers, { ...AUTH_EXAMPLE }])}>
            <Plus size={14} />
            Authorization: Bearer …
          </button>
        )}
      </div>
    </fieldset>
  );
}

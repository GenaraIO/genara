import { Lightbulb } from "lucide-react";
import { Dropdown } from "@/components/ui";
import { useT } from "@/i18n";
import type { DesignFix, DesignHint } from "../../design-hints";
import styles from "./DesignHints.module.scss";

type Translate = ReturnType<typeof useT<"table">>;

function describeFix(fix: DesignFix, t: Translate): string {
  if (fix.kind === "set-reference") return t("hints.fix.set-reference", { target: fix.target });
  if (fix.kind === "create-reference-table") return t("hints.fix.create-reference-table", { table: fix.table });
  if (fix.kind === "extract-list") return t("hints.fix.extract-list", { table: fix.table });
  return t(`hints.fix.${fix.kind}`);
}

type Props = { hints: DesignHint[]; onFix?: (fix: DesignFix) => void };

export default function DesignHints({ hints, onFix }: Props) {
  const t = useT("table");
  if (hints.length === 0) return null;
  return (
    <section className={styles.panel} aria-label={t("hints.title")}>
      <h3 className={styles.title}>
        <Lightbulb size={14} strokeWidth={1.8} aria-hidden="true" />
        {t("hints.count", { count: hints.length })}
      </h3>
      <ul className={styles.list}>
        {hints.map(({ kind, column, parts, fixes }) => (
          <li key={`${kind}:${column}`} className={styles.hint}>
            <span>
              {parts.map((part, index) =>
                typeof part === "string" ? part : <strong key={index} className={styles.name}>{part.name}</strong>,
              )}
            </span>
            {fixes.length === 1 && onFix && (
              <button type="button" className={styles.fix} onClick={() => onFix(fixes[0]!)}>
                {fixes[0]!.kind === "create-reference-table" ? describeFix(fixes[0]!, t) : t("hints.fix")}
              </button>
            )}
            {fixes.length > 1 && onFix && (
              <Dropdown variant="menu" className={styles.fixMenu}>
                <Dropdown.Trigger value={t("hints.fixMenu")} />
                <Dropdown.Content className={styles.fixMenuContent}>
                  {fixes.map((fix) => (
                    <Dropdown.Item key={describeFix(fix, t)} value={describeFix(fix, t)} onClick={() => onFix(fix)}>
                      {describeFix(fix, t)}
                    </Dropdown.Item>
                  ))}
                </Dropdown.Content>
              </Dropdown>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

import { useT } from "@/i18n";
import type { EnumKind, EnumMember } from "@core/schemas/enum";
import styles from "./EnumChips.module.scss";

type Props = { kind: EnumKind; members: EnumMember[]; limit?: number; className?: string };

/** The values of an enum as small chips; a number enum shows its member name next to the stored number. */
export default function EnumChips({ kind, members, limit = 6, className }: Props) {
  const t = useT("enum");
  const shown = members.slice(0, limit);
  return (
    <span className={`${styles.chips} ${className ?? ""}`.trim()} aria-label={t("chips.label")}>
      {shown.map((member) => (
        <span key={String(member.value)} className={styles.chip} title={member.name}>
          {kind === "number" ? `${member.value} · ${member.name}` : String(member.value)}
        </span>
      ))}
      {members.length > shown.length && (
        <span className={styles.more}>
          {t("chips.more", { count: members.length - shown.length })}
        </span>
      )}
    </span>
  );
}

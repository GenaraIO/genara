import type { ActivityFeedEntry } from "@/features/project";
import { DIFF_SYMBOL } from "../history-constants";
import { changeLines, countLines } from "./changePresentation";
import type { TypeNameResolver } from "./endpointDiffPresentation";
import { translate } from "@/i18n";
import styles from "./ChangeDiff.module.scss";

interface ChangeDiffProps {
  entry: ActivityFeedEntry;
  resolveTypeName: TypeNameResolver;
}

const LINE_CLASS = { add: styles.lineAdd, remove: styles.lineRemove, change: styles.lineChange } as const;

function emptyText(entry: ActivityFeedEntry): string {
  switch (entry.action) {
    case "CREATED":
      return translate("history", "empty.created");
    case "DELETED":
      return translate("history", "empty.deleted");
    case "REVERTED":
      return entry.revertedToVersion !== null
        ? translate("history", "empty.revertedTo", { version: entry.revertedToVersion })
        : translate("history", "empty.reverted");
    case "DUPLICATED":
      return translate("history", "empty.duplicated");
    default:
      return translate("history", "empty.none");
  }
}

export default function ChangeDiff({ entry, resolveTypeName }: ChangeDiffProps) {
  const lines = changeLines(entry, resolveTypeName);
  const { added, removed } = countLines(lines);

  return (
    <div className={styles.diff}>
      <div className={styles.head}>
        <span className={styles.target}>{entry.entityName}</span>
        {lines.length > 0 && (
          <span className={styles.counts}>
            +{added} −{removed}
          </span>
        )}
      </div>
      {lines.length > 0 ? (
        <div className={styles.lines}>
          {lines.map((line, i) => (
            <div key={i} className={`${styles.line} ${LINE_CLASS[line.kind]}`}>
              <span className={styles.symbol}>{line.kind === "remove" ? "−" : DIFF_SYMBOL[line.kind]}</span>
              <span className={styles.text}>{line.text}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className={styles.empty}>{emptyText(entry)}</p>
      )}
    </div>
  );
}

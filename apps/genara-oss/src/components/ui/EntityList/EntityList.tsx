"use client";

import { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import styles from "./EntityList.module.scss";

interface PartProps {
  children?: ReactNode;
  className?: string;
}

const EntityListRoot = ({ children, className = "" }: PartProps) => (
  <div role="list" className={`${styles.list} ${className}`}>
    {children}
  </div>
);

interface RowProps extends PartProps {
  /** Opens the row. Without it the row is plain: no pointer, no focus. */
  onClick?: () => void;
}

const EntityListRow = ({ children, className = "", onClick }: RowProps) => {
  // Only the row itself: a key pressed inside the actions belongs to the control there.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onClick?.();
    }
  };
  return (
    <div
      role="listitem"
      className={`${styles.row} ${onClick ? styles.rowClickable : ""} ${className}`}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={onClick ? handleKeyDown : undefined}>
      {children}
    </div>
  );
};

const EntityListInfo = ({ children, className = "" }: PartProps) => (
  <div className={`${styles.info} ${className}`}>{children}</div>
);

const EntityListTitle = ({ children, className = "" }: PartProps) => (
  <div className={`${styles.title} ${className}`}>{children}</div>
);

const EntityListIcon = ({ children, className = "" }: PartProps) => (
  <span className={`${styles.icon} ${className}`}>{children}</span>
);

const EntityListName = ({ children, className = "" }: PartProps) => (
  <span className={`${styles.name} ${className}`}>{children}</span>
);

const EntityListBadge = ({ children, className = "" }: PartProps) => (
  <span className={`${styles.badge} ${className}`}>{children}</span>
);

const EntityListDescription = ({ children, className = "" }: PartProps) => (
  <p className={`${styles.description} ${className}`}>{children}</p>
);

const EntityListActions = ({ children, className = "" }: PartProps) => (
  <div className={`${styles.actions} ${className}`} onClick={(event: MouseEvent) => event.stopPropagation()}>
    {children}
  </div>
);

interface MenuButtonProps {
  label: string;
  onClick?: () => void;
}

const EntityListMenuButton = ({ label, onClick }: MenuButtonProps) => (
  <button type="button" className={styles.menuButton} aria-label={label} onClick={onClick}>
    <MoreHorizontal size={16} />
  </button>
);

EntityListRoot.displayName = "EntityList";
EntityListRow.displayName = "EntityList.Row";
EntityListInfo.displayName = "EntityList.Info";
EntityListTitle.displayName = "EntityList.Title";
EntityListIcon.displayName = "EntityList.Icon";
EntityListName.displayName = "EntityList.Name";
EntityListBadge.displayName = "EntityList.Badge";
EntityListDescription.displayName = "EntityList.Description";
EntityListActions.displayName = "EntityList.Actions";
EntityListMenuButton.displayName = "EntityList.MenuButton";

const EntityList = Object.assign(EntityListRoot, {
  Row: EntityListRow,
  Info: EntityListInfo,
  Title: EntityListTitle,
  Icon: EntityListIcon,
  Name: EntityListName,
  Badge: EntityListBadge,
  Description: EntityListDescription,
  Actions: EntityListActions,
  MenuButton: EntityListMenuButton,
});

export default EntityList;

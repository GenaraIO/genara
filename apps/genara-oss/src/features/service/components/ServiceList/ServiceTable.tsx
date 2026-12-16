"use client";

import type { MouseEvent } from "react";
import {
  Braces,
  Code,
  Copy,
  CopyPlus,
  Cylinder,
  ExternalLink,
  Globe,
  Lock,
  MoreHorizontal,
  Pencil,
  Trash2,
  Unplug,
} from "lucide-react";
import { Checkbox, ContextMenu, Tooltip } from "@/components/ui";
import { PluginMark } from "@/features/plugin";
import { useT } from "@/i18n";
import { formatTimeAgo } from "@/utils/dateTime/time-formater";
import type { ServiceResponse } from "../../types";
import type { ServiceRow } from "../../list/rows";
import styles from "./ServiceList.module.scss";

export interface ServiceRowActions {
  onOpen: (service: ServiceResponse) => void;
  onEdit: (service: ServiceResponse) => void;
  onDuplicate: (service: ServiceResponse) => void;
  onCopyId: (service: ServiceResponse) => void;
  onDelete: (service: ServiceResponse) => void;
  isDuplicating: boolean;
}

interface ServiceTableProps extends ServiceRowActions {
  rows: ServiceRow[];
  isSelecting: boolean;
  isChecked: (id: string) => boolean;
  onToggle: (id: string) => void;
  // Gets whether every shown service was checked before, so a full list lets them all go.
  onToggleAll: (allChecked: boolean) => void;
}

const stop = (event: MouseEvent) => event.stopPropagation();

export default function ServiceTable({
  rows,
  isSelecting,
  isChecked,
  onToggle,
  onToggleAll,
  ...actions
}: ServiceTableProps) {
  const t = useT("pages");
  const tService = useT("service");
  const checkedCount = rows.filter((row) => isChecked(row.service.id)).length;
  const allChecked = checkedCount === rows.length;

  return (
    <div className={`${styles.table} ${isSelecting ? styles.selecting : ""}`}>
      <div className={styles.head}>
        {isSelecting && (
          <span className={styles.check}>
            <Checkbox>
              <Checkbox.Input
                checked={allChecked}
                indeterminate={checkedCount > 0 && !allChecked}
                onChange={() => onToggleAll(allChecked)}
                aria-label={tService("select.all")}
              />
              <Checkbox.Indicator />
            </Checkbox>
          </span>
        )}
        <span aria-hidden>{t("services.column.service")}</span>
        <span aria-hidden>{t("services.column.framework")}</span>
        <span aria-hidden>{t("services.column.size")}</span>
        <span aria-hidden>{t("services.column.database")}</span>
        <span aria-hidden>{t("services.column.talksTo")}</span>
        <span aria-hidden>{t("services.column.updated")}</span>
        <span />
      </div>
      {rows.map((row) => (
        <ServiceTableRow
          key={row.service.id}
          row={row}
          isSelecting={isSelecting}
          isChecked={isChecked(row.service.id)}
          onToggle={() => onToggle(row.service.id)}
          {...actions}
        />
      ))}
    </div>
  );
}

interface ServiceTableRowProps extends ServiceRowActions {
  row: ServiceRow;
  isSelecting: boolean;
  isChecked: boolean;
  onToggle: () => void;
}

function ServiceTableRow({ row, isSelecting, isChecked, onToggle, ...actions }: ServiceTableRowProps) {
  const t = useT("pages");
  const tService = useT("service");
  const { service, framework } = row;
  const activate = () => (isSelecting ? onToggle() : actions.onOpen(service));

  return (
    <div className={`${styles.row} ${isChecked ? styles.rowChecked : ""}`} onClick={activate}>
      {isSelecting && (
        <div className={styles.check} onClick={stop}>
          <Checkbox>
            <Checkbox.Input
              checked={isChecked}
              onChange={onToggle}
              aria-label={tService("select.row", { name: service.name })}
            />
            <Checkbox.Indicator />
          </Checkbox>
        </div>
      )}

      <div className={styles.main}>
        <span className={styles.nameLine}>
          {framework && (
            <span className={styles.nameMark} aria-hidden>
              <PluginMark pluginId={framework.id} size={16} />
            </span>
          )}
          <button
            type="button"
            className={styles.name}
            title={service.name}
            tabIndex={isSelecting ? -1 : undefined}
            onClick={(event) => {
              event.stopPropagation();
              activate();
            }}>
            {service.name}
          </button>
        </span>
        <p className={styles.description}>
          {service.description ? (
            <span title={service.description}>{service.description}</span>
          ) : (
            <>
              {t("services.noDescription")} ·{" "}
              <button
                type="button"
                className={styles.addDescription}
                onClick={(event) => {
                  event.stopPropagation();
                  actions.onEdit(service);
                }}>
                {t("services.addDescription")}
              </button>
            </>
          )}
        </p>
      </div>

      <div className={styles.framework}>
        <span className={styles.chipSlot}>
          <FrameworkChip row={row} />
        </span>
        <span className={styles.accessSlot}>
          <AccessBadge row={row} />
        </span>
      </div>

      <div className={styles.meta}>
        <span className={styles.metaAccess}>
          <AccessBadge row={row} />
        </span>
        <span className={styles.size}>
          <span className={styles.count} aria-label={t("services.endpoints", { count: row.endpointCount })}>
            <Code size={13} aria-hidden />
            <span aria-hidden>{row.endpointCount}</span>
            <span className={styles.countWord} aria-hidden>
              {t("services.endpointsWord", { count: row.endpointCount })}
            </span>
          </span>
          <span className={styles.count} aria-label={t("services.types", { count: row.typeCount })}>
            <Braces size={13} aria-hidden />
            <span aria-hidden>{row.typeCount}</span>
            <span className={styles.countWord} aria-hidden>
              {t("services.typesWord", { count: row.typeCount })}
            </span>
          </span>
        </span>
        <span className={styles.databases}>
          {row.databases.length > 0 ? (
            <>
              <Cylinder size={13} aria-hidden />
              <span className={styles.truncate} title={row.databases.map((database) => database.name).join(", ")}>
                {row.databases.map((database) => database.name).join(", ")}
              </span>
            </>
          ) : (
            <span className={styles.none}>—</span>
          )}
        </span>
        <TalksTo row={row} />
      </div>

      <div className={styles.updated}>
        <span className={styles.time}>{formatTimeAgo(row.updatedAt)}</span>
      </div>

      <div className={styles.menu} onClick={stop}>
        <RowMenu service={service} {...actions} />
      </div>
    </div>
  );
}

function FrameworkChip({ row }: { row: ServiceRow }) {
  const t = useT("pages");
  if (row.framework) {
    return (
      <span className={styles.chip}>
        <PluginMark pluginId={row.framework.id} size={14} />
        <span className={styles.truncate} title={row.framework.name}>
          {row.framework.name}
        </span>
      </span>
    );
  }
  return (
    <Tooltip>
      <Tooltip.Trigger>
        <span className={`${styles.chip} ${styles.chipUnsupported}`}>
          <Unplug size={14} aria-hidden />
          <span>{t("services.frameworkUnsupported")}</span>
        </span>
      </Tooltip.Trigger>
      <Tooltip.Content>{t("services.frameworkUnsupportedHint")}</Tooltip.Content>
    </Tooltip>
  );
}

function AccessBadge({ row }: { row: ServiceRow }) {
  const t = useT("pages");
  const isPublic = row.publicCount > 0;
  return (
    <Tooltip>
      <Tooltip.Trigger>
        <span className={`${styles.accessBadge} ${isPublic ? styles.public : ""}`}>
          {isPublic ? <Globe size={13} aria-hidden /> : <Lock size={13} aria-hidden />}
          <span>{isPublic ? t("services.access.public") : t("services.access.internal")}</span>
          {isPublic && (
            <span className={styles.accessCount}>
              · {t("services.access.publicCount", { public: row.publicCount, total: row.endpointCount })}
            </span>
          )}
        </span>
      </Tooltip.Trigger>
      <Tooltip.Content>
        {isPublic
          ? t("services.access.publicHint", { public: row.publicCount, total: row.endpointCount })
          : t("services.access.internalHint")}
      </Tooltip.Content>
    </Tooltip>
  );
}

function TalksTo({ row }: { row: ServiceRow }) {
  const t = useT("pages");
  if (row.calls.length === 0 && row.usedBy.length === 0) {
    return <span className={`${styles.talks} ${styles.none}`}>{t("services.notConnected")}</span>;
  }
  return (
    <span className={styles.talks}>
      {row.calls.length > 0 && (
        <span className={styles.talkLine}>
          <span className={styles.talkVerb}>{t("services.calls")}</span>{" "}
          <span className={styles.truncate} title={row.calls.join(", ")}>
            {row.calls.join(", ")}
          </span>
        </span>
      )}
      {row.usedBy.length > 0 && (
        <span className={styles.talkLine}>
          <span className={styles.talkVerb}>{t("services.usedBy")}</span>{" "}
          <span className={styles.truncate} title={row.usedBy.join(", ")}>
            {row.usedBy.join(", ")}
          </span>
        </span>
      )}
    </span>
  );
}

function RowMenu({ service, onOpen, onEdit, onDuplicate, onCopyId, onDelete, isDuplicating }: ServiceRowActions & { service: ServiceResponse }) {
  const t = useT("pages");
  const tCommon = useT("common");
  return (
    <ContextMenu>
      <ContextMenu.Trigger trigger="click" align="end">
        <button type="button" className={styles.menuButton} aria-label={tCommon("options")}>
          <MoreHorizontal size={16} />
        </button>
      </ContextMenu.Trigger>
      <ContextMenu.Content>
        <ContextMenu.Item icon={<ExternalLink size={14} />} onClick={() => onOpen(service)}>
          {t("services.open")}
        </ContextMenu.Item>
        <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => onEdit(service)}>
          {tCommon("action.rename")}
        </ContextMenu.Item>
        <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => onEdit(service)}>
          {t("services.editDescription")}
        </ContextMenu.Item>
        <ContextMenu.Item icon={<CopyPlus size={14} />} disabled={isDuplicating} onClick={() => onDuplicate(service)}>
          {tCommon("action.duplicate")}
        </ContextMenu.Item>
        <ContextMenu.Item icon={<Copy size={14} />} onClick={() => onCopyId(service)}>
          {t("services.copyId")}
        </ContextMenu.Item>
        <ContextMenu.Separator />
        <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={() => onDelete(service)}>
          {t("services.deleteTitle")}
        </ContextMenu.DestructiveItem>
      </ContextMenu.Content>
    </ContextMenu>
  );
}

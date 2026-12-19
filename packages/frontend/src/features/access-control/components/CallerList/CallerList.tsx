"use client";

import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { Textbox } from "@/components/ui";
import { errorText, translate, useT } from "@/i18n";
import { roleNameSchema, type AccessMatrixActor, type AccessMatrixResponse } from "@core/schemas/access-control";
import { actorKey, callerLabel, countAllowed, isAuthenticated, isRole, isWorld, reachableEndpoints } from "../../model";
import styles from "./CallerList.module.scss";

interface CallerListProps {
  data: AccessMatrixResponse;
  allowed: Map<string, boolean>;
  callers: AccessMatrixActor[];
  selected: AccessMatrixActor;
  onSelect: (caller: AccessMatrixActor) => void;
  onAddRole: (role: string) => void;
}

const callerTag = (caller: AccessMatrixActor) => {
  if (isWorld(caller)) return translate("access", "list.outside");
  if (isRole(caller)) return translate("access", "list.role");
  if (isAuthenticated(caller)) return translate("access", "list.token");
  return caller.type === "NAMED_ACTOR" ? translate("access", "list.actor") : null;
};

function AddRoleForm({ onAdd }: { onAdd: (role: string) => void }) {
  const t = useT("access");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);

  const close = () => {
    setOpen(false);
    setName("");
    setError(undefined);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = roleNameSchema.safeParse(name);
    if (!parsed.success) {
      setError(errorText("ERR_ACCESS_ROLE_INVALID"));
      return;
    }
    onAdd(parsed.data);
    close();
  };

  if (!open) {
    return (
      <button type="button" className={styles.addRole} onClick={() => setOpen(true)}>
        <Plus size={13} strokeWidth={2} aria-hidden />
        {t("list.addRole")}
      </button>
    );
  }
  return (
    <form className={styles.roleForm} onSubmit={submit} noValidate>
      <Textbox.Root errorText={error}>
        <Textbox.InputWrapper hasError={error !== undefined}>
          <Textbox.Input
            autoFocus
            value={name}
            maxLength={100}
            placeholder={t("list.roleName")}
            aria-label={t("list.roleName")}
            onChange={(event) => {
              setName(event.target.value);
              setError(undefined);
            }}
            onKeyDown={(event) => event.key === "Escape" && close()}
          />
        </Textbox.InputWrapper>
      </Textbox.Root>
      <div className={styles.roleActions}>
        <button type="submit" className="cta-button small-button">
          {t("list.roleAdd")}
        </button>
        <button type="button" className={styles.roleCancel} onClick={close}>
          {t("list.roleCancel")}
        </button>
      </div>
    </form>
  );
}

export default function CallerList({ data, allowed, callers, selected, onSelect, onAddRole }: CallerListProps) {
  const t = useT("access");
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = callers.filter((caller) => callerLabel(caller).toLowerCase().includes(needle));
  const selectedKey = actorKey(selected);

  return (
    <nav className={styles.list} aria-label={t("list.label")}>
      <div className={styles.head}>
        <span className={styles.eyebrow}>{t("list.count", { count: callers.length })}</span>
        <Textbox.InputWrapper>
          <Textbox.Input
            value={query}
            maxLength={200}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("list.find")}
            aria-label={t("list.find")}
          />
        </Textbox.InputWrapper>
        <AddRoleForm onAdd={onAddRole} />
      </div>

      <ul className={styles.items}>
        {shown.map((caller) => {
          const key = actorKey(caller);
          const active = key === selectedKey;
          const granted = countAllowed(reachableEndpoints(data, caller), caller, allowed);
          const tag = callerTag(caller);
          return (
            <li key={key}>
              <button
                type="button"
                className={`${styles.item} ${active ? styles.itemActive : ""}`}
                aria-current={active ? "true" : undefined}
                title={callerLabel(caller)}
                onClick={() => onSelect(caller)}>
                <span className={styles.nameRow}>
                  <span className={styles.name}>{callerLabel(caller)}</span>
                  {tag && <span className={styles.tag}>{tag}</span>}
                </span>
                <span className={styles.sub}>
                  {t(isWorld(caller) ? "count.public" : "count.allowed", { count: granted })}
                </span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className={styles.empty}>{t("list.noMatch")}</li>}
      </ul>
    </nav>
  );
}

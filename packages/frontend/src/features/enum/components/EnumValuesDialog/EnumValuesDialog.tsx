"use client";

import { useState } from "react";
import { List } from "lucide-react";
import { Modal, Tooltip } from "@/components/ui";
import { useT } from "@/i18n";
import type { EnumMember, EnumResponse } from "@core/schemas/enum";
import EnumChips from "../EnumChips/EnumChips";
import styles from "./EnumValuesDialog.module.scss";

type Props = {
  target: EnumResponse;
  members: EnumMember[];
  limit?: number;
  className?: string;
};

export default function EnumValuesDialog({ target, members, limit, className }: Props) {
  const t = useT("enum");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={`${styles.trigger} ${className ?? ""}`.trim()}
        aria-label={t("values.open", { name: target.name })}
        onClick={() => setOpen(true)}>
        <EnumChips kind={target.kind} members={members} limit={limit} />
      </button>
      {open && <EnumValuesModal target={target} onClose={() => setOpen(false)} />}
    </>
  );
}

export function EnumValuesIconButton({
  target,
  className,
}: {
  target: EnumResponse;
  className?: string;
}) {
  const t = useT("enum");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tooltip>
        <Tooltip.Trigger>
          <button
            type="button"
            className={`${styles.iconButton} ${className ?? ""}`.trim()}
            aria-label={t("values.open", { name: target.name })}
            onClick={() => setOpen(true)}>
            <List size={14} aria-hidden />
          </button>
        </Tooltip.Trigger>
        <Tooltip.Content>{t("values.open", { name: target.name })}</Tooltip.Content>
      </Tooltip>
      {open && <EnumValuesModal target={target} onClose={() => setOpen(false)} />}
    </>
  );
}

function EnumValuesModal({ target, onClose }: { target: EnumResponse; onClose: () => void }) {
  const t = useT("enum");
  return (
    <Modal open onOpenChange={(next) => !next && onClose()}>
      <Modal.Content variant="entity" width="520px" label={target.name}>
        <Modal.Header>
          <Modal.Heading
            eyebrow={t("values.eyebrow", {
              kind: t(`kind.${target.kind}`),
              count: target.members.length,
            })}>
            {target.name}
          </Modal.Heading>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body>
          {target.description && <p className={styles.description}>{target.description}</p>}
          <ul className={styles.list}>
            {target.members.map((member) => (
              <li key={String(member.value)} className={styles.member}>
                <span className={styles.name}>{member.name}</span>
                <code className={styles.value}>{String(member.value)}</code>
                {member.description && (
                  <span className={styles.memberDescription}>{member.description}</span>
                )}
              </li>
            ))}
          </ul>
        </Modal.Body>
      </Modal.Content>
    </Modal>
  );
}

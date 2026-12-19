"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Modal, Radio, Textbox } from "@/components/ui";
import { toSqlName } from "@/features/table";
import { errorText, translate, useT } from "@/i18n";
import { COLLECTION_NAME_PATTERN, type CollectionResponse } from "@core/schemas/collection";
import type { DataTypeResponse } from "@core/schemas/data-type";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useCollectionMutations } from "../../hooks";
import {
  collectionFromMapping,
  mapDataType,
  storedTarget,
  suggestedCollectionName,
  typeLabel,
  type MappingContext,
  type StorageChoice,
} from "../../model";
import styles from "./FromDataTypeModal.module.scss";

type Named = { id: string; name: string; databaseId: string };

type Props = {
  projectId: string;
  databaseId: string;
  dataTypes: DataTypeResponse[];
  collections: CollectionResponse[];
  tables: Named[];
  initialDataTypeId?: string;
  onCancel: () => void;
  onCreated: (collection: CollectionResponse) => void;
};

export default function FromDataTypeModal({ projectId, databaseId, dataTypes, collections, tables, initialDataTypeId, onCancel, onCreated }: Props) {
  const t = useT("collection");
  const { create } = useCollectionMutations(projectId);
  const context: MappingContext = { dataTypes, collections, tables, toTableName: toSqlName };
  const ordered = [...dataTypes].sort((a, b) => Number(!!storedTarget(a.name, context)) - Number(!!storedTarget(b.name, context)));
  const [selectedId, setSelectedId] = useState(initialDataTypeId ?? ordered[0]?.id ?? "");
  const [choices, setChoices] = useState<Record<string, StorageChoice>>({});
  const [nameEdit, setNameEdit] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string>();

  const dataType = dataTypes.find((entry) => entry.id === selectedId);
  const taken = collections.filter((entry) => entry.databaseId === databaseId).map((entry) => entry.name);
  const name = nameEdit ?? (dataType ? suggestedCollectionName(dataType.name, taken) : "");
  const mappings = dataType ? mapDataType(dataType, context, choices) : [];

  const pick = (id: string) => {
    setSelectedId(id);
    setChoices({});
    setNameEdit(null);
    setNameError(undefined);
  };

  const submit = async () => {
    if (!dataType) return;
    if (!COLLECTION_NAME_PATTERN.test(name)) return setNameError(errorText("ERR_CLIENT_COLLECTION_NAME_INVALID"));
    if (taken.includes(name)) return setNameError(errorText("ERR_CLIENT_COLLECTION_NAME_TAKEN"));
    try {
      const created = await create.mutateAsync({ databaseId, ...collectionFromMapping(name, dataType, mappings) });
      toast.success(translate("collection", "fromType.created", { name: created.name, type: dataType.name }));
      onCreated(created);
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_COLLECTION_SAVE_FAILED"));
    }
  };

  return (
    <Modal open onOpenChange={(open) => !open && onCancel()}>
      <Modal.Content className={styles.content}>
        <Modal.Header>
          <h2 className={styles.title}>{t("fromType.title")}</h2>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body className={styles.body}>
          <nav className={styles.types} aria-label={t("fromType.types")}>
            {ordered.map((entry) => {
              const stored = storedTarget(entry.name, context);
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={entry.id === selectedId}
                  className={entry.id === selectedId ? styles.typeActive : styles.type}
                  onClick={() => pick(entry.id)}>
                  <span className={styles.typeName}>{entry.name}</span>
                  <span className={styles.typeMeta}>{stored ? t("fromType.storedIn", { target: stored.label }) : t("fromType.notStored")}</span>
                </button>
              );
            })}
          </nav>
          <div className={styles.mapping}>
            <p className={styles.lede}>{t("fromType.lede")}</p>
            <div className={styles.table} role="table" aria-label={t("fromType.mapping")}>
              <div className={styles.headRow} role="row">
                <span role="columnheader">{t("fromType.source")}</span>
                <span role="columnheader" aria-label={t("fromType.becomes")} />
                <span role="columnheader">{t("fromType.document")}</span>
                <span role="columnheader">{t("fromType.bson")}</span>
                <span role="columnheader">{t("fromType.choice")}</span>
              </div>
              {mappings.map((mapping) => (
                <div key={mapping.source.name} className={styles.row} role="row">
                  <span role="cell" className={styles.source}>
                    <span className={styles.mono}>{mapping.source.name}</span>
                    <span className={styles.sourceType}>
                      {mapping.source.type}
                      {mapping.source.isArray ? "[ ]" : ""}
                    </span>
                  </span>
                  <span role="cell" className={styles.arrow}>
                    <ArrowRight size={13} aria-hidden="true" />
                  </span>
                  <span role="cell" className={styles.mono}>
                    {mapping.field?.name ?? "—"}
                  </span>
                  <span role="cell" className={styles.bson}>
                    {mapping.field ? typeLabel(mapping.field) : ""}
                  </span>
                  <span role="cell" className={styles.choice}>
                    {mapping.choice ? (
                      <span className={styles.radios} role="radiogroup" aria-label={t("fromType.howStored", { name: mapping.source.name })}>
                        {(["reference", "embed"] as const).map((value) => (
                          <Radio key={value}>
                            <Radio.Input
                              name={`storage-${mapping.source.name}`}
                              checked={mapping.choice!.value === value}
                              onChange={() => setChoices({ ...choices, [mapping.source.name]: value })}
                            />
                            <Radio.Indicator />
                            <Radio.Label>
                              {value === "reference"
                                ? t("fromType.reference", { target: mapping.choice!.target })
                                : t("fromType.embed")}
                            </Radio.Label>
                          </Radio>
                        ))}
                      </span>
                    ) : (
                      mapping.note
                    )}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </Modal.Body>
        <Modal.Footer className={styles.footer}>
          <Textbox.Root label={t("fromType.name")} errorText={nameError} className={styles.name}>
            <Textbox.InputWrapper className="input-secondary" hasError={!!nameError}>
              <Textbox.Input value={name} onChange={(e) => setNameEdit(e.target.value)} />
            </Textbox.InputWrapper>
          </Textbox.Root>
          <span className={styles.spacer} />
          <button type="button" className="secondary-button medium-button" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="button" className="cta-button medium-button" onClick={submit} disabled={!dataType || create.isPending}>
            {create.isPending ? t("creating") : t("create")}
          </button>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}

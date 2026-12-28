"use client";

import { useState } from "react";
import { Info, X } from "lucide-react";
import { Modal, Textbox, WipBadge, useModalContext } from "@/components/ui";
import { databaseKindSchema, documentValidationSchema, type DatabaseKind, type DocumentValidation, type ResourceBody, type ResourceResponse } from "@core/schemas/resource";
import { toast } from "@/store/toastStore";
import { apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { EngineIcon, usePluginMutations, usePlugins } from "@/features/plugin";
import { KINDS, kindInfo, type KindInfo } from "../../kinds";
import { UPCOMING_ENGINES, collectEngines, isUpcoming, planEngineUpdates, type EngineOffer, type UpcomingEngine } from "../../engines";
import { useResourceMutations } from "../../hooks";
import KindMark from "../KindMark/KindMark";
import ValidationChoice from "../ValidationChoice/ValidationChoice";
import { useT, type MessageKey, type Translate } from "@/i18n";
import styles from "./DatabaseWizard.module.scss";

type Props = { projectId: string; onClose: () => void; onCreated: (resource: ResourceResponse) => void };

type Choice = { kind: DatabaseKind; engine?: EngineOffer };

type EngineStatus = "loading" | "ready" | "unavailable";

const pickDefault = (engines: EngineOffer[]): Choice => {
  const engine = engines.find((offer) => offer.kind === "relational" && offer.blockedBy.length === 0);
  return { kind: "relational", engine };
};

const isDatabaseKind = (value: string): value is DatabaseKind => databaseKindSchema.safeParse(value).success;

const isSameChoice = (a: Choice, b: Choice) => a.kind === b.kind && a.engine?.id === b.engine?.id;

const NEXT_STEP: Record<DatabaseKind, MessageKey<"database">> = {
  relational: "wizard.nextTables",
  collection: "wizard.nextCollections",
  keyvalue: "wizard.nextOther",
  vector: "wizard.nextOther",
};

export default function DatabaseWizard({ projectId, onClose, onCreated }: Props) {
  const t = useT("database");
  const tCommon = useT("common");
  const { create } = useResourceMutations(projectId, "databases");
  const plugins = usePlugins(projectId);
  const { update: updatePlugin } = usePluginMutations(projectId);
  const engines = collectEngines(plugins.data ?? []).filter((offer) => !isUpcoming(offer));
  const engineStatus: EngineStatus = plugins.isError ? "unavailable" : plugins.isPending ? "loading" : "ready";
  const [step, setStep] = useState<"kind" | "details">("kind");
  const [pickedKind, setPickedKind] = useState("");
  const [pickedEngine, setPickedEngine] = useState("");
  const picked: Choice | null = isDatabaseKind(pickedKind) ? { kind: pickedKind, engine: engines.find((offer) => offer.id === pickedEngine && offer.kind === pickedKind) } : null;
  const setPicked = (next: Choice) => {
    setPickedKind(next.kind);
    setPickedEngine(next.engine?.id ?? "");
  };
  const choice = picked ?? pickDefault(engines);
  const { kind, engine } = choice;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [pickedValidation, setValidation] = useState<string>("strict");
  const validation: DocumentValidation = documentValidationSchema.safeParse(pickedValidation).data ?? "strict";
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const info = kindInfo(kind);
  const choiceName = engine?.name ?? info.name;

  const bindEngine = async (offer: EngineOffer, databaseId: string) => {
    try {
      // Read anew: a plugin that has all databases of the kind took this one the moment it was created.
      const { data = [] } = await plugins.refetch({ throwOnError: true });
      for (const update of planEngineUpdates(data, offer, databaseId)) await updatePlugin.mutateAsync(update);
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_DATABASE_ENGINE_FAILED"));
    }
  };

  const submit = async () => {
    setFieldErrors({});
    const body: ResourceBody = { name: name.trim(), description: description.trim() || null, kind, ...(kind === "collection" ? { validation } : {}) };
    try {
      const created = await create.mutateAsync(body);
      toast.success(t("wizard.created", { name: created.name }));
      if (engine) await bindEngine(engine, created.id);
      onCreated(created);
    } catch (e) {
      const errors = apiFieldErrors(e);
      if (Object.keys(errors).length > 0) setFieldErrors(errors);
      else setFieldErrors({ name: apiErrorMessage(e, "ERR_CLIENT_DATABASE_SAVE_FAILED") });
    }
  };

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content className={step === "kind" ? styles.wide : styles.narrow}>
        <Modal.Header className={styles.header}>
          {step === "details" && (engine ? <EngineIcon engineId={engine.id} mark={engine.mark} size={22} /> : <KindMark kind={kind} size="large" />)}
          <div className={styles.heading}>
            <h2 className={styles.title}>{step === "kind" ? t("wizard.title") : t("wizard.titleKind", { kind: choiceName })}</h2>
            <span className={styles.step}>{step === "kind" ? t("wizard.step1") : t("wizard.step2")}</span>
          </div>
          <CloseButton />
        </Modal.Header>
        <Modal.Body className={styles.body}>
          {step === "kind" ? (
            <KindStep engines={engines} status={engineStatus} selected={choice} onSelect={setPicked} />
          ) : (
            <>
              <Textbox.Root label={t("wizard.name")} errorText={fieldErrors.name}>
                <Textbox.InputWrapper className="input-secondary" hasError={!!fieldErrors.name}>
                  <Textbox.Input placeholder={kind === "collection" ? t("wizard.placeholderMongo") : t("wizard.placeholder")} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
                </Textbox.InputWrapper>
                <Textbox.Helper>{t("wizard.nameHelp")}</Textbox.Helper>
              </Textbox.Root>
              <Textbox.Root label={t("wizard.description")} isOptionalLabel>
                <Textbox.TextArea rows={2} className="input-secondary" value={description} onChange={(e) => setDescription(e.target.value)} />
              </Textbox.Root>
              {kind === "collection" && <ValidationChoice value={validation} onChange={setValidation} />}
            </>
          )}
        </Modal.Body>
        <Modal.Footer className={styles.footer}>
          <span className={styles.status}>{step === "kind" ? formatSelection(t, choiceName, info.name, Boolean(engine)) : t(NEXT_STEP[kind])}</span>
          {step === "kind" ? (
            <>
              <button type="button" className="secondary-button medium-button" onClick={onClose}>
                {tCommon("action.cancel")}
              </button>
              <button type="button" className="cta-button medium-button" onClick={() => setStep("details")}>
                {tCommon("action.continue")}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="secondary-button medium-button" onClick={() => setStep("kind")}>
                {tCommon("action.back")}
              </button>
              <button type="button" className="cta-button medium-button" onClick={submit} disabled={!name.trim() || create.isPending || updatePlugin.isPending}>
                {create.isPending || updatePlugin.isPending ? tCommon("action.creating") : t("wizard.create")}
              </button>
            </>
          )}
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}

// In the header row instead of Modal.Close's corner spot, so it stays centred next to a two-line title.
function CloseButton() {
  const { close } = useModalContext();
  const tCommon = useT("common");
  return (
    <button type="button" className={styles.close} aria-label={tCommon("action.close")} onClick={close}>
      <X size={16} />
    </button>
  );
}

function formatSelection(t: Translate<"database">, name: string, kindName: string, hasEngine: boolean) {
  return hasEngine ? t("wizard.selectedEngine", { engine: name, kind: kindName }) : t("wizard.selected", { kind: name });
}

type KindStepProps = {
  engines: EngineOffer[];
  status: EngineStatus;
  selected: Choice;
  onSelect: (choice: Choice) => void;
};

function KindStep({ engines, status, selected, onSelect }: KindStepProps) {
  const t = useT("database");
  return (
    <>
      {status === "loading" && <p className={styles.engineStatus}>{t("wizard.enginesLoading")}</p>}
      <p className={styles.hint}>
        <Info size={15} className={styles.hintIcon} aria-hidden />
        <span>{t("wizard.engineSwitchHint")}</span>
      </p>
      {status === "unavailable" && <p className={styles.engineStatus}>{t("wizard.enginesUnavailable")}</p>}
      {KINDS.map((kind) => {
        const offers = engines.filter((offer) => offer.kind === kind.id);
        const upcoming = UPCOMING_ENGINES.filter((engine) => engine.kind === kind.id);
        return (
          <section key={kind.id} className={styles.family} aria-label={kind.name}>
            <div className={styles.familyHead}>
              <h3 className={styles.familyLabel}>{kind.name}</h3>
              <span className={styles.familyText}>{kind.text}</span>
            </div>
            <div className={styles.cards}>
              {offers.map((offer) => (
                <EngineCard key={offer.id} offer={offer} selected={isSameChoice(selected, { kind: kind.id, engine: offer })} onSelect={onSelect} />
              ))}
              {offers.length === 0 && (
                <KindCard kind={kind} status={status} selected={isSameChoice(selected, { kind: kind.id })} onSelect={onSelect} />
              )}
              {upcoming.map((engine) => (
                <UpcomingCard key={engine.id} engine={engine} />
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

function EngineCard({ offer, selected, onSelect }: { offer: EngineOffer; selected: boolean; onSelect: (choice: Choice) => void }) {
  const t = useT("database");
  const blocked = offer.blockedBy.length > 0;
  return (
    <button
      type="button"
      className={selected ? styles.cardActive : styles.card}
      aria-pressed={selected}
      disabled={blocked}
      onClick={() => onSelect({ kind: offer.kind, engine: offer })}
    >
      <span className={styles.cardHead}>
        <EngineIcon engineId={offer.id} mark={offer.mark} size={18} />
        <span className={styles.cardName}>{offer.name}</span>
      </span>
      <span className={styles.cardText}>{offer.description}</span>
      {blocked ? (
        <span className={styles.blocked}>{t("wizard.engineBlocked", { plugins: offer.blockedBy.join(", ") })}</span>
      ) : (
        <span className={styles.tags}>
          {offer.tags.map((tag) => (
            <span key={tag} className={styles.tag}>
              {tag}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

function UpcomingCard({ engine }: { engine: UpcomingEngine }) {
  const t = useT("database");
  return (
    <button type="button" className={styles.card} disabled>
      <span className={styles.cardHead}>
        <EngineIcon engineId={engine.id} mark={engine.mark} size={18} />
        <span className={styles.cardName}>{engine.name}</span>
        <WipBadge label={t("wizard.comingSoon")} />
      </span>
      <span className={styles.cardText}>{t("wizard.comingSoonText")}</span>
    </button>
  );
}

type KindCardProps = { kind: KindInfo; status: EngineStatus; selected: boolean; onSelect: (choice: Choice) => void };

function KindCard({ kind, status, selected, onSelect }: KindCardProps) {
  const t = useT("database");
  return (
    <button type="button" className={selected ? styles.cardActive : styles.card} aria-pressed={selected} onClick={() => onSelect({ kind: kind.id })}>
      <span className={styles.cardHead}>
        <KindMark kind={kind.id} size="large" />
        <span className={styles.cardName}>{t("wizard.kindOnly", { kind: kind.name })}</span>
      </span>
      <span className={styles.cardText}>{status === "ready" ? t("wizard.engineNone") : t("wizard.engineLater")}</span>
      <span className={styles.tags}>
        {kind.tags.map((tag) => (
          <span key={tag} className={styles.tag}>
            {tag}
          </span>
        ))}
      </span>
    </button>
  );
}

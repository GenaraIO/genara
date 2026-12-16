"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Check, Plug, Plus, Trash2 } from "lucide-react";
import { Select, SettingsCard, Switch, Textbox } from "@/components/ui";
import { errorText, translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { useModelConnection, useModelConnectionMutations, type ModelConnectionResponse, type ModelProvider } from "@/features/model-connection";
import { AssistantRequestError, fetchModels, probeEndpoint } from "../../chatClient";
import { MODEL_PROXY_URL, endpointHeaders, useAssistantConfig } from "../../config";
import { headerRecord } from "../../headers";
import { ASSISTANT_PROVIDERS, presetById } from "../../providers";
import AssistantModeSwitch from "../AssistantModeSwitch";
import HeaderList from "../HeaderList";
import { disconnectMcp, genaraMcpConfig, probeMcpServer } from "../../mcp";
import { useMcpConfigs, useMcpServers, type McpServerConfig } from "../../mcpConfig";
import type { HttpHeader } from "../../types";
import styles from "./AssistantSettings.module.scss";

const DEFAULT_PRESET_ID = "ollama";

type ModelList = { status: "idle" | "loading" | "ready" | "failed"; models: string[] };

const isValidUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const filledHeaders = (headers: HttpHeader[] = []): HttpHeader[] | undefined => {
  const kept = Object.entries(headerRecord(headers)).map(([name, value]) => ({ name, value }));
  return kept.length ? kept : undefined;
};

// Asks the proxy, so the list is the one of the saved address; a new save (version) asks again.
const useModelList = (enabled: boolean, version: string) => {
  const [list, setList] = useState<ModelList>({ status: "idle", models: [] });

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setList((current) => ({ ...current, status: "loading" }));
    fetchModels(MODEL_PROXY_URL, endpointHeaders(), controller.signal)
      .then((models) => setList({ status: "ready", models }))
      .catch(() => {
        if (!controller.signal.aborted) setList({ status: "failed", models: [] });
      });
    return () => controller.abort();
  }, [enabled, version]);

  return enabled ? list : { status: "idle" as const, models: [] };
};

const ModelField = ({
  value,
  list,
  onChange,
}: {
  value: string;
  list: ModelList;
  onChange: (model: string) => void;
}) => {
  const t = useT("assistant");
  const [typing, setTyping] = useState(false);

  if (list.status === "ready" && list.models.length > 0 && !typing) {
    const models = value && !list.models.includes(value) ? [value, ...list.models] : list.models;
    return (
      <Select.Root label={t("settings.model")}>
        <Select.Input
          ariaLabel={t("settings.model")}
          placeholder={t("settings.pickModel")}
          value={value}
          onValueChange={onChange}
          options={models.map((model) => ({ label: model, value: model }))}>
          <Select.Search placeholder={t("settings.searchModels")}>
            <Select.Counter />
          </Select.Search>
          <Select.Options />
          <Select.Keys />
        </Select.Input>
        <Select.Helper>
          {t("settings.modelsFound", { count: list.models.length })}{" "}
          <Select.Action onClick={() => setTyping(true)}>{t("settings.typeName")}</Select.Action>
        </Select.Helper>
      </Select.Root>
    );
  }

  const helper =
    list.status === "loading"
      ? t("settings.lookingForModels")
      : list.status === "failed"
        ? errorText("ERR_CLIENT_ASSISTANT_MODELS_FAILED")
        : t("settings.needsTools");

  return (
    <Textbox.Root label={t("settings.model")}>
      <Textbox.InputWrapper className="input-secondary">
        <Textbox.Input
          value={value}
          placeholder="qwen3:8b"
          onChange={(event) => onChange(event.target.value)}
        />
      </Textbox.InputWrapper>
      <Textbox.Helper>{helper}</Textbox.Helper>
    </Textbox.Root>
  );
};

type ConnectionDraft = { provider: ModelProvider; baseUrl: string; model: string; apiKey: string };

const isProvider = (value: string): value is ModelProvider => ASSISTANT_PROVIDERS.some((preset) => preset.id === value);

const buildDraft = (connection: ModelConnectionResponse, model: string): ConnectionDraft => {
  if (connection.configured) {
    const provider = isProvider(connection.provider) ? connection.provider : "custom";
    return { provider, baseUrl: connection.baseUrl, model: model || connection.model, apiKey: "" };
  }
  const preset = presetById(DEFAULT_PRESET_ID);
  return { provider: DEFAULT_PRESET_ID, baseUrl: preset.baseUrl, model: preset.model, apiKey: "" };
};

const ConnectionForm = ({ connection }: { connection: ModelConnectionResponse }) => {
  const t = useT("assistant");
  const config = useAssistantConfig();
  const { save, remove } = useModelConnectionMutations();
  const [draft, setDraft] = useState<ConnectionDraft>(() => buildDraft(connection, config.model));
  const [limitText, setLimitText] = useState(config.maxTokens ? String(config.maxTokens) : "");
  const [thinking, setThinking] = useState(config.thinking);
  const [errors, setErrors] = useState<{ baseUrl?: string; maxTokens?: string }>({});
  const [probing, setProbing] = useState(false);
  const models = useModelList(connection.configured, connection.configured ? connection.updatedAt : "");
  const preset = presetById(draft.provider);

  const patch = (next: Partial<ConnectionDraft>) => setDraft((current) => ({ ...current, ...next }));

  const choosePreset = (id: string) => {
    if (!isProvider(id)) return;
    const next = presetById(id);
    setDraft((current) => ({ ...current, provider: id, baseUrl: next.baseUrl, model: next.model }));
    setErrors({});
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const baseUrl = draft.baseUrl.trim();
    const maxTokens = limitText.trim() ? Number(limitText) : undefined;
    const nextErrors: typeof errors = {};
    if (!isValidUrl(baseUrl)) nextErrors.baseUrl = errorText("ERR_CLIENT_ASSISTANT_BASE_URL_INVALID");
    if (maxTokens !== undefined && (!Number.isInteger(maxTokens) || maxTokens < 1)) {
      nextErrors.maxTokens = errorText("ERR_CLIENT_ASSISTANT_ANSWER_LIMIT_INVALID");
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const model = draft.model.trim();
    save.mutate(
      { provider: draft.provider, baseUrl, model, ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}) },
      {
        onSuccess: () => {
          config.update({ model, thinking, maxTokens });
          patch({ apiKey: "" });
          toast.success(t("settings.connectionSaved"));
        },
        onError: (error) => {
          const fields = apiFieldErrors(error);
          if (fields.baseUrl) setErrors({ baseUrl: fields.baseUrl });
          else toast.error(apiErrorMessage(error, "ERR_CLIENT_ASSISTANT_CONNECTION_SAVE_FAILED"));
        },
      },
    );
  };

  const probe = async () => {
    if (!connection.configured) return;
    setProbing(true);
    const name = translate("assistant", "provider.server");
    try {
      const result = await probeEndpoint(MODEL_PROXY_URL, endpointHeaders(), config.model || connection.model, connection.hasKey);
      toast.success(
        result.keyChecked
          ? translate("assistant", "settings.keyWorks", { name })
          : translate("assistant", "settings.keyUnchecked", { name, count: result.models }),
      );
    } catch (error) {
      const rejected = error instanceof AssistantRequestError && [401, 403].includes(error.status);
      toast.error(errorText(rejected ? "ERR_CLIENT_ASSISTANT_KEY_REJECTED" : "ERR_CLIENT_ASSISTANT_MODELS_FAILED"));
    } finally {
      setProbing(false);
    }
  };

  const hasKey = connection.configured && connection.hasKey;

  return (
    <form onSubmit={submit} noValidate>
      <SettingsCard.Form>
        <Select.Root label={t("settings.provider")}>
          <Select.Input
            ariaLabel={t("settings.provider")}
            options={ASSISTANT_PROVIDERS.map((entry) => ({ label: entry.name, value: entry.id }))}
            value={draft.provider}
            onValueChange={choosePreset}
          />
          <Select.Helper>{preset.hint}</Select.Helper>
        </Select.Root>

        <Textbox.Root label={t("settings.address")} errorText={errors.baseUrl}>
          <Textbox.InputWrapper className="input-secondary" hasError={!!errors.baseUrl}>
            <Textbox.Input
              value={draft.baseUrl}
              placeholder="http://127.0.0.1:11434/v1"
              onChange={(event) => patch({ baseUrl: event.target.value })}
            />
          </Textbox.InputWrapper>
        </Textbox.Root>

        <Textbox.Root label={t("settings.apiKey")} isOptionalLabel={!preset.needsKey || hasKey}>
          <Textbox.InputWrapper className="input-secondary">
            <Textbox.Input
              type="password"
              value={draft.apiKey}
              placeholder={hasKey ? t("settings.keySavedPlaceholder") : "sk-…"}
              autoComplete="off"
              onChange={(event) => patch({ apiKey: event.target.value })}
            />
          </Textbox.InputWrapper>
          <Textbox.Helper>{t("settings.keyStored")}</Textbox.Helper>
        </Textbox.Root>

        <ModelField value={draft.model} list={models} onChange={(model) => patch({ model })} />

        <Textbox.Root label={t("settings.limit")} isOptionalLabel errorText={errors.maxTokens}>
          <Textbox.InputWrapper className="input-secondary" hasError={!!errors.maxTokens}>
            <Textbox.Input
              type="number"
              inputMode="numeric"
              min={1}
              placeholder={t("settings.noLimit")}
              value={limitText}
              onChange={(event) => setLimitText(event.target.value)}
            />
          </Textbox.InputWrapper>
          <Textbox.Helper>{t("settings.limitHelper")}</Textbox.Helper>
        </Textbox.Root>

        <SettingRow title={t("settings.thinking")} description={t("settings.thinkingHint")}>
          <Switch
            aria-label={t("settings.thinking")}
            checked={thinking}
            onChange={(event) => setThinking(event.target.checked)}
          />
        </SettingRow>
      </SettingsCard.Form>

      <SettingsCard.Footer note={connection.configured ? undefined : t("settings.saveFirst")}>
        <div className={styles.footerActions}>
          {connection.configured && (
            <>
              <button
                type="button"
                className="secondary-button"
                disabled={remove.isPending}
                onClick={() =>
                  remove.mutate(undefined, {
                    onSuccess: () => toast.success(t("settings.connectionRemoved")),
                    onError: (error) => toast.error(apiErrorMessage(error, "ERR_CLIENT_ASSISTANT_CONNECTION_SAVE_FAILED")),
                  })
                }>
                {t("settings.removeConnection")}
              </button>
              <button type="button" className="secondary-button" disabled={probing} onClick={() => void probe()}>
                {t("settings.test", { name: translate("assistant", "provider.server") })}
              </button>
            </>
          )}
          <button type="submit" className="cta-button" disabled={save.isPending}>
            {t("settings.save")}
          </button>
        </div>
      </SettingsCard.Footer>
    </form>
  );
};

const SettingRow = ({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) => (
  <div className={styles.settingRow}>
    <div className={styles.settingText}>
      <span className={styles.settingTitle}>{title}</span>
      {description && <span className={styles.settingDescription}>{description}</span>}
    </div>
    {children}
  </div>
);

const RowButton = ({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) => (
  <button
    type="button"
    className={styles.rowButton}
    disabled={disabled}
    onClick={onClick}
    aria-label={label}
    title={label}>
    {children}
  </button>
);

const AddButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" className={`secondary-button ${styles.addButton}`} onClick={onClick}>
    <Plus size={15} />
    {label}
  </button>
);

const AssistantSettingsConnection = () => {
  const t = useT("assistant");
  const { data } = useModelConnection();

  return (
    <SettingsCard>
      <SettingsCard.Header title={t("settings.connectionTitle")} subtitle={t("settings.connectionSubtitle")} />
      {data && <ConnectionForm key={data.configured ? data.updatedAt : "new"} connection={data} />}
    </SettingsCard>
  );
};

const AssistantSettingsBehaviour = () => {
  const t = useT("assistant");
  const config = useAssistantConfig();

  return (
    <SettingsCard>
      <SettingsCard.Header
        title={t("settings.behaviour")}
        subtitle={t("settings.behaviourSubtitle")}
      />
      <SettingsCard.Form>
        <SettingRow title={t("settings.show")} description={t("settings.showHint")}>
          <Switch
            aria-label={t("settings.show")}
            checked={config.enabled}
            onChange={(event) => config.update({ enabled: event.target.checked })}
          />
        </SettingRow>
        <SettingRow
          title={t("settings.share")}
          description={t("settings.shareHint")}>
          <Switch
            aria-label={t("settings.share")}
            checked={config.shareProjectContext}
            onChange={(event) => config.update({ shareProjectContext: event.target.checked })}
          />
        </SettingRow>
        <div className={styles.modeRow}>
          <span className={styles.settingTitle}>{t("settings.mayDo")}</span>
          <AssistantModeSwitch />
        </div>
      </SettingsCard.Form>
    </SettingsCard>
  );
};

const emptyServer = { name: "", url: "", headers: [] as HttpHeader[] };

const AssistantSettingsServers = () => {
  const t = useT("assistant");
  const servers = useMcpServers();
  const { add, update, remove, load } = useMcpConfigs();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(emptyServer);
  const [errors, setErrors] = useState<{ name?: string; url?: string }>({});
  const [probing, setProbing] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    load().catch((error: unknown) => toast.error(apiErrorMessage(error, "ERR_CLIENT_ASSISTANT_MCP_SAVE_FAILED")));
  }, [load]);

  const close = () => {
    setAdding(false);
    setDraft(emptyServer);
    setErrors({});
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: { name?: string; url?: string } = {};
    if (!draft.name.trim()) nextErrors.name = errorText("ERR_CLIENT_ASSISTANT_MCP_NAME_REQUIRED");
    if (!isValidUrl(draft.url.trim())) {
      nextErrors.url = errorText("ERR_CLIENT_ASSISTANT_MCP_URL_INVALID");
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSaving(true);
    try {
      await add({ name: draft.name.trim(), url: draft.url.trim(), enabled: true, headers: filledHeaders(draft.headers) });
      toast.success(translate("assistant", "settings.added", { name: draft.name.trim() }));
      close();
    } catch (error) {
      toast.error(apiErrorMessage(error, "ERR_CLIENT_ASSISTANT_MCP_SAVE_FAILED"));
    } finally {
      setSaving(false);
    }
  };

  const failSave = (error: unknown) => toast.error(apiErrorMessage(error, "ERR_CLIENT_ASSISTANT_MCP_SAVE_FAILED"));

  const probe = async (server: McpServerConfig) => {
    setProbing(server.id);
    try {
      const count = await probeMcpServer(server);
      toast.success(translate("assistant", "settings.tools", { name: server.name, count }));
    } catch {
      toast.error(errorText("ERR_CLIENT_ASSISTANT_MCP_UNAVAILABLE"));
    } finally {
      setProbing("");
    }
  };

  return (
    <SettingsCard>
      <SettingsCard.Header
        title={t("settings.mcpTitle")}
        subtitle={t("settings.mcpSubtitle")}
        actions={!adding && <AddButton label={t("settings.addServer")} onClick={() => setAdding(true)} />}
      />

      <ul className={styles.list} aria-label={t("settings.mcpTitle")}>
        <li className={styles.row}>
          <div className={styles.rowText}>
            <span className={styles.rowName}>Genara</span>
            <span className={styles.rowMeta}>{t("settings.builtIn")}</span>
          </div>
          <div className={styles.rowActions}>
            <RowButton
              label={t("settings.test", { name: "Genara" })}
              disabled={probing === "genara"}
              onClick={() => void probe(genaraMcpConfig())}>
              {probing === "genara" ? <Check size={14} /> : <Plug size={14} />}
            </RowButton>
          </div>
        </li>
        {servers.map((server) => (
          <li key={server.id} className={styles.row}>
            <div className={styles.rowText}>
              <span className={styles.rowName}>{server.name}</span>
              <span className={styles.rowMeta}>
                {server.headerNames?.length ? `${server.url} · ${server.headerNames.join(", ")}` : server.url}
              </span>
            </div>
            <div className={styles.rowActions}>
              <Switch
                aria-label={t("settings.use", { name: server.name })}
                checked={server.enabled}
                onChange={(event) => {
                  if (!event.target.checked) disconnectMcp(server.id);
                  update(server.id, { enabled: event.target.checked }).catch(failSave);
                }}
              />
              <RowButton
                label={t("settings.test", { name: server.name })}
                disabled={probing === server.id}
                onClick={() => void probe(server)}>
                {probing === server.id ? <Check size={14} /> : <Plug size={14} />}
              </RowButton>
              <RowButton
                label={t("settings.remove", { name: server.name })}
                onClick={() => {
                  disconnectMcp(server.id);
                  remove(server.id).catch(failSave);
                }}>
                <Trash2 size={14} />
              </RowButton>
            </div>
          </li>
        ))}
      </ul>

      {adding && (
        <>
          <SettingsCard.Divider />
          <form onSubmit={(event) => void submit(event)} noValidate>
            <SettingsCard.Form>
              <Textbox.Root label={t("settings.name")} errorText={errors.name}>
                <Textbox.InputWrapper className="input-secondary" hasError={!!errors.name}>
                  <Textbox.Input
                    placeholder="Genara MCP"
                    value={draft.name}
                    onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  />
                </Textbox.InputWrapper>
              </Textbox.Root>

              <Textbox.Root label={t("settings.serverAddress")} errorText={errors.url}>
                <Textbox.InputWrapper className="input-secondary" hasError={!!errors.url}>
                  <Textbox.Input
                    placeholder="http://127.0.0.1:8009/mcp"
                    value={draft.url}
                    onChange={(event) => setDraft({ ...draft, url: event.target.value })}
                  />
                </Textbox.InputWrapper>
                <Textbox.Helper>{t("settings.serverAddressHelper")}</Textbox.Helper>
              </Textbox.Root>

              <HeaderList
                label={t("settings.headers")}
                offerAuthorization
                headers={draft.headers}
                onChange={(headers) => setDraft({ ...draft, headers })}
              />
            </SettingsCard.Form>
            <SettingsCard.Footer note={t("settings.headersStayLocal")}>
              <div className={styles.footerActions}>
                <button type="button" className="secondary-button" onClick={close}>
                  {t("settings.cancel")}
                </button>
                <button type="submit" className="cta-button" disabled={saving}>
                  {t("settings.addServer")}
                </button>
              </div>
            </SettingsCard.Footer>
          </form>
        </>
      )}
    </SettingsCard>
  );
};

AssistantSettingsConnection.displayName = "AssistantSettings.Connection";
AssistantSettingsBehaviour.displayName = "AssistantSettings.Behaviour";
AssistantSettingsServers.displayName = "AssistantSettings.Servers";

const AssistantSettings = {
  Connection: AssistantSettingsConnection,
  Behaviour: AssistantSettingsBehaviour,
  Servers: AssistantSettingsServers,
};

export default AssistantSettings;

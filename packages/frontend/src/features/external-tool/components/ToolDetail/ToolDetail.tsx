"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, GitBranch, Pencil, Trash2, Wrench } from "lucide-react";
import { ContextMenu, EntityList, Select, Tabs, Textbox } from "@/components/ui";
import { UsageCards } from "@/features/database";
import { useServices } from "@/features/service";
import { useWorkflows } from "@/features/workflow";
import { errorText, useT } from "@/i18n";
import { toolEndpointKeyPattern, type ExternalToolResponse } from "@core/schemas/external-tool";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { useExternalTools, useToolAccessMutations } from "../../hooks";
import { findToolWorkflows, groupToolCallers, listGrantableServices, type ToolCaller } from "../../model";
import DeleteToolDialog from "../DeleteToolDialog/DeleteToolDialog";
import ToolModal from "../ToolModal/ToolModal";
import styles from "./ToolDetail.module.scss";

type Props = { projectId: string; projectRef: ProjectRef; id: string };

const TABS = ["access", "workflows"] as const;
type Tab = (typeof TABS)[number];

const readTab = (requested: string | null): Tab => TABS.find((tab) => tab === requested) ?? TABS[0];

export default function ToolDetail({ projectId, projectRef, id }: Props) {
  const t = useT("pages");
  const tCommon = useT("common");
  const router = useRouter();
  const searchParams = useSearchParams();
  const tools = useExternalTools(projectId);
  const services = useServices(projectId);
  const workflows = useWorkflows(projectId);
  const [editing, setEditing] = useState<ExternalToolResponse | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const tool = tools.data?.find((entry) => entry.id === id);

  if (tools.isError) return <p className={styles.error}>{errorText("ERR_EXTERNAL_TOOL_NOT_FOUND")}</p>;
  if (!tool) return tools.isLoading ? null : <p className={styles.error}>{errorText("ERR_EXTERNAL_TOOL_NOT_FOUND")}</p>;

  const serviceList = (services.data ?? []).map((service) => ({ id: service.id, name: service.name }));
  const callers = groupToolCallers(tool.access, serviceList, tools.data ?? []);
  const related = findToolWorkflows(tool, workflows.data ?? []);
  const tab = readTab(searchParams.get("tab"));
  // replace, not push: Back should leave the page, not walk through its tabs.
  // Not router.replace: the address may already show the name while the route segment holds the id.
  const selectTab = (next: string) => window.history.replaceState(null, "", `?tab=${next}`);

  return (
    <div className={styles.page}>
      {editing && <ToolModal projectId={projectId} tool={editing} onClose={() => setEditing(null)} />}
      {confirmDelete && (
        <DeleteToolDialog
          projectId={projectId}
          tool={tool}
          onClose={() => setConfirmDelete(false)}
          onDeleted={() => router.push(ROUTES.projectTools(projectRef))}
        />
      )}
      <header className={styles.header}>
        <div className={styles.heading}>
          <Link className={styles.back} href={ROUTES.projectTools(projectRef)}>
            <ArrowLeft size={13} />
            {t("tools.title")}
          </Link>
          <div className={styles.titleLine}>
            <Wrench size={20} />
            <h1 className={styles.title} title={tool.name}>
              {tool.name}
            </h1>
          </div>
          {tool.description && <p className={styles.lede}>{tool.description}</p>}
        </div>
        <ContextMenu>
          <ContextMenu.Trigger trigger="click" align="end">
            <EntityList.MenuButton label={tCommon("options")} />
          </ContextMenu.Trigger>
          <ContextMenu.Content>
            <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => setEditing(tool)}>
              {t("tools.edit")}
            </ContextMenu.Item>
            <ContextMenu.Separator />
            <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={() => setConfirmDelete(true)}>
              {t("tools.delete")}
            </ContextMenu.DestructiveItem>
          </ContextMenu.Content>
        </ContextMenu>
      </header>

      <Tabs value={tab} onValueChange={selectTab}>
        <Tabs.List label={t("tools.detail.tool")} variant="underline" className={styles.tabs}>
          <Tabs.Tab value="access">
            {t("tools.detail.access")}
            <Tabs.Count>{callers.length === 0 ? "–" : callers.length}</Tabs.Count>
          </Tabs.Tab>
          <Tabs.Tab value="workflows">
            {t("tools.detail.workflows")}
            <Tabs.Count>{related.length === 0 ? "–" : related.length}</Tabs.Count>
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="access" className={styles.panel}>
          <ToolAccess projectId={projectId} projectRef={projectRef} tool={tool} callers={callers} services={serviceList} />
        </Tabs.Panel>
        <Tabs.Panel value="workflows" className={styles.panel}>
          {related.length === 0 ? (
            <Textbox.Helper>{t("tools.detail.noWorkflows")}</Textbox.Helper>
          ) : (
            <EntityList>
              {related.map((workflow) => (
                <EntityList.Row key={workflow.id} onClick={() => router.push(ROUTES.projectWorkflow(projectRef, workflow.id))}>
                  <EntityList.Info>
                    <EntityList.Title>
                      <EntityList.Icon>
                        <GitBranch size={16} />
                      </EntityList.Icon>
                      <EntityList.Name>{workflow.name}</EntityList.Name>
                    </EntityList.Title>
                    {workflow.description && <EntityList.Description>{workflow.description}</EntityList.Description>}
                  </EntityList.Info>
                </EntityList.Row>
              ))}
            </EntityList>
          )}
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}

type AccessProps = {
  projectId: string;
  projectRef: ProjectRef;
  tool: ExternalToolResponse;
  callers: ToolCaller[];
  services: { id: string; name: string }[];
};

function ToolAccess({ projectId, projectRef, tool, callers, services }: AccessProps) {
  const t = useT("pages");
  const { grant, withdraw } = useToolAccessMutations(projectId);
  const [serviceId, setServiceId] = useState("");
  const [endpointKey, setEndpointKey] = useState("");
  const key = endpointKey.trim();
  const keyInvalid = key !== "" && !toolEndpointKeyPattern.test(key);
  const grantable = listGrantableServices(services, callers, key || null);

  const grantAccess = async () => {
    try {
      await grant.mutateAsync({ id: tool.id, serviceId, ...(key ? { endpointKey: key } : {}) });
      toast.success(t("tools.detail.granted", { name: services.find((service) => service.id === serviceId)?.name ?? serviceId }));
      setServiceId("");
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_EXTERNAL_TOOL_ACCESS_FAILED"));
    }
  };

  // One arrow per endpoint key: the whole tool and each plugin endpoint are withdrawn on their own.
  const withdrawAccess = async (caller: ToolCaller) => {
    try {
      for (const each of caller.endpointKeys) {
        await withdraw.mutateAsync({ id: tool.id, serviceId: caller.actorRef, ...(each ? { endpointKey: each } : {}) });
      }
      toast.success(t("tools.detail.withdrawn", { name: caller.name }));
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_EXTERNAL_TOOL_ACCESS_FAILED"));
    }
  };

  return (
    <>
      <div className={styles.grant}>
        <Select.Root label={t("tools.detail.grantLabel")} className={styles.grantSelect}>
          <Select.Input
            ariaLabel={t("tools.detail.grantLabel")}
            placeholder={t("tools.detail.grantPlaceholder")}
            value={serviceId}
            onValueChange={setServiceId}
            options={grantable.map((service) => ({ label: service.name, value: service.id }))}>
            <Select.Options />
            <Select.Keys />
          </Select.Input>
        </Select.Root>
        <Textbox.Root label={t("tools.detail.endpointKey")} className={styles.grantKey}>
          <Textbox.InputWrapper className="input-secondary" hasError={keyInvalid}>
            <Textbox.Input
              placeholder={t("tools.detail.endpointKeyPlaceholder")}
              value={endpointKey}
              maxLength={60}
              onChange={(e) => setEndpointKey(e.target.value)}
            />
          </Textbox.InputWrapper>
        </Textbox.Root>
        <button type="button" className="cta-button medium-button" disabled={!serviceId || keyInvalid || grant.isPending} onClick={grantAccess}>
          {t("tools.detail.grant")}
        </button>
      </div>

      {callers.length === 0 ? (
        <Textbox.Helper>{t("tools.detail.nobody")}</Textbox.Helper>
      ) : (
        <UsageCards
          projectRef={projectRef}
          usages={callers.map((caller) => ({ serviceId: caller.key, serviceName: caller.name, steps: caller.steps }))}
          renderAction={(usage) => {
            const caller = callers.find((each) => each.key === usage.serviceId);
            if (caller?.actorType !== "SERVICE") return null;
            return (
              <button
                type="button"
                className={`secondary-button small-button ${styles.cardAction}`}
                disabled={withdraw.isPending}
                onClick={() => withdrawAccess(caller)}>
                {t("tools.detail.withdraw")}
              </button>
            );
          }}
        />
      )}
      <Textbox.Helper>{t("tools.detail.hint")}</Textbox.Helper>
    </>
  );
}
